import { emptyGraph, floorOf, hasGeo, hasLocal, measure, sameFrame, validate, verticalBetween } from './graph.mjs';
import { $, drawMap, el } from './ui.mjs';
import { createOutdoorMap } from './editor-outdoor.mjs';
import { createFloorPlan } from './editor-floor-plan.mjs';
import { drawPointPanel } from './editor-point-panel.mjs';
import { setupPublishing } from './editor-publishing.mjs';
import { setupQr } from './editor-qr.mjs';
import { setupLibrary } from './editor-library.mjs';
import { createVideoSurvey } from './editor-video.mjs';

const KEY = 'uotnav.draft';
const status = text => { $('status').textContent = text; };
const read = text => validate(JSON.parse(text));

let g, past = [], future = [], selected = null, linking = false;
try { g = read(localStorage.getItem(KEY)); }
catch {
  // A draft this version cannot read is kept aside before anything overwrites it.
  try { const old = localStorage.getItem(KEY); if (old) localStorage.setItem(KEY + '.unreadable', old); } catch { /* storage unavailable */ }
  g = await fetch('graph.json', { cache: 'no-cache' }).then(r => r.json()).then(validate).catch(emptyGraph);
  try { localStorage.setItem('uotnav.basis', JSON.stringify(g)); } catch { /* asked again at publish */ }
}
selected = g.nodes.at(-1)?.id ?? null;
let floorArea = g.nodes.find(n=>n.id===selected)?.area, currentFloor = floorOf(g.nodes.find(n=>n.id===selected) ?? {});
const extraFloors = new Map();
const indoorActive = () => !$('indoor').hidden;
const onFloor = n => n.area === floorArea && floorOf(n) === currentFloor && (hasLocal(n) || currentFloor === 'G');
function floorOptions() {
  $('floorAreaSelect').replaceChildren(...[{id:'',nameAr:'الحرم'},...(g.areas??[])].map(area=>el('option',{value:area.id,textContent:area.nameAr})));
  $('floorAreaSelect').value=floorArea??'';
  const floors = new Set(['G', ...g.nodes.filter(n=>n.area===floorArea&&hasLocal(n)).map(floorOf), ...(extraFloors.get(floorArea)??[]),currentFloor]);
  $('floorSelect').replaceChildren(...[...floors].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(floor=>el('option',{value:floor,textContent:floor==='G'?'الأرضي':floor})));
  $('floorSelect').value=currentFloor;
}
function switchFloor(floor) {
  currentFloor=floor;
  selected=g.nodes.find(onFloor)?.id??null;
  linking=false;render();
}
$('floorAreaSelect').onchange=()=>{floorArea=$('floorAreaSelect').value||undefined;switchFloor('G');};
$('floorSelect').onchange=()=>switchFloor($('floorSelect').value);
$('addFloor').onclick=()=>{
  const value=prompt('رقم الطابق (مثلاً 1، أو -1 للقبو)')?.trim();
  if(!value)return;
  if(!/^-?\d{1,3}$/.test(value))return status('اكتب رقم طابق صحيحاً.');
  const floor=Number(value)===0?'G':String(Number(value));
  if(!extraFloors.has(floorArea))extraFloors.set(floorArea,new Set());
  extraFloors.get(floorArea).add(floor);
  switchFloor(floor);
};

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
  if (!node(selected)) selected = indoorActive()?g.nodes.find(onFloor)?.id??null:g.nodes.at(-1)?.id??null;
  save();
  render();
}

// Never reused: a printed sign must not come to mean another place.
const newId = () => `n${[...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('')}`;
const connect = (graph, a, b) => {
  if (!a || a === b || graph.edges.some(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return;
  const from = node(a, graph), to = node(b, graph);
  if (verticalBetween(from,to)) throw Error('استخدم ربط درج أو مصعد لتغيير الطابق.');
  graph.edges.push({ a, b, verified: false });
  // Without a facing a sign cannot set the arrow. Default: the student walks toward it, on the wall ahead.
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
    if (from && (hasLocal(position) ? sameFrame(from,node(id,d)) : hasGeo(from))) connect(d, selected, id);
  });
  if (ok) { selected = id; render(); return id; }
}

function pick(id) {
  if (linking && selected && selected !== id) {
    change(d => connect(d, selected, id));
    linking = false;
  }
  selected = id;
  if(indoorActive() && node(id)){floorArea=node(id).area;currentFloor=floorOf(node(id));}
  render();
}

// Modules receive only the commands and state they need; the draft stays owned here.
const getGraph = () => g, getSelected = () => selected;
const setSelected = id => { selected = indoorActive() && node(id) && !onFloor(node(id)) ? null : id; };
const outdoor = createOutdoorMap({ addNode, pick, status });
const floorPlan = createFloorPlan({ getGraph, getSelected, node, change, addNode, pick, status, getFloor:()=>currentFloor, getArea:()=>floorArea });

const videoSurvey = createVideoSurvey({ getGraph, change });

function render() {
  outdoor.render(g, selected, node);
  if (indoorActive() && node(selected)) floorArea=node(selected).area;
  floorOptions();
  $('nodes').replaceChildren(...g.nodes.filter(n=>!indoorActive()||onFloor(n)).map(n => {
    const input = el('input', { type: 'radio', name: 'node', value: n.id, checked: n.id === selected });
    input.onchange = () => pick(n.id);
    return el('label', {}, input, `${n.signSeen ? '✓ ' : ''}${n.nameAr} (${[hasGeo(n) && 'خارج', hasLocal(n) && 'داخل'].filter(Boolean).join(' + ')}${hasLocal(n)?', '+floorOf(n):''})`);
  }));
  $('demo').checked = Boolean(g.demo);
  $('link').setAttribute('aria-pressed', String(linking));
  drawPointPanel({ g, selected, node, change, newId, setSelected, render });
  floorPlan.render();
  videoSurvey.render();
  drawMap($('localMap'), g, { indoor: true, area: floorArea, floor:currentFloor, here: selected });
}

function tab(indoor) {
  $('indoor').hidden = !indoor;
  $('outdoor').hidden = indoor;
  $('tabIn').setAttribute('aria-pressed', String(indoor));
  $('tabOut').setAttribute('aria-pressed', String(!indoor));
  if(indoor) { if(node(selected)){floorArea=node(selected).area;currentFloor=floorOf(node(selected));} }
  else outdoor.invalidateSize();
  render();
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
  if (change(d => { Object.assign(d, next); })) { selected = g.nodes.at(-1)?.id ?? null; if(node(selected)){floorArea=node(selected).area;currentFloor=floorOf(node(selected));} render(); }
}
// Starting the real map: clear the demo in one step. Undo brings it back.
$('fresh').onclick = () => {
  if (!confirm('مسح كل النقاط والمقاطع والبدء بخريطة فارغة؟ تقدر ترجعها بزر تراجع.')) return;
  if (change(d => { d.nodes = []; d.edges = []; delete d.areas; delete d.demo; })) { selected = null; linking = false; floorArea = undefined; currentFloor = 'G'; extraFloors.clear(); render(); }
};
$('import').onchange = async ev => {
  if (!ev.target.files[0]) return;
  try { replace(read(await ev.target.files[0].text())); } catch (e) { status('ملف غير صالح: ' + e.message); }
  ev.target.value = '';
};

setupLibrary({ getGraph, status, replaceGraph: next => {
  const before = JSON.stringify(g);
  replace(next);
  if (JSON.stringify(g) === before) return false;
  // Land on the entrance, not on whatever point happens to be last.
  selected = 'door'; floorArea = node('door')?.area; currentFloor = 'G'; render();
  return true;
} });
await setupPublishing({ getGraph, replace, status, getBasis: () => basis, remember });
setupQr({ getGraph, node, status });
render();
outdoor.fit(g);
