/* Level 3: the backrooms. The provided room (models/backrooms.glb) is one square tile; the same tile is laid down on a grid
   around you and moved along as you walk, so it repeats into infinity. Walls are solid: a flat map of the tile (where the floor
   is, where the walls stand) is made from the model, and it wraps around the same way the tiles do. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const HEIGHT_K = 0.4;            // the model's room is 8.7 m tall; squashed to this fraction so the ceiling feels like an office's (1 = as modelled)
const EYE = 1.6, RADIUS = 0.4, SPEED = 3.2, CELL = 0.1, RANGE = 2;     // RANGE: tiles drawn each way around you

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
const inFrame = window !== window.parent;
renderer.setPixelRatio(inFrame ? 0.6 : Math.min(devicePixelRatio, 1.5));          // (on a laptop screen it is drawn small and chunky, like the rooms there)
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8a8450); scene.fog = new THREE.Fog(0x8a8450, 8, 52);
const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 120);
const amb = new THREE.HemisphereLight(0xfff2b0, 0x7a7040, 2.1); scene.add(amb);
const lamp = new THREE.PointLight(0xfff0b0, 5, 12, 1.6); scene.add(lamp);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

let gltf;
try { gltf = await new GLTFLoader().loadAsync('./models/backrooms.glb'); }
catch (e) { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;left:0;right:0;top:45%;text-align:center;font:16px Georgia,serif;color:#2a2610">The backrooms model could not be loaded (models/backrooms.glb).</p>'); throw e; }
const tile = gltf.scene; tile.scale.y *= HEIGHT_K; tile.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(tile);
const P = 2 * 11.876;            // the tile's width: the model's cube is 11.876 either side of the middle
tile.traverse(o => { if (o.isMesh) { const m = o.material; m.side = THREE.DoubleSide; if (m.map) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.28; } } });

/* ---- the flat map: which cells of the tile you can stand in ---- */
const N = Math.round(P / CELL), free = new Uint8Array(N * N).fill(0), wall = new Uint8Array(N * N);
const toCell = v => (v + P / 2) / CELL;
const v3 = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function trisOf(mesh, fn) {
    const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) { for (let k = 0; k < 3; k++) v3[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld); fn(v3[0], v3[1], v3[2]); }
}
const meshes = []; tile.traverse(o => { if (o.isMesh) meshes.push(o); });
const floorMesh = meshes.find(m => m.material.name === 'Material.002'), wallsMesh = meshes.find(m => m.material.name === 'Material');
function fillTri(a, b, c, out) {
    const x0 = Math.max(0, Math.floor(toCell(Math.min(a.x, b.x, c.x)))), x1 = Math.min(N - 1, Math.ceil(toCell(Math.max(a.x, b.x, c.x))));
    const z0 = Math.max(0, Math.floor(toCell(Math.min(a.z, b.z, c.z)))), z1 = Math.min(N - 1, Math.ceil(toCell(Math.max(a.z, b.z, c.z))));
    const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-9) return;
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const px = (ix + 0.5) * CELL - P / 2, pz = (iz + 0.5) * CELL - P / 2;
        const l1 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d, l2 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d, l3 = 1 - l1 - l2;
        if (l1 >= -0.001 && l2 >= -0.001 && l3 >= -0.001) out[iz * N + ix] = 1;
    }
}
if (floorMesh) trisOf(floorMesh, (a, b, c) => fillTri(a, b, c, free));
function stamp(x, z) {                                                   // a wall edge: blocks the cells within a few centimetres
    const cx = toCell(x), cz = toCell(z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const ix = Math.floor(cx) + dx, iz = Math.floor(cz) + dz; if (ix >= 0 && iz >= 0 && ix < N && iz < N) wall[iz * N + ix] = 1; }
}
const seg = (a, b) => { const L = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(L / (CELL * 0.5))); for (let s = 0; s <= steps; s++) stamp(a.x + (b.x - a.x) * s / steps, a.z + (b.z - a.z) * s / steps); };
if (wallsMesh) trisOf(wallsMesh, (a, b, c) => {
    const lo = Math.min(a.y, b.y, c.y), hi = Math.max(a.y, b.y, c.y);
    if (hi < 0.5 || lo > 1.7) return;                                    // (only walls that reach the height of a person)
    const ny = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    if (ny > 0.02) return;                                               // (a flat-lying piece is not a wall)
    seg(a, b); seg(b, c); seg(c, a);
});
const wrap = v => ((v + P / 2) % P + P) % P;
function blocked(x, z) {
    const ix = Math.floor(wrap(x) / CELL), iz = Math.floor(wrap(z) / CELL);
    return !free[iz * N + ix] || wall[iz * N + ix] === 1;
}
const ring = []; for (let k = 0; k < 8; k++) ring.push([Math.cos(k * Math.PI / 4) * RADIUS, Math.sin(k * Math.PI / 4) * RADIUS]);
const clear = (x, z) => { if (blocked(x, z)) return false; for (const [dx, dz] of ring) if (blocked(x + dx, z + dz)) return false; return true; };

/* ---- the tiles, laid out around you ---- */
const group = new THREE.Group(); scene.add(group);
const tiles = [];
for (let j = -RANGE; j <= RANGE; j++) for (let i = -RANGE; i <= RANGE; i++) { const t = tile.clone(true); t.userData.ij = [i, j]; group.add(t); tiles.push(t); }
let tcx = 1e9, tcz = 1e9;
function layTiles(px, pz) {
    const cx = Math.round(px / P), cz = Math.round(pz / P); if (cx === tcx && cz === tcz) return; tcx = cx; tcz = cz;
    for (const t of tiles) t.position.set((cx + t.userData.ij[0]) * P, 0, (cz + t.userData.ij[1]) * P);
}

/* ---- you ---- */
const me = { x: 0, z: 0, yaw: 0, pitch: 0 };
find: for (let r = 0; r < 12; r += 0.4) for (let a = 0; a < 6.3; a += 0.4) { const x = Math.cos(a) * r, z = Math.sin(a) * r; if (clear(x, z)) { me.x = x; me.z = z; break find; } }
const keys = new Set(), touch = { move: null, look: null };
addEventListener('keydown', e => { keys.add(e.code); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let drag = null;
canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') { const side = e.clientX < innerWidth / 2 ? 'move' : 'look'; if (!touch[side]) touch[side] = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, lx: e.clientX, ly: e.clientY }; canvas.setPointerCapture(e.pointerId); return; }
    drag = e.pointerId; canvas.setPointerCapture(e.pointerId);
    try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* dragging still works */ }
});
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') { for (const s of ['move', 'look']) { const t = touch[s]; if (t && t.id === e.pointerId) { t.dx = e.clientX - t.x; t.dy = e.clientY - t.y; if (s === 'look') { look((e.clientX - t.lx) * 1.4, (e.clientY - t.ly) * 1.4); t.lx = e.clientX; t.ly = e.clientY; } } } return; }
    if (document.pointerLockElement === canvas || drag === e.pointerId) look(e.movementX, e.movementY);
});
const endP = e => { for (const s of ['move', 'look']) if (touch[s]?.id === e.pointerId) touch[s] = null; if (drag === e.pointerId) drag = null; };
canvas.addEventListener('pointerup', endP); canvas.addEventListener('pointercancel', endP);
function look(dx, dy) { me.yaw -= dx * 0.0024; me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - dy * 0.0024)); }

let last = performance.now(), flick = 0;
function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD')) s += 1; if (keys.has('KeyA')) s -= 1;
    if (keys.has('ArrowLeft')) me.yaw += 1.8 * dt; if (keys.has('ArrowRight')) me.yaw -= 1.8 * dt;
    if (touch.move) { const k = 60; f += Math.max(-1, Math.min(1, -touch.move.dy / k)); s += Math.max(-1, Math.min(1, touch.move.dx / k)); }
    const L = Math.hypot(f, s); if (L > 1) { f /= L; s /= L; }
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    const dx = (fx * f + rx * s) * SPEED * dt, dz = (fz * f + rz * s) * SPEED * dt;
    if (clear(me.x + dx, me.z)) me.x += dx;                              // (each direction on its own, so you slide along a wall)
    if (clear(me.x, me.z + dz)) me.z += dz;
    layTiles(me.x, me.z);
    camera.position.set(me.x, EYE, me.z); camera.rotation.set(me.pitch, me.yaw, 0, 'YXZ');
    lamp.position.set(me.x, 2.6, me.z);
    flick += dt; amb.intensity = 2.1 + Math.sin(flick * 53) * 0.03 + (Math.random() < 0.004 ? -0.5 : 0);        // (the lights hum, and now and then stutter)
    renderer.render(scene, camera);
}
requestAnimationFrame(frame);
window.__br = { me, clear, blocked, P, tile, camera, renderer, scene };
