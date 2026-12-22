// Where the camera points, from the phone's motion sensors.
// Outdoors: the compass (true bearing). Indoors: the gyroscope's relative yaw, aligned at a QR sign.
import { norm } from './graph.mjs';
import { cameraHeading } from './guide.mjs';

const STALE_MS = 3000;

export function createCompass(onChange) {
  let yaw, yawAt, compass, compassAt, offset, northOffset;
  const reset = () => { yaw = compass = offset = northOffset = null; yawAt = compassAt = 0; };
  // Each source expires on its own: a silent compass must not live on the gyroscope's events.
  const fresh = (value, at) => (Date.now() - at > STALE_MS ? null : value);

  function read(e) {
    const h = cameraHeading(e.alpha, e.beta, e.gamma);
    if (h === null) return;
    if (Number.isFinite(e.webkitCompassHeading)) { // iOS: relative alpha plus a compass reading
      if (Math.abs(e.beta) < 60) northOffset = e.webkitCompassHeading - h;
      compass = norm(northOffset === null ? e.webkitCompassHeading : h + northOffset);
      compassAt = Date.now();
    } else if (e.absolute) {
      compass = h;
      compassAt = Date.now();
    }
    // Android sends both streams with different zeros: stick to the relative one for the gyroscope.
    if (e.type === 'deviceorientation') { yaw = h; yawAt = Date.now(); }
    onChange();
  }

  reset();
  const events = ['deviceorientation', 'deviceorientationabsolute'];
  return {
    listen() { events.forEach(type => addEventListener(type, read)); },
    stop() { events.forEach(type => removeEventListener(type, read)); reset(); },
    outdoors: () => fresh(compass, compassAt),
    indoors: () => (yaw === null || offset === null ? null : fresh(norm(yaw + offset), yawAt)),
    calibrated: () => offset !== null,
    resetIndoor() { offset = null; },
    // The student is facing the sign, whose direction on the floor plan is `face`.
    align(face) { if (yaw !== null && face != null) offset = face - yaw; },
  };
}
