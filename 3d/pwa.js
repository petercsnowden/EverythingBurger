// Home-screen app support: installs a service worker (caches the big files) and, when the page is running as the installed app,
// hides links back to the main website, keeps the screen landscape and fits it edge to edge.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
(function () {
  var mm = function (q) { try { return matchMedia(q).matches; } catch (e) { return false; } };
  var app = navigator.standalone === true || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || /[?&]app=1/.test(location.search);
  if (!app) return;
  var root = document.documentElement;
  root.classList.add('app');
  var st = document.createElement('style');
  st.textContent =
    'html.app .back{display:none !important}' +
    'html.app,html.app body{height:100%;overflow:hidden;overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '#eb-rotate{position:fixed;inset:0;z-index:2147483647;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#FFE49F;color:#1c1814;text-align:center;font:700 22px/1.25 "Averia Serif Libre",Georgia,serif;padding:24px}' +
    '#eb-rotate svg{width:84px;height:84px;animation:eb-tilt 2.4s ease-in-out infinite}' +
    '@keyframes eb-tilt{0%,30%{transform:rotate(0)}60%,100%{transform:rotate(-90deg)}}' +
    '@media (orientation:portrait){html.app.touch-device #eb-rotate{display:flex}}';
  document.head.appendChild(st);
  var touch = navigator.maxTouchPoints > 0 && mm('(pointer: coarse)');
  if (touch) root.classList.add('touch-device');
  function addRotate() {
    if (!touch || document.getElementById('eb-rotate')) return;
    var d = document.createElement('div'); d.id = 'eb-rotate';
    d.innerHTML = '<svg viewBox="0 0 64 64" fill="none" stroke="#1c1814" stroke-width="4" stroke-linejoin="round"><rect x="20" y="6" width="24" height="52" rx="5"/><path d="M29 51h6"/></svg><div>Turn your device sideways</div>';
    document.body.appendChild(d);
  }
  if (document.body) addRotate(); else addEventListener('DOMContentLoaded', addRotate);
  // Android lets an installed app lock the screen to landscape (iPhone and iPad ignore this, so they get the message above instead).
  try { if (touch && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {}
})();
