// Downloads the whole app on the first visit. Resolves true once every file is stored.
export async function saveForOffline() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.register('sw.js');
    const failed = new Promise((_, reject) => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'redundant' && !registration.active) reject(Error('install failed')); });
    });
    await Promise.race([navigator.serviceWorker.ready, failed]); // ready only after every file was stored
    navigator.storage?.persist?.();
    return true;
  } catch {
    return false;
  }
}
