/* Operator mode (press 8): fly through the room, pick other visitors up and put them wherever you like.
   It only works for someone who knows the key set on the server (see multiplayer-server/README.md).
     W A S D / arrows   fly (the way you are looking)      Space or E   up      Q or Z   down      Shift   faster
     hold left click    pick up the visitor under the crosshair; wheel = nearer / farther; let go to drop (a quick flick throws them)
     right click        bring the visitor under the crosshair to you
     B                  bring everybody to you (they are spread out around you)
     N                  send everybody back to their spawn points      X   send just the visitor under the crosshair back to spawn
     K                  time of day for everybody: clock -> day -> evening -> night      L   weather for everybody: clock -> clear -> drizzle -> rain -> storm -> snow -> fog -> hot noon
     R                  a swarm of rats follows the visitor under the crosshair (press R with nobody under it to send the rats away)
     F                  freeze / unfreeze the visitor under the crosshair (they cannot move until you unfreeze)
     Y                  a haunting for everybody: lights flicker, an eerie wind, far-off footsteps (45 s; Y again ends it)
     U                  a parade of rats in paper hats follows you around (U again ends it)
     T                  hide yourself from everyone (or show yourself again)
     Enter              say something to everyone      8   leave operator mode */

export function createOperator({ THREE, camera, player, mp, keys, toast = () => {}, onEnter = () => {}, onExit = () => {} }) {
    const KEY = 'eb_opkey';
    let active = false, authed = false, held = null, hidden = false, lastSend = 0, speedMul = 1;
    const frozen = new Set(), trail = [];
    const TIMES = [['the clock', null], ['day', 0], ['evening', 0.55], ['night', 1]], WEATHERS = ['clock', 'clear', 'drizzle', 'rain', 'storm', 'snow', 'fog', 'hotnoon'];
    let timeI = 0, wxI = 0, hauntOn = false, paradeOn = false;
    const sendSky = () => mp.opSky({ weather: wxI ? WEATHERS[wxI] : null, night: TIMES[timeI][1] });
    const dir = new THREE.Vector3(), tmp = new THREE.Vector3(), v1 = new THREE.Vector3();

    const css = document.createElement('style');
    css.textContent = `
    #op-hud { position: fixed; left: 50%; top: max(10px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 25; display: none; max-width: min(760px, 94vw); padding: 6px 16px; text-align: center; font: 700 13px var(--body, Georgia, serif); background: #1c1814; color: #FFE49F; border: 3px solid #000; border-radius: 14px; pointer-events: none; }
    #op-hud b { color: #FF6031; font-family: var(--display, Georgia, serif); font-weight: 400; letter-spacing: .05em; font-size: 15px; }
    #op-hud.on { display: block; }
    #op-tallybar { position: fixed; right: 12px; top: calc(max(10px, env(safe-area-inset-top)) + 64px); z-index: 25; display: none; padding: 7px 12px; font: 700 14px var(--body, Georgia, serif); background: #95D4F0; color: #1c1814; border: 2px solid #1c1814; border-radius: 10px; pointer-events: none; }
    #op-tallybar.on { display: block; }
    #op-aim { position: fixed; left: 50%; top: calc(50% + 26px); transform: translateX(-50%); z-index: 25; display: none; padding: 3px 12px; font: 700 14px var(--body, Georgia, serif); background: #FFE49F; color: #000; border: 2.5px solid #000; border-radius: 999px; pointer-events: none; }
    #op-aim.on { display: block; }
    #op-say { position: fixed; left: 50%; top: 40%; transform: translateX(-50%); z-index: 40; display: none; padding: 12px 16px; background: #FFE49F; border: 4px solid #000; border-radius: 16px; }
    #op-say.on { display: block; }
    #op-say input { width: min(420px, 78vw); padding: 7px 12px; font: 400 16px var(--body, Georgia, serif); border: 2px solid #000; border-radius: 999px; }
    #op-msg { position: fixed; left: 50%; top: 18%; transform: translateX(-50%); z-index: 45; display: none; max-width: min(640px, 90vw); padding: 12px 24px; text-align: center; font: 400 clamp(22px, 4.4vw, 34px)/1.15 var(--display, Georgia, serif); background: #1c1814; color: #FFE49F; border: 4px solid #FF6031; border-radius: 18px; }
    #op-msg.on { display: block; }`;
    document.head.append(css);
    const mk = (id, cls = '') => { const d = document.createElement('div'); d.id = id; document.body.append(d); return d; };
    const hud = mk('op-hud'), tallyBar = mk('op-tallybar'), aimEl = mk('op-aim'), sayBox = mk('op-say'), msgEl = mk('op-msg');
    hud.innerHTML = '<b>OPERATOR</b> &nbsp; WASD fly · Space/E up · Q/Z down · Shift fast · hold click = pick up (wheel: distance) · right click = bring here · F freeze · B bring all · N all to spawn · X one to spawn · K time · L weather · R rats follow one visitor · Y haunt · U rat parade · T hide · Enter announce · 8 leave &nbsp; V AI-notice votes';
    const sayIn = document.createElement('input'); sayIn.type = 'text'; sayIn.maxLength = 140; sayIn.placeholder = 'Say it to everyone (Enter to send, Esc to cancel)'; sayBox.append(sayIn);
    let msgTimer = 0;
    let tallyWait = 0;
    function askTally() {                                                 // asks the server for the vote count; says so if the server never answers (it has not been redeployed)
        mp.opTally(); clearTimeout(tallyWait);
        tallyWait = setTimeout(() => { tallyBar.textContent = 'AI Notice votes: no answer from the server (redeploy it: npx wrangler deploy in 3d/multiplayer-server)'; }, 5000);
    }
    function showMessage(text) { msgEl.textContent = text; msgEl.classList.add('on'); clearTimeout(msgTimer); msgTimer = setTimeout(() => msgEl.classList.remove('on'), 6000); }

    /* ---- the visitor under the crosshair ---- */
    function lookTarget() {
        camera.getWorldDirection(dir);
        let best = null;
        for (const p of mp.players) {
            tmp.copy(p.pos).sub(camera.position);
            const t = tmp.dot(dir); if (t < 0.5 || t > 150) continue;
            const miss = v1.copy(dir).multiplyScalar(t).sub(tmp).length();
            if (miss < 0.35 + t * 0.03 && (!best || t < best.t)) best = { id: p.id, name: p.name, t };
        }
        return best;
    }
    const sendHold = (id, extra = {}) => mp.opMove(id, { hold: true, ...extra });

    /* ---- turning it on and off ---- */
    function waitAuth() {
        return new Promise(resolve => {
            const t = setTimeout(() => resolve(null), 9000);
            operatorReply = m => { clearTimeout(t); resolve(m); };
            mp.opAuth(sessionStorage.getItem(KEY) || '');
        });
    }
    let operatorReply = null, tallyShow = false, tallyTimer = 0;
    async function enable() {
        if (!mp.connected) { toast('Operator mode needs the multiplayer connection', 2500); return; }
        if (!authed) {
            let key = null; try { key = sessionStorage.getItem(KEY); } catch { /* fine */ }
            if (!key) {
                try { document.exitPointerLock?.(); } catch { /* fine */ }
                key = window.prompt('Operator key:'); if (!key) return;
                try { sessionStorage.setItem(KEY, key); } catch { /* fine */ }
            }
            const r = await waitAuth();
            if (!r || r.t !== 'opok') { try { sessionStorage.removeItem(KEY); } catch { /* fine */ } toast(r && r.set === false ? 'Operator mode is not set up on the server (see the README)' : 'Not the operator key', 3500); return; }
            authed = true;
        }
        active = true; hud.classList.add('on'); tallyBar.classList.add('on'); tallyBar.textContent = 'AI Notice votes: asking the server…'; onEnter(); toast('Operator mode on', 1500);
        askTally(); clearInterval(tallyTimer); tallyTimer = setInterval(() => { if (active) askTally(); }, 30000);
    }
    function disable() {
        if (held) { release(); }
        for (const id of frozen) mp.opMove(id, { hold: false });
        frozen.clear();
        if (hidden) { hidden = false; mp.setHidden(false); }
        active = false; hud.classList.remove('on'); tallyBar.classList.remove('on'); clearTimeout(tallyWait); aimEl.classList.remove('on'); sayBox.classList.remove('on');
        onExit(); toast('Operator mode off', 1500);
    }

    /* ---- holding someone ---- */
    function release() {
        if (!held) return;
        // a flick: how fast the held spot was moving over the last moment
        let vx = 0, vy = 0, vz = 0;
        const now = performance.now(), old = trail.find(p => now - p.t < 220);
        if (old && trail.length) { const last = trail[trail.length - 1], dt = Math.max(0.05, (last.t - old.t) / 1000); vx = (last.x - old.x) / dt; vy = (last.y - old.y) / dt; vz = (last.z - old.z) / dt; }
        const sp = Math.hypot(vx, vy, vz), k = sp > 16 ? 16 / sp : 1;
        mp.opMove(held.id, { hold: false, v: [vx * k, vy * k, vz * k] });
        held = null; trail.length = 0;
    }
    addEventListener('pointerdown', e => {
        if (!active || e.target?.tagName === 'INPUT') return;
        if (e.button === 0) {
            const t = lookTarget();
            if (t) { held = { id: t.id, dist: Math.max(1.5, t.t) }; trail.length = 0; frozen.delete(t.id); }
        } else if (e.button === 2) {
            const t = lookTarget(); camera.getWorldDirection(dir);
            if (t) mp.opMove(t.id, { hold: false, p: [camera.position.x + dir.x * 3, camera.position.y + dir.y * 3, camera.position.z + dir.z * 3] });
        } else return;
        e.stopImmediatePropagation(); e.preventDefault();
    }, true);
    addEventListener('pointerup', e => { if (active && e.button === 0 && held) { release(); e.stopImmediatePropagation(); } }, true);
    addEventListener('contextmenu', e => { if (active) e.preventDefault(); }, true);
    addEventListener('wheel', e => {
        if (!active) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (held) held.dist = Math.max(1.2, Math.min(60, held.dist * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
        else speedMul = Math.max(0.3, Math.min(6, speedMul * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    }, { passive: false, capture: true });
    addEventListener('keydown', e => {
        if (e.code === 'Digit8' && !e.repeat && e.target?.tagName !== 'INPUT' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {
            e.stopImmediatePropagation(); e.preventDefault();
            if (active) disable(); else enable();
            return;
        }
        if (!active) return;
        if (sayBox.classList.contains('on')) {                                    // typing an announcement
            if (e.code === 'Enter') { const text = sayIn.value.trim(); if (text) mp.opSay(text); sayIn.value = ''; sayBox.classList.remove('on'); sayIn.blur(); }
            else if (e.code === 'Escape') { sayBox.classList.remove('on'); sayIn.blur(); }
            e.stopImmediatePropagation(); return;
        }
        if (e.code === 'Enter') { try { document.exitPointerLock?.(); } catch { /* fine */ } sayBox.classList.add('on'); setTimeout(() => sayIn.focus(), 0); e.stopImmediatePropagation(); e.preventDefault(); return; }
        if (e.code === 'KeyV' && !e.repeat) { tallyShow = true; askTally(); }
        else if (e.code === 'KeyT' && !e.repeat) { hidden = !hidden; mp.setHidden(hidden); toast(hidden ? 'Hidden from everyone' : 'Visible again', 1500); }
        else if (e.code === 'KeyB' && !e.repeat) { mp.opAll({ p: [camera.position.x, camera.position.y, camera.position.z] }); toast('Everybody brought to you', 1500); }
        else if (e.code === 'KeyN' && !e.repeat) { mp.opAll({ spawn: true }); toast('Everybody sent back to their spawn points', 1800); }
        else if (e.code === 'KeyX' && !e.repeat) { const t = lookTarget(); if (t) { frozen.delete(t.id); mp.opMove(t.id, { hold: false, spawn: true }); toast(`${t.name || 'They'} sent back to spawn`, 1500); } }
        else if (e.code === 'KeyK' && !e.repeat) { timeI = (timeI + 1) % TIMES.length; sendSky(); toast(`Time for everybody: ${TIMES[timeI][0]}`, 1800); }
        else if (e.code === 'KeyR' && !e.repeat) { const t = lookTarget(); if (t) { mp.opRats({ id: t.id, n: 24 }); toast(`Rats are following ${t.name || 'Guest'}`, 1800); } else { mp.opRats({ id: null }); toast('Rats sent away', 1500); } }
        else if (e.code === 'KeyY' && !e.repeat) { hauntOn = !hauntOn; mp.opHaunt(hauntOn); toast(hauntOn ? 'Haunting for everybody (45 s)' : 'Haunting over', 1800); }
        else if (e.code === 'KeyU' && !e.repeat) { paradeOn = !paradeOn; mp.opParade(paradeOn); toast(paradeOn ? 'Rat parade: they follow you (walk, don\'t fly)' : 'Rat parade over', 2200); }
        else if (e.code === 'KeyL' && !e.repeat) { wxI = (wxI + 1) % WEATHERS.length; sendSky(); toast(`Weather for everybody: ${WEATHERS[wxI] === 'clock' ? 'follows the clock' : WEATHERS[wxI] === 'hotnoon' ? 'hot noon' : WEATHERS[wxI]}`, 1800); }
        else if (e.code === 'KeyF' && !e.repeat) {
            const t = lookTarget();
            if (t) { if (frozen.has(t.id)) { frozen.delete(t.id); mp.opMove(t.id, { hold: false }); toast(`${t.name || 'They'} can move again`, 1500); } else { frozen.add(t.id); sendHold(t.id); toast(`${t.name || 'They'} frozen`, 1500); } }
        }
        else if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE', 'KeyQ', 'KeyZ', 'ShiftLeft', 'ShiftRight'].includes(e.code)) return;     // (everything else carries on as usual)
        e.stopImmediatePropagation();
        if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
        keys.add(e.code);
    }, true);
    addEventListener('keyup', e => { if (active) keys.delete(e.code); }, true);

    return {
        handle(m) {
            if (m.t === 'opok' || m.t === 'opno') { operatorReply?.(m); operatorReply = null; }
            else if (m.t === 'opsay') showMessage(m.text);
            else if (m.t === 'optally') { clearTimeout(tallyWait); const el = tallyBar; const txt = `AI Notice: ${m.up} approve · ${m.down} disapprove (${m.total} votes)`; if (el) el.textContent = txt; if (tallyShow) { showMessage(txt); tallyShow = false; } }
        },
        get active() { return active; },
        showMessage,
        update(dt) {                                                             // each frame while flying
            let f = 0, s = 0, u = 0;
            if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
            if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
            if (keys.has('Space') || keys.has('KeyE')) u += 1; if (keys.has('KeyQ') || keys.has('KeyZ')) u -= 1;
            const sp = 9 * speedMul * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1);
            camera.getWorldDirection(dir);
            const fl = Math.hypot(dir.x, dir.z) || 1, fx = dir.x / fl, fz = dir.z / fl;
            player.pos.x += (dir.x * f + -fz * s) * sp * dt;             // forward goes where you look (up and down too); sideways stays level
            player.pos.z += (dir.z * f + fx * s) * sp * dt;
            player.pos.y += (dir.y * f + u) * sp * dt;
            const now = performance.now();
            const tg = held ? null : lookTarget();
            aimEl.textContent = held ? `Holding ${mp.nameOf?.(held.id) ?? ''}` : tg ? (tg.name || 'Guest') : '';
            aimEl.classList.toggle('on', !!(held || tg));
            if (held) {
                camera.getWorldDirection(dir);
                const p = [camera.position.x + dir.x * held.dist, camera.position.y + dir.y * held.dist, camera.position.z + dir.z * held.dist];
                trail.push({ t: now, x: p[0], y: p[1], z: p[2] }); while (trail.length > 12) trail.shift();
                if (now - lastSend > 45) { lastSend = now; sendHold(held.id, { p }); }
            }
            if (frozen.size && now - (this._ka ?? 0) > 900) { this._ka = now; for (const id of frozen) sendHold(id); }          // (they stay frozen only while the operator keeps saying so)
        },
    };
}
