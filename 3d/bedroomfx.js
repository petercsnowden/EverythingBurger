/* Little things that live in the bedroom: dust bunnies that peek out from under the bed when the room is quiet, and stripes of evening sun
   through the blinds. All drawn here and run in each visitor's own browser. */
import { sfx } from './sounds.js';

/* ---- the picture of a dust bunny: a grey tuft, a bit of marker outline, two ears and two dot eyes ---- */
export function bunnyTexture(THREE, seed = 1) {
    const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
    let r = seed; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
    c.translate(S / 2, S / 2 + 6); c.lineCap = 'round';
    const fuzz = (cx, cy, rx, ry, n, len, col) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, k = 0.8 + rnd() * 0.3, x = cx + Math.cos(a) * rx * k, y = cy + Math.sin(a) * ry * k, l = len * (0.5 + rnd()); c.strokeStyle = col; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a + (rnd() - 0.5)) * l, y + Math.sin(a + (rnd() - 0.5)) * l); c.stroke(); } };
    for (const sx of [-1, 1]) { c.fillStyle = '#d8d2c6'; c.strokeStyle = '#000'; c.lineWidth = 4; c.beginPath(); c.ellipse(sx * 17, -44, 8, 22, sx * 0.25, 0, 7); c.fill(); c.stroke(); }
    c.fillStyle = '#d8d2c6'; c.beginPath(); c.arc(0, 0, 42, 0, 7); c.fill();
    fuzz(0, 0, 42, 40, 70, 12, '#000'); fuzz(0, 0, 36, 34, 60, 9, '#8f897d');
    c.fillStyle = '#d8d2c6'; c.beginPath(); c.arc(0, 0, 36, 0, 7); c.fill();
    c.fillStyle = '#000'; for (const sx of [-1, 1]) { c.beginPath(); c.arc(sx * 13, -4, 4.2, 0, 7); c.fill(); }
    c.strokeStyle = '#000'; c.lineWidth = 3; c.beginPath(); c.arc(0, 6, 5, 0.2, Math.PI - 0.2); c.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

export function createBedroomFx({ THREE, scene, root, camera, player, phys, bedBox, blindBox, blindsDown, blindK, getNight, crowd, others = () => [], floorY = 0, toast = () => {} }) {
    const hasBed = !bedBox.isEmpty();
    const bedC = hasBed ? bedBox.getCenter(new THREE.Vector3()) : new THREE.Vector3(4.2, 0, -0.75);
    const ray = { x: 0, y: 0, z: 0 }, dv = { x: 0, y: 0, z: 0 };
    const wallAhead = (x, z, dx, dz, d) => { if (!phys?.castSurface) return false; ray.x = x; ray.y = floorY + 0.1; ray.z = z; dv.x = dx; dv.y = 0; dv.z = dz; const h = phys.castSurface(ray, dv, d); return !!(h && h.normal && Math.abs(h.normal.y) < 0.6); };
    const freeDist = (x, z, dx, dz) => { if (!phys?.castSurface) return 2; let m = 4; for (const h of [0.1, 0.45]) { ray.x = x; ray.y = floorY + h; ray.z = z; dv.x = dx; dv.y = 0; dv.z = dz; const s = phys.castSurface(ray, dv, 4); if (s && s.dist < m) m = s.dist; } return m; };

    /* ================================================================ dust bunnies */
    const texes = [bunnyTexture(THREE, 3), bunnyTexture(THREE, 11), bunnyTexture(THREE, 29)];
    const group = new THREE.Group(); group.name = 'dust_bunnies'; scene.add(group);
    const bunnies = []; let spawnIn = 2, lastP = { x: player.pos.x, z: player.pos.z }, pSpeed = 0;
    const MAXB = 3;
    function spawn() {
        const hf = (x, z) => hasBed ? (x ? (bedBox.max.x - bedBox.min.x) : (bedBox.max.z - bedBox.min.z)) / 2 + 0.12 : 0.9;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, z]) => ({ x, z, d: freeDist(bedC.x + x * hf(x, z), bedC.z + z * hf(x, z), x, z) })).sort((a, b) => b.d - a.d);
        const dd = dirs[Math.floor(Math.random() * Math.min(2, dirs.length))];
        const half = hasBed ? (Math.abs(dd.x) ? (bedBox.max.x - bedBox.min.x) / 2 : (bedBox.max.z - bedBox.min.z) / 2) : 0.8;
        const span = hasBed ? 0.6 * (Math.abs(dd.x) ? (bedBox.max.z - bedBox.min.z) : (bedBox.max.x - bedBox.min.x)) : 0;
        let along = 0, ok = !hasBed;
        for (let i = 0; i < 8 && !ok; i++) {                                   // somewhere along that side of the bed where the floor beside it is clear (not behind the desk or a chair)
            along = (Math.random() - 0.5) * span;
            const ex = bedC.x + dd.x * (half + 0.12) - dd.z * along, ez = bedC.z + dd.z * (half + 0.12) + dd.x * along;
            ok = freeDist(ex, ez, dd.x, dd.z) > 0.3;
        }
        if (!ok) return;
        if (bunnies.some(o => o.hx === dd.x && o.hz === dd.z && Math.abs(o.along - along) < 0.35)) return;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texes[Math.floor(Math.random() * texes.length)], transparent: true, depthWrite: false }));
        sp.raycast = () => {}; sp.scale.setScalar(0.001); group.add(sp);
        bunnies.push({ sp, hx: dd.x, hz: dd.z, half, along, size: 0.17 + Math.random() * 0.06, t: 0, hold: 2.5 + Math.random() * 4.5, retreat: false, rot: 0, hop: 0, x: bedC.x, z: bedC.z });
        sfx.play('dust_pop', { at: { x: bedC.x + dd.x * half, y: 0.2, z: bedC.z + dd.z * half } });
    }
    function remove(b) { group.remove(b.sp); b.sp.material.dispose(); bunnies.splice(bunnies.indexOf(b), 1); }
    /* A dust bunny only peeks: it slides out from under the bed's edge, wobbles and looks about, and slides back. It never wanders off. */
    function stepBunny(b, dt, active, px, pz) {
        const near = Math.hypot(px - b.x, pz - b.z);
        const OUT = 0.9, IN = 0.55;
        if (!b.retreat && (!active || near < 0.8 || (pSpeed > 2.6 && near < 2.2))) {              // spooked (or too many people): back under, quickly
            b.retreat = true; b.t = Math.max(b.t, OUT + b.hold);
            if (active) sfx.play('dust_squeak', { at: { x: b.x, y: 0.2, z: b.z }, volume: 0.6 + b.size });
        }
        b.t += dt * (b.retreat && b.t < OUT + b.hold + IN ? 1.6 : 1);
        const out = Math.min(1, b.t / OUT), back = Math.max(0, (b.t - OUT - b.hold) / IN);
        const k = back > 0 ? 1 - back : 1 - Math.pow(1 - out, 3);
        const dist = b.half - b.size * 0.55 + k * b.size * 0.85;
        const lx = -b.hz, lz = b.hx;                                                               // (sideways along the bed's edge)
        b.x = bedC.x + b.hx * dist + lx * b.along; b.z = bedC.z + b.hz * dist + lz * b.along;
        b.hop = Math.sin(b.t * 5) * 0.012 * k; b.rot = Math.sin(b.t * 3.1) * 0.1 * k;
        const grow = Math.min(1, k * 4);
        b.sp.scale.setScalar(Math.max(0.001, b.size * grow));
        if (back >= 1) { remove(b); return false; }
    }
    function update(dt) {
        const px = player.pos.x, pz = player.pos.z, mv = Math.hypot(px - lastP.x, pz - lastP.z) / Math.max(dt, 1e-3);
        pSpeed += (Math.min(mv, 12) - pSpeed) * Math.min(1, dt * 6); lastP = { x: px, z: pz };
        const active = crowd() <= 2;
        spawnIn -= dt;
        if (active && spawnIn <= 0) { spawnIn = 4 + Math.random() * 6; if (bunnies.length < MAXB) spawn(); }
        const everyone = [{ x: px, z: pz }, ...others()];
        for (const b of [...bunnies]) {
            let nx = px, nz = pz, nd = 1e9; for (const o of everyone) { const d = Math.hypot(o.x - b.x, o.z - b.z); if (d < nd) { nd = d; nx = o.x; nz = o.z; } }
            if (stepBunny(b, dt, active, nx, nz) === false) continue;
            b.sp.position.set(b.x, floorY + b.size * 0.5 + b.hop, b.z); b.sp.material.rotation = b.rot;
        }
    }

    /* ================================================================ evening sun through the blinds */
    let stripes = null, stripeMat = null, photoOn = false;
    {
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const c = cv.getContext('2d');
        const g = c.createLinearGradient(0, 0, 512, 0); g.addColorStop(0, 'rgba(255,150,70,1)'); g.addColorStop(1, 'rgba(255,170,90,0)');
        c.fillStyle = g; for (let x = 0; x < 512; x += 42) { c.fillRect(x, 0, 20, 128); }
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        stripeMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        if (blindBox && !blindBox.isEmpty()) {
            const x0 = blindBox.max.x + 0.05, len = 2.4, z0 = blindBox.min.z - 0.1, z1 = blindBox.max.z + 0.1;
            stripes = new THREE.Mesh(new THREE.PlaneGeometry(len, z1 - z0), stripeMat);
            stripes.rotation.x = -Math.PI / 2; stripes.position.set(x0 + len / 2, floorY + 0.012, (z0 + z1) / 2); stripes.renderOrder = 3; stripes.raycast = () => {}; scene.add(stripes);
        }
    }
    const sunset = n => Math.max(0, 1 - n);                                                 // (the bedroom's window is always at sunset: the stripes fade away only as the museum clock goes into the deep of night)
    function stripesUpdate() {
        if (!stripes) return;
        if (photoOn) { stripes.visible = false; return; }
        const s = sunset(getNight()) * (blindsDown() ? Math.min(1, (blindK() - 0.5) * 2) : 0);
        stripeMat.opacity = Math.max(0, s) * 0.85; stripes.visible = stripeMat.opacity > 0.01;
    }

    return { debugHold(s) { for (const b of bunnies) b.hold = s; }, setPhotoMode(on) { photoOn = !!on; group.visible = !on; if (on && stripes) stripes.visible = false; }, update(dt) { update(dt); stripesUpdate(); }, get bunnies() { return bunnies.length; }, get bunnyList() { return bunnies.map(b => ({ x: b.x, z: b.z, size: b.size, t: b.t })); }, get info() { return { stripes: stripeMat.opacity, night: getNight(), down: blindsDown(), blind: blindBox && !blindBox.isEmpty() ? [blindBox.min.toArray(), blindBox.max.toArray()] : null, bed: bedBox.isEmpty() ? null : [bedBox.min.toArray(), bedBox.max.toArray()] }; } };
}
