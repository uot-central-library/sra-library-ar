import { measure, sameFrame } from './graph.mjs';
import { $, el } from './ui.mjs';
import { moveToArea } from './places.mjs';

export function drawPointPanel({ g, selected, node, change, newId, setSelected, render }) {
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
      if (change(d => { d.nodes = d.nodes.filter(x => x.id !== n.id); d.edges = d.edges.filter(e => e.a !== n.id && e.b !== n.id); })) { setSelected(near); render(); }
    };
    $('selected').replaceChildren(el('h2', {}, 'النقطة المحددة'), text('الاسم بالعربية', 'nameAr'), text('الاسم بالإنكليزية', 'nameEn'),
      areaPicker(n), flag('مكان يختاره الطالب (بداية أو وجهة)', 'place'), flag('لها ملصق QR', 'qr'),
      el('label', {}, 'اتجاه وجه الطالب مقابل الملصق (درجة على المخطط)', face), el('div', { className: 'row' }, ...toward), ...edges, remove);
  }
  drawSelected();
}
