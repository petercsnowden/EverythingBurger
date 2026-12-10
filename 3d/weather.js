/* Weather for the museum: drizzle, rain, storms and snow, drawn as hand-drawn marker strokes.
   Everyone sees the same weather: it follows the clock (a new spell every few minutes, picked from the time of day),
   so nothing has to be sent between players. Rain and snow stop at roofs, so it stays dry indoors.
   For testing, add ?weather=rain (or drizzle, storm, snow, clear) to the page address. */

export const WEATHER = {
    spellSeconds: 420,       // how long each spell of weather lasts
    // how likely each kind is (they're picked from the clock, the same for everyone)
    chances: [['clear', 0.45], ['drizzle', 0.18], ['rain', 0.14], ['storm', 0.08], ['snow', 0.15]],
    blendSeconds: 12,        // how slowly one kind of weather turns into the next
    grid: { minX: -62, maxX: -17, minZ: -78, maxZ: 9, size: 1.5 },    // where roofs are looked up (the museum's footprint)
    groundBelow: -8,         // where rain stops if there's no roof or floor to catch it (outside the museum)
};

const KINDS = {
    //            rain  speed len  wind  snow  cloud fog     fog colour
    clear:   { rain: 0,   speed: 0,  len: 0,   wind: 0,   snow: 0,   cloud: 0,    fog: 0,      color: [0.78, 0.82, 0.9] },
    drizzle: { rain: 190, speed: 8,  len: 0.4, wind: 0.6, snow: 0,   cloud: 0.35, fog: 0.0016, color: [0.62, 0.66, 0.72] },
    rain:    { rain: 520, speed: 13, len: 0.7, wind: 1.6, snow: 0,   cloud: 0.65, fog: 0.0034, color: [0.5, 0.55, 0.62] },
    storm:   { rain: 760, speed: 17, len: 0.95, wind: 3.6, snow: 0,  cloud: 1,    fog: 0.0055, color: [0.3, 0.34, 0.42] },
    snow:    { rain: 0,   speed: 0,  len: 0,   wind: 0.4, snow: 430, cloud: 0.45, fog: 0.0028, color: [0.82, 0.85, 0.92] },
};
const NOTES = {
    clear: 'The sky is clearing up', drizzle: 'A light drizzle is starting', rain: 'It has started to rain',
    storm: 'A storm is rolling in', snow: 'It has started to snow',
};

const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };    // 0..1

export function weatherAt(ms) {                          // what the weather is at a moment in time (the same for everyone)
    const r = hash(Math.floor(ms / 1000 / WEATHER.spellSeconds) * 1.37 + 5.1);
    let acc = 0;
    for (const [k, p] of WEATHER.chances) { acc += p; if (r < acc) return k; }
    return 'clear';
}

export function createWeather({ THREE, scene, camera, phys = null, onDim = null }) {
    const group = new THREE.Group();
    group.name = 'weather';
    scene.add(group);

    const forced = new URLSearchParams(location.search).get('weather');
    let kind = KINDS[forced] ? forced : null;           // null = follow the clock
    let target = kind || weatherAt(Date.now());
    const cur = { ...KINDS[target], rain: 0, snow: 0, cloud: 0, fog: 0, rainN: 0, snowN: 0, speed: KINDS[target].speed, len: KINDS[target].len, color: [...KINDS[target].color] };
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

    /* ------------------------------------------------------------ lightning: a jagged bolt far off in the sky, and a flash of the whole sky */
    const BOLT_SEGS = 40;
    const bGeo = new THREE.BufferGeometry();
    const bPos = new THREE.BufferAttribute(new Float32Array(BOLT_SEGS * 12), 3);
    bPos.setUsage(THREE.DynamicDrawUsage);
    bGeo.setAttribute('position', bPos);
    { const ix = new Uint16Array(BOLT_SEGS * 6); for (let i = 0; i < BOLT_SEGS; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); bGeo.setIndex(new THREE.BufferAttribute(ix, 1)); }
    const bolt = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ color: 0xfff1a8, side: THREE.DoubleSide, toneMapped: false, fog: false, depthWrite: false }));
    bolt.frustumCulled = false; bolt.renderOrder = 6; bolt.visible = false; bolt.raycast = () => {};
    group.add(bolt);
    let boltSeed = -1, flashAmt = 0;
    const _r = new THREE.Vector3();
    function drawBolt(seed) {
        const ang = hash(seed * 3.3) * Math.PI * 2, dist = 160 + hash(seed * 5.1) * 120;
        const cx = camera.position.x + Math.cos(ang) * dist, cz = camera.position.z + Math.sin(ang) * dist;
        _r.set(-Math.sin(ang), 0, Math.cos(ang));                           // sideways, as seen from where you stand
        const n = 18, y0 = 120, y1 = 10;
        for (let pass = 0; pass < 2; pass++) {                               // one main line, plus a thinner second line beside it
            const half = pass ? 0.8 : 1.4;
            let x = 0, px = 0, py = y0;
            for (let i = 1; i <= n; i++) {
                const nx = x + (hash(seed * 9.1 + i * 2.7 + pass * 40) - 0.5) * 16, ny = y0 + (y1 - y0) * (i / n);
                const o = (pass * n + (i - 1)) * 4, off0 = px + (pass ? 3 : 0), off1 = nx + (pass ? 3 : 0);
                bPos.setXYZ(o, cx + _r.x * (off0 - half), py, cz + _r.z * (off0 - half));
                bPos.setXYZ(o + 1, cx + _r.x * (off0 + half), py, cz + _r.z * (off0 + half));
                bPos.setXYZ(o + 2, cx + _r.x * (off1 + half), ny, cz + _r.z * (off1 + half));
                bPos.setXYZ(o + 3, cx + _r.x * (off1 - half), ny, cz + _r.z * (off1 - half));
                px = nx; py = ny; x = nx;
            }
        }
        bGeo.setDrawRange(0, n * 2 * 6);
        bPos.needsUpdate = true;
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
        for (const key of ['cloud', 'fog', 'speed', 'len', 'wind']) cur[key] += (T[key] - cur[key]) * k;
        cur.rainN += (T.rain - cur.rainN) * k; cur.snowN += (T.snow - cur.snowN) * k;
        for (let i = 0; i < 3; i++) cur.color[i] += (T.color[i] - cur.color[i]) * k;

        // lightning (storms only): at times taken from the clock, so everyone sees the same flash
        let flash = 0;
        if (target === 'storm' && cur.cloud > 0.6) {
            const now = Date.now() / 1000, win = Math.floor(now / 9), into = now - win * 9, at = 1 + hash(win * 1.7) * 7;
            if (hash(win * 2.9) > 0.25 && into > at && into < at + 0.45) {
                if (boltSeed !== win) { boltSeed = win; drawBolt(win); }
                const u = into - at;
                const on = u < 0.1 || (u > 0.17 && u < 0.32);                  // a quick double flash
                bolt.visible = on; flash = on ? 1 : 0.25;
            } else bolt.visible = false;
        } else bolt.visible = false;
        flashAmt += (flash - flashAmt) * (1 - Math.exp(-dt * 30));

        // the fog does the overcast sky: the dome is far away, so it fades to the fog colour
        const f = scene.fog;
        f.density = cur.fog;
        f.color.setRGB(cur.color[0], cur.color[1], cur.color[2]).lerp(_c.setRGB(1, 1, 0.95), flashAmt * 0.7);
        const dim = cur.cloud;
        if (onDim && Math.abs(dim - lastDim) > 0.01) { lastDim = dim; onDim(dim); }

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
        setVisible(v) { hiddenForPhoto = !v; group.visible = v; },
        group,
    };
}
