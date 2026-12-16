import { sfx } from './sounds.js';
/* Things to throw: a ball (press Q) and a bow (hold the left mouse button to pull the string back, let go to shoot).
   Everyone sees what anyone throws. A ball you throw is real physics on your computer, so it knocks the objects in the
   room about. When a ball or arrow hits a person, that person's own computer notices and knocks them back a little. */

export const TOSS = {
    ballSpeed: 11,           // m/s
    ballCooldown: 0.35,      // seconds between throws
    ballLife: 14,            // a ball disappears after this many seconds
    snowLife: 50,            // a snowball lasts longer, so a few can be gathered up into a big one
    maxBalls: 12,            // ...or when there are more than this many in the room (oldest goes first)
    tapTime: 0.22,           // holding the mouse button longer than this starts pulling the bow
    drawTime: 0.9,           // seconds of pulling for a full draw
    arrowSpeedMin: 14, arrowSpeedMax: 40,
    arrowGravity: 6,         // (less than real gravity so shots fly nice and straight)
    arrowStick: 20,          // an arrow stays stuck in a wall this many seconds
    hitRadius: 0.38,         // how close to your body something has to pass to count as a hit (m)
    knock: 2.8,              // how hard a hit pushes you (m/s, it fades quickly: this is "a little")
    hitCooldown: 0.6,
    fireworkRise: 15,        // an arrow that climbs this far (m) into open sky bursts into fireworks at the top of its flight...
    fireworkRiseOverMuseum: 30,   // ...or this far if it is still above the museum itself
    towerBodyY: 12.6,        // the water tower's tank starts at about this height; hits below it are on the legs
    fireworkRange: 320,      // ...or when it has flown this far (m) from where it was shot        // seconds before you can be hit again
};

export function createToss({ THREE, scene, camera, player, phys, mp, knockPlayer, eyeAboveFeet = 1.6, overStructure = null, hoop = null, getWeather = null, onFirework = null, fishGame = null, isDead = null, headHit = null, isTriple = null, shield = null }) {
    const _fa = new THREE.Vector3(), _fb = new THREE.Vector3();
    const safeFish = fn => { try { return fn(); } catch (e) { console.warn('fish game:', e); return false; } };      // (the fish game can never stop the arrows)
    const BALL_R = 0.09, EGG_TIE = 3;                 // (the egg tie is number 3 on the rack)
    const ORANGE = 0xff6031, INK = 0x1c1814, CREAM = 0xffe49f, BLUE = 0x95d4f0;

    /* ------------------------------------------------------------ what they look like */
    const ballGeo = new THREE.SphereGeometry(BALL_R, 20, 14);
    const bandGeo = new THREE.TorusGeometry(BALL_R * 1.001, 0.009, 6, 28);
    const PALETTE = [0xff6031, 0x95d4f0, 0xffd23f, 0x7bd88f, 0xf28ab2, 0xa78bfa, 0xff9f1c, 0x4ecdc4];    // a ball is one of these, with a stripe in another
    const matCache = new Map();
    const matFor = c => { if (!matCache.has(c)) matCache.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 })); return matCache.get(c); };
    const eggGeo = new THREE.SphereGeometry(BALL_R, 20, 14);
    const eggMat = new THREE.MeshStandardMaterial({ color: 0xf6ecd6, roughness: 0.4 });
    function makeEgg() { const g = new THREE.Group(); const m = new THREE.Mesh(eggGeo, eggMat); m.scale.set(0.82, 1.08, 0.82); g.add(m); return g; }      // an egg: a sphere a little long one way
    function makeBall(egg = false) {
        if (egg) return makeEgg();
        const i = Math.floor(Math.random() * PALETTE.length);
        const j = (i + 1 + Math.floor(Math.random() * (PALETTE.length - 1))) % PALETTE.length;
        const g = new THREE.Group();
        const snowing = getWeather?.()?.kind === 'snow';                   // it is snowing: the balls are snowballs
        g.add(new THREE.Mesh(ballGeo, matFor(snowing ? 0xffffff : PALETTE[i])));
        return g;
    }
    /* Everything that flies is drawn as marker strokes in one flat colour, redrawn with a fresh wobble several times a second:
       the same hand-drawn look as the focus line. A stroke mesh holds many strokes; each stroke segment is two crossed quads. */
    const ARROW_LEN = 0.78, LINE_ORANGE = 0xff6031, LINE_BLUE = 0x4aa8e6;
    const lineMat = new THREE.MeshBasicMaterial({ color: LINE_ORANGE, side: THREE.DoubleSide, toneMapped: false });
    const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Vector3();
    function strokeMesh(maxSegs, material) {
        const geo = new THREE.BufferGeometry();
        const pos = new THREE.BufferAttribute(new Float32Array(maxSegs * 8 * 3), 3);
        pos.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', pos);
        const nrm = new Float32Array(maxSegs * 8 * 3); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;      // (lit materials and the ray tracer want normals and uvs: these strokes are flat, so they just point up)
        geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        const uv = new Float32Array(maxSegs * 8 * 2);                // u runs along a stroke, v across it (0 at one edge, 1 at the other)
        for (let i = 0; i < maxSegs * 2; i++) uv.set([0, 1, 0, 0, 1, 0, 1, 1], i * 8);
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        const ix = new Uint16Array(maxSegs * 12);
        for (let i = 0; i < maxSegs * 2; i++) { const o = i * 4; ix.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6); }
        geo.setIndex(new THREE.BufferAttribute(ix, 1));
        const mesh = new THREE.Mesh(geo, material);
        mesh.frustumCulled = false;
        let seg = 0;
        const sm = {
            mesh,
            begin() { seg = 0; },
            add(pts, r, taper = null) {                                  // one stroke through a list of points (taper(t) = how wide it is, 0..1 along the stroke)
                for (let i = 0; i < pts.length - 1 && seg < maxSegs; i++, seg++) {
                    const ra = taper ? r * taper(i / (pts.length - 1)) : r, rb = taper ? r * taper((i + 1) / (pts.length - 1)) : r;
                    _a.copy(pts[i]); _b.copy(pts[i + 1]); _e.subVectors(_b, _a);
                    if (_e.lengthSq() < 1e-12) _e.set(0, 0, 1); else _e.normalize();
                    _u.crossVectors(_e, Math.abs(_e.y) > 0.9 ? _w.set(1, 0, 0) : _w.set(0, 1, 0)).normalize(); _w.crossVectors(_e, _u).normalize();
                    for (let q = 0; q < 2; q++) {
                        const p = q ? _w : _u, o = (seg * 2 + q) * 4;
                        pos.setXYZ(o, _a.x + p.x * ra, _a.y + p.y * ra, _a.z + p.z * ra);
                        pos.setXYZ(o + 1, _a.x - p.x * ra, _a.y - p.y * ra, _a.z - p.z * ra);
                        pos.setXYZ(o + 2, _b.x - p.x * rb, _b.y - p.y * rb, _b.z - p.z * rb);
                        pos.setXYZ(o + 3, _b.x + p.x * rb, _b.y + p.y * rb, _b.z + p.z * rb);
                    }
                }
            },
            end() { geo.setDrawRange(0, seg * 12); pos.needsUpdate = true; },
            dispose() { geo.dispose(); },
        };
        return sm;
    }
    function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; }
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

    function redrawArrow(mesh, tick) {                                   // tick changes ~6 times a second
        const sm = mesh.userData.sm, seed = mesh.userData.seed + tick * 7.13;
        let k = 0;
        const J = amt => hash(seed + (k++) * 1.91) * amt;
        sm.begin();
        const H = ARROW_LEN / 2;
        for (let pass = 0; pass < 2; pass++) {                           // the shaft is drawn twice, a hair apart, like going over a line again
            const pts = [];
            for (let i = 0; i <= 5; i++) pts.push(V3(J(0.012), J(0.012), -H + (ARROW_LEN * i) / 5 + J(0.01)));
            sm.add(pts, pass ? 0.0045 : 0.0065);
        }
        const tip = V3(J(0.006), J(0.006), H + 0.05);
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) sm.add([tip, V3(x * 0.035 + J(0.01), y * 0.035 + J(0.01), H - 0.035 + J(0.012))], 0.0065);   // the arrowhead
        for (const z0 of [-H + 0.04, -H + 0.12]) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) sm.add([V3(J(0.004), J(0.004), z0), V3(x * 0.03 + J(0.01), y * 0.03 + J(0.01), z0 - 0.06 + J(0.01))], 0.005);   // the feathers
        sm.end();
    }
    const sketched = new Set();
    let arrowSeed = 1;
    function makeArrow() {                               // lies along +Z with the point forward
        const sm = strokeMesh(24, lineMat);
        sm.mesh.userData.seed = arrowSeed++ * 5.77; sm.mesh.userData.sm = sm;
        redrawArrow(sm.mesh, 0);
        const g = new THREE.Group(); g.add(sm.mesh); g.userData.sketch = sm.mesh;
        sketched.add(sm.mesh);
        return g;
    }
    function disposeArrow(g) { scene.remove(g); const m = g.userData.sketch; if (m) { sketched.delete(m); m.userData.sm.dispose(); } }
    let boilClock = 0, boilTick = 0;


    /* ------------------------------------------------------------ the basketball hoop (orange marker lines on a tower wall)
       hoop = { wall: Vector3 (a point on the wall where the rim hangs), out: horizontal unit vector pointing away from the wall, rimY } */
    let hoopSm = null, hoopSwing = 0, hoopSeed = 7;
    const S = 1.9;                                                   // the tower is big, so the hoop is a bit bigger than a real one would be next to a ball
    const HOOP = { rimR: 0.2 * S, armLen: 0.5 * S, boardW: 0.5 * S, boardLo: -0.1 * S, boardHi: 0.55 * S };
    let hoopRim = null, hoopRight = null;
    if (hoop) {
        const out = hoop.out.clone().setY(0).normalize();
        hoopRight = new THREE.Vector3(0, 1, 0).cross(out).normalize();
        hoopRim = hoop.wall.clone().addScaledVector(out, HOOP.armLen); hoopRim.y = hoop.rimY;
        hoopSm = strokeMesh(170, lineMat); hoopSm.mesh.renderOrder = 5; scene.add(hoopSm.mesh);
        // solid bits so balls bounce off the backboard and the rim (they only touch balls and arrows)
        const R = phys.RAPIER, G = 0x01000040;
        const bx = Math.abs(out.x) > 0.5;
        phys.world.createCollider(R.ColliderDesc.cuboid(bx ? 0.03 : HOOP.boardW, (HOOP.boardHi - HOOP.boardLo) / 2, bx ? HOOP.boardW : 0.03)
            .setTranslation(hoop.wall.x + out.x * 0.1, hoop.rimY + (HOOP.boardHi + HOOP.boardLo) / 2, hoop.wall.z + out.z * 0.1).setRestitution(0.6).setCollisionGroups(G));
        for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2;
            phys.world.createCollider(R.ColliderDesc.ball(0.03).setTranslation(hoopRim.x + Math.cos(a) * HOOP.rimR * out.x + Math.sin(a) * HOOP.rimR * hoopRight.x + 0, hoopRim.y, hoopRim.z + Math.cos(a) * HOOP.rimR * out.z + Math.sin(a) * HOOP.rimR * hoopRight.z).setRestitution(0.5).setCollisionGroups(G));
        }
        hoop = { ...hoop, out };
    }
    function redrawHoop(tick) {
        if (!hoopSm) return;
        const seed = tick * 6.37 + hoopSeed, J = (k, a) => hash(seed + k * 1.93) * a;
        let k = 0;
        const out = hoop.out, P = (x, y, z) => V3(hoopRim.x + hoopRight.x * x + out.x * z, hoopRim.y + y, hoopRim.z + hoopRight.z * x + out.z * z);
        const sw = hoopSwing > 0 ? Math.sin(hoopSwing * 22) * hoopSwing * 0.12 : 0;
        hoopSm.begin();
        const zb = -HOOP.armLen + 0.1, w = HOOP.boardW;
        for (let pass = 0; pass < 2; pass++) {                       // each line is gone over twice
            const j = pass ? 0.012 : 0.008, r = pass ? 0.0075 : 0.0105;
            const c = [[-w, HOOP.boardLo], [w, HOOP.boardLo], [w, HOOP.boardHi], [-w, HOOP.boardHi], [-w, HOOP.boardLo]];
            hoopSm.add(c.map(([x, y]) => P(x + J(k++, j), y + J(k++, j), zb)), r);                           // backboard
            const s = [[-0.17 * S, 0.02 * S], [0.17 * S, 0.02 * S], [0.17 * S, 0.3 * S], [-0.17 * S, 0.3 * S], [-0.17 * S, 0.02 * S]];
            hoopSm.add(s.map(([x, y]) => P(x + J(k++, j), y + J(k++, j), zb)), r * 0.8);                    // target square
            const ring = []; for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2 + (pass ? 0.3 : 0); ring.push(P(Math.sin(a) * HOOP.rimR + J(k++, j), J(k++, j * 0.6), Math.cos(a) * HOOP.rimR + J(k++, j))); }
            hoopSm.add(ring, r * 1.15);                                                                       // the rim
            hoopSm.add([P(J(k++, j), 0, zb + 0.02), P(J(k++, j), 0, -HOOP.rimR)], r);                    // the arm holding the rim out
        }
        const strands = 9, depth = 0.34 * S;                              // the net: loose strands that cross like a real one
        for (let i = 0; i < strands; i++) {
            const a0 = (i / strands) * Math.PI * 2, a1 = ((i + 1.5) / strands) * Math.PI * 2;
            const top = P(Math.sin(a0) * HOOP.rimR, 0, Math.cos(a0) * HOOP.rimR), bot = P(Math.sin(a1) * HOOP.rimR * 0.55 + sw, -depth + J(k++, 0.015), Math.cos(a1) * HOOP.rimR * 0.55);
            const mid = P(Math.sin((a0 + a1) / 2) * HOOP.rimR * 0.85 + sw * 0.5 + J(k++, 0.01), -depth * 0.5, Math.cos((a0 + a1) / 2) * HOOP.rimR * 0.85);
            hoopSm.add([top, mid, bot], 0.0055);
        }
        for (const [yy, rr] of [[-0.12 * S, 0.8], [-0.24 * S, 0.65]]) {       // a couple of rings of cross-stitching
            const ring = []; for (let i = 0; i <= strands; i++) { const a = ((i + (yy < -0.2 * S ? 0.5 : 0)) / strands) * Math.PI * 2; ring.push(P(Math.sin(a) * HOOP.rimR * rr + sw * (yy < -0.2 * S ? 1 : 0.5) + J(k++, 0.01), yy + (i % 2 ? 0.03 : -0.03) * S + J(k++, 0.01), Math.cos(a) * HOOP.rimR * rr)); }
            hoopSm.add(ring, 0.0035);
        }
        hoopSm.end();
    }

    /* a "?" pops up over the hoop when a ball goes up through it from underneath */
    let qSm = null, qT = -1, qTick = -1;
    const Q_STROKES = [[[-0.17, 0.2], [-0.12, 0.34], [0, 0.4], [0.13, 0.35], [0.17, 0.22], [0.1, 0.1], [0, 0.0], [-0.02, -0.12]]];
    const Q_MARKS = [{ x: -0.2, y: 0.0, rot: 0.26, size: 1.0, delay: 0 }, { x: 0.22, y: 0.1, rot: -0.3, size: 0.8, delay: 0.12 }];      // two, leaning away from each other
    const popOf = u => u <= 0 ? 0 : u < 0.2 ? u / 0.2 * 1.25 : u < 0.35 ? 1.25 - (u - 0.2) / 0.15 * 0.25 : 1;
    const X_STROKES = [[[-0.15, 0.24], [-0.05, 0.12], [0.04, 0.0], [0.15, -0.13]], [[0.15, 0.24], [0.05, 0.11], [-0.04, 0.0], [-0.15, -0.14]]];     // a hand-drawn X (two crossing strokes)
    let markKind = 'q';
    function drawQ(seed, age, fade) {
        qSm.begin();
        let k = 0;
        for (const m of Q_MARKS) {
            const sc = m.size * popOf((age - m.delay) / 0.45) * fade, cs = Math.cos(m.rot), sn = Math.sin(m.rot);
            if (sc <= 0.01) continue;
            const place = (x, y, j) => {                                           // wobble, then scale, tilt and move into place
                x += hash(seed + k++ * 1.7) * j; y += hash(seed + k++ * 2.3) * j;
                x *= sc; y *= sc;
                return V3(m.x + x * cs - y * sn, m.y + x * sn + y * cs, 0);
            };
            for (let pass = 0; pass < 2; pass++) {
                const j = pass ? 0.02 : 0.012, r = (pass ? 0.011 : 0.016) * Math.max(0.6, sc);
                if (markKind === 'x') { for (const pts of X_STROKES) qSm.add(pts.map(([x, y]) => place(x, y, j)), r); continue; }
                for (const pts of Q_STROKES) qSm.add(pts.map(([x, y]) => place(x, y, j)), r);
                const dot = [[-0.035, -0.26], [0.035, -0.26], [0.035, -0.2], [-0.035, -0.2], [-0.035, -0.26]];            // the dot, a little scribbled square
                qSm.add(dot.map(([x, y]) => place(x, y, j)), r * 0.8);
            }
        }
        qSm.end();
    }
    if (hoop) { qSm = strokeMesh(60, lineMat); qSm.mesh.visible = false; qSm.mesh.renderOrder = 997; scene.add(qSm.mesh); }
    function updateQ(dt) {
        if (qT < 0) return;
        qT += dt;
        const L = 1.6, u = qT / L;
        if (u >= 1) { qT = -1; qSm.mesh.visible = false; return; }
        const tick = Math.floor(qT * 8);
        if (tick !== qTick) qTick = tick;
        drawQ(qTick * 3.7 + 11, qT, u > 0.78 ? Math.max(0, (1 - u) / 0.22) : 1);        // the marks pop in one after the other, then shrink away
        qSm.mesh.position.set(hoopRim.x, hoopRim.y + 0.8 * S + qT * 0.1, hoopRim.z);
        camera.getWorldQuaternion(qSm.mesh.quaternion);
        qSm.mesh.scale.setScalar(S * 0.8);
    }
    /* an arrow that flies through the hoop (either way) gets a pair of Xs */
    function checkArrowHoop(a, y0) {
        if (!hoopRim || a.hooped) return;
        const y1 = a.p.y;
        if ((y0 - hoopRim.y) * (y1 - hoopRim.y) > 0) return;               // did not cross the rim's height this step
        const u = (hoopRim.y - y0) / ((y1 - y0) || 1e-6);
        const cx = a.px0 + (a.p.x - a.px0) * u, cz = a.pz0 + (a.p.z - a.pz0) * u;
        if (Math.hypot(cx - hoopRim.x, cz - hoopRim.z) >= HOOP.rimR - 0.04) return;
        a.hooped = true; hoopSwing = Math.max(hoopSwing || 0, 0.45);
        qT = 0; qTick = -1; markKind = 'x'; qSm.mesh.visible = true;
    }
    function checkScore(b, t) {
        if (!hoopRim) return;
        const prev = b.prevY;
        b.prevY = t.y;
        if (prev === undefined || b.scoredAt && performance.now() - b.scoredAt < 2000) return;
        if (prev < hoopRim.y && t.y >= hoopRim.y && Math.hypot(t.x - hoopRim.x, t.z - hoopRim.z) < HOOP.rimR - 0.05) {     // up through it from below: a question mark
            b.scoredAt = performance.now(); hoopSwing = 0.5;
            qT = 0; qTick = -1; markKind = 'q'; qSm.mesh.visible = true;
            return;
        }
        if (prev > hoopRim.y && t.y <= hoopRim.y) {
            const dx = t.x - hoopRim.x, dz = t.z - hoopRim.z;
            if (Math.hypot(dx, dz) < HOOP.rimR - 0.05) {
                b.scoredAt = performance.now(); hoopSwing = 0.8;
                mp?.flashAt?.(_v.set(hoopRim.x, hoopRim.y + 0.05, hoopRim.z), 2.6);
            }
        }
    }

    /* ------------------------------------------------------------ everything in flight */
    const balls = [];                                    // { mesh, body, born, mine }
    const arrows = [];                                   // { mesh, p, v, stuck, age, mine }
    const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);

    function spawnBall(pos, vel, mine, egg = false) {
        sfx.play('ball_throw', mine ? {} : { at: pos });
        const mesh = makeBall(egg);
        mesh.position.copy(pos); scene.add(mesh);
        const body = phys.addBall(pos, vel, mine, BALL_R, headHit ? 0.12 : 1);        // (the arena's balls fly almost straight, like bullets)
        balls.push({ mesh, body, born: performance.now(), mine, egg, pv: vel.clone(), snow: !egg && getWeather?.()?.kind === 'snow' });
        while (balls.length > TOSS.maxBalls) removeBall(0);
    }
    function removeBall(i) {
        const b = balls[i];
        scene.remove(b.mesh); phys.removeBody(b.body);
        balls.splice(i, 1);
    }
    /* A cracked egg: a flat splat of white with a yolk (and a few drops round it) stuck where it hit, and bits of shell that fly off. */
    const splatWhite = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const splatYolk = new THREE.MeshStandardMaterial({ color: 0xffb81c, emissive: 0x4a2a00, roughness: 0.25, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const discGeo = new THREE.CircleGeometry(1, 16), shellGeo = new THREE.BoxGeometry(0.035, 0.004, 0.028);
    const splats2 = [], shells = [];                    // cracked egg splats, flying shell bits
    /* The splat is a patch of mesh draped over whatever it hit: every point of it is dropped onto the real surface, runs up into a corner
       where two walls meet, and wraps over the edge of a ledge or a block. On a wall it also drips down. */
    const _drU = new THREE.Vector3(), _drV = new THREE.Vector3(), _drO = new THREE.Vector3(), _drD = new THREE.Vector3(), _drT = new THREE.Vector3(), _drN = new THREE.Vector3(), _drS = new THREE.Vector3();
    let dFlat = false;
    const LIFT = 0.008, _eu0 = new THREE.Vector3(), _ev0 = new THREE.Vector3();
    function drape(at, n, u, v, x, y, out) {              // where the point (x, y) of the flat splat ends up on the real surface: out = world point; returns false if there is no surface there
        _drT.copy(at).addScaledVector(u, x).addScaledVector(v, y);                     // the spot on the flat plane
        if (dFlat) { out.copy(_drT).addScaledVector(n, LIFT); return true; }            // on something movable: no draping, just a flat splat
        const len = Math.hypot(x, y);
        const face = (h, from) => { _drN.set(h.normal?.x ?? n.x, h.normal?.y ?? n.y, h.normal?.z ?? n.z); if (_drN.dot(_drS.copy(from).sub(_drT)) < 0 && _drN.dot(_drD) > 0) _drN.negate(); return _drN; };
        if (len > 1e-4) {
            _drO.copy(at).addScaledVector(n, 0.05); _drD.copy(_drT).addScaledVector(n, 0.05).sub(_drO).normalize();           // sideways, along the surface: a wall in the way (an inside corner)
            const h = phys.castSurface(_drO, _drD, len);
            if (h && !h.item && h.dist > 0.004) { _drN.set(h.normal?.x ?? -_drD.x, h.normal?.y ?? -_drD.y, h.normal?.z ?? -_drD.z); if (_drN.dot(_drD) > 0) _drN.negate(); out.set(h.point.x, h.point.y, h.point.z).addScaledVector(_drN, LIFT); return true; }
        }
        _drO.copy(_drT).addScaledVector(n, 0.2); _drD.copy(n).negate();                                            // straight down onto it
        let h = phys.castSurface(_drO, _drD, 0.45);
        if (h && !h.item && h.dist > 0.02) { _drN.set(h.normal?.x ?? n.x, h.normal?.y ?? n.y, h.normal?.z ?? n.z); if (_drN.dot(n) < 0) _drN.negate(); out.set(h.point.x, h.point.y, h.point.z).addScaledVector(_drN, LIFT); return true; }
        if (len > 1e-4) {                                                                                       // off the edge of the surface: wrap over it and down the side
            _drO.copy(_drT).addScaledVector(n, -0.05); _drD.copy(_drT).sub(at).normalize().negate();
            h = phys.castSurface(_drO, _drD, len + 0.1);
            if (h && h.normal && !h.item) {
                const nw = _drN.set(h.normal.x, h.normal.y, h.normal.z); if (nw.dot(_drD) > 0) nw.negate();
                const over = h.dist;                                                                            // how far past the edge this point wanted to be
                _drS.copy(n).negate().addScaledVector(nw, n.clone().negate().dot(nw) * -1);                      // "down" along the side wall
                if (_drS.lengthSq() > 1e-6) _drS.normalize();
                out.set(h.point.x, h.point.y, h.point.z).addScaledVector(_drS, Math.min(over, 0.2)).addScaledVector(nw, LIFT); return true;
            }
        }
        return false;
    }
    function patch(g, at, n, u, v, cx, cy, radiusAt, rings, segs, mat, lift = 0) {
        const pos = [], idx = [], tmp = new THREE.Vector3();
        const ok0 = drape(at, n, u, v, cx, cy, tmp); if (!ok0) return;
        pos.push(tmp.x - at.x, tmp.y - at.y, tmp.z - at.z);
        for (let r = 1; r <= rings; r++) for (let s = 0; s < segs; s++) {
            const th = s / segs * Math.PI * 2, rad = radiusAt(th) * r / rings;
            if (drape(at, n, u, v, cx + Math.cos(th) * rad, cy + Math.sin(th) * rad, tmp)) pos.push(tmp.x - at.x, tmp.y - at.y, tmp.z - at.z);
            else { const prev = r === 1 ? 0 : 1 + (r - 2) * segs + s; pos.push(pos[prev * 3], pos[prev * 3 + 1], pos[prev * 3 + 2]); }      // no surface here: stay at the inner edge
        }
        for (let s = 0; s < segs; s++) { const a = 1 + s, b = 1 + (s + 1) % segs; idx.push(0, a, b); }
        for (let r = 1; r < rings; r++) for (let s = 0; s < segs; s++) {
            const a = 1 + (r - 1) * segs + s, b = 1 + (r - 1) * segs + (s + 1) % segs, c = 1 + r * segs + s, d = 1 + r * segs + (s + 1) % segs;
            idx.push(a, c, b, b, c, d);
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
        if (lift) { const nn = geo.attributes.normal, pp = geo.attributes.position; for (let i = 0; i < pp.count; i++) pp.setXYZ(i, pp.getX(i) + nn.getX(i) * lift, pp.getY(i) + nn.getY(i) * lift, pp.getZ(i) + nn.getZ(i) * lift); }
        const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.raycast = () => {}; g.add(m);
    }
    /* (re)build a splat's patches. On a wall the egg slowly runs: a thin trail of white stays behind and the yolk creeps down it. */
    function buildSplat(s) {
        const { pop, at, n, u, v, base, p1, p2, onWall, down, satellites } = s;
        dFlat = !!s.flat;
        for (const m of [...pop.children]) { pop.remove(m); m.geometry.dispose(); }
        const dd = Math.atan2(down.y, down.x), slid = s.slid;
        const white = th => {
            let d = th - dd; d = Math.atan2(Math.sin(d), Math.cos(d));
            return base * (1 + 0.14 * Math.sin(3 * th + p1) + 0.07 * Math.sin(5 * th + p2)) + (onWall ? (0.08 + slid) * Math.exp(-d * d / (0.05 + 0.5 / (1 + slid * 25))) : 0);
        };
        patch(pop, at, n, u, v, 0, 0, white, onWall ? 12 : 6, 26, splatWhite, 0);
        for (const sa of satellites) patch(pop, at, n, u, v, sa.x, sa.y, th => sa.r * (1 + 0.25 * Math.sin(3 * th + sa.ph)), 2, 9, splatWhite, 0.0002);
        const yx = down.x * slid * 0.8, yy = down.y * slid * 0.8;
        patch(pop, at, n, u, v, s.yo.x + yx, s.yo.y + yy, th => s.ry * (1 + 0.08 * Math.sin(2 * th + p1)), 3, 14, splatYolk, 0.0006);
    }
    function crackEgg(at0, n0) {                         // at = where the egg met the surface, n = the way the surface faces
        sfx.play('egg_crack', { at: at0 });
        const rr = Math.random;
        const at = at0.clone(), n = n0.clone().normalize();
        const h = phys.castSurface(_drO.copy(at).addScaledVector(n, 0.15), _drD.copy(n).negate(), 0.4);        // find the real surface under the egg
        let item = null;
        if (h && h.normal) { at.set(h.point.x, h.point.y, h.point.z); n.set(h.normal.x, h.normal.y, h.normal.z); if (n.dot(n0) < 0) n.negate(); item = h.item || null; }
        let nearMovable = !!item || !h;                                                                    // is anything movable (a chair, a prop) right there? then no splat
        if (!nearMovable) {
            const o = _drO.copy(at).addScaledVector(n, 0.12);
            for (let k = 0; k < 8 && !nearMovable; k++) { const a = k / 8 * Math.PI * 2; _drD.set(0, 0, 0).addScaledVector(n.y > 0.9 || n.y < -0.9 ? _eu0.set(1, 0, 0) : _eu0.set(0, 1, 0), Math.cos(a)).addScaledVector(_ev0.crossVectors(n, _eu0).normalize(), Math.sin(a)).addScaledVector(n, -0.35).normalize(); const q = phys.castSurface(o, _drD, 0.4); if (q?.item) nearMovable = true; }
            const q2 = phys.castSurface(o, _drD.copy(n).negate(), 0.5); if (q2?.item) nearMovable = true;
        }
        const flat = nearMovable; if (flat && !h) { at.copy(at0); n.copy(n0).normalize(); }                      // (on or beside something movable: a flat splat where it hit, not draped)                                                        // an egg that lands on something movable (or nothing solid) just bursts: no splat
        const ref = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        const u = new THREE.Vector3().crossVectors(ref, n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
        const onWall = Math.abs(n.y) < 0.6 && !flat;                                                       // (only a fixed wall lets it run; on something that moves it rides along)
        const dl = Math.hypot(u.y, v.y) || 1, down = { x: -u.y / dl, y: -v.y / dl };                       // the way "down" points in the splat's own plane
        const satellites = []; for (let k = 0; k < 4; k++) { const a = rr() * 6.28, d = 0.1 + rr() * 0.07; satellites.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.012 + rr() * 0.022, ph: rr() * 6 }); }
        const root = new THREE.Group(), pop = new THREE.Group(); root.add(pop);
        root.position.copy(at); scene.add(root);
        const s = { g: root, pop, at, n, u, v, base: 0.11 + rr() * 0.03, p1: rr() * 6.28, p2: rr() * 6.28, onWall, down, satellites, yo: { x: (rr() - 0.5) * 0.03, y: (rr() - 0.5) * 0.03 }, ry: 0.034 + rr() * 0.008, slid: 0, built: 0, age: 0, flat };
        buildSplat(s);
        splats2.push(s);
        while (splats2.length > 28) { const o = splats2.shift(); scene.remove(o.g); o.pop.children.forEach(q => q.geometry?.dispose()); }
        eggShells(at, n);
    }
    function eggShells(at, n) {
        const rr = Math.random;
        for (let k = 0; k < 7; k++) {
            const m = new THREE.Mesh(shellGeo, eggMat); m.position.copy(at).addScaledVector(n, 0.03);
            const v = new THREE.Vector3((rr() - 0.5) * 3, (rr() - 0.5) * 3, (rr() - 0.5) * 3).addScaledVector(n, 1.5 + rr() * 2.5);
            m.rotation.set(rr() * 6, rr() * 6, rr() * 6); scene.add(m); shells.push({ m, v, age: 0, life: 0.7 + rr() * 0.5, spin: new THREE.Vector3(rr() * 12, rr() * 12, rr() * 12) });
        }
    }
    function updateEggs(dt) {
        for (let i = shells.length - 1; i >= 0; i--) {
            const s = shells[i]; s.age += dt;
            if (s.age > s.life) { scene.remove(s.m); shells.splice(i, 1); continue; }
            s.v.y -= 9 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt;
            s.m.scale.setScalar(Math.min(1, (s.life - s.age) / 0.25));
        }
        for (let i = splats2.length - 1; i >= 0; i--) {
            const s = splats2[i]; s.age += dt;
            if (s.age > 9) { s.g.parent?.remove(s.g); s.pop.children.forEach(q => q.geometry?.dispose()); splats2.splice(i, 1); continue; }
            if (s.onWall) {                                                                                 // it creeps down the wall, slower and slower
                s.slid = 0.3 * (1 - Math.exp(-s.age / 4));
                if (s.slid - s.built > 0.012 && s.age < 7.5) { s.built = s.slid; buildSplat(s); }
            }
            const k = s.age > 7.5 ? Math.max(0, (9 - s.age) / 1.5) : Math.min(1, s.age / 0.08 + 0.3);   // pops on, dries up at the end
            s.pop.scale.setScalar(k);
        }
    }
    const _en = new THREE.Vector3(), _ec = new THREE.Vector3();
    function checkEggCrack(b, t, lv) {                  // a sudden change in an egg's motion means it hit something
        _en.set(lv.x - b.pv.x, lv.y - b.pv.y, lv.z - b.pv.z);
        const hit = _en.length() > 3.2 && performance.now() - b.born > 60;
        if (hit) { _en.normalize(); _ec.set(t.x, t.y, t.z).addScaledVector(_en, -BALL_R); crackEgg(_ec, _en); }
        else b.pv.set(lv.x, lv.y, lv.z);
        return hit;
    }
    function spawnArrow(pos, vel, mine, tie = mine ? (mp?.myTie ?? -1) : -1) {
        sfx.play('arrow_shoot', mine ? {} : { at: pos });
        const mesh = makeArrow();
        mesh.position.copy(pos); scene.add(mesh);
        arrows.push({ mesh, p: pos.clone(), v: vel.clone(), stuck: false, age: 0, mine, y0: pos.y, from: pos.clone(), tie });
        orient(arrows[arrows.length - 1]);
        while (arrows.length > 24) { disposeArrow(arrows[0].mesh); arrows.shift(); }
    }
    function orient(a) {
        _d.copy(a.v).normalize();
        a.mesh.quaternion.setFromUnitVectors(_z, _d);
        a.mesh.position.copy(a.p).addScaledVector(_d, -ARROW_LEN * 0.2);     // (the point leads; the middle follows)
    }


    /* ------------------------------------------------------------ fireworks and splashes, drawn as the same wobbly marker strokes */
    const bursts = [];
    const sprayMat = c => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, fog: false });
    /* fireworks glow: in a photo they are truly emissive surfaces for the ray tracer (so they light the museum a little);
       live they just show their colour. */
    const fwMats = new Set();
    let fwGlow = 1;
    /* lightsaber look: a white-hot core, then the firework's own colour, fading out softly at the edges. The picture goes across the
       width of the stroke as the emission, and a matching see-through fade. (Cached per colour.) */
    const saberTex = new Map();
    function saberMaps(c) {
        if (saberTex.has(c)) return saberTex.get(c);
        const col = new THREE.Color(c).convertLinearToSRGB(), R = Math.round(col.r * 255), G = Math.round(col.g * 255), B = Math.round(col.b * 255);
        const N = 64, mk = () => { const cv = document.createElement('canvas'); cv.width = 4; cv.height = N; return cv; };
        const ce = mk(), ca = mk(), ge = ce.getContext('2d'), ga = ca.getContext('2d');
        const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        for (let y = 0; y < N; y++) {
            const t = Math.abs((y + 0.5) / N - 0.5) * 2;                  // 0 at the middle of the stroke, 1 at its edge
            const white = 1 - sm(0.05, 0.2, t), fade = 1 - sm(0.6, 1, t);
            const e = [R, G, B].map(v => Math.round((v * 0.95 + (255 - v * 0.95) * white) * (0.25 + 0.75 * fade)));     // colour in the halo, white in the middle
            ge.fillStyle = `rgb(${e[0]},${e[1]},${e[2]})`; ge.fillRect(0, y, 4, 1);
            const a = Math.round(255 * (1 - sm(0.55, 1, t))); ga.fillStyle = `rgb(${a},${a},${a})`; ga.fillRect(0, y, 4, 1);
        }
        const te = new THREE.CanvasTexture(ce); te.colorSpace = THREE.SRGBColorSpace;
        const ta = new THREE.CanvasTexture(ca);
        const out = { emissive: te, alpha: ta }; saberTex.set(c, out); return out;
    }
    const fwMat = c => {
        const { emissive, alpha } = saberMaps(c);
        const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: emissive, alphaMap: alpha, alphaTest: 0.1, emissiveIntensity: fwGlow, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, fog: false });
        fwMats.add(m); return m;
    };
    function setPhotoGlow(on) { fwGlow = on ? 4 : 1; for (const m of fwMats) m.emissiveIntensity = fwGlow; }
    const FW_N = 40, FW_LIFE = 3.2, FW_TRAIL = 1.1, FW_SPARKS = 14;
    /* a firework takes its colours from the tie its shooter is wearing (no tie: the usual orange) */
    const FW_COLORS = [
        [0xff5fa2, 0xffd23f, 0x6ee7b7, 0x7cc6ff],      // candy
        [0xf8a8bc, 0x9fdcc0],                          // paper doll
        [0x3fae5e, 0xe02b2b, 0xffd23f],                // christmas tree
        [0xffb81c, 0xffe066],                          // egg
        [0xe02b2b, 0xff8a3d, 0xffd23f],                // pepper
        [0x1f3dff, 0x2d8cff, 0x00c2ff],                // blue
        [0xd9a08a, 0xf1d7a0, 0x94887e],                // window
        [0xd01f29, 0xff6b7a],                          // paisley
        [0x74bfbd, 0x1c6d79, 0xd66948, 0xf1c275],      // rainbow
    ];
    /* fireworks: long stringy trails, like the water spilling from the tower - every spark flies out, slows and falls,
       leaving a wobbly marker line behind it that shortens away at the end. */
    /* the rainbow tie's firework is a rainbow: four bands in the tie's colours sweep out into an arch that faces whoever is looking, hang there, sag a little and fade from both ends */
    const RB_COLS = [0xd66948, 0xf1c275, 0x74bfbd, 0x1c6d79];            // (outside to inside)
    const RB_R = 13, RB_N = 34;
    function rainbowFirework(p) {
        onFirework?.(p, RB_COLS); sfx.play('firework_rainbow', { at: p, near: 60 });
        const meshes = RB_COLS.map(c => { const s = strokeMesh(RB_N * 2 + 8, fwMat(c)); s.mesh.renderOrder = 997; s.mesh.raycast = () => {}; scene.add(s.mesh); return s; });
        const toC = V3(p.x - camera.position.x, 0, p.z - camera.position.z); if (toC.lengthSq() < 1e-4) toC.set(0, 0, -1); toC.normalize();
        bursts.push({ rb: true, meshes, right: V3(toC.z, 0, -toC.x), parts: [], sparks: [], age: 0, life: 3.4, centre: V3(p.x, p.y, p.z), seed: Math.random() * 100 });
    }
    const _rbp = new THREE.Vector3();
    function rainbowDraw(b, r, wob) {
        const t = b.age, grow = Math.min(1, t / 0.6), ease = 1 - Math.pow(1 - grow, 3), fade = Math.min(1, Math.max(0, (b.life - t) / 1.2));
        const ext = Math.PI / 2 * ease * fade;                       // how much of the half circle is drawn, out from the top in both directions
        if (ext < 0.02) return;
        const R = RB_R * (0.75 + 0.25 * ease), sag = 0.9 * Math.max(0, t - 1) ** 2;
        b.meshes.forEach((m, k) => {
            const Rk = R * (1 - k * 0.1);
            for (let pass = 0; pass < 2; pass++) {
                const amp = r * (pass ? 0.9 : 0.4), pts = [];
                for (let i = 0; i <= RB_N; i++) {
                    const th = Math.PI / 2 - ext + (2 * ext * i) / RB_N, ph = b.seed + k * 5.3 + pass * 7.1 + wob * 3.1 + i * 12.9898;
                    _rbp.copy(b.centre).addScaledVector(b.right, Math.cos(th) * Rk);
                    _rbp.y += Math.sin(th) * Rk - R * 0.3 - sag * (1 - Math.abs(Math.cos(th)) * 0.6);
                    pts.push(_rbp.clone().add(V3(Math.sin(ph) * amp, Math.sin(ph * 1.7 + 2) * amp, Math.sin(ph * 2.3 + 5) * amp)));
                }
                m.add(pts, r * (pass ? 2.4 : 3.6), u => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0.04, u))), 0.45));
            }
        });
    }
    /* the cake tie's fireworks are one solid colour each, a different one every time (picked from where it bursts, so everybody sees the same colour) */
    const CAKE_COLORS = [0xe02b2b, 0x98e6c0, 0x2d8cff, 0xff8fb8, 0xffd23f, 0xa77bff, 0xff8a3d, 0x3fd0c9, 0xa8e05f, 0xff5fa2];
    const cakeColor = p => { let h = Math.imul(Math.round(p.x * 10) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(p.y * 10) ^ 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(Math.round(p.z * 10) | 1, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; return CAKE_COLORS[(h >>> 0) % CAKE_COLORS.length]; };
    function firework(p, tie = -1, colsOverride = null) {
        if (tie === 8 && !colsOverride) { rainbowFirework(p); return; }
        const cols = colsOverride || (tie === 9 ? [cakeColor(p)] : FW_COLORS[tie]) || [LINE_ORANGE, 0xffe49f];
        sfx.play('firework', { at: p, near: 60 });
        onFirework?.(p, cols);
        const meshes = cols.map(c => { const s = strokeMesh(FW_N * 70 + 400, fwMat(c)); s.mesh.renderOrder = 997; s.mesh.raycast = () => {}; scene.add(s.mesh); return s; });
        const parts = [];
        for (let i = 0; i < FW_N; i++) {
            const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = 10 + Math.random() * 12;
            parts.push({ v: V3(r * Math.cos(th) * sp, u * sp, r * Math.sin(th) * sp), q: V3(p.x, p.y, p.z), hist: [], c: i % cols.length, dead: false, life: 1.0 + Math.random() * 0.9, seed: Math.random() * 100 });
        }
        bursts.push({ fw: true, parts, meshes, sparks: [], sparkN: 0, age: 0, last: -1, life: FW_LIFE, centre: V3(p.x, p.y, p.z), seed: Math.random() * 100 });
    }
    const _sp0 = new THREE.Vector3(), _spd = new THREE.Vector3();
    const taperFw = t => Math.pow(t, 0.9);                            // tapers to nothing at the tail, full at the head
    function updateBursts(dt) {
        for (let i = bursts.length - 1; i >= 0; i--) {
            const b = bursts[i]; b.age += dt;
            const dist = camera.position.distanceTo(b.centre);
            const r = Math.max(0.035, dist * 0.004);          // thick enough to read from far away
            const wob = Math.floor(b.age * 10);
            for (const m of b.meshes) m.begin();
            if (b.rb) rainbowDraw(b, r, wob);
            for (const [k, s] of b.parts.entries()) {
                const v = s.v;
                if (!s.dead) {
                    v.multiplyScalar(Math.pow(0.45, dt)); v.y -= 9 * dt;
                    if (b.age > s.life) s.dead = true;                          // this spark has burned out: its trail now shortens away
                    _sp0.copy(s.q);
                    s.q.addScaledVector(v, dt);
                    if (b.sparkN < FW_SPARKS && b.age < 2.4) {                  // close enough to hit the museum (or anything solid)? it throws sparks
                        const len = _sp0.distanceTo(s.q);
                        if (len > 1e-3) {
                            _spd.subVectors(s.q, _sp0).divideScalar(len);
                            const hit = phys.castShot(_sp0, _spd, len);
                            if (hit) {
                                s.dead = true; s.q.set(hit.point.x, hit.point.y, hit.point.z); b.sparkN++;
                                const n = hit.normal ? V3(hit.normal.x, hit.normal.y, hit.normal.z) : V3(0, 1, 0);
                                for (let q = 0; q < 7; q++) {
                                    const sv = n.clone().multiplyScalar(2 + Math.random() * 4).add(V3((Math.random() - 0.5) * 6, Math.random() * 2.5, (Math.random() - 0.5) * 6));
                                    b.sparks.push({ q: s.q.clone().addScaledVector(n, 0.05), v: sv, c: s.c, age: 0, life: 0.45 + Math.random() * 0.5 });
                                }
                            }
                        }
                    }
                    if (b.age - (s.t ?? -1) > 0.035) { s.hist.push({ q: s.q.clone(), t: b.age }); s.t = b.age; }
                }
                while (s.hist.length && b.age - s.hist[0].t > FW_TRAIL) s.hist.shift();      // the far end of the string fades away
                if (s.hist.length < 2) continue;
                // a plain arc down the way the spark flew, drawn twice with a little hand-drawn jitter like the arrows
                const m = Math.min(1, s.hist.length / 9);                      // as the trail runs out it thins into the spark and vanishes
                for (let pass = 0; pass < 2; pass++) {
                    const amp = r * (pass ? 0.9 : 0.5);
                    const pts = s.hist.map((h, j) => {
                        const ph = s.seed + pass * 7.1 + wob * 3.1 + j * 12.9898;
                        return h.q.clone().add(V3(Math.sin(ph) * amp, Math.sin(ph * 1.7 + 2) * amp, Math.sin(ph * 2.3 + 5) * amp));
                    });
                    pts.push(s.q.clone());
                    b.meshes[s.c].add(pts, r * (pass ? 1.5 : 2.2) * m, taperFw);
                }
            }
            for (let j = b.sparks.length - 1; j >= 0; j--) {                      // the little sparks: short bright dashes that bounce off and fall
                const sp = b.sparks[j]; sp.age += dt;
                if (sp.age > sp.life) { b.sparks.splice(j, 1); continue; }
                sp.v.y -= 9 * dt; sp.q.addScaledVector(sp.v, dt);
                const tail = sp.q.clone().addScaledVector(sp.v, -0.06);
                b.meshes[sp.c].add([sp.q, tail], r * 1.5);
            }
            for (const m of b.meshes) m.end();
            
            if (b.age > b.life + 0.2) { for (const m of b.meshes) { scene.remove(m.mesh); m.dispose(); m.mesh.material.dispose(); } bursts.splice(i, 1); }
        }
    }
    /* Water gushing out of the tower where an arrow hit: drops pour out for a while and really fall: they hit the tower, the
       mountain and the ground, bounce, and tumble on down the slope. Each drop is drawn as a short wobbly marker line. */
    const waters = [];
    const WATER_FLOW = 5.5, WATER_LIFE = 9, WATER_DROP_LIFE = 4.5, WATER_RATE = 22, WATER_MAX = 320;
    const _wd = new THREE.Vector3(), _wp = new THREE.Vector3();
    function waterSplash(hit, dir) {
        sfx.play('water_splash', { at: hit.point });
        const out = V3(-dir.x, 0, -dir.z); if (out.lengthSq() < 1e-6) out.set(1, 0, 0); out.normalize();     // back the way the arrow came
        const streams = [];
        for (let i = 0; i < 4; i++) {
            const ang = (i - 1.5) * 0.35 + (Math.random() - 0.5) * 0.15, sp = 4 + Math.random() * 3;
            const v = V3(out.x * Math.cos(ang) - out.z * Math.sin(ang), 0, out.x * Math.sin(ang) + out.z * Math.cos(ang)).multiplyScalar(sp);
            v.y = 0.5 + Math.random() * 2.5;
            streams.push({ v, acc: Math.random() });
        }
        const main = strokeMesh(WATER_MAX * 10, sprayMat(LINE_BLUE)), pale = strokeMesh(WATER_MAX * 10, sprayMat(0xbfe6ff));
        for (const s of [main, pale]) { s.mesh.renderOrder = 997; s.mesh.raycast = () => {}; scene.add(s.mesh); }
        waters.push({ p0: V3(hit.point.x, hit.point.y, hit.point.z), streams, drops: [], main, pale, age: 0 });
    }
    function updateWaters(dt) {
        for (let i = waters.length - 1; i >= 0; i--) {
            const w = waters[i]; w.age += dt;
            if (w.age < WATER_FLOW) for (const s of w.streams) {                     // new drops leave the hole
                s.acc += dt * WATER_RATE;
                while (s.acc >= 1) {
                    s.acc -= 1;
                    if (w.drops.length >= WATER_MAX) continue;
                    const j = () => (Math.random() - 0.5) * 0.8;
                    w.drops.push({ q: w.p0.clone(), v: s.v.clone().add(V3(j(), j() * 0.6, j())), hist: [], age: 0, bounces: 0, seed: Math.random() * 100 });
                }
            }
            const dist = camera.position.distanceTo(w.p0), r = Math.max(0.025, dist * 0.0018);
            const wob = Math.floor(w.age * 10);
            w.main.begin(); w.pale.begin();
            for (let k = w.drops.length - 1; k >= 0; k--) {
                const d = w.drops[k]; d.age += dt;
                if (d.age > WATER_DROP_LIFE || d.bounces > 10 || d.q.y < w.p0.y - 150) { w.drops.splice(k, 1); continue; }
                d.v.y -= 9.8 * dt;
                const sp = d.v.length(), len = sp * dt;
                if (len > 1e-4) {
                    _wd.copy(d.v).divideScalar(sp);
                    const hit = phys.castShot(d.q, _wd, len + 0.03);
                    if (hit && hit.normal && hit.tag !== 'tower') {                       // (it runs down the tower without bouncing off it; only the mountain and the ground throw it back)
                        // splash off whatever it met: a bounce that loses some speed, then it carries on down the slope
                        const n = _wp.set(hit.normal.x, hit.normal.y, hit.normal.z);
                        const vn = d.v.dot(n);
                        if (vn < 0) d.v.addScaledVector(n, -(1 + 0.35) * vn).multiplyScalar(0.9);
                        d.q.set(hit.point.x, hit.point.y, hit.point.z).addScaledVector(n, 0.04);
                        d.bounces++;
                    } else d.q.addScaledVector(d.v, dt);
                } else d.q.addScaledVector(d.v, dt);
                d.hist.push({ q: d.q.clone(), t: w.age });
                while (d.hist.length && w.age - d.hist[0].t > 0.3) d.hist.shift();
                if (d.hist.length < 2) continue;
                const pts = [], pts2 = [];
                d.hist.forEach((h, j) => {
                    const jx = hash(d.seed + wob * 3.1 + j * 1.7) * 0.05, jy = hash(d.seed + wob * 5.3 + j * 2.9) * 0.05;
                    pts.push(h.q.clone().add(V3(jx, jy, -jx)));
                    pts2.push(h.q.clone().add(V3(-jy * 1.6, jx * 1.6, jy)));
                });
                w.main.add(pts, r); w.pale.add(pts2, r * 0.55);
            }
            w.main.end(); w.pale.end();
            const o = Math.min(1, (WATER_LIFE - w.age) / 0.5);
            w.main.mesh.material.opacity = w.pale.mesh.material.opacity = Math.max(0, o);
            if (w.age > WATER_LIFE || (w.age > WATER_FLOW && !w.drops.length)) { for (const s of [w.main, w.pale]) { scene.remove(s.mesh); s.dispose(); s.mesh.material.dispose(); } waters.splice(i, 1); }
        }
    }

    /* ------------------------------------------------------------ BONK: a doodle where someone got hit */
    const splatTex = (() => {
        const c = document.createElement('canvas'); c.width = 256; c.height = 160;
        const g = c.getContext('2d');
        g.translate(128, 80);
        g.fillStyle = '#ffe49f'; g.strokeStyle = '#1c1814'; g.lineWidth = 7; g.lineJoin = 'round';
        g.beginPath();
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 54 : 78; g.lineTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.95); }
        g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#1c1814'; g.font = '44px "Damsterdam", "Averia Serif Libre", Georgia, cursive'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('BONK', 0, 4);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        return t;
    })();
    /* getting hit: the screen flashes red, like the white flash of a photo */
    function redFlash() {
        const fl = document.getElementById('hit-flash') || Object.assign(document.body.appendChild(document.createElement('div')), { id: 'hit-flash' });
        fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
        navigator.vibrate?.(40);
    }
    const splats = [];
    function splat(p) {
        const mat = new THREE.SpriteMaterial({ map: splatTex, transparent: true, depthTest: false, toneMapped: false });
        const s = new THREE.Sprite(mat);
        s.scale.set(0.8, 0.5, 1); s.position.set(p[0], p[1] + 0.3, p[2]); s.renderOrder = 998;
        s.raycast = () => {};
        scene.add(s); splats.push({ s, age: 0 });
    }

    /* ------------------------------------------------------------ throwing a ball */
    let ballCool = 0;
    function throwBall() {
        if (ballCool > 0) return;
        ballCool = TOSS.ballCooldown;
        camera.getWorldDirection(_d);
        const pos = camera.position.clone().addScaledVector(_d, 0.55); pos.y -= 0.12;
        const vel = _d.clone().multiplyScalar(headHit ? 60 : TOSS.ballSpeed); vel.y += headHit ? 0.3 : 1.8;      // (the arena: much faster, more like a gun)
        spawnBall(pos, vel, true, mp?.myTie === EGG_TIE);          // an egg tie wearer throws eggs
        mp?.sendToss('ball', [pos.x, pos.y, pos.z], [vel.x, vel.y, vel.z]);
    }

    /* ------------------------------------------------------------ the bow */
    const bow = new THREE.Group();
    bow.visible = false;
    {
        const bowSm = strokeMesh(40, lineMat);                       // the bow itself: two wobbly strokes for the limb, one for the string
        bowSm.mesh.userData.seed = 91.3;
        bow.userData.sm = bowSm; bow.add(bowSm.mesh);
        const drawnArrow = makeArrow();
        drawnArrow.rotation.y = Math.PI;                              // (the point faces forward, which is -Z for a camera)
        drawnArrow.position.z = 0.04 - ARROW_LEN / 2;
        bow.userData.arrow = drawnArrow;
        bow.add(drawnArrow);
        bow.position.set(0.24, -0.17, -0.5); bow.scale.setScalar(0.6);
        if (!camera.parent) scene.add(camera);
        camera.add(bow);
    }
    let bowPull = 0.04;
    function redrawBow(tick) {
        const sm = bow.userData.sm, seed = sm.mesh.userData.seed + tick * 3.7;
        let k = 0;
        const J = amt => hash(seed + (k++) * 1.37) * amt;
        sm.begin();
        const curve = new THREE.QuadraticBezierCurve3(V3(0, 0.36, 0), V3(0, 0, -0.26), V3(0, -0.36, 0));
        for (let pass = 0; pass < 2; pass++) {
            const pts = curve.getPoints(10).map(p => p.add(V3(J(0.012), J(0.012), J(0.012))));
            sm.add(pts, pass ? 0.008 : 0.012);
        }
        sm.add([V3(J(0.004), 0.36, 0), V3(J(0.006), J(0.004), bowPull), V3(J(0.004), -0.36, 0)], 0.006);
        sm.end();
    }
    redrawBow(0);
    const meter = document.createElement('div');
    meter.id = 'draw-meter'; meter.className = 'hidden'; meter.innerHTML = '<i></i>';
    const style = document.createElement('style');
    style.textContent = `
    #draw-meter { position: fixed; left: 50%; top: calc(50% + 34px); z-index: 12; width: 120px; height: 12px; margin-left: -60px; background: var(--paper, #fff3cf); border: 2.5px solid var(--ink, #1c1814); border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 2px 3px 0 var(--ink, #1c1814); overflow: hidden; pointer-events: none; }
    #draw-meter.hidden { display: none; }
    #draw-meter i { display: block; height: 100%; width: 0; background: var(--orange, #FF6031); }
    body.photo-on #draw-meter, body.album-on #draw-meter { display: none !important; }`;
    document.head.append(style, meter);

    const _up = new THREE.Vector3(0, 1, 0), _cn = new THREE.Vector3(), _sp2 = new THREE.Vector3(), _fd = new THREE.Vector3(), _xp = new THREE.Vector3();
    /* The umbrella (arena): held up over your head it stops what comes down on you; held out in front (Shift) it stops what comes at your face.
       Each is a flat round disc: a shot that crosses the disc is stopped. */
    function umbrellaBlocks(a, b) {
        const u = shield?.(); if (!u) return false;
        const hy = player.pos.y + 0.5;                                          // over your head
        if ((a.y - hy) * (b.y - hy) <= 0 && a.y !== b.y) {
            const t = (hy - a.y) / (b.y - a.y), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
            if (Math.hypot(x - player.pos.x, z - player.pos.z) < 0.9) return true;
        }
        if (u.front) {                                                           // out in front, where you are looking
            camera.getWorldDirection(_fd);
            _cn.set(player.pos.x + _fd.x * 1.45, player.pos.y + _fd.y * 1.45 - 0.25, player.pos.z + _fd.z * 1.45);
            const da = (a.x - _cn.x) * _fd.x + (a.y - _cn.y) * _fd.y + (a.z - _cn.z) * _fd.z, db = (b.x - _cn.x) * _fd.x + (b.y - _cn.y) * _fd.y + (b.z - _cn.z) * _fd.z;
            if (da * db <= 0 && da !== db) {
                const t = da / (da - db); _xp.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
                if (_xp.distanceTo(_cn) < 0.9) return true;
            }
        }
        return false;
    }
    let holding = false, holdT = 0, drawing = false, drawT = 0, bowCool = 0;
    function pressStart() { holding = true; holdT = 0; drawing = false; drawT = 0; }
    function cancel() { holding = false; drawing = false; bow.visible = false; meter.classList.add('hidden'); }
    /* Let go of the mouse button. Returns true if that was a quick tap (the caller then does its normal click action). */
    function pressEnd() {
        if (!holding) return false;
        const wasDrawing = drawing, charge = Math.min(1, drawT / TOSS.drawTime);
        cancel();
        if (!wasDrawing) return true;
        if (bowCool > 0) return false;
        bowCool = 0.5;
        const speed = TOSS.arrowSpeedMin + (TOSS.arrowSpeedMax - TOSS.arrowSpeedMin) * charge;
        camera.getWorldDirection(_d);
        const pos = camera.position.clone().addScaledVector(_d, 0.6); pos.y -= 0.08;
        const vel = _d.clone().multiplyScalar(speed);
        spawnArrow(pos, vel, true);
        mp?.sendToss('arrow', [pos.x, pos.y, pos.z], [vel.x, vel.y, vel.z]);
        if (isTriple?.()) for (const turn of [0.15, -0.15]) {          // triple shot: two more arrows fanned out to each side, level with the first
            const v2 = vel.clone().applyAxisAngle(_up, turn), p2 = pos.clone();
            spawnArrow(p2, v2, true);
            mp?.sendToss('arrow', [p2.x, p2.y, p2.z], [v2.x, v2.y, v2.z]);
        }
        return false;
    }

    /* ------------------------------------------------------------ somebody (else) was hit */
    let hitCool = 0;
    const _down = new THREE.Vector3(0, -1, 0);
    const _sv = new THREE.Vector3(), _sd = new THREE.Vector3();      // (their own scratch vectors: this runs in the middle of other maths)
    function distToSegment(p, a, b) {
        _sv.copy(b).sub(a); const l2 = _sv.lengthSq();
        const t = l2 > 0 ? THREE.MathUtils.clamp(_sd.copy(p).sub(a).dot(_sv) / l2, 0, 1) : 0;
        return _sd.copy(a).addScaledVector(_sv, t).distanceTo(p);
    }
    const _top = new THREE.Vector3(), _bot = new THREE.Vector3(), _pt = new THREE.Vector3();
    function hitMe(kind, at, vx, vz, power = 1, by) {
        if (hitCool > 0 || isDead?.()) return false;
        hitCool = TOSS.hitCooldown;
        const l = Math.hypot(vx, vz) || 1;
        knockPlayer(vx / l * TOSS.knock * power, vz / l * TOSS.knock * power);
        sfx.play('ball_hit_me');
        redFlash();
        mp?.sendHit(kind, at, by);
        return true;
    }
    const hitR = headHit?.r ?? TOSS.hitRadius;
    function bodyAxis() {                                    // what can be hit: my body as a line from head to waist, or (in the arena) just my head, a ball the size of the head everyone sees
        _top.set(player.pos.x, player.pos.y - (headHit ? 0.03 : 0.1), player.pos.z);
        if (headHit) _bot.copy(_top); else _bot.set(player.pos.x, player.pos.y - eyeAboveFeet + 0.35, player.pos.z);
    }

    mp?.setTossHandler({
        remote(m) {
            const pos = new THREE.Vector3(...m.p), vel = new THREE.Vector3(...m.v);
            if (m.k === 'ball') spawnBall(pos, vel, false, mp.tieOf?.(m.id) === EGG_TIE); else spawnArrow(pos, vel, false, mp.tieOf?.(m.id) ?? -1);
            const list = m.k === 'ball' ? balls : arrows; if (list.length) list[list.length - 1].owner = m.id;          // (who threw it: the arena counts hits against them)
        },
        hit(m) { sfx.play('player_hit', { at: { x: m.p[0], y: m.p[1], z: m.p[2] } }); mp.flashAt?.(new THREE.Vector3(m.p[0], m.p[1] + 0.3, m.p[2]), 1, 0xe02b2b); },          // somebody got hit: a red version of the photo flash around the spot
    });

    /* ------------------------------------------------------------ each frame */
    const _sp = new THREE.Vector3();
    /* ------------------------------------------------------------ big snowballs
       Four snowballs lying close together pack into one big snowball. It can be pushed along by walking into it, and every snowball it rolls over sticks to it and makes it a little bigger. */
    const bigs = [], bigGeo = new THREE.IcosahedronGeometry(1, 3), bigMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    { const P = bigGeo.attributes.position, v = new THREE.Vector3();                         // (lumpy, not a perfect sphere)
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const n = Math.sin(v.x * 7.3 + v.y * 3.1) * Math.sin(v.z * 6.1 - v.x * 2.3) * 0.045; v.multiplyScalar(1 + n); P.setXYZ(i, v.x, v.y, v.z); }
      bigGeo.computeVertexNormals(); }
    const SNOW_R0 = 0.36, SNOW_RMAX = 1.1, SNOW_GROW = 0.045;
    let snowT = 0;
    function makeBigSnowball(at) {
        if (!phys.addSnowball) return;
        const s = phys.addSnowball({ x: at.x, y: at.y + SNOW_R0 - BALL_R, z: at.z }, SNOW_R0);
        const mesh = new THREE.Mesh(bigGeo, bigMat); mesh.scale.setScalar(SNOW_R0); scene.add(mesh);
        bigs.push({ mesh, s, R: SNOW_R0, born: performance.now() });
        if (bigs.length > 3) removeBig(0);
    }
    function removeBig(i) { const b = bigs[i]; scene.remove(b.mesh); phys.removeBody(b.s.body); bigs.splice(i, 1); }
    /* At full size a snowball bursts into snowflakes that fly out, then flutter down and melt away. */
    const flakeTex = (() => {
        const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
        g.translate(32, 32); g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = 3.2;
        for (let k = 0; k < 6; k++) { g.save(); g.rotate(k * Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -26); g.moveTo(0, -15); g.lineTo(-8, -23); g.moveTo(0, -15); g.lineTo(8, -23); g.stroke(); g.restore(); }
        const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
    })();
    const flakeBursts = [];
    function snowBurst(at, R) {
        const n = 90, pos = new Float32Array(n * 3), vel = [], geo = new THREE.BufferGeometry();
        for (let i = 0; i < n; i++) {
            const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize(), r = R * Math.cbrt(Math.random());
            pos.set([at.x + d.x * r, at.y + d.y * r, at.z + d.z * r], i * 3); vel.push(d.multiplyScalar(2.5 + Math.random() * 5.5));
        }
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const mat = new THREE.PointsMaterial({ map: flakeTex, size: 0.2, sizeAttenuation: true, transparent: true, depthWrite: false, toneMapped: false, alphaTest: 0.02 });
        const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
        flakeBursts.push({ pts, geo, mat, vel, age: 0, ph: Math.random() * 6 });
    }
    function updateFlakes(dt) {
        for (let b = flakeBursts.length - 1; b >= 0; b--) {
            const f = flakeBursts[b]; f.age += dt; const P = f.geo.attributes.position, drag = Math.exp(-2.2 * dt);
            for (let i = 0; i < f.vel.length; i++) {
                const v = f.vel[i]; v.x *= drag; v.z *= drag; v.y = v.y * drag - 0.35 * dt;          // flung out, then they just drift down
                P.setXYZ(i, P.getX(i) + (v.x + Math.sin(f.age * 3 + i + f.ph) * 0.35) * dt, P.getY(i) + v.y * dt, P.getZ(i) + (v.z + Math.cos(f.age * 2.6 + i) * 0.35) * dt);
            }
            P.needsUpdate = true; f.mat.opacity = Math.max(0, Math.min(1, (3.2 - f.age) / 1.4));
            if (f.age > 3.2) { scene.remove(f.pts); f.geo.dispose(); f.mat.dispose(); flakeBursts.splice(b, 1); }
        }
    }

    function updateSnow(dt) {
        updateFlakes(dt);
        for (let i = bigs.length - 1; i >= 0; i--) {                                         // each big one: follow its body, eat any snowball it touches
            const g = bigs[i], t = g.s.body.translation(), r = g.s.body.rotation();
            g.mesh.position.set(t.x, t.y, t.z); g.mesh.quaternion.set(r.x, r.y, r.z, r.w);
            if (t.y < -200 || performance.now() - g.born > 300000) { removeBig(i); continue; }
            for (let j = balls.length - 1; j >= 0; j--) {
                const b = balls[j]; if (!b.snow) continue;
                const p = b.body.translation(); if (Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) > g.R + BALL_R + 0.06) continue;
                removeBall(j); g.R = Math.min(SNOW_RMAX, g.R + SNOW_GROW); phys.resizeSnowball(g.s, g.R); g.mesh.scale.setScalar(g.R);
                if (g.R >= SNOW_RMAX - 1e-6) { snowBurst({ x: t.x, y: t.y, z: t.z }, g.R); removeBig(i); break; }                // full size: it bursts into snowflakes
            }
        }
        snowT += dt; if (snowT < 0.25) return; snowT = 0;                                    // four resting snowballs close together make a big one
        const rest = balls.filter(b => { if (!b.snow) return false; const l = b.body.linvel(); return l.x * l.x + l.y * l.y + l.z * l.z < 4; });
        for (const a of rest) {
            const pa = a.body.translation(), group = rest.filter(b => { const p = b.body.translation(); return Math.hypot(p.x - pa.x, p.y - pa.y, p.z - pa.z) < 0.9; });
            if (group.length < 4) continue;
            const four = group.slice(0, 4); let cx = 0, cy = 1e9, cz = 0;
            for (const b of four) { const p = b.body.translation(); cx += p.x / 4; cz += p.z / 4; cy = Math.min(cy, p.y); }
            for (const b of four) removeBall(balls.indexOf(b));
            makeBigSnowball({ x: cx, y: cy, z: cz });
            return;
        }
    }

    function update(dt) {
        updateSnow(dt);
        ballCool = Math.max(0, ballCool - dt); bowCool = Math.max(0, bowCool - dt); hitCool = Math.max(0, hitCool - dt);

        if (holding) {
            holdT += dt;
            if (!drawing && holdT > TOSS.tapTime) { drawing = true; sfx.play('bow_draw'); drawT = 0; bow.visible = true; meter.classList.remove('hidden'); }
            if (drawing) {
                drawT += dt;
                const f = Math.min(1, drawT / TOSS.drawTime);
                meter.firstChild.style.width = `${Math.round(f * 100)}%`;
                const pull = 0.04 + f * 0.3;
                bowPull = pull; redrawBow(boilTick);
                bow.userData.arrow.position.z = pull - ARROW_LEN / 2;
            }
        }

        boilClock += dt;
        const tick = Math.floor(boilClock * 6);
        if (tick !== boilTick) { boilTick = tick; for (const m of sketched) redrawArrow(m, tick); redrawHoop(tick); }          // every arrow is redrawn with a fresh wobble
        hoopSwing = Math.max(0, hoopSwing - dt); updateQ(dt);
        updateBursts(dt); updateWaters(dt); updateEggs(dt);
        bodyAxis();
        // balls: follow their physics bodies; a ball from someone else that reaches me bonks me
        for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            phys.guardBall?.(b.body, BALL_R);
            const t = b.body.translation(), r = b.body.rotation();
            b.mesh.position.set(t.x, t.y, t.z); b.mesh.quaternion.set(r.x, r.y, r.z, r.w);
            checkScore(b, t);
            if (b.egg && checkEggCrack(b, t, b.body.linvel())) { removeBall(i); continue; }
            if (performance.now() - b.born > (b.snow ? TOSS.snowLife : TOSS.ballLife) * 1000 || t.y < -200) { removeBall(i); continue; }
            if (!b.mine && shield && umbrellaBlocks(b.prev ?? _sp.set(t.x, t.y, t.z), _sp2.set(t.x, t.y, t.z))) { removeBall(i); continue; }      // (my umbrella stops it)
            if (!b.mine && hitCool <= 0) {
                const lv = b.body.linvel();
                const near = headHit ? distToSegment(_top, b.prev ?? _sp.set(t.x, t.y, t.z), _sp.set(t.x, t.y, t.z)) < hitR + BALL_R : distToSegment(_sp.set(t.x, t.y, t.z), _top, _bot) < hitR;      // (in the arena the ball's whole path since last frame counts, so a fast one can't skip through a head)
                if (Math.hypot(lv.x, lv.y, lv.z) > 3 && near) {
                    hitMe('ball', [t.x, t.y, t.z], lv.x, lv.z, Math.min(3.6, 1.6 + Math.hypot(lv.x, lv.y, lv.z) * 0.11), b.owner);      // a ball shoves harder the faster it comes
                    if (b.egg) crackEgg(_ec.set(t.x, t.y, t.z), _en.set(-lv.x, 0.3, -lv.z).normalize());
                    removeBall(i); continue;
                }
            }
            if (headHit) (b.prev ??= new THREE.Vector3()).set(t.x, t.y, t.z);
        }
        // arrows: fly in short straight steps, stopping at whatever they meet
        for (let i = arrows.length - 1; i >= 0; i--) {
            const a = arrows[i];
            a.age += dt;
            if (a.stuck) { if (a.age > a.expires) { disposeArrow(a.mesh); arrows.splice(i, 1); } continue; }
            a.v.y -= TOSS.arrowGravity * dt;
            const step = a.v.length() * dt;
            _d.copy(a.v).normalize();
            const hit = phys.castShot(a.p, _d, step + 0.05);
            if (!a.mine && shield) {                            // my umbrella stops it
                _pt.copy(a.p).addScaledVector(_d, Math.min(step, hit ? hit.dist : step));
                if (umbrellaBlocks(a.p, _pt)) { disposeArrow(a.mesh); arrows.splice(i, 1); continue; }
            }
            if (!a.mine && hitCool <= 0) {                      // does it pass through me?
                _pt.copy(a.p).addScaledVector(_d, Math.min(step, hit ? hit.dist : step));
                if (headHit ? distToSegment(_top, a.p, _pt) < hitR : distToSegment(_pt, _top, _bot) < hitR) {          // (arena: the whole stretch the arrow flew this step must miss my head)
                    hitMe('arrow', [_pt.x, _pt.y, _pt.z], a.v.x, a.v.z, 4.5, a.owner);      // (an arrow shoves hard)
                    disposeArrow(a.mesh); arrows.splice(i, 1);
                    continue;
                }
            }
            if (fishGame) safeFish(() => fishGame.arrowNear?.(a.p, _d));                 // (fish that dodge watch every arrow, anyone's)
            if (a.mine && fishGame) {                                                   // fish: did my arrow pass through one on the way?
                _fa.copy(a.p); _fb.copy(a.p).addScaledVector(_d, hit ? hit.dist : step);
                if (safeFish(() => fishGame.arrowSegment(_fa, _fb))) { disposeArrow(a.mesh); arrows.splice(i, 1); continue; }
            }
            if (hit) {
                if (a.mine && fishGame && !hit.item) safeFish(() => fishGame.surfaceHit(hit.point));          // (stuck in the wall: was that the bullseye?)
                if (hit.tag === 'tower' && hit.point.y > TOSS.towerBodyY) waterSplash(hit, _d);          // water only comes out of the tank, not its legs
                a.p.set(hit.point.x, hit.point.y, hit.point.z);
                a.stuck = true; a.age = 0; sfx.play('arrow_hit', { at: a.p });
                if (hit.item) {
                    if (a.mine) phys.pushItem(hit.item, _d, Math.min(6, a.v.length() * 0.14), hit.point);
                    a.expires = 0.6;                              // it bounces off things that move
                } else a.expires = TOSS.arrowStick;
                a.mesh.position.copy(a.p).addScaledVector(_d, -ARROW_LEN * 0.35);   // sunk in a little way
                if (a.expires === 0.6) a.mesh.visible = false;
            } else {
                const y0 = a.p.y; a.px0 = a.p.x; a.pz0 = a.p.z;
                a.p.addScaledVector(_d, step);
                checkArrowHoop(a, y0);
                orient(a);
                const rise = a.p.y - a.y0;                              // shot high into open sky? it ends as fireworks (but not while something solid is close below or ahead, like the tower)
                const away = !overStructure || !overStructure(a.p.x, a.p.z);
                const wantsBurst = (a.v.y <= 0 && rise >= (away ? TOSS.fireworkRise : TOSS.fireworkRiseOverMuseum)) || (rise > 8 && a.p.distanceTo(a.from) > TOSS.fireworkRange);
                if (wantsBurst && !phys.castShot(a.p, _down, 16) && !phys.castShot(a.p, _d, 30)) {
                    firework(a.p, a.tie); disposeArrow(a.mesh); arrows.splice(i, 1); continue;
                }
                if (a.age > 12 || a.p.y < -100) { disposeArrow(a.mesh); arrows.splice(i, 1); }       // flew off into the distance
            }
        }
        for (let i = splats.length - 1; i >= 0; i--) {
            const s = splats[i]; s.age += dt;
            s.s.position.y += dt * 0.35;
            s.s.material.opacity = Math.max(0, 1 - Math.max(0, s.age - 0.5) / 0.7);
            if (s.age > 1.2) { scene.remove(s.s); s.s.material.dispose(); splats.splice(i, 1); }
        }
    }

    // for the tie rack: where everything flying is and how fast it moves
    function movers() {
        const out = [];
        for (const b of balls) { const p = b.body.translation(), v = b.body.linvel(); out.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, r: BALL_R }); }
        for (const a of arrows) if (!a.stuck) out.push({ x: a.p.x, y: a.p.y, z: a.p.z, vx: a.v.x, vy: a.v.y, vz: a.v.z, r: 0.04 });
        return out;
    }
    return { update, get snowDebug() { return balls.map(b => [b.snow, +b.body.translation().y.toFixed(2), +Math.hypot(b.body.linvel().x, b.body.linvel().y, b.body.linvel().z).toFixed(2)]); }, get snowballs() { return bigs.map(b => +b.R.toFixed(3)); }, movers, firework, waterSplash, setPhotoGlow, spawnArrow, spawnBall, crackEgg, throwBall, pressStart, pressEnd, cancel, get drawing() { return drawing; }, get holding() { return holding; } };
}
