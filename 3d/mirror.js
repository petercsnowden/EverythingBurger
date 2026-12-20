import { createStage } from './stage.js';
import { sfx } from './sounds.js';
/* The mirror: a tall mirror leaning on the end of the tie rack. Look into it and you see the room, and yourself (the camera head
   you are wearing, with your tie), as it really is right now. Press E at it to flip through the camera heads and pick one; the choice
   goes with you between the room and the museum, and everyone else sees it on you.
   The reflection is a real second picture of the scene, drawn from where your eye would be on the other side of the glass. */

export function createMirror({ THREE, scene, camera, player, mp, renderer, spot, isTouch = false, onModal = null }) {
    const W = 0.86, H = 1.62, FRAME = 0.06, DEPTH = 0.05, LEAN = 0.17;
    const group = new THREE.Group();
    group.position.set(spot.x, spot.y, spot.z);
    group.rotation.order = 'YXZ';
    group.rotation.set(-LEAN, spot.yaw, 0);                 // yaw turns its face toward the rack's front, the lean tips its top back against the rack
    scene.add(group);

    /* the frame: four plain wooden bars and a back board */
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.7, metalness: 0 });
    const bar = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, DEPTH), wood); m.position.set(x, y, -DEPTH / 2); m.castShadow = true; group.add(m); };
    const cy = FRAME + H / 2;
    bar(W + FRAME * 2, FRAME, 0, FRAME / 2); bar(W + FRAME * 2, FRAME, 0, FRAME + H + FRAME / 2);
    bar(FRAME, H, -(W / 2 + FRAME / 2), cy); bar(FRAME, H, W / 2 + FRAME / 2, cy);
    const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.012), new THREE.MeshStandardMaterial({ color: 0x4d3420, roughness: 0.9 })); back.position.set(0, cy, -DEPTH + 0.006); group.add(back);

    /* the glass: a plane that shows a second picture of the scene taken from the mirrored eye */
    const RT_W = 512, RT_H = Math.round(RT_W * H / W / 8) * 8;
    const makeRT = () => new THREE.WebGLRenderTarget(RT_W, RT_H, { type: THREE.HalfFloatType, samples: isTouch ? 0 : 4 });
    let rt = makeRT();      // (phones and tablets: a plainer, smaller-memory picture)
    const textureMatrix = new THREE.Matrix4();
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: rt.texture }, textureMatrix: { value: textureMatrix }, tint: { value: new THREE.Color(0.94, 0.97, 0.98) } },
        vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; void main() { vUv = textureMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D tDiffuse; uniform vec3 tint; varying vec4 vUv; void main() { vec4 c = texture2DProj(tDiffuse, vUv); gl_FragColor = vec4(c.rgb * tint, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    }));
    const liveGlass = glass.material;                              // (for photos the ray tracer can only read ordinary materials, so the glass becomes real polished metal and it does the reflecting itself)
    const photoGlass = new THREE.MeshStandardMaterial({ color: 0xf4f8fa, metalness: 1, roughness: 0.02 });
    glass.position.set(0, cy, 0.002);
    glass.name = 'mirror_glass';
    group.add(glass);
    group.updateMatrixWorld(true);

    const S = mp.self;                                   // (you, as the mirror sees you: your camera head and tie, drawn only in the reflection and in photos)
    const _fw = new THREE.Vector3();

    /* ---- the reflection itself (the same maths three.js's own Reflector uses) ---- */
    const vcam = new THREE.PerspectiveCamera();
    const rPos = new THREE.Vector3(), cPos = new THREE.Vector3(), nrm = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3();
    const rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
    let every = 1, tickN = 0;                                     // (a slow computer redraws the reflection only every few frames)
    glass.onBeforeRender = function (rdr, scn, cam) {
        if (every > 1 && (tickN++ % every)) return;
        rPos.setFromMatrixPosition(glass.matrixWorld);
        cPos.setFromMatrixPosition(cam.matrixWorld);
        if (cPos.distanceTo(rPos) > 18) return;                                   // too far to matter: keep the last picture
        rot.extractRotation(glass.matrixWorld);
        nrm.set(0, 0, 1).applyMatrix4(rot);
        view.subVectors(rPos, cPos);
        if (view.dot(nrm) > 0) return;                                            // looking at the back of it
        view.reflect(nrm).negate().add(rPos);
        rot.extractRotation(cam.matrixWorld);
        look.set(0, 0, -1).applyMatrix4(rot).add(cPos);
        tgt.subVectors(rPos, look).reflect(nrm).negate().add(rPos);
        vcam.position.copy(view);
        vcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(nrm);
        vcam.lookAt(tgt);
        vcam.far = cam.far; vcam.near = cam.near;
        vcam.updateMatrixWorld();
        vcam.projectionMatrix.copy(cam.projectionMatrix);
        textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
        textureMatrix.multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse).multiply(glass.matrixWorld);
        plane.setFromNormalAndCoplanarPoint(nrm, rPos).applyMatrix4(vcam.matrixWorldInverse);          // cut off everything behind the glass
        clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
        const pm = vcam.projectionMatrix;
        q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
        q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
        q.z = -1; q.w = (1 + pm.elements[10]) / pm.elements[14];
        clip.multiplyScalar(2 / clip.dot(q));
        pm.elements[2] = clip.x; pm.elements[6] = clip.y; pm.elements[10] = clip.z + 1 - 0.003; pm.elements[14] = clip.w;
        const prevRT = rdr.getRenderTarget(), prevShadow = rdr.shadowMap.autoUpdate, prevXr = rdr.xr.enabled;
        glass.visible = false; rdr.xr.enabled = false; rdr.shadowMap.autoUpdate = false;
        if (!S.photoVisible) { S.sync(); S.place(camera.position, player.yaw, player.pitch); }
        S.group.visible = true;
        rdr.setRenderTarget(rt); rdr.state.buffers.depth.setMask(true);
        if (rdr.autoClear === false) rdr.clear();
        rdr.render(scn, vcam);
        S.group.visible = S.photoVisible;
        rdr.xr.enabled = prevXr; rdr.shadowMap.autoUpdate = prevShadow; rdr.setRenderTarget(prevRT);
        const vp = cam.viewport; if (vp !== undefined) rdr.state.viewport(vp);
        glass.visible = true;
    };

    /* ---- looking at it, and the box that opens ---- */
    const prompt = document.createElement('div');
    prompt.id = 'mirror-prompt';
    prompt.innerHTML = isTouch ? 'Change your <b>head</b>' : 'Press <b>E</b> to change your <b>head</b>';
    document.body.append(prompt);

    const lb = document.createElement('div');
    lb.id = 'head-lb';
    lb.innerHTML = `<div class="tie-card" role="dialog" aria-label="Camera heads">
        <button type="button" class="lb-x" aria-label="Close">✕</button>
        <h2>Pick a <span>Head</span></h2>
        <p class="lb-lede">Everyone sees it on you, in the room and in the museum.</p>
        <div class="lb-stage"><button type="button" class="lb-arrow lb-prev" aria-label="Previous head">‹</button>
            <div class="lb-cv"><canvas width="300" height="400"></canvas></div>
            <button type="button" class="lb-arrow lb-next" aria-label="Next head">›</button></div>
        <div class="lb-name"><span></span><small class="sr-only" role="status" aria-live="polite"></small></div>
        <div class="lb-thumbs" role="group" aria-label="All the heads"></div>
        <div class="lb-actions"><button type="button" class="lb-equip"></button></div>
    </div>`;
    document.body.append(lb);
    const $ = s => lb.querySelector(s);
    const nameEl = $('.lb-name span'), subEl = $('.lb-name small'), equipB = $('.lb-equip'), thumbs = $('.lb-thumbs'), cv = $('canvas');
    let sel = 0, boxOpen = false;
    const count = () => mp?.headCount ?? 0;
    const current = () => mp?.myHeadIndex ?? -1;
    function refresh() {
        const n = count(); if (!n) return;
        const cur = current();
        nameEl.textContent = mp.headName(sel);
        subEl.textContent = `${mp.headName(sel)}, ${sel + 1} of ${n}. ${cur === sel ? 'You are wearing it.' : 'Not the one you are wearing.'}`;
        equipB.textContent = cur === sel ? 'You are wearing this' : 'Wear this head';
        equipB.classList.toggle('off', cur === sel);
        while (thumbs.children.length < n) {
            const i = thumbs.children.length, b = document.createElement('button');
            b.type = 'button'; b.textContent = String(i + 1); b.style.cssText = 'width:42px;height:42px;font-size:17px';
            b.addEventListener('click', () => { sel = i; refresh(); });
            thumbs.append(b);
        }
        [...thumbs.children].forEach((b, i) => { b.title = mp.headName(i); b.classList.toggle('sel', i === sel); b.classList.toggle('on-me', i === cur); });
    }
    const step = d => { const n = count(); if (!n) return; sel = (sel + d + n) % n; refresh(); };
    function wear() { if (sel === current()) return; mp.setMyHead(sel); sfx.play('head_change'); refresh(); }
    $('.lb-prev').addEventListener('click', () => step(-1));
    $('.lb-next').addEventListener('click', () => step(1));
    $('.lb-x').addEventListener('click', () => closeBox());
    equipB.addEventListener('click', () => wear());
    lb.addEventListener('pointerdown', e => { if (e.target === lb) closeBox(); });

    /* the big preview: a little renderer of its own that turns the head slowly */
    let R3 = null, sScene = null, sCam = null, spin = null, shownPreview = -2, raf = 0, lastT = 0;
    mp?.onHeadLoaded?.(() => { shownPreview = -2; });             // (a head that was still loading when you flipped to it replaces its stand-in)
    function ensureStage() {
        if (R3) return;
        R3 = createStage({ THREE, main: renderer, canvas: cv, shared: isTouch });
        sScene = new THREE.Scene();
        sScene.add(new THREE.HemisphereLight(0xffffff, 0xcfc4b0, 2.2));
        const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(2, 3, 4); sScene.add(key);
        sCam = new THREE.PerspectiveCamera(30, 300 / 400, 0.05, 50);
        spin = new THREE.Group(); sScene.add(spin);
    }
    function showPreview() {
        spin.clear(); shownPreview = sel;
        const m = mp.headByIndex(sel), holder = new THREE.Group(); holder.add(m);
        holder.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(holder), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
        const k = 1.0 / Math.max(sz.x, sz.y, sz.z, 0.01);               // about a metre across, in the middle
        m.position.sub(c); holder.scale.setScalar(k);
        spin.add(holder);
        sCam.position.set(0, 0.1, 3.3); sCam.lookAt(0, 0, 0);
    }
    function loop(now) {
        if (!boxOpen) return;
        raf = requestAnimationFrame(loop);
        lastT = now;
        if (shownPreview !== sel || (mp.headCount && spin.children.length === 0)) showPreview();
        spin.rotation.y = Math.PI + Math.sin(now / 1500) * 0.7;        // (the lens faces -z, so turn it round to face you, then let it sway)
        R3.render(sScene, sCam);
    }
    function openBox() {
        if (boxOpen || !count()) return;
        boxOpen = true; ensureStage();
        sel = Math.max(0, current());
        lb.classList.add('on'); refresh(); shownPreview = -2;
        onModal?.(true);
        cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    }
    function closeBox() {
        if (!boxOpen) return;
        boxOpen = false; lb.classList.remove('on'); cancelAnimationFrame(raf);
        onModal?.(false);
    }
    addEventListener('keydown', e => {                                    // while the box is open the keyboard is its own
        if (!boxOpen) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyE') closeBox();
        else if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
        else if (e.code === 'Enter' || e.code === 'Space') wear();
    }, true);
    lb.addEventListener('wheel', e => {
        e.preventDefault();
        if (Math.abs(e.deltaY) < 1) return;
        const now = performance.now(); if (now - (step.last || 0) < 120) return;
        step.last = now; step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    prompt.addEventListener('click', () => openBox());
    prompt.addEventListener('pointerup', e => { if (e.pointerType === 'touch') { e.preventDefault(); openBox(); } });      // (a tap on a touch screen opens it even if the click never arrives)

    const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3(), _h = new THREE.Vector3();
    let near = false;
    function lookingAtMirror() {                                          // is the crosshair on the glass (or the frame round it), from close enough?
        camera.getWorldPosition(_o); camera.getWorldDirection(_d);
        glass.getWorldPosition(_c); _n.set(0, 0, 1).transformDirection(glass.matrixWorld);
        const dn = _d.dot(_n); if (dn > -0.05) return false;
        const t = _c.clone().sub(_o).dot(_n) / dn;
        if (t < 0 || t > 3.6) return false;
        _h.copy(_o).addScaledVector(_d, t); glass.worldToLocal(_h);
        return Math.abs(_h.x) < W / 2 + 0.15 && Math.abs(_h.y) < H / 2 + 0.15;
    }
    addEventListener('keydown', e => {
        if (!near || boxOpen || e.repeat || e.code !== 'KeyE' || e.target?.tagName === 'INPUT') return;
        openBox();
    });
    return {
        group, glass,
        update() {
            const n = !boxOpen && count() > 0 && lookingAtMirror();
            if (n !== near) { near = n; prompt.classList.toggle('on', near); }
            if (boxOpen && prompt.classList.contains('on')) prompt.classList.remove('on');
        },
        setPhotoMode(on) {
            glass.material = on ? photoGlass : liveGlass;
            if (!on) {                                           // the ray tracer drives the graphics card its own way: after a photo, start the reflection afresh
                const fresh = () => {          // a brand-new picture buffer (the old one can be left unusable by the ray tracer), then draw the reflection again
                    try { renderer.resetState(); renderer.setRenderTarget(null); } catch { /* fine */ }
                    const old = rt; rt = makeRT(); liveGlass.uniforms.tDiffuse.value = rt.texture; try { old.dispose(); } catch { /* fine */ }
                    liveGlass.needsUpdate = true; S.markDirty();
                };
                fresh(); setTimeout(fresh, 400); setTimeout(fresh, 1500);          // (again a moment later, once the ray tracer has finished letting go of the graphics card)
            }
        },
        setEvery(n) { every = Math.max(1, n | 0); },
        get open() { return boxOpen; }, get near() { return near; }, openBox, closeBox,
    };
}
