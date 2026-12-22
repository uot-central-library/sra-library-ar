import { emptyGraph, hasGeo, hasLocal, measure, sameFrame, validate } from './graph.mjs';
import { $, drawMap, el } from './ui.mjs';
import { createOutdoorMap } from './editor-outdoor.mjs';
import { createFloorPlan } from './editor-floor-plan.mjs';
import { drawPointPanel } from './editor-point-panel.mjs';
import { setupPublishing } from './editor-publishing.mjs';
import { setupQr } from './editor-qr.mjs';
import { createVideoSurvey } from './editor-video.mjs';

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
  const text = JSON.stringify(g);
  try { localStorage.setItem(KEY, text); return true; } catch { /* full: try again without the video draft */ }
  // Video thumbnails can be captured again; the map cannot.
  try { localStorage.removeItem('uotnav.video-survey.v1'); localStorage.setItem(KEY, text); return true; }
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

// Modules receive only the commands and state they need; the draft stays owned here.
const getGraph = () => g, getSelected = () => selected;
const setSelected = id => { selected = id; };
const outdoor = createOutdoorMap({ addNode, pick, status });
const floorPlan = createFloorPlan({ getGraph, getSelected, node, change, addNode, pick, status });

const videoSurvey = createVideoSurvey({ getGraph, change });

function render() {
  outdoor.render(g, selected, node);
  $('nodes').replaceChildren(...g.nodes.map(n => {
    const input = el('input', { type: 'radio', name: 'node', value: n.id, checked: n.id === selected });
    input.onchange = () => pick(n.id);
    return el('label', {}, input, `${n.nameAr} (${[hasGeo(n) && 'خارج', hasLocal(n) && 'داخل'].filter(Boolean).join(' + ')})`);
  }));
  $('demo').checked = Boolean(g.demo);
  $('link').setAttribute('aria-pressed', String(linking));
  drawPointPanel({ g, selected, node, change, newId, setSelected, render });
  floorPlan.render();
  videoSurvey.render();
  drawMap($('localMap'), g, { indoor: true, area: node(selected)?.area, here: selected });
}

function tab(indoor) {
  $('indoor').hidden = !indoor;
  $('outdoor').hidden = indoor;
  $('tabIn').setAttribute('aria-pressed', String(indoor));
  $('tabOut').setAttribute('aria-pressed', String(!indoor));
  if (!indoor) outdoor.invalidateSize();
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
// Starting the real map: clear the demo in one step. Undo brings it back.
$('fresh').onclick = () => {
  if (!confirm('مسح كل النقاط والمقاطع والبدء بخريطة فارغة؟ تقدر ترجعها بزر تراجع.')) return;
  if (change(d => { d.nodes = []; d.edges = []; delete d.areas; delete d.demo; })) { selected = null; linking = false; render(); }
};
$('import').onchange = async ev => {
  if (!ev.target.files[0]) return;
  try { replace(read(await ev.target.files[0].text())); } catch (e) { status('ملف غير صالح: ' + e.message); }
  ev.target.value = '';
};

await setupPublishing({ getGraph, replace, status, getBasis: () => basis, remember });
setupQr({ getGraph, node, status });
render();
outdoor.fit(g);
