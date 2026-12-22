// The first GPS fix good enough to trust. Indoors there is usually none, and that is the answer: null.
export function firstGoodFix({ maxAccuracy = 30, timeout = 20000 } = {}) {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    let watch = null, done = false;
    const finish = fix => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (watch !== null) navigator.geolocation.clearWatch(watch);
      resolve(fix);
    };
    const timer = setTimeout(finish, timeout, null);
    watch = navigator.geolocation.watchPosition(p => {
      if (p.coords.accuracy <= maxAccuracy) finish({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy });
    }, () => finish(null), { enableHighAccuracy: true, maximumAge: 0 });
    if (done) navigator.geolocation.clearWatch(watch);
  });
}
