import { sfx } from './sounds.js';
import { skyBase, FAR_BRIGHTNESS } from './skygradient.js';
/* Weather for the museum: drizzle, rain, storms, snow and fog, drawn as hand-drawn marker strokes.
   Everyone sees the same weather: it follows the clock (a new spell every few minutes, picked from the time of day),
   so nothing has to be sent between players. Rain and snow stop at roofs, so it stays dry indoors.
   Photos get it too: the sky picture is painted with cloud, and rain, snow, mist and lightning are built as real
   geometry (and a fog volume) for the ray tracer.
   For testing, add ?weather=rain (or drizzle, storm, snow, fog, clear) to the page address. */

export const WEATHER = {
    spellSeconds: 420,       // how long each spell of weather lasts
    // how likely each kind is (they're picked from the clock, the same for everyone)
    // How common each weather is. These are relative weights (bigger = more often); edit freely, they do not need to add up to anything.
    odds: { clear: 12, drizzle: 4, rain: 3, fog: 2, snow: 2.5, storm: 1.5 },
    blendSeconds: 12,        // how slowly one kind of weather turns into the next
    grid: { minX: -62, maxX: -17, minZ: -78, maxZ: 9, size: 1.5 },    // where roofs are looked up (the museum's footprint)
    groundBelow: -8,         // where rain stops if there's no roof or floor to catch it (outside the museum)
    dayCycleSeconds: 1800,   // one whole day (and night) takes this long, the same for everyone
    nightCentre: 0.8,        // where in the cycle it is darkest (0..1)
    mistLevels: [-4.5, -2, 0.5, 3],      // heights of the low mist layers (the walkways are at about 5.7)
};

const KINDS = {
    //            rain  speed len  wind  snow  cloud fog     mist  dark  fog colour
    clear:   { rain: 0,   speed: 0,  len: 0,   wind: 0,   snow: 0,   cloud: 0,    fog: 0,      mist: 0,    dark: 0, color: [0.78, 0.82, 0.9] },
    drizzle: { rain: 190, speed: 8,  len: 0.4, wind: 0.6, snow: 0,   cloud: 0.35, fog: 0.0016, mist: 0.3,  dark: 0.08, color: [0.62, 0.66, 0.72] },
    rain:    { rain: 520, speed: 13, len: 0.7, wind: 1.6, snow: 0,   cloud: 0.65, fog: 0.0034, mist: 0.45, dark: 0.3, color: [0.5, 0.55, 0.62] },
    storm:   { rain: 760, speed: 17, len: 0.95, wind: 3.6, snow: 0,  cloud: 1,    fog: 0.0055, mist: 0.35, dark: 1, color: [0.3, 0.34, 0.42] },
    snow:    { rain: 0,   speed: 0,  len: 0,   wind: 0.4, snow: 430, cloud: 0.45, fog: 0.0028, mist: 0.5,  dark: 0.1, color: [0.82, 0.85, 0.92] },
    fog:     { rain: 0,   speed: 0,  len: 0,   wind: 0.2, snow: 0,   cloud: 0.4,  fog: 0.0042, mist: 1,    dark: 0.12, color: [0.72, 0.75, 0.8] },
    hotnoon: { rain: 0,   speed: 0,  len: 0,   wind: 0,   snow: 0,   cloud: 0,    fog: 0,      mist: 0,    dark: 0, color: [0.78, 0.82, 0.9] },      // (a clear midday: skyfx.js adds the heat, shimmer and cicadas)
};
const NOTES = {
    clear: 'The sky is clearing up', drizzle: 'A light drizzle is starting', rain: 'It has started to rain',
    storm: 'A storm is rolling in', snow: 'It has started to snow', fog: 'Mist is settling in',
    hotnoon: 'The noon sun is blazing', night: 'Night is falling', dawn: 'The sun is coming up',
};

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function nightAt(ms) {                            // 0 = day ... 1 = deepest night (the same for everyone, from the clock)
    const t = (ms / 1000 / WEATHER.dayCycleSeconds) % 1;
    let d = Math.abs(t - WEATHER.nightCentre); if (d > 0.5) d = 1 - d;
    return 1 - smooth(0.11, 0.25, d);
}

const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };    // 0..1

export function weatherAt(ms) {                          // what the weather is at a moment in time (the same for everyone)
    const r = hash(Math.floor(ms / 1000 / WEATHER.spellSeconds) * 1.37 + 5.1);
    const list = Object.entries(WEATHER.odds), total = list.reduce((a, [, w]) => a + w, 0);
    let acc = 0;
    for (const [k, w] of list) { acc += w / total; if (r < acc) return k; }
    return 'clear';
}

/* A realistic bolt: the main channel is built by repeatedly splitting it in two and nudging the middle sideways, so it
   has jags at every size. Thinner forks branch off it and wander downwards. */
function realBoltLines(THREE, seed, cx, cz, y0, y1) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    let pts = [V(cx, y0, cz), V(cx + (hash(seed) - 0.5) * 30, y1, cz + (hash(seed + 1) - 0.5) * 30)];
    let off = 38;
    for (let level = 0; level < 6; level++) {
        const next = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], b = pts[i + 1], k = seed * 3.1 + level * 17.3 + i * 1.7;
            next.push(V((a.x + b.x) / 2 + (hash(k) - 0.5) * off, (a.y + b.y) / 2, (a.z + b.z) / 2 + (hash(k + 5.5) - 0.5) * off), b);
        }
        pts = next; off *= 0.55;
    }
    const forks = [];
    for (let f = 0; f < 6; f++) {
        const at = 6 + Math.floor(hash(seed * 7.7 + f * 5.3) * (pts.length - 14)), dir = hash(seed * 2.2 + f * 3.3) > 0.5 ? 1 : -1;
        const fk = [pts[at].clone()];
        let x = pts[at].x, y = pts[at].y, z = pts[at].z;
        for (let i = 1; i <= 8; i++) {
            x += dir * (3 + hash(seed + f * 11 + i) * 9); z += (hash(seed * 3 + f * 7 + i) - 0.5) * 12; y -= 4 + hash(seed + i * f) * 9;
            fk.push(V(x, y, z));
        }
        forks.push(fk);
    }
    return { main: pts, forks };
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
    function paint(cloud, hazeLinear = [0.6, 0.64, 0.7], night = 0, stormDark = 0) {
        const haze = hazeLinear.map(c => Math.pow(c, 1 / 2.2));          // (the fog colour is linear; the picture is in sRGB)
        if (cloud <= 0.001 && night <= 0.001 && stormDark <= 0.001) { ctx.putImageData(orig, 0, 0); tex.needsUpdate = true; return; }
        if (!noise) buildNoise();
        const cover = 0.2 + cloud * 0.55, soft = 0.28;      // how much of the sky is cloud, and how soft its edges are
        const grey = Math.min(1, cloud * 1.4), dark = (1 - 0.5 * cloud * cloud) * (1 - 0.45 * stormDark) * (1 - 0.92 * night);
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
                const dx0 = x - N / 2, dy0 = y - N / 2, rr0 = Math.min(1, Math.sqrt(dx0 * dx0 + dy0 * dy0) / (N / 2)), nk = Math.pow(rr0, 1.4);
                // at night the sunset picture is replaced by a deep blue sky, a little lighter towards the horizon
                const r0 = (src[p] + ((6 + 22 * nk) - src[p]) * night) * (1 - 0.4 * stormDark), g0 = (src[p + 1] + ((9 + 29 * nk) - src[p + 1]) * night) * (1 - 0.4 * stormDark), b0 = (src[p + 2] + ((26 + 54 * nk) - src[p + 2]) * night) * (1 - 0.4 * stormDark), l = (r0 * 0.3 + g0 * 0.59 + b0 * 0.11);
                const sr = (r0 + (l * 0.82 - r0) * grey) * (1 - 0.35 * cloud), sg = (g0 + (l * 0.88 - g0) * grey) * (1 - 0.35 * cloud), sb = (b0 + (l * 1.0 + 12 - b0) * grey) * (1 - 0.3 * cloud);
                let R = sr + (cr - sr) * t, G = sg + (cg - sg) * t, B = sb + (cb - sb) * t;
                const dx = x - N / 2, dy = y - N / 2, rr = Math.sqrt(dx * dx + dy * dy) / (N / 2);      // near the rim = the horizon: it fades into the same haze as the ground
                let hz = (rr - 0.5) / 0.4; hz = hz < 0 ? 0 : hz > 1 ? 1 : hz; hz = hz * hz * (3 - 2 * hz) * Math.min(1, cloud * 3 + night * 0.5);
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
function createCloudLayer(THREE, skyDomes) {
    // The sky dome itself carries the weather: every pixel of the dome works out which way it points and blends day, overcast,
    // cloud and night sky on top of the sky picture. Because it is the dome (not a second shell) the change is one smooth fade.
    const U = { uNight: { value: 0 }, uMoon: { value: new THREE.Vector3(0.35, 0.5, -0.79).normalize() }, uSheet: { value: 0 }, uCover: { value: 0 }, uDark: { value: 0 }, uOpacity: { value: 0 }, uShift: { value: new THREE.Vector2() }, uHaze: { value: new THREE.Color(0.7, 0.72, 0.78) }, uFlash: { value: 0 } };
    const frag = `
        varying vec3 vSkyDir; uniform float uNight, uSheet, uCover, uDark, uOpacity, uFlash; uniform vec3 uMoon; uniform vec2 uShift; uniform vec3 uHaze;
        float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wvn(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), u.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), u.x), u.y); }
        float wfbm(vec2 p) { float a = 0.55, s = 0.0, t = 0.0; for (int i = 0; i < 5; i++) { s += a * wvn(p); t += a; p = p * 2.07 + vec2(17.3, 9.1); a *= 0.5; } return s / t; }
        vec4 weatherSky() {
            vec3 d = normalize(vSkyDir);
            d.y = max(d.y, 0.0);
            vec2 p = d.xz / (d.y + 0.14) * 2.2 + uShift;
            float n = (wfbm(p) - 0.5) * 2.3 + 0.5, nb = (wfbm(p + vec2(0.03)) - 0.5) * 2.3 + 0.5;
            float t = clamp((n - (1.0 - uCover)) / 0.22, 0.0, 1.0); t = t * t * (3.0 - 2.0 * t);
            float shade = clamp(0.55 + (n - nb) * 5.0 + (n - (1.0 - uCover)) * 0.9, 0.0, 1.0);
            vec3 col = mix(vec3(0.40, 0.44, 0.52), vec3(0.87, 0.89, 0.94), shade) * uDark;
            float fadeUp = smoothstep(0.03, 0.34, d.y);
            col = mix(uHaze, col, smoothstep(0.02, 0.45, d.y));
            vec3 sheet = mix(uHaze * 0.94, vec3(0.45, 0.5, 0.58) * uDark, smoothstep(0.04, 0.85, d.y));
            float ca = t * fadeUp * uOpacity;
            col = mix(sheet, col, clamp(ca / max(ca + uSheet * (1.0 - ca), 1e-4), 0.0, 1.0));
            float a = ca + uSheet * (1.0 - ca);
            vec3 nz = mix(vec3(0.075, 0.095, 0.20), vec3(0.016, 0.022, 0.065), smoothstep(0.0, 0.9, d.y));
            float an = uNight * 0.985;
            float oa = a + an * (1.0 - a);
            col = (col * a + nz * an * (1.0 - a)) / max(oa, 1e-4);
            col += vec3(uFlash * 0.55);
            col += (wh(gl_FragCoord.xy) - 0.5) / 255.0;
            return vec4(col, oa);
        }`;
    for (const dm of skyDomes) {
        const m = dm.basic, prevCompile = m.onBeforeCompile;
        m.onBeforeCompile = (shader, rnd) => {
            prevCompile?.call(m, shader, rnd);
            Object.assign(shader.uniforms, U);
            shader.vertexShader = 'varying vec3 vSkyDir;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vSkyDir = (modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;');
            shader.fragmentShader = frag + shader.fragmentShader.replace('#include <colorspace_fragment>', '#include <colorspace_fragment>\n { vec4 w = weatherSky(); gl_FragColor.rgb = mix(gl_FragColor.rgb, w.rgb, w.a); }');
        };
        const gradKey = m.customProgramCacheKey?.bind(m); m.customProgramCacheKey = () => (gradKey ? gradKey() : '') + 'weatherSky1';
        m.needsUpdate = true;
    }
    return {
        update(cloud, haze, time, flash, night = 0, stormDark = 0) {
            U.uNight.value = night;
            U.uSheet.value = Math.min(0.96, Math.max(0, (cloud - 0.04) / 0.4) * 0.96);
            U.uCover.value = 0.12 + cloud * 0.62; U.uDark.value = (1 - 0.55 * cloud * cloud) * (1 - 0.42 * stormDark) * (1 - 0.9 * night); U.uOpacity.value = 0;      // the flat painted cloud shapes are gone in the live view: the misty 3D clouds (clouds.js) replace them (photos still use the painted sky)
            U.uShift.value.set(time * 0.0085, time * 0.003); U.uHaze.value.setRGB(toSRGB(haze[0]), toSRGB(haze[1]), toSRGB(haze[2])); U.uFlash.value = flash;
        },
    };
}


/* The sky for photos: the same clouds / overcast / night as the live sky, worked out for every direction and painted onto a full
   sphere picture (the ray tracer cannot run the live sky's shader, and the old dome picture is too coarse to carry cloud detail). */
function paintSkySphere(THREE, { cloud, hazeLinear, night, dark, shift }) {
    const W = 1536, H = 768, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
    const hs = (x, y) => { const q = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return q - Math.floor(q); };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); const a = hs(xi, yi), b = hs(xi + 1, yi), c = hs(xi, yi + 1), d = hs(xi + 1, yi + 1); return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy; };
    const fbm = (x, y) => { let a = 0.55, sum = 0, tot = 0; for (let i = 0; i < 5; i++) { sum += a * vn(x, y); tot += a; const nx = x * 2.07 + 17.3, ny = y * 2.07 + 9.1; x = nx; y = ny; a *= 0.5; } return sum / tot; };
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const mix = (a, b, t) => a + (b - a) * t;
    const hz = hazeLinear.map(c => Math.pow(Math.max(0, c), 1 / 2.2));
    const sheetA = Math.min(0.96, Math.max(0, (cloud - 0.04) / 0.4) * 0.96), cover = 0.12 + cloud * 0.62, op = 0;      // (no painted cloud shapes any more: the soft 3D clouds paint themselves in afterwards)
    const dk = (1 - 0.55 * cloud * cloud) * (1 - 0.42 * dark) * (1 - 0.9 * night);
    const an = night * 0.985, plain = sheetA <= 0 && an <= 0;      // (a clear day: just the gradient, no cloud maths)
    for (let y = 0; y < H; y++) {
        const th = (y + 0.5) / H * Math.PI, dy = Math.cos(th), sy = Math.sin(th);
        for (let x = 0; x < W; x++) {
            const ph = (x + 0.5) / W * Math.PI * 2, dx = -Math.cos(ph) * sy, dz = Math.sin(ph) * sy;
            const el = Math.max(dy, 0);
            // the sunset picture underneath: orange at the horizon, through plum, to deep violet overhead
            const g1 = sm(0, 0.18, el), g2 = sm(0.1, 0.9, el);
            const [br, bg, bb] = skyBase(el, sm, mix);                        // (the gradient from skygradient.js)
            if (plain) { const below0 = sm(0, 0.5, -dy), p0 = (y * W + x) * 4; px[p0] = Math.min(255, mix(br, hz[0], below0) * 255); px[p0 + 1] = Math.min(255, mix(bg, hz[1], below0) * 255); px[p0 + 2] = Math.min(255, mix(bb, hz[2], below0) * 255); px[p0 + 3] = 255; continue; }
            // the live shader's cloud layer
            const px2 = dx / (el + 0.14) * 2.2 + shift[0], py2 = dz / (el + 0.14) * 2.2 + shift[1];
            const n = (fbm(px2, py2) - 0.5) * 2.3 + 0.5, nb = (fbm(px2 + 0.03, py2 + 0.03) - 0.5) * 2.3 + 0.5;
            let t = Math.min(1, Math.max(0, (n - (1 - cover)) / 0.22)); t = t * t * (3 - 2 * t);
            const shade = Math.min(1, Math.max(0, 0.55 + (n - nb) * 5 + (n - (1 - cover)) * 0.9));
            let cr = mix(0.40, 0.87, shade) * dk, cg = mix(0.44, 0.89, shade) * dk, cb = mix(0.52, 0.94, shade) * dk;
            const hf = sm(0.02, 0.45, el); cr = mix(hz[0], cr, hf); cg = mix(hz[1], cg, hf); cb = mix(hz[2], cb, hf);
            const sf = sm(0.04, 0.85, el), sr = mix(hz[0] * 0.94, 0.45 * dk, sf), sg = mix(hz[1] * 0.94, 0.5 * dk, sf), sb = mix(hz[2] * 0.94, 0.58 * dk, sf);
            const ca = t * sm(0.03, 0.34, el) * op, k = Math.min(1, Math.max(0, ca / Math.max(ca + sheetA * (1 - ca), 1e-4)));
            cr = mix(sr, cr, k); cg = mix(sg, cg, k); cb = mix(sb, cb, k);
            const a = ca + sheetA * (1 - ca);
            // night: deep blue, lighter at the horizon
            const nz = sm(0, 0.9, el), nr = mix(0.075, 0.016, nz), ng = mix(0.095, 0.022, nz), nbl = mix(0.2, 0.065, nz);
            const oa = a + an * (1 - a);
            if (oa > 1e-4) { cr = (cr * a + nr * an * (1 - a)) / oa; cg = (cg * a + ng * an * (1 - a)) / oa; cb = (cb * a + nbl * an * (1 - a)) / oa; }
            // below the horizon everything is just haze
            const below = sm(0, 0.5, -dy);       // (fades into the haze over the first ~30 degrees below the horizon, so there is no hard line behind the mountain peaks)
            const R = mix(mix(br, cr, oa), hz[0], below), G = mix(mix(bg, cg, oa), hz[1], below), B = mix(mix(bb, cb, oa), hz[2], below);
            const p = (y * W + x) * 4; px[p] = Math.min(255, R * 255); px[p + 1] = Math.min(255, G * 255); px[p + 2] = Math.min(255, B * 255); px[p + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return tex;
}

/* ------------------------------------------------------------ stars: little hand-drawn sparkles that twinkle (and re-draw themselves a few times a second) */
function createStars(THREE) {
    // A texture sheet of marker drawings: top row = little dots (4 slightly different blobs), bottom row = hand-drawn five-point stars (4 different wobbles).
    // The sky shows a different one every fraction of a second, so everything "boils" like the arrows do.
    const C = 128, atlas = document.createElement('canvas'); atlas.width = C * 4; atlas.height = C * 2;
    const g = atlas.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round';
    const rnd = (v, n) => Math.sin(v * 12.9898 + n * 78.233) * 43758.5453 % 1;
    const HALO = 'rgba(255,185,120,0.5)', INK = '#fff3cf';
    for (let v = 0; v < 4; v++) {
        // dot: a small scribbled blob (a short loop of the marker)
        let cx = v * C + C / 2, cy = C / 2;
        for (const [col, wd, r] of [[HALO, 16, 15], [INK, 12, 12]]) {
            g.strokeStyle = col; g.fillStyle = col; g.lineWidth = wd * 0.6;
            g.beginPath();
            for (let i = 0; i <= 9; i++) { const t = i / 9 * Math.PI * 2 + v, rr = r * (0.7 + 0.3 * Math.abs(rnd(v, i))); const x = cx + Math.cos(t) * rr * (1 + 0.15 * v % 2), y = cy + Math.sin(t) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y); }
            g.closePath(); g.fill(); g.stroke();
        }
        // star: a pentagram drawn in one continuous marker stroke (five long lines crossing in the middle), each line a little bowed,
        // the pen overshooting the corners and the start and end never quite meeting
        cx = v * C + C / 2; cy = C + C / 2 + 3;
        const R = 38, order = [0, 2, 4, 1, 3, 0, 2], tilt = (rnd(v, 50)) * 0.12, V = k => { const t = -Math.PI / 2 + tilt + k * Math.PI * 2 / 5 + 0.09 * rnd(v + 2, k); const r = R * (1 + 0.14 * rnd(v + 7, k)); return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; };
        const pts = [];
        for (let i = 0; i < order.length; i++) {
            const p = V(order[i] + (i === 5 ? 0 : 0));
            if (i === 0) { const q = V(order[1]); pts.push([p[0] - (q[0] - p[0]) * 0.09, p[1] - (q[1] - p[1]) * 0.09]); continue; }   // the pen starts a little before the first corner
            const prev = pts[pts.length - 1], mx = (prev[0] + p[0]) / 2, my = (prev[1] + p[1]) / 2, nx = -(p[1] - prev[1]), ny = p[0] - prev[0], bow = 0.05 * rnd(v + 4, i * 3);
            pts.push([mx + nx * bow, my + ny * bow]);
            const over = i === order.length - 1 ? 0.16 : 0.07;                                                          // overshoot past each corner
            pts.push([p[0] + (p[0] - prev[0]) * over, p[1] + (p[1] - prev[1]) * over]);
        }
        for (const [col, wd] of [[HALO, 14], [INK, 8]]) {
            g.strokeStyle = col; g.lineWidth = wd;
            g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
        }
    }
    const map = new THREE.CanvasTexture(atlas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const NS = 3, ND = 380, N = NS + ND;                              // three real stars, lots of dots
    const pos = new Float32Array(N * 3), seed = new Float32Array(N), size = new Float32Array(N), kind = new Float32Array(N), rot = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        const y = 0.035 + Math.pow(hash(i * 3.3 + 1), 0.8) * 0.965, ph = hash(i * 7.9 + 2) * Math.PI * 2, r = Math.sqrt(1 - y * y);
        pos.set([Math.cos(ph) * r * 2200, y * 2200, Math.sin(ph) * r * 2200], i * 3);
        seed[i] = hash(i * 5.1 + 9); rot[i] = (hash(i * 4.4 + 6) - 0.5) * 0.9;
        if (i < NS) { kind[i] = 1; size[i] = 1.8 + hash(i * 2.7 + 4) * 1.0; }
        else { kind[i] = 0; size[i] = 0.55 + Math.pow(hash(i * 2.7 + 4), 2.5) * 1.1; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1)); geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1)); geo.setAttribute('aRot', new THREE.BufferAttribute(rot, 1));
    const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: map }, uTime: { value: 0 }, uNight: { value: 0 }, uPx: { value: 26 } },
        transparent: true, depthWrite: false, fog: false,
        vertexShader: `attribute float aSeed, aSize, aKind, aRot; uniform float uTime, uNight, uPx; varying float vA, vS, vK, vR;
            void main() {
                float tw = 0.5 + 0.5 * sin(uTime * (1.2 + aSeed * 2.6) + aSeed * 60.0);
                vA = uNight * (aKind > 0.5 ? 0.75 + 0.25 * tw : 0.35 + 0.65 * tw); vS = aSeed; vK = aKind; vR = aRot;
                gl_PointSize = aSize * uPx * (aKind > 0.5 ? 1.0 : 0.75 + 0.4 * tw);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: `uniform sampler2D uMap; uniform float uTime; varying float vA, vS, vK, vR;
            void main() {
                float v = floor(mod(uTime * 3.0 + vS * 9.0, 4.0));
                vec2 q = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y) + 0.5;
                if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) discard;
                vec4 t = texture2D(uMap, (q + vec2(v, 1.0 - vK)) / vec2(4.0, 2.0));
                gl_FragColor = vec4(t.rgb, t.a * vA);
            }`,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false; points.renderOrder = -8; points.raycast = () => {};
    const items = []; for (let i = 0; i < N; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], l = Math.hypot(x, y, z); items.push({ dir: [x / l, y / l, z / l], size: size[i], rot: rot[i], star: kind[i] > 0.5, seed: seed[i] }); }
    return { points, items, update(night, time) { points.visible = night > 0.02; mat.uniforms.uNight.value = night; mat.uniforms.uTime.value = time; mat.uniforms.uPx.value = 15 * Math.min(2, window.devicePixelRatio || 1); } };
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
                    a *= 1.0 - smoothstep(18.0, 60.0, abs(uCam.y - vW.y));            // and from up high you can't see it as a flat white floor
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


export function createWeather({ THREE, scene, camera, phys = null, onDim = null, skyDomes = [], getPT = () => null, forceNight = null }) {
    const group = new THREE.Group();
    group.name = 'weather';
    scene.add(group);
    const clouds = createCloudLayer(THREE, skyDomes);
    const mist = createMist(THREE, WEATHER.mistLevels); group.add(mist.group); mist.group.visible = false;
    const stars = createStars(THREE); group.add(stars.points); stars.points.visible = false;
    const params = new URLSearchParams(location.search);
    const urlNight = forceNight !== null ? forceNight : params.get('night') !== null ? Math.min(1, Math.max(0, +params.get('night') || 0)) : null;       // ?night=1 (or 0) to test
    let forcedNight = urlNight, urlKind = null;                       // (the operator can override both for everyone: see setSky)
    const nightNow = () => kind === 'hotnoon' ? 0 : forcedNight !== null ? forcedNight : nightAt(Date.now());           // (a hot noon is always the middle of the day)
    for (const d of skyDomes) { d.basic.fog = false; d.emissive.fog = false; d.basic.needsUpdate = d.emissive.needsUpdate = true; }     // the far sky is not fogged: it gets its own haze
    let sky = null;                                       // paints cloud onto a copy of the sky picture (made the first time a photo needs it)

    /* the far mountain ring and ground glow orange all by themselves; in weather they go grey like everything else (this shows in photos too) */
    const far = [];
    scene.traverse(o => { if (o.isMesh && (o.material?.name === 'Material.003' || o.material?.name === 'Material.004') && !far.some(f => f.mat === o.material)) far.push({ mat: o.material, color: o.material.color.clone(), emissive: o.material.emissive.clone() }); });
    const _t = new THREE.Color();
    function tintFar(dim, haze, night, stormDark) {
        const amount = Math.min(1, Math.max(dim * 1.15, night));
        for (const f of far) {
            for (const [key, base] of [['color', f.color], ['emissive', f.emissive]]) {
                const l = base.r * 0.3 + base.g * 0.59 + base.b * 0.11;
                _t.setRGB(haze[0], haze[1], haze[2]).multiplyScalar(l * 1.25);
                f.mat[key].copy(base).lerp(_t, amount).multiplyScalar(FAR_BRIGHTNESS * (1 - 0.3 * dim * dim) * (1 - 0.4 * stormDark) * (1 - 0.72 * night));
            }
        }
    }

    const forced = new URLSearchParams(location.search).get('weather');
    let kind = KINDS[forced] ? forced : null;           // null = follow the clock
    urlKind = kind;
    let target = kind || weatherAt(Date.now());
    const cur = { ...KINDS[target], rain: 0, snow: 0, cloud: 0, fog: 0, mist: 0, dark: 0, rainN: 0, snowN: 0, speed: KINDS[target].speed, len: KINDS[target].len, color: [...KINDS[target].color] };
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
    const rCol = new THREE.BufferAttribute(new Float32Array(MAX_RAIN * 12).fill(1), 3); rCol.setUsage(THREE.DynamicDrawUsage); rGeo.setAttribute('color', rCol);      // per-streak colour: fireworks light the rain around them
    const fwGlows = [];                                              // recent fireworks: { x, y, z, r, g, b, t }
    const rainBase = new THREE.Color(0x4aa8e6);
    let sprinkles = false;                                // (wearing the cake tie: only YOU see the rain as sprinkles)
    const SPRINKLES = [[1, 0.25, 0.5], [1, 0.8, 0.15], [0.3, 0.85, 0.4], [0.25, 0.65, 1], [0.7, 0.45, 1], [1, 0.5, 0.15], [1, 0.55, 0.85], [0.95, 0.95, 0.95]];
    { const ix = new Uint16Array(MAX_RAIN * 6); for (let i = 0; i < MAX_RAIN; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); rGeo.setIndex(new THREE.BufferAttribute(ix, 1)); }
    const rainMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false });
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
    const snowMat = new THREE.PointsMaterial({ map: sTex, size: 0.2, sizeAttenuation: true, transparent: true, alphaTest: 0.05, depthWrite: false, toneMapped: false, fog: false });
    const snow = new THREE.Points(sGeo, snowMat);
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
    let sfxRain = -1, sfxWind = -1;
    let boltSeed = -1, boltTick = -1, boltPos = null, flashAmt = 0, boltAng = 0, liveBolt = null;      // liveBolt: where and when the last bolt in the live view struck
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
        const made = { objs: [], restore: [], mats: [] };
        const cam = camera.position, night = nightNow();
        camera.getWorldDirection(_f);
        const yaw = Math.atan2(_f.x, _f.z);
        const dbg = new URLSearchParams(location.search).get('ptdbg') || '';
        const add = o => { o.matrixAutoUpdate = true; scene.add(o); made.objs.push(o); return o; };
        const stormy = target === 'storm' && cur.cloud > 0.6;

        // 1. the sky: a full sphere picture of the same clouds / overcast / night as the live sky, standing in for the dome (the dome lights the scene in a photo)
        if (!dbg.includes('nosky')) {          // (always: the dome is a gradient worked out on the graphics card, which the ray tracer cannot run)
            try {
                const tex = paintSkySphere(THREE, { cloud: cur.cloud, hazeLinear: haze, night, dark: cur.dark, shift: [clock * 0.0085, clock * 0.003] });
                const ref = skyDomes[0]?.emissive;
                const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: ref ? ref.emissiveIntensity : 1, side: THREE.BackSide, fog: false, depthWrite: false });
                const dome = new THREE.Mesh(new THREE.SphereGeometry(2300, 64, 32), mat);
                try { skyOverlay?.(tex.image, { cloud: cur.cloud, night, cam }); tex.needsUpdate = true; } catch (e) { console.warn('Cloud overlay failed:', e); }
                dome.position.copy(cam); dome.renderOrder = -10; dome.raycast = () => {};
                add(dome); made.dispose = [tex];
                made.hidden = [];
                for (const d of skyDomes) { if (d.mesh.visible) { d.mesh.visible = false; made.hidden.push(d.mesh); } }
            } catch (e) { console.warn('Photo sky unavailable:', e); }
        }

        // 2. wet and snowy surfaces: whatever the rain or snow can reach goes darker and glossy (or white); sheltered surfaces stay dry
        const wet = Math.min(1, cur.rainN / 320), snowy = Math.min(1, cur.snowN / 260);
        if ((wet > 0.05 || snowy > 0.05) && !dbg.includes('nowet')) {
            const bb = new THREE.Box3(), cen = new THREE.Vector3(), white = new THREE.Color(0.93, 0.95, 1);
            scene.traverse(o => {
                if (!o.isMesh || !o.material || Array.isArray(o.material) || o.renderOrder < 0 || o.parent === group) return;
                const m = o.material;
                if (!m.isMeshStandardMaterial || far.some(f => f.mat === m)) return;
                bb.setFromObject(o); if (bb.isEmpty()) return; bb.getCenter(cen);
                if (cen.x < -64 || cen.x > -15 || cen.z < -80 || cen.z > 11) return;                 // only the museum itself
                if (surface(cen.x, cen.z) > bb.max.y + 0.6) return;                                    // something is above it: it stays dry
                const m2 = m.clone();
                if (wet > 0.05) { m2.roughness = m.roughness + (0.13 - m.roughness) * wet * 0.85; m2.color.multiplyScalar(1 - 0.4 * wet); }
                if (snowy > 0.05) { m2.color.lerp(white, 0.62 * snowy); m2.roughness = m2.roughness + (0.95 - m2.roughness) * snowy; }
                o.material = m2; made.mats.push([o, m, m2]);
            });
        }

        const inView = (minR, maxR, bias) => {                   // a random spot in front of the camera (a little wider than the lens sees)
            const r = minR + (maxR - minR) * Math.pow(Math.random(), bias), a = yaw + (Math.random() - 0.5) * 2.1;
            return [cam.x + Math.sin(a) * r, cam.y - 9 + Math.random() * 28, cam.z + Math.cos(a) * r, r];
        };

        // 3. rain: thin clear streaks of water (a photo catches a little motion). They are almost see-through, so they show against the light and vanish against the dark.
        // Drops inside a flashlight's beam are built separately: lit, brighter and more solid, plus extra drops packed into the beam itself.
        const nRain = dbg.includes('noprecip') ? 0 : Math.min(800, Math.round(cur.rainN * 1.15));
        if (nRain > 8) {
            const cones = photoLights ? photoLights() : [];
            const ux = cur.wind, uy = -cur.speed, ul = Math.hypot(ux, uy), dx = ux / ul, dy = uy / ul;
            const mkBuf = cap => ({ pos: new Float32Array(cap * 12), idx: new Uint32Array(cap * 6), n: 0 });
            const plain = mkBuf(nRain), litNear = mkBuf(nRain + 700), litFar = mkBuf(nRain + 700);
            const addStreak = (buf, x, y, z, w, L) => {
                const vx = x - cam.x, vy = y - cam.y, vz = z - cam.z;
                let nx = dy * vz, ny = -dx * vz, nz = dx * vy - dy * vx; const nl = Math.hypot(nx, ny, nz) || 1; nx = nx / nl * w; ny = ny / nl * w; nz = nz / nl * w;
                const tx = x - dx * L, ty = y - dy * L, o = buf.n * 12, q = buf.n * 4;
                buf.pos.set([x - nx, y - ny, z - nz, x + nx, y + ny, z + nz, tx + nx, ty + ny, z + nz, tx - nx, ty - ny, z - nz], o);
                buf.idx.set([q, q + 1, q + 2, q, q + 2, q + 3], buf.n * 6); buf.n++;
            };
            const lightOf = (x, y, z) => {                                 // 0 = outside every beam, up to 1 = right at the lens
                let best = 0;
                for (const c of cones) {
                    const vx = x - c.pos.x, vy = y - c.pos.y, vz = z - c.pos.z, d = Math.hypot(vx, vy, vz);
                    if (d > c.range || d < 0.3) continue;
                    if ((vx * c.dir.x + vy * c.dir.y + vz * c.dir.z) / d < c.cos) continue;
                    best = Math.max(best, 1 - d / c.range);
                }
                return best;
            };
            for (let tries = 0, n = 0; n < nRain && tries < nRain * 3; tries++) {
                const [x, y, z, r] = inView(1.5, 46, 1.6);
                if (y < surface(x, z) + 0.05) continue;
                const w = 0.006 + 0.0011 * r, L = cur.len * 1.9 + r * 0.012 + Math.random() * 0.3, lit = lightOf(x, y, z);
                addStreak(lit > 0.45 ? litNear : lit > 0 ? litFar : plain, x, y, z, w, L); n++;
            }
            for (const c of cones) {                                        // plenty of drops falling through the beam itself
                const k = Math.min(1, cur.rainN / 300), extra = Math.round(180 * k);
                const ax = Math.abs(c.dir.y) < 0.9 ? _tmpUp.set(0, 1, 0) : _tmpUp.set(1, 0, 0);
                const p1 = new THREE.Vector3().crossVectors(c.dir, ax).normalize(), p2 = new THREE.Vector3().crossVectors(c.dir, p1);
                for (let i = 0; i < extra; i++) {
                    const d = 0.8 + Math.pow(Math.random(), 0.8) * (c.range - 0.8), cosT = 1 - Math.random() * (1 - c.cos) * 0.85, sinT = Math.sqrt(1 - cosT * cosT), ph = Math.random() * 6.283;
                    const x = c.pos.x + (c.dir.x * cosT + (p1.x * Math.cos(ph) + p2.x * Math.sin(ph)) * sinT) * d, y = c.pos.y + (c.dir.y * cosT + (p1.y * Math.cos(ph) + p2.y * Math.sin(ph)) * sinT) * d, z = c.pos.z + (c.dir.z * cosT + (p1.z * Math.cos(ph) + p2.z * Math.sin(ph)) * sinT) * d;
                    if (y < surface(x, z) + 0.05) continue;
                    const dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z), w = 0.006 + 0.0011 * dist;
                    addStreak(1 - d / c.range > 0.45 ? litNear : litFar, x, y, z, w, cur.len * 1.9 + dist * 0.012 + Math.random() * 0.3);
                }
            }
            const build = (buf, mat) => {
                if (!buf.n) return;
                const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(buf.pos.subarray(0, buf.n * 12), 3)); g.setIndex(new THREE.BufferAttribute(buf.idx.subarray(0, buf.n * 6), 1)); g.computeVertexNormals();
                add(new THREE.Mesh(g, mat));
            };
            build(plain, new THREE.MeshStandardMaterial({ color: 0xe6f1ff, emissive: 0xb4d4f4, emissiveIntensity: 0.05 + 0.2 * (1 - night), transparent: true, opacity: 0.3, side: THREE.DoubleSide, roughness: 0.04, metalness: 0 }));
            const litMat = (ei, op) => new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xffe2a8, emissiveIntensity: ei, transparent: true, opacity: op, side: THREE.DoubleSide, roughness: 0.2, metalness: 0 });
            build(litNear, litMat(1.6, 0.26)); build(litFar, litMat(0.7, 0.15));          // drops in the beam glow warm, the closer to the lens the brighter
        }

        // 4. snow: little asterisks (three crossed slivers), near ones go soft in the camera's depth of field
        const nSnow = Math.min(600, Math.round(cur.snowN * 1.4));
        if (nSnow > 8) {
            const pos = new Float32Array(nSnow * 3 * 12), idx = new Uint32Array(nSnow * 3 * 6);
            let n = 0;
            for (let tries = 0; n < nSnow && tries < nSnow * 3; tries++) {
                const [x, y, z, r] = inView(1.2, 40, 1.5);
                if (y < surface(x, z) + 0.05) continue;
                const s = 0.035 + 0.0022 * r, w = s * 0.22, rot = Math.random() * 3.14;
                const rx = Math.cos(yaw), rz = -Math.sin(yaw);                                    // a camera-facing frame: right = horizontal sideways, up = world up
                for (let a = 0; a < 3; a++) {
                    const an = rot + a * Math.PI / 3, ex = Math.cos(an) * s, ey = Math.sin(an) * s, px = -Math.sin(an) * w, py = Math.cos(an) * w, o = (n * 3 + a) * 12, v = (n * 3 + a) * 4;
                    const P = (u, vv) => [x + rx * u, y + vv, z + rz * u];
                    pos.set([...P(ex - px, ey - py), ...P(ex + px, ey + py), ...P(-ex + px, -ey + py), ...P(-ex - px, -ey - py)], o);
                    idx.set([v, v + 1, v + 2, v, v + 2, v + 3], (n * 3 + a) * 6);
                }
                n++;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 36), 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 18), 1)); g.computeVertexNormals();
            add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfffaf0, emissiveIntensity: 0.55 * (1 - 0.7 * night), side: THREE.DoubleSide, roughness: 0.9 })));
        }

        // 5. lightning: a white-hot thin core with a pale blue glow, forking like the real thing, and a hard cold light that throws sharp shadows
        const strike = liveBolt && Date.now() - liveBolt.t < 600;             // a photo only gets lightning if a bolt has just struck in the live view, in the same spot
        if (stormy && (strike || dbg.includes('forcebolt')) && !dbg.includes('nobolt')) {
            const bx = strike ? liveBolt.bx : cam.x + Math.sin(yaw) * 250, bz = strike ? liveBolt.bz : cam.z + Math.cos(yaw) * 250, dist = Math.hypot(bx - cam.x, bz - cam.z);
            const lines = realBoltLines(THREE, Math.random() * 1000, bx, bz, 175, -6);
            const core = makeStrokes(THREE, 260, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef4ff, emissiveIntensity: 45, side: THREE.DoubleSide }));
            const glow = makeStrokes(THREE, 260, new THREE.MeshStandardMaterial({ color: 0xaac4ff, emissive: 0x8fb0ff, emissiveIntensity: 3, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
            core.begin(); glow.begin();
            core.add(lines.main, dist * 0.0021); glow.add(lines.main, dist * 0.0075);
            for (const f of lines.forks) { core.add(f, dist * 0.0011); glow.add(f, dist * 0.004); }
            core.end(); glow.end(); core.geo.computeVertexNormals(); glow.geo.computeVertexNormals();
            add(core.mesh); add(glow.mesh);
            const light = new THREE.DirectionalLight(0xd2e0ff, 3.2);
            light.position.set(bx, 175, bz); light.target.position.set(cam.x, cam.y - 2, cam.z); light.target.updateMatrixWorld();
            add(light);
        }

        // 6. night: moonlight (no moon in the sky) and sketched stars matching the live sky (as many as the cloud allows)
        if (night > 0.3) {
            const m = new THREE.Vector3(0.35, 0.5, -0.79).normalize();
            const open = 1 - Math.min(1, cur.cloud * 1.4);
            const ml = new THREE.DirectionalLight(0xaebcff, 0.6 * open + 0.2);
            ml.position.set(cam.x + m.x * 500, cam.y + m.y * 500, cam.z + m.z * 500); ml.target.position.copy(cam); ml.target.updateMatrixWorld();
            add(ml);
            const seen = stars.items.filter(it => it.star || it.seed < open * night);      // the same stars, in the same places, as the live sky (clouds hide some)
            if (seen.length > 4 && !dbg.includes('nostars')) {
                const st = makeStrokes(THREE, seen.length * 16 + 8, new THREE.MeshStandardMaterial({ color: 0xfff3cf, emissive: 0xfff3cf, emissiveIntensity: 4, side: THREE.DoubleSide }));
                st.begin();
                const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), rt = new THREE.Vector3(), uu = new THREE.Vector3(), c = new THREE.Vector3();
                for (const it of seen) {
                    dir.set(it.dir[0], it.dir[1], it.dir[2]);
                    c.set(cam.x + dir.x * 1900, cam.y + dir.y * 1900, cam.z + dir.z * 1900);
                    rt.crossVectors(up, dir).normalize(); uu.crossVectors(dir, rt).normalize();
                    if (!it.star) {                                             // a dot: one small blob of marker
                        const L = 0.7, t = it.rot * 3.4;
                        st.add([c.clone().addScaledVector(rt, -Math.cos(t) * L).addScaledVector(uu, -Math.sin(t) * L), c.clone().addScaledVector(rt, Math.cos(t) * L).addScaledVector(uu, Math.sin(t) * L)], 3 + (it.size - 0.55) * 5);
                        continue;
                    }
                    const L = it.size * 7.6, rot = it.rot, pts = [], seq = [0, 2, 4, 1, 3, 0, 2];       // a star: one pentagram drawn in a single wobbly stroke, overshooting its corners
                    const corner = k => { const ang = rot + k * Math.PI * 2 / 5 + (Math.random() - 0.5) * 0.12, rad = L * (1 + (Math.random() - 0.5) * 0.2); return [Math.sin(ang) * rad, Math.cos(ang) * rad]; };
                    let prev = null;
                    for (let k = 0; k < seq.length; k++) {
                        const p = corner(seq[k]);
                        if (prev) { pts.push([prev[0] + (p[0] - prev[0]) * 0.5 - (p[1] - prev[1]) * 0.04, prev[1] + (p[1] - prev[1]) * 0.5 + (p[0] - prev[0]) * 0.04]); pts.push([p[0] + (p[0] - prev[0]) * 0.08, p[1] + (p[1] - prev[1]) * 0.08]); }
                        else pts.push(p);
                        prev = p;
                    }
                    pts.forEach((q, i) => pts[i] = c.clone().addScaledVector(rt, q[0]).addScaledVector(uu, q[1]));
                    st.add(pts, it.size * 1.6);
                }
                st.end(); st.geo.computeVertexNormals(); add(st.mesh);
            }
        }

        // 7. haze: the ray tracer's own fog volumes come out black here, so the haze is built from see-through sheets instead.
        // Flat sheets across your view at growing distances (each one hides a little of what is behind it), and a couple of
        // horizontal sheets of low mist lying below the walkways.
        const hazeMat = (alpha, k) => new THREE.MeshStandardMaterial({ color: new THREE.Color(haze[0] * 1.05, haze[1] * 1.05, haze[2] * 1.05), emissive: new THREE.Color(haze[0], haze[1], haze[2]), emissiveIntensity: k * (1 - 0.85 * night), transparent: true, opacity: alpha, side: THREE.DoubleSide, roughness: 1, depthWrite: false });
        const dens = cur.fog * 0.9 + cur.mist * 0.0018;
        if (dens > 0.0004 && !dbg.includes('nohaze')) {
            let prev = 0;
            // looking up, the fog thins out: the sky (and its clouds) shows through instead of being buried under every layer of haze
            const up = Math.min(1, Math.max(0, (_f.y - 0.12) / 0.5)), upK = up * up * (3 - 2 * up);
            for (const d of [22, 70, 200, 500]) {
                const alpha = Math.min(0.9, 1 - Math.exp(-dens * (d - prev) * 1.6)) * (1 - upK * (d < 100 ? 0.55 : 0.97));
                prev = d;
                const size = d * 3.6, sheet = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.9), hazeMat(alpha, 0.3));      // big enough that its edges are never in view, even looking up
                sheet.position.set(cam.x + _f.x * d, cam.y + _f.y * d * 0.4 + d * 0.05, cam.z + _f.z * d);
                sheet.lookAt(cam.x, cam.y, cam.z);          // square on to where you are looking (an upright sheet showed its top edge when you looked up)
                add(sheet);
            }
        }
        if (cur.mist > 0.05 && !dbg.includes('nohaze')) {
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
        for (const m of photo.hidden || []) m.visible = true;
        for (const t of photo.dispose || []) t.dispose();
        for (const [m, map, em] of photo.restore) { m.map = map; m.emissiveMap = em; m.needsUpdate = true; }
        for (const [o, orig, clone] of photo.mats) { o.material = orig; clone.dispose(); }
        photo = null;
    }

    /* ------------------------------------------------------------ each frame */
    const _c = new THREE.Color();
    let skyOverlay = null, photoLights = null;
    const _tmpUp = new THREE.Vector3();
    let hiddenForPhoto = false, wobble = 0, wobTick = -1, clock = 0, lastDim = -1, lastDark = -1, lastNight = -1, lastBand = null;
    let indoor = 0, indoorShown = -1;
    const haze = [0.5, 0.55, 0.62], NIGHT_HAZE = [0.012, 0.017, 0.05];
    function update(dt) {
        clock += dt;
        scanGrid(500);
        const want = kind || weatherAt(Date.now());
        if (want !== target) { target = want; }
        if (shown === null) shown = target; else if (shown !== target) { shown = target; announce(target); }
        const T = KINDS[target], k = 1 - Math.exp(-dt / (WEATHER.blendSeconds / 3));
        for (const key of ['cloud', 'fog', 'mist', 'dark', 'speed', 'len', 'wind']) cur[key] += (T[key] - cur[key]) * k;
        cur.rainN += (T.rain - cur.rainN) * k; cur.snowN += (T.snow - cur.snowN) * k;
        { const rv = Math.round(Math.min(1, cur.rainN / 520) * 20) / 20, wv = Math.round(Math.max(0, Math.min(1, (cur.wind - 0.8) / 2.8)) * 20) / 20;          // (the rain and wind loops follow the weather)
          if (rv !== sfxRain) { sfxRain = rv; sfx.loop('rain', rv > 0.05, rv); }
          if (wv !== sfxWind) { sfxWind = wv; sfx.loop('wind', wv > 0.05, wv); } }
        { const sh = surface(camera.position.x, camera.position.z) > camera.position.y + 0.8 ? 0.8 : 0;          // under a roof: the weather is heard through it, dull and quiet
          indoor += (sh - indoor) * Math.min(1, dt * 1.5); const mv = Math.round(indoor * 20) / 20; if (mv !== indoorShown) { indoorShown = mv; sfx.muffle('rain', mv); sfx.muffle('wind', mv); } }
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
                    boltAng = ang;
                    sfx.play('lightning'); sfx.play('thunder', { delay: 0.5 + dist / 343, muffle: indoor });
                    boltPos = { dist, lines: boltLines(THREE, win, camera.position.x + Math.cos(ang) * dist, camera.position.z + Math.sin(ang) * dist, 170, -6, 22) };
                    boltTick = -1;
                }
                const tick = Math.floor(into * 9);
                if (tick !== boltTick) { boltTick = tick; strokeBolt(boltOuter, boltCore, boltPos.lines, boltPos.dist, tick); }
                bolting = on; flash = on ? 1 : 0.25;
                if (on) liveBolt = { t: Date.now(), bx: camera.position.x + Math.cos(boltAng) * boltPos.dist, bz: camera.position.z + Math.sin(boltAng) * boltPos.dist };
            }
        }
        boltOuter.mesh.visible = boltCore.mesh.visible = bolting;
        flashAmt += (flash - flashAmt) * (1 - Math.exp(-dt * 30));

        // the fog does the overcast look; the far sky and mountains are tinted separately (they are too far to fog sensibly)
        const night = nightNow();
        if (lastBand === null) lastBand = night > 0.5; else if ((night > 0.5) !== lastBand) { lastBand = night > 0.5; announce(lastBand ? 'night' : 'dawn'); }
        for (let i = 0; i < 3; i++) haze[i] = cur.color[i] * (1 - 0.45 * cur.dark) * (1 - night) + NIGHT_HAZE[i] * night;     // the colour of distance: grey by day, deep blue at night
        const f = scene.fog;
        f.density = cur.fog;
        f.color.setRGB(haze[0], haze[1], haze[2]).lerp(_c.setRGB(1, 1, 0.95), flashAmt * 0.7);
        const dim = cur.cloud;
        tintFar(dim, haze, night, cur.dark);
        if (Math.abs(dim - lastDim) > 0.004 || Math.abs(cur.dark - lastDark) > 0.004 || Math.abs(night - lastNight) > 0.004) { lastDim = dim; lastDark = cur.dark; lastNight = night; onDim?.({ cloud: dim, dark: cur.dark, night }); }

        clouds.update(dim, haze, clock, flashAmt, night, cur.dark);
        stars.update(night * (1 - Math.min(1, dim * 1.4)), clock);
        mist.update(cur.mist, haze, clock, camera.position);
        rainBase.setHex(0x4aa8e6).multiplyScalar(1 - 0.55 * night); snowMat.color.setScalar(1 - 0.5 * night);
        for (let g = fwGlows.length - 1; g >= 0; g--) { const gl = fwGlows[g], age = clock - gl.t; if (age > 4) fwGlows.splice(g, 1); else gl.k = 22 * Math.exp(-age * 0.9) * Math.min(1, age / 0.05 + 0.2); }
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
                // a firework close by lights the drops in its own colours (brighter the nearer and fresher it is)
                let cr = rainBase.r, cg = rainBase.g, cb = rainBase.b;
                for (const gl of fwGlows) {
                    const dx2 = rw[j] - gl.x, dy2 = y - gl.y, dz2 = rw[j + 2] - gl.z, e = gl.k / (1 + (dx2 * dx2 + dy2 * dy2 + dz2 * dz2) / 25);
                    cr += gl.r * e; cg += gl.g * e; cb += gl.b * e;
                }
                if (sprinkles) { const sc = SPRINKLES[(i * 7 + (i >> 3)) % SPRINKLES.length]; cr = sc[0]; cg = sc[1]; cb = sc[2]; }          // the cake tie: every drop is a different bright colour
                const mxc = Math.max(cr, cg, cb); if (mxc > 1) { cr /= mxc; cg /= mxc; cb /= mxc; }
                for (let v = 0; v < 4; v++) rCol.setXYZ(i * 4 + v, cr, cg, cb);
            }
            rGeo.setDrawRange(0, nr * 6);
            rPos.needsUpdate = true; rCol.needsUpdate = true;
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
        set(k) { kind = KINDS[k] ? k : null; },
        setSky(w, n) { kind = KINDS[w] ? w : urlKind; forcedNight = typeof n === 'number' ? n : urlNight; },      // the operator's choice for everybody (null = back to the clock, or to what the page address says)                 // force a kind (null/'auto' goes back to the clock)
        get kind() { return target; },
        get forcedNight() { return forcedNight; },          // (null: the clock decides)
        get cloud() { return cur.cloud; },
        get fogK() { return Math.min(1, cur.fog / 0.004); },      // 0 clear .. 1 thick fog
        get haze() { return haze; },                               // the colour of distance (linear rgb)
        get drizzling() { return target === 'drizzle' && cur.rainN > 60; },          // a light drizzle (the only weather the fish game shows in)
        setSprinkles(on) { on = !!on; if (on !== sprinkles) { sprinkles = on; sfx.loop('sprinkle_rain', on, 1); } },
        get raining() { return cur.rainN > 60; },          // is it properly raining right now (drizzle, rain or storm)? the fish game only shows then
        get dark() { return cur.dark; },                 // 0 calm .. 1 full storm
        glow(p, colors) {                                // a firework went off: it lights the rain nearby
            const list = Array.isArray(colors) ? colors : [colors], a = new THREE.Color(list[0]), b = new THREE.Color(list[Math.floor(list.length / 2)] ?? list[0]);
            fwGlows.push({ x: p.x, y: p.y, z: p.z, r: a.r * 0.6 + b.r * 0.4, g: a.g * 0.6 + b.g * 0.4, b: a.b * 0.6 + b.b * 0.4, t: clock, k: 22 });
            if (fwGlows.length > 6) fwGlows.shift();
        },
        setPhotoLights(fn) { photoLights = fn; },        // flashlights: lets the photo build lit rain inside their beams
        setSkyOverlay(fn) { skyOverlay = fn; },          // lets the soft 3D clouds paint themselves into the sky picture used for photos
        setVisible(v) { if (v) { hiddenForPhoto = false; group.visible = true; photoEnd(); } else photoStart(); },      // false = a photo is starting (build its weather); true = back to the live view
        group,
    };
}
