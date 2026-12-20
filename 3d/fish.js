import { sfx } from './sounds.js';
/* The fish game. A sketched bullseye on the tower: shoot it with an arrow and doodle fish start flying through the sky for two minutes.
   Shoot fish for points (short 1, long 2, catfish 3, angler 5). When the time is up, the room is told who won.
   With the multiplayer server, the server runs the round (so everybody shares it); offline, the same round runs just for you.
   Every fish's path is worked out from one shared seed, so everyone sees the same fish in the same place. */

const DUR = 120;                         // seconds a round lasts
const GAP = 1.45;                        // seconds between one fish appearing and the next
const DRAW = 1.1;                        // seconds a fish takes to be drawn in, and to be rubbed out
const MAX_FISH = Math.ceil(DUR / GAP) + 2;
const VALUE = { short: 1, long: 1, catfish: 1, angler: 1 };                                // every fish is one point (the kinds only look different)
const ORANGE = 0xff6031;                                                                       // the arrows' orange linework
const SIZE = { short: 3.0, long: 4.8, catfish: 3.8, angler: 3.2 };                            // metres nose to tail
const CENTER = { x: -38, z: -8 };        // the fish loop round the part of the museum you start in

const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* what fish number i is: its kind, when it appears, and the loop it flies */
function spec(seed, i, floorY) {
    const r = mulberry((seed ^ Math.imul(i + 1, 2654435761)) >>> 0);
    const k = r(), hue = r(), zig = i >= 3 && r() < 0.1, dk = r(), dr = r();                  // zig: now and then a really fast, zig-zaggy one that sticks around much longer
    const type = zig ? 'short' : k < 0.34 ? 'short' : k < 0.58 ? 'long' : k < 0.8 ? 'catfish' : 'angler';
    const dodge = zig ? 0.55 : dk < 0.4 ? 0.4 + dr * 0.55 : 0;                                  // some kinds of fish see arrows coming and jink out of the way
    return {
        i, type, zig, dodge, size: SIZE[type] * (zig ? 0.8 : 0.85 + r() * 0.3), spawn: i * GAP + r() * 0.6, life: zig ? 36 + r() * 8 : 24 + r() * 8,
        hue, cx: CENTER.x + (r() - 0.5) * 22, cz: CENTER.z + (r() - 0.5) * 22, radius: 7 + r() * 20, y: floorY + 11 + r() * 24, w: (0.12 + r() * 0.08) * (r() < 0.5 ? -1 : 1), th0: r() * Math.PI * 2, ph: r() * 6.28,
    };
}
function place(s, t, out) {              // where it is, t seconds into the round: round the loop, weaving in and out and bobbing up and down
    const u = t - s.spawn, th = s.th0 + s.w * u, rad = s.radius + 4.5 * Math.sin(u * 1.1 + s.ph) + 2 * Math.sin(u * 2.3);
    return out.set(s.cx + Math.cos(th) * rad, s.y + Math.sin(u * 1.6 + s.ph) * 3.2 + Math.sin(u * 0.55) * 1.6, s.cz + Math.sin(th) * rad);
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

/* the fish are drawn in 3D: the flat doodle is given a top view, rings round its middle and eyes on both sides, and every line is a thin four-sided marker stroke */
function shape3d(type) {
    const P = SHAPES[type](), body = P[0], out = [];
    let rx = 0, ry = 0; for (const [x, y] of body) { rx = Math.max(rx, Math.abs(x)); ry = Math.max(ry, Math.abs(y)); }
    const rz = ry * 0.95;
    const loop = (f) => { const pts = []; for (let k = 0; k <= 22; k++) { const t = 0.35 + k / 22 * (Math.PI * 2 + 0.35); pts.push(f(t)); } return pts; };    // a hand-drawn loop: starts and stops a little apart and overshoots
    out.push(loop(t => [Math.cos(t) * rx, Math.sin(t) * ry, 0]));                    // outline seen from the side
    out.push(loop(t => [Math.cos(t + 0.5) * rx * 0.98, 0, Math.sin(t + 0.5) * rz]));     // outline seen from above
    for (const poly of P.slice(1)) {
        const inside = poly.every(([x, y]) => (x / rx) ** 2 + (y / ry) ** 2 < 1.03);
        if (inside) { if (poly.length > 5 && poly.length < 10) for (const sg of [-1, 1]) out.push(poly.map(([x, y]) => [x, y, sg * rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (y / ry) ** 2)) * 1.02])); else out.push(poly.map(([x, y]) => [x, y, 0])); }   // eyes on both sides
        else if (Math.min(...poly.map(p => p[0])) > rx * 0.4) for (const sg of [-1, 1]) out.push(poly.map(([x, y]) => [x, y, sg * 0.1]));     // whiskers, teeth
        else out.push(poly.map(([x, y]) => [x, y, 0]));                              // tail, fins, lure
    }
    return out;
}
const SHAPES3 = {}, SEGS3 = {};
for (const k of Object.keys(SHAPES)) { SHAPES3[k] = shape3d(k); SEGS3[k] = SHAPES3[k].reduce((n, p) => n + p.length - 1, 0); }

function makeTubes(THREE, segs, color) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 8 * 3), 3));
    const ix = []; for (let s = 0; s < segs; s++) for (let k = 0; k < 4; k++) { const a = s * 8 + k, b = s * 8 + (k + 1) % 4; ix.push(a, b, b + 4, a, b + 4, a + 4); }
    geo.setIndex(ix);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.raycast = () => {};
    return mesh;
}
function drawTubes(mesh, polys, rad, seed, wobble, from = 0, to = 1, swim = 0, total = 1) {
    const pos = mesh.geometry.attributes.position; let v = 0, c = 0, n = 0;
    const jit = k => { const x = Math.sin((k + seed) * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };
    const a0 = from * total, a1 = to * total;                                      // only the part of the drawing between these two stroke numbers is there
    for (const pl of polys) {
        const Q = pl.map(p => { const w = Math.sin(p[0] * 4.2 - swim) * 0.07 * Math.max(0, 0.55 - p[0]) ; return [p[0] + jit(c++) * wobble, p[1] + jit(c++) * wobble, p[2] + w + jit(c++) * wobble]; });
        for (let i = 0; i < Q.length - 1; i++, n++) {
            let ka = Math.max(0, Math.min(1, n - a0 + 1)), kb = Math.max(0, Math.min(1, a1 - n));         // how much of this little stroke is drawn (from its start / up to its end)
            const k0 = 1 - ka, k1 = kb, vis = k1 > k0 + 1e-4;
            const A = Q[i], Bq = Q[i + 1];
            const sx = A[0] + (Bq[0] - A[0]) * k0, sy = A[1] + (Bq[1] - A[1]) * k0, sz = A[2] + (Bq[2] - A[2]) * k0, ex = A[0] + (Bq[0] - A[0]) * k1, ey = A[1] + (Bq[1] - A[1]) * k1, ez = A[2] + (Bq[2] - A[2]) * k1;
            if (!vis) { for (let q = 0; q < 8; q++) pos.setXYZ(v++, sx, sy, sz); continue; }
            let dx = ex - sx, dy = ey - sy, dz = ez - sz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
            let ux = 0, uy = 0, uz = 1; if (Math.abs(dz) > 0.9) { uy = 1; uz = 0; }
            let ax = dy * uz - dz * uy, ay = dz * ux - dx * uz, az = dx * uy - dy * ux; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
            const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
            const r = rad * (0.7 + 0.7 * (jit(c++ + 77) + 0.5)), e = r * 0.5;                // pressure: some strokes are heavier
            for (const [px0, py0, pz0, sg] of [[sx, sy, sz, -1], [ex, ey, ez, 1]]) {
                const px = px0 + dx * e * sg, py = py0 + dy * e * sg, pz = pz0 + dz * e * sg;
                pos.setXYZ(v++, px + ax * r, py + ay * r, pz + az * r); pos.setXYZ(v++, px + bx * r, py + by * r, pz + bz * r);
                pos.setXYZ(v++, px - ax * r, py - ay * r, pz - az * r); pos.setXYZ(v++, px - bx * r, py - by * r, pz - bz * r);
            }
        }
    }
    pos.needsUpdate = true;
}

/* ---------- the fish models: real low-poly fish, each with its edge list so an orange marker outline can be drawn round whatever silhouette you see ---------- */
const hashRun = n => { const x = Math.sin(n * 91.7 + 12.3) * 43758.5453; return x - Math.floor(x); };
const MODEL = { short: 'sardine', long: 'salmon', catfish: 'catfish', angler: 'angler' };

async function loadModel(THREE, loader, name) {
    const g = await loader.loadAsync(`./models/fish/${name}.glb`);
    g.scene.updateMatrixWorld(true);
    const parts = []; g.scene.traverse(o => { if (o.isMesh) parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: o.material }); });
    const box = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox); }
    const c = box.getCenter(new THREE.Vector3()), len = box.max.x - box.min.x, flip = HEAD[name] < 0 ? -1 : 1;
    const m = new THREE.Matrix4().makeScale(flip / len, 1 / len, flip / len).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));        // centred, one unit long, nose towards +x
    for (const p of parts) { p.geo.applyMatrix4(m); p.geo.computeVertexNormals(); }
    return { parts };
}
const HEAD = { sardine: -1, salmon: -1, catfish: -1, angler: -1 };       // which way each model's nose points in its file (-1: towards -x)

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

export function createFishGame({ THREE, scene, camera, mp = null, floorY = 5.7, loader = null, phys = null, fireworks = null, bullseye, isRaining: isRainingFn = () => true, toast = null, getName = () => 'You' }) {
    const group = new THREE.Group(); group.name = 'fish'; scene.add(group);
    let forceOn = false; const isRaining = () => forceOn || isRainingFn();
    const fishRoot = new THREE.Group(); group.add(fishRoot);                              // the fish and their bursts (hidden unless it is raining)
    const B = bullseye;

    /* ---------- the bullseye: just orange marker circles, on a wall facing (nx, nz) ---------- */
    const rings = [1, 0.7, 0.42, 0.16];
    const bullInk = makeDoodle(THREE, rings.length * 20, 0xff6031);
    const bull = new THREE.Group(); bull.add(bullInk);
    bull.position.set(B.x + (B.nx ?? 0) * 0.04, B.y, B.z + (B.nz ?? 1) * 0.04); bull.rotation.y = Math.atan2(B.nx ?? 0, B.nz ?? 1); bull.scale.setScalar(B.r); group.add(bull);
    const bullCenter = new THREE.Vector3(B.x, B.y, B.z);
    let bullTick = -1, bullPulse = 0;
    let bullRev = 0, photoHide = false;                                          // how much of the bullseye is drawn (it is only there while it rains)
    function drawBull(t) { drawLines(bullInk, rings.map((r, k) => ell(0, 0, r, r, 20, 0.2 * t + k, 0.2 * t + k + 6.5 * Math.max(0.001, Math.min(1, bullRev * rings.length - k)))), 0.045, 1, t * 7.3, 0.035); }
    drawBull(0);

    /* ---------- a round ---------- */
    let round = null;                    // { id, seed, start (performance.now ms), claimed:Set, fish:Map(i -> live), local }
    const scores = new Map();            // player id -> { name, score }
    const _tq = new THREE.Quaternion(), _od = new THREE.Vector3(), _ax = new THREE.Vector3(), _a0 = new THREE.Vector3(), _a1 = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _qw = new THREE.Quaternion(), _cl = new THREE.Vector3(), _e1 = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _v = new THREE.Vector3();
    const me = () => mp?.myId ?? 'me';
    const online = () => !!(mp && mp.connected);
    const now = () => performance.now();
    const elapsed = () => round ? (now() - round.start) / 1000 : 0;

    function startRound(id, seed, leftMs, claimed = [], pre = [], local = false) {
        endLive();
        round = { strike: strikeFor(seed), local, id, seed, start: now() - (DUR * 1000 - leftMs), claimed: new Set(claimed), live: new Map(), specs: new Map(), over: false };
        scores.clear(); for (const s of pre) scores.set(s.id, { name: s.name, score: s.score });
        refreshTag();
    }
    /* ---------- lightning: some rounds, one fish (never more) is struck. It is the same fish at the same moment for everyone, worked out from the round's seed. ---------- */
    const strikeFor = seed => {
        const r = mulberry((seed ^ 0x51ed270b) >>> 0);
        if (r() > 0.7) return null;                                                   // (most rounds have one; some have none)
        const i = 8 + Math.floor(r() * 50), s = spec(seed, i, floorY);
        return { i, time: s.spawn + 4 + r() * 8, done: false };
    };
    const flashEl = document.createElement('div'); flashEl.id = 'fish-flash'; flashEl.style.cssText = 'position:fixed;inset:0;z-index:30;pointer-events:none;background:#eaf2ff;opacity:0;transition:opacity .35s ease-out';
    document.body.appendChild(flashEl);
    const bolts = [];
    function zap(f) {                                                              // the strike: a jagged bolt from the sky, a white flash, and the fish goes black and falls
        const top = new THREE.Vector3(f.pos.x + (Math.random() - 0.5) * 6, f.pos.y + 45, f.pos.z + (Math.random() - 0.5) * 6), pts = [];
        const N = 14; for (let k = 0; k <= N; k++) { const u = k / N, p = top.clone().lerp(f.pos, u); if (k > 0 && k < N) p.add(new THREE.Vector3((Math.random() - 0.5) * 3.2, 0, (Math.random() - 0.5) * 3.2)); pts.push(p); }
        const geo = new THREE.BufferGeometry().setFromPoints(pts), mat = new THREE.LineBasicMaterial({ color: 0xeaf4ff, transparent: true, toneMapped: false, fog: false, depthWrite: false });
        const line = new THREE.Line(geo, mat); line.frustumCulled = false; line.raycast = () => {}; fishRoot.add(line); bolts.push({ line, mat, geo, age: 0 });
        flashEl.style.transition = 'none'; flashEl.style.opacity = '0.55'; void flashEl.offsetWidth; flashEl.style.transition = 'opacity .45s ease-out'; flashEl.style.opacity = '0';
        explode(f.pos, f.s.size * 0.6, 0xfff2b0);
        for (const m of f.mats) { m.color.setRGB(0.035, 0.03, 0.03); m.emissive.setRGB(0, 0, 0); m.emissiveMap = null; m.map = null; m.needsUpdate = true; }          // charred
        f.vel.set(0, 0, 0);
        dropFish(f); round.live.delete(f.s.i);
    }
    function killFish(f) { f.mesh.parent?.remove(f.mesh); for (const m of f.mats) m.dispose(); }
    function endLive() { if (!round) return; for (const f of round.live.values()) killFish(f); round.live.clear(); }
    const specFor = i => { let s = round.specs.get(i); if (!s) { s = spec(round.seed, i, floorY); round.specs.set(i, s); } return s; };

    /* the little score tag (hidden until you shoot your first fish) and the winner banner */
    const tag = document.createElement('div'); tag.id = 'fish-tag'; tag.className = 'hidden'; tag.setAttribute('aria-live', 'polite'); document.body.appendChild(tag);
    const banner = document.createElement('div'); banner.id = 'fish-banner'; banner.className = 'hidden'; banner.setAttribute('role', 'status'); document.body.appendChild(banner);
    let bannerTimer = 0;
    const mine = () => scores.get(me())?.score ?? 0;
    function refreshTag() {
        if (!round || round.over || mine() <= 0) { tag.classList.add('hidden'); return; }
        const left = Math.max(0, Math.ceil(DUR - elapsed()));
        tag.innerHTML = ''; const nm = document.createElement('b'); nm.textContent = mine(); tag.append('Fish ', nm, ` \u00b7 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
        tag.classList.remove('hidden');
    }
    function showBanner(title, line) {
        banner.innerHTML = ''; const h = document.createElement('b'); h.textContent = title; const p = document.createElement('span'); p.textContent = line; banner.append(h, p);
        banner.classList.remove('hidden'); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => banner.classList.add('hidden'), 8000);
    }

    /* ---------- messages from the server (or from ourselves, when offline) ---------- */
    function onMsg(m) {
        if (m.op === 'start') { sfx.play('fish_bullseye'); gameOverAt = 0; startRound(m.id, m.seed, m.left ?? DUR * 1000, m.claimed ?? [], m.scores ?? [], !!m.local); }
        else if (m.op === 'hit') {
            if (!round || m.id !== round.id) return;
            round.claimed.add(m.i);
            const f = round.live.get(m.i); if (f && !f.dying) pop(f, m.v, m.by === me());
            const e = scores.get(m.by) ?? { name: m.name ?? 'Guest', score: 0 }; e.score = m.score; if (m.name) e.name = m.name; scores.set(m.by, e);
            refreshTag();
        } else if (m.op === 'end') {
            if (!round || m.id !== round.id) return;
            round.over = true; gameOverAt = now(); refreshTag(); tag.classList.add('hidden');
            const list = m.scores ?? [];
            if (!list.length || !(list[0].score > 0)) showBanner("Time's up", 'Nobody caught a fish');
            else {
                const top = list[0].score, names = list.filter(s => s.score === top).map(s => s.id === me() ? 'You' : s.name);
                const iWon = list.some(s => s.score === top && s.id === me());
                if (iWon && list.length > 1) { try { const n = (Number(localStorage.getItem('eb_fishwins')) || 0) + 1; localStorage.setItem('eb_fishwins', String(n)); if (n >= 5) dispatchEvent(new CustomEvent('eb-sticker', { detail: 6 })); } catch { /* fine */ } }          // (a win against other players: five of them earn the goldfish)
                showBanner(iWon ? (names.length > 1 ? 'You tied for the win!' : 'You win!') : `${names.join(' and ')} won`, `${top} point${top === 1 ? '' : 's'}` + (list.length > 1 ? ` · ${list.slice(0, 4).map(s => `${s.id === me() ? 'You' : s.name} ${s.score}`).join(', ')}` : ''));
            }
            const r = round; setTimeout(() => { if (round === r) { endLive(); round = null; } }, 1500);
        }
    }
    mp?.setFishHandler?.(onMsg);

    /* offline: the same round, run by us */
    let localId = 0;
    function localStart() { onMsg({ op: 'start', id: ++localId, seed: (Math.random() * 1e9) | 0, left: DUR * 1000, local: true }); }
    function localHit(i, v) {
        if (!round || round.over) return;
        const e = scores.get(me()) ?? { name: getName(), score: 0 };
        onMsg({ op: 'hit', id: round.id, i, v, by: me(), name: e.name, score: e.score + v });
    }

    /* ---------- the fish themselves ---------- */
    const bursts = [], shardGeo = new THREE.BoxGeometry(0.03, 0.03, 1);
    function explode(at, size, color = ORANGE) {                          // it bursts into flying orange strokes
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false, fog: false }), g = new THREE.Group(), shards = [];
        for (let k = 0; k < 22; k++) {
            const m = new THREE.Mesh(shardGeo, mat); m.raycast = () => {}; m.scale.set(size * 0.35, size * 0.35, size * (0.08 + Math.random() * 0.22));
            const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5).normalize();
            m.position.copy(at).addScaledVector(d, size * 0.15 * Math.random()); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
            g.add(m); shards.push({ m, v: d.multiplyScalar(4 + Math.random() * 7), spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14) });
        }
        fishRoot.add(g); bursts.push({ g, shards, mat, age: 0 });
    }
    const models = {};                                    // the loaded fish models, by kind
    if (loader) for (const [kind, name] of Object.entries(MODEL)) loadModel(THREE, loader, name).then(m => { models[kind] = m; }).catch(e => console.warn('Fish model', name, e));
    function spawnLive(s) {
        const md = models[s.type]; if (!md) return null;
        const mesh = new THREE.Group(), cut = { uLo: { value: -1 }, uHi: { value: 1 } }, mats = [], col = new THREE.Color().setHSL(s.hue, 1, 0.58);       // every fish has its own random colour
        for (const p of md.parts) {                        // the model, with a cut across its length so it can be wiped in and out from nose to tail like the outline is drawn
            const mat = p.mat.clone(); mat.side = THREE.DoubleSide;
            if (mat.map) { mat.emissiveMap = mat.map; mat.emissive = new THREE.Color(0.5, 0.5, 0.5); } else mat.emissive = col.clone().multiplyScalar(0.35);          // a self-lit glow, so they read in the grey light
            mat.onBeforeCompile = sh => {
                sh.uniforms.uLo = cut.uLo; sh.uniforms.uHi = cut.uHi;
                sh.vertexShader = 'varying float vFx;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = position.x;');
                sh.fragmentShader = 'varying float vFx; uniform float uLo; uniform float uHi;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vFx < uLo || vFx > uHi) discard;');
            };
            const m = new THREE.Mesh(p.geo, mat); m.raycast = () => {}; m.frustumCulled = false; mesh.add(m); mats.push(mat);
        }
        fishRoot.add(mesh);
        const f = { s, mesh, mats, cut, md, col, pos: new THREE.Vector3(), dying: false, path: planPath(s), vel: new THREE.Vector3(), off: new THREE.Vector3(), offV: new THREE.Vector3(), offT: new THREE.Vector3(), pendT: new THREE.Vector3(), react: 0, wag: 0, offHold: 0, dodgeCool: 0 };
        round.live.set(s.i, f); return f;
    }
    function removeLive(i, f) { killFish(f); round.live.delete(i); }
    function fwColors(f) { const h = f.s.hue; return [f.col.getHex(), new THREE.Color().setHSL((h + 0.12) % 1, 1, 0.62).getHex(), new THREE.Color().setHSL((h + 0.88) % 1, 1, 0.62).getHex()]; }
    function pop(f, v, mineHit) {                          // shot: it turns into a firework in its own colours
        if (f.dying) return;
        f.dying = true; f.gone = true;
        if (fireworks) fireworks(f.pos, fwColors(f)); else explode(f.pos, f.s.size, f.col);
        sfx.play('fish_hit', { at: f.pos });
        try { dispatchEvent(new CustomEvent('eb-sticker', { detail: 3 })); } catch { /* fine */ }          // (shooting any fish earns the Fish sticker)
        if (mineHit) { navigator.vibrate?.(15); toast?.(`+${v}`); }
    }

    /* ---------- where a fish swims: it follows its wavy loop, but is steered round the museum (round walls, through doorways) ---------- */
    const DTP = 0.1, FREE_DIRS = [];
    for (const [yaw, pitch] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.55], [0.5, 0.45], [-0.5, 0.45], [1.0, 0], [-1.0, 0], [0, -0.5], [1.5, 0.2], [-1.5, 0.2], [2.4, 0.3]]) FREE_DIRS.push([yaw, pitch]);
    const _cd = new THREE.Vector3(), _cp = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
    function clearance(pos, dir, maxD) {                   // how far you can go from pos along dir before the museum is in the way
        if (!phys?.castStatic) return maxD;
        _cp.copy(pos); const h = phys.castStatic({ x: _cp.x, y: _cp.y, z: _cp.z }, { x: dir.x, y: dir.y, z: dir.z }, maxD);
        return h ? h.dist : maxD;
    }
    function planPath(s) {                                 // the whole swim, worked out in small steps the moment the fish appears (the museum doesn't move, so everyone gets the same path)
        const n = Math.ceil((s.life + 1.5) / DTP) + 2, P = new Float32Array(n * 3), pos = place(s, s.spawn, new THREE.Vector3()), r = s.size * 0.55, dir = new THREE.Vector3(), des = new THREE.Vector3(), cand = new THREE.Vector3(), tgt = new THREE.Vector3(), side = new THREE.Vector3();
        for (let tries = 0; tries < 20 && clearance(pos, _up, r) < r * 0.9; tries++) pos.y += 2.5;                 // it started inside something: come up out of it
        place(s, s.spawn + 0.8, tgt); dir.subVectors(tgt, pos).normalize();
        const zig = s.zig, speed = zig ? 11 : 4.6, TS = zig ? 2.6 : 1;
        for (let k = 0; k < n; k++) {
            P[k * 3] = pos.x; P[k * 3 + 1] = pos.y; P[k * 3 + 2] = pos.z;
            place(s, s.spawn + (k * DTP + 1.0) * TS, tgt); des.subVectors(tgt, pos); if (des.lengthSq() > 1e-6) des.normalize(); else des.copy(dir);
            if (zig) { const leg = Math.floor(k * DTP / 0.55), sg = hashRun(leg * 7 + s.i) < 0.5 ? -1 : 1; des.applyAxisAngle(_up, sg * (0.9 + hashRun(leg + s.i * 3) * 0.7)); des.y += (hashRun(leg * 3 + s.i) - 0.5) * 0.9; des.normalize(); }      // a sharp new turn every half second or so
            dir.lerp(des, zig ? 0.55 : 0.16).normalize();
            const look = speed * 1.1 + r;
            if (clearance(pos, dir, look) < look) {            // something ahead: look for a free direction (turning one way or the other, up, down) and bend towards it
                let best = null, bestD = -1;
                side.crossVectors(dir, _up); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
                for (const [yaw, pitch] of FREE_DIRS) {
                    cand.copy(dir).applyAxisAngle(_up, yaw).addScaledVector(_up, Math.sin(pitch)).normalize();
                    const d = clearance(pos, cand, look * 1.4); if (d > bestD + 1e-3 && (d >= look || !best)) { best = cand.clone(); bestD = d; if (d >= look) break; }
                }
                if (best) dir.lerp(best, 0.45).normalize();
            }
            const step = Math.min(speed * DTP, Math.max(0, clearance(pos, dir, speed * DTP + r) - r));         // never move into a wall
            pos.addScaledVector(dir, step);
        }
        return P;
    }
    function pathAt(f, t, out) {                           // where the fish is, t seconds into the round
        const u = Math.max(0, (t - f.s.spawn) / DTP), k = Math.min(f.path.length / 3 - 2, Math.floor(u)), a = u - k, P = f.path;
        return out.set(P[k * 3] + (P[k * 3 + 3] - P[k * 3]) * a, P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * a, P[k * 3 + 2] + (P[k * 3 + 5] - P[k * 3 + 2]) * a);
    }

    /* ---------- a fish whose time is up falls as a physical object, lies about for a while, then is wiped away ---------- */
    const corpses = [], corpseRoot = new THREE.Group(); group.add(corpseRoot);
    let gameOverAt = 0;                                    // when the last game ended (0: one is on, or none has been played)
    function dropFish(f) {
        fishRoot.remove(f.mesh); corpseRoot.add(f.mesh);
        if (f.cut) { f.cut.uHi.value = 0.5; f.cut.uLo.value = -1; }
        let body = null;
        if (phys?.addFishBody) { try { body = phys.addFishBody(f.pos, f.vel, f.s.size * 0.5, f.s.size * 0.09, f.mesh.quaternion); } catch (e) { body = null; } }
        corpses.push({ f, body, age: 0, rid: round?.id ?? 0, fadeAt: 0, fade: 0, vy: 0 });
        if (corpses.length > 12) { const old = corpses.find(o => !o.fadeAt); if (old) old.fadeAt = 1; }                     // too many lying about: the oldest starts to fade
    }
    function updateCorpses(dt) {
        const tNow = now();
        for (let c = corpses.length - 1; c >= 0; c--) {
            const o = corpses[c], f = o.f; o.age += dt;
            if (o.body) { const p = o.body.translation(), q = o.body.rotation(); f.mesh.position.set(p.x, p.y, p.z); f.mesh.quaternion.set(q.x, q.y, q.z, q.w); }
            else { o.vy -= 9 * dt; f.mesh.position.y += o.vy * dt; if (f.mesh.position.y < floorY - 8) o.fadeAt = 1; }                 // (no physics available: it just falls)
            if (!o.fadeAt && ((gameOverAt && !(round && !round.over)) || (round && o.rid !== round.id) || o.age > 150)) o.fadeAt = tNow + 400 + Math.random() * 3500;       // the game is over (or a new one began): they start to fade, one by one
            if (o.fadeAt && tNow >= o.fadeAt) {
                if (!o.fade) for (const m of f.mats) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; }
                o.fade += dt / 2.2; for (const m of f.mats) m.opacity = Math.max(0, 1 - o.fade);
                if (o.fade >= 1) { if (o.body) phys.removeBody(o.body); killFish(f); corpses.splice(c, 1); }
            }
        }
    }

    function update(dt) {
        if (photoHide) return;
        updateCorpses(dt);
        for (let b = bolts.length - 1; b >= 0; b--) { const x = bolts[b]; x.age += dt; x.mat.opacity = x.age < 0.12 ? 1 : Math.max(0, 1 - (x.age - 0.12) / 0.25) * (Math.random() < 0.5 ? 1 : 0.5); if (x.age > 0.4) { fishRoot.remove(x.line); x.geo.dispose(); x.mat.dispose(); bolts.splice(b, 1); } }
        for (let b = bursts.length - 1; b >= 0; b--) {
            const x = bursts[b]; x.age += dt;
            for (const sh of x.shards) { sh.v.y -= 9 * dt; sh.m.position.addScaledVector(sh.v, dt); sh.m.rotation.x += sh.spin.x * dt; sh.m.rotation.y += sh.spin.y * dt; }
            x.mat.opacity = Math.max(0, 1 - x.age / 0.9);
            if (x.age > 0.9) { fishRoot.remove(x.g); x.mat.dispose(); bursts.splice(b, 1); }
        }
        const rain = isRaining();
        bullRev = Math.max(0, Math.min(1, bullRev + (rain ? dt : -dt) / 1.3));
        bull.visible = bullRev > 0.01 && !photoHide; fishRoot.visible = rain;
        bullPulse = Math.max(0, bullPulse - dt * 3);
        bull.scale.setScalar(B.r * (1 + 0.2 * Math.sin(bullPulse * 9) * bullPulse));
        const bt = Math.floor(performance.now() / 125); if (bt !== bullTick || (bullRev > 0 && bullRev < 1)) { bullTick = bt; drawBull(bt * 0.31); }
        if (!round) return;
        const t = elapsed();
        if (t > DUR + 3 && !round.over) { round.over = true; if (round.local || !online()) onMsg({ op: 'end', id: round.id, scores: [...scores].map(([id, e]) => ({ id, name: e.name, score: e.score })).sort((a, b) => b.score - a.score) }); }
        refreshTag();
        for (let i = 0; i < MAX_FISH; i++) {                                                    // bring in the ones whose time has come
            const s = specFor(i);
            if (t < s.spawn || s.spawn > DUR) break;
            if (t > s.spawn + s.life || round.claimed.has(i) || round.live.has(i) || round.over && t > DUR || !models[s.type]) continue;
            spawnLive(s);
        }
        if (round.strike && !round.strike.done && t >= round.strike.time && !round.over) {
            round.strike.done = true;
            const f = round.live.get(round.strike.i);
            if (f && !f.gone && !f.dying) { pathAt(f, t, f.pos); zap(f); }                // (if it was shot before its moment came, nothing is struck: that is the "fewer")
        }
        for (const [i, f] of [...round.live]) {
            const s = f.s, u = t - s.spawn;
            if (f.gone) { removeLive(i, f); continue; }
            const over = round.over || t > DUR;
            if (u > s.life || over && t > DUR + 0.2) { dropFish(f); round.live.delete(i); continue; }          // its time is up: it falls
            pathAt(f, t, f.pos); pathAt(f, t + 0.25, _v).sub(f.pos); f.vel.copy(_v).multiplyScalar(4);
            f.wag = Math.max(0, (f.wag ?? 0) - dt * 1.8);
            if (f.s.dodge) {                                                                              // a dodge: it notices a beat late, whips its tail, springs out of the way in a curve, then eases back
                f.dodgeCool = Math.max(0, f.dodgeCool - dt);
                if (f.react > 0) { f.react -= dt; if (f.react <= 0) { f.offT.copy(f.pendT); f.offHold = 0.55; f.wag = 1; } }
                else { f.offHold -= dt; if (f.offHold <= 0) f.offT.set(0, 0, 0); }
                const out = f.offT.lengthSq() > 0, k = out ? 260 : 24, c = out ? 2 * Math.sqrt(k) * 0.7 : 2 * Math.sqrt(k) * 0.95;      // (a little springy on the way out, calm on the way back)
                for (let rem = Math.min(dt, 0.25); rem > 1e-6;) { const h = Math.min(rem, 1 / 120); rem -= h; _od.copy(f.offT).sub(f.off).multiplyScalar(k).addScaledVector(f.offV, -c); f.offV.addScaledVector(_od, h); f.off.addScaledVector(f.offV, h); }       // (in small steps so a slow frame can't make it spring wildly)
                const ol = f.off.length();
                if (ol > 0.05) { _od.copy(f.off).divideScalar(ol); const room = clearance(f.pos, _od, ol + 0.7) - 0.7; if (room < ol) { f.off.setLength(Math.max(0, room)); f.offV.multiplyScalar(0.3); } }
                f.pos.add(f.off);
            }
            _v.addScaledVector(f.offV, 0.25 * 1);                                                       // it points where it is really going, so it turns into the dodge
            if (_v.lengthSq() > 1e-8) {
                _v.normalize(); _tq.setFromUnitVectors(_x, _v);
                if (!f.qBase) f.qBase = _tq.clone(); else f.qBase.slerp(_tq, 1 - Math.exp(-(f.wag > 0.05 ? 16 : 7) * dt));
                _ax.set(0, 0, 1).applyQuaternion(f.qBase);                                              // the fish's own side: lean into the turn
                f.roll = (f.roll ?? 0) + ((f.s.dodge ? Math.max(-0.9, Math.min(0.9, -f.offV.dot(_ax) * 0.16)) : 0) - (f.roll ?? 0)) * Math.min(1, dt * 10);
                f.mesh.quaternion.copy(f.qBase).multiply(_qw.setFromAxisAngle(_x, f.roll)).multiply(_tq.setFromAxisAngle(_y, Math.sin(now() / (190 - 110 * f.wag) + i) * (0.13 + 0.5 * f.wag)));       // (the tail-wag gets faster and wider in a dodge)
            }
            f.mesh.position.copy(f.pos); f.mesh.scale.setScalar(s.size);
            const drawIn = Math.min(1, u / DRAW);
            f.cut.uHi.value = 0.5; f.cut.uLo.value = 0.5 - drawIn - 0.001;                                 // wiped in from nose to tail
        }
    }

    /* ---------- arrows ---------- */
    function segHit(a, b, c, rad) {                                            // does the line from a to b pass within rad of c?
        _q.subVectors(b, a); const l2 = _q.lengthSq(); const k = l2 > 0 ? Math.max(0, Math.min(1, _p.subVectors(c, a).dot(_q) / l2)) : 0;
        return _p.copy(a).addScaledVector(_q, k).distanceTo(c) < rad;
    }
    function arrowSegment(a, b) {                                              // called for each short flight step of one of YOUR arrows; true = it hit a fish
        if (!isRaining()) return false;
        if (bullseyeSegment(a, b)) tryStart();
        if (!round || round.over) return false;
        const len = a.distanceTo(b), n = Math.max(1, Math.ceil(len / 0.25));
        for (const [i, f] of round.live) {
            if (f.dying || round.claimed.has(i)) continue;
            const half = f.s.size * 0.28, rad = f.s.size * 0.17;                                  // a snug capsule along the fish's body: arrows have to be fairly precise
            _ax.copy(_x).applyQuaternion(f.mesh.quaternion);
            _a0.copy(f.pos).addScaledVector(_ax, -half); _a1.copy(f.pos).addScaledVector(_ax, half);
            for (let k = 0; k <= n; k++) {
                _p.lerpVectors(a, b, k / n); _q.subVectors(_a1, _a0); const l2 = _q.lengthSq(), u = Math.max(0, Math.min(1, _r.subVectors(_p, _a0).dot(_q) / l2));
                if (_r.copy(_a0).addScaledVector(_q, u).distanceTo(_p) < rad) {
                    const v = VALUE[f.s.type]; round.claimed.add(i); pop(f, v, true);
                    if (online() && !round.local) mp.sendFish({ t: 'fishhit', i, v }); else localHit(i, v);
                    return true;
                }
            }
        }
        return false;
    }
    function arrowNear(p, d) {                                                 // an arrow is flying: the fish that dodge may jink away from it
        if (!round || round.over) return;
        for (const f of round.live.values()) {
            if (!f.s.dodge || f.dying || f.dodgeCool > 0) continue;
            _q.subVectors(f.pos, p); const along = _q.dot(d);
            if (along < 1.5 || along > 16) continue;
            _r.copy(_q).addScaledVector(d, -along); const miss = _r.length();
            if (miss > f.s.size * 0.5 + 1.4) continue;                                           // it isn't coming at me
            f.dodgeCool = 1.1;
            if (Math.random() > f.s.dodge) continue;                                             // (this one wasn't quick enough)
            if (miss < 0.05) _r.set(-d.z, 0, d.x).normalize(); else _r.normalize();
            if (Math.random() < 0.3) _r.y += 0.9 * (Math.random() < 0.5 ? -1 : 1);
            f.pendT.copy(_r.normalize()).multiplyScalar(f.s.size * 0.6 + 1.8 + along * 0.06); f.react = 0.06 + Math.random() * 0.12;
        }
    }
    function tryStart() {                                                       // the bullseye was hit
        if (!isRaining()) return;
        bullPulse = 1;
        if (round && !round.over) return;
        if (!online()) return localStart();
        if (starting) return; starting = true;
        mp.sendFish({ t: 'fishstart' });
        setTimeout(() => { starting = false; if (!round || round.over) localStart(); }, 2500);      // (if the server never answers, play a round on your own)
    }
    let starting = false;
    function surfaceHit(point) { if (Math.hypot(point.x - B.x, point.y - B.y, point.z - B.z) < B.r * 1.35) tryStart(); }   // an arrow stuck in the wall near the target
    function bullseyeSegment(a, b) { return segHit(a, b, bullCenter, B.r * 1.25); }            // an arrow passing through the target's circle

    function setPhotoMode(on) { photoHide = on; bull.visible = !on && bullRev > 0.01; }          // photos include the fish (the ray tracer sees them); everything holds still while one is taken
    return { update, arrowSegment, arrowNear, surfaceHit, setPhotoMode, get active() { return !!round && !round.over; }, debugStart: localStart, debugForce: () => { forceOn = true; },
        debug: () => ({ live: round ? round.live.size : 0, first: round ? [...round.live.values()].filter(f => !f.dying).map(f => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, type: f.s.type }))[0] ?? null : null, corpses: corpses.map(o => +o.f.mesh.position.y.toFixed(1)), list: round ? [...round.live.values()].map(f => ({ offLen: f.off.length(), plen: (() => { let L = 0, P = f.path; for (let k = 3; k < P.length; k += 3) L += Math.hypot(P[k]-P[k-3], P[k+1]-P[k-2], P[k+2]-P[k-1]); return L / (f.s.life + 1.5); })(), i: f.s.i, size: f.s.size, zig: f.s.zig, dodge: f.s.dodge, x: f.pos.x, y: f.pos.y, z: f.pos.z, type: f.s.type })) : [], types: round ? [...new Set([...round.live.values()].map(f => f.s.type))] : [] }),
        debugSkip: sec => { if (round) round.start -= sec * 1000; } };
}
