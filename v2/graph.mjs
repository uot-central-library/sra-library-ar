// One campus graph, outdoor and indoor, shared by the browser, the server and the tests.
// Outdoor nodes carry lat/lon. Indoor nodes carry x/y metres in the building's own frame.
// A door carries both, which is what joins the two worlds into one route.
// `areas` are buildings (or groups such as the university gates); each has its own indoor frame,
// so x/y only compare between nodes of the same area. Node ids are printed on signs: never reuse one.
// Distances and bearings are always derived from coordinates, never typed.

export const ID = /^[a-z0-9-]{1,40}$/;
export const norm = d => ((d % 360) + 540) % 360 - 180;
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

export const hasGeo = n => Number.isFinite(n.lat) && Number.isFinite(n.lon);
export const hasLocal = n => Number.isFinite(n.x) && Number.isFinite(n.y);

// No explicit floor in a legacy map means ground, including the numeric zero alias.
export const floorOf = n => n.floor == null || n.floor === '0' || n.floor.toUpperCase() === 'G' ? 'G' : n.floor;
export const sameBuilding = (a, b) => hasLocal(a) && hasLocal(b) && a.area === b.area;
export const sameFrame = (a, b) => sameBuilding(a,b) && floorOf(a) === floorOf(b);
export const verticalBetween = (a,b) => sameBuilding(a,b) && !sameFrame(a,b);
export const floorDirection = (a,b) => {
  const number = n => floorOf(n) === 'G' ? 0 : /^-?\d+$/.test(floorOf(n)) ? Number(floorOf(n)) : NaN;
  const difference = number(b) - number(a);
  return difference > 0 ? 'up' : difference < 0 ? 'down' : 'changeFloor';
};
export const edgeBetween = (g,a,b) => g.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));

export function geoOffset(a, b) { // metres east, north
  return [rad(b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2)) * 6371000, rad(b.lat - a.lat) * 6371000];
}

// { mode, distance, bearing } walking from a to b.
export function measure(a, b) {
  if (verticalBetween(a,b)) return { mode: 'vertical', distance: null, bearing: null };
  const indoor = sameFrame(a, b);
  const [dx, dy] = indoor ? [b.x - a.x, b.y - a.y] : geoOffset(a, b);
  return { mode: indoor ? 'indoor' : 'outdoor', distance: Math.hypot(dx, dy), bearing: norm(deg(Math.atan2(dx, dy))) };
}

export const emptyGraph = () => ({ schema: 2, demo: false, nodes: [], edges: [] });

// Trust boundary: every graph from a file, the network or the editor passes through here.
export function validate(g) {
  const bad = m => { throw Error('Invalid graph: ' + m); };
  const text = (s, max = 80) => typeof s === 'string' && s.length > 0 && s.length <= max;
  if (!g || g.schema !== 2) bad('schema');
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges) || g.nodes.length > 3000 || g.edges.length > 6000) bad('lists');
  if (g.areas != null && !(Array.isArray(g.areas) && g.areas.length <= 200)) bad('areas');
  const areas = new Set();
  for (const a of g.areas ?? []) {
    if (!a || !ID.test(a.id) || areas.has(a.id) || !text(a.nameAr) || !text(a.nameEn)) bad('area');
    areas.add(a.id);
  }
  const nodes = new Map();
  for (const n of g.nodes) {
    if (!n || !ID.test(n.id) || nodes.has(n.id)) bad('node id');
    if (!text(n.nameAr) || !text(n.nameEn)) bad('node name ' + n.id);
    if (n.area != null && !areas.has(n.area)) bad('unknown area ' + n.id);
    if (n.floor != null && !text(n.floor, 10)) bad('floor ' + n.id);
    if (!hasGeo(n) && !hasLocal(n)) bad('node has no position ' + n.id);
    if (hasGeo(n) && !(Math.abs(n.lat) <= 90 && Math.abs(n.lon) <= 180)) bad('coordinate ' + n.id);
    if (n.face != null && !Number.isFinite(n.face)) bad('face ' + n.id);
    nodes.set(n.id, n);
  }
  const seen = new Set();
  for (const e of g.edges) {
    const a = nodes.get(e?.a), b = nodes.get(e?.b);
    if (!a || !b || a === b) bad('edge ends');
    const key = [e.a, e.b].sort().join(' ');
    if (seen.has(key)) bad('duplicate edge ' + key);
    seen.add(key);
    if (verticalBetween(a,b)) {
      if (!['stairs','elevator'].includes(e.vertical) || (e.vertical === 'elevator' && e.stairs)) bad('floor connection requires stairs or elevator ' + key);
    } else {
      if (e.vertical != null) bad('floor connector must connect two floors in the same building ' + key);
      if (!sameFrame(a, b) && !(hasGeo(a) && hasGeo(b))) bad('edge joins indoor to outdoor without a door ' + key);
    }
  }
  return g;
}

// Dijkstra with a binary-heap-free scan: fine for a campus (hundreds of nodes).
export function shortestPath(g, from, to, { allowUnverified = false, stepFree = false } = {}) {
  const nodes = new Map(g.nodes.map(n => [n.id, n]));
  if (!nodes.has(from) || !nodes.has(to)) return null;
  const next = new Map(g.nodes.map(n => [n.id, []]));
  for (const e of g.edges) {
    if (e.closed || (!allowUnverified && !e.verified) || (stepFree && (e.stairs || e.vertical === 'stairs'))) continue;
    // A vertical transition has no measured walking distance; give it a routing penalty only.
    const cost = measure(nodes.get(e.a), nodes.get(e.b)).distance ?? 1;
    next.get(e.a).push([e.b, cost]);
    next.get(e.b).push([e.a, cost]);
  }
  const best = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
  while (open.size) {
    let u;
    for (const id of open) if (u === undefined || best.get(id) < best.get(u)) u = id;
    open.delete(u);
    if (u === to) break;
    for (const [v, cost] of next.get(u)) {
      const d = best.get(u) + cost;
      if (d < (best.get(v) ?? Infinity)) { best.set(v, d); prev.set(v, u); open.add(v); }
    }
  }
  if (!best.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}
