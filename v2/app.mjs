import { hasGeo, hasLocal, measure, norm, shortestPath, validate } from './graph.mjs';
import { cameraHeading, leg, parseSign, start, step, view } from './guide.mjs';
import { $, drawMap, el, setText } from './ui.mjs';

const T = {
  ar: {
    voice: 'الصوت', stepFree: 'بدون درج', minutes: n => `حوالي ${n} دقيقة.`,
    saving: 'جارٍ حفظ الدليل على هاتفك...', saved: 'محفوظ على هاتفك: يعمل الإرشاد بدون إنترنت.', unsaved: 'لم يُحفظ للعمل بدون إنترنت على هذا المتصفح.',
    title: 'دليل المكتبة المركزية', from: 'من أين تبدأ', to: 'إلى أين', start: 'ابدأ', reached: 'وصلت للنقطة',
    facing: 'أنا مقابل الملصق', stop: 'إنهاء', editor: 'محرر الخريطة (للإدارة)', gps: 'موقعي الحالي (GPS، خارج المبنى)',
    privacy: 'صورة الكاميرا وموقعك تبقى على هاتفك ولا تُرسل.',
    straight: 'امشِ للأمام', right: 'انعطف يميناً', left: 'انعطف يساراً', back: 'استدر للخلف', arrived: 'وصلت',
    detail: (m, to, all) => `${m} م إلى: ${to}. المتبقي ${all} م.`,
    wrong: 'الاتجاه خطأ. استدر حتى يشير السهم للأمام.', off: 'ابتعدت عن المسار.', noCompass: 'تتبع الاتجاه غير متاح. اتبع الخريطة.',
    noCam: 'الكاميرا غير متاحة. اتبع الخريطة والنص.', sign: 'قف مقابل ملصق QR واضغط "أنا مقابل الملصق".',
    weak: 'بانتظار إشارة GPS أدق.', demo: 'بيانات تجريبية غير مقاسة.', draft: 'مسودة غير منشورة.',
    noRoute: 'لا يوجد مسار مؤكد بين هاتين النقطتين.', far: m => `أنت على بعد ${m} م من أقرب مسار. اذهب إلى باب الجامعة أو اختر نقطة بداية.`, locating: 'جارٍ تحديد موقعك...', noLocation: 'تعذر تحديد موقعك. اختر نقطة البداية.', loadError: 'تعذر تحميل الخريطة.',
  },
  en: {
    voice: 'Voice', stepFree: 'Avoid stairs', minutes: n => `About ${n} min.`,
    saving: 'Saving the guide to your phone...', saved: 'Saved on your phone: guidance works without internet.', unsaved: 'Not saved for offline use in this browser.',
    title: 'Central Library Guide', from: 'Start from', to: 'Go to', start: 'Start', reached: 'I reached it',
    facing: 'I am facing the sign', stop: 'End', editor: 'Map editor (staff)', gps: 'My location (GPS, outdoors)',
    privacy: 'Camera images and location stay on your phone.',
    straight: 'Go straight', right: 'Turn right', left: 'Turn left', back: 'Turn around', arrived: 'You have arrived',
    detail: (m, to, all) => `${m} m to: ${to}. ${all} m left.`,
    wrong: 'Wrong direction. Turn until the arrow points ahead.', off: 'You left the route.', noCompass: 'No direction tracking. Follow the map.',
    noCam: 'Camera unavailable. Follow the map and text.', sign: 'Face a QR sign and press "I am facing the sign".',
    weak: 'Waiting for a better GPS signal.', demo: 'Demo data, not measured.', draft: 'Unpublished draft.',
    noRoute: 'No verified route between these points.', far: m => `You are ${m} m from the nearest path. Go to the university gate or choose a start point.`, locating: 'Finding your location...', noLocation: 'Could not find you. Choose a start point.', loadError: 'Could not load the map.',
  },
};

const params = new URLSearchParams(location.search);
const draft = params.get('draft') === '1';
let lang = localStorage.getItem('uotnav.lang') || (navigator.language.startsWith('en') ? 'en' : 'ar');
let g, state = null, pos = null, stream = null, watch = null, timers = [], wakeLock = null, session = 0;
let lastSign = null, missed = 0, voiceOn = false, spoken = '', spokenTurn = null;
let yaw = null, compass = null, compassSeen = 0, yawSeen = 0, offset = null, northOffset = null, wrongSince = 0;

const t = k => T[lang][k];
const name = n => n[lang === 'ar' ? 'nameAr' : 'nameEn'];
const chosen = group => document.querySelector(`input[name=${group}]:checked`)?.value;

function choices(group, options, wanted) {
  const keep = chosen(group) ?? wanted;
  $(group).replaceChildren(...options.map(([value, text], i) => el('label', {},
    el('input', { type: 'radio', name: group, value, checked: keep ? value === keep : i === 0 }), text)));
}

function paint() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  $('lang').textContent = lang === 'ar' ? 'English' : 'العربية';
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  if (!g) return;
  $('banner').hidden = !(draft || g.demo);
  setText('banner', draft ? t('draft') : g.demo ? t('demo') : '');
  const places = g.nodes.filter(n => n.place);
  const sign = g.nodes.find(n => n.id === params.get('at'));
  const starts = sign && !sign.place ? [sign, ...places] : places;
  choices('from', [...starts.map(n => [n.id, name(n)]), ...(g.nodes.some(hasGeo) ? [['gps', t('gps')]] : [])], sign?.id);
  choices('to', [...places].reverse().map(n => [n.id, name(n)]));
  $('stepFreeRow').hidden = !g.edges.some(e => e.stairs);
  if (state) render();
  showOffline();
}

// Outdoors the compass gives a true bearing. Indoors only the relative yaw is trusted, reset at each sign.
function heading() {
  // Each source expires on its own: a silent compass must not live on the gyroscope's events.
  if (state.joining || leg(state)?.mode === 'outdoor') return Date.now() - compassSeen > 3000 ? null : compass;
  return Date.now() - yawSeen > 3000 || yaw === null || offset === null ? null : norm(yaw + offset);
}

function calibrate() {
  const node = g.nodes.find(n => n.id === state.path[state.i]);
  if (yaw !== null && node.face != null) offset = node.face - yaw;
  update();
}

function onMotion(e) {
  const h = cameraHeading(e.alpha, e.beta, e.gamma);
  if (h === null) return;
  const now = Date.now();
  if (Number.isFinite(e.webkitCompassHeading)) { // iOS: relative alpha plus a compass reading
    if (Math.abs(e.beta) < 60) northOffset = e.webkitCompassHeading - h;
    compass = norm(northOffset === null ? e.webkitCompassHeading : h + northOffset);
    compassSeen = now;
  } else if (e.absolute) {
    compass = h;
    compassSeen = now;
  }
  // Android sends both streams with different zeros: stick to the relative one for the gyroscope.
  if (e.type === 'deviceorientation') { yaw = h; yawSeen = now; }
  update();
}

function update() {
  if (!state) return;
  const v = view(state, { heading: heading(), pos });
  if (v.arrived) {
    setText('instruction', t('arrived'));
    setText('detail', name(v.node));
  } else {
    setText('instruction', t(v.turn));
    // 72 m a minute: an easy indoor walking pace.
    setText('detail', `${T[lang].detail(Math.round(v.distance), name(v.to), Math.round(v.remaining))} ${T[lang].minutes(Math.max(1, Math.round(v.remaining / 72)))}`);
  }
  $('arrow').style.display = !stream || v.arrived || v.delta === null ? 'none' : '';
  if (v.delta != null) $('arrow').style.setProperty('--turn', `${v.delta}deg`);
  $('reached').disabled = v.arrived;

  let warning = '';
  if (!v.arrived) {
    if (v.delta !== null && Math.abs(v.delta) > 100) wrongSince ||= Date.now(); else wrongSince = 0;
    if (wrongSince && Date.now() - wrongSince > 1500) warning = t('wrong');
    else if (v.mode === 'outdoor' && !(pos?.accuracy <= 30)) warning = t('weak');
    else if (v.offRoute) warning = t('off');
    else if (!stream) warning = t('noCam');
    else if (v.mode === 'indoor' && offset === null) warning = t('sign');
    else if (v.delta === null) warning = t('noCompass');
  }
  // A buzz once when the walker turns the wrong way, then spoken guidance when the step changes.
  if (warning === t('wrong') && $('warn').textContent !== warning) navigator.vibrate?.([200, 100, 200]);
  announce(v);
  $('warn').hidden = !warning;
  setText('warn', warning);
  $('facing').hidden = v.arrived || v.mode !== 'indoor' || !stream;
}

// Spoken only when the step changes, using the phone's own voices (no network).
function announce(v) {
  const key = v.arrived ? 'arrived' : `${v.to.id} ${state.i}`;
  // Say it again once if the first heading reading changes the direction already spoken.
  const corrected = key === spoken && spokenTurn !== null && v.delta != null && v.turn !== spokenTurn.turn && spokenTurn.blind;
  if (!voiceOn || (key === spoken && !corrected) || !globalThis.speechSynthesis) return;
  spoken = key;
  spokenTurn = { turn: v.turn, blind: v.delta == null };
  say(v.arrived ? `${t('arrived')}. ${name(v.node)}` : `${t(v.turn)}. ${Math.round(v.distance)} ${lang === 'ar' ? 'متر إلى' : 'metres to'} ${name(v.to)}`);
}
function say(text) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'ar' ? 'ar' : 'en';
  speechSynthesis.speak(u);
}

let offline = 'saving';
const showOffline = () => setText('offline', t(offline));
async function keepOffline() {
  if (!('serviceWorker' in navigator)) { offline = 'unsaved'; return showOffline(); }
  try {
    const registration = await navigator.serviceWorker.register('sw.js');
    const failed = new Promise((_, reject) => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'redundant' && !registration.active) reject(Error('install failed')); });
    });
    await Promise.race([navigator.serviceWorker.ready, failed]); // ready only after every file was stored
    offline = 'saved';
    navigator.storage?.persist?.();
  } catch { offline = 'unsaved'; }
  showOffline();
}

function render() {
  const at = g.nodes.find(n => n.id === state.path[state.i]);
  const indoor = !state.joining && (leg(state) ? leg(state).mode === 'indoor' : hasLocal(at));
  drawMap($('map'), g, { indoor, path: state.path, here: at.id, goal: state.to, pos });
  update();
}

function send(event) {
  const next = step(state, event);
  if (next === state) return false;
  state = next;
  wrongSince = 0;
  navigator.vibrate?.(80);
  render();
  return true;
}

const canvas = document.createElement('canvas');
function scan() {
  const v = $('video');
  if (!stream || v.readyState < 2) return;
  const scale = Math.min(1, 480 / v.videoWidth);
  canvas.width = v.videoWidth * scale;
  canvas.height = v.videoHeight * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
  const id = code && parseSign(code.data);
  if (!id || !g.nodes.some(n => n.id === id)) {
    if (++missed >= 3) lastSign = null;
    return;
  }
  missed = 0;
  // A sign still in view must not drag the student back after "I reached it".
  if (id !== lastSign) send({ type: 'at', node: id });
  lastSign = id;
  // Only a centred sign tells which way the phone is facing.
  const { topLeftCorner: a, bottomRightCorner: b } = code.location;
  if (state.path[state.i] === id && Math.abs((a.x + b.x) / 2 / image.width - 0.5) < 0.2) calibrate();
}

const locate = () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
  p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }), reject,
  { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));

// Only points that actually lead to the destination.
const nearest = (point, to, options) => g.nodes.filter(n => hasGeo(n) && shortestPath(g, n.id, to, options))
  .reduce((best, n) => (!best || measure(point, n).distance < measure(point, best).distance ? n : best), null);

async function begin() {
  let from = chosen('from');
  const to = chosen('to');
  // iOS grants motion access only from a tap, so ask before anything slow.
  // No automatic calibration: only a sign in the camera or the student's own tap says which way they face.
  try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* shown as no compass */ }
  const options = { allowUnverified: draft || g.demo, stepFree: $('stepFree').checked };
  spoken = '';
  if (from === 'gps') {
    setText('homeStatus', t('locating'));
    try { pos = await locate(); } catch { setText('homeStatus', t('noLocation')); return; }
    if (!(pos.accuracy <= 30)) { setText('homeStatus', t('weak')); return; }
    const closest = nearest(pos, to, { allowUnverified: options.allowUnverified });
    if (!closest) { setText('homeStatus', t('noRoute')); return; }
    const away = measure(pos, closest).distance;
    // Too far to guide: a straight arrow would point through buildings.
    if (away > 60) { setText('homeStatus', T[lang].far(Math.round(away))); return; }
    from = closest.id;
    options.join = away > 10;
  }
  state = start(g, from, to, options);
  if (!state) { setText('homeStatus', t('noRoute')); return; }
  setText('homeStatus', '');
  $('home').hidden = true;
  $('guide').hidden = false;
  render();
  addEventListener('deviceorientation', onMotion);
  addEventListener('deviceorientationabsolute', onMotion);
  if (state.path.some(id => hasGeo(g.nodes.find(n => n.id === id)))) {
    watch = navigator.geolocation?.watchPosition(p => {
      pos = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
      if (!send({ type: 'gps', ...pos })) render();
    }, () => { pos = null; update(); }, { enableHighAccuracy: true, maximumAge: 1000 });
  }
  const mine = ++session;
  wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
  let camera = null;
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    // "End" may have been pressed while the permission prompt was open.
    if (mine !== session) { camera.getTracks().forEach(tr => tr.stop()); return; }
    stream = camera;
    $('video').srcObject = camera;
    await $('video').play();
  } catch {
    camera?.getTracks().forEach(tr => tr.stop());
    stream = null;
  }
  if (mine !== session) return;
  timers = [setInterval(scan, 350), setInterval(update, 500)];
  update();
}

function end() {
  session++;
  stream?.getTracks().forEach(tr => tr.stop());
  wakeLock?.release();
  if (watch != null) navigator.geolocation.clearWatch(watch);
  timers.forEach(clearInterval);
  removeEventListener('deviceorientation', onMotion);
  removeEventListener('deviceorientationabsolute', onMotion);
  stream = state = pos = yaw = compass = offset = northOffset = watch = wakeLock = lastSign = null;
  timers = [];
  globalThis.speechSynthesis?.cancel();
  $('guide').hidden = true;
  $('home').hidden = false;
}

async function load() {
  if (draft) return JSON.parse(localStorage.getItem('uotnav.draft'));
  // The server's published graph; static hosting has no API and serves the file.
  const api = await fetch('api/graph', { cache: 'no-cache' }).catch(() => null);
  return (api?.ok ? api : await fetch('graph.json', { cache: 'no-cache' })).json();
}

$('lang').onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('uotnav.lang', lang); paint(); };
$('start').onclick = begin;
$('reached').onclick = () => send({ type: 'reached' });
$('facing').onclick = calibrate;
$('voice').onclick = () => {
  voiceOn = !voiceOn;
  $('voice').setAttribute('aria-pressed', String(voiceOn));
  spoken = '';
  if (voiceOn) update(); else globalThis.speechSynthesis?.cancel(); // iOS needs the first sound from a tap
};
$('stop').onclick = end;

paint();
try { g = validate(await load()); paint(); }
catch { $('banner').hidden = false; setText('banner', t('loadError')); $('start').disabled = true; }
keepOffline();
