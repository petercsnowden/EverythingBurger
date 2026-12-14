/* The view from the bedroom window: a small copy of the museum stands outside, and fireworks go off over it whenever somebody
   in the real museum shoots an arrow into the sky. The bedroom listens to the museum's room with a quiet second connection
   (it is not a visitor: nobody sees it, and it only ever hears the arrows being shot).

   The copy is one group with a scale and a turn, and the fireworks live inside that group in the museum's own coordinates,
   so a burst appears over the same spot of the little museum as it does over the real one. */

export const OUTSIDE = {
    scale: 0.3,                          // the little museum is this fraction of the real size
    center: [-43, 5.69, -4],             // the spot of the real museum (x, floor y, z) that sits straight out from the window...
    at: [-36, -1.2, -1.4],               // ...at this spot in the bedroom's coordinates (the window is in the x = 1.4 wall)
    yaw: Math.PI / 2,                    // how the copy is turned (0 = as the museum is; its +z side then faces the bedroom's +z side)
    keep: { minX: -62, maxX: -15, minZ: -80, maxZ: 12, maxSize: 120 },      // which parts of the museum model are copied (not the sky dome, the far mountain or the floating cubes)
};
const MUSEUM_BOX = { minX: -59.8, maxX: -18.6, minZ: -76.4, maxZ: 7.1 };    // over the building an arrow must climb higher before it bursts (as in toss.js)
const ARROW = { gravity: 6, rise: 15, riseOver: 30, range: 320 };           // the same numbers toss.js uses
const SPARKS = 56, TRAIL = 7, LIFE = 2.4;

export async function createOutside({ THREE, scene, loader, wsBase = '', roomCode = '', url = './models/museum.glb' }) {
    const gltf = await loader.loadAsync(url);
    const view = new THREE.Group(); view.name = 'outside_museum';
    gltf.scene.updateMatrixWorld(true);
    const K = OUTSIDE.keep, box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
    for (const c of [...gltf.scene.children]) {
        box.setFromObject(c); if (box.isEmpty()) continue;
        box.getSize(size); box.getCenter(mid);
        if (size.length() > K.maxSize || mid.x < K.minX || mid.x > K.maxX || mid.z < K.minZ || mid.z > K.maxZ) continue;
        if (/^(jenga|block|flashlight)/i.test(c.name)) continue;
        view.add(c);
    }
    view.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = true; } });
    view.scale.setScalar(OUTSIDE.scale); view.rotation.y = OUTSIDE.yaw; view.updateMatrix();
    const c0 = new THREE.Vector3(...OUTSIDE.center).multiplyScalar(OUTSIDE.scale).applyEuler(view.rotation);
    view.position.set(...OUTSIDE.at).sub(c0);
    scene.add(view); view.updateMatrixWorld(true);

    /* ---------------------------------------------------------------- the fireworks */
    const bursts = [], pending = [];
    const COLS = [new THREE.Color(0xFF6031), new THREE.Color(0x1c1814), new THREE.Color(0xFF6031), new THREE.Color(0x2a7fb8)];      // (inked on, like the museum's: the bedroom's sky is bright, so no glowing)
const SKY = new THREE.Color(0xd9d5c9);
    const fwGroup = new THREE.Group(); fwGroup.name = 'outside_fireworks'; view.add(fwGroup);
    function burst(x, y, z, colors = COLS) {
        const parts = [];
        for (let i = 0; i < SPARKS; i++) {
            const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = 10 + Math.random() * 12;
            const q = new THREE.Vector3(x, y, z);
            parts.push({ v: new THREE.Vector3(r * Math.cos(th) * sp, u * sp, r * Math.sin(th) * sp), q, hist: Array.from({ length: TRAIL }, () => q.clone()), c: colors[i % colors.length], life: 1.0 + Math.random() * 0.9 });
        }
        const pos = new Float32Array(SPARKS * (TRAIL - 1) * 2 * 3), col = new Float32Array(pos.length);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, fog: false });
        const mesh = new THREE.LineSegments(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;
        const hp = new Float32Array(SPARKS * 3), hc = new Float32Array(SPARKS * 3), hg = new THREE.BufferGeometry();     // (a bright dot at the head of each spark)
        hg.setAttribute('position', new THREE.BufferAttribute(hp, 3)); hg.setAttribute('color', new THREE.BufferAttribute(hc, 3));
        const heads = new THREE.Points(hg, new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, fog: false }));
        heads.frustumCulled = false; heads.renderOrder = 6;
        fwGroup.add(mesh, heads);
        bursts.push({ parts, mesh, heads, pos, col, hp, hc, age: 0 });
    }
    function stepBurst(b, dt) {
        b.age += dt;
        const fade = Math.max(0, 1 - Math.max(0, b.age - 1.2) / (LIFE - 1.2));
        let n = 0;
        for (let i = 0; i < b.parts.length; i++) {
            const s = b.parts[i], alive = b.age < s.life;
            if (alive) { s.v.multiplyScalar(Math.pow(0.45, dt)); s.v.y -= 9 * dt; s.q.addScaledVector(s.v, dt); }
            s.hist.unshift(s.hist.pop().copy(s.q));
            const k = alive ? 1 : Math.max(0, 1 - (b.age - s.life) / 0.6);
            for (let j = 0; j < TRAIL - 1; j++) {
                const a = s.hist[j], c = s.hist[j + 1], w = (1 - j / (TRAIL - 1)) * k * fade;
                b.pos[n] = a.x; b.pos[n + 1] = a.y; b.pos[n + 2] = a.z; b.pos[n + 3] = c.x; b.pos[n + 4] = c.y; b.pos[n + 5] = c.z;
                const w2 = w * 0.55;                                     // (the tail end fades into the sky's colour)
                b.col[n] = SKY.r + (s.c.r - SKY.r) * w; b.col[n + 1] = SKY.g + (s.c.g - SKY.g) * w; b.col[n + 2] = SKY.b + (s.c.b - SKY.b) * w;
                b.col[n + 3] = SKY.r + (s.c.r - SKY.r) * w2; b.col[n + 4] = SKY.g + (s.c.g - SKY.g) * w2; b.col[n + 5] = SKY.b + (s.c.b - SKY.b) * w2;
                n += 6;
            }
            b.hp[i * 3] = s.q.x; b.hp[i * 3 + 1] = s.q.y; b.hp[i * 3 + 2] = s.q.z;
            const hk = k * fade; b.hc[i * 3] = SKY.r + (s.c.r - SKY.r) * hk; b.hc[i * 3 + 1] = SKY.g + (s.c.g - SKY.g) * hk; b.hc[i * 3 + 2] = SKY.b + (s.c.b - SKY.b) * hk;
        }
        b.mesh.geometry.attributes.position.needsUpdate = true; b.mesh.geometry.attributes.color.needsUpdate = true;
        b.heads.geometry.attributes.position.needsUpdate = true; b.heads.geometry.attributes.color.needsUpdate = true;
    }

    /* an arrow shot in the museum: fly it the way toss.js does and see whether, and where, it bursts */
    const over = (x, z) => x > MUSEUM_BOX.minX && x < MUSEUM_BOX.maxX && z > MUSEUM_BOX.minZ && z < MUSEUM_BOX.maxZ;
    function arrow(p, v) {
        const P = new THREE.Vector3(...p), V = new THREE.Vector3(...v), from = P.clone(), y0 = P.y, dt = 1 / 30;
        for (let i = 1; i <= 12 * 30; i++) {
            V.y -= ARROW.gravity * dt; P.addScaledVector(V, dt);
            const rise = P.y - y0;
            if ((V.y <= 0 && rise >= (over(P.x, P.z) ? ARROW.riseOver : ARROW.rise)) || (rise > 8 && P.distanceTo(from) > ARROW.range)) {
                pending.push({ at: performance.now() / 1000 + i * dt, x: P.x, y: P.y, z: P.z }); return;
            }
            if (rise < -40) return;                                  // it came down somewhere: no fireworks
        }
    }

    /* ---------------------------------------------------------------- the quiet connection */
    let ws = null, keep = 0, retry = 4000, stopped = false, hidden = false;
    function connect() {
        if (!wsBase || stopped) return;
        try { ws = new WebSocket(`${wsBase}/ws/museum${roomCode ? `?room=${encodeURIComponent(roomCode)}` : ''}`); } catch { return; }
        ws.onopen = () => { retry = 4000; ws.send(JSON.stringify({ t: 'spy' })); clearInterval(keep); keep = setInterval(() => { try { ws.send(JSON.stringify({ t: 'spy' })); } catch { /* closed */ } }, 15000); };
        ws.onmessage = e => { try { const m = JSON.parse(e.data); if (m.t === 'toss' && m.k === 'arrow' && !hidden && Array.isArray(m.p) && Array.isArray(m.v)) arrow(m.p, m.v); } catch { /* ignore */ } };
        ws.onclose = () => { clearInterval(keep); ws = null; if (!stopped) setTimeout(connect, retry = Math.min(30000, retry * 1.6)); };
        ws.onerror = () => { try { ws.close(); } catch { /* fine */ } };
    }
    connect();
    document.addEventListener('visibilitychange', () => { hidden = document.hidden; });

    return {
        view,
        burst: (x, y, z) => burst(x, y, z),
        arrow,                                                          // (for trying it out: arrow([x,y,z], [vx,vy,vz]) in the museum's coordinates)
        update(dt) {
            const now = performance.now() / 1000;
            for (let i = pending.length - 1; i >= 0; i--) if (pending[i].at <= now) { const p = pending[i]; pending.splice(i, 1); burst(p.x, p.y, p.z); }
            for (let i = bursts.length - 1; i >= 0; i--) {
                const b = bursts[i]; stepBurst(b, dt);
                if (b.age > LIFE) { fwGroup.remove(b.mesh, b.heads); b.mesh.geometry.dispose(); b.heads.geometry.dispose(); b.mesh.material.dispose(); b.heads.material.dispose(); bursts.splice(i, 1); }
            }
        },
        setPhotoMode(on) { fwGroup.visible = !on; },
        get bursts() { return bursts.length; },
        dispose() { stopped = true; try { ws?.close(); } catch { /* fine */ } },
    };
}
