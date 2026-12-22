import { floorOf, hasGeo, hasLocal, measure, norm, shortestPath, validate, sameFrame } from './graph.mjs';
import { leg, start, step, steps, view } from './guide.mjs';
import { createCompass } from './compass.mjs';
import { firstGoodFix } from './locate.mjs';
import { saveForOffline } from './offline.mjs';
import { readSign } from './signs.mjs';
import { insidePlaces, placeGroups } from './places.mjs';
import { STRINGS as T } from './strings.mjs';
import { createVoice } from './voice.mjs';
import { createDestinationSearch } from './place-search.mjs';
import { $, drawMap, el, setText } from './ui.mjs';

const params = new URLSearchParams(location.search);
const draft = params.get('draft') === '1';
let lang = localStorage.getItem('uotnav.lang') || (navigator.language.startsWith('en') ? 'en' : 'ar');
let g, state = null, pos = null, stream = null, watch = null, timers = [], wakeLock = null, session = 0;
let lastSign = null, missed = 0, wrongSince = 0, offline = 'saving';
let whereText = () => '', fromChosen = false, stopScan = null;
const compass = createCompass(() => update());
const voice = createVoice();

const t = k => T[lang][k];
const name = n => n[lang === 'ar' ? 'nameAr' : 'nameEn'];
const chosen = group => document.querySelector(`input[name=${group}]:checked`)?.value;

function choices(group, options, wanted) {
  const keep = chosen(group) ?? wanted;
  const checked = options.some(([value]) => value === keep) ? keep : options[0]?.[0];
  $(group).replaceChildren(...options.map(([value, text]) => el('label', {},
    el('input', { type: 'radio', name: group, value, checked: value === checked }), text)));
}

// First the area (building), then a place in it. With a single area its name is just a heading.
function picker(group, groups, wanted, extra = []) {
  const holding = groups.find(x => x.places.some(n => n.id === wanted)) ?? groups[0];
  const areaGroup = `${group}Area`;
  if (groups.length > 1) choices(areaGroup, groups.map(x => [x.area.id, name(x.area)]), holding.area.id);
  else $(areaGroup).replaceChildren(el('p', {}, holding ? name(holding.area) : ''));
  const area = groups.find(x => x.area.id === chosen(areaGroup)) ?? holding;
  choices(group, [...(area?.places ?? []).map(n => [n.id, name(n)]), ...extra], wanted);
}

// A scanned sign that is not a listed place is still a start, shown with its own area.
function withStart(groups, sign) {
  const own = groups.find(x => x.area.id === (sign.area ?? ''));
  if (own) return groups.map(x => (x === own ? { area: x.area, places: [sign, ...x.places] } : x));
  const area = g.areas?.find(a => a.id === sign.area) ?? { id: '', nameAr: sign.nameAr, nameEn: sign.nameEn };
  return [{ area, places: [sign] }, ...groups];
}

function destinationGroups() {
  return placeGroups(g).map(x => ({ area:x.area, places:[...x.places].reverse() }));
}
function chooseDestination(id) {
  const groups=destinationGroups();
  if (!groups.some(x=>x.places.some(n=>n.id===id))) return false;
  // Reset only the destination radios so the requested building wins over the old selection.
  $('toArea').replaceChildren();
  $('to').replaceChildren();
  picker('to',groups,id);
  document.querySelector('input[name=to]:checked')?.focus();
  return chosen('to')===id;
}
const destinationSearch = createDestinationSearch({
  getGraph:()=>g, getLanguage:()=>lang, t, choose:chooseDestination
});

function paint() {
  const focused = document.activeElement;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  $('lang').textContent = lang === 'ar' ? 'English' : 'العربية';
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  destinationSearch.refresh();
  if (!g) return;
  $('banner').hidden = !(draft || g.demo);
  setText('banner', draft ? t('draft') : g.demo ? t('demo') : '');
  const groups = placeGroups(g);
  const sign = g.nodes.find(n => n.id === params.get('at'));
  if (params.has('at') && !sign) setText('homeStatus', t('goneSign'));
  picker('from', sign && !sign.place ? withStart(groups, sign) : groups, sign?.id, g.nodes.some(hasGeo) ? [['gps', t('gps')]] : []);
  // Destinations list the far rooms first: they are what visitors come for.
  picker('to', destinationGroups(), params.get('to'));
  // Repainting the building/place radios must not discard the keyboard position.
  if (focused?.matches('input[type=radio]') && !focused.isConnected) {
    const replacement = [...document.querySelectorAll('input[type=radio]')]
      .find(input => input.name === focused.name && input.value === focused.value);
    replacement?.focus({preventScroll:true});
  }
  $('stepFreeRow').hidden = !g.edges.some(e => e.stairs || e.vertical === 'stairs');
  setText('where', whereText());
  if (state) { $('inside').dataset.door = ''; render(); }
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
  } else if (v.mode === 'vertical') {
    setText('instruction',T[lang].floorMove(v.turn,floorOf(v.to),v.connector));
    setText('detail',T[lang].floorConfirm(name(v.to)));
  } else {
    setText('instruction', t(v.turn));
    // 72 m a minute: an easy indoor walking pace.
    setText('detail', v.hasVertical ? T[lang].walkingDetail(Math.round(v.distance),name(v.to),Math.round(v.remaining)) : `${T[lang].detail(Math.round(v.distance), name(v.to), Math.round(v.remaining))} ${T[lang].minutes(Math.max(1, Math.round(v.remaining / 72)))}`);
  }
  setText('target', name(v.arrived ? v.node : v.to));
  $('arrow').style.display = !stream || v.arrived || v.delta === null ? 'none' : '';
  if (v.delta != null) $('arrow').style.setProperty('--turn', `${v.delta}deg`);
  const justArrived = v.arrived && !$('reached').disabled;
  $('reached').disabled = v.arrived;
  if (justArrived) $('instruction').focus();

  let warning = '';
  if (!v.arrived && v.mode !== 'vertical') {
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
  offerInside(v.arrived ? v.node.id : null);
}

// Arrived at a building's door: a second, indoor walk can start from here.
function offerInside(doorId) {
  if ($('inside').dataset.door === (doorId ?? '')) return;
  $('inside').dataset.door = doorId ?? '';
  const places = doorId ? insidePlaces(g, doorId).filter(n => shortestPath(g, doorId, n.id, state.options)) : [];
  $('inside').hidden = !places.length;
  $('insideList').replaceChildren(...places.map(n => el('button', { type: 'button', textContent: name(n), onclick: () => goInside(doorId, n.id) })));
}

function goInside(door, to) {
  state = start(g, door, to, { ...state.options, join: false });
  voice.reset();
  render();
  $('instruction').focus();
}

function announce(v) {
  const text = v.arrived ? `${t('arrived')}. ${name(v.node)}` : v.mode === 'vertical' ? T[lang].floorMove(v.turn,floorOf(v.to),v.connector) : `${t(v.turn)}. ${Math.round(v.distance)} ${t('metresTo')} ${name(v.to)}`;
  voice.announce({ key: v.arrived ? 'arrived' : `${v.to.id} ${state.i}`, turn: v.turn, blind: v.delta == null, text, lang });
}

const showOffline = () => setText('offline', t(offline));

function render() {
  const at = g.nodes.find(n => n.id === state.path[state.i]);
  const indoor = !state.joining && (leg(state) ? leg(state).mode !== 'outdoor' : hasLocal(at));
  const floorLabel=indoor?(floorOf(at)==='G'?t('searchGround'):T[lang].searchFloor(floorOf(at))):t('searchOutdoor');
  setText('mapFloor',floorLabel);
  $('map').setAttribute('aria-label',floorLabel);
  drawMap($('map'), g, { indoor, area: at.area, floor:floorOf(at), path: state.path, here: at.id, goal: state.to, pos });
  $('steps').replaceChildren(...steps(state).map(s => {
    const item = el('li', { className: s.done ? 'done' : '' }, s.mode === 'vertical' ? T[lang].floorMove(s.turn,floorOf(s.to),s.connector) : s.distance === null ? T[lang].goTo(name(s.to)) : T[lang].step(t(s.turn), Math.round(s.distance), name(s.to)));
    if (s.current) item.setAttribute('aria-current', 'step');
    return item;
  }));
  update();
}

function send(event) {
  const next = step(state, event);
  if (next === state) return false;
  const oldPoint = g.nodes.find(n => n.id === state.path[state.i]), nextPoint = g.nodes.find(n => n.id === next.path[next.i]);
  if (hasLocal(oldPoint) && hasLocal(nextPoint) && !sameFrame(oldPoint,nextPoint)) compass.resetIndoor();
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

function showWhere(text) {
  whereText = text;
  setText('where', whereText());
}

// Outdoors, GPS picks the start by itself. A sign link, or the visitor's own choice, always wins.
async function autoLocate() {
  if (params.has('at') || !g.nodes.some(hasGeo)) return;
  showWhere(() => t('locating'));
  const fix = await firstGoodFix();
  if (state || fromChosen || params.has('at')) return;
  const closest = fix && nearest(fix, chosen('to'), { allowUnverified: draft || g.demo });
  const gps = document.querySelector('input[name=from][value=gps]');
  if (!closest || measure(fix, closest).distance > 60 || !gps) return showWhere(() => t('scanHint'));
  gps.checked = true;
  showWhere(() => T[lang].near(name(closest), Math.round(fix.accuracy)));
}

// Reading a sign from the home screen: the way to be found indoors, where GPS cannot.
async function scanForStart() {
  if (stopScan) return stopScan();
  let camera = null, timer = null, stopped = false;
  stopScan = () => {
    stopped = true;
    stopScan = null;
    clearInterval(timer);
    camera?.getTracks().forEach(tr => tr.stop());
    $('scanView').hidden = true;
    $('scanSign').setAttribute('aria-pressed', 'false');
  };
  $('scanSign').setAttribute('aria-pressed', 'true');
  const view = $('scanView');
  try {
    const got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (stopped) return got.getTracks().forEach(tr => tr.stop());
    camera = got;
    view.srcObject = camera;
    view.hidden = false;
    await view.play();
  } catch {
    stopScan?.();
    return showWhere(() => t('noCam'));
  }
  if (stopped) return;
  timer = setInterval(() => {
    const found = readSign(view), node = found && g.nodes.find(n => n.id === found.id);
    if (!node) return;
    stopScan();
    startAt(node);
  }, 350);
}

// Same effect as opening the sign's link, without leaving the page.
function startAt(node) {
  const url = new URL(location.href);
  url.searchParams.set('at', node.id);
  history.replaceState(null, '', url);
  params.set('at', node.id);
  setText('homeStatus', '');
  $('from').replaceChildren();
  $('fromArea').replaceChildren();
  showWhere(() => T[lang].atSign(name(node), node.floor));
  paint();
}

async function begin() {
  stopScan?.();
  showWhere(() => '');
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
  $('inside').dataset.door = '';
  $('inside').hidden = true; // buttons from the previous walk must not survive
  render();
  $('instruction').focus();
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
  $('start').focus();
}

async function load() {
  if (draft) return JSON.parse(localStorage.getItem('uotnav.draft'));
  // The server's published graph; static hosting has no API and serves the file.
  const api = await fetch('api/graph', { cache: 'no-cache' }).catch(() => null);
  return (api?.ok ? api : await fetch('graph.json', { cache: 'no-cache' })).json();
}

for (const id of ['fromArea', 'toArea']) $(id).onchange = paint;
for (const id of ['from', 'fromArea']) $(id).addEventListener('change', () => { fromChosen = true; showWhere(() => ''); });
$('scanSign').onclick = scanForStart;
$('lang').onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('uotnav.lang', lang); paint(); };
$('start').onclick = async () => {
  // A second tap, or a scan, while GPS is searching would start two walks or leave the camera on.
  $('start').disabled = $('scanSign').disabled = true;
  try { await begin(); } finally {
    $('start').disabled = $('scanSign').disabled = false;
    if (!$('home').hidden && document.activeElement === document.body) $('start').focus();
  }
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
$('scanSign').disabled = !g;
if (g) autoLocate(); // not awaited: the visitor can choose while GPS searches
offline = await saveForOffline() ? 'saved' : 'unsaved';
showOffline();
