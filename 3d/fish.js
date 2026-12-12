/* The fish game. A sketched bullseye on the tower: shoot it with an arrow and doodle fish start flying through the sky for two minutes.
   Shoot fish for points (short 1, long 2, catfish 3, angler 5). When the time is up, the room is told who won.
   With the multiplayer server, the server runs the round (so everybody shares it); offline, the same round runs just for you.
   Every fish's path is worked out from one shared seed, so everyone sees the same fish in the same place. */

const DUR = 120;                         // seconds a round lasts
const GAP = 1.45;                        // seconds between one fish appearing and the next
const MAX_FISH = Math.ceil(DUR / GAP) + 2;
const VALUE = { short: 1, long: 2, catfish: 3, angler: 5 };
const COLOR = { short: 0xff6031, long: 0x4aa8e6, catfish: 0x7bd88f, angler: 0xa78bfa };       // the same marker colours as the balls and arrows
const SIZE = { short: 3.4, long: 6.2, catfish: 4.8, angler: 4.6 };                            // metres nose to tail
const CENTER = { x: -48, z: 0 };         // the fish circle round the middle of the museum

const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* what fish number i is: its kind, when it appears, and the loop it flies */
function spec(seed, i, floorY) {
    const r = mulberry((seed ^ Math.imul(i + 1, 2654435761)) >>> 0);
    const k = r(), type = k < 0.34 ? 'short' : k < 0.58 ? 'long' : k < 0.8 ? 'catfish' : 'angler';
    return {
        i, type, size: SIZE[type] * (0.85 + r() * 0.3), spawn: i * GAP + r() * 0.6, life: 12 + r() * 5,
        radius: 30 + r() * 38, y: floorY + 13 + r() * 36, w: (0.1 + r() * 0.07) * (r() < 0.5 ? -1 : 1), th0: r() * Math.PI * 2, ph: r() * 6.28,
    };
}
function place(s, t, out) {              // where it is, t seconds into the round
    const u = t - s.spawn, th = s.th0 + s.w * u;
    return out.set(CENTER.x + Math.cos(th) * s.radius, s.y + Math.sin(u * 0.8 + s.ph) * 2.5, CENTER.z + Math.sin(th) * s.radius);
}

/* ---------- the doodles: outlines in "fish lengths", facing +x, drawn as marker lines ---------- */
const ell = (cx, cy, rx, ry, n = 14, a0 = 0, a1 = Math.PI * 2) => { const p = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; p.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); } return p; };
const SHAPES = {
    short: () => [ell(0, 0, 0.5, 0.33), [[-0.5, 0], [-0.8, 0.27], [-0.72, 0], [-0.8, -0.27], [-0.5, 0]], [[-0.05, 0.3], [0.08, 0.52], [0.2, 0.3]], ell(0.28, 0.08, 0.05, 0.05, 6), [[0.5, -0.06], [0.38, -0.1]]],
    long: () => [ell(0, 0, 0.9, 0.17, 18), [[-0.9, 0], [-1.25, 0.22], [-1.15, 0], [-1.25, -0.22], [-0.9, 0]], [[-0.3, 0.16], [-0.2, 0.34], [-0.05, 0.17], [0.1, 0.33], [0.25, 0.16]], ell(0.68, 0.05, 0.04, 0.04, 6), [[0.9, -0.02], [0.75, -0.06]], [[0.45, 0.15], [0.42, -0.15]]],
    angler: () => [ell(0, 0, 0.5, 0.42), [[-0.5, 0], [-0.82, 0.26], [-0.74, 0], [-0.82, -0.26], [-0.5, 0]], [[0.5, -0.04], [0.32, -0.16], [0.2, -0.1], [0.08, -0.17]], [[0.46, -0.04], [0.42, 0.07], [0.36, -0.05], [0.3, 0.07], [0.24, -0.06], [0.18, 0.05], [0.12, -0.07]], [[0.15, 0.4], [0.3, 0.8], [0.56, 0.9]], ell(0.62, 0.9, 0.09, 0.09, 8), [[0.62, 1.04], [0.62, 1.12], [0.72, 1.0], [0.78, 1.04], [0.72, 0.92]], ell(0.26, 0.15, 0.07, 0.07, 8), ell(0.28, 0.15, 0.02, 0.02, 4)],
    catfish: () => [ell(0, 0, 0.6, 0.26), [[-0.6, 0], [-0.98, 0.22], [-0.98, -0.22], [-0.6, 0]], [[0.55, 0.04], [0.95, 0.2]], [[0.58, 0.0], [1.02, -0.04]], [[0.54, -0.04], [0.92, -0.24]], [[0.5, 0.1], [0.82, 0.34]], ell(0.36, 0.1, 0.045, 0.045, 6), [[-0.05, 0.25], [0.05, 0.42], [0.2, 0.25]], ell(-0.15, 0.03, 0.03, 0.03, 4), ell(-0.3, -0.08, 0.03, 0.03, 4)],
};
const SEGS = {}; for (const k of Object.keys(SHAPES)) SEGS[k] = SHAPES[k]().reduce((n, p) => n + p.length - 1, 0);

/* a flat doodle: every line is a thin quad, rewritten in place with a fresh wobble each time */
function makeDoodle(THREE, segs, color) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 12), 3));
    const ix = []; for (let s = 0; s < segs; s++) ix.push(s * 4, s * 4 + 1, s * 4 + 2, s * 4, s * 4 + 2, s * 4 + 3);
    geo.setIndex(ix);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.renderOrder = 6;
    return mesh;
}
function drawLines(mesh, polys, width, flip, seed, wobble) {
    const pos = mesh.geometry.attributes.position; let v = 0, k = 0;
    const jit = n => { const x = Math.sin((n + seed) * 127.1 + 311.7) * 43758.5453; return (x - Math.floor(x) - 0.5); };
    for (const pl of polys) {
        const P = pl.map(([x, y]) => [x * flip + jit(k++) * wobble, y + jit(k++) * wobble]);
        for (let i = 0; i < P.length - 1; i++) {
            const [x0, y0] = P[i], [x1, y1] = P[i + 1], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, h = width * (0.85 + 0.3 * jit(k++ + 50)), nx = -dy / l * h, ny = dx / l * h, ex = dx / l * h * 0.5, ey = dy / l * h * 0.5;
            pos.setXYZ(v++, x0 - ex + nx, y0 - ey + ny, 0); pos.setXYZ(v++, x0 - ex - nx, y0 - ey - ny, 0); pos.setXYZ(v++, x1 + ex - nx, y1 + ey - ny, 0); pos.setXYZ(v++, x1 + ex + nx, y1 + ey + ny, 0);
        }
    }
    pos.needsUpdate = true;
}

export function createFishGame({ THREE, scene, camera, mp = null, floorY = 5.7, bullseye, toast = null, getName = () => 'You' }) {
    const group = new THREE.Group(); group.name = 'fish'; scene.add(group);
    const B = bullseye;

    /* ---------- the bullseye ---------- */
    const rings = [1, 0.68, 0.36], bullSegs = rings.length * 20 + 24;
    const bullInk = makeDoodle(THREE, bullSegs, 0x1c1814), bullRed = makeDoodle(THREE, 24, 0xff6031);
    const bullBack = new THREE.Mesh(new THREE.CircleGeometry(B.r * 1.08, 32), new THREE.MeshBasicMaterial({ color: 0xfff1cf, toneMapped: false, fog: false, transparent: true, opacity: 0.92 }));
    bullBack.raycast = () => {}; bullBack.renderOrder = 4;
    const bull = new THREE.Group(); bull.add(bullBack, bullInk, bullRed); bull.position.set(B.x, B.y, B.z + 0.03); bull.scale.setScalar(B.r); group.add(bull);
    let bullTick = -1, bullPulse = 0;
    function drawBull(t) {
        const polys = rings.map(r => ell(0, 0, r, r, 20, 0.2 * t, 0.2 * t + 6.5)), c = [ell(0, 0, 0.14, 0.14, 8), [[0, 0.46], [0, 0.1]]];
        drawLines(bullInk, polys, 0.035, 1, t * 7.3, 0.03);
        const fill = []; for (let k = 1; k <= 3; k++) fill.push(ell(0, 0, 0.08 * k, 0.08 * k, 8, k, k + 6.4));
        drawLines(bullRed, fill.concat([ell(0, 0, 0.02, 0.02, 3)]).slice(0, 4).concat(c.slice(0, 0)), 0.05, 1, t * 5.1, 0.02);
    }
    drawBull(0);

    /* ---------- a round ---------- */
    let round = null;                    // { id, seed, start (performance.now ms), claimed:Set, fish:Map(i -> live), local }
    const scores = new Map();            // player id -> { name, score }
    const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _v = new THREE.Vector3();
    const me = () => mp?.myId ?? 'me';
    const online = () => !!(mp && mp.connected);
    const now = () => performance.now();
    const elapsed = () => round ? (now() - round.start) / 1000 : 0;

    function startRound(id, seed, leftMs, claimed = [], pre = []) {
        endLive();
        round = { id, seed, start: now() - (DUR * 1000 - leftMs), claimed: new Set(claimed), live: new Map(), specs: new Map(), over: false };
        scores.clear(); for (const s of pre) scores.set(s.id, { name: s.name, score: s.score });
        refreshTag();
    }
    function endLive() { if (!round) return; for (const f of round.live.values()) { group.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); } round.live.clear(); }
    const specFor = i => { let s = round.specs.get(i); if (!s) { s = spec(round.seed, i, floorY); round.specs.set(i, s); } return s; };

    /* the little score tag (hidden until you shoot your first fish) and the winner banner */
    const tag = document.createElement('div'); tag.id = 'fish-tag'; tag.className = 'hidden'; tag.setAttribute('aria-live', 'polite'); document.body.appendChild(tag);
    const banner = document.createElement('div'); banner.id = 'fish-banner'; banner.className = 'hidden'; banner.setAttribute('role', 'status'); document.body.appendChild(banner);
    let bannerTimer = 0;
    const mine = () => scores.get(me())?.score ?? 0;
    function refreshTag() {
        if (!round || round.over || mine() <= 0) { tag.classList.add('hidden'); return; }
        const left = Math.max(0, Math.ceil(DUR - elapsed()));
        tag.textContent = `Fish ${mine()} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        tag.classList.remove('hidden');
    }
    function showBanner(title, line) {
        banner.innerHTML = ''; const h = document.createElement('b'); h.textContent = title; const p = document.createElement('span'); p.textContent = line; banner.append(h, p);
        banner.classList.remove('hidden'); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => banner.classList.add('hidden'), 8000);
    }

    /* ---------- messages from the server (or from ourselves, when offline) ---------- */
    function onMsg(m) {
        if (m.op === 'start') startRound(m.id, m.seed, m.left ?? DUR * 1000, m.claimed ?? [], m.scores ?? []);
        else if (m.op === 'hit') {
            if (!round || m.id !== round.id) return;
            round.claimed.add(m.i);
            const f = round.live.get(m.i); if (f && !f.dying) pop(f, m.v, m.by === me());
            const e = scores.get(m.by) ?? { name: m.name ?? 'Guest', score: 0 }; e.score = m.score; if (m.name) e.name = m.name; scores.set(m.by, e);
            refreshTag();
        } else if (m.op === 'end') {
            if (!round || m.id !== round.id) return;
            round.over = true; refreshTag(); tag.classList.add('hidden');
            const list = m.scores ?? [];
            if (!list.length || !(list[0].score > 0)) showBanner("Time's up", 'Nobody caught a fish');
            else {
                const top = list[0].score, names = list.filter(s => s.score === top).map(s => s.id === me() ? 'You' : s.name);
                const iWon = list.some(s => s.score === top && s.id === me());
                showBanner(iWon ? (names.length > 1 ? 'You tied for the win!' : 'You win!') : `${names.join(' and ')} won`, `${top} point${top === 1 ? '' : 's'}` + (list.length > 1 ? ` · ${list.slice(0, 4).map(s => `${s.id === me() ? 'You' : s.name} ${s.score}`).join(', ')}` : ''));
            }
            const r = round; setTimeout(() => { if (round === r) { endLive(); round = null; } }, 1500);
        }
    }
    mp?.setFishHandler?.(onMsg);

    /* offline: the same round, run by us */
    let localId = 0;
    function localStart() { onMsg({ op: 'start', id: ++localId, seed: (Math.random() * 1e9) | 0, left: DUR * 1000 }); }
    function localHit(i, v) {
        if (!round || round.over) return;
        const e = scores.get(me()) ?? { name: getName(), score: 0 };
        onMsg({ op: 'hit', id: round.id, i, v, by: me(), name: e.name, score: e.score + v });
    }

    /* ---------- the fish themselves ---------- */
    function spawnLive(s) {
        const mesh = makeDoodle(THREE, SEGS[s.type], COLOR[s.type]);
        group.add(mesh);
        const f = { s, mesh, tick: -1, pos: new THREE.Vector3(), flip: 1, pop: 0, dying: false, vis: 0 };
        round.live.set(s.i, f); return f;
    }
    function pop(f, v, mineHit) {                          // shot: it jumps and disappears
        f.dying = true; f.popAge = 0; f.v = v;
        if (mineHit) { navigator.vibrate?.(15); toast?.(`+${v}`); }
    }

    function update(dt) {
        bullPulse = Math.max(0, bullPulse - dt * 3);
        bull.scale.setScalar(B.r * (1 + 0.2 * Math.sin(bullPulse * 9) * bullPulse));
        const bt = Math.floor(performance.now() / 125); if (bt !== bullTick) { bullTick = bt; drawBull(bt * 0.31); }
        if (!round) return;
        const t = elapsed();
        if (t > DUR + 3 && !round.over) { round.over = true; if (!online()) onMsg({ op: 'end', id: round.id, scores: [...scores].map(([id, e]) => ({ id, name: e.name, score: e.score })).sort((a, b) => b.score - a.score) }); }
        refreshTag();
        camera.updateMatrixWorld();
        _r.set(1, 0, 0).applyQuaternion(camera.quaternion);                                    // the camera's right-hand side
        for (let i = 0; i < MAX_FISH; i++) {                                                    // bring in the ones whose time has come
            const s = specFor(i);
            if (t < s.spawn) break;
            if (t > s.spawn + s.life || round.claimed.has(i) || round.live.has(i) || round.over && t > DUR) continue;
            spawnLive(s);
        }
        for (const [i, f] of round.live) {
            const s = f.s, u = t - s.spawn;
            if (!f.dying && (u > s.life || t > DUR + 1 || round.over && t > DUR)) { f.dying = true; f.popAge = 0; f.fade = true; }
            place(s, t, f.pos); place(s, t + 0.2, _v).sub(f.pos);
            f.flip = _v.dot(_r) < 0 ? -1 : 1;
            const near = Math.min(1, u / 0.8, Math.max(0, (s.life - u) / 0.8));
            let scale = s.size * (f.dying ? 1 : Math.max(0.01, near)), alpha = 1;
            if (f.dying) { f.popAge += dt; const k = f.popAge / 0.4; scale = s.size * (f.fade ? 1 : 1 + 0.5 * Math.sin(Math.min(1, k) * Math.PI)); alpha = Math.max(0, 1 - k); if (k >= 1) { group.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); round.live.delete(i); continue; } }
            f.mesh.position.copy(f.pos); f.mesh.quaternion.copy(camera.quaternion); f.mesh.scale.setScalar(scale); f.mesh.material.opacity = alpha;
            const tk = Math.floor(now() / 125) + i * 3;
            if (tk !== f.tick || f.flipDrawn !== f.flip) { f.tick = tk; f.flipDrawn = f.flip; drawLines(f.mesh, SHAPES[s.type](), 0.035 + (s.type === 'long' ? 0 : 0.01), f.flip, tk * 1.37, 0.018); }
        }
    }

    /* ---------- arrows ---------- */
    function segHit(a, b, c, rad) {                                            // does the line from a to b pass within rad of c?
        _q.subVectors(b, a); const l2 = _q.lengthSq(); const k = l2 > 0 ? Math.max(0, Math.min(1, _p.subVectors(c, a).dot(_q) / l2)) : 0;
        return _p.copy(a).addScaledVector(_q, k).distanceTo(c) < rad;
    }
    function arrowSegment(a, b) {                                              // called for each short flight step of one of YOUR arrows; true = it hit a fish
        if (!round || round.over) return false;
        const t = elapsed();
        for (const [i, f] of round.live) {
            if (f.dying || round.claimed.has(i)) continue;
            if (segHit(a, b, f.pos, f.s.size * 0.5)) {
                const v = VALUE[f.s.type]; round.claimed.add(i); pop(f, v, true);
                if (online()) mp.sendFish({ t: 'fishhit', i, v }); else localHit(i, v);
                return true;
            }
        }
        return false;
    }
    function surfaceHit(point) {                                                // one of YOUR arrows stuck in something: was it the bullseye?
        if (Math.abs(point.z - B.z) > 0.5 || Math.hypot(point.x - B.x, point.y - B.y) > B.r * 1.1) return;
        bullPulse = 1;
        if (round && !round.over) return;                                       // (a round is already on)
        if (online()) mp.sendFish({ t: 'fishstart' }); else localStart();
    }

    function setPhotoMode(on) { group.visible = !on; }
    return { update, arrowSegment, surfaceHit, setPhotoMode, get active() { return !!round && !round.over; }, debugStart: localStart,
        debug: () => ({ live: round ? round.live.size : 0, first: round ? [...round.live.values()].filter(f => !f.dying).map(f => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, type: f.s.type }))[0] ?? null : null, types: round ? [...new Set([...round.live.values()].map(f => f.s.type))] : [] }),
        debugSkip: sec => { if (round) round.start -= sec * 1000; } };
}
