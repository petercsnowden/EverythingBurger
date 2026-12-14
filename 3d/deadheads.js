/* The PvP arena: when somebody is eliminated their head drops where they were, tumbles down with real physics and lies on the ground until the round is over. */
export function createDeadHeads({ THREE, scene, phys, mp }) {
    const R = 0.27, MAX = 24;
    const list = [];
    function remove(i) { const h = list[i]; scene.remove(h.mesh); phys.removeBody(h.body); list.splice(i, 1); }
    return {
        spawn(id, at, hid = null) {
            if (!phys?.addBall || !mp?.headModel) return;
            const mesh = mp.headModel(id);
            scene.add(mesh);
            const v = new THREE.Vector3((Math.random() - 0.5) * 2.4, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 2.4);
            const body = phys.addBall({ x: at.x, y: at.y, z: at.z }, v, false, R);
            try { const c = body.collider(0); c.setRestitution(0.25); c.setFriction(0.9); c.setMass(1.5); body.setLinearDamping(0.25); body.setAngularDamping(0.7); } catch { /* the defaults will do */ }
            body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 8 }, true);
            list.push({ mesh, body, hid });
            while (list.length > MAX) remove(0);
        },
        update() {
            for (let i = list.length - 1; i >= 0; i--) {
                const h = list[i];
                phys.guardBall?.(h.body, R, 0.25);
                const t = h.body.translation(), q = h.body.rotation();
                if (t.y < -80 || t.y !== t.y) { remove(i); continue; }                 // (rolled off the world)
                h.mesh.position.set(t.x, t.y, t.z); h.mesh.quaternion.set(q.x, q.y, q.z, q.w);
            }
        },
        get list() { return list; },
        nearest(p, r) {                                                      // the closest head you could eat: { hid, dist } or null
            let best = null;
            for (const h of list) {
                if (h.hid == null) continue;
                const t = h.body.translation(), d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z);
                if (d < r && (!best || d < best.dist)) best = { hid: h.hid, dist: d };
            }
            return best;
        },
        removeHid(hid) { const i = list.findIndex(h => h.hid === hid); if (i >= 0) remove(i); },
        clear() { for (let i = list.length - 1; i >= 0; i--) remove(i); },
    };
}
