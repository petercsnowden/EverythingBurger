/* WATCH: stations sit around a watch dial and the blued hand points to the one
 * that's on. Turn the hand to tune. The small dials show how loud it is, the time,
 * and how long the song has been playing. */
import { byId, calm, isLook, animation } from "./bits.js";

const TAU = Math.PI * 2;
const at = (deg, r) => [Math.sin(deg / 360 * TAU) * r, -Math.cos(deg / 360 * TAU) * r].map((v) => v.toFixed(2));
const ticks = (n, r1, r2, skip = 0) => [...Array(n)].map((_, i) => skip && i % skip === 0 ? "" : `M${at(i / n * 360, r1)}L${at(i / n * 360, r2)}`).join("");

export function setUpWatch(radio, music) {
    const { STATIONS } = radio;
    const face = byId("watch-case");
    const svg = byId("watch-dial");
    const on = () => isLook("watch");
    let buttons = [];
    let angle = null;
    let speed = 0;
    let level = 0;
    let turning = null;

    const small = (x, y, r, inside) => `<g transform="translate(${x} ${y})"><circle r="${r}" class="w-sub"/><circle r="${r - 3}" class="w-hair"/>${inside}</g>`;
    /* Fine engraved waves in the center of the dial. */
    const waves = [...Array(30)].map((_, k) => {
        const r = 12 + k * 3.7;
        let d = "";
        for (let a = 0; a <= 360; a += 3) {
            d += (a ? "L" : "M") + at(a, r + Math.sin(a / 360 * TAU * 24 + k * 0.42) * 1.5);
        }
        return d + "Z";
    }).join("");
    svg.innerHTML = `<defs>
            <linearGradient id="w-steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdfdfd"/><stop offset=".3" stop-color="#c3c7cc"/><stop offset=".5" stop-color="#f4f5f6"/><stop offset=".75" stop-color="#9ea4ab"/><stop offset="1" stop-color="#e6e8ea"/></linearGradient>
            <radialGradient id="w-face" cx=".42" cy=".36" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f3f3f0"/></radialGradient>
            <filter id="w-drop" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="1.6" dy="3" stdDeviation="1.7" flood-color="#1b2433" flood-opacity=".32"/></filter>
        </defs>
        <circle r="198" fill="url(#w-steel)"/><circle r="191" fill="#fff" stroke="#8d939a" stroke-width=".6"/><circle r="189.5" fill="url(#w-face)"/>
        <path d="${waves}" class="w-wave"/>
        <path d="${ticks(240, 183, 186.5, 4)}" class="w-hair"/><path d="${ticks(60, 180, 186.5)}" class="w-tick"/>
        <circle r="178" class="w-hair"/>
        ${small(-66, 0, 34, `<path d="${[-60, -36, -12, 12, 36, 60].map((a) => `M${at(a, 24)}L${at(a, 29)}`).join("")}" class="w-tick"/><text y="19" class="w-word">level</text><g id="w-level"><path d="M0 7L0 -26" class="w-red"/><circle r="2.2" class="w-red-dot"/></g>`)}
        ${small(66, 0, 34, `<path d="${ticks(12, 25, 29)}" class="w-tick"/><g id="w-hour"><path d="M0 5L0 -15" class="w-thick"/></g><g id="w-minute"><path d="M0 6L0 -24" class="w-line"/></g><circle r="1.9"/>`)}
        ${small(0, 74, 34, `<path d="${ticks(60, 27, 29, 5)}" class="w-hair"/><path d="${ticks(12, 25.5, 29)}" class="w-tick"/><text y="12" class="w-word" id="w-since"></text><text y="21.5" class="w-count" id="w-count"></text><g id="w-song"><path d="M0 6L0 -25" class="w-line"/><circle r="1.9"/></g>`)}
        <g id="w-hand" filter="url(#w-drop)"><path d="M-1.5 34L-2.9 0L-.9 -138L0 -146L.9 -138L2.9 0L1.5 34Z"/><circle cy="26" r="6.4"/><circle cy="26" r="3.7" fill="#fbfbf9"/><circle r="6.6"/><circle r="2" fill="#d9dde2"/></g>`;
    const part = (id) => svg.querySelector("#" + id);
    const hand = part("w-hand"), needle = part("w-level"), hour = part("w-hour"), minute = part("w-minute"), song = part("w-song"), count = part("w-count"), since = part("w-since");
    const turn = (node, deg) => node.setAttribute("transform", `rotate(${deg.toFixed(2)})`);

    /* Evenly around the dial, starting at the top. */
    const place = (i) => i / STATIONS.length * 360;
    const near = (deg) => ((deg % 360) + 540) % 360 - 180;

    const wake = animation(on, (t, dt) => {
        const goal = turning ?? place(radio.index());
        angle ??= goal - 120;
        /* The hand has weight: it swings past, then settles. */
        const pull = near(goal - angle);
        if (calm.matches) {
            angle = goal;
        } else {
            for (let k = 0; k < 4; k++) {
                speed += (near(goal - angle) * (turning === null ? 70 : 420) - speed * (turning === null ? 9.5 : 34)) * dt / 4;
                angle += speed * dt / 4;
            }
        }
        turn(hand, angle);
        const m = music.read(t, dt);
        const loud = Math.min(1, m.voice * 0.6 + m.low * 0.5);
        level += (loud - level) * Math.min(1, dt * (loud > level ? 14 : 4.5));
        turn(needle, -60 + level * 120);
        const now = new Date();
        const min = now.getMinutes() + now.getSeconds() / 60;
        turn(minute, min * 6);
        turn(hour, (now.getHours() % 12 + min / 60) * 30);
        const began = radio.data(STATIONS[radio.index()]).startedAt;
        const secs = began ? Math.max(0, (Date.now() - began) / 1000) : NaN;
        turn(song, secs >= 0 ? secs % 60 * 6 : 0);
        const text = secs >= 0 ? Math.floor(secs / 60) + " min" : "";
        if (count.textContent !== text) {
            count.textContent = text;
            since.textContent = text ? "into song" : "";
        }
        return radio.playing() || turning !== null || Math.abs(pull) > 0.05 || Math.abs(speed) > 0.5;
    });
    /* The clock keeps time even when nothing is playing. */
    setInterval(() => wake(), 1000);

    function layout() {
        buttons.forEach((b, i) => {
            const [x, y] = at(place(i), 38.4);
            b.style.left = 50 + Number(x) + "%";
            b.style.top = 50 + Number(y) + "%";
        });
    }
    function rebuild() {
        buttons = radio.stationButtons(byId("watch-tags"), (b, s) => { b.textContent = s.dial; });
        byId("watch-tags").dataset.many = STATIONS.length > 12 ? "1" : "";
        layout();
    }

    /* Turn the hand like a crown. */
    const angleOf = (e) => {
        const b = face.getBoundingClientRect();
        return Math.atan2(e.clientX - b.left - b.width / 2, -(e.clientY - b.top - b.height / 2)) / TAU * 360;
    };
    const closest = (deg) => STATIONS.map((_, i) => [Math.abs(near(place(i) - deg)), i]).sort((a, b) => a[0] - b[0])[0][1];
    let from = null;
    face.addEventListener("pointerdown", (e) => {
        if (!e.button && !e.target.closest("button")) {
            from = e;
            face.setPointerCapture(e.pointerId);
        }
    });
    face.addEventListener("pointermove", (e) => {
        if (from && (turning !== null || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > 6)) {
            turning = angleOf(e);
            wake();
        }
    });
    const release = (e) => {
        if (from) {
            const to = closest(turning ?? angleOf(e));
            from = null;
            turning = null;
            radio.tune(to);
            wake();
        }
    };
    face.addEventListener("pointerup", release);
    face.addEventListener("pointercancel", () => { from = turning = null; wake(); });

    function draw() {
        if (on()) {
            buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
            wake();
        }
    }
    rebuild();
    return { draw, rebuild, show: draw };
}
