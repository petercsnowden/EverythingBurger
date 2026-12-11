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

    const CLUSTERS = 14;
    for (let c = 0; c < CLUSTERS; c++) {
        const ang = (c / CLUSTERS) * Math.PI * 2 + rnd() * 0.3, rad = 170 + rnd() * 230, h = floorY + 55 + rnd() * 75;
        const cx = Math.cos(ang) * rad, cz = Math.sin(ang) * rad;
        const size = 0.8 + rnd() * 0.8, wind = rnd() * Math.PI, n = 34 + Math.floor(rnd() * 14);
        for (let i = 0; i < n; i++) {
            const m = new THREE.Mesh(quad, mats[i % 4]);
            const along = (rnd() - 0.5) * 150 * size, across = (rnd() - 0.5) * 45 * size;        // banks are long and streaky, like cloud pulled by the wind
            const r = (28 + rnd() * 50) * size;
            m.userData = { s: r, ph: rnd() * 6.28, sp: 0.03 + rnd() * 0.05, rot: rnd() * 6.28, sq: 0.5 + rnd() * 0.35 };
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
    const PEAK = 2.5e5, LIFE = 3.2;
    let photoMode = false, clock = 0;
    function glow(p, colors) {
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
    function update(dt) {
        clock += dt;
        for (const m of puffs) {                                      // each puff turns to face you and slowly swells, twists and wanders: the banks keep changing shape
            const u = m.userData;
            m.quaternion.copy(camera.quaternion);
            m.rotateZ(u.rot + Math.sin(clock * u.sp + u.ph) * 0.5);
            const k = u.s * (1 + 0.12 * Math.sin(clock * u.sp * 1.7 + u.ph * 2));
            m.scale.set(k, k * u.sq, 1);
            m.position.set(u.base.x + Math.sin(clock * u.sp + u.ph) * 6, u.base.y + Math.cos(clock * u.sp * 0.8 + u.ph) * 2, u.base.z + Math.cos(clock * u.sp * 0.6 + u.ph) * 6);
        }
        for (const l of pool) {
            const u = l.userData; u.age += dt;
            const k = u.age < 0.08 ? u.age / 0.08 : Math.exp(-(u.age - 0.08) * 1.6);       // flares up fast, fades slowly
            l.intensity = u.age > LIFE ? 0 : u.peak * k;
        }
    }
    function setPhotoMode(on) {                                      // in a photo the glowing firework strokes are the light, so the borrowed lights step aside
        photoMode = on;
        if (on) for (const l of pool) { l.userData.age = 99; l.intensity = 0; }
    }
    return { group, update, glow, setPhotoMode };
}
