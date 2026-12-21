import { drawTag, TAG_SHAPES } from './tagshapes.js';
import { sfx } from './sounds.js';
/* Multiplayer for the bedroom and the museum.

   What you see of other visitors: a floating camera "head" that looks where they look, with a name tag above it.
   What is shared: the chairs, bottles and blocks. Whoever pushes, grabs or knocks something is "driving" it, and
   everyone else sees it move; when it stops, its resting place is remembered for people who arrive later.
   Photos, the album and every camera setting stay private to each browser.

   To switch it on, put your server's address in MULTIPLAYER.url below (see multiplayer-server/README.md).
   While that is empty, this file does nothing and the pages work exactly as before.
   For testing, add ?mp=ws://localhost:8787 to the page address. Add ?room=somecode to meet in a private room. */

export const MULTIPLAYER = {
    url: 'wss://everything-burger-multiplayer.petercsnowden.workers.dev',                                   // e.g. 'wss://everything-burger-multiplayer.yourname.workers.dev'
    /* The heads. Every visitor is given one of these at random (and everyone sees the same head on the same visitor).
       Add as many as you like. Each entry is either just a file name, or { model, scale, rotationY, offset } to adjust it:
         scale      1 = the model is already the right size (about 0.3 m wide)
         rotationY  degrees, if your model faces another way (the lens should face -Z, the glTF/Blender "forward")
         offset     metres, [right, up, forward] from the eye position
       Files that are missing are skipped. If none can be loaded, the built-in box camera is used. */
    heads: [
            { name: 'Polaroid', model: 'models/heads/polaroid.glb', scale: 0.11, rotationY: 90, offset: [-0.006, -0.037, 0.039] },
            { name: 'Buddy L', model: 'models/heads/buddyltoy.glb', scale: 0.11, rotationY: 90, offset: [-0.006, -0.037, 0.039] },
            { name: 'Snappy Shots', model: 'models/heads/snappyshots.glb', scale: 0.11, rotationY: 90, offset: [-0.006, -0.037, 0.039] },
            { name: 'View-Master', model: 'models/heads/viewmaster.glb', scale: 0.1, rotationY: 90, offset: [0.812, -0.027, -0.07] }
    ],
    tag: { height: 0.34, width: 0.8 },         // the name tag: how far above the head, and how wide it is (metres)
    sendHz: 15,                                // how often your position is sent
    nameKey: 'everythingBurger.playerName',
};

export const POTATO_HEAD_SCALE = 3.4;              // in the hot-potato game every head is this much bigger
export const PVP_HEAD_SCALE = 1.8;               // in the arena everybody's head is this much bigger (and the hit test follows it, see toss.js)
const OBJ_ACTIVE_SPEED = 0.15;                 // m/s: a loose object moving faster than this counts as "being driven by me"
const OBJ_QUIET_SPEED = 0.04;                  // m/s: below this it counts as at rest...
const OBJ_QUIET_TIME = 0.6;                    // ...once it has stayed that way this many seconds
const SETTLE_TIME = 2.0;                       // seconds after joining before my own physics may claim anything (it is still settling)

const round = (n, d = 1000) => Math.round(n * d) / d;

export async function createMultiplayer({ THREE, scene, camera, player, getPhys, world, loader, isTouch, focusAid, flatten }) {
    const params = new URLSearchParams(location.search);
    const base = (params.get('mp') || MULTIPLAYER.url || '').replace(/\/+$/, '');
    if (!base) return null;
    const potatoMode = params.has('potato');                           // the hot-potato game: the museum seen from above, in its own room, called "potato"
    const pvpMode = params.has('pvp') && !potatoMode;                                   // the PvP arena is a copy of the museum in its own room, called "pvp"
    const code0 = (params.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    const code = potatoMode ? (code0 ? `potato-${code0}`.slice(0, 24) : 'potato') : pvpMode ? (code0 ? `pvp-${code0}`.slice(0, 24) : 'pvp') : code0;
    const HEAD_SCALE = potatoMode ? POTATO_HEAD_SCALE : pvpMode ? PVP_HEAD_SCALE : 1;
    const wsUrl = `${base}/ws/${world}${code ? `?room=${encodeURIComponent(code)}` : ''}`;
    const httpBase = base.replace(/^ws/, 'http');                       // the same server answers plain web requests (photo wall pictures)
    const photoUrl = id => `${httpBase}/photo/${world}/${id}${code ? `?room=${encodeURIComponent(code)}` : ''}`;
    let poseSource = null, wallHandler = null, lastWall = null, tossHandler = null, pvpHandler = null, potatoHandler = null, lastPotato = null, lastPvp = [];      // the photo wall and the tossables plug in here

    let congaHandler = null, spudHandler = null, hauntHandler = null, paradeHandler = null, profHandler = null, myConga = null;
    /* your name-tag shape and the stickers you have earned (kept in this browser) */
    let myShape = 0; try { const v = parseInt(localStorage.getItem('eb_tagshape'), 10); if (v >= 0 && v < TAG_SHAPES.length) myShape = v; } catch { /* fine */ }
    let myStickers = []; try { const v = JSON.parse(localStorage.getItem('eb_stickers') || '[]'); if (Array.isArray(v)) myStickers = v.filter(x => Number.isInteger(x) && x >= 0 && x < 64); } catch { /* fine */ }
    const sendProfile = () => { if (connected && (myShape || myStickers.length)) send({ t: 'prof', tag: myShape, stk: myStickers }); };

    const phys = getPhys();
    const items = phys?.chairs || [];
    const itemIndex = new Map(items.map((it, i) => [it, i]));
    const RAPIER = phys?.RAPIER;

    /* ------------------------------------------------------------ the little "N here" pill */
    const style = document.createElement('style');
    style.textContent = `
    #mp-status { position: fixed; left: max(14px, env(safe-area-inset-left)); top: calc(max(14px, env(safe-area-inset-top)) + 46px); z-index: 20; padding: 4px 12px; background: var(--cream, #FFE49F); color: #000; border: 2px solid #000; border-radius: 999px; font: 400 14px var(--body, Georgia, serif); }
    #mp-status b { font-family: var(--display, cursive); font-weight: 400; letter-spacing: .03em; }
    #mp-status.off { opacity: .75; }
    #mp-status { pointer-events: auto; cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
    #mp-list { position: fixed; right: max(16px, env(safe-area-inset-right)); top: calc(max(16px, env(safe-area-inset-top)) + 46px); z-index: 21; display: none; min-width: 210px; max-width: min(340px, 86vw); max-height: 60vh; overflow: auto; padding: 8px 12px 10px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 14px; box-shadow: 3px 4px 0 #000; font: 14px/1.35 var(--body, Georgia, serif); }
    #mp-list.on { display: block; }
    #mp-list h4 { margin: 0 0 4px; font: 400 15px var(--display, cursive); letter-spacing: .03em; }
    #mp-list .row { display: flex; justify-content: space-between; gap: 14px; padding: 3px 0; border-top: 1.5px dashed rgba(0,0,0,.35); }
    #mp-list .row:first-of-type { border-top: 0; }
    #mp-list .row i { font-style: normal; opacity: .72; text-align: right; }
    body.photo-on #mp-list, body.album-on #mp-list { display: none !important; }
    body.photo-on #mp-status, body.album-on #mp-status { display: none !important; }
    #player-name-row { margin: 0 0 14px; font-size: 14px; }
    #player-name-row label { display: block; margin-bottom: 4px; font-family: var(--display, cursive); letter-spacing: .03em; }
    #player-name { width: min(260px, 80%); padding: 7px 12px; font: 400 16px var(--body, Georgia, serif); text-align: center; background: #fff; color: #000; border: 2px solid #000; border-radius: 999px; outline: none; -webkit-user-select: text; user-select: text; }
    #player-name:focus { border-color: var(--orange, #FF6031); }`;
    document.head.append(style);
    const pill = document.createElement('div');
    pill.id = 'mp-status'; pill.className = 'off'; pill.textContent = 'Not connected yet';
    document.body.append(pill);

    /* Click the pill: who is online, in every room (just which place each person is in: the bedroom, the museum or the PvP arena). */
    const AREA = { room: 'Bedroom', museum: 'Museum', pvp: 'PvP' };
    const ownKey = potatoMode ? 'museum' : pvpMode ? 'pvp' : world === 'museum' ? 'museum' : 'room';
    let census = null, censusAt = 0;
    async function pollCensus() {
        if (document.hidden) return;
        try { const r = await fetch(`${httpBase}/census`, { cache: 'no-store' }); if (r.ok) { census = await r.json(); censusAt = Date.now(); updatePill(); drawList(); } } catch { /* the local count still works */ }
    }
    const privateRoom = !!code && !pvpMode && !potatoMode;                                  // (a private room code is not in the public count: it is added on top)
    function everyone() {                                                    // [{ name, area }] across all rooms, with this room taken live from what this page sees
        const rows = [{ name: `${myName() || 'You'} (you)`, area: AREA[ownKey] + (privateRoom ? ' (private)' : '') }];
        for (const a of avatars.values()) rows.push({ name: a.name || `Guest ${a.id}`, area: AREA[ownKey] + (privateRoom ? ' (private)' : '') });
        if (census) for (const k of ['room', 'museum', 'pvp']) if (privateRoom || k !== ownKey) for (const n of census[k] || []) rows.push({ name: n, area: AREA[k] });
        return rows;
    }
    const listEl = document.createElement('div'); listEl.id = 'mp-list'; document.body.append(listEl);
    let listTimer = 0;
    function drawList() {
        if (!listEl.classList.contains('on')) return;
        const rows = everyone();
        listEl.innerHTML = `<h4>${connected ? 'Online' : 'Offline'} · everywhere</h4>` + rows.map(r => `<div class="row"><span></span><i></i></div>`).join('');
        [...listEl.querySelectorAll('.row')].forEach((el, i) => { el.children[0].textContent = rows[i].name; el.children[1].textContent = rows[i].area; });     // (textContent: names are never treated as HTML)
    }
    pill.addEventListener('click', e => {
        e.stopPropagation();
        const on = listEl.classList.toggle('on');
        if (on) { const r = pill.getBoundingClientRect(); listEl.style.top = `${Math.round(r.bottom + 8)}px`; if (r.left + r.width / 2 < innerWidth / 2) { listEl.style.left = `${Math.max(8, Math.round(r.left))}px`; listEl.style.right = 'auto'; } else { listEl.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`; listEl.style.left = 'auto'; } }
        clearInterval(listTimer); if (on) { drawList(); pollCensus(); listTimer = setInterval(drawList, 1000); }
    });
    pill.addEventListener('pointerdown', e => e.stopPropagation());

    // The name box on the welcome panel.
    const intro = document.getElementById('intro'), enterBtn = document.getElementById('enter');
    let nameInput = document.getElementById('player-name');
    if (!nameInput && intro && enterBtn) {
        const row = document.createElement('div');
        row.id = 'player-name-row';
        row.innerHTML = '<label for="player-name">Your name</label>';
        nameInput = document.createElement('input');
        nameInput.id = 'player-name'; nameInput.type = 'text'; nameInput.maxLength = 20; nameInput.placeholder = 'Guest'; nameInput.autocomplete = 'off';
        nameInput.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') enterBtn.click(); });   // typing here must not walk or take photos
        row.append(nameInput);
        enterBtn.before(row);
    }
    try { if (nameInput) nameInput.value = localStorage.getItem(MULTIPLAYER.nameKey) || ''; } catch { /* storage unavailable */ }
    try { const pn = params.get('pname'); if (pn && nameInput) nameInput.value = pn.slice(0, 20); } catch { /* fine */ }          // (couch play gives each person on the sofa a name)
    const myName = () => (nameInput?.value || '').trim().slice(0, 20);
    const saveName = () => { try { localStorage.setItem(MULTIPLAYER.nameKey, myName()); } catch { /* storage unavailable */ } };

    /* ------------------------------------------------------------ other players */
    const avatars = new Map();                 // id -> { group, head, tag, name, pos, yaw, pitch, target }

    function buildCamera() {                   // a simple box camera, lens toward -Z
        const g = new THREE.Group();
        const body = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.55, metalness: 0.2 });
        const trim = new THREE.MeshStandardMaterial({ color: 0xffe49f, roughness: 0.6 });
        const glass = new THREE.MeshStandardMaterial({ color: 0x95d4f0, roughness: 0.05, metalness: 0.6, emissive: 0x1d4a66, emissiveIntensity: 0.5 });
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.19, 0.12), body);
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.125), trim); top.position.y = 0.105;
        const bump = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.07), body); bump.position.set(-0.08, 0.14, 0);
        const flash = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), trim); flash.position.set(0.1, 0.13, -0.04);
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.08, 24), body); lens.rotation.x = Math.PI / 2; lens.position.z = -0.095;
        const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.01, 24), glass); lensGlass.rotation.x = Math.PI / 2; lensGlass.position.z = -0.138;
        g.add(box, top, bump, flash, lens, lensGlass);
        g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
        return g;
    }

    const PLAYER_COLOURS = [0xff6a1f, 0x19d3ff, 0xff3fa4, 0xffe03a, 0x7dff3a, 0x4d6bff, 0xff2a2a, 0xffffff, 0xb455ff, 0x00e0a0, 0xff9ec4, 0xc8a15a];      // (hot potato: each player's colour, the same as their outline)
    const colourOfId = id => PLAYER_COLOURS[Math.abs(id | 0) % PLAYER_COLOURS.length];
    function makeTag(text, shape = 0, id = null) {
        const W = 512, H = 128;
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const draw = () => {
            if (potatoMode && id != null) {                                  // hot potato: just the name, in the player's colour
                const c = cv.getContext('2d'); c.clearRect(0, 0, W, H); c.font = '700 84px "Averia Serif Libre", serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
                const sc = Math.min(1, (W - 24) / Math.max(1, c.measureText(text).width)); c.font = `700 ${Math.round(84 * sc)}px "Averia Serif Libre", serif`;
                c.fillStyle = '#' + colourOfId(id).toString(16).padStart(6, '0'); c.fillText(text, W / 2, H / 2 + 4);
            } else drawTag(cv.getContext('2d'), text, shape, W, H);
            tex.needsUpdate = true;
        };
        draw();
        document.fonts?.load('700 64px "Averia Serif Libre"').catch(() => {}).then(() => document.fonts?.ready).then(draw);
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false, depthWrite: false });   // depthTest off = the tag shows through walls
        const sp = new THREE.Sprite(mat);
        const TW = potatoMode && id != null ? MULTIPLAYER.tag.width * 2.8 : MULTIPLAYER.tag.width;      // (hot potato: the name is seen from far away)
        sp.scale.set(TW, TW * H / W, 1);
        sp.renderOrder = 999;                   // drawn on top of everything
        sp.raycast = () => {};                 // never in the way of the focus line / crosshair
        return sp;
    }

    const HEAD_LIFT = HEAD_SCALE > 1 ? 0.15 * (HEAD_SCALE - 1) : 0;       // (bigger heads: the tag and hearts ride higher)
    /* hearts over a player's head (the PvP arena): four hearts, red for each one left */
    const heartTex = [];
    function heartsTexture(n) {                                       // n counts in halves of a heart (3.5 = three and a half)
        const key = Math.round(n * 2);
        if (heartTex[key]) return heartTex[key];
        const W = 256, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        for (let i = 0; i < 3; i++) {
            const x = 64 + i * 64, y = 34, s = 22;
            const shape = () => { c.beginPath(); c.moveTo(x, y + s * 0.85); c.bezierCurveTo(x - s * 1.5, y - s * 0.2, x - s * 0.7, y - s * 1.2, x, y - s * 0.4); c.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.5, y - s * 0.2, x, y + s * 0.85); c.closePath(); };
            shape(); c.fillStyle = 'rgba(40,20,20,.55)'; c.fill();                 // (an empty heart)
            if (key >= (i + 1) * 2 || key === i * 2 + 1) {                          // (a whole one, or the left half of one)
                c.save(); if (key < (i + 1) * 2) { c.beginPath(); c.rect(x - s * 1.6, 0, s * 1.6, H); c.clip(); }
                shape(); c.fillStyle = '#e02b2b'; c.fill(); c.restore();
            }
            shape(); c.lineWidth = 6; c.lineJoin = 'round'; c.strokeStyle = '#000'; c.stroke();
        }
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        return (heartTex[key] = tex);
    }
    function setHearts(id, n, dead) {
        const a = avatars.get(id); if (!a) return;
        a.hp = { n, dead };
        applyHearts(a);
    }
    function applyHearts(a) {
        if (!a.hp) return;
        if (!a.hearts) {
            const m = new THREE.SpriteMaterial({ map: heartsTexture(a.hp.n), transparent: true, toneMapped: false, depthTest: false, depthWrite: false });
            a.hearts = new THREE.Sprite(m);
            a.hearts.scale.set(0.5, 0.125, 1); a.hearts.renderOrder = 999; a.hearts.raycast = () => {};
            a.hearts.position.y = MULTIPLAYER.tag.height + 0.12 + HEAD_LIFT + 0.19;
            a.group.add(a.hearts);
        }
        a.hearts.material.map = heartsTexture(a.hp.n); a.hearts.material.needsUpdate = true;
        a.group.visible = !a.hp.dead;                            // an eliminated player is gone until they come back
    }

    function addAvatar(id, name, pose, tie = -1, headIdx = -1, prof = null, conga = null) {
        if (avatars.has(id)) return avatars.get(id);
        const group = new THREE.Group();
        const head = new THREE.Group();
        head.add(headFor(id, headIdx));
        if (HEAD_SCALE > 1) head.scale.setScalar(HEAD_SCALE);
        group.add(head);
        const tag = makeTag(name || `Guest ${id}`, prof?.tag ?? 0, id);
        tag.position.y = MULTIPLAYER.tag.height + 0.12 + HEAD_LIFT + (potatoMode ? 0.55 : 0);
        group.add(tag);
        scene.add(group);
        const a = { id, group, head, headIdx, tag, name, shape: prof?.tag ?? 0, stk: prof?.stk ?? [], conga: conga ?? null, tie, tieNode: null, pos: new THREE.Vector3(), yaw: 0, pitch: 0, target: { pos: new THREE.Vector3(), yaw: 0, pitch: 0 }, fresh: true };
        avatars.set(id, a);
        applyTie(a);
        if (pose) setPose(a, pose.p, pose.y, pose.pt);
        applyHearts(a);
        updatePill();
        return a;
    }
    /* ties: the tie rack gives us a way to make a tie (tieFactory); each visitor may be wearing one.
       It is tied to a point on the underside of the camera and swings from it like a pendulum, pulled down by gravity. */
    let tieFactory = null;
    const TIE_ANCHOR = new THREE.Vector3(0, -0.095, 0.01);     // the point on the bottom of the camera box (in the camera's own space)
    function applyTie(a) {
        if (a.tieNode) { a.group.remove(a.tieNode); a.tieNode = null; }
        if (!(a.tie >= 0) || !tieFactory) return;
        const worn = tieFactory(a.tie);
        if (!worn) return;
        const node = new THREE.Group();                // swings (stays lined up with the world, so "down" is always down)
        node.add(worn);                                // turns to face the way the wearer faces
        a.tieNode = node; a.tieFacing = worn; a.fadeMats = null;
        a.tieSwing = { x: 0, z: 0, vx: 0, vz: 0, ready: false, last: new THREE.Vector3(), vel: new THREE.Vector3() };
        a.group.add(node);
    }
    const TIE = { len: 0.3, damp: 3.2, g: 9.8, maxAngle: 1.2, maxAcc: 45 };
    const tieAnchorPos = new THREE.Vector3(), tieAcc = new THREE.Vector3(), tieNewVel = new THREE.Vector3();
    function updateTie(a, dt) {
        const sw = a.tieSwing;
        tieAnchorPos.copy(TIE_ANCHOR).multiplyScalar(HEAD_SCALE).applyQuaternion(a.head.quaternion);        // follows the camera as it tips up and down
        a.tieNode.position.copy(tieAnchorPos);
        a.tieFacing.rotation.y = a.yaw;
        tieAnchorPos.add(a.group.position);                                        // world position of the hook
        if (!sw.ready || dt <= 0) { sw.last.copy(tieAnchorPos); sw.vel.set(0, 0, 0); sw.ready = true; return; }
        tieNewVel.copy(tieAnchorPos).sub(sw.last).divideScalar(dt);
        tieAcc.copy(tieNewVel).sub(sw.vel).divideScalar(dt);
        sw.vel.copy(tieNewVel); sw.last.copy(tieAnchorPos);
        const ax = Math.max(-TIE.maxAcc, Math.min(TIE.maxAcc, tieAcc.x)), az = Math.max(-TIE.maxAcc, Math.min(TIE.maxAcc, tieAcc.z));
        const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
        for (let k = 0; k < n; k++) {                                              // a hanging pendulum: gravity pulls it straight down, the hook moving drags it behind
            sw.vx += (-(TIE.g / TIE.len) * sw.x - TIE.damp * sw.vx - ax / TIE.len) * h; sw.x += sw.vx * h;
            sw.vz += (-(TIE.g / TIE.len) * sw.z - TIE.damp * sw.vz - az / TIE.len) * h; sw.z += sw.vz * h;
        }
        const mag = Math.hypot(sw.x, sw.z);
        if (mag > TIE.maxAngle) { const f = TIE.maxAngle / mag; sw.x *= f; sw.z *= f; sw.vx *= .5; sw.vz *= .5; }
        a.tieNode.rotation.set(-sw.z, 0, sw.x);                                     // bottom of the tie swings toward +x / +z
    }
    let myTie = -1;                                                                // the tie you are wearing goes with you between the room and the museum (but is forgotten when you close the tab)
    try { localStorage.removeItem('eb_tie'); const v = parseInt(sessionStorage.getItem('eb_tie'), 10); if (v >= 0 && v < 20) myTie = v; } catch { /* fine */ }
    function setMyTie(i) {
        myTie = i >= 0 ? i : -1;
        try { sessionStorage.setItem('eb_tie', String(myTie)); } catch { /* fine */ }
        if (connected) send({ t: 'tie', i: myTie });
    }
    let myHead = -1;                                                               // the camera head picked at the mirror goes with you between the room and the museum, like the tie (-1: the one you were given)
    try { const v = parseInt(sessionStorage.getItem('eb_head'), 10); if (v >= 0 && v < 20) myHead = v; } catch { /* fine */ }
    function setMyHead(i) {
        myHead = i >= 0 ? i : -1;
        try { sessionStorage.setItem('eb_head', String(myHead)); } catch { /* fine */ }
        if (connected) send({ t: 'head', i: myHead });
    }
    const myHeadIndex = () => myHead >= 0 && myHead < headSpecs.length ? myHead : (headSpecs.length ? headIndexFor(myId ?? 0) : -1);
    /* you, as other people see you: your camera head (and tie) at your eyes. Hidden normally (you are looking out of it);
       it is shown to the mirror's reflection and in photos (a selfie turns the camera round to face it). */
    const selfG = new THREE.Group(), selfHead = new THREE.Group(), selfEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    let selfTie = null, selfShownHead = -2, selfShownTie = -2, selfDirty = true, selfPhotoVisible = false;
    selfG.visible = false; selfG.add(selfHead); scene.add(selfG);
    if (potatoMode) selfHead.scale.setScalar(HEAD_SCALE);
    function selfSync() {
        const h = myHeadIndex(), t = myTie;
        if (!selfDirty && h === selfShownHead && t === selfShownTie) return;
        selfDirty = false; selfShownHead = h; selfShownTie = t;
        selfHead.clear(); selfHead.add(headFor(myId ?? 0, h));
        if (selfTie) { selfG.remove(selfTie); selfTie = null; }
        const tie = t >= 0 && tieFactory ? tieFactory(t) : null;
        if (tie) { selfTie = new THREE.Group(); selfTie.add(tie); selfTie.userData.face = tie; selfG.add(selfTie); }
    }
    function selfPlace(pos, yaw, pitch, back = 0) {
        selfG.position.copy(pos);
        if (back) { selfEuler.set(pitch, yaw, 0); selfG.position.add(new THREE.Vector3(0, 0, -1).applyEuler(selfEuler).multiplyScalar(-back)); }
        selfEuler.set(pitch, yaw, 0); selfHead.quaternion.setFromEuler(selfEuler);
        if (selfTie) { selfTie.position.copy(TIE_ANCHOR).applyQuaternion(selfHead.quaternion); selfTie.userData.face.rotation.y = yaw; }
    }
    const self = {
        group: selfG, sync: selfSync, place: selfPlace, markDirty() { selfDirty = true; },
        get photoVisible() { return selfPhotoVisible; },
        photoShow(on, pos, yaw, pitch, back = 0) {             // for a photo: your head drawn where it is (a little behind the lens in an ordinary photo, so it never gets in the way)
            selfPhotoVisible = on;
            if (on) { selfSync(); selfPlace(pos, yaw, pitch, back); selfG.updateMatrixWorld(true); }
            selfG.visible = on;
        },
    };
    function setTieFactory(f) { tieFactory = f; for (const a of avatars.values()) applyTie(a); }
    function removeAvatar(id) {
        const a = avatars.get(id);
        if (!a) return;
        scene.remove(a.group);
        a.group.traverse(o => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
        avatars.delete(id);
        updatePill();
    }
    function setPose(a, p, yaw, pitch) {
        a.target.pos.set(p[0], p[1], p[2]); a.target.yaw = yaw; a.target.pitch = pitch;
        if (a.fresh) { a.fresh = false; a.pos.copy(a.target.pos); a.yaw = yaw; a.pitch = pitch; }
    }
    function renameAvatar(a, name) {
        if (a.name === name) return;
        a.name = name;
        const old = a.tag, pos = old.position.clone();
        a.group.remove(old); old.material.map.dispose(); old.material.dispose();
        a.tag = makeTag(name, a.shape, a.id); a.tag.position.copy(pos); a.group.add(a.tag);
    }

    // Load the head models listed in MULTIPLAYER.heads. headTemplates[k] is the loaded model k, or null while it's loading / if it's missing.
    const headSpecs = (MULTIPLAYER.heads || []).map(h => ({ name: h.name ?? '', model: typeof h === 'string' ? h : h.model, scale: h.scale ?? 1, rotationY: h.rotationY ?? 0, offset: h.offset ?? [0, 0, 0] }));
    const headTemplates = headSpecs.map(() => null);
    // The same visitor id always maps to the same head, on every browser (a scrambled number, so neighbours don't get neighbouring heads).
    let headLoaded = null;
    const headNo = a => a.headIdx >= 0 && a.headIdx < headSpecs.length ? a.headIdx : headIndexFor(a.id);
    const headIndexFor = id => headSpecs.length ? mix(id) % headSpecs.length : -1;
    const mix = n => { n = Math.imul(n ^ (n >>> 16), 0x85ebca6b); n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35); return (n ^ (n >>> 16)) >>> 0; };   // scrambles a number (murmur3 finaliser)
    function headFor(id, idx = -1) {
        const t = headTemplates[idx >= 0 && idx < headSpecs.length ? idx : headIndexFor(id)];
        if (t) return t.clone(true);
        const cam = buildCamera();
        focusAid?.(cam);                       // heads get the photo-focus line like everything else
        return cam;
    }
        headSpecs.forEach(async (spec, k) => {
        try {
            const gltf = await loader.loadAsync(spec.model);
            const wrap = new THREE.Group();
            const m = gltf.scene;
            try { flatten?.(m); } catch { /* fine */ }       // (hot potato: the heads are plain colours too)
            m.scale.setScalar(spec.scale);
            m.rotation.y = THREE.MathUtils.degToRad(spec.rotationY);
            m.position.set(...spec.offset);
            m.traverse(o => { if (o.isMesh) o.castShadow = true; });
            wrap.add(m);
            focusAid?.(wrap);                      // heads get the photo-focus line like everything else
            headTemplates[k] = wrap;
            console.log(`multiplayer: head model loaded: ${spec.model}`);
            for (const a of avatars.values()) if (headNo(a) === k) { a.head.clear(); a.head.add(headFor(a.id, a.headIdx)); a.fadeMats = null; }
            headLoaded?.(k); selfDirty = true;   // swap anyone already here who uses it
        } catch (e) { console.warn(`multiplayer: head model could not be loaded: ${spec.model}`, e); }
    });

    /* ------------------------------------------------------------ shared objects */
    const state = items.map(() => 'idle');                    // 'idle' | 'mine' | 'remote'
    const targets = items.map(() => null);                    // where a remote-driven object is heading: { p: Vector3, q: Quaternion }
    const quietFor = items.map(() => 0);
    const _p = new THREE.Vector3(), _q = new THREE.Quaternion();

    function toKinematic(i) {
        const it = items[i];
        if (phys.grabbed === it) phys.release();
        if (state[i] !== 'remote') it.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
        state[i] = 'remote';
    }
    function toDynamic(i) {
        const it = items[i];
        if (it.body.bodyType() !== RAPIER.RigidBodyType.Dynamic) it.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        state[i] = 'idle'; targets[i] = null; quietFor[i] = 0;
    }
    function snapTo(i, tf) {                                  // tf = [px,py,pz,qx,qy,qz,qw]
        const it = items[i];
        it.body.setTranslation({ x: tf[0], y: tf[1], z: tf[2] }, true);
        it.body.setRotation({ x: tf[3], y: tf[4], z: tf[5], w: tf[6] }, true);
        it.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        it.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        it.synced = false;
    }
    function applyRest(i, tf) {
        if (!items[i]) return;
        if (phys.grabbed === items[i]) phys.release();
        toDynamic(i);
        snapTo(i, tf);
        items[i].body.sleep();
    }
    function follow(i, tf) {
        if (!items[i]) return;
        if (state[i] !== 'remote') toKinematic(i);
        if (tf) {
            if (!targets[i]) { snapTo(i, tf); targets[i] = { p: new THREE.Vector3(), q: new THREE.Quaternion() }; }
            targets[i].p.set(tf[0], tf[1], tf[2]);
            targets[i].q.set(tf[3], tf[4], tf[5], tf[6]);
        }
    }
    function transformOf(i) {
        const b = items[i].body, t = b.translation(), r = b.rotation();
        return [round(t.x), round(t.y), round(t.z), round(r.x, 10000), round(r.y, 10000), round(r.z, 10000), round(r.w, 10000)];
    }

    if (phys) {
        phys.hooks.onTouch = it => {                          // I grabbed or shoved something: it's mine now (even if someone else had it)
            const i = itemIndex.get(it);
            if (i == null || !connected) return;
            if (state[i] === 'remote') { toDynamic(i); }
            if (state[i] !== 'mine') { state[i] = 'mine'; quietFor[i] = 0; send({ t: 'claim', i, force: true }); }
        };
        // The Jenga tower is the last run of objects; "reset objects" and "reset Jenga" each put back only their own part
        const jFirst = items.findIndex(it => it.jenga), jLast = jFirst < 0 ? -1 : items.length - 1;
        const settle = (lo, hi) => { for (let i = lo; i <= hi; i++) { if (state[i] === 'remote') toDynamic(i); state[i] = 'idle'; targets[i] = null; } };
        phys.hooks.onReset = () => {
            if (jFirst < 0) { settle(0, items.length - 1); send({ t: 'reset' }); return; }
            settle(0, jFirst - 1); send({ t: 'reset', lo: 0, hi: jFirst - 1 });
        };
        phys.hooks.onItemReset = it => { const i = itemIndex.get(it); if (i == null) return; settle(i, i); if (connected) send({ t: 'reset', lo: i, hi: i }); };      // (one block fell off the edge: only that one goes home)
        phys.hooks.onResetJenga = () => { if (jFirst < 0) return; settle(jFirst, jLast); send({ t: 'reset', lo: jFirst, hi: jLast, jenga: true }); };
    }

    /* ------------------------------------------------------------ the connection */
    let fishHandler = null;
    let ws = null, connected = false, started = false, asleep = false, hiddenTimer = null, myId = null, retry = 1000, retryTimer = null, joinedAt = 0;
    const localIds = new Set();                       // couch play: people on this same screen; they are drawn from where this page says they are, not from the server's copy
    let lastPose = '', poseTimer = 0, objTimer = 0, heartbeat = 0;

    function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

    function updatePill() {
        if (!started) { pill.textContent = 'Not connected yet'; pill.className = 'off'; return; }
        if (connected) { pill.innerHTML = `<b>Online</b> · ${everyone().length} here`; pill.className = ''; }
        else pill.textContent = retry > 1000 ? 'Offline · retrying…' : 'Connecting…', pill.className = 'off';
    }

    /* two people in one room can't share a name: when the server says it's taken, ask for another and say hello again */
    let nameAsk = null;
    function askAnotherName(m) {
        pill.textContent = 'Pick another name'; pill.className = 'off';
        try { document.exitPointerLock?.(); } catch { /* fine */ }
        if (nameAsk) { nameAsk.note.textContent = m.bad ? 'That name is not allowed either. Try another:' : `"${m.name}" is taken too. Try another:`; nameAsk.input.select(); return; }
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);z-index:60;width:min(360px,90vw);padding:16px 20px;background:var(--cream,#FFE49F);color:#000;border:4px solid #000;border-radius:22px;text-align:center;font:17px var(--body,Georgia,serif)';
        const note = document.createElement('p'); note.style.margin = '0 0 10px'; note.textContent = m.bad ? 'That name is not allowed here. Pick another name:' : `Somebody here is already called "${m.name}". Pick another name:`;
        const input = document.createElement('input'); input.type = 'text'; input.maxLength = 20; input.autocomplete = 'off'; input.value = '';
        input.style.cssText = 'width:80%;padding:7px 12px;font:400 16px var(--body,Georgia,serif);text-align:center;background:#fff;color:#000;border:2px solid #000;border-radius:999px';
        const go = document.createElement('button'); go.type = 'button'; go.textContent = 'Join';
        go.style.cssText = 'display:block;margin:12px auto 0;padding:6px 22px;font:400 18px var(--display,Georgia,serif);background:var(--blue,#95D4F0);color:#000;border:3px solid #000;border-radius:999px;cursor:pointer';
        const submit = () => {
            const v = input.value.replace(/\s+/g, ' ').trim().slice(0, 20);
            if (!v) { input.focus(); return; }
            if (nameInput) nameInput.value = v;
            saveName(); send({ t: 'hello', name: v });
        };
        go.addEventListener('click', submit);
        input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') submit(); });
        box.append(note, input, go); document.body.append(box);
        nameAsk = { box, note, input };
        setTimeout(() => input.focus(), 50);
    }

    function connect() {
        clearTimeout(retryTimer);
        try { ws = new WebSocket(wsUrl); } catch { scheduleRetry(); return; }
        updatePill();
        ws.addEventListener('open', () => { retry = 1000; send({ t: 'hello', name: myName() }); });
        ws.addEventListener('message', e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); });
        ws.addEventListener('close', () => {
            const wasConnected = connected;
            connected = false;
            for (const id of [...avatars.keys()]) removeAvatar(id);
            for (let i = 0; i < items.length; i++) if (state[i] === 'remote') toDynamic(i);   // objects stay where they are
            if (started && !asleep) scheduleRetry();
            if (wasConnected) console.log('multiplayer: disconnected');
            updatePill();
        });
        ws.addEventListener('error', () => { /* 'close' follows */ });
    }
    function scheduleRetry() {
        retryTimer = setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30000);
        updatePill();
    }

    function onMessage(m) {
        switch (m.t) {
            case 'welcome': {
                connected = true; myId = m.id; joinedAt = performance.now();
                if (m.sky) { lastSky = m.sky; skyHandler?.(m.sky); }
                lastRats = m.rats ?? null; ratsHandler?.(lastRats);
                if (nameAsk) { nameAsk.box.remove(); nameAsk = null; }
                lastWall = m.wall || []; wallHandler?.set(lastWall);
                for (const p of m.players) addAvatar(p.id, p.name, p.pose, p.tie ?? -1, p.head ?? -1, p.prof, p.conga);
                sendProfile(); spudHandler?.(m.spud ? { t: 'spud', op: 'sync', id: m.spud.id } : { t: 'spud', op: 'end' }); hauntHandler?.(m.haunt ?? 0); paradeHandler?.(m.parade ?? null);
                if (myTie >= 0) send({ t: 'tie', i: myTie });
                if (myHead >= 0) send({ t: 'head', i: myHead });
                for (const r of m.rests) applyRest(r[0], r.slice(1));
                for (const o of m.owned) if (o.id !== myId) follow(o.i, o.tf);
                updatePill();
                console.log(`multiplayer: joined ${world} as "${m.name}" with ${m.players.length} other${m.players.length === 1 ? '' : 's'}`);
                break;
            }
            case 'wall': wallHandler?.add(m.add, m.drop || []); break;
            case 'wallno': wallHandler?.no(m.why); break;
            case 'toss': tossHandler?.remote(m); break;
            case 'hit': tossHandler?.hit(m); break;
            case 'flash': flashAvatar(m.id); break;
            case 'react': showReaction(m.id, m.k); break;
            case 'fish': fishHandler?.(m); break;
            case 'pvp': pvpHandler?.(m); break;
            case 'potato': potatoHandler?.(m); lastPotato = m.op === 'state' ? m : lastPotato; break;
            case 'taken': askAnotherName(m); break;
            case 'full': pill.textContent = 'This room is full'; pill.className = 'off'; started = false; break;
            case 'join': addAvatar(m.id, m.name); sfx.play('player_join'); break;
            case 'leave': removeAvatar(m.id); sfx.play('player_leave'); break;
            case 'name': { const a = avatars.get(m.id); if (a) renameAvatar(a, m.name); break; }
            case 'sky': lastSky = m; skyHandler?.(m); break;
            case 'rats': lastRats = m.id ? m : null; ratsHandler?.(lastRats); break;
            case 'prof': { const a = avatars.get(m.id); if (a) { a.stk = Array.isArray(m.stk) ? m.stk : []; if ((m.tag ?? 0) !== a.shape) { a.shape = m.tag ?? 0; const old = a.tag, pos = old.position.clone(); a.group.remove(old); old.material.map.dispose(); old.material.dispose(); a.tag = makeTag(a.name, a.shape, a.id); a.tag.position.copy(pos); a.tag.visible = fadeOn; a.group.add(a.tag); } profHandler?.(); } break; }
            case 'conga': { if (m.id === myId) { myConga = m.to ?? null; } else { const a = avatars.get(m.id); if (a) a.conga = m.to ?? null; } congaHandler?.(m); break; }
            case 'spud': spudHandler?.(m); break;
            case 'haunt': hauntHandler?.(m.ms ?? 0); break;
            case 'parade': paradeHandler?.(m.id ?? null); break;
            case 'opok': case 'opno': case 'opforce': case 'opsay': case 'optally': opHandler?.(m); break;
            case 'head': { const a = avatars.get(m.id); if (a) { a.headIdx = Number.isInteger(m.i) ? m.i : -1; a.head.clear(); a.head.add(headFor(a.id, a.headIdx)); a.fadeMats = null; } break; }
            case 'tie': { const a = avatars.get(m.id); if (a) { a.tie = Number.isInteger(m.i) ? m.i : -1; applyTie(a); } break; }
            case 'pose': { if (localIds.has(m.id)) break; const a = avatars.get(m.id); if (a) { setPose(a, m.p, m.y, m.pt); a.guard = !!m.g; } break; }
            case 'own': {                                          // someone else is driving this object
                if (m.id === myId) break;
                follow(m.i, m.tf);
                break;
            }
            case 'objs': for (const e of m.list) follow(e[0], e.slice(1)); break;
            case 'rest': for (const e of m.list) applyRest(e[0], e.slice(1)); break;
            case 'reset': if (!m.jenga && Number.isInteger(m.lo) && m.lo === m.hi) { phys?.resetItem(m.lo); toDynamic(m.lo); break; }
                if (m.jenga) phys?.resetJenga(true); else phys?.resetChairs(true); for (let i = 0; i < items.length; i++) { toDynamic(i); } break;
        }
    }

    /* ------------------------------------------------------------ each frame */
    const angleLerp = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');   // yaw first, then pitch about the head's own side axis (the default order twisted the head when looking up/down)

    /* someone took a photo: a quick white pop of light at their head */
    const flashes = [];
    /* hand-drawn "alert" marks in the same orange marker as the arrows: every mark is drawn twice, a hair apart, and the
       whole doodle is redrawn with a fresh wobble about eight times a second */
    const FLASH_STROKES = [                                             // short lines and "<"s in 0..1 sprite space
        [[0.53, 0.07], [0.50, 0.19]], [[0.27, 0.17], [0.31, 0.29]], [[0.88, 0.22], [0.74, 0.33], [0.87, 0.40]], [[0.22, 0.43], [0.08, 0.53], [0.21, 0.61]],
        [[0.82, 0.60], [0.93, 0.61]], [[0.16, 0.85], [0.22, 0.76]], [[0.84, 0.72], [0.70, 0.82], [0.83, 0.90]], [[0.60, 0.92], [0.63, 0.98]],
    ];
    const fhash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };
    const FLASH_W = 1.0;                                                // the doodle is about this many metres across
    const FLASH_SEGS = FLASH_STROKES.reduce((n, s) => n + s.length - 1, 0) * 2;      // (two passes)
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false });
    const _fp = new THREE.Vector3();
    /* real geometry (flat ribbons that always face the camera), rewritten in place for each wobble */
    function drawFlash(mesh, seed) {
        const pos = mesh.geometry.attributes.position;
        let k = 0, v = 0;
        for (let pass = 0; pass < 2; pass++) {
            const half = pass ? 0.011 : 0.017, j = 0.022 * (pass ? 2 : 1);
            for (const pts of FLASH_STROKES) {
                const P = pts.map(([x, y]) => [(x - 0.5 + fhash(seed + k++ * 1.7) * j) * FLASH_W, (0.5 - y + fhash(seed + k++ * 2.3) * j) * FLASH_W]);
                for (let i = 0; i < P.length - 1; i++) {
                    const [x0, y0] = P[i], [x1, y1] = P[i + 1], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l * half, ny = dx / l * half;
                    const ex = dx / l * half, ey = dy / l * half;               // stretch each end a touch so the ends look rounded off
                    pos.setXYZ(v++, x0 - ex + nx, y0 - ey + ny, 0); pos.setXYZ(v++, x0 - ex - nx, y0 - ey - ny, 0);
                    pos.setXYZ(v++, x1 + ex - nx, y1 + ey - ny, 0); pos.setXYZ(v++, x1 + ex + nx, y1 + ey + ny, 0);
                }
            }
        }
        pos.needsUpdate = true;
    }
    function flashAvatar(id, headOverride = null, size = 1, color = null) {
        const a = headOverride ? { head: headOverride } : avatars.get(id);
        if (!a) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLASH_SEGS * 4 * 3), 3));
        const ix = []; for (let i = 0; i < FLASH_SEGS; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
        geo.setIndex(ix);
        const mesh = new THREE.Mesh(geo, flashMat.clone());
        if (color != null) mesh.material.color.set(color);
        mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 996;
        const seed = Math.random() * 100;
        drawFlash(mesh, seed);
        a.head.getWorldPosition(_fp); mesh.position.copy(_fp).add(new THREE.Vector3(0, 0.05, 0)); mesh.quaternion.copy(camera.quaternion);
        scene.add(mesh);
        flashes.push({ mesh, seed, tick: 0, head: a.head, age: 0, size });
    }
    function flashAt(p, size = 1, color = null) {                                      // the same doodle around any point (a scored basket)
        const at = p.clone(), fake = { getWorldPosition(v) { return v.copy(at).setY(at.y - 0.05); } };
        flashAvatar(null, fake, size, color);
    }
    function updateFlashes(dt) {
        for (let i = flashes.length - 1; i >= 0; i--) {
            const f = flashes[i]; f.age += dt;
            const t = f.age / 0.6, tick = Math.floor(f.age * 8);
            if (tick !== f.tick) { f.tick = tick; drawFlash(f.mesh, f.seed + tick * 5.31); }
            f.head.getWorldPosition(_fp); _fp.y += 0.05;
            f.mesh.position.copy(_fp); f.mesh.quaternion.copy(camera.quaternion);
            f.mesh.scale.setScalar((1.0 + Math.sin(Math.min(1, t * 2.5) * Math.PI) * 0.12) * f.size);
            f.mesh.material.opacity = Math.max(0, Math.min(1, (1 - t) * 2.2));
            if (t >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); flashes.splice(i, 1); }
        }
    }

    /* reactions: a hand-drawn face pops up over your head for a couple of seconds (0 happy, 1 angry, 2 laughing) */
    const faceTex = [], faceUrls = [];
    function faceCanvas(k) {
        const S = 192, cv = document.createElement('canvas'); cv.width = cv.height = S;
        const g = cv.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round';
        const ink = k === 1 ? '#ff4a2a' : '#ff6031';                                                  // the same orange marker as the arrows
        let sd = k * 17.3 + 1;
        const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - 0.5; };            // a small seeded wobble
        const curve = (x0, y0, cx, cy, x1, y1, n = 20) => { const q = []; for (let i = 0; i <= n; i++) { const t = i / n; q.push([(1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * cx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * cy + t * t * y1]); } return q; };
        // a brush stroke: one filled ribbon that swells and tapers (thick where the brush lands, a thin flick where it leaves), wandering a little as it goes
        // shape: 'flick' = thick start tapering to a point, 'lens' = pointed at both ends, 'even' = a blunt line
        const brush = (pts, w, shape = 'lens') => {
            const P = []; for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], s = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 4)); for (let j = 0; j < s; j++) P.push([x0 + (x1 - x0) * j / s, y0 + (y1 - y0) * j / s]); }
            P.push(pts[pts.length - 1]);
            let dx = rnd() * 1.4, dy = rnd() * 1.4; for (const p of P) { dx += rnd() * 0.9; dy += rnd() * 0.9; p[0] += dx; p[1] += dy; }
            const n = P.length, L = [], R = [];
            for (let i = 0; i < n; i++) {
                const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1, t = i / (n - 1);
                const prof = shape === 'flick' ? 0.2 + 0.8 * Math.pow(1 - t, 0.6) : shape === 'lens' ? 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.5) : (t < 0.1 ? 0.45 + t * 5.5 : t > 0.9 ? 0.45 + (1 - t) * 5.5 : 1);
                const hw = Math.max(0.5, w * 0.5 * prof * (1 + rnd() * 0.12));
                L.push([P[i][0] - ty / tl * hw, P[i][1] + tx / tl * hw]); R.push([P[i][0] + ty / tl * hw, P[i][1] - tx / tl * hw]);
            }
            g.beginPath(); L.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); for (let i = n - 1; i >= 0; i--) g.lineTo(R[i][0], R[i][1]); g.closePath(); g.fill();
            g.beginPath(); g.arc(P[0][0], P[0][1], Math.max(0.5, w * 0.25), 0, 7); g.fill();
        };
        const dash = (x, y, h, bend) => curve(x, y, x + bend, y + h / 2, x - 1, y + h, 10);               // a short slightly curved dash
        g.fillStyle = ink;
        if (k === 0) {                                                                                  // happy: a dash eye, a little arch eye, a wide smile that flicks up at one end
            brush(dash(60, 62, 24, -4), 13, 'lens');
            brush(curve(112, 84, 124, 54, 142, 72, 12), 12, 'lens');
            brush(curve(46, 106, 92, 156, 144, 98, 26), 19, 'flick');
        } else if (k === 1) {                                                                           // angry: a small monobrow, dash eyes, a big downturned frown that tails off
            brush([[72, 64], [84, 72], [96, 80], [108, 72], [120, 64]], 14, 'lens');
            brush(dash(68, 90, 24, -5), 12, 'lens'); brush(dash(124, 90, 24, 5), 12, 'lens');
            brush(curve(42, 166, 96, 82, 150, 160, 26), 19, 'flick');
        } else {                                                                                        // laughing: > and < eyes (tilted, one bigger), and a big open mouth, filled in solid
            const chev = (cx, cy, s, dir, tilt) => { const c = Math.cos(tilt), sn = Math.sin(tilt); return [[-dir * s, -s], [dir * s * 0.9, 0], [-dir * s, s]].map(([x, y]) => [cx + x * c - y * sn, cy + x * sn + y * c]); };
            brush(chev(66, 78, 13, 1, -0.28), 12, 'even'); brush(chev(126, 74, 17, -1, 0.22), 14, 'even');
            const mouth = [...curve(46, 108, 96, 120, 148, 100, 14), ...curve(148, 100, 140, 160, 94, 160, 12).slice(1), ...curve(94, 160, 52, 158, 46, 108, 12).slice(1)];
            g.beginPath(); mouth.forEach(([x, y], i) => i ? g.lineTo(x + rnd() * 1.2, y + rnd() * 1.2) : g.moveTo(x, y)); g.closePath(); g.fill();
            g.save(); g.globalCompositeOperation = 'destination-out'; brush(curve(72, 144, 98, 122, 124, 142, 16), 13, 'lens'); g.restore();      // the tongue: a brush stroke taken out of the mouth
        }
        return cv;
    }
    function showReaction(id, k) {
        if (!(k >= 0 && k <= 2)) return;
        const a = avatars.get(id); if (!a) return;
        sfx.play('reaction', { at: a.pos });
        if (!faceTex[k]) { const t = new THREE.CanvasTexture(faceCanvas(k)); t.colorSpace = THREE.SRGBColorSpace; faceTex[k] = t; }
        if (a.react) { a.group.remove(a.react.sprite); a.react.sprite.material.dispose(); }
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: faceTex[k], transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
        sprite.renderOrder = 998; sprite.raycast = () => {};
        a.group.add(sprite); a.react = { sprite, k, age: 0 };
    }
    function updateReactions(dt) {
        for (const a of avatars.values()) {
            const r = a.react; if (!r) continue;
            r.age += dt;
            const T = 2.4, t = r.age, pop = t < 0.25 ? 1.2 * Math.sin(t / 0.25 * Math.PI / 2) : 1.2 - 0.2 * Math.min(1, (t - 0.25) / 0.2);
            const shake = r.k === 2 ? Math.sin(t * 38) * 0.04 : r.k === 1 ? Math.sin(t * 52) * 0.025 : 0, bob = r.k === 0 ? Math.sin(t * 6) * 0.04 : r.k === 2 ? Math.abs(Math.sin(t * 9)) * 0.06 : 0;
            r.sprite.position.set(shake, MULTIPLAYER.tag.height + 0.75 + bob + Math.min(0.1, t * 0.2), 0);
            r.sprite.scale.setScalar(0.62 * pop);
            r.sprite.material.opacity = Math.max(0, Math.min(1, (T - t) / 0.4));
            if (t >= T) { a.group.remove(r.sprite); r.sprite.material.dispose(); a.react = null; }
        }
    }
    function react(k) {                                                                   // your own face: a quick one in the corner of your screen, and everyone else sees it over your head
        if (!(k >= 0 && k <= 2)) return;
        sfx.play('reaction');
        send({ t: 'react', k });
        let img = document.getElementById('myReaction');
        if (!img) { img = document.createElement('img'); img.id = 'myReaction'; img.style.cssText = 'position:fixed;right:22px;bottom:90px;width:84px;height:84px;pointer-events:none;z-index:40;transition:opacity .35s,transform .2s;opacity:0'; document.body.appendChild(img); }
        const cv = faceCanvas(k); img.src = cv.toDataURL();
        img.style.opacity = '1'; img.style.transform = 'scale(1.15)'; setTimeout(() => { img.style.transform = 'scale(1)'; }, 200);
        clearTimeout(img._t); img._t = setTimeout(() => { img.style.opacity = '0'; }, 1800);
    }

    let skyHandler = null, lastSky = null, ratsHandler = null, lastRats = null;                      // what the operator set for the weather and time (everyone follows it)
    let opHandler = null, hidden = false;                       // operator mode: what the server tells me, and whether I am invisible to others
    let guard = false;                                        // holding the umbrella out in front of me (the arena)
    /* A head that comes close to your own (people crowded onto a chair, or somebody standing in your face) turns see-through so it
       never blocks your view; the closer, the clearer. Each head gets its own copies of the materials the first time it needs them. */
    let fadeOn = true;
    const FADE = { from: 1.35, to: 0.4, min: 0.1 };           // metres: starts fading at "from", most see-through at "to"
    function fadeMaterials(a) {
        if (a.fadeMats) return a.fadeMats;
        const list = [];
        const swap = root => root?.traverse(o => { if (!o.isMesh || !o.material) return; const one = m => { const c = m.clone(); c.userData = { ...c.userData, wasTransparent: !!m.transparent, baseOp: m.opacity }; list.push(c); return c; }; o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material); });
        swap(a.head); swap(a.tieNode);
        return (a.fadeMats = list);
    }
    function fadeNear(a, dt) {
        let want = 1;
        if (fadeOn && a.group.visible) { const d = camera.position.distanceTo(a.pos); want = d >= FADE.from ? 1 : d <= FADE.to ? FADE.min : FADE.min + (1 - FADE.min) * ((d - FADE.to) / (FADE.from - FADE.to)); }
        a.fade = (a.fade ?? 1) + (want - (a.fade ?? 1)) * (1 - Math.exp(-10 * dt));
        if (a.fade > 0.995 && !a.fadeMats) return;                      // (nothing near: nothing to do, and no copies made)
        const mats = fadeMaterials(a), opaque = a.fade > 0.995;
        for (const mt of mats) { mt.transparent = !opaque || mt.userData.wasTransparent; mt.opacity = a.fade * (mt.userData.baseOp ?? 1); mt.depthWrite = opaque || a.fade > 0.6; }
    }
    function update(dt) {
        updateFlashes(dt); updateReactions(dt);
        // other players glide to where they last said they were
        const k = 1 - Math.exp(-14 * dt);
        for (const a of avatars.values()) {
            a.pos.lerp(a.target.pos, k);
            a.yaw = angleLerp(a.yaw, a.target.yaw, k);
            a.pitch = a.pitch + (a.target.pitch - a.pitch) * k;
            a.group.position.copy(a.pos);
            euler.set(a.pitch, a.yaw, 0);
            a.head.quaternion.setFromEuler(euler);
            if (a.tieNode) updateTie(a, dt);
            fadeNear(a, dt);
        }
        if (!phys) return;

        // objects someone else is driving: ease toward their latest position
        const ko = 1 - Math.exp(-20 * dt);
        for (let i = 0; i < items.length; i++) {
            if (state[i] !== 'remote' || !targets[i]) continue;
            const b = items[i].body, t = b.translation(), r = b.rotation();
            _p.set(t.x, t.y, t.z).lerp(targets[i].p, ko);
            _q.set(r.x, r.y, r.z, r.w).slerp(targets[i].q, ko);
            b.setNextKinematicTranslation({ x: _p.x, y: _p.y, z: _p.z });
            b.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
            items[i].synced = false;
        }
        if (!connected) return;

        // my position
        poseTimer += dt; heartbeat += dt;
        if (poseTimer >= 1 / MULTIPLAYER.sendHz) {
            poseTimer = 0;
            const ps = poseSource?.() ?? { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: player.yaw, pitch: player.pitch };     // (hot potato: the camera is far above, so the game says where the player's head is)
            const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));          // (one turn at most: a stick can spin you round and round, and the server refused very large angles, freezing you on everyone else's screen)
            ps.yaw = wrapA(ps.yaw || 0); ps.pitch = Math.max(-3.2, Math.min(3.2, ps.pitch || 0));
            const msg = [round(ps.x), round(ps.y), round(ps.z), round(ps.yaw, 100), round(ps.pitch, 100), guard ? 1 : 0].join(',');
            if (msg !== lastPose || heartbeat > 1) {
                lastPose = msg; heartbeat = 0;
                send({ t: 'pose', p: [round(ps.x), hidden ? -9000 : round(ps.y), round(ps.z)], y: round(ps.yaw, 100), pt: round(ps.pitch, 100), ...(guard ? { g: 1 } : {}) });
            }
        }

        // objects I'm driving: claim anything I've set moving, stream it, and let go once it has settled
        objTimer += dt;
        if (objTimer < 1 / MULTIPLAYER.sendHz) return;
        const step = objTimer; objTimer = 0;
        const settled = performance.now() - joinedAt > SETTLE_TIME * 1000;
        const moving = [], resting = [];
        for (let i = 0; i < items.length; i++) {
            if (state[i] === 'remote') continue;
            const it = items[i], b = it.body;
            const asleep = b.isSleeping();
            let speed = 0;
            if (!asleep) { const l = b.linvel(), a = b.angvel(); speed = Math.max(Math.hypot(l.x, l.y, l.z), Math.hypot(a.x, a.y, a.z) * 0.3); }
            const held = phys.grabbed === it;
            if (state[i] === 'idle') {
                if (settled && !asleep && speed > OBJ_ACTIVE_SPEED) { state[i] = 'mine'; quietFor[i] = 0; send({ t: 'claim', i }); }
                else continue;
            }
            // state is 'mine'
            if (!held && (asleep || speed < OBJ_QUIET_SPEED)) quietFor[i] += step; else quietFor[i] = 0;
            const tf = transformOf(i);
            if (quietFor[i] >= OBJ_QUIET_TIME) { resting.push([i, ...tf]); state[i] = 'idle'; quietFor[i] = 0; }
            else moving.push([i, ...tf]);
        }
        if (moving.length) send({ t: 'objs', list: moving.slice(0, 64) });
        if (resting.length) send({ t: 'rest', list: resting.slice(0, 64) });
    }

    // Leaving the page (the door, back button, closing the tab): say goodbye at once so nobody is left looking at a ghost.
    // A tab left open in the background for a couple of minutes lets go of the room (so a forgotten tab can't leave a ghost of you standing around); it rejoins when you come back to it.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(hiddenTimer);
            hiddenTimer = setTimeout(() => { if (!started) return; asleep = true; clearTimeout(retryTimer); try { ws?.close(1000, 'asleep'); } catch { /* already closed */ } }, 120000);
        } else {
            clearTimeout(hiddenTimer);
            if (asleep) { asleep = false; retry = 1000; if (started) connect(); }
        }
    });
    // If the browser keeps the page frozen in its back/forward cache, reconnect when it wakes up.
    addEventListener('pagehide', () => { clearTimeout(retryTimer); try { ws?.close(1000, 'bye'); } catch { /* already closed */ } });
    addEventListener('pageshow', e => { if (e.persisted && started && (!ws || ws.readyState > 1)) { retry = 1000; connect(); } });

    function start() {                                       // called when the visitor presses Enter
        saveName();
        if (started) { if (connected) send({ t: 'name', name: myName() }); return; }
        started = true;
        connect();
        setTimeout(pollCensus, 1200); setInterval(pollCensus, 6000);          // (how many are online in the other rooms too)
    }
    nameInput?.addEventListener('change', () => { saveName(); if (connected) send({ t: 'name', name: myName() }); });

    function setTagsVisible(on) { fadeOn = on; for (const a of avatars.values()) { a.tag.visible = on; if (a.react) a.react.sprite.visible = on; } }
    /* what hangs over other people's heads right now (name tags and reaction faces), as pictures with a place in the world: a photo can paint them on afterwards */
    function labelSnapshot(selfAt = null) {                 // (selfAt: where your own head is, for a selfie: your name tag goes in the picture too)
        const out = [], v = new THREE.Vector3();
        const grab = sprite => {
            const img = sprite?.material?.map?.image; if (!img || !img.width) return;
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
            sprite.getWorldPosition(v);
            out.push({ img: c, p: v.clone(), w: sprite.scale.x, h: sprite.scale.y });
        };
        for (const a of avatars.values()) { if (!a.group.visible) continue; grab(a.tag); if (a.react) grab(a.react.sprite); }
        if (selfAt && !hidden) {
            const tg = makeTag(myName() || `Guest ${myId ?? ''}`.trim(), myShape), img = tg.material.map.image;
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
            out.push({ img: c, p: new THREE.Vector3(selfAt.x, selfAt.y + MULTIPLAYER.tag.height + 0.12, selfAt.z), w: tg.scale.x, h: tg.scale.y });
            tg.material.map.dispose(); tg.material.dispose();
        }
        return out;
    }

    return {
        start, update, setTagsVisible, labelSnapshot, self, setMyTie, setTieFactory, setMyHead,
        get headCount() { return headSpecs.length; }, headName: i => headSpecs[i]?.name || `Camera ${i + 1}`,
        headByIndex: i => headFor(0, i), get myHeadIndex() { return myHeadIndex(); }, onHeadLoaded: f => { headLoaded = f; },
        tieModel: i => (tieFactory && i >= 0 ? tieFactory(i) : null),
        get myTie() { return myTie; },
        get avatarTies() { return [...avatars.values()].map(a => ({ id: a.id, tie: a.tie, hasNode: !!a.tieNode, rot: a.tieNode ? [a.tieNode.rotation.x, a.tieNode.rotation.z] : null, top: a.tieNode ? a.tieNode.getWorldPosition(new THREE.Vector3()).toArray() : null, head: a.group.position.toArray() })); },
        get connected() { return connected; },
        tagPreview(i) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; drawTag(cv.getContext('2d'), myName() || 'Your name', i, 512, 128); return cv.toDataURL(); },
        get tagShape() { return myShape; }, tagShapeName: i => TAG_SHAPES[i], tagShapeCount: TAG_SHAPES.length,
        setMyTagShape(i) { myShape = ((i % TAG_SHAPES.length) + TAG_SHAPES.length) % TAG_SHAPES.length; try { localStorage.setItem('eb_tagshape', String(myShape)); } catch { /* fine */ } if (connected) send({ t: 'prof', tag: myShape, stk: myStickers }); return myShape; },
        get stickers() { return myStickers.slice(); },
        addSticker(id) { if (myStickers.includes(id)) return false; myStickers = [...myStickers, id]; try { localStorage.setItem('eb_stickers', JSON.stringify(myStickers)); } catch { /* fine */ } if (connected) send({ t: 'prof', tag: myShape, stk: myStickers }); profHandler?.(); return true; },
        roomStickers() { const all = new Set(myStickers); for (const a of avatars.values()) for (const x of a.stk ?? []) all.add(x); return [...all]; },
        setProfHandler(h) { profHandler = h; },
        setCongaHandler(h) { congaHandler = h; }, sendConga(to) { send({ t: 'conga', to }); }, get myConga() { return myConga; },
        congaLeaderOf(id) { return avatars.get(id)?.conga ?? null; },
        setSpudHandler(h) { spudHandler = h; }, sendSpud(op, to) { send({ t: 'spud', op, ...(Number.isInteger(to) ? { to } : {}) }); },
        setHauntHandler(h) { hauntHandler = h; }, opHaunt(on) { send({ t: 'ophaunt', on }); },
        setParadeHandler(h) { paradeHandler = h; }, opParade(on) { send({ t: 'opparade', on }); },
        get wsBase() { return base; }, get roomCode() { return code; }, get worldName() { return world; },
        markLocal(id) { localIds.add(id); }, driveAvatar(id, p, yaw) { const a = avatars.get(id); if (a) setPose(a, p, yaw, 0); },
        get players() { return [...avatars.values()].map(a => ({ id: a.id, name: a.name, pos: a.pos.clone() })); },
        get states() { return state.slice(); },
        get myId() { return myId; },
        sendReset() { send({ t: 'reset' }); },
        // the photo wall
        photoUrl, get name() { return myName() || 'Guest'; },
        setWallHandler(h) { wallHandler = h; if (h && lastWall) h.set(lastWall); },
        sendPhoto(dataUrl) { if (!connected) return false; send({ t: 'photo', data: dataUrl }); return true; },
        // tossables: everyone sees what you throw; the one who gets hit says so
        setTossHandler(h) { tossHandler = h; },
        tieOf(id) { return avatars.get(id)?.tie ?? -1; },          // which tie somebody is wearing (-1: none)
        sendToss(k, p, v) { send({ t: 'toss', k, p: p.map(x => round(x)), v: v.map(x => round(x)) }); },
        sendFlash() { send({ t: 'flash' }); },
        setFishHandler(h) { fishHandler = h; },
        sendFish(o) { send(o); },
        react,
        faceUrl(k) { faceUrls[k] ??= faceCanvas(k).toDataURL(); return faceUrls[k]; },
        flashAt,
        sendHit(k, p, by) { send({ t: 'hit', k, p: p.map(x => round(x)), ...(Number.isInteger(by) ? { by } : {}) }); },
        headModel(id) { const g = new THREE.Group(); g.add(headFor(id)); g.scale.setScalar(HEAD_SCALE); return g; },          // a copy of somebody's head (the arena drops it where they fall)
        avatarGroup(id) { return avatars.get(id)?.group ?? null; },
        sendPick(iid) { send({ t: 'pvppick', iid }); }, sendRaidHit(rid, n) { send({ t: 'pvpraid', rid, n }); }, sendEat(hid) { send({ t: 'pvpeat', hid }); },
        pvpMode, potatoMode, headScale: HEAD_SCALE, setHearts, sendFall() { send({ t: 'pvpfall' }); },
        setPotatoHandler(h) { potatoHandler = h; if (h && lastPotato) h(lastPotato); }, sendPotatoFall() { send({ t: 'potatofall' }); },
        setPoseSource(f) { poseSource = f; },
        setGhost(id, on) { const a = avatars.get(id); if (!a) return; a.ghost = !!on; a.group.visible = !on && !(a.hp?.dead); },          // (hot potato: somebody who has exploded is gone until the next game)
        avatarList() { return [...avatars.values()].map(a => ({ id: a.id, name: a.name, group: a.group, head: a.head })); },
        headsNear(x, y, z, r) { return [...avatars.values()].filter(a => a.group.visible && Math.hypot(a.pos.x - x, a.pos.z - z) < r && Math.abs(a.pos.y - y) < 1.2).map(a => ({ id: a.id, x: a.pos.x, y: a.pos.y, z: a.pos.z })); }, others() { return [...avatars.values()].filter(a => !a.hp?.dead).map(a => ({ id: a.id, x: a.pos.x, y: a.pos.y, z: a.pos.z })); }, setPvpHandler(h) { pvpHandler = h; },
        nameOf(id) { return id === myId ? myName() || 'You' : (avatars.get(id)?.name ?? `Guest ${id}`); },
        setGuard(on) { guard = !!on; },
        setOpHandler(f) { opHandler = f; }, setHidden(on) { hidden = !!on; lastPose = ''; },
        opAuth(key) { send({ t: 'opauth', key }); }, opMove(id, o) { send({ t: 'opmove', id, ...o }); }, opSay(text) { send({ t: 'opsay', text }); }, opTally() { send({ t: 'optally' }); }, opAll(o) { send({ t: 'opall', ...o }); }, opSky(o) { send({ t: 'opsky', ...o }); }, opRats(o) { send({ t: 'oprats', ...o }); }, setRatsHandler(f) { ratsHandler = f; if (lastRats) f(lastRats); }, get myId() { return myId; }, posOf(id) { const a = avatars.get(id); return a ? { x: a.pos.x, y: a.pos.y, z: a.pos.z } : null; }, setSkyHandler(f) { skyHandler = f; if (lastSky) f(lastSky); },
        avatarAim(id) { const a = avatars.get(id); return a ? { yaw: a.yaw, pitch: a.pitch, g: !!a.guard } : null; },
        avatarPos(id) { return avatars.get(id)?.pos ?? null; },
    };
}
