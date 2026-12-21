import { createFlipClock } from './flipclock.js';
import { getPads, getPad, HUB } from './padhub.js';
import { randomName } from './welcome.js';
/* Hot potato: the museum seen from above, with a game that never stops (see multiplayer-server/potato-logic.js for the rules).
   This file is the page's half: the doorway on the far tower, the overhead camera, the random-pick animation, the potato over a holder's head,
   the explosions, the scoreboard text, the see-through outlines, and the rule that nobody may go indoors (except through the domed tower). */

/* Where you can land at the start of a game, or after you fall: open flat places (x, floor y, z) measured from the museum model. */
export const POTATO_SPOTS = [
    [-55, 5.7, -0.8], [-42.2, 5.7, -9], [-47.5, 5.7, -9], [-55.8, 5.7, 4.5], [-57.2, 5.7, -4.5], [-52, 5.7, -7.5],
    [-51.2, 1, -23.2], [-52, 1, -37.5], [-51.2, 1, -47.2], [-51.2, 1, -54], [-52.8, 1, -62.2],
    [-46.8, 1, -66], [-56.5, 1, -72.8], [-57.5, 1, -66], [-46.5, 1, -70.5],
    [-51.2, 1.1, 5.2],
];
/* The indoor places that are allowed (corners x and z, and the floor heights y): under the dome and across to the east tower (but not down the stairs), and the covered space beside the lower platform. Everywhere else indoors has an invisible barrier. */
export const POTATO_OPEN = [
    { minX: -40.2, maxX: -28.2, minZ: -14.2, maxZ: -4.2, minY: -0.8, maxY: 40 },     // under the dome
    { minX: -29, maxX: -12, minZ: -13.5, maxZ: -6, minY: 3, maxY: 22 },               // the bridge and the doorway into the east tower
    { minX: -29.6, maxX: -18.4, minZ: -14.5, maxZ: -8, minY: -6.5, maxY: 3.5 },          // everything under the walkway between the dome and the east tower (the arch, the stairs, the lower floor)
    { minX: -62.5, maxX: -49.5, minZ: -13.5, maxZ: -5.5, minY: -6, maxY: 30 },          // the middle tower (behind the mirror, nearest the museum respawn point)
    { minX: -56, maxX: -52.4, minZ: -6.8, maxZ: 3.6, minY: -4.6, maxY: -1.5 },        // the space under the middle tower, beside the lower platform
];
const CAM = { yaw: 0, pitch: -0.9, fov: 52, minD: 11, maxD: 95, margin: 1.1, look: { x: -43, y: 3, z: -8 } };   // overhead view: from the south, looking north and down (like the picture you sent)

export function createPotatoDoor({ THREE, scene, spot }) {            // the doorway on the far tower that leads to the game
    const g = new THREE.Group(); g.position.set(spot.x, spot.y, spot.z); g.rotation.y = spot.yaw || 0; g.name = 'potato_door';
    if (spot.bare) {
        /* Like the bedroom door: a plain flat black rectangle on the wall, standing on the floor. It sits inside the model's own blue box (1.75 m wide, 2.4 m tall), with a blue border all round
           except at the floor. Nothing glows or fades; the only lettering is a small black label just above the blue box, where the model's "Exhibition Closed" sign used to be. */
        const DW = 1.2, DH = 2.0;
        const black = new THREE.Mesh(new THREE.PlaneGeometry(DW, DH), new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false }));
        black.position.set(0, DH / 2, 0); g.add(black);
        const cv = document.createElement('canvas'); cv.width = 640; cv.height = 160;
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
        const draw = () => {
            const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height);
            c.font = '700 84px "Averia Serif Libre", serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#000'; c.fillText('HOT POTATO', 320, 84);
            tex.needsUpdate = true;
        };
        draw(); try { document.fonts?.load('700 84px "Averia Serif Libre"').then(draw).catch(() => {}); } catch { /* fine */ }
        const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
        label.position.set(0, 2.5, 0.005); label.raycast = () => {}; g.add(label);
        scene.add(g);
        return { group: g, update() {}, dispose() { scene.remove(g); } };
    }
    const stone = new THREE.MeshStandardMaterial({ color: 0xe0d2bc, roughness: 0.95 }), trim = new THREE.MeshStandardMaterial({ color: 0x9cc4e0, roughness: 0.8 });
    const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
    box(0.45, 3.1, 0.7, stone, -0.95, 1.55, 0); box(0.45, 3.1, 0.7, stone, 0.95, 1.55, 0);
    box(2.35, 0.45, 0.7, stone, 0, 3.3, 0);
    box(0.12, 3.0, 0.75, trim, -0.74, 1.5, 0); box(0.12, 3.0, 0.75, trim, 0.74, 1.5, 0); box(1.6, 0.12, 0.75, trim, 0, 3.02, 0);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.0), new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false, side: THREE.DoubleSide })); pane.position.set(0, 1.5, 0); g.add(pane);
    scene.add(g);
    return { group: g, update() {}, dispose() { scene.remove(g); } };
}

export function createPotatoGame({ THREE, scene, camera, player, mp, phys, sfx, toast, eyeAbove, headScale = 3.4, placeMe, setSpectating, getFeetY, onNote, fireworks, loader }) {
    const $ = id => document.getElementById(id);
    const myId = () => mp?.myId;
    const rawName = id => mp?.nameOf?.(id) ?? `Guest ${id}`;
    const nameOf = id => { const n = rawName(id); return id === myId() && n !== 'You' ? `${n} (you)` : n; };      // ("You" stays "You")
    /* ---------------------------------------------------------------- game state (as the server last said) */
    let phase = 'wait', game = 0, round = 0, endsAt = 0, alive = new Set(), holders = new Set(), players = 0, fuseTotal = 20000;
    let spectating = false, started = false, lastGameSeen = -1, winnerNote = null;
    const PHONE = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } })();          // (held in the hand: shorter words, no death messages)
    const now = () => performance.now();
    const msLeft = () => Math.max(0, endsAt - now());
    const iAmIn = () => alive.has(myId());

    /* ---------------------------------------------------------------- the page: one panel at the top, a roster on the right, a short feed */
    const st = document.createElement('style');
    st.textContent = `
    #pt-top { position: fixed; top: 0; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; align-items: center; gap: 12px; padding: 18px 22px 8px 14px; max-width: calc(100vw - 24px); background: var(--cream, #FFE49F); border: 4px solid #1c1814; border-top: 0; border-radius: 0 0 20px 20px; box-shadow: 0 5px 0 #1c1814; pointer-events: none; color: #1c1814; font-family: var(--body, 'Averia Serif Libre', serif); }
    #pt-top:empty, #pt-top.none { display: none; }
    #pt-top .big { flex: none; display: grid; place-items: center; width: 54px; height: 54px; background: #fff; border: 3.5px solid #1c1814; border-radius: 50%; font: 400 30px/1 var(--display, 'Damsterdam', serif); }
    #pt-top .txt { text-align: left; }
    #pt-top .mid { font: 400 22px/1.1 var(--display, 'Damsterdam', serif); }
    #pt-top .sm { font-size: 14px; font-weight: 700; opacity: .75; margin-top: 2px; }
    #pt-top.hot .big { background: #ff6031; color: #fff; animation: ptp .5s infinite alternate; }
    #pt-top.me { background: #ff6031; } #pt-top.me .sm { opacity: .9; }
    @keyframes ptp { from { transform: scale(1); } to { transform: scale(1.12); } }
    #pt-pick, #pt-win { position: fixed; left: 50%; top: 34%; transform: translate(-50%,-50%); z-index: 31; pointer-events: none; font: 400 clamp(48px, 9vw, 96px)/1 var(--display, 'Damsterdam', serif); color: #fff; white-space: nowrap; text-shadow: -4px -4px 0 #1c1814, 4px -4px 0 #1c1814, -4px 4px 0 #1c1814, 4px 4px 0 #1c1814, 0 8px 0 #1c1814; }
    #pt-pick.land { color: #ff6031; animation: ptp .25s 4 alternate; }
    #pt-roster { position: fixed; top: 74px; right: 12px; z-index: 30; pointer-events: none; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font: 700 14px var(--body, 'Averia Serif Libre', serif); color: #1c1814; max-width: 200px; }
    #pt-roster div { display: flex; align-items: center; gap: 6px; background: var(--paper, #fff3cf); border: 2.5px solid #1c1814; border-left-width: 9px; border-radius: 10px; box-shadow: 2px 3px 0 #1c1814; padding: 2px 9px; }
    #pt-roster .h { background: #ff6031; color: #fff; } #pt-roster .h::after { content: ""; width: 9px; height: 12px; border: 2px solid #1c1814; border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%; background: #fff3cf; }
    #pt-roster .x { opacity: .5; text-decoration: line-through; }
    #pt-feed { position: fixed; left: 12px; bottom: 16px; z-index: 30; pointer-events: none; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; font: 700 14px var(--body, 'Averia Serif Libre', serif); color: #1c1814; }
    #pt-feed div { background: var(--paper, #fff3cf); border: 2.5px solid #1c1814; border-radius: 10px; box-shadow: 2px 3px 0 #1c1814; padding: 2px 11px; transition: opacity .6s; }
    #hud, #cross { display: none !important; }
    body.pvp-round .back { display: flex; }
    body #leave-btn.door-btn { left: auto; right: 14px; bottom: 14px; transform: none; font-size: 15px; padding: 6px 16px 4px; border-width: 3.5px; box-shadow: 0 4px 0 #1c1814; }
    body #leave-btn.door-btn::after { margin-left: 8px; padding: 1px 5px 0; font-size: 11px; }
    body.touch #leave-btn.door-btn { left: 50%; right: auto; bottom: max(12px, env(safe-area-inset-bottom)); transform: translateX(-50%); font-size: 12px; padding: 4px 12px 3px; }
    #pt-vig { position: fixed; inset: 0; z-index: 25; pointer-events: none; box-shadow: inset 0 0 120px 40px rgba(255,60,20,0); transition: box-shadow .25s; }
    #pt-vig.on { box-shadow: inset 0 0 140px 50px rgba(255,60,20,.45); }
    /* a phone or a tablet held in the hand: everything much smaller and shorter, and no Slide or More buttons in this game */
    body.touch #t-more, body.touch #t-slide { display: none !important; }
    body.touch #pt-top { gap: 6px; padding: 9px 12px 4px 8px; border-width: 3px; border-radius: 0 0 14px 14px; box-shadow: 0 3px 0 #1c1814; }
    body.touch #pt-top .mid { font-size: 14px; line-height: 1.1; } body.touch #pt-top .sm { display: none; }
    body.touch #pt-top .flipclock .fc-card, body.touch .flipclock .fc-card { --h: 26px; --w: 19px; font-size: 19px; border-width: 2px; border-radius: 6px; box-shadow: 0 2px 0 #1c1814; } body.touch .flipclock .fc-cards { gap: 4px; }
    body.touch .flipclock:not(.inline) .fc-label { font-size: 11px; } body.touch .flipclock:not(.inline) { top: max(6px, env(safe-area-inset-top)); }
    body.touch #pt-pick, body.touch #pt-win { top: 28%; font-size: 28px; text-shadow: -2px -2px 0 #1c1814, 2px -2px 0 #1c1814, -2px 2px 0 #1c1814, 2px 2px 0 #1c1814, 0 3px 0 #1c1814; }
    body.touch #pt-roster { top: 48px; right: 8px; gap: 2px; font-size: 10.5px; max-width: 130px; } body.touch #pt-roster div { border-width: 2px; border-left-width: 6px; border-radius: 7px; padding: 0 6px; box-shadow: 1px 2px 0 #1c1814; }
    body.touch #pt-feed { top: 8px; left: 8px; bottom: auto; gap: 2px; font-size: 11px; } body.touch #pt-feed div { border-width: 2px; border-radius: 7px; padding: 0 8px; box-shadow: 1px 2px 0 #1c1814; }
    @media (max-width: 700px) { #pt-top .mid { font-size: 17px; } #pt-top .big { width: 44px; height: 44px; font-size: 24px; } #pt-roster { top: 74px; font-size: 12px; max-width: 150px; } }`;
    document.head.append(st);
    const mk = (id, tag = 'div') => { const e = document.createElement(tag); e.id = id; document.body.append(e); return e; };
    const flip = createFlipClock('Next game in'), winEl = mk('pt-win');
    winEl.style.display = 'none';
    const top = mk('pt-top'), pickEl = mk('pt-pick'), roster = mk('pt-roster'), feed = mk('pt-feed'), vig = mk('pt-vig');
    const fuse = createFlipClock('', { inline: true }), topBody = document.createElement('div');          // (the countdown in the top card is a flip clock too)
    topBody.style.display = 'contents'; top.append(fuse.el, topBody);
    const note = text => {
        const d = document.createElement('div'); d.textContent = text; feed.append(d);
        while (feed.children.length > (PHONE ? 2 : 5)) feed.firstChild.remove();
        setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 6000);
    };

    /* ---------------------------------------------------------------- where everybody is */
    const tmp = new THREE.Vector3();
    function posOf(id) { if (id === myId()) return tmp.copy(player.pos); const p = mp?.avatarPos?.(id); return p ? tmp.copy(p) : null; }
    const lingering = [];                          // where players just exploded: kept in the picture for a moment so everyone sees it
    const visiblePeople = () => {                 // who the camera has to fit in: everybody still playing (and you, even from the sidelines)
        const out = [];
        const inPlay = phase === 'pick' || phase === 'play' || phase === 'boom';
        const me = myId();
        for (let i = lingering.length - 1; i >= 0; i--) { if (now() > lingering[i].until) lingering.splice(i, 1); else out.push(lingering[i].p.clone()); }
        for (const a of mp?.avatarList?.() ?? []) if (a.group.visible && (!inPlay || alive.has(a.id)) && a.group.position.y > -30 && Math.abs(a.group.position.x + 40) < 90 && Math.abs(a.group.position.z + 35) < 110) out.push(a.group.position.clone());
        if (me != null && (!inPlay || alive.has(me)) || !out.length) out.push(player.pos.clone());
        return out;
    };

    /* ---------------------------------------------------------------- the overhead camera */
    const view = { x: CAM.look.x, y: CAM.look.y, z: CAM.look.z, d: 40, init: false };
    const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    let shake = 0;
    let camT = 0, camD = 40, camLift = 0, camYaw = CAM.yaw, wantYaw = CAM.yaw, yawCheck = 0;
    const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
    const _dir = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
    function basis(yaw) {
        const cp = Math.cos(CAM.pitch); _dir.set(-Math.sin(yaw) * cp, Math.sin(CAM.pitch), -Math.cos(yaw) * cp);
        _r.set(Math.cos(yaw), 0, -Math.sin(yaw)); _u.crossVectors(_r, _dir).normalize();
    }
    function fitNeed(yaw, pts, cx, cy, cz, aspect) {                    // how far back the camera must be, looking from this side, for everybody to fit
        basis(yaw);
        const tv0 = Math.tan(THREE.MathUtils.degToRad(CAM.fov) / 2), tv = tv0 * 0.8, th = tv0 * (aspect || 1.6) * 0.92;          // (only part of the screen counts: the text and buttons cover the rest)
        let need = CAM.minD;
        for (const p of pts) {
            const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
            const sx = Math.abs(dx * _r.x + dz * _r.z), sy = Math.abs(dx * _u.x + dy * _u.y + dz * _u.z), depth = dx * _dir.x + dy * _dir.y + dz * _dir.z;
            need = Math.max(need, (sx / th) + depth + 2, (sy / tv) + depth + 3);          // (a little room for the heads and the potato)
        }
        return need;
    }
    function hidden(yaw, need, pts, cx, cy, cz) {                       // how many players would have a wall between them and the camera from this side
        if (!phys?.castStatic) return 0;
        basis(yaw); const ox = cx - _dir.x * need, oy = cy - _dir.y * need, oz = cz - _dir.z * need; let n = 0;
        { const px = cx - _dir.x * need, py = cy - _dir.y * need, pz = cz - _dir.z * need; for (const [x, y, z] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) { const h = phys.castStatic({ x: px, y: py, z: pz }, { x, y, z }, 1.2); if (h && h.dist < 0.6) return pts.length * 3; } }          // (the camera itself would be inside a building from this side)
        for (const p of pts) {
            const dx = p.x - ox, dy = p.y + 1.2 - oy, dz = p.z - oz, L = Math.hypot(dx, dy, dz);
            const h = phys.castStatic({ x: ox, y: oy, z: oz }, { x: dx / L, y: dy / L, z: dz / L }, L);
            if (h && h.dist < L - 1.5) n++;
        }
        return n;
    }
    function camPlace(c) {
        const tn = now(), dt = camT ? Math.min(0.6, (tn - camT) / 1000) : 1 / 60; camT = tn;
        const pts = visiblePeople();
        let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
        for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
        yawCheck -= dt;
        if (yawCheck <= 0) {                                            // every half second: which side shows everybody best (closest fit, nobody behind a wall)?
            yawCheck = 0.5; let best = 1e9;
            for (let i = 0; i < 16; i++) {
                const yw = (i / 16) * Math.PI * 2, need = fitNeed(yw, pts, cx, cy, cz, c.aspect);
                const score = need * (1 + 0.6 * hidden(yw, need, pts, cx, cy, cz) / Math.max(1, pts.length)) * (1 + 0.1 * Math.abs(angDiff(yw, camYaw)) / Math.PI);     // (a little preference for staying put)
                if (score < best) { best = score; wantYaw = yw; }
            }
        }
        camYaw += angDiff(wantYaw, camYaw) * (1 - Math.exp(-1.3 * dt));
        const need = Math.min(CAM.maxD, fitNeed(camYaw, pts, cx, cy, cz, c.aspect) * CAM.margin);
        basis(camYaw); const dir = _dir.clone();
        const k = 1 - Math.exp(-2.6 * dt), kd = 1 - Math.exp(-1.7 * dt);
        if (!view.init) { view.x = cx; view.y = cy; view.z = cz; view.d = need; view.init = true; }
        view.x += (cx - view.x) * k; view.y += (cy - view.y) * k; view.z += (cz - view.z) * k; view.d += (need - view.d) * kd;
        camD += (view.d - camD) * (1 - Math.exp(-3 * dt));
        // never film from inside a wall or a doorway: if the camera would be inside something solid, lift it straight up until it is in the open
        let lift = 0;
        if (phys?.castStatic) {
            const px = view.x - dir.x * camD, py = view.y - dir.y * camD, pz = view.z - dir.z * camD;
            for (let i = 0; i < 12; i++) {
                const y = py + lift, dl = Math.hypot(view.x - px, view.y - y, view.z - pz) || 1;
                const inside = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].some(([x, yy, z]) => { const h = phys.castStatic({ x: px, y, z: pz }, { x, y: yy, z }, 1.2); return h && h.dist < 0.6; });
                const toFocus = phys.castStatic({ x: px, y, z: pz }, { x: (view.x - px) / dl, y: (view.y - y) / dl, z: (view.z - pz) / dl }, 1.5);
                if (!inside && !(toFocus && toFocus.dist < 0.6)) break;
                lift += 4;
            }
        }
        camLift += (lift - camLift) * (lift > camLift ? 1 - Math.exp(-6 * dt) : 1 - Math.exp(-1.5 * dt));
        c.position.set(view.x - dir.x * camD, view.y - dir.y * camD + camLift, view.z - dir.z * camD);
        if (shake > 0.001) { c.position.x += (Math.random() - 0.5) * shake; c.position.y += (Math.random() - 0.5) * shake; shake *= 0.9; }
        c.up.set(0, 1, 0); c.lookAt(view.x, view.y, view.z);
        if (Math.abs(c.fov - CAM.fov) > 0.01) { c.fov = CAM.fov; c.updateProjectionMatrix(); }
    }

    /* ---------------------------------------------------------------- see-through outlines (a coloured edge and a dark fill, drawn only where something is in front of the player) */
    const hullVS = 'uniform float w; uniform float t;\nfloat h(vec3 p, float k) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719)) + t * 1.91 + k) * 43758.5453); }\nvoid main() { vec3 n = normalize(normal); float k = 0.45 + 1.1 * h(position * 23.0, 0.0); vec3 j = (vec3(h(position, 1.0), h(position, 2.0), h(position, 3.0)) - 0.5) * w * 1.6; vec3 p = position + n * w * k + j; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }';
    const flatFS = 'uniform vec3 c;\nuniform float a;\nvoid main() {\n gl_FragColor = vec4(c, a);\n#include <colorspace_fragment>\n}';
    const PALETTE = [0xff6a1f, 0x19d3ff, 0xff3fa4, 0xffe03a, 0x7dff3a, 0x4d6bff, 0xff2a2a, 0xffffff, 0xb455ff, 0x00e0a0, 0xff9ec4, 0xc8a15a];      // one colour for each player
    const colourOf = id => PALETTE[Math.abs(id | 0) % PALETTE.length];
    // The outline is only a ring: the first pass marks the player's own shape in the stencil (drawing nothing), the second draws a wobbly coloured edge just outside it, on top of everything, so it shows through walls too.
    const lineMat = (hex, fill) => new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color(hex) }, w: { value: fill ? 0 : 0.05 }, t: { value: 0 }, a: { value: 1 } }, vertexShader: hullVS, fragmentShader: flatFS,
        side: fill ? THREE.FrontSide : THREE.BackSide, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false, colorWrite: !fill,
        stencilWrite: true, stencilRef: 1, stencilFunc: fill ? THREE.AlwaysStencilFunc : THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: fill ? THREE.ReplaceStencilOp : THREE.KeepStencilOp });
    const ghosts = new Map();      // key -> { sig, nodes, hull, fill }
    function ghostFor(key, head, hex) {
        let g = ghosts.get(key);
        const real = head.children.filter(o => !o.userData.ghost), sig = real.length + ':' + (real[0]?.uuid ?? '');
        if (g && g.sig === sig && g.head === head) { g.hull.uniforms.c.value.setHex(hex); return; }
        if (g) for (const n of g.nodes) n.parent?.remove(n);
        g = { sig, head, nodes: [], hull: lineMat(hex, false), fill: lineMat(hex, true) };
        head.traverse(o => {
            if (!o.isMesh || o.userData.ghost || !o.geometry || !o.geometry.attributes.normal) return;
            for (const [mat, order] of [[g.fill, 994], [g.hull, 995]]) {
                const m = new THREE.Mesh(o.geometry, mat); m.userData.ghost = true; m.renderOrder = order; m.raycast = () => {}; m.frustumCulled = false;
                m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
                (o.parent || head).add(m); g.nodes.push(m);
            }
        });
        ghosts.set(key, g);
    }
    function updateGhosts() {
        const me = myId(), live = new Set(), w = Math.max(0.05, 0.1 * view.d / headScale), tk = Math.floor(clock * 6);
        for (const g of ghosts.values()) { g.hull.uniforms.w.value = w; g.hull.uniforms.t.value = tk; }
        for (const a of mp?.avatarList?.() ?? []) { live.add(a.id); ghostFor(a.id, a.head, colourOf(a.id)); }
        const sh = mp?.self?.group?.children?.[0];
        if (sh && me != null) { live.add('me'); ghostFor('me', sh, colourOf(me)); }
        for (const [k, g] of ghosts) if (!live.has(k)) { for (const n of g.nodes) n.parent?.remove(n); ghosts.delete(k); }
    }


    /* ---------------------------------------------------------------- a small hard-edged shadow under each player, so you can tell where the ground is while jumping */
    const shadowGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
    const shadows = new Map();                                          // id (or 'me') -> disc
    function shadowOf(key, p) {
        let m = shadows.get(key);
        if (!m) { m = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: false })); m.raycast = () => {}; m.renderOrder = 2; m.frustumCulled = false; scene.add(m); shadows.set(key, m); }
        const fy = p.y - eyeAbove, h = phys?.castStatic ? phys.castStatic({ x: p.x, y: fy + 0.4, z: p.z }, { x: 0, y: -1, z: 0 }, 70) : null;
        if (!h) { m.visible = false; return; }
        const gy = fy + 0.4 - h.dist, up = Math.max(0, fy - gy);          // (how far above the ground the feet are)
        m.visible = true; m.position.set(p.x, gy + 0.04, p.z);
        m.scale.setScalar(Math.max(0.3, 0.7 - Math.min(0.35, up * 0.04)));
        m.material.opacity = Math.max(0.22, 0.5 - up * 0.03);
    }
    function updateShadows() {
        const live = new Set(), inPlay = phase === 'pick' || phase === 'play' || phase === 'boom', me = myId();
        for (const a of mp?.avatarList?.() ?? []) { if (!a.group.visible || (inPlay && !alive.has(a.id))) continue; live.add(a.id); shadowOf(a.id, a.group.position); }
        if (!spectating) { live.add('me'); shadowOf('me', player.pos); }
        for (const [k, m] of shadows) if (!live.has(k)) { scene.remove(m); m.material.dispose(); shadows.delete(k); }
    }

    /* ---------------------------------------------------------------- the potato (over a holder's head) and the highlight beam of the pick */
    function glowTex() {
        const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
        const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,170,60,.7)'); g.addColorStop(1, 'rgba(255,80,0,0)');
        c.fillStyle = g; c.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    }
    const GLOW = glowTex();
    /* the orange "alert" doodle around the potato: the same hand-drawn marks as the flash around a camera head, redrawn with a fresh wobble about eight times a second */
    const FLASH_STROKES = [
        [[0.53, 0.07], [0.50, 0.19]], [[0.27, 0.17], [0.31, 0.29]], [[0.88, 0.22], [0.74, 0.33], [0.87, 0.40]], [[0.22, 0.43], [0.08, 0.53], [0.21, 0.61]],
        [[0.82, 0.60], [0.93, 0.61]], [[0.16, 0.85], [0.22, 0.76]], [[0.84, 0.72], [0.70, 0.82], [0.83, 0.90]], [[0.60, 0.92], [0.63, 0.98]],
    ];
    const fhash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };
    const FLASH_SEGS = FLASH_STROKES.reduce((n, st) => n + st.length - 1, 0) * 2;
    function drawFlash(mesh, seed) {
        const pos = mesh.geometry.attributes.position;
        let k = 0, v = 0;
        for (let pass = 0; pass < 2; pass++) {
            const half = pass ? 0.011 : 0.017, j = 0.022 * (pass ? 2 : 1);
            for (const pts of FLASH_STROKES) {
                const P = pts.map(([x, y]) => [x - 0.5 + fhash(seed + k++ * 1.7) * j, 0.5 - y + fhash(seed + k++ * 2.3) * j]);
                for (let i = 0; i < P.length - 1; i++) {
                    const [x0, y0] = P[i], [x1, y1] = P[i + 1], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l * half, ny = dx / l * half, ex = dx / l * half, ey = dy / l * half;
                    pos.setXYZ(v++, x0 - ex + nx, y0 - ey + ny, 0); pos.setXYZ(v++, x0 - ex - nx, y0 - ey - ny, 0);
                    pos.setXYZ(v++, x1 + ex - nx, y1 + ey - ny, 0); pos.setXYZ(v++, x1 + ex + nx, y1 + ey + ny, 0);
                }
            }
        }
        pos.needsUpdate = true;
    }
    function makeFlash() {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLASH_SEGS * 4 * 3), 3));
        const ix = []; for (let i = 0; i < FLASH_SEGS; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
        geo.setIndex(ix);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff6031, side: THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
        mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 997; mesh.userData = { seed: Math.random() * 100, tick: -1 };
        drawFlash(mesh, mesh.userData.seed);
        return mesh;
    }
    let potatoModel = null;                       // the potato from models/potato.glb (until it has loaded, a plain brown blob stands in)
    try { loader?.load('./models/potato.glb', g => { potatoModel = g.scene; }, undefined, () => {}); } catch { /* the stand-in is fine */ }
    function makePotato() {
        const grp = new THREE.Group(), mats = [];
        let body;
        if (potatoModel) {
            body = potatoModel.clone(true);
            const box = new THREE.Box3().setFromObject(body), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
            const f = 1.3 / Math.max(size.x, size.y, size.z, 0.01);                                      // (about as big as the old one)
            body.scale.multiplyScalar(f); body.position.sub(mid.multiplyScalar(f));
            const holder = new THREE.Group(); holder.add(body); body = holder;
            body.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xff2a00); o.material.emissiveIntensity = 0.2; mats.push(o.material); o.raycast = () => {}; } });
        } else {
            const m = new THREE.MeshStandardMaterial({ color: 0xb87a3a, roughness: 0.9, emissive: 0xff2a00, emissiveIntensity: 0.2 }); mats.push(m);
            body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), m); body.scale.set(1.15, 0.82, 0.85);
        }
        grp.add(body);
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 12), new THREE.MeshBasicMaterial({ color: 0xff5a1f, depthTest: false, toneMapped: false, fog: false })); arrow.rotation.x = Math.PI; arrow.position.y = -0.9; arrow.renderOrder = 997; arrow.raycast = () => {}; grp.add(arrow);
        grp.userData = { mats, flash: makeFlash(), body, arrow };
        return grp;
    }
    const potatoes = new Map();       // id -> group
    function updatePotatoes(t, dt) {
        const frac = phase === 'play' ? 1 - msLeft() / fuseTotal : 0, urgent = phase === 'play' && msLeft() < 5000;
        const speed = 5 + frac * 22, cam = camera.position;
        for (const id of holders) {
            if (!(phase === 'play' || pick?.landed?.has(id))) continue;                            // (not over anybody's head until the pick has landed on them)
            let g = potatoes.get(id);
            if (!g) { g = makePotato(); scene.add(g); scene.add(g.userData.flash); potatoes.set(id, g); }
            const p = posOf(id); if (!p) { g.visible = false; g.userData.flash.visible = false; continue; }
            g.visible = true;
            const d = cam.distanceTo(p), s = THREE.MathUtils.clamp(d / 24, 0.8, 2.6);
            g.position.set(p.x, p.y + 1.55 * Math.max(1, s * 0.75) + Math.sin(t * speed) * 0.08 * s, p.z);
            g.scale.setScalar(s); g.rotation.y += dt * (1.5 + frac * 6);
            const pulse = 0.5 + 0.5 * Math.sin(t * speed);
            for (const m of g.userData.mats) m.emissiveIntensity = 0.2 + frac * 0.9 * pulse + (urgent ? 0.5 * pulse : 0);
            const fl = g.userData.flash, tk = Math.floor(t * 8);
            if (tk !== fl.userData.tick) { fl.userData.tick = tk; drawFlash(fl, fl.userData.seed + tk * 5.31); }
            fl.position.copy(g.position); fl.quaternion.copy(camera.quaternion); fl.scale.setScalar(s * (3.1 + 0.25 * pulse * (0.3 + frac)));
            fl.material.opacity = 0.75 + 0.25 * pulse; fl.visible = true;
            g.userData.arrow.position.y = -0.95 + Math.sin(t * 6) * 0.1;
        }
        for (const [id, g] of potatoes) if (!holders.has(id) || !(phase === 'play' || pick?.landed?.has(id)) || phase === 'boom' || phase === 'break' || phase === 'lobby' || phase === 'wait') { scene.remove(g); scene.remove(g.userData.flash); g.userData.flash.geometry.dispose(); g.userData.flash.material.dispose(); potatoes.delete(id); }
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 60, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd45a, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
    beam.visible = false; beam.raycast = () => {}; beam.renderOrder = 5; scene.add(beam);
    
    /* ---------------------------------------------------------------- the random pick: each player is lit in turn, slowing down, until it lands */
    let pick = null;      // { steps: [{ at, id }], landAt: [{ at, id }], t0, endsAtPick }
    function startPick(m) {
        const ids = (m.alive?.length ? m.alive : [...alive]).slice();
        const per = m.ms / Math.max(1, m.chosen.length), steps = [], lands = [];
        let t0 = 0;
        for (const target of m.chosen) {
            const n = 15 + Math.floor(Math.random() * 4), order = [];
            let last = -1;
            for (let i = 0; i < n - 1; i++) { let id; do { id = ids[Math.floor(Math.random() * ids.length)]; } while (ids.length > 1 && (id === last || id === target) && Math.random() < 0.9); order.push(id); last = id; }
            order.push(target);
            const grow = 1.2; let sum = 0; for (let i = 0; i < n; i++) sum += Math.pow(grow, i);
            const unit = per * 0.8 / sum; let at = t0;
            for (let i = 0; i < n; i++) { steps.push({ at, id: order[i], last: i === n - 1, target }); at += unit * Math.pow(grow, i); }
            lands.push({ at: t0 + per * 0.8, id: target }); t0 += per;
        }
        pick = { steps, t0: now(), idx: -1, cur: null, landed: new Set() };
        pickEl.style.display = 'block'; pickEl.classList.remove('land');
    }
    function updatePick(t) {
        if (!pick) { beam.visible = false; return; }
        const el = now() - pick.t0;
        while (pick.idx + 1 < pick.steps.length && pick.steps[pick.idx + 1].at <= el) {
            pick.idx++; const s = pick.steps[pick.idx]; pick.cur = s;
            pickEl.textContent = nameOf(s.id); pickEl.classList.remove('land');
            if (s.last) { pickEl.classList.add('land'); sfx.play('announce'); pick.landed.add(s.id); } else sfx.play('egg_tick');
        }
        const cur = pick.cur;
        if (cur) {
            const p = posOf(cur.id);
            if (p) { beam.visible = true; beam.position.set(p.x, p.y + 28, p.z); beam.material.color.setHex(cur.last ? 0xff5a1f : 0xffd45a); }
        }
        if (phase !== 'pick' && el > 500) { pick = null; pickEl.style.display = 'none'; beam.visible = false; }
    }

    /* ---------------------------------------------------------------- explosions */
    const booms = [];
    function explode(p, id) {
        if (fireworks) { try { fireworks(p, [colourOf(id)]); shake = Math.max(shake, 0.5); return; } catch { /* fall back to the plain burst */ } }
        const N = 140, geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 3), vel = [];
        for (let i = 0; i < N; i++) { pos.set([p.x, p.y, p.z], i * 3); const a = Math.random() * 6.283, e = (Math.random() - 0.3) * 2.2, s = 4 + Math.random() * 11; vel.push(Math.cos(a) * s, e * s * 0.8 + 3, Math.sin(a) * s); }
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffa23a, size: 0.9, map: GLOW, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, sizeAttenuation: true, fog: false }));
        pts.frustumCulled = false; scene.add(pts);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
        ball.position.copy(p); scene.add(ball);
        const light = new THREE.PointLight(0xff8a30, 90, 28, 1.6); light.position.copy(p); scene.add(light);
        booms.push({ pts, vel, ball, light, t: 0 }); shake = Math.max(shake, 0.9);
    }
    function updateBooms(dt) {
        for (let i = booms.length - 1; i >= 0; i--) {
            const b = booms[i]; b.t += dt;
            const a = b.pts.geometry.attributes.position;
            for (let k = 0; k < a.count; k++) { b.vel[k * 3 + 1] -= 9 * dt; a.array[k * 3] += b.vel[k * 3] * dt; a.array[k * 3 + 1] += b.vel[k * 3 + 1] * dt; a.array[k * 3 + 2] += b.vel[k * 3 + 2] * dt; }
            a.needsUpdate = true; b.pts.material.opacity = Math.max(0, 1 - b.t / 1.5); b.pts.material.size = 0.9 * (1 + b.t);
            b.ball.scale.setScalar(1 + b.t * 9); b.ball.material.opacity = Math.max(0, 0.95 - b.t * 1.5); b.light.intensity = Math.max(0, 90 * (1 - b.t * 2.2));
            if (b.t > 1.5) { scene.remove(b.pts, b.ball, b.light); b.pts.geometry.dispose(); b.pts.material.dispose(); b.ball.geometry.dispose(); b.ball.material.dispose(); booms.splice(i, 1); }
        }
    }

    /* ---------------------------------------------------------------- the rules for where you may stand */
    let safe = null, lastCheck = 0, prevOk = null, lastFall = 0, offLimitsAt = 0;
    const open = (x, y, z) => POTATO_OPEN.some(r => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ && y > r.minY && y < r.maxY);
    const blockedAt = (x, y, z) => !!phys.castStatic({ x, y: y + 0.7, z }, { x: 0, y: 1, z: 0 }, 70) && !open(x, y, z);      // (something solid overhead = indoors)
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false }));
    wall.visible = false; wall.raycast = () => {}; wall.renderOrder = 900; scene.add(wall);
    let wallT = 0;
    function showWall(x, y, z, nx, nz) {                                // a flash of barrier where you were stopped
        wall.position.set(x, y + 1.2, z); wall.rotation.set(0, Math.atan2(nx, nz), 0); wall.visible = true; wallT = 0.7;
    }
    function enforce(dt) {
        if (!phys?.castStatic) return;
        if (wallT > 0) { wallT -= dt; wall.material.opacity = Math.max(0, wallT / 0.7) * 0.55; if (wallT <= 0) wall.visible = false; }
        const fy = getFeetY(), x = player.pos.x, z = player.pos.z;
        lastCheck -= dt;
        if (lastCheck <= 0) {                                           // off the map: well below everything, or down on the hillside round about (only the museum's own low platforms count)
            lastCheck = 0.1;
            const offMap = fy < -8 || (fy < -2 && (x < -64 || x > -10 || z < -16 || z > 12));
            if (offMap && now() - lastFall > 2500) { lastFall = now(); onFall(); return; }
        }
        if (spectating) return;
        if (!blockedAt(x, fy, z)) { prevOk = { x, z }; if (phys.grounded) safe = { x, z, y: fy }; return; }
        if (!prevOk) { const sp = POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]; placeMe(sp[0], sp[2], sp[1] + 0.1); prevOk = { x: sp[0], z: sp[2] }; return; }
        // the way in is shut: keep whatever sideways movement is still possible (slide along the barrier), otherwise stand still
        let nx = prevOk.x, nz = prevOk.z;
        if (!blockedAt(x, fy, prevOk.z)) { nx = x; nz = prevOk.z; } else if (!blockedAt(prevOk.x, fy, z)) { nx = prevOk.x; nz = z; }
        placeMe(nx, nz, fy, true);
        showWall(prevOk.x, fy, prevOk.z, x - prevOk.x, z - prevOk.z);
        if (now() - offLimitsAt > 3000) { offLimitsAt = now(); toast('That way is closed off. Stay outside, or cross through the domed tower.', 2000); }
    }

    /* ---------------------------------------------------------------- messages from the server */
    function spotFor(order, gameNo = game) {                          // each player gets their own place at the start of a game
        const list = POTATO_SPOTS.map((s, i) => [s, ((i + 1) * 2654435761 * (gameNo + 3)) % 997]).sort((a, b) => a[1] - b[1]).map(e => e[0]);
        return list[order % list.length];
    }
    function applyGhosts() {                           // exploded players (and those who came in mid-game) are not drawn
        const inPlay = phase === 'pick' || phase === 'play' || phase === 'boom';
        for (const a of mp?.avatarList?.() ?? []) mp.setGhost(a.id, inPlay && !alive.has(a.id));
        const me = myId(), out = inPlay && me != null && !alive.has(me);
        if (out !== spectating) { spectating = out; setSpectating(out); if (out) { vig.classList.remove('on'); } }
    }
    function startOfGame(list) {
        const me = myId(), ids = (list?.length ? list : [...alive]).slice().sort((a, b) => a - b), idx = Math.max(0, ids.indexOf(me));
        const s = spotFor(idx); placeMe(s[0] + (Math.random() - 0.5) * 0.6, s[2] + (Math.random() - 0.5) * 0.6, s[1] + 0.1);
        safe = { x: s[0], z: s[2], y: s[1] };
        view.init = false;
    }
    function onMsg(m) {
        if (m.op === 'state') {
            phase = m.phase; game = m.game; round = m.round; endsAt = now() + m.left; alive = new Set(m.alive); holders = new Set(m.holders); players = m.players;
            if (!started) { started = true; const s = POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]; placeMe(s[0], s[2], s[1] + 0.1); safe = { x: s[0], z: s[2], y: s[1] }; }          // (first message: take a place on the map)
            applyGhosts();
        } else if (m.op === 'start') {
            alive = new Set(m.alive); holders = new Set(); game = m.game; lastGameSeen = m.game; winnerNote = null;
            for (const a of mp?.avatarList?.() ?? []) mp.setGhost(a.id, false);
            spectating = false; setSpectating(false);
            if (alive.has(myId())) startOfGame(m.alive); else { const s = POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]; placeMe(s[0], s[2], s[1] + 0.1); safe = { x: s[0], z: s[2], y: s[1] }; }
            note(`New game! ${m.alive.length} players${m.two ? ' (two potatoes!)' : ''}`);
        } else if (m.op === 'pick') {
            alive = new Set(m.alive); fuseTotal = m.fuse; round = m.round; holders = new Set(m.chosen);
            startPick(m);
            applyGhosts();
        } else if (m.op === 'pass') {
            holders.delete(m.from); holders.add(m.to);
            sfx.play('player_hit');
            note(m.fall ? `${nameOf(m.to)} fell off and caught a potato!` : m.gone ? `${nameOf(m.to)} caught the potato` : `${nameOf(m.from)} passed it to ${nameOf(m.to)}`);
        } else if (m.op === 'boom') {
            sfx.play('pvp_boom');
            for (const id of m.ids) {
                const p = posOf(id); if (p) { explode(p.clone(), id); lingering.push({ p: p.clone(), until: now() + 3200 }); }
                alive.delete(id); holders.delete(id);
                if (!PHONE) note(`${nameOf(id)} exploded!`);
                if (id !== myId()) mp?.setGhost?.(id, true);
            }
            holders = new Set();
            if (m.ids.includes(myId())) { spectating = true; setSpectating(true); mp?.self?.photoShow?.(false); }
        } else if (m.op === 'end') {
            winnerNote = m.name || null; holders = new Set();
            for (const a of mp?.avatarList?.() ?? []) mp.setGhost(a.id, false);
            spectating = false; setSpectating(false);
            if (m.winner != null) { sfx.play('crowd_cheer'); note(`${m.name} wins the game!`); }
        }
    }
    mp?.setPotatoHandler?.(onMsg);


    /* ---------------------------------------------------------------- couch play: more people on this same screen
       couch.html sends everybody to this page with ?couch=<controller of the first player>,<controller of the second>,... The first player is you, as always.
       Each other controller drives a "guest": its own body in the physics world and its own connection to the server (so the server counts it as one more player),
       and the guest is drawn on this page straight from where it is here, so there is no lag. They walk, jump, fall off and get the potato like anybody else. */
    const guests = [];
    const GUEST_WALK = 3.8 * 1.45 * 2.0, GUEST_AIR = 3.8 * 1.9 * 2.0;          // (the same speeds as the first player)
    const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
    function guestPlace(g, spot, jitter = 0.5) { g.body.teleport(spot[0] + (Math.random() - 0.5) * jitter, spot[2] + (Math.random() - 0.5) * jitter, spot[1] + 0.1); g.safe = { x: spot[0], z: spot[2], y: spot[1] }; g.prevOk = null; }
    function guestOut(g) { const inPlay = g.phase === 'pick' || g.phase === 'play' || g.phase === 'boom'; g.out = inPlay && g.id != null && !g.alive.has(g.id); }
    function guestMsg(g, m) {
        if (m.t === 'taken') { g.name = randomName(16); try { g.ws?.send(JSON.stringify({ t: 'hello', name: g.name })); } catch { /* fine */ } return; }          // (somebody in the room already has that name: take another and say hello again)
        if (m.t === 'welcome') { g.id = m.id; mp.markLocal(m.id); return; }
        if (m.t !== 'potato') return;
        if (m.op === 'state') {
            g.phase = m.phase; g.alive = new Set(m.alive);
            if (!g.started) { g.started = true; guestPlace(g, POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]); }
            guestOut(g);
        } else if (m.op === 'start') {
            g.alive = new Set(m.alive); g.out = false;
            if (g.alive.has(g.id)) { const ids = m.alive.slice().sort((a, b) => a - b); guestPlace(g, spotFor(Math.max(0, ids.indexOf(g.id)), m.game), 0.6); }
            else guestPlace(g, POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]);
        } else if (m.op === 'pick') { g.phase = 'pick'; g.alive = new Set(m.alive); guestOut(g); }
        else if (m.op === 'boom') { for (const id of m.ids) g.alive.delete(id); if (m.ids.includes(g.id)) g.out = true; }
        else if (m.op === 'end') { g.out = false; g.phase = 'break'; }
    }
    function guestConnect(g) {
        const code = mp.roomCode, url = `${mp.wsBase}/ws/${mp.worldName}${code ? `?room=${encodeURIComponent(code)}` : ''}`;
        let ws; try { ws = new WebSocket(url); } catch { setTimeout(() => guestConnect(g), 3000); return; }
        g.ws = ws;
        ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'hello', name: g.name })));
        ws.addEventListener('message', e => { let m; try { m = JSON.parse(e.data); } catch { return; } guestMsg(g, m); });
        ws.addEventListener('close', () => { g.id = null; g.started = false; g.alive = new Set(); setTimeout(() => guestConnect(g), 2000); });
    }
    function guestFall(g) {
        guestPlace(g, POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]);
        if (g.id != null && !g.out && g.phase === 'play' && g.alive.has(g.id) && g.ws?.readyState === 1) { g.ws.send(JSON.stringify({ t: 'potatofall' })); sfx.play('fall'); }
    }
    /* Couch play on a console browser: a controller is only handed to the page once somebody presses a button on it, and the numbers can change between the lobby and this page.
       So a guest whose controller is missing waits for any controller nobody else is using to be pressed, and takes that one. */
    const padTaken = idx => guests.some(x => x.pad === idx) || idx === leadPadIndex();
    function leadPadIndex() { try { return window.__couchLeadPad ?? -1; } catch { return -1; } }
    let padHintAt = 0;
    function claimPad(g) {
        const list = getPads();
        for (const c of list) {
            if (!c?.connected || c.index === g.pad || padTaken(c.index)) continue;
            if (c.buttons.some(b => b.pressed) || c.axes.some(a => Math.abs(a) > 0.5)) { g.pad = c.index; g.padHint = false; note(`${g.name}'s controller is connected`); return c; }
        }
        if (!g.padHint || (now() - padHintAt > 8000 && !g.out)) {
            if (now() - padHintAt > 8000) { padHintAt = now(); g.padHint = true; if (!HUB) note(/Xbox/i.test(navigator.userAgent) ? `${g.name}: press a button (if nothing happens, press Menu until it says \u201cUse game controls\u201d)` : `${g.name}: press a button on your controller`); }
        }
        return null;
    }
    function guestUpdate(g, dt) {
        let gp = getPad(g.pad);
        if (!gp?.connected) gp = claimPad(g);          // (a controller the page cannot see yet, or one that came back under another number: take the next one that is being used)
        let f = 0, s = 0, jumpDown = false;
        if (gp?.connected && !g.out) {
            const dz = v => { const a = Math.abs(v); return a < 0.2 ? 0 : Math.sign(v) * (a - 0.2) / 0.8; };
            s = dz(gp.axes[0] ?? 0); f = -dz(gp.axes[1] ?? 0); jumpDown = !!gp.buttons[0]?.pressed;
            if (!f && !s) { const bp = i => gp.buttons[i]?.pressed ? 1 : 0; f = bp(12) - bp(13); s = bp(15) - bp(14); }          // (the D-pad walks too: a stick that does not reach the page still leaves a way to move)
            const len = Math.hypot(f, s); if (len > 1) { f /= len; s /= len; }
        }
        if (jumpDown && !g.jumpWas) g.body.jump(6.4);
        g.jumpWas = jumpDown;
        let dx = 0, dz = 0;
        if (f || s) {                                                   // (the direction you set off in is kept while you hold it, as for the first player)
            const sig = `${Math.sign(f)},${Math.sign(s)}`;
            if (g.latch.sig !== sig) { g.latch.sig = sig; g.latch.yaw = camYaw; }
            const y = g.latch.yaw, sp = (g.body.grounded ? GUEST_WALK : GUEST_AIR) * dt;
            dx = (-Math.sin(y) * f + Math.cos(y) * s) * sp; dz = (-Math.cos(y) * f - Math.sin(y) * s) * sp;
        } else g.latch.sig = '';
        const before = g.body.feet;
        const r = g.body.move(dx, dz, dt);
        // off the map, or somewhere closed off: the same rules as for the first player
        g.lastCheck -= dt;
        if (g.lastCheck <= 0) {
            g.lastCheck = 0.1;
            const offMap = r.y < -8 || (r.y < -2 && (r.x < -64 || r.x > -10 || r.z < -16 || r.z > 12));
            if (offMap && now() - g.lastFall > 2500) { g.lastFall = now(); guestFall(g); return; }
        }
        if (!g.out && phys?.castStatic) {
            if (!blockedAt(r.x, r.y, r.z)) { g.prevOk = { x: r.x, z: r.z }; if (r.grounded) g.safe = { x: r.x, z: r.z, y: r.y }; }
            else if (!g.prevOk) guestPlace(g, POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)]);
            else {
                let nx = g.prevOk.x, nz = g.prevOk.z;
                if (!blockedAt(r.x, r.y, g.prevOk.z)) { nx = r.x; nz = g.prevOk.z; } else if (!blockedAt(g.prevOk.x, r.y, r.z)) { nx = g.prevOk.x; nz = r.z; }
                g.body.teleport(nx, nz, r.y, true);
                if (now() - (g.closedAt || 0) > 3000) { g.closedAt = now(); note(`${g.name}: that way is closed off`); }
            }
        }
        const feet = g.body.feet;
        if (dt > 0) {                                                   // the head turns the way you are going
            const vx = (feet.x - before.x) / dt, vz = (feet.z - before.z) / dt, sp = Math.hypot(vx, vz);
            if (sp > 0.7 && sp < 45) { const want = Math.atan2(-vx, -vz); const d = wrapA(want - g.heading); g.heading = wrapA(g.heading + d * (1 - Math.exp(-14 * dt))); }
        }
        const eye = [feet.x, feet.y + eyeAbove, feet.z];
        if (g.id != null) mp.driveAvatar(g.id, eye, g.heading);
        g.poseT += dt;
        if (g.poseT >= 1 / 15 && g.ws?.readyState === 1 && g.id != null) {
            g.poseT = 0; g.ws.send(JSON.stringify({ t: 'pose', p: eye.map(v => Math.round(v * 1000) / 1000), y: Math.round(g.heading * 100) / 100, pt: 0 }));
        }
    }
    try { window.__couchGuests = guests; } catch { /* fine */ }
    function addGuest(pad, name) {
        const s0 = POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)];
        const g = { pad, name, body: phys.makeGuest(s0[0], s0[2], s0[1] + 0.1), id: null, ws: null, alive: new Set(), phase: 'wait', out: false, started: false, heading: 0, prevOk: null, safe: { x: s0[0], z: s0[2], y: s0[1] }, lastFall: 0, lastCheck: 0, latch: { sig: '', yaw: 0 }, jumpWas: false, poseT: 0 };
        guests.push(g); guestConnect(g);
    }
    try {
        const cq = new URLSearchParams(location.search), list = (cq.get('couch') || '').split(',').filter(Boolean);
        const cn = (cq.get('cnames') || '').split('|');
        if (mp && phys?.makeGuest) list.slice(1).forEach((e, i) => { const pad = parseInt(e, 10); if (Number.isInteger(pad)) addGuest(pad, (cn[i + 1] || `Player ${i + 2}`).slice(0, 20)); });
    } catch (e) { console.warn('Couch guests unavailable:', e); }

    /* ---------------------------------------------------------------- text on the page */
    let breakAt = 0, wasOut = false;
    function updateHud(t) {
        const secs = Math.ceil(msLeft() / 1000), me = myId(), mine = holders.has(me);
        let big = '', mid = '', sm = '', cls = '';
        if (PHONE) {          // (a phone: a few words, and nothing about who blew up)
            if (phase === 'wait') mid = 'Waiting for players\u2026';
            else if (phase === 'lobby') { big = String(secs); mid = 'Starting\u2026'; }
            else if (phase === 'pick') mid = `Round ${round}: who\u2019s it?`;
            else if (phase === 'play') { big = String(secs); cls = secs <= 5 ? 'hot' : ''; if (mine) { mid = 'You have it!'; cls += ' me'; } else if (spectating) mid = `${alive.size} left`; else mid = 'Stay away!'; }
            else if (phase === 'boom') mid = spectating ? '' : 'Boom!';
        }
        else if (phase === 'wait') { mid = 'Waiting for another player\u2026'; sm = 'Hot potato starts when two people are here'; }
        else if (phase === 'lobby') { big = String(secs); mid = 'Game starting\u2026'; sm = `${players} players here`; }
        else if (phase === 'pick') { mid = `Round ${round}: who gets the potato?`; sm = `${alive.size} players left`; }
        else if (phase === 'play') {
            big = String(secs); cls = secs <= 5 ? 'hot' : '';
            if (mine) { mid = 'YOU HAVE THE POTATO! Run into someone!'; cls += ' me'; } else if (spectating) mid = 'You blew up. Watching until the next game\u2026'; else mid = holders.size > 1 ? 'Stay away from the potatoes!' : 'Stay away from the potato!';
            sm = `Round ${round} \u00b7 ${alive.size} players left`;
        } else if (phase === 'boom') { mid = spectating ? 'You blew up. Watching until the next game\u2026' : 'Boom!'; sm = `${alive.size} left`; }
        else if (phase === 'break') { big = ''; mid = ''; sm = ''; }
        // between games: the winner alone for a few seconds, then the flip-clock countdown
        if (phase === 'break') { if (!breakAt) breakAt = performance.now(); } else breakAt = 0;
        const winShow = phase === 'break' && performance.now() - breakAt < 4500;
        winEl.style.display = winShow ? 'block' : 'none';
        if (winShow) { const w = winnerNote ? `${winnerNote} wins!` : 'Nobody left!'; if (winEl.textContent !== w) winEl.textContent = w; }
        flip.show(phase === 'break' && !winShow); if (phase === 'break' && !winShow) flip.set(msLeft() / 1000);
        if (spectating && !wasOut) { try { dispatchEvent(new CustomEvent('eb-sticker', { detail: 5 })); } catch { /* fine */ } }
        wasOut = spectating;
        const html = (phase === 'break' || (!big && !mid && !sm)) ? '' : `<div class="txt"><div class="mid">${mid}</div><div class="sm">${sm}</div></div>`;
        top.className = (!html ? 'none ' : '') + cls.trim();
        if (topBody.dataset.h !== html) { topBody.dataset.h = html; topBody.innerHTML = html; }
        fuse.show(!!html && !!big); if (big) { fuse.set(secs); fuse.setHot(phase === 'play' && secs <= 5); }
        vig.classList.toggle('on', phase === 'play' && mine && secs <= 8);
        // the list of who is still in
        const rows = [...(phase === 'pick' || phase === 'play' || phase === 'boom' ? alive : [])].sort((a, b) => a - b).map(id => `<div class="${holders.has(id) ? 'h' : ''}" style="border-left: 7px solid #${colourOf(id).toString(16).padStart(6, '0')}"><span>${nameOf(id).replace(/</g, '&lt;')}</span><span>${holders.has(id) ? '\ud83e\udd54' : ''}</span></div>`).join('');
        if (roster.dataset.h !== rows) { roster.dataset.h = rows; roster.innerHTML = rows; }
    }

    /* ---------------------------------------------------------------- every frame */
    /* couch play (couch.html): everyone shares the first player's screen, so the other players' keys follow that screen's camera, not their own hidden one */
    const couchQ = new URLSearchParams(location.search), couchLead = couchQ.has('lead');
    let extYaw = null;
    if (couchQ.has('follow')) addEventListener('message', e => { if (e.source === parent && e.data?.t === 'camyaw' && Number.isFinite(e.data.yaw)) extYaw = e.data.yaw; });
    let clock = 0, heading = 0, hPrev = null;
    mp?.setPoseSource?.(() => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: heading, pitch: 0 }));           // other players see where your head is, and the way it faces
    function updateHeading(dt) {                                       // the head turns the way you are going
        if (hPrev && dt > 0) {
            const vx = (player.pos.x - hPrev.x) / dt, vz = (player.pos.z - hPrev.z) / dt, sp = Math.hypot(vx, vz);
            if (sp > 0.7 && sp < 45) { const want = Math.atan2(-vx, -vz); let d = want - heading; d = Math.atan2(Math.sin(d), Math.cos(d)); heading += d * (1 - Math.exp(-14 * dt)); }
        }
        hPrev = { x: player.pos.x, z: player.pos.z };
    }
    function update(dt) {
        clock += dt;
        if (couchLead) { try { parent.postMessage({ t: 'camyaw', yaw: camYaw }, '*'); } catch { /* fine */ } }
        player.yaw = extYaw ?? camYaw; player.pitch = 0; updateHeading(dt);                        // (the keys follow the camera: forward is up the screen)
        if (!spectating && mp?.self?.photoShow) mp.self.photoShow(true, player.pos, heading, 0, 0);         // you are in the picture too: your own head, drawn at your eyes
        else mp?.self?.photoShow?.(false);
        enforce(dt);
        for (const g of guests) { try { guestUpdate(g, dt); } catch (e) { console.warn('guest', e); } }
        try { sfx.loop('pvp_bomb', phase === 'play' && holders.has(myId()) && !spectating); } catch { /* no sound */ }          // (the fuse hisses while you hold it)
        updateGhosts(); updateShadows(); updatePotatoes(clock, dt); updatePick(clock); updateBooms(dt); updateHud(clock);
    }
    function onFall() {                                                 // dropped off the map: back on a spot (and the server hands over a potato)
        const s = POTATO_SPOTS[Math.floor(Math.random() * POTATO_SPOTS.length)];
        placeMe(s[0] + (Math.random() - 0.5), s[2] + (Math.random() - 0.5), s[1] + 0.6);
        safe = { x: s[0], z: s[2], y: s[1] };
        if (!spectating && iAmIn() && phase === 'play') { mp?.sendPotatoFall?.(); sfx.play('fall'); }
    }
    return { update, cam: camPlace, onFall, get spectating() { return spectating; }, get phase() { return phase; }, dispose() { st.remove(); for (const e of [top, pickEl, roster, feed, vig, winEl, fuse.el]) e.remove(); flip.remove(); } };
}
