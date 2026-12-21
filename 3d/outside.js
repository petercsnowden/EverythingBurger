/* The view from the bedroom window: a small copy of the museum stands outside, and fireworks go off over it whenever somebody
   in the real museum shoots an arrow into the sky. The bedroom listens to the museum's room with a quiet second connection
   (it is not a visitor: nobody sees it, and it only ever hears the arrows being shot).

   The copy is one group with a scale and a turn, and the fireworks live inside that group in the museum's own coordinates,
   so a burst appears over the same spot of the little museum as it does over the real one. */

import { drawTag } from './tagshapes.js';
import { weatherAt, nightAt } from './weather.js';
import { applyDomeGradient, skyBase, FAR_BRIGHTNESS } from './skygradient.js';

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

export async function createOutside({ THREE, scene, camera, renderer = null, loader, wsBase = '', roomCode = '', url = './models/museum.glb', sfx = null, lite = false }) {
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
        dome.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthWrite: false, fog: false });      // (no sky picture: the same gradient as the museum's sky, worked out on the graphics card)
        applyDomeGradient(dome.material, false);
        for (const t of [src.map, src.emissiveMap]) try { if (t) { t.image?.close?.(); t.dispose(); } } catch { /* fine */ }
        domeLive = dome.material;
        domeGlow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1, side: THREE.DoubleSide, fog: false });      // (for a photo, as in the museum: the sky itself gives off the light)
        dome.frustumCulled = false; dome.renderOrder = -10; dome.castShadow = dome.receiveShadow = false;
        camera.far = Math.max(camera.far, 8000); camera.updateProjectionMatrix();                  // (the dome is far away)
    }
    view.traverse(o => {                                      // the little museum lights itself a bit: the bedroom's sun shines from behind it, which would leave the mountain black
        if (!o.isMesh || o === dome) return;
        for (const m of [].concat(o.material)) {
            if (!m?.isMeshStandardMaterial) continue;
            if (m.map) { m.emissive.setRGB(1, 1, 1); m.emissiveMap = m.map; } else m.emissive.copy(m.color);
            m.emissiveIntensity = 0.5; m.needsUpdate = true;
            if (m.name === 'Material.003' || m.name === 'Material.004') { m.emissiveIntensity *= FAR_BRIGHTNESS; m.color.multiplyScalar(FAR_BRIGHTNESS); }      // (the far mountain ring and ground: dimmer, to sit with the gradient sky)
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

    /* ---------------------------------------------------------------- the weather outside the window
       It is the museum's own weather: the same clock picks it (weatherAt), and when an operator sets the weather the quiet connection hears it too.
       It is kept cheap: the rain or snow is one small set of points that falls inside the graphics card (nothing is moved by the page frame by frame),
       it is only drawn while it is raining or snowing, and the grey haze for cloud and mist is a single flat sheet. */
    const WX = {                                               // rain, snow, cloud (grey sky), dark (storm), haze (mist), speed of fall
        clear: [0, 0, 0, 0, 0], hotnoon: [0, 0, 0, 0, 0], drizzle: [0.4, 0, 0.35, 0.08, 0.12], rain: [0.85, 0, 0.65, 0.3, 0.22],
        storm: [1, 0, 1, 1, 0.3], snow: [0, 1, 0.45, 0.1, 0.25], fog: [0, 0, 0.4, 0.12, 0.85],
    };
    let skyOver = null;                                        // {weather, night} when an operator has set the sky (null = follow the clock)
    const wxNow = [0, 0, 0, 0, 0], wxGoal = [0, 0, 0, 0, 0], wxKind = { name: 'clear', t: -9 }; let flash = 0, nextBolt = 0, rainVol = -1, windVol = -1;
    const NP = lite ? 150 : 320, HX = 8, HY = 4.2, HZ0 = -4.6, HZ1 = 1.9, X0 = 0.9;           // the box the weather falls in: out of the window (to the west), across the part of the sky you can see
    const wp = new Float32Array(NP * 3), wr = new Float32Array(NP);
    for (let i = 0; i < NP; i++) { wp[i * 3] = Math.random(); wp[i * 3 + 1] = Math.random(); wp[i * 3 + 2] = Math.random(); wr[i] = Math.random(); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); wg.setAttribute('rnd', new THREE.BufferAttribute(wr, 1));
    wg.boundingSphere = new THREE.Sphere(new THREE.Vector3(X0 - HX / 2, HY / 2 - 0.4, (HZ0 + HZ1) / 2), Math.hypot(HX, HY, HZ1 - HZ0));
    const wU = { uT: { value: 0 }, uRain: { value: 0 }, uSnow: { value: 0 }, uPx: { value: 1 }, uWind: { value: 0.6 } };
    const wMat = new THREE.ShaderMaterial({
        uniforms: wU, transparent: true, depthWrite: false, fog: false,
        vertexShader: `attribute float rnd; uniform float uT, uRain, uSnow, uPx, uWind; varying float vK; varying float vA;
            void main() {
                float snow = step(0.5, uSnow) * step(uRain, uSnow);
                float v = mix(9.0, 0.9, snow) * (0.85 + 0.3 * rnd);
                vec3 p = vec3(${X0.toFixed(2)} - position.x * ${HX.toFixed(1)}, position.y * ${HY.toFixed(1)}, ${HZ0.toFixed(1)} + position.z * ${(HZ1 - HZ0).toFixed(1)});
                p.y = mod(position.y * ${HY.toFixed(1)} - uT * v, ${HY.toFixed(1)}) - 0.4;
                p.x += sin(uT * 0.7 + rnd * 40.0) * 0.25 * snow;
                p.z += sin(uT * 0.9 + rnd * 17.0) * 0.3 * snow;
                vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
                float amt = max(uRain, uSnow);
                vA = step(rnd, amt) * step(1.6, -mv.z);                       // (a lighter shower draws only some of the points; none right in front of you, so nothing seems to come in through the window)
                gl_PointSize = min(40.0, vA * uPx * mix(90.0, 26.0, snow) / max(0.5, -mv.z) * (0.7 + 0.6 * rnd));
                vK = snow;
            }`,
        fragmentShader: `varying float vK; varying float vA;
            void main() {
                if (vA < 0.5) discard;
                vec2 c = gl_PointCoord - 0.5;
                if (vK < 0.5) { if (abs(c.x) > 0.06 || abs(c.y) > 0.5) discard; gl_FragColor = vec4(0.42, 0.48, 0.56, 0.5); }          // (a light marker stroke)
                else { float d = length(c); if (d > 0.5) discard; gl_FragColor = vec4(0.96, 0.97, 1.0, smoothstep(0.5, 0.18, d) * 0.95); }      // (a soft white flake, no outline)
            }`,
    });
    const wx = new THREE.Points(wg, wMat); wx.name = 'window_weather'; wx.visible = false; wx.renderOrder = 6; wx.raycast = () => {}; scene.add(wx);
    const hazeMat = new THREE.MeshBasicMaterial({ color: 0xb8bcc4, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const haze = new THREE.Mesh(new THREE.PlaneGeometry(HZ1 - HZ0 + 6, 9), hazeMat); haze.name = 'window_haze'; haze.visible = false; haze.raycast = () => {};
    haze.position.set(0.7, 1.1, (HZ0 + HZ1) / 2); haze.rotation.y = Math.PI / 2; haze.renderOrder = 4; scene.add(haze);     // (a flat veil just outside the window: cloud, mist and storm gloom)
    const HAZE_COL = new THREE.Color(0xb8bcc4), STORM_COL = new THREE.Color(0x3a3f4a), tmpC = new THREE.Color();
    const testKind = new URLSearchParams(location.search).get('weather');                 // (?weather=rain and so on works for the window too)
    function skyKind() { return WX[testKind] ? testKind : (skyOver?.weather ?? weatherAt(Date.now())); }
    /* night: the sky picture is dimmed to deep blue and a scatter of stars comes out (the live view; a photo gets the dimmed sky) */
    const nightParam = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('night');
    const nightNow = () => nightParam !== null ? Math.max(0, Math.min(1, +nightParam || 0)) : (skyOver?.night ?? nightAt(Date.now()));
    const starGeo = new THREE.BufferGeometry(), NSTAR = lite ? 90 : 260, sp = new Float32Array(NSTAR * 3);
    for (let i = 0; i < NSTAR; i++) { let x, y, z, l; do { x = Math.random() * 2 - 1.2; y = Math.random() * 0.9 + 0.03; z = Math.random() * 2 - 1; l = Math.hypot(x, y, z); } while (l > 1 || l < 0.2); sp.set([x / l * 900, y / l * 900, z / l * 900], i * 3); }
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xfff6dc, size: 2.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const stars = new THREE.Points(starGeo, starMat); stars.name = 'window_stars'; stars.visible = false; stars.frustumCulled = false; stars.renderOrder = -9; stars.raycast = () => {}; scene.add(stars);
    let nightMats = null, nightDimShown = 0;
    function wxUpdate(dt, now) {
        if (now - wxKind.t > 1) { wxKind.t = now; const k = skyKind(); if (k !== wxKind.name) { wxKind.name = k; } const g = WX[k] ?? WX.clear; for (let i = 0; i < 5; i++) wxGoal[i] = g[i]; }
        const kb = wxFirst ? 1 : Math.min(1, dt / 8); wxFirst = false;                          // (about eight seconds to turn from one weather into the next)
        let still = true; for (let i = 0; i < 5; i++) { const d = wxGoal[i] - wxNow[i]; if (Math.abs(d) > 0.002) { wxNow[i] += d * kb; still = false; } else wxNow[i] = wxGoal[i]; }
        const [rain, snow, cloud, dark, mist] = wxNow;
        const nt = nightNow(), nr = 1 - nt * 0.93, ng = 1 - nt * 0.9, nb = 1 - nt * 0.78;                      // (night multiplies the sky down to a deep blue)
        if (domeLive) { const g = 1 - 0.38 * cloud - 0.34 * dark; domeLive.color.setRGB(g * (1 - 0.06 * cloud) * nr, g * (1 - 0.03 * cloud) * ng, g * nb); if (domeGlow) { domeGlow.emissiveIntensity = g; domeGlow.emissive.setRGB(nr, ng, nb); } }
        if (Math.abs(nt - nightDimShown) > 0.02) {                                   // the museum itself is dimmer at night
            nightDimShown = nt;
            if (!nightMats) { nightMats = new Map(); view.traverse(o => { if (o.isMesh && o !== dome) for (const m of [].concat(o.material)) if (m && m.color && !nightMats.has(m)) nightMats.set(m, { c: m.color.clone(), e: m.emissiveIntensity ?? 0 }); }); }
            const k = 1 - 0.92 * Math.pow(nt, 0.7), ke = Math.max(0, 1 - 1.5 * Math.pow(nt, 0.7));          // (colour dims, and the museum's own glow, the light its materials give out, is switched off completely at night)
            for (const [m, b0] of nightMats) { m.color.copy(b0.c).multiplyScalar(k); if (m.emissiveIntensity !== undefined) m.emissiveIntensity = b0.e * ke; }
        }
        stars.position.copy(camera.position); stars.visible = nt > 0.25 && !photoOn; starMat.opacity = Math.max(0, Math.min(1, (nt - 0.25) * 1.5)) * Math.max(0, 1 - cloud * 1.3 - mist);
        const hz = Math.min(0.75, mist * 0.62 + cloud * 0.22 + dark * 0.2);
        haze.visible = hz > 0.01 && !photoOn; if (haze.visible) { hazeMat.color.copy(HAZE_COL).lerp(STORM_COL, dark * 0.8); hazeMat.opacity = Math.min(0.9, hz + flash * 0.5); if (flash > 0) hazeMat.color.lerp(tmpC.setRGB(1, 1, 1), flash); }
        const on = (rain > 0.02 || snow > 0.02) && !photoOn; wx.visible = on;
        if (on) { wU.uT.value = now; wU.uRain.value = rain; wU.uSnow.value = snow; wU.uWind.value = 0.4 + dark * 2; wU.uPx.value = (renderer?.getDrawingBufferSize(sizeVec).y ?? 600) / 600; }
        /* lightning: in a storm every so often, a flash in the haze and the thunder a moment later */
        if (flash > 0) flash = Math.max(0, flash - dt * 4);
        if (dark > 0.7 && !hidden && !photoOn) { if (!nextBolt) nextBolt = now + 4 + Math.random() * 9; if (now > nextBolt) { nextBolt = now + 7 + Math.random() * 14; flash = 1; sfx?.play?.('thunder', { delay: 0.6 + Math.random() * 1.8, volume: 0.6, muffle: 0.8 }); } } else nextBolt = 0;
        if (sfx) { const rv = Math.round(Math.max(rain * 0.5, snow * 0.0) * 12) / 12; if (rv !== rainVol && !(rainVol < 0 && rv === 0)) { rainVol = rv; sfx.loop('rain', rv > 0.02, rv * 0.9); }
            sfx.muffle('rain', 0.82);                          // (heard from inside: dull, with the highs filtered away)
            const wv = Math.round(Math.max(0, dark - 0.3) * 8) / 8; if (wv !== windVol) { windVol = wv; sfx.loop('wind', wv > 0.02, wv * 0.8); sfx.muffle('wind', 0.85); } }
    }
    let photoOn = false, wxFirst = true, wxPhoto = null;
    /* for a ray-traced photo: the same rain, snow and haze as real geometry (the points above can't be traced) */
    /* A photo: the ray tracer cannot run the gradient on the graphics card, so the gradient is painted onto a small sphere picture that stands in for the dome. */
    let photoSky = null;
    function photoSkyOn(on) {
        if (photoSky) { scene.remove(photoSky); photoSky.geometry.dispose(); photoSky.material.emissiveMap?.dispose(); photoSky.material.dispose(); photoSky = null; }
        if (dome) dome.visible = !on;
        if (!on || !domeGlow) return;
        const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const g = cv.getContext('2d'), img = g.createImageData(W, H);
        const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
        for (let y = 0; y < H; y++) { const [r, gg, b] = skyBase(Math.max(Math.cos((y + 0.5) / H * Math.PI), 0), sm, mix); for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; img.data[p] = r * 255; img.data[p + 1] = gg * 255; img.data[p + 2] = b * 255; img.data[p + 3] = 255; } }
        g.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, side: THREE.BackSide, fog: false });
        mat.emissive.copy(domeGlow.emissive); mat.emissiveIntensity = domeGlow.emissiveIntensity;
        photoSky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), mat);
        photoSky.position.copy(camera.position); photoSky.renderOrder = -10; photoSky.raycast = () => {};
        scene.add(photoSky);
    }
    function photoWeather(on) {
        if (wxPhoto) { for (const o of wxPhoto) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); } wxPhoto = null; }
        if (!on) return;
        const [rain, snow, cloud, dark, mist] = wxNow, made = [], cam = camera.position, up = new THREE.Vector3(0, 1, 0), fw = new THREE.Vector3(); camera.getWorldDirection(fw);
        const rt = new THREE.Vector3().crossVectors(fw, up).normalize(), v = new THREE.Vector3(), h = new THREE.Vector3();
        const pick = () => [X0 - Math.random() * HX, Math.random() * HY - 0.4, HZ0 + Math.random() * (HZ1 - HZ0)];
        const nRain = Math.round(rain * 460), nSnow = Math.round(snow * 320);
        if (nRain > 8) {
            const pos = new Float32Array(nRain * 12), idx = new Uint32Array(nRain * 6); let n = 0;
            for (let t = 0; n < nRain && t < nRain * 3; t++) {
                const [x, y, z] = pick(); v.set(x - cam.x, y - cam.y, z - cam.z); const d = v.length(); if (d < 1.6) continue;
                h.crossVectors(v, up).normalize().multiplyScalar(0.004 + 0.0011 * d); const L = 0.45 + Math.random() * 0.4 + d * 0.01;
                pos.set([x - h.x, y, z - h.z, x + h.x, y, z + h.z, x + h.x, y - L, z + h.z, x - h.x, y - L, z - h.z], n * 12); idx.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3], n * 6); n++;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 12), 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 6), 1)); g.computeVertexNormals();
            made.push(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcfdcec, emissive: 0x9fb4cc, emissiveIntensity: 0.25, transparent: true, opacity: 0.4, side: THREE.DoubleSide, roughness: 0.1 })));
        }
        if (nSnow > 8) {
            const pos = new Float32Array(nSnow * 36), idx = new Uint32Array(nSnow * 18); let n = 0;
            for (let t = 0; n < nSnow && t < nSnow * 3; t++) {
                const [x, y, z] = pick(); const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z); if (d < 1.6) continue;
                const sz = 0.03 + 0.0022 * d, w = sz * 0.22, rot = Math.random() * 3.14;
                for (let a = 0; a < 3; a++) {
                    const an = rot + a * Math.PI / 3, ex = Math.cos(an) * sz, ey = Math.sin(an) * sz, px = -Math.sin(an) * w, py = Math.cos(an) * w, o = (n * 3 + a) * 12, q = (n * 3 + a) * 4;
                    const P = (u, vv) => [x + rt.x * u, y + vv, z + rt.z * u];
                    pos.set([...P(ex - px, ey - py), ...P(ex + px, ey + py), ...P(-ex + px, -ey + py), ...P(-ex - px, -ey - py)], o); idx.set([q, q + 1, q + 2, q, q + 2, q + 3], (n * 3 + a) * 6);
                }
                n++;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 36), 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 18), 1)); g.computeVertexNormals();
            made.push(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfffaf0, emissiveIntensity: 0.55, side: THREE.DoubleSide, roughness: 0.9 })));
        }
        const hz = Math.min(0.75, mist * 0.62 + cloud * 0.22 + dark * 0.2);
        if (hz > 0.03) { const pm = new THREE.Mesh(new THREE.PlaneGeometry(HZ1 - HZ0 + 6, 9), new THREE.MeshStandardMaterial({ color: 0xb8bcc4, emissive: 0xb8bcc4, emissiveIntensity: 0.45 * (1 - dark * 0.7), transparent: true, opacity: Math.min(0.85, hz), side: THREE.DoubleSide, depthWrite: false })); pm.position.copy(haze.position); pm.rotation.copy(haze.rotation); made.push(pm); }
        for (const o of made) { o.raycast = () => {}; scene.add(o); }
        wxPhoto = made;
    }

    /* ---------------------------------------------------------------- the quiet connection */
    let ws = null, keep = 0, retry = 4000, stopped = false, hidden = false;
    function connect() {
        if (!wsBase || stopped) return;
        try { ws = new WebSocket(`${wsBase}/ws/museum${roomCode ? `?room=${encodeURIComponent(roomCode)}` : ''}`); } catch { return; }
        ws.onopen = () => { retry = 4000; ws.send(JSON.stringify({ t: 'spy' })); clearInterval(keep); keep = setInterval(() => { try { ws.send(JSON.stringify({ t: 'spy' })); } catch { /* closed */ } }, 15000); };
        ws.onmessage = e => { try { const m = JSON.parse(e.data); if (m.t === 'sky' || (m.t === 'welcome' && 'sky' in m)) { const k = m.t === 'sky' ? m : m.sky; skyOver = k && (k.weather || typeof k.night === 'number') ? { weather: k.weather ?? null, night: typeof k.night === 'number' ? k.night : null } : null; wxKind.t = -9; } else if (m.t === 'toss' && m.k === 'arrow' && !hidden && Array.isArray(m.p) && Array.isArray(m.v)) arrow(m.p, m.v); else if (m.t === 'vis' && Array.isArray(m.list) && !hidden) setVisitors(m.list.slice(0, 40)); } catch { /* ignore */ } };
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
        get skyNight() { return skyOver?.night ?? null; },                // (what an operator set for the time of day, or null)
        get weatherKind() { return wxKind.name; },
        update(dt) {
            const now = performance.now() / 1000, up = now < waveUntil;
            wxUpdate(dt, now);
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
        setPhotoMode(on) { photoOn = on; wx.visible = haze.visible = false; try { photoWeather(on); } catch (e) { console.warn('window weather for the photo:', e); } fwGroup.visible = !on; try { photoSkyOn(on); } catch (e) { console.warn('window sky for the photo:', e); } },          // (no fireworks in a photo: the path tracer can't draw them)
        get bursts() { return bursts.length; },
        dispose() { stopped = true; scene.remove(wx, haze, stars); sfx?.loop?.('rain', false); try { ws?.close(); } catch { /* fine */ } },
    };
}
