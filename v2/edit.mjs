import { emptyGraph, hasGeo, hasLocal, measure, norm, sameFrame, validate } from './graph.mjs';
import { $, drawMap, el } from './ui.mjs';
import { moveToArea } from './places.mjs';
import { githubPublisher, pagesTarget, serverPublisher } from './publish.mjs';

const KEY = 'uotnav.draft';
const status = text => { $('status').textContent = text; };
const read = text => validate(JSON.parse(text));

let g, past = [], future = [], selected = null, linking = false;
try { g = read(localStorage.getItem(KEY)); }
catch {
  g = await fetch('graph.json', { cache: 'no-cache' }).then(r => r.json()).then(validate).catch(emptyGraph);
  try { localStorage.setItem('uotnav.basis', JSON.stringify(g)); } catch { /* asked again at publish */ }
}
selected = g.nodes.at(-1)?.id ?? null;

const node = (id, graph = g) => graph.nodes.find(n => n.id === id);
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(g)); return true; }
  catch { status('تعذر الحفظ على الجهاز. نزّل الملف الآن.'); return false; }
}
// The published map this draft was built from: publishing over anything else needs a yes.
const BASIS = 'uotnav.basis';
// Held per tab, so another tab publishing does not silently move this draft's basis.
let basis = null;
try { basis = localStorage.getItem(BASIS); } catch { /* asked again at publish */ }
const remember = graph => {
  basis = JSON.stringify(graph);
  try { localStorage.setItem(BASIS, basis); } catch { /* asked again at publish */ }
};

// Every edit goes through here: validated, undoable, saved.
function change(mutate) {
  const before = JSON.stringify(g), next = JSON.parse(before);
  try { mutate(next); validate(next); }
  catch (e) { status('لم يُطبّق: ' + e.message); render(); return false; }
  past = [...past.slice(-49), before];
  future = [];
  g = next;
  if (save()) status('حُفظ');
  render();
  return true;
}
function travel(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(g));
  g = JSON.parse(from.pop());
  if (!node(selected)) selected = g.nodes.at(-1)?.id ?? null;
  save();
  render();
}

// Never reused: a printed sign must not come to mean another place.
const newId = () => `n${[...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('')}`;
const connect = (graph, a, b) => {
  if (!a || a === b || graph.edges.some(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return;
  graph.edges.push({ a, b, verified: false });
  // Without a facing a sign cannot set the arrow. Default: the student walks toward it, on the wall ahead.
  const from = node(a, graph), to = node(b, graph);
  if (sameFrame(from, to)) {
    const bearing = Math.round(measure(from, to).bearing);
    from.face ??= bearing;
    to.face ??= bearing;
  }
};

// A new point hangs off the selected one when they share a frame.
function addNode(position, building) {
  let id;
  const ok = change(d => {
    id = newId();
    const from = node(selected, d);
    // An indoor point belongs to its neighbour's building; an outdoor one is campus until told otherwise.
    const area = hasLocal(position) ? building : undefined;
    d.nodes.push({ id, nameAr: `نقطة ${d.nodes.length + 1}`, nameEn: `Point ${d.nodes.length + 1}`, area, ...position });
    if (from && (hasLocal(position) ? hasLocal(from) && from.area === area : hasGeo(from))) connect(d, selected, id);
  });
  if (ok) { selected = id; render(); }
}

function pick(id) {
  if (linking && selected && selected !== id) {
    change(d => connect(d, selected, id));
    linking = false;
  }
  selected = id;
  render();
}

// Outdoor map.
const map = L.map('osm').setView([33.3152, 44.3661], 12);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'origin' }).addTo(map);
const layer = L.layerGroup().addTo(map);
const round = v => Number(v.toFixed(6));
map.on('click', e => addNode({ lat: round(e.latlng.lat), lon: round(e.latlng.wrap().lng) }));

const position = use => navigator.geolocation.getCurrentPosition(use, () => status('تعذر تحديد الموقع.'), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
$('here').onclick = () => position(p => {
  if (p.coords.accuracy > 20) return status(`دقة GPS ضعيفة (±${Math.round(p.coords.accuracy)} م). أعد المحاولة.`);
  addNode({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) });
  map.setView([p.coords.latitude, p.coords.longitude], 19);
});
$('locate').onclick = () => position(p => map.setView([p.coords.latitude, p.coords.longitude], 18));

// Floor plan: two scale taps, then the door, then the corridor. x/y are metres from the door.
let image = null, scale = [], anchor = null;
// Read from the point itself: it can be moved to another building, or the move undone.
const planArea = () => node(anchor?.id)?.area;
const pixelsPerMetre = () => (scale.length === 2 && Number($('metres').value) > 0 ? Math.hypot(scale[1].x - scale[0].x, scale[1].y - scale[0].y) / Number($('metres').value) : 0);
const toPixel = n => ({ x: anchor.px + (n.x - anchor.x) * pixelsPerMetre(), y: anchor.py - (n.y - anchor.y) * pixelsPerMetre() });

function drawPlan() {
  if (!image) return;
  const c = $('plan');
  c.width = image.naturalWidth;
  c.height = image.naturalHeight;
  const ctx = c.getContext('2d'), r = Math.max(c.width, c.height) / 120;
  ctx.drawImage(image, 0, 0);
  ctx.lineWidth = r / 2;
  const dot = (p, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill(); };
  scale.forEach(p => dot(p, 'red'));
  if (anchor && pixelsPerMetre()) {
    ctx.strokeStyle = 'blue';
    for (const e of g.edges) {
      const a = node(e.a), b = node(e.b);
      if (!sameFrame(a, b) || a.area !== planArea()) continue;
      const [p, q] = [toPixel(a), toPixel(b)];
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    g.nodes.filter(n => hasLocal(n) && n.area === planArea()).forEach(n => dot(toPixel(n), n.id === selected ? 'orange' : 'blue'));
  }
  $('planStatus').textContent = scale.length < 2 ? `اضغط نقطتي المقياس (${scale.length}/2)` : !pixelsPerMetre() ? 'اكتب المسافة بين نقطتي المقياس' : !anchor ? 'حدد باب المكتبة (أو نقطة داخلية) ثم اضغط موقعها على المخطط' : 'اضغط لإضافة نقطة';
}
$('planFile').onchange = ev => {
  if (!ev.target.files[0]) return;
  const img = new Image();
  img.onload = () => { image = img; scale = []; anchor = null; drawPlan(); };
  img.src = URL.createObjectURL(ev.target.files[0]);
};
$('metres').oninput = drawPlan;
$('plan').onclick = ev => {
  if (!image) return;
  const box = $('plan').getBoundingClientRect();
  const p = { x: (ev.clientX - box.left) * $('plan').width / box.width, y: (ev.clientY - box.top) * $('plan').height / box.height };
  if (scale.length < 2) { scale.push(p); return drawPlan(); }
  const ppm = pixelsPerMetre(), chosen = node(selected);
  if (!ppm) return drawPlan();
  if (!anchor) {
    // Tie the drawing to a point that already exists, normally the door.
    if (!chosen) return status('حدد نقطة من القائمة أولاً.');
    const local = hasLocal(chosen) ? { x: chosen.x, y: chosen.y } : { x: 0, y: 0 };
    anchor = { px: p.x, py: p.y, ...local, id: chosen.id };
    if (!hasLocal(chosen)) change(d => Object.assign(node(selected, d), local, { floor: 'G' }));
    return drawPlan();
  }
  const hit = g.nodes.filter(n => hasLocal(n) && n.area === planArea()).find(n => Math.hypot(toPixel(n).x - p.x, toPixel(n).y - p.y) < Math.max($('plan').width, image.naturalHeight) / 40);
  if (hit) return pick(hit.id);
  const metres = v => Math.round(v * 10) / 10;
  addNode({ x: metres(anchor.x + (p.x - anchor.px) / ppm), y: metres(anchor.y - (p.y - anchor.py) / ppm), floor: 'G', qr: true }, planArea());
};

// Which building a point belongs to. Area ids are permanent, like node ids.
function areaPicker(n) {
  const move = id => change(d => moveToArea(d, n.id, id || undefined));
  const options = [{ id: '', nameAr: 'خارج المباني (الحرم)' }, ...(g.areas ?? [])].map(a => {
    const input = el('input', { type: 'radio', name: 'area', value: a.id, checked: (n.area ?? '') === a.id });
    input.onchange = () => move(a.id);
    return el('label', {}, input, a.nameAr);
  });
  const add = el('button', { type: 'button', textContent: 'مبنى أو مجموعة جديدة' });
  add.onclick = () => {
    const nameAr = prompt('اسم المبنى بالعربية (مثلاً: كلية الهندسة)')?.trim();
    const nameEn = nameAr && prompt('الاسم بالإنكليزية')?.trim();
    if (!nameEn) return;
    change(d => {
      const id = `a${newId()}`;
      (d.areas ??= []).push({ id, nameAr, nameEn });
      moveToArea(d, n.id, id);
    });
  };
  return el('fieldset', {}, el('legend', {}, 'المبنى'), el('div', { className: 'pick' }, ...options), add);
}

function drawSelected() {
  const n = node(selected);
  if (!n) return $('selected').replaceChildren();
  const set = (key, value) => change(d => { node(n.id, d)[key] = value; });
  const text = (label, key) => {
    const input = el('input', { value: n[key], maxLength: 80, name: key });
    input.onchange = () => set(key, input.value);
    return el('label', {}, label, input);
  };
  const flag = (label, key) => {
    const input = el('input', { type: 'checkbox', checked: Boolean(n[key]), name: key });
    input.onchange = () => set(key, input.checked);
    return el('label', {}, input, label);
  };
  const face = el('input', { type: 'number', step: 1, value: n.face ?? '', name: 'face' });
  face.onchange = () => set('face', face.value === '' ? null : Number(face.value));
  // Facing is offered as "toward a neighbour", which is easier than degrees.
  const neighbours = g.edges.filter(e => e.a === n.id || e.b === n.id).map(e => ({ e, other: node(e.a === n.id ? e.b : e.a) }));
  const toward = neighbours.filter(({ other }) => sameFrame(n, other)).map(({ other }) => {
    const b = el('button', { type: 'button', textContent: `الطالب يواجه: ${other.nameAr}` });
    b.onclick = () => set('face', Math.round(measure(n, other).bearing));
    return b;
  });
  const edges = neighbours.map(({ e, other }) => {
    const same = x => (x.a === e.a && x.b === e.b);
    const toggle = (label, key) => {
      const input = el('input', { type: 'checkbox', checked: Boolean(e[key]), name: key });
      input.onchange = () => change(d => { d.edges.find(same)[key] = input.checked; });
      return el('label', {}, input, label);
    };
    const cut = el('button', { type: 'button', textContent: 'فك الربط' });
    cut.onclick = () => change(d => { d.edges = d.edges.filter(x => !same(x)); });
    return el('div', { className: 'item' }, el('strong', {}, `${other.nameAr} (${measure(n, other).distance.toFixed(1)} م)`), toggle('مؤكد بالمشي والقياس', 'verified'), toggle('مغلق', 'closed'), toggle('درج', 'stairs'), cut);
  });
  const remove = el('button', { type: 'button', textContent: 'حذف النقطة' });
  remove.onclick = () => {
    const near = neighbours[0]?.other.id ?? null;
    if (change(d => { d.nodes = d.nodes.filter(x => x.id !== n.id); d.edges = d.edges.filter(e => e.a !== n.id && e.b !== n.id); })) { selected = near; render(); }
  };
  $('selected').replaceChildren(el('h2', {}, 'النقطة المحددة'), text('الاسم بالعربية', 'nameAr'), text('الاسم بالإنكليزية', 'nameEn'),
    areaPicker(n), flag('مكان يختاره الطالب (بداية أو وجهة)', 'place'), flag('لها ملصق QR', 'qr'),
    el('label', {}, 'اتجاه وجه الطالب مقابل الملصق (درجة على المخطط)', face), el('div', { className: 'row' }, ...toward), ...edges, remove);
}

function render() {
  layer.clearLayers();
  for (const e of g.edges) {
    const a = node(e.a), b = node(e.b);
    if (hasGeo(a) && hasGeo(b)) L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { dashArray: e.verified ? null : '6 6' }).addTo(layer);
  }
  for (const n of g.nodes.filter(hasGeo)) {
    L.circleMarker([n.lat, n.lon], { radius: n.id === selected ? 10 : 6, color: n.id === selected ? 'orange' : 'blue', bubblingMouseEvents: false }).on('click', () => pick(n.id)).addTo(layer);
  }
  $('nodes').replaceChildren(...g.nodes.map(n => {
    const input = el('input', { type: 'radio', name: 'node', value: n.id, checked: n.id === selected });
    input.onchange = () => pick(n.id);
    return el('label', {}, input, `${n.nameAr} (${[hasGeo(n) && 'خارج', hasLocal(n) && 'داخل'].filter(Boolean).join(' + ')})`);
  }));
  $('demo').checked = Boolean(g.demo);
  $('link').setAttribute('aria-pressed', String(linking));
  drawSelected();
  drawPlan();
  drawMap($('localMap'), g, { indoor: true, area: node(selected)?.area, here: selected });
}

function tab(indoor) {
  $('indoor').hidden = !indoor;
  $('outdoor').hidden = indoor;
  $('tabIn').setAttribute('aria-pressed', String(indoor));
  $('tabOut').setAttribute('aria-pressed', String(!indoor));
  if (!indoor) map.invalidateSize();
}
$('tabIn').onclick = () => tab(true);
$('tabOut').onclick = () => tab(false);
$('undo').onclick = () => travel(past, future);
$('redo').onclick = () => travel(future, past);
$('link').onclick = () => { linking = !linking; render(); };
$('unselect').onclick = () => { selected = null; linking = false; render(); };
$('demo').onchange = () => change(d => { d.demo = $('demo').checked; });
$('test').onclick = () => { location.href = 'index.html?draft=1'; };
$('export').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(g, null, 2)], { type: 'application/json' })), download: 'graph.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function replace(next) {
  if (change(d => { Object.assign(d, next); })) { selected = g.nodes.at(-1)?.id ?? null; render(); }
}
$('import').onchange = async ev => {
  if (!ev.target.files[0]) return;
  try { replace(read(await ev.target.files[0].text())); } catch (e) { status('ملف غير صالح: ' + e.message); }
  ev.target.value = '';
};

// Publishing: our server when it answers, otherwise straight to the GitHub Pages repository.
const hasServer = (await fetch('api/graph', { cache: 'no-store' }).catch(() => null))?.ok;
const target = hasServer ? null : pagesTarget(location.href);
const publisher = hasServer ? serverPublisher() : target && githubPublisher(target);
$('server').hidden = !publisher;
if (target) {
  $('secretLabel').textContent = `مفتاح GitHub (للمستودع ${target.repo} فقط)`;
  $('tokenHelp').hidden = false;
  $('password').autocomplete = 'off';
}
// One publishing action at a time: a double tap must not publish and roll back at once.
let busy = false;
const guard = action => async () => {
  if (busy) return;
  busy = true;
  try { await action(); } catch (e) { status(e.message); } finally { busy = false; }
};
const later = () => (target ? ' يظهر للطلاب خلال دقائق.' : '');
async function versions() {
  $('versions').replaceChildren(...(await publisher.history()).map(v => {
    const b = el('button', { type: 'button', textContent: `رجوع للنسخة ${v.label}` });
    b.onclick = guard(async () => {
      await publisher.restore(v.id);
      // The draft no longer matches what is live, so the next publish will ask.
      status('نُشرت النسخة القديمة من جديد.' + later());
      await versions();
    });
    return b;
  }));
}
$('login').onclick = guard(async () => {
  await publisher.signIn($('password').value);
  $('password').value = '';
  $('publish').disabled = false;
  status('تم الدخول');
  await versions();
});
// What a student would miss, said before it goes live.
function problems() {
  const found = [];
  const unverified = g.edges.filter(e => !e.verified).length;
  if (!g.demo && unverified) found.push(`${unverified} مقطع غير مؤكد لن يظهر للطلاب.`);
  const mute = g.nodes.filter(n => n.qr && hasLocal(n) && n.face == null).map(n => n.nameAr);
  if (mute.length) found.push(`ملصقات بلا اتجاه (لن يظهر السهم عندها): ${mute.join('، ')}.`);
  return found;
}
$('publish').onclick = guard(async () => {
  const live = JSON.stringify(await publisher.load());
  const found = problems();
  if (live !== basis) found.unshift('الخريطة المنشورة تغيّرت أو لم تُحمَّل في هذه المسودة. النشر سيستبدلها.');
  if (found.length && !confirm(`${found.join('\n')}\n\nنشر رغم ذلك؟`)) return status('لم يُنشر.');
  const sent = structuredClone(g); // edits made while uploading are not part of this publish
  await publisher.publish(sent);
  remember(sent);
  status('تم النشر.' + later());
  await versions();
});
$('pull').onclick = guard(async () => {
  const live = await publisher.load();
  replace(live);
  remember(live);
  status('حُمّلت الخريطة المنشورة. التراجع يعيد مسودتك.');
});

$('base').value = localStorage.getItem('uotnav.base') || new URL('index.html', location.href).href;
// The neighbour closest to the facing direction, so whoever mounts the sign needs no degrees.
function facingName(n) {
  const near = g.edges.filter(e => e.a === n.id || e.b === n.id).map(e => node(e.a === n.id ? e.b : e.a)).filter(o => sameFrame(n, o))
    .map(o => ({ o, off: Math.abs(norm(measure(n, o).bearing - n.face)) })).sort((x, y) => x.off - y.off)[0];
  if (!near) return `${n.face}°`;
  return near.off < 45 ? near.o.nameAr : near.off > 135 ? `عكس ${near.o.nameAr}` : `${n.face}° على المخطط`;
}
$('makeQr').onclick = () => {
  let base;
  try { base = new URL($('base').value); } catch { return status('اكتب عنواناً صحيحاً.'); }
  localStorage.setItem('uotnav.base', base.href);
  if (base.protocol !== 'https:') status('تنبيه: العنوان ليس HTTPS. لن تعمل الكاميرا على هواتف الطلاب.');
  $('sheets').replaceChildren(...g.nodes.filter(n => n.qr).map(n => {
    const url = new URL(base);
    url.searchParams.set('at', n.id);
    const qr = qrcode(0, 'M');
    qr.addData(url.href);
    qr.make();
    const sheet = el('div', { className: 'sheet' });
    sheet.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // library output of an app-built URL
    sheet.prepend(el('h2', {}, n.nameAr), el('p', { dir: 'ltr' }, n.nameEn));
    if (hasLocal(n) && n.face != null) sheet.append(el('p', { className: 'mount' }, `للتعليق: من يقرأ الملصق يكون وجهه باتجاه ${facingName(n)}.`));
    sheet.dataset.url = url.href;
    return sheet;
  }));
};
$('print').onclick = () => print();

render();
const geo = g.nodes.filter(hasGeo);
if (geo.length) map.fitBounds(geo.map(n => [n.lat, n.lon]), { maxZoom: 18 });
