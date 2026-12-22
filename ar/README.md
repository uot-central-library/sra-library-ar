# خارطة المكتبة المركزية بالواقع المعزز · SRA Library AR

MVP: الطابق الأرضي، من المدخل إلى غرفة الخدمات. **المسار الحالي `route.json` تجريبي وغير مقاس.** لا نشر إنتاجي قبل موافقة المالك.

## How it works
- Static files, no build step, no server code, no accounts, no cloud services.
- Camera feed stays on the phone (CSP allows same-origin requests only). QR decoding: jsQR, on device.
- Position is known **only** at a QR sign or when the student presses "I reached it". There is no GPS and no step counting.
- Direction between signs comes from the phone's gyroscope, reset at each sign. It drifts.
- The arrow is a screen overlay steered by heading. It is not anchored to the floor (no WebXR, no SLAM).

Not used: WebXR (no camera AR in iPhone Safari), AR.js (needs the marker to stay in view, much larger).

## Two ways to draw a path
- **Outdoors** (`walk-admin.html`): tap on an OpenStreetMap map, or walk and press "أضف موقعي". Guidance (`walk.html`) uses GPS and compass; expect 5-15 m error near buildings. Publish the downloaded `outdoor.json`; students see only routes marked confirmed. Map tiles come from openstreetmap.org in the editor only.
- **Inside** (`admin.html`): load a floor-plan image, tap two points of known distance, then tap the path. Result is unverified until measured on site.

## Run locally
From the repository root (Python 3):

```
python -m http.server 8000
```

Student app `http://localhost:8000/ar/`, route editor `http://localhost:8000/ar/admin.html`.
If `.mjs` files are served with the wrong type on Windows (blank page), use the test server or any host that sends `text/javascript`.

Phones need **HTTPS** for the camera and motion sensors; a plain LAN address will not work.

## Tests
```
node --test ar/tests/core.test.mjs navigation/routing.test.mjs
```
```
python ar/tests/e2e.py
```
The browser test uses a fake camera and synthetic motion events. It does not prove behaviour on a real phone or in the building.

## Recording the real route
1. Open `admin.html` on the phone used for the walk.
2. Stand at each point; enter its names, turn (relative to the previous walk) and the **tape-measured** distance. Tick "مؤكد" only after measuring.
3. For each point set which way the student faces while reading its sign.
4. Optional: the video panel estimates distance from walking time. It stays unverified.
5. "فحص المسودة على الهاتف" walks the draft. Then "حفظ نسخة" and "تنزيل route.json".
6. Replace `ar/route.json` on a review branch. With `"demo": false`, students are routed only over verified edges.

The editor saves in that browser only. The downloaded file is the backup; clearing browser data loses the draft.
More rooms, floors and buildings are more nodes and edges (`floor`, `building` fields). One file holds one connected graph; stairs are ordinary edges.
The editor builds trees (each new point hangs off an existing one). Loops need a hand-added edge in the JSON.

## QR signs
Set the published HTTPS address in the editor, create and print the sheets. The entrance sheet is the student QR.
Mount each at eye height, flat, facing the direction recorded for it.

## Publish and roll back
- Publish: any static HTTPS host serving `ar/`, `navigation/` and `assets/` with the same relative layout.
- Roll back: redeploy the previous commit (`git revert`). Phones fetch the network first, so they pick it up on next open.
- When the list of cached files changes, bump `CACHE` in `sw.js`.

## Field test (not done yet)
Record pass/fail per phone: iPhone (Safari), Android (Chrome), one low-end Android.

| Check | iPhone | Android | Low-end |
|---|---|---|---|
| Native camera opens the entrance QR | | | |
| Camera and motion permission prompts | | | |
| Arrow correct after each turn | | | |
| Heading drift at the end of the longest leg (degrees) | | | |
| Wrong-direction warning | | | |
| In-app scan distance and angle for each sign | | | |
| Arrival at Services Room | | | |
| Reload in airplane mode | | | |
| Battery, heat, smoothness over 5 minutes | | | |

## Third-party
`vendor/jsQR.js` 1.4.0 (Apache-2.0, `vendor/jsQR.LICENSE`), `vendor/qrcode.js` qrcode-generator 1.4.4 (MIT, header in file), `vendor/leaflet.js` 1.9.4 (BSD-2-Clause, `vendor/leaflet.LICENSE`).
