/* Works out what the music is doing, so the clay characters can sing along.
 *
 * It never touches the sound you hear: routing that through the browser's audio
 * tools would make iPhones go quiet when they lock. Instead it takes a second,
 * silent copy of the stream while the characters are on screen, measures it, and
 * lines the result up with what's coming out of the speaker. Stations that don't
 * allow this (or that send another format) get mouths that only guess. */

const STEP = 0.02;                    /* one measurement every 20 ms */
const RATE = 22050;
const BATCH = 0.6;                    /* seconds decoded at a time */
const KEEP = 90;                      /* seconds of measurements kept */

const MP3_KBPS = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
const MP3_HZ = [44100, 48000, 32000];
const AAC_HZ = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];

/* One frame of sound starting at `i`: { size, seconds }, or null. */
export function frameAt(b, i) {
    if (i + 7 > b.length || b[i] !== 0xff) {
        return null;
    }
    if ((b[i + 1] & 0xf6) === 0xf0) {                                      /* AAC (ADTS) */
        const hz = AAC_HZ[(b[i + 2] >> 2) & 15];
        const size = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
        return hz && size > 7 ? { size, seconds: 1024 * ((b[i + 6] & 3) + 1) / hz } : null;
    }
    if ((b[i + 1] & 0xe6) === 0xe2) {                                      /* MP3 */
        const version = (b[i + 1] >> 3) & 3;
        const kbps = MP3_KBPS[version === 3 ? 0 : 1][b[i + 2] >> 4];
        const base = MP3_HZ[(b[i + 2] >> 2) & 3];
        if (version === 1 || !kbps || !base) {
            return null;
        }
        const hz = base / (version === 3 ? 1 : version === 2 ? 2 : 4);
        const samples = version === 3 ? 1152 : 576;
        return { size: Math.floor(samples / 8 * kbps * 1000 / hz) + ((b[i + 2] >> 1) & 1), seconds: samples / hz };
    }
    return null;
}

function join(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
}

export function setUpListening(audio) {
    let run = null;
    let playerBegan = performance.now();
    audio.addEventListener("loadstart", () => { playerBegan = performance.now(); });

    function stop() {
        run?.abort.abort();
        run = null;
    }

    async function start(url) {
        stop();
        const me = run = { abort: new AbortController(), marks: [], heard: 0, state: "waiting", began: performance.now() };
        const tools = new OfflineAudioContext(1, 1, RATE);
        try {
            const res = await fetch(url, { signal: me.abort.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
            if (!res.ok || !res.body) {
                throw new Error("no stream");
            }
            const reader = res.body.getReader();
            let bytes = new Uint8Array(0);
            let synced = false;
            let lead = [];                /* the last few frames, to warm the decoder up */
            let batch = [];
            let seconds = 0;
            let queue = Promise.resolve();
            let failures = 0;
            let lost = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done || run !== me) {
                    break;
                }
                bytes = bytes.length ? join(bytes, value) : value;
                let i = 0;
                for (;;) {
                    if (!synced) {
                        /* Two frames in a row: a real start, not a coincidence. */
                        let found = -1;
                        for (let k = i; k < bytes.length - 8; k++) {
                            const f = frameAt(bytes, k);
                            if (f && k + f.size + 7 <= bytes.length && frameAt(bytes, k + f.size)) {
                                found = k;
                                break;
                            }
                        }
                        if (found < 0) {
                            lost += value.length;
                            if (lost > 400000) {
                                throw new Error("unknown format");
                            }
                            i = Math.max(i, bytes.length - 8000);
                            break;
                        }
                        i = found;
                        synced = true;
                        lost = 0;
                    }
                    if (i + 8 > bytes.length) {
                        break;
                    }
                    const f = frameAt(bytes, i);
                    if (!f) {
                        synced = false;
                        i++;
                        continue;
                    }
                    if (i + f.size > bytes.length) {
                        break;
                    }
                    batch.push({ data: bytes.slice(i, i + f.size), seconds: f.seconds });
                    seconds += f.seconds;
                    me.heard += f.seconds;
                    i += f.size;
                    if (seconds >= BATCH) {
                        const frames = batch;
                        const before = lead;
                        const until = me.heard;
                        const length = seconds;
                        lead = frames.slice(-4);
                        batch = [];
                        seconds = 0;
                        queue = queue.then(async () => {
                            const all = [...before, ...frames].map((x) => x.data).reduce(join);
                            const sound = await tools.decodeAudioData(all.buffer);
                            failures = 0;
                            if (run === me) {
                                measure(me, sound, until - length, length);
                                me.state = "live";
                            }
                        }).catch(() => {
                            if (++failures > 4 && run === me) {
                                me.state = "guess";
                                me.abort.abort();
                            }
                        });
                    }
                }
                bytes = bytes.slice(i);
            }
            if (run === me) {
                me.state = "guess";
            }
        } catch (err) {
            if (run === me) {
                me.state = "guess";
            }
        }
    }

    /* Loudness of the drums, the voice and the sizzle, every 20 ms. The voice is
     * whatever sits in the middle of the stereo picture in the range people sing. */
    function measure(me, sound, from, length) {
        const L = sound.getChannelData(0);
        const R = sound.numberOfChannels > 1 ? sound.getChannelData(1) : L;
        const hz = sound.sampleRate;
        const skip = Math.max(0, L.length - Math.round(length * hz));
        const size = Math.round(STEP * hz);
        const k = (f) => 1 - Math.exp(-2 * Math.PI * f / hz);
        const kLow = k(140), kA = k(350), kB = k(2600), kHigh = k(4500);
        const z = me.filters ||= { low: 0, a: 0, b: 0, sa: 0, sb: 0, h: 0 };
        let low = 0, voice = 0, side = 0, high = 0, n = 0, at = from;
        for (let i = 0; i < L.length; i++) {
            const m = (L[i] + R[i]) / 2;
            const s = (L[i] - R[i]) / 2;
            z.low += kLow * (m - z.low);
            z.b += kB * (m - z.b);
            z.a += kA * (z.b - z.a);
            z.sb += kB * (s - z.sb);
            z.sa += kA * (z.sb - z.sa);
            z.h += kHigh * (m - z.h);
            if (i < skip) {
                continue;
            }
            const v = z.b - z.a, w = z.sb - z.sa, h = m - z.h;
            low += z.low * z.low;
            voice += v * v;
            side += w * w;
            high += h * h;
            if (++n === size) {
                me.marks.push({ t: at, low: Math.sqrt(low / n), voice: Math.sqrt(Math.max(0, voice - 0.6 * side) / n), high: Math.sqrt(high / n) });
                at += STEP;
                low = voice = side = high = n = 0;
            }
        }
        while (me.marks.length && me.marks[0].t < me.heard - KEEP) {
            me.marks.shift();
        }
    }

    /* Where the player is in our copy. A radio server starts every listener the
     * same distance behind live, so if we connected 20 seconds after the player
     * did, we are simply 20 seconds further along. */
    const place = (me) => audio.currentTime - (me.began - playerBegan) / 1000;

    return {
        start,
        stop,
        get state() { return run?.state || "off"; },
        /* { low, voice, high } for this instant, or null when there's nothing to go on. */
        now(ahead = 0) {
            if (!run || run.state !== "live") {
                return null;
            }
            const t = place(run) + ahead;
            const { marks } = run;
            if (!(t >= 0) || !marks.length) {
                return null;
            }
            const i = Math.round((t - marks[0].t) / STEP);
            return i >= 0 && i < marks.length ? marks[i] : null;
        },
        debug: () => run && { state: run.state, heard: run.heard, marks: run.marks.length }
    };
}
