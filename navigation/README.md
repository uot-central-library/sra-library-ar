# Campus Navigator V1, isolated development branch

This branch preserves the existing 3D map and visitor statistics. No production deployment or changes to index.html.

## Current deliverable
- `navigation/routing.mjs`: deterministic shortest-path engine (Dijkstra), one-way edges, closed segments, accessible routing, Arabic/English destination search, input validation.
- Coordinates x/y must share one consistent projected metre-based coordinate system. Do not feed longitude/latitude directly for metric distance.
- Route geometry, building entrances and pedestrian edges MUST be surveyed and approved before public navigation. No fabricated campus routes.

## Graph contract
```json
{
  "nodes": [
    {"id":"gate-a","x":0,"y":0,"nameAr":"بوابة أ","nameEn":"Gate A"},
    {"id":"entrance-b","x":20,"y":0,"nameAr":"مدخل ب","nameEn":"Entrance B"}
  ],
  "edges": [
    {"from":"gate-a","to":"entrance-b","distance":20,"accessible":true,"closed":false,"oneWay":false}
  ]
}
```
Coordinates above are a synthetic contract example, not real UOT positions.

## Integration plan
1. Inspect original index.html, campus geometry, and server routes locally.
2. Create reviewed pedestrian graph from verified entrances, gates, sidewalks, ramps and restrictions.
3. Overlay computed route in the existing 3D scene, without replacing its renderer.
4. Add search, origin selection, QR location IDs, printable directions and shareable URL.
5. Add offline asset packaging, accessibility QA and no-internet regression tests.
6. Verify stats and branding remain unchanged, then seek approval for production deployment.

## Safety gates
- Never alter main or server deployment automatically.
- Do not expose visit data or admin PIN through navigation.
- Reject unknown locations and unreachable paths, do not draw straight lines through buildings.
- Run route tests, mobile visual tests and print checks before merge.
