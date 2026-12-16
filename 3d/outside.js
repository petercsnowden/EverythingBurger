/* The view from the bedroom window: a small copy of the museum stands outside, and fireworks go off over it whenever somebody
   in the real museum shoots an arrow into the sky. The bedroom listens to the museum's room with a quiet second connection
   (it is not a visitor: nobody sees it, and it only ever hears the arrows being shot).

   The copy is one group with a scale and a turn, and the fireworks live inside that group in the museum's own coordinates,
   so a burst appears over the same spot of the little museum as it does over the real one. */

import { drawTag } from './tagshapes.js';

export const OUTSIDE = {
    // The bedroom is the room inside the museum's west gable tower (the one over the "My bedroom" door), and its window is that tower's
    // east window. The museum is therefore drawn full size with that window sitting exactly where the bedroom's window is, turned half a
    // circle (the bedroom's door wall is the museum's front wall), so what you see out of the bedroom is what you would see from the tower.
    scale: 1,
    from: [-52.78, 10.9, 10.05],         // the middle of the tower's east window, in the museum's coordinates...
    to: [1.385, 1.135, -1.375],          // ...is the middle of the bedroom's window
    yaw: Math.PI,
    // the tower's insides would fill the bedroom, so the museum's triangles that lie in the space the bedroom occupies are left out
    hollow: { minX: -61, maxX: -52.8, minZ: 6.2, maxZ: 11.3, minY: 9.0, maxY: 12.9 },
    skip: /^(barrier|Plane016|Light|Point)/,   // parts of the museum model that are not copied (the invisible wall, the giant backdrop plane, lights); the sky dome is handled on its own
};
const MUSEUM_BOX = { minX: -59.8, maxX: -18.6, minZ: -76.4, maxZ: 7.1 };    // over the building an arrow must climb higher before it bursts (as in toss.js)
const ARROW = { gravity: 6, rise: 15, riseOver: 30, range: 320 };           // the same numbers toss.js uses
const SPARKS = 64, LIFE = 2.8;

export async function createOutside({ THREE, scene, camera, renderer = null, loader, wsBase = '', roomCode = '', url = './models/museum.glb' }) {
    const gltf = await loader.loadAsync(url);
    const view = new THREE.Group(); view.name = 'outside_museum';
    gltf.scene.updateMatrixWorld(true);
    let dome = null, domeLive = null, domeGlow = null;
    const H = OUTSIDE.hollow, tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], cen = new THREE.Vector3();
    /* The tower's window has a light-blue frame. Seen from the bedroom it sat right around the bedroom's own window like a blue bar, so the
       frame's triangles near the window are left out (in the museum's coordinates; worked out from where the bedroom's window sits). */
    const bx = v => OUTSIDE.from[0] - (v - OUTSIDE.to[0]), bz = v => OUTSIDE.from[2] - (v - OUTSIDE.to[2]), by = v => OUTSIDE.from[1] + (v - OUTSIDE.to[1]);
    const FRAME = { minX: bx(2.6), maxX: bx(0.8), minZ: bz(-0.2), maxZ: bz(-2.6), minY: by(-0.5), maxY: by(3.0) };
    function dropWindowFrame(mesh) {
        if (mesh.material?.name !== 'wood plank 1') return;
        const g = mesh.geometry, pos = g.attributes.position; if (!pos) return;
        const idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count, keep = [];
        for (let i = 0; i < n; i += 3) {
            let inside = true;
            for (let k = 0; k < 3; k++) { tri[k].fromBufferAttribute(pos, idx ? idx[i + k] : i + k).applyMatrix4(mesh.matrixWorld); const v = tri[k]; if (!(v.x > FRAME.minX && v.x < FRAME.maxX && v.z > FRAME.minZ && v.z < FRAME.maxZ && v.y > FRAME.minY && v.y < FRAME.maxY)) inside = false; }
            if (!inside) keep.push(idx ? idx[i] : i, idx ? idx[i + 1] : i + 1, idx ? idx[i + 2] : i + 2);
        }
        if (keep.length < n) g.setIndex(keep);
    }
    function hollowOut(mesh) {                                 // drop the triangles inside the bedroom's space
        const g = mesh.geometry, pos = g.attributes.position; if (!pos) return;
        mesh.geometry.computeBoundingBox();
        const wb = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        if (wb.max.x < H.minX || wb.min.x > H.maxX || wb.max.z < H.minZ || wb.min.z > H.maxZ || wb.max.y < H.minY || wb.min.y > H.maxY) return;
        const idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count, keep = [];
        for (let i = 0; i < n; i += 3) {
            cen.set(0, 0, 0);
            for (let k = 0; k < 3; k++) { tri[k].fromBufferAttribute(pos, idx ? idx[i + k] : i + k).applyMatrix4(mesh.matrixWorld); cen.add(tri[k]); }
            cen.multiplyScalar(1 / 3);
            if (Math.min(tri[0].x, tri[1].x, tri[2].x) >= H.maxX - 0.03) { keep.push(idx ? idx[i] : i, idx ? idx[i + 1] : i + 1, idx ? idx[i + 2] : i + 2); continue; }      // (the tower's outer east wall stays, so the window hole is still there)
            if (tri.some(v => v.x > H.minX && v.x < H.maxX - 0.03 && v.z > H.minZ && v.z < H.maxZ && v.y > H.minY && v.y < H.maxY) || (cen.x > H.minX && cen.x < H.maxX && cen.z > H.minZ && cen.z < H.maxZ && cen.y > H.minY && cen.y < H.maxY)) continue;
            keep.push(idx ? idx[i] : i, idx ? idx[i + 1] : i + 1, idx ? idx[i + 2] : i + 2);
        }
        if (keep.length < n) g.setIndex(keep);
    }
    for (const c of [...gltf.scene.children]) {
        if (OUTSIDE.skip.test(c.name) || c.isLight) continue;
        c.traverse(o => { if (o.isMesh && o.material?.name === 'skybox') dome = o; });
        c.traverse(o => { if (o.isMesh && o.material?.name !== 'skybox') { dropWindowFrame(o); hollowOut(o); } });
        view.add(c);
    }
    if (dome) {                                              // the museum's sky: a glowing dome around everything, drawn unlit and behind all
        const src = dome.material;
        dome.material = new THREE.MeshBasicMaterial({ map: src.map || src.emissiveMap, side: THREE.DoubleSide, depthWrite: false, fog: false });
        domeLive = dome.material;
        domeGlow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: domeLive.map, emissiveIntensity: 1, side: THREE.DoubleSide, fog: false });      // (for a photo, as in the museum: the sky itself gives off the light)
        dome.frustumCulled = false; dome.renderOrder = -10; dome.castShadow = dome.receiveShadow = false;
        camera.far = Math.max(camera.far, 8000); camera.updateProjectionMatrix();                  // (the dome is far away)
    }
    view.traverse(o => {                                      // the little museum lights itself a bit: the bedroom's sun shines from behind it, which would leave the mountain black
        if (!o.isMesh || o === dome) return;
        for (const m of [].concat(o.material)) {
            if (!m?.isMeshStandardMaterial) continue;
            if (m.map) { m.emissive.setRGB(1, 1, 1); m.emissiveMap = m.map; } else m.emissive.copy(m.color);
            m.emissiveIntensity = 0.5; m.needsUpdate = true;
        }
    });
    view.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = true; } });
    view.scale.setScalar(OUTSIDE.scale); view.rotation.y = OUTSIDE.yaw; view.updateMatrix();
    const c0 = new THREE.Vector3(...OUTSIDE.from).multiplyScalar(OUTSIDE.scale).applyEuler(view.rotation);
    view.position.set(...OUTSIDE.to).sub(c0);
    scene.add(view); view.updateMatrixWorld(true);

    /* ---------------------------------------------------------------- the fireworks */
    // Each spark leaves a long ribbon behind it. Its path has a closed form (it slows down, then falls), so the ribbon is
    // just the spark's position at a string of earlier moments: it looks the same at any frame rate.
    const K = 0.7985, G = 9, SEG = 16, STEP = 0.05;                       // (the museum's numbers: speed x0.45 each second, gravity 9)
    const bursts = [], pending = [];
    const COLS = [new THREE.Color(0xFF6031), new THREE.Color(0x1c1814), new THREE.Color(0xFF6031), new THREE.Color(0x2a7fb8)];      // (inked on, like the museum's: the bedroom's sky is bright, so no glowing)
    const SKY = new THREE.Color(0xd9d5c9);
    const fwGroup = new THREE.Group(); fwGroup.name = 'outside_fireworks'; view.add(fwGroup);
    const ribbonMat = new THREE.ShaderMaterial({
        uniforms: { res: { value: new THREE.Vector2(1, 1) }, width: { value: 3.2 } }, transparent: false, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide,
        vertexShader: `attribute vec3 other; attribute float side; attribute vec3 col; uniform vec2 res; uniform float width; varying vec3 vC;
            void main() { vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0), b = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
                vec2 d = (b.xy / b.w - a.xy / a.w) * res; float l = length(d); d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
                a.xy += vec2(-d.y, d.x) * side * width / res * a.w; gl_Position = a; vC = col; }`,
        fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
    });
    const sizeVec = new THREE.Vector2();
    const index = []; for (let q = 0; q < SPARKS * (SEG - 1); q++) { const o = q * 4; index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    function burst(x, y, z, colors = COLS) {
        const parts = [];
        for (let i = 0; i < SPARKS; i++) {
            const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = 12 + Math.random() * 14;
            parts.push({ v: [r * Math.cos(th) * sp, u * sp, r * Math.sin(th) * sp], c: colors[i % colors.length], life: 1.2 + Math.random() * 1.0 });
        }
        const nv = SPARKS * (SEG - 1) * 4, pos = new Float32Array(nv * 3), oth = new Float32Array(nv * 3), col = new Float32Array(nv * 3), side = new Float32Array(nv);
        for (let q = 0; q < SPARKS * (SEG - 1); q++) { side[q * 4] = 1; side[q * 4 + 1] = -1; side[q * 4 + 2] = -1; side[q * 4 + 3] = 1; }          // (the far end's 'sideways' points the other way, since it looks back along the segment)
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('other', new THREE.BufferAttribute(oth, 3));
        g.setAttribute('col', new THREE.BufferAttribute(col, 3)); g.setAttribute('side', new THREE.BufferAttribute(side, 1)); g.setIndex(index);
        const mesh = new THREE.Mesh(g, ribbonMat); mesh.frustumCulled = false; mesh.renderOrder = 5;
        fwGroup.add(mesh);
        bursts.push({ parts, mesh, pos, oth, col, x, y, z, age: 0 });
    }
    const at = (v, t, out) => {                                            // where a spark that left the centre with velocity v is, t seconds later
        const e = (1 - Math.exp(-K * t)) / K;
        out[0] = v[0] * e; out[1] = (v[1] + G / K) * e - G * t / K; out[2] = v[2] * e;
    };
    const A = [0, 0, 0], B = [0, 0, 0];
    function stepBurst(b, dt) {
        b.age += dt;
        const fade = Math.max(0, 1 - Math.max(0, b.age - 1.5) / (LIFE - 1.5));
        let q = 0;
        for (const s of b.parts) {
            const head = Math.min(b.age, s.life), alive = b.age < s.life, k = (alive ? 1 : Math.max(0, 1 - (b.age - s.life) / 0.5)) * fade;
            const tail = Math.max(0, b.age - 2.2);                          // (the far end of the ribbon never goes back past the start)
            for (let j = 0; j < SEG - 1; j++) {
                const t0 = Math.max(0, head - j * STEP), t1 = Math.max(0, head - (j + 1) * STEP);
                at(s.v, t0, A); at(s.v, t1, B);
                const w0 = (1 - j / (SEG - 1)) * k, w1 = (1 - (j + 1) / (SEG - 1)) * k, o = q * 4;
                for (let c = 0; c < 4; c++) {
                    const first = c < 2, P = first ? A : B, O = first ? B : A, w = first ? w0 : w1, i3 = (o + c) * 3;
                    b.pos[i3] = b.x + P[0]; b.pos[i3 + 1] = b.y + P[1]; b.pos[i3 + 2] = b.z + P[2];
                    b.oth[i3] = b.x + O[0]; b.oth[i3 + 1] = b.y + O[1]; b.oth[i3 + 2] = b.z + O[2];
                    b.col[i3] = SKY.r + (s.c.r - SKY.r) * w; b.col[i3 + 1] = SKY.g + (s.c.g - SKY.g) * w; b.col[i3 + 2] = SKY.b + (s.c.b - SKY.b) * w;
                }
                q++;
            }
        }
        const gg = b.mesh.geometry.attributes;
        gg.position.needsUpdate = gg.other.needsUpdate = gg.col.needsUpdate = true;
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

    /* ---------------------------------------------------------------- the museum's visitors, seen from the window */
    // The quiet connection hears where everybody in the real museum is (about every second and a half); each one is drawn as a little camera head with a name tag,
    // in the museum's own coordinates, gliding between the positions it is told. Waving (a reaction face) makes them all look up at the window.
    const folk = new Map(); let waveUntil = 0;
    const headGeo = new THREE.BoxGeometry(0.3, 0.2, 0.2), lensGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.1, 14);
    const headMat = new THREE.MeshBasicMaterial({ color: 0x1c1814 }), lensMat = new THREE.MeshBasicMaterial({ color: 0x9fd6ff });
    function tagSprite(name) {
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; drawTag(cv.getContext('2d'), name, 0, 512, 128);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false })); sp.scale.set(1.5, 0.375, 1); sp.position.y = 0.55; sp.raycast = () => {}; return sp;
    }
    function setVisitors(list) {
        const seen = new Set();
        for (const [id, name, x, y, z, yaw] of list) {
            seen.add(id); let f = folk.get(id);
            if (!f) {
                const g = new THREE.Group(), head = new THREE.Mesh(headGeo, headMat), lens = new THREE.Mesh(lensGeo, lensMat); lens.rotation.x = Math.PI / 2; lens.position.z = -0.14;
                head.raycast = lens.raycast = () => {}; g.add(head, lens, tagSprite(name)); g.position.set(x, y, z); view.add(g);
                folk.set(id, f = { g, to: new THREE.Vector3(x, y, z), yaw, name });
            }
            f.to.set(x, y, z); f.yaw = yaw;
        }
        for (const [id, f] of folk) if (!seen.has(id)) { view.remove(f.g); f.g.traverse(o => { o.material?.map?.dispose?.(); }); folk.delete(id); }
    }
    const _cp = new THREE.Vector3(), _ie = new THREE.Euler(0, -OUTSIDE.yaw, 0);

    /* ---------------------------------------------------------------- the quiet connection */
    let ws = null, keep = 0, retry = 4000, stopped = false, hidden = false;
    function connect() {
        if (!wsBase || stopped) return;
        try { ws = new WebSocket(`${wsBase}/ws/museum${roomCode ? `?room=${encodeURIComponent(roomCode)}` : ''}`); } catch { return; }
        ws.onopen = () => { retry = 4000; ws.send(JSON.stringify({ t: 'spy' })); clearInterval(keep); keep = setInterval(() => { try { ws.send(JSON.stringify({ t: 'spy' })); } catch { /* closed */ } }, 15000); };
        ws.onmessage = e => { try { const m = JSON.parse(e.data); if (m.t === 'toss' && m.k === 'arrow' && !hidden && Array.isArray(m.p) && Array.isArray(m.v)) arrow(m.p, m.v); else if (m.t === 'vis' && Array.isArray(m.list) && !hidden) setVisitors(m.list.slice(0, 40)); } catch { /* ignore */ } };
        ws.onclose = () => { clearInterval(keep); ws = null; if (!stopped) setTimeout(connect, retry = Math.min(30000, retry * 1.6)); };
        ws.onerror = () => { try { ws.close(); } catch { /* fine */ } };
    }
    connect();
    document.addEventListener('visibilitychange', () => { hidden = document.hidden; });

    return {
        view,
        burst: (x, y, z) => burst(x, y, z),
        arrow,                                                          // (for trying it out: arrow([x,y,z], [vx,vy,vz]) in the museum's coordinates)
        wave() { waveUntil = performance.now() / 1000 + 2.5; },
        get visitors() { return folk.size; },
        update(dt) {
            const now = performance.now() / 1000, up = now < waveUntil;
            for (const f of folk.values()) {
                const k = 1 - Math.exp(-dt * 3.5); f.g.position.lerp(f.to, k);
                let dy = f.yaw - f.g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.g.rotation.y += dy * k;
                f.g.rotation.x += ((up ? 0.7 : 0) - f.g.rotation.x) * Math.min(1, dt * 6);
                const dist = f.g.position.distanceTo(_cp.copy(camera.position).sub(view.position).applyEuler(_ie));            // (far-off people are drawn larger so they still read as people from the window)
                f.g.scale.setScalar(Math.min(6, Math.max(1, dist / 9)));
            }
            for (let i = pending.length - 1; i >= 0; i--) if (pending[i].at <= now) { const p = pending[i]; pending.splice(i, 1); burst(p.x, p.y, p.z); }
            if (bursts.length) { const rs = renderer?.getDrawingBufferSize(sizeVec); if (rs) ribbonMat.uniforms.res.value.copy(rs); }
            for (let i = bursts.length - 1; i >= 0; i--) {
                const b = bursts[i]; stepBurst(b, dt);
                if (b.age > LIFE) { fwGroup.remove(b.mesh); b.mesh.geometry.dispose(); bursts.splice(i, 1); }
            }
        },
        setPhotoMode(on) { fwGroup.visible = !on; if (dome) dome.material = on ? domeGlow : domeLive; },          // (no fireworks in a photo: the path tracer can't draw them)
        get bursts() { return bursts.length; },
        dispose() { stopped = true; try { ws?.close(); } catch { /* fine */ } },
    };
}
