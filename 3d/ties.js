/* The tie rack: a clothes rail with nine ties hanging along it, the way clothes hang in a shop. Walk up to it and scroll to flip
   through them (the tie you are on turns to face you and its neighbours slide apart to make room), then press E (or the button)
   to put it on. Everyone else sees the tie hanging under your camera head. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const TIE_LIST = [            // in the order they hang on the rack, left to right as you face it
    { file: 'candy_store_tie', name: 'Candy store' },
    { file: 'paper_doll_tie', name: 'Paper doll' },
    { file: 'christmas_tree_tie', name: 'Christmas tree' },
    { file: 'egg_tie', name: 'Egg' },
    { file: 'pepper_tie', name: 'Pepper' },
    { file: 'blue_tie', name: 'Blue' },
    { file: 'window_tie', name: 'Window' },
    { file: 'paisley_tie', name: 'Paisley' },
    { file: 'rainbow_tie', name: 'Rainbow' },
];
const ROD_Y = 4.29;                   // (in the rack's own units) the height the ties hang from in their own file
const HANG_LIFT = 0.25;               // ...raised this much so their tops tuck over the bar (the bar's middle is at 4.57)

export function createTies({ THREE, scene, camera, player, mp, loader = null, spot, isTouch = false, onModal = null }) {
    const gl = loader || new GLTFLoader();
    const root = new THREE.Group();
    root.name = 'tie-rack';
    root.position.set(spot.x, spot.y, spot.z);
    root.rotation.y = spot.yaw;
    root.scale.setScalar(spot.scale);
    scene.add(root);

    const hangers = [];                // { pivot, tie, x, shift, spin }
    const templates = [];              // for the worn ties: a clone-able model of each tie, hanging from its own top
    let sel = 0, worn = mp?.myTie ?? -1;
    if (worn >= TIE_LIST.length) worn = -1;
    if (worn >= 0) sel = worn;

    /* ---------- the rack and its ties ---------- */
    (async () => {
        try {
            const g = await gl.loadAsync('./models/rack.glb');
            g.scene.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.metalness = 0.25; o.material.roughness = 0.45; } });
            root.add(g.scene);
        } catch (e) { console.warn('tie rack model could not be loaded', e); }
        await Promise.all(TIE_LIST.map(async (t, i) => {
            try {
                const g = await gl.loadAsync(`./models/ties/${t.file}.glb`);
                g.scene.updateMatrixWorld(true);
                const bb = new THREE.Box3().setFromObject(g.scene), bx = (bb.min.x + bb.max.x) / 2;
                g.scene.traverse(o => { if (o.isMesh) { o.material.side = THREE.DoubleSide; o.castShadow = true; } });
                templates[i] = { scene: g.scene, bx };
                const pivot = new THREE.Group();
                pivot.position.set(bx, HANG_LIFT, 0);
                const tie = g.scene.clone(true);
                tie.position.x -= bx;
                pivot.add(tie);
                root.add(pivot);
                hangers[i] = { pivot, x: bx, shift: 0, spin: 0 };
                if (!sel && i === sel) layout(true);
            } catch (e) { console.warn(`tie could not be loaded: ${t.file}`, e); }
        }));
        layout(true);
        mp?.setTieFactory?.(makeWorn);
    })();

    // a tie for somebody's neck: it hangs from its top, facing the way they face (an avatar faces -z)
    function makeWorn(i) {
        const t = templates[i];
        if (!t) return null;
        const wrap = new THREE.Group();
        const inner = t.scene.clone(true);
        inner.position.set(-t.bx, -ROD_Y, 0);
        const hang = new THREE.Group();
        hang.add(inner);
        hang.rotation.y = Math.PI / 2;
        hang.scale.setScalar(0.14);
        wrap.add(hang);
        return wrap;
    }

    /* ---------- flipping through ---------- */
    function layout(snap = false) {
        hangers.forEach((h, i) => {
            if (!h) return;
            h.shiftTo = i < sel ? -0.3 : i > sel ? 0.3 : 0;
            h.spinTo = i === sel ? -Math.PI / 2 : 0;
            if (snap) { h.shift = h.shiftTo; h.spin = h.spinTo; apply(h); }
        });
    }
    const apply = h => { h.pivot.position.x = h.x + h.shift; h.pivot.rotation.y = h.spin; };
    function step(d) {
        const n = TIE_LIST.length;
        sel = (sel + d + n) % n;
        flash = '';
        layout();
        refresh();
    }
    function wearToggle() {
        worn = worn === sel ? -1 : sel;
        mp?.setMyTie?.(worn);
        flash = worn === sel ? `you put on the ${TIE_LIST[sel].name.toLowerCase()} tie` : 'taken off';
        refresh();
    }

    /* ---------- the prompt at the rack, and the lightbox ---------- */
    const style = document.createElement('style');
    style.textContent = `
        #tie-prompt { position: fixed; left: 50%; bottom: calc(110px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 13; display: none; padding: 8px 18px; cursor: pointer;
            background: rgba(255, 243, 207, .97); border: 2.5px solid #1c1814; border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 3px 4px 0 #1c1814; font: 400 16px var(--body, Georgia, serif); color: #1c1814; }
        #tie-prompt.on { display: block; }
        #tie-prompt:hover { background: #ffe49f; }
        #tie-prompt .tp-key, #tie-lb .tp-key { margin-left: 8px; padding: 1px 7px; font: 700 12px var(--body, Georgia, serif); background: rgba(255,255,255,.65); border: 1.5px solid #1c1814; border-radius: 6px; }
        #tie-lb { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center; padding: 16px; background: rgba(28, 24, 20, .74); -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); font: 400 16px var(--body, Georgia, serif); color: #1c1814; }
        #tie-lb.on { display: flex; }
        #tie-lb .lb-card { width: min(560px, 100%); max-height: 100%; overflow: auto; padding: 14px 18px 16px; background: #fff3cf; border: 3px solid #1c1814; border-radius: 34px 18px 30px 20px / 20px 30px 18px 34px; box-shadow: 5px 6px 0 #1c1814; text-align: center; }
        #tie-lb .lb-head { display: flex; align-items: center; justify-content: space-between; font-size: 20px; }
        #tie-lb button { font: inherit; color: inherit; cursor: pointer; background: #fff; border: 2px solid #1c1814; border-radius: 999px; padding: 5px 15px; }
        #tie-lb button:hover { background: #ffe49f; }
        #tie-lb .lb-stage { position: relative; display: flex; align-items: center; justify-content: center; gap: 6px; margin: 6px 0 2px; }
        #tie-lb canvas { width: min(300px, 62vw); height: min(400px, 40vh); background: radial-gradient(ellipse at 50% 45%, #fffaf0 0%, #ffe9b3 70%, #f6d98f 100%); border: 2.5px solid #1c1814; border-radius: 24px 14px 22px 16px / 16px 22px 14px 24px; touch-action: none; }
        #tie-lb .lb-arrow { font-size: 30px; line-height: 1; padding: 6px 14px 10px; }
        #tie-lb .lb-name { font-size: 22px; margin-top: 4px; }
        #tie-lb .lb-name small { display: block; font-size: 13px; opacity: .68; margin-top: 1px; min-height: 1.2em; }
        #tie-lb .lb-thumbs { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; margin: 10px 0 12px; }
        #tie-lb .lb-thumbs button { width: 44px; height: 58px; padding: 0; overflow: hidden; border-radius: 12px; background: #fffaf0; opacity: .8; }
        #tie-lb .lb-thumbs button.sel { opacity: 1; border-color: #ff6031; box-shadow: 0 0 0 2px #ff6031; background: #ffe9b3; }
        #tie-lb .lb-thumbs button.on-me::after { content: "\\2713"; position: absolute; margin: -54px 0 0 28px; font-size: 14px; font-weight: 700; color: #ff6031; text-shadow: 0 0 2px #fff; }
        #tie-lb .lb-thumbs img { width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none; }
        #tie-lb .lb-actions { display: flex; gap: 10px; justify-content: center; }
        #tie-lb .lb-equip { background: #ff6031 !important; font-weight: 700; padding: 7px 22px !important; box-shadow: 2px 3px 0 #1c1814; }
        #tie-lb .lb-equip:hover { filter: brightness(1.06); }
        #tie-lb .lb-hint { margin-top: 8px; font-size: 12.5px; opacity: .62; }
        body.photo-on #tie-prompt, body.album-on #tie-prompt { display: none !important; }`;
    document.head.append(style);

    const prompt = document.createElement('div');
    prompt.id = 'tie-prompt';
    prompt.innerHTML = `Browse the ties${isTouch ? '' : '<span class="tp-key">E</span>'}`;
    document.body.append(prompt);

    const lb = document.createElement('div');
    lb.id = 'tie-lb';
    lb.innerHTML = `<div class="lb-card" role="dialog" aria-label="Tie rack">
        <div class="lb-head"><b>The tie rack</b><button type="button" class="lb-x" aria-label="Close">\u2715</button></div>
        <div class="lb-stage"><button type="button" class="lb-arrow lb-prev" aria-label="Previous tie">\u2039</button><canvas width="300" height="400"></canvas><button type="button" class="lb-arrow lb-next" aria-label="Next tie">\u203A</button></div>
        <div class="lb-name"><span></span><small></small></div>
        <div class="lb-thumbs"></div>
        <div class="lb-actions"><button type="button" class="lb-equip"></button><button type="button" class="lb-done">Done</button></div>
        <div class="lb-hint">${isTouch ? 'Swipe the arrows to browse' : 'Scroll, or use \u2190 \u2192, to browse \u00b7 Enter to equip \u00b7 Esc to close'}</div>
    </div>`;
    document.body.append(lb);
    const $lb = q => lb.querySelector(q);
    const nameEl = $lb('.lb-name span'), subEl = $lb('.lb-name small'), equipB = $lb('.lb-equip'), thumbs = $lb('.lb-thumbs'), stageCv = $lb('canvas');
    const thumbBtns = TIE_LIST.map((t, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.title = t.name; b.innerHTML = '<img alt="">';
        b.addEventListener('click', () => { sel = i; layout(); refresh(); });
        thumbs.append(b); return b;
    });
    $lb('.lb-prev').addEventListener('click', () => step(-1));
    $lb('.lb-next').addEventListener('click', () => step(1));
    $lb('.lb-x').addEventListener('click', () => closeBox());
    $lb('.lb-done').addEventListener('click', () => closeBox());
    equipB.addEventListener('click', () => wearToggle());
    lb.addEventListener('pointerdown', e => { if (e.target === lb) closeBox(); });

    let flash = '';
    function refresh() {
        nameEl.textContent = TIE_LIST[sel].name;
        const status = worn === sel ? 'equipped \u2713 \u2014 others see it hanging from your camera' : worn >= 0 ? `you are wearing: ${TIE_LIST[worn].name}` : 'not wearing a tie';
        subEl.textContent = `${sel + 1} of ${TIE_LIST.length} \u00b7 ${flash || status}`;
        equipB.textContent = worn === sel ? 'Take it off' : 'Equip this tie';
        thumbBtns.forEach((b, i) => { b.classList.toggle('sel', i === sel); b.classList.toggle('on-me', i === worn); });
    }
    refresh();

    /* the big preview: its own little renderer, made the first time the box opens */
    let R3 = null, stageScene = null, stageCam = null, stageGroup = null, stageIndex = -1, raf = 0, thumbsDone = false;
    function ensureStage() {
        if (R3) return;
        R3 = new THREE.WebGLRenderer({ canvas: stageCv, antialias: true, alpha: true, preserveDrawingBuffer: true });
        R3.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        R3.setSize(300, 400, false);
        R3.outputColorSpace = THREE.SRGBColorSpace;
        stageScene = new THREE.Scene();
        stageScene.add(new THREE.HemisphereLight(0xffffff, 0xcfc4b0, 2.1));
        const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 3, 4); stageScene.add(key);
        stageCam = new THREE.PerspectiveCamera(30, 300 / 400, 0.1, 50);
        stageCam.position.set(0, 0, 8.3);
        stageGroup = new THREE.Group(); stageScene.add(stageGroup);
    }
    function setStageTie(i) {
        stageGroup.clear();
        stageIndex = i;
        const t = templates[i];
        if (!t) return;
        const inner = t.scene.clone(true);
        inner.position.set(-t.bx, -(1.57 + 4.29) / 2, 0);
        const holder = new THREE.Group(); holder.add(inner); holder.rotation.y = -Math.PI / 2;
        stageGroup.add(holder);
        stageGroup.userData.holder = holder;
    }
    function makeThumbs() {
        if (thumbsDone || templates.filter(Boolean).length < TIE_LIST.length) return;
        thumbsDone = true;
        const keep = stageIndex;
        const c2 = document.createElement('canvas'); c2.width = 96; c2.height = 128; const x2 = c2.getContext('2d');
        R3.setPixelRatio(1); R3.setSize(96, 128, false);
        stageCam.aspect = 96 / 128; stageCam.updateProjectionMatrix();
        TIE_LIST.forEach((t, i) => {
            setStageTie(i); stageGroup.userData.holder.rotation.y = -Math.PI / 2 + 0.28;
            R3.render(stageScene, stageCam);
            x2.clearRect(0, 0, 96, 128); x2.drawImage(R3.domElement, 0, 0, 96, 128);
            thumbBtns[i].firstChild.src = c2.toDataURL('image/png');
        });
        R3.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); R3.setSize(300, 400, false);
        stageCam.aspect = 300 / 400; stageCam.updateProjectionMatrix();
        setStageTie(keep);
    }
    function loop(now) {
        if (!boxOpen) return;
        raf = requestAnimationFrame(loop);
        if (stageIndex !== sel) setStageTie(sel);
        const h = stageGroup.userData.holder;
        if (h) { h.rotation.y = -Math.PI / 2 + Math.sin(now / 1100) * 0.55; h.rotation.z = Math.sin(now / 1700) * 0.04; }
        R3.render(stageScene, stageCam);
    }
    let boxOpen = false;
    function openBox() {
        if (boxOpen) return;
        boxOpen = true;
        ensureStage();
        lb.classList.add('on');
        refresh();
        stageIndex = -1; setStageTie(sel);
        makeThumbs();
        onModal?.(true);
        cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    }
    function closeBox() {
        if (!boxOpen) return;
        boxOpen = false; flash = '';
        lb.classList.remove('on');
        cancelAnimationFrame(raf);
        onModal?.(false);
    }
    // everything the keyboard and wheel do while the box is open stays inside it
    addEventListener('keydown', e => {
        if (!boxOpen) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyE') closeBox();
        else if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
        else if (e.code === 'Enter' || e.code === 'Space') wearToggle();
    }, true);
    lb.addEventListener('wheel', e => {
        e.preventDefault();
        if (Math.abs(e.deltaY) < 1) return;
        const now = performance.now();
        if (now - (step.last || 0) < 120) return;
        step.last = now; step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    let dragX = null;                                                      // dragging sideways on the picture also flips through
    stageCv.addEventListener('pointerdown', e => { dragX = e.clientX; });
    addEventListener('pointerup', e => { if (dragX != null && Math.abs(e.clientX - dragX) > 40) step(e.clientX < dragX ? 1 : -1); dragX = null; });
    prompt.addEventListener('click', () => openBox());

    /* ---------- standing at the rack ---------- */
    const front = new THREE.Vector3(Math.sin(spot.yaw), 0, Math.cos(spot.yaw));       // the side you browse from (the rack's local +z)
    const _p = new THREE.Vector3(), _d = new THREE.Vector3();
    let near = false;
    function checkNear() {
        _p.set(player.pos.x - spot.x, 0, player.pos.z - spot.z);
        const dist = _p.length(), side = _p.dot(front);
        let n = dist < 3.3 && side > 0.2 && Math.abs(player.pos.y - 1.41 - spot.y) < 2.2;
        if (n) { camera.getWorldDirection(_d); _d.y = 0; _d.normalize(); n = _d.dot(front) < -0.25; }          // facing the rack
        if (n !== near) { near = n; prompt.classList.toggle('on', near && !boxOpen); }
        if (boxOpen && prompt.classList.contains('on')) prompt.classList.remove('on');
    }
    addEventListener('keydown', e => {
        if (!near || boxOpen || e.repeat || e.code !== 'KeyE' || e.target?.tagName === 'INPUT') return;
        openBox();
    });

    function update(dt) {
        checkNear();
        const k = 1 - Math.exp(-10 * dt);
        for (const h of hangers) {
            if (!h) continue;
            h.shift += (h.shiftTo - h.shift) * k;
            h.spin += (h.spinTo - h.spin) * k;
            apply(h);
        }
    }
    return { update, makeWorn, group: root, get near() { return near; }, get worn() { return worn; }, get open() { return boxOpen; }, openBox, closeBox };
}
