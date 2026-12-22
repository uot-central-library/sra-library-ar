// The destination hierarchy: area (building or group) then place. Pure functions over the graph.
import { hasGeo, hasLocal, sameBuilding } from './graph.mjs';

const CAMPUS = { id: '', nameAr: 'الحرم الجامعي', nameEn: 'Campus' };

// Areas that have at least one place, each with its places; places without an area come last.
export function placeGroups(g) {
  const places = g.nodes.filter(n => n.place);
  return [...(g.areas ?? []), CAMPUS]
    .map(area => ({ area, places: places.filter(n => (n.area ?? '') === area.id) }))
    .filter(group => group.places.length);
}

// Standing at a building's door: the places that can be continued to inside it.
export function insidePlaces(g, nodeId) {
  const door = g.nodes.find(n => n.id === nodeId);
  if (!door?.area || !hasGeo(door) || !hasLocal(door)) return [];
  return g.nodes.filter(n => n.place && n.id !== door.id && n.area === door.area && hasLocal(n));
}

// Moves a point to another building, together with everything drawn on the same floor frame with it,
// so a corridor is never left half in one building. Mutates g.
export function moveToArea(g, nodeId, area) {
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const links = g.edges.map(e => [byId.get(e.a), byId.get(e.b)]).filter(([a, b]) => sameBuilding(a, b));
  const cluster = new Set([byId.get(nodeId)]);
  for (const n of cluster) for (const [a, b] of links) { if (a === n) cluster.add(b); if (b === n) cluster.add(a); }
  for (const n of cluster) n.area = area;
}
