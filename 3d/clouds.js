/* Solid, lumpy clouds drifting around the museum, and the light that fireworks throw.
   The clouds are soft, misty banks of see-through puffs that keep slowly changing shape, lit like everything else, so a firework bursting near them lights them
   up in its own colours, both live and in a ray-traced photo (where the glowing firework strokes do the lighting).
   Live, each burst also borrows a few real point lights for a couple of seconds; these also colour the museum. */
export function createClouds({ THREE, scene, camera, floorY = 0, lights = 4 }) {
    const group = new THREE.Group();
    group.name = 'clouds';
    scene.add(group);

    let s = 7;                                                     // a fixed seed: the same sky for everybody
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

    // soft, misty puffs: flat cut-outs with feathery see-through edges, always turned to face you, piled up into drifting banks
    const mkTex = k => {
        const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
        const g = cv.getContext('2d'), r = N / 2;
        g.clearRect(0, 0, N, N);
        let q = 31 + k * 17; const rr = () => { q = (q * 16807) % 2147483647; return (q - 1) / 2147483646; };
        for (let i = 0; i < 14; i++) {                              // a handful of soft blobs make one wispy puff
            const x = r + (rr() - 0.5) * N * 0.45, y = r + (rr() - 0.5) * N * 0.3, rad = N * (0.16 + rr() * 0.2);
            const gr = g.createRadialGradient(x, y, 0, x, y, rad);
            gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr; g.fillRect(0, 0, N, N);
        }
        const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    const mats = [0, 1, 2, 3].map(k => new THREE.MeshStandardMaterial({
        map: mkTex(k), color: 0xe6eaf2, emissive: 0x1a2236, emissiveIntensity: 0.6, roughness: 1, metalness: 0,
        transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    const quad = new THREE.PlaneGeometry(1, 1);
    const puffs = [];

    const CLUSTERS = 14, STORM_CLUSTERS = 14;                       // the last few banks only gather when a storm rolls in
    const banks = [];
    for (let c = 0; c < CLUSTERS + STORM_CLUSTERS; c++) {
        const stormy = c >= CLUSTERS;
        const ang = stormy ? rnd() * Math.PI * 2 : (c / CLUSTERS) * Math.PI * 2 + rnd() * 0.3, rad = stormy ? 90 + rnd() * 300 : 170 + rnd() * 230, h = floorY + (stormy ? 40 + rnd() * 60 : 55 + rnd() * 75);
        const cx = Math.cos(ang) * rad, cz = Math.sin(ang) * rad;
        const size = (stormy ? 0.9 : 0.8) + rnd() * 0.8, wind = rnd() * Math.PI, n = 34 + Math.floor(rnd() * 14);
        banks.push({ cx, cz, sx: 0, sz: 0 });
        for (let i = 0; i < n; i++) {
            const m = new THREE.Mesh(quad, mats[i % 4]);
            const along = (rnd() - 0.5) * 150 * size, across = (rnd() - 0.5) * 45 * size;        // banks are long and streaky, like cloud pulled by the wind
            const r = (28 + rnd() * 50) * size;
            m.userData = { k: i % 4, s: r, ph: rnd() * 6.28, sp: 0.03 + rnd() * 0.05, rot: rnd() * 6.28, sq: 0.5 + rnd() * 0.35, bank: c, storm: stormy };
            m.position.set(cx + Math.cos(wind) * along - Math.sin(wind) * across, h + (rnd() - 0.4) * 16 * size, cz + Math.sin(wind) * along + Math.cos(wind) * across);
            m.userData.base = m.position.clone();
            m.raycast = () => {};                                    // arrows and balls pass through
            m.renderOrder = 5;
            group.add(m); puffs.push(m);
        }
    }

    // a small pool of lights that fireworks borrow
    const pool = [];
    for (let i = 0; i < lights; i++) {
        const l = new THREE.PointLight(0xffffff, 0, 0, 2);
        l.userData = { age: 99, peak: 0 };
        scene.add(l); pool.push(l);
    }
    const PEAK = 4e5, LIFE = 3.2;
    let photoMode = false, clock = 0;
    const tint = new THREE.Color(1, 1.02, 1.08);
    const glows = [];                                                // every recent burst (kept for the painted sky in photos)
    function glow(p, colors) {
        glows.push({ p: new THREE.Vector3(p.x, p.y, p.z), c: new THREE.Color(colors[0]), c2: new THREE.Color(colors[Math.floor(colors.length / 2)] ?? colors[0]), t: clock });
        if (glows.length > 8) glows.shift();
        if (photoMode) return;
        const list = (Array.isArray(colors) ? colors : [colors]);
        const picks = [list[0], list[Math.floor(list.length / 2)]];
        for (const col of picks) {
            let slot = pool[0];
            for (const l of pool) if (l.userData.age > slot.userData.age) slot = l;      // the one that has been burning longest
            slot.position.set(p.x, p.y, p.z); slot.color.set(col);
            slot.userData.age = 0; slot.userData.peak = PEAK / picks.length;
        }
    }
    let cover = 0, stormK = 0, travel = 0;
    const DIR = { x: 0.8, z: 0.6 }, HALF = 520;                       // the wind blows them this way across the sky
    function update(dt, cloud = 0, storm = 0, fogK = 0, haze = null) {
        // the stormier it is, the faster the wind drives them, and the more banks gather
        const sTarget = Math.max(0, Math.min(1, (storm - 0.3) / 0.6));
        stormK += (sTarget - stormK) * Math.min(1, dt * 0.5);
        travel += (1.5 + 3 * cloud + 20 * storm) * dt;
        for (const bk of banks) {                                      // a bank that drifts off the far edge comes back round the other side
            const wx = ((bk.cx + DIR.x * travel + HALF) % (2 * HALF) + 2 * HALF) % (2 * HALF) - HALF, wz = ((bk.cz + DIR.z * travel + HALF) % (2 * HALF) + 2 * HALF) % (2 * HALF) - HALF;
            bk.sx = wx - bk.cx; bk.sz = wz - bk.cz;
        }
        // the weather decides how much cloud there is: none in clear weather, thicker and greyer as it gets overcast
        cover += (cloud - cover) * Math.min(1, dt * 0.8);
        const vis = Math.max(0, Math.min(1, (cover - 0.03) / 0.5));
        group.visible = vis > 0.005 && !photoMode;
        if (group.visible) for (const m of mats) {
            m.opacity = 0.62 * vis * (1 - 0.3 * fogK); m.color.setScalar(0.92 - 0.4 * cover * cover).multiply(tint);
            if (fogK > 0.01 && haze) {                                       // in fog the cloud banks go the colour of the fog, so they melt into it instead of showing up as dark grey slabs
                m.color.multiplyScalar(1 - 0.85 * fogK);
                m.emissive.setRGB(haze[0], haze[1], haze[2]).multiplyScalar(fogK * 1.05 / 0.6);
            } else m.emissive.setHex(0x1a2236);
        }
        clock += dt;
        for (const m of puffs) {                                      // each puff turns to face you and slowly swells, twists and wanders: the banks keep changing shape
            const u = m.userData;
            m.quaternion.copy(camera.quaternion);
            m.rotateZ(u.rot + Math.sin(clock * u.sp + u.ph) * 0.5);
            const sk = u.storm ? stormK * stormK * (3 - 2 * stormK) : 1;            // storm banks swell up out of nothing
            m.visible = sk > 0.02;
            const bk = banks[u.bank];
            const k = u.s * sk * (1 + 0.12 * Math.sin(clock * u.sp * 1.7 + u.ph * 2));
            m.scale.set(k, k * u.sq, 1);
            m.position.set(u.base.x + bk.sx + Math.sin(clock * u.sp + u.ph) * 6, u.base.y + Math.cos(clock * u.sp * 0.8 + u.ph) * 2, u.base.z + bk.sz + Math.cos(clock * u.sp * 0.6 + u.ph) * 6);
        }
        for (const l of pool) {
            const u = l.userData; u.age += dt;
            const k = u.age < 0.08 ? u.age / 0.08 : Math.exp(-(u.age - 0.08) * 1.6);       // flares up fast, fades slowly
            l.intensity = u.age > LIFE ? 0 : u.peak * k;
        }
    }
    function setPhotoMode(on) {                                      // in a photo the glowing firework strokes are the light, so the borrowed lights step aside
        photoMode = on;
        group.visible = false;                                       // the ray tracer can't do mist: photos keep the painted sky and its clouds instead
        if (on) for (const l of pool) { l.userData.age = 99; l.intensity = 0; }
    }
    /* The ray tracer can't do soft mist (it turned into a cube and crashed), so in a photo the clouds are painted onto the sky picture
       instead: each puff becomes a soft blob where it sits in the sky, tinted by any firework that recently burst near it. */
    function paintSky(cv, { cloud = 0, night = 0, cam }) {
        const vis = Math.max(0, Math.min(1, (cloud - 0.03) / 0.5));
        if (vis < 0.01) return;
        const W = cv.width, H = cv.height, g = cv.getContext('2d');
        const d = new THREE.Vector3(), tint = new THREE.Color();
        const dayC = 0.98 - 0.35 * cloud * cloud, nightC = 0.07;
        const base = dayC * (1 - night) + nightC * night;
        const tc = document.createElement('canvas'); tc.width = tc.height = 128;
        const tg = tc.getContext('2d');
        const stamp = (tile, r, gg, b) => {                           // one puff cut-out, filled with a flat colour
            tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, 128, 128); tg.drawImage(tile, 0, 0);
            tg.globalCompositeOperation = 'source-in'; tg.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)})`; tg.fillRect(0, 0, 128, 128);
        };
        const put = (x, y, rx, ry, rot, alpha, op = 'source-over') => {
            g.save(); g.globalCompositeOperation = op; g.globalAlpha = Math.min(1, alpha);
            g.translate(x, y); g.rotate(rot); g.scale(rx, ry); g.drawImage(tc, -1, -1, 2, 2); g.restore();
        };
        for (const m of puffs) {
            const u = m.userData, tile = mats[u.k].map.image;
            if (!m.visible) continue;
            d.copy(m.position).sub(cam); const dist = d.length(); if (dist < 1) continue; d.divideScalar(dist);
            if (d.y < 0.02) continue;
            // how much firework light this puff has caught (strong: the burst is a real light right next to the cloud)
            tint.setRGB(0, 0, 0); let lit = 0;
            for (const gl of glows) {
                const age = clock - gl.t; if (age > 6) continue;
                const dd = m.position.distanceToSquared(gl.p) + 400, e = Math.min(3, 2.5e5 * Math.exp(-age * 0.8) / dd * 0.3);
                tint.r += (gl.c.r * 0.6 + gl.c2.r * 0.4) * e; tint.g += (gl.c.g * 0.6 + gl.c2.g * 0.4) * e; tint.b += (gl.c.b * 0.6 + gl.c2.b * 0.4) * e; lit += e;
            }
            const th = Math.acos(Math.max(-1, Math.min(1, d.y))), ph = (Math.atan2(d.z, -d.x) + Math.PI * 2) % (Math.PI * 2);
            const cx = ph / (Math.PI * 2) * W, cy = th / Math.PI * H;
            const rx = 0.5 * (m.scale.x / dist) * (W / (Math.PI * 2)) / Math.max(0.2, Math.sin(th)), ry = 0.5 * (m.scale.y / dist) * (H / Math.PI);
            const rot = u.rot * 0.15;                                  // (a gentle tilt only: the sky picture bends things near the top)
            // keep the firework's colour when it is bright: scale so the strongest channel tops out at 1
            let cr = base + tint.r, cg = base * 1.02 + tint.g, cb = base * 1.06 + tint.b; const mx = Math.max(cr, cg, cb); if (mx > 1) { cr /= mx; cg /= mx; cb /= mx; }
            for (const ox of [0, -W, W]) {
                const x = cx + ox; if (x + rx < 0 || x - rx > W) continue;
                stamp(tile, cr * 0.42, cg * 0.45, cb * 0.55); put(x, cy + ry * 0.22, rx, ry, rot, 0.9 * vis);          // the darker belly underneath gives the cloud some body
                stamp(tile, cr, cg, cb); put(x, cy, rx, ry, rot, 0.95 * vis);                                           // the lit body
                if (lit > 0.05) { stamp(tile, tint.r / Math.max(lit, 1), tint.g / Math.max(lit, 1), tint.b / Math.max(lit, 1)); put(x, cy - ry * 0.08, rx * 0.9, ry * 0.9, rot, Math.min(1, lit * 0.5) * vis, 'lighter'); }      // and the bright glow on top
            }
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
    }
    return { group, update, glow, setPhotoMode, paintSky };
}
