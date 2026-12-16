/* Little things that live in the bedroom: dust bunnies that peek out from under the bed when the room is quiet. All drawn here and run in each visitor's own browser. */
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
    const BUNNIES_ON = false;                  // dust bunnies are switched off for now: set this to true to bring them back
    const MAXB = 3;
    /* A box exactly the size of the bed (and as tall as the space under it) that draws nothing but still hides whatever is behind it. A dust bunny sits
       under the bed and slides out past a corner, so the bed really is in front of it and only the part beyond the corner shows. */
    if (hasBed && BUNNIES_ON) {
        const occ = new THREE.Mesh(new THREE.BoxGeometry(bedBox.max.x - bedBox.min.x, 0.34, bedBox.max.z - bedBox.min.z), new THREE.MeshBasicMaterial({ colorWrite: false }));
        occ.position.set(bedC.x, floorY + 0.17, bedC.z); occ.renderOrder = 50; occ.raycast = () => {}; occ.name = 'bed_occluder'; group.add(occ);
    }
    function spawn() {
        if (!hasBed) return;
        /* it peeks round the corner of the bed on the side that faces the player, and only when the player is a little way off */
        const hx = (bedBox.max.x - bedBox.min.x) / 2, hz = (bedBox.max.z - bedBox.min.z) / 2;
        const rx = player.pos.x - bedC.x, rz = player.pos.z - bedC.z;
        if (Math.hypot(rx, rz) > 7) return;
        const dd = Math.abs(rx) / hx >= Math.abs(rz) / hz ? { x: Math.sign(rx) || 1, z: 0 } : { x: 0, z: Math.sign(rz) || 1 };
        const half = dd.x ? hx : hz, ext = dd.x ? hz : hx;
        const tv = { x: -dd.z, z: dd.x };                                                  // along the side of the bed
        const open = s => freeDist(bedC.x + dd.x * (half - 0.03) + tv.x * s * (ext + 0.12), bedC.z + dd.z * (half - 0.03) + tv.z * s * (ext + 0.12), tv.x * s, tv.z * s);
        const o1 = open(1), o2 = open(-1);
        const s = o1 >= o2 ? 1 : -1;
        if (Math.max(o1, o2) < 0.3) return;                                                // (walls on both ends: nowhere to peek from)
        if (bunnies.some(o => o.hx === dd.x && o.hz === dd.z && o.s === s)) return;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texes[Math.floor(Math.random() * texes.length)], transparent: true, depthWrite: false }));
        sp.raycast = () => {}; sp.scale.setScalar(0.001); group.add(sp);
        bunnies.push({ sp, hx: dd.x, hz: dd.z, tx: tv.x * s, tz: tv.z * s, s, half, ext, size: 0.17 + Math.random() * 0.05, t: 0, hold: 2.5 + Math.random() * 4.5, retreat: false, rot: 0, hop: 0, x: bedC.x, z: bedC.z });
        sfx.play('dust_pop', { at: { x: bedC.x + dd.x * half, y: 0.2, z: bedC.z + dd.z * half } });
    }
    function remove(b) { group.remove(b.sp); b.sp.material.dispose(); bunnies.splice(bunnies.indexOf(b), 1); }
    /* A dust bunny only peeks: it slides out from under the bed's edge, wobbles and looks about, and slides back. It never wanders off. */
    function stepBunny(b, dt, active, px, pz) {
        const near = Math.hypot(px - b.x, pz - b.z);
        const OUT = 0.9, IN = 0.55;
        if (!b.retreat && !b.immune && (!active || near < 0.8 || (pSpeed > 2.6 && near < 2.2))) {              // spooked (or too many people): back under, quickly
            b.retreat = true; b.t = Math.max(b.t, OUT + b.hold);
            if (active) sfx.play('dust_squeak', { at: { x: b.x, y: 0.2, z: b.z }, volume: 0.6 + b.size });
        }
        b.t += dt * (b.retreat && b.t < OUT + b.hold + IN ? 1.6 : 1);
        const out = Math.min(1, b.t / OUT), back = Math.max(0, (b.t - OUT - b.hold) / IN);
        const k = back > 0 ? 1 - back : 1 - Math.pow(1 - out, 3);
        const off = -0.62 * b.size + k * 0.57 * b.size;                                   // (from fully behind the bed to about a third showing past its corner)
        b.x = bedC.x + b.hx * (b.half - 0.03) + b.tx * (b.ext + off); b.z = bedC.z + b.hz * (b.half - 0.03) + b.tz * (b.ext + off);
        b.hop = Math.sin(b.t * 5) * 0.012 * k; b.rot = Math.sin(b.t * 3.1) * 0.1 * k;
        const grow = 1;
        b.sp.scale.setScalar(Math.max(0.001, b.size * grow));
        if (back >= 1) { remove(b); return false; }
    }
    function update(dt) {
        const px = player.pos.x, pz = player.pos.z, mv = Math.hypot(px - lastP.x, pz - lastP.z) / Math.max(dt, 1e-3);
        pSpeed += (Math.min(mv, 12) - pSpeed) * Math.min(1, dt * 6); lastP = { x: px, z: pz };
        const active = BUNNIES_ON && crowd() <= 2;
        spawnIn -= dt;
        if (active && spawnIn <= 0) { spawnIn = 4 + Math.random() * 6; if (bunnies.length < MAXB) spawn(); }
        const everyone = [{ x: px, z: pz }, ...others()];
        for (const b of [...bunnies]) {
            let nx = px, nz = pz, nd = 1e9; for (const o of everyone) { const d = Math.hypot(o.x - b.x, o.z - b.z); if (d < nd) { nd = d; nx = o.x; nz = o.z; } }
            if (stepBunny(b, dt, active, nx, nz) === false) continue;
            b.sp.position.set(b.x, floorY + b.size * 0.5 + b.hop, b.z); b.sp.material.rotation = b.rot;
        }
    }

    return { debugHold(s) { for (const b of bunnies) { b.hold = s; b.immune = s > 0; } }, setPhotoMode(on) { group.visible = !on; }, update(dt) { update(dt); }, get bunnies() { return bunnies.length; }, get bunnyList() { return bunnies.map(b => ({ x: b.x, z: b.z, size: b.size, t: b.t })); }, get info() { return { bed: bedBox.isEmpty() ? null : [bedBox.min.toArray(), bedBox.max.toArray()] }; } };
}
