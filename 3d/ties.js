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
const ROD_Y = 4.29;                   // (in the rack's own units) the height the ties hang from

export function createTies({ THREE, scene, camera, player, mp, loader = null, spot, isTouch = false }) {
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
                pivot.position.set(bx, 0, 0);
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
        layout();
        refresh();
    }
    function wearToggle() {
        worn = worn === sel ? -1 : sel;
        mp?.setMyTie?.(worn);
        refresh();
    }

    /* ---------- the little panel ---------- */
    const style = document.createElement('style');
    style.textContent = `
        #tie-panel { position: fixed; left: 50%; bottom: calc(96px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 13; display: none; align-items: center; gap: 10px;
            padding: 8px 12px; background: rgba(255, 243, 207, .96); border: 2.5px solid #1c1814; border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 3px 4px 0 #1c1814;
            font: 400 15px var(--body, Georgia, serif); color: #1c1814; -webkit-user-select: none; user-select: none; }
        #tie-panel.on { display: flex; }
        #tie-panel button { font: inherit; color: inherit; cursor: pointer; background: #fff; border: 2px solid #1c1814; border-radius: 999px; padding: 4px 13px; }
        #tie-panel button:hover { background: #ffe49f; }
        #tie-panel .tp-arrow { padding: 2px 11px 4px; font-size: 20px; line-height: 1; }
        #tie-panel .tp-wear { background: #ff6031; font-weight: 700; }
        #tie-panel .tp-name { min-width: 150px; text-align: center; line-height: 1.15; }
        #tie-panel .tp-name small { display: block; opacity: .65; font-size: 12px; }
        #tie-panel .tp-key { margin-left: 6px; padding: 1px 7px; font: 700 12px var(--body, Georgia, serif); background: rgba(255,255,255,.6); border-radius: 6px; }
        body.photo-on #tie-panel, body.album-on #tie-panel { display: none !important; }`;
    document.head.append(style);
    const panel = document.createElement('div');
    panel.id = 'tie-panel';
    panel.innerHTML = `<button type="button" class="tp-arrow" aria-label="Previous tie">‹</button><div class="tp-name"><span></span><small></small></div><button type="button" class="tp-arrow" aria-label="Next tie">›</button><button type="button" class="tp-wear"></button>`;
    document.body.append(panel);
    const [prevB, , nextB, wearB] = panel.children;
    const nameEl = panel.querySelector('.tp-name span'), subEl = panel.querySelector('.tp-name small');
    prevB.addEventListener('click', e => { step(-1); e.currentTarget.blur(); });
    nextB.addEventListener('click', e => { step(1); e.currentTarget.blur(); });
    wearB.addEventListener('click', e => { wearToggle(); e.currentTarget.blur(); });
    function refresh() {
        nameEl.textContent = TIE_LIST[sel].name;
        subEl.textContent = (worn === sel ? 'wearing it · ' : worn >= 0 ? `wearing ${TIE_LIST[worn].name} · ` : '') + `${sel + 1} of ${TIE_LIST.length}` + (isTouch ? '' : ' · scroll to browse');
        wearB.innerHTML = (worn === sel ? 'Take off' : 'Wear it') + (isTouch ? '' : '<span class="tp-key">E</span>');
    }
    refresh();

    /* ---------- standing at the rack ---------- */
    const front = new THREE.Vector3(Math.sin(spot.yaw), 0, Math.cos(spot.yaw));       // the side you browse from (the rack's local +z)
    const _p = new THREE.Vector3(), _d = new THREE.Vector3();
    let near = false;
    function checkNear() {
        _p.set(player.pos.x - spot.x, 0, player.pos.z - spot.z);
        const dist = _p.length(), side = _p.dot(front);
        let n = dist < 3.3 && side > 0.2 && Math.abs(player.pos.y - 1.41 - spot.y) < 2.2;
        if (n) { camera.getWorldDirection(_d); _d.y = 0; _d.normalize(); n = _d.dot(front) < -0.25; }          // facing the rack
        if (n !== near) { near = n; panel.classList.toggle('on', near); }
    }
    addEventListener('wheel', e => {
        if (!near) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (Math.abs(e.deltaY) < 1) return;
        const now = performance.now();
        if (now - (step.last || 0) < 110) return;           // a wheel gives many small ticks: one tie at a time
        step.last = now;
        step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false, capture: true });
    addEventListener('keydown', e => {
        if (!near || e.repeat || e.code !== 'KeyE' || e.target?.tagName === 'INPUT') return;
        wearToggle();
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
    return { update, makeWorn, group: root, get near() { return near; }, get worn() { return worn; } };
}
