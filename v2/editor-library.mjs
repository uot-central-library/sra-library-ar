// Central Library shortcuts: the poster plans as ready backgrounds, its draft map, and door-sign photos.
import { validate } from './graph.mjs';
import { $, el } from './ui.mjs';

export const AREA = 'central-library';
// Pixels in library/floor-*.png. Scale comes from one walked distance: entrance to corridor, 6 m (303 px).
const plan = (file, px, py, x, y, id) => ({ src: `library/floor-${file}.png`, scale: [{ x: px, y: py }, { x: px, y: py - 303 }], metres: 6, anchor: { px, py, x, y, id } });
export const PLANS = {
  G: plan('g', 579, 642, 0, 0, 'door'),
  1: plan('f1', 609, 273, 0, 7, 'cl-f1-lift'),
  2: plan('f2', 609, 276, 0, 7, 'cl-f2-lift'),
  3: plan('f3', 609, 276, 0, 7, 'cl-f3-lift'),
};

// The draft replaces the library's cl- points; GPS fixes, walked ticks, own points and the outdoor path stay.
export function mergeLibrary(current, draft) {
  const next = structuredClone(draft);
  const old = new Map(current.nodes.map(n => [n.id, n]));
  for (const n of next.nodes) {
    const was = old.get(n.id);
    if (was && Number.isFinite(was.lat)) Object.assign(n, { lat: was.lat, lon: was.lon });
    if (was?.signSeen) n.signSeen = true;
    if (Number.isFinite(was?.face)) n.face = was.face;
  }
  const ids = new Set(next.nodes.map(n => n.id));
  // Only points an earlier draft or the demo created are retired; everything else is the user's.
  const retired = n => n.id.startsWith('cl-') || ['hall', 'corridor', 'services'].includes(n.id);
  const own = current.nodes.filter(n => !ids.has(n.id) && !retired(n));
  next.nodes.push(...own);
  next.areas.push(...(current.areas ?? []).filter(a => a.id !== AREA));
  own.forEach(n => ids.add(n.id));
  const key = e => [e.a, e.b].sort().join(' ');
  const edges = new Map(next.edges.map(e => [key(e), e]));
  for (const e of current.edges) {
    // An earlier draft's straight line into the hall; the walked path goes through the vestibule.
    // Likewise the offices, which are reached through their side door, not straight from the wing.
    if (['cl-g-hall2 cl-g-mid', 'cl-g-east cl-g-mid', 'cl-g-accounts cl-g-east', 'cl-g-copy cl-g-east', 'cl-g-east cl-g-services'].includes(key(e))) continue;
    if (!ids.has(e.a) || !ids.has(e.b)) continue;
    const same = edges.get(key(e));
    if (same) { for (const flag of ['verified', 'closed', 'stairs']) if (e[flag]) same[flag] = true; }
    // An old draft's unwalked segments go; walked, closed and user-made ones stay.
    else if (e.verified || e.closed || [e.a, e.b].some(id => own.some(n => n.id === id))) edges.set(key(e), e);
  }
  next.edges = [...edges.values()];
  next.demo = true;
  return validate(next);
}

const PHOTOS = 'uotnav.signs';
const photos = () => { try { return JSON.parse(localStorage.getItem(PHOTOS)) ?? {}; } catch { return {}; } };

// Photograph the door sign to confirm which room a point is. The photo stays on this phone.
export function signPhoto(n, onSeen) {
  const input = el('input', { id: 'signPhoto', type: 'file', accept: 'image/*', capture: 'environment' });
  const saved = photos()[n.id];
  input.onchange = () => {
    const file = input.files[0];
    if (!file) return;
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = 480 / Math.max(img.width, img.height), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      try { localStorage.setItem(PHOTOS, JSON.stringify({ ...photos(), [n.id]: c.toDataURL('image/jpeg', 0.6) })); }
      catch { alert('الذاكرة ممتلئة: انحسبت اللوحة مؤكدة لكن الصورة ما انحفظت.'); }
      onSeen();
    };
    img.onerror = () => { URL.revokeObjectURL(url); alert('تعذر فتح الصورة.'); };
    img.src = url;
  };
  return el('div', { className: 'item' }, el('label', {}, n.signSeen ? 'لوحة الباب مصورة (اضغط لإعادة التصوير)' : 'صوّر لوحة الباب للتأكيد', input),
    ...(saved ? [el('img', { src: saved, alt: 'صورة لوحة الباب', width: 240 })] : []));
}

export function setupLibrary({ getGraph, replaceGraph, status }) {
  $('loadLibrary').onclick = async () => {
    if (!confirm('تحميل خارطة المكتبة من الملصق؟ أسماء ومواقع نقاط المكتبة ترجع لنسخة الملصق. مواقع GPS وصور اللوحات والنقاط اللي أضفتها تبقى، وتقدر ترجع بزر تراجع.')) return;
    try {
      const draft = await fetch('library/central-library.json', { cache: 'no-cache' }).then(r => r.json());
      if (replaceGraph(mergeLibrary(getGraph(), draft))) status('حُمّلت خارطة المكتبة. النقاط غير المؤكدة من الملصق.');
    } catch (e) { status('تعذر تحميل خارطة المكتبة: ' + e.message); }
  };
}
