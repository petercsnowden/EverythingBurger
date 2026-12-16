/* The rat parade (operator, key U): a line of rats in little paper hats follows the operator around in a conga, tossing confetti.
   They walk the operator's own footprints, so they never need to find a way round a wall. Visitors can join the line by taking the
   operator's hand (J, the conga). Everybody's browser draws its own copy of the parade from the operator's position. */
export function createParade({ THREE, scene, loader, phys, mp, player, lite = false }) {
    const N = lite ? 6 : 11, SPACING = 0.85, SCALE = 0.13;
    const group = new THREE.Group(); group.name = 'rat_parade'; scene.add(group);
    let leader = null, src = null, loading = null, rats = [];
    const trail = [];                                                            // the leader's footprints, newest last: { x, y, z, s } where s is the distance walked so far
    const HATS = [0xff6031, 0x2d8cff, 0xffe49f, 0xff8fb8, 0x6ee7b7, 0xffd23f];
    const ray = { x: 0, y: 0, z: 0 }, dn = { x: 0, y: -1, z: 0 };
    const floorAt = (x, y, z) => { if (!phys?.castSurface) return null; ray.x = x; ray.y = y; ray.z = z; const h = phys.castSurface(ray, dn, 3); return h && h.normal && h.normal.y > 0.6 ? h.point.y : null; };
    function load() {
        return loading ??= loader.loadAsync('models/rats/rat_down.glb').then(g => {
            const o = g.scene, box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3());
            const w = new THREE.Group(); o.position.set(-c.x, -box.min.y, -c.z); w.add(o); w.scale.setScalar(SCALE);
            w.userData.top = (box.max.y - box.min.y) * SCALE; w.userData.front = (box.max.x - box.min.x) * SCALE * 0.3; src = w;
        });
    }
    function hat(color) {
        const g = new THREE.Group();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 10), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
        const rim = new THREE.Mesh(new THREE.ConeGeometry(0.067, 0.14, 10), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, toneMapped: false })); rim.scale.setScalar(1.05);
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        pom.position.y = 0.08; cone.position.y = 0.07; rim.position.y = 0.07; g.add(rim, cone, pom); return g;
    }
    /* confetti: little paper squares thrown up from the rats, tumbling down */
    const BITS = lite ? 60 : 140;
    const bitMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.06, 0.04), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), BITS);
    bitMesh.frustumCulled = false; bitMesh.visible = false; bitMesh.raycast = () => {}; scene.add(bitMesh);
    const bits = Array.from({ length: BITS }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, r: 0, spin: 0, life: 0 }));
    const col = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), ps = new THREE.Vector3();
    let bi = 0;
    function toss(x, y, z) {
        const b = bits[bi]; bi = (bi + 1) % BITS;
        b.x = x; b.y = y; b.z = z; b.vx = (Math.random() - 0.5) * 2.4; b.vy = 2.4 + Math.random() * 2; b.vz = (Math.random() - 0.5) * 2.4; b.r = Math.random() * 6; b.spin = (Math.random() - 0.5) * 14; b.life = 1.6 + Math.random();
        bitMesh.setColorAt(bits.indexOf(b), col.setHex(HATS[Math.floor(Math.random() * HATS.length)]));
        if (bitMesh.instanceColor) bitMesh.instanceColor.needsUpdate = true;
    }
    const leaderPos = () => leader === mp?.myId ? player.pos : mp?.avatarPos?.(leader);
    function at(dist) {                                                          // the footprint 'dist' metres back along the trail
        if (!trail.length) return null;
        const end = trail[trail.length - 1], want = end.s - dist;
        if (want <= trail[0].s) return trail[0];
        for (let i = trail.length - 1; i > 0; i--) if (trail[i - 1].s <= want) { const a = trail[i - 1], b = trail[i], k = (want - a.s) / Math.max(1e-4, b.s - a.s); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }; }
        return trail[0];
    }
    async function setLeader(id) {
        if (id == null) { leader = null; for (const r of rats) group.remove(r.g); rats = []; trail.length = 0; bitMesh.visible = false; return; }
        await load(); leader = id; trail.length = 0;
        for (const r of rats) group.remove(r.g); rats = [];
        for (let i = 0; i < N; i++) {
            const g = new THREE.Group(), body = src.clone(true), h = hat(HATS[i % HATS.length]);
            h.position.set(src.userData.front, src.userData.top * 0.95, 0); h.rotation.z = -0.25; g.add(body, h); g.visible = false; group.add(g);
            rats.push({ g, x: 0, y: 0, z: 0, yaw: 0, ph: i * 0.9, placed: false });
        }
        bitMesh.visible = true;
    }
    return {
        setPhotoMode(on) { bitMesh.visible = !on && leader != null; },          // (the path tracer can't draw the confetti)
        set: setLeader,
        get leader() { return leader; },
        update(dt) {
            if (leader == null || !rats.length) return;
            const lp = leaderPos(); const now = performance.now() / 1000;
            if (lp && lp.y > -500) {
                const last = trail[trail.length - 1], moved = last ? Math.hypot(lp.x - last.x, lp.z - last.z) : 1;
                if (!last || moved > 0.15) {
                    if (last && (moved > 14 || Math.abs(lp.y - last.y) > 6)) trail.length = 0;           // (they jumped somewhere: the line starts over)
                    const l2 = trail[trail.length - 1];
                    trail.push({ x: lp.x, y: lp.y - 1.5, z: lp.z, s: l2 ? l2.s + Math.hypot(lp.x - l2.x, lp.z - l2.z) : 0 });
                    if (trail.length > 400) trail.shift();
                }
            }
            rats.forEach((r, i) => {
                const p = at((i + 1) * SPACING); if (!p) { r.g.visible = false; return; }
                const fy = floorAt(p.x, p.y + 1.2, p.z) ?? p.y;
                const nx = p.x, nz = p.z, k = r.placed ? 1 - Math.exp(-14 * dt) : 1;
                const dx = nx - r.x, dz = nz - r.z;
                r.x += dx * k; r.z += dz * k; r.y += (fy - r.y) * (r.placed ? 1 - Math.exp(-18 * dt) : 1); r.placed = true;
                if (Math.hypot(dx, dz) > 0.02) { const want = Math.atan2(-dz, dx); let df = want - r.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); r.yaw += df * Math.min(1, dt * 12); }
                const sp = Math.min(1, Math.hypot(dx, dz) / Math.max(dt, 1e-3) / 3);
                r.g.visible = true; r.g.position.set(r.x, r.y + Math.abs(Math.sin(now * 12 + r.ph)) * 0.06 * sp, r.z); r.g.rotation.y = r.yaw;
                if (Math.random() < dt * 1.6) toss(r.x, r.y + 0.3, r.z);
            });
            for (let i = 0; i < BITS; i++) {
                const b = bits[i];
                if (b.life > 0) { b.life -= dt; b.vy -= 5 * dt; b.vx *= 1 - 0.8 * dt; b.vz *= 1 - 0.8 * dt; b.x += b.vx * dt; b.y += Math.max(b.vy, -1.1) * dt; b.z += b.vz * dt; b.r += b.spin * dt; }
                e.set(b.r, b.r * 0.7, b.r * 1.3); q.setFromEuler(e); ps.set(b.x, b.life > 0 ? b.y : -999, b.z);
                bitMesh.setMatrixAt(i, m4.compose(ps, q, sc));
            }
            bitMesh.instanceMatrix.needsUpdate = true;
        },
    };
}
