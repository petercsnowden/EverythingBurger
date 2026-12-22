/* GROOVE: a record being cut from the live broadcast, from the middle outward. The
 * louder the moment, the heavier the line. Each station cuts in its own ink. */
import { byId, calm, INKS, isLook, animation } from "./bits.js";

const TURN = 7;                       /* seconds per turn: a side lasts about one song */
const EVERY = 1 / 60;                 /* seconds between points */
const PITCH = 0.0165;                 /* space between turns, as a share of the radius */
const START = 0.36;
const TURNS = (0.985 - START) / PITCH;
const LAST = Math.floor(TURNS * TURN / EVERY);
const TAU = Math.PI * 2;

export function setUpGroove(radio, music) {
    const { STATIONS } = radio;
    const canvas = byId("groove-canvas");
    const disc = byId("groove-disc");
    const g = canvas.getContext("2d");
    const plate = document.createElement("canvas");
    const p = plate.getContext("2d");
    const on = () => isLook("groove");
    let cut = [];                     /* loudness and swing of every point so far */
    let inks = [];
    let due = 0;
    let R = 0;
    let buttons = [];
    let title = "";
    let soft = 0;

    const inkOf = (s) => s.color || INKS[s.slot % INKS.length];
    function point(i, swing = 0) {
        const turns = i * EVERY / TURN;
        const a = turns * TAU - Math.PI / 2;
        const r = (START + turns * PITCH + swing * PITCH * 0.46) * R;
        return [R + Math.cos(a) * r, R + Math.sin(a) * r];
    }
    function stroke(i) {
        const [loud, swing] = cut[i];
        if (i === 0 || cut[i - 1] === null || cut[i] === null) {
            return;
        }
        p.strokeStyle = inks[i];
        p.lineWidth = (0.0016 + loud * 0.0115) * R;
        p.beginPath();
        p.moveTo(...point(i - 1, cut[i - 1][1]));
        p.lineTo(...point(i, swing));
        p.stroke();
    }
    function redraw() {
        const k = Math.min(devicePixelRatio || 1, 2);
        const size = Math.round(disc.clientWidth * k);
        if (!size) {
            return;
        }
        canvas.width = canvas.height = plate.width = plate.height = size;
        R = size / 2;
        p.lineCap = "round";
        /* The uncut groove: a hairline all the way out. */
        p.strokeStyle = "#dedcd6";
        p.lineWidth = Math.max(0.8, 0.0022 * R);
        p.beginPath();
        for (let i = 0; i <= LAST; i += 4) {
            p.lineTo(...point(i));
        }
        p.stroke();
        cut.forEach((c, i) => c && stroke(i));
    }

    const wake = animation(on, (t, dt) => {
        if (!R) {
            redraw();
        }
        const playing = radio.playing();
        const m = music.read(t, dt);
        if (playing && (m.low || m.voice || m.high)) {
            due += dt;
            while (due > EVERY) {
                due -= EVERY;
                if (cut.length >= LAST) {
                    /* A full side. Turn it over. */
                    cut = [];
                    inks = [];
                    redraw();
                }
                const loud = Math.min(1, m.voice * 0.62 + m.low * 0.42 + m.high * 0.18);
                soft += (loud - soft) * 0.55;
                /* The line wanders the way a real groove does. */
                const wave = Math.sin(cut.length * 0.9) * m.voice * 0.7 + Math.sin(cut.length * 0.21) * m.low * 0.5;
                cut.push([soft, calm.matches ? 0 : wave]);
                inks.push(inkOf(STATIONS[radio.index()]));
                stroke(cut.length - 1);
            }
        }
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.drawImage(plate, 0, 0);
        if (cut.length || playing) {
            const [x, y] = point(cut.length, 0);
            g.fillStyle = inkOf(STATIONS[radio.index()]);
            g.beginPath();
            g.arc(x, y, R * (0.014 + (playing ? soft * 0.012 : 0)), 0, TAU);
            g.fill();
        }
        return playing;
    });
    new ResizeObserver(() => { redraw(); wake(); }).observe(disc);

    function rebuild() {
        buttons = radio.stationButtons(byId("groove-keys"), (b, s) => { b.textContent = s.dial; });
    }
    function draw() {
        if (!on()) {
            return;
        }
        buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
        disc.style.setProperty("--ink-now", inkOf(STATIONS[radio.index()]));
        /* A new song leaves a narrow blank band, like the gap between tracks. */
        const now = STATIONS[radio.index()].id + radio.lines(STATIONS[radio.index()]).title;
        if (title && now !== title && cut.length && R) {
            const gap = Math.round(TURN * 1.3 / EVERY);
            for (let i = 0; i < gap && cut.length < LAST; i++) {
                cut.push(null);
                inks.push("");
            }
        }
        title = now;
        wake();
    }
    rebuild();
    return { draw, rebuild, show: draw };
}
