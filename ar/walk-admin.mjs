import { validateOutdoor } from './core.mjs';

const KEY = 'uotar.outdoor';
const $ = id => document.getElementById(id);
const fresh = () => ({ id: `r${Date.now()}`, nameAr: 'المكتبة المركزية', nameEn: 'Central Library', verified: false, points: [] });
let data;
try { data = validateOutdoor(JSON.parse(localStorage.getItem(KEY))); } catch { data = { schema: 1, routes: [] }; }
if (!data.routes.length) data.routes.push(fresh());
let current = data.routes[0];

const map = L.map('osm').setView([33.3152, 44.3661], 12); // Baghdad; "go to my location" zooms in
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'origin',
}).addTo(map);
const layer = L.layerGroup().addTo(map);

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); $('status').textContent = `حُفظ. النقاط: ${current.points.length}`; }
  catch { $('status').textContent = 'تعذر الحفظ. نزّل الملف الآن.'; }
}

function render() {
  $('routes').replaceChildren(...data.routes.map(r => {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'route', checked: r === current });
    input.onchange = () => { current = r; render(); if (r.points.length) map.fitBounds(r.points.map(p => [p.lat, p.lon])); };
    const label = document.createElement('label');
    label.append(input, `${r.nameAr} (${r.points.length})`);
    return label;
  }));
  $('nameAr').value = current.nameAr;
  $('nameEn').value = current.nameEn;
  $('verified').checked = Boolean(current.verified);
  layer.clearLayers();
  const ll = current.points.map(p => [p.lat, p.lon]);
  L.polyline(ll).addTo(layer);
  ll.forEach(p => L.circleMarker(p, { radius: 6 }).addTo(layer));
}

// Any change to the geometry needs confirming again.
function edit(mutate) {
  mutate();
  current.verified = false;
  save();
  render();
}
const addPoint = (lat, lon) => edit(() => current.points.push({ lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) }));
map.on('click', e => addPoint(e.latlng.lat, e.latlng.wrap().lng));

const withPosition = use => navigator.geolocation.getCurrentPosition(use, () => { $('status').textContent = 'تعذر تحديد الموقع. اسمح بالوصول للموقع.'; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
$('here').onclick = () => withPosition(p => {
  const { latitude, longitude, accuracy } = p.coords;
  if (accuracy > 20) { $('status').textContent = `دقة GPS ضعيفة (±${Math.round(accuracy)} م). انتظر قليلاً وأعد المحاولة.`; return; }
  addPoint(latitude, longitude);
  map.setView([latitude, longitude], 19);
});
$('locate').onclick = () => withPosition(p => map.setView([p.coords.latitude, p.coords.longitude], 18));
$('undoPoint').onclick = () => edit(() => current.points.pop());
$('newRoute').onclick = () => { current = fresh(); data.routes.push(current); save(); render(); };
$('nameAr').onchange = () => { current.nameAr = $('nameAr').value; save(); render(); };
$('nameEn').onchange = () => { current.nameEn = $('nameEn').value; save(); render(); };
$('verified').onchange = () => { current.verified = $('verified').checked; save(); };
$('test').onclick = () => { location.href = 'walk.html?draft=1'; };
$('export').onclick = () => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'outdoor.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('import').onchange = async ev => {
  const file = ev.target.files[0];
  if (!file) return;
  try {
    const next = validateOutdoor(JSON.parse(await file.text()));
    data = next.routes.length ? next : { schema: 1, routes: [fresh()] };
    current = data.routes[0];
    save();
    render();
  } catch (e) { $('status').textContent = 'ملف غير صالح: ' + e.message; }
  ev.target.value = '';
};
render();
if (current.points.length) map.fitBounds(current.points.map(p => [p.lat, p.lon]));
