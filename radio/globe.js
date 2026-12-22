/* THE GLOBES: Glow and Tufts. Spin one and it lands on a station somewhere in the
 * world. The listener's own stations are on it too. Both globes move the same way;
 * what they're made of is in globe-skins.js, and what's where is in world.js. */
import { byId, calm, clamp, el, isLook, animation } from "./bits.js";
import { COAST, WORLD, whereIs } from "./world.js";
import { GLOW, TUFT, MOST } from "./globe-skins.js";

const RAD = Math.PI / 180;
const W = 1024, H = 512;
const spot = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
const turnTo = (d) => ((d + 540) % 360 + 360) % 360 - 180;

/* A map where every point knows how far it is from the nearest coast: above the
 * middle value on land, below it at sea. */
let made = null;
function chart() {
    if (made) { return made; }
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true }), abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const n = (s, i) => abc.indexOf(s[i]) * 64 + abc.indexOf(s[i + 1]);
    const rings = COAST.split(".").map((ring) => {
        /* Follow each coast across the date line instead of jumping back. */
        const out = [];
        let shift = 0, last = null;
        for (let i = 0; i < ring.length; i += 4) {
            const x = n(ring, i);
            if (last !== null && Math.abs(x - last) > 1800) { shift += x > last ? -3600 : 3600; }
            last = x;
            out.push([(x + shift) / 3600 * W, n(ring, i + 2) / 1800 * H]);
        }
        const [a, b] = [out[0], out[out.length - 1]];
        if (Math.abs(a[0] - b[0]) > W / 2) { out.push([b[0], H + 2], [a[0], H + 2]); }
        return out;
    });
    for (const by of [-W, 0, W]) {
        g.beginPath();
        for (const ring of rings) { ring.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x + by, y)); g.closePath(); }
        g.fill("evenodd");
    }
    const px = g.getImageData(0, 0, W, H).data, FAR = 1e6;
    const away = (land) => {
        const up = new Float32Array(W * H), out = new Float32Array(W * H);
        for (let x = 0; x < W; x++) {
            let d = FAR;
            for (let y = 0; y < H; y++) { const on = px[(y * W + x) * 4 + 3] > 127; d = on === land ? 0 : d + 1; up[y * W + x] = d; }
            d = FAR;
            for (let y = H - 1; y >= 0; y--) { const i = y * W + x; d = up[i] === 0 ? 0 : d + 1; up[i] = Math.min(up[i], d); }
        }
        const v = new Int32Array(W + 129), z = new Float32Array(W + 130);
        for (let y = 0; y < H; y++) {
            const a = Math.max(0.02, Math.cos((90 - (y + 0.5) / H * 180) * RAD) ** 2), at = (q) => { const u = up[y * W + ((q - 64 + W) % W)]; return Math.min(u, 2000) ** 2 / a; };
            let k = 0;
            v[0] = 0; z[0] = -1e12; z[1] = 1e12;
            for (let q = 1; q < W + 128; q++) {
                const f = at(q);
                let s = (f + q * q - at(v[k]) - v[k] * v[k]) / (2 * q - 2 * v[k]);
                while (s <= z[k]) { k--; s = (f + q * q - at(v[k]) - v[k] * v[k]) / (2 * q - 2 * v[k]); }
                k++; v[k] = q; z[k] = s; z[k + 1] = 1e12;
            }
            k = 0;
            for (let q = 64; q < W + 64; q++) { while (z[k + 1] < q) { k++; } out[y * W + q - 64] = Math.sqrt(((q - v[k]) ** 2 + at(v[k])) * a); }
        }
        return out;
    };
    const sea = away(true), land = away(false), out = new Uint8Array(W * H);
    /* One pixel is 0.35 of a degree; the scale runs 11 degrees either way. */
    for (let i = 0; i < out.length; i++) { out[i] = Math.max(0, Math.min(255, 127.5 + (land[i] - sea[i]) * 0.3516 / 11 * 127.5)); }
    return (made = out);
}

/* Moves neighbors apart until they're at least `gap` away from each other. */
function spread(points, gap) {
    const out = points.map((p) => [...p]);
    for (let n = 0; n < 50; n++) {
        let moved = false;
        out.forEach((a, i) => {
            out.forEach((b, j) => {
                const d = a.map((v, k) => v - b[k]);
                const far = Math.hypot(...d);
                if (i !== j && far < gap) {
                    moved = true;
                    /* Exactly on top of each other: any direction will do. */
                    a.forEach((v, k) => { a[k] += (far ? d[k] / far : Math.sin(i * 7 + k * 2)) * (gap - far) * 0.25; });
                }
            });
            const size = Math.hypot(...a);
            a.forEach((v, k) => { a[k] = v / size; });
        });
        if (!moved) {
            break;
        }
    }
    return out;
}

/* skin: { program, reach, lean, feeler, fill, up, down }
 *   reach   how far a station's end hangs from the middle of the globe
 *   lean    how far apart those ends keep, so none of them hide
 *   film    stop motion: pictures a second while it turns, and at rest
 *   up/down how much room the globe needs above and below its middle, in radiuses */
function setUpGlobe(look, skin, radio, music) {
    const { STATIONS } = radio;
    const main = document.querySelector(`main[data-for="${look}"]`);
    const canvas = main.querySelector("canvas");
    const room = main.querySelector(".globe-room");
    const place = main.querySelector(".globe-place");
    const keep = main.querySelector(".globe-keep");
    const on = () => isLook(look);

    let pins = [];                        /* { station, p, lat, lon, lean, tip, v } */
    let lon = -84, lat = 24, vLon = 0, vLat = 0;
    let held = null;                      /* the finger on the globe */
    let loose = false;                    /* let go, and still turning */
    let sound = false;                    /* play whatever it lands on */
    let at = null;                        /* where the globe is on screen: { x, y, r } */
    let see = null;
    let gl = null;
    let inputs = null;
    let tried = false;
    let count = 0;
    let pace = 0.016;
    let quality = 1;
    let beat = 0;
    let minute = "";
    let shot = 0, shotAt = 0;             /* the last stop-motion picture */

    const current = () => STATIONS[radio.index()];
    const flying = () => main.hasAttribute("data-flying");
    const target = () => pins.find((q) => q.station.id === current().id);

    /* ------------------------------------------------ the stations on it */

    function rebuild() {
        const own = STATIONS.filter((s) => s === current() || !s.guest);
        const rest = WORLD.filter((s) => !own.some((o) => o.id === s.id));
        const list = [current(), ...own.filter((s) => s !== current()), ...rest].slice(0, MOST);
        /* The same order every time, so adding one doesn't nudge the others about. */
        list.sort((a, b) => (a.id < b.id ? -1 : 1));
        const was = new Map(pins.map((q) => [q.station.id, q]));
        const points = spread(list.map((s) => { const w = whereIs(s); return spot(w.lat, w.lon); }), 0.1);
        const leaning = skin.lean ? spread(points, skin.lean) : points;
        pins = list.map((station, i) => {
            const p = points[i];
            const old = was.get(station.id);
            return {
                station, p, lean: leaning[i],
                lat: Math.asin(p[1]) / RAD, lon: Math.atan2(p[0], p[2]) / RAD,
                tip: old?.tip || p.map((v) => v * skin.reach), v: old?.v || [0, 0, 0]
            };
        });
        wake();
    }

    /* ------------------------------------------------ drawing */

    function start() {
        tried = true;
        gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
        if (!gl || !gl.getExtension("OES_standard_derivatives")) {
            gl = null;
            return;
        }
        const make = (type, text) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, text);
            gl.compileShader(s);
            return s;
        };
        const p = gl.createProgram();
        gl.attachShader(p, make(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }"));
        gl.attachShader(p, make(gl.FRAGMENT_SHADER, skin.program));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            if (!gl.isContextLost()) {
                console.warn("globe", gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)));
            }
            gl = null;
            return;
        }
        gl.useProgram(p);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const corner = gl.getAttribLocation(p, "p");
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, W, H, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, chart());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        inputs = Object.fromEntries(["turn", "room", "unit", "time", "beat", "active", "count", "behind", "pins", "tips"].map((n) => [n, gl.getUniformLocation(p, n)]));
    }
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = null; });
    canvas.addEventListener("webglcontextrestored", () => { start(); wake(); });

    /* Keeps the globe in the space the words leave. It glides when that changes. */
    function measure(dt) {
        const a = canvas.getBoundingClientRect(), b = room.getBoundingClientRect();
        const r = Math.max(60, Math.min(b.width * skin.fill, b.height / (skin.up + skin.down)));
        const spare = b.height - r * (skin.up + skin.down);
        const to = { x: b.left - a.left + b.width / 2, y: b.top - a.top + spare / 2 + r * skin.up, r };
        if (!at || calm.matches || at.w !== a.width) {
            at = { ...to, w: a.width };
        } else {
            for (const k of ["x", "y", "r"]) {
                at[k] += (to[k] - at[k]) * Math.min(1, dt * 7);
            }
        }
        /* Sharp enough for wool and grain, but never more than a phone can fill. */
        const k = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1.1e6 / (a.width * a.height))) * quality;
        const w = Math.round(a.width * k), h = Math.round(a.height * k);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        return { k, height: a.height };
    }

    function paint(t, spun) {
        const { k, height } = measure(spun.dt);
        if (!gl) {
            return;
        }
        /* Back to front, with the one that's playing on top. */
        const active = flying() ? null : target();
        const seen = pins.map((q) => ({ q, p: see(q.p), back: q.tip[2] < 0 }));
        const order = [...seen.filter((s) => s.back), ...seen.filter((s) => !s.back && s.q !== active), ...seen.filter((s) => !s.back && s.q === active)];
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(inputs.unit, 2 / k);
        /* Nobody puts it back in exactly the same place for the next picture. */
        const nudge = (n) => (skin.film && !calm.matches ? Math.sin(shot * 12.9898 + n * 78.233) * 43758.5453 % 1 : 0);
        gl.uniform3f(inputs.room, at.x * 2 + nudge(1) * 3, (height - at.y) * 2 + nudge(2) * 3, at.r * 2 * (1 + nudge(3) * 0.004));
        gl.uniform4f(inputs.turn, spun.ca, spun.sa, spun.cb, spun.sb);
        gl.uniform1f(inputs.time, calm.matches ? 0 : skin.film ? shot % 97 : t % 1000);
        gl.uniform1f(inputs.beat, beat);
        gl.uniform1i(inputs.count, order.length);
        gl.uniform1i(inputs.behind, order.filter((s) => s.back).length);
        gl.uniform1f(inputs.active, order.findIndex((s) => s.q === active));
        gl.uniform3fv(inputs.pins, new Float32Array(order.flatMap((s) => s.p)));
        gl.uniform3fv(inputs.tips, new Float32Array(order.flatMap((s) => s.q.tip)));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const wake = animation(on, (t, dt) => {
        if (!tried) {
            start();
        }
        const wasLon = lon, wasLat = lat;
        if (!held) {
            lon += vLon * dt;
            lat += vLat * dt;
            const slow = Math.exp(-dt * 1.25);
            vLon *= slow;
            vLat *= slow;
            if (loose && Math.hypot(vLon, vLat) < 46) {
                land();
            }
            const to = !loose && target();
            if (to) {
                const pull = calm.matches ? 1 : Math.min(1, dt * 4.5);
                lon += turnTo(to.lon + 6 - lon) * pull;
                lat += (to.lat * 0.62 - lat) * pull;
                vLon = vLat = 0;
            }
        }
        lat = clamp(lat, -62, 74);

        const m = music.read(t, dt);
        beat += ((calm.matches ? 0 : m.low * 0.72 + m.voice * 0.28) - beat) * Math.min(1, dt * 18);

        const a = lon * RAD, b = lat * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
        see = ([x, y, z]) => {
            const u = x * ca - z * sa, w = x * sa + z * ca;
            return [u, y * cb - w * sb, y * sb + w * cb];
        };
        /* The ends trail behind a spin, then spring straight. */
        const turned = clamp((lon - wasLon) / Math.max(dt, 0.004) * 0.05, -60, 60);
        const nod = clamp((lat - wasLat) / Math.max(dt, 0.004) * 0.05, -40, 40);
        const now = flying() ? null : target();
        const sway = calm.matches ? 0 : 0.022;
        pins.forEach((q, i) => {
            const home = see(q.lean).map((v) => v * skin.reach * (q === now ? 1.06 + beat * 0.05 : 1));
            const s = see(q.p);
            if (skin.feeler && q === now && s[2] > 0) {
                home[0] = s[0] * 1.06 + 0.2;
                home[1] = s[1] * 1.06 + 0.6 + beat * 0.03;
                home[2] = Math.max(0.05, s[2]);
            }
            home[0] += Math.sin(t * 1.3 + i * 2.1) * sway + turned * 0.006;
            home[1] += Math.cos(t * 1.1 + i * 1.7) * sway - nod * 0.006;
            for (let k = 0; k < 3; k++) {
                q.v[k] += ((home[k] - q.tip[k]) * 520 - q.v[k] * 19) * Math.min(dt, 0.03);
                q.tip[k] += q.v[k] * Math.min(dt, 0.03);
            }
            if (calm.matches || Math.hypot(...home.map((v, k) => v - q.tip[k])) > 0.6) {
                q.tip = home;
                q.v = [0, 0, 0];
            }
        });

        /* Every frame while it turns, half as often at rest, and a few a second when
         * nothing is playing. A phone that can't keep up gets a softer picture. */
        const moving = held || loose || Math.abs(lon - wasLon) > 0.03 || !at;
        if (moving && at) {
            pace = pace * 0.94 + dt * 0.06;
            if (pace > 0.03 && quality > 0.5) {
                quality *= 0.8;
                pace = 0.016;
            }
        }
        count++;
        if (skin.film && !calm.matches) {
            const wait = 1 / (moving ? skin.film[0] : radio.playing() ? skin.film[1] : 4);
            if (!at || t - shotAt >= wait - 0.008) {
                shot++;
                paint(t, { ca, sa, cb, sb, dt: Math.min(0.3, t - shotAt) });
                shotAt = t;
            }
        } else if (moving || count % (radio.playing() ? 2 : 5) === 0) {
            paint(t, { ca, sa, cb, sb, dt: moving ? dt : dt * 3 });
        }
        if (count % 60 === 0) {
            tell();
        }
    });

    /* ------------------------------------------------ turning it */

    /* Slow enough: the nearest station pulls it in. */
    function land() {
        const [x, y, z] = spot(lat, lon);
        const near = pins.reduce((a, b) => (b.p[0] * x + b.p[1] * y + b.p[2] * z > a.p[0] * x + a.p[1] * y + a.p[2] * z ? b : a));
        go(near);
    }
    function go(pin) {
        const play = sound;
        loose = sound = false;
        vLon = vLat = 0;
        main.removeAttribute("data-flying");
        radio.visit(pin.station, play);
        tell();
        wake();
    }
    function letGo() {
        loose = true;
        if (Math.hypot(vLon, vLat) > 120) {
            main.setAttribute("data-flying", "");
        }
        wake();
    }
    main.querySelector(".globe-spin").addEventListener("click", () => {
        sound = true;
        if (calm.matches || !gl) {
            /* No long spin: straight to somewhere else. */
            const others = pins.filter((q) => q.station.id !== current().id);
            go(others[Math.floor(Math.random() * others.length)]);
            return;
        }
        vLon = -(520 + Math.random() * 500);
        vLat = (Math.random() - 0.5) * 60;
        letGo();
    });

    canvas.addEventListener("pointerdown", (e) => {
        canvas.setPointerCapture?.(e.pointerId);
        held = { x: e.clientX, y: e.clientY, at: performance.now(), far: 0, id: e.pointerId };
        vLon = vLat = 0;
        wake();
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!held || held.id !== e.pointerId || !at) {
            return;
        }
        const now = performance.now(), dt = Math.max(0.008, (now - held.at) / 1000);
        const dx = -(e.clientX - held.x) * 61 / at.r, dy = (e.clientY - held.y) * 61 / at.r;
        lon += dx;
        lat += dy;
        vLon = vLon * 0.55 + dx / dt * 0.45;
        vLat = vLat * 0.55 + dy / dt * 0.45;
        Object.assign(held, { x: e.clientX, y: e.clientY, at: now, far: held.far + Math.abs(e.clientX - held.x) + Math.abs(e.clientY - held.y) });
    });
    const up = (e) => {
        if (!held || held.id !== e.pointerId) {
            return;
        }
        const { far, at: when } = held;
        held = null;
        if (far < 7 && see && at) {
            tap(e);
            return;
        }
        if (performance.now() - when > 90) {
            vLon = vLat = 0;
        }
        letGo();
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    /* A tap on a station goes straight to it. */
    function tap(e) {
        const b = canvas.getBoundingClientRect();
        const x = (e.clientX - b.left - at.x) / at.r, y = -(e.clientY - b.top - at.y) / at.r;
        const near = pins.map((q) => {
            const p = skin.lean ? q.tip : see(q.p);
            return { q, far: Math.hypot(p[0] - x, p[1] - y) + (p[2] < 0 ? 9 : 0) };
        }).sort((a, c) => a.far - c.far)[0];
        if (near.far < Math.max(0.17, 24 / at.r)) {
            sound = near.q.station.id !== current().id;
            go(near.q);
        } else if (loose) {
            land();
        }
    }

    /* ------------------------------------------------ the words */

    function tell() {
        const station = current();
        const now = radio.lines(station);
        const where = whereIs(station);
        const clock = (timeZone) => new Date().toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
        /* Only worth saying when it isn't the same as here. */
        const time = where.zone && clock(where.zone) !== clock() ? clock(where.zone) + " there" : "";
        const key = [station.id, now.title, now.artist, time, radio.siteOf(station)?.href, station.guest].join("|");
        if (key === minute) {
            return;
        }
        minute = key;
        /* Leaves out what the big words already say. */
        place.replaceChildren(...[
            now.title !== station.name ? el("span", "", radio.siteLink(station, station.name)) : radio.siteOf(station) && el("span", "", radio.siteLink(station, radio.siteOf(station).host)),
            now.artist !== where.place && where.place && el("span", "", where.place),
            time && el("span", "", time)
        ].filter(Boolean));
        keep.hidden = !station.guest;
        keep.setAttribute("aria-label", `Add ${station.name} to your stations`);
    }
    keep.addEventListener("click", () => radio.keep());

    rebuild();
    return {
        rebuild,
        draw() { tell(); wake(); },
        show() {
            if (!on()) {
                held = null;
                loose = false;
                main.removeAttribute("data-flying");
            } else {
                at = null;
                tell();
                wake();
            }
        }
    };
}

export const setUpGlow = (radio, music) => setUpGlobe("glow", { program: GLOW, reach: 1.05, lean: 0.24, feeler: true, fill: 0.41, up: 1.72, down: 1.2 }, radio, music);
export const setUpTuft = (radio, music) => setUpGlobe("tuft", { program: TUFT, reach: 1, lean: 0, feeler: false, film: [11, 8], fill: 0.45, up: 1.14, down: 1.14 }, radio, music);
