// Small DOM helpers and the route drawing used by both pages.
import { floorOf, geoOffset, hasGeo, hasLocal } from './graph.mjs';

export const $ = id => document.getElementById(id);
export const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
export const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

// Plan view of one frame: indoor x/y, or outdoor metres from the first geo node.
export function drawMap(svg, g, { indoor, area, floor = 'G', path = [], here, goal, pos } = {}) {
  // Each building has its own floor frame, so an indoor drawing shows one area only.
  const nodes = g.nodes.filter(indoor ? n => hasLocal(n) && n.area === area && floorOf(n) === floor : hasGeo);
  if (!nodes.length) return svg.replaceChildren();
  const origin = indoor ? null : nodes[0];
  const xy = n => { const [x, y] = indoor ? [n.x, n.y] : geoOffset(origin, n); return { x, y: -y }; };
  const at = new Map(nodes.map(n => [n.id, xy(n)])), me = !indoor && pos ? xy(pos) : null;
  const all = [...at.values(), ...(me ? [me] : [])], xs = all.map(p => p.x), ys = all.map(p => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), pad = Math.max(w, h, 8) * 0.1;
  svg.setAttribute('viewBox', `${Math.min(...xs) - pad} ${Math.min(...ys) - pad} ${w + 2 * pad} ${h + 2 * pad}`);
  const make = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const onPath = new Set(path.slice(1).map((id, i) => [path[i], id].sort().join(' ')));
  svg.replaceChildren(
    ...g.edges.filter(e => at.has(e.a) && at.has(e.b)).map(e => make('line', { x1: at.get(e.a).x, y1: at.get(e.a).y, x2: at.get(e.b).x, y2: at.get(e.b).y, class: onPath.has([e.a, e.b].sort().join(' ')) ? 'path' : '' })),
    ...nodes.map(n => make('circle', { cx: at.get(n.id).x, cy: at.get(n.id).y, r: pad / (n.id === here ? 2 : 3.5), class: n.id === here ? 'here' : n.id === goal ? 'goal' : '' })),
    ...(me ? [make('circle', { cx: me.x, cy: me.y, r: pad / 2, class: 'here' })] : []),
  );
}
