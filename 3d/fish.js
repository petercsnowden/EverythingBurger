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
const CENTER = { x: -40, z: -2 };        // the fish loop round the part of the museum you start in

const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* what fish number i is: its kind, when it appears, and the loop it flies */
function spec(seed, i, floorY) {
    const r = mulberry((seed ^ Math.imul(i + 1, 2654435761)) >>> 0);
    const k = r(), type = k < 0.34 ? 'short' : k < 0.58 ? 'long' : k < 0.8 ? 'catfish' : 'angler';
    const hue = r();
    return {
        i, type, size: SIZE[type] * (0.85 + r() * 0.3), spawn: i * GAP + r() * 0.6, life: 12 + r() * 5,
        hue, radius: 13 + r() * 18, y: floorY + 5 + r() * 15, w: (0.12 + r() * 0.08) * (r() < 0.5 ? -1 : 1), th0: r() * Math.PI * 2, ph: r() * 6.28,
    };
}
function place(s, t, out) {              // where it is, t seconds into the round: round the loop, weaving in and out and bobbing up and down
    const u = t - s.spawn, th = s.th0 + s.w * u, rad = s.radius + 4.5 * Math.sin(u * 1.1 + s.ph) + 2 * Math.sin(u * 2.3);
    return out.set(CENTER.x + Math.cos(th) * rad, s.y + Math.sin(u * 1.6 + s.ph) * 3.2 + Math.sin(u * 0.55) * 1.6, CENTER.z + Math.sin(th) * rad);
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
const MODEL = { short: 'sardine', long: 'salmon', catfish: 'catfish', angler: 'angler' };
const MAX_EDGES = 200;
const hashRun = n => { const x = Math.sin(n * 91.7 + 12.3) * 43758.5453; return x - Math.floor(x); };

async function loadModel(THREE, loader, name) {
    const g = await loader.loadAsync(`./models/fish/${name}.glb`);
    g.scene.updateMatrixWorld(true);
    const parts = []; g.scene.traverse(o => { if (o.isMesh) parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: o.material }); });
    const box = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox); }
    const c = box.getCenter(new THREE.Vector3()), len = box.max.x - box.min.x, flip = HEAD[name] < 0 ? -1 : 1;
    const m = new THREE.Matrix4().makeScale(flip / len, 1 / len, flip / len).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));        // centred, one unit long, nose towards +x
    const edges = [];
    for (const p of parts) {
        p.geo.applyMatrix4(m); p.geo.computeVertexNormals();
        const P = p.geo.attributes.position, ix = p.geo.index, tri = (ix ? ix.count : P.count) / 3, vid = new Map(), id = i => { const key = `${Math.round(P.getX(i) * 4000)},${Math.round(P.getY(i) * 4000)},${Math.round(P.getZ(i) * 4000)}`; let v = vid.get(key); if (v === undefined) { v = vid.size; vid.set(key, v); } return v; };
        const em = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), cc = new THREE.Vector3(), n = new THREE.Vector3();
        for (let t = 0; t < tri; t++) {
            const i0 = ix ? ix.getX(t * 3) : t * 3, i1 = ix ? ix.getX(t * 3 + 1) : t * 3 + 1, i2 = ix ? ix.getX(t * 3 + 2) : t * 3 + 2;
            a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); cc.fromBufferAttribute(P, i2);
            n.subVectors(b, a).cross(cc.clone().sub(a)); if (n.lengthSq() < 1e-14) continue; n.normalize();
            for (const [p, q] of [[i0, i1], [i1, i2], [i2, i0]]) {
                const u = id(p), w = id(q), key = u < w ? u + '_' + w : w + '_' + u; let e = em.get(key);
                if (!e) { e = { a: new THREE.Vector3().fromBufferAttribute(P, p), b: new THREE.Vector3().fromBufferAttribute(P, q), n: [] }; em.set(key, e); }
                e.n.push(n.clone());
            }
        }
        for (const e of em.values()) if (e.n.length < 2 || e.n[0].dot(e.n[1]) < 0.985) edges.push({ a: e.a, b: e.b, n1: e.n[0], n2: e.n[1] ?? null, m: e.a.clone().add(e.b).multiplyScalar(0.5) });     // (flat-on-flat joins are skipped)
    }
    return { parts, edges };
}
const HEAD = { sardine: -1, salmon: -1, catfish: -1, angler: -1 };       // which way each model's nose points in its file (-1: towards -x)

/* every outline stroke is a thin four-sided marker line; capacity is fixed and unused ones collapse to a point */
function drawStrokes(mesh, strokes, rad, seed, wobble, cap) {
    const pos = mesh.geometry.attributes.position; let v = 0, c = 0;
    const jit = k => { const x = Math.sin((k + seed) * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };
    for (const [A, Bq] of strokes) {
        if (v >= cap * 8 * 2) break;
        const ov = 0.012, dx0 = Bq.x - A.x, dy0 = Bq.y - A.y, dz0 = Bq.z - A.z, l0 = Math.hypot(dx0, dy0, dz0) || 1;
        const sx = A.x - dx0 / l0 * ov + jit(c++) * wobble, sy = A.y - dy0 / l0 * ov + jit(c++) * wobble, sz = A.z - dz0 / l0 * ov + jit(c++) * wobble;
        const ex = Bq.x + dx0 / l0 * ov + jit(c++) * wobble, ey = Bq.y + dy0 / l0 * ov + jit(c++) * wobble, ez = Bq.z + dz0 / l0 * ov + jit(c++) * wobble;
        const mx = (sx + ex) / 2 + jit(c++) * wobble * 1.6, my = (sy + ey) / 2 + jit(c++) * wobble * 1.6, mz = (sz + ez) / 2 + jit(c++) * wobble * 1.6;      // the bend in the middle of a hand-drawn line
        const pts = [[sx, sy, sz], [mx, my, mz], [ex, ey, ez]];
        for (let i = 0; i < 2; i++) {
            const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1]; let dx = x1 - x0, dy = y1 - y0, dz = z1 - z0; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
            let uy = 0, uz = 1; if (Math.abs(dz) > 0.9) { uy = 1; uz = 0; }
            let ax = dy * uz - dz * uy, ay = -dx * uz, az = dx * uy; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
            const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax, r = rad * (0.7 + 0.7 * (jit(c++ + 77) + 0.5));
            for (const [px, py, pz] of [[x0, y0, z0], [x1, y1, z1]]) {
                pos.setXYZ(v++, px + ax * r, py + ay * r, pz + az * r); pos.setXYZ(v++, px + bx * r, py + by * r, pz + bz * r);
                pos.setXYZ(v++, px - ax * r, py - ay * r, pz - az * r); pos.setXYZ(v++, px - bx * r, py - by * r, pz - bz * r);
            }
        }
    }
    for (; v < cap * 8 * 2; v++) pos.setXYZ(v, 0, 0, 0);
    mesh.geometry.setDrawRange(0, Infinity);
    pos.needsUpdate = true;
}
function makeStrokeMesh(THREE, cap) {                // two tubes (halves) per stroke
    const g = makeTubes(THREE, cap * 2, ORANGE); return g;
}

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

export function createFishGame({ THREE, scene, camera, mp = null, floorY = 5.7, loader = null, fireworks = null, bullseye, isRaining: isRainingFn = () => true, toast = null, getName = () => 'You' }) {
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
    const _y = new THREE.Vector3(0, 1, 0), _qw = new THREE.Quaternion(), _cl = new THREE.Vector3(), _e1 = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _v = new THREE.Vector3();
    const me = () => mp?.myId ?? 'me';
    const online = () => !!(mp && mp.connected);
    const now = () => performance.now();
    const elapsed = () => round ? (now() - round.start) / 1000 : 0;

    function startRound(id, seed, leftMs, claimed = [], pre = [], local = false) {
        endLive();
        round = { local, id, seed, start: now() - (DUR * 1000 - leftMs), claimed: new Set(claimed), live: new Map(), specs: new Map(), over: false };
        scores.clear(); for (const s of pre) scores.set(s.id, { name: s.name, score: s.score });
        refreshTag();
    }
    function killFish(f) { fishRoot.remove(f.mesh); f.tubes.geometry.dispose(); f.tubes.material.dispose(); f.halo.geometry.dispose(); f.halo.material.dispose(); for (const m of f.mats) m.dispose(); }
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
        if (m.op === 'start') startRound(m.id, m.seed, m.left ?? DUR * 1000, m.claimed ?? [], m.scores ?? [], !!m.local);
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
        const tubes = makeStrokeMesh(THREE, MAX_EDGES), halo = makeStrokeMesh(THREE, MAX_EDGES);
        tubes.renderOrder = 7; halo.renderOrder = 6;
        Object.assign(tubes.material, { polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, color: col.clone().lerp(new THREE.Color(1, 1, 1), 0.3) });                                   // a hot core...
        Object.assign(halo.material, { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, color: col.clone(), opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });     // ...and a soft glow round it
        mesh.add(halo, tubes);
        fishRoot.add(mesh);
        const f = { s, mesh, tubes, halo, mats, cut, md, col, tick: -1, pos: new THREE.Vector3(), dying: false };
        round.live.set(s.i, f); return f;
    }
    function removeLive(i, f) { killFish(f); round.live.delete(i); }
    function pop(f, v, mineHit) {                          // shot: it explodes at once
        if (f.dying) return;
        f.dying = true; f.gone = true; explode(f.pos, f.s.size, f.col);
        if (mineHit) { navigator.vibrate?.(15); toast?.(`+${v}`); }
    }

    function update(dt) {
        for (let b = bursts.length - 1; b >= 0; b--) {
            const x = bursts[b]; x.age += dt;
            for (const sh of x.shards) { sh.v.y -= 9 * dt; sh.m.position.addScaledVector(sh.v, dt); sh.m.rotation.x += sh.spin.x * dt; sh.m.rotation.y += sh.spin.y * dt; }
            x.mat.opacity = Math.max(0, 1 - x.age / 0.9);
            if (x.age > 0.9) { fishRoot.remove(x.g); x.mat.dispose(); bursts.splice(b, 1); }
        }
        const rain = isRaining();
        bullRev = Math.max(0, Math.min(1, bullRev + (rain ? dt : -dt) / 1.3));
        bull.visible = bullRev > 0.01; fishRoot.visible = rain && !photoHide;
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
        let fwLeft = 2;                                                                       // (at most two at a time, so the end of a round doesn't choke the game)
        for (const [i, f] of [...round.live]) {
            const s = f.s, u = t - s.spawn;
            if (f.gone) { removeLive(i, f); continue; }
            const over = round.over || t > DUR;
            const drawIn = Math.min(1, u / DRAW);
            if (u > s.life || over && t > DUR + 0.2) {                                         // its time is up: it turns into a firework in its own colours
                if (fwLeft > 0) { fwLeft--; const h = s.hue; fireworks?.(f.pos, [f.col.getHex(), new THREE.Color().setHSL((h + 0.12) % 1, 1, 0.62).getHex(), new THREE.Color().setHSL((h + 0.88) % 1, 1, 0.62).getHex()]); }
                removeLive(i, f); continue;
            }
            const drawOut = 0;
            place(s, t, f.pos); place(s, t + 0.15, _v).sub(f.pos);
            if (_v.lengthSq() > 1e-8) { _v.normalize(); f.mesh.quaternion.setFromUnitVectors(_x, _v); _qw.setFromAxisAngle(_y, Math.sin(now() / 190 + i) * 0.13); f.mesh.quaternion.multiply(_qw); }          // (a little tail-wag)
            f.mesh.position.copy(f.pos); f.mesh.scale.setScalar(s.size);
            f.cut.uHi.value = 0.5 - drawOut; f.cut.uLo.value = 0.5 - drawIn - 0.001;                     // the model shows between these two points along its length (head at +0.5)
            const tk = Math.floor(now() / 140) + i * 3;
            if (tk !== f.tick || drawIn < 1 || drawOut > 0) {
                f.tick = tk; f.mesh.updateMatrixWorld(true);
                _cl.copy(camera.position); f.mesh.worldToLocal(_cl);                                       // where you are, from the fish's point of view
                const strokes = [];
                for (let ei = 0; ei < f.md.edges.length; ei++) {
                    const e = f.md.edges[ei]; if (hashRun(Math.floor(ei / 3) + i * 17) > 0.34) continue;                   // only some stretches of the outline get a stroke (a few runs of 3 edges)
                    const tpos = 0.5 - e.m.x; if (tpos < drawOut - 0.02 || tpos > drawIn) continue;             // only the part that has been drawn so far
                    _e1.subVectors(_cl, e.m); const front1 = e.n1.dot(_e1) > 0;
                    if (e.n2 && (e.n2.dot(_e1) > 0) === front1) continue;                                      // not on the silhouette
                    strokes.push([e.a, e.b]); if (strokes.length >= MAX_EDGES) break;
                }
                drawStrokes(f.tubes, strokes, 0.0065, tk * 1.37, 0.008, MAX_EDGES); drawStrokes(f.halo, strokes, 0.015, tk * 1.37, 0.008, MAX_EDGES);
            }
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
        const t = elapsed();
        for (const [i, f] of round.live) {
            if (f.dying || round.claimed.has(i)) continue;
            if (segHit(a, b, f.pos, f.s.size * 0.6)) {
                const v = VALUE[f.s.type]; round.claimed.add(i); pop(f, v, true);
                if (online() && !round.local) mp.sendFish({ t: 'fishhit', i, v }); else localHit(i, v);
                return true;
            }
        }
        return false;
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

    function setPhotoMode(on) { photoHide = on; group.visible = !on; }
    return { update, arrowSegment, surfaceHit, setPhotoMode, get active() { return !!round && !round.over; }, debugStart: localStart, debugForce: () => { forceOn = true; },
        debug: () => ({ live: round ? round.live.size : 0, first: round ? [...round.live.values()].filter(f => !f.dying).map(f => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, type: f.s.type }))[0] ?? null : null, list: round ? [...round.live.values()].map(f => ({ x: f.pos.x, y: f.pos.y, z: f.pos.z, type: f.s.type })) : [], types: round ? [...new Set([...round.live.values()].map(f => f.s.type))] : [] }),
        debugSkip: sec => { if (round) round.start -= sec * 1000; } };
}
