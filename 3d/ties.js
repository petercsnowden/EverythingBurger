import { createStage } from './stage.js';
import { sfx } from './sounds.js';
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
    { file: 'cake_tie', name: 'Cake' },          // (wearing it: the rain you see is sprinkles; its model is a placeholder for now)
];

/* ---------- the little hand-drawn dots, one per tie (a sketchy circle with a picture of the tie's pattern inside) ---------- */
const INK = '#1c1814';
const jit = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };
function blobPath(cx, cy, r, seed, j = 0.045, n = 14) {            // a circle drawn by hand: a closed smooth curve through slightly uneven points
    const pts = [];
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, rr = r * (1 + jit(seed + k * 3.7) * 2 * j); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let k = 0; k < n; k++) {
        const p0 = pts[(k - 1 + n) % n], p1 = pts[k], p2 = pts[(k + 1) % n], p3 = pts[(k + 2) % n];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d + 'Z';
}
const ink = (d, w = 1.7, extra = '', color = INK) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const fillP = (d, c) => `<path d="${d}" fill="${c}" stroke="none"/>`;
const blob = (cx, cy, r, seed, fill, j) => `${fillP(blobPath(cx + 1, cy + 1.2, r - 0.5, seed + 50, 0.03), fill)}${ink(blobPath(cx, cy, r, seed, j))}${ink(blobPath(cx, cy, r, seed + 9, j), 1, 'opacity=".7"')}`;   // colour slightly off the line, outline gone over twice
const drop = (x, y, c, k) => `${fillP(`M${x - 5},${y + 3.5} Q${x - 5.6},${y - 5} ${x},${y - 5.4} Q${x + 5.6},${y - 5} ${x + 5},${y + 3.5}Z`, c)}${ink(`M${x - 5},${y + 3.5} Q${x - 5.6},${y - 5} ${x},${y - 5.4} Q${x + 5.6},${y - 5} ${x + 5},${y + 3.5}Z`, 1.3)}${ink(`M${x - 3},${y - 1.5} q1,-2 2.6,-2.2`, 0.9, 'opacity=".6"')}`;
const flat = (cx, cy, r, seed, fill) => fillP(blobPath(cx, cy, r, seed, 0.03), fill);                  // a plain coloured dot, no outline
const speck = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
function brush(pts, w, color, seed = 1, j = 0.9, tip = 0.45) {                                           // one fat stroke from a big dry brush: wobbly line, rough edges, ends that thin out
    const p = pts.map((q, k) => [q[0] + jit(seed + k * 5.1) * 2 * j, q[1] + jit(seed + k * 8.3) * 2 * j]);
    const line = [];
    for (let k = 0; k < p.length - 1; k++) {                                                             // sample a smooth curve through the points
        const p0 = p[Math.max(0, k - 1)], p1 = p[k], p2 = p[k + 1], p3 = p[Math.min(p.length - 1, k + 2)];
        for (let u = 0; u < 8; u++) {
            const t = u / 8, t2 = t * t, t3 = t2 * t;
            line.push([0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                       0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
        }
    }
    line.push(p[p.length - 1]);
    const n = line.length, L = [], R = [];
    for (let i = 0; i < n; i++) {
        const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const t = i / (n - 1), end = Math.min(1, t / 0.14, (1 - t) / 0.14), half = (w / 2) * (tip + (1 - tip) * Math.pow(Math.max(0, end), 0.6));
        L.push([line[i][0] - (dy / len) * half * (1 + 0.3 * jit(seed + i * 2.1)), line[i][1] + (dx / len) * half * (1 + 0.3 * jit(seed + i * 2.1))]);
        R.push([line[i][0] + (dy / len) * half * (1 + 0.3 * jit(seed + i * 3.7 + 9)), line[i][1] - (dx / len) * half * (1 + 0.3 * jit(seed + i * 3.7 + 9))]);
    }
    const poly = L.concat(R.reverse());
    return `<path d="M${poly.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('L')}Z" fill="${color}"/>`;
}
function streak(x1, y1, x2, y2, w, bend, seed, c) {                                                      // a brush stroke that swells and thins along its length
    const n = 14, up = [], dn = [], nx = -(y2 - y1), ny = x2 - x1, len = Math.hypot(nx, ny) || 1;
    for (let k = 0; k <= n; k++) {
        const t = k / n, px = x1 + (x2 - x1) * t + (nx / len) * bend * Math.sin(Math.PI * t), py = y1 + (y2 - y1) * t + (ny / len) * bend * Math.sin(Math.PI * t);
        const half = w * (0.35 + 0.65 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05)), 0.7) * (1 + 0.45 * jit(seed + k * 2.3))) / 2;
        up.push([px + (nx / len) * half, py + (ny / len) * half]); dn.push([px - (nx / len) * half, py - (ny / len) * half]);
    }
    const pts = up.concat(dn.reverse());
    return `<path d="M${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L')}Z" fill="${c}"/>`;
}
const clipDot = (id, seed, inner) => `<clipPath id="${id}"><path d="${blobPath(24, 24, 20, seed, 0.03)}"/></clipPath><g clip-path="url(#${id})">${inner}</g>`;
const DOTS = [
    /* candy store: big overlapping sweets that cover the whole dot */
    () => clipDot('tie-cd', 1, flat(24, 24, 26, 1, '#ffc4dc') + [[10, 10, 9.5, '#ff8a2a'], [28, 7, 9, '#7fd36a'], [42, 14, 9.5, '#ffe066'], [20, 22, 8.5, '#ff6f9e'], [36, 25, 10, '#6bb8f0'], [6, 28, 9, '#7fd36a'], [20, 38, 10, '#b88cf0'], [40, 40, 9, '#ff8a2a'], [30, 42, 8, '#ff6f9e'], [8, 44, 8, '#ffe066'], [27, 20, 5, '#ffe066'], [12, 22, 5, '#6bb8f0']].map(([x, y, r, c]) => speck(x, y, r, c)).join('')),
    /* paper doll: two pastel halves inside a ring of a few long sketched dashes */
    () => fillP(`M24,6 A18,18 0 0 0 24,42 Q27,24 24,6Z`, '#f8c9d4') + fillP(`M24,6 A18,18 0 0 1 24,42 Q27,24 24,6Z`, '#bfe3cf') +
        Array.from({ length: 10 }, (_, k) => { const a0 = (k / 10) * Math.PI * 2 + jit(k * 3.1) * 0.12, sw = 0.43 + jit(k * 7.7) * 0.12, r = 21 + jit(k * 5.3) * 1.6; const P = t => [24 + Math.cos(a0 + sw * t) * r, 24 + Math.sin(a0 + sw * t) * r]; return brush([P(0), P(0.5), P(1)], 3.6, INK, k + 20, 0.25, 0.6); }).join(''),
    /* christmas tree: a green dot with one straight, slightly slanted string of lights */
    () => flat(24, 24, 20, 7, '#2f7a45') + clipDot('tie-xm', 7, brush([[0, 15], [16, 21.5], [32, 28], [48, 34.5]], 3.2, INK, 4, 0.3, 0.55) +
        brush([[11, 20], [11.2, 24], [11.6, 28.5]], 5, '#ff4a3a', 1, 0.25, 0.8) + brush([[26, 26.5], [26.3, 30.5], [26.8, 35]], 5, '#ffd24a', 2, 0.25, 0.8) + brush([[38.5, 31.5], [38.9, 35.5], [39.5, 40]], 5, '#5fc0ff', 3, 0.25, 0.8)),
    /* egg: the whole dot is the fried egg, with a few rough light-brown crisp edges */
    () => fillP('M5,22 C3,12 14,3.5 25,4.5 C37,4 46,12 44,24 C46,35 38,44.5 26,43.5 C14,45.5 6,36 7.5,30 C6,27 5.5,25 5,22Z', '#fffef6') + `<circle cx="24.5" cy="23.5" r="9" fill="#ffb81c"/>` +
        brush([[42.5, 27], [41.5, 35], [35.5, 41.5], [27, 43]], 2.4, '#d6a66a', 31, 0.35, 0.35) + brush([[7.5, 19], [9.5, 11.5], [16, 6.5], [23, 5.8]], 2.4, '#d6a66a', 41, 0.35, 0.35) + brush([[34, 8.5], [40.5, 13]], 2, '#d6a66a', 51, 0.3, 0.3),
    /* pepper: a black dot with red brush streaks running right across it */
    () => flat(24, 24, 20, 13, '#1f1c1a') + clipDot('tie-pep', 13, streak(2, 34, 46, 13, 8, -4, 3, '#e8382c') + streak(1, 43, 47, 25, 5.5, 3, 8, '#ff5a3c') + streak(4, 22, 44, 6, 3.6, -2, 12, '#c8281e')),
    /* blue */
    () => flat(24, 24, 20, 16, '#2c4fe6'),
    /* window: abstracted to a loose cross of two fat strokes that run off the edge of a dark dot */
    () => flat(24, 24, 20, 19, '#2c2b30') + clipDot('tie-win', 19, brush([[24.5, -3], [23.5, 24], [25, 51]], 6.6, '#94887e', 3, 0.5, 0.9) + brush([[-3, 23.5], [24, 25], [51, 22.5]], 5.8, '#d9a08a', 6, 0.5, 0.9)),
    /* paisley: one roughly sketched swirl on a red dot, starting off the edge */
    () => flat(24, 24, 20, 22, '#d01f29') + clipDot('tie-pai', 22, brush([[-2, 46], [9, 33], [10, 19], [19, 11], [31, 13], [35, 23], [30, 30], [23, 28], [22, 22], [27, 20]], 4.4, '#ffffff', 5, 0.8, 0.5)),
    /* rainbow: four tapered brush streaks across a white dot, in the tie's colours */
    () => flat(24, 24, 20, 25, '#fdfcf6') + clipDot('tie-rb', 25, streak(0, 13, 48, 8.5, 8.6, -1.2, 3, '#74bfbd') + streak(0, 22, 48, 18, 8.2, 1.2, 6, '#1c6d79') + streak(0, 31, 48, 27.5, 8.6, -1.2, 9, '#d66948') + streak(0, 40, 48, 37, 8.2, 1.2, 12, '#f1c275')),
    /* cake: a pink dot with sprinkles */
    () => flat(24, 24, 20, 30, '#ffc4dc') + clipDot('tie-cake', 30, brush([[8, 12], [13, 15]], 3.2, '#ff5a8a', 2, 0.1, 0.1) + brush([[28, 8], [33, 10]], 3.2, '#4aa8e6', 3, 0.1, 0.1) + brush([[38, 22], [42, 27]], 3.2, '#ffd24a', 4, 0.1, 0.1) + brush([[14, 28], [19, 26]], 3.2, '#7fd36a', 5, 0.1, 0.1) + brush([[26, 34], [31, 38]], 3.2, '#b07cff', 6, 0.1, 0.1) + brush([[9, 38], [13, 42]], 3.2, '#ff8a2a', 7, 0.1, 0.1) + brush([[24, 20], [28, 18]], 3.2, '#ff5a8a', 8, 0.1, 0.1)),
];
export const tieDot = i => `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">${(DOTS[i] || DOTS[5])()}</svg>`;

const ROD_Y = 4.29;                   // (in the rack's own units) the height the ties hang from in their own file
const HANG_LIFT = 0.25;               // ...raised this much so their tops tuck over the bar (the bar's middle is at 4.57)

export function createTies({ THREE, scene, camera, player, mp, loader = null, spot, isTouch = false, onModal = null, getMovers = null, renderer = null, shared = false }) {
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
                pivot.position.set(bx, HANG_LIFT + ROD_Y, 0);       // the pivot sits at the bar the tie hangs from, so it can swing
                pivot.rotation.order = 'XZY';                      // spin first, then swing in the rack's own directions
                const tie = g.scene.clone(true);
                tie.position.x -= bx;
                tie.position.y -= ROD_Y;
                pivot.add(tie);
                root.add(pivot);
                hangers[i] = { pivot, x: bx, shift: 0, spin: 0, ax: 0, az: 0, wx: 0, wz: 0, len: Math.max(1, ROD_Y - bb.min.y), halfW: Math.max(0.25, (bb.max.x - bb.min.x) / 2) };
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
    const apply = h => { h.pivot.position.x = h.x + h.shift; h.pivot.rotation.set(h.ax, h.spin, h.az); };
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
        if (worn >= 0) sfx.play('tie_wear');
        flash = worn === sel ? 'put on \u2713' : 'taken off';
        kick(0.4);
        refresh();
    }

    /* ---------- the prompt at the rack, and the lightbox ---------- */
    const prompt = document.createElement('div');
    prompt.id = 'tie-prompt';
    prompt.innerHTML = 'Browse the <b>ties</b>';
    document.body.append(prompt);

    const lb = document.createElement('div');
    lb.id = 'tie-lb';
    lb.innerHTML = `<div class="tie-card" role="dialog" aria-label="Tie rack">
        <button type="button" class="lb-x" aria-label="Close">\u2715</button>
        <h2>Tie <span>Rack</span></h2>
        <p class="lb-lede">Pick one out. Everyone in the room can see it hanging from your camera.</p>
        <div class="lb-stage"><button type="button" class="lb-arrow lb-prev" aria-label="Previous tie">\u2039</button>
            <div class="lb-cv"><svg class="lb-line" viewBox="0 0 400 20" preserveAspectRatio="none" aria-hidden="true"><path d="M-6,10 C50,6 120,13 200,9 S340,7 406,11" fill="none" stroke="#1c1814" stroke-width="3.2" stroke-linecap="round"/><path d="M-6,12.5 C60,10 130,15 210,11.5 S350,10 406,13" fill="none" stroke="#1c1814" stroke-width="1.4" stroke-linecap="round" opacity=".6"/></svg><canvas width="300" height="400" aria-hidden="true"></canvas></div>
            <button type="button" class="lb-arrow lb-next" aria-label="Next tie">\u203A</button></div>
        <div class="lb-name"><span></span><small class="sr-only" role="status" aria-live="polite"></small></div>
        <div class="lb-thumbs" role="group" aria-label="All the ties"></div>
        <div class="lb-actions"><button type="button" class="lb-equip"></button></div>
    </div>`;
    document.body.append(lb);
    const $lb = q => lb.querySelector(q);
    const nameEl = $lb('.lb-name span'), subEl = $lb('.lb-name small'), equipB = $lb('.lb-equip'), thumbs = $lb('.lb-thumbs'), stageCv = $lb('canvas');
    const thumbBtns = TIE_LIST.map((t, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.title = t.name; b.setAttribute('aria-label', t.name); b.innerHTML = tieDot(i);
        b.addEventListener('click', () => { goTo(i); });
        thumbs.append(b); return b;
    });
    $lb('.lb-prev').addEventListener('click', () => step(-1));
    $lb('.lb-next').addEventListener('click', () => step(1));
    $lb('.lb-x').addEventListener('click', () => closeBox());
    equipB.addEventListener('click', () => wearToggle());
    lb.addEventListener('pointerdown', e => { if (e.target === lb) closeBox(); });
    const goTo = i => { sel = i; flash = ''; layout(); refresh(); kick(0.5); };

    let flash = '';
    function refresh() {
        nameEl.textContent = TIE_LIST[sel].name;
        subEl.textContent = `${TIE_LIST[sel].name}, ${sel + 1} of ${TIE_LIST.length}. ${worn === sel ? 'You are wearing it.' : worn >= 0 ? `You are wearing the ${TIE_LIST[worn].name} tie.` : 'You are not wearing a tie.'}`;       // (only read out by screen readers)
        equipB.textContent = worn === sel ? 'Take it off' : 'Wear this tie';
        equipB.classList.toggle('off', worn === sel);
        thumbBtns.forEach((b, i) => { b.classList.toggle('sel', i === sel); b.classList.toggle('on-me', i === worn); });
    }
    refresh();

    /* the big preview: its own little renderer, made the first time the box opens */
    let R3 = null, stageScene = null, stageCam = null, stageGroup = null, stageIndex = -1, raf = 0;
    function ensureStage() {
        if (R3) return;
        R3 = createStage({ THREE, main: renderer, canvas: stageCv, shared });
        stageScene = new THREE.Scene();
        stageScene.add(new THREE.HemisphereLight(0xffffff, 0xcfc4b0, 2.1));
        const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 3, 4); stageScene.add(key);
        stageCam = new THREE.PerspectiveCamera(30, 300 / 400, 0.1, 50);
        stageCam.position.set(0, 0, 7.3);
        stageGroup = new THREE.Group(); stageScene.add(stageGroup);
        const pivot = new THREE.Group(); pivot.position.y = 1.52; stageGroup.add(pivot);          // the tie's top hangs from the drawn line (an SVG behind the canvas)
        stageGroup.userData.pivot = pivot;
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
    prompt.addEventListener('pointerup', e => { if (e.pointerType === 'touch') { e.preventDefault(); openBox(); } });      // (a tap on a touch screen opens it even if the click never arrives)

    /* ---------- standing at the rack ---------- */
    const front = new THREE.Vector3(Math.sin(spot.yaw), 0, Math.cos(spot.yaw));       // the side you browse from (the rack's local +z)
    const _p = new THREE.Vector3(), _d = new THREE.Vector3();
    let near = false;
    /* is the crosshair on the row of ties? (a ray from the eye, in the rack's own units, against a box around the hanging ties) */
    const _o = new THREE.Vector3(), _rd = new THREE.Vector3();
    function lookingAtTies(pad = 0) {
        let x0 = 1e9, x1 = -1e9, len = 0, any = false;
        for (const h of hangers) { if (!h) continue; any = true; x0 = Math.min(x0, h.x - h.halfW); x1 = Math.max(x1, h.x + h.halfW); len = Math.max(len, Number.isFinite(h.len) ? h.len : 2.7); }
        if (!any) return false;
        camera.getWorldDirection(_d);
        const ox = camera.position.x - spot.x, oz = camera.position.z - spot.z;
        _o.set((ox * cosY + oz * sinY) * inv, (camera.position.y - spot.y) * inv, (-ox * sinY + oz * cosY) * inv);
        _rd.set(_d.x * cosY + _d.z * sinY, _d.y, -_d.x * sinY + _d.z * cosY);
        const lo = [x0 - 0.3 - pad, ROD_Y + HANG_LIFT - len - 0.1 - pad, -0.5 - pad], hi = [x1 + 0.3 + pad, ROD_Y + HANG_LIFT + 0.1 + pad, 0.5 + pad];
        let tmin = 0, tmax = (isTouch ? 4.6 : 3.6) * inv;                                                   // only within about 3.6 m
        for (let a = 0; a < 3; a++) {
            const o = [_o.x, _o.y, _o.z][a], d = [_rd.x, _rd.y, _rd.z][a];
            if (Math.abs(d) < 1e-6) { if (o < lo[a] || o > hi[a]) return false; continue; }
            let t0 = (lo[a] - o) / d, t1 = (hi[a] - o) / d; if (t0 > t1) [t0, t1] = [t1, t0];
            tmin = Math.max(tmin, t0); tmax = Math.min(tmax, t1);
            if (tmin > tmax) return false;
        }
        return true;
    }
    function checkNear() {                                                // (on a touch screen it is enough to be near and facing the rack roughly: aiming a crosshair at the ties is fiddly with a thumb)
        _p.set(player.pos.x - spot.x, 0, player.pos.z - spot.z);
        const dist = _p.length(), side = _p.dot(front);
        let n = dist < (isTouch ? 4.2 : 3.3) && side > 0.2 && Math.abs(player.pos.y - 1.41 - spot.y) < 2.2;
        if (n) n = lookingAtTies(isTouch ? 1.4 : 0);                                                                          // and looking straight at the ties
        if (n !== near) { near = n; prompt.classList.toggle('on', near && !boxOpen && isTouch); }
        if (boxOpen && prompt.classList.contains('on')) prompt.classList.remove('on');
    }
    addEventListener('keydown', e => {
        if (!near || boxOpen || e.repeat || e.code !== 'KeyE' || !isTouch || e.target?.tagName === 'INPUT') return;
        openBox();
    });

    /* ---------- being knocked about: balls, arrows and loose things pushing through the ties set them swinging ---------- */
    const SW = { g: 10, damp: 0.9, max: 1.35, push: 1.6 };       // gravity/length (1/s²), friction, biggest swing (radians), how hard a hit shoves
    const cosY = Math.cos(-spot.yaw), sinY = Math.sin(-spot.yaw), inv = 1 / spot.scale;
    function knock(dt) {
        const list = getMovers ? getMovers() : null;
        if (list) for (const m of list) {
            // into the rack's own units (its origin, turned and scaled)
            const dx = m.x - spot.x, dz = m.z - spot.z;
            const lx = (dx * cosY + dz * sinY) * inv, lz = (-dx * sinY + dz * cosY) * inv, ly = (m.y - spot.y) * inv;
            if (Math.abs(lz) > 0.9 || lx < -6 || lx > 6 || ly < 0.5 || ly > ROD_Y + HANG_LIFT + 1) continue;
            const vx = (m.vx * cosY + m.vz * sinY) * inv, vz = (-m.vx * sinY + m.vz * cosY) * inv;
            const r = m.r * inv;
            for (const h of hangers) {
                if (!h) continue;
                const px = h.pivot.position.x, py = h.pivot.position.y;
                // the tie as a line from the bar down to its tip, following its current swing
                const tx = px + h.len * Math.sin(h.az), ty = py - h.len * Math.cos(h.ax) * Math.cos(h.az), tz = -h.len * Math.sin(h.ax);
                const ex = tx - px, ey = ty - py, ez = tz, L2 = ex * ex + ey * ey + ez * ez;
                let t = ((lx - px) * ex + (ly - py) * ey + lz * ez) / L2; t = Math.max(0.05, Math.min(1, t));
                const cx = px + ex * t - lx, cy = py + ey * t - ly, cz = ez * t - lz;
                // just the tie's own size: a flat strip about 0.56 wide and 0.24 thick (it turns face-on when it is the one picked)
                const sp = Math.sin(h.spin), face = sp * sp, wx = 0.12 + 0.16 * face + r, wz = 0.28 - 0.16 * face + r, wy = 0.1 + r;
                if ((cx * cx) / (wx * wx) + (cy * cy) / (wy * wy) + (cz * cz) / (wz * wz) > 1) continue;
                // a shove: the lower the hit, the bigger the swing; it follows the way the thing is moving
                const f = t * SW.push / h.len, b = Math.min(1, 14 * dt);
                const tgtX = -vz * f, tgtZ = vx * f;
                if (Math.abs(tgtX) > Math.abs(h.wx) || tgtX * h.wx < 0) h.wx += (tgtX - h.wx) * b;
                if (Math.abs(tgtZ) > Math.abs(h.wz) || tgtZ * h.wz < 0) h.wz += (tgtZ - h.wz) * b;
            }
        }
        for (const h of hangers) {
            if (!h) continue;
            for (const ax of ['x', 'z']) {
                const a = 'a' + ax, w = 'w' + ax;
                h[w] += (-SW.g * Math.sin(h[a]) - SW.damp * h[w]) * dt;
                h[a] += h[w] * dt;
                if (Math.abs(h[a]) > SW.max) { h[a] = Math.sign(h[a]) * SW.max; if (h[a] * h[w] > 0) h[w] *= -0.3; }
                if (Math.abs(h[a]) < 1e-4 && Math.abs(h[w]) < 1e-3) { h[a] = 0; h[w] = 0; }
            }
        }
    }
    function update(dt) {
        checkNear();
        dt = Math.min(dt, 0.05);
        const k = 1 - Math.exp(-10 * dt);
        knock(dt);
        for (const h of hangers) {
            if (!h) continue;
            h.shift += (h.shiftTo - h.shift) * k;
            h.spin += (h.spinTo - h.spin) * k;
            apply(h);
        }
    }
    const hlParts = [];                // the hanging ties (what lights up orange when you look at the rack: the ties, not the rack)
    const hlNodes = () => { hlParts.length = 0; for (const h of hangers) if (h) hlParts.push(h.pivot); return hlParts; };
    return { update, makeWorn, group: root, get hlNodes() { return hlNodes(); },  get near() { return near; }, get worn() { return worn; }, get open() { return boxOpen; }, openBox, closeBox };
}


/* The bedroom has no rack, but you still wear your tie there (and others see it): just the ties' models, handed to the multiplayer avatars. */
export async function loadWornTies({ THREE, mp, loader = null }) {
    const gl = loader || new GLTFLoader(), templates = [];
    await Promise.all(TIE_LIST.map(async (t, i) => {
        try {
            const g = await gl.loadAsync(`./models/ties/${t.file}.glb`);
            g.scene.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(g.scene), bx = (bb.min.x + bb.max.x) / 2;
            g.scene.traverse(o => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
            templates[i] = { scene: g.scene, bx };
        } catch (e) { console.warn(`tie could not be loaded: ${t.file}`, e); }
    }));
    mp?.setTieFactory?.(i => {
        const t = templates[i]; if (!t) return null;
        const wrap = new THREE.Group(), inner = t.scene.clone(true), hang = new THREE.Group();
        inner.position.set(-t.bx, -ROD_Y, 0); hang.add(inner); hang.rotation.y = Math.PI / 2; hang.scale.setScalar(0.14); wrap.add(hang);
        return wrap;
    });
}
