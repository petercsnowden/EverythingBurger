/* The clay band and its set, in 3D. No radio logic here: clay.js tells it who is
 * singing and what the music is doing. All six characters are our own. */
import * as THREE from "../3d/lib/three.module.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

/* ---------------------------------------------------------------- clay */

/* Smooth random lumps, the same every time. */
function hash(x, y, z) {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return s - Math.floor(s);
}
function noise(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const e = (t) => t * t * (3 - 2 * t);
    const fx = e(x - ix), fy = e(y - iy), fz = e(z - iz);
    const mix = (a, b, t) => a + (b - a) * t;
    const side = (k) => mix(mix(hash(ix, iy, k), hash(ix + 1, iy, k), fx), mix(hash(ix, iy + 1, k), hash(ix + 1, iy + 1, k), fx), fy);
    return mix(side(iz), side(iz + 1), fz) * 2 - 1;
}

/* Fingerprints and tool marks, as a bump picture shared by everything. */
let prints;
function bumps() {
    if (prints) {
        return prints;
    }
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x++) {
            /* Wraps at the edges, so there's no seam. */
            const a = x / 256 * TAU, b = y / 256 * TAU;
            const p = (f) => noise(Math.cos(a) * f + 9, Math.sin(a) * f + Math.cos(b) * f, Math.sin(b) * f + 5);
            const v = 128 + 44 * p(3) + 30 * p(9) + 22 * p(26);
            const i = (y * 256 + x) * 4;
            img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
            img.data[i + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    prints = new THREE.CanvasTexture(c);
    prints.wrapS = prints.wrapT = THREE.RepeatWrapping;
    prints.repeat.set(2, 2);
    return prints;
}

const mats = new Map();
function clay(color, { rough = 0.62, bump = 1.6 } = {}) {
    const key = color + "|" + rough + "|" + bump;
    if (!mats.has(key)) {
        mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, bumpMap: bumps(), bumpScale: bump }));
    }
    return mats.get(key);
}

/* Pushes the surface in and out a little, so nothing looks machine-made. */
function squish(geo, amount = 0.02, scale = 2.2, seed = 0) {
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const d = amount * (noise(x * scale + seed, y * scale + 3, z * scale) + 0.4 * noise(x * scale * 2.7, y * scale * 2.7 + seed, z * scale * 2.7));
        p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
    }
    /* Points that sit on top of each other share one normal: no visible seam. */
    geo.computeVertexNormals();
    const at = new Map();
    for (let i = 0; i < p.count; i++) {
        const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 4000)).join();
        const sum = at.get(k) || at.set(k, V(0, 0, 0)).get(k);
        sum.x += n.getX(i); sum.y += n.getY(i); sum.z += n.getZ(i);
        at.set(i, sum);
    }
    for (let i = 0; i < p.count; i++) {
        const v = at.get(i);
        const l = v.length() || 1;
        n.setXYZ(i, v.x / l, v.y / l, v.z / l);
    }
    return geo;
}

function mesh(geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new THREE.Mesh(geo, typeof material === "string" ? clay(material) : material);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.set(...scale);
    m.castShadow = m.receiveShadow = true;
    return m;
}
const ball = (r, color, pos, scale, rot, lumps = 0.02) => mesh(squish(new THREE.SphereGeometry(r, 36, 26), r * lumps, 2.2 / r, r * 7), color, pos, rot, scale);
const dot = (r, color, pos, scale, rot) => mesh(new THREE.SphereGeometry(r, 18, 14), color, pos, rot, scale);
/* A pinched sausage of clay through some points. */
function roll(points, r, color, thin = 1) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => V(...p)));
    const geo = new THREE.TubeGeometry(curve, 26, r, 12);
    if (thin !== 1) {
        const p = geo.attributes.position;
        for (let i = 0; i <= 26; i++) {
            const c = curve.getPointAt(i / 26);
            const k = 1 + (thin - 1) * i / 26;
            for (let j = 0; j <= 12; j++) {
                const n = i * 13 + j;
                p.setXYZ(n, c.x + (p.getX(n) - c.x) * k, c.y + (p.getY(n) - c.y) * k, c.z + (p.getZ(n) - c.z) * k);
            }
        }
        geo.computeVertexNormals();
    }
    const g = new THREE.Group();
    g.add(mesh(geo, color), dot(r, color, points[0]), dot(r * thin, color, points[points.length - 1]));
    return g;
}
/* A turned shape: [radius, height] pairs from bottom to top. */
function turned(profile, color, lumps = 0.02, seed = 1) {
    const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)));
    const pts = curve.getPoints(40).map((p) => new THREE.Vector2(Math.max(p.x, 0.0001), p.y));
    return mesh(squish(new THREE.LatheGeometry(pts, 44), lumps, 2, seed), color);
}
/* A block with soft edges. */
function block(w, h, d, color, soft = 0.1, seed = 0) {
    const geo = new THREE.BoxGeometry(1, 1, 1, 8, 8, 8);
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    for (let i = 0; i < p.count; i++) {
        const q = V(p.getX(i) * w, p.getY(i) * h, p.getZ(i) * d);
        const core = V(THREE.MathUtils.clamp(q.x, -w / 2 + soft, w / 2 - soft), THREE.MathUtils.clamp(q.y, -h / 2 + soft, h / 2 - soft), THREE.MathUtils.clamp(q.z, -d / 2 + soft, d / 2 - soft));
        const out = q.clone().sub(core);
        if (out.lengthSq() > 1e-9) {
            out.normalize();
        }
        p.setXYZ(i, core.x + out.x * soft, core.y + out.y * soft, core.z + out.z * soft);
        n.setXYZ(i, out.x, out.y, out.z);
    }
    geo.computeVertexNormals();
    return mesh(squish(geo, 0.022, 3, seed), color);
}

/* ---------------------------------------------------------------- faces */

/* A mouth that opens. `teeth`: how many along the top. */
function mouth({ w, h, lip, teeth = 0, bottom = 0, tongue = "#d8485a", tilt = 0 }) {
    const g = new THREE.Group();
    g.rotation.x = tilt;
    const hole = dot(1, clay("#1b0d10", { rough: 0.9, bump: 0 }), [0, 0, 0]);
    hole.castShadow = false;
    const lips = mesh(new THREE.TorusGeometry(1, 0.17, 12, 40), lip);
    const lick = dot(1, tongue, [0, 0, 0]);
    lick.castShadow = false;
    g.add(hole, lips, lick);
    const row = (count, up) => [...Array(count)].map((_, i) => {
        const u = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
        const t = dot(1, clay("#f4ecd8", { rough: 0.4, bump: 0.4 }));
        t.castShadow = false;
        t.userData = { u, up, size: 0.86 + 0.28 * hash(i, count, 3) };
        g.add(t);
        return t;
    });
    const all = [...row(teeth, 1), ...row(bottom, -1)];
    let open = 0;
    let round = 0;
    return {
        group: g,
        set(o, r) {
            open = o;
            round = r;
            const W = w * (1 - 0.42 * round * Math.min(1, open * 1.5));
            const H = h * (0.07 + 0.93 * open) * (1 + 0.15 * round);
            hole.scale.set(W, H, w * 0.12);
            lips.scale.set(W, H + w * 0.05, w * 0.7);
            lick.scale.set(W * 0.6, H * 0.42, w * 0.1);
            lick.position.set(0, -H * 0.52, w * 0.045);
            const show = THREE.MathUtils.clamp((open - 0.06) * 5, 0, 1);
            for (const t of all) {
                const { u, up, size } = t.userData;
                const spread = up > 0 ? teeth : bottom;
                const edge = Math.sqrt(Math.max(0, 1 - (u * 0.8) ** 2));
                const tw = Math.min(W * 0.78 / Math.max(spread, 2), w * 0.24) * size;
                const th = Math.min(H * 0.5, h * 0.3) * size * show;
                t.visible = show > 0.02;
                t.scale.set(tw, Math.max(th, 0.001), w * 0.075);
                t.position.set(u * W * 0.8, up * (H * edge * 0.96 - th * 0.75), w * 0.085);
            }
        }
    };
}

/* An eye with a lid that can close. */
function eye(r, lidColor, { pupil = 0.46, white = "#f7f2e6", droop = 0 } = {}) {
    const g = new THREE.Group();
    const look = new THREE.Group();
    g.add(dot(r, clay(white, { rough: 0.35, bump: 0.2 })), look);
    look.add(dot(r * pupil, clay("#17131a", { rough: 0.25, bump: 0 }), [0, 0, r * (1.03 - pupil * 0.62)], [1, 1, 0.62]));
    look.add(dot(r * pupil * 0.24, clay("#ffffff", { rough: 0.3, bump: 0 }), [-r * 0.15, r * 0.17, r * 0.95]));
    const lid = mesh(new THREE.SphereGeometry(r * 1.09, 26, 14, 0, TAU, 0, Math.PI * 0.5), lidColor);
    lid.material = lid.material.clone();
    lid.material.side = THREE.DoubleSide;
    g.add(lid);
    return {
        group: g,
        close(k) { lid.rotation.x = -0.75 + droop + (2.05 - droop) * k; },
        look(x, y) { look.rotation.set(-y * 0.42, x * 0.5, 0); }
    };
}

/* ---------------------------------------------------------------- the band
 *
 * Each builder returns { root, body, mouths, eyes, extra(time, music) }. Feet are
 * at y = 0 and they face +z. */

const boots = (color, gap, size = 1) => [-1, 1].map((s) => ball(0.25 * size, color, [s * gap, 0.17 * size, 0.1], [0.88, 0.7, 1.25]));

function beet() {
    const root = new THREE.Group(), body = new THREE.Group();
    const skin = "#c22e55";
    root.add(...boots("#37452f", 0.34), body);
    body.add(turned([[0, 0.24], [0.5, 0.32], [0.92, 0.75], [1.02, 1.25], [0.8, 1.75], [0.36, 2.0], [0, 2.04]], skin, 0.03, 4));
    const leaves = new THREE.Group();
    leaves.position.y = 1.96;
    [[-0.62, 0.1], [0, 0], [0.6, -0.1], [-0.25, -0.5], [0.3, 0.5]].forEach(([lean, tip], i) => {
        const leaf = new THREE.Group();
        leaf.add(roll([[0, 0, 0], [lean * 0.25, 0.3, 0], [lean * 0.6, 0.62, tip * 0.3]], 0.06, "#a32a52", 0.6));
        leaf.add(ball(0.3, i % 2 ? "#4f8a3c" : "#3f7734", [lean * 0.95, 0.9, tip * 0.5], [0.62, 1.15, 0.28], [tip * 0.4, 0, -lean * 0.8], 0.08));
        leaves.add(leaf);
    });
    body.add(leaves);
    const m = mouth({ w: 0.44, h: 0.4, lip: "#8f1c3d", teeth: 6 });
    m.group.position.set(0, 0.98, 1.0);
    const eyes = [-1, 1].map((s) => {
        const e = eye(0.19, skin);
        e.group.position.set(s * 0.3, 1.52, 0.83);
        body.add(e.group);
        return e;
    });
    body.add(ball(0.13, "#ef7a94", [0, 1.31, 1.03], [1.2, 0.9, 1]));
    const brows = [-1, 1].map((s) => {
        const b = ball(0.12, "#3a1420", [s * 0.32, 1.82, 0.76], [1.7, 0.5, 0.6], [0, 0, s * -0.18]);
        body.add(b);
        return b;
    });
    /* Arms, and the microphone. */
    body.add(roll([[-0.92, 1.05, 0.15], [-1.25, 0.8, 0.45], [-1.02, 0.72, 0.95]], 0.09, skin), ball(0.17, skin, [-0.98, 0.76, 1.02]));
    const mic = new THREE.Group();
    mic.position.set(-0.86, 0.82, 1.2);
    mic.rotation.set(0.25, 0, -0.75);
    mic.add(mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.5, 16), "#26242b", [0, -0.02, 0]), ball(0.15, "#b9b4aa", [0, 0.32, 0], undefined, undefined, 0.05), mesh(new THREE.TorusGeometry(0.11, 0.03, 8, 24), "#e5a93b", [0, 0.23, 0], [Math.PI / 2, 0, 0]));
    body.add(mic, roll([[0.92, 1.05, 0.1], [1.22, 1.2, 0.3], [1.36, 1.55, 0.42]], 0.09, skin), ball(0.17, skin, [1.38, 1.62, 0.44]));
    body.add(m.group);
    return { root, body, mouths: [m], eyes, extra(t, s) {
        leaves.rotation.z = Math.sin(t * 2.1) * 0.05 + s.low * 0.1;
        leaves.scale.y = 1 + s.low * 0.12;
        brows.forEach((b) => { b.position.y = 1.82 + s.open * 0.09; });
    } };
}

function snail() {
    const root = new THREE.Group(), body = new THREE.Group();
    const skin = "#5b93c9";
    root.add(body);
    /* The foot: a long flat slug. */
    body.add(ball(0.5, skin, [0.05, 0.17, 0.1], [2.15, 0.42, 1.0], undefined, 0.05));
    body.add(roll([[-0.55, 0.25, 0.25], [-0.95, 0.62, 0.38], [-0.95, 1.15, 0.42]], 0.3, skin, 1.12));
    body.add(ball(0.46, skin, [-0.95, 1.28, 0.44], [1.05, 0.95, 1]));
    /* The shell is a loudspeaker. */
    const shell = new THREE.Group();
    shell.position.set(0.42, 1.12, 0);
    shell.rotation.y = -0.22;
    shell.add(ball(0.95, "#e58a2c", [0, 0, -0.08], [1, 1, 0.56], undefined, 0.035));
    shell.add(mesh(new THREE.TorusGeometry(0.74, 0.1, 14, 50), "#b9621a", [0, 0, 0.36]));
    const cone = new THREE.Group();
    cone.position.z = 0.36;
    cone.add(mesh(new THREE.CylinderGeometry(0.68, 0.3, 0.2, 44, 1), "#2a2530", [0, 0, 0], [Math.PI / 2, 0, 0]));
    cone.add(mesh(new THREE.TorusGeometry(0.5, 0.045, 10, 44), "#4a4352", [0, 0, 0.11]), ball(0.23, "#f0cf6a", [0, 0, 0.12], [1, 1, 0.6]));
    shell.add(cone);
    for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        shell.add(dot(0.06, "#f0cf6a", [Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.3]));
    }
    body.add(shell);
    const stalks = [-1, 1].map((s) => {
        const g = new THREE.Group();
        g.position.set(-0.95 + s * 0.2, 1.62, 0.46);
        g.add(roll([[0, 0, 0], [s * 0.08, 0.24, 0], [s * 0.13, 0.42, 0.04]], 0.07, skin, 0.85));
        const e = eye(0.17, skin, { droop: 0.25 });
        e.group.position.set(s * 0.14, 0.53, 0.06);
        g.add(e.group);
        body.add(g);
        return { g, e };
    });
    const m = mouth({ w: 0.23, h: 0.27, lip: "#3c6d9f" });
    m.group.position.set(-0.97, 1.2, 0.9);
    body.add(m.group);
    return { root, body, mouths: [m], eyes: stalks.map((x) => x.e), extra(t, s) {
        cone.position.z = 0.36 + s.low * 0.14;
        shell.scale.setScalar(1 + s.low * 0.045);
        stalks.forEach(({ g }, i) => { g.rotation.z = Math.sin(t * 1.7 + i * 2) * 0.09; g.rotation.x = -s.high * 0.2; });
    } };
}

function mushroom() {
    const root = new THREE.Group(), body = new THREE.Group();
    const stem = "#efe3cc";
    root.add(body);
    body.add(turned([[0, 0], [0.56, 0.03], [0.66, 0.2], [0.52, 0.65], [0.5, 1.2], [0.56, 1.6], [0, 1.66]], stem, 0.03, 9));
    const cap = new THREE.Group();
    cap.position.y = 1.5;
    cap.add(turned([[0, 0.02], [0.72, -0.04], [1.08, -0.1], [1.2, 0.08], [1.02, 0.5], [0.6, 0.86], [0, 0.98]], "#e3b22f", 0.035, 2));
    cap.add(mesh(new THREE.CylinderGeometry(1.03, 0.6, 0.12, 44), "#cfa77a", [0, -0.05, 0]));
    [[0.2, 0.75, 0.62, 0.2], [-0.55, 0.52, 0.72, 0.26], [0.78, 0.34, 0.66, 0.17], [-0.1, 0.36, 1.06, 0.15], [-0.95, 0.2, 0.42, 0.14], [0.3, 0.95, 0.05, 0.22]].forEach(([x, y, z, r]) => {
        const s = ball(r, "#fbf3e0", [x, y, z], [1, 1, 0.42], undefined, 0.05);
        s.lookAt(x * 3, y * 3 + 1.2, z * 3);
        cap.add(s);
    });
    body.add(cap);
    const eyes = [-1, 1].map((s) => {
        const e = eye(0.145, stem, { droop: 0.55 });
        e.group.position.set(s * 0.21, 1.14, 0.42);
        body.add(e.group);
        return e;
    });
    const m = mouth({ w: 0.2, h: 0.33, lip: "#c79f79", teeth: 1 });
    m.group.position.set(0, 0.7, 0.52);
    body.add(m.group);
    body.add(ball(0.09, "#e98a78", [-0.36, 0.92, 0.41], [1, 0.7, 0.4]), ball(0.09, "#e98a78", [0.36, 0.92, 0.41], [1, 0.7, 0.4]));
    const arms = [-1, 1].map((s) => {
        const g = new THREE.Group();
        g.position.set(s * 0.5, 0.75, 0.05);
        g.add(roll([[0, 0, 0], [s * 0.28, -0.12, 0.12], [s * 0.45, 0.05, 0.3]], 0.085, stem), ball(0.12, stem, [s * 0.46, 0.09, 0.32]));
        body.add(g);
        return g;
    });
    return { root, body, mouths: [m], eyes, extra(t, s) {
        cap.rotation.z = Math.sin(t * 1.4) * 0.05;
        cap.position.y = 1.5 + s.open * 0.12;
        cap.scale.set(1 + s.low * 0.04, 1 - s.low * 0.08, 1 + s.low * 0.04);
        arms.forEach((g, i) => { g.rotation.z = (i ? 1 : -1) * (0.1 + s.high * 0.8); });
    } };
}

function tooth() {
    const root = new THREE.Group(), body = new THREE.Group();
    const skin = "#f3ecdc";
    root.add(body);
    /* A molar standing on its roots. */
    for (const [x, z] of [[-0.42, 0.16], [0.42, 0.16], [0, -0.3]]) {
        body.add(roll([[x * 1.12, 0.12, z * 1.1], [x * 1.05, 0.5, z], [x * 0.8, 0.95, z * 0.8]], 0.2, skin, 1.5));
    }
    body.add(ball(0.86, skin, [0, 1.32, 0], [1.04, 0.86, 0.84], undefined, 0.035));
    for (const [x, z, r] of [[-0.44, 0.22, 0.4], [0.44, 0.22, 0.4], [-0.4, -0.3, 0.38], [0.4, -0.3, 0.38]]) {
        const gold = x > 0 && z > 0;
        body.add(ball(r, gold ? clay("#e2a52e", { rough: 0.28, bump: 0.7 }) : skin, [x, 1.88, z], [1, 0.72, 1]));
    }
    const eyes = [-1, 1].map((s) => {
        const e = eye(s < 0 ? 0.2 : 0.16, skin, { pupil: s < 0 ? 0.4 : 0.5 });
        e.group.position.set(s * 0.28, 1.56, 0.66);
        body.add(e.group);
        return e;
    });
    body.add(ball(0.14, "#5a3a26", [-0.29, 1.85, 0.66], [1.6, 0.45, 0.6], [0, 0, 0.2]), ball(0.14, "#5a3a26", [0.29, 1.79, 0.68], [1.4, 0.45, 0.6], [0, 0, -0.05]));
    const m = mouth({ w: 0.3, h: 0.3, lip: "#d9b9a2", bottom: 4 });
    m.group.position.set(0, 1.0, 0.72);
    body.add(m.group);
    /* A fine moustache. */
    const tash = new THREE.Group();
    tash.position.set(0, 1.27, 0.8);
    for (const s of [-1, 1]) {
        tash.add(roll([[s * 0.03, 0, 0], [s * 0.24, -0.05, 0.02], [s * 0.42, 0.02, -0.08], [s * 0.5, 0.15, -0.13]], 0.095, "#5a3a26", 0.35));
    }
    body.add(tash);
    return { root, body, mouths: [m], eyes, extra(t, s) {
        tash.position.y = 1.27 + s.open * 0.1;
        tash.rotation.z = Math.sin(t * 5) * 0.05 * s.open;
    } };
}

function pickle() {
    const root = new THREE.Group(), body = new THREE.Group();
    const skin = "#5f8f35";
    root.add(...boots("#8a4a22", 0.24, 0.95), body);
    const trunk = turned([[0, 0.24], [0.38, 0.3], [0.54, 0.7], [0.57, 1.4], [0.55, 2.1], [0.4, 2.55], [0, 2.7]], skin, 0.05, 6);
    body.add(trunk);
    for (let i = 0; i < 26; i++) {
        const a = i * 2.4, y = 0.55 + (i / 26) * 1.95;
        const front = Math.cos(a) > 0.55 && y > 0.95 && y < 2.2;
        if (!front) {
            const r = y > 2.2 ? 0.44 : 0.55;
            body.add(ball(0.055 + 0.03 * hash(i, 1, 1), i % 3 ? "#7aa84a" : "#4c7a2b", [Math.sin(a) * r, y, Math.cos(a) * r], undefined, undefined, 0.05));
        }
    }
    body.add(roll([[0, 2.64, 0], [0.05, 2.82, 0], [0.2, 2.9, 0.02]], 0.07, "#3f6424", 0.8));
    const eyes = [-1, 1].map((s) => {
        const e = eye(0.15, skin, { droop: 0.2 });
        e.group.position.set(s * 0.2, 1.98, 0.46);
        body.add(e.group);
        body.add(mesh(new THREE.TorusGeometry(0.2, 0.034, 10, 32), "#1d1a22", [s * 0.215, 1.98, 0.56], [0, s * 0.12, 0]));
        return e;
    });
    body.add(roll([[-0.03, 2.01, 0.6], [0.03, 2.01, 0.6]], 0.03, "#1d1a22"));
    const m = mouth({ w: 0.29, h: 0.44, lip: "#41661f", teeth: 2 });
    m.group.position.set(0, 1.3, 0.55);
    body.add(m.group);
    const arms = [-1, 1].map((s) => {
        const g = new THREE.Group();
        g.position.set(s * 0.52, 1.25, 0.05);
        g.add(roll([[0, 0, 0], [s * 0.3, -0.2, 0.1], [s * 0.42, -0.48, 0.24]], 0.075, skin), ball(0.13, skin, [s * 0.43, -0.54, 0.26]));
        body.add(g);
        return g;
    });
    return { root, body, mouths: [m], eyes, extra(t, s) {
        body.rotation.z = Math.sin(t * 1.9) * 0.05;
        arms.forEach((g, i) => { g.rotation.z = (i ? 1 : -1) * (s.low * 0.9 + 0.05); });
    } };
}

function octo() {
    const root = new THREE.Group(), body = new THREE.Group();
    const skin = "#8a63b8";
    root.add(body);
    for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU + 0.5, c = Math.cos(a), s = Math.sin(a);
        body.add(roll([[c * 0.3, 0.42, s * 0.3], [c * 0.72, 0.14, s * 0.66], [c * 1.02, 0.12, s * 0.92], [c * 1.1, 0.3, s * 1.02]], 0.16, skin, 0.55));
    }
    body.add(ball(0.72, skin, [0, 0.98, 0], [1.02, 1.02, 0.96], undefined, 0.035));
    [[-0.42, 1.44, 0.2, 0.1], [0.5, 1.3, -0.12, 0.13], [0.2, 1.62, 0.16, 0.08], [-0.58, 1.12, -0.05, 0.08]].forEach(([x, y, z, r]) => body.add(ball(r, "#a883d2", [x, y, z])));
    const eyes = [[-0.33, 1.2, 0.56, 0.15], [0, 1.37, 0.55, 0.18], [0.33, 1.2, 0.56, 0.15]].map(([x, y, z, r]) => {
        const e = eye(r, skin, { white: "#fff3c4" });
        e.group.position.set(x, y, z);
        body.add(e.group);
        return e;
    });
    const m = mouth({ w: 0.36, h: 0.3, lip: "#64428f", teeth: 5, bottom: 4 });
    m.group.position.set(0, 0.78, 0.68);
    body.add(m.group);
    return { root, body, mouths: [m], eyes, extra(t, s) {
        body.scale.set(1 + s.low * 0.06, 1 - s.low * 0.08, 1 + s.low * 0.06);
    } };
}

export const CAST = [beet, snail, mushroom, tooth, pickle, octo];

/* ---------------------------------------------------------------- the set: a radio carved out of rock */

function rockRadio() {
    const g = new THREE.Group();
    const greys = ["#8d877f", "#7f7a74", "#98928a", "#86807a"];
    const stone = (i) => clay(greys[i % 4], { rough: 0.85, bump: 3.2 });
    /* Courses of blocks, stepping in towards the top. */
    let n = 0;
    [[3.7, 0], [3.7, 1], [3.6, 2], [3.3, 3], [2.5, 4]].forEach(([width, row]) => {
        const count = row === 4 ? 3 : row % 2 ? 4 : 5;
        const h = 0.76;
        for (let i = 0; i < count; i++) {
            const w = width / count;
            const b = block(w - 0.03, h - 0.03, 1.2, stone(n), 0.12, n * 3.1);
            b.position.set(-width / 2 + w * (i + 0.5), h * (row + 0.5), (hash(n, 2, 2) - 0.5) * 0.09);
            b.rotation.set(0, (hash(n, 5, 1) - 0.5) * 0.05, (hash(n, 7, 1) - 0.5) * 0.035);
            g.add(b);
            n++;
        }
    });
    /* Loudspeaker. */
    g.add(mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.18, 48), "#6d665f", [0, 2.25, 0.6], [Math.PI / 2, 0, 0]));
    g.add(mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.2, 48), clay("#26222a", { rough: 0.9 }), [0, 2.25, 0.62], [Math.PI / 2, 0, 0]));
    const bars = [-0.54, -0.27, 0, 0.27, 0.54].map((x) => {
        const l = Math.sqrt(0.8 * 0.8 - x * x) * 2 - 0.02;
        const b = block(0.1, l, 0.12, "#a59e95", 0.045, x);
        b.position.set(x, 2.25, 0.76);
        g.add(b);
        return b;
    });
    /* Lit dial and two knobs. */
    const glow = new THREE.MeshStandardMaterial({ color: "#5c4a2a", emissive: "#ffb43a", emissiveIntensity: 0, roughness: 0.5 });
    const dial = block(1.35, 0.42, 0.12, glow, 0.08);
    dial.position.set(0, 0.98, 0.62);
    g.add(dial);
    const needle = mesh(new THREE.BoxGeometry(0.045, 0.36, 0.05), "#d8402c", [0, 0.98, 0.7]);
    g.add(needle);
    const knobs = [-1.15, 1.15].map((x) => {
        const k = new THREE.Group();
        k.position.set(x, 0.98, 0.68);
        k.add(mesh(new THREE.CylinderGeometry(0.25, 0.29, 0.22, 26), "#c9b48c", [0, 0, 0], [Math.PI / 2, 0, 0]), mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), "#5b4a33", [0, 0.1, 0.12]));
        g.add(k);
        return k;
    });
    /* Antenna, moss and a crack. */
    const mast = new THREE.Group();
    mast.position.set(1.12, 3.72, -0.35);
    mast.rotation.z = -0.3;
    mast.add(mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.3, 12), "#5a5550", [0, 0.65, 0]), ball(0.13, "#d8402c", [0, 1.36, 0]));
    g.add(mast);
    [[-1.5, 3.08, 0.2, 0.26], [-1.25, 3.1, 0.42, 0.18], [1.62, 2.32, 0.4, 0.17], [-1.86, 1.5, 0.3, 0.16], [0.4, 3.84, 0.35, 0.22]].forEach(([x, y, z, r], i) => g.add(ball(r, i % 2 ? "#6f9a4a" : "#5d8640", [x, y, z], [1.25, 0.5, 1], undefined, 0.12)));
    g.add(roll([[1.5, 2.95, 0.6], [1.38, 2.72, 0.62], [1.46, 2.55, 0.62], [1.34, 2.38, 0.61]], 0.018, "#4b4640"));
    return { group: g, bars, glow, needle, knobs, mast };
}

/* ---------------------------------------------------------------- the world */

/* Where people stand: [x, y, z, size, turn]. The first is the singer. On a tall
 * screen they bunch up, so they can be bigger. */
const WIDE = [
    [-1.15, 0, 2.75, 1.12, 0.14],
    [3.8, 0, 1.75, 0.95, -0.34],
    [1.32, 0, 2.6, 0.93, -0.12],
    [-3.5, 0, 1.4, 1.1, 0.36],
    [2.35, 0, 0.55, 1.3, -0.2],
    [-0.8, 3.72, 0.05, 0.85, 0.12]
];
const TALL = [
    [-0.72, 0, 3.0, 1.1, 0.12],
    [0.72, 3.72, 0.1, 0.78, -0.1],
    [1.32, 0, 2.75, 0.92, -0.14],
    [-2.05, 1.5, 0.35, 1.02, 0.3],
    [2.2, 0, 0.6, 1.36, -0.24],
    [-0.85, 3.72, 0.05, 0.86, 0.12]
];

export function makeWorld(canvas, { onPick }) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power" });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, 1, 60);

    const sun = new THREE.DirectionalLight("#fff1dc", 3.0);
    sun.position.set(-6, 9, 8);
    sun.target.position.set(0, 1.4, 0.6);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -5, near: 2, far: 28 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 2.5;
    const sky = new THREE.HemisphereLight("#ffffff", "#c98a86", 1.35);
    scene.add(sun, sun.target, sky);

    /* Floor and wall are one flat color; only shadows show on them. */
    const shade = new THREE.ShadowMaterial({ color: "#5a1a24", opacity: 0.36 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), shade);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const radio = rockRadio();
    radio.group.position.set(0.1, 0, -0.75);
    radio.group.rotation.y = 0.05;
    scene.add(radio.group);

    /* Something for the back row to stand on, on tall screens. */
    const step = new THREE.Group();
    [[-2.15, 0.37, 1.7, 0.74], [-2.05, 1.11, 1.5, 0.74]].forEach(([x, y, w, h], i) => {
        const b = block(w, h, 1.5, clay(i ? "#98928a" : "#847d76", { rough: 0.85, bump: 3.2 }), 0.12, 20 + i);
        b.position.set(x, y, 0.3);
        b.rotation.y = i ? 0.12 : -0.05;
        step.add(b);
    });
    scene.add(step);

    const sprouts = new THREE.Group();
    scene.add(sprouts);
    const sproutClay = new THREE.MeshStandardMaterial({ roughness: 0.6, bumpMap: bumps(), bumpScale: 1.4 });
    [[-3.35, 2.5], [-3.15, 2.72], [3.4, 2.1], [3.6, 2.3], [0.45, 3.75], [0.68, 3.62], [-3.9, 0.7], [3.95, 0.45]].forEach(([x, z], i) => {
        const tall = i % 2 ? 0.17 : 0.27;
        sprouts.add(mesh(squish(new THREE.SphereGeometry(0.15, 22, 16), 0.01, 8, i), sproutClay, [x, tall * 0.75, z], [0, 0, (hash(i, 1, 9) - 0.5) * 0.4], [0.8, tall / 0.15, 0.8]));
    });
    [[-2.2, 3.35, 0.13], [2.9, 3.15, 0.17], [1.05, 3.95, 0.09], [-3.6, 1.9, 0.1]].forEach(([x, z, r], i) => sprouts.add(ball(r, i % 2 ? "#8d877f" : "#a29b92", [x, r * 0.6, z], [1.2, 0.75, 1], undefined, 0.08)));

    const band = CAST.map((build, i) => {
        const who = build();
        who.at = i;
        who.pose = { spot: null, from: null, t: 1 };
        who.seed = i * 1.7;
        who.blink = 1 + i * 0.7;
        who.open = 0;
        who.round = 0;
        who.sleep = 1;
        who.root.traverse((o) => { o.userData.who = i; });
        scene.add(who.root);
        return who;
    });

    let lead = -1;
    let SPOTS = WIDE;
    step.visible = false;
    const spotFor = (i) => {
        if (i === lead) {
            /* The octopus is little, so it gets a boost up front. */
            return i === 5 ? (SPOTS.big ||= [...SPOTS[0].slice(0, 3), SPOTS[0][3] * 1.35, SPOTS[0][4]]) : SPOTS[0];
        }
        /* The octopus stays small enough for the top of the radio; whoever leads
         * swaps places with the beet. */
        const at = SPOTS[i === 0 ? lead : i];
        /* ...but the beet is a big one: it never takes on a taller neighbor's size. */
        return i === 0 && at[3] > 0.88 ? (at.beet ||= [at[0], at[1], at[2], 0.88, at[4]]) : at;
    };
    function setLead(i, hop = true) {
        if (i === lead) {
            return;
        }
        lead = i;
        stand(hop);
    }
    function stand(hop) {
        for (const who of band) {
            const spot = spotFor(who.at);
            if (who.pose.spot !== spot) {
                const here = who.pose.spot && [who.root.position.x, who.root.position.y, who.root.position.z, who.root.scale.x, who.root.rotation.y];
                who.pose = { spot, from: hop && here ? here : spot, t: hop && here ? 0 : 1 };
            }
        }
    }

    /* A little jump, for being tapped. */
    function poke(i) {
        const { pose } = band[i];
        if (pose.t === 1) {
            band[i].pose = { spot: pose.spot, from: [...pose.spot], t: 0 };
            band[i].open = 1;
        }
    }

    function setColors({ wall, shadow, sprout }) {
        scene.background = new THREE.Color(wall);
        shade.color.set(shadow);
        sproutClay.color.set(sprout);
        sky.groundColor.set(wall);
    }

    /* For phones that can't keep up. */
    let ratio = 2;
    function lighten() {
        if (ratio === 2) {
            ratio = 1.25;
            sun.shadow.mapSize.set(1024, 1024);
            sun.shadow.map?.dispose();
            sun.shadow.map = null;
            resize();
        }
    }

    function resize() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) {
            return;
        }
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, ratio));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        /* Back away until the whole band fits, whatever the shape of the screen. */
        const tan = Math.tan(camera.fov * Math.PI / 360);
        const tall = camera.aspect < 1.05;
        if (SPOTS !== (tall ? TALL : WIDE)) {
            SPOTS = tall ? TALL : WIDE;
            step.visible = tall;
            if (lead >= 0) {
                stand(false);
            }
        }
        const far = Math.max((tall ? 3.5 : 3.75) / tan, (tall ? 3.0 : 5.1) / (tan * camera.aspect));
        /* A tall frame has the title below, a wide one has it across the feet. */
        const mid = V(tall ? 0.08 : 0.1, tall ? 2.35 : 1.75, 1);
        camera.position.set(0.55, mid.y + far * 0.17, mid.z + far * 0.985);
        camera.lookAt(mid);
        camera.updateProjectionMatrix();
    }

    const gaze = { x: 0, y: 0 };
    canvas.addEventListener("pointermove", (e) => {
        const b = canvas.getBoundingClientRect();
        gaze.x = ((e.clientX - b.left) / b.width) * 2 - 1;
        gaze.y = -(((e.clientY - b.top) / b.height) * 2 - 1);
    }, { passive: true });
    canvas.addEventListener("click", (e) => {
        const b = canvas.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -(((e.clientY - b.top) / b.height) * 2 - 1)), camera);
        const hit = ray.intersectObjects(band.map((w) => w.root), true)[0];
        onPick(hit ? hit.object.userData.who : -1);
    });

    const ease = (t) => t * t * (3 - 2 * t);
    let beat = 0;

    /* `music`: { low, voice, high, round } from 0 to 1. `talk`: only the lead has
     * anything to say. */
    function draw(t, dt, { awake, music, talk, tune }) {
        beat += (music.low - beat) * Math.min(1, dt * (music.low > beat ? 30 : 9));
        for (const who of band) {
            const isLead = who.at === lead;
            who.sleep += ((awake ? 0 : 1) - who.sleep) * Math.min(1, dt * 5);
            /* The lead sings the tune. The others come in on drums, harmony or sizzle. */
            const part = [music.voice, music.low, music.voice * 0.75, music.high, music.voice * 0.5 + music.low * 0.35, music.high * 0.6 + music.voice * 0.35][who.at];
            let want = isLead ? music.voice : talk ? 0 : part * 0.8;
            want = awake ? want : 0;
            who.open += (want - who.open) * Math.min(1, dt * (want > who.open ? 38 : 20));
            who.round += (music.round - who.round) * Math.min(1, dt * 14);
            /* Fast asleep, mouths hang open a crack and breathe. */
            const snore = who.sleep * (0.1 + 0.07 * Math.sin(t * 1.5 + who.seed));
            who.mouths.forEach((m) => m.set(Math.min(1, who.open + snore), who.round * (1 - who.sleep) + who.sleep * 0.6));

            who.blink -= dt;
            const wink = who.blink < 0 ? 1 - Math.abs(who.blink + 0.08) / 0.08 : 0;
            if (who.blink < -0.16) {
                who.blink = 1.6 + hash(t, who.at, 1) * 4;
            }
            const shut = Math.max(who.sleep, Math.max(0, wink));
            /* Everyone glances at the singer now and then. */
            const glance = !isLead && Math.sin(t * 0.35 + who.seed * 3) > 0.35;
            const [lx, ly] = glance ? [Math.sign(SPOTS[0][0] - who.root.position.x) * 0.9, -0.1] : [gaze.x, gaze.y * 0.8];
            who.gx = (who.gx || 0) + (lx - (who.gx || 0)) * Math.min(1, dt * 7);
            who.gy = (who.gy || 0) + (ly - (who.gy || 0)) * Math.min(1, dt * 7);
            who.eyes.forEach((e) => { e.close(shut); e.look(who.gx, who.gy); });

            const p = who.pose;
            p.t = Math.min(1, p.t + dt * 1.7);
            const k = ease(p.t);
            const mix = (j) => p.from[j] + (p.spot[j] - p.from[j]) * k;
            const arc = Math.sin(p.t * Math.PI) * (p.from === p.spot ? 0 : 1.1);
            const live = awake ? 1 : 0;
            const hop = live * beat * (isLead ? 0.1 : 0.16);
            who.root.position.set(mix(0), mix(1) + arc + hop, mix(2));
            who.root.scale.setScalar(mix(3));
            who.root.rotation.y = mix(4) + Math.sin(t * 0.9 + who.seed) * 0.04 * live;
            const breathe = Math.sin(t * (1.5 + 0.7 * live) + who.seed) * 0.012;
            who.body.scale.set(1 - breathe - who.open * 0.015, 1 + breathe + who.open * 0.035 - who.sleep * 0.03, 1 - breathe);
            who.body.rotation.z = Math.sin(t * 1.25 + who.seed) * 0.035 * live;
            who.body.rotation.x = who.sleep * 0.05 - who.open * 0.05;
            who.extra(t * (live ? 1 : 0.35), { low: beat * live, high: music.high * live, open: who.open });
        }
        radio.glow.emissiveIntensity += ((awake ? 0.95 + beat * 0.35 : 0) - radio.glow.emissiveIntensity) * Math.min(1, dt * 6);
        radio.bars.forEach((b, i) => { b.position.z = 0.76 + (awake ? beat * 0.09 * Math.cos((i - 2) * 0.7) : 0); });
        radio.needle.position.x += ((tune - 0.5) * 1.1 - radio.needle.position.x) * Math.min(1, dt * 5);
        radio.knobs.forEach((n, i) => { n.rotation.z = -radio.needle.position.x * (i ? 3 : -3); });
        radio.mast.rotation.z = -0.3 + Math.sin(t * 9) * 0.03 * beat;
        renderer.render(scene, camera);
    }

    return { setLead, setColors, poke, lighten, resize, draw, renderer, scene };
}
