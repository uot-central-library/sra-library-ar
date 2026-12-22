import { cameraHeading, follow, norm, turnKind, validateOutdoor } from './core.mjs';

const $ = id => document.getElementById(id);
const draft = new URLSearchParams(location.search).get('draft') === '1';
const WORDS = { straight: 'للأمام · Straight', right: 'يميناً · Right', left: 'يساراً · Left', back: 'استدر · Turn around' };
let routes = [], route, fix = null, next = null, heading = null, lastMotion = 0, northOffset = null;
let stream = null, watch = null, timer = null;

// Android gives a north-referenced alpha; iOS gives webkitCompassHeading beside a relative alpha.
function onMotion(e) {
  let h = null;
  const yaw = cameraHeading(e.alpha, e.beta, e.gamma);
  if (Number.isFinite(e.webkitCompassHeading)) {
    // The compass is reliable with the phone tilted back; keep its offset for when it is upright.
    if (Math.abs(e.beta) < 60 && yaw !== null) northOffset = e.webkitCompassHeading - yaw;
    h = northOffset !== null && yaw !== null ? yaw + northOffset : e.webkitCompassHeading;
  } else if (e.absolute) h = yaw;
  if (h === null) return;
  heading = norm(h);
  lastMotion = Date.now();
  update();
}

const set = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

function update() {
  if (!route) return;
  let warning = '', delta = null;
  if (!fix) warning = 'بانتظار GPS · Waiting for GPS';
  else {
    const s = follow(route.points, fix, fix.accuracy, next);
    next = s.next;
    if (heading !== null && Date.now() - lastMotion < 3000) delta = norm(s.bearing - heading);
    set('instruction', s.arrived ? 'وصلت · You have arrived' : delta === null ? 'اتبع الخريطة · Follow the map' : WORDS[turnKind(delta)]);
    set('detail', s.arrived ? route.nameAr : `${Math.round(s.distance)} م للنقطة التالية، ${Math.round(s.remaining)} م للوصول (دقة GPS ±${Math.round(fix.accuracy)} م)`);
    if (s.arrived) delta = null;
    else if (fix.accuracy > 25) warning = 'إشارة GPS ضعيفة · Weak GPS';
    else if (s.offRoute) warning = 'ابتعدت عن المسار · Off route';
    else if (delta === null) warning = 'البوصلة غير متاحة · No compass';
    drawMap();
  }
  $('arrow').style.display = delta === null ? 'none' : '';
  if (delta !== null) $('arrow').style.setProperty('--turn', `${delta}deg`);
  $('warn').hidden = !warning;
  set('warn', warning);
}

function drawMap() {
  const k = Math.cos(route.points[0].lat * Math.PI / 180);
  const xy = p => ({ x: (p.lon - route.points[0].lon) * k * 111195, y: -(p.lat - route.points[0].lat) * 111195 });
  const pts = route.points.map(xy), me = fix && xy(fix), all = me ? [...pts, me] : pts;
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 20) * 0.1;
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, v] of Object.entries(attrs)) el.setAttribute(name, v);
    return el;
  };
  $('map').setAttribute('viewBox', `${Math.min(...xs) - pad} ${Math.min(...ys) - pad} ${Math.max(...xs) - Math.min(...xs) + 2 * pad} ${Math.max(...ys) - Math.min(...ys) + 2 * pad}`);
  $('map').replaceChildren(
    svg('polyline', { points: pts.map(p => `${p.x},${p.y}`).join(' ') }),
    svg('circle', { cx: pts.at(-1).x, cy: pts.at(-1).y, r: pad / 2, class: 'goal' }),
    ...(me ? [svg('circle', { cx: me.x, cy: me.y, r: pad / 2, class: 'here' })] : []),
  );
}

async function start() {
  route = routes.find(r => r.id === document.querySelector('input[name=dest]:checked')?.value);
  if (!route) return;
  $('home').hidden = true;
  $('guide').hidden = false;
  try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* reported as no compass */ }
  addEventListener('deviceorientationabsolute', onMotion);
  addEventListener('deviceorientation', onMotion);
  watch = navigator.geolocation.watchPosition(
    p => { fix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }; update(); },
    () => { fix = null; update(); set('warn', 'اسمح بالوصول للموقع · Allow location'); },
    { enableHighAccuracy: true, maximumAge: 1000 });
  timer = setInterval(update, 1000);
  update();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('video').srcObject = stream;
    await $('video').play();
  } catch { stream = null; }
}

function end() {
  stream?.getTracks().forEach(t => t.stop());
  navigator.geolocation.clearWatch(watch);
  clearInterval(timer);
  removeEventListener('deviceorientationabsolute', onMotion);
  removeEventListener('deviceorientation', onMotion);
  route = null; fix = null; next = null; heading = null; northOffset = null;
  $('guide').hidden = true;
  $('home').hidden = false;
}

$('start').onclick = start;
$('stop').onclick = end;

try {
  const raw = draft ? JSON.parse(localStorage.getItem('uotar.outdoor'))
    : await (await fetch('outdoor.json', { cache: 'no-cache' })).json();
  // Students only get routes someone has walked and confirmed.
  routes = validateOutdoor(raw).routes.filter(r => r.points.length >= 2 && (draft || r.verified));
  $('dest').replaceChildren(...routes.map((r, i) => {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'dest', value: r.id, checked: i === 0 });
    const label = document.createElement('label');
    label.append(input, `${r.nameAr} · ${r.nameEn}`);
    return label;
  }));
  if (draft) { $('banner').textContent = 'مسودة غير منشورة · Draft'; $('banner').hidden = false; }
  if (!routes.length) throw Error('none');
} catch {
  $('banner').textContent = 'لا يوجد مسار خارجي منشور بعد · No outdoor route published yet';
  $('banner').hidden = false;
  $('start').disabled = true;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
