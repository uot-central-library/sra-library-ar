import { cameraHeading, layout, norm, parseCheckpoint, plan, turnKind, validateRoute } from './core.mjs';

const T = {
  ar: {
    title: 'خارطة المكتبة المركزية بالواقع المعزز', outdoor: 'أنا خارج المكتبة (من باب الجامعة)', intro: 'اختر وجهتك، وقف مقابل ملصق QR ثم اضغط ابدأ.',
    destination: 'الوجهة', start: 'ابدأ بالكاميرا', noCamera: 'خريطة وتعليمات بدون كاميرا', reached: 'وصلت للنقطة',
    calibrate: 'أنا مقابل الملصق', stop: 'إنهاء', privacy: 'صورة الكاميرا تبقى على هاتفك ولا تُرسل أو تُحفظ.',
    straight: 'امشِ للأمام', right: 'انعطف يميناً', left: 'انعطف يساراً', back: 'استدر للخلف',
    detail: (m, to) => `${m} متر تقريباً إلى: ${to}. امسح الملصق أو اضغط "وصلت للنقطة".`,
    arrived: 'وصلت', arrivedDetail: n => `أنت الآن عند: ${n}`,
    wrong: 'الاتجاه خطأ. استدر حتى يتجه السهم للأمام.', lost: 'فُقد تتبع الاتجاه. ارفع الهاتف عمودياً أو اتبع الخريطة والنص.',
    noCam: 'الكاميرا غير متاحة. اتبع الخريطة والتعليمات.', uncal: 'قف مقابل ملصق QR واضغط "أنا مقابل الملصق".',
    demo: 'بيانات تجريبية غير مقاسة. لا تعتمد عليها داخل المكتبة.', draft: 'مسودة غير منشورة (وضع الفحص الميداني).',
    noRoute: 'لا يوجد مسار مؤكد القياس إلى هذه الوجهة.', loadError: 'تعذر تحميل المسار.', unknownQr: 'هذا الملصق ليس من هذا المسار.',
    mapLabel: 'خريطة المسار', step: (turn, m, to) => `${turn}، ${m} م إلى ${to}`,
  },
  en: {
    title: 'Central Library AR Map', outdoor: 'I am outside (from the university gate)', intro: 'Choose a destination, face the QR sign, then press Start.',
    destination: 'Destination', start: 'Start with camera', noCamera: 'Map and text without camera', reached: 'I reached it',
    calibrate: 'I am facing the sign', stop: 'End', privacy: 'Camera images stay on your phone. Nothing is sent or saved.',
    straight: 'Go straight', right: 'Turn right', left: 'Turn left', back: 'Turn around',
    detail: (m, to) => `About ${m} m to: ${to}. Scan its sign or press "I reached it".`,
    arrived: 'You have arrived', arrivedDetail: n => `You are at: ${n}`,
    wrong: 'Wrong direction. Turn until the arrow points ahead.', lost: 'Direction tracking lost. Hold the phone upright, or follow the map and text.',
    noCam: 'Camera unavailable. Follow the map and instructions.', uncal: 'Face a QR sign and press "I am facing the sign".',
    demo: 'Demo data, not measured. Do not rely on it inside the library.', draft: 'Unpublished draft (field test mode).',
    noRoute: 'No measured route to this destination.', loadError: 'Could not load the route.', unknownQr: 'This sign is not on this route.',
    mapLabel: 'Route map', step: (turn, m, to) => `${turn}, ${m} m to ${to}`,
  },
};

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const draft = params.get('draft') === '1';
let lang = localStorage.getItem('uotar.lang') || (navigator.language.startsWith('en') ? 'en' : 'ar');
let data, here, dest, route, initialHere;
let heading = null, lastMotion = 0, offset = null, needCalibration = true, wrongSince = 0;
let stream = null, timers = [], wakeLock = null;

const t = k => T[lang][k];
const chosenDest = () => document.querySelector('input[name=dest]:checked')?.value;
const node = id => data.nodes.find(n => n.id === id);
const name = id => node(id)[lang === 'ar' ? 'nameAr' : 'nameEn'];

function paint() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  $('lang').textContent = lang === 'ar' ? 'English' : 'العربية';
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  if (!data) return;
  $('banner').hidden = !(draft || data.demo);
  $('banner').textContent = draft ? t('draft') : data.demo ? t('demo') : '';
  const chosen = chosenDest();
  $('dest').replaceChildren(...data.nodes.filter(n => n.destination).map((n, i) => {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'dest', value: n.id, checked: chosen ? n.id === chosen : i === 0 });
    const label = document.createElement('label');
    label.append(input, name(n.id));
    return label;
  }));
  if (route) render();
}

async function load() {
  const raw = draft ? JSON.parse(localStorage.getItem('uotar.draft'))
    : await (await fetch('route.json', { cache: 'no-cache' })).json();
  data = validateRoute(raw);
  const at = params.get('at');
  initialHere = here = data.nodes.some(n => n.id === at) ? at : data.start || data.nodes[0].id;
}

// The relative gyro yaw drifts; each sign gives a known facing that resets it.
function calibrate() {
  const face = node(here).face;
  if (heading === null || face == null) { needCalibration = true; return; }
  offset = face - heading;
  needCalibration = false;
}

function goTo(id, facing) {
  here = id;
  route = plan(data, here, dest, draft || Boolean(data.demo));
  wrongSince = 0;
  if (facing) calibrate();
  render();
  navigator.vibrate?.(80);
}

function drawMap() {
  const pos = layout(data);
  const pts = [...pos.values()], xs = pts.map(p => p.x), ys = pts.map(p => -p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const pad = Math.max(w, h, 4) * 0.12, r = pad / 3;
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  $('map').setAttribute('viewBox', `${minX - pad} ${minY - pad} ${w + 2 * pad} ${h + 2 * pad}`);
  $('map').setAttribute('aria-label', t('mapLabel'));
  $('map').replaceChildren(
    ...data.edges.map(e => svg('polyline', { class: 'all', points: [e.from, e.to].map(id => `${pos.get(id).x},${-pos.get(id).y}`).join(' ') })),
    svg('polyline', { points: (route.path || []).map(id => `${pos.get(id).x},${-pos.get(id).y}`).join(' ') }),
    ...data.nodes.map(n => svg('circle', { cx: pos.get(n.id).x, cy: -pos.get(n.id).y, r: n.id === here ? r * 1.6 : r, class: n.id === here ? 'here' : n.id === dest ? 'goal' : '' })),
  );
}

let walked = []; // legs from the first position, for the step list
function render() {
  drawMap();
  const arrived = here === dest, leg = route.legs[0];
  $('reached').disabled = arrived || !leg;
  if (arrived) {
    $('instruction').textContent = t('arrived');
    $('detail').textContent = T[lang].arrivedDetail(name(dest));
  } else if (!leg) {
    $('instruction').textContent = t('noRoute');
    $('detail').textContent = '';
  }
  let previous = node(here).face ?? route.legs[0]?.bearing ?? 0;
  const steps = [...walked, ...route.legs].map((l, i) => {
    const li = document.createElement('li');
    li.textContent = T[lang].step(t(turnKind(l.bearing - (i ? previous : l.bearing))), Math.round(l.distance), name(l.to));
    previous = l.bearing;
    if (i < walked.length) li.className = 'done';
    if (i === walked.length) li.setAttribute('aria-current', 'step');
    return li;
  });
  $('steps').replaceChildren(...steps);
  update();
}

// Arrow, instruction and warnings from the current heading.
function update() {
  if (!route || $('guide').hidden) return;
  const leg = route.legs[0], arrived = here === dest;
  const tracking = heading !== null && offset !== null && !needCalibration && Date.now() - lastMotion < 3000;
  const delta = leg && tracking ? norm(leg.bearing - (heading + offset)) : null;
  $('arrow').style.display = delta === null || arrived || !stream ? 'none' : '';
  if (delta !== null) $('arrow').style.setProperty('--turn', `${delta}deg`);

  let warning = '';
  if (!arrived && leg) {
    if (delta !== null && Math.abs(delta) > 100) wrongSince ||= Date.now(); else wrongSince = 0;
    if (!stream) warning = t('noCam');
    else if (wrongSince && Date.now() - wrongSince > 1500) warning = t('wrong');
    else if (needCalibration) warning = t('uncal');
    else if (!tracking) warning = t('lost');
    const before = walked.at(-1)?.bearing ?? node(here).face ?? leg.bearing;
    const turn = t(turnKind(delta ?? leg.bearing - before));
    if ($('instruction').textContent !== turn) $('instruction').textContent = turn;
    const detail = T[lang].detail(Math.round(leg.distance), name(leg.to));
    if ($('detail').textContent !== detail) $('detail').textContent = detail;
  }
  $('warn').hidden = !warning;
  if ($('warn').textContent !== warning) $('warn').textContent = warning;
}

function onMotion(e) {
  const h = cameraHeading(e.alpha, e.beta, e.gamma);
  if (h === null) return;
  heading = h;
  lastMotion = Date.now();
  update();
}

function advance(id, facing) {
  if (id === here) { if (facing) { calibrate(); update(); } return; }
  const leg = route.legs[0];
  walked = leg && leg.to === id ? [...walked, leg] : []; // off the planned path: start again from the sign
  goTo(id, facing);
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
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
  const id = code && parseCheckpoint(code.data);
  if (!id) return;
  // A sign seen off to the side would calibrate the wrong facing; only a centred one does.
  const { topLeftCorner: a, bottomRightCorner: b } = code.location;
  const centred = Math.abs((a.x + b.x) / 2 / img.width - 0.5) < 0.2;
  if (data.nodes.some(n => n.id === id)) advance(id, centred);
  else { $('warn').textContent = t('unknownQr'); $('warn').hidden = false; }
}

async function begin(useCamera) {
  dest = chosenDest();
  if (!dest) return;
  walked = [];
  $('home').hidden = true;
  $('guide').hidden = false;
  $('view').hidden = !useCamera;
  $('calibrate').hidden = !useCamera;
  if (useCamera) {
    // iOS only grants motion access from a tap, so ask before the camera prompt.
    try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* shown as lost tracking */ }
    addEventListener('deviceorientation', onMotion);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      $('video').srcObject = stream;
      await $('video').play();
      timers = [setInterval(scan, 350), setInterval(update, 500)];
      wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
    } catch {
      stream = null;
      $('view').hidden = true;
      $('calibrate').hidden = true;
    }
  }
  goTo(here, false);
  if (!stream && useCamera) { $('view').hidden = false; $('video').hidden = true; }
  else $('video').hidden = false;
  update();
  // The first orientation reading arrives after the tap; calibrate then (the student is facing the sign).
  if (stream) setTimeout(() => { if (needCalibration) { calibrate(); update(); } }, 600);
}

function end() {
  stream?.getTracks().forEach(tr => tr.stop());
  timers.forEach(clearInterval);
  wakeLock?.release();
  removeEventListener('deviceorientation', onMotion);
  stream = null; route = null; heading = null; offset = null; needCalibration = true;
  here = initialHere;
  $('guide').hidden = true;
  $('home').hidden = false;
}

$('lang').onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('uotar.lang', lang); paint(); };
$('start').onclick = () => begin(true);
$('noCamera').onclick = () => begin(false);
$('reached').onclick = () => advance(route.legs[0].to, false);
$('calibrate').onclick = () => { calibrate(); update(); };
$('stop').onclick = end;

paint();
try {
  await load();
  paint();
} catch {
  $('banner').hidden = false;
  $('banner').textContent = t('loadError');
  $('start').disabled = $('noCamera').disabled = true;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
