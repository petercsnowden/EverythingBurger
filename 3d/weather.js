/* Weather for the museum: drizzle, rain, storms, snow and fog, drawn as hand-drawn marker strokes.
   Everyone sees the same weather: it follows the clock (a new spell every few minutes, picked from the time of day),
   so nothing has to be sent between players. Rain and snow stop at roofs, so it stays dry indoors.
   Photos get it too: the sky picture is painted with cloud, and rain, snow, mist and lightning are built as real
   geometry (and a fog volume) for the ray tracer.
   For testing, add ?weather=rain (or drizzle, storm, snow, fog, clear) to the page address. */

export const WEATHER = {
    spellSeconds: 420,       // how long each spell of weather lasts
    // how likely each kind is (they're picked from the clock, the same for everyone)
    chances: [['clear', 0.38], ['drizzle', 0.15], ['rain', 0.13], ['storm', 0.08], ['snow', 0.13], ['fog', 0.13]],
    blendSeconds: 12,        // how slowly one kind of weather turns into the next
    grid: { minX: -62, maxX: -17, minZ: -78, maxZ: 9, size: 1.5 },    // where roofs are looked up (the museum's footprint)
    groundBelow: -8,         // where rain stops if there's no roof or floor to catch it (outside the museum)
    mistLevels: [-4.5, -2, 0.5, 3],      // heights of the low mist layers (the walkways are at about 5.7)
};

const KINDS = {
    //            rain  speed len  wind  snow  cloud fog     mist  fog colour
    clear:   { rain: 0,   speed: 0,  len: 0,   wind: 0,   snow: 0,   cloud: 0,    fog: 0,      mist: 0,    color: [0.78, 0.82, 0.9] },
    drizzle: { rain: 190, speed: 8,  len: 0.4, wind: 0.6, snow: 0,   cloud: 0.35, fog: 0.0016, mist: 0.3,  color: [0.62, 0.66, 0.72] },
    rain:    { rain: 520, speed: 13, len: 0.7, wind: 1.6, snow: 0,   cloud: 0.65, fog: 0.0034, mist: 0.45, color: [0.5, 0.55, 0.62] },
    storm:   { rain: 760, speed: 17, len: 0.95, wind: 3.6, snow: 0,  cloud: 1,    fog: 0.0055, mist: 0.35, color: [0.3, 0.34, 0.42] },
    snow:    { rain: 0,   speed: 0,  len: 0,   wind: 0.4, snow: 430, cloud: 0.45, fog: 0.0028, mist: 0.5,  color: [0.82, 0.85, 0.92] },
    fog:     { rain: 0,   speed: 0,  len: 0,   wind: 0.2, snow: 0,   cloud: 0.4,  fog: 0.0042, mist: 1,    color: [0.72, 0.75, 0.8] },
};
const NOTES = {
    clear: 'The sky is clearing up', drizzle: 'A light drizzle is starting', rain: 'It has started to rain',
    storm: 'A storm is rolling in', snow: 'It has started to snow', fog: 'Mist is settling in',
};

const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };    // 0..1

export function weatherAt(ms) {                          // what the weather is at a moment in time (the same for everyone)
    const r = hash(Math.floor(ms / 1000 / WEATHER.spellSeconds) * 1.37 + 5.1);
    let acc = 0;
    for (const [k, p] of WEATHER.chances) { acc += p; if (r < acc) return k; }
    return 'clear';
}

/* ------------------------------------------------------------ small helpers */
const toSRGB = c => Math.pow(Math.max(0, c), 1 / 2.2);

/* Strokes as real geometry: every segment is two crossed flat quads, so a line reads from any side. (Same idea as the arrows.) */
function makeStrokes(THREE, maxSegs, material) {
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(maxSegs * 8 * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    const ix = new Uint16Array(maxSegs * 12);
    for (let i = 0; i < maxSegs * 2; i++) { const o = i * 4; ix.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6); }
    geo.setIndex(new THREE.BufferAttribute(ix, 1));
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false; mesh.raycast = () => {};
    const a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
    let seg = 0;
    return {
        mesh, geo,
        begin() { seg = 0; },
        add(pts, r) {
            for (let i = 0; i < pts.length - 1 && seg < maxSegs; i++, seg++) {
                a.copy(pts[i]); b.copy(pts[i + 1]); e.subVectors(b, a);
                if (e.lengthSq() < 1e-12) e.set(0, 1, 0); else e.normalize();
                u.crossVectors(e, Math.abs(e.y) > 0.9 ? w.set(1, 0, 0) : w.set(0, 1, 0)).normalize(); w.crossVectors(e, u).normalize();
                for (let q = 0; q < 2; q++) {
                    const p = q ? w : u, o = (seg * 2 + q) * 4;
                    pos.setXYZ(o, a.x + p.x * r, a.y + p.y * r, a.z + p.z * r); pos.setXYZ(o + 1, a.x - p.x * r, a.y - p.y * r, a.z - p.z * r);
                    pos.setXYZ(o + 2, b.x - p.x * r, b.y - p.y * r, b.z - p.z * r); pos.setXYZ(o + 3, b.x + p.x * r, b.y + p.y * r, b.z + p.z * r);
                }
            }
        },
        end() { geo.setDrawRange(0, seg * 12); pos.needsUpdate = true; },
        dispose() { geo.dispose(); },
    };
}

/* A jagged bolt from the clouds to the ground: the main line, a few forks. Returns lists of points. */
function boltLines(THREE, seed, cx, cz, y0, y1, spread) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const n = 16, main = [], forks = [];
    let x = cx, z = cz;
    for (let i = 0; i <= n; i++) {
        main.push(V(x, y0 + (y1 - y0) * (i / n), z));
        x += (hash(seed * 9.1 + i * 2.7) - 0.5) * spread; z += (hash(seed * 4.3 + i * 3.1) - 0.5) * spread;
    }
    for (let f = 0; f < 3; f++) {
        const at = 3 + Math.floor(hash(seed * 7.7 + f * 5.3) * 9), dir = hash(seed * 2.2 + f) > 0.5 ? 1 : -1, pts = [main[at].clone()];
        let fx = main[at].x, fz = main[at].z, fy = main[at].y;
        for (let i = 1; i <= 5; i++) {
            fx += dir * (0.3 + hash(seed + f * 11 + i) * 0.7) * spread * 0.9; fz += (hash(seed * 3 + f * 7 + i) - 0.5) * spread * 0.9; fy -= (y0 - y1) / n * (0.8 + hash(seed + i * f) * 0.6);
            pts.push(V(fx, fy, fz));
        }
        forks.push(pts);
    }
    return { main, forks };
}

/* ------------------------------------------------------------ the painted sky
   The museum's sky is a round picture (orange at the rim, purple overhead). When it clouds over we paint cloud onto a copy
   of that picture, so the live view AND the ray-traced photos (which light the scene from this same picture) both get an
   overcast sky. The picture is round, so it works like looking up at a layer of cloud: they shrink towards the horizon. */
function createSkyPainter(THREE, base) {
    const img = base.image, N = 1024;
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, N, N);
    const orig = ctx.getImageData(0, 0, N, N), src = orig.data;
    const out = ctx.createImageData(N, N), dst = out.data;
    let noise = null;                                                  // built the first time it clouds over (a fraction of a second)
    function buildNoise() {
        const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7 + 17.3) * 43758.5453; return s - Math.floor(s); };
        const val = (x, y) => {
            const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
            const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
            const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
            return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
        };
        noise = new Float32Array(N * N);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            let f = 0, amp = 0.55, fr = 2.4, tot = 0;               // only big soft banks: the dome is a coarse mesh, so finer detail would smear (the live view adds a finer layer on top)
            for (let o = 0; o < 3; o++) { f += amp * val((x / N) * fr + 11.3 * o, (y / N) * fr + 5.7 * o); tot += amp; amp *= 0.5; fr *= 2.1; }
            noise[y * N + x] = f / tot;
        }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.flipY = base.flipY; tex.colorSpace = base.colorSpace; tex.wrapS = base.wrapS; tex.wrapT = base.wrapT; tex.anisotropy = base.anisotropy;
    function paint(cloud, hazeLinear = [0.6, 0.64, 0.7]) {
        const haze = hazeLinear.map(c => Math.pow(c, 1 / 2.2));          // (the fog colour is linear; the picture is in sRGB)
        if (cloud <= 0.001) { ctx.putImageData(orig, 0, 0); tex.needsUpdate = true; return; }
        if (!noise) buildNoise();
        const cover = 0.2 + cloud * 0.55, soft = 0.28;      // how much of the sky is cloud, and how soft its edges are
        const grey = Math.min(1, cloud * 1.4), dark = 1 - 0.5 * cloud * cloud;
        const off = 5;                                                     // lit from above: the cloud is brighter where the neighbour towards the zenith is thinner
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const i = y * N + x, p = i * 4, n = (noise[i] - 0.5) * 2.2 + 0.5;
                let t = (n - (1 - cover)) / soft; t = t < 0 ? 0 : t > 1 ? 1 : t; t = t * t * (3 - 2 * t);
                const nb = noise[Math.min(N - 1, y + off) * N + Math.min(N - 1, x + off)];                       // (the neighbour down and to the right: the light comes from the upper left)
                const shade = Math.min(1, Math.max(0, 0.5 + (n - (nb - 0.5) * 2.2 - 0.5) * 6 + (n - (1 - cover)) * 1.2));      // 1 = lit top, 0 = dark belly
                const lr = 0.86, lg = 0.88, lb = 0.93, dr = 0.42, dg = 0.46, db = 0.55;
                const cr = (dr + (lr - dr) * shade) * 255 * dark, cg = (dg + (lg - dg) * shade) * 255 * dark, cb = (db + (lb - db) * shade) * 255 * dark;
                // the open sky between the clouds also goes grey (no orange sunset in the rain)
                const r0 = src[p], g0 = src[p + 1], b0 = src[p + 2], l = (r0 * 0.3 + g0 * 0.59 + b0 * 0.11);
                const sr = (r0 + (l * 0.82 - r0) * grey) * (1 - 0.35 * cloud), sg = (g0 + (l * 0.88 - g0) * grey) * (1 - 0.35 * cloud), sb = (b0 + (l * 1.0 + 12 - b0) * grey) * (1 - 0.3 * cloud);
                let R = sr + (cr - sr) * t, G = sg + (cg - sg) * t, B = sb + (cb - sb) * t;
                const dx = x - N / 2, dy = y - N / 2, rr = Math.sqrt(dx * dx + dy * dy) / (N / 2);      // near the rim = the horizon: it fades into the same haze as the ground
                let hz = (rr - 0.5) / 0.4; hz = hz < 0 ? 0 : hz > 1 ? 1 : hz; hz = hz * hz * (3 - 2 * hz) * Math.min(1, cloud * 3);
                dst[p] = R + (haze[0] * 255 - R) * hz; dst[p + 1] = G + (haze[1] * 255 - G) * hz; dst[p + 2] = B + (haze[2] * 255 - B) * hz; dst[p + 3] = 255;
            }
        }
        ctx.putImageData(out, 0, 0);
        tex.needsUpdate = true;
    }
    return { texture: tex, paint };
}

/* ------------------------------------------------------------ the live cloud layer
   A drifting layer of cloud on a hemisphere that follows the camera. It is worked out per pixel in a shader from
   smooth noise, so it never has a resolution, and as the weather changes the clouds thicken or thin continuously
   (nothing is repainted, so there are no steps or hitches). It is hidden for photos, which get painted cloud instead. */
function createCloudLayer(THREE) {
    const mat = new THREE.ShaderMaterial({
        uniforms: { uSheet: { value: 0 }, uCover: { value: 0 }, uDark: { value: 0 }, uOpacity: { value: 0 }, uShift: { value: new THREE.Vector2() }, uHaze: { value: new THREE.Color(0.7, 0.72, 0.78) }, uFlash: { value: 0 } },
        transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
            varying vec3 vDir; uniform float uSheet, uCover, uDark, uOpacity, uFlash; uniform vec2 uShift; uniform vec3 uHaze;
            float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
            float fbm(vec2 p) { float a = 0.55, s = 0.0, t = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); t += a; p = p * 2.07 + vec2(17.3, 9.1); a *= 0.5; } return s / t; }
            void main() {
                vec3 d = normalize(vDir);
                if (d.y < -0.2) discard;
                d.y = max(d.y, 0.0);
                vec2 p = d.xz / (d.y + 0.14) * 2.2 + uShift;                 // like looking up at a flat layer of cloud: it shrinks towards the horizon
                float n = (fbm(p) - 0.5) * 2.3 + 0.5, nb = (fbm(p + vec2(0.03)) - 0.5) * 2.3 + 0.5;
                float t = clamp((n - (1.0 - uCover)) / 0.22, 0.0, 1.0); t = t * t * (3.0 - 2.0 * t);
                float shade = clamp(0.55 + (n - nb) * 5.0 + (n - (1.0 - uCover)) * 0.9, 0.0, 1.0);
                vec3 col = mix(vec3(0.40, 0.44, 0.52), vec3(0.87, 0.89, 0.94), shade) * uDark;
                float fadeUp = smoothstep(0.03, 0.34, d.y);                    // thin out and blend into the haze near the horizon
                col = mix(uHaze, col, smoothstep(0.02, 0.45, d.y));
                // under the separate clouds lies a plain overcast sheet that hides the sunset colours of the sky picture
                vec3 sheet = mix(uHaze * 0.94, vec3(0.45, 0.5, 0.58) * uDark, smoothstep(0.04, 0.85, d.y));
                float ca = t * fadeUp * uOpacity;
                col = mix(sheet, col, clamp(ca / max(ca + uSheet * (1.0 - ca), 1e-4), 0.0, 1.0));
                float a = ca + uSheet * (1.0 - ca);
                col += vec3(uFlash * 0.55);
                col += (h(gl_FragCoord.xy) - 0.5) / 255.0;                     // a hair of noise so there is never banding
                gl_FragColor = vec4(col, a);
            }`,
    });
    const geo = new THREE.SphereGeometry(2300, 56, 26, 0, Math.PI * 2, 0, Math.PI / 2 + 0.22);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.renderOrder = -9; mesh.raycast = () => {};
    const u = mat.uniforms;
    return {
        mesh,
        update(cloud, haze, time, flash) {
            mesh.visible = cloud > 0.01;
            u.uSheet.value = Math.min(0.96, Math.max(0, (cloud - 0.04) / 0.4) * 0.96);
            u.uCover.value = 0.12 + cloud * 0.62; u.uDark.value = 1 - 0.55 * cloud * cloud; u.uOpacity.value = Math.min(1, cloud * 2.4);
            u.uShift.value.set(time * 0.0085, time * 0.003); u.uHaze.value.setRGB(toSRGB(haze[0]), toSRGB(haze[1]), toSRGB(haze[2])); u.uFlash.value = flash;
        },
    };
}

/* ------------------------------------------------------------ low mist: a few big soft layers lying below and around the walkways */
function createMist(THREE, levels) {
    const group = new THREE.Group();
    const mats = [];
    for (let i = 0; i < levels.length; i++) {
        const mat = new THREE.ShaderMaterial({
            uniforms: { uMist: { value: 0 }, uHaze: { value: new THREE.Color() }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSeed: { value: i * 13.7 } },
            transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
            vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
            fragmentShader: `
                varying vec3 vW; uniform float uMist, uTime, uSeed; uniform vec3 uHaze, uCam;
                float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                float vn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
                float fbm(vec2 p) { float a = 0.55, s = 0.0, t = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); t += a; p = p * 2.03 + vec2(5.1, 8.7); a *= 0.5; } return s / t; }
                void main() {
                    vec2 q = vW.xz * 0.011 + vec2(uTime * 0.012 + uSeed, uTime * 0.005 - uSeed);
                    float n = fbm(q);
                    float d = smoothstep(0.3, 0.72, n);
                    float r = length(vW.xz - uCam.xz);
                    float a = d * uMist * 0.34;
                    a *= 1.0 - smoothstep(80.0, 420.0, r);                           // thins out in the distance
                    a *= smoothstep(0.6, 5.0, abs(uCam.y - vW.y));                   // never slices across your face
                    a *= smoothstep(0.0, 6.0, r);
                    vec3 col = uHaze + (h(gl_FragCoord.xy) - 0.5) / 255.0;
                    gl_FragColor = vec4(col, a);
                }`,
        });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), mat);
        m.rotation.x = -Math.PI / 2; m.position.y = levels[i]; m.frustumCulled = false; m.renderOrder = 2; m.raycast = () => {};
        group.add(m); mats.push(mat);
    }
    return {
        group,
        update(mist, haze, time, cam) {
            group.visible = mist > 0.02;
            group.children.forEach((m, i) => { m.position.x = cam.x; m.position.z = cam.z; });
            for (const mt of mats) { mt.uniforms.uMist.value = mist; mt.uniforms.uTime.value = time; mt.uniforms.uCam.value.copy(cam); mt.uniforms.uHaze.value.setRGB(toSRGB(haze[0] * 1.12), toSRGB(haze[1] * 1.12), toSRGB(haze[2] * 1.12)); }
        },
    };
}


export function createWeather({ THREE, scene, camera, phys = null, onDim = null, skyDomes = [], getPT = () => null }) {
    const group = new THREE.Group();
    group.name = 'weather';
    scene.add(group);
    const clouds = createCloudLayer(THREE); group.add(clouds.mesh); clouds.mesh.visible = false;
    const mist = createMist(THREE, WEATHER.mistLevels); group.add(mist.group); mist.group.visible = false;
    for (const d of skyDomes) { d.basic.fog = false; d.emissive.fog = false; d.basic.needsUpdate = d.emissive.needsUpdate = true; }     // the far sky is not fogged: it gets its own haze
    let sky = null;                                       // paints cloud onto a copy of the sky picture (made the first time a photo needs it)

    /* the far mountain ring and ground glow orange all by themselves; in weather they go grey like everything else (this shows in photos too) */
    const far = [];
    scene.traverse(o => { if (o.isMesh && (o.material?.name === 'Material.003' || o.material?.name === 'Material.004') && !far.some(f => f.mat === o.material)) far.push({ mat: o.material, color: o.material.color.clone(), emissive: o.material.emissive.clone() }); });
    const _t = new THREE.Color();
    function tintFar(dim, haze) {
        for (const f of far) {
            for (const [key, base] of [['color', f.color], ['emissive', f.emissive]]) {
                const l = base.r * 0.3 + base.g * 0.59 + base.b * 0.11;
                _t.setRGB(haze[0], haze[1], haze[2]).multiplyScalar(l * 1.25);
                f.mat[key].copy(base).lerp(_t, Math.min(1, dim * 1.15)).multiplyScalar(1 - 0.3 * dim * dim);
            }
        }
    }

    const forced = new URLSearchParams(location.search).get('weather');
    let kind = KINDS[forced] ? forced : null;           // null = follow the clock
    let target = kind || weatherAt(Date.now());
    const cur = { ...KINDS[target], rain: 0, snow: 0, cloud: 0, fog: 0, mist: 0, rainN: 0, snowN: 0, speed: KINDS[target].speed, len: KINDS[target].len, color: [...KINDS[target].color] };
    let shown = null;

    /* a little message when the weather changes */
    const chip = document.createElement('div');
    chip.id = 'weather-chip'; chip.className = 'hidden';
    const style = document.createElement('style');
    style.textContent = `
    #weather-chip { position: fixed; left: 50%; top: 18px; transform: translateX(-50%); z-index: 13; padding: 7px 16px; background: var(--paper, #fff3cf); color: var(--ink, #1c1814); border: 2.5px solid var(--ink, #1c1814); border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 3px 4px 0 var(--ink, #1c1814); font: 400 14px var(--body, Georgia, serif); pointer-events: none; transition: opacity .6s; white-space: nowrap; }
    #weather-chip.hidden { opacity: 0; }
    body.photo-on #weather-chip, body.album-on #weather-chip, body.wall-zoom-on #weather-chip { display: none !important; }`;
    document.head.append(style, chip);
    let chipTimer = 0;
    function announce(k) {
        chip.textContent = NOTES[k];
        chip.classList.remove('hidden');
        clearTimeout(chipTimer); chipTimer = setTimeout(() => chip.classList.add('hidden'), 4200);
    }

    scene.fog = new THREE.FogExp2(new THREE.Color(...cur.color), 0);     // (always present, so nothing has to be rebuilt when it starts to rain)

    /* ------------------------------------------------------------ where roofs are: the top surface at each spot */
    const G = WEATHER.grid;
    const gw = Math.ceil((G.maxX - G.minX) / G.size), gd = Math.ceil((G.maxZ - G.minZ) / G.size);
    const top = new Float32Array(gw * gd).fill(NaN);
    let gridDone = 0;
    const _o = new THREE.Vector3(), _dn = new THREE.Vector3(0, -1, 0);
    function scanGrid(budget) {                          // a few hundred cells at a time, so it never causes a hitch
        if (!phys?.castShot) { gridDone = top.length; return; }
        for (let n = 0; n < budget && gridDone < top.length; n++, gridDone++) {
            const x = G.minX + ((gridDone % gw) + 0.5) * G.size, z = G.minZ + (Math.floor(gridDone / gw) + 0.5) * G.size;
            const h = phys.castShot(_o.set(x, 60, z), _dn, 140);
            top[gridDone] = h ? h.point.y : WEATHER.groundBelow;
        }
    }
    function surface(x, z) {                             // the height where rain at (x, z) lands
        const ix = Math.floor((x - G.minX) / G.size), iz = Math.floor((z - G.minZ) / G.size);
        if (ix < 0 || iz < 0 || ix >= gw || iz >= gd) return WEATHER.groundBelow;
        const v = top[iz * gw + ix];
        return v !== v ? 1e9 : v;                         // (not scanned yet: nothing falls there for now)
    }

    /* ------------------------------------------------------------ rain: flat marker strokes that always face you */
    const MAX_RAIN = 760, R = 17, ABOVE = 13;
    const rp = new Float32Array(MAX_RAIN * 3), rv = new Float32Array(MAX_RAIN);
    const rGeo = new THREE.BufferGeometry();
    const rPos = new THREE.BufferAttribute(new Float32Array(MAX_RAIN * 12), 3);
    rPos.setUsage(THREE.DynamicDrawUsage);
    rGeo.setAttribute('position', rPos);
    { const ix = new Uint16Array(MAX_RAIN * 6); for (let i = 0; i < MAX_RAIN; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); rGeo.setIndex(new THREE.BufferAttribute(ix, 1)); }
    const rainMat = new THREE.MeshBasicMaterial({ color: 0x4aa8e6, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false });
    const rain = new THREE.Mesh(rGeo, rainMat);
    rain.frustumCulled = false; rain.renderOrder = 5; rain.raycast = () => {};
    group.add(rain);
    for (let i = 0; i < MAX_RAIN; i++) { rp[i * 3] = (Math.random() * 2 - 1) * R; rp[i * 3 + 1] = Math.random() * (ABOVE + 6) - 6; rp[i * 3 + 2] = (Math.random() * 2 - 1) * R; rv[i] = 0.8 + Math.random() * 0.4; }
    // (positions above are relative to the camera; they are turned into world positions each frame)
    const rw = new Float32Array(MAX_RAIN * 3);               // world positions
    for (let i = 0; i < MAX_RAIN; i++) { rw[i * 3] = camera.position.x + rp[i * 3]; rw[i * 3 + 1] = camera.position.y + rp[i * 3 + 1]; rw[i * 3 + 2] = camera.position.z + rp[i * 3 + 2]; }

    /* ------------------------------------------------------------ snow: little hand-drawn asterisks */
    const MAX_SNOW = 430;
    const sTex = (() => {
        const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
        const g = c.getContext('2d'); g.lineCap = 'round';
        const arms = [[0.2, 0.5, 0.8, 0.5], [0.3, 0.25, 0.7, 0.75], [0.7, 0.25, 0.3, 0.75]];
        for (const [col, w] of [['#4b5666', 9], ['#fffaf0', 5]]) { g.strokeStyle = col; g.lineWidth = w; for (const [a, b, c2, d] of arms) { g.beginPath(); g.moveTo(a * S, b * S); g.lineTo(c2 * S, d * S); g.stroke(); } }
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const sGeo = new THREE.BufferGeometry();
    const sPos = new THREE.BufferAttribute(new Float32Array(MAX_SNOW * 3), 3);
    sPos.setUsage(THREE.DynamicDrawUsage);
    sGeo.setAttribute('position', sPos);
    const snow = new THREE.Points(sGeo, new THREE.PointsMaterial({ map: sTex, size: 0.2, sizeAttenuation: true, transparent: true, alphaTest: 0.05, depthWrite: false, toneMapped: false, fog: false }));
    snow.frustumCulled = false; snow.renderOrder = 5; snow.raycast = () => {};
    group.add(snow);
    const sw = new Float32Array(MAX_SNOW * 3), sph = new Float32Array(MAX_SNOW);
    for (let i = 0; i < MAX_SNOW; i++) { sw[i * 3] = camera.position.x + (Math.random() * 2 - 1) * R; sw[i * 3 + 1] = camera.position.y + Math.random() * (ABOVE + 6) - 6; sw[i * 3 + 2] = camera.position.z + (Math.random() * 2 - 1) * R; sph[i] = Math.random() * 6.28; }

    /* ------------------------------------------------------------ lightning: a drawn bolt far off, redrawn with a wobble, and a flash of the whole sky */
    const boltOuter = makeStrokes(THREE, 90, new THREE.MeshBasicMaterial({ color: 0xff6031, side: THREE.DoubleSide, toneMapped: false, fog: false, depthWrite: false }));
    const boltCore = makeStrokes(THREE, 90, new THREE.MeshBasicMaterial({ color: 0xfff1a8, side: THREE.DoubleSide, toneMapped: false, fog: false, depthWrite: false }));
    boltOuter.mesh.renderOrder = 6; boltCore.mesh.renderOrder = 7;
    boltOuter.mesh.visible = boltCore.mesh.visible = false;
    group.add(boltOuter.mesh, boltCore.mesh);
    let boltSeed = -1, boltTick = -1, boltPos = null, flashAmt = 0;
    const _w = new THREE.Vector3();
    function strokeBolt(sOut, sCore, lines, dist, tick) {              // draws it twice, a hair apart, like going over a line again
        const wob = dist * 0.004;
        const jit = (p, k) => _w.copy(p).add({ x: (hash(k * 1.3 + tick * 5.1) - 0.5) * wob, y: 0, z: (hash(k * 2.1 + tick * 3.7) - 0.5) * wob });
        sOut.begin(); sCore.begin();
        for (let pass = 0; pass < 2; pass++) {
            const off = pass * 1.0;
            const draw = (pts, rOut, rCore, tag) => {
                const a = pts.map((p, i) => jit(p, i + tag + pass * 40).clone().add({ x: off * wob * 0.4, y: 0, z: 0 }));
                sOut.add(a, rOut * (pass ? 0.7 : 1)); sCore.add(a, rCore * (pass ? 0.7 : 1));
            };
            draw(lines.main, dist * 0.0095, dist * 0.0032, 0);
            lines.forks.forEach((f, i) => draw(f, dist * 0.0058, dist * 0.0018, 100 + i * 17));
        }
        sOut.end(); sCore.end();
    }

    /* ------------------------------------------------------------ photos: the same weather as real geometry for the ray tracer */
    let photo = null;                                       // what we added to the scene for the current photo
    const _f = new THREE.Vector3();
    function photoStart() {
        hiddenForPhoto = true; group.visible = false;
        photoEnd(true);
        const made = { objs: [], restore: [] }, PT = getPT();
        const cam = camera.position;
        camera.getWorldDirection(_f);
        const yaw = Math.atan2(_f.x, _f.z);
        const add = o => { o.matrixAutoUpdate = true; scene.add(o); made.objs.push(o); return o; };
        // painted cloud on the sky picture (the dome lights the scene in a photo, so the whole scene goes overcast)
        if (cur.cloud > 0.02 && !(new URLSearchParams(location.search).get('ptdbg') || '').includes('nosky')) {
            try {
                const first = skyDomes.find(d => d.basic?.map?.image);
                if (first) {
                    sky = sky || createSkyPainter(THREE, first.basic.map);
                    sky.paint(cur.cloud, cur.color);
                    for (const d of skyDomes) { made.restore.push([d.emissive, d.emissive.map, d.emissive.emissiveMap]); d.emissive.map = sky.texture; d.emissive.emissiveMap = sky.texture; d.emissive.needsUpdate = true; }
                }
            } catch (e) { console.warn('Photo sky clouds unavailable:', e); }
        }
        const inView = (minR, maxR, bias) => {                   // a random spot in front of the camera (a little wider than the lens sees)
            const r = minR + (maxR - minR) * Math.pow(Math.random(), bias), a = yaw + (Math.random() - 0.5) * 2.1;
            return [cam.x + Math.sin(a) * r, cam.y - 9 + Math.random() * 28, cam.z + Math.cos(a) * r, r];
        };
        // rain: long streaks (a photo catches a little motion)
        const dbgP = new URLSearchParams(location.search).get('ptdbg') || '';
        const nRain = dbgP.includes('noprecip') ? 0 : Math.min(900, Math.round(cur.rainN * 1.3));
        if (nRain > 8) {
            const pos = new Float32Array(nRain * 12), idx = new Uint32Array(nRain * 6);
            const ux = cur.wind, uy = -cur.speed, ul = Math.hypot(ux, uy), dx = ux / ul, dy = uy / ul;
            let n = 0;
            for (let tries = 0; n < nRain && tries < nRain * 3; tries++) {
                const [x, y, z, r] = inView(1.5, 46, 1.6);
                if (y < surface(x, z) + 0.05) continue;
                const w = 0.010 + 0.0014 * r, L = cur.len * 2.2 + r * 0.012 + Math.random() * 0.3;
                const vx = x - cam.x, vy = y - cam.y, vz = z - cam.z;
                let nx = dy * vz, ny = -dx * vz, nz = dx * vy - dy * vx; const nl = Math.hypot(nx, ny, nz) || 1; nx = nx / nl * w; ny = ny / nl * w; nz = nz / nl * w;
                const tx = x - dx * L, ty = y - dy * L, o = n * 12;
                pos.set([x - nx, y - ny, z - nz, x + nx, y + ny, z + nz, tx + nx, ty + ny, z + nz, tx - nx, ty - ny, z - nz], o);
                idx.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3], n * 6); n++;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 12), 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 6), 1)); g.computeVertexNormals();
            add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9fd2f4, emissive: 0x6fb9ee, emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.4 })));
        }
        // snow: little asterisks (three crossed slivers), near ones go soft in the camera's depth of field
        const nSnow = Math.min(600, Math.round(cur.snowN * 1.4));
        if (nSnow > 8) {
            const pos = new Float32Array(nSnow * 3 * 12), idx = new Uint32Array(nSnow * 3 * 6);
            let n = 0;
            for (let tries = 0; n < nSnow && tries < nSnow * 3; tries++) {
                const [x, y, z, r] = inView(1.2, 40, 1.5);
                if (y < surface(x, z) + 0.05) continue;
                const s = 0.035 + 0.0022 * r, w = s * 0.22, rot = Math.random() * 3.14;
                // a camera-facing frame: right = horizontal sideways, up = world up
                const rx = Math.cos(yaw), rz = -Math.sin(yaw);
                for (let a = 0; a < 3; a++) {
                    const an = rot + a * Math.PI / 3, ex = Math.cos(an) * s, ey = Math.sin(an) * s, px = -Math.sin(an) * w, py = Math.cos(an) * w, o = (n * 3 + a) * 12, v = (n * 3 + a) * 4;
                    const P = (u, vv) => [x + rx * u, y + vv, z + rz * u];
                    pos.set([...P(ex - px, ey - py), ...P(ex + px, ey + py), ...P(-ex + px, -ey + py), ...P(-ex - px, -ey - py)], o);
                    idx.set([v, v + 1, v + 2, v, v + 2, v + 3], (n * 3 + a) * 6);
                }
                n++;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 36), 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 18), 1)); g.computeVertexNormals();
            add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfffaf0, emissiveIntensity: 0.8, side: THREE.DoubleSide, roughness: 0.9 })));
        }
        // a bolt of lightning in view, glowing (it lights the scene a little too)
        if (target === 'storm' && cur.cloud > 0.6 && Math.random() < 0.75) {
            const a = yaw + (Math.random() - 0.5) * 0.8, dist = 190 + Math.random() * 90;
            const lines = boltLines(THREE, Math.random() * 1000, cam.x + Math.sin(a) * dist, cam.z + Math.cos(a) * dist, 170, -6, 22);
            const outer = makeStrokes(THREE, 90, new THREE.MeshStandardMaterial({ color: 0xff6031, emissive: 0xff6031, emissiveIntensity: 2.5, side: THREE.DoubleSide }));
            const core = makeStrokes(THREE, 90, new THREE.MeshStandardMaterial({ color: 0xfff1a8, emissive: 0xfff1a8, emissiveIntensity: 9, side: THREE.DoubleSide }));
            strokeBolt(outer, core, lines, dist, Math.floor(Math.random() * 50)); outer.geo.computeVertexNormals(); core.geo.computeVertexNormals();
            add(outer.mesh); add(core.mesh); made.bolt = [outer, core];
        }
        // haze: the ray tracer's own fog volumes come out black here, so the haze is built from see-through sheets instead.
        // Flat sheets across your view at growing distances (each one hides a little of what is behind it), and a few
        // horizontal sheets of low mist lying below the walkways.
        const hazeMat = (alpha, k) => new THREE.MeshStandardMaterial({ color: new THREE.Color(cur.color[0] * 1.05, cur.color[1] * 1.05, cur.color[2] * 1.05), emissive: new THREE.Color(cur.color[0], cur.color[1], cur.color[2]), emissiveIntensity: k, transparent: true, opacity: alpha, side: THREE.DoubleSide, roughness: 1, depthWrite: false });
        const dens = cur.fog * 0.9 + cur.mist * 0.0018;
        if (dens > 0.0004 && !(new URLSearchParams(location.search).get('ptdbg') || '').includes('nohaze')) {
            let prev = 0;
            for (const d of [22, 70, 200, 500]) {
                const alpha = Math.min(0.9, 1 - Math.exp(-dens * (d - prev) * 1.6));
                prev = d;
                const size = d * 2.6, sheet = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.7), hazeMat(alpha, 0.3));
                sheet.position.set(cam.x + _f.x * d, cam.y + _f.y * d * 0.4 + d * 0.05, cam.z + _f.z * d);
                sheet.lookAt(cam.x, sheet.position.y, cam.z);
                add(sheet);
            }
        }
        if (cur.mist > 0.05 && !(new URLSearchParams(location.search).get('ptdbg') || '').includes('nohaze')) {
            [WEATHER.mistLevels[1], WEATHER.mistLevels[3]].forEach(y => {
                const sheet = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), hazeMat(Math.min(0.32, 0.08 + cur.mist * 0.2), 0.3));
                sheet.rotation.x = -Math.PI / 2; sheet.position.set(cam.x, y, cam.z);
                add(sheet);
            });
        }
        photo = made;
    }
    function photoEnd(quiet = false) {
        if (!photo) return;
        for (const o of photo.objs) { scene.remove(o); o.geometry?.dispose(); o.material?.dispose?.(); }
        for (const [m, map, em] of photo.restore) { m.map = map; m.emissiveMap = em; m.needsUpdate = true; }
        photo = null;
    }

    /* ------------------------------------------------------------ each frame */
    const _c = new THREE.Color();
    let hiddenForPhoto = false, wobble = 0, wobTick = -1, clock = 0, lastDim = -1;
    function update(dt) {
        clock += dt;
        scanGrid(500);
        const want = kind || weatherAt(Date.now());
        if (want !== target) { target = want; }
        if (shown === null) shown = target; else if (shown !== target) { shown = target; announce(target); }
        const T = KINDS[target], k = 1 - Math.exp(-dt / (WEATHER.blendSeconds / 3));
        for (const key of ['cloud', 'fog', 'mist', 'speed', 'len', 'wind']) cur[key] += (T[key] - cur[key]) * k;
        cur.rainN += (T.rain - cur.rainN) * k; cur.snowN += (T.snow - cur.snowN) * k;
        for (let i = 0; i < 3; i++) cur.color[i] += (T.color[i] - cur.color[i]) * k;

        // lightning (storms only): at times taken from the clock, so everyone sees the same flash
        let flash = 0, bolting = false;
        if (target === 'storm' && cur.cloud > 0.6) {
            const now = Date.now() / 1000, win = Math.floor(now / 9), into = now - win * 9, at = 1 + hash(win * 1.7) * 7;
            if (hash(win * 2.9) > 0.25 && into > at && into < at + 0.45) {
                const u = into - at;
                const on = u < 0.1 || (u > 0.17 && u < 0.32);                  // a quick double flash
                if (boltSeed !== win) {
                    boltSeed = win;
                    const ang = hash(win * 3.3) * Math.PI * 2, dist = 170 + hash(win * 5.1) * 140;
                    boltPos = { dist, lines: boltLines(THREE, win, camera.position.x + Math.cos(ang) * dist, camera.position.z + Math.sin(ang) * dist, 170, -6, 22) };
                    boltTick = -1;
                }
                const tick = Math.floor(into * 9);
                if (tick !== boltTick) { boltTick = tick; strokeBolt(boltOuter, boltCore, boltPos.lines, boltPos.dist, tick); }
                bolting = on; flash = on ? 1 : 0.25;
            }
        }
        boltOuter.mesh.visible = boltCore.mesh.visible = bolting;
        flashAmt += (flash - flashAmt) * (1 - Math.exp(-dt * 30));

        // the fog does the overcast look; the far sky and mountains are tinted separately (they are too far to fog sensibly)
        const f = scene.fog;
        f.density = cur.fog;
        f.color.setRGB(cur.color[0], cur.color[1], cur.color[2]).lerp(_c.setRGB(1, 1, 0.95), flashAmt * 0.7);
        const dim = cur.cloud;
        tintFar(dim, cur.color);
        if (Math.abs(dim - lastDim) > 0.004) { lastDim = dim; onDim?.(dim); }

        clouds.update(dim, cur.color, clock, flashAmt);
        mist.update(cur.mist, cur.color, clock, camera.position);
        clouds.mesh.position.copy(camera.position);
        // rain
        const nr = Math.min(MAX_RAIN, Math.round(cur.rainN));
        group.visible = !hiddenForPhoto;
        rain.visible = nr > 4;
        if (rain.visible) {
            const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
            const wx = cur.wind, ax = wx, ay = -cur.speed, al = Math.hypot(ax, ay), ux = ax / al, uy = ay / al;
            const W = 0.012 + 0.006 * Math.sin(clock * 3);
            if (Math.floor(clock * 8) !== wobTick) { wobTick = Math.floor(clock * 8); wobble = wobTick * 1.37; }
            for (let i = 0; i < nr; i++) {
                const j = i * 3;
                rw[j] += wx * dt; rw[j + 1] -= cur.speed * rv[i] * dt;
                // keep the rain in a box around you
                let dx = rw[j] - cx, dz = rw[j + 2] - cz;
                if (dx > R) rw[j] -= 2 * R; else if (dx < -R) rw[j] += 2 * R;
                if (dz > R) rw[j + 2] -= 2 * R; else if (dz < -R) rw[j + 2] += 2 * R;
                const ground = surface(rw[j], rw[j + 2]);
                if (rw[j + 1] < ground || rw[j + 1] < cy - 14) {                       // landed: start again at the top
                    rw[j] = cx + (Math.random() * 2 - 1) * R; rw[j + 2] = cz + (Math.random() * 2 - 1) * R;
                    rw[j + 1] = cy + ABOVE * (0.6 + Math.random() * 0.4) - Math.random() * 3;
                    if (rw[j + 1] < surface(rw[j], rw[j + 2])) rw[j + 1] = -1e4;     // under a roof: this one is dry
                }
                const y = rw[j + 1];
                if (y < -9000) { rw[j + 1] = -1e4; for (let v = 0; v < 4; v++) rPos.setXYZ(i * 4 + v, 0, -1e4, 0); continue; }
                // a flat ribbon along the streak, turned to face you
                const L = cur.len * (0.8 + 0.4 * Math.sin(wobble + i));
                const sx = rw[j] - cx, sy = y - cy, sz = rw[j + 2] - cz;
                // side = streak direction x view direction
                const vx = sx, vy = sy, vz = sz;
                let nx = uy * vz - 0 * vy, ny = 0 * vx - ux * vz, nz = ux * vy - uy * vx;
                const nl = Math.hypot(nx, ny, nz) || 1; nx = nx / nl * W; ny = ny / nl * W; nz = nz / nl * W;
                const tx = rw[j] - ux * L, ty = y - uy * L;
                rPos.setXYZ(i * 4, rw[j] - nx, y - ny, rw[j + 2] - nz); rPos.setXYZ(i * 4 + 1, rw[j] + nx, y + ny, rw[j + 2] + nz);
                rPos.setXYZ(i * 4 + 2, tx + nx, ty + ny, rw[j + 2] + nz); rPos.setXYZ(i * 4 + 3, tx - nx, ty - ny, rw[j + 2] - nz);
            }
            rGeo.setDrawRange(0, nr * 6);
            rPos.needsUpdate = true;
            rainMat.opacity = 0.55 + 0.25 * Math.min(1, cur.rainN / 300);
        }

        // snow
        const ns = Math.min(MAX_SNOW, Math.round(cur.snowN));
        snow.visible = ns > 4;
        if (snow.visible) {
            const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
            for (let i = 0; i < ns; i++) {
                const j = i * 3;
                sw[j] += (Math.sin(clock * 0.9 + sph[i]) * 0.5 + cur.wind * 0.4) * dt; sw[j + 2] += Math.cos(clock * 0.7 + sph[i] * 1.3) * 0.4 * dt;
                sw[j + 1] -= (0.9 + 0.5 * Math.sin(sph[i] * 3)) * dt;
                let dx = sw[j] - cx, dz = sw[j + 2] - cz;
                if (dx > R) sw[j] -= 2 * R; else if (dx < -R) sw[j] += 2 * R;
                if (dz > R) sw[j + 2] -= 2 * R; else if (dz < -R) sw[j + 2] += 2 * R;
                if (sw[j + 1] < surface(sw[j], sw[j + 2]) || sw[j + 1] < cy - 14) {
                    sw[j] = cx + (Math.random() * 2 - 1) * R; sw[j + 2] = cz + (Math.random() * 2 - 1) * R; sw[j + 1] = cy + ABOVE * (0.5 + Math.random() * 0.5);
                    if (sw[j + 1] < surface(sw[j], sw[j + 2])) sw[j + 1] = -1e4;
                }
                sPos.setXYZ(i, sw[j], sw[j + 1], sw[j + 2]);
            }
            sGeo.setDrawRange(0, ns);
            sPos.needsUpdate = true;
        }
    }

    return {
        update,
        set(k) { kind = KINDS[k] ? k : null; },                 // force a kind (null/'auto' goes back to the clock)
        get kind() { return target; },
        get cloud() { return cur.cloud; },
        setVisible(v) { if (v) { hiddenForPhoto = false; group.visible = true; photoEnd(); } else photoStart(); },      // false = a photo is starting (build its weather); true = back to the live view
        group,
    };
}
