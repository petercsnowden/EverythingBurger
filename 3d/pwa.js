// Lets the 3D experience be installed (Add to Home Screen) and caches its big files.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
