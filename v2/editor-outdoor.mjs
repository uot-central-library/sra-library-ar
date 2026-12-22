import { hasGeo } from './graph.mjs';
import { $ } from './ui.mjs';

export function createOutdoorMap({ addNode, pick, status }) {
  // Outdoor map.
  const map = L.map('osm').setView([33.3152, 44.3661], 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', referrerPolicy: 'origin' }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const round = v => Number(v.toFixed(6));
  map.on('click', e => addNode({ lat: round(e.latlng.lat), lon: round(e.latlng.wrap().lng) }));

  const position = use => navigator.geolocation.getCurrentPosition(use, () => status('تعذر تحديد الموقع.'), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  $('here').onclick = () => position(p => {
    if (p.coords.accuracy > 20) return status(`دقة GPS ضعيفة (±${Math.round(p.coords.accuracy)} م). أعد المحاولة.`);
    addNode({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) });
    map.setView([p.coords.latitude, p.coords.longitude], 19);
  });
  $('locate').onclick = () => position(p => map.setView([p.coords.latitude, p.coords.longitude], 18));
  function render(g, selected, node) {
    layer.clearLayers();
      for (const e of g.edges) {
        const a = node(e.a), b = node(e.b);
        if (hasGeo(a) && hasGeo(b)) L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { dashArray: e.verified ? null : '6 6' }).addTo(layer);
      }
      for (const n of g.nodes.filter(hasGeo)) {
        L.circleMarker([n.lat, n.lon], { radius: n.id === selected ? 10 : 6, color: n.id === selected ? 'orange' : 'blue', bubblingMouseEvents: false }).on('click', () => pick(n.id)).addTo(layer);
      }
  }
  function fit(g) {
    const geo = g.nodes.filter(hasGeo);
    if (geo.length) map.fitBounds(geo.map(n => [n.lat, n.lon]), { maxZoom: 18 });
  }
  return { render, fit, invalidateSize: () => map.invalidateSize() };
}
