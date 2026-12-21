/* Game controller support (Xbox, PlayStation and most others, through the browser's Gamepad API).
   While you play, the controller does what the keyboard and mouse do: it sends the same key presses to the page, so every existing key just works.
   While a menu is on screen (the welcome panel, the album, the camera settings, the laptop...) the sticks and D-pad move a bright orange outline from
   button to button, A presses it and B goes back.

     Left stick  walk                 Right stick  look
     A  jump (Space)                  B  kneel (Shift, hold)         X  use / sit / laptop / radio (E)       Y  pick up (G, hold)
     RT shove or draw the bow (hold)  LT put the bow away            LB  throw a ball (Q)                    RB  take a photo (P)
     D-pad left / up / right  happy, angry, laughing (1, 2, 3)       D-pad down  the controls list (?)
     View  photo album (L)            Menu  camera settings (and back, in menus)
     R3  conga line (J)
*/
import { getPads, getPad, IS_XBOX, HUB } from './padhub.js';
const DEAD = 0.2;
/* Couch play (couch.html): each player's screen is its own page inside a split screen, and the page above reads the controllers and passes each one its controller's state (?pad=0, ?pad=1 ...). */
const SPLIT_PAD = (() => { const m = location.search.match(/[?&]pad=(\d+)/); return m ? +m[1] : -1; })();
/* Couch play on one page (couch.html): ?couch=<first player's controller>,<second player's controller>,... The first player is the one this page belongs to; the others are guests (potatogame.js). 'k' = the keyboard. */
const COUCH = (() => { const m = location.search.match(/[?&]couch=([^&]*)/); return m ? decodeURIComponent(m[1]).split(',') : null; })();
const COUCH_PAD = COUCH ? (/^\d+$/.test(COUCH[0]) ? +COUCH[0] : -2) : -1;        // -1: not couch play; -2: the first player uses the keyboard
try { if (COUCH_PAD >= 0) window.__couchLeadPad = COUCH_PAD; } catch { /* fine */ }
let splitSnap = null;
if (SPLIT_PAD >= 0) addEventListener('message', e => { if (e.source === parent && e.data?.t === 'pad' && e.data.i === SPLIT_PAD) splitSnap = e.data; });
const BUTTON_KEYS = { 0: 'Space', 1: 'ShiftLeft', 2: 'KeyE', 3: 'KeyG', 4: 'KeyQ', 5: 'KeyP', 8: 'KeyL', 11: 'KeyJ', 12: 'Digit2', 14: 'Digit1', 15: 'Digit3' };

export function createGamepad({ menuOpen, look, fire, cancelBow, openHelp, openMenu, toast = () => {} }) {
    try { navigator.gamepadInputEmulation = 'gamepad'; } catch { /* (the Xbox browser: let the page have the controller instead of a mouse pointer) */ }
    const move = { f: 0, s: 0 };
    /* The Xbox browser only hands a page its controllers in "Use game controls" mode, which the player switches on by HOLDING Menu (a page cannot do it). If nothing shows up, say so once. */
    if (IS_XBOX && !HUB && COUCH_PAD === -1 && SPLIT_PAD < 0) setTimeout(() => { if (!used && !getPads().length) toast('Using a controller? Hold the Menu button, choose \u201cUse game controls\u201d, then press A.', 7000); }, 12000);
    let used = false, pad = null, prev = [], focusEl = null, navT = 0, wasMenu = false, lastName = '';
    const style = document.createElement('style');
    style.textContent = '.pad-focus { outline: 4px solid #FF6031 !important; outline-offset: 3px !important; border-radius: 6px; box-shadow: 0 0 0 7px rgba(255,255,255,.85) !important; }';
    document.head.append(style);
    const sendKey = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code.replace(/^(Key|Digit)/, '').toLowerCase(), bubbles: true, cancelable: true }));
    addEventListener('gamepadconnected', e => { used = true; toast(`Controller connected: ${e.gamepad.id.split('(')[0].trim().slice(0, 30)}`, 2200); });
    const axis = v => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * (a - DEAD) / (1 - DEAD); };

    /* ---- menus: move the outline to the nearest button in the direction pushed ---- */
    const visible = el => { if (el.disabled || el.closest('[hidden], .hidden')) return false; const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none'; };
    function items() {
        const list = [...document.querySelectorAll('button, a[href], input, select, summary, [role="button"]')].filter(visible);
        const top = list.filter(el => { const r = el.getBoundingClientRect(), p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return p && (p === el || el.contains(p) || p.contains(el)); });      // (not hidden behind another panel)
        return top.length ? top : list;
    }
    function setFocus(el) {
        focusEl?.classList.remove('pad-focus'); focusEl = el;
        if (el) { el.classList.add('pad-focus'); try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* fine */ } }
    }
    function navigate(dx, dy) {
        const all = items(); if (!all.length) return;
        if (!focusEl || !all.includes(focusEl)) { setFocus(all.find(e => e.id === 'enter') || all.find(e => e.classList.contains('lap-x')) || all[0]); return; }
        const c = focusEl.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
        let best = null, bs = 1e9;
        for (const el of all) {
            if (el === focusEl) continue;
            const r = el.getBoundingClientRect(), ex = r.left + r.width / 2 - cx, ey = r.top + r.height / 2 - cy;
            const along = dx ? ex * dx : ey * dy, across = dx ? Math.abs(ey) : Math.abs(ex);
            if (along <= 4) continue;
            const s = along + across * 2.2;
            if (s < bs) { bs = s; best = el; }
        }
        if (best) setFocus(best);
    }
    function press() {
        if (!focusEl) return;
        const el = focusEl;
        if (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'search')) { el.focus(); return; }
        if (el.tagName === 'INPUT' && el.type === 'checkbox') { el.click(); return; }
        el.click();
    }
    function adjust(dir) {                                    // a slider is focused: left / right changes it
        if (focusEl?.tagName === 'INPUT' && focusEl.type === 'range') {
            const st = +focusEl.step || 1; focusEl.value = String(+focusEl.value + dir * st);
            focusEl.dispatchEvent(new Event('input', { bubbles: true })); focusEl.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
        }
        return false;
    }

    function update(dt) {
        const pads = SPLIT_PAD >= 0 ? (splitSnap ? [{ connected: true, axes: splitSnap.axes, buttons: splitSnap.buttons }] : []) : COUCH_PAD === -2 ? [] : COUCH_PAD >= 0 ? [getPad(COUCH_PAD)].filter(Boolean) : getPads();
        pad = pads.find(p => p.connected && p.axes.length >= 2) || null;
        if (COUCH_PAD >= 0 && pad) { try { window.__couchLeadPad = pad.index; } catch { /* fine */ } }
        move.f = move.s = 0;
        if (!pad) { if (prev.length) prev = []; return; }
        const b = i => !!pad.buttons[i]?.pressed, v = i => pad.buttons[i]?.value ?? 0;
        const was = i => !!prev[i];
        const any = pad.buttons.some(x => x.pressed) || pad.axes.some(a => Math.abs(a) > 0.5);
        if (any) used = true;
        if (!used) { prev = pad.buttons.map(x => x.pressed); return; }
        const lx = axis(pad.axes[0] ?? 0), ly = axis(pad.axes[1] ?? 0), rx = axis(pad.axes[2] ?? 0), ry = axis(pad.axes[3] ?? 0);
        const menu = menuOpen();
        if (menu !== wasMenu) {                                // (menu opened or closed: let go of everything that was held)
            if (!menu) { setFocus(null); }
            if (menu) { for (const [i, code] of Object.entries(BUTTON_KEYS)) if (was(+i)) sendKey(code, false); if (prev.rt) { prev.rt = false; fire(false); } }
            wasMenu = menu; navT = 0.25;
        }
        const edge = i => b(i) && !was(i), up = i => !b(i) && was(i);
        if (menu) {
            navT -= dt;
            let dx = 0, dy = 0;
            if (b(14) || lx < -0.6) dx = -1; else if (b(15) || lx > 0.6) dx = 1;
            if (b(12) || ly < -0.6) dy = -1; else if (b(13) || ly > 0.6) dy = 1;
            if ((dx || dy) && navT <= 0) {
                if (!(dx && adjust(dx))) navigate(dx, dy);
                navT = (edge(12) || edge(13) || edge(14) || edge(15)) ? 0.32 : 0.14;
            }
            if (!dx && !dy) navT = Math.min(navT, 0);
            if (edge(0)) { if (!focusEl) navigate(0, 1); press(); }
            if (edge(1) || edge(9)) { sendKey('Escape', true); sendKey('Escape', false); }
            if (edge(3) && focusEl?.tagName === 'INPUT' && focusEl.type === 'text') focusEl.value = '';
            if (ry) { const sc = [...document.querySelectorAll('#help, #cam-panel, #album-grid, .album-grid, #album')].find(e => visible(e) && e.scrollHeight > e.clientHeight + 4); if (sc) sc.scrollTop += ry * 700 * dt; }
        } else {
            move.s = lx; move.f = -ly;
            if (rx || ry) look(Math.sign(rx) * rx * rx * 1100 * dt, Math.sign(ry) * ry * ry * 750 * dt);
            for (const [i, code] of Object.entries(BUTTON_KEYS)) { if (edge(+i)) sendKey(code, true); else if (up(+i)) sendKey(code, false); }
            if (edge(13)) openHelp();
            if (edge(9)) openMenu();
            if (v(7) > 0.5 && !(prev.rt)) { prev.rt = true; fire(true); } else if (v(7) <= 0.4 && prev.rt) { prev.rt = false; fire(false); }
            if (v(6) > 0.5 && !prev.lt) { prev.lt = true; cancelBow(); } else if (v(6) <= 0.4) prev.lt = false;
        }
        const rt = prev.rt, lt = prev.lt;
        prev = pad.buttons.map(x => x.pressed); prev.rt = rt; prev.lt = lt;
    }
    return { update, move, get active() { return used && !!pad; }, get used() { return used; } };
}
