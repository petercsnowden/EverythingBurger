/* A couple of flashlights that turn up on the tops of rails and low walls at night. Pick one up like anything else (hold the grab button) and it
   shines wherever you look; set it down and it keeps shining along its own length. By day they go away, and the next night they are somewhere new. */
export function createFlashlights({ THREE, scene, root, camera, phys, getNight, spawn, count = 2, area = { minX: -60, maxX: -14, minZ: -72, maxZ: 10 } }) {
    const mats = {
        body: new THREE.MeshStandardMaterial({ color: 0xd9542f, roughness: 0.45, metalness: 0.35 }),
        head: new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.4, metalness: 0.6 }),
        lens: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff2c4, emissiveIntensity: 3, roughness: 0.2 }),
    };
    const make = () => {                                    // lies along z; the lit end is +z
        const g = new THREE.Group(); g.name = 'flashlight';
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 12), mats.body); tube.rotation.x = Math.PI / 2; g.add(tube);
        const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.06, 12), mats.head); head.rotation.x = Math.PI / 2; head.position.z = 0.11; g.add(head);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 12), mats.lens); lens.position.z = 0.141; g.add(lens);
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 12), mats.head); tail.rotation.x = Math.PI / 2; tail.position.z = -0.087; g.add(tail);
        return g;
    };
    const list = [];
    for (let i = 0; i < count; i++) {
        const node = make();
        node.position.set(area.minX + 4 + i, spawn.y + 2, spawn.z ?? 0);
        node.visible = false;
        root.add(node); node.updateMatrixWorld(true);
        const spot = new THREE.SpotLight(0xfff0d2, 0, 0, 0.36, 0.6, 2);
        scene.add(spot); scene.add(spot.target);
        list.push({ node, spot, item: null, lit: false, active: false });
    }
    let ledges = null;
    const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();
    const PEAK = 1.5e4;

    function place(f, taken) {
        if (!ledges) ledges = phys.findLedges(area.minX, area.maxX, area.minZ, area.maxZ, spawn.y + 6, 0.5).filter(l => l.y > spawn.y + 0.4 && l.y < spawn.y + 6 && l.drop > 0.5 && l.drop < 1.5);      // rail or low-wall height: within reach of someone standing beside it
        if (!f.item) f.item = phys.chairs.find(c => c.node === f.node) || phys.addProp(f.node, 0.35);
        if (!f.item) return false;
        let pick = null;
        const dist = l => Math.hypot(l.x - (spawn.x ?? -56), l.z - (spawn.z ?? 0));
        const pool = [...ledges].sort((a, b) => dist(a) - dist(b)).slice(0, taken.length ? 200 : 25);          // the first one turns up close to where you arrive, the others a bit further out
        for (let tries = 0; tries < 40 && pool.length; tries++) {
            const l = pool[Math.floor(Math.random() * pool.length)];
            if (taken.every(t => Math.hypot(t.x - l.x, t.z - l.z) > 6)) { pick = l; break; }      // not both in the same spot
        }
        if (!pick) pick = { x: spawn.x ?? -56, y: spawn.y + 0.05, z: (spawn.z ?? 0) + 2, along: 'z' };
        const b = f.item.body;
        _e.set(0, (pick.along === 'x' ? Math.PI / 2 : 0) + (Math.random() < 0.5 ? 0 : Math.PI), 0); _q.setFromEuler(_e);
        b.setTranslation({ x: pick.x, y: pick.y + 0.06, z: pick.z }, true);
        b.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
        b.setEnabled(true); b.wakeUp(); f.item.synced = false;
        f.spot_at = pick; return true;
    }

    function update(dt) {
        const night = getNight() > 0.55;
        const taken = [];
        for (const f of list) {
            if (night && !f.active) {
                if (place(f, taken)) { f.active = true; f.node.visible = true; f.lit = false; }
            } else if (!night && f.active && getNight() < 0.4) {
                f.active = false; f.node.visible = false; f.lit = false;
                if (phys.grabbed === f.item) phys.release();
                f.item?.body.setEnabled(false);
            }
            if (f.spot_at) taken.push(f.spot_at);
            const held = f.active && phys.grabbed === f.item;
            if (held) f.lit = true;
            const target = f.active ? (f.lit ? PEAK : PEAK * 0.04) : 0;       // set down and untouched it glows faintly, so it can be spotted
            f.spot.intensity += (target - f.spot.intensity) * Math.min(1, dt * 12);
            if (!f.active) continue;
            f.node.updateMatrixWorld(true);
            if (held) {                                                   // held: the beam leaves from your hand and goes where you look; the flashlight points the same way
                camera.getWorldDirection(_d);
                _c.set(0.14, -0.16, -0.25).applyQuaternion(camera.quaternion).add(camera.position);
                f.spot.position.copy(_c);
                f.spot.target.position.copy(_c).addScaledVector(_d, 6);
                _e.set(0, 0, 0); _q.copy(camera.quaternion).multiply(_q.setFromEuler(_e.set(0, Math.PI, 0)));
                f.item.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true); f.item.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            } else {                                                      // set down: shines along its own length from the lit end
                _v.set(0, 0, 0.15).applyMatrix4(f.node.matrixWorld);
                _d.set(0, 0, 1).transformDirection(f.node.matrixWorld);
                f.spot.position.copy(_v);
                f.spot.target.position.copy(_v).addScaledVector(_d, 6);
            }
            f.spot.target.updateMatrixWorld();
        }
    }
    return { update, list, get ledges() { return ledges; } };
}
