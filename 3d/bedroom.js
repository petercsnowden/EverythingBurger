import { sfx } from './sounds.js';
/* Things to use in the bedroom (press E at them):
     the ceiling light  - look up at the fixture: switches it on and off
     the laptop         - it stands open on the desk with the website on its screen; E opens the real site in a window
     the chairs         - E sits you down; the chair carries you if somebody lifts or pushes it. E, Space or a walking key gets you up. */

const KEY = 'everythingBurger.roomLight';


/* The laptop's screen: the website's front page, put together from the site's own pictures in the same places the page puts them
   (positions are in 'vw', a hundredth of the page width, exactly as in styles.css). Anything that can't be loaded is just left out. */
function drawScreen(cv, done) {
    const work = document.createElement('canvas'); work.width = cv.width; work.height = cv.height;
    const ctx0 = cv.getContext('2d'), ctx = work.getContext('2d'), W = cv.width, H = cv.height, BAR = 34, vw = W / 100, B = '../assets/images/';
    const paint = () => {
        ctx.fillStyle = '#FFE49F'; ctx.fillRect(0, 0, W, H);
        ctx.save(); ctx.beginPath(); ctx.rect(0, BAR, W, H - BAR); ctx.clip(); ctx.translate(0, BAR);
        for (const L of layers) L.draw?.(ctx);
        ctx.restore();
        ctx.fillStyle = '#e9e9ec'; ctx.fillRect(0, 0, W, BAR);                              // a browser bar along the top
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect?.(W * 0.18, 6, W * 0.64, BAR - 12, 10); ctx.fill();
        ctx.fillStyle = '#555'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('everythingburger.studio', W / 2, BAR / 2);
        ctx.fillStyle = '#ff5f57'; ctx.beginPath(); ctx.arc(16, BAR / 2, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#febc2e'; ctx.beginPath(); ctx.arc(32, BAR / 2, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#28c840'; ctx.beginPath(); ctx.arc(48, BAR / 2, 5, 0, 7); ctx.fill();
        // stylise: chunky pixels and faint scan lines, so it reads as a screen and costs less to look at
        const small = document.createElement('canvas'); small.width = 176; small.height = 110;
        small.getContext('2d').drawImage(work, 0, 0, small.width, small.height);
        ctx0.imageSmoothingEnabled = false; ctx0.drawImage(small, 0, 0, W, H);
        ctx0.fillStyle = 'rgba(0,0,0,0.10)'; for (let y = 0; y < H; y += 6) ctx0.fillRect(0, y, W, 2);
        done();
    };
    const circle = (color, left, top, size) => ({ z: 0, draw: c => { c.fillStyle = color; c.beginPath(); c.arc((left + size / 2) * vw, (top + size / 2) * vw, size / 2 * vw, 0, Math.PI * 2); c.fill(); } });
    const img = (file, z, left, top, width) => { const L = { z, im: null, draw(c) { if (this.im) c.drawImage(this.im, left * vw, top * vw, width * vw, width * vw * this.im.naturalHeight / this.im.naturalWidth); } }; L.load = new Promise(res => { const i = new Image(); i.onload = () => { L.im = i; res(); }; i.onerror = res; i.src = B + file; }); return L; };
    const text = (str, z, left, top, size, rot) => ({ z, draw(c) { c.save(); c.translate(left * vw, top * vw); c.rotate(rot * Math.PI / 180); c.fillStyle = '#000'; c.font = `${size * vw}px Damsterdam, Georgia, serif`; c.textBaseline = 'top'; c.fillText(str, 0, 0); c.restore(); } });
    const layers = [circle('#95D4F0', -14, 55, 97), circle('#FF6031', 45, -40, 73),
        img('EverythingBurgerText.svg', 1, 12, 0, 40), img('LazerBaby.webp', 2, 7, 0, 90), img('ColumnAndArm.webp', 2, 20, 45, 60),
        img('PaperStar.webp', 3, 20, 35, 25), img('Foot.webp', 3, 50, 30, 13), img('AboutMePortraitButton.webp', 25, 70, 40, 12),
        text('About me', 25, 67, 56, 3.8, 0)];
    layers.sort((a, b) => a.z - b.z);
    paint();
    const font = new FontFace('Damsterdam', 'url(../assets/fonts/Damsterdam.ttf)');
    Promise.allSettled([font.load().then(f => document.fonts.add(f)), ...layers.map(l => l.load)]).then(paint);
}

export function createBedroom({ THREE, scene, root, camera, player, phys, fanLight, eyeOffset, canAct, onModal, isTouch = false, toast = () => {}, onSit = () => {}, headsNear = () => [] }) {
    /* ---------------------------------------------------------------- the light */
    const fan = root.getObjectByName('fan_body');
    const glow = [];
    fan?.traverse(o => { if (o.isMesh && o.material?.name === 'glow') glow.push({ m: o.material, on: o.material.emissiveIntensity }); });
    const fanAt = new THREE.Vector3();
    if (fan) new THREE.Box3().setFromObject(fan).getCenter(fanAt); else fanAt.set(3, 2.2, -0.4);
    const lightOnValue = fanLight.intensity;
    let lightOn = true;
    function setLight(on, quiet) {
        lightOn = !!on;
        fanLight.visible = lightOn; fanLight.intensity = lightOn ? lightOnValue : 0;
        for (const g of glow) g.m.emissiveIntensity = lightOn ? g.on : 0.15;
        try { sessionStorage.setItem(KEY, lightOn ? '1' : '0'); } catch { /* fine */ }
        if (!quiet) { toast(lightOn ? 'Light on' : 'Light off', 1200); sfx.play('light_switch'); }
    }
    try { if (sessionStorage.getItem(KEY) === '0') setLight(false, true); } catch { /* fine */ }

    /* ---------------------------------------------------------------- the blinds (down, as modelled; E at the window raises them) */
    const blinds = root.getObjectByName('Blinds');
    const blindBox = new THREE.Box3();
    let blindsUp = false, blindK = 1, blindTo = 1;
    const blind0 = blinds ? { top: (blindBox.setFromObject(blinds), blindBox.max.y), sy: blinds.scale.y, py: blinds.position.y } : null;
    function applyBlinds() { if (!blinds) return; blinds.scale.y = blind0.sy * blindK; blinds.position.y = blind0.top + blindK * (blind0.py - blind0.top); blinds.updateMatrixWorld(true); }
    function setBlinds(up) { blindsUp = !!up; blindTo = blindsUp ? 0.1 : 1; sfx.play('blinds'); }

    /* ---------------------------------------------------------------- the laptop, standing open */
    const lap = root.getObjectByName('Laptop');
    const lapBox = new THREE.Box3();
    let screenMat = null;
    if (lap) {
        root.updateMatrixWorld(true);
        lapBox.setFromObject(lap);
        const w = lapBox.max.x - lapBox.min.x, d = lapBox.max.z - lapBox.min.z, top = lapBox.max.y, cx = (lapBox.min.x + lapBox.max.x) / 2;
        const g = new THREE.Group(); g.name = 'laptop_open'; scene.add(g);
        const metal = new THREE.MeshStandardMaterial({ color: 0xb9b9bd, metalness: 0.75, roughness: 0.38 });
        // keyboard deck on top of the closed slab
        const kc = document.createElement('canvas'); kc.width = 512; kc.height = Math.round(512 * d / w);
        const k = kc.getContext('2d'); k.fillStyle = '#c9c9cc'; k.fillRect(0, 0, kc.width, kc.height);
        k.fillStyle = '#1b1b1d'; const kx = 14, ky = 12, kw = kc.width - 28, kh = kc.height * 0.58;
        const rows = 5, cols = 14, cwid = kw / cols, chei = kh / rows;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) k.fillRect(kx + c * cwid + 1.5, ky + r * chei + 1.5, cwid - 3, chei - 3);
        k.fillStyle = '#b3b3b7'; k.fillRect(kc.width * 0.33, kc.height * 0.74, kc.width * 0.34, kc.height * 0.2);      // the trackpad
        const kt = new THREE.CanvasTexture(kc); kt.colorSpace = THREE.SRGBColorSpace; kt.anisotropy = 4;
        const deck = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.006, d - 0.006), new THREE.MeshStandardMaterial({ map: kt, roughness: 0.55, metalness: 0.2 }));
        deck.rotation.x = -Math.PI / 2; deck.position.set(cx, top + 0.0015, (lapBox.min.z + lapBox.max.z) / 2); g.add(deck);
        // the lid, hinged along the back edge and leaning back about 20 degrees
        const lid = new THREE.Group(); lid.position.set(cx, top + 0.002, lapBox.min.z + 0.003); lid.rotation.x = -0.36; g.add(lid);
        const shell = new THREE.Mesh(new THREE.BoxGeometry(w, d - 0.006, 0.007), metal); shell.position.set(0, (d - 0.006) / 2, 0); lid.add(shell);
        screenMat = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.35 });
        const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 640;
        const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4;
        screenMat.emissiveMap = st; screenMat.map = st;
        drawScreen(sc, () => { st.needsUpdate = true; });
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.016, d - 0.02), screenMat); scr.position.set(0, (d - 0.006) / 2 + 0.002, 0.0041); lid.add(scr);
        g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    }
    // the window that opens on the laptop: the real website in a frame
    const ui = document.createElement('div'); ui.id = 'laptop-ui';
    ui.innerHTML = `<div class="lap-frame" role="dialog" aria-label="Laptop">
        <div class="lap-screen-wrap">
            <div class="lap-menubar"><span class="lap-burger">\u25CF</span><b>Everything OS</b><span>File</span><span>Edit</span><span>View</span><span class="lap-gap"></span><span class="lap-clock"></span></div>
            <div class="lap-desktop">
                <div class="lap-win"><div class="lap-titlebar"><i></i><i></i><i></i><span>Everything Burger \u2014 Browser</span></div><iframe class="lap-screen" title="Everything Burger website" allow="fullscreen"></iframe><div class="lap-status">everythingburger.studio</div></div>
            </div>
            <div class="lap-taskbar"><button type="button" class="lap-start">\u{1F354} Start</button><span class="lap-task">Browser</span><button type="button" class="lap-off">Shut down</button></div>
            <div class="lap-scan"></div>
        </div>
        <div class="lap-chin"><span class="lap-led"></span><span class="lap-brand">EVERYTHING BURGER</span></div>
        <button type="button" class="lap-x" aria-label="Close laptop">\u2715</button>
    </div>`;
    document.body.append(ui);
    const frameEl = ui.querySelector('iframe');
    let lapOpen = false;
    /* Level 3: when this room is itself on a laptop screen (the second level), the "3D experience" button on ITS laptop's website
       leads to the backrooms instead of a third room. (Same-origin, so the page in the frame can be watched for that click.) */
    const nested = (() => { try { return window.self !== window.top && !!window.parent.document.getElementById('laptop-ui'); } catch { return false; } })();
    if (nested) frameEl.addEventListener('load', () => {
        try {
            const here = frameEl.contentWindow.location.pathname;
            if (/\/3d\/(3d|museum)\.html$/.test(here)) { frameEl.contentWindow.location.replace(new URL('backrooms.html', location.href).href); return; }      // (however the page got there, a third room is never loaded)
            const d = frameEl.contentDocument; if (!d || d.__br) return; d.__br = true;
            d.addEventListener('click', e => {
                const a = e.target?.closest?.('a[href]'); if (!a) return;
                let u; try { u = new URL(a.getAttribute('href'), frameEl.contentWindow.location.href); } catch { return; }
                if (u.origin !== location.origin || !/\/3d(\/|\/[^/]*\.html)?$/.test(u.pathname) && !/\/3d\/(3d|museum)\.html$/.test(u.pathname)) return;
                e.preventDefault(); e.stopPropagation();
                frameEl.contentWindow.location.href = new URL('backrooms.html', location.href).href;
            }, true);
        } catch { /* a page we cannot look into: leave it alone */ }
    });
    function openLaptop() {
        if (!frameEl.src) frameEl.src = new URL('../', location.href).href;
        lapOpen = true; ui.classList.add('on'); onModal(true); sfx.play('laptop_open');
    }
    function closeLaptop() { if (!lapOpen) return; sfx.play('laptop_close'); lapOpen = false; ui.classList.remove('on'); onModal(false); }
    ui.querySelector('.lap-x').addEventListener('click', closeLaptop);
    ui.querySelector('.lap-off').addEventListener('click', closeLaptop);
    const clockEl = ui.querySelector('.lap-clock'); const tick = () => { clockEl.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }; tick(); setInterval(tick, 20000);
    ui.addEventListener('pointerdown', e => { if (e.target === ui) closeLaptop(); });

    /* ---------------------------------------------------------------- sitting */
    const SEAT = { chair_a: 0.66, Chair: 0.56 };          // eye height above the chair's middle
    /* Up to three people fit on one chair, side by side (the chair's own left-right axis), so their heads never overlap.
       The middle is taken first, then left, then right. Others are spotted by where their heads are (every page sees the same heads). */
    const SLOT_GAP = { chair_a: 0.3, Chair: 0.34 };
    const SLOT_ORDER = [0, -1, 1];
    const BED_EYE = 0.6;                                   // eye height above the mattress when sitting on the bed
    const bedBox = new THREE.Box3();
    for (const n of ['Bed', 'Bedframe', 'Sheets', 'Pillows']) { const o = root.getObjectByName(n); if (o) bedBox.expandByObject(o); }
    const bedTop = 0.63;
    let seat = null;                                       // { item, off, yaw, slot }  or  { bed: true, x, z }
    const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), _from = { x: 0, y: 0, z: 0 }, _lat = new THREE.Vector3();
    const yawOf = r => _e.setFromQuaternion(_q.set(r.x, r.y, r.z, r.w), 'YXZ').y;
    function lateralOf(item) { const r = item.body.rotation(); _lat.set(1, 0, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)); _lat.y = 0; return _lat.lengthSq() > 1e-6 ? _lat.normalize() : _lat.set(1, 0, 0); }
    function freeSlot(item) {
        const t = item.body.translation(), gap = SLOT_GAP[item.node.name] ?? 0.3, lat = { x: Math.cos(player.yaw), z: -Math.sin(player.yaw) };          // (side by side = across the way you are looking)
        const heads = headsNear(t.x, t.y + (SEAT[item.node.name] ?? 0.6), t.z, gap * 2 + 0.6);
        for (const s of SLOT_ORDER) {
            const sx = t.x + lat.x * s * gap, sz = t.z + lat.z * s * gap;
            if (!heads.some(h => Math.hypot(h.x - sx, h.z - sz) < gap * 0.62)) return s;
        }
        return null;
    }
    function sitDown(item) {
        if (item.bed) {                                    // the bed: sit right where you were looking (the springy mattress)
            phys.release?.();
            seat = { bed: true, x: item.x, z: item.z, yaw: 0 };
            phys.setPlayerSolid?.(false);
            onSit(true); sfx.play('chair_sit'); toast('Sitting on the bed – E, Space or a move key to get up', 2200);
            return true;
        }
        const off = SEAT[item.node.name]; if (off === undefined) return false;
        const slot = freeSlot(item);
        if (slot === null) { toast('That chair is full', 1600); return false; }
        phys.release?.();
        seat = { item, off, yaw: yawOf(item.body.rotation()), slot, latA: player.yaw - yawOf(item.body.rotation()) };          // (latA: which way is sideways, kept relative to the chair so it swivels with it)
        phys.setPlayerSolid?.(false);
        onSit(true); sfx.play('chair_sit'); toast('Sitting – E, Space or a move key to get up', 2200);
        return true;
    }
    function standUp() {
        if (!seat) return;
        sfx.play('chair_stand');
        if (seat.bed) {                                    // off the bed: a step out toward the middle of the room
            const x = 3.25, z = Math.min(-0.2, Math.max(-1.6, seat.z));
            phys.setPlayerSolid?.(true); phys.teleportPlayer(x, z, 0); player.pos.set(x, eyeOffset(), z);
            seat = null; onSit(false); return;
        }
        const t = seat.item.body.translation(), base = player.yaw;
        const near = (seat.item.radius ?? 0.4) * 1.5 + 0.25 + 0.15;          // far enough that the body is clear of the chair's legs and arms
        let best = null;
        search: for (const d of [near, near + 0.25, near + 0.5]) {
            for (const a of [Math.PI, Math.PI / 2, -Math.PI / 2, 0, Math.PI * 0.75, -Math.PI * 0.75]) {          // behind you first, then the sides, then in front
                const ang = base + a, dx = -Math.sin(ang), dz = -Math.cos(ang);
                _from.x = t.x + dx * (near - 0.3); _from.y = t.y + 0.1; _from.z = t.z + dz * (near - 0.3);
                const hit = phys.castSurface?.(_from, { x: dx, y: 0, z: dz }, d - near + 0.6);
                if (!hit || hit.dist > d - near + 0.5) { best = { x: t.x + dx * d, z: t.z + dz * d }; break search; }
            }
        }
        best ??= { x: t.x - Math.sin(base + Math.PI) * near, z: t.z - Math.cos(base + Math.PI) * near };
        phys.setPlayerSolid?.(true);
        phys.teleportPlayer(best.x, best.z, 0);
        player.pos.set(best.x, eyeOffset() + 0, best.z);
        seat = null; onSit(false);
    }
    function seatUpdate() {
        if (!seat) return;
        if (seat.bed) { player.pos.set(seat.x, bedTop + BED_EYE, seat.z); phys.placePlayer?.(seat.x, seat.z, bedTop); return; }
        const b = seat.item.body, t = b.translation(), yaw = yawOf(b.rotation());
        let dy = yaw - seat.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        player.yaw += dy; seat.yaw = yaw;                  // the chair swivels you with it
        const la = seat.latA + yaw, lat = { x: Math.cos(la), z: -Math.sin(la) }, gx = (SLOT_GAP[seat.item.node.name] ?? 0.3) * seat.slot, px = t.x + lat.x * gx, pz = t.z + lat.z * gx;      // (your place on the chair turns with it)
        player.pos.set(px, t.y + seat.off, pz);
        phys.placePlayer?.(px, pz, t.y + seat.off - eyeOffset());
    }

    /* ---------------------------------------------------------------- what is under the crosshair + the prompt */
    const chip = document.createElement('div'); chip.id = 'bed-prompt'; document.body.append(chip);
    chip.addEventListener('click', () => act());
    const css = document.createElement('style');
    css.textContent = `
    #bed-prompt { position: fixed; left: 50%; bottom: calc(112px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 13; display: none; padding: 7px 17px 6px; cursor: pointer; white-space: nowrap; font-size: 15px; background: var(--cream, #FFE49F); border: var(--ink-line, 3px solid #000); border-radius: var(--wob-pill, 999px); box-shadow: 3px 4px 0 var(--ink, #000); }
    #bed-prompt.on { display: block; }
    #bed-prompt b { font-family: var(--display, Georgia, serif); font-weight: 400; color: var(--orange, #FF6031); letter-spacing: .03em; font-size: 1.12em; }
    body.photo-on #bed-prompt, body.album-on #bed-prompt { display: none !important; }
    #laptop-ui { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center; padding: 14px; background: rgba(13,13,13,.88); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
    #laptop-ui.on { display: flex; }
    #laptop-ui.on .lap-frame { animation: lap-on .45s ease-out; }
    @keyframes lap-on { 0% { transform: scale(.9); filter: brightness(2.2); } 100% { transform: none; filter: none; } }
    #laptop-ui .lap-frame { position: relative; width: min(1120px, 96vw); height: min(740px, 92vh); padding: 18px 18px 8px; display: flex; flex-direction: column; background: linear-gradient(#d9d3c3, #c9c2b0); border: 3px solid #000; border-radius: 22px 22px 10px 10px; box-shadow: 0 10px 0 #8d8777, 0 12px 0 #000; }
    #laptop-ui .lap-screen-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: #FFE49F; border: 4px solid #1b1b1d; border-radius: 14px; box-shadow: inset 0 0 40px rgba(0,0,0,.35); font: 700 13px/1 'Courier New', monospace; color: #000; }
    #laptop-ui .lap-menubar { display: flex; align-items: center; gap: 14px; padding: 5px 12px; background: #fff; border-bottom: 3px solid #000; }
    #laptop-ui .lap-burger { color: #FF6031; }
    #laptop-ui .lap-gap { flex: 1; }
    #laptop-ui .lap-desktop { flex: 1; min-height: 0; padding: 12px; background: #FFE49F radial-gradient(circle, rgba(0,0,0,.14) 1.4px, transparent 1.6px) 0 0 / 14px 14px; display: flex; }
    #laptop-ui .lap-win { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #fff; border: 3px solid #000; border-radius: 8px; box-shadow: 6px 7px 0 #000; overflow: hidden; }
    #laptop-ui .lap-titlebar { display: flex; align-items: center; gap: 7px; padding: 5px 10px; background: repeating-linear-gradient(#FF6031 0 3px, #ff7a52 3px 6px); border-bottom: 3px solid #000; }
    #laptop-ui .lap-titlebar i { width: 12px; height: 12px; border: 2px solid #000; border-radius: 50%; background: #FFE49F; }
    #laptop-ui .lap-titlebar span { flex: 1; text-align: center; padding-right: 50px; letter-spacing: .06em; }
    #laptop-ui .lap-screen { flex: 1; min-height: 0; width: 100%; border: 0; background: #fff; }
    #laptop-ui .lap-status { padding: 3px 10px; font-size: 11px; background: #eee; border-top: 2px solid #000; }
    #laptop-ui .lap-taskbar { display: flex; align-items: center; gap: 10px; padding: 5px 10px; background: #95D4F0; border-top: 3px solid #000; }
    #laptop-ui .lap-taskbar button { font: inherit; padding: 3px 10px; background: #FFE49F; border: 2px solid #000; border-radius: 6px; box-shadow: 2px 2px 0 #000; cursor: pointer; }
    #laptop-ui .lap-taskbar .lap-off { margin-left: auto; }
    #laptop-ui .lap-task { padding: 3px 10px; background: #fff; border: 2px solid #000; border-radius: 6px; }
    #laptop-ui .lap-scan { position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(to bottom, rgba(0,0,0,.09) 0 1px, transparent 1px 3px), radial-gradient(ellipse at center, transparent 62%, rgba(0,0,0,.28) 100%); mix-blend-mode: multiply; }
    #laptop-ui .lap-chin { display: flex; align-items: center; justify-content: center; gap: 14px; height: 30px; }
    #laptop-ui .lap-led { width: 9px; height: 9px; border-radius: 50%; background: #43e05a; box-shadow: 0 0 6px #43e05a; }
    #laptop-ui .lap-brand { font: 400 13px var(--display, Georgia, serif); letter-spacing: .25em; color: #5b564a; }
    #laptop-ui .lap-x { position: absolute; right: -12px; top: -14px; z-index: 2; width: 34px; height: 34px; border-radius: 50%; border: 3px solid #000; background: var(--cream, #FFE49F); font-size: 16px; cursor: pointer; }`;
    document.head.append(css);

    const dir = new THREE.Vector3(), tmp = new THREE.Vector3(), ray = new THREE.Ray(), hitP = new THREE.Vector3();
    const lapHit = new THREE.Box3();
    let target = null;
    function aimed() {
        if (seat || lapOpen) return seat ? { kind: 'stand' } : null;
        camera.getWorldDirection(dir);
        ray.set(camera.position, dir);
        if (lap) {                                                                           // the laptop (its lid stands up above the slab)
            lapHit.copy(lapBox); lapHit.max.y += 0.2; lapHit.min.z -= 0.02; lapHit.expandByScalar(0.03);
            if (ray.intersectBox(lapHit, hitP) && hitP.distanceTo(camera.position) < 2.2) return { kind: 'laptop' };
        }
        if (blinds) {
            lapHit.copy(blindBox).expandByScalar(0.08); lapHit.min.y = Math.min(lapHit.min.y, blind0.top - 1.65);
            if (ray.intersectBox(lapHit, hitP) && hitP.distanceTo(camera.position) < 3.2) return { kind: 'blinds' };
        }
        if (phys && !phys.grabbed) {
            const h = phys.pickChair(camera.position, dir, 2.4);
            if (h?.chair && SEAT[h.chair.node.name] !== undefined) return { kind: 'sit', item: h.chair };
        }
        if (!bedBox.isEmpty()) {                                                             // the bed: look at it to sit on it
            lapHit.copy(bedBox).expandByScalar(0.02);
            if (ray.intersectBox(lapHit, hitP) && hitP.distanceTo(camera.position) < 3.0) return { kind: 'sit', item: { bed: true, x: Math.min(4.5, Math.max(3.85, hitP.x)), z: Math.min(-0.05, Math.max(-1.45, hitP.z)) } };
        }
        tmp.copy(fanAt).sub(camera.position);
        const dist = tmp.length();
        if (dist < 5 && tmp.normalize().dot(dir) > 0.985) return { kind: 'light' };
        return null;
    }
    function act() {
        if (lapOpen) return;
        if (seat) return standUp();
        if (!canAct()) return;
        target = aimed();
        if (!target) return;
        if (target.kind === 'laptop') openLaptop();
        else if (target.kind === 'sit') sitDown(target.item);
        else if (target.kind === 'light') setLight(!lightOn);
        else if (target.kind === 'blinds') setBlinds(!blindsUp);
    }
    const typing = () => /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '');
    addEventListener('keydown', e => {
        if (typing()) return;
        if (lapOpen) { if (e.code === 'Escape') { closeLaptop(); e.preventDefault(); } return; }
        if (seat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE'].includes(e.code) && !e.repeat) {
            e.stopImmediatePropagation(); e.preventDefault(); standUp(); return;
        }
        if (seat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) { e.stopImmediatePropagation(); return; }
        if (e.code === 'KeyE' && !e.repeat && canAct()) { act(); }
    }, true);

    let shown = '';
    function update(dt = 0.016) {
        if (blinds && Math.abs(blindK - blindTo) > 0.001) { blindK += (blindTo - blindK) * Math.min(1, dt * 7); if (Math.abs(blindK - blindTo) < 0.004) blindK = blindTo; applyBlinds(); }
        let text = '';
        if (canAct() || seat) {
            target = aimed();
            if (target) text = target.kind === 'stand' ? (isTouch ? 'Stand up' : 'Press <b>E</b> to stand up') : target.kind === 'laptop' ? (isTouch ? 'Use the <b>laptop</b>' : 'Press <b>E</b> to use the <b>laptop</b>') : target.kind === 'sit' ? (isTouch ? '<b>Sit</b> down' : 'Press <b>E</b> to <b>sit</b>') : target.kind === 'blinds' ? (isTouch ? `Blinds ${blindsUp ? 'down' : 'up'}` : `Press <b>E</b> to pull the blinds <b>${blindsUp ? 'down' : 'up'}</b>`) : (isTouch ? `Light ${lightOn ? 'off' : 'on'}` : `Press <b>E</b> to turn the light <b>${lightOn ? 'off' : 'on'}</b>`);
        }
        if (text !== shown) { shown = text; chip.innerHTML = text; chip.classList.toggle('on', !!text); }
        if (seat) seatUpdate();
    }

    return {
        update, setLight, standUp, closeLaptop,
        get sitting() { return !!seat; }, get lightOn() { return lightOn; }, get laptopOpen() { return lapOpen; }, get screenMat() { return screenMat; },
    };
}
