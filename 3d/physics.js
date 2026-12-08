import RAPIER from './lib/rapier.es.js';

/**
 * Rigid-body physics for the room (Rapier).
 *  - walls, floor, ceiling and big furniture are fixed colliders
 *  - the visitor is a kinematic capsule driven by a character controller
 *  - chairs and small props (bottles, cans) are dynamic bodies whose collider is the convex hull of their mesh
 */
const G_PLAYER = 0x0001FFFB;   // collides with everything except small props (they'd just get in the way of walking)
const G_SMALL  = 0x0004FFFE;   // small props: collide with furniture, chairs and each other, but not with the visitor

export async function createPhysics({ THREE, chairNodes = [], propNodes = [], obstacles, room, floorTop = 0, ceilingY, playerStart }) {
    await RAPIER.init();

    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;

    /* ---------- static shell ---------- */
    const fixedBox = (minX, maxX, minY, maxY, minZ, maxZ, friction = 0.8) => {
        const hx = (maxX - minX) / 2, hy = (maxY - minY) / 2, hz = (maxZ - minZ) / 2;
        if (hx <= 0 || hy <= 0 || hz <= 0) return;
        world.createCollider(
            RAPIER.ColliderDesc.cuboid(hx, hy, hz)
                .setTranslation(minX + hx, minY + hy, minZ + hz)
                .setFriction(friction),
        );
    };
    const T = 1;                                   // wall thickness (outside the room)
    const y0 = floorTop - T, y1 = ceilingY + T;
    fixedBox(room.minX - 1, room.maxX + 1, y0, floorTop, room.minZ - 1, room.maxZ + 1);                 // floor
    fixedBox(room.minX - 1, room.maxX + 1, ceilingY, y1, room.minZ - 1, room.maxZ + 1);                 // ceiling
    fixedBox(room.minX - T, room.minX, y0, y1, room.minZ - T, room.maxZ + T);                           // -x wall
    fixedBox(room.maxX, room.maxX + T, y0, y1, room.minZ - T, room.maxZ + T);                           // +x wall
    fixedBox(room.minX - T, room.maxX + T, y0, y1, room.minZ - T, room.minZ);                           // -z wall
    fixedBox(room.minX - T, room.maxX + T, y0, y1, room.maxZ, room.maxZ + T);                           // +z wall
    for (const o of obstacles) fixedBox(o.minX, o.maxX, Math.max(o.minY ?? floorTop, floorTop), o.maxY ?? ceilingY, o.minZ, o.maxZ);

    /* ---------- player ---------- */
    const RADIUS = 0.25, HALF = 0.6;               // capsule: 1.7 m tall
    const playerBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(playerStart.x, floorTop + HALF + RADIUS + 0.02, playerStart.z),
    );
    const playerCollider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(G_PLAYER), playerBody);
    const cc = world.createCharacterController(0.01);
    cc.setSlideEnabled(true);
    cc.setApplyImpulsesToDynamicBodies(false);   // we push chairs ourselves below (steadier)

    const player = { x: playerStart.x, z: playerStart.z };
    function movePlayer(dx, dz, dt = 1 / 60) {
        cc.computeColliderMovement(playerCollider, { x: dx, y: 0, z: dz }, undefined, G_PLAYER);
        // Shove any chair we are leaning on: it moves along with the walker.
        for (let i = 0, n = cc.numComputedCollisions(); i < n; i++) {
            const body = cc.computedCollision(i)?.collider?.parent();
            const ch = body && itemByHandle.get(body.handle);
            if (!ch || ch.small || dt <= 0) continue;
            let vx = dx / dt, vz = dz / dt;
            const sp = Math.hypot(vx, vz), cap = 3.2;
            if (sp > cap) { vx *= cap / sp; vz *= cap / sp; }
            ch.body.setLinvel({ x: vx, y: ch.body.linvel().y, z: vz }, true);
        }
        const m = cc.computedMovement();
        player.x += m.x; player.z += m.z;
        playerBody.setNextKinematicTranslation({ x: player.x, y: playerBody.translation().y, z: player.z });
        return player;
    }
    function teleportPlayer(x, z) {
        player.x = x; player.z = z;
        const y = playerBody.translation().y;
        playerBody.setTranslation({ x, y, z }, true);
        playerBody.setNextKinematicTranslation({ x, y, z });
    }

    /* ---------- movable things: chairs and small props ---------- */
    const v = new THREE.Vector3();
    const items = [];                      // exported as `chairs` (kept for older callers)
    const itemByHandle = new Map();

    function addItem(node, { mass, small }) {
        node.updateWorldMatrix(true, true);
        const raw = [];
        node.traverse(o => {
            if (!o.isMesh) return;
            const pos = o.geometry.attributes.position;
            const stride = Math.max(1, Math.floor(pos.count / (small ? 400 : 900)));
            for (let i = 0; i < pos.count; i += stride) {
                v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                raw.push(v.x, Math.max(v.y, floorTop + 0.012), v.z);   // nothing pokes through the floor
            }
        });
        if (raw.length < 12) return null;
        const box = new THREE.Box3();
        for (let i = 0; i < raw.length; i += 3) box.expandByPoint(v.set(raw[i], raw[i + 1], raw[i + 2]));
        const c = box.getCenter(new THREE.Vector3());
        const shrink = small ? 0.94 : 0.97;     // a hair smaller than the mesh so it can sit flush
        const rel = new Float32Array(raw.length);
        for (let i = 0; i < raw.length; i += 3) {
            rel[i] = (raw[i] - c.x) * shrink;
            rel[i + 1] = small ? (raw[i + 1] - c.y) * 0.98 : raw[i + 1] - c.y;
            rel[i + 2] = (raw[i + 2] - c.z) * shrink;
        }
        let desc = RAPIER.ColliderDesc.convexHull(rel);
        if (!desc) {
            const s = box.getSize(new THREE.Vector3());
            desc = RAPIER.ColliderDesc.cuboid(s.x / 2, s.y / 2, s.z / 2);
        }
        desc.setMass(mass);
        if (small) desc.setFriction(0.45).setRestitution(0.18).setCollisionGroups(G_SMALL);
        else desc.setFriction(0.7).setRestitution(0.05);

        const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setCanSleep(true);
        if (small) bd.setLinearDamping(0.15).setAngularDamping(0.5).setSleeping(true);          // starts asleep so a tidy shelf stays tidy
        else bd.setLinearDamping(0.6).setAngularDamping(2.5).enabledRotations(false, true, false);   // chairs stay upright
        const body = world.createRigidBody(bd);
        const collider = world.createCollider(desc, body);
        const item = {
            node, body, collider, small, mass, center: c.clone(), startY: c.y, synced: false,
            world0: node.matrixWorld.clone(),
            parentInv: node.parent ? node.parent.matrixWorld.clone().invert() : new THREE.Matrix4(),
        };
        items.push(item);
        itemByHandle.set(body.handle, item);
        return item;
    }
    for (const { node, mass = 9 } of chairNodes) addItem(node, { mass, small: false });
    for (const { node, mass = 0.4 } of propNodes) addItem(node, { mass, small: true });

    const _M = new THREE.Matrix4(), _N = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
    function syncMeshes() {
        for (const ch of items) {
            const asleep = ch.body.isSleeping();
            if (asleep && ch.synced) continue;           // nothing moved since the last sync
            ch.synced = asleep;
            const t = ch.body.translation(), r = ch.body.rotation();
            _M.compose(_p.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), _one);
            _N.makeTranslation(-ch.center.x, -ch.center.y, -ch.center.z);
            _M.multiply(_N).multiply(ch.world0);                       // world = body * T(-c) * rest
            _M.premultiply(ch.parentInv);                              // -> local
            _M.decompose(ch.node.position, ch.node.quaternion, ch.node.scale);
            ch.node.updateMatrixWorld(true);
        }
    }

    function resetChairs() {
        release();
        for (const ch of items) {
            ch.body.setTranslation(ch.center, true);
            ch.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
            ch.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            ch.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            ch.synced = false;
            if (ch.small) ch.body.sleep();
        }
        syncMeshes();
    }

    /* ---------- grab / shove ---------- */
    let grabbed = null, grabDist = 1.3;

    function pickChair(origin, dir, maxDist = 2.4) {
        const ray = new RAPIER.Ray(origin, dir);
        const hit = world.castRay(ray, maxDist, true, undefined, undefined, playerCollider);
        if (!hit) return null;
        const body = hit.collider.parent();
        const chair = body && itemByHandle.get(body.handle);
        if (!chair) return null;
        const toi = hit.timeOfImpact ?? hit.toi ?? 0;
        return { chair, dist: toi, point: { x: origin.x + dir.x * toi, y: origin.y + dir.y * toi, z: origin.z + dir.z * toi } };
    }

    function grab(origin, dir) {
        const h = pickChair(origin, dir);
        if (!h) return false;
        grabbed = h.chair;
        grabDist = grabbed.small ? Math.min(1.5, Math.max(0.8, h.dist)) : Math.min(2.0, Math.max(1.1, h.dist + 0.3));
        grabbed.body.setGravityScale(0, true);
        grabbed.body.wakeUp();
        return true;
    }
    function release() {
        if (!grabbed) return;
        grabbed.body.setGravityScale(1, true);
        grabbed = null;
    }
    function shove(origin, dir) {
        const h = pickChair(origin, dir, 2.6);
        if (!h) return false;
        const k = h.chair.mass * 1.6;                  // about 1.6 m/s whatever the weight
        h.chair.body.applyImpulseAtPoint({ x: dir.x * k, y: h.chair.small ? 0.15 * k : 0, z: dir.z * k }, h.point, true);
        return true;
    }

    function step(dt, camPos, camDir) {
        world.timestep = Math.min(Math.max(dt, 1 / 144), 1 / 30);
        if (grabbed) {
            const b = grabbed.body, t = b.translation();
            const tx = camPos.x + camDir.x * grabDist, tz = camPos.z + camDir.z * grabDist;
            // chairs are dragged along the floor; small things are held where you look
            const ty = grabbed.small ? Math.max(camPos.y + camDir.y * grabDist, floorTop + 0.1) : grabbed.startY + 0.12;
            const k = grabbed.small ? 14 : 9, vmax = grabbed.small ? 6 : 5;
            let vx = (tx - t.x) * k, vy = (ty - t.y) * k, vz = (tz - t.z) * k;
            const s = Math.hypot(vx, vy, vz);
            if (s > vmax) { vx *= vmax / s; vy *= vmax / s; vz *= vmax / s; }
            b.setLinvel({ x: vx, y: vy, z: vz }, true);
            const w = b.angvel();
            b.setAngvel({ x: w.x * 0.8, y: w.y * 0.9, z: w.z * 0.8 }, true);
        }
        world.step();
        syncMeshes();
    }

    function chairsMoving() {
        if (grabbed) return true;
        for (const { body } of items) {
            if (body.isSleeping()) continue;
            const l = body.linvel(), a = body.angvel();
            if (l.x * l.x + l.y * l.y + l.z * l.z > 0.0009 || a.x * a.x + a.y * a.y + a.z * a.z > 0.01) return true;
        }
        return false;
    }

    return {
        RAPIER, world, chairs: items, movePlayer, teleportPlayer, step, resetChairs,
        pickChair, grab, release, shove, chairsMoving,
        get grabbed() { return grabbed; },
    };
}
