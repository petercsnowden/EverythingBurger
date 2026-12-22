/* What the music is doing right now, from 0 to 1, for every look that moves with
 * it: low (drums), voice, high (cymbals, hiss) and round (the shape of the mouth). */
import { setUpListening } from "./listen.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function setUpMusic(radio, looks) {
    const { STATIONS, audio } = radio;
    const ears = setUpListening(audio);

    /* Only takes its second copy of the stream while a look that needs it is on screen. */
    function listen() {
        const station = STATIONS[radio.index()];
        const needed = looks.includes(document.documentElement.dataset.look) && !document.hidden;
        if (needed && radio.playing() && !station.hls && !navigator.connection?.saveData) {
            if (ears.state === "off") {
                ears.start(station.stream);
            }
        } else {
            ears.stop();
        }
    }
    audio.addEventListener("loadstart", () => { ears.stop(); listen(); });
    document.addEventListener("visibilitychange", listen);

    /* Loud and quiet stations, songs and voices all use the full range: each band is
     * measured against its own recent loudest and softest. */
    const range = { low: [0, 0.02], voice: [0, 0.02], high: [0, 0.005] };
    const level = { low: 0, voice: 0, high: 0, round: 0.4 };
    let guess = { until: 0, voice: 0, low: 0, high: 0, round: 0.4 };
    function fit(name, x, dt, floor) {
        const r = range[name];
        r[1] = Math.max(x, r[1] - (r[1] - r[0]) * dt * 0.16, floor);
        r[0] = x < r[0] ? x : r[0] + (r[1] - r[0]) * dt * 0.05;
        return clamp((x - r[0] - (r[1] - r[0]) * 0.12) / ((r[1] - r[0]) * 0.8 || 1));
    }

    return {
        listen,
        get real() { return ears.state === "live"; },
        read(t, dt) {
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
    };
}
