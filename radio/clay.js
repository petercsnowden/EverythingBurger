/* The Clay look: the page around the clay band, and what makes their mouths move.
 * The 3D part (clay-world.js) is only downloaded when this look is opened. */
import { setUpListening } from "./listen.js";

/* [wall, header, sprouts] for each station in turn. */
const PALETTES = [
    ["#f0a78a", "#c9e64d", "#f7c6b0"],
    ["#9cc3ea", "#ff8a52", "#c8dff6"],
    ["#f0cb66", "#f07aa8", "#f9e3a4"],
    ["#a5d4ad", "#ffd23c", "#cfeccf"],
    ["#efb0ce", "#5cc9dc", "#f9d5e5"],
    ["#c1afe8", "#ffb63d", "#dfd4f6"]
];
const LETTERS = ["#ff7a45", "#3d8bff", "#ffe04a", "#25b567", "#ff8fc4", "#ffffff"];
const byId = (id) => document.getElementById(id);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function setUpClay(radio) {
    const { STATIONS, audio } = radio;
    const canvas = byId("clay-canvas");
    const stage = byId("clay-stage");
    const main = canvas.closest(".clay");
    const title = byId("clay-title");
    const tag = byId("clay-tag");
    const ears = setUpListening(audio);
    const active = () => document.documentElement.dataset.look === "clay" && !document.hidden;

    let world = null;
    let loading = null;
    let frame = 0;
    let last = 0;
    let drawnAt = 0;
    let pace = 0.016;
    let slow = 0;
    let titled = "";
    let colored = -1;
    let buttons = [];

    /* ------------------------------------------------ listening */

    function listen() {
        const station = STATIONS[radio.index()];
        if (active() && world && radio.playing() && !station.hls && !navigator.connection?.saveData) {
            if (ears.state === "off") {
                ears.start(station.stream);
            }
        } else {
            ears.stop();
        }
    }
    audio.addEventListener("loadstart", () => { ears.stop(); listen(); });
    document.addEventListener("visibilitychange", () => { listen(); wake(); });

    /* Loud and quiet stations, songs and voices all use the full range of the mouth:
     * each band is measured against its own recent loudest and softest. */
    const range = { low: [0, 0.02], voice: [0, 0.02], high: [0, 0.005] };
    const level = { low: 0, voice: 0, high: 0, round: 0.4 };
    let guess = { until: 0, voice: 0, low: 0, high: 0, round: 0.4 };
    function fit(name, x, dt, floor) {
        const r = range[name];
        r[1] = Math.max(x, r[1] - (r[1] - r[0]) * dt * 0.16, floor);
        r[0] = x < r[0] ? x : r[0] + (r[1] - r[0]) * dt * 0.05;
        return clamp((x - r[0] - (r[1] - r[0]) * 0.12) / ((r[1] - r[0]) * 0.8 || 1));
    }
    function music(t, dt) {
        const m = ears.now(0.03);
        if (m) {
            level.low = fit("low", m.low, dt, 0.012);
            level.voice = fit("voice", m.voice, dt, 0.01) ** 0.85;
            level.high = fit("high", m.high, dt, 0.002);
            /* Hissy sounds spread the lips; full, open ones round them. */
            level.round = clamp(0.75 - 0.9 * m.high / (m.voice + 0.002) + level.voice * 0.15);
        } else if (radio.playing() && audio.currentTime > 0 && ears.state !== "waiting") {
            /* No way to hear this one: made-up syllables, and a made-up beat. */
            if (t > guess.until) {
                const rest = Math.random() < 0.22;
                guess = { until: t + 0.09 + Math.random() * 0.2, voice: rest ? 0 : 0.25 + Math.random() * 0.75, high: Math.random() * 0.7, round: Math.random(), low: 0 };
            }
            level.voice = guess.voice;
            level.high = guess.high;
            level.round = guess.round;
            level.low = Math.max(0, 1 - ((t * 1.75) % 1) * 3);
        } else {
            level.low = level.voice = level.high = 0;
        }
        return level;
    }

    /* ------------------------------------------------ the picture */

    async function open() {
        if (world || loading) {
            return loading;
        }
        loading = import("./clay-world.js").then(({ makeWorld }) => {
            world = makeWorld(canvas, { onPick: pick });
            new ResizeObserver(() => { world.resize(); wear(); drawnAt = 0; wake(); }).observe(stage);
            world.resize();
            colored = -1;
            draw();
            listen();
            wake();
        }).catch((err) => {
            console.error("clay", err);
            tag.textContent = "This look needs 3D graphics, which this browser isn't giving it. The radio still works.";
            tag.dataset.stuck = "1";
        });
        return loading;
    }
    /* Tap the singer to start or stop, anyone else to hear their station. */
    function pick(who) {
        if (who < 0) {
            return;
        }
        const n = STATIONS.length;
        for (let k = 0; k < n; k++) {
            const i = (radio.index() + k) % n;
            if (i % 6 === who) {
                radio.choose(i);
                return;
            }
        }
        world.poke(who);
    }
    function wake() {
        if (!frame && world && active()) {
            last = performance.now();
            frame = requestAnimationFrame(tick);
        }
    }
    function tick(now) {
        frame = 0;
        if (!world || !active()) {
            return;
        }
        frame = requestAnimationFrame(tick);
        const awake = radio.playing();
        /* Sleeping doesn't need 60 pictures a second. */
        if (now - drawnAt < (awake ? 0 : calm.matches ? 500 : 45)) {
            return;
        }
        drawnAt = now;
        const dt = Math.min(0.1, (now - last) / 1000) || 0.016;
        last = now;
        if (awake) {
            pace += (dt - pace) * 0.03;
            if (pace > 0.032 && ++slow > 60) {
                world.lighten();
            }
        }
        const t = calm.matches ? 0 : now / 1000;
        const i = radio.index();
        const heard = music(now / 1000, dt);
        world.draw(t, dt, {
            awake,
            music: calm.matches ? { ...heard, low: 0 } : heard,
            talk: radio.data(STATIONS[i]).kind === "show",
            tune: STATIONS.length > 1 ? i / (STATIONS.length - 1) : 0.5
        });
        const how = ears.state === "live" ? "singing along with the sound" : awake ? "singing" : "asleep";
        if (canvas.dataset.how !== how) {
            canvas.dataset.how = how;
            canvas.setAttribute("aria-label", `A band of clay creatures around a stone radio, ${how}`);
        }
    }

    /* Grain, specks and scuffed edges, like a box that's been on a shelf for years. */
    function wear() {
        const c = byId("clay-wear");
        const w = c.width = main.clientWidth;
        const h = c.height = main.clientHeight;
        if (!w || !h) {
            return;
        }
        const g = c.getContext("2d");
        const grain = document.createElement("canvas");
        grain.width = grain.height = 160;
        const gg = grain.getContext("2d");
        const px = gg.createImageData(160, 160);
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < px.data.length; i += 4) {
            const v = rnd();
            const light = rnd() > 0.5 ? 255 : 0;
            px.data[i] = px.data[i + 1] = px.data[i + 2] = light;
            px.data[i + 3] = v * (light ? 21 : 17);
        }
        gg.putImageData(px, 0, 0);
        g.fillStyle = g.createPattern(grain, "repeat");
        g.fillRect(0, 0, w, h);
        /* Bare card showing along the edges and corners. */
        g.fillStyle = "rgba(246,240,226,.85)";
        const nick = (x, y, r) => {
            g.beginPath();
            for (let k = 0; k < 7; k++) {
                const a = k / 7 * Math.PI * 2, d = r * (0.45 + rnd() * 0.8);
                g.lineTo(x + Math.cos(a) * d * 1.3, y + Math.sin(a) * d);
            }
            g.fill();
        };
        const around = Math.round((w + h) / 9);
        for (let i = 0; i < around; i++) {
            const s = rnd(), size = rnd() ** 4 * 5 + 0.5;
            if (i % 4 === 0) { nick(s * w, 0, size); }
            if (i % 4 === 1) { nick(s * w, h, size); }
            if (i % 4 === 2) { nick(0, s * h, size); }
            if (i % 4 === 3) { nick(w, s * h, size); }
        }
        [[0, 0], [w, 0]].forEach(([x, y]) => { for (let i = 0; i < 6; i++) { nick(x + (x ? -1 : 1) * rnd() * 9, y + rnd() * 9, rnd() * 6 + 2); } });
        for (let i = 0; i < w * h / 26000; i++) {
            nick(rnd() * w, rnd() * h, 0.5 + rnd() * 0.8);
        }
    }

    /* ------------------------------------------------ words */

    function letter(text) {
        /* Drop the small print from very long titles; the whole thing is still read
         * out, saved and sent to the car. */
        const short = text.length <= 34 ? text : (text.replace(/\s*[([].*$/, "").split(/\s+[-–—]\s+/)[0].trim() || text);
        title.setAttribute("aria-label", text);
        title.dataset.size = short.length <= 9 ? "1" : short.length <= 24 ? "2" : "3";
        let n = 0;
        title.replaceChildren(...short.split(/\s+/).flatMap((word) => {
            const box = document.createElement("span");
            for (const c of word) {
                const i = document.createElement("i");
                i.textContent = i.dataset.c = c;
                i.style.setProperty("--c", LETTERS[n++ % LETTERS.length]);
                box.append(i);
            }
            return [box, " "];
        }));
    }

    function draw() {
        if (document.documentElement.dataset.look !== "clay") {
            return;
        }
        const i = radio.index();
        const station = STATIONS[i];
        const now = radio.lines(station);
        const data = radio.data(station);
        if (titled !== now.title) {
            titled = now.title;
            letter(titled);
        }
        if (!tag.dataset.stuck) {
            const about = !radio.playing() ? "Tap the singer to wake the band" : now.isSong && data.show ? data.show + (data.host ? " with " + data.host : "") : "";
            tag.textContent = about;
            tag.hidden = !about;
        }
        byId("clay-code").textContent = station.dial;
        buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
        if (colored !== i) {
            const first = colored < 0;
            const [wall, band, sprout] = PALETTES[i % PALETTES.length];
            main.style.setProperty("--wall", wall);
            main.style.setProperty("--band", band);
            if (world) {
                colored = i;
                const dark = "#" + [1, 3, 5].map((k) => Math.round(parseInt(wall.slice(k, k + 2), 16) * 0.3).toString(16).padStart(2, "0")).join("");
                world.setColors({ wall, shadow: dark, sprout });
                world.setLead(i % 6, !first && !calm.matches);
            }
        }
        listen();
        wake();
    }

    function rebuild() {
        colored = -1;
        const keys = byId("clay-keys");
        keys.replaceChildren();
        buttons = STATIONS.map((station, i) => {
            const b = document.createElement("button");
            b.textContent = station.dial;
            b.setAttribute("aria-label", station.name);
            b.style.setProperty("--key", PALETTES[i % PALETTES.length][0]);
            b.addEventListener("click", () => radio.choose(i));
            keys.append(b);
            return b;
        });
    }
    rebuild();

    return {
        draw,
        rebuild,
        show() {
            if (document.documentElement.dataset.look === "clay") {
                open();
                draw();
                requestAnimationFrame(wear);
            } else {
                ears.stop();
            }
        }
    };
}
