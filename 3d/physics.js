import RAPIER from './lib/rapier.es.js';

/**
 * Rigid-body physics for the room (Rapier).
 *  - walls, floor, ceiling and big furniture are fixed colliders
 *  - the visitor is a kinematic capsule driven by a character controller
 *  - chairs and small props (bottles, cans) are dynamic bodies whose collider is the convex hull of their mesh
 */
const G_PLAYER = 0x0001FFFB;   // collides with everything except small props (they'd just get in the way of walking)
const G_SMALL  = 0x0004FFF6;   // small props: collide with furniture, chairs and each other, but not with the visitor
const G_HATS   = 0x0200FDF6;   // the mannequin head and its hats: they collide with everything small but not with each other (they start out overlapping, worn)
const G_CHAIR  = 0x0002F7F7;   // chairs: collide with everything except the visitor-only blockers below
const G_NO_CHAIR = 0x0800FFFD;   // the bed's detailed shape: everything touches it except chairs (they use a few plain boxes instead, which is far cheaper)
const G_CHAIR_ONLY = 0x10000002;   // plain boxes that only chairs feel
const G_PLAYER_ONLY = 0x00080001;   // invisible blockers that stop the visitor walking into furniture (nothing else sees them)
const G_RAY    = 0x0010FFF7;   // pick rays ignore those blockers
const G_BARRIER = 0x0020FFFF;  // the museum's invisible wall: solid to everything that moves, but invisible to focus rays
const G_BALL_MINE   = 0x0040FFC6;   // a ball I threw (passes through the museum's invisible wall): bounces off the walls, and knocks my objects about (but not me, and rays pass through it)
const G_BALL_THEIRS = 0x0040FFC0;   // someone else's ball (a picture of it): bounces off the walls only; their own computer does the knocking
const G_SHOT        = 0x0040FFC6;   // what a flying arrow can hit
const G_SCENERY = 0x01000040;  // distant scenery (the mountain, the water tower): only balls and arrows can touch it; the visitor and the furniture ignore it
const JENGA_GRIP = 0.85, JENGA_HELD = 0.15;   // Jenga blocks grip hard while they sit, and slide easily while you are drawing one out
const G_FOCUS  = 0x0010FFD7;   // autofocus rays: they ignore the player-only blockers and the invisible wall

export async function createPhysics({
    THREE, chairNodes = [], propNodes = [], blockNodes = [], floorPads = [], solidBoxes = [], statics = [], scenery = [], boundary = null, obstacles = [], playerBoxes = [], room = null, outOfBounds = null,
    floorTop = 0, ceilingY, playerStart,
    vertical = false,            // true: the visitor has gravity and can climb stairs (the museum); false: flat floor (the bedroom)
    bouncy = null,               // (x, z, feetY) => true where landing should spring you back up (the bed)
    respawn = null, onRespawn = null,      // where a visitor who fell out of the world comes back (in the air), and what to tidy up when they do
    respawnBelow = -Infinity,    // fell below this height (feet): put the visitor back at the start
}) {
    await RAPIER.init();

    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;

    /* ---------- static shell ---------- */
    const fixedBox = (minX, maxX, minY, maxY, minZ, maxZ, friction = 0.8, groups) => {
        const hx = (maxX - minX) / 2, hy = (maxY - minY) / 2, hz = (maxZ - minZ) / 2;
        if (hx <= 0 || hy <= 0 || hz <= 0) return;
        world.createCollider(
            RAPIER.ColliderDesc.cuboid(hx, hy, hz)
                .setTranslation(minX + hx, minY + hy, minZ + hz)
                .setFriction(friction)
                .setCollisionGroups(groups ?? 0xFFFFFFFF),
        );
    };
    if (room) {                                    // the bedroom is a simple box; the museum has no shell (its barrier mesh does that job)
        const T = 1;                               // wall thickness (outside the room)
        const y0 = floorTop - T, y1 = ceilingY + T;
        fixedBox(room.minX - 1, room.maxX + 1, y0, floorTop, room.minZ - 1, room.maxZ + 1);                 // floor
        fixedBox(room.minX - 1, room.maxX + 1, ceilingY, y1, room.minZ - 1, room.maxZ + 1);                 // ceiling
        fixedBox(room.minX - T, room.minX, y0, y1, room.minZ - T, room.maxZ + T);                           // -x wall
        fixedBox(room.maxX, room.maxX + T, y0, y1, room.minZ - T, room.maxZ + T);                           // +x wall
        fixedBox(room.minX - T, room.maxX + T, y0, y1, room.minZ - T, room.minZ);                           // -z wall
        fixedBox(room.minX - T, room.maxX + T, y0, y1, room.maxZ, room.maxZ + T);                           // +z wall
        for (const o of obstacles) fixedBox(o.minX, o.maxX, Math.max(o.minY ?? floorTop, floorTop), o.maxY ?? ceilingY, o.minZ, o.maxZ);
    }

    // The visitor is stopped by simple blocks around furniture (so you can't wander into an open shelf);
    // chairs and props use the exact shapes below instead.
    for (const o of playerBoxes) fixedBox(o.minX, o.maxX, Math.max(o.minY ?? floorTop, floorTop), o.maxY ?? ceilingY, o.minZ, o.maxZ, 0.8, G_PLAYER_ONLY);

    /* ---------- furniture: collision follows the real mesh, so things can rest on a mattress or in a seat ---------- */
    const MAX_TRIMESH_TRIS = 30000;     // anything denser (the mannequin head) just gets a box
    const _v = new THREE.Vector3();
    let staticTris = 0, barrierHandle = null;
    const tagByHandle = new Map();
    function addStaticNode(node, force = false, groups, tag) {      // force: no triangle limit, and hidden meshes count (the invisible barrier)
        node.updateWorldMatrix(true, true);
        const verts = [], idx = [];
        let base = 0;
        node.traverse(o => {
            if (!o.isMesh || !o.geometry || (o.visible === false && !force)) return;
            const pos = o.geometry.attributes.position;
            if (!pos) return;
            const index = o.geometry.index;
            const tris = (index ? index.count : pos.count) / 3;
            if (tris > MAX_TRIMESH_TRIS && !force) {
                const bb = new THREE.Box3().setFromObject(o);
                fixedBox(bb.min.x, bb.max.x, Math.max(bb.min.y, floorTop), bb.max.y, bb.min.z, bb.max.z);
                return;
            }
            for (let i = 0; i < pos.count; i++) {
                _v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                verts.push(_v.x, _v.y, _v.z);
            }
            // skip zero-area triangles (stray lines in the model): physics treats them as invisible walls
            const nT = (index ? index.count : pos.count) / 3;
            for (let t = 0; t < nT; t++) {
                const a = index ? index.getX(t * 3) : t * 3, b = index ? index.getX(t * 3 + 1) : t * 3 + 1, c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
                const ax = verts[(base + a) * 3], ay = verts[(base + a) * 3 + 1], az = verts[(base + a) * 3 + 2];
                const ux = verts[(base + b) * 3] - ax, uy = verts[(base + b) * 3 + 1] - ay, uz = verts[(base + b) * 3 + 2] - az;
                const wx = verts[(base + c) * 3] - ax, wy = verts[(base + c) * 3 + 1] - ay, wz = verts[(base + c) * 3 + 2] - az;
                const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
                if (cx * cx + cy * cy + cz * cz < 1e-10) continue;
                idx.push(base + a, base + b, base + c);
            }
            base += pos.count;
            staticTris += tris;
        });
        if (idx.length >= 3) {
            const flags = RAPIER.TriMeshFlags ? RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES : undefined;
            const desc = RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), flags).setFriction(0.8);
            if (groups !== undefined) desc.setCollisionGroups(groups);
            const col = world.createCollider(desc);
            if (tag) tagByHandle.set(col.handle, tag);
            if (tag === 'barrier') barrierHandle = col.handle;
        }
    }
    // The model's floor in some rooms only holds up things that walk on it (its surface is single-sided to loose objects), so
    // anything that has to rest on such a floor gets a solid slab laid under its top surface.
    for (const o of solidBoxes) fixedBox(o.minX, o.maxX, o.minY, o.maxY, o.minZ, o.maxZ, 0.8, o.playerOnly ? G_PLAYER_ONLY : undefined);
    for (const f of floorPads) fixedBox(f.minX, f.maxX, f.top - 0.4, f.top, f.minZ, f.maxZ, 0.9);
    const tStatic = performance.now();
    const bedBounds = new THREE.Box3(), BEDISH = /bed|mattress|pillow|blanket|sheet|duvet|quilt/i;
    for (const node of statics) {
        const bedish = !!room && BEDISH.test(node.name);
        if (bedish) { node.updateWorldMatrix(true, true); bedBounds.union(new THREE.Box3().setFromObject(node)); }
        addStaticNode(node, false, bedish ? G_NO_CHAIR : undefined);
    }
    if (!bedBounds.isEmpty()) { fixedBox(bedBounds.min.x, bedBounds.max.x, Math.max(bedBounds.min.y, floorTop), Math.min(bedBounds.max.y, floorTop + 0.9), bedBounds.min.z, bedBounds.max.z, 0.6, G_CHAIR_ONLY); console.log('physics: the bed is a plain box for chairs'); }
    for (const s of scenery) if (s.node) addStaticNode(s.node, true, G_SCENERY, s.tag);
    let escapeBox = null;      // a block outside this (or far below) has got out of the structure
    if (boundary) {
        addStaticNode(boundary, true, G_BARRIER, 'barrier'); console.log('physics: invisible barrier added');
        boundary.updateWorldMatrix(true, true);
        escapeBox = new THREE.Box3().setFromObject(boundary).expandByScalar(0.4);
    }
    console.log(`physics: ${statics.length} furniture meshes, ${staticTris} triangles, ${Math.round(performance.now() - tStatic)} ms`);

    /* ---------- player ---------- */
    const RADIUS = 0.25, HALF = room && vertical ? 0.5 : 0.6;               // capsule: 1.7 m tall (1.5 m in the bedroom, so a hop on the bed still clears the 2.39 m ceiling)
    const playerBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(playerStart.x, (playerStart.y ?? floorTop) + HALF + RADIUS + 0.02, playerStart.z),
    );
    const playerCollider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(G_PLAYER), playerBody);
    const cc = world.createCharacterController(0.01);
    cc.setSlideEnabled(true);
    cc.setApplyImpulsesToDynamicBodies(false);   // we push chairs ourselves below (steadier)
    if (vertical) {                              // museum: stairs and ramps
        cc.enableAutostep(0.4, 0.12, false);     // step up kerbs and stairs of up to 40 cm
        cc.enableSnapToGround(0.35);             // stay glued to the stairs on the way down
        cc.setMaxSlopeClimbAngle(Math.PI * 0.3);
        cc.setMinSlopeSlideAngle(Math.PI * 0.4);
    }

    const FOOT = HALF + RADIUS;                    // capsule centre -> sole of the foot
    const player = { x: playerStart.x, z: playerStart.z, y: (playerStart.y ?? floorTop) + FOOT + 0.02 };   // y = capsule centre
    let railMode = false;       // sliding on a rail: the invisible barrier lets you through
    const G_PLAYER_RAIL = 0x0001FFDB;
    let vy = 0, grounded = false, sinceGround = 1, jumpGrace = 0;
    // Returns where the visitor's feet are: { x, y, z } (y only changes in the museum).
    function movePlayer(dx, dz, dt = 1 / 60) {
        let dy = 0, vyBefore = 0;
        if (vertical && dt > 0) { vy = Math.max(vy - 9.81 * dt, -(fallCap ?? 30)); dy = vy * dt; vyBefore = vy; }
        cc.computeColliderMovement(playerCollider, { x: dx, y: dy, z: dz }, undefined, railMode ? G_PLAYER_RAIL : G_PLAYER);
        // Shove any chair or block we are leaning on: it moves along with the walker.
        if (dt > 0 && (dx || dz)) for (let i = 0, n = cc.numComputedCollisions(); i < n; i++) {
            const body = cc.computedCollision(i)?.collider?.parent();
            const pb = body && pushables.get(body.handle);
            if (pb) { let vx = dx / dt, vz = dz / dt; const sp = Math.hypot(vx, vz); if (sp > 3.2) { vx *= 3.2 / sp; vz *= 3.2 / sp; } pb.setLinvel({ x: vx, y: pb.linvel().y + (snowBodies.has(body.handle) ? 0 : 0.4), z: vz }, true); continue; }       // a fallen fish: walk into it and it gets pushed along
            const ch = body && itemByHandle.get(body.handle);
            if (!ch || ch.small) continue;
            let vx = dx / dt, vz = dz / dt;
            const sp = Math.hypot(vx, vz), cap = ch.block ? 1.3 : 3.2;     // blocks are heavy: they go slowly, which also keeps them from punching through the barrier
            if (sp > cap) { vx *= cap / sp; vz *= cap / sp; }
            ch.body.setLinvel({ x: vx, y: ch.body.linvel().y, z: vz }, true);
        }
        const m = cc.computedMovement();
        player.x += m.x; player.z += m.z;
        if (vertical) {
            player.y += m.y;
            grounded = cc.computedGrounded();
            if (!grounded && vy <= 0.5 && jumpGrace <= 0) {                    // resting on the edge of a stair tread often reads as 'in the air': look straight down under the feet as well
                const fy = player.y - FOOT; let best = -Infinity;
                for (const [ox, oz] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) { const g = groundY(player.x + ox, fy + 0.5, player.z + oz); if (g > best) best = g; }
                if (best !== -Infinity && fy - best < 0.12 && fy - best > -0.3) grounded = true;
            }
            if (grounded) sinceGround = 0; else sinceGround += dt;
            if (jumpGrace > 0) jumpGrace -= dt;
            if (vy > 0) { if (m.y < dy - 0.03 && jumpGrace <= 0) vy = 0; }                                          // rising: only a bumped head ends it (stepping up a stair must never cancel a jump)
            else if (grounded || m.y > dy + 1e-4) vy = 0;
            if (grounded && vyBefore < -1.5 && jumpGrace <= 0 && bouncy?.(player.x, player.z, player.y - FOOT)) { vy = Math.min(-vyBefore * 0.75, 6.5); grounded = false; sinceGround = 1; jumpGrace = 0.14; }     // springy landing: the bed throws you back up
            if (player.y - FOOT < respawnBelow || outOfBounds?.(player.x, player.z)) { const r = respawn ?? playerStart; teleportPlayer(r.x, r.z, r.y ?? floorTop); onRespawn?.(); }
        }
        playerBody.setNextKinematicTranslation({ x: player.x, y: vertical ? player.y : playerBody.translation().y, z: player.z });
        return { x: player.x, y: player.y - FOOT, z: player.z };
    }
    function railSnap() {                                  // sliding: stay glued to the rail's top, however steeply it drops (the stair rails fall at about 35 degrees)
        const fy = player.y - FOOT, g = groundY(player.x, fy + 1.0, player.z);
        if (g === -Infinity || g > fy + 1.0 || g < fy - 1.8) return null;
        player.y = g + FOOT + 0.02; vy = 0; grounded = true; sinceGround = 0;
        playerBody.setNextKinematicTranslation({ x: player.x, y: player.y, z: player.z });
        return g;
    }
    function slideMove(dx, dz) {                           // sliding on a rail: glide straight along it, ignoring posts and the invisible wall; the rail's own top carries you up and down
        player.x += dx; player.z += dz;
        const g = railSnap();
        playerBody.setNextKinematicTranslation({ x: player.x, y: player.y, z: player.z });
        return { x: player.x, y: g !== null ? g : player.y - FOOT, z: player.z, onRail: g !== null };
    }
    function placePlayer(x, z, feetY) {                    // put the visitor exactly here (riding a handrail)
        player.x = x; player.z = z; player.y = feetY + FOOT; vy = 0; grounded = true; sinceGround = 0;
        playerBody.setNextKinematicTranslation({ x, y: player.y, z });
        return { x, y: feetY, z };
    }
    function setPlayerSolid(on) { playerCollider.setEnabled(!!on); }          // (sitting on a chair: the visitor's body stops shoving it)
    function setVy(v) { vy = v; grounded = false; sinceGround = 1; jumpGrace = 0.14; }
    function jump(speed = 5) { if (vertical && jumpGrace <= 0 && (grounded || sinceGround < 0.25)) { vy = speed; grounded = false; sinceGround = 1; jumpGrace = 0.14; return true; } return false; }       // (a quarter second after leaving the ground still counts, and stairs are fine)       // (museum only: the bedroom's floor is flat, 3d.js hops the camera there)
    let fallCap = null;                          // (an umbrella: you drift down slower than this speed)
    function teleportPlayer(x, z, feetY) {
        player.x = x; player.z = z;
        if (feetY !== undefined) player.y = feetY + FOOT + 0.02;
        vy = 0;
        const y = vertical ? player.y : playerBody.translation().y;
        playerBody.setTranslation({ x, y, z }, true);
        playerBody.setNextKinematicTranslation({ x, y, z });
    }

    /* ---------- movable things: chairs and small props ---------- */
    const v = new THREE.Vector3();
    const items = [];                      // exported as `chairs` (kept for older callers)
    const itemByHandle = new Map();

    /* A chair isn't convex (it has a seat to sit in), so its collider is a pile of boxes that follows its shape:
       the mesh is dropped into a voxel grid and neighbouring filled cells are merged into larger boxes. */
    function voxelBoxes(node, cell) {
        node.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(node);
        const min = bb.min;
        const nx = Math.ceil((bb.max.x - min.x) / cell) + 1, ny = Math.ceil((bb.max.y - min.y) / cell) + 1, nz = Math.ceil((bb.max.z - min.z) / cell) + 1;
        const occ = new Uint8Array(nx * ny * nz);
        const at = (x, y, z) => x + nx * (z + nz * y);
        const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
        const mark = (x, y, z) => {
            const ix = Math.min(nx - 1, Math.max(0, Math.floor((x - min.x) / cell)));
            const iy = Math.min(ny - 1, Math.max(0, Math.floor((y - min.y) / cell)));
            const iz = Math.min(nz - 1, Math.max(0, Math.floor((z - min.z) / cell)));
            occ[at(ix, iy, iz)] = 1;
        };
        node.traverse(o => {
            if (!o.isMesh || !o.geometry || o.visible === false) return;
            const pos = o.geometry.attributes.position, index = o.geometry.index;
            if (!pos) return;
            const w = new Float32Array(pos.count * 3);
            for (let i = 0; i < pos.count; i++) {
                _v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                w[i * 3] = _v.x; w[i * 3 + 1] = _v.y; w[i * 3 + 2] = _v.z;
            }
            const triCount = (index ? index.count : pos.count) / 3;
            for (let t = 0; t < triCount; t++) {
                const ia = index ? index.getX(t * 3) : t * 3, ib = index ? index.getX(t * 3 + 1) : t * 3 + 1, ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
                A.set(w[ia * 3], w[ia * 3 + 1], w[ia * 3 + 2]); B.set(w[ib * 3], w[ib * 3 + 1], w[ib * 3 + 2]); C.set(w[ic * 3], w[ic * 3 + 1], w[ic * 3 + 2]);
                const L = Math.max(A.distanceTo(B), A.distanceTo(C), B.distanceTo(C));
                const n = Math.min(80, Math.max(1, Math.ceil(L / (cell * 0.5))));
                for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
                    const u = i / n, vv = j / n;
                    mark(A.x + (B.x - A.x) * u + (C.x - A.x) * vv, A.y + (B.y - A.y) * u + (C.y - A.y) * vv, A.z + (B.z - A.z) * u + (C.z - A.z) * vv);
                }
            }
        });
        const seen = new Uint8Array(occ.length), boxes = [];
        const free = (x, y, z) => { const i = at(x, y, z); return occ[i] && !seen[i]; };
        for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
            if (!free(x, y, z)) continue;
            let w = 1; while (x + w < nx && free(x + w, y, z)) w++;
            let d = 1;
            grow: while (z + d < nz) { for (let k = 0; k < w; k++) if (!free(x + k, y, z + d)) break grow; d++; }
            let h = 1;
            up: while (y + h < ny) { for (let dz = 0; dz < d; dz++) for (let k = 0; k < w; k++) if (!free(x + k, y + h, z + dz)) break up; h++; }
            for (let yy = 0; yy < h; yy++) for (let zz = 0; zz < d; zz++) for (let xx = 0; xx < w; xx++) seen[at(x + xx, y + yy, z + zz)] = 1;
            boxes.push({
                minX: min.x + x * cell, maxX: min.x + (x + w) * cell,
                minY: Math.max(min.y + y * cell, floorTop + 0.01), maxY: min.y + (y + h) * cell,
                minZ: min.z + z * cell, maxZ: min.z + (z + d) * cell,
            });
        }
        return boxes.filter(b => b.maxY - b.minY > 0.005);
    }

    function addChairBody(node, mass) {
        let boxes = [];
        for (const cell of [0.04, 0.055, 0.075, 0.1, 0.13]) {       // coarser until it's a sensible number of boxes (fewer boxes: a chair sliding against the bed's many triangles costs much less)
            boxes = voxelBoxes(node, cell);
            if (boxes.length <= 150) break;
        }
        if (!boxes.length) return null;
        const all = new THREE.Box3();
        for (const b of boxes) all.expandByPoint(_v.set(b.minX, b.minY, b.minZ)).expandByPoint(_v.set(b.maxX, b.maxY, b.maxZ));
        const c = all.getCenter(new THREE.Vector3());
        const body = world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setLinearDamping(0.6).setAngularDamping(2.5).enabledRotations(false, true, false).setCanSleep(true),          // (a light kind of continuous collision: a chair dragged quickly can't slip into a wall, without slowing things down against the bed)
        );
        const each = mass / boxes.length;
        let first = null;
        for (const b of boxes) {
            const col = world.createCollider(
                RAPIER.ColliderDesc.cuboid((b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2, (b.maxZ - b.minZ) / 2)
                    .setTranslation((b.minX + b.maxX) / 2 - c.x, (b.minY + b.maxY) / 2 - c.y, (b.minZ + b.maxZ) / 2 - c.z)
                    .setMass(each).setFriction(0.7).setRestitution(0.05).setCollisionGroups(G_CHAIR),
                body,
            );
            first ??= col;
        }
        console.log(`physics: ${node.name} -> ${boxes.length} boxes`);
        const sz = all.getSize(new THREE.Vector3());
        return { body, collider: first, center: c, radius: 0.25 * (sz.x + sz.z), halfY: sz.y / 2 };
    }

    /* A block is a plain box that can tumble any way (unlike chairs, which stay upright). Starts asleep so a stack stays stacked. */
    let blockLift = 0;     // the stack is raised by this much so nothing starts buried in the (paper-thin) floor
    function measureBlockLift(nodes) {
        world.updateSceneQueries?.();
        for (const { node, jenga } of nodes) {
            node.updateWorldMatrix(true, true);
            const bb = new THREE.Box3().setFromObject(node), c = bb.getCenter(new THREE.Vector3());
            const hit = world.castRay(new RAPIER.Ray({ x: c.x, y: bb.min.y + 0.3, z: c.z }, { x: 0, y: -1, z: 0 }), 0.9, true);
            if (!hit) continue;
            const floorY = bb.min.y + 0.3 - (hit.timeOfImpact ?? hit.toi ?? 0);
            if (jenga) node.userData.lift = Math.max(node.userData.lift ?? 0, floorY + 0.004 - bb.min.y);     // (each tower sits on its own floor)
            else blockLift = Math.max(blockLift, floorY + 0.004 - bb.min.y);
        }
        if (blockLift > 0) console.log(`physics: raising the blocks ${(blockLift * 100).toFixed(1)} cm onto the floor`);
    }
    function addBlockBody(node, mass, opts = {}) {
        node.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(node);
        const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
        c.y += opts.jenga ? (node.userData.lift ?? 0) : blockLift;
        const body = world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setLinearDamping(0.25).setAngularDamping(1.0).setCanSleep(true).setSleeping(true).setCcdEnabled(true),
        );
        const collider = world.createCollider(
            RAPIER.ColliderDesc.cuboid(sz.x / 2 * 0.998, sz.y / 2 * 0.998, sz.z / 2 * 0.998)
                .setMass(mass).setFriction(opts.jenga ? JENGA_GRIP : 0.8).setRestitution(opts.jenga ? 0 : 0.02).setCollisionGroups(G_CHAIR),
            body,
        );
        const item = {
            node, body, collider, small: false, block: true, jenga: !!opts.jenga, floorY: opts.floorY, mass, center: c.clone(), startY: c.y, synced: false,
            radius: 0, halfY: sz.y / 2,
            world0: node.matrixWorld.clone(),
            parentInv: node.parent ? node.parent.matrixWorld.clone().invert() : new THREE.Matrix4(),
        };
        items.push(item);
        itemByHandle.set(body.handle, item);
        return item;
    }

    function addItem(node, { mass, small, block, jenga, floorY, group }) {
        if (block) return addBlockBody(node, mass, { jenga, floorY });
        if (!small) {
            const made = addChairBody(node, mass);
            if (made) {
                const item = {
                    node, body: made.body, collider: made.collider, small: false, mass, center: made.center.clone(), startY: made.center.y, synced: false,
                    radius: made.radius, halfY: made.halfY,
                    world0: node.matrixWorld.clone(),
                    parentInv: node.parent ? node.parent.matrixWorld.clone().invert() : new THREE.Matrix4(),
                };
                items.push(item);
                for (let i = 0; i < made.body.numColliders(); i++) itemByHandle.set(made.body.handle, item);
                return item;
            }
        }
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
        if (small) desc.setFriction(0.45).setRestitution(0.18).setCollisionGroups(group === 'hats' ? G_HATS : G_SMALL);
        else desc.setFriction(0.7).setRestitution(0.05).setCollisionGroups(G_CHAIR);

        const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setCanSleep(true).setCcdEnabled(true);   // (continuous: thin glasses can't slip through a wall)
        if (small) bd.setLinearDamping(0.15).setAngularDamping(0.5).setSleeping(true).setCcdEnabled(true);          // starts asleep so a tidy shelf stays tidy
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
    for (const { node, mass = 0.4, group } of propNodes) addItem(node, { mass, small: true, group });
    measureBlockLift(blockNodes);
    for (const { node, mass = 30, jenga, floorY } of blockNodes) addItem(node, { mass, block: true, jenga, floorY });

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

    // Hooks for multiplayer (all optional): onTouch(item) just before the visitor grabs or shoves something,
    // onReset() when everything is put back (not called when resetChairs(true) is used by the network code).
    const hooks = { onTouch: null, onReset: null, onResetJenga: null };
    function putBack(ch) {
        ch.body.setTranslation(ch.center, true);
        ch.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        ch.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        ch.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        ch.synced = false;
        if (ch.small || ch.block) ch.body.sleep();
    }
    function resetChairs(silent = false) {           // everything except the Jenga tower
        release();
        for (const ch of items) if (!ch.jenga) putBack(ch);
        syncMeshes();
        if (!silent) hooks.onReset?.();
    }
    function resetJenga(silent = false) {            // only the Jenga tower
        release();
        for (const ch of items) if (ch.jenga) putBack(ch);
        syncMeshes();
        if (!silent) hooks.onResetJenga?.();
    }

    /* ---------- grab / shove ---------- */
    let grabbed = null, grabDist = 1.3;

    function pickChair(origin, dir, maxDist = 2.4) {
        const ray = new RAPIER.Ray(origin, dir);
        const hit = world.castRay(ray, maxDist, true, undefined, G_RAY, playerCollider);
        const toi = hit ? (hit.timeOfImpact ?? hit.toi ?? 0) : maxDist;
        const body = hit && hit.collider.parent();
        const direct = body && itemByHandle.get(body.handle);
        const at = t => ({ x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t });
        if (direct) return { chair: direct, dist: toi, point: at(toi) };

        // Aim assist for chairs: their frames are open, so a ray can slip between the bars. Treat each chair as
        // a loose upright cylinder, as long as nothing solid is in front of it.
        let best = null;
        for (const it of items) {
            if (it.small || it.block) continue;
            const p = it.body.translation();
            const ox = origin.x - p.x, oz = origin.z - p.z;
            const a = dir.x * dir.x + dir.z * dir.z;
            if (a < 1e-6) continue;
            const b = ox * dir.x + oz * dir.z, c = ox * ox + oz * oz - it.radius * it.radius;
            const disc = b * b - a * c;
            if (disc < 0) continue;
            const sq = Math.sqrt(disc);
            let tIn = Math.max(0, (-b - sq) / a), tOut = (-b + sq) / a;          // where the ray is inside the circle
            const ylo = p.y - it.halfY, yhi = p.y + it.halfY;                     // ...and inside the height band
            if (Math.abs(dir.y) > 1e-6) {
                const ta = (ylo - origin.y) / dir.y, tb = (yhi - origin.y) / dir.y;
                tIn = Math.max(tIn, Math.min(ta, tb)); tOut = Math.min(tOut, Math.max(ta, tb));
            } else if (origin.y < ylo || origin.y > yhi) continue;
            if (tIn <= tOut && tIn < toi && (!best || tIn < best.dist)) best = { chair: it, dist: tIn, point: at(tIn) };
        }
        return best;
    }

    // How far away is whatever is under the crosshair? (for depth-of-field autofocus)
    function focusDistance(origin, dir, maxDist = 80) {
        const hit = world.castRay(new RAPIER.Ray(origin, dir), maxDist, true, undefined, G_FOCUS, playerCollider);
        return hit ? (hit.timeOfImpact ?? hit.toi ?? maxDist) : maxDist;
    }

    let grabOff = null;
    function grab(origin, dir) {
        const h = pickChair(origin, dir);
        if (!h) return false;
        hooks.onTouch?.(h.chair);
        grabbed = h.chair;
        grabOff = null;
        if (grabbed.jenga) grabbed.collider.setFriction(JENGA_HELD);
        if (grabbed.jenga) { const t0 = grabbed.body.translation(); grabOff = { x: t0.x - h.point.x, y: t0.y - h.point.y, z: t0.z - h.point.z }; }     // (a Jenga block is held by the spot you grabbed, not its middle)
        grabDist = grabbed.small ? Math.min(1.5, Math.max(0.8, h.dist)) : grabbed.jenga ? Math.min(3.2, Math.max(0.9, h.dist)) : grabbed.block ? Math.min(3.0, Math.max(1.9, h.dist + 0.6)) : Math.min(2.0, Math.max(1.1, h.dist + 0.3));
        grabbed.body.setGravityScale(0, true);
        grabbed.body.wakeUp();
        return true;
    }
    function release() {
        if (!grabbed) return;
        grabbed.body.setGravityScale(1, true);
        if (grabbed.jenga) grabbed.collider.setFriction(JENGA_GRIP);
        grabbed = null;
    }
    function shove(origin, dir) {
        const h = pickChair(origin, dir, 2.6);
        if (!h) return false;
        hooks.onTouch?.(h.chair);
        const k = h.chair.mass * 1.6;                  // about 1.6 m/s whatever the weight
        h.chair.body.applyImpulseAtPoint({ x: dir.x * k, y: h.chair.small ? 0.15 * k : 0, z: dir.z * k }, h.point, true);
        return true;
    }

    /* ---------- thrown things (see toss.js) ---------- */
    function addBall(pos, vel, mine = true, radius = 0.09, gravityScale = 1) {
        const body = world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setLinvel(vel.x, vel.y, vel.z).setCcdEnabled(true).setLinearDamping(gravityScale < 1 ? 0 : 0.05).setAngularDamping(0.8).setGravityScale(gravityScale),
        );
        world.createCollider(
            RAPIER.ColliderDesc.ball(radius).setMass(0.4).setRestitution(0.55).setFriction(0.5).setCollisionGroups(mine ? G_BALL_MINE : G_BALL_THEIRS),
            body,
        );
        return body;
    }
    /* Rapier's own contacts miss some thin parts of the museum (stair treads, rails) for small fast balls, so each frame
       the ball's path is also checked with a ray, and the ball bounces off whatever fixed surface the ray finds. */
    const ballPrev = new Map();
    function guardBall(body, radius = 0.09, restitution = 0.5) {
        const t = body.translation(), p = ballPrev.get(body.handle);
        ballPrev.set(body.handle, { x: t.x, y: t.y, z: t.z });
        if (!p) return;
        const dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z, L = Math.hypot(dx, dy, dz);
        if (L < 1e-5 || L > 5) return;
        const dir = { x: dx / L, y: dy / L, z: dz / L };
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(p, dir), L + radius, true, undefined, G_SHOT, undefined, body);
        if (!hit || hit.collider.parent()) return;                       // only fixed scenery; movable things handle themselves
        const n = hit.normal, toi = hit.timeOfImpact ?? hit.toi ?? 0;
        const v = body.linvel(), vn = v.x * n.x + v.y * n.y + v.z * n.z;
        if (vn >= 0) return;                                              // already moving away: Rapier handled it
        if (n.x * dir.x + n.y * dir.y + n.z * dir.z > 0) { n.x = -n.x; n.y = -n.y; n.z = -n.z; }   // face the side the ball came from
        const e = -vn > 1.2 ? restitution : 0;                            // slow touches settle instead of jittering
        const k = (1 + e) * vn;
        const px = p.x + dir.x * Math.max(0, toi - radius) , py = p.y + dir.y * Math.max(0, toi - radius), pz = p.z + dir.z * Math.max(0, toi - radius);
        body.setTranslation({ x: px + n.x * 0.005, y: py + n.y * 0.005, z: pz + n.z * 0.005 }, true);
        body.setLinvel({ x: (v.x - k * n.x) * 0.92, y: v.y - k * n.y, z: (v.z - k * n.z) * 0.92 }, true);
    }
    /* A fish that has run out of time falls to the floor as a small tumbling body (it hits the furniture and the walls, not the visitor). */
    const G_FISH = 0x0042FFFF;   // fish that have fallen: they bump into everything, the visitor (who can push them), the mountain and thrown balls
    const pushables = new Map(), snowBodies = new Set();
    function addFishBody(pos, vel, halfLen, halfRad, quat) {
        const body = world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }).setLinvel(vel.x, vel.y, vel.z).setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 6 }).setCcdEnabled(true).setLinearDamping(0.15).setAngularDamping(0.6),
        );
        world.createCollider(RAPIER.ColliderDesc.cuboid(halfLen, halfRad, halfRad * 0.7).setMass(0.7).setRestitution(0.3).setFriction(0.7).setCollisionGroups(G_FISH), body);
        pushables.set(body.handle, body);
        return body;
    }
    /* Like castSurface but only the fixed museum counts (no furniture, nothing that moves): the fish steer by it, and it must give every player the same answer. */
    const G_STATIC_RAY = 0x0040FB86;      // (G_SURFACE without the couch-play guests' group, 0x0400: a guest's own body is not part of the fixed museum, and a ray from inside it would always "hit a roof")
    function castStatic(from, dir, maxDist) {
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(from, dir), maxDist, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, G_STATIC_RAY, playerCollider);
        if (!hit) return null;
        const dist = hit.timeOfImpact ?? hit.toi ?? 0;
        return { dist, normal: hit.normal ? { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z } : null };
    }
    function removeBody(body) { pushables.delete(body.handle); snowBodies.delete(body.handle); try { world.removeRigidBody(body); } catch { /* already gone */ } }
    /* Sweep a short line (one frame of an arrow's flight). Returns { dist, point, item } or null. */
    function castShot(from, dir, maxDist) {
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(from, dir), maxDist, true, undefined, G_SHOT, playerCollider);
        if (!hit) return null;
        const dist = hit.timeOfImpact ?? hit.toi ?? 0;
        const body = hit.collider.parent();
        return { dist, normal: hit.normal ? { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z } : null, point: { x: from.x + dir.x * dist, y: from.y + dir.y * dist, z: from.z + dir.z * dist }, item: (body && itemByHandle.get(body.handle)) || null, tag: tagByHandle.get(hit.collider.handle) || null };
    }
    /* Like castShot, but flying balls (including the egg that is breaking right there) are invisible to it: only the scenery and the furniture count. */
    const G_SURFACE = 0x0040FF86;
    function castSurface(from, dir, maxDist) {
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(from, dir), maxDist, true, undefined, G_SURFACE, playerCollider);
        if (!hit) return null;
        const dist = hit.timeOfImpact ?? hit.toi ?? 0;
        const body = hit.collider.parent();
        return { dist, normal: hit.normal ? { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z } : null, point: { x: from.x + dir.x * dist, y: from.y + dir.y * dist, z: from.z + dir.z * dist }, item: (body && itemByHandle.get(body.handle)) || null };
    }
    function pushItem(item, dir, impulse, point) {
        hooks.onTouch?.(item);
        item.body.applyImpulseAtPoint({ x: dir.x * impulse, y: dir.y * impulse, z: dir.z * impulse }, point, true);
    }

    function step(dt, camPos, camDir) {
        world.timestep = Math.min(Math.max(dt, 1 / 144), 1 / 30);
        if (grabbed) {
            const b = grabbed.body, t = b.translation();
            let tx = camPos.x + camDir.x * grabDist + (grabOff ? grabOff.x : 0), tz = camPos.z + camDir.z * grabDist + (grabOff ? grabOff.z : 0), tyHold = null;
            if (grabbed.hold) {            // held in the hand: off to the lower right, and pulled in when a wall is in the way, so it never goes through
                const h = grabbed.hold; let f = h.fwd;
                const hit = world.castRay(new RAPIER.Ray(camPos, camDir), f + 0.2, true, undefined, G_FOCUS, playerCollider, grabbed.body);
                if (hit) f = Math.max(0.15, (hit.timeOfImpact ?? hit.toi ?? 0) - 0.2);
                const rl = Math.hypot(camDir.x, camDir.z) || 1, rx = -camDir.z / rl, rz = camDir.x / rl, side = hit ? h.right * Math.min(1, f / h.fwd) : h.right;
                tx = camPos.x + camDir.x * f + rx * side; tz = camPos.z + camDir.z * f + rz * side; tyHold = camPos.y + camDir.y * f + h.down;
            }
            // chairs are dragged along the floor; small things are held where you look
            const ty = tyHold !== null ? tyHold : grabbed.small ? Math.max(camPos.y + camDir.y * grabDist, floorTop + 0.1)
                : grabbed.block ? Math.max(camPos.y + camDir.y * grabDist, (grabbed.floorY ?? floorTop) + grabbed.halfY + 0.02) + (grabOff ? grabOff.y : 0)
                : grabbed.startY + 0.12;
            const k = grabbed.small ? 14 : grabbed.jenga ? 6 : grabbed.block ? 7 : 9, vmax = grabbed.small ? 6 : grabbed.jenga ? 2.0 : grabbed.block ? 4 : 3.2;     // (a Jenga block is drawn out slowly, so the tower can survive)
            let vx = (tx - t.x) * k, vy = (ty - t.y) * k, vz = (tz - t.z) * k;
            const s = Math.hypot(vx, vy, vz);
            if (s > vmax) { vx *= vmax / s; vy *= vmax / s; vz *= vmax / s; }
            b.setLinvel({ x: vx, y: vy, z: vz }, true); grabbed.pull = Math.hypot(vx, vy, vz);
            const w = b.angvel();
            if (!grabbed.hold) { const aw = grabbed.jenga ? 0.5 : 0.8; b.setAngvel({ x: w.x * aw, y: w.y * (grabbed.jenga ? 0.6 : 0.9), z: w.z * aw }, true); }      // (a flashlight in the hand steers its own turning)
        }
        world.step();
        for (const ch of items) {                // a chair that is lodged in something goes back to where it last moved freely (instead of waiting for a reset)
            if (ch.small || ch.block) continue;
            const b = ch.body, t = b.translation();
            if (t.y !== t.y || t.y < floorTop - 2) { if (grabbed === ch) release(); putBack(ch); continue; }
            const l = b.linvel(), sp = Math.hypot(l.x, l.y, l.z);
            ch.goodT = (ch.goodT ?? 0) + dt;
            const pulling = grabbed === ch && (ch.pull ?? 0) > 1.0;
            if (pulling && sp < 0.2) ch.stuckT = (ch.stuckT ?? 0) + dt; else ch.stuckT = 0;
            if (sp > 0.3 && sp < 6) { if (ch.goodT > 0.25 && !ch.stuckT) { ch.good = { x: t.x, y: t.y, z: t.z, r: b.rotation() }; ch.goodT = 0; } }
            if (ch.stuckT > 1.0) {
                ch.stuckT = 0;
                if (grabbed === ch) release();
                if (ch.good) { b.setTranslation({ x: ch.good.x, y: ch.good.y + 0.02, z: ch.good.z }, true); b.setRotation(ch.good.r, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); b.wakeUp(); }
                else putBack(ch);
                ch.synced = false;
            }
        }
        if (escapeBox) {                        // safety net: a block that left the structure puts the whole pile back
            for (const it of items) {
                if (!it.block) continue;
                const t = it.body.translation();
                if (it.jenga) {                  // a Jenga block that somehow ends up far below its floor goes back to its place on its own
                    if (t.y < it.floorY - 3 || t.y !== t.y) { it.body.setTranslation(it.center, true); it.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); it.body.setLinvel({ x: 0, y: 0, z: 0 }, true); it.body.setAngvel({ x: 0, y: 0, z: 0 }, true); it.synced = false; }
                    continue;
                }
                if (t.y < it.startY - 6 || !(t.x > escapeBox.min.x && t.x < escapeBox.max.x && t.z > escapeBox.min.z && t.z < escapeBox.max.z) || t.y !== t.y) { if (grabbed === it) release(); putBack(it); hooks.onItemReset?.(it); }      // (only the block that left goes back; the rest of the pile stays as it is)
            }
        }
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

    /* ---- rails: is the player standing on a thin top (the ground falls away on both sides), and which way does it run? ---- */
    function groundY(x, fromY, z) {
        const h = world.castRay(new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 12, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, G_SURFACE, playerCollider);
        return h ? fromY - (h.timeOfImpact ?? h.toi ?? 0) : -Infinity;
    }
    function railProbe(x, z, refY, hx, hz, tol) {                  // the height of a rail that runs along (hx, hz) under (x, z), or null
        const g = groundY(x, refY + 0.6, z); if (g === -Infinity || Math.abs(g - refY) > tol) return null;
        const px = -hz, pz = hx, d = 0.5;
        if (groundY(x + px * d, g + 0.6, z + pz * d) > g - 0.4 || groundY(x - px * d, g + 0.6, z - pz * d) > g - 0.4) return null;
        return g;
    }
    function findRail(x, z, feetY, lookX, lookZ) {                  // standing on a rail? returns the way to slide (downhill along the rail; on a level one, the way you are looking), or null
        let best = null, bestScore = -Infinity;
        for (let k = 0; k < 16; k++) {
            const a = k / 16 * Math.PI * 2, hx = Math.cos(a), hz = Math.sin(a);
            const g0 = railProbe(x, z, feetY, hx, hz, 0.45); if (g0 === null) continue;
            const g1 = railProbe(x + hx * 0.7, z + hz * 0.7, feetY, hx, hz, 1.4); if (g1 === null) continue;       // it has to carry on a little way ahead
            const score = (g0 - g1) * 0.3 + (hx * lookX + hz * lookZ) * 2;       // the way you are facing decides; downhill only breaks ties
            if (score > bestScore) { bestScore = score; best = { hx, hz }; }
        }
        return best;
    }
    function narrowTop(x, z, g) {                                    // is this a narrow top (several of the spots round it fall away)? Corners and bends count too, unlike the straight-rail test
        let low = 0;
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; if (groundY(x + Math.cos(a) * 0.5, g + 0.6, z + Math.sin(a) * 0.5) < g - 0.4) low++; }
        return low >= 5;
    }
    const STEER_FAN = [0, 0.2, -0.2, 0.4, -0.4, 0.65, -0.65, 0.9, -0.9, 1.2, -1.2, 1.55, -1.55, 1.9, -1.9, 2.2, -2.2];
    function railSteer(x, z, feetY, hx, hz, reach, wideOK = false, backX = 0, backZ = 0) {
        const r = railSteer0(x, z, feetY, hx, hz, reach, wideOK, backX, backZ); if (!r) return r;
        const gc = groundY(x, feetY + 0.8, z), lx = -r.hz, lz = r.hx;                 // drifted off to one side of a thin rail? lean back onto it
        const gl = groundY(x + lx * 0.3, feetY + 0.8, z + lz * 0.3), gr = groundY(x - lx * 0.3, feetY + 0.8, z - lz * 0.3);
        let da = 0; if (gl > gc + 0.15 && gl >= gr) da = 0.4; else if (gr > gc + 0.15) da = -0.4;
        const c = Math.cos(da), s = Math.sin(da);
        return { hx: r.hx, hz: r.hz, narrow: r.narrow, mx: r.hx * c - r.hz * s, mz: r.hx * s + r.hz * c };      // (hx, hz) is the way the rail runs; (mx, mz) is how to move this frame, leaning back onto it
    }
    function railSteer0(x, z, feetY, hx, hz, reach, wideOK, backX, backZ) {   // while sliding: follow the rail round bends; null when it really ends. wideOK: the rail was narrow a moment ago, so a cross-beam or post (which makes the top look wide) is not an end
        const ok = (px, pz) => { const g = groundY(px, feetY + 1.0, pz); return g !== -Infinity && Math.abs(g - feetY) <= 1.4 ? g : null; };
        for (const da of STEER_FAN) {
            const c = Math.cos(da), s = Math.sin(da), nx = hx * c - hz * s, nz = hx * s + hz * c;
            if (nx * backX + nz * backZ > 0.5) continue;                 // never turn back the way we came
            const g = ok(x + nx * reach, z + nz * reach); if (g === null) continue;
            if (ok(x + nx * reach * 0.5, z + nz * reach * 0.5) === null) continue;
            if (narrowTop(x + nx * reach, z + nz * reach, g)) return { hx: nx, hz: nz, narrow: true };
        }
        for (const da of [0, 0.25, -0.25]) {                         // a small gap in the rail: carry on straight over it
            const c = Math.cos(da), s = Math.sin(da), nx = hx * c - hz * s, nz = hx * s + hz * c;
            const g = groundY(x + nx * reach * 2.6, feetY + 1.2, z + nz * reach * 2.6);
            if (g !== -Infinity && Math.abs(g - feetY) < 1.6 && narrowTop(x + nx * reach * 2.6, z + nz * reach * 2.6, g)) return { hx: nx, hz: nz, narrow: true };
        }
        if (wideOK) {                                                // a beam or post under the rail: keep going where there is still a top at about this height, turning as little as possible
            for (const da of STEER_FAN) {
                const c = Math.cos(da), s = Math.sin(da), nx = hx * c - hz * s, nz = hx * s + hz * c;
                if (nx * backX + nz * backZ > 0.5) continue;
                if (ok(x + nx * reach, z + nz * reach) === null || ok(x + nx * reach * 0.5, z + nz * reach * 0.5) === null || ok(x + nx * reach * 2, z + nz * reach * 2) === null) continue;
                return { hx: nx, hz: nz, narrow: false };
            }
        }
        return null;
    }
    /* Snowballs: a few snowballs gather into one big ball that can be pushed along (it collides with the visitor like a fallen fish does). */
    function addSnowball(pos, radius) {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true).setLinearDamping(0.45).setAngularDamping(0.5));
        const collider = world.createCollider(RAPIER.ColliderDesc.ball(radius).setMass(snowMass(radius)).setRestitution(0).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min).setFriction(1.0).setCollisionGroups(G_FISH), body);
        pushables.set(body.handle, body); snowBodies.add(body.handle);
        return { body, collider };
    }
    const snowMass = r => 90 * r * r * r * 4.19;
    function resizeSnowball(s, radius) { s.collider.setRadius(radius); s.collider.setMass(snowMass(radius)); }
    /* A grabbable small thing added after the start (the flashlights). */
    function addProp(node, mass = 0.4) { return addItem(node, { mass, small: true }); }
    /* Where could something be set down on a ledge or rail? Drops rays over a grid and keeps the spots where the top is thin (the ground falls away at least
       half a metre on both sides along one direction), such as the tops of low walls and rails. */
    function barrierBetween(x0, y0, z0, x1, y1, z1) {              // does the straight way from one point to another cross the invisible barrier?
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz); if (L < 1e-6 || barrierHandle === null) return false;
        const h = world.castRay(new RAPIER.Ray({ x: x0, y: y0, z: z0 }, { x: dx / L, y: dy / L, z: dz / L }), L, false, undefined, undefined, undefined, undefined, c => c.handle === barrierHandle);
        return !!h;
    }
    function findLedges(minX, maxX, minZ, maxZ, topY, step = 0.4) {
        const rayDown = (x, z) => { const h = world.castRay(new RAPIER.Ray({ x, y: topY, z }, { x: 0, y: -1, z: 0 }), 60, true, undefined, G_FOCUS, playerCollider); return h ? topY - (h.timeOfImpact ?? h.toi ?? 0) : -Infinity; };
        const out = [];
        for (let x = minX; x <= maxX; x += step) for (let z = minZ; z <= maxZ; z += step) {
            const y = rayDown(x, z); if (y === -Infinity) continue;
            const d = 0.55, lowX = rayDown(x - d, z) < y - 0.5 && rayDown(x + d, z) < y - 0.5, lowZ = rayDown(x, z - d) < y - 0.5 && rayDown(x, z + d) < y - 0.5;
            if (lowX !== lowZ) { const nb = lowX ? [rayDown(x - d, z), rayDown(x + d, z)] : [rayDown(x, z - d), rayDown(x, z + d)]; out.push({ x, y, z, along: lowX ? 'z' : 'x', drop: y - Math.max(...nb) }); }          // (a post would be low on both: skip those; drop = how far the ground falls away beside it)
        }
        return out;
    }

    /* ---------- couch play: more people on the same screen. Each one is another body in this world (it walks, jumps and falls like the visitor, but takes no part in pushing chairs, rails or bouncing) ---------- */
    function makeGuest(sx, sz, sFeetY) {
        const GG = 0x0400FFFA;                                           // (its own group: it does not bump the visitor or the other guests, and everything else treats it like the visitor)
        const gbody = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(sx, sFeetY + FOOT + 0.02, sz));
        const gcol = world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(GG), gbody);
        const gcc = world.createCharacterController(0.01);
        gcc.setSlideEnabled(true); gcc.setApplyImpulsesToDynamicBodies(false);
        if (vertical) { gcc.enableAutostep(0.4, 0.12, false); gcc.enableSnapToGround(0.35); gcc.setMaxSlopeClimbAngle(Math.PI * 0.3); gcc.setMinSlopeSlideAngle(Math.PI * 0.4); }
        const g = { x: sx, z: sz, y: sFeetY + FOOT + 0.02 };
        let gvy = 0, gground = false, gsince = 1, ggrace = 0;
        return {
            move(dx, dz, dt = 1 / 60) {
                let dy = 0;
                if (vertical && dt > 0) { gvy = Math.max(gvy - 9.81 * dt, -(fallCap ?? 30)); dy = gvy * dt; }
                gcc.computeColliderMovement(gcol, { x: dx, y: dy, z: dz }, undefined, GG);
                const m = gcc.computedMovement();
                g.x += m.x; g.z += m.z;
                if (vertical) {
                    g.y += m.y; gground = gcc.computedGrounded();
                    if (gground) gsince = 0; else gsince += dt;
                    if (ggrace > 0) ggrace -= dt;
                    if (gvy > 0) { if (m.y < dy - 0.03 && ggrace <= 0) gvy = 0; } else if (gground || m.y > dy + 1e-4) gvy = 0;
                }
                gbody.setNextKinematicTranslation({ x: g.x, y: vertical ? g.y : gbody.translation().y, z: g.z });
                return { x: g.x, y: g.y - FOOT, z: g.z, grounded: gground };
            },
            jump(speed = 5) { if (vertical && ggrace <= 0 && (gground || gsince < 0.25)) { gvy = speed; gground = false; gsince = 1; ggrace = 0.14; return true; } return false; },
            teleport(x, z, feetY, keepVy = false) { g.x = x; g.z = z; if (feetY !== undefined) g.y = feetY + FOOT + 0.02; if (!keepVy) gvy = 0; gbody.setTranslation({ x, y: g.y, z }, true); gbody.setNextKinematicTranslation({ x, y: g.y, z }); },
            get grounded() { return gground; },
            get feet() { return { x: g.x, y: g.y - FOOT, z: g.z }; },
            dispose() { try { world.removeCollider(gcol, false); world.removeRigidBody(gbody); } catch { /* fine */ } },
        };
    }
    return {
        RAPIER, world, makeGuest, chairs: items, resetItem: i => { const it = items[i]; if (!it) return; if (grabbed === it) release(); putBack(it); syncMeshes(); }, movePlayer, teleportPlayer, setFallCap: v => { fallCap = v; }, step, addBox: (a, b, c, d, e, f) => fixedBox(a, b, c, d, e, f), resetChairs,
        pickChair, grab, release, shove, jump, findRail, railSteer, barrierBetween, placePlayer, setVy, setPlayerSolid, railSnap, slideMove, groundAt: (x, z, fromY) => groundY(x, fromY, z), setRailMode: v => { railMode = !!v; }, addSnowball, resizeSnowball, addProp, findLedges, chairsMoving, focusDistance, vertical, hooks, syncMeshes, resetJenga, addBall, guardBall, removeBody, addFishBody, castStatic, castShot, castSurface, pushItem,
        get grabbed() { return grabbed; },
        get grounded() { return grounded; },
    };
}
