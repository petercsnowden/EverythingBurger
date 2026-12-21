/* The four white looks: Pals, Receipt, Stretch and Bounce. They only draw;
 * sound, stations and the car display all live in radio.js. */

const COLORS = ["#ff5533", "#2f5bff", "#ffc21a", "#0f9f68", "#ff8fc4", "#7a4bff"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const look = () => document.documentElement.dataset.look;
const byId = (id) => document.getElementById(id);

const PLAY = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path class=\"i-play\" d=\"M8 5v14l11-7z\"/><path class=\"i-pause\" d=\"M7 5h3.5v14H7zM13.5 5H17v14h-3.5z\"/></svg>";

function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== ""));
    return node;
}

/* Black or white, whichever is easier to read on `hex`. */
function on(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#17151c" : "#ffffff";
}

export function setUpMoreLooks(radio) {
    const { STATIONS } = radio;
    const colorOf = (i) => STATIONS[i].color || COLORS[i % COLORS.length];
    const now = () => radio.lines(STATIONS[radio.index()]);
    const hasCover = (n) => !n.art.startsWith("data:");
    const looks = { pals: pals(), receipt: receipt(), stretch: stretch(), bounce: bounce() };

    return {
        /* The list of stations changed. */
        rebuild() {
            Object.values(looks).forEach((l) => l.rebuild());
            looks[look()]?.show?.();
        },
        draw() { looks[look()]?.draw(); },
        show() {
            looks[look()]?.show?.();
            looks[look()]?.draw();
        }
    };

    function stationButtons(parent, fill) {
        parent.querySelectorAll("[data-station]").forEach((b) => b.remove());
        return STATIONS.map((station, i) => {
            const button = el("button");
            button.dataset.station = station.id;
            button.setAttribute("aria-label", station.name);
            fill(button, station, i);
            button.addEventListener("click", () => radio.choose(i));
            parent.append(button);
            return button;
        });
    }
    function press(buttons) {
        buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
    }

    /* ---------------------------------------------------------------- PALS */
    function pals() {
        /* [body, outline width, top of head, eye height] */
        const petals = [...Array(8)].map((_, i) => {
            const a = i * Math.PI / 4;
            return `<circle cx="${(100 + 47 * Math.cos(a)).toFixed(1)}" cy="${(130 + 47 * Math.sin(a)).toFixed(1)}" r="28"/>`;
        }).join("");
        const SHAPES = [
            ["<path d=\"M100 58C146 58 172 88 172 130S144 204 100 204 28 172 28 130 54 58 100 58Z\"/>", 0, 60, 116],
            ["<path d=\"M42 198V118C42 82 66 58 100 58S158 82 158 118V198Z\"/>", 14, 56, 110],
            [`<circle cx="100" cy="130" r="56"/>${petals}`, 0, 60, 118],
            ["<path d=\"M100 66L164 194H36Z\"/>", 26, 58, 138],
            ["<path d=\"M44 72H156V196H44Z\"/>", 22, 64, 116],
            ["<path d=\"M74 88H126A56 56 0 0 1 126 200H74A56 56 0 0 1 74 88Z\"/>", 6, 88, 128]
        ];
        const drawPal = (i) => {
            const [body, edge, top, eyes] = SHAPES[i % SHAPES.length];
            const eye = (x) => `<g class="pal-open"><circle cx="${x}" cy="${eyes}" r="15" fill="#fff"/><circle class="pal-pupil" cx="${x}" cy="${eyes}" r="7.5" fill="#17151c"/></g><path class="pal-shut pal-ink" d="M${x - 11} ${eyes}q11 10 22 0"/>`;
            return `<svg class="pal" viewBox="0 0 200 236" aria-hidden="true" style="--pal:${colorOf(i)}">
                <path class="pal-ink" d="M76 200v28h-12M124 200v28h12"/>
                <g class="pal-top">
                    <g class="pal-antenna"><path class="pal-ink" d="M100 ${top + 6}L112 ${top - 36}"/><circle cx="113" cy="${top - 40}" r="8" fill="#17151c"/></g>
                    <g class="pal-body" stroke-width="${edge}">${body}</g>
                    ${eye(78)}${eye(122)}
                    <ellipse class="pal-mouth" cx="100" cy="${eyes + 36}" rx="14" ry="8"/>
                </g></svg>`;
        };
        const stage = byId("pal");
        const cover = el("img", "pal-cover");
        cover.alt = "";
        cover.onerror = () => { cover.hidden = true; };
        const say = el("span", "pal-say");
        const holder = el("span");
        stage.append(holder, cover, say);
        holder.style.display = "contents";
        const line = () => stationButtons(byId("pals"), (b, station, i) => {
            b.innerHTML = drawPal(i);
            b.style.setProperty("--pal", colorOf(i));
            b.append(el("span", "", station.dial));
        });
        let buttons = line();
        let shown = -1;
        /* Eyes follow the mouse or finger. */
        window.addEventListener("pointermove", (e) => {
            if (look() !== "pals" || calm.matches) {
                return;
            }
            document.querySelectorAll(".pals .awake .pal-pupil").forEach((p) => {
                const box = p.parentNode.getBoundingClientRect();
                const dx = e.clientX - box.x - box.width / 2;
                const dy = e.clientY - box.y - box.height / 2;
                const far = Math.hypot(dx, dy) || 1;
                const reach = Math.min(6.5, far / 12);
                p.style.transform = `translate(${dx / far * reach}px, ${dy / far * reach}px)`;
            });
        }, { passive: true });
        return {
            rebuild() { buttons = line(); shown = -1; },
            draw() {
                const i = radio.index();
                if (shown !== i) {
                    shown = i;
                    holder.innerHTML = drawPal(i);
                }
                const mood = radio.playing() ? "pal awake" : "pal asleep";
                holder.firstElementChild.setAttribute("class", mood);
                buttons.forEach((b, k) => b.firstElementChild.setAttribute("class", k === i ? mood : "pal asleep"));
                press(buttons);
                const n = now();
                if (cover.dataset.src !== n.art) {
                    cover.dataset.src = n.art;
                    cover.hidden = !hasCover(n);
                    if (hasCover(n)) {
                        cover.src = n.art;
                    }
                }
                const status = radio.status();
                say.textContent = !radio.playing() ? "Tap to wake up" : status === "Live" ? "Tap to hush" : status;
            }
        };
    }

    /* ---------------------------------------------------------------- RECEIPT */
    function receipt() {
        const paper = byId("paper");
        const till = byId("till");
        const go = el("button", "till-go");
        go.innerHTML = PLAY;
        go.addEventListener("click", () => radio.choose(radio.index()));
        till.append(go);
        const keys = () => stationButtons(till, (b, station, i) => {
            b.style.setProperty("--key", colorOf(i));
            b.style.setProperty("--on-key", on(colorOf(i)));
            b.append(station.dial, el("small", "", station.place));
        });
        /* Bars drawn from the letters of the title: every song has its own. */
        const bars = (text) => {
            let x = 0;
            let d = "";
            for (const c of (text + text + text).slice(0, 34)) {
                const n = c.codePointAt(0);
                d += `M${x} 0h${1 + n % 3}v10h-${1 + n % 3}z`;
                x += 2 + n % 3 + (n >> 2) % 3;
            }
            const box = el("div");
            box.innerHTML = `<svg class="bars" viewBox="0 0 ${x - 1} 10" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
            return box.firstChild;
        };
        let buttons = keys();
        let printed = "";
        let song = "";
        return {
            rebuild() { buttons = keys(); },
            draw() {
                press(buttons);
                go.setAttribute("aria-label", radio.playing() ? "Pause" : "Listen");
                const station = STATIONS[radio.index()];
                const data = radio.data(station);
                const n = now();
                const recent = data.recent || [];
                const key = JSON.stringify([station.id, n.title, n.artist, n.album, data.show, data.host, recent, data.site]);
                if (key !== printed) {
                    printed = key;
                    const title = el("h1", "", n.title);
                    title.toggleAttribute("data-long", n.title.length > 34);
                    const date = new Date();
                    const pair = (a, b) => b ? el("p", "paper-pair", el("span", "dim", a), el("span", "", b)) : null;
                    paper.replaceChildren(...[
                        el("div", "paper-head", el("b", "", radio.siteLink(station, station.name)),
                            el("p", "dim", date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + "  " + date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))),
                        el("hr"), title,
                        n.artist ? el("p", "paper-artist", n.artist) : null,
                        el("br"),
                        pair("Album", n.album),
                        n.isSong ? pair("Show", data.show) : null,
                        n.isSong ? pair("Host", data.host) : null,
                        data.scheduled ? pair("Source", "Weekly schedule") : null,
                        bars(n.title),
                        recent.length ? el("hr") : null,
                        recent.length ? el("ul", "", ...recent.map((r) => el("li", "", el("span", "", r.title, el("br"), el("span", "dim", r.artist)), el("span", "dim", r.time)))) : null
                    ].filter(Boolean));
                    const next = station.id + n.title + n.artist;
                    if (next !== song) {
                        song = next;
                        paper.classList.remove("printing");
                        void paper.offsetWidth;
                        paper.classList.add("printing");
                    }
                }
            }
        };
    }

    /* ---------------------------------------------------------------- STRETCH */
    function stretch() {
        const box = byId("stretch");
        const full = byId("stretch-full");
        const main = box.closest(".stretch");
        const pen = document.createElement("canvas").getContext("2d");
        const words = () => stationButtons(byId("stretch-stations"), (b, station) => b.append(station.dial));
        let buttons = words();
        const SVG = "http://www.w3.org/2000/svg";
        const WEIGHTS = [1.15, 0.8, 1.35, 0.9, 1.1, 0.8];
        const GAP = 10;
        let drawn = "";
        let ready = false;
        document.fonts.load("900 200px Anybody", "ABC").catch(() => {}).then(() => { ready = true; drawn = ""; api.draw(); });
        new ResizeObserver(() => { if (look() === "stretch") { api.draw(); } }).observe(box);

        /* "The Sweetest Thing - From the film…" is set as THE SWEETEST THING;
         * the whole title then goes in small type underneath. */
        const short = (t) => t.length <= 30 ? t : (t.replace(/\s*[([].*$/, "").split(/\s+[-–—]\s+/)[0].trim() || t);

        function measure(text) {
            pen.font = "900 200px Anybody, sans-serif";
            const letters = [...text].map((c) => {
                const m = pen.measureText(c === " " ? "I" : c);
                return { c, left: m.actualBoundingBoxLeft, w: c === " " ? 40 : m.actualBoundingBoxLeft + m.actualBoundingBoxRight + 10, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent };
            });
            return { letters, w: letters.reduce((a, l) => a + l.w, -10), up: Math.max(140, ...letters.map((l) => l.up)), down: Math.max(0, ...letters.map((l) => l.down)) };
        }
        function split(words, n) {
            const target = words.join(" ").length / n;
            const rows = [];
            for (const w of words) {
                const last = rows[rows.length - 1];
                if (last && (rows.length === n || (last + " " + w).length <= target + 2)) {
                    rows[rows.length - 1] = last + " " + w;
                } else {
                    rows.push(w);
                }
            }
            return rows;
        }
        function setType(text, W, H) {
            const words = text.toUpperCase().split(/\s+/).filter(Boolean).slice(0, 14);
            let best;
            for (let n = 1; n <= Math.min(words.length, 6); n++) {
                const rows = split(words, n).map(measure);
                const total = rows.reduce((a, _, i) => a + WEIGHTS[i], 0);
                const free = H - GAP * (rows.length - 1);
                rows.forEach((r, i) => { r.h = free * WEIGHTS[i] / total; r.sx = W / r.w; r.sy = r.h / (r.up + r.down); });
                const score = rows.reduce((a, r) => a + Math.abs(Math.log(r.sx / r.sy / 0.6)), 0) / rows.length;
                if (!best || score < best.score) {
                    best = { rows, score };
                }
            }
            const svg = document.createElementNS(SVG, "svg");
            svg.setAttribute("aria-hidden", "true");
            let y = 0;
            let count = 0;
            for (const r of best?.rows || []) {
                let x = 0;
                for (const l of r.letters) {
                    if (l.c !== " ") {
                        const g = document.createElementNS(SVG, "g");
                        g.setAttribute("transform", `translate(${x * r.sx} ${y}) scale(${r.sx} ${r.sy})`);
                        const t = document.createElementNS(SVG, "text");
                        t.setAttribute("x", l.left);
                        t.setAttribute("y", r.up);
                        t.textContent = l.c;
                        const inner = document.createElementNS(SVG, "g");
                        inner.setAttribute("class", "letter");
                        inner.style.setProperty("--n", count++);
                        inner.style.transformOrigin = `${l.w / 2}px ${r.up}px`;
                        inner.append(t);
                        g.append(inner);
                        svg.append(g);
                    }
                    x += l.w;
                }
                y += r.h + GAP;
            }
            box.querySelector("svg")?.remove();
            box.append(svg);
        }
        const api = {
            rebuild() { buttons = words(); },
            draw() {
                if (look() !== "stretch") {
                    return;
                }
                press(buttons);
                const color = colorOf(radio.index());
                main.style.setProperty("--hue", color);
                main.style.setProperty("--on-hue", on(color));
                const { title } = now();
                const text = short(title);
                const rest = text === title ? "" : title;
                if (full.textContent !== rest) {
                    full.textContent = rest;
                }
                const W = box.clientWidth;
                const H = box.clientHeight;
                const key = [text, W, H].join("|");
                if (ready && W > 0 && H > 0 && key !== drawn) {
                    drawn = key;
                    setType(text, W, H);
                }
            }
        };
        return api;
    }

    /* ---------------------------------------------------------------- BOUNCE */
    function bounce() {
        const pit = byId("pit");
        const makeBalls = () => STATIONS.map((station, i) => {
            const node = el("button", "ball");
            node.dataset.station = station.id;
            node.innerHTML = `<b></b><i>${PLAY}</i>`;
            node.querySelector("b").textContent = station.dial;
            node.style.setProperty("--ball", colorOf(i));
            node.style.setProperty("--on-ball", on(colorOf(i)));
            node.style.setProperty("--fit", Math.min(50, 176 / station.dial.length) + "px");
            node.setAttribute("aria-label", station.name);
            pit.append(node);
            const ball = { node, i, r: 42, x: 0, y: 0, vx: 0, vy: 0, turn: 0, held: false, ground: false, placed: false };
            let start = null;
            let moved = false;
            node.addEventListener("pointerdown", (e) => {
                if (e.button) {
                    return;
                }
                node.setPointerCapture(e.pointerId);
                start = { px: e.clientX, py: e.clientY, x: ball.x, y: ball.y, t: e.timeStamp };
                moved = false;
            });
            node.addEventListener("pointermove", (e) => {
                if (!start) {
                    return;
                }
                const dx = e.clientX - start.px;
                const dy = e.clientY - start.py;
                if (!moved && Math.hypot(dx, dy) < 8) {
                    return;
                }
                moved = ball.held = true;
                const dt = Math.max(8, e.timeStamp - start.t) / 1000;
                const x = start.x + dx;
                const y = start.y + dy;
                const cap = (v) => Math.max(-2200, Math.min(2200, v));
                ball.vx = cap(0.6 * (x - ball.x) / dt + 0.4 * ball.vx);
                ball.vy = cap(0.6 * (y - ball.y) / dt + 0.4 * ball.vy);
                start.t = e.timeStamp;
                ball.x = x;
                ball.y = y;
                wake();
            });
            const drop = () => { start = null; ball.held = false; wake(); };
            node.addEventListener("pointerup", drop);
            node.addEventListener("pointercancel", drop);
            node.addEventListener("click", (e) => {
                if (moved && e.detail) {
                    moved = false;
                    return;
                }
                radio.choose(i);
            });
            return ball;
        });
        let balls = makeBalls();
        let frame = 0;
        let last = 0;
        let quiet = 0;
        let hop = 0;
        const smallest = () => Math.min(42, pit.clientHeight * 0.12);
        const biggest = () => Math.min(108, pit.clientHeight * 0.19, pit.clientWidth * 0.3);

        function wake() {
            quiet = 0;
            if (!frame && look() === "bounce") {
                last = performance.now();
                frame = requestAnimationFrame(run);
            }
        }
        function run(t) {
            frame = 0;
            if (look() !== "bounce" || document.hidden) {
                return;
            }
            const dt = Math.min(0.034, (t - last) / 1000);
            last = t;
            for (let k = 0; k < 4; k++) {
                move(dt / 4);
            }
            const lively = radio.playing() && !calm.matches;
            hop += dt;
            if (lively && hop > 1.05) {
                const b = balls[radio.index()];
                if (b.ground && !b.held) {
                    hop = 0;
                    b.vy = -430;
                    b.vx += (pit.clientWidth / 2 - b.x) * 0.35;
                }
            }
            let speed = 0;
            for (const b of balls) {
                speed = Math.max(speed, Math.abs(b.vx), Math.abs(b.vy), b.held ? 99 : 0);
                place(b);
            }
            quiet = speed < 14 ? quiet + dt : 0;
            if (quiet < 0.8 || lively) {
                frame = requestAnimationFrame(run);
            }
        }
        function place(b) {
            b.node.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px) rotate(${b.turn.toFixed(3)}rad) scale(${(b.r / 100).toFixed(3)})`;
        }
        function move(dt) {
            const W = pit.clientWidth;
            const H = pit.clientHeight;
            for (const b of balls) {
                const goal = b.i === radio.index() ? biggest() : smallest();
                b.r += (goal - b.r) * Math.min(1, dt * 9);
                b.ground = false;
                if (!b.held) {
                    b.vy += 1700 * dt;
                    b.x += b.vx * dt;
                    b.y += b.vy * dt;
                }
                /* They roll, then right themselves so the label can be read. */
                b.turn += b.vx * dt / b.r - Math.atan2(Math.sin(b.turn), Math.cos(b.turn)) * Math.min(1, dt * 3.5);
            }
            for (let i = 0; i < balls.length; i++) {
                for (let j = i + 1; j < balls.length; j++) {
                    const a = balls[i];
                    const b = balls[j];
                    const dx = b.x - a.x || 0.01;
                    const dy = b.y - a.y;
                    const d = Math.hypot(dx, dy);
                    const over = a.r + b.r - d;
                    if (over <= 0) {
                        continue;
                    }
                    const nx = dx / d;
                    const ny = dy / d;
                    const ma = a.held ? 0 : 1 / (a.r * a.r);
                    const mb = b.held ? 0 : 1 / (b.r * b.r);
                    const m = ma + mb || 1;
                    a.x -= nx * over * ma / m; a.y -= ny * over * ma / m;
                    b.x += nx * over * mb / m; b.y += ny * over * mb / m;
                    const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
                    if (v < 0) {
                        const push = -1.45 * v / m;
                        a.vx -= nx * push * ma; a.vy -= ny * push * ma;
                        b.vx += nx * push * mb; b.vy += ny * push * mb;
                    }
                    if (ny > 0.5) { a.ground = true; }
                }
            }
            for (const b of balls) {
                if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
                if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
                if (b.y > H - b.r) {
                    b.y = H - b.r;
                    b.vy = Math.abs(b.vy) < 60 ? 0 : -Math.abs(b.vy) * 0.55;
                    b.vx *= Math.max(0, 1 - 1.6 * dt);
                    b.ground = true;
                }
            }
        }
        addEventListener("resize", wake);
        document.addEventListener("visibilitychange", wake);
        return {
            rebuild() {
                /* Balls already in the pit stay where they lie. */
                const before = new Map(balls.map((b) => [b.node.dataset.station, b]));
                pit.replaceChildren();
                balls = makeBalls();
                for (const b of balls) {
                    const old = before.get(b.node.dataset.station);
                    if (old?.placed) {
                        const { x, y, r, turn } = old;
                        Object.assign(b, { x, y, r, turn, placed: true });
                        place(b);
                    }
                }
            },
            show() {
                const W = pit.clientWidth;
                balls.forEach((b, i) => {
                    if (!b.placed) {
                        b.placed = true;
                        b.x = W * (i + 1) / (balls.length + 1) + (i % 2 ? 9 : -9);
                        b.y = calm.matches ? pit.clientHeight : -80 - i * 130;
                    }
                });
                wake();
            },
            draw() {
                press(balls.map((b) => b.node));
                const n = now();
                balls.forEach((b, i) => {
                    const cover = i === radio.index() && hasCover(n) ? n.art : "";
                    if (b.cover !== cover) {
                        b.cover = cover;
                        b.node.style.backgroundImage = cover ? `url("${cover}")` : "";
                        b.node.toggleAttribute("data-cover", !!cover);
                    }
                });
                wake();
            }
        };
    }
}
