import { floorOf, hasLocal, sameFrame } from './graph.mjs';
import { $ } from './ui.mjs';
import { AREA, PLANS } from './editor-library.mjs';

export function createFloorPlan({ getGraph, getSelected, node, change, addNode, pick, status, getFloor, getArea }) {
  // Floor plan: two scale taps, then the door, then the corridor. x/y are metres from the door.
  let image = null, scale = [], anchor = null, currentKey=null, moving = false;
  const plans=new Map(), planArea=getArea;
  const key=()=>JSON.stringify([getArea()??'',getFloor()]);
  function switchPlan() {
    const next=key();
    if(next===currentKey)return;
    if(currentKey!==null)plans.set(currentKey,{image,scale,anchor,metres:$('metres').value});
    currentKey=next;
    const saved=plans.get(next);
    ({image,scale,anchor}=saved??{image:null,scale:[],anchor:null});
    $('metres').value=saved?.metres??'';
    $('planFile').value='';
    moving = false;
  }
  // The library's plan is already scaled and anchored; a file chosen by hand replaces it.
  function loadPreset(preset, forKey) {
    if (!preset) return;
    const img = new Image();
    img.onload = () => {
      if (!preset || forKey !== key() || image) return;
      image = img; scale = preset.scale.map(p => ({ ...p })); anchor = { ...preset.anchor }; $('metres').value = preset.metres;
      drawPlan();
    };
    img.src = preset.src;
  }
  const pixelsPerMetre = () => (scale.length === 2 && Number($('metres').value) > 0 ? Math.hypot(scale[1].x - scale[0].x, scale[1].y - scale[0].y) / Number($('metres').value) : 0);
  const toPixel = n => ({ x: anchor.px + (n.x - anchor.x) * pixelsPerMetre(), y: anchor.py - (n.y - anchor.y) * pixelsPerMetre() });

  function drawPlan() {
    switchPlan();
    const c = $('plan');
    // Asked on every draw, so loading the library map brings its plan up without changing floor.
    // Only then: the map's points are what the plan is anchored to.
    if (!image && getArea() === AREA && node(`cl-${getFloor() === 'G' ? 'g' : `f${getFloor()}`}-lift`)) loadPreset(PLANS[getFloor()], key());
    if (!image) {c.width=c.height=0;$('planStatus').textContent='اختر مخطط هذا الطابق.';return;}
    c.width = image.naturalWidth;
    c.height = image.naturalHeight;
    const ctx = c.getContext('2d'), r = Math.max(c.width, c.height) / 120;
    ctx.drawImage(image, 0, 0);
    ctx.lineWidth = r / 2;
    const dot = (p, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill(); };
    scale.forEach(p => dot(p, 'red'));
    const reference=anchor && node(anchor.id);
    if(anchor && (!reference || reference.area!==planArea() || floorOf(reference)!==getFloor()))anchor=null;
    if (anchor && pixelsPerMetre()) {
      ctx.strokeStyle = 'blue';
      for (const e of getGraph().edges) {
        const a = node(e.a), b = node(e.b);
        if (!sameFrame(a, b) || a.area !== planArea() || floorOf(a)!==getFloor()) continue;
        const [p, q] = [toPixel(a), toPixel(b)];
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
      getGraph().nodes.filter(n => hasLocal(n) && n.area === planArea() && floorOf(n)===getFloor()).forEach(n => dot(toPixel(n), n.id === getSelected() ? 'orange' : 'blue'));
    }
    $('planStatus').textContent = scale.length < 2 ? `اضغط نقطتي المقياس (${scale.length}/2)` : !pixelsPerMetre() ? 'اكتب المسافة بين نقطتي المقياس' : !anchor ? 'حدد باب المبنى (أو نقطة داخلية) ثم اضغط موقعها على المخطط' : 'اضغط لإضافة نقطة';
  }
  $('planFile').onchange = ev => {
    if (!ev.target.files[0]) return;
    const loadedKey=key();
    const img = new Image();
    const url = URL.createObjectURL(ev.target.files[0]);
    img.onload = () => { URL.revokeObjectURL(url); if(loadedKey!==key())return; image = img; scale = []; anchor = null; drawPlan(); };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };
  $('metres').oninput = drawPlan;
  $('movePoint').onclick = () => {
    const n = node(getSelected());
    if (!anchor || !pixelsPerMetre() || !n || n.area !== planArea() || floorOf(n) !== getFloor()) return status('اختر نقطة من هذا الطابق أولاً.');
    moving = n.id;
    status(`اضغط على المخطط مكان: ${n.nameAr}`);
  };
  $('plan').onclick = ev => {
    switchPlan();
    if (!image) return;
    const box = $('plan').getBoundingClientRect();
    const p = { x: (ev.clientX - box.left) * $('plan').width / box.width, y: (ev.clientY - box.top) * $('plan').height / box.height };
    if (scale.length < 2) { scale.push(p); return drawPlan(); }
    const ppm = pixelsPerMetre(), chosen = node(getSelected());
    if (!ppm) return drawPlan();
    if (!anchor) {
      // Tie the drawing to a point that already exists, normally the door.
      if(!chosen) {
        if(getGraph().nodes.some(n=>hasLocal(n)&&n.area===planArea()&&floorOf(n)===getFloor()))return status('حدد نقطة من القائمة أولاً.');
        const id=addNode({x:0,y:0,floor:getFloor(),qr:true},planArea());
        if(id)anchor={px:p.x,py:p.y,x:0,y:0,id};
        return drawPlan();
      }
      if(chosen.area!==planArea()||floorOf(chosen)!==getFloor())return status('حدد نقطة من هذا الطابق.');
      const local = hasLocal(chosen) ? { x: chosen.x, y: chosen.y } : { x: 0, y: 0 };
      anchor = { px: p.x, py: p.y, ...local, id: chosen.id };
      if (!hasLocal(chosen)) change(d => Object.assign(node(getSelected(), d), local, { floor: getFloor() }));
      return drawPlan();
    }
    if (moving) {
      const id = moving; moving = false;
      if (id !== getSelected()) return status('تغير التحديد، فما انتقلت نقطة.');
      const round = v => Math.round(v * 10) / 10;
      return change(d => Object.assign(node(id, d), { x: round(anchor.x + (p.x - anchor.px) / ppm), y: round(anchor.y - (p.y - anchor.py) / ppm) }));
    }
    const hit = getGraph().nodes.filter(n => hasLocal(n) && n.area === planArea() && floorOf(n)===getFloor()).find(n => Math.hypot(toPixel(n).x - p.x, toPixel(n).y - p.y) < Math.max($('plan').width, image.naturalHeight) / 40);
    if (hit) return pick(hit.id);
    const metres = v => Math.round(v * 10) / 10;
    addNode({ x: metres(anchor.x + (p.x - anchor.px) / ppm), y: metres(anchor.y - (p.y - anchor.py) / ppm), floor: getFloor(), qr: true }, planArea());
  };
  return { render: drawPlan };
}
