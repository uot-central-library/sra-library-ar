import { hasGeo, hasLocal, measure, norm, shortestPath, validate } from './graph.mjs';
import { leg, start, step, view } from './guide.mjs';
import { createCompass } from './compass.mjs';
import { saveForOffline } from './offline.mjs';
import { readSign } from './signs.mjs';
import { STRINGS as T } from './strings.mjs';
import { createVoice } from './voice.mjs';
import { $, drawMap, el, setText } from './ui.mjs';

const params = new URLSearchParams(location.search);
const draft = params.get('draft') === '1';
let lang = localStorage.getItem('uotnav.lang') || (navigator.language.startsWith('en') ? 'en' : 'ar');
let g, state = null, pos = null, stream = null, watch = null, timers = [], wakeLock = null, session = 0;
let lastSign = null, missed = 0, wrongSince = 0, offline = 'saving';
const compass = createCompass(() => update());
const voice = createVoice();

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

const heading = () => (state.joining || leg(state)?.mode === 'outdoor' ? compass.outdoors() : compass.indoors());

function calibrate() {
  compass.align(g.nodes.find(n => n.id === state.path[state.i]).face);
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
    else if (v.mode === 'indoor' && !compass.calibrated()) warning = t('sign');
    else if (v.delta === null) warning = t('noCompass');
  }
  // A buzz once when the walker turns the wrong way, then spoken guidance when the step changes.
  if (warning === t('wrong') && $('warn').textContent !== warning) navigator.vibrate?.([200, 100, 200]);
  announce(v);
  $('warn').hidden = !warning;
  setText('warn', warning);
  $('facing').hidden = v.arrived || v.mode !== 'indoor' || !stream;
}

function announce(v) {
  const text = v.arrived ? `${t('arrived')}. ${name(v.node)}` : `${t(v.turn)}. ${Math.round(v.distance)} ${t('metresTo')} ${name(v.to)}`;
  voice.announce({ key: v.arrived ? 'arrived' : `${v.to.id} ${state.i}`, turn: v.turn, blind: v.delta == null, text, lang });
}

const showOffline = () => setText('offline', t(offline));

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

function scan() {
  if (!stream) return;
  const sign = readSign($('video'));
  if (!sign || !g.nodes.some(n => n.id === sign.id)) {
    if (++missed >= 3) lastSign = null;
    return;
  }
  missed = 0;
  // A sign still in view must not drag the student back after "I reached it".
  if (sign.id !== lastSign) send({ type: 'at', node: sign.id });
  lastSign = sign.id;
  // Only a centred sign tells which way the phone is facing.
  if (sign.centred && state.path[state.i] === sign.id) calibrate();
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
  voice.reset();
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
  $('view').hidden = false;
  render();
  compass.listen();
  if (state.path.some(id => hasGeo(g.nodes.find(n => n.id === id)))) {
    watch = navigator.geolocation?.watchPosition(p => {
      pos = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
      if (!send({ type: 'gps', ...pos })) render();
    }, () => { pos = null; update(); }, { enableHighAccuracy: true, maximumAge: 1000 });
  }
  const mine = ++session;
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  // "End" may have been pressed during any of these waits.
  if (mine !== session) { lock?.release(); return; }
  wakeLock = lock;
  let camera = null;
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (mine !== session) { camera.getTracks().forEach(tr => tr.stop()); return; }
    stream = camera;
    $('video').srcObject = camera;
    await $('video').play();
  } catch {
    camera?.getTracks().forEach(tr => tr.stop());
    stream = null;
    if (mine === session) $('view').hidden = true; // no camera: give the space to the text and map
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
  compass.stop();
  stream = state = pos = watch = wakeLock = lastSign = null;
  timers = [];
  voice.stop();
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
$('start').onclick = async () => {
  $('start').disabled = true; // a second tap while GPS is searching would start two walks
  try { await begin(); } finally { $('start').disabled = false; }
};
$('reached').onclick = () => send({ type: 'reached' });
$('facing').onclick = calibrate;
$('voice').onclick = () => {
  const on = voice.toggle();
  $('voice').setAttribute('aria-pressed', String(on));
  if (on) update(); // iOS needs the first sound from a tap
};
$('stop').onclick = end;

paint();
try { g = validate(await load()); paint(); }
catch { $('banner').hidden = false; setText('banner', t('loadError')); $('start').disabled = true; }
offline = await saveForOffline() ? 'saved' : 'unsaved';
showOffline();
