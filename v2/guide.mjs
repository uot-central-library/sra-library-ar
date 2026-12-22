// Guidance as a small state machine: state + event -> state. No DOM, so every case is testable.
import { edgeBetween, floorDirection, geoOffset, hasGeo, measure, norm, shortestPath } from './graph.mjs';

const byId = (g, id) => g.nodes.find(n => n.id === id);

export function start(g, from, to, options = {}) {
  const path = shortestPath(g, from, to, options);
  // join: a GPS start stands near the first node, not on it, so walk there first.
  return path && { g, to, options, path, i: 0, legStartBearing: null, joining: Boolean(options.join) };
}

// The leg being walked, or null at the destination.
export function leg(s) {
  if (s.i >= s.path.length - 1) return null;
  const a = byId(s.g, s.path[s.i]), b = byId(s.g, s.path[s.i + 1]);
  const walking = measure(a,b);
  return { from:a, to:b, ...walking, ...(walking.mode === 'vertical' ? {connector:edgeBetween(s.g,a.id,b.id).vertical, turn:floorDirection(a,b)} : {}) };
}

function advance(s, i) {
  const previous = i ? measure(byId(s.g, s.path[i - 1]), byId(s.g, s.path[i])) : null;
  const next = i < s.path.length - 1 ? measure(byId(s.g, s.path[i]), byId(s.g, s.path[i + 1])) : null;
  // A plan bearing and a compass bearing cannot be compared.
  return { ...s, i, joining: false, legStartBearing: previous && previous.mode === next?.mode ? previous.bearing : null };
}
const radius = accuracy => Math.min(Math.max(accuracy, 6), 15);

function distanceToSegment(pos, a, b) {
  const [ax, ay] = geoOffset(pos, a), [bx, by] = geoOffset(pos, b), dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function step(s, event) {
  if (!s) return s;
  if (event.type === 'reached') {
    if (s.joining) return { ...s, joining: false };
    return leg(s) ? advance(s, s.i + 1) : s;
  }
  if (event.type === 'at') { // a QR sign: the only certain position indoors
    const i = s.path.indexOf(event.node);
    if (i >= 0) return i !== s.i ? advance(s, i) : s.joining ? { ...s, joining: false } : s;
    const rerouted = start(s.g, event.node, s.to, { ...s.options, join: false });
    return rerouted || s;
  }
  if (event.type === 'gps') { // outdoors only; GPS is meaningless inside
    if (!(event.accuracy <= 30)) return s;
    const r = radius(event.accuracy);
    if (s.joining && Math.hypot(...geoOffset(event, byId(s.g, s.path[s.i]))) <= r) return { ...s, joining: false };
    if (leg(s)?.mode !== 'outdoor') return s;
    const off = i => distanceToSegment(event, byId(s.g, s.path[i]), byId(s.g, s.path[i + 1]));
    // The furthest outdoor leg ahead that was reached or is being walked, so a missed corner does not pull the student back.
    let target = s.i;
    for (let i = s.i; i < s.path.length - 1; i++) {
      const [from, to] = [byId(s.g, s.path[i]), byId(s.g, s.path[i + 1])];
      if (measure(from, to).mode !== 'outdoor') break;
      // Skipping further than the next point needs proof of having left this leg: routes can loop back.
      const left = () => off(s.i) > Math.max(25, event.accuracy);
      if (Math.hypot(...geoOffset(event, to)) <= r && (i === s.i || left())) target = i + 1;
      else if (i > target && off(i) <= r && left()) target = i;
    }
    if (target !== s.i) return advance(s, target);
    const joined = s.joining && off(s.i) <= r;
    return joined ? { ...s, joining: false } : s;
  }
  return s;
}

// What to show now. heading is in the same frame as the current leg, or null.
export function view(s, { heading = null, pos = null } = {}) {
  const current = leg(s);
  if (!current && !s.joining) return { arrived: true, node: byId(s.g, s.to) };
  const target = s.joining ? byId(s.g, s.path[s.i]) : current.to;
  const mode = s.joining ? 'outdoor' : current.mode;
  if (mode === 'vertical') return {arrived:false, mode, to:target, distance:null, remaining:null, delta:null, turn:current.turn, connector:current.connector, offRoute:false};
  let distance = current?.distance ?? 0, bearing = current?.bearing ?? 0, offRoute = false;
  if (mode === 'outdoor' && pos && pos.accuracy <= 30) {
    const [east, north] = geoOffset(pos, target);
    distance = Math.hypot(east, north);
    bearing = norm(Math.atan2(east, north) * 180 / Math.PI);
    offRoute = !s.joining && hasGeo(current.from) && distanceToSegment(pos, current.from, current.to) > Math.max(25, pos.accuracy);
  }
  let remaining = distance, hasVertical = false;
  for (let i = s.i + (s.joining ? 0 : 1); i < s.path.length - 1; i++) {
    const next = measure(byId(s.g,s.path[i]),byId(s.g,s.path[i+1]));
    hasVertical ||= next.mode === 'vertical';
    remaining += next.distance ?? 0;
  }
  const delta = heading === null ? null : norm(bearing - heading);
  const before = s.joining ? bearing : s.legStartBearing ?? (current.mode === 'indoor' ? current.from.face : null) ?? bearing;
  return { arrived: false, mode, to: target, distance, remaining, hasVertical, delta, turn: turnKind(delta ?? bearing - before), offRoute };
}

// The whole walk as a readable list: the text alternative to the arrow.
export function steps(s) {
  const list = s.path.slice(1).map((id, i) => {
    const from = byId(s.g, s.path[i]), to = byId(s.g, id), walk = measure(from, to);
    if (walk.mode === 'vertical') return {to, distance:null, mode:'vertical', turn:floorDirection(from,to), connector:edgeBetween(s.g,from.id,to.id).vertical, done:i<s.i, current:i===s.i&&!s.joining};
    const previous = i ? measure(byId(s.g, s.path[i - 1]), from) : null;
    // A turn only means something against a bearing from the same frame: the last leg, or the sign's facing.
    const before = previous?.mode === walk.mode ? previous.bearing : walk.mode === 'indoor' ? from.face ?? walk.bearing : walk.bearing;
    return { to, distance: walk.distance, turn: turnKind(walk.bearing - before), done: i < s.i, current: i === s.i && !s.joining };
  });
  // A GPS start is not on the first point yet: getting there is the current step, with no fixed distance.
  return s.joining ? [{ to: byId(s.g, s.path[0]), distance: null, done: false, current: true }, ...list] : list;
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
