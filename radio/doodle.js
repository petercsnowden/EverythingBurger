/* DOODLE: draw anything with a finger and it dances to the music. Every station
 * keeps its own drawing, on this device. */
import { byId, calm, clamp, el, isLook, animation, fitCanvas } from "./bits.js";

const INK = "#17151c";
const PENS = [["Black", INK], ["White", "#ffffff"], ["Red", "#ff3d2e"], ["Blue", "#2447ff"], ["Yellow", "#ffc800"]];
const PAPERS = ["#8fd8ff", "#ffb9d0", "#ffe16b", "#c4b5ff", "#a9eecb", "#ffc09a"];
const STORE = "eb_radio_doodle";
const LINES = 90, POINTS = 420, KEPT = 24;     /* limits, so a scribble can't fill the phone */
const WIDE = 390, HIGH = 410;                  /* the space drawings are measured in */
const WIDTH = 20;

const arc = (cx, cy, rx, ry, from, to, n = 40) => [...Array(n + 1)].map((_, k) => {
    const a = (from + (to - from) * k / n) * Math.PI / 180;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
});
const petals = (cx, cy, r, n) => [...Array(161)].map((_, k) => {
    const a = k / 160 * Math.PI * 2, d = r * (0.72 + 0.28 * Math.cos(a * n));
    return [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
});
const wave = (x0, x1, y, h, n) => [...Array(81)].map((_, k) => [x0 + (x1 - x0) * k / 80, y + Math.sin(k / 80 * Math.PI * 2 * n) * h]);
const star = (cx, cy, out, inn) => [...Array(11)].map((_, k) => {
    const a = (k * 36 - 90) * Math.PI / 180, r = k % 2 ? inn : out;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
});
/* Something already on the page: [pen, width, points]. */
const STARTS = [
    [[1, 26, petals(196, 162, 132, 7)], [4, 30, arc(196, 162, 26, 26, 0, 360)], [0, 12, arc(166, 142, 5, 9, 0, 360, 12)], [0, 12, arc(226, 142, 5, 9, 0, 360, 12)], [0, 11, arc(196, 170, 40, 30, 20, 160)], [0, 14, [...Array(25)].map((_, k) => [196 + Math.sin(k / 24 * 6) * 9, 302 + k * 4])]],
    [[2, 24, arc(195, 170, 122, 96, 128, 412)], [2, 24, [[120, 248], [96, 318], [168, 264]]], [0, 20, arc(140, 168, 4, 4, 0, 360, 10)], [0, 20, arc(195, 168, 4, 4, 0, 360, 10)], [0, 20, arc(250, 168, 4, 4, 0, 360, 10)]],
    [[0, 18, [[24, 360], [120, 160], [168, 240], [246, 82], [368, 360]]], [3, 15, wave(30, 362, 386, 10, 5)], [2, 26, arc(112, 66, 32, 32, 0, 360)], [1, 14, [[214, 142], [234, 162], [250, 136], [270, 164], [282, 150]]]],
    [[4, 24, star(195, 184, 138, 58)], [0, 12, wave(60, 330, 366, 10, 6)], [1, 13, arc(66, 50, 16, 16, 0, 360)], [1, 13, arc(330, 70, 11, 11, 0, 360)]]
];

export function setUpDoodle(radio, music) {
    const { STATIONS } = radio;
    const canvas = byId("doodle-canvas");
    const room = byId("doodle-room");
    const main = canvas.closest("main");
    const on = () => isLook("doodle");
    const station = () => STATIONS[radio.index()];

    let pen = 2;
    let line = null;                      /* being drawn */
    let level = { low: 0, voice: 0, high: 0 };
    let view = null;                      /* where the drawing sits on screen */
    let dirty = true;
    const sheets = new Map();             /* station id -> its lines */
    const undone = new Map();             /* station id -> what Clear took away */
    let saved = [];
    try {
        saved = JSON.parse(localStorage.getItem(STORE) || "[]").filter((d) => Array.isArray(d) && typeof d[0] === "string" && Array.isArray(d[1]));
    } catch { /* fine */ }

    /* A line, with its middle and size worked out once. */
    function make(p, width, points, drawn) {
        const mid = [0, 1].map((k) => points.reduce((a, q) => a + q[k], 0) / points.length);
        const far = Math.max(...points.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1])));
        return { pen: p, width, points, drawn, mid, soft: Math.min(1, far / 90) };   /* small marks wobble less */
    }
    function sheet() {
        const { id, slot } = station();
        if (!sheets.has(id)) {
            const mine = saved.find((d) => d[0] === id);
            sheets.set(id, mine
                ? mine[1].filter((l) => Array.isArray(l) && PENS[l[0]] && Array.isArray(l[2]) && l[2].length > 1 && l[2].every(Number.isFinite))
                    .map(([p, width, flat, drawn]) => make(p, clamp(Number(width) || WIDTH, 2, 60), flat.reduce((a, v, i) => (i % 2 ? a[a.length - 1].push(v) : a.push([v]), a), []).filter((q) => q.length === 2), drawn))
                : STARTS[slot % STARTS.length].map((l) => make(...l, 0)));
        }
        return sheets.get(id);
    }
    function save() {
        const { id } = station();
        const flat = sheet().map((l) => [l.pen, l.width, l.points.flatMap((q) => q.map(Math.round)), l.drawn ? 1 : 0]);
        saved = [[id, flat], ...saved.filter((d) => d[0] !== id)].slice(0, KEPT);
        try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* full or private: it lasts until the page closes */ }
        mark();
    }

    /* ------------------------------------------------ drawing it */

    function measure() {
        const a = canvas.getBoundingClientRect(), b = room.getBoundingClientRect();
        const s = Math.max(0.3, Math.min(b.width / WIDE, b.height / HIGH));
        view = { s, x: b.left - a.left + (b.width - WIDE * s) / 2, y: b.top - a.top + (b.height - HIGH * s) / 2, left: a.left, top: a.top };
    }
    function paint(t) {
        fitCanvas(canvas);
        measure();
        const g = canvas.getContext("2d");
        const k = canvas.width / (canvas.clientWidth || 1);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.setTransform(k * view.s, 0, 0, k * view.s, k * view.x, k * view.y);
        g.lineCap = g.lineJoin = "round";
        sheet().forEach((l, n) => {
            /* Each line listens to a different part of the music. */
            const beat = [level.low, level.voice, (level.low + level.high) / 2][n % 3];
            const go = l === line || calm.matches ? 0 : level.on;
            const [mx, my] = l.mid;
            const grow = 1 + (beat - 0.25) * 0.15 * go, tilt = Math.sin(t * 3.8 + n * 1.3) * 0.05 * go, hop = -beat * 10 * go;
            const c = Math.cos(tilt) * grow, z = Math.sin(tilt) * grow;
            const at = l.points.map(([x, y], i) => {
                const dx = x - mx, dy = y - my, wob = Math.sin(t * 8 + i * 0.33 + n) * 3 * go * l.soft * (0.4 + beat);
                return [mx + dx * c - dy * z + wob, my + dx * z + dy * c + hop + wob * 0.8];
            });
            g.strokeStyle = PENS[l.pen][1];
            g.lineWidth = l.width * Math.max(0.4, 1 + (beat - 0.25) * 0.4 * go);
            g.beginPath();
            g.moveTo(...at[0]);
            if (l.drawn) {
                for (let i = 1; i < at.length - 1; i++) {
                    g.quadraticCurveTo(...at[i], (at[i][0] + at[i + 1][0]) / 2, (at[i][1] + at[i + 1][1]) / 2);
                }
                g.lineTo(...at[at.length - 1]);
            } else {
                at.forEach((q) => g.lineTo(...q));
            }
            g.stroke();
        });
    }
    const wake = animation(on, (t, dt) => {
        const m = music.read(t, dt), ease = Math.min(1, dt * 16);
        for (const k of ["low", "voice", "high"]) {
            level[k] += (m[k] - level[k]) * ease;
        }
        level.on = (level.on || 0) + ((radio.playing() ? 1 : 0) - (level.on || 0)) * Math.min(1, dt * 5);
        const still = level.on < 0.01;
        if (!still || line || dirty) {
            dirty = false;
            paint(t);
        }
        return !still || Boolean(line) || radio.playing();
    });
    const redraw = () => { dirty = true; wake(); };
    new ResizeObserver(redraw).observe(room);

    /* ------------------------------------------------ the finger */

    const spot = (e) => [(e.clientX - view.left - view.x) / view.s, (e.clientY - view.top - view.y) / view.s];
    canvas.addEventListener("pointerdown", (e) => {
        if (line || e.button > 0) {
            return;
        }
        measure();
        canvas.setPointerCapture?.(e.pointerId);
        const p = spot(e);
        line = make(pen, WIDTH, [p, [p[0] + 0.1, p[1]]], 1);
        line.id = e.pointerId;
        const lines = sheet();
        lines.push(line);
        if (lines.length > LINES) {
            lines.shift();
        }
        undone.delete(station().id);
        redraw();
    });
    canvas.addEventListener("pointermove", (e) => {
        if (line?.id !== e.pointerId || line.points.length >= POINTS) {
            return;
        }
        for (const one of e.getCoalescedEvents?.() || [e]) {
            const p = spot(one), q = line.points[line.points.length - 1];
            if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 3.5) {
                line.points.push(p);
            }
        }
    });
    function lift(e) {
        if (line?.id !== e.pointerId) {
            return;
        }
        Object.assign(line, make(line.pen, line.width, line.points, 1));
        line = null;
        save();
        redraw();
    }
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);

    /* ------------------------------------------------ pens, undo, clear */

    const undo = byId("doodle-undo"), clear = byId("doodle-clear");
    const buttons = PENS.map(([name, color], k) => {
        const b = el("button", "doodle-pen");
        b.style.setProperty("--pen", color);
        b.setAttribute("aria-label", name + " pen");
        b.addEventListener("click", () => { pen = k; mark(); });
        return b;
    });
    byId("doodle-pens").append(...buttons);
    function mark() {
        buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === pen)));
        undo.disabled = !sheet().length && !undone.has(station().id);
        clear.disabled = !sheet().length;
    }
    undo.addEventListener("click", () => {
        const { id } = station();
        if (undone.has(id)) {
            sheets.set(id, undone.get(id));
            undone.delete(id);
        } else {
            sheet().pop();
        }
        save();
        redraw();
    });
    clear.addEventListener("click", () => {
        const { id } = station();
        undone.set(id, sheet());
        sheets.set(id, []);
        save();
        redraw();
    });

    let keys = [];
    function rebuild() {
        keys = radio.stationButtons(byId("doodle-keys"), (b, s) => { b.append(s.dial); });
    }
    rebuild();

    let shown = "";
    return {
        rebuild,
        draw() {
            const { id, slot } = station();
            keys.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
            main.style.setProperty("--paper", PAPERS[slot % PAPERS.length]);
            if (shown !== id) {
                shown = id;
                line = null;
                mark();
                keys[radio.index()]?.scrollIntoView?.({ block: "nearest", inline: "center" });
            }
            redraw();
        },
        show() { redraw(); }
    };
}
