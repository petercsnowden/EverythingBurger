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
        kick(0.5);
    }
    function wearToggle() {
        worn = worn === sel ? -1 : sel;
        mp?.setMyTie?.(worn);
        flash = worn === sel ? 'put on \u2713' : 'taken off';
        kick(0.4);
        refresh();
    }

    /* ---------- the prompt at the rack, and the lightbox ---------- */
    const prompt = document.createElement('div');
    prompt.id = 'tie-prompt';
    prompt.innerHTML = isTouch ? 'Browse the <b>ties</b>' : 'Press <b>E</b> to browse the <b>ties</b>';
    document.body.append(prompt);

    const lb = document.createElement('div');
    lb.id = 'tie-lb';
    lb.innerHTML = `<div class="tie-card" role="dialog" aria-label="Tie rack">
        <button type="button" class="lb-x" aria-label="Close">\u2715</button>
        <h2>Tie <span>Rack</span></h2>
        <p class="lb-lede">Pick one out. Everyone in the room can see it hanging from your camera.</p>
        <div class="lb-stage"><button type="button" class="lb-arrow lb-prev" aria-label="Previous tie">\u2039</button><canvas width="300" height="400"></canvas><button type="button" class="lb-arrow lb-next" aria-label="Next tie">\u203A</button></div>
        <div class="lb-name"><span></span><small></small></div>
        <div class="lb-thumbs"></div>
        <div class="lb-actions"><button type="button" class="lb-equip"></button><button type="button" class="lb-done">Back to the museum</button></div>
        <div class="lb-hint">${isTouch ? 'Tap the arrows or a tie to browse' : '<kbd>Scroll</kbd> or <kbd>\u2190</kbd><kbd>\u2192</kbd> browse \u00b7 <kbd>Enter</kbd> equip \u00b7 <kbd>Esc</kbd> close'}</div>
    </div>`;
    document.body.append(lb);
    const $lb = q => lb.querySelector(q);
    const nameEl = $lb('.lb-name span'), subEl = $lb('.lb-name small'), equipB = $lb('.lb-equip'), thumbs = $lb('.lb-thumbs'), stageCv = $lb('canvas');
    const thumbBtns = TIE_LIST.map((t, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.title = t.name; b.innerHTML = '<img alt="">';
        b.addEventListener('click', () => { goTo(i); });
        thumbs.append(b); return b;
    });
    $lb('.lb-prev').addEventListener('click', () => step(-1));
    $lb('.lb-next').addEventListener('click', () => step(1));
    $lb('.lb-x').addEventListener('click', () => closeBox());
    $lb('.lb-done').addEventListener('click', () => closeBox());
    equipB.addEventListener('click', () => wearToggle());
    lb.addEventListener('pointerdown', e => { if (e.target === lb) closeBox(); });
    const goTo = i => { sel = i; flash = ''; layout(); refresh(); kick(0.5); };

    let flash = '';
    function refresh() {
        nameEl.textContent = TIE_LIST[sel].name;
        const status = worn === sel ? 'wearing this one \u2713' : worn >= 0 ? `you are wearing: ${TIE_LIST[worn].name}` : 'you are not wearing a tie';
        subEl.textContent = `${sel + 1} of ${TIE_LIST.length} \u00b7 ${flash || status}`;
        equipB.textContent = worn === sel ? 'Take it off' : 'Wear this tie';
        equipB.classList.toggle('off', worn === sel);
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
        stageCam.position.set(0, 0, 7.3);
        stageGroup = new THREE.Group(); stageScene.add(stageGroup);
        const pivot = new THREE.Group(); pivot.position.y = 1.52; stageGroup.add(pivot);          // the tie's top sits on the rail
        stageGroup.userData.pivot = pivot;
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 3.4, 20), new THREE.MeshStandardMaterial({ color: 0x6f6f6a, roughness: 0.45, metalness: 0.25 }));
        rail.rotation.z = Math.PI / 2; rail.position.set(0, 1.6, 0); stageGroup.add(rail); stageGroup.userData.rails = [rail];
        for (const x of [-1.7, 1.7]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), rail.material); cap.position.set(x, 1.6, 0); stageGroup.add(cap); stageGroup.userData.rails.push(cap); }
    }
    let swing = 0, swingV = 0;                                             // the tie in the box swings from the rail like a pendulum
    const kick = v => { swingV += v * (Math.random() < .5 ? -1 : 1); };
    function setStageTie(i) {
        stageGroup.userData.pivot.clear();
        stageIndex = i;
        const t = templates[i];
        if (!t) return;
        const inner = t.scene.clone(true);
        inner.position.set(-t.bx, -ROD_Y, 0);
        const holder = new THREE.Group(); holder.add(inner); holder.rotation.y = -Math.PI / 2;
        stageGroup.userData.pivot.add(holder);
        stageGroup.userData.holder = holder;
    }
    function makeThumbs() {
        if (thumbsDone || templates.filter(Boolean).length < TIE_LIST.length) return;
        thumbsDone = true;
        const keep = stageIndex;
        const c2 = document.createElement('canvas'); c2.width = 96; c2.height = 128; const x2 = c2.getContext('2d');
        stageGroup.userData.rails.forEach(r => r.visible = false);
        R3.setPixelRatio(1); R3.setSize(96, 128, false);
        stageCam.aspect = 96 / 128; stageCam.updateProjectionMatrix();
        TIE_LIST.forEach((t, i) => {
            setStageTie(i); stageGroup.userData.holder.rotation.y = -Math.PI / 2 + 0.28; stageGroup.userData.pivot.rotation.z = 0;
            R3.render(stageScene, stageCam);
            x2.clearRect(0, 0, 96, 128); x2.drawImage(R3.domElement, 0, 0, 96, 128);
            thumbBtns[i].firstChild.src = c2.toDataURL('image/png');
        });
        R3.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); R3.setSize(300, 400, false);
        stageCam.aspect = 300 / 400; stageCam.updateProjectionMatrix();
        stageGroup.userData.rails.forEach(r => r.visible = true);
        setStageTie(keep);
    }
    let lastT = 0;
    function loop(now) {
        if (!boxOpen) return;
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016); lastT = now;
        if (stageIndex !== sel) setStageTie(sel);
        swingV += (-34 * swing - 2.6 * swingV) * dt; swing += swingV * dt;      // gravity pulling it back to hanging straight down
        const p = stageGroup.userData.pivot, h = stageGroup.userData.holder;
        p.rotation.z = swing;
        if (h) h.rotation.y = -Math.PI / 2 + Math.sin(now / 1600) * 0.35 + swing * 0.6;
        R3.render(stageScene, stageCam);
    }
    let boxOpen = false;
    function openBox() {
        if (boxOpen) return;
        boxOpen = true;
        ensureStage();
        lb.classList.add('on');
        refresh();
        stageIndex = -1; setStageTie(sel); swing = 0.35; swingV = 0;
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
