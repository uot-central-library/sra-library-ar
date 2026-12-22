// Guidance as a small state machine: state + event -> state. No DOM, so every case is testable.
import { geoOffset, hasGeo, hasLocal, measure, norm, shortestPath } from './graph.mjs';

const byId = (g, id) => g.nodes.find(n => n.id === id);

export function start(g, from, to, options = {}) {
  const path = shortestPath(g, from, to, options);
  return path && { g, to, options, path, i: 0, legStartBearing: null };
}

// The leg being walked, or null at the destination.
export function leg(s) {
  if (s.i >= s.path.length - 1) return null;
  const a = byId(s.g, s.path[s.i]), b = byId(s.g, s.path[s.i + 1]);
  return { from: a, to: b, ...measure(a, b) };
}

const advance = (s, i) => ({ ...s, i, legStartBearing: i ? measure(byId(s.g, s.path[i - 1]), byId(s.g, s.path[i])).bearing : null });
const radius = accuracy => Math.min(Math.max(accuracy, 6), 15);

function distanceToSegment(pos, a, b) {
  const [ax, ay] = geoOffset(pos, a), [bx, by] = geoOffset(pos, b), dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function step(s, event) {
  if (!s) return s;
  if (event.type === 'reached') return leg(s) ? advance(s, s.i + 1) : s;
  if (event.type === 'at') { // a QR sign: the only certain position indoors
    const i = s.path.indexOf(event.node);
    if (i >= 0) return i === s.i ? s : advance(s, i);
    const rerouted = start(s.g, event.node, s.to, s.options);
    return rerouted || s;
  }
  if (event.type === 'gps') { // outdoors only; GPS is meaningless inside
    if (!(event.accuracy <= 30)) return s;
    let next = s;
    while (leg(next)?.mode === 'outdoor' && Math.hypot(...geoOffset(event, leg(next).to)) <= radius(event.accuracy)) next = advance(next, next.i + 1);
    return next;
  }
  return s;
}

// What to show now. heading is in the same frame as the current leg, or null.
export function view(s, { heading = null, pos = null } = {}) {
  const current = leg(s);
  if (!current) return { arrived: true, node: byId(s.g, s.to) };
  let { distance, bearing } = current, offRoute = false;
  if (current.mode === 'outdoor' && pos && pos.accuracy <= 30) {
    const [east, north] = geoOffset(pos, current.to);
    distance = Math.hypot(east, north);
    bearing = norm(Math.atan2(east, north) * 180 / Math.PI);
    offRoute = hasGeo(current.from) && distanceToSegment(pos, current.from, current.to) > Math.max(25, pos.accuracy);
  }
  let remaining = distance;
  for (let i = s.i + 1; i < s.path.length - 1; i++) remaining += measure(byId(s.g, s.path[i]), byId(s.g, s.path[i + 1])).distance;
  const delta = heading === null ? null : norm(bearing - heading);
  const before = s.legStartBearing ?? (hasLocal(current.from) ? current.from.face : null) ?? current.bearing;
  return { arrived: false, mode: current.mode, to: current.to, distance, remaining, delta, turn: turnKind(delta ?? current.bearing - before), offRoute };
}

export function turnKind(delta) {
  const d = norm(delta);
  if (Math.abs(d) <= 30) return 'straight';
  if (Math.abs(d) >= 150) return 'back';
  return d > 0 ? 'right' : 'left';
}

// Clockwise yaw of the back camera from a deviceorientation event; null when the phone lies flat.
export function cameraHeading(alpha, beta, gamma) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const a = alpha * Math.PI / 180, b = beta * Math.PI / 180, g = gamma * Math.PI / 180;
  const x = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
  const y = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
  return Math.hypot(x, y) < 0.35 ? null : Math.atan2(x, y) * 180 / Math.PI;
}

export function parseSign(text) {
  try {
    const id = new URL(text).searchParams.get('at');
    return id && /^[a-z0-9-]{1,40}$/.test(id) ? id : null;
  } catch { return null; }
}
