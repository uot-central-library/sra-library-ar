import { layout, legsFromPixels, norm, validateRoute } from './core.mjs';

const KEY = 'uotar.draft', VERSIONS = 'uotar.versions';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const radio = (name, value, text, checked) => el('label', {}, el('input', { type: 'radio', name, value, checked }), ` ${text}`);
const status = text => { $('status').textContent = text; };

const blank = () => ({
  schema: 1, demo: false, version: 1, start: 'entrance', edges: [],
  nodes: [{ id: 'entrance', nameAr: 'مدخل المكتبة المركزية', nameEn: 'Central Library entrance', building: 'central-library', floor: 'G', qr: true, face: 0 }],
});

let data, past = [], future = [];
try { data = validateRoute(JSON.parse(localStorage.getItem(KEY))); } catch { data = blank(); }

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); }
  catch { status('تعذر الحفظ على الجهاز. نزّل الملف الآن.'); }
}

// Every change goes through here: validated, undoable, saved.
function change(mutate) {
  const before = JSON.stringify(data), next = JSON.parse(before);
  try {
    mutate(next);
    validateRoute(next);
  } catch (e) {
    status('لم يُطبّق التعديل: ' + e.message);
    render();
    return false;
  }
  past = [...past.slice(-49), before];
  future = [];
  data = next;
  persist();
  status('حُفظ');
  render();
  return true;
}

function step(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(data));
  data = JSON.parse(from.pop());
  persist();
  render();
}

const incoming = id => data.edges.find(e => e.to === id)?.bearing ?? 0;
const outgoing = id => data.edges.find(e => e.from === id)?.bearing ?? incoming(id);

function render() {
  const chosen = document.querySelector('input[name=from]:checked')?.value;
  const last = data.nodes.at(-1).id;
  $('from').replaceChildren(...data.nodes.map(n => radio('from', n.id, n.nameAr, n.id === (data.nodes.some(x => x.id === chosen) ? chosen : last))));
  const title = id => data.nodes.find(n => n.id === id).nameAr;

  $('edges').replaceChildren(...data.edges.map((e, i) => {
    const distance = el('input', { type: 'number', min: 0.5, step: 0.1, value: e.distance });
    distance.onchange = () => change(d => { d.edges[i].distance = Number(distance.value); d.edges[i].verified = false; });
    const bearing = el('input', { type: 'number', step: 1, value: Math.round(e.bearing) });
    bearing.onchange = () => change(d => { d.edges[i].bearing = Number(bearing.value); d.edges[i].verified = false; });
    const verified = el('input', { type: 'checkbox', checked: Boolean(e.verified) });
    verified.onchange = () => change(d => { d.edges[i].verified = verified.checked; });
    return el('div', { className: 'item' },
      el('strong', {}, `${title(e.from)} ← ${title(e.to)}`),
      el('label', {}, 'المسافة (م) ', distance),
      el('label', {}, 'اتجاه المقطع بالدرجات (مع عقارب الساعة) ', bearing),
      el('label', {}, verified, ' مؤكد بالقياس'));
  }));

  $('nodes').replaceChildren(...data.nodes.map((n, i) => {
    const field = key => {
      const input = el('input', { value: n[key], maxLength: 80 });
      input.onchange = () => change(d => { d.nodes[i][key] = input.value; });
      return input;
    };
    const rel = norm((n.face ?? outgoing(n.id)) - outgoing(n.id));
    const faces = el('div', { className: 'choices' }, ...[['0', 'أمام'], ['90', 'يمين'], ['-90', 'يسار'], ['-180', 'خلف']]
      .map(([v, text]) => radio(`face-${n.id}`, v, text, Math.abs(norm(rel - v)) < 45)));
    faces.onchange = ev => change(d => { d.nodes[i].face = norm(outgoing(n.id) + Number(ev.target.value)); });
    const goal = el('input', { type: 'checkbox', checked: Boolean(n.destination) });
    goal.onchange = () => change(d => { d.nodes[i].destination = goal.checked; });
    // Only a leaf can be removed, so the rest of the route never loses its position.
    const remove = el('button', { type: 'button', textContent: 'حذف', disabled: i === 0 || data.edges.filter(e => e.from === n.id || e.to === n.id).length > 1 });
    remove.onclick = () => change(d => {
      d.nodes.splice(i, 1);
      d.edges = d.edges.filter(e => e.from !== n.id && e.to !== n.id);
    });
    return el('div', { className: 'item' },
      el('label', {}, 'الاسم بالعربية ', field('nameAr')),
      el('label', {}, 'الاسم بالإنكليزية ', field('nameEn')),
      el('fieldset', {}, el('legend', {}, 'مقابل الملصق'), faces),
      el('label', {}, goal, ' وجهة'),
      remove);
  }));

  drawMap();
  drawVersions();
}

function drawMap() {
  const pos = layout(data), pts = [...pos.values()];
  const xs = pts.map(p => p.x), ys = pts.map(p => -p.y);
  const pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 4) * 0.12;
  const svg = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  $('map').setAttribute('viewBox', `${Math.min(...xs) - pad} ${Math.min(...ys) - pad} ${Math.max(...xs) - Math.min(...xs) + 2 * pad} ${Math.max(...ys) - Math.min(...ys) + 2 * pad}`);
  $('map').replaceChildren(
    ...data.edges.map(e => svg('polyline', { points: [e.from, e.to].map(id => `${pos.get(id).x},${-pos.get(id).y}`).join(' ') })),
    ...data.nodes.map((n, i) => svg('circle', { cx: pos.get(n.id).x, cy: -pos.get(n.id).y, r: pad / 3, class: i === 0 ? 'here' : '' })),
  );
}

const versions = () => { try { return JSON.parse(localStorage.getItem(VERSIONS)) || []; } catch { return []; } };

function drawVersions() {
  $('versions').replaceChildren(el('legend', {}, 'النسخ المحفوظة'), ...versions().map(v => {
    const b = el('button', { type: 'button', textContent: `استرجاع النسخة ${v.data.version} (${v.savedAt.slice(0, 16).replace('T', ' ')})` });
    b.onclick = () => change(d => { Object.assign(d, v.data, { version: d.version }); });
    return b;
  }));
}

function snapshot() {
  try {
    localStorage.setItem(VERSIONS, JSON.stringify([{ savedAt: new Date().toISOString(), data }, ...versions()].slice(0, 20)));
    change(d => { d.version += 1; });
  } catch { status('تعذر حفظ النسخة. نزّل الملف.'); }
}

$('add').onsubmit = ev => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const from = f.get('from');
  let n = data.nodes.length;
  while (data.nodes.some(x => x.id === `p${n}`)) n++;
  const id = `p${n}`, bearing = norm(incoming(from) + Number(f.get('turn')));
  const ok = change(d => {
    // The first leg out of the entrance defines which way its sign is read.
    const source = d.nodes.find(x => x.id === from);
    if (!d.edges.some(e => e.from === from)) source.face = bearing;
    d.nodes.push({ id, nameAr: f.get('nameAr').trim(), nameEn: f.get('nameEn').trim(), floor: f.get('floor'), building: f.get('building'), qr: true, face: bearing, destination: f.has('destination') });
    d.edges.push({ from, to: id, distance: Number(f.get('distance')), bearing, verified: f.has('verified') });
  });
  // Clear the chooser first so the next point continues from the one just added.
  if (ok) { ev.target.reset(); $('from').replaceChildren(); render(); }
};

$('undo').onclick = () => step(past, future);
$('redo').onclick = () => step(future, past);
$('saveVersion').onclick = snapshot;
$('export').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'route.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('test').onclick = () => { location.href = 'index.html?draft=1'; };
$('import').onchange = async ev => {
  const file = ev.target.files[0];
  if (!file) return;
  try {
    const next = validateRoute(JSON.parse(await file.text()));
    change(d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, next); });
  } catch (e) { status('ملف غير صالح: ' + e.message); }
  ev.target.value = '';
};

// Video only proposes a distance (time x walking speed). It never marks anything verified.
let segmentStart = null;
$('videoFile').onchange = ev => { if (ev.target.files[0]) $('clip').src = URL.createObjectURL(ev.target.files[0]); };
$('markStart').onclick = () => { segmentStart = $('clip').currentTime; $('proposal').textContent = `البداية ${segmentStart.toFixed(1)} ث`; };
$('markEnd').onclick = () => {
  const seconds = $('clip').currentTime - segmentStart, metres = seconds * Number($('speed').value);
  if (segmentStart === null || !(metres >= 0.5)) { $('proposal').textContent = 'حدّد البداية أولاً ثم نهاية بعدها.'; return; }
  const form = $('add').elements;
  form.distance.value = metres.toFixed(1);
  form.verified.checked = false;
  $('proposal').textContent = `تقدير غير مؤكد: ${metres.toFixed(1)} م. قِس المسافة في المكان قبل تعليمها "مؤكدة".`;
};

// Draw on a floor plan: two scale taps, then the path taps. Replaces the draft route (undo restores it).
let planImage = null, scalePts = [], pathPts = [];
function drawPlan() {
  const c = $('plan');
  if (!planImage) return;
  c.width = planImage.naturalWidth;
  c.height = planImage.naturalHeight;
  const g = c.getContext('2d'), r = Math.max(c.width, c.height) / 120;
  g.drawImage(planImage, 0, 0);
  for (const [pts, colour] of [[scalePts, 'red'], [pathPts, 'blue']]) {
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = r / 2;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
    for (const p of pts) { g.beginPath(); g.arc(p.x, p.y, r, 0, 2 * Math.PI); g.fill(); }
  }
  $('planStatus').textContent = scalePts.length < 2 ? `اضغط نقطتي المقياس (${scalePts.length}/2)` : `نقاط المسار: ${pathPts.length}`;
}
$('planFile').onchange = ev => {
  const file = ev.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => { planImage = img; scalePts = []; pathPts = []; drawPlan(); };
  img.src = URL.createObjectURL(file);
};
$('plan').onclick = ev => {
  if (!planImage) return;
  const box = $('plan').getBoundingClientRect();
  const p = { x: (ev.clientX - box.left) * $('plan').width / box.width, y: (ev.clientY - box.top) * $('plan').height / box.height };
  (scalePts.length < 2 ? scalePts : pathPts).push(p);
  drawPlan();
};
$('planUndo').onclick = () => { (pathPts.length ? pathPts : scalePts).pop(); drawPlan(); };
$('planBuild').onclick = () => {
  const metres = Number($('planMetres').value);
  const pixels = scalePts.length === 2 ? Math.hypot(scalePts[1].x - scalePts[0].x, scalePts[1].y - scalePts[0].y) : 0;
  if (!(metres > 0 && pixels > 0 && pathPts.length >= 2)) { $('planStatus').textContent = 'يلزم: نقطتا المقياس، المسافة بينهما، ونقطتا مسار على الأقل.'; return; }
  const legs = legsFromPixels(pathPts, metres / pixels);
  change(d => {
    const start = { ...d.nodes[0], face: legs[0].bearing };
    d.demo = false;
    d.start = start.id;
    d.nodes = [start, ...legs.map((leg, i) => {
      const last = i === legs.length - 1;
      return { id: `p${i + 1}`, nameAr: last ? 'غرفة الخدمات' : `نقطة ${i + 1}`, nameEn: last ? 'Services Room' : `Point ${i + 1}`, building: start.building, floor: start.floor, qr: true, face: leg.bearing, destination: last };
    })];
    d.edges = legs.map((leg, i) => ({ from: d.nodes[i].id, to: d.nodes[i + 1].id, ...leg, verified: false }));
  });
};

$('base').value = localStorage.getItem('uotar.base') || new URL('index.html', location.href).href;
$('makeQr').onclick = () => {
  let base;
  try { base = new URL($('base').value); } catch { status('اكتب عنواناً صحيحاً.'); return; }
  localStorage.setItem('uotar.base', base.href);
  if (base.protocol !== 'https:') status('تنبيه: العنوان ليس HTTPS، لن تعمل الكاميرا على هواتف الطلاب. لا تطبع هذه الملصقات.');
  $('sheets').replaceChildren(...data.nodes.filter(n => n.qr).map(n => {
    const url = new URL(base);
    url.searchParams.set('at', n.id);
    const qr = qrcode(0, 'M');
    qr.addData(url.href);
    qr.make();
    const sheet = el('div', { className: 'sheet' });
    sheet.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // library output of an app-built URL
    sheet.prepend(el('h2', {}, n.nameAr), el('p', { dir: 'ltr' }, n.nameEn));
    sheet.append(el('p', {}, 'امسح الرمز لبدء الإرشاد · Scan to start guidance'));
    sheet.dataset.url = url.href;
    return sheet;
  }));
};
$('print').onclick = () => print();

render();
