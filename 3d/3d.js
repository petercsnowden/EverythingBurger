import { createGamepad } from './gamepad.js';
import { getPads, HUB } from './padhub.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyDomeGradient } from './skygradient.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RAIL_PATHS } from './rails.js';
import { createPerf, TIERS } from './perf.js';
import { sfx } from './sounds.js';
import { nightAt } from './weather.js';
import { faceSvg } from './welcome.js';

/* The laptop in the bedroom shows the website, and the website has a link into this 3D page. Run inside that laptop it is a second
   copy of the world: it runs in the light (low-memory) mode, does not join multiplayer, and the room outside pauses while the laptop is open. */
/* Level 3: a room that is two laptop screens deep is the backrooms instead (the same check is in 3d.html; this copy is the one that cannot be skipped). */
(() => { try { let d = 0, w = window; while (w !== w.parent && d < 10) { d++; w = w.parent; } if (d >= 2 && !/[?&]noback/.test(location.search)) location.replace('backrooms.html'); } catch { /* stay here */ } })();
const insideLaptop = (() => { try { return window.self !== window.top && !!window.parent.document.getElementById('laptop-ui'); } catch { return false; } })();

/* The room is drawn with ordinary real-time rendering. The path tracer is only loaded and run
   when you press "Take photo", so walking around costs nothing extra and the page starts fast. */

/* ------------------------------------------------------------------ config */
/* Two worlds share this file: the bedroom (3d.html) and the museum (museum.html).
   Each page picks its world with <body data-world="room"> or <body data-world="museum">. */
const IS_MUSEUM = document.body.dataset.world === 'museum';
const MUSEUM = {
    model: './models/museum.glb',
    spawn: { x: -56, y: 5.69, z: 5.0, yaw: 0 },       // where you arrive: just inside the museum's "My bedroom" door, facing into the gallery (y = the floor; yaw 0 faces -z)
    viewDistance: 6000,        // how far the camera can see (the dome skybox is about 3,500 m away)
    skyGlow: 1.0,              // brightness of the emissive dome (raise it for a brighter sky and brighter photos)
    lightDivisor: 2400,        // the model's point lights are exported in candela and are far too strong for this renderer; this divides them down
    fill: 0.6,                 // soft ambient fill for the live view (photos light the scene properly instead)
    blocks: /^block[1-6]$/i,   // the six stacked blocks that get physics
    blockMass: 30,             // kg each
    bullseye: { x: -38.3, y: 17.8, z: -9.5, nx: -1, nz: 0, r: 0.6 },            // the sketched orange bullseye near the top of the green-domed tower (nx, nz: which way its wall faces). Shoot it to start the fish.
    mirror: { x: -57.25, z: -1.55, yaw: 1.13 },        // the mirror leaning on the north end of the tie rack (yaw: the way its glass faces)
    tieRack: { x: -57.0, z: 0.0, yaw: Math.PI / 2, scale: 0.36 },     // the tie rack on the walkway just ahead of where you arrive (yaw: which way it faces; its front is where you stand to browse)
    jenga: { x: -34.9, z: -9.45, floorY: -4.6, layers: 18, L: 0.66, W: 0.22, H: 0.13, mass: 8 },     // the Jenga tower in the lower gallery's east room (floorY = that room's floor)
    boundary: 'barrier',       // the invisible wall that keeps you inside the structure
    door: { x: -56, z: 7.08, y: 5.69, range: 2.6 },   // the "My bedroom" door: walk up to it (within this many metres) and look at it to go back
    fallLimit: 32,             // fall this far below the start and you are put back (it used to be 12, which caught people standing on the lower floors)
    potatoDoor: { x: -18.95, y: 5.69, z: -10.995, yaw: -Math.PI / 2, range: 4, bare: true },     // the doorway to the hot-potato game: the blue box on the east tower, at the end of the bridge, with a black door drawn inside it like the bedroom door (z is the middle of the blue box; yaw: -90 degrees faces west, back down the bridge)
    pvpButton: { x: -45.5, y: -3.5, z: -1.0, scale: 0.2, yaw: 0 },     // the red PvP button: in the middle of the lower platform at the bottom of the stairs (y = that floor)
    respawn: { x: -56, y: 17, z: -3.4, yaw: 0 },     // where you reappear: in the air just south of the west gable tower, facing its roof; run forward and you drop onto the lower edge of the roof (stand still and you land on the platform)
};
const ROOM_DOOR = { x: 2.72, z: 2.0, range: 1.5 };   // the bedroom door (centre of its frame in the +z wall)
const EYE_ABOVE_FEET = 1.41;     // eye height over the floor in the museum (the bedroom uses EYE_HEIGHT)
const MODEL_URL = IS_MUSEUM ? MUSEUM.model : './models/room.glb';
const BED = { minX: 3.6, maxX: 4.65, minZ: -1.95, maxZ: 0.1 };   // the mattress's footprint (bedroom): landing on it bounces
const EYE_HEIGHT = 1.6;          // metres above the model's lowest point (see floorY)
const CHAIRS = [                 // nodes in the .glb that become rigid bodies (mass in kg)
    { name: 'Chair',   mass: 10 },   // wicker armchair by the door
    { name: 'chair_a', mass: 8 },    // desk chair with the blanket
];
const CEILING_Y = 2.39;        // underside of the ceiling in this model (metres)
const WALK_SPEED = IS_MUSEUM ? 3.8 : 1.8;   // m/s: a stroll in the bedroom, a brisk walk through the big museum
const KNEEL_DROP = 0.65;         // metres the eyes drop while Shift is held (1.6 m standing -> about 0.95 m kneeling)
const KNEEL_SPEED = 0.55;        // walking speed multiplier while kneeling
let lookSens = 1;                // (the arena has a Sensitivity panel in place of the camera settings)
const LOOK_SPEED = 0.0024;       // radians per pixel (divided by the zoom, so aiming stays fine)
const BASE_FOV = 70;
const ZOOM_MAX = 8;              // the most you can zoom in (4 = 4x). Raise this number to zoom in further.

/* While a photo develops, the ray tracer keeps adding work until each screen frame takes about this long (milliseconds).
   Higher = the photo finishes sooner but the page feels less smooth meanwhile (30 is about 33 fps). */
const PHOTO_FRAME_MS = 30;

/* Photo quality: output scale, how many samples to gather, and how deep the light paths go. */
const QUALITIES = [
    { name: 'low',    scale: 0.5,  samples: 40,  bounces: 4, transmissive: 6  },
    { name: 'high',   scale: 1.0,  samples: 100, bounces: 8, transmissive: 10 },
];

/* Lighting. The room is lit by the ceiling fan's light fixture, by sunshine through the window
   on the -x wall, and by a soft sky. Tweak these to taste. */
const FAN_LIGHT = {
    color: 0xffe3bd,
    intensity: 300,          // luminance of the panel (the fixture is small, so this looks big)
    size: 0.30,              // metres, square panel under the fan
    glow: 4,                 // emissive strength of the visible bowl (kept modest: less noise in photos)
};
const SUN = {
    color: 0xffa04a,         // deep warm amber
    intensity: 34,
    softness: 1.3,           // degrees: apparent size of the sun disc. Bigger = softer stripe edges (the real sun is about 0.5)
    elevation: 17.25,           // degrees above the horizon. The blinds are tilted shut against a high sun, so a
                             // low, late-afternoon sun is what slips through the slats (about 20 degrees or less). Swinging the azimuth makes the sun steeper as the blinds see it, so the
                             // elevation is a little lower to keep that same slat angle.
    azimuth: -10,            // degrees; 0 = straight in from the window (+x), negative swings toward -z, the collage wall
    aimAt: [3.0, 0.65, -0.85], // the point in the room the sun points at (also centres the live-view shadow map)
    distance: 30,
};
/* Halation: the warm red-orange glow film shows around very bright spots (the window, the fan bowl, sun on
   the bed). It is baked into every photo. threshold = how bright something must be to glow (0-1, lower = more
   glows), strength = how strong the glow is (0 turns it off). */
const HALATION = { threshold: 0.78, strength: 0.75 };
/* Aperture (photos only). The lens opening: a smaller f-number = wider opening = shallower focus = softer background.
   The slider in the camera panel (C) glides smoothly from F_WIDE to F_NARROW, and its last stretch is pin-sharp
   (no blur). The photo focuses on whatever the crosshair points at when you press the button (or the distance you set
   with the focus buttons). Add ?blur=0..1 to the page address to start at a position (1+ = pin-sharp). */
const LENS_AT_F1 = 336;                       // lens opening (mm) at f/1 -> f/2.8 is 120 mm
const F_WIDE = 1.4, F_NARROW = 22;
const APERTURE_MAX = 1.1;                     // slider range: 0 ... 1 is F_WIDE ... F_NARROW, above 1 is pin-sharp
const fNumber = t => F_WIDE * Math.pow(F_NARROW / F_WIDE, Math.min(t, 1));
const apertureName = t => t > 1 ? 'pin-sharp' : `f/${fNumber(t).toFixed(fNumber(t) < 10 ? 1 : 0)}`;
const apertureLens = t => t > 1 ? 0 : LENS_AT_F1 / fNumber(t);
const DEFAULT_APERTURE = APERTURE_MAX;     // deep focus: pin-sharp, everything in focus (the slider in the Camera panel still lets you blur the background)
/* ISO: brightness of PHOTOS (400 = normal; the live view is not affected) and the film grain baked into them
   (GRAIN_PER_STOP brightness levels of grain for every doubling above 400). The slider glides from ISO 100 to 6400. */
const ISO_MIN = 100, ISO_MAX = 6400, ISO_BASE = 400;
const ISO_STOPS = Math.log2(ISO_MAX / ISO_MIN);               // slider range, in doublings above ISO_MIN
const DEFAULT_ISO = Math.log2(ISO_BASE / ISO_MIN);
const isoValue = st => ISO_MIN * Math.pow(2, st);
const GRAIN_PER_STOP = 7;
const BOKEH = { blades: 0, rotation: 0 };   // blades: 0 = round bokeh; 5-8 = polygon-shaped bokeh like a real aperture
const DOF_SAMPLE_BOOST = 1.3;
// How blurry things look depends on how far away you focus: the same lens blurs far less when focused 20 m away
// than 2 m away. In the bedroom that's fine, but in the big museum it would make the blur vanish, so there the lens
// opening grows with the focus distance (relative to DOF_REF_DISTANCE) to keep the same look at any distance.
// (Add ?dofscale=1 to the page address to try this in the bedroom too.)
const DOF_REF_DISTANCE = 2;
const DOF_SCALES_WITH_DISTANCE = IS_MUSEUM || new URLSearchParams(location.search).has('dofscale');               // blur makes the picture noisier, so gather a few more samples when it's on

/* Denoiser for photos (see denoise.js). It runs on every photo. strength: 0.5 gentle ... 2 heavy. keepGrain: how much
   of the original grain stays in, so the picture doesn't look plastic. (Add ?denoise=0 to the page address to switch
   it off for testing.) */
const DENOISE = { strength: 1.2, keepGrain: 0.1 };
const SKY = { top: '#a9cfec', bottom: '#f6ddb0', intensity: 0.55 };
const SHADOWS = true;            // sun shadows in the live view (the photo always has real shadows)

/* ------------------------------------------------------------------ helpers */
const $ = id => document.getElementById(id);
const canvas = $('stage');
const params = new URLSearchParams(location.search);
const POTATO = IS_MUSEUM && params.has('potato') && !params.has('pvp');      // the hot-potato game: the museum seen from above, in its own room
const PVP = IS_MUSEUM && params.has('pvp') && !POTATO;            // the PvP arena: a copy of the museum in its own room, with hearts and rounds
const ARENA = PVP || POTATO;                      // (both the arena and hot potato use the fast PvP movement: sprint, jump, wall jump, rail slides)
// An iPad can pass for a Mac, so it is spotted by its touch screen. It always gets the touch controls, even with a keyboard or trackpad attached (Safari on an iPad cannot capture the mouse, and with a trackpad the iPad stops saying it is "coarse"):
// the keyboard still walks and works the shortcuts, and a trackpad or mouse drags to look.
const XBOX = /Xbox/i.test(navigator.userAgent) || new URLSearchParams(location.search).has('xbox');      // (the Xbox's own browser: played with the controller, so the controller code does the work; the console is not very strong, so it gets the lighter models)
const iPadOS = navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent);
const isTouch = params.has('touch') || iPadOS || matchMedia('(pointer: coarse)').matches;      // (?touch pretends to be a phone, for testing on a computer)
if (isTouch) document.body.classList.add('touch');
// Phones and tablets (an iPad can pass for a Mac, so it is spotted by its touch screen) get the "lite" models: the same rooms with smaller pictures on the walls, so they fit in the device's graphics memory.
/* A device that has run out of memory (the page crashed or reloaded itself while loading, the graphics memory ran out, or the browser threw an out-of-memory error)
   is remembered, and from then on gets the lightest setting automatically: ?hd ignores that, and ?resetquality forgets it. */
let LOWMEM = false;
try {
    for (const k of ['eb_lowmem', 'eb_ultra', 'eb_open']) localStorage.removeItem(k);      // (older versions remembered this for good, and the guess could be wrong: it is now only remembered for this tab)
    if (params.has('resetquality')) { sessionStorage.removeItem('eb_lowmem'); sessionStorage.removeItem('eb_ultra'); }
    LOWMEM = sessionStorage.getItem('eb_lowmem') === '1';
} catch { /* storage unavailable: no memory of it */ }
function lowMemory(why) {                     // out of memory: start again, once, in the lightest setting, and remember that on this device
    if (params.has('hd')) return false;
    if (LOWMEM && LITE_NOW()) return false;
    try { sessionStorage.setItem('eb_lowmem', '1'); sessionStorage.setItem('eb_ultra', '1'); sessionStorage.setItem('eb_lowmsg', '1'); } catch { /* fine */ }
    console.warn('low memory (' + why + '): reloading in the lightest setting');
    setTimeout(() => location.reload(), 400);
    return true;
}
const OOM_TEXT = /out of memory|memory allocation|allocation failed|invalid array length|array buffer allocation|insufficient memory/i;
addEventListener('error', e => { if (OOM_TEXT.test(String(e.message || ''))) lowMemory('error'); });
addEventListener('unhandledrejection', e => { if (OOM_TEXT.test(String(e.reason?.message ?? e.reason ?? ''))) lowMemory('rejection'); });
const LITE = (isTouch || iPadOS || XBOX || insideLaptop || LOWMEM || params.has('lite')) && !params.has('hd');
const LITE_NOW = () => LITE;
const COUCH_PHONE = params.has('couch') && (isTouch || iPadOS);          // couch play on a phone or an iPad: no weather and no music (less memory); the sound effects stay
const CRUMB_KEY = 'eb_crumb' + (params.get('pad') ?? (params.has('follow') ? 'f' : ''));          // (couch play: every player's page keeps its own note; they share one tab's storage)
const FOLLOW = params.has('follow');                 // couch play: a player who is only steered here, their picture shown on the first player's page: nothing is drawn
/* A device that gets its page killed shortly after starting (not enough memory) is switched to the lightest setting by itself, for this visit only. Other devices keep the normal setting. */
try {
    const prev = sessionStorage.getItem(CRUMB_KEY), up = prev ? parseInt(prev, 10) : NaN;
    if (prev && up < 150 && !params.has('hd')) { sessionStorage.setItem('eb_ultra', '1'); sessionStorage.setItem('eb_lowmsg', '1'); }
} catch { /* fine */ }
let ULTRA = false;           // the lightest setting: tiny pictures, no view out of the window. Used automatically on a device that has already run out of graphics memory once.
try { ULTRA = LITE && (params.has('ultra') || POTATO || LOWMEM || XBOX || sessionStorage.getItem('eb_ultra') === '1') && !params.has('lite'); } catch { /* fine */ }
const modelUrl = u => LITE ? u.replace(/\.glb$/, ULTRA ? '-ultra.glb' : '-lite.glb') : u;
if (isTouch || iPadOS) {                                    // no pinch-zoom or double-tap zoom of the whole page (the picture and the buttons together); iPhones and iPads need the gesture events stopped by hand
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
    document.documentElement.style.touchAction = 'manipulation';
}
let perfScale = 1;                                  // the automatic quality control (perf.js) lowers this on a slow computer
const pixelRatio = () => insideLaptop ? 0.6 : Math.max(0.5, (LITE ? Math.max(1, Math.min(devicePixelRatio, ULTRA ? 1 : 1.25, Math.sqrt((ULTRA ? 0.9e6 : 1.6e6) / Math.max(1, innerWidth * innerHeight)))) : Math.min(devicePixelRatio, 2)) * perfScale);      // (a phone or tablet never draws more than about 1.6 million pixels; a world on a laptop screen is always drawn small and chunky)      // (never more than about 2.4 million pixels on a phone or tablet)
// Touch settings the player can change (the "More" menu): left-handed layout and how fast the right thumb turns the view.
const touchPrefs = { lefty: false, look: 1 };
try { Object.assign(touchPrefs, JSON.parse(localStorage.getItem('eb_touch') || '{}')); } catch { /* fine */ }
if (touchPrefs.lefty) document.body.classList.add('lefty');
const saveTouchPrefs = () => { try { localStorage.setItem('eb_touch', JSON.stringify(touchPrefs)); } catch { /* fine */ } document.body.classList.toggle('lefty', !!touchPrefs.lefty); };
let toastEl = null, toastTimer = 0;
function toast(text, ms = 2200) {                      // a small message at the top (read out by screen readers too)
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); document.body.append(toastEl); }
    toastEl.classList.remove('tag'); toastEl.textContent = text; toastEl.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms);
}
function toastTag(url, ms = 2400) {          // the toast for a name-tag change: just the tag, drawn the way it will float above your head
    toast('', ms);
    toastEl.classList.add('tag'); toastEl.textContent = '';
    const img = new Image(); img.src = url; img.alt = 'Your name tag'; img.style.cssText = 'display:block;width:min(300px,70vw);height:auto;margin:0 auto';
    toastEl.append(img);
}

// The blur / denoise / focus controls are created here if a page's HTML doesn't have them yet, so an older
// museum.html (or any other page using this script) still gets them.
(function ensureHudControls() {
    const row = document.querySelector('#hud .hud-btns');
    if (!row) return;
    const mk = (tag, id, text) => { const e = document.createElement(tag); e.id = id; if (tag === 'button') e.type = 'button'; if (text) e.textContent = text; return e; };
    let ref = $('quality');
    const put = el => { if (ref) ref.after(el); else row.append(el); ref = el; };
    if (!$('aperture')) put(mk('button', 'aperture', 'Camera'));
    if (!$('focus-group')) {
        const g = mk('div', 'focus-group');
        g.className = 'zoom focus hidden';
        g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Photo focus distance');
        g.append(mk('button', 'focus-near', 'Near'), mk('button', 'focus-val', 'Focus: auto'), mk('button', 'focus-far', 'Far'));
        const pb = $('photo-btn');
        if (pb) pb.before(g); else row.append(g);
    }
})();

function fatal(msg) {
    $('loader').classList.add('hidden');
    $('fatal-text').textContent = msg;
    $('fatal').classList.remove('hidden');
}

// The screen starts black and fades in; leaving through the door fades back to black before the next page loads.
requestAnimationFrame(() => $('fade')?.classList.remove('on'));
let doorTo = null, doorNear = false;      // doorNear: standing at the door and looking at it (the Leave button only shows then)
/* Known good places to land in the arena (flat floor, open all round, a way out). The respawn picks a random place near the fight, but only a place that passes arenaLandingOk; if none does, one of these. */
const ARENA_SPOTS = [[-42, 5.68, -9], [-56, 5.68, -5], [-50, 5.68, -9], [-56, 5.68, 3], [-42, -3.52, 3], [-48, -3.52, -5], [-48, -3.52, 1], [-56, 5.68, -2], [-52, 5.68, -8], [-48, 5.68, -10], [-44, 5.68, -10], [-48, -3.52, -4], [-46, -3.52, -2], [-44, -3.52, 0], [-44, -3.52, -4], [-42, -3.52, -3], [-36, -0.08, -4], [-32, -0.08, -6]];
function arenaLandingOk(x, gy, z) {                       // flat solid floor under and around the spot, and from there you can walk a good way (not a ledge, a wall top, or a closed pocket)
    const down = (px, py, pz, d) => phys.castSurface({ x: px, y: py, z: pz }, { x: 0, y: -1, z: 0 }, d);
    let ok = 0;
    for (const [dx, dz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) { const h = down(x + dx, gy + 1.2, z + dz, 2); if (h?.normal && h.normal.y > 0.7 && Math.abs(h.point.y - gy) < 0.4) ok++; }
    if (ok < 8) return false;
    const S = 0.6, seen = new Set(['0,0']), q = [[0, 0, gy]]; let head = 0, far = 0;
    while (head < q.length && q.length < 700) {
        const [i, j, y] = q[head++];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = i + di, nj = j + dj, k = ni + ',' + nj; if (seen.has(k)) continue;
            const w = phys.castSurface({ x: x + i * S, y: y + 0.5, z: z + j * S }, { x: di, y: 0, z: dj }, S + 0.25); if (w?.normal && Math.abs(w.normal.y) < 0.6) continue;
            const h = down(x + ni * S, y + 0.7, z + nj * S, 1.6); if (!h?.normal || h.normal.y < 0.7 || h.point.y - y > 0.55) continue;
            seen.add(k); q.push([ni, nj, h.point.y]); far = Math.max(far, Math.hypot(ni, nj) * S);
        }
    }
    return q.length >= 400 && far >= 10;
}
function pickArenaSpawn() {                              // somewhere a few metres up, a fair way from the other players (but near them: that's where the fight is)
    const sp = MUSEUM.spawn, others = mp?.others?.() ?? [];
    if (phys && others.length) {
        for (let tries = 0; tries < 60; tries++) {
            const o = others[Math.floor(Math.random() * others.length)];
            const ang = Math.random() * Math.PI * 2, d = 9 + Math.random() * 14;
            const x = o.x + Math.cos(ang) * d, z = o.z + Math.sin(ang) * d;
            if (others.some(q => Math.hypot(q.x - x, q.z - z) < 7)) continue;                   // not right next to anybody
            const top = phys.castSurface({ x, y: o.y + 60, z }, { x: 0, y: -1, z: 0 }, 140);       // (the highest solid thing there, so a spot inside a tower or under a roof is never picked)
            const gy = top?.point ? top.point.y : -Infinity;
            if (!Number.isFinite(gy) || gy > o.y + 6 || gy < o.y - 6) continue;                   // (no floor there, or a different storey)
            if (phys.castSurface({ x, y: gy + 0.4, z }, { x: 0, y: 1, z: 0 }, 60)) continue;      // (something overhead: it is indoors)
            let open = 0; for (let k = 0; k < 8; k++) { const a8 = k * Math.PI / 4, h8 = phys.castSurface({ x, y: gy + 1.2, z }, { x: Math.cos(a8), y: 0, z: Math.sin(a8) }, 6); if (!h8) open++; }
            if (open < 3) continue;                                                                // (boxed in: a shaft, a pit or a small room)
            if (phys.barrierBetween(o.x, o.y, o.z, x, gy + 1, z)) continue;                    // (outside the museum)
            if (gy < -4.5 || !arenaLandingOk(x, gy, z)) continue;                                   // (below the museum, on a ledge or a wall top, or a pocket you cannot walk out of)
            return { x, z, y: gy + 4 };
        }
        const far = ARENA_SPOTS.map(p => ({ p, d: Math.min(...others.map(q => Math.hypot(q.x - p[0], q.z - p[2]))) })).filter(e => e.d > 6).sort((a, b) => b.d - a.d).slice(0, 5);      // (nothing good found: one of the known-good floor spots, a fair way from everybody)
        if (far.length) { const e = far[Math.floor(Math.random() * far.length)].p; return { x: e[0] + (Math.random() - 0.5), z: e[2] + (Math.random() - 0.5), y: e[1] + 3 }; }
    }
    return { x: sp.x + (Math.random() - 0.5) * 2.4, z: sp.z - Math.random() * 1.2, y: sp.y + 3 };
}
function onOperatorForce(m) {                            // the operator moved me (they held me, put me somewhere, or let go)
    if (operator?.active || PVP) return;
    const was = !!heldByOp;
    if (m.spawn) {                                      // "back to your spawn point"
        heldByOp = null; keys.clear(); slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; phys?.setVy?.(0);
        placeStart(); phys?.teleportPlayer(player.pos.x, player.pos.z, player.pos.y - (IS_MUSEUM ? EYE_ABOVE_FEET : EYE_HEIGHT));
        toast('Sent back to the start', 1800); return;
    }
    if (m.p && !m.hold && !was) toast('The operator brought you over', 1800);
    if (m.p) { player.pos.set(m.p[0], m.p[1], m.p[2]); phys?.teleportPlayer(m.p[0], m.p[2], m.p[1] - EYE_ABOVE_FEET); }
    if (m.hold) { if (!was) { keys.clear(); slide = null; toast('You were picked up!', 1500); } heldByOp = { until: performance.now() + 1800 }; }
    else {
        heldByOp = null;
        if (m.v) { drift.x = m.v[0]; drift.z = m.v[2]; drift.t = 0; phys?.setVy?.(m.v[1]); }
    }
}
/* Safety net: if somebody ever ends up shut in a small closed space (every way around them, and above, is close) and stays near the same spot for a while, put them back in the arena. */
let stuckT = 0, stuckAnchor = null, stuckCheck = 0;
function checkStuckInArena(dt) {
    if (!PVP || !phys || !entered || pvpDead || slide || operator?.active) { stuckT = 0; return; }
    stuckCheck -= dt; if (stuckCheck > 0) return; stuckCheck = 0.5;
    const p = player.pos, fy = p.y - EYE_ABOVE_FEET;
    if (!stuckAnchor || Math.hypot(p.x - stuckAnchor.x, p.z - stuckAnchor.z) > 8 || Math.abs(p.y - stuckAnchor.y) > 4) { stuckAnchor = { x: p.x, y: p.y, z: p.z }; stuckT = 0; return; }
    let closed = !!phys.castSurface({ x: p.x, y: fy + 1.2, z: p.z }, { x: 0, y: 1, z: 0 }, 5);
    for (let k = 0; closed && k < 8; k++) { const a = k * Math.PI / 4; if (!phys.castSurface({ x: p.x, y: fy + 1.2, z: p.z }, { x: Math.cos(a), y: 0, z: Math.sin(a) }, 5)) closed = false; }
    stuckT = closed ? stuckT + 0.5 : 0;
    if (stuckT >= 10) { stuckT = 0; stuckAnchor = null; toast('Stuck? Back into the arena!', 1800); respawnInArena(); }
}
function respawnInArena() {                              // back in: new round, or three seconds after being eliminated
    const at = pickArenaSpawn();
    phys?.teleportPlayer(at.x, at.z, at.y);
    player.pos.set(at.x, at.y + EYE_ABOVE_FEET, at.z); player.yaw = Math.random() * Math.PI * 2; player.pitch = 0;
    slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; skid.x = skid.z = 0;
}
/* While you are out, the view floats high above the museum, looking down at the fight (you can still turn to look around). */
let aerial = null;
function startAerial() {
    const others = mp?.others?.() ?? [];
    let cx = -39, cy = 0, cz = -30;                           // (the middle of the museum when nobody else is about)
    if (others.length) { cx = cy = cz = 0; for (const o of others) { cx += o.x; cy += o.y; cz += o.z; } cx /= others.length; cy /= others.length; cz /= others.length; }
    aerial = { x: cx, y: cy + 34, z: cz + 15 };
    player.yaw = 0; player.pitch = -1.15;
}
function pvpEatHead() {                                  // eat the dropped head that is right here (the server checks it, and gives back half a heart)
    if (!PVP || !pvp || !deadHeads || pvpDead || !mp || pvp.hearts >= 3) return false;
    const n = deadHeads.nearest({ x: player.pos.x, y: player.pos.y - 1.0, z: player.pos.z }, 2.2);
    if (!n) return false;
    mp.sendEat(n.hid); return true;
}
function pvpEatCheck(dt) {                               // (shows the hint; on a phone there is no key, so walking up to a head eats it)
    if (!PVP || !pvp) return;
    eatCool = Math.max(0, eatCool - dt);
    const near = deadHeads && !pvpDead && pvp.hearts < 3 ? deadHeads.nearest({ x: player.pos.x, y: player.pos.y - 1.0, z: player.pos.z }, isTouch ? 1.2 : 2.2) : null;
    pvp.hint(near && !isTouch ? 'Press E to eat this head (+\u00bd heart)' : null);
    if (near && isTouch && eatCool <= 0) { eatCool = 0.8; pvpEatHead(); }
}
function pvpHref(on) {                                    // the museum's address with the arena switched on or off (anything else in the address stays)
    const q = new URLSearchParams(location.search); q.delete('pvp'); q.delete('enter');
    if (on) q.set('pvp', '1');
    const t = q.toString().replace(/pvp=1/, 'pvp');
    return 'museum.html' + (t ? '?' + t : '');
}
function potatoHref(on) {                                  // the museum's address with the hot-potato game switched on or off
    const q = new URLSearchParams(location.search); q.delete('potato'); q.delete('pvp'); q.delete('enter');
    if (on) q.set('potato', '1');
    const t = q.toString().replace(/potato=1/, 'potato');
    return 'museum.html' + (t ? '?' + t : '');
}
function leaveTo(href) {
    if (params.has('couch')) href = 'couch.html';          // (couch play: everybody goes back to the sofa lobby together)
    sfx.play('door');
    phys?.release();
    if (document.pointerLockElement) document.exitPointerLock();
    $('fade')?.classList.add('on');
    if (HUB && params.has('couch')) { setTimeout(() => { try { window.parent.postMessage({ t: 'couch-back' }, location.origin); } catch { location.href = href; } }, 480); return; }          // (the sofa page shows this game in a frame: it takes the frame away, and everybody is still on the sofa)
    setTimeout(() => { location.href = href; }, 480);
}
{
    const btn = $('leave-btn');
    if (btn) {
        const to = POTATO ? { label: params.has('couch') ? '\u2190 Back to the lobby' : '\u2190 Back to the museum', href: potatoHref(false) } : PVP ? { label: '\u2190 Back to the museum', href: pvpHref(false) } : IS_MUSEUM ? { label: '\u2190 Back to the room', href: '3d.html' } : { label: 'Leave through the door \u2192', href: 'museum.html' };
        btn.textContent = to.label;
        doorTo = to;
        btn.addEventListener('click', e => { leaveTo((doorTo || to).href); e.currentTarget.blur(); });
        if (POTATO) btn.classList.remove('hidden');                // (in the game the way out is always there)
    }
}

if (PVP || POTATO) {                                     // the arenas have their own names on the welcome tag
    const h = document.querySelector('#intro .intro-title'); if (h) h.textContent = POTATO ? 'Hot Potato' : 'PvP Arena';
    const eb = $('enter'); if (eb) eb.textContent = 'Play';
}

/* ------------------------------------------------------------------ renderer */
let renderer;
{
    /* Some browsers (the Xbox one, for a start) refuse to start the graphics with some of the usual options, so it is tried again with plainer ones before giving up. */
    const attempts = [
        { antialias: !LITE, powerPreference: 'high-performance', stencil: POTATO },
        { antialias: false, stencil: POTATO },
        { antialias: false, stencil: POTATO, alpha: false, powerPreference: 'low-power', precision: 'mediump' },
        { antialias: false, stencil: false, alpha: false, depth: true, powerPreference: 'low-power', precision: 'mediump' },
    ];
    let lastErr = null;
    for (const a of attempts) {
        try { renderer = new THREE.WebGLRenderer({ canvas, ...a }); break; } catch (e) { lastErr = e; console.warn('WebGL start failed, trying plainer options', a, e); }
    }
    if (!renderer) {
        const probe = k => { try { return !!document.createElement('canvas').getContext(k); } catch { return false; } };
        const dev = `WebGL2 ${probe('webgl2') ? 'yes' : 'no'}, WebGL1 ${probe('webgl') ? 'yes' : 'no'}`;
        fatal(`This page needs WebGL2, and your browser could not start it. (${dev}; ${String(lastErr?.message || lastErr || '').slice(0, 80)}; ${navigator.userAgent.slice(0, 110)})`);
        throw lastErr || new Error('No WebGL');
    }
}
canvas.addEventListener('webglcontextlost', e => {          // out of graphics memory: start again, once, in the lightest setting (and remember it on this device)
    e.preventDefault();
    if (!ULTRA && lowMemory('graphics memory')) return;
    fatal('The browser ran out of graphics memory and stopped the 3D view. Close other tabs and reload this page.');
});
renderer.setPixelRatio(pixelRatio());      // (phones and tablets: a lighter picture, far less graphics memory)

/* TEMPORARY crash note: if the page is restarted by the device, this says what it was doing the last second (tap the note to close it) */
{
    let frames = 0, t0 = performance.now(), fps = 0; const born = Date.now();
    try {
        const prev = sessionStorage.getItem(CRUMB_KEY); sessionStorage.removeItem(CRUMB_KEY);
        if (prev) { const d = document.createElement('div'); d.textContent = 'The page restarted. Last seen: ' + prev; d.style.cssText = 'position:fixed;left:6px;right:6px;bottom:6px;z-index:99999;background:#1c1814;color:#FFE49F;font:12px/1.35 sans-serif;padding:8px 10px;border-radius:8px;opacity:.95'; d.onclick = () => d.remove(); addEventListener('DOMContentLoaded', () => document.body.appendChild(d)); if (document.body) document.body.appendChild(d); }
    } catch { /* fine */ }
    addEventListener('pagehide', () => { try { sessionStorage.removeItem(CRUMB_KEY); } catch { /* fine */ } });
    const tick = () => { frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    setInterval(() => {
        try {
            const now = performance.now(); fps = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now;
            const i = renderer.info;
            sessionStorage.setItem(CRUMB_KEY, `${Math.round((Date.now() - born) / 1000)}s in, ${typeof entered !== 'undefined' && entered ? 'playing' : 'menu'}, ${fps} fps, ${i.render.calls} draws, ${Math.round(i.render.triangles / 1000)}k tris, ${i.memory.geometries} geometries, ${i.memory.textures} textures | ${LITE ? (ULTRA ? 'ultra' : 'lite') : 'full'} models, pixel ratio ${pixelRatio().toFixed(2)}, ${innerWidth}x${innerHeight}, ${location.pathname.split('/').pop()} | audio ${sfx.audioMB ?? '?'} MB | ${window.__lastNote || ''} (tap to close)`);
        } catch { /* fine */ }
    }, 1000);
}renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = SHADOWS && !IS_MUSEUM;
renderer.shadowMap.type = THREE.PCFShadowMap;      // with shadow.radius below, this gives adjustable soft edges

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, IS_MUSEUM ? MUSEUM.viewDistance : 100);
camera.rotation.order = 'YXZ';
sfx.setListener(camera, THREE);

/* ------------------------------------------------------------------ lights */
RectAreaLightUniformsLib.init();

// The ceiling fan's light: a small downward-facing panel just under the fixture (positioned once the model loads).
const fanLight = new THREE.RectAreaLight(FAN_LIGHT.color, FAN_LIGHT.intensity, FAN_LIGHT.size, FAN_LIGHT.size);
fanLight.rotation.x = -Math.PI / 2;      // face down
fanLight.position.set(3.0, CEILING_Y - 0.4, -0.39);
if (!IS_MUSEUM) scene.add(fanLight);

// Sunshine coming in through the window.
const sun = new THREE.DirectionalLight(SUN.color, SUN.intensity);
{
    const el = THREE.MathUtils.degToRad(SUN.elevation), az = THREE.MathUtils.degToRad(SUN.azimuth);
    const travel = new THREE.Vector3(Math.cos(el) * Math.cos(az), -Math.sin(el), Math.cos(el) * Math.sin(az));  // direction the light moves
    sun.target.position.set(...SUN.aimAt);
    sun.position.copy(sun.target.position).addScaledVector(travel, -SUN.distance);
    sun.castShadow = SHADOWS;
    { const ms = LITE ? (ULTRA ? 512 : 1024) : 2048; sun.shadow.mapSize.set(ms, ms); }
    const sc = sun.shadow.camera;
    sc.left = -4.5; sc.right = 4.5; sc.top = 4.5; sc.bottom = -4.5;
    sc.near = SUN.distance - 12; sc.far = SUN.distance + 12;
    sc.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = SUN.softness * 2.5;      // live-view edge softness, in shadow-map texels
}
if (!IS_MUSEUM) scene.add(sun, sun.target);       // the museum is lit by its own lights and the glowing dome

/* ---- automatic quality (perf.js): lower resolution, shadows refreshed less often, plain glass and a calmer mirror on a slow computer ---- */
const glassMats = new Set();
let perfShadowEvery = 1, perfFrame = 0, perfPlainGlass = false;
function setPlainGlass(on) {                              // real see-through glass makes the scene draw twice: plain transparent glass costs far less
    for (const m of glassMats) {
        if (on) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.userData.op ?? 1, 0.38); }
        else { m.transmission = m.userData.tx; m.transparent = m.userData.tr; m.opacity = m.userData.op; }
        m.needsUpdate = true;
    }
}
if (POTATO && !params.has('perf')) params.set('perf', '3');          // (hot potato always runs at the lowest quality)
const perf = createPerf({
    renderer, params, toast,
    startTier: 1,          // medium is the usual level, and the best one it ever picks by itself (High is only for visitors who choose it from the "?" menu)
    initialTier: (() => { try { const v = localStorage.getItem('eb_gfx'); return v === null ? null : Number(v); } catch { return null; } })(),
    onTier: tier => {
        perfScale = tier.scale * (ULTRA ? 0.9 : 1); perfShadowEvery = tier.shadowEvery; perfPlainGlass = tier.plainGlass || LITE;
        renderer.shadowMap.autoUpdate = tier.shadowEvery === 1;
        setPlainGlass(perfPlainGlass); mirror?.setEvery?.(tier.mirrorEvery);
        if (photo.state === 'idle') resize();
    },
});
window.__perf = perf;
// Faint fill so the live view isn't pitch black where light only arrives by bounce. The path tracer
// ignores hemisphere lights (it bounces real light instead), so photos are unaffected.
const fill = new THREE.HemisphereLight(0xfff3df, 0x9a8a78, IS_MUSEUM ? MUSEUM.fill : 0.35);
scene.add(fill);

/* ------------------------------------------------------------------ photo mode (path tracer, loaded on demand) */
let qualityIndex = THREE.MathUtils.clamp(Number(params.get('q') ?? (isTouch ? 0 : 1)) || 0, 0, QUALITIES.length - 1);
let apertureT = THREE.MathUtils.clamp(Number(params.get('blur') ?? DEFAULT_APERTURE), 0, APERTURE_MAX);
let isoStops = DEFAULT_ISO;
const blurOn = () => true;          // (was: apertureLens(apertureT) > 0) the focus controls stay available even at pin-sharp, where they only drive the orange focus line
let denoiseOn = params.get('denoise') !== '0';
let PT = null;                 // the path tracer module, once loaded
let tracer = null;
let tracerPromise = null;
let photosSupported = true;
let sky = null;

// Sky: a soft gradient that lights the room, the glass and the view out of the window.
async function makeSky() {
    let mod;
    try { mod = await import('three-gpu-pathtracer/textures/GradientEquirectTexture.js'); }
    catch { mod = await import('three-gpu-pathtracer'); }
    sky = new mod.GradientEquirectTexture();
    sky.topColor.set(SKY.top);
    sky.bottomColor.set(SKY.bottom);
    sky.update();
    scene.environment = sky;
    scene.environmentIntensity = SKY.intensity;
    scene.background = sky;
}

function getTracer() {
    if (!tracerPromise) {
        tracerPromise = (async () => {
            PT = await import('three-gpu-pathtracer');
            const t = new PT.WebGLPathTracer(renderer);
            t.renderDelay = 0;                 // start accumulating at once
            t.minSamples = 1;
            t.fadeDuration = 0;
            t.rasterizeScene = false;          // never draw the raster scene underneath: the live view stays frozen until the first sample lands
            t.dynamicLowRes = false;
            t.filterGlossyFactor = 0.4;
            t.multipleImportanceSampling = true;
            t.textureSize.set(1024, 1024);
            return t;
        })();
        tracerPromise.then(t => { tracer = t; }, () => {});
    }
    return tracerPromise;
}

// A real sun disc isn't a point, so its shadows have soft edges. The path tracer's sun is a perfect point,
// so for a photo we split it into several slightly offset suns (each carrying an equal share of the light).
const SUN_PARTS = 7;
let sunParts = [];
function softenSun(on) {
    if (IS_MUSEUM) return;                // there is no sun in the museum
    if (!on) {
        sunParts.forEach(l => scene.remove(l));
        sunParts = [];
        sun.intensity = SUN.intensity * (1 - sunNight);
        return;
    }
    if (sunParts.length || SUN.softness <= 0) return;
    sun.intensity = SUN.intensity / SUN_PARTS * (1 - sunNight);
    const toSun = sun.position.clone().sub(sun.target.position).normalize();
    const u = new THREE.Vector3().crossVectors(toSun, Math.abs(toSun.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const v = new THREE.Vector3().crossVectors(toSun, u);
    const R = Math.tan(THREE.MathUtils.degToRad(SUN.softness) / 2);
    for (let i = 1; i < SUN_PARTS; i++) {
        const r = R * Math.sqrt(i / (SUN_PARTS - 1)), a = i * 2.39996;
        const l = new THREE.DirectionalLight(SUN.color, SUN.intensity / SUN_PARTS * (1 - sunNight));
        l.position.copy(sun.target.position).addScaledVector(toSun.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize(), SUN.distance);
        l.target = sun.target;
        l.castShadow = false;
        scene.add(l);
        sunParts.push(l);
    }
}

// How far away is whatever the crosshair points at? (that's where a photo focuses)
function focusDistanceAtCrosshair() {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const rc = new THREE.Raycaster(camera.position.clone(), dir, 0.05, FOCUS.reach);
    for (const h of rc.intersectObjects(scene.children, true)) {
        if (h.object.isMesh && h.object.visible) return h.distance;
    }
    return FOCUS.fallback;                                 // nothing hit (looking out of the window, or across the open museum): focus some way off
}

/* ---- the player's focus control ----
   Auto (the default): a photo focuses on whatever the crosshair points at.
   Manual: [ and ] (or the Near / Far buttons) set the distance yourself; V or the label goes back to auto.
   While you adjust it, surfaces at the focus distance glow a faint cyan so you can see what will be sharp. */
const FOCUS = { min: 0.3, max: IS_MUSEUM ? 150 : 12, step: 1.08, reach: IS_MUSEUM ? 300 : 60, fallback: IS_MUSEUM ? 60 : 6 };   // metres: how far you can set it, how far the crosshair looks, and the distance used when it hits nothing
const FOCUS_LINE_THICKNESS = 2.3;   // 1 = as before, 2 = twice as thick, 3 = three times, 0.5 = thinner
let focusManual = null;                       // metres, or null = auto
let focusTarget = null;                       // where the focus is gliding to (metres)
let focusHold = 0;                            // -1 / 0 / +1: a Near / Far button or [ ] key is being held
const FOCUS_GLIDE = 14;                       // how quickly the focus catches up with where you asked (bigger = snappier)
const FOCUS_HOLD_RATE = 2.4;                  // holding Near / Far changes the distance by this factor every second
const focusUniforms = { uFocus: { value: 2 }, uFocusAmt: { value: 0 }, uFocusBoil: { value: 0 } };
let focusAidClock = 0;
let focusAidTime = 0;                         // seconds the glow stays up after the last adjustment

let focusPanelSync = null;                    // set by the camera panel so its focus slider follows the buttons
function updateFocusLabel() {
    focusPanelSync?.();
    const el = $('focus-val');
    if (!el) return;
    const t = focusManual == null ? 'auto' : `${focusManual.toFixed(1)} m`;       // the word FOCUS is drawn above it by the stylesheet
    if (el.textContent !== t) el.textContent = t;
}
function nudgeFocus(k) {
    if (!blurOn()) return;
    if (focusManual == null) focusManual = focusTarget = THREE.MathUtils.clamp(focusDistanceAtCrosshair(), FOCUS.min, FOCUS.max);   // start from what's in the crosshair
    if (focusUniforms.uFocus.value !== focusManual) focusUniforms.uFocus.value = focusManual;
    focusTarget = THREE.MathUtils.clamp((focusTarget ?? focusManual) * k, FOCUS.min, FOCUS.max);
    focusAidTime = 1.8;                                                           // (the distance itself glides there in updateFocusAid)
}


// Hold Near / Far (or [ / ]) and the focus slides smoothly; a quick tap still moves it one small step.
let focusHoldSince = 0;
function focusHoldStart(dir) { if (!blurOn() || focusHold === dir) return; focusHold = dir; focusHoldSince = performance.now(); if (focusManual == null) nudgeFocus(1); }
function focusHoldEnd(dir, tapStep) {
    if (focusHold !== dir) return;
    focusHold = 0;
    if (performance.now() - focusHoldSince < 140) nudgeFocus(dir > 0 ? tapStep : 1 / tapStep);
}
function toggleFocusAuto() {
    if (!blurOn()) return;
    if (focusManual == null) { focusManual = focusTarget = THREE.MathUtils.clamp(focusDistanceAtCrosshair(), FOCUS.min, FOCUS.max); focusUniforms.uFocus.value = focusManual; focusAidTime = 1.8; }
    else { focusManual = focusTarget = null; focusHold = 0; focusAidTime = 0; }
    updateFocusLabel();
}
function updateFocusAid(dt) {
    if (focusManual != null && focusTarget != null) {
        if (focusHold) { focusTarget = THREE.MathUtils.clamp(focusTarget * Math.pow(FOCUS_HOLD_RATE, focusHold * dt), FOCUS.min, FOCUS.max); focusAidTime = 1.8; }
        if (Math.abs(Math.log(focusTarget / focusManual)) > 1e-4) {              // glide (in log space, so near and far feel the same)
            focusManual = focusManual * Math.pow(focusTarget / focusManual, 1 - Math.exp(-FOCUS_GLIDE * dt));
            focusUniforms.uFocus.value = focusManual;
        }
        updateFocusLabel();
    }
    focusAidTime = Math.max(0, focusAidTime - dt);
    focusUniforms.uFocusAmt.value = focusAidTime > 0 ? 1 : 0;                   // the line is either there or it isn't (no fading gradient)
    focusAidClock += dt;
    focusUniforms.uFocusBoil.value = Math.floor(focusAidClock * 6) * 1.7;       // the wobble re-rolls about 6 times a second, like a hand-drawn line
}
// Draws the focus line on every standard material: an orange contour wherever a surface is at the focus distance.
// (The path tracer ignores this: it only affects the live view.)
function installFocusAid(root) {
    root.traverse(o => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material)) {
            if (!m || m.userData.focusAid || !(m.isMeshStandardMaterial)) continue;
            m.userData.focusAid = true;
            const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
            m.onBeforeCompile = (shader, r) => {
                prev?.call(m, shader, r);
                shader.uniforms.uFocus = focusUniforms.uFocus;
                shader.uniforms.uFocusAmt = focusUniforms.uFocusAmt;
                shader.uniforms.uFocusBoil = focusUniforms.uFocusBoil;
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform float uFocus;\nuniform float uFocusAmt;\nuniform float uFocusBoil;')
                    .replace('#include <dithering_fragment>', `#include <dithering_fragment>
                    if ( uFocusAmt > 0.0 ) {
                        float focusD = length( vViewPosition );
                        float px = max( fwidth( focusD ), 0.0001 );                      // how much the distance changes across one pixel
                        vec2 fc = gl_FragCoord.xy;
                        float n1 = 0.5 * sin( fc.x * 0.047 + fc.y * 0.031 + uFocusBoil ) + 0.5 * sin( fc.y * 0.071 - fc.x * 0.023 + uFocusBoil * 1.3 );
                        float n2 = sin( fc.x * 0.083 + fc.y * 0.059 - uFocusBoil * 0.7 );
                        float wander = n1 * px * 1.6;                                   // the line drifts about a pixel or two sideways
                        float width = px * ( 1.9 + 0.6 * n2 ) * ${Math.max(0.1, FOCUS_LINE_THICKNESS).toFixed(3)};                         // and its thickness varies a little, like a marker
                        float e = abs( focusD - uFocus + wander );
                        float focusLine = 1.0 - smoothstep( width - px * 0.7, width, e ); // hard edge, anti-aliased
                        gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0, 0.376, 0.192 ), focusLine );
                    }`);
            };
            m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|focusaid';
            m.needsUpdate = true;
        }
    });
}

// A copy of the view camera that also has a lens, for the path tracer.
let photoCam = null;
function makePhotoCamera(lensMm) {
    if (!photoCam) photoCam = new PT.PhysicalCamera();
    const c = photoCam;
    c.position.copy(camera.position);
    c.quaternion.copy(camera.quaternion);
    c.fov = camera.fov; c.aspect = camera.aspect; c.near = camera.near; c.far = camera.far;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    c.focusDistance = focusManual ?? focusDistanceAtCrosshair();      // the distance the player set, or whatever the crosshair points at
    c.apertureBlades = BOKEH.blades;
    c.apertureRotation = BOKEH.rotation;
    c.anamorphicRatio = 1;
    const k = DOF_SCALES_WITH_DISTANCE ? Math.max(1, c.focusDistance / DOF_REF_DISTANCE) : 1;
    c.bokehSize = lensMm * k;                              // lens opening in mm (sets the f-stop from the current zoom)
    return c;
}

function applyQuality() {
    // (each control is optional: a page that doesn't have a button simply skips it)
    const setText = (id, t) => { const el = $(id); if (el) el.textContent = t; };
    setText('quality', `Photo quality: ${QUALITIES[qualityIndex].name}`);
    setText('aperture', PVP ? 'Sensitivity' : camText());
    $('focus-group')?.classList.add('hidden');    // the on-screen focus buttons are gone (the focus slider in the Camera panel and the [ ] keys remain)
    updateFocusLabel();
}

/* ------------------------------------------------------------------ museum setup */
let skyDome = [];
// The dome is drawn unlit in the live view (cheap). For a photo it becomes a truly emissive surface, so it lights the scene.
function museumSky(on) {
    for (const d of skyDome) d.mesh.material = on ? d.emissive : d.basic;
}


/* Hot potato / couch play: swap every textured material for the average colour of its picture, so the textures never sit in memory
   (decoded pictures, then a second copy on the graphics card). Cut-outs (leaves, fences: anything that needs the picture's see-through
   shape) keep theirs. The pictures are measured on a 32x32 copy, averaged in linear light and weighted by their see-through-ness. */
function flattenTextures(root) {
    const avgOf = new Map(), seen = new Set(), dropped = new Set();
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const average = tex => {
        if (avgOf.has(tex)) return avgOf.get(tex);
        let out = null;
        try {
            const img = tex.image;
            if (img && (img.width || img.videoWidth) && !tex.isCompressedTexture && !tex.isDataTexture) {
                cx.clearRect(0, 0, 32, 32); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, 32, 32);
                const d = cx.getImageData(0, 0, 32, 32).data; let r = 0, g = 0, b = 0, w = 0;
                for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; r += lin(d[i]) * a; g += lin(d[i + 1]) * a; b += lin(d[i + 2]) * a; w += a; }
                out = w > 0 ? new THREE.Color(r / w, g / w, b / w) : new THREE.Color(1, 1, 1);
            }
        } catch { /* leave this one alone */ }
        avgOf.set(tex, out); return out;
    };
    const OTHER = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'bumpMap', 'displacementMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap', 'iridescenceMap'];
    root.traverse(o => {
        if (!o.isMesh) return;
        for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
            if (!m || seen.has(m) || m.isShaderMaterial) continue;
            seen.add(m);
            if (m.alphaMap || m.alphaTest > 0) continue;                   // a cut-out: it needs its picture
            if (m.map) { const a = average(m.map); if (a) { m.color.multiply(a); dropped.add(m.map); m.map = null; } }
            if (m.emissiveMap) { const a = average(m.emissiveMap); if (a) { m.emissive.multiply(a); dropped.add(m.emissiveMap); m.emissiveMap = null; } }
            for (const k of OTHER) if (m[k]) { dropped.add(m[k]); m[k] = null; }
            m.needsUpdate = true;
        }
    });
    const kept = new Set();                                                // (a picture still used by something that kept it is not freed)
    root.traverse(o => { if (!o.isMesh) return; for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) for (const v of Object.values(m)) if (v && v.isTexture) kept.add(v); });
    let n = 0;
    for (const t of dropped) { if (kept.has(t)) continue; try { const im = t.image; t.dispose(); if (im && typeof im.close === 'function') im.close(); t.image = null; n++; } catch { /* fine */ } }
    console.log(`potato: ${n} pictures replaced by average colours`);
}
function setupMuseum(root) {
    const M = MUSEUM;
    const boundary = root.getObjectByName(M.boundary) || null;
    if (boundary) boundary.visible = false;                // invisible, but physics still uses it as the wall
    else console.warn(`"${M.boundary}" not found: nothing will keep you inside the structure`);
    // The stair mesh only has its outer faces, so the steps vanish when seen from above: draw both sides.
    // ...and they're plain white (the original material rendered dark grey).
    const stairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    root.traverse(o => { if (o.isMesh && (o.name === 'Plane013' || o.name === 'Plane005')) o.material = stairMat; });      // (Plane005 is the exhibit interior beside the stairs, same problem)

    // The model's point lights come in candela from Blender, thousands of times too strong here.
    root.traverse(o => { if (o.isLight) { o.intensity /= M.lightDivisor; o.castShadow = false; } });

    // The dome skybox: glowing, never lit by anything else.
    root.traverse(o => {
        if (!o.isMesh || o.material?.name !== 'skybox') return;
        const src = o.material;
        const emissive = src.clone();
        emissive.color.set(0x000000);                      // no diffuse: it only emits
        emissive.emissive.set(0xffffff);
        emissive.emissiveMap = null;                       // (the sky is a gradient worked out on the graphics card: see skygradient.js)
        emissive.emissive.setRGB(0.6, 0.3, 0.34);          // (a photo without the weather module lights the scene with the plum middle of the gradient)
        emissive.emissiveIntensity = M.skyGlow;
        emissive.side = THREE.DoubleSide;
        const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthWrite: false });
        basic.color.setScalar(M.skyGlow);
        o.material = basic;
        o.frustumCulled = false;
        o.renderOrder = -10;
        o.castShadow = o.receiveShadow = false;
        applyDomeGradient(basic, false); applyDomeGradient(emissive, true);
        for (const t of [src.map, src.emissiveMap]) try { if (t) { t.image?.close?.(); t.dispose(); } } catch { /* fine */ }
        skyDome.push({ mesh: o, basic, emissive });
    });

    // Blocks 1-6 become rigid bodies; everything solid inside the barrier becomes a fixed collider.
    const blocks = root.children.filter(c => M.blocks.test(c.name)).map(node => ({ node, mass: M.blockMass }));
    const wall = boundary ? new THREE.Box3().setFromObject(boundary) : null;
    const b = new THREE.Box3(), c = new THREE.Vector3(), statics = [];
    for (const child of root.children) {
        if (child === boundary || child.isLight || M.blocks.test(child.name) || /^Text/i.test(child.name)) continue;    // lettering isn't solid
        b.setFromObject(child);
        if (b.isEmpty()) continue;
        if (wall && !wall.intersectsBox(b)) continue;                                                                  // distant scenery
        if (Math.max(b.getSize(c).x, c.y, c.z) > 150) continue;                                                        // sky, ground and other giant backdrops
        let tris = 0;
        child.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
        if (tris <= 2) continue;                                                                                       // framed pictures are flat cards on the wall
        statics.push(child);
    }
    const blockFloor = blocks.length ? Math.min(...blocks.map(k => new THREE.Box3().setFromObject(k.node).min.y)) : M.spawn.y;

    // A playable Jenga tower in the lower gallery's east room (the one with the single big painting): 18 layers of 3 wooden blocks,
    // every layer turned a quarter. Each block is a physics block like the six on the tower, so it is shared with other visitors too.
    const J = M.jenga;
    root.updateMatrixWorld(true);
    const rnd = (n) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };
    const woods = [0xe0b87c, 0xd3a566, 0xe8c895, 0xc99658];
    for (let layer = 0; layer < (PVP || POTATO ? 0 : J.layers); layer++) {            // (no Jenga in the arenas: 54 loose blocks of physics nobody needs)
        for (let k = 0; k < 3; k++) {
            const alongX = layer % 2 === 0, off = (k - 1) * (J.W + 0.004);
            const m = new THREE.Mesh(
                new THREE.BoxGeometry(alongX ? J.L : J.W, J.H, alongX ? J.W : J.L),
                new THREE.MeshStandardMaterial({ color: woods[Math.floor(rnd(layer * 3 + k) * woods.length)], roughness: 0.78, metalness: 0 }),
            );
            m.name = `jenga_${layer}_${k}`;
            m.position.copy(root.worldToLocal(new THREE.Vector3(J.x + (alongX ? 0 : off), J.floorY + 0.002 + J.H * (layer + 0.5), J.z + (alongX ? off : 0))));
            root.add(m);
            blocks.push({ node: m, mass: J.mass, jenga: true, floorY: J.floorY });
        }
    }
    console.log(`museum: ${statics.length} solid parts, ${blocks.length} blocks, barrier ${boundary ? 'yes' : 'NO'}, dome ${skyDome.length}`);
    const TR = M.tieRack;           // the tie rack: its frame is solid to everything; the ties themselves only stop the visitor (balls and loose things pass through and set them swinging)
    const rcos = Math.cos(TR.yaw), rsin = Math.sin(TR.yaw), rs = TR.scale;
    const rackBox = (x0, x1, y0, y1, z0, z1, extra = {}) => {          // a box in the rack's own units -> the box around it in the museum
        let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
        for (const x of [x0, x1]) for (const z of [z0, z1]) {
            const wx = TR.x + (x * rcos + z * rsin) * rs, wz = TR.z + (-x * rsin + z * rcos) * rs;
            minX = Math.min(minX, wx); maxX = Math.max(maxX, wx); minZ = Math.min(minZ, wz); maxZ = Math.max(maxZ, wz);
        }
        return { minX, maxX, minZ, maxZ, minY: M.spawn.y + y0 * rs, maxY: M.spawn.y + y1 * rs, ...extra };
    };
    const solidBoxes = [
        rackBox(-2.54, -2.30, 0, 0.36, -1.71, 1.71), rackBox(2.42, 2.65, 0, 0.36, -1.71, 1.71),      // the two feet
        rackBox(-2.51, -2.32, 0.36, 4.69, -0.1, 0.1), rackBox(2.44, 2.63, 0.36, 4.69, -0.1, 0.1),     // the two posts
        rackBox(-2.51, 2.63, 4.45, 4.69, -0.1, 0.1),                                                   // the bar the ties hang from
        rackBox(-2.5, 2.6, 1.3, 4.45, -0.35, 0.35, { playerOnly: true }),                              // the row of ties (you can't walk through them; a thrown ball can)
    ];
    if (!PVP && !POTATO) {                               // the mirror leaning on the rack's end (hot potato has no mirror)
        const Mi = M.mirror, c = Math.abs(Math.cos(Mi.yaw)), sn = Math.abs(Math.sin(Mi.yaw)), hx = 0.5 * c + 0.2 * sn + 0.04, hz = 0.5 * sn + 0.2 * c + 0.04;
        solidBoxes.push({ minX: Mi.x - hx, maxX: Mi.x + hx, minZ: Mi.z - hz, maxZ: Mi.z + hz, minY: M.spawn.y, maxY: M.spawn.y + 1.85 });
    }
    return { boundary, blocks, statics, blockFloor, solidBoxes, floorPads: POTATO ? [] : [{ minX: J.x - 4.4, maxX: J.x + 5.1, minZ: J.z - 4.45, maxZ: J.z + 4.45, top: J.floorY }] };
}

/* ------------------------------------------------------------------ museum lighting (code settings, no panel)
   These are the museum's light levels. Change a number here and reload. (Overall brightness is no longer here:
   it's the ISO setting in the camera panel.) Add ?lights to a bedroom page address to apply them there too.
     sky      brightness of the glowing dome (the big light)        skyWarm / sunWarm   -1 cool ... 0 neutral ... +1 warm
     sun      sun brightness (x the model's own sun, or absolute if the model has none and one is added)
     sunElev / sunAz   height and compass direction of the added sun (only used when the model has no sun)
     lights   multiplier for the lamps in the model            fill   the soft fill light */
const LIGHTS = { sky: MUSEUM.skyGlow, skyWarm: 0, sun: null, sunWarm: 0.5, sunElev: 30, sunAz: 200, lights: 1, fill: MUSEUM.fill };
let sunNight = 0;                                          // (the bedroom has no weather system: this is how night it is outside its window, so the sun stops shining in at night)
let weatherDim = 0, weatherDark = 0, weatherNight = 0;     // cloud cover (0 clear ... 1 overcast), how stormy-dark it is, and how night it is (all set by weather.js)
const fillSky0 = fill.color.clone(), fillGround0 = fill.groundColor.clone(), moonSky = new THREE.Color(0x8ea6ff), moonGround = new THREE.Color(0x232a48);
let sunLight = null, sunFound = false, sunBase = 1, sunBaseColor = new THREE.Color(1, 1, 1);
const lightBase = [];                            // the model's other lights and their original brightness

function warmTint(w) {                           // -1 cool ... 0 neutral ... +1 warm
    return w >= 0 ? new THREE.Color(1, 1 - 0.35 * w, 1 - 0.75 * w) : new THREE.Color(1 + 0.30 * w, 1 + 0.12 * w, 1);
}

function applyLights() {
    const lt = LIGHTS;
    const sky = warmTint(lt.skyWarm);
    const gloom = new THREE.Color(0.62, 0.68, 0.78);                           // overcast: the sky is dimmer and greyer (photos show this; the live view uses fog)
    const wx = 1 - 0.5 * weatherDim - 0.3 * weatherDark;                       // how much daylight the weather lets through
    const day = 1 - 0.93 * weatherNight;                                       // ...and how much the night does
    for (const d of skyDome) {
        const dimSky = lt.sky * wx;
        d.basic.color.copy(sky).lerp(gloom, weatherDim * 0.3).multiplyScalar(dimSky * day);
        d.emissive.emissiveIntensity = dimSky;                                 // (in a photo the sky picture itself is painted dark at night)
        d.emissive.emissive.copy(sky).lerp(gloom, weatherDim * 0.3);
    }
    fill.intensity = lt.fill * (1 - 0.6 * weatherNight - 0.3 * weatherDark);
    fill.color.copy(fillSky0).lerp(moonSky, weatherNight); fill.groundColor.copy(fillGround0).lerp(moonGround, weatherNight);
    // the model's lamps: the two huge ones high in the sky are the outdoor light (they follow the weather and go out at night); the ones under the roofs stay on
    for (const b of lightBase) b.light.intensity = b.base * lt.lights * (b.outdoor ? day * (1 - 0.3 * weatherDim - 0.42 * weatherDark) : 1);
    if (sunLight) {
        const tint = warmTint(lt.sunWarm);
        const amount = (lt.sun ?? (sunFound ? 1 : 0)) * (1 - 0.85 * weatherDim) * (1 - Math.max(weatherNight, sunNight));
        if (sunFound) {
            sunLight.intensity = sunBase * amount;
            sunLight.color.copy(sunBaseColor).multiply(tint);
        } else {
            sunLight.intensity = amount;
            sunLight.color.copy(tint);
            const el = THREE.MathUtils.degToRad(lt.sunElev), az = THREE.MathUtils.degToRad(lt.sunAz);
            sunLight.position.copy(sunLight.target.position).add(new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(200));
            sunLight.updateMatrixWorld(true);
        }
    }
}

function setupLights(root) {
    // Find the sun: a model light with "sun" in its name; otherwise we add a directional one (off unless LIGHTS.sun is set).
    const found = [];
    root.traverse(o => { if (o.isLight) found.push(o); });
    console.log('lights in the model:', found.map(l => `${l.name || '(unnamed)'} [${l.type}] ${l.intensity.toPrecision(3)}`));
    sunLight = found.find(l => /sun/i.test(l.name)) || null;
    sunFound = !!sunLight;
    if (sunLight) { sunBase = sunLight.intensity || 1; sunBaseColor = sunLight.color.clone(); }
    else {
        sunLight = new THREE.DirectionalLight(0xffffff, 0);
        sunLight.name = 'Sun (added)';
        sunLight.castShadow = false;
        sunLight.target.position.set(MUSEUM.spawn.x, MUSEUM.spawn.y, MUSEUM.spawn.z);
        scene.add(sunLight, sunLight.target);
    }
    for (const l of found) if (l !== sunLight) { l.updateWorldMatrix(true, false); lightBase.push({ light: l, base: l.intensity, outdoor: l.getWorldPosition(new THREE.Vector3()).y > 50 }); }
    applyLights();
}

/* ------------------------------------------------------------------ camera panel
   Press C (or the Camera button) for the camera settings:
     Aperture - the f-stop. Small numbers (f/1.4) open the lens wide: only the focus distance is sharp and the rest
                melts into blur. Big numbers (f/16) keep more in focus. The last stop is "pin-sharp" (no blur).
     ISO      - sensitivity. Higher = brighter picture (the live view too), and photos get film grain. 400 is normal.
   Settings are remembered in this browser. */
const CAM_KEY = 'everythingBurger.camera';
let camPanelAvailable = false, camPanelOpen = false;
let camPanelOpenedAt = 0;                    // when the panel last opened (so the same Esc press can't also close it)
let relockOnClick = false;                   // set when Esc closes the panel: the next click on the scene captures the mouse again

/* The selfie's own field of view (degrees): hold Tab and scroll to change it (or use the Camera panel). It is remembered. */
let selfieFov = 70;
try { const v = +localStorage.getItem('eb_selfie_fov'); if (v >= 30 && v <= 120) selfieFov = v; } catch { /* fine */ }
let fovShown = 0, selfieFovSync = null;
function setSelfieFov(v) {
    selfieFov = THREE.MathUtils.clamp(Math.round(v), 30, 120);
    try { localStorage.setItem('eb_selfie_fov', String(selfieFov)); } catch { /* fine */ }
    selfieFovSync?.(); toast(`Selfie field of view: ${selfieFov}\u00b0`, 1100);
}
let photoLabels = true;                      // paint other people's names and reactions onto photos
try { photoLabels = localStorage.getItem('everythingBurger.photoLabels') !== '0'; } catch { /* storage unavailable */ }
function camText() {
    return `Camera: ${apertureName(apertureT)} · ISO ${Math.round(isoValue(isoStops))}`;
}

function applyCamera() {
    applyQuality();
}

function saveCamera() {
    try { localStorage.setItem(CAM_KEY, JSON.stringify({ ap: apertureT, isoSt: isoStops })); } catch { /* storage unavailable */ }
}

// Film grain baked into photos: none at ISO 400 and below, a lot at ISO 6400.
function applyGrain(cv, iso = isoValue(isoStops)) {
    const stops = Math.log2(iso / ISO_BASE);
    if (stops <= 0) return;
    const sigma = GRAIN_PER_STOP * stops;                // standard deviation, in 0-255 brightness levels
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const u = Math.random() || 1e-9, v = Math.random();
        const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v) * sigma;
        const lum = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
        const k = g * (0.35 + 0.65 * 4 * lum * (1 - lum) + 0.0);   // strongest in the mid-tones, like film
        d[i] += k; d[i + 1] += k; d[i + 2] += k;
    }
    ctx.putImageData(img, 0, 0);
}

function toggleCameraPanel(force) {
    if (!camPanelAvailable) return;
    const open = force ?? !camPanelOpen;
    if (open === camPanelOpen) return;
    camPanelOpen = open;
    if (open) camPanelOpenedAt = performance.now();
    $('cam-panel').classList.toggle('hidden', !open);
    if (open) {
        keys.clear();
        if (document.pointerLockElement) document.exitPointerLock();
    } else if (entered && !isTouch && !params.has('nolock')) {
        try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
    }
}

function setupCameraPanel() {
    try {
        const saved = JSON.parse(localStorage.getItem(CAM_KEY) || 'null');
        if (saved) {
            if (!params.has('blur') && Number.isFinite(saved.ap)) apertureT = THREE.MathUtils.clamp(saved.ap, 0, APERTURE_MAX);
            if (Number.isFinite(saved.isoSt)) isoStops = THREE.MathUtils.clamp(saved.isoSt, 0, ISO_STOPS);
        }
    } catch { /* no saved settings */ }

    const style = document.createElement('style');
    style.textContent = `
    #cam-panel { position: fixed; left: max(14px, env(safe-area-inset-left)); bottom: max(14px, env(safe-area-inset-bottom)); z-index: 22; width: min(340px, calc(100vw - 28px)); max-height: calc(100vh - 90px); overflow-y: auto; padding: 14px 16px 12px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 18px; box-shadow: 6px 6px 0 var(--orange, #FF6031); font-family: var(--body, Georgia, serif); }
    #cam-panel.hidden { display: none; }
    #cam-panel h3 { margin: 0 0 4px; font: 400 24px var(--display, cursive); }
    #cam-panel .lp-note { margin: 0 0 10px; font-size: 12px; opacity: .75; }
    #cam-panel label { display: grid; grid-template-columns: 1fr auto; gap: 0 8px; align-items: center; font-size: 13px; margin: 7px 0 0; }
    #cam-panel label output { font-weight: 700; min-width: 4.4em; text-align: right; }
    #cam-panel input[type=range] { grid-column: 1 / 3; width: 100%; accent-color: var(--orange, #FF6031); }
    #cam-panel .lp-hint { display: flex; justify-content: space-between; font-size: 11px; opacity: .65; grid-column: 1 / 3; }
    #cam-panel .lp-btns { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
    #cam-panel .lp-btns button { font: 400 15px var(--display, cursive); letter-spacing: .03em; padding: 5px 14px; background: var(--blue, #95D4F0); color: #000; border: 2px solid #000; border-radius: 999px; cursor: pointer; }
    body.photo-on #cam-panel, body.album-on #cam-panel { display: none !important; }`;
    document.head.append(style);

    if (ARENA) {                                                    // the arena: the same little panel, but it holds the look sensitivity instead of the camera settings
        const KEY = 'everythingBurger.lookSens';
        try { const v = Number(localStorage.getItem(KEY)); if (v >= 0.2 && v <= 4) lookSens = v; } catch { /* storage unavailable */ }
        const panel = document.createElement('div');
        panel.id = 'cam-panel'; panel.className = 'hidden';
        panel.innerHTML = '<h3>Sensitivity</h3><p class="lp-note">How fast the view turns when you move the mouse or your thumb. Press C or Esc to close.</p>';
        const lab = document.createElement('label'), out = document.createElement('output'), inp = document.createElement('input');
        inp.type = 'range'; inp.min = Math.log(0.25); inp.max = Math.log(4); inp.step = 0.01;
        const h = document.createElement('span'); h.className = 'lp-hint'; h.innerHTML = '<span>slower</span><span>faster</span>';
        lab.append(document.createTextNode('Look speed'), out, inp, h);
        const show = () => { out.textContent = `${lookSens.toFixed(2)}\u00d7`; inp.value = Math.log(lookSens); };
        inp.addEventListener('input', () => { lookSens = Math.exp(Number(inp.value)); show(); });
        inp.addEventListener('change', () => { try { localStorage.setItem(KEY, String(lookSens)); } catch { /* storage unavailable */ } inp.blur(); });
        inp.addEventListener('pointerup', () => inp.blur());
        panel.append(lab);
        const btns = document.createElement('div'); btns.className = 'lp-btns';
        const mk = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', e => { fn(); e.currentTarget.blur(); }); btns.append(b); };
        mk('Reset', () => { lookSens = 1; show(); try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ } });
        mk('Close', () => toggleCameraPanel(false));
        panel.append(btns);
        document.body.append(panel);
        $('aperture')?.addEventListener('click', e => { toggleCameraPanel(); e.currentTarget.blur(); });
        camPanelAvailable = true; show();
        const hide = document.createElement('style');            // (no photo buttons in the arena)
        hide.textContent = '#photo-btn, #album-btn, #focus-group, #album-wall { display: none !important; }' + (PVP ? ' #hud { display: none !important; }' : '');
        document.head.append(hide);
        return;
    }

    const panel = document.createElement('div');
    panel.id = 'cam-panel'; panel.className = 'hidden';
    panel.innerHTML = '<h3>Camera</h3>';
    const tg = document.createElement('div'); tg.className = 'lp-btns'; tg.style.margin = '0 0 4px';
    const tgB = document.createElement('button'); tgB.type = 'button';
    const tgShow = () => { tgB.textContent = `Names & reactions in photos: ${photoLabels ? 'On' : 'Off'}`; };
    tgB.addEventListener('click', e => { photoLabels = !photoLabels; try { localStorage.setItem('everythingBurger.photoLabels', photoLabels ? '1' : '0'); } catch { /* storage unavailable */ } tgShow(); e.currentTarget.blur(); });
    tgShow(); tg.append(tgB); panel.append(tg);
    const rows = [
        ['Aperture', APERTURE_MAX, 0.005, () => apertureT, v => { apertureT = v; }, () => apertureName(apertureT), ['wide open · very blurry', 'pin-sharp']],
        ['ISO (photos)', ISO_STOPS, 0.02, () => isoStops, v => { isoStops = v; }, () => String(Math.round(isoValue(isoStops))), ['darker · clean', 'brighter · grainy']],
    ];
    const shows = [];
    for (const [text, max, step, get, set, label, hint] of rows) {
        const lab = document.createElement('label');
        const out = document.createElement('output');
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = 0; inp.max = max; inp.step = step; inp.value = get();
        const h = document.createElement('span'); h.className = 'lp-hint';
        h.innerHTML = `<span>${hint[0]}</span><span>${hint[1]}</span>`;
        lab.append(document.createTextNode(text), out, inp, h);
        const show = () => { out.textContent = label(); inp.value = get(); };
        inp.addEventListener('input', () => { set(Number(inp.value)); show(); applyCamera(); focusPanelSync?.(); });
        inp.addEventListener('change', () => { saveCamera(); inp.blur(); });
        inp.addEventListener('pointerup', () => inp.blur());
        shows.push(show); show();
        panel.append(lab);
    }
    {   // the selfie's field of view (also: hold Tab and scroll)
        const lab = document.createElement('label'), out = document.createElement('output'), inp = document.createElement('input');
        inp.type = 'range'; inp.min = 30; inp.max = 120; inp.step = 1;
        const h = document.createElement('span'); h.className = 'lp-hint'; h.innerHTML = '<span>zoomed in</span><span>wide · hold Tab and scroll</span>';
        lab.append(document.createTextNode('Selfie field of view'), out, inp, h);
        const show = () => { out.textContent = `${selfieFov}\u00b0`; inp.value = selfieFov; };
        inp.addEventListener('input', () => { selfieFov = Number(inp.value); show(); });
        inp.addEventListener('change', () => { try { localStorage.setItem('eb_selfie_fov', String(selfieFov)); } catch { /* fine */ } inp.blur(); });
        inp.addEventListener('pointerup', () => inp.blur());
        selfieFovSync = show; show(); panel.append(lab);
    }
    // Focus distance: a slider over every distance from FOCUS.min to FOCUS.max (spaced so near and far feel alike),
    // plus an Auto button. Moving the slider switches to manual focus; the Near / Far buttons move it too.
    {
        const lab = document.createElement('label');
        const out = document.createElement('output');
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = 0; inp.max = 1; inp.step = 0.0005;
        const h = document.createElement('span'); h.className = 'lp-hint';
        h.innerHTML = '<span>near</span><span>far</span>';
        lab.append(document.createTextNode('Focus distance'), out, inp, h);
        const toU = d => Math.log(d / FOCUS.min) / Math.log(FOCUS.max / FOCUS.min);
        const toD = u => FOCUS.min * Math.pow(FOCUS.max / FOCUS.min, u);
        let dragging = false;
        focusPanelSync = () => {
            lab.classList.toggle('hidden', !blurOn());
            out.textContent = focusManual == null ? 'auto' : `${focusManual.toFixed(focusManual < 10 ? 2 : 1)} m`;
            if (!dragging && focusManual != null) inp.value = toU(focusManual);
        };
        inp.addEventListener('input', () => {
            dragging = true;
            const d = toD(Number(inp.value));
            if (focusManual == null) { focusManual = d; focusUniforms.uFocus.value = d; }
            focusTarget = d; focusAidTime = 1.8;
            focusPanelSync(); updateFocusLabel();
        });
        const done = () => { dragging = false; inp.blur(); };
        inp.addEventListener('change', done); inp.addEventListener('pointerup', done);
        panel.append(lab);
        panel.insertAdjacentHTML('beforeend', '<style>#cam-panel label.hidden { display: none; }</style>');
        const autoRow = document.createElement('div');
        autoRow.className = 'lp-btns'; autoRow.style.marginTop = '8px';
        const qb = document.createElement('button'); qb.type = 'button'; qb.id = 'quality';          // photo quality (how many samples a photo gathers) lives here now
        qb.addEventListener('click', e => { qualityIndex = (qualityIndex + 1) % QUALITIES.length; applyQuality(); e.currentTarget.blur(); });
        qb.textContent = `Photo quality: ${QUALITIES[qualityIndex].name}`;
        autoRow.append(qb);
        panel.append(autoRow);
        focusPanelSync();
    }
    const btns = document.createElement('div');
    btns.className = 'lp-btns';
    const mkBtn = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', e => { fn(); e.currentTarget.blur(); }); btns.append(b); return b; };
    mkBtn('Reset', () => {
        apertureT = DEFAULT_APERTURE; isoStops = DEFAULT_ISO; focusManual = focusTarget = null; focusAidTime = 0;
        shows.forEach(f => f());
        try { localStorage.removeItem(CAM_KEY); } catch { /* storage unavailable */ }
        applyCamera(); updateFocusLabel();
    });
    const camKids = [...panel.children];                                   // (the camera menu's parts, so the sound menu can take their place)
    const snd = document.createElement('div'); snd.style.display = 'none';
    snd.innerHTML = '<h3>Music & Sound</h3><p class="lp-note">Press M to mute everything. Your levels are remembered.</p>';
    for (const [cat, text, hint] of [['music', 'Music & records', 'the radio, records and songs'], ['ambience', 'Weather & ambience', 'rain, wind, the fan'], ['effects', 'Effects', 'steps, balls, bows, everything else']]) {
        const lab = document.createElement('label'), out = document.createElement('output'), inp = document.createElement('input');
        inp.type = 'range'; inp.min = 0; inp.max = 1; inp.step = 0.01; inp.value = sfx.volume(cat);
        const h = document.createElement('span'); h.className = 'lp-hint'; h.innerHTML = `<span>${hint}</span>`;
        const show = () => { out.textContent = `${Math.round(sfx.volume(cat) * 100)}%`; };
        lab.append(document.createTextNode(text), out, inp, h); show();
        inp.addEventListener('input', () => { sfx.setVolume(cat, Number(inp.value)); show(); });
        inp.addEventListener('change', () => inp.blur()); inp.addEventListener('pointerup', () => inp.blur());
        snd.append(lab);
    }
    const sb = document.createElement('div'); sb.className = 'lp-btns';
    const muteB = document.createElement('button'); muteB.type = 'button'; const muteShow = () => { muteB.textContent = sfx.muted ? 'Sound: Off' : 'Sound: On'; }; muteShow();
    muteB.addEventListener('click', e => { sfx.toggleMute(); muteShow(); e.currentTarget.blur(); });
    const backB = document.createElement('button'); backB.type = 'button'; backB.textContent = 'Back to camera settings';
    const swap = (on, save = true) => { panel.classList.toggle('snd-on', on); if (save) { try { localStorage.setItem('eb_panel', on ? 'sound' : 'camera'); } catch { /* fine */ } } camKids.forEach(k => { k.style.display = on ? 'none' : ''; }); btns.style.display = on ? 'none' : ''; snd.style.display = on ? '' : 'none'; if (on) muteShow(); };
    backB.addEventListener('click', e => { swap(false); e.currentTarget.blur(); });
    const clB = document.createElement('button'); clB.type = 'button'; clB.textContent = 'Close'; clB.addEventListener('click', e => { toggleCameraPanel(false); e.currentTarget.blur(); });
    // (the last button in the row is drawn as the round X in the corner, so Close goes last)
    sb.append(muteB, backB, clB); snd.append(sb);
    mkBtn('Sound', () => swap(true));
    try { if (localStorage.getItem('eb_panel') === 'sound') swap(true, false); } catch { /* fine */ }          // (it opens on the sound menu until you go back to the camera one)
    mkBtn('Close', () => toggleCameraPanel(false));
    camKids.push(btns); 
    panel.append(btns, snd);
    document.body.append(panel);

    $('aperture')?.addEventListener('click', e => { toggleCameraPanel(); e.currentTarget.blur(); });
    camPanelAvailable = true;
    shows.forEach(f => f());
    applyCamera();
}

/* ------------------------------------------------------------------ load model */
const draco = new DRACOLoader().setDecoderPath('./lib/draco/');
const loader = new GLTFLoader().setDRACOLoader(draco);
let mixer = null;
let bounds = new THREE.Box3();
let floorY = 0;

loader.load(
    modelUrl(MODEL_URL),
    gltf => onLoaded(gltf).catch(e => { console.error(e); fatal('Something went wrong while setting up the room.' + (e?.message ? ` (${String(e.message).slice(0, 120)})` : '')); }),
    e => {
        const pct = e.total ? e.loaded / e.total : 0;
        $('bar-fill').style.width = `${Math.round(pct * 100)}%`;
        $('loader-text').textContent = e.total ? `Loading room… ${Math.round(pct * 100)}%` : 'Loading room…';
    },
    err => { console.error(err); fatal('The room failed to load. Try refreshing the page.' + (err?.message ? ` (${String(err.message).slice(0, 120)})` : '')); }
);

let phys = null;
let potatoGame = null, potatoDoorObj = null, doorSel = null;
let pvpDead = false, pvp = null, pvpBtn = null, deadHeads = null, pvpItems = null, pvpPowers = {}, eatCool = 0;      // (pvpPowers: what I am carrying: tr triple shot, um umbrella, bm bomb ms left)
let fish = null, toss = null, fwToss = null, wall = null, weather = null, ties = null, mirror = null, clouds = null, flashlights = null, touchUI = null;
let modalOpen = false;                       // the tie lightbox (or anything like it) is on screen: the game stands back     // thrown things (toss.js) and the photo wall (photowall.js)
const knock = { x: 0, z: 0 };     // a little push from being hit by something thrown (fades away by itself)
let conga = null, haunt = null, parade = null, skyfx = null;       // conga lines, haunting, rat parade, rare skies
import { stickerName, MAX_STICKERS, STICKERS as STICKER_DEFS, stickerImage } from './stickers.js';
const localStk = (() => { try { const v = JSON.parse(localStorage.getItem('eb_stickers') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } })();
function earnSticker(id) {                      // a sticker for the laptop: earned once, kept in this browser
    let fresh = false;
    if (mp?.addSticker) fresh = mp.addSticker(id);
    else if (!localStk.includes(id)) { localStk.push(id); try { localStorage.setItem('eb_stickers', JSON.stringify(localStk)); } catch { /* fine */ } fresh = true; }
    if (fresh) { toast(`New laptop sticker: ${stickerName(id)}`, 2600); sfx.play('sticker_earned'); slapSticker(id); }
}

/* the sticker slaps onto the screen: it flies in big, hits with a squash, wobbles, stays a moment, then peels away */
{
    const st = document.createElement('style');
    st.textContent = `#slap{position:fixed;left:50%;top:44%;z-index:60;pointer-events:none;transform:translate(-50%,-50%);}
#slap .s{display:block;max-width:min(62vw,300px);max-height:min(42vh,300px);width:auto;height:auto;filter:drop-shadow(0 0 0 #fff) drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 3px 0 #fff) drop-shadow(0 -3px 0 #fff) drop-shadow(0 8px 10px rgba(0,0,0,.35));animation:slap 4s both;transform-origin:50% 50%}
#slap .f{width:min(46vw,220px);height:min(46vw,220px);border-radius:50%;background:#fff;border:4px solid #000;display:flex;align-items:center;justify-content:center;text-align:center;font:700 26px Averia Libre,sans-serif;color:#1c1814;animation:slap 4s both;box-shadow:0 8px 14px rgba(0,0,0,.35)}
@keyframes slap{0%{transform:scale(3.2) rotate(-18deg);opacity:0}9%{transform:scale(3.2) rotate(-18deg);opacity:1}17%{transform:scale(.82,.7) rotate(5deg)}24%{transform:scale(1.07,1.1) rotate(-4deg)}32%{transform:scale(1) rotate(3deg)}30%,85%{transform:scale(1) rotate(-2deg)}100%{transform:translate(0,-30px) scale(1.05) rotate(-6deg);opacity:0}}`;
    document.head.appendChild(st);
    var slapSticker = id => {
        try {
            const def = STICKER_DEFS.find(d => d.id === id); if (!def) return;
            document.getElementById('slap')?.remove();
            const box = document.createElement('div'); box.id = 'slap';
            const e = stickerImage(def.file);
            const show = () => {
                if (e.ok) { const im = document.createElement('canvas'); im.className = 's'; im.width = e.w; im.height = e.h; im.getContext('2d').drawImage(e.img, 0, 0); box.appendChild(im); }
                else { const f = document.createElement('div'); f.className = 'f'; f.textContent = def.name; box.appendChild(f); }
                document.body.appendChild(box); setTimeout(() => box.remove(), 4100);
            };
            if (e.ok) show(); else setTimeout(show, 400);                     // (a moment for the picture to be found; otherwise the plain circle)
        } catch { /* fine */ }
    };
}

addEventListener('eb-sticker', e => earnSticker(e.detail));
/* Two achievements that are found by looking at the world now and then: three cans stacked on each other (bedroom), and the Jenga tower knocked over (museum) */
{
    const cb = new THREE.Box3(), prev = new Map(); let canH = 0;
    setInterval(() => {
        try {
            if (!entered || !phys?.chairs) return;
            if (!IS_MUSEUM) {                                                  // cans: one resting right on top of another, three high, and not moving
                const cans = phys.chairs.filter(it => /^can(\d|\.|$)/i.test(it.node?.name ?? '')).map(it => { cb.setFromObject(it.node); const c = cb.getCenter(new THREE.Vector3()), sz = cb.getSize(new THREE.Vector3()); return { c, h: sz.y, w: Math.max(sz.x, sz.z), id: it.node.uuid }; });
                const still = cans.filter(c => { const p = prev.get(c.id); prev.set(c.id, c.c.clone()); return p && p.distanceTo(c.c) < 0.01; });
                if (!still.length) return;
                canH = canH || Math.min(...still.map(c => c.h));
                const on = (a, b) => { const dy = b.c.y - a.c.y; return Math.hypot(b.c.x - a.c.x, b.c.z - a.c.z) < a.w * 0.6 && dy > canH * 0.75 && dy < canH * 1.4; };     // (b sits on a)
                for (const a of still) for (const b of still) if (a !== b && on(a, b)) for (const c of still) if (c !== a && c !== b && on(b, c)) { earnSticker(10); return; }
            } else if (!PVP && !POTATO) {                                      // jenga: a good number of blocks well away from where the tower stands
                const J = MUSEUM.jenga; let away = 0;
                for (const it of phys.chairs) { if (!it.jenga) continue; const t = it.body.translation(); if (Math.hypot(t.x - J.x, t.z - J.z) > 0.75) away++; }
                if (away >= 9) earnSticker(11);
            }
        } catch { /* fine */ }
    }, 700);
}

try {                                          // a sticker for having visited the bedroom, the museum and the arena
    const key = PVP ? 'pvp' : POTATO ? 'museum' : IS_MUSEUM ? 'museum' : 'room', seen = new Set(JSON.parse(localStorage.getItem('eb_visited') || '[]')); seen.add(key);
    localStorage.setItem('eb_visited', JSON.stringify([...seen]));
    if (['room', 'museum', 'pvp'].every(k => seen.has(k))) setTimeout(() => earnSticker(2), 8000);
} catch { /* fine */ }
let fanAct = null, fanOn = true; try { fanOn = sessionStorage.getItem('eb_fan') !== '0'; } catch { /* fine */ }
const fanSpin = { get on() { return fanOn; }, set(on) { fanOn = !!on; try { sessionStorage.setItem('eb_fan', on ? '1' : '0'); } catch { /* fine */ } } };
let bedroom = null, outside = null;   // the bedroom's things to use (bedroom.js); the view out of its window (outside.js)       // the bedroom's things to use: light, laptop, chairs (bedroom.js)
let rats = null;
let operator = null, heldByOp = null;   // operator mode (operator.js); and when the operator has picked ME up: { until, vx.. }
let mp = null;            // multiplayer (multiplayer.js), or null while no server address is set

async function onLoaded(gltf) {
    const root = gltf.scene;
    scene.add(root);

    root.traverse(o => {
        if (!o.isMesh) return;
        o.frustumCulled = true;
        const m = o.material;
        if (m && m.emissiveIntensity > 12) m.emissiveIntensity = 12;   // very hot bulbs cause fireflies when ray traced
        const glass = !!(m && m.transmission > 0);
        if (glass) {
            // Glass: real refraction in the live view; thickness helps three's transmission pass.
            m.thickness = m.thickness || 0.02;
            m.userData.tx = m.transmission; m.userData.op = m.opacity; m.userData.tr = m.transparent; glassMats.add(m);
            m.envMapIntensity = 1;
        }
        o.castShadow = !glass;          // live-view sun shadows (glass bottles would cast solid ones)
        o.receiveShadow = true;
    });

    root.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(root);
    floorY = IS_MUSEUM ? MUSEUM.spawn.y : bounds.min.y;

    // The ceiling fan's light: put the panel right under the fixture, and keep the visible bowl from blowing out.
    const fan = IS_MUSEUM ? null : root.getObjectByName('fan_body');
    if (fan) {
        const fb = new THREE.Box3().setFromObject(fan);
        const c = fb.getCenter(new THREE.Vector3());
        fanLight.position.set(c.x, fb.min.y - 0.03, c.z);
        fan.traverse(o => { if (o.isMesh && o.material?.name === 'glow') { o.material = o.material.clone(); o.material.emissiveIntensity = FAN_LIGHT.glow; } });
    } else if (!IS_MUSEUM) {
        console.warn('fan_body not found: using the default fan light position');
    }

    // Animations (fan blades, floating star) run in the live view. A photo freezes them at the moment you press the button.
    if (gltf.animations?.length) {
        mixer = new THREE.AnimationMixer(root);
        gltf.animations.forEach(c => { const a = mixer.clipAction(c); a.play(); if (c.name === 'PlaneAction') fanAct = a; });          // (PlaneAction turns the fan blades: the fan can be switched off)
        if (fanAct && !fanOn) fanAct.timeScale = 0;
    }

    let physicsArgs;
    if (IS_MUSEUM) {
        const museum = setupMuseum(root);
        if (POTATO) flattenTextures(root);       // hot potato (and couch play): every textured material becomes its average colour
        placeStart();
        physicsArgs = {
            THREE, chairNodes: [], propNodes: [], blockNodes: museum.blocks, floorPads: museum.floorPads, solidBoxes: museum.solidBoxes, statics: museum.statics, boundary: PVP || POTATO ? null : museum.boundary,          // (the arena has no invisible wall: walk off the edge and you fall)
            outOfBounds: (PVP || POTATO) && museum.boundary ? (() => { const bb = new THREE.Box3().setFromObject(museum.boundary).expandByScalar(5); return (x, z) => !(x > bb.min.x && x < bb.max.x && z > bb.min.z && z < bb.max.z); })() : null,      // (and too far from the museum counts as out)
            scenery: POTATO ? [] : [{ node: root.getObjectByName('Plane015'), tag: 'mountain' }, { node: root.getObjectByName('Cube'), tag: 'tower' }],      // far-off scenery that balls and arrows can hit
            room: null, floorTop: museum.blockFloor, vertical: true, respawnBelow: MUSEUM.spawn.y - (PVP || POTATO ? 22 : MUSEUM.fallLimit),
            respawn: MUSEUM.respawn, onRespawn: () => { sfx.play('fall'); if (POTATO) { if (potatoGame) potatoGame.onFall(); else placeStart(); slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; return; } if (PVP && mp) { if (pvp?.playing) mp.sendFall(); else respawnInArena(); slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; return; } player.yaw = MUSEUM.respawn.yaw; player.pitch = 0; slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; toast('Back to the museum', 1500); earnSticker(12); },
            playerStart: { x: player.pos.x, y: player.pos.y - EYE_ABOVE_FEET, z: player.pos.z },
        };
    } else {
        const chairNodes = CHAIRS.map(c => ({ node: root.getObjectByName(c.name), mass: c.mass })).filter(c => c.node);
        const propNodes = findProps(root);
        {   // the toy car comes off the bookshelf as its own prop; the mannequin head and its hats become ONE object (a group, so they move, fall and are thrown together)
            const car = root.getObjectByName('sienna_bus');
            if (car) { root.attach(car); propNodes.push({ node: car, mass: 0.25 }); }
            const parts = ['manequinn_head', 'where\'s_waldo_hat', 'cap1', 'cap2'].map(n => root.getObjectByName(n)).filter(Boolean);
            if (parts.length) {
                const grp = new THREE.Group(); grp.name = 'mannequin_set'; root.add(grp); root.updateWorldMatrix(true, true);
                for (const o of parts) grp.attach(o);
                propNodes.push({ node: grp, mass: 1.3 });
            }
        }
        buildObstacles(root, new Set([...chairNodes, ...propNodes].map(c => c.node)));
        console.log(`collision boxes: ${obstacles.length}, chairs: ${chairNodes.length}, props: ${propNodes.length}`);
        placeStart();
        physicsArgs = {
            THREE, chairNodes, propNodes, statics: staticNodes, obstacles: solidBoxes, playerBoxes: obstacles.filter(o => !solidBoxes.includes(o) && !NO_PLAYER_BOX.has(o.name)), room: roomBox, floorTop: 0, ceilingY: CEILING_Y,
            playerStart: { x: player.pos.x, z: player.pos.z },
            vertical: true,                                         // gravity + real jumps in the bedroom too, so you can leap onto the bed
            bouncy: (x, z, fy) => fy > 0.5 && x > BED.minX && x < BED.maxX && z > BED.minZ && z < BED.maxZ,      // the mattress is springy
        };
    }
    try {
        const { createPhysics } = await import('./physics.js');
        phys = await createPhysics(physicsArgs);
        if (phys.chairs.length) $('reset-chairs').classList.remove('hidden');
    } catch (e) {
        console.warn('Physics unavailable, falling back to simple collision:', e);
    }

    if (IS_MUSEUM) scene.background = new THREE.Color(0x000000);      // the dome is the sky
    else try { await makeSky(); }
    catch (e) { console.warn('Sky texture unavailable (photos will be off):', e); photosSupported = false; scene.background = new THREE.Color('#bcd7e8'); }

    installFocusAid(scene);
    if (IS_MUSEUM || params.has('lights')) setupLights(root);
    setupCameraPanel();
    if (phys) {
        try {
            if (insideLaptop) throw new Error('inside the laptop: no multiplayer');
            const { createMultiplayer } = await import('./multiplayer.js');
            mp = await createMultiplayer({ THREE, scene, camera, player, getPhys: () => phys, world: IS_MUSEUM ? 'museum' : 'room', loader, isTouch, focusAid: installFocusAid, flatten: POTATO ? flattenTextures : null });
            if (POTATO && mp) try {                                  // hot potato: the overhead camera, the rounds, the potato, the explosions
                const { createPotatoGame } = await import('./potatogame.js');
                potatoGame = createPotatoGame({ THREE, scene, camera, player, mp, phys, sfx, loader, toast, eyeAbove: EYE_ABOVE_FEET, headScale: mp.headScale,
                    placeMe: (x, z, y, keep) => { phys?.teleportPlayer(x, z, y); player.pos.set(x, y + EYE_ABOVE_FEET, z); if (!keep) { phys?.setVy?.(0); slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; skid.x = skid.z = 0; } },
                    setSpectating: on => { pvpDead = on; if (on) keys.clear(); },
                    getFeetY: () => player.pos.y - EYE_ABOVE_FEET, fireworks: (p, c) => fwToss?.firework(p, -1, c) });
                camOverride = c => potatoGame.cam(c);
            } catch (e) { console.warn('Hot potato unavailable:', e); }
            if (IS_MUSEUM && !PVP && !POTATO) try {                 // the doorway on the far tower that leads to the game
                const { createPotatoDoor } = await import('./potatogame.js');
                potatoDoorObj = createPotatoDoor({ THREE, scene, spot: MUSEUM.potatoDoor });
                const closed = root.getObjectByName('Text006') || root.getObjectByName('Text.006'); if (closed) closed.visible = false;          // (the "Exhibition Closed" sign: it is open now. The loader drops the dot from a node's name: Text.006 becomes Text006)
            } catch (e) { console.warn('Potato door unavailable:', e); }
            if (!PVP && !POTATO) try {                                         // operator mode (press 8): fly around and move other visitors (needs the server key)
                const { createOperator } = await import('./operator.js');
                operator = createOperator({ THREE, camera, player, mp, keys, toast, onEnter: () => { keys.clear(); slide = null; }, onExit: () => { keys.clear(); phys?.setVy?.(0); } });
                try { const { createRats } = await import('./rats.js'); rats = createRats({ THREE, scene, loader, phys, mp, player, lite: LITE }); mp.setRatsHandler?.(r => rats.set(r?.id ?? null, r?.n ?? 0, r?.seed ?? 1).catch(() => {})); } catch (e) { console.warn('Rats unavailable:', e); }
                mp.setOpHandler?.(m => { if (m.t === 'opforce') onOperatorForce(m); else operator.handle(m); });
                try {                                              // together: conga lines, hauntings and the rat parade
                    const [cg, hn, pr] = await Promise.all([import('./conga.js'), import('./haunt.js'), import('./parade.js')]);
                    conga = cg.createConga({ THREE, scene, camera, player, mp, toast, sfx });
                    haunt = hn.createHaunt({ THREE, scene, sfx }); mp.setHauntHandler(ms => haunt.start(ms));
                    parade = pr.createParade({ THREE, scene, loader, phys, mp, player, lite: LITE });
                    mp.setParadeHandler(id => { parade.set(id).catch(() => {}); sfx.loop('parade_music', id != null); });
                } catch (e) { console.warn('Group extras unavailable:', e); }
            } catch (e) { console.warn('Operator mode unavailable:', e); }
        } catch (e) { console.warn('Multiplayer unavailable:', e); }
        if (!IS_MUSEUM) try {                                     // the bedroom: switch the light, use the laptop, sit in the chairs
            const { createBedroom } = await import('./bedroom.js');
            bedroom = createBedroom({ focusAid: installFocusAid, THREE, scene, root, camera, player, phys, fanLight, isTouch, toast, fanSpin, getNight: () => params.has('night') ? +params.get('night') || 0 : (outside?.skyNight ?? nightAt(Date.now())), crowd: () => (mp?.players.length ?? 0) + 1, others: () => mp?.players.map(p => ({ x: p.pos.x, z: p.pos.z })) ?? [], stickers: () => mp?.roomStickers?.() ?? localStk, headsNear: (x, y, z, r) => mp?.headsNear?.(x, y, z, r) ?? [], eyeOffset: () => EYE_HEIGHT + floorY,
                canAct: () => entered && !modalOpen && !camPanelOpen && !albumOpen && photo.state === 'idle' && !operator?.active,
                onSit: on => { keys.clear(); slide = null; drift.x = drift.z = 0; knock.x = knock.z = 0; if (on) kneel = 0; },
                onModal: open => {
                    modalOpen = open;
                    if (open) { keys.clear?.(); toss?.cancel(); if (document.pointerLockElement) document.exitPointerLock(); }
                    else if (!isTouch) relockOnClick = true;
                } });
        } catch (e) { console.warn('Bedroom extras unavailable:', e); }
        if (!IS_MUSEUM && !ULTRA) (LITE ? new Promise(res => { const w = setInterval(() => { if (entered) { clearInterval(w); res(); } }, 500); }) : Promise.resolve()).then(() => import('./outside.js')).then(({ createOutside }) => createOutside({ THREE, scene, camera, renderer, loader, sfx, lite: LITE, wsBase: mp?.wsBase ?? '', roomCode: mp?.roomCode ?? '', url: LITE ? './models/museum-ultra.glb' : './models/museum.glb' })).then(o => { outside = o; }).catch(e => console.warn('The view outside is unavailable:', e));          // (loads in the background)
        // tossables (Q = ball, hold left click = bow)
        try {
            const { createToss } = await import('./toss.js');
            if (IS_MUSEUM && !isTouch && !POTATO) {              // solid clouds that light up when fireworks burst near them (desktop only: phones keep it light)
                try { const { createClouds } = await import('./clouds.js'); clouds = createClouds({ THREE, scene, camera, floorY: MUSEUM.spawn.y }); } catch (e) { console.warn('Clouds unavailable:', e); }
            }
            if (IS_MUSEUM && !PVP && !POTATO) {                            // the fish game: shoot the sketched bullseye on the tower (not in the arena)
                try { const { createFishGame } = await import('./fish.js'); fish = createFishGame({ THREE, scene, camera, mp, floorY: MUSEUM.spawn.y, loader, phys, fireworks: (p, c) => { try { toss?.firework(p, -1, c); } catch {} }, bullseye: MUSEUM.bullseye, isRaining: () => !!weather?.drizzling, toast: msg => toast(msg, 900), getName: () => mp?.name ?? 'You' }); } catch (e) { console.warn('Fish game unavailable:', e); }
            }
            { const tz = createToss({ THREE, scene, camera, player, phys, mp, isDead: () => pvpDead, headHit: PVP ? { r: 0.42 } : null, isTriple: () => !!pvpPowers.tr, shield: () => pvpPowers.um ? { front: isGuarding() } : null, fishGame: fish, onFirework: (p, cols) => { clouds?.glow(p, cols); weather?.glow?.(p, cols); }, knockPlayer: (vx, vz) => { knock.x += vx; knock.z += vz; }, eyeAboveFeet: EYE_ABOVE_FEET, getWeather: () => weather, hoop: IS_MUSEUM ? { wall: new THREE.Vector3(-18.9, 0, -8.1), out: new THREE.Vector3(-1, 0, 0), rimY: 8.9 } : null, overStructure: IS_MUSEUM && root.getObjectByName(MUSEUM.boundary) ? (() => { const bb = new THREE.Box3().setFromObject(root.getObjectByName(MUSEUM.boundary)); return (x, z) => x > bb.min.x && x < bb.max.x && z > bb.min.z && z < bb.max.z; })() : null }); if (POTATO) fwToss = tz; else toss = tz; }
        } catch (e) { console.warn('Tossables unavailable:', e); }
        // the red PvP button on the landing at the top of the lower stairs, and (in the arena) the hearts, clock and scores
        if (IS_MUSEUM && !POTATO) {
            try {
                const { createPvpButton } = await import('./button.js');
                pvpBtn = await createPvpButton({ THREE, scene, camera, loader, phys, spot: MUSEUM.pvpButton,
                    hint: PVP ? 'Click to leave the arena' : 'Click to enter the PvP arena',
                    onPress: () => leaveTo(pvpHref(!PVP)) });
            } catch (e) { console.warn('PvP button unavailable:', e); }
            if (PVP && mp) {
                try {
                    const { createLeaderboardWall } = await import('./leaderboardwall.js');
                    const lbWall = window.__lbWall = createLeaderboardWall({ THREE, scene, root });          // the wins leaderboard hangs where the photo wall is
                    const { createPvp } = await import('./pvp.js');
                    const heads = deadHeads = (await import('./deadheads.js')).createDeadHeads({ THREE, scene, phys, mp });
                    const { createPvpItems } = await import('./pvpitems.js');
                    pvpItems = createPvpItems({ THREE, scene, camera, player, mp, phys, hasUmbrella: () => !!pvpPowers.um, alive: () => !pvpDead, guarding: () => isGuarding(), camera, eyeAboveFeet: EYE_ABOVE_FEET, fireworks: (p, c) => toss?.firework(p, -1, c) }); pvpItems.initSelf();
                    pvp = createPvp({ mp, onBoard: b => lbWall.set(b), onRound: () => heads.clear(), items: pvpItems, onEaten: m => heads.removeHid(m.hid),
                        onPowers: p => { pvpPowers = p; phys?.setFallCap?.(p.um ? 2.4 : null); },
                        onKill: m => { if (m.fall) return; const at = m.id === mp.myId ? player.pos : mp.avatarPos(m.id); if (at) heads.spawn(m.id, at, m.hid ?? null); }, respawnMe: respawnInArena, setDead: d => { pvpDead = d; if (d) { toss?.cancel(); keys.clear(); slide = null; startAerial(); } else aerial = null; }, toast });
                } catch (e) { console.warn('PvP unavailable:', e); }
            }
        }
        // the tie rack (museum only; not in hot potato: nobody is near it, and phones need the memory)
        if (IS_MUSEUM && !POTATO) {
            try {
                const { createTies } = await import('./ties.js');
                const R = MUSEUM.tieRack;
                ties = createTies({ THREE, scene, camera, player, mp, loader, renderer, shared: LITE, spot: { x: R.x, y: MUSEUM.spawn.y, z: R.z, yaw: R.yaw, scale: R.scale }, isTouch,
                    getMovers: () => {          // everything flying or rolling around that can knock the ties: balls, arrows and loose objects
                        const out = [];
                        for (const m of toss?.movers?.() ?? []) out.push(m);
                        for (const it of phys?.chairs ?? []) {
                            const b = it.body; if (!b) continue;
                            const p = b.translation(), v = b.linvel();
                            out.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, r: Math.max(0.12, Math.min(0.4, it.radius || 0.2)) });
                        }
                        return out;
                    },
                    onModal: open => {
                        modalOpen = open;
                        if (open) { keys.clear?.(); toss?.cancel(); if (document.pointerLockElement) document.exitPointerLock(); }
                        else if (!isTouch) relockOnClick = true;          // back to the game: one click captures the mouse again
                    } });
            } catch (e) { console.warn('Tie rack unavailable:', e); }
            if (!PVP && !POTATO && mp) try {                                  // the mirror leaning on the end of the tie rack: see yourself, and press E to pick a camera head
                const { createMirror } = await import('./mirror.js');
                const Mi = MUSEUM.mirror;
                mirror = createMirror({ THREE, scene, camera, player, mp, renderer, spot: { x: Mi.x, y: MUSEUM.spawn.y, z: Mi.z, yaw: Mi.yaw }, isTouch,
                    onModal: open => {
                        modalOpen = open;
                        if (open) { keys.clear?.(); toss?.cancel(); if (document.pointerLockElement) document.exitPointerLock(); }
                        else if (!isTouch) relockOnClick = true;
                    } });
            } catch (e) { console.warn('Mirror unavailable:', e); }
        }
        if (!IS_MUSEUM && mp) { try { const { loadWornTies } = await import('./ties.js'); loadWornTies({ THREE, mp, loader }); } catch (e) { console.warn('Worn ties unavailable:', e); } }      // (the room has no rack, but you keep your tie on)
        // weather (museum only): the same for everyone, taken from the clock. Not on the Xbox, nor in couch play on a phone: it stays a clear day there (less memory)
        if (IS_MUSEUM && !XBOX && !COUCH_PHONE) {
            try {
                const { createWeather } = await import('./weather.js');
                weather = createWeather({ THREE, scene, camera, phys, forceNight: PVP ? 1 : null, skyDomes: skyDome, getPT: () => PT, onDim: d => { weatherDim = d.cloud; weatherDark = d.dark; weatherNight = d.night; applyLights(); } });
                try { const { createSkyFx } = await import('./skyfx.js'); skyfx = createSkyFx({ THREE, scene, camera, phys, sfx, museum: IS_MUSEUM, params }); } catch (e) { console.warn('Rare skies unavailable:', e); }
                if (!PVP) mp?.setSkyHandler?.(s => weather.setSky?.(s.weather ?? null, s.night ?? null));      // the operator can set the weather and time of day for everybody
                weather.setSkyOverlay?.((cv, info) => clouds?.paintSky(cv, info));      // photos: the soft clouds are painted into the sky picture
            } catch (e) { console.warn('Weather unavailable:', e); }
        }
        // flashlights that turn up on rails at night (museum only; none on the Xbox, where it is always day)
        if (IS_MUSEUM && !XBOX) {
            try {
                const { createFlashlights } = await import('./flashlights.js');
                flashlights = createFlashlights({ THREE, scene, root, camera, phys, getNight: () => weatherNight, spawn: { x: MUSEUM.spawn.x, y: MUSEUM.spawn.y, z: MUSEUM.spawn.z } });
                weather?.setPhotoLights?.(() => flashlights?.cones() ?? []);
            } catch (e) { console.warn('Flashlights unavailable:', e); }
        }
        // the photo wall (museum only, and only with multiplayer, since the pictures live on the server)
        if (IS_MUSEUM && mp && !PVP && !POTATO) {                   // (in the arena the leaderboard hangs there instead)
            try {
                const { createPhotoWall } = await import('./photowall.js');
                wall = createPhotoWall({ THREE, scene, camera, renderer, root, mp, onZoomChange: open => { if (open) { try { document.exitPointerLock(); } catch { /* fine */ } pointerLocked = false; } else relockOnClick = true; document.body.classList.toggle('wall-zoom-on', open); } });
                wall.onNote = text => {
                    const b = $('album-wall'); if (!b) return;
                    b.textContent = text; b.disabled = true; clearTimeout(b._t);
                    b._t = setTimeout(() => { b.textContent = 'Hang on the wall'; b.disabled = false; }, 2400);
                };
                if (!isTouch) $('album-wall')?.classList.remove('hidden');          // (phones and tablets can see the wall, but not hang photos on it)
            } catch (e) { console.warn('Photo wall unavailable:', e); }
        }
    }
    window.__room = { THREE, camera, get potatoGame() { return potatoGame; }, get camOverride() { return camOverride; }, set camOverride(f) { camOverride = f; }, get rats() { return rats; }, get conga() { return conga; }, get haunt() { return haunt; }, get parade() { return parade; }, get skyfx() { return skyfx; }, get fanSpin() { return fanSpin; }, earnSticker, pickArenaSpawn: () => pickArenaSpawn(), setHighlight, get hlNode() { return hlNode; }, get bedroom() { return bedroom; }, get outside() { return outside; }, get operator() { return operator; }, get heldByOp() { return heldByOp; }, get mirror() { return mirror; }, get pvpItems() { return pvpItems; }, get deadHeads() { return deadHeads; }, get pvp() { return pvp; }, get pvpBtn() { return pvpBtn; }, respawnInArena, hopDir: (...a) => hopDir(...a), get slide() { return slide; }, get roomBox() { return roomBox; }, get obstacles() { return obstacles; }, get solids() { return solidBoxes; }, get skid() { return skid; }, get ties() { return ties; }, get fish() { return fish; }, get mp() { return mp; }, get toss() { return toss; }, get clouds() { return clouds; }, get flashlights() { return flashlights; }, get weather() { return weather; }, get wall() { return wall; }, knock, IS_MUSEUM, obstacles, THREE, scene, camera, bounds, root, player, phys, renderer, fanLight, sun, fill, photo, takePhoto, albumAdd, framedBlob, openAlbum, applyHalation, focusDistanceAtCrosshair, denoiseCanvas, nudgeFocus, toggleFocusAuto, focusUniforms, getTracer, makePhotoCamera, applyLights, LIGHTS, toggleCameraPanel, applyCamera, applyGrain, get apertureT() { return apertureT; }, get isoStops() { return isoStops; }, get sunLight() { return sunLight; } };
    $('hud').classList.remove('hidden');
    if (isTouch) {
        $('stick-l').classList.remove('hidden'); $('stick-r').classList.remove('hidden');
        try {
            const { createTouchUI } = await import('./touch.js');
            touchUI = createTouchUI({
                prefs: touchPrefs, savePrefs: saveTouchPrefs, toast,
                react: mp ? k => mp.react(k) : null, faceUrl: mp ? k => mp.faceUrl(k) : null,
                has: { toss: () => !!toss, phys: () => !!phys },
                pvp: ARENA,
                sound: { muted: () => sfx.muted, toggle: () => sfx.toggleMute() },
                jump: () => { if (phys && entered && !pvpDead && jumpOn && !modalOpen && !camPanelOpen) doJump(); },
                hold: on => dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'ShiftLeft', key: 'Shift', bubbles: true })),      // (the Slide / Guard button is the Shift key held down)
                fullscreen: fsSupported ? { active: inFullscreen, toggle: () => goFullscreen(!inFullscreen()) } : null,
                grab: () => { if (!phys || photo.state !== 'idle') return; camera.getWorldDirection(aim); phys.grab(camera.position, aim); },
                release: () => phys?.release(),
                throwBall: () => { if (entered && toss && !modalOpen) toss.throwBall(); },
                snap: () => snapPhoto(),
                openAlbum: () => openAlbum(),
                setKneel: on => { if (on) keys.add('ShiftLeft'); else keys.delete('ShiftLeft'); },
                isKneeling: () => keys.has('ShiftLeft'),
                resetObjects: () => $('reset-chairs')?.click(),
                resetJenga: () => $('reset-jenga')?.click(),
                canResetObjects: () => !!$('reset-chairs') && !$('reset-chairs').classList.contains('hidden'),
                canResetJenga: () => !!$('reset-jenga') && !$('reset-jenga').classList.contains('hidden'),
            });
        } catch (e) { console.warn('touch controls unavailable', e); }
        const hint = document.querySelector('#wall-hint'); if (hint) hint.textContent = 'Tap to look closer';
        const wz = document.querySelector('.wz-hint'); if (wz) wz.textContent = 'Tap to close';
    }
    applyQuality();
    refreshAlbumCount();
    if (!photosSupported) { $('photo-btn').disabled = true; $('photo-btn').textContent = 'Photos unavailable'; }
    if (perfPlainGlass) setPlainGlass(true);
    perf.init();
    $('bar-fill').style.width = '100%';
    $('loader').classList.add('hidden');
    $('intro').classList.remove('hidden');
    if (params.has('enter')) enter();
    // Quietly fetch the path tracer's code while the visitor reads the intro, so the first photo starts sooner.
    // It also builds the scene's ray-tracing structure then (the slow part of the first photo), while nobody is waiting for it.
    if (photosSupported && !isTouch && perf.tier <= 1 && !params.has('nopreload')) setTimeout(async () => {      // (never on phones and tablets: ray-traced photos are off there)
        try {
            const t = await getTracer();
            if (photo.state === 'idle') { camera.updateMatrixWorld(true); t.setScene(scene, camera); photo.firstBuild = false; }
        } catch (e) { /* the first photo will try again and report the problem */ }
    }, 2500);
}

/* ------------------------------------------------------------------ navigation */
const player = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 };
const keys = new Set();
let pointerLocked = false;
let entered = false;
let dragId = null;

function placeStart() {
    if (IS_MUSEUM) {
        const sp = MUSEUM.spawn;
        player.pos.set(sp.x, sp.y + EYE_ABOVE_FEET, sp.z);
        player.yaw = sp.yaw;
        player.pitch = 0;
    } else {
        // Just inside the door, looking across the room at the dresser and the glass bottles.
        player.pos.set(3.0, floorY + EYE_HEIGHT, 1.45);
        player.yaw = 0.93;
        player.pitch = -0.05;
    }
    const q = params.get('pos');      // ?pos=x,z,yaw,pitch[,floorY] (testing)
    if (q) {
        const [x, z, yaw, pitch, fy] = q.split(',').map(Number);
        const y = IS_MUSEUM ? (Number.isFinite(fy) ? fy : MUSEUM.spawn.y) + EYE_ABOVE_FEET : floorY + EYE_HEIGHT;
        player.pos.set(x, y, z);
        player.yaw = yaw || 0;
        player.pitch = pitch || 0;
    }
}

/* Full screen on phones and tablets (hides the browser's address bar). Works from a tap where the browser allows it: Chrome on Android and iPad Safari do; iPhone browsers don't offer it. */
const fsEl = document.documentElement;
const fsSupported = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
const inFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
async function goFullscreen(on = true) {
    try {
        if (on && !inFullscreen()) {
            await (fsEl.requestFullscreen ? fsEl.requestFullscreen({ navigationUI: 'hide' }) : fsEl.webkitRequestFullscreen());
            try { await screen.orientation?.lock?.('landscape'); } catch { /* not allowed here: fine */ }
        } else if (!on && inFullscreen()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); try { screen.orientation?.unlock?.(); } catch { /* fine */ } }
    } catch { /* the browser said no: carry on in the normal view */ }
}
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => { setTimeout(() => dispatchEvent(new Event('resize')), 150); });
function enter() {
    try { if (sessionStorage.getItem('eb_lowmsg') === '1') { sessionStorage.removeItem('eb_lowmsg'); setTimeout(() => toast('Your device ran low on memory, so this is running in the lightest mode.', 5000), 1500); } } catch { /* fine */ }
    if (isTouch && fsSupported && !params.has('nofs')) goFullscreen(true);
    sfx.start(); sfx.play('enter');
    if (!COUCH_PHONE) sfx.loop(POTATO ? 'music_potato' : PVP ? 'music_pvp' : IS_MUSEUM ? 'music_museum' : 'music_room', true);          // (no music in couch play on a phone)
    $('intro').classList.add('hidden');
    entered = true;
    mp?.start();
    touchUI?.coach();
    if (XBOX && !params.has('split') && !document.fullscreenElement) { try { document.documentElement.requestFullscreen?.().catch?.(() => {}); } catch { /* fine */ } }          // (the Xbox browser: the whole screen for the game)
    if (!isTouch && !params.has('nolock')) {
        try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
    }
}
$('enter').addEventListener('click', enter);
document.addEventListener('click', e => { if (e.target.closest?.('button, .tbtn') && !e.target.closest('#enter')) sfx.play('ui_click'); }, true);      // (every button gets the click sound)

document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
    if (pointerLocked) relockOnClick = false;
    if (pointerLocked && (modalOpen || albumOpen || photo.state !== 'idle' || camPanelOpen)) { document.exitPointerLock(); pointerLocked = false; }   // never keep the mouse captured behind the album or a photo
    if (!pointerLocked) toss?.cancel();               // (letting go of the mouse mid-draw drops the bow)
    if (!pointerLocked && entered && !isTouch && !modalOpen && photo.state === 'idle' && !albumOpen && !camPanelOpen && !wall?.zoomed) {
        // Esc (which releases the mouse) now opens the camera settings instead of the welcome message.
        if (camPanelAvailable) toggleCameraPanel(true);
        else $('intro').classList.remove('hidden'), entered = false;
    }
});


/* the little six-point star with an exclamation mark: on the corner of the welcome name tag and the "?" card; it opens a short note about how this was made.
   The note is a small name tag of its own, with a happy face and an angry face to vote with (the votes are kept privately on the server; only the operator can see the totals). */
{
    const pts = []; for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6 - Math.PI / 2, r = i % 2 ? 7.6 : 11.6; pts.push(`${(12 + Math.cos(a) * r).toFixed(2)},${(12 + Math.sin(a) * r).toFixed(2)}`); }
    const starSvg = () => `<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="${pts.join(' ')}" fill="#95D4F0" stroke="#1c1814" stroke-width="1.4" stroke-linejoin="round"/><g transform="rotate(-7 12 12)"><path d="M9.7 5.2C10.9 4.3 13.2 4.5 14 5.9C14.4 8.1 13.3 10.5 13 13.3C12.8 14.3 11.3 14.4 11 13.3C10.5 10.9 9.2 8 9.7 5.2Z" fill="#ffffff" stroke="#1c1814" stroke-width="1.1" stroke-linejoin="round"/><path d="M10.4 15.7C11.2 14.5 13.4 14.8 13.7 16.1C14.1 17.4 13.2 18.6 11.9 18.5C10.6 18.6 9.8 16.9 10.4 15.7Z" fill="#ffffff" stroke="#1c1814" stroke-width="1.1" stroke-linejoin="round"/></g></svg>`;
    const note = document.createElement('div');
    note.id = 'ai-note'; note.className = 'panel hidden'; note.setAttribute('role', 'dialog'); note.setAttribute('aria-label', 'AI Notice');
    note.innerHTML = '<div class="ain-head"><span class="nt-slot"></span><h1>AI Notice</h1><svg class="ain-scribble" viewBox="0 0 250 14" aria-hidden="true"><path d="M0 4L21 6.5L42 5L62 7L83 7L104 2.5L125 2L146 8.7L167 4L188 4L208 10L229 6L250 8.7"/></svg></div>'
        + '<p class="ai-text">3D experience coded using artificial intelligence. Ideated, modeled, and guided by human hands and mind.</p>';
    const star = document.createElement('div'); star.className = 'ai-star ain-star'; star.setAttribute('aria-hidden', 'true'); star.innerHTML = starSvg();
    const ask = document.createElement('p'); ask.className = 'ai-thanks'; ask.textContent = 'Was it okay to use AI like this? Your vote is private and anonymous.';
    const votes = document.createElement('div'); votes.className = 'ai-votes';
    const vote = (down, label, text) => `<button type="button" class="ai-vote ${down ? 'down' : 'up'}" data-v="${down ? -1 : 1}" aria-label="${label}" aria-pressed="false"><span class="ai-face">${faceSvg(down ? 'angry' : 'grin', 66)}</span><span>${text}</span></button>`;
    votes.innerHTML = vote(false, 'Approve: totally fine', 'Totally fine') + vote(true, 'Disapprove: not really', 'Not really');
    const ok = document.createElement('button'); ok.type = 'button'; ok.id = 'ai-close'; ok.textContent = 'Got it';
    note.append(ask, votes, ok, star);
    let myVote = 0; try { myVote = Number(localStorage.getItem('eb_aivote')) || 0; } catch { /* fine */ }
    const paint = () => { for (const b of votes.querySelectorAll('.ai-vote')) { const on = Number(b.dataset.v) === myVote; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } ask.textContent = myVote ? 'Thank you.' : 'Was it okay to use AI like this? Your vote is private and anonymous.'; };
    paint();
    const sendVote = async v => {
        let dev = ''; try { dev = localStorage.getItem('eb_dev') || ''; if (!/^[a-zA-Z0-9]{8,40}$/.test(dev)) { dev = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => (x % 36).toString(36)).join(''); localStorage.setItem('eb_dev', dev); } } catch { dev = dev || Math.random().toString(36).slice(2, 14); }
        try { const { MULTIPLAYER } = await import('./multiplayer.js'); const base = (params.get('mp') || MULTIPLAYER.url || '').replace(/\/+$/, '').replace(/^ws/, 'http'); if (!base) return; await fetch(`${base}/vote`, { method: 'POST', body: JSON.stringify({ d: dev, v }), headers: { 'Content-Type': 'text/plain' }, keepalive: true }); } catch { /* offline: the vote stays on this device only */ }
    };
    votes.addEventListener('click', e => {
        const b = e.target.closest('.ai-vote'); if (!b) return;
        const v = Number(b.dataset.v); myVote = myVote === v ? 0 : v;          // (tapping the same face again takes the vote back)
        try { localStorage.setItem('eb_aivote', String(myVote)); } catch { /* fine */ }
        paint(); sendVote(myVote);
    });
    document.body.append(note);
    const shut = () => note.classList.add('hidden');
    ok.addEventListener('click', shut);
    note.addEventListener('pointerdown', e => e.stopPropagation());
    addEventListener('keydown', e => { if (e.code === 'Escape' && !note.classList.contains('hidden')) { shut(); e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    window.__aiStar = () => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'ai-star'; b.setAttribute('aria-label', 'About how this was made');
        b.innerHTML = starSvg();
        b.addEventListener('click', e => { e.stopPropagation(); note.classList.remove('hidden'); ok.focus({ preventScroll: true }); });
        return b;
    };
    ($('intro')?.querySelector('.nametag') || $('intro'))?.append(window.__aiStar());
}
/* the "?" button: the controls list again, any time */
{
    let helpStar = null;
    const btn = document.createElement('button');
    btn.id = 'help-btn'; btn.type = 'button'; btn.textContent = '?'; btn.setAttribute('aria-label', 'Show the controls'); btn.setAttribute('aria-haspopup', 'dialog');
    const card = document.createElement('div');
    card.id = 'help'; card.className = 'panel hidden'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Controls');
    document.body.append(btn, card);
    const close = () => {
        if (card.classList.contains('hidden')) return;
        card.classList.add('hidden'); helpStar?.remove(); helpStar = null; document.body.classList.remove('help-on'); modalOpen = false; btn.setAttribute('aria-expanded', 'false');
        if (!isTouch && entered) relockOnClick = true;
    };
    const open = () => {
        const cap = k => `<span class="kc">${k}</span>`;
        const arena = PVP || POTATO;
        const tones = ['blue', 'orange', 'cream', 'paper', 'cream', 'orange'];
        const items = [];                       // [title, keys[], caption]
        items.push(['Want to walk?', ['W', 'A', 'S', 'D'], 'Mouse to look. Arrow keys work too.']);
        items.push(['Kneel down', ['Shift'], 'On a rail, it slides you along it.']);
        items.push(['Jump', ['Space'], arena ? 'Hop over things.' : 'Press 9 to turn jumping on or off.']);
        if (PVP) {
            items.push(['Shoot them', ['Click'], 'Hold to draw the bow, let go to shoot.']);
            items.push(['Stay dry', ['Shift'], 'Hold it to put your umbrella out.']);
            items.push(['Eat a head', ['E'], 'Heals half a heart.']);
        }
        items.push(['Grab something', ['G'], 'Hold it, or use what is lit up.']);
        if (!PVP) items.push(['Shove someone', ['Click'], 'Run up close and click.']);
        items.push(['Throw a ball', ['Q'], 'Hold click to draw the bow.']);
        items.push(['Feeling things?', ['1', '2', '3'], 'Happy, angry, laughing.']);
        items.push(['Be silly', ['J'], 'Hold hands and start a conga line.']);
        items.push(['New name tag', ['O'], 'Change the shape of your tag.']);
        if (!arena) {
            items.push(['Need a photo?', ['P'], 'R works too.']);
            items.push(['Your album', ['L'], 'Arrows flip pages. Esc goes back.']);
            items.push(['Camera settings', ['C'], 'Esc closes them.']);
            items.push(['Zoom', ['+', '\u2212'], 'Page Up and Page Down or scroll work too.']);
            items.push(['Zoom back', ['0'], 'Back to normal zoom.']);
            items.push(['Focus', ['[', ']'], 'Nearer and farther. V switches auto and manual.']);
        }
        items.push(['Leave', ['F'], 'Goes through a door when its button shows.']);
        items.push(['Sound', ['M'], 'Turns sound on and off.']);
        items.push(['Let go', ['Esc'], 'Frees your mouse. Also closes this.']);
        const sq = (t, i, keys, cap_) => `<div class="sq ${tones[i % tones.length]}" style="--r:${[-1, 1, -.8, .8][i % 4]}deg"><i>${i + 1}</i><h2>${t}</h2><div class="kcs${keys.length > 3 ? ' many' : ''}">${keys.map(cap).join('')}</div><p>${cap_}</p></div>`;
        const list = (t, i, rows) => `<div class="sq wide ${tones[i % tones.length]}" style="--r:${[-1, 1, -.8, .8][i % 4]}deg"><i>${i + 1}</i><h2>${t}</h2><ul>${rows.map(([k, v]) => `<li><b>${k}</b><span>${v}</span></li>`).join('')}</ul></div>`;
        let html = '<h1>Do stuff</h1>';
        if (PVP) html += '<p class="hp-rundown">Shoot other players with your bow. Everyone has 3 hearts. Most eliminations in 3 minutes wins.</p>';
        else if (POTATO) html += '<p class="hp-rundown">One player holds the potato. Run into someone to pass it on. Whoever holds it when the timer runs out is out. Last one standing wins.</p>';
        let n = items.length;
        const extra = [];
        if (isTouch) extra.push(list('On a touch screen', n++, [['Left thumb', 'Walk'], ['Right thumb', 'Look around'], ['Tap', 'Shove, or open a photo'], ['Hold on right', 'Draw the bow, let go to shoot'], ['Carry', 'Hold to carry or use'], ['Ball', 'Throw a ball'], ['Photo', 'Take a photo'], ['More', 'Faces, album and the rest']]));
        if (pad?.used || getPads().length > 0) extra.push(list('Controller', n++, [['Left stick', 'Walk'], ['Right stick', 'Look'], ['A', 'Jump'], ['B', 'Kneel (hold)'], ['X', 'Use / sit'], ['Y', 'Pick up (hold)'], ['RT', 'Shove / draw the bow'], ['LT', 'Put the bow away'], ['LB', 'Throw a ball'], ['RB', 'Take a photo'], ['D-pad', 'Left / up / right: happy, angry, laughing'], ['D-pad down', 'This list'], ['View', 'Photo album'], ['Menu', 'Camera settings, or through a door'], ['R3', 'Conga line']]));
        const grid = (isTouch ? extra.splice(0, 1) : []);
        html += `<div class="hp-grid">${grid.join('')}${items.map((it, i) => sq(it[0], i, it[1], it[2])).join('')}${extra.join('')}</div>`;
        card.innerHTML = html;
        const x = document.createElement('button'); x.type = 'button'; x.id = 'help-x'; x.setAttribute('aria-label', 'Close'); x.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#1c1814" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>'; x.addEventListener('click', close); card.prepend(x);
        const gq = document.createElement('button'); gq.type = 'button'; gq.id = 'help-gfx';
        const gqShow = () => { gq.textContent = `Graphics: ${TIERS[perf.tier].name}`; };
        gq.addEventListener('click', () => { const next = (perf.tier + 1) % TIERS.length; perf.choose(next); try { localStorage.setItem('eb_gfx', String(next)); } catch { /* fine */ } gqShow(); });
        gqShow(); card.append(gq);
        const done = document.createElement('button'); done.type = 'button'; done.id = 'help-close'; done.textContent = 'Got it'; done.addEventListener('click', close); card.append(done);
        card.classList.remove('hidden'); document.body.classList.add('help-on'); modalOpen = true;
        helpStar?.remove(); helpStar = window.__aiStar(); helpStar.classList.add('over'); document.body.append(helpStar);
        const placeStar = () => { if (!helpStar?.isConnected) return; const r = card.getBoundingClientRect(); helpStar.style.left = `${Math.min(r.right - 44, innerWidth - helpStar.offsetWidth - 2)}px`; helpStar.style.top = `${Math.max(2, r.top - 26)}px`; };
        placeStar(); setTimeout(placeStar, 420); addEventListener('resize', placeStar); btn.setAttribute('aria-expanded', 'true');
        keys.clear?.(); toss?.cancel?.(); phys?.release?.();
        if (document.pointerLockElement) document.exitPointerLock();
        done.focus({ preventScroll: true });
    };
    btn.addEventListener('click', () => (card.classList.contains('hidden') ? open() : close()));
    addEventListener('keydown', e => { if (e.code === 'Escape' && !card.classList.contains('hidden')) { close(); e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

addEventListener('keydown', e => {
    if (wall?.zoomed) { if (e.code === 'Escape' || e.code === 'Enter') wall.close(); e.preventDefault(); return; }     // a photo from the wall is on screen
    if (albumOpen) {
        if (e.code === 'KeyL' && !e.repeat) closeAlbum();            // L opens the album, so L closes it too
        else if (e.code === 'Escape') albumBack();
        else if (e.code === 'ArrowLeft') albumStep(-1);
        else if (e.code === 'ArrowRight') albumStep(1);
        e.preventDefault();
        return;
    }
    if (e.code === 'KeyL' && !e.repeat && !$('hud').classList.contains('hidden') && photo.state === 'idle') { openAlbum(); return; }
    if ((e.code === 'KeyP' || e.code === 'KeyR') && !e.repeat) { takePhoto(); return; }
    if (photo.state !== 'idle') {
        if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Backspace') exitPhoto();
        e.preventDefault();
        return;
    }
    if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'PageUp') { zoomBy(1.25); e.preventDefault(); return; }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'PageDown') { zoomBy(1 / 1.25); e.preventDefault(); return; }
    if (e.code === 'Digit0' || e.code === 'Numpad0') { zoomTarget = 1; return; }
    if (e.code === 'KeyC' && !e.repeat && camPanelAvailable) { toggleCameraPanel(); return; }
    if (e.code === 'Escape' && camPanelOpen) {
        if (performance.now() - camPanelOpenedAt > 300) {                      // (not the very Esc press that just opened it)
            toggleCameraPanel(false);
            relockOnClick = entered && !isTouch && !params.has('nolock');      // Esc can't re-capture the mouse itself; a click can
        }
        return;
    }
    if (e.code === 'BracketLeft') { if (!e.repeat) focusHoldStart(-1); e.preventDefault(); return; }
    if (e.code === 'BracketRight') { if (!e.repeat) focusHoldStart(1); e.preventDefault(); return; }
    if (e.code === 'KeyV' && !e.repeat) { toggleFocusAuto(); return; }
    if (e.code === 'KeyM' && !e.repeat && entered && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { toast(sfx.toggleMute() ? 'Sound off (M)' : 'Sound on (M)', 1400); return; }
    if (e.code === 'KeyQ' && !e.repeat && entered && toss && !camPanelOpen && !pvpDead) { toss.throwBall(); return; }
    if (['Digit1', 'Digit2', 'Digit3'].includes(e.code) && !e.repeat && entered && mp && !modalOpen && !camPanelOpen && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { mp.react(+e.code.slice(5) - 1); outside?.wave?.(); return; }      // 1 happy, 2 angry, 3 laughing
    if (entered && !modalOpen && !camPanelOpen && !e.repeat && !PVP && mp && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {
        if (e.code === 'KeyJ' && conga) { conga.toggle(); return; }                       // J: take somebody's hand (a conga line), or let go
    }
    if (e.code === 'KeyO' && !e.repeat && entered && !modalOpen && !camPanelOpen && mp && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { const i = mp.setMyTagShape(mp.tagShape + 1); toastTag(mp.tagPreview(i), 2400); sfx.play('tag_change'); return; }
    if (e.code === 'KeyE' && !e.repeat && PVP && entered && !modalOpen && pvpEatHead()) return;
    if (e.code === 'KeyF' && !e.repeat && (doorNear || POTATO) && doorTo) { leaveTo(doorTo.href); return; }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && entered && !modalOpen && !camPanelOpen && !(PVP && pvpPowers.um) && tryStartSlide()) return;      // (in the arena, Shift with an umbrella holds it out, it does not slide)
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && !pvpPowers.um) startSkid();      // (on a rail, Shift slides instead of kneeling)
    if (e.code === 'Digit9' && !e.repeat && entered && !modalOpen && !camPanelOpen && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { jumpOn = !jumpOn; toast(jumpOn ? 'Jumping on (Space)' : 'Jumping off', 1500); return; }
    if (e.code === 'KeyG' && !e.repeat && phys && entered && !modalOpen && !camPanelOpen && photo.state === 'idle' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {      // G (hold) picks something up
        camera.getWorldDirection(aim);
        if (bedroom?.fanAct?.()) { /* the fan, laptop, dial or a record glowing orange: a tap of G uses it */ } else if (ties?.near && !ties.open && !isTouch && ties.openBox && !phys.pickChair(camera.position, aim)) ties.openBox(); else if (phys.grab(camera.position, aim)) sfx.play('grab');
    } else if (e.code === 'Space' && !e.repeat && entered && jumpOn && !modalOpen && !camPanelOpen) doJump();
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space' || (e.code === 'Tab' && entered)) e.preventDefault();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'BracketLeft') focusHoldEnd(-1, FOCUS.step); if (e.code === 'BracketRight') focusHoldEnd(1, FOCUS.step); if (e.code === 'Space' || e.code === 'KeyG') { if (phys?.grabbed) sfx.play('release'); phys?.release(); } });
addEventListener('blur', () => { keys.clear(); phys?.release(); toss?.cancel(); });
const aim = new THREE.Vector3();

canvas.addEventListener('mousemove', e => {
    if (pointerLocked && !modalOpen) look(e.movementX, e.movementY);
});

// Drag to look (mouse when not locked). On a touch screen one thumb walks (a floating stick) and the other looks;
// on the looking side, pressing and holding draws the bow and letting go shoots, a quick tap shoves / opens a photo.
const touchState = { l: null, r: null };
let dragInfo = null;
const moveSide = () => (touchPrefs.lefty ? 'r' : 'l'), lookSide = () => (touchPrefs.lefty ? 'l' : 'r');
canvas.addEventListener('pointerdown', e => {
    if (photo.state !== 'idle' || albumOpen || modalOpen) return;
    if (relockOnClick && !pointerLocked && !camPanelOpen && e.pointerType !== 'touch') {         // back from the camera panel: click to capture the mouse again
        relockOnClick = false;
        try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
        return;
    }
    if (pointerLocked && e.button === 2) { toss?.cancel(); return; }           // right click: put the bow away
    if (pointerLocked && e.button === 0 && phys) {
        // A quick click shoves / opens the door / looks closer at a wall photo (decided when you let go);
        // holding the button down pulls the bow back instead.
        if (pvpDead) return;
        if (toss) toss.pressStart(); else tapAction();
        return;
    }
    if (!entered && !isTouch) return;
    if (e.pointerType !== 'touch' && !pointerLocked && e.button === 0 && wall) {      // (mouse free: click a wall photo to look at it)
        const ph = wall.pick(e.clientX, e.clientY);
        if (ph) { wall.open(ph); return; }
    }
    if (e.pointerType === 'touch') {
        if ($('intro') && !$('intro').classList.contains('hidden')) return;           // the welcome card is up: touches are not for walking yet
        const side = e.clientX < innerWidth / 2 ? 'l' : 'r';
        if (touchState[side]) return;
        const bow = side === lookSide() && !!toss && !!phys;
        const target = !!(wall?.pick?.(e.clientX, e.clientY) || (pvpBtn && !pvpDead && pvpBtn.pick(e.clientX, e.clientY)));      // (this touch landed on a wall photo or the PvP button: it is a tap first, a thumb second)
        const ts = touchState[side] = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, lx: e.clientX, ly: e.clientY, bow, moved: false, t0: performance.now(), target, shown: false };
        if (bow) toss.pressStart();                                                    // (turns into a drawn bow if the thumb stays put)
        touchUI?.dismissCoach();
        if (!target) setTimeout(() => { if (touchState[side] === ts && !ts.shown) { ts.shown = true; placeStick(side, ts.x, ts.y); } }, 160);      // (the round stick only appears once a thumb has stayed down or moved: a quick tap never flashes it)
    } else if (!pointerLocked) {
        dragId = e.pointerId; dragInfo = { x: e.clientX, y: e.clientY, t0: performance.now(), moved: false };
        canvas.classList.add('looking');
    }
    canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') {
        for (const side of ['l', 'r']) {
            const t = touchState[side];
            if (!t || t.id !== e.pointerId) continue;
            if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 12) t.moved = true;
            if (t.moved && !t.shown) { t.shown = true; placeStick(side, t.x, t.y); }
            if (side === lookSide()) {
                if (t.bow && !toss.drawing && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 16) { toss.cancel(); t.bow = false; }     // it was a swipe to look, not a hold
                const aimSlow = t.bow && toss.drawing ? 0.6 : 1;                                                                        // steadier while aiming
                look((e.clientX - t.lx) * 1.4 * touchPrefs.look * aimSlow, (e.clientY - t.ly) * 1.4 * touchPrefs.look * aimSlow);
                t.lx = e.clientX; t.ly = e.clientY;
            }
            t.dx = e.clientX - t.x; t.dy = e.clientY - t.y;
            moveStick(side, t);
        }
    } else if (dragId === e.pointerId) {
        if (dragInfo && Math.hypot(e.clientX - dragInfo.x, e.clientY - dragInfo.y) > 6) dragInfo.moved = true;
        look(e.movementX, e.movementY);
    }
});
const endPointer = e => {
    if (dragId === e.pointerId) {
        dragId = null; canvas.classList.remove('looking');
        if (isTouch && dragInfo && !dragInfo.moved && e.type !== 'pointercancel' && performance.now() - dragInfo.t0 < 400) tapAction(dragInfo.x, dragInfo.y);      // (a click with a trackpad or mouse on a tablet: shove / open the photo under the pointer)
    }
    for (const side of ['l', 'r']) {
        const t = touchState[side];
        if (t?.id !== e.pointerId) continue;
        touchState[side] = null; resetStick(side);
        if (t.bow && toss) {
            if (e.type === 'pointercancel') toss.cancel();
            else {
                const wasDrawing = toss.drawing;
                if (toss.pressEnd()) tapAction(t.x, t.y);                // a quick tap
                else if (wasDrawing) navigator.vibrate?.(15);            // the arrow left the bow
            }
        } else if (!t.bow && !t.moved && (side === lookSide() || t.target) && e.type !== 'pointercancel' && performance.now() - t.t0 < 350) tapAction(t.x, t.y);       // (no bow here: a quick tap still shoves / opens a photo)
    }
};
canvas.addEventListener('pointerup', endPointer);
// What a quick click (or tap) does: shove a block / look closer at a wall photo / (mouse only) open the door.
function tapAction(x, y) {
    const aimLocked = pointerLocked || (pad?.used ?? false);          // (a controller aims the way a locked mouse does)
    if (!phys || (!aimLocked && !isTouch)) return;
    if (pvpBtn && !pvpDead && pvpBtn.pick(aimLocked ? undefined : x, aimLocked ? undefined : y)) { pvpBtn.press(); return; }
    camera.getWorldDirection(aim);
    const near = phys.pickChair(camera.position, aim);
    if (aimLocked && doorNear && doorTo && !near) { leaveTo(doorTo.href); return; }
    const ph = !near && wall && (aimLocked ? wall.pick() : wall.pick(x, y));
    if (ph) { wall.open(ph); return; }
    phys.shove(camera.position, aim);
}
addEventListener('pointerup', e => { if (e.pointerType !== 'touch' && e.button === 0 && toss?.holding && toss.pressEnd()) tapAction(); });

canvas.addEventListener('pointercancel', endPointer);

function stickEl(side) { return $(side === 'l' ? 'stick-l' : 'stick-r'); }
function placeStick(side, x, y) {
    const el = stickEl(side);
    el.style.left = `${x - 60}px`; el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.top = `${y - 60}px`; el.classList.add('on');
}
function moveStick(side, t) {
    const r = 44, d = Math.hypot(t.dx, t.dy) || 1, k = Math.min(1, r / d);
    stickEl(side).firstElementChild.style.transform = `translate(${t.dx * k}px, ${t.dy * k}px)`;
}
function resetStick(side) {
    const el = stickEl(side);
    el.firstElementChild.style.transform = ''; el.classList.remove('on');
    el.style.top = ''; el.style.bottom = ''; el.style.left = ''; el.style.right = '';
    if (side === 'l') el.style.left = 'max(28px, env(safe-area-inset-left))';
    else el.style.right = 'max(28px, env(safe-area-inset-right))';
    el.style.bottom = 'max(28px, env(safe-area-inset-bottom))';
}

/* a game controller (see gamepad.js): it sends the same key presses as the keyboard, walks with the left stick and looks with the right */
let menuLeaveT = -9999;                 // (hot potato: leaving with the Menu button needs two presses, so a slip of the thumb does not end the game)
const pad = createGamepad({
    menuOpen: () => !entered || modalOpen || albumOpen || camPanelOpen || photo.state !== 'idle' || !!wall?.zoomed,
    look: (dx, dy) => { if (entered && !modalOpen) look(dx, dy); },
    fire: down => {
        if (!entered || modalOpen || photo.state !== 'idle' || albumOpen || camPanelOpen || pvpDead || !phys) return;
        if (down) { if (toss) toss.pressStart(); else tapAction(); } else if (toss?.holding && toss.pressEnd()) tapAction();
    },
    cancelBow: () => toss?.cancel(),
    openHelp: () => $('help-btn')?.click(),
    openMenu: () => { if (!entered) return; if ((POTATO || doorNear) && doorTo && !operator?.active) { if (POTATO && performance.now() - menuLeaveT > 2500) { menuLeaveT = performance.now(); toast('Press Menu again to leave', 2400); return; } leaveTo(doorTo.href); return; } toggleCameraPanel(true); },          // (Menu goes through a door when its button is on screen: "Back to the museum" in the games, "Play hot potato" at its door)
    toast: (t, ms) => toast(t, ms),
});
function look(dx, dy) {
    if (photo.state !== 'idle') return;
    player.yaw -= dx * LOOK_SPEED * lookSens / zoom;
    player.pitch = THREE.MathUtils.clamp(player.pitch - dy * LOOK_SPEED * lookSens / zoom, -1.45, 1.45);
}

/* ------------------------------------------------------------------ sliding down a rail (press Shift while standing on one) */
const SLIDE_SPEED = 7;
const potatoLatch = { sig: '', yaw: 0 };       // (hot potato: the camera direction the keys are measured from while they are held)
const POTATO_SPEED = 2.0;                      // hot potato: everybody runs this much faster than the PvP arena
let slide = null;
const drift = { x: 0, z: 0, t: 0 };
const skid = { x: 0, z: 0, at: -9 };                      // the Shift slide in the arena (and when it last began)
const isGuarding = () => PVP && !!pvpPowers.um && !pvpDead && (keys.has('ShiftLeft') || keys.has('ShiftRight'));      // the umbrella held out in front
let skidAirT = 0, skidAirShift = false;                    // how long you have been in the air, and whether Shift was down during it
function startSkid(landing = false) {                      // landing: you came down from a jump with Shift down; that is the only slide that speeds you up
    const now = performance.now();
    if (!ARENA || !entered || pvpDead || pvpPowers.um || slide || !phys?.grounded || (!landing && now - skid.at < 900)) return;
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
    if (!f && !s) f = 1;                                   // standing still: slide the way you are facing
    const l = Math.hypot(f, s);
    f /= l; s /= l;
    const sp = landing ? 13 : 3.5;                         // (landing into a slide: a big burst; sliding on flat ground: only a short glide, no speed-up)
    skid.x = (-Math.sin(player.yaw) * f + Math.cos(player.yaw) * s) * sp;
    skid.z = (-Math.cos(player.yaw) * f - Math.sin(player.yaw) * s) * sp;
    skid.at = now;
}
let hop = null;                                          // the little flight off the end of a handrail
let slidePlace = null;                                   // where the handrail puts you this frame                      // the push you carry through the air after the hop off a rail
function hopDir(hx, hz, outside, x = player.pos.x, z = player.pos.z, fy = player.pos.y - EYE_ABOVE_FEET) {      // which way to hop at the end of a rail: onto solid, wide floor at about this height (never an edge, a drop or the void); back along the rail if there is none
    let best = null, bs = -9;
    for (let k = 0; k < 16; k++) {
        const a = k / 16 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), lx = x + dx * 3.0, lz = z + dz * 3.0;
        const g = phys.groundAt(lx, lz, fy + 3); if (g === -Infinity || g < fy - 1.2 || g > fy + 0.7) continue;       // somewhere to land
        let missing = 0;                                                       // ...with floor all round it, so it is not the very edge of something
        for (let q = 0; q < 6; q++) { const qa = q / 6 * Math.PI * 2, gq = phys.groundAt(lx + Math.cos(qa) * 1.0, lz + Math.sin(qa) * 1.0, fy + 3); if (gq === -Infinity || gq < fy - 1.6 || gq > fy + 1.0) missing++; }
        if (missing > 1) continue;
        const crosses = phys.barrierBetween(x, fy + 0.8, z, lx, fy + 0.8, lz);
        if (crosses !== !!outside) continue;                                   // stay on the inside of the barrier
        const sc = dx * hx + dz * hz + (outside ? 0.3 : 0) - missing * 0.4;
        if (sc > bs) { bs = sc; best = { x: dx, z: dz }; }
    }
    return best || { x: -hx * 0.5, z: -hz * 0.5 };                           // nowhere safe: a small hop back the way you came
}
/* The handrail centre-lines (rails.js, taken from the railing model): Shift near one puts you on it, heading the way you are facing. */
const RAILS = RAIL_PATHS.map(pts => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])); return { pts, cum, len: cum[cum.length - 1] }; });
const RAIL_REACH = 3.4;                                  // how far from a rail (metres, sideways) Shift still puts you on it
const RAIL_TUBE = 0.04;                                  // the rail's radius: you stand on top of it
function railAt(r, s) {                                  // point and direction along a rail at distance s from its start
    s = Math.max(0, Math.min(r.len, s));
    let lo = 0, hi = r.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= s) lo = m; else hi = m; }
    const a = r.pts[lo], b = r.pts[hi], f = (s - r.cum[lo]) / Math.max(1e-6, r.cum[hi] - r.cum[lo]);
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, z: a[2] + (b[2] - a[2]) * f, tx: (b[0] - a[0]) / L, tz: (b[2] - a[2]) / L };
}
function startPathSlide() {
    const px = player.pos.x, pz = player.pos.z, fy = player.pos.y - EYE_ABOVE_FEET;
    camera.getWorldDirection(aim);
    let best = null;
    for (const r of RAILS) for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1], abx = b[0] - a[0], abz = b[2] - a[2], L2 = abx * abx + abz * abz || 1e-6;
        const u = Math.max(0, Math.min(1, ((px - a[0]) * abx + (pz - a[2]) * abz) / L2)), ry = a[1] + (b[1] - a[1]) * u + RAIL_TUBE;
        const dh = Math.hypot(px - (a[0] + abx * u), pz - (a[2] + abz * u)), dy = ry - fy;
        if (dh > RAIL_REACH || dy > 2.6 || dy < -1.4) continue;
        const cost = dh + Math.abs(dy) * 0.5;
        if (!best || cost < best.cost) best = { cost, r, s: r.cum[i] + u * (r.cum[i + 1] - r.cum[i]) };
    }
    if (!best) return false;
    const p0 = railAt(best.r, best.s - 0.8), p1 = railAt(best.r, best.s + 0.8);
    let tx = p1.x - p0.x, tz = p1.z - p0.z; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const look = Math.hypot(aim.x, aim.z) > 0.2 ? (aim.x * tx + aim.z * tz) / Math.hypot(aim.x, aim.z) : 0;      // the way you face decides; downhill only breaks a tie
    const dir = Math.abs(look) > 0.12 ? Math.sign(look) : (p1.y <= p0.y ? 1 : -1);
    slide = { path: best.r, s: best.s, dir, speed: 1.5, outside: false, hx: tx * dir, hz: tz * dir, attach: 1, px: undefined };
    return true;
}
function tryStartSlide() {
    if (!phys?.vertical || slide) return false;
    if (startPathSlide()) return true;
    camera.getWorldDirection(aim);
    const h = phys.findRail(player.pos.x, player.pos.z, player.pos.y - EYE_ABOVE_FEET, aim.x, aim.z);
    if (!h) return false;
    slide = { hx: h.hx, hz: h.hz, speed: 1.5, wide: 0, outside: false, stuck: 0 };
    return true;
}

/* ------------------------------------------------------------------ jumping (press 9 to turn it on, then Space) */
let jumpOn = true, jumpY = 0, jumpV = 0, jumpBase = 0;
function canLetGo() {                                      // letting go of a rail is fine, unless you are looking towards the invisible wall (or already out through it)
    if (!slide) return true;
    if (slide.outside) return false;
    camera.getWorldDirection(aim);
    const px = player.pos.x, pz = player.pos.z, fy = player.pos.y - EYE_ABOVE_FEET, L = Math.hypot(aim.x, aim.z) || 1;
    return !phys.barrierBetween(px, fy + 0.8, pz, px + aim.x / L * 12, fy + 0.8, pz + aim.z / L * 12);
}
const wallUsed = new Set();                                // the walls already kicked off since you last stood on something
let wallCool = 0;
function wallJump() {                                      // in the air next to a wall: Space kicks off it (up, and away from it); you can chain a few up a wall
    if (wallCool > performance.now()) return false;
    const fy = player.pos.y - EYE_ABOVE_FEET + 0.9, from = { x: player.pos.x, y: fy, z: player.pos.z };
    let best = null;
    for (let k = 0; k < 12; k++) {
        const a = k / 12 * Math.PI * 2, h = phys.castSurface(from, { x: Math.cos(a), y: 0, z: Math.sin(a) }, 0.85);
        if (h?.normal && Math.abs(h.normal.y) < 0.4 && (!best || h.dist < best.dist)) best = h;
    }
    if (!best) return false;
    const nl = Math.hypot(best.normal.x, best.normal.z) || 1, nx = best.normal.x / nl, nz = best.normal.z / nl;
    const key = `${Math.round(nx * 2)}|${Math.round(nz * 2)}|${Math.round((nx * best.point.x + nz * best.point.z) / 0.7)}`;      // (which wall: the way it faces and how far along that way it is)
    if (wallUsed.has(key)) return false;                      // once per wall: go and find another
    wallUsed.add(key); wallCool = performance.now() + 200;
    phys.setVy(6.8);
    drift.x = nx * 11; drift.z = nz * 11; drift.t = 0;          // (and a firm shove away from it)
    return true;
}
function doJump() {
    if (slide && !canLetGo()) return;
    sfx.play('jump');
    if (slide && ARENA && phys?.vertical) {                      // the arena: leap off a rail from any point, carrying on the way you were sliding
        const sp = slide.speed || 5, hx = slide.hx || 0, hz = slide.hz || 0;
        slide = null; hop = null;
        phys.setVy(6.4); drift.x = hx * sp * 0.9; drift.z = hz * sp * 0.9; drift.t = 0;
        return;
    }
    slide = null;
    if (ARENA && phys?.vertical && !phys.grounded && wallJump()) return;
    if (phys?.vertical) { phys.jump(ARENA ? 6.4 : 5.2); return; }                    // museum: a real jump through the physics
    if (jumpY > 0 || jumpV !== 0) return;                              // bedroom: the floor is flat, so the eyes just hop
    jumpBase = player.pos.y; jumpV = 4.4;
}
function updateJump(dt) {
    if (phys?.vertical || (jumpY <= 0 && jumpV === 0)) return;
    jumpV -= 9.81 * dt; jumpY += jumpV * dt;
    if (jumpY <= 0) { jumpY = 0; jumpV = 0; }
    player.pos.y = jumpBase + jumpY;
}

/* ------------------------------------------------------------------ kneel (hold Shift) */
let kneel = 0;                                   // 0 = standing, 1 = fully kneeling
function updateKneel(dt) {
    const want = !(PVP && pvpPowers.um) && (entered || isTouch) && (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 1 : 0;
    kneel += (want - kneel) * (1 - Math.exp(-9 * dt));
    if (Math.abs(want - kneel) < 0.001) kneel = want;
}
const eyeAt = new THREE.Vector3();                // where your eyes are (the camera itself swings round in front of you while Tab is held)
let selfieLive = false;
let camOverride = null;                          // a function that places the camera itself (hot-potato mode, tests)
function syncCamera() {
    if (pvpDead && aerial) camera.position.set(aerial.x, aerial.y, aerial.z);
    else { camera.position.copy(player.pos); camera.position.y -= kneel * KNEEL_DROP; }
    camera.rotation.set(player.pitch, player.yaw, 0);
    eyeAt.copy(camera.position);
    if (camOverride) { camOverride(camera); camera.updateMatrixWorld(); return; }          // (the hot-potato game films the whole map from above)
    const want = !isTouch && entered && !pvpDead && !modalOpen && keys.has('Tab');
    if (want) {                                                      // holding Tab: the camera looks back at you from arm's length, before you take the picture (as in the selfie photo)
        const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
        let d = 0.95; const hit = phys?.castSurface?.({ x: eyeAt.x, y: eyeAt.y, z: eyeAt.z }, { x: fwd.x, y: 0, z: fwd.z }, d + 0.25); if (hit) d = Math.max(0.4, hit.dist - 0.25);
        camera.position.copy(eyeAt).addScaledVector(fwd, d);
        camera.rotation.set(0, player.yaw + Math.PI, 0);
    }
    const fovWant = want ? selfieFov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2) / zoom));
    if (Math.abs(camera.fov - fovWant) > 0.01 && photo.state === 'idle') { camera.fov = fovWant; camera.updateProjectionMatrix(); }          // (the selfie has its own field of view)
    if (want !== selfieLive && photo.state === 'idle') {
        selfieLive = want;
        if (!want) mp?.self?.photoShow(false);
    }
    if (want && photo.state === 'idle') mp?.self?.photoShow(true, eyeAt, player.yaw, player.pitch, 0);
    camera.updateMatrixWorld();
}

/* ------------------------------------------------------------------ zoom */
let zoom = 1, zoomTarget = 1;
function zoomBy(k) { zoomTarget = THREE.MathUtils.clamp(zoomTarget * k, 1, ZOOM_MAX); }
function updateZoom(dt) {
    if (Math.abs(zoom - zoomTarget) < 0.0005) { if (zoom !== zoomTarget) { zoom = zoomTarget; applyZoom(); } return; }
    zoom += (zoomTarget - zoom) * (1 - Math.exp(-14 * dt));
    applyZoom();
}
function applyZoom() {
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2) / zoom));
    camera.updateProjectionMatrix();
    const t = `${zoomTarget.toFixed(1)}\u00d7`;
    if ($('zoom-val').textContent !== t) $('zoom-val').textContent = t;
}
for (const [id, dir] of [['focus-near', -1], ['focus-far', 1]]) {
    const b = $(id);
    if (!b) continue;
    b.addEventListener('pointerdown', () => focusHoldStart(dir));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => focusHoldEnd(dir, 1.15));
    b.addEventListener('click', e => { if (e.detail === 0) nudgeFocus(dir > 0 ? 1.15 : 1 / 1.15); e.currentTarget.blur(); });   // keyboard activation
}
$('focus-val')?.addEventListener('click', e => { toggleFocusAuto(); e.currentTarget.blur(); });
$('zoom-in').addEventListener('click', e => { zoomBy(1.25); e.currentTarget.blur(); });
$('zoom-out').addEventListener('click', e => { zoomBy(1 / 1.25); e.currentTarget.blur(); });
canvas.addEventListener('wheel', e => {
    if (photo.state !== 'idle' || albumOpen || modalOpen) return;
    e.preventDefault();
    if (focusManual != null && blurOn()) { nudgeFocus(e.deltaY < 0 ? 1.06 : 1 / 1.06); return; }   // manual focus is set: the wheel moves it (scroll up = farther)
    if (selfieLive) { setSelfieFov(selfieFov + (e.deltaY < 0 ? -4 : 4)); return; }                          // (holding Tab for a selfie: the wheel changes how wide it is)
    zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12);                                                                   // otherwise the wheel zooms, as before
}, { passive: false });
// Scrolling over the Focus buttons always adjusts the focus (handy when the mouse isn't captured).
$('focus-group')?.addEventListener('wheel', e => { e.preventDefault(); nudgeFocus(e.deltaY < 0 ? 1.06 : 1 / 1.06); }, { passive: false });

/* ------------------------------------------------------------------ collision: stay inside the room shell */
const PAD = 0.3;          // distance kept from the outer walls
const BODY = 0.22;        // body radius around furniture
const obstacles = [];     // floor-standing furniture footprints (XZ boxes): only used if physics fails to load
const staticNodes = [];   // furniture meshes that get exact collision in the physics world
const solidBoxes = [];    // extra hand-placed solid boxes for the physics world

/* Bottles, cans and jars sitting on the dresser become small rigid bodies you can knock about or pick up. */
const PROP_NAME = /^(can\d*|Glass\d*|Circle\d+|Warheads\d*|Bottle)/i;
function findProps(root) {
    const b = new THREE.Box3(), s = new THREE.Vector3(), out = [];
    for (const c of root.children) {
        if (!PROP_NAME.test(c.name)) continue;
        b.setFromObject(c);
        if (b.isEmpty()) continue;
        b.getSize(s);
        const onFurniture = b.min.y > 0.7 && b.min.y < 1.3;
        const small = s.y < 0.35 && Math.max(s.x, s.z) < 0.3 && Math.min(s.x, s.z) > 0.03;
        if (onFurniture && small) out.push({ node: c, mass: /^can/i.test(c.name) ? 0.35 : 0.45 });
    }
    return out;
}

// Furniture whose real surface is accurate enough that the extra bounding-box blocker would only shut off nooks around it.
const NO_PLAYER_BOX = new Set(['Bedframe', 'Short_shelf']);

let roomBox = null;
function buildObstacles(root, exclude = new Set()) {
    const b = new THREE.Box3(), size = new THREE.Vector3();
    // The real room interior comes from the wall meshes (the full model also contains decorations outside).
    const rb = new THREE.Box3();
    for (const n of ['Roomwalls', 'Roomwalls001']) { const o = root.getObjectByName(n); if (o) rb.expandByObject(o); }
    if (rb.isEmpty()) rb.copy(bounds);
    const floorMesh = root.getObjectByName('Roomwalls001');                    // the floor ends exactly at the visible wall faces; the wall meshes' own box is ~11 cm thicker
    if (floorMesh) { const fb = new THREE.Box3().setFromObject(floorMesh); if (!fb.isEmpty()) { rb.min.x = Math.max(rb.min.x, fb.min.x); rb.max.x = Math.min(rb.max.x, fb.max.x); rb.min.z = Math.max(rb.min.z, fb.min.z); rb.max.z = Math.min(rb.max.z, fb.max.z); } }
    roomBox = { minX: rb.min.x, maxX: rb.max.x, minZ: rb.min.z, maxZ: rb.max.z };
    for (const child of root.children) {
        if (exclude.has(child)) continue;
        if (child.name === 'skateboard') continue;               // (the board hanging on the closet door: you can walk up to the door past it, and it no longer shuts off the nook)
        b.setFromObject(child);
        b.getSize(size);
        const shell = size.x > 2.5 && size.z > 2.5;             // walls / floor / trim
        const wallHung = b.min.y > floorY + 1.0;               // posters, fan, shelves up high
        const flat = size.y < 0.35 && b.min.y < 0.3;           // rugs and papers on the floor (a desk top is flat too, but it's up at table height)
        const tiny = size.x < 0.25 && size.z < 0.25;
        if (shell || wallHung || flat || tiny) continue;
        obstacles.push({ name: child.name, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, minY: b.min.y, maxY: b.max.y });
        staticNodes.push(child);
    }
    // The closet alcove in the door-side corner isn't walkable space (found from a top-down view of this model).
    const alcove = { minX: 3.33, maxX: roomBox.maxX + 1, minZ: 0.95, maxZ: roomBox.maxZ + 1, minY: 0, maxY: CEILING_Y };
    obstacles.push(alcove);
    solidBoxes.push(alcove);
}

function clampToRoom(p) {
    p.x = THREE.MathUtils.clamp(p.x, roomBox.minX + PAD, roomBox.maxX - PAD);
    p.z = THREE.MathUtils.clamp(p.z, roomBox.minZ + PAD, roomBox.maxZ - PAD);
    // Push out of furniture along the axis of least penetration.
    for (const o of obstacles) {
        const l = p.x - (o.minX - BODY), r = (o.maxX + BODY) - p.x;
        const t = p.z - (o.minZ - BODY), d = (o.maxZ + BODY) - p.z;
        if (l <= 0 || r <= 0 || t <= 0 || d <= 0) continue;
        const m = Math.min(l, r, t, d);
        if (m === l) p.x = o.minX - BODY; else if (m === r) p.x = o.maxX + BODY;
        else if (m === t) p.z = o.minZ - BODY; else p.z = o.maxZ + BODY;
    }
}

/* ------------------------------------------------------------------ photo mode */
// idle -> preparing -> developing -> done -> idle
const photo = { state: 'idle', blobPromise: null, q: null, batch: 1, lastNow: 0, startedAt: 0, stop: false, introWasOpen: false, firstBuild: true };
const nextFrames = n => new Promise(r => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const setPhotoText = t => { const el = $('photo-text'); if (el.textContent !== t) el.textContent = t; };

$('photo-btn').addEventListener('click', e => { takePhoto(); e.currentTarget.blur(); });
$('photo-back').addEventListener('pointerdown', () => { if (photo.state !== 'idle') exitPhoto(); });      // (on the press, not the release: nothing should make cancelling wait)
$('photo-back').addEventListener('click', e => { exitPhoto(); e.currentTarget.blur(); });
$('photo-finish').addEventListener('click', e => { photo.stop = true; e.currentTarget.blur(); });
$('photo-save').addEventListener('click', e => { savePhoto(); e.currentTarget.blur(); });
$('photo-album').addEventListener('click', e => { exitPhoto(false); openAlbum(); e.currentTarget.blur(); });     // false: don't re-capture the mouse, the album needs it
$('album-btn').addEventListener('click', e => { openAlbum(); e.currentTarget.blur(); });
$('album-close').addEventListener('click', e => { closeAlbum(); e.currentTarget.blur(); });
$('album-viewclose').addEventListener('click', e => { albumBack(); e.currentTarget.blur(); });
$('album-wall')?.addEventListener('click', async e => {            // send this photo to the museum's photo wall
    const b = e.currentTarget; b.blur();
    if (!albumCurrent || !wall || b.disabled) return;
    b.disabled = true; b.textContent = 'Hanging it up…';
    let msg = 'Could not hang that one';
    try { const r = await wall.send(albumCurrent.blob); msg = r.ok ? 'Hung on the wall!' : r.why === 'big' ? 'That photo is too big' : 'Not connected'; }
    catch (err) { console.warn('hanging a photo failed', err); }
    clearTimeout(b._t); b.textContent = msg;                                     // (always put the button back, whatever happened: it used to stay on "Hanging it up…" until a refresh)
    b._t = setTimeout(() => { b.textContent = 'Hang on the wall'; b.disabled = false; }, 2400);
});
$('album-dl').addEventListener('click', e => { if (albumCurrent) downloadBlob(albumCurrent.blob, albumCurrent.id); e.currentTarget.blur(); });
$('album-del').addEventListener('click', async e => { e.currentTarget.blur(); if (!albumCurrent) return; await albumDelete(albumCurrent.id); albumBack(); renderAlbum(); });
$('reset-chairs').addEventListener('click', e => { phys?.resetChairs(); e.currentTarget.blur(); });
$('reset-jenga')?.addEventListener('click', e => { phys?.resetJenga(); e.currentTarget.blur(); });
applyQuality();

/* On phones and tablets a photo is just a snapshot of what is on screen: instant, no ray tracing (that kept crashing phones). */
async function snapPhoto() {
    setHighlight(null);
    sfx.play('photo_shutter');
    if (ARENA) return;
    photo.tie = ties?.worn ?? -1;                                     // (the touch camera button comes straight here, so read the tie you are wearing now)
    if (photo.state !== 'idle' || albumOpen || modalOpen) return;
    mp?.sendFlash?.();
    if (!photoLabels) mp?.setTagsVisible(false);                      // (the snapshot shows what is on screen, so hide the names and reactions if they are switched off)
    renderer.render(scene, camera);                                   // a fresh frame, copied straight away
    if (!photoLabels) mp?.setTagsVisible(true);
    const k = Math.min(1, 1280 / canvas.width);
    const cv = document.createElement('canvas');
    cv.width = Math.round(canvas.width * k); cv.height = Math.round(canvas.height * k);
    cv.getContext('2d').drawImage(canvas, 0, 0, cv.width, cv.height);
    try { const fx = await import('./photofx.js'); fx.applyTieFilter(cv, photo.tie ?? -1); } catch (e) { console.warn('Tie photo look unavailable:', e); }      // the tie you are wearing adds its look on phones too
    const fl = $('snap-flash') || Object.assign(document.body.appendChild(document.createElement('div')), { id: 'snap-flash' });
    fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
    navigator.vibrate?.(20);
    try {
        const blob = await framedBlob(cv);
        if (!blob) throw new Error('no picture');
        await albumAdd(blob);
        refreshAlbumCount();
        toast('Photo saved to your album');
    } catch (e) { console.warn('snapshot failed', e); toast('Could not save that photo'); }
}

/* While a photo develops there is a small running game to pass the time (runner.js). */
let runner = null;
async function runnerSet() { /* the little running game is switched off for now (runner.js is still here) */ }
async function takePhoto() {
    setHighlight(null);
    sfx.play('photo_shutter');
    if (!PVP && entered) earnSticker(4);
    if (ARENA) return;                                          // (no photos in the arena)
    photo.tie = ties?.worn ?? -1;
    photo.selfie = !isTouch && keys.has('Tab');                       // (Tab held while you take it: a selfie)
    if (isTouch) return snapPhoto();
    if (photo.state !== 'idle' || albumOpen || !photosSupported || $('hud').classList.contains('hidden')) return;
    mp?.sendFlash?.();                       // other players see the alert marks around you; you don't
    photo.state = 'preparing';
    runnerSet(true);
    photo.stop = false;
    photo.batch = 1;
    photo.q = { ...QUALITIES[qualityIndex] };
    photo.cam = null; photo.lens = 0; photo.focus = null; photo.focusSet = false;
    phys?.release();
    keys.clear();
    touchState.l = touchState.r = null; resetStick('l'); resetStick('r');
    if (document.pointerLockElement) document.exitPointerLock();
    photo.introWasOpen = !$('intro').classList.contains('hidden');
    document.body.classList.add('photo-on');
    $('photo-ui').classList.remove('hidden', 'done');
    $('photo-card').classList.add('hidden');
    $('photo-save').classList.add('hidden');
    $('photo-album').classList.add('hidden');
    $('photo-finish').classList.add('hidden');
    $('photo-back').textContent = 'Cancel';
    $('photo-fill').style.width = '0%';
    setPhotoText(photo.firstBuild ? 'Setting up the camera… (a few seconds, first photo only)' : 'Setting up the camera…');
    await nextFrames(2);                                    // let the message paint before the heavy work
    if (photo.state !== 'preparing') return;                // cancelled

    try {
        const t = await getTracer();
        if (photo.state !== 'preparing') return;
        const q = photo.q;
        t.bounces = q.bounces;
        t.transmissiveBounces = q.transmissive;
        t.renderScale = q.scale * Math.min(1, 1.5 / renderer.getPixelRatio());
        // Tiles keep each GPU call short (about 0.35 megapixels) so the page stays responsive.
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const px = size.x * size.y * t.renderScale * t.renderScale;
        const n = THREE.MathUtils.clamp(Math.round(Math.sqrt(px / 350000)), 1, 4);
        t.tiles.set(n, n);
        t.pausePathTracing = false;

        // Freeze the room exactly as it is right now and hand it to the path tracer.
        syncCamera();
        camera.updateMatrixWorld(true);
        const headAt = eyeAt.clone();
        mp?.self?.photoShow(true, headAt, player.yaw, player.pitch, photo.selfie ? 0 : 0.3);        // your own camera head goes in the picture (a selfie, or the mirror's reflection)
        if (photo.selfie) {                                                  // a selfie: the camera swings round to look back at you from arm's length
            const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
            let d = 0.95; const hit = phys?.castSurface?.({ x: headAt.x, y: headAt.y, z: headAt.z }, { x: fwd.x, y: 0, z: fwd.z }, d + 0.25); if (hit) d = Math.max(0.4, hit.dist - 0.25);
            camera.position.copy(headAt).addScaledVector(fwd, d);
            camera.rotation.set(0, player.yaw + Math.PI, 0);
            camera.updateMatrixWorld(true);
        }
        scene.updateMatrixWorld(true);
        if (perfPlainGlass) setPlainGlass(false);                          // (a photo shows the real glass)
        museumSky(true);
        toss?.setPhotoGlow(true); clouds?.setPhotoMode(true); flashlights?.setPhotoMode(true); fish?.setPhotoMode(true); mirror?.setPhotoMode(true); outside?.setPhotoMode(true); bedroom?.setPhotoMode?.(true); skyfx?.setPhotoMode(true); bedroom?.fx?.setPhotoMode(true); parade?.setPhotoMode(true);          // fireworks become real light sources for the ray tracer
        softenSun(true);
        weather?.setVisible(false);         // (rain and snow are only for the live view)
        photo.labels = photoLabels ? (mp?.labelSnapshot?.(photo.selfie ? headAt : null) ?? null) : null;      // (name tags and reactions are flat pictures the ray tracer can't draw: they are painted on at the end, if that is switched on)
        photo.labelCam = { inv: camera.matrixWorldInverse.clone(), proj: camera.projectionMatrix.clone() };
        mp?.setTagsVisible(false);
        // Depth of field: hand the tracer a camera with a lens, focused on whatever the crosshair points at.
        let viewCam = camera;
        photo.iso = isoValue(isoStops);
        renderer.toneMappingExposure = photo.iso / ISO_BASE;      // ISO brightens the photo only; the live view stays at 1
        const lens = apertureLens(apertureT);
        if (lens > 0 && PT?.PhysicalCamera) {
            viewCam = makePhotoCamera(lens);
            photo.cam = viewCam; photo.lens = viewCam.bokehSize; photo.focus = viewCam.focusDistance; photo.focusSet = focusManual != null;
            photo.q.samples = Math.round(photo.q.samples * DOF_SAMPLE_BOOST);
        }
        const t0 = performance.now();
        t.setScene(scene, viewCam);                          // first photo builds the BVH (blocks for a few seconds); later ones just refit it
        console.log(`photo: scene ${photo.firstBuild ? 'built' : 'refreshed'} in ${Math.round(performance.now() - t0)} ms` + (photo.cam ? `, focus ${photo.focus.toFixed(2)} m, lens ${Math.round(photo.lens)} mm` : ''));
        photo.firstBuild = false;
    } catch (e) {
        console.error(e);
        photosSupported = false;
        $('photo-btn').disabled = true; $('photo-btn').textContent = 'Photos unavailable';
        setPhotoText('Ray tracing isn’t available on this device.');
        $('photo-back').textContent = 'Back to room';
        runnerSet(false); photo.state = 'failed';
        return;
    }
    if (photo.state !== 'preparing') return;
    photo.startedAt = performance.now();
    photo.lastNow = photo.startedAt;
    photo.state = 'developing';
    $('photo-finish').classList.remove('hidden');
}

function developStep(now) {
    const t = tracer;
    if (!t) return;
    const target = photo.q.samples;
    const frameMs = now - photo.lastNow;
    photo.lastNow = now;

    if (t.isCompiling) { setPhotoText('Compiling the ray tracer… (first photo only)'); photo.startedAt = now; return; }

    // Use the GPU's headroom: do more tiles per frame while frames are short, fewer when they stretch.
    // (a short queue on purpose: whatever is queued on the graphics card has to drain before Cancel or Finish can take effect, so never queue much)
    if (frameMs < PHOTO_FRAME_MS) photo.batch = Math.min(photo.batch + 1, 8);
    else if (frameMs > PHOTO_FRAME_MS * 1.5) photo.batch = Math.max(1, Math.floor(photo.batch * 0.5));

    for (let i = 0; i < photo.batch; i++) {
        t.renderSample();
        if (t.samples >= target || (photo.stop && t.samples >= 1)) break;
    }

    const done = t.samples >= target || (photo.stop && t.samples >= 1);
    const n = Math.floor(t.samples);
    $('photo-fill').style.width = `${Math.min(100, (t.samples / target) * 100)}%`;
    const secs = (now - photo.startedAt) / 1000;
    const left = t.samples > 1 && secs > 1 ? Math.ceil((target - t.samples) / (t.samples / secs)) : null;
    setPhotoText(n < 1 ? 'Developing photo…' : `Developing photo… ${n} / ${target}${left != null ? ` · about ${left}s left` : ''}`);
    if (done) finishPhoto();
}

/* names and reactions on a finished photo: each is a little picture with a spot in the world, so put it where that spot is in the frame */
function drawPhotoLabels(cv) {
    if (!photo.labels?.length || !photo.labelCam) return;
    const ctx = cv.getContext('2d'), { inv, proj } = photo.labelCam, v = new THREE.Vector3();
    const fpx = proj.elements[0] * cv.width / 2;                       // pixels per metre at one metre away
    for (const L of photo.labels) {
        v.copy(L.p).applyMatrix4(inv);
        if (v.z > -0.2) continue;                                      // behind the lens
        const d = -v.z, w = L.w * fpx / d, h = w * L.img.height / L.img.width;
        v.applyMatrix4(proj);
        const sx = (v.x * 0.5 + 0.5) * cv.width, sy = (0.5 - v.y * 0.5) * cv.height;
        if (sx + w < 0 || sx - w > cv.width || sy + h < 0 || sy - h > cv.height) continue;
        ctx.drawImage(L.img, sx - w / 2, sy - h / 2, w, h);
    }
}
async function finishPhoto() {
    const t = tracer;
    t.pausePathTracing = true;
    t.renderSample();                                       // redraw the final accumulation without adding to it
    const view = $('photo-view');
    view.width = canvas.width; view.height = canvas.height;
    view.getContext('2d').drawImage(canvas, 0, 0);          // must happen in this same task, right after the draw
    photo.state = 'finishing';                              // (the live view stays frozen while the picture is cleaned up)
    $('photo-finish').classList.add('hidden');
    if (denoiseOn) {
        setPhotoText('Cleaning up the noise…');
        $('photo-fill').style.width = '0%';
        const ok = await denoiseCanvas(view, DENOISE, p => { $('photo-fill').style.width = `${Math.round(p * 100)}%`; });
        if (photo.state !== 'finishing') return;            // cancelled while cleaning
        if (!ok) console.warn('denoise skipped (it could not run in this browser)');
    }
    applyHalation(view);
    try { const fx = await import('./photofx.js'); fx.applyTieFilter(view, photo.tie ?? -1); } catch (e) { console.warn('Tie photo look unavailable:', e); }      // the tie you are wearing can add a look (light leak, halftone, star filter, blue gel)
    drawPhotoLabels(view);
    applyGrain(view, photo.iso);
    photo.state = 'done'; sfx.play('photo_done');
    runnerSet(false);
    $('photo-ui').classList.add('done');
    $('photo-card').classList.remove('hidden');
    $('photo-finish').classList.add('hidden');
    $('photo-save').classList.remove('hidden');
    $('photo-album').classList.remove('hidden');
    $('photo-back').textContent = 'Back to room';
    const finalSamples = Math.floor(t.samples);
    photo.blobPromise = framedBlob();
    photo.blobPromise.then(async blob => {
        if (!blob) return;
        await albumAdd(blob);
        refreshAlbumCount();
        if (photo.state === 'done') setPhotoText(`Done · ${finalSamples} samples${photo.focus != null ? ` · focus ${photo.focus.toFixed(1)} m${photo.focusSet ? ' (yours)' : ''}` : ''} · saved to your album`);
    });
    const v = $('photo-view'); v.style.animation = 'none'; void v.offsetWidth; v.style.animation = '';   // replay the develop effect
    const card = $('photo-card'); card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    setPhotoText(`Done · ${Math.floor(t.samples)} samples${photo.focus != null ? ` · focus ${photo.focus.toFixed(1)} m${photo.focusSet ? ' (yours)' : ''}` : ''}`);
    console.log(`photo: ${Math.floor(t.samples)} samples in ${((performance.now() - photo.startedAt) / 1000).toFixed(1)} s`);
}

// Denoise a 2D canvas in place. The work happens in a Web Worker (denoise.js) so the page stays smooth;
// if a worker can't start, it runs on the main thread instead. Resolves true when it worked, false if it couldn't.
function denoiseCanvas(cv, opts, onProgress) {
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const W = cv.width, H = cv.height;
    return new Promise(resolve => {
        let settled = false;
        const finish = (ok, pixels) => {
            if (settled) return;
            settled = true; photo.cancelDenoise = null;
            if (ok && pixels) { img.data.set(pixels); ctx.putImageData(img, 0, 0); }
            resolve(ok);
        };
        const onMain = async () => {
            try {
                const m = await import('./denoise.js');
                const px = new Uint8ClampedArray(img.data);
                await new Promise(r => setTimeout(r, 30));        // let the "cleaning up" message paint first
                m.denoiseRGBA(px, W, H, opts, onProgress);
                finish(true, px);
            } catch (e) { console.warn(e); finish(false); }
        };
        try {
            const w = new Worker(new URL('./denoise.js', import.meta.url), { type: 'module' });
            photo.cancelDenoise = () => { w.terminate(); finish(false); };
            w.onmessage = e => {
                if (e.data.progress != null) onProgress?.(e.data.progress);
                else { w.terminate(); finish(true, new Uint8ClampedArray(e.data.data)); }
            };
            w.onerror = () => { w.terminate(); photo.cancelDenoise = null; onMain(); };
            const copy = img.data.slice();
            w.postMessage({ data: copy.buffer, W, H, opts }, [copy.buffer]);
        } catch { onMain(); }
    });
}

// Halation: pick out the brightest parts of the picture, tint them red-orange, blur them wide, and add the
// result back on top (the way light scatters in film). Works on any 2D canvas, in place.
function applyHalation(cv, { threshold = HALATION.threshold, strength = HALATION.strength } = {}) {
    if (!(strength > 0)) return;
    const W = cv.width, H = cv.height;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(2, w); c.height = Math.max(2, h); const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; return c; };
    // 1. the glow source: bright pixels only, tinted (strong red, some green, hardly any blue), on a small copy
    const k = Math.min(1, 480 / Math.max(W, H));
    const base = mk(Math.round(W * k), Math.round(H * k));
    const bx = base.getContext('2d', { willReadFrequently: true });
    bx.drawImage(cv, 0, 0, base.width, base.height);
    const img = bx.getImageData(0, 0, base.width, base.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        let m = (l - threshold) / (1 - threshold);
        m = m < 0 ? 0 : m > 1 ? 1 : m;
        m = m * m * (3 - 2 * m);                         // smooth ramp, so the glow fades in rather than switching on
        d[i] = 255 * m; d[i + 1] = 255 * m * 0.30; d[i + 2] = 255 * m * 0.08; d[i + 3] = 255;
    }
    bx.putImageData(img, 0, 0);
    // 2. blur it wide: shrink it step by step, then grow it back adding each size (small + large glow together)
    const levels = [base];
    for (let i = 1; i <= 5; i++) {
        const p = levels[i - 1], c = mk(p.width >> 1, p.height >> 1);
        c.getContext('2d').drawImage(p, 0, 0, c.width, c.height);
        levels.push(c);
    }
    let acc = levels[5];
    for (let i = 4; i >= 0; i--) {
        const c = mk(levels[i].width, levels[i].height), x = c.getContext('2d');
        x.drawImage(acc, 0, 0, c.width, c.height);
        x.globalCompositeOperation = 'lighter';
        x.globalAlpha = i === 0 ? 0.35 : 0.6;            // keep the tight core gentle; the wide haze does the work
        x.drawImage(levels[i], 0, 0);
        acc = c;
    }
    // 3. add it over the photo
    const ctx = cv.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, strength);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(acc, 0, 0, W, H);
    ctx.restore();
}

// The saved picture is the whole polaroid: the photo inside a cream frame with the wide chin.
async function framedBlob(src = $('photo-view')) {
    const W = src.width, H = src.height;
    const side = Math.round(W * 0.045), chin = Math.round(W * 0.15);
    const out = document.createElement('canvas');
    out.width = W + side * 2; out.height = H + side + chin;
    const c = out.getContext('2d');
    const g = c.createLinearGradient(0, 0, out.width, out.height);
    g.addColorStop(0, '#fffefa'); g.addColorStop(1, '#f3eee0');
    c.fillStyle = g; c.fillRect(0, 0, out.width, out.height);
    c.drawImage(src, side, side);
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; c.strokeRect(side - 1, side - 1, W + 2, H + 2);
    return new Promise(res => out.toBlob(res, 'image/png'));
}

function downloadBlob(blob, id = Date.now()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `room-polaroid-${new Date(id).toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function savePhoto() {
    const blob = await photo.blobPromise;
    if (blob) downloadBlob(blob);
}

function exitPhoto(relock = true) {
    if (photo.state === 'idle') return;
    runnerSet(false);
    if (tracer) tracer.pausePathTracing = true;
    photo.cancelDenoise?.();
    softenSun(false);
    museumSky(false);
    if (perfPlainGlass) setPlainGlass(true);
    toss?.setPhotoGlow(false); clouds?.setPhotoMode(false); flashlights?.setPhotoMode(false); outside?.setPhotoMode(false); bedroom?.setPhotoMode?.(false); fish?.setPhotoMode(false); mirror?.setPhotoMode(false); skyfx?.setPhotoMode(false); bedroom?.fx?.setPhotoMode(false); parade?.setPhotoMode(false);
    mp?.setTagsVisible(true); mp?.self?.photoShow(false);
    weather?.setVisible(true);
    renderer.toneMappingExposure = 1;
    photo.state = 'idle';
    document.body.classList.remove('photo-on');
    $('photo-ui').classList.add('hidden');
    $('photo-ui').classList.remove('done');
    if (photo.introWasOpen) $('intro').classList.remove('hidden');
    clock.getDelta();                                       // don't count the photo's time as one giant step
    if (relock && entered && !isTouch && !params.has('nolock')) {
        try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
    }
}

/* ------------------------------------------------------------------ photo album (kept in this browser) */
// Photos are stored in IndexedDB. If the browser blocks it (private windows, for example), the album
// still works for the rest of the visit, held in memory.
const album = { mem: [], dbp: null };
let albumOpen = false, albumUrls = [], albumCurrent = null, albumIntroWasOpen = false;
let albumItems = [], albumIndex = 0;

function albumDB() {
    if (!album.dbp) album.dbp = new Promise((res, rej) => {
        try {
            const r = indexedDB.open('everything-burger-room', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        } catch (e) { rej(e); }
    });
    return album.dbp;
}
async function albumTx(mode, fn) {
    try {
        const db = await albumDB();
        return await new Promise((res, rej) => {
            const t = db.transaction('photos', mode);
            const req = fn(t.objectStore('photos'));
            t.oncomplete = () => res(req?.result ?? true);
            t.onerror = t.onabort = () => rej(t.error);
        });
    } catch { return undefined; }
}
async function albumAdd(blob) {
    const rec = { id: Date.now(), blob };
    if (!(await albumTx('readwrite', s => s.put(rec)))) album.mem.push(rec);
}
async function albumList() {
    const rows = await albumTx('readonly', s => s.getAll());
    const list = Array.isArray(rows) ? rows : album.mem;
    return [...list].sort((a, b) => b.id - a.id);
}
async function albumDelete(id) {
    album.mem = album.mem.filter(r => r.id !== id);
    await albumTx('readwrite', s => s.delete(id));
}
async function refreshAlbumCount() {
    const n = (await albumList()).length;
    $('album-count').textContent = n ? String(n) : '';
}

async function openAlbum() {
    sfx.play('album_open');
    if (PVP) return;
    if (albumOpen || photo.state !== 'idle' || $('hud').classList.contains('hidden')) return;
    albumOpen = true;
    phys?.release();
    keys.clear();
    touchState.l = touchState.r = null; resetStick('l'); resetStick('r');
    if (document.pointerLockElement) document.exitPointerLock();
    albumIntroWasOpen = !$('intro').classList.contains('hidden');
    document.body.classList.add('album-on');
    $('album-view').classList.add('hidden');
    $('album-ui').classList.remove('hidden');
    $('album-ui').scrollTop = 0;
    await renderAlbum();
}

async function renderAlbum() {
    albumUrls.forEach(u => URL.revokeObjectURL(u));
    albumUrls = [];
    const list = await albumList();
    const grid = $('album-grid');
    grid.textContent = '';
    albumItems = [];
    $('album-empty').classList.toggle('hidden', list.length > 0);
    list.forEach((rec, i) => {
        const url = URL.createObjectURL(rec.blob);
        albumUrls.push(url);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'album-thumb';
        b.style.setProperty('--tilt', `${(((i * 37) % 7) - 3) * 0.6}deg`);
        const img = new Image();
        img.src = url;
        img.alt = `Photo taken ${new Date(rec.id).toLocaleString()}`;
        b.append(img);
        albumItems.push({ rec, url });
        b.addEventListener('click', () => albumShow(i));
        grid.append(b);
    });
    $('album-count').textContent = list.length ? String(list.length) : '';
}

// The big-picture view: step through the photos with the side arrows, the left/right keys, or a swipe.
function albumShow(i) {
    const n = albumItems.length;
    if (!n) return;
    albumIndex = ((i % n) + n) % n;                 // wraps around at either end
    const it = albumItems[albumIndex];
    albumCurrent = it.rec;
    $('album-img').src = it.url;
    $('album-pos').textContent = `${albumIndex + 1} of ${n}`;
    $('album-prev').classList.toggle('hidden', n < 2);
    $('album-next').classList.toggle('hidden', n < 2);
    $('album-view').classList.remove('hidden');
}
function albumStep(d) { if (!$('album-view').classList.contains('hidden')) albumShow(albumIndex + d); }
$('album-prev').addEventListener('click', e => { albumStep(-1); e.currentTarget.blur(); });
$('album-next').addEventListener('click', e => { albumStep(1); e.currentTarget.blur(); });
{
    let sx = null;
    const img = $('album-img');
    img.addEventListener('pointerdown', e => { sx = e.clientX; });
    img.addEventListener('pointerup', e => { if (sx != null && Math.abs(e.clientX - sx) > 50) albumStep(e.clientX < sx ? 1 : -1); sx = null; });
    img.addEventListener('pointercancel', () => { sx = null; });
    img.draggable = false;
}

function albumBack() {            // Esc / "Back to album": close the big picture first, then the album itself
    if (!$('album-view').classList.contains('hidden')) { $('album-view').classList.add('hidden'); albumCurrent = null; return; }
    closeAlbum();
}
function closeAlbum() {
    if (!albumOpen) return;
    albumOpen = false;
    albumCurrent = null;
    document.body.classList.remove('album-on');
    $('album-ui').classList.add('hidden');
    $('album-view').classList.add('hidden');
    albumUrls.forEach(u => URL.revokeObjectURL(u));
    albumUrls = [];
    if (albumIntroWasOpen) $('intro').classList.remove('hidden');
    clock.getDelta();
    if (entered && !isTouch && !params.has('nolock')) {
        try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
    }
}

/* ------------------------------------------------------------------ resize */
function resize() {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    if (photo.state === 'developing' && tracer) {                           // restart the photo at the new size
        if (photo.cam) {
            photo.cam.aspect = camera.aspect;
            photo.cam.updateProjectionMatrix();
            photo.cam.bokehSize = photo.lens;                               // keep the same lens opening
        }
        tracer.updateCamera();
    }
}
addEventListener('resize', resize);

/* ------------------------------------------------------------------ main loop */
let stepDist = 0, wasGrounded = true, airTime = 0, lastPX = 0, lastPZ = 0;
function audioMove(dt) {                                  // footsteps as you walk, a thump when you land, and the rail-sliding loop
    const moved = Math.hypot(player.pos.x - lastPX, player.pos.z - lastPZ); lastPX = player.pos.x; lastPZ = player.pos.z;
    const grounded = phys?.vertical ? !!phys.grounded : (jumpY <= 0 && jumpV === 0);
    if (!grounded) airTime += dt;
    else { if (!wasGrounded && airTime > 0.3) sfx.play('land', { volume: Math.min(1.5, 0.6 + airTime) }); airTime = 0; }
    wasGrounded = grounded;
    sfx.loop('slide', !!slide && entered);
    if (grounded && !slide && !pvpDead && entered && moved > 0 && moved < 1.5 && !bedroom?.sitting) {
        stepDist += moved;
        if (stepDist > 0.8 - 0.25 * kneel) { stepDist = 0; sfx.play('step', { volume: 1 - 0.5 * kneel }); }
    }
}
const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
const tmp = new THREE.Vector2();

function step(dt) {
    if (photo.state !== 'idle') return;
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
    if (pad.move.f || pad.move.s) { f = THREE.MathUtils.clamp(f + pad.move.f, -1, 1); s = THREE.MathUtils.clamp(s + pad.move.s, -1, 1); }
    const mv = touchState[moveSide()];
    if (pvpDead) { f = 0; s = 0; }
    else if (mv) {
        const r = 44;
        f -= THREE.MathUtils.clamp(mv.dy / r, -1, 1);
        s += THREE.MathUtils.clamp(mv.dx / r, -1, 1);
    }
    if (entered || isTouch) {
        let dx = 0, dz = 0;
        if (slide) {                                    // sliding down a rail: it carries you until the rail ends (any move key, or Space, lets go)
            if (!phys?.vertical || modalOpen) slide = null;
            else if ((f || s) && canLetGo()) slide = null;              // (facing the barrier you can't step off mid-ride: that is how people end up off the map)
            else if (slide.path) {                       // riding a handrail from the model: follow its centre-line to the end
                slide.speed = Math.min(SLIDE_SPEED, slide.speed + 10 * dt);
                const px = player.pos.x, pz = player.pos.z;
                if (slide.attach > 0.02) slide.attach *= Math.exp(-14 * dt); else slide.attach = 0;     // (first a quick glide onto the rail)
                {
                    slide.s += slide.dir * slide.speed * dt * (slide.attach > 0 ? 0.3 : 1);
                    const end = slide.s <= 0 || slide.s >= slide.path.len, r = railAt(slide.path, slide.s);
                    const k = slide.attach > 0 ? 1 - Math.exp(-18 * dt) : 1;
                    const nx = px + (r.x - px) * k, nz = pz + (r.z - pz) * k, ny = (player.pos.y - EYE_ABOVE_FEET) + (r.y + RAIL_TUBE - (player.pos.y - EYE_ABOVE_FEET)) * k;
                    if (slide.px !== undefined && phys.barrierBetween(slide.px, ny + 0.8, slide.pz, nx, ny + 0.8, nz)) slide.outside = !slide.outside;
                    slide.px = nx; slide.pz = nz; slide.hx = r.tx * slide.dir; slide.hz = r.tz * slide.dir;
                    slidePlace = { x: nx, y: ny, z: nz };
                    if (end) {                                 // the end of the rail: a little hop off it (flown by hand for a moment, so nothing near the rail can catch you)
                        const d = (slide.path === RAILS[0] && slide.s <= 0) ? { x: 0.2, z: 0.98 } : hopDir(slide.hx, slide.hz, slide.outside, nx, nz, ny), sp = slide.speed * 0.5;      // (the west end of the long rail sits by the bridge: always hop back onto the platform, south)
                        hop = { t: 0, x: nx, y: ny, z: nz, vx: d.x * sp, vz: d.z * sp, vy: 4.6 };
                        slide = null; slidePlace = null;
                    }
                }
            }
            else {
                slide.speed = Math.min(SLIDE_SPEED, slide.speed + 10 * dt);
                const px = player.pos.x, pz = player.pos.z, fy = player.pos.y - EYE_ABOVE_FEET;
                if (slide.px !== undefined) {                       // what really happened last frame
                    if (phys.barrierBetween(slide.px, fy + 0.8, slide.pz, px, fy + 0.8, pz)) slide.outside = !slide.outside;      // passed through the barrier (it lets you through while you are on a rail)
                    slide.stuck = Math.hypot(px - slide.px, pz - slide.pz) < slide.want * 0.15 ? slide.stuck + 1 : 0;                // pushing against something solid
                }
                slide.px = px; slide.pz = pz; slide.want = slide.speed * dt;
                slide.t = (slide.t ?? 0) + dt;
                const tr = slide.trail ?? (slide.trail = []);
                if (!tr.length || Math.hypot(px - tr[tr.length - 1][0], pz - tr[tr.length - 1][1]) > 0.4) { tr.push([px, pz]); if (tr.length > 8) tr.shift(); }      // where we have just been (so a bend never turns us round)
                let bx = 0, bz = 0; if (tr.length >= 4) { bx = tr[0][0] - px; bz = tr[0][1] - pz; const L = Math.hypot(bx, bz) || 1; bx /= L; bz /= L; }
                const h = slide.t > 20 ? null : phys.railSteer(px, pz, fy, slide.hx, slide.hz, Math.max(0.7, slide.speed * dt * 3), slide.wide < 0.9, bx, bz);
                if (!h) { // the end of the rail: a little hop off it (back onto the platform if the rail ran out through the barrier)
                    const d = hopDir(slide.hx, slide.hz, slide.outside);
                    if (phys.jump(4.6)) { drift.x = d.x * slide.speed * 0.8; drift.z = d.z * slide.speed * 0.8; drift.t = 0; }
                    slide = null;
                } else {
                    slide.wide = h.narrow ? 0 : slide.wide + slide.speed * dt; slide.hx = h.hx; slide.hz = h.hz; dx = (h.mx ?? h.hx) * slide.speed * dt; dz = (h.mz ?? h.hz) * slide.speed * dt;
                }
            }
        }
        phys?.setRailMode?.(!!slide || !!(drift.x || drift.z));      // on a rail (or in the hop off it) the invisible barrier lets you through
        if (!(f || s)) potatoLatch.sig = '';
        if (!slide && (f || s)) {
            tmp.set(s, f); if (tmp.length() > 1) tmp.normalize();
            const speed = WALK_SPEED * (1 - (1 - KNEEL_SPEED * (ARENA ? 1.6 : 1)) * kneel) * (ARENA ? (phys?.vertical && !phys.grounded ? 1.9 : 1.45) * (POTATO ? POTATO_SPEED : 1) * (pvpPowers.um ? 0.68 : 1) * (pvpPowers.bm ? 2.3 : 1) : 1);      // (the arena: faster on foot, and faster still in the air so jumps carry farther)
            let my = player.yaw;
            if (POTATO) {                                  // hot potato: the camera keeps swinging round, so the direction you set off in is kept while you hold it (it is chosen again whenever you change keys or let go)
                const sig = `${Math.sign(f)},${Math.sign(s)}`;
                if (potatoLatch.sig !== sig) { potatoLatch.sig = sig; potatoLatch.yaw = player.yaw; }
                my = potatoLatch.yaw;
            }
            fwd.set(-Math.sin(my), 0, -Math.cos(my));
            right.set(Math.cos(my), 0, -Math.sin(my));
            dx = (fwd.x * tmp.y + right.x * tmp.x) * speed * dt;
            dz = (fwd.z * tmp.y + right.z * tmp.x) * speed * dt;
        }
        if (ARENA && entered && phys) {                   // jumping into a slide: Shift down in the air, and the burst comes when you land
            if (!phys.grounded) { skidAirT += dt; if (keys.has('ShiftLeft') || keys.has('ShiftRight')) skidAirShift = true; }
            else { if (skidAirT > 0.12 && (skidAirShift || keys.has('ShiftLeft') || keys.has('ShiftRight'))) startSkid(true); skidAirT = 0; skidAirShift = false; }
        }
        if (skid.x || skid.z) {                         // the arena's Shift slide: a burst along the floor that fades quickly
            dx += skid.x * dt; dz += skid.z * dt;
            const k = Math.exp(-2.6 * dt); skid.x *= k; skid.z *= k;
            if (Math.hypot(skid.x, skid.z) < 0.5) skid.x = skid.z = 0;
        }
        if (drift.x || drift.z) {                       // carried on through the air until you land
            drift.t += dt; dx += drift.x * dt; dz += drift.z * dt;
            const k = Math.exp(-0.9 * dt); drift.x *= k; drift.z *= k;
            if ((drift.t > 0.25 && phys?.grounded) || Math.abs(drift.x) + Math.abs(drift.z) < 0.05) drift.x = drift.z = 0;
        }
        if (knock.x || knock.z) {                       // being hit pushes you a little way, then fades
            dx += knock.x * dt; dz += knock.z * dt;
            const k = Math.exp(-7 * dt); knock.x *= k; knock.z *= k;
            if (Math.abs(knock.x) + Math.abs(knock.z) < 0.02) knock.x = knock.z = 0;
        }
        { const cp = conga?.pull(dt); if (cp && !slide) { dx += cp.x * dt; dz += cp.z * dt; } }          // (a conga line tugs you along if you fall behind)
        if (phys) {
            if (dx || dz || phys.vertical) {            // in the museum gravity runs every frame, even when standing still
                let p;
                if (hop) {                                      // the hop off the end of a handrail
                    hop.t += dt; hop.vy -= 9.81 * dt; hop.x += hop.vx * dt; hop.z += hop.vz * dt; hop.y += hop.vy * dt;
                    p = phys.placePlayer(hop.x, hop.z, hop.y); p.onRail = true;
                    if (hop.t >= 0.35) { phys.setVy(hop.vy); drift.x = hop.vx; drift.z = hop.vz; drift.t = 0; hop = null; }
                } else if (slide?.path && slidePlace) { p = phys.placePlayer(slidePlace.x, slidePlace.z, slidePlace.y); p.onRail = true; }
                else p = slide ? phys.slideMove(dx, dz) : phys.movePlayer(dx, dz, dt);
                player.pos.x = p.x; player.pos.z = p.z;
                let fyNow = p.y;
                if (p.onRail) fyNow = p.y + 0.02;
                if (phys.vertical) player.pos.y = fyNow + (IS_MUSEUM ? EYE_ABOVE_FEET : EYE_HEIGHT + floorY);
            }
        } else if (dx || dz) {
            player.pos.x += dx; player.pos.z += dz;
            if (!IS_MUSEUM) clampToRoom(player.pos);
        }
    }
}

function frame() {
    requestAnimationFrame(frame);
    { const gn = performance.now(); if (gn - (frame.glT ?? 0) > 3000) { frame.glT = gn; try { const gl = renderer.getContext(); if (gl.getError() === gl.OUT_OF_MEMORY && !ULTRA) lowMemory('gl error'); } catch { /* fine */ } } }
    { const pn = performance.now(); if (!((params.has('split') || params.has('couch')) && !entered)) pad.update(Math.min(0.1, (pn - (frame.pt ?? pn)) / 1000)); frame.pt = pn; }          // (couch play: the controller does nothing until the page has entered the game by itself, so no stray press lands on a menu)          // (before anything that returns early: menus and the album are driven by the controller too)
    if (!insideLaptop && document.getElementById('laptop-ui')?.classList.contains('on')) { clock.getDelta(); return; }      // the laptop is open: the room waits while the world on its screen runs
    const now = performance.now();

    if (photo.state !== 'idle') {                // a photo is being taken or shown: the live view stays frozen
        if (photo.state === 'developing') developStep(now);
        return;
    }
    if (albumOpen) return;                       // the album is open: the room waits

    const dt = Math.min(clock.getDelta(), 0.1);
    if (operator?.active) {                      // flying: no walking, no gravity
        operator.update(dt);
        if (phys) { phys.teleportPlayer(player.pos.x, player.pos.z, player.pos.y - EYE_ABOVE_FEET); phys.setVy?.(0); }
    } else if (heldByOp) {                       // the operator is holding me: I go where they put me
        if (performance.now() > heldByOp.until) heldByOp = null;
        else if (phys) phys.teleportPlayer(player.pos.x, player.pos.z, player.pos.y - EYE_ABOVE_FEET);
    } else if (bedroom?.sitting) {               // sitting in a chair: it carries me
        bedroom.update(dt);
    } else {
        step(dt);
        updateJump(dt);
    }
    if (phys?.grounded) wallUsed.clear();
    audioMove(dt);
    checkStuckInArena(dt);
    updateZoom(dt);
    updateFocusAid(dt);
    updateKneel(dt);

    potatoGame?.update(dt); potatoDoorObj?.update(performance.now() / 1000);
    syncCamera();
    camera.getWorldDirection(aim);
    if (!bedroom?.sitting) bedroom?.update(dt);
    outside?.update(dt);
    mp?.update(dt);
    pvpBtn?.update(dt, entered && !modalOpen && !pvpDead); pvp?.update(); deadHeads?.update(); mp?.setGuard(isGuarding()); pvpItems?.update(dt, entered && !pvpDead && !modalOpen); pvpEatCheck(dt);
    toss?.update(dt); fwToss?.update(dt); try { fish?.update(dt); } catch (e) { console.warn("fish game:", e); }
    weather?.setSprinkles?.(mp?.myTie === 9);          // (tie number 9 is the cake tie: its wearer sees sprinkles instead of rain)
    weather?.update(dt);
    rats?.update(dt);
    conga?.update(dt); haunt?.update(dt); parade?.update(dt);
    if (!IS_MUSEUM && bedroom) { const q = new URLSearchParams(location.search).get('night'), n = Math.max(0, Math.min(1, q !== null ? +q || 0 : (outside?.skyNight ?? nightAt(Date.now())))); if (Math.abs(n - sunNight) > 0.02) { sunNight = n; applyLights(); sun.intensity = SUN.intensity / (sunParts.length ? SUN_PARTS : 1) * (1 - n); for (const l of sunParts) l.intensity = SUN.intensity / SUN_PARTS * (1 - n); } }
    skyfx?.update(dt, { night: weatherNight, cloud: weather?.cloud ?? 0, kind: weather?.kind ?? 'clear', forced: weather?.forcedNight ?? null, entered });
    if (mp?.myTie === 9) earnSticker(1);
    if (mp && mp.myTie >= 0) earnSticker(8);                                    // (any tie at all: Well Groomed)
    ties?.update(dt); mirror?.update();
    flashlights?.update(dt);
    clouds?.update(dt, weather?.cloud ?? 0, weather?.dark ?? 0, weather?.fogK ?? 0, weather?.haze ?? null);
    wall?.update(dt, entered && !camPanelOpen);

    if (phys) {
        phys.step(dt, camera.position, aim);
        updatePrompt();
    }
    if (fanAct) { fanAct.timeScale += ((fanOn ? 1 : 0) - fanAct.timeScale) * Math.min(1, dt * 1.6); if (!IS_MUSEUM) sfx.loop('fan_hum', fanAct.timeScale > 0.05 && entered, Math.min(1, fanAct.timeScale)); }
    if (mixer) mixer.update(dt);
    updateDoor();
    updateJengaButton();
    if (perfShadowEvery > 1 && ++perfFrame % perfShadowEvery === 0) renderer.shadowMap.needsUpdate = true;      // (shadows are redrawn every few frames on a slow computer)
    if (!FOLLOW) { haunt?.before(); renderer.render(scene, camera); haunt?.after(); }          // (a hidden couch player draws nothing: no graphics memory, no work)
    if (entered) perf.tick(now);
}

// Add ?doordebug to the page address to see why the Leave / Back label is or isn't showing.
const jengaBtn = IS_MUSEUM && !PVP ? $('reset-jenga') : null;
function updateJengaButton() {           // the "Reset Jenga" button shows only while you are in the Jenga room
    if (!jengaBtn) return;
    const J = MUSEUM.jenga, p = player.pos;
    const inside = !!phys && Math.abs(p.x - J.x) < 5.2 && Math.abs(p.z - J.z) < 4.9 && p.y > J.floorY + 0.5 && p.y < J.floorY + 4.3;
    jengaBtn.classList.toggle('hidden', !inside);
}
const doorDebugEl = params.has('doordebug') ? Object.assign(document.body.appendChild(document.createElement('div')), { style: 'position:fixed;left:8px;bottom:8px;z-index:99;padding:4px 8px;background:rgba(0,0,0,.7);color:#fff;font:12px monospace;pointer-events:none' }) : null;
function nearDoorSpot(D) {
    const dx = D.x - player.pos.x, dz = D.z - player.pos.z, dist = Math.hypot(dx, dz);
    const facing = dist > 0.01 ? (-Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz) / dist : 1;
    const dy = IS_MUSEUM ? Math.abs(player.pos.y - EYE_ABOVE_FEET - D.y) : 0;
    let near = (entered || isTouch) && dist < D.range;
    if (near && IS_MUSEUM) near = dy < 2.5;                                                        // same floor as the door
    if (near && dist > 0.4) near = facing > (IS_MUSEUM ? 0.3 : 0.5);                               // and facing it
    if (doorDebugEl) doorDebugEl.textContent = `door: ${dist.toFixed(2)} m away (shows within ${D.range}) · height gap ${dy.toFixed(2)} · facing ${facing.toFixed(2)} (needs > ${IS_MUSEUM ? 0.3 : 0.5}) · player ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}`;
    return near;
}
const DOOR_BACK = IS_MUSEUM ? { label: PVP ? '\u2190 Back to the museum' : '\u2190 Back to the room', href: PVP ? pvpHref(false) : '3d.html' } : null;
function updateDoor() {
    if (POTATO) return;
    const mainNear = nearDoorSpot(IS_MUSEUM ? MUSEUM.door : ROOM_DOOR);
    const potNear = !mainNear && IS_MUSEUM && !PVP && potatoDoorObj && nearDoorSpot(MUSEUM.potatoDoor);
    const want = mainNear ? 'main' : potNear ? 'potato' : null;
    if (want !== doorSel) {
        doorSel = want;
        const btn = $('leave-btn');
        if (want === 'potato') { doorTo = { label: 'Play hot potato \u2192', href: potatoHref(true) }; if (btn) btn.textContent = doorTo.label; }
        else if (want === 'main' && btn) { doorTo = DOOR_BACK ? { ...DOOR_BACK } : doorTo; if (DOOR_BACK) btn.textContent = DOOR_BACK.label; }
        const near = !!want;
        doorNear = near; $('leave-btn')?.classList.toggle('hidden', !near);
    }
}
const promptEl = $('prompt');
let promptShown = false, promptMsg = '';
/* Things you can pick up glow a soft orange while the crosshair is on them (a see-through copy of the object drawn on top of it). */
const hlMat = new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: false });
const hlSolid = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: false });      // (for things already white, where a glow would not show: the fan's light)
const hlCache = new WeakMap(); let hlNode = null;
function setHighlight(node) {
    if (Array.isArray(node) && node.length === 0) node = null;
    if (node === hlNode && !(Array.isArray(node) && (hlCache.get(node)?.n ?? node.length) !== node.length)) return;
    if (hlNode) for (const m of hlCache.get(hlNode) ?? []) m.visible = false;
    hlNode = node;
    if (!node) return;
    let list = hlCache.get(node);
    if (list && Array.isArray(node) && list.n !== node.length) { for (const m of list) m.visible = false; list = null; }
    if (!list) {
        list = []; list.n = Array.isArray(node) ? node.length : 0;
        (Array.isArray(node) ? { traverse: f => node.forEach(n => n.traverse(f)) } : node).traverse(o => { if (o.isMesh && !o.userData.hl && o.geometry) { const m = new THREE.Mesh(o.geometry, node.userData?.hlSolid ? hlSolid : hlMat); m.userData.hl = true; m.raycast = () => {}; m.renderOrder = 6; m.castShadow = m.receiveShadow = false; o.add(m); list.push(m); } });
        hlCache.set(node, list);
    }
    for (const m of list) m.visible = true;
}
function updatePrompt() {
    let pick = null;
    if (entered && !phys.grabbed && photo.state === 'idle' && !modalOpen) pick = phys.pickChair(camera.position, aim);
    const tieHover = !pick && ties?.near && !ties.open && !isTouch && entered && !modalOpen && photo.state === 'idle' ? ties.hlNodes : null;
    const fanHover = !pick && entered && !modalOpen && photo.state === 'idle' ? bedroom?.hoverNode ?? tieHover : null;
    setHighlight(pick?.chair?.node ?? fanHover);
    const show = (!!pick || !!fanHover) && !isTouch;                                     // (the small "G" reminder in the corner; on a touch screen the Carry button lights up instead)
    if (show !== promptShown) { promptShown = show; promptEl.classList.toggle('hidden', !show); }
    if (show) { const msg = pick ? '<kbd>G</kbd> hold to carry · click to shove' : `<kbd>G</kbd> ${bedroom?.hoverHint || (tieHover ? 'browse the ties' : 'switch it on / off')}`; if (msg !== promptMsg) { promptMsg = msg; promptEl.innerHTML = msg; } }
    touchUI?.update({ canCarry: !!pick, holding: !!phys?.grabbed, umbrella: !!pvpPowers.um });
}
frame();
