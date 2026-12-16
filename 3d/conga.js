/* Conga lines. Press J near somebody (best when you look at them) to take their hand: you now follow them, and a string of paper bunting
   links the two of you. Somebody can take your hand in turn, and so on down the line. Press J again to let go.
   Nobody is dragged around: you only get pulled along gently when you fall more than a couple of metres behind the one in front, so
   you can still wander off and look at things. (Who follows whom is kept on the server, so everybody sees the same string.) */
export function createConga({ THREE, scene, camera, player, mp, toast = () => {}, sfx = null }) {
    const HOLD = 1.7, REACH = 4.5, GIVE_UP = 16;
    const COLS = [0xff6031, 0xffe49f, 0x2d8cff, 0xfffaf0];
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.06, 0, 0, 0.06, 0, 0, 0, -0.14, 0], 3)); flagGeo.computeVertexNormals();
    const flagMats = COLS.map(c => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    const stringMat = new THREE.LineBasicMaterial({ color: 0x1c1814 });
    const group = new THREE.Group(); group.name = 'conga'; scene.add(group);
    const links = new Map();                                                          // follower id (or 'me') -> { line, flags }
    const FLAGS = 9, SEG = 14;
    function makeLink() {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
        const line = new THREE.Line(g, stringMat); line.frustumCulled = false; line.raycast = () => {};
        const flags = []; for (let i = 0; i < FLAGS; i++) { const f = new THREE.Mesh(flagGeo, flagMats[i % COLS.length]); f.raycast = () => {}; flags.push(f); group.add(f); }
        group.add(line); return { line, flags };
    }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
    function drawLink(l, from, to, t) {
        const d = from.distanceTo(to), sag = Math.min(0.5, 0.08 + d * 0.12), pos = l.line.geometry.attributes.position;
        for (let i = 0; i <= SEG; i++) { const k = i / SEG; p.lerpVectors(from, to, k); p.y -= Math.sin(Math.PI * k) * sag; pos.setXYZ(i, p.x, p.y, p.z); }
        pos.needsUpdate = true;
        l.flags.forEach((f, i) => {
            const k = (i + 1) / (FLAGS + 1); p.lerpVectors(from, to, k); p.y -= Math.sin(Math.PI * k) * sag;
            f.position.copy(p); f.rotation.y = Math.atan2(to.x - from.x, to.z - from.z) + Math.PI / 2; f.rotation.z = Math.sin(t * 2.4 + i * 1.7) * 0.18;
        });
    }
    const posOf = id => id === mp.myId ? player.pos : mp.avatarPos(id);
    const nearest = () => {                                                           // whoever you are looking at, or else the closest person in reach
        camera.getWorldDirection(a); let best = null, bs = -1;
        for (const o of mp.players) {
            b.copy(o.pos).sub(camera.position); const d = b.length(); if (d > REACH || d < 0.2 || Math.abs(o.pos.y - player.pos.y) > 2.2) continue;
            const score = b.normalize().dot(a) * 2 - d / REACH; if (score > bs) { bs = score; best = o; }
        }
        return best;
    };
    function toggle() {
        if (!mp?.connected) return;
        if (mp.myConga !== null) { mp.sendConga(null); toast('You let go', 1200); sfx?.play('conga_let_go'); return; }
        const t = nearest();
        if (!t) { toast('Nobody close enough to hold hands with', 1600); return; }
        mp.sendConga(t.id); toast(`Holding ${t.name || 'their'} hand (J to let go)`, 1800); sfx?.play('conga_join');
    }
    const want = new Set(); let far = 0;
    return {
        toggle,
        get following() { return mp?.myConga ?? null; },
        /** how far (x, z in metres per second) the line should pull you this moment */
        pull(dt = 0.016) {
            const id = mp?.myConga; if (id == null) return null;
            const q = posOf(id); if (!q) return null;
            const dx = q.x - player.pos.x, dz = q.z - player.pos.z, d = Math.hypot(dx, dz);
            if (d > GIVE_UP || Math.abs(q.y - player.pos.y) > 4) { far += dt; if (far > 2) { far = 0; mp.sendConga(null); toast('The line got too far away', 1500); } return null; }
            far = 0;
            if (d <= HOLD) return null;
            const sp = Math.min(6, (d - HOLD) * 3.2); return { x: dx / d * sp, z: dz / d * sp };
        },
        update(dt) {
            const t = performance.now() / 1000; want.clear();
            for (const o of mp?.players ?? []) {
                const lead = mp.congaLeaderOf(o.id); if (lead == null) continue;
                const to = posOf(lead); if (!to) continue;
                want.add(o.id); let l = links.get(o.id); if (!l) links.set(o.id, l = makeLink());
                drawLink(l, a.copy(o.pos).setY(o.pos.y - 0.35), b.copy(to).setY(to.y - 0.35), t);
            }
            if (mp?.myConga != null) { const to = posOf(mp.myConga); if (to) { want.add('me'); let l = links.get('me'); if (!l) links.set('me', l = makeLink()); drawLink(l, a.copy(player.pos).setY(player.pos.y - 0.45).addScaledVector(camera.getWorldDirection(p), 0.2), b.copy(to).setY(to.y - 0.35), t); } }
            for (const [id, l] of links) if (!want.has(id)) { group.remove(l.line, ...l.flags); l.line.geometry.dispose(); links.delete(id); }
        },
    };
}
