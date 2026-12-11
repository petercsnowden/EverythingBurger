/* A couple of flashlights that turn up on the tops of rails and low walls at night. Pick one up like anything else (hold the grab button): it is held at
   your lower right, turns to point where you look, and its beam comes from the flashlight itself. Set it down and it keeps shining along its own length.
   By day they go away, and the next night they are somewhere new. */
export function createFlashlights({ THREE, scene, root, camera, phys, getNight, spawn, count = 2, area = { minX: -60, maxX: -14, minZ: -72, maxZ: 10 } }) {
    const mats = {
        body: new THREE.MeshStandardMaterial({ color: 0xd9542f, roughness: 0.45, metalness: 0.35 }),
        head: new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.4, metalness: 0.6 }),
        lens: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff2c4, emissiveIntensity: 3, roughness: 0.2 }),
    };
    const ANGLE = 0.36, RANGE = 16, LENS = 0.15;
    const make = () => {                                    // the node holds the light; the model (lies along z, lit end +z) hides by day without touching the light
        const node = new THREE.Group(); node.name = 'flashlight';
        const model = new THREE.Group(); node.add(model);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 12), mats.body); tube.rotation.x = Math.PI / 2; model.add(tube);
        const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.06, 12), mats.head); head.rotation.x = Math.PI / 2; head.position.z = 0.11; model.add(head);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 12), mats.lens); lens.position.z = 0.141; model.add(lens);
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 12), mats.head); tail.rotation.x = Math.PI / 2; tail.position.z = -0.087; model.add(tail);
        const spot = new THREE.SpotLight(0xfff0d2, 0, 0, ANGLE, 0.6, 2);        // the beam is part of the flashlight, so it always points the way the flashlight does
        spot.position.set(0, 0, LENS); spot.target.position.set(0, 0, LENS + 3);
        node.add(spot, spot.target);
        return { node, model, spot };
    };
    const list = [];
    for (let i = 0; i < count; i++) {
        const f = make();
        f.node.position.set(area.minX + 4 + i, spawn.y + 2, spawn.z ?? 0);
        f.model.visible = false;
        root.add(f.node); f.node.updateMatrixWorld(true);
        list.push({ ...f, item: null, lit: false, active: false });
    }
    let ledges = null, photoK = 1;
    const _q = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qe = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3();
    const PEAK = 1.5e4;

    function place(f, taken) {
        if (!ledges) ledges = phys.findLedges(area.minX, area.maxX, area.minZ, area.maxZ, spawn.y + 6, 0.5).filter(l => l.y > spawn.y + 0.4 && l.y < spawn.y + 6 && l.drop > 0.5 && l.drop < 1.5);      // rail or low-wall height: within reach of someone standing beside it
        let pick = null;
        const dist = l => Math.hypot(l.x - (spawn.x ?? -56), l.z - (spawn.z ?? 0));
        const pool = [...ledges].sort((a, b) => dist(a) - dist(b)).slice(0, taken.length ? 200 : 25);          // the first one turns up close to where you arrive, the others a bit further out
        for (let tries = 0; tries < 40 && pool.length; tries++) {
            const l = pool[Math.floor(Math.random() * pool.length)];
            if (taken.every(t => Math.hypot(t.x - l.x, t.z - l.z) > 6)) { pick = l; break; }      // not both in the same spot
        }
        if (!pick) pick = { x: spawn.x ?? -56, y: spawn.y + 0.05, z: (spawn.z ?? 0) + 2, along: 'z' };
        const yaw = (pick.along === 'x' ? Math.PI / 2 : 0) + (Math.random() < 0.5 ? 0 : Math.PI);
        if (!f.item) {                                       // the physics body is made with the flashlight already lying where it will be, so the picture and the body agree
            f.node.rotation.set(0, 0, 0); f.node.position.copy(root.worldToLocal(_v.set(pick.x, pick.y + 0.06, pick.z))); f.node.updateMatrixWorld(true);
            f.item = phys.addProp(f.node, 0.35);
            if (!f.item) return false;
            f.item.hold = { fwd: 0.62, right: 0.2, down: -0.2 };       // held at the lower right of the view
            f.item.keepOut = true;
        }
        const b = f.item.body;
        _q.setFromEuler(new THREE.Euler(0, yaw, 0));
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
                if (place(f, taken)) { f.active = true; f.model.visible = true; f.lit = false; }
            } else if (!night && f.active && getNight() < 0.4) {
                f.active = false; f.model.visible = false; f.lit = false;
                if (phys.grabbed === f.item) phys.release();
                f.item?.body.setEnabled(false);
            }
            if (f.spot_at) taken.push(f.spot_at);
            const held = f.active && phys.grabbed === f.item;
            if (held) f.lit = true;
            const target = f.active ? (f.lit ? PEAK : PEAK * 0.04) : 0;       // set down and untouched it glows faintly, so it can be spotted
            f.spot.intensity += (target * photoK - f.spot.intensity) * Math.min(1, dt * 12);
            if (!held || !f.item) continue;
            // held: turn it to point at whatever the crosshair is on (steered by its own turning speed, so it still bumps into things)
            const b = f.item.body, t = b.translation(), r = b.rotation();
            camera.getWorldDirection(_d);
            _f.copy(camera.position).addScaledVector(_d, 10).sub(_v.set(t.x, t.y, t.z)).normalize();
            _m.lookAt(_z.set(0, 0, 0), _v.copy(_f).negate(), _up);                 // (its lit end is +z, so look the opposite way)
            _qd.setFromRotationMatrix(_m);
            _q.set(r.x, r.y, r.z, r.w);
            _qe.copy(_qd).multiply(_q.clone().invert());
            if (_qe.w < 0) { _qe.x *= -1; _qe.y *= -1; _qe.z *= -1; _qe.w *= -1; }
            const ang = 2 * Math.acos(Math.min(1, _qe.w)), s = Math.sqrt(Math.max(1e-9, 1 - _qe.w * _qe.w));
            const rate = Math.min(ang * 22, 0.7 * ang / Math.max(dt, 1e-3), 30);        // turning speed: quick, but never enough to overshoot in one frame
            b.setAngvel({ x: _qe.x / s * rate, y: _qe.y / s * rate, z: _qe.z / s * rate }, true);
        }
    }
    /* for photos: the flashlight is much brighter to the ray tracer, and the rain in the beam is built lit */
    function setPhotoMode(on) { photoK = on ? 6 : 1; }
    function cones() {                                              // every flashlight that is on, as a cone of light
        const out = [];
        for (const f of list) {
            if (!f.active || !f.lit) continue;
            f.node.updateMatrixWorld(true);
            const pos = new THREE.Vector3(0, 0, LENS).applyMatrix4(f.node.matrixWorld), dir = new THREE.Vector3(0, 0, 1).transformDirection(f.node.matrixWorld);
            out.push({ pos, dir, cos: Math.cos(ANGLE), angle: ANGLE, range: RANGE });
        }
        return out;
    }
    return { update, list, setPhotoMode, cones, get ledges() { return ledges; } };
}
