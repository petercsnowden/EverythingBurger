/* The PvP arena's things that fall from the sky, and what they look like on you and on everybody else:
     orange orb      triple shot for the bow (three arrows fanned out level) until you are eliminated
     sparkling orb   you become a very fast, fireworky head; after 6 seconds it explodes (3 hearts from everyone close by) and you are out
     umbrella        slows your walking and your fall until you are eliminated
   The server decides what falls where and who gets it (multiplayer-server/room-logic.js); this file only draws it and says "I touched it". */
const FALL_S = 3.2, DROP_H = 45;
const KINDS = { triple: 0xff8a1f, bomb: 0xffe9a8, umbrella: 0xe8453c, airraid: 0xff2020 };
const RAID_R = 4.5, G = 9.81;                  // (the blast of one mortar; it must match PVP.raid.radius in room-logic.js)

export function createPvpItems({ THREE, scene, camera, player, mp, phys = null, fireworks = null, hasUmbrella = () => false, guarding = () => false, alive = () => true, eyeAboveFeet = 1.6 }) {
    const _f = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);
    const items = new Map();                     // iid -> { kind, p, t0, obj, sent }
    const fx = new Map();                        // player id -> { umb, spark, t }  (what other people are wearing)
    const waves = [], shells = [];

    const glowTex = (() => {
        const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const glow = (color, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); s.scale.setScalar(size); s.raycast = () => {}; return s; };

    function makeSparkle(n, radius) {            // a cloud of twinkling coloured points
        const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.13, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, sizeAttenuation: true }));
        pts.frustumCulled = false; pts.raycast = () => {};
        const seeds = Array.from({ length: n }, () => ({ a: Math.random() * 6.28, b: Math.random() * 6.28, s: 0.6 + Math.random() * 1.6, h: Math.random() }));
        pts.userData.tick = t => {
            const c = new THREE.Color();
            for (let i = 0; i < n; i++) {
                const q = seeds[i], r = radius * (0.55 + 0.45 * Math.sin(t * q.s + q.a * 3));
                pos[i * 3] = Math.cos(q.a + t * q.s) * Math.cos(q.b) * r; pos[i * 3 + 1] = Math.sin(q.b + t * 0.7 * q.s) * r; pos[i * 3 + 2] = Math.sin(q.a + t * q.s) * Math.cos(q.b) * r;
                c.setHSL((q.h + t * 0.5) % 1, 1, 0.6 + 0.3 * Math.sin(t * 9 + i)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
            }
            geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
        };
        return pts;
    }
    function makeUmbrella() {                    // a red and white umbrella, open
        const g = new THREE.Group();
        const geo = new THREE.SphereGeometry(0.55, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const col = new Float32Array(geo.attributes.position.count * 3), P = geo.attributes.position;
        for (let i = 0; i < P.count; i++) { const ph = Math.atan2(P.getZ(i), P.getX(i)) + Math.PI, red = Math.floor(ph / (Math.PI * 2) * 8) % 2 === 0; col[i * 3] = red ? 0.9 : 1; col[i * 3 + 1] = red ? 0.2 : 0.95; col[i * 3 + 2] = red ? 0.18 : 0.9; }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const canopy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
        canopy.scale.y = 0.62; canopy.position.y = 0.45;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 8), new THREE.MeshBasicMaterial({ color: 0x333333, toneMapped: false }));
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12, Math.PI), new THREE.MeshBasicMaterial({ color: 0x333333, toneMapped: false })); hook.position.y = -0.5; hook.rotation.z = Math.PI;
        g.add(canopy, pole, hook); g.traverse(o => { o.raycast = () => {}; });
        return g;
    }
    let selfUmb = null;
    function makeItem(kind) {
        const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
        const col = KINDS[kind];
        if (kind === 'umbrella') { const u = makeUmbrella(); u.scale.setScalar(1.15); u.rotation.z = 0.35; body.add(u); body.add(glow(col, 2.4)); }
        else {
            const orb = new THREE.Mesh(new THREE.SphereGeometry(kind === 'bomb' ? 0.28 : 0.34, 20, 14), new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
            body.add(orb, glow(kind === 'bomb' ? 0xffb0ff : col, 2.2));
            if (kind === 'bomb') { const sp = makeSparkle(70, 0.7); body.add(sp); g.userData.sparkle = sp; }
            else if (kind === 'airraid') { for (let k = 0; k < 4; k++) { const a = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.34, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); a.rotation.x = Math.PI; const h = new THREE.Group(); h.rotation.y = k * Math.PI / 2; a.position.set(0.38, -0.05, 0); h.add(a); body.add(h); } }     // (four little missiles pointing down)
            else { for (let k = 0; k < 3; k++) { const a = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); a.rotation.z = -Math.PI / 2; const h = new THREE.Group(); h.rotation.y = (k - 1) * 0.5; a.position.x = 0.5; h.add(a); body.add(h); } }     // (three little arrows fanned out)
        }
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 40, 8, 1, true), new THREE.MeshBasicMaterial({ color: kind === 'bomb' ? 0xffc8ff : col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
        beam.position.y = 20; beam.raycast = () => {}; g.add(beam);       // (a column of light so it can be found in the dark)
        g.userData.body = body;
        return g;
    }

    function add(iid, kind, p, ageMs = 0) {
        if (items.has(iid) || !KINDS[kind]) return;
        const obj = makeItem(kind); scene.add(obj);
        items.set(iid, { kind, p, t0: performance.now() - ageMs, obj, sent: 0 });
    }
    function remove(iid) { const it = items.get(iid); if (!it) return; scene.remove(it.obj); it.obj.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); items.delete(iid); }
    function clear() { for (const iid of [...items.keys()]) remove(iid); }

    function boom(m) {                           // the sparkling head goes off: a ring of light and fireworks
        const at = new THREE.Vector3(...m.p);
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
        mesh.position.copy(at); mesh.raycast = () => {}; scene.add(mesh);
        waves.push({ mesh, t: 0, R: Math.min(m.r || 12, 14) });
        try { if (!m.small || at.distanceTo(player.pos) > 9) fireworks?.(at, m.small ? [0xff5a2a, 0xffd27a] : [0xff8a1f, 0xffe49f, 0xff5cc8, 0x7be0ff]); if (!m.small) fireworks?.(at.clone().add(new THREE.Vector3(0, 2, 0)), [0xffffff, 0xffd27a]); } catch { /* the picture is optional */ }
    }

    function setPowers(players) {                // who is wearing what (called with every state update)
        const seen = new Set();
        for (const p of players) {
            if (p.id === mp.myId) continue;
            const grp = mp.avatarGroup(p.id); if (!grp) continue;
            seen.add(p.id);
            let e = fx.get(p.id); if (!e) fx.set(p.id, e = { umb: null, spark: null, grp });
            if (e.grp !== grp) { e.umb && e.grp.remove(e.umb); e.spark && e.grp.remove(e.spark); e.umb = e.spark = null; e.grp = grp; }
            if (p.um && !e.umb) { e.umb = makeUmbrella(); e.umb.position.y = 0.2; e.umb.scale.setScalar(1.15); grp.add(e.umb); e.id = p.id; }
            else if (!p.um && e.umb) { grp.remove(e.umb); e.umb = null; }
            if (p.bm && !e.spark) { e.spark = makeSparkle(80, 0.8); e.spark.position.y = 0; grp.add(e.spark); }
            else if (!p.bm && e.spark) { grp.remove(e.spark); e.spark = null; }
        }
        for (const [id, e] of [...fx]) if (!seen.has(id)) { e.umb && e.grp.remove(e.umb); e.spark && e.grp.remove(e.spark); fx.delete(id); }
    }

    /* glitter: the mortars shed sparks as they fly, and the sparks fall (one pool of points for all of them) */
    const SP_N = 1400, spPos = new Float32Array(SP_N * 3), spCol = new Float32Array(SP_N * 3), spVel = new Float32Array(SP_N * 3), spLife = new Float32Array(SP_N), spMax = new Float32Array(SP_N);
    let spNext = 0;
    const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3)); spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
    const spPts = new THREE.Points(spGeo, new THREE.PointsMaterial({ size: 0.22, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    spPts.frustumCulled = false; spPts.raycast = () => {}; scene.add(spPts);
    for (let i = 0; i < SP_N; i++) spPos[i * 3 + 1] = -9999;
    const _c = new THREE.Color();
    function spark(x, y, z, vx, vy, vz, hue, life) {
        const i = spNext; spNext = (spNext + 1) % SP_N;
        spPos[i * 3] = x; spPos[i * 3 + 1] = y; spPos[i * 3 + 2] = z; spVel[i * 3] = vx; spVel[i * 3 + 1] = vy; spVel[i * 3 + 2] = vz;
        spLife[i] = spMax[i] = life; _c.setHSL(hue, 1, 0.62); spCol[i * 3] = _c.r; spCol[i * 3 + 1] = _c.g; spCol[i * 3 + 2] = _c.b;
    }
    function stepSparks(dt) {
        for (let i = 0; i < SP_N; i++) {
            if (spLife[i] <= 0) continue;
            spLife[i] -= dt;
            if (spLife[i] <= 0) { spPos[i * 3 + 1] = -9999; continue; }
            spVel[i * 3 + 1] -= 6 * dt;
            spPos[i * 3] += spVel[i * 3] * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
            const f = Math.min(1, spLife[i] / spMax[i] * 1.6), tw = 0.55 + 0.45 * Math.sin(i * 7.3 + performance.now() * 0.03);       // (fades out, and twinkles)
            _c.setHSL((i * 0.137 + performance.now() * 0.0004) % 1, 1, 0.5 + 0.2 * tw); spCol[i * 3] = _c.r * f; spCol[i * 3 + 1] = _c.g * f; spCol[i * 3 + 2] = _c.b * f;
        }
        spGeo.attributes.position.needsUpdate = true; spGeo.attributes.color.needsUpdate = true;
    }
    function burst(at, n = 90, speed = 7) {                              // a firework going off
        for (let k = 0; k < n; k++) {
            const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = speed * (0.4 + Math.random() * 0.7);
            spark(at.x, at.y, at.z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp + 1.5, Math.sin(b) * Math.sin(a) * sp, Math.random(), 0.9 + Math.random() * 0.9);
        }
    }

    /* The air raid: the server says where each mortar starts, how fast it goes and when; every page flies the same arcs,
       stops each one at the first thing it meets (so cover works), and the player under it reports a hit to the server. */
    function raid(m) {
        const now = performance.now(), F = 2.6;
        for (const sh of m.shells || []) {
            const T = [sh.o[0] + sh.v[0] * F, sh.o[1] + sh.v[1] * F - 0.5 * G * F * F, sh.o[2] + sh.v[2] * F];
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0, toneMapped: false })); head.raycast = () => {};
            const halo = glow(0xff7a2a, 2.2); head.add(halo);
            const N = 22, trail = new THREE.BufferGeometry(); trail.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
            const tcol = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const f = 1 - i / N; tcol[i * 3] = f; tcol[i * 3 + 1] = f * f * 0.7; tcol[i * 3 + 2] = f * f * f * 0.3; } trail.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
            const pts = new THREE.Points(trail, new THREE.PointsMaterial({ size: 0.35, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); pts.frustumCulled = false; pts.raycast = () => {};
            const ring = new THREE.Mesh(new THREE.RingGeometry(RAID_R - 0.35, RAID_R, 40), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
            ring.rotation.x = -Math.PI / 2; ring.position.set(T[0], T[1] + 0.1, T[2]); ring.raycast = () => {};
            head.visible = pts.visible = ring.visible = false; scene.add(head, pts, ring);
            shells.push({ rid: m.rid, n: sh.n, t0: now + sh.delay, o: sh.o, v: sh.v, F, head, trail, pts, ring, hist: [], prev: null, done: false });
        }
    }
    function endShell(sh, at) {
        sh.done = true; scene.remove(sh.head, sh.pts, sh.ring);
        sh.head.geometry.dispose(); sh.head.material.dispose(); sh.trail.dispose(); sh.pts.material.dispose(); sh.ring.geometry.dispose(); sh.ring.material.dispose();
        if (!at) return;
        boom({ p: [at.x, at.y, at.z], r: RAID_R + 1.5, small: true }); burst(at, 120, 8);
        if (!alive() || hasUmbrella()) return;                           // an umbrella keeps the blast off you
        const c = { x: player.pos.x, y: player.pos.y - eyeAboveFeet * 0.55, z: player.pos.z };      // (the middle of your body)
        const dx = c.x - at.x, dy = c.y - at.y, dz = c.z - at.z, d = Math.hypot(dx, dy, dz);
        if (d > RAID_R) return;
        if (phys && d > 0.4) { const h = phys.castSurface({ x: at.x, y: at.y, z: at.z }, { x: dx / d, y: dy / d, z: dz / d }, d - 0.1); if (h) return; }       // cover in the way: the blast stops there
        const fl = document.getElementById('hit-flash') || Object.assign(document.body.appendChild(document.createElement('div')), { id: 'hit-flash' });
        fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go'); navigator.vibrate?.([60, 40, 60]);      // (the screen flashes red, like getting shot)
        mp.sendRaidHit(sh.rid, sh.n);
    }
    function stepShells(dt) {
        const now = performance.now();
        for (let i = shells.length - 1; i >= 0; i--) {
            const sh = shells[i];
            if (sh.done) { shells.splice(i, 1); continue; }
            if (now < sh.t0) continue;
            sh.ring.visible = true;                                         // (the red ring on the ground shows where it will come down, from the moment it is fired)
            const t = (now - sh.t0) / 1000;
            const P = { x: sh.o[0] + sh.v[0] * t, y: sh.o[1] + sh.v[1] * t - 0.5 * G * t * t, z: sh.o[2] + sh.v[2] * t };
            sh.ring.material.opacity = 0.45 + 0.3 * Math.sin(now / 50);
            if (sh.prev) {
                const dx = P.x - sh.prev.x, dy = P.y - sh.prev.y, dz = P.z - sh.prev.z, L = Math.hypot(dx, dy, dz);
                const h = L > 0.01 && phys ? phys.castSurface(sh.prev, { x: dx / L, y: dy / L, z: dz / L }, L + 0.1) : null;
                if (h) { const n = h.normal || { x: 0, y: 1, z: 0 }; endShell(sh, { x: h.point.x + n.x * 0.3, y: h.point.y + n.y * 0.3, z: h.point.z + n.z * 0.3 }); continue; }
            }
            if (t >= sh.F + 0.2) { endShell(sh, P); continue; }           // (missed everything: it goes off at the end of its arc)
            for (let k = 0; k < 3; k++) spark(P.x + (Math.random() - 0.5) * 0.2, P.y + (Math.random() - 0.5) * 0.2, P.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3 + 1, (Math.random() - 0.5) * 3, Math.random(), 0.9 + Math.random() * 0.8);      // glitter shed all the way down
            sh.prev = P; sh.head.visible = sh.pts.visible = true; sh.head.position.set(P.x, P.y, P.z);
            sh.hist.unshift(P.x, P.y, P.z); if (sh.hist.length > 66) sh.hist.length = 66;
            const arr = sh.trail.attributes.position.array; for (let k = 0; k < 22; k++) { const j = Math.min(k * 3, sh.hist.length - 3); arr[k * 3] = sh.hist[j]; arr[k * 3 + 1] = sh.hist[j + 1]; arr[k * 3 + 2] = sh.hist[j + 2]; }
            sh.trail.attributes.position.needsUpdate = true;
        }
    }
    function clearShells() { for (const sh of shells) if (!sh.done) endShell(sh, null); shells.length = 0; }

    return {
        raid, clear() { clear(); clearShells(); },
        initSelf() { if (selfUmb) return; selfUmb = makeUmbrella(); selfUmb.scale.setScalar(1.15); selfUmb.visible = false; scene.add(selfUmb); },
        add, remove, boom, setPowers,
        __land() { for (const it of items.values()) it.t0 = -1e9; },
        __dbg() { return [...items].map(([iid, it]) => ({ iid, kind: it.kind, p: it.p })); },
        update(dt, canPick) {
            const now = performance.now(), t = now / 1000;
            for (const [iid, it] of items) {
                const age = (now - it.t0) / 1000, k = Math.min(1, age / FALL_S);
                const y = it.p[1] + 0.95 + (1 - k * k) * DROP_H + (k >= 1 ? 0.12 * Math.sin(t * 2.2 + iid) : 0);
                it.obj.position.set(it.p[0], y, it.p[2]);
                it.obj.userData.body.rotation.y = t * 1.4;
                it.obj.userData.sparkle?.userData.tick(t);
                if (canPick && k >= 1 && now - it.sent > 700) {
                    const dx = it.p[0] - player.pos.x, dz = it.p[2] - player.pos.z, dy = it.p[1] + 0.95 - (player.pos.y - 0.9);
                    if (Math.hypot(dx, dz) < 1.5 && Math.abs(dy) < 1.8) { it.sent = now; mp.sendPick(iid); }
                }
            }
            stepShells(dt); stepSparks(dt);
            for (const e of fx.values()) {
                e.spark?.userData.tick(t);
                if (!e.umb) continue;
                const aim = mp.avatarAim(e.id);
                if (aim?.g) {                                                // held out in front of them
                    const cp = Math.cos(aim.pitch); _f.set(-Math.sin(aim.yaw) * cp, Math.sin(aim.pitch), -Math.cos(aim.yaw) * cp);
                    e.umb.position.set(_f.x * 0.95, _f.y * 0.95 - 0.25, _f.z * 0.95); e.umb.quaternion.setFromUnitVectors(_y, _f);
                } else { e.umb.position.set(0, 0.2, 0); e.umb.quaternion.identity(); e.umb.rotateY(t * 0.8); }
            }
            if (selfUmb) {                                                   // my own umbrella, when I hold it out
                const on = guarding();
                selfUmb.visible = on;
                if (on) { camera.getWorldDirection(_f); selfUmb.position.set(player.pos.x + _f.x * 0.95, player.pos.y + _f.y * 0.95 - 0.25, player.pos.z + _f.z * 0.95); selfUmb.quaternion.setFromUnitVectors(_y, _f); }
            }
            for (let i = waves.length - 1; i >= 0; i--) {
                const w = waves[i]; w.t += dt;
                const k = w.t / 0.7; if (k >= 1) { scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); waves.splice(i, 1); continue; }
                w.mesh.scale.setScalar(0.5 + (w.R - 0.5) * (1 - (1 - k) * (1 - k))); w.mesh.material.opacity = 0.55 * (1 - k);
            }
        },
    };
}
