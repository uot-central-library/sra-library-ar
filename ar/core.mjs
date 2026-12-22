// Pure logic shared by the student app, the route editor and the tests.
// Frame: local metres per route, bearings in degrees clockwise from +y. Not GPS, not compass.
import { shortestPath } from '../navigation/routing.mjs';

export const norm = d => ((d % 360) + 540) % 360 - 180; // -180..180
const rad = d => d * Math.PI / 180;

// Yaw (clockwise) of the back camera from a deviceorientation event; null when the phone lies flat.
export function cameraHeading(alpha, beta, gamma) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const a = rad(alpha), b = rad(beta), g = rad(gamma);
  const x = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
  const y = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
  return Math.hypot(x, y) < 0.35 ? null : Math.atan2(x, y) * 180 / Math.PI;
}

export function turnKind(delta) {
  const d = norm(delta);
  if (Math.abs(d) <= 30) return 'straight';
  if (Math.abs(d) >= 150) return 'back';
  return d > 0 ? 'right' : 'left';
}

// Node positions are derived from edge bearing + measured distance, so editing a distance moves what follows.
export function layout(data) {
  const pos = new Map(data.nodes.length ? [[data.nodes[0].id, { x: 0, y: 0 }]] : []);
  for (let grew = true; grew;) {
    grew = false;
    for (const e of data.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      const dx = e.distance * Math.sin(rad(e.bearing)), dy = e.distance * Math.cos(rad(e.bearing));
      if (a && !b) { pos.set(e.to, { x: a.x + dx, y: a.y + dy }); grew = true; }
      else if (b && !a) { pos.set(e.from, { x: b.x - dx, y: b.y - dy }); grew = true; }
    }
  }
  return pos;
}

// Legs from `from` to `to`. Unverified edges are used only for demo or draft data.
export function plan(data, from, to, allowUnverified = Boolean(data.demo)) {
  const pos = layout(data);
  const edges = data.edges.filter(e => allowUnverified || e.verified);
  const graph = { nodes: data.nodes.map(n => ({ ...n, x: 0, y: 0, ...pos.get(n.id) })), edges };
  const r = shortestPath(graph, from, to);
  if (r.status !== 'ok') return { status: r.status, legs: [] };
  const legs = r.path.slice(1).map((id, i) => {
    const a = r.path[i];
    const e = edges.filter(e => !e.closed && ((e.from === a && e.to === id) || (!e.oneWay && e.to === a && e.from === id)))
      .sort((p, q) => p.distance - q.distance)[0];
    return { from: a, to: id, distance: e.distance, bearing: e.from === a ? e.bearing : norm(e.bearing + 180) };
  });
  return { status: 'ok', path: r.path, legs, distance: r.distance };
}

export const ID = /^[a-z0-9-]{1,40}$/;

// Trust boundary: every imported or fetched route file passes through here.
export function validateRoute(data) {
  const bad = m => { throw Error('Invalid route file: ' + m); };
  const text = s => typeof s === 'string' && s.length <= 80;
  if (!data || data.schema !== 1) bad('schema');
  if (!Array.isArray(data.nodes) || !Array.isArray(data.edges) || data.nodes.length > 2000 || data.edges.length > 4000) bad('lists');
  const ids = new Set();
  for (const n of data.nodes) {
    if (!n || !ID.test(n.id) || ids.has(n.id)) bad('node id');
    if (!text(n.nameAr) || !text(n.nameEn) || !text(n.floor) || !text(n.building)) bad('node text ' + n.id);
    if (n.face != null && !Number.isFinite(n.face)) bad('face ' + n.id);
    ids.add(n.id);
  }
  for (const e of data.edges) {
    if (!e || !ids.has(e.from) || !ids.has(e.to) || e.from === e.to) bad('edge ends');
    if (!(Number.isFinite(e.distance) && e.distance > 0 && e.distance <= 2000)) bad('distance');
    if (!Number.isFinite(e.bearing)) bad('bearing');
  }
  if (data.nodes.length && layout(data).size !== ids.size) bad('unconnected point');
  return data;
}

// A checkpoint QR holds the app URL with ?at=<node id>.
export function parseCheckpoint(text) {
  try {
    const id = new URL(text).searchParams.get('at');
    return id && ID.test(id) ? id : null;
  } catch { return null; }
}

// ---- Outdoor (GPS). Never used indoors. ----
export function geoDistance(a, b) {
  const x = rad(b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2)), y = rad(b.lat - a.lat);
  return Math.hypot(x, y) * 6371000;
}
export const geoBearing = (a, b) => norm(Math.atan2(rad(b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2)), rad(b.lat - a.lat)) * 180 / Math.PI);

function toSegment(p, a, b) {
  const k = Math.cos(rad(p.lat)), xy = q => [rad(q.lon - p.lon) * k * 6371000, rad(q.lat - p.lat) * 6371000];
  const [ax, ay] = xy(a), [bx, by] = xy(b), dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// Where to walk next. `next` is the index being walked to, or null on the first fix.
export function follow(points, pos, accuracy, next) {
  const last = points.length - 1;
  if (next == null) {
    let best = Infinity;
    for (let i = 1; i <= last; i++) {
      const d = toSegment(pos, points[i - 1], points[i]);
      if (d < best) { best = d; next = i; }
    }
    if (geoDistance(pos, points[0]) <= best) next = 0;
  }
  const radius = Math.min(Math.max(accuracy, 6), 15);
  while (next < last && geoDistance(pos, points[next]) <= radius) next++;
  const distance = geoDistance(pos, points[next]);
  return {
    next, distance,
    bearing: geoBearing(pos, points[next]),
    arrived: next === last && distance <= radius,
    offRoute: toSegment(pos, points[Math.max(next - 1, 0)], points[next]) > Math.max(25, accuracy),
    remaining: points.slice(next + 1).reduce((sum, p, i) => sum + geoDistance(points[next + i], p), distance),
  };
}

export function validateOutdoor(data) {
  const bad = m => { throw Error('Invalid outdoor file: ' + m); };
  if (!data || data.schema !== 1 || !Array.isArray(data.routes) || data.routes.length > 100) bad('schema');
  const ids = new Set();
  for (const r of data.routes) {
    if (!r || !ID.test(r.id) || ids.has(r.id)) bad('route id');
    ids.add(r.id);
    if (![r.nameAr, r.nameEn].every(s => typeof s === 'string' && s.length <= 80)) bad('name');
    if (!Array.isArray(r.points) || r.points.length > 2000) bad('points');
    if (!r.points.every(p => p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) bad('coordinate');
  }
  return data;
}

// Floor-plan drawing: pixel taps (y down) plus metres-per-pixel give a chain of legs.
export function legsFromPixels(points, metresPerPixel) {
  return points.slice(1).map((p, i) => {
    const dx = p.x - points[i].x, dy = points[i].y - p.y;
    return { distance: Math.round(Math.hypot(dx, dy) * metresPerPixel * 10) / 10, bearing: Math.round(Math.atan2(dx, dy) * 180 / Math.PI) };
  });
}
