/* The photo wall: photos people send from their album hang on the big blank wall above the inside stairs in the museum.
   Everyone sees the same wall. The photographer's name is written on each polaroid's chin, and clicking a photo
   shows it large.

   The pictures themselves live on the multiplayer server (see multiplayer-server/); this file only draws them. */

/* Where the photos hang. Photos are placed in a grid by firing a ray at the wall and hanging each one where the ray
   lands (so a curved wall is no problem). Change these numbers to move or resize the wall. */
export const WALL = {
    centre: [-35, 7.9],      // x and height (y) of the middle of the grid
    fromZ: -5,               // the rays start here and travel along `dir` until they hit the wall
    dir: [0, 0, -1],
    cols: 6, rows: 2,        // 12 places; the 13th photo replaces the oldest (the server decides, see LIMITS.maxPhotos there)
    spacingX: 1.2, spacingY: 1.55,
    maxW: 1.1, maxH: 1.45,   // the biggest a polaroid may be (metres)
    lift: 0.03,             // how far off the wall it hangs
    reach: 9,                // how close you must be to click one (metres)
};

export function createPhotoWall({ THREE, scene, camera, renderer, root, mp, onZoomChange }) {
    const group = new THREE.Group();
    group.name = 'photo-wall';
    scene.add(group);

    /* ------------------------------------------------------------ where each place on the wall is */
    scene.updateMatrixWorld(true);
    const targets = [];                                   // the museum's own meshes (the wall is one of them)
    root.traverse(o => { if (o.isMesh && o.visible && o.name !== 'barrier') targets.push(o); });
    const ray = new THREE.Raycaster();
    const slots = [];
    {
        const origin = new THREE.Vector3(), dir = new THREE.Vector3(...WALL.dir).normalize(), n = new THREE.Vector3();
        const mats = [];
        targets.forEach(m => { const mm = m.material; if (mm && !mats.includes(mm)) mats.push([mm, mm.side]); });
        for (const [mm] of mats) mm.side = THREE.DoubleSide;                // (so a ray hits the wall from either side)
        for (let i = 0; i < WALL.cols * WALL.rows; i++) {
            const c = i % WALL.cols, r = Math.floor(i / WALL.cols);
            const x = WALL.centre[0] + (c - (WALL.cols - 1) / 2) * WALL.spacingX;
            const y = WALL.centre[1] + ((WALL.rows - 1) / 2 - r) * WALL.spacingY;
            origin.set(x, y, WALL.fromZ);
            ray.set(origin, dir); ray.far = 60;
            const hit = ray.intersectObjects(targets, false)[0];
            if (!hit) { slots.push(null); continue; }
            n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
            if (n.dot(dir) > 0) n.negate();                                 // face the room, not the rock
            // the wall curves, so check where it is under the corners of the biggest picture and stand the frame off far enough to clear all of them
            const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), n).normalize(), up = new THREE.Vector3().crossVectors(n, right);
            let out = 0;
            for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
                const o2 = origin.clone().addScaledVector(right, sx * WALL.maxW / 2).addScaledVector(up, sy * WALL.maxH / 2);
                o2.z = WALL.fromZ;
                ray.set(o2, dir); ray.far = 60;
                const h2 = ray.intersectObjects(targets, false)[0];
                if (h2) out = Math.max(out, h2.point.clone().sub(hit.point).dot(n));
            }
            slots.push({ pos: hit.point.clone().addScaledVector(n, out + WALL.lift), normal: n.clone() });
        }
        for (const [mm, side] of mats) mm.side = side;
    }
    const placed = slots.filter(Boolean).length;
    console.log(`photo wall: ${placed} of ${slots.length} places found on the wall`);

    /* ------------------------------------------------------------ pictures on the wall */
    const photos = new Map();                              // id -> { id, name, slot, ts, mesh }
    const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');

    function remove(id) {
        const p = photos.get(id);
        if (!p) return;
        group.remove(p.mesh);
        p.mesh.material.map?.dispose(); p.mesh.material.dispose(); p.mesh.geometry.dispose();
        photos.delete(id);
    }

    function hang(meta) {
        for (const p of [...photos.values()]) if (p.slot === meta.slot || p.id === meta.id) remove(p.id);
        const spot = slots[meta.slot];
        if (!spot) return;
        const entry = { ...meta, mesh: null };
        photos.set(meta.id, entry);
        loader.load(mp.photoUrl(meta.id), tex => {
            if (photos.get(meta.id) !== entry) { tex.dispose(); return; }        // replaced while it was loading
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            const aspect = tex.image.width / tex.image.height;
            let w = WALL.maxW, h = w / aspect;
            if (h > WALL.maxH) { h = WALL.maxH; w = h * aspect; }
            const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55 });
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
            mesh.position.copy(spot.pos);
            mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), spot.normal.clone().negate(), new THREE.Vector3(0, 1, 0)));
            mesh.rotateZ(((meta.slot * 37) % 11 - 5) * 0.006);                     // each one hangs very slightly crooked
            mesh.userData.wallPhoto = entry;
            entry.mesh = mesh;
            group.add(mesh);
        }, undefined, () => { if (photos.get(meta.id) === entry) photos.delete(meta.id); });
    }

    mp.setWallHandler({
        set(list) { for (const id of [...photos.keys()]) remove(id); for (const m of list) hang(m); },
        add(meta, dropped) { for (const id of dropped) remove(id); hang(meta); },
        no(why) { note(why === 'wait' ? 'Give it a few seconds before hanging another' : 'That one could not be hung'); },
    });

    /* ------------------------------------------------------------ looking at them: hint + click to enlarge */
    const style = document.createElement('style');
    style.textContent = `
    #wall-hint { position: fixed; left: 50%; top: calc(50% + 28px); z-index: 12; transform: translateX(-50%); padding: 7px 15px; background: var(--paper, #fff3cf); color: var(--ink, #1c1814); border: 2.5px solid var(--ink, #1c1814); border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 3px 4px 0 var(--ink, #1c1814); font: 400 14px var(--body, Georgia, serif); white-space: nowrap; pointer-events: none; }
    #wall-hint b { font-family: var(--body, Georgia, serif); font-weight: 700; }
    #wall-zoom { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(13,13,13,.9); cursor: zoom-out; animation: wz-in .2s ease both; }
    #wall-zoom.hidden { display: none; }
    #wall-zoom figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 14px; max-width: 100%; }
    #wall-zoom img { display: block; max-width: min(92vw, 1100px); max-height: calc(100vh - 110px); width: auto; height: auto; border-radius: 4px; box-shadow: 0 16px 44px rgba(0,0,0,.6); }
    #wall-zoom figcaption { color: var(--paper, #fff3cf); font: 400 16px var(--body, Georgia, serif); }
    #wall-zoom figcaption b { font: 400 22px var(--display, cursive); letter-spacing: .04em; }
    #wall-zoom .wz-hint { color: var(--paper, #fff3cf); opacity: .55; font: 400 13px var(--body, Georgia, serif); }
    @keyframes wz-in { from { opacity: 0; } to { opacity: 1; } }
    body.photo-on #wall-hint, body.album-on #wall-hint { display: none !important; }`;
    document.head.append(style);

    const hint = document.createElement('div');
    hint.id = 'wall-hint'; hint.className = 'hidden'; hint.innerHTML = 'Click to look closer';
    document.body.append(hint);

    const zoomEl = document.createElement('div');
    zoomEl.id = 'wall-zoom'; zoomEl.className = 'hidden';
    zoomEl.innerHTML = '<figure><img alt="A photo from the wall"><figcaption></figcaption><div class="wz-hint">Click or press Esc to close</div></figure>';
    document.body.append(zoomEl);
    const zoomImg = zoomEl.querySelector('img'), zoomCap = zoomEl.querySelector('figcaption');
    let zoomed = false;
    function closeZoom() {
        if (!zoomed) return;
        zoomed = false; zoomEl.classList.add('hidden'); zoomImg.removeAttribute('src');
        onZoomChange?.(false);
    }
    function openZoom(p) {
        zoomed = true;
        zoomImg.src = mp.photoUrl(p.id);
        const when = new Date(p.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        zoomCap.textContent = '';
        zoomCap.append('Photo by ', Object.assign(document.createElement('b'), { textContent: p.name }), ` · ${when}`);
        zoomEl.classList.remove('hidden');
        onZoomChange?.(true);
    }
    zoomEl.addEventListener('click', closeZoom);

    const _dir = new THREE.Vector3(), _ndc = new THREE.Vector2();
    function pickRay(origin, dir) {
        if (!group.children.length) return null;
        ray.set(origin, dir); ray.far = WALL.reach;
        const hit = ray.intersectObjects(group.children, false)[0];
        if (!hit) return null;
        // something solid between you and the photo (a wall corner, say) means you can't see it
        ray.far = hit.distance - 0.05;
        const mats = [];
        targets.forEach(m => { const mm = m.material; if (mm && !mats.some(x => x[0] === mm)) mats.push([mm, mm.side]); });
        for (const [mm] of mats) mm.side = THREE.DoubleSide;
        const blocked = ray.intersectObjects(targets, false).length > 0;
        for (const [mm, side] of mats) mm.side = side;
        return blocked ? null : hit.object.userData.wallPhoto;
    }
    /* what is under the crosshair (or, with a mouse pointer free, under the pointer) */
    function pick(clientX, clientY) {
        if (clientX == null) { camera.getWorldDirection(_dir); return pickRay(camera.position, _dir); }
        _ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
        ray.setFromCamera(_ndc, camera);
        return pickRay(ray.ray.origin.clone(), ray.ray.direction.clone());
    }

    let hintOn = false, hintClock = 0;
    function update(dt, active) {                           // active: you are walking around (not in a menu)
        hintClock += dt;
        if (hintClock < 0.1) return;
        hintClock = 0;
        const show = active && !zoomed && !!pick();
        if (show !== hintOn) { hintOn = show; hint.classList.toggle('hidden', !show); }
    }

    /* ------------------------------------------------------------ sending one of your own photos */
    function note(text) { onNote?.(text); }
    let onNote = null;

    async function stamp(blob, name) {
        const bmp = await createImageBitmap(blob);
        const W = Math.min(1024, bmp.width), H = Math.round(bmp.height * W / bmp.width);
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        c.drawImage(bmp, 0, 0, W, H);
        const chin = 0.15 * W / 1.09;                                     // the blank strip under the picture (see framedBlob in 3d.js)
        try { await document.fonts.load(`${Math.round(chin * 0.4)}px "Damsterdam"`); } catch { /* the fallback font will do */ }
        let size = chin * 0.42;
        c.font = `${size}px "Damsterdam", "Averia Serif Libre", Georgia, cursive`;
        const maxW = W * 0.8, w = c.measureText(name).width;
        if (w > maxW) { size *= maxW / w; c.font = `${size}px "Damsterdam", "Averia Serif Libre", Georgia, cursive`; }
        c.fillStyle = '#2a2622'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(name, W / 2, H - chin * 0.5);
        for (const q of [0.82, 0.68, 0.5]) {                              // shrink the file until the server will take it
            const jpg = await new Promise(res => cv.toBlob(res, 'image/jpeg', q));
            const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(jpg); });
            if (url.length < 360000) return url;
        }
        return null;
    }
    async function send(blob) {
        const url = await stamp(blob, mp.name);
        if (!url) return { ok: false, why: 'big' };
        return { ok: mp.sendPhoto(url), why: 'offline' };
    }

    return {
        update, pick, send,
        open: openZoom, close: closeZoom,
        get zoomed() { return zoomed; },
        get onNote() { return note; },                          // (the album button reports the result through this: it was missing, so the button never came back)
        set onNote(fn) { onNote = fn; },
        get count() { return photos.size; },
        get slots() { return slots; },
    };
}
