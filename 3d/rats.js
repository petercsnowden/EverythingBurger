/* The rat swarm: the operator picks one visitor and a crowd of rats follows them around.
   Far away a rat runs along on all fours (rat_down.glb); when it is right next to the person it sits up and looks at them (rat_up.glb).
   Both models have their face on local +x. Rats push each other apart, keep out of walls and stay on whatever floor is under them.
   Every browser simulates its own copy of the swarm (they all start from the same seed), so only "who" and "how many" travel over the network. */
export function createRats({ THREE, scene, loader, phys, mp, player, lite = false }) {
    const MAX = lite ? 14 : 40, SCALE = 0.13, R = 0.18;
    const group = new THREE.Group(); group.name = 'rats'; scene.add(group);
    let downSrc = null, upSrc = null, loading = null, rats = [], target = null, seed = 1;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    function prep(gltf) {
        const o = gltf.scene, box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3());
        const w = new THREE.Group(); o.position.set(-c.x, -box.min.y, -c.z); w.add(o); w.scale.setScalar(SCALE);      // (centred, feet on the floor, ~0.5 m long)
        return w;
    }
    function load() {
        return loading ??= Promise.all([loader.loadAsync('models/rats/rat_down.glb'), loader.loadAsync('models/rats/rat_up.glb')]).then(([d, u]) => { downSrc = prep(d); upSrc = prep(u); });
    }
    const cloneModel = src => { const c = src.clone(true); return c; };

    const ray = { x: 0, y: 0, z: 0 }, dn = { x: 0, y: -1, z: 0 };
    function floorAt(x, y, z) {                                              // the floor height under (x, z), looking down from a little above y
        if (!phys?.castSurface) return null;
        ray.x = x; ray.y = y; ray.z = z;
        const h = phys.castSurface(ray, dn, 3);
        return h && h.normal && h.normal.y > 0.6 ? h.point.y : null;
    }
    const dirV = { x: 0, y: 0, z: 0 };
    function wallAhead(x, y, z, dx, dz, dist) {                              // is a wall right there in that direction (at belly height)?
        if (!phys?.castSurface) return false;
        ray.x = x; ray.y = y + 0.12; ray.z = z; dirV.x = dx; dirV.y = 0; dirV.z = dz;
        const h = phys.castSurface(ray, dirV, dist + R);
        return !!(h && h.normal && Math.abs(h.normal.y) < 0.6);
    }

    function targetPos() {                                                   // where the followed person is (x, z, and eye height)
        if (!target) return null;
        if (target === mp?.myId) return player.pos;
        return mp?.posOf?.(target) ?? null;
    }

    function makeRat(i, tp) {
        const g = new THREE.Group(), down = cloneModel(downSrc), up = cloneModel(upSrc); up.visible = false; g.add(down, up);
        const fy0 = floorAt(tp.x, tp.y, tp.z) ?? (tp.y - 1.4);
        let x = tp.x, z = tp.z, y = fy0;
        for (let k = 0; k < 14; k++) {                                       // a spot 5-9 m away that is on a floor with no wall in between (nearer if the room is small)
            const a = rnd() * Math.PI * 2, r = Math.max(1.4, (5 + rnd() * 4) * (1 - k * 0.06));
            const cx = tp.x + Math.cos(a) * r, cz = tp.z + Math.sin(a) * r, cy = floorAt(cx, fy0 + 0.8, cz);
            if (cy === null || Math.abs(cy - fy0) > 0.6 || wallAhead(tp.x, fy0, tp.z, Math.cos(a), Math.sin(a), r)) continue;
            x = cx; z = cz; y = cy; break;
        }
        g.position.set(x, y, z); g.scale.setScalar(0.01); group.add(g);
        return { g, down, up, x, y, z, vx: 0, vz: 0, yaw: rnd() * 6.28, sit: false, ph: rnd() * 6.28, born: 0, spd: 2.6 + rnd() * 1.0, ring: 0.5 + rnd() * 0.7, side: rnd() < 0.5 ? -1 : 1 };
    }

    function clear() { for (const r of rats) group.remove(r.g); rats = []; target = null; }
    async function set(id, n, seedIn = 1) {
        if (!id || !(n > 0)) { clear(); return; }
        await load();
        clear(); target = id; seed = (seedIn >>> 0) || 1;
        const tp = targetPos(); if (!tp) { target = id; return; }
        for (let i = 0; i < Math.min(MAX, n); i++) rats.push(makeRat(i, tp));
    }

    function update(dt) {
        if (!rats.length) return;
        const tp = targetPos();
        if (!tp) return;                                                     // (the person is not here (yet))
        dt = Math.min(dt, 0.05);
        const t = performance.now() / 1000;
        for (const r of rats) {
            r.born = Math.min(1, r.born + dt * 2);
            const dx = tp.x - r.x, dz = tp.z - r.z, d = Math.hypot(dx, dz) || 1e-3;
            r.sit = r.sit ? d < 1.9 : d < 1.3;
            let ax = 0, az = 0;
            if (d > r.ring) {                                                 // run at them (and a bit sideways, so they come in from different angles)
                const sp = Math.min(r.spd * (d > 6 ? 1.8 : 1), (d - r.ring) * 6);
                ax = dx / d * sp + (-dz / d) * r.side * 0.35 * Math.min(1, d / 3); az = dz / d * sp + (dx / d) * r.side * 0.35 * Math.min(1, d / 3);
            }
            let sx = 0, sz = 0;                                               // rats do not walk through each other
            for (const o of rats) {
                if (o === r) continue;
                const ox = r.x - o.x, oz = r.z - o.z, od = Math.hypot(ox, oz);
                if (od < R * 2 && od > 1e-4) { const k = (R * 2 - od) / (R * 2); sx += ox / od * k; sz += oz / od * k; }
                else if (od <= 1e-4) { sx += (rnd() - 0.5); sz += (rnd() - 0.5); }
            }
            if (d < 0.45) { sx -= dx / d * (0.45 - d) * 3; sz -= dz / d * (0.45 - d) * 3; }       // (and not right on top of the person)
            ax += sx * 9; az += sz * 9;
            r.vx += (ax - r.vx) * Math.min(1, dt * 10); r.vz += (az - r.vz) * Math.min(1, dt * 10);
            let mx = r.vx * dt, mz = r.vz * dt; const ml = Math.hypot(mx, mz);
            if (ml > 1e-5) {
                const ux = mx / ml, uz = mz / ml;
                if (wallAhead(r.x, r.y, r.z, ux, uz, ml + 0.08)) {            // a wall: try going around it
                    let ok = false;
                    for (const a of [0.9, -0.9, 1.7, -1.7]) {
                        const c = Math.cos(a), s = Math.sin(a), vx = ux * c - uz * s, vz = ux * s + uz * c;
                        if (!wallAhead(r.x, r.y, r.z, vx, vz, ml + 0.08)) { mx = vx * ml; mz = vz * ml; ok = true; break; }
                    }
                    if (!ok) { mx = mz = 0; r.vx = r.vz = 0; }
                }
                r.x += mx; r.z += mz;
            }
            const fy = floorAt(r.x, r.y + 0.6, r.z);
            if (fy !== null) r.y += (fy - r.y) * Math.min(1, dt * 14);
            else { const f2 = floorAt(r.x, tp.y, r.z); if (f2 !== null) r.y += (f2 - r.y) * Math.min(1, dt * 6); }
            if (d > 25 || r.y < tp.y - 6) {                                    // lost (fell, or got stuck far away): come back near the person
                const a = rnd() * 6.28, rr = 4 + rnd() * 3; r.x = tp.x + Math.cos(a) * rr; r.z = tp.z + Math.sin(a) * rr; r.y = floorAt(r.x, tp.y, r.z) ?? (tp.y - 1.4); r.vx = r.vz = 0; r.born = 0;
            }
            // looks: sitting up -> face the person; running -> face where it is going
            let want = r.yaw; const sp2 = Math.hypot(r.vx, r.vz);
            if (r.sit) want = Math.atan2(-(tp.z - r.z), tp.x - r.x);
            else if (sp2 > 0.15) want = Math.atan2(-r.vz, r.vx);
            let df = want - r.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); r.yaw += df * Math.min(1, dt * (r.sit ? 12 : 9));
            r.down.visible = !r.sit; r.up.visible = r.sit;
            const hop = r.sit ? 0 : Math.abs(Math.sin(t * 14 + r.ph)) * Math.min(0.05, sp2 * 0.012);
            r.g.position.set(r.x, r.y + hop, r.z); r.g.rotation.y = r.yaw; r.g.scale.setScalar(Math.max(0.01, r.born));
        }
    }
    return { set, update, clear, get active() { return rats.length > 0; }, get target() { return target; } };
}
