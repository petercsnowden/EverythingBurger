/* One place that answers "which controllers are there, and what are they doing?".

   Why this exists: on the Xbox's Edge browser a controller only reaches a page in "Use game controls" mode (the player switches it on by holding Menu; a page cannot do it), the mode and the
   controller numbers can start over whenever a new page loads, and a controller is only handed to a page once a button is pressed on it.
   So in couch play (couch.html) the sofa page stays open for the whole session and shows the game in a frame. It reads the controllers once and posts each frame's snapshot to that frame
   (?hub=1). Everything inside the game asks getPads() here instead of asking the browser, and gets the same answer whether it runs on its own or inside the sofa page. */
const Q = new URLSearchParams(location.search);
export const HUB = Q.has('hub') && window.parent !== window;
export const IS_XBOX = /Xbox/i.test(navigator.userAgent);
let snap = [], snapAt = 0;
if (HUB) addEventListener('message', e => {
    if (e.source !== window.parent || e.data?.t !== 'pads' || !Array.isArray(e.data.list)) return;
    snap = e.data.list; snapAt = performance.now();
});
/* A plain copy of a controller's state (what is posted to the game frame). */
export const copyPad = g => ({ index: g.index, id: g.id, connected: true, axes: Array.from(g.axes), buttons: Array.from(g.buttons, b => ({ pressed: !!b.pressed, value: +b.value || 0 })) });
/* The controllers the browser can see right now, as an array (nothing in it for an empty slot). */
export function livePads() {
    try { return [...(navigator.getGamepads?.() ?? [])].filter(g => g && g.connected); } catch { return []; }
}
/* The controllers this page should use. Inside the sofa page's frame: whatever the sofa page last sent (nothing, if it has gone quiet for a moment). */
export function getPads() {
    if (HUB) return performance.now() - snapAt < 700 ? snap : [];
    return livePads();
}
export const getPad = index => getPads().find(g => g.index === index) || null;
