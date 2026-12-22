/* CROSSWORD: what's on now, locked together with what came before it. The black
 * squares are the song and the artist; tap any other word to see what it was. */
import { byId, el, isLook } from "./bits.js";
import { entries, layOut, letters, plain } from "./crossword-grid.js";

const LEAST = 25;                     /* the smallest square, in pixels, that still reads */
const HEARD = 14;

export function setUpCrossword(radio) {
    const { STATIONS } = radio;
    const main = document.querySelector("main[data-for=crossword]");
    const room = byId("cross-room");
    const title = byId("cross-title"), artist = byId("cross-artist");
    const clue = byId("cross-clue");
    const on = () => isLook("crossword");
    const heard = [];                     /* songs since the page opened, on any station */
    let key = "";
    let puzzle = null;
    let picked = -1;

    /* The words that go in: the song first, then others to cross it with. */
    function gather(station, most) {
        const now = radio.lines(station), data = radio.data(station);
        const make = (text, about, kind) => entries(plain(text), most).map((l) => ({ letters: l, about, kind }));
        const about = { title: now.title, artist: now.artist };
        const live = [...make(now.title, about, "title")];
        const more = [];
        const other = (t, a, when) => {
            const about = { title: t, artist: a, when };
            for (const text of [t, a]) {
                const l = letters(plain(text));
                if (l.length > 2 && l.length <= most) {
                    more.push({ letters: l, about, kind: "past" });
                }
            }
        };
        if (now.isSong) {
            live.push(...make(now.artist, about, "artist"));
            (data.recent || []).slice(0, 6).forEach((r) => other(r.title, r.artist, r.time));
            heard.filter((h) => h.title !== now.title).forEach((h) => other(h.title, h.artist, h.station));
        } else if (now.title !== station.name) {
            /* A show: its own words cross it. */
            now.artist.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3).slice(0, 8)
                .forEach((w) => more.push({ letters: letters(w), about: { title: now.artist, artist: station.name }, kind: "past" }));
        } else {
            live.push(...make(now.artist, about, "artist"));
        }
        for (const s of STATIONS) {
            if (s !== station) {
                for (const text of [s.name.replace(/\b(FM|AM|Radio)\b|[\d.]+/gi, "").trim() || s.name, s.at?.place || s.place]) {
                    more.push({ letters: letters(text), about: { title: s.name, artist: s.at?.place || s.place }, kind: "station", id: s.id });
                }
            }
        }
        const seen = new Set(live.map((e) => e.letters.join("")));
        const fresh = more.filter((e) => { const w = e.letters.join(""); return e.letters.length > 1 && !seen.has(w) && seen.add(w); });
        return { live: live.length ? live : [{ letters: letters(station.dial).length > 1 ? letters(station.dial) : [..."RADIO"], about, kind: "title" }], more: fresh };
    }

    function build(force) {
        if (!on()) {
            return;
        }
        const station = STATIONS[radio.index()];
        const w = room.clientWidth, h = room.clientHeight;
        if (w < 50 || h < 50) {
            return;
        }
        const size = { w, h, least: LEAST, cols: Math.max(8, Math.min(18, Math.floor(w / LEAST))), rows: Math.max(6, Math.min(16, Math.floor(h / LEAST))) };
        const words = gather(station, Math.min(12, size.cols));
        /* Only a new song makes a new puzzle; what's in the past is taken as it is then. */
        const next = JSON.stringify([station.id, words.live.map((e) => e.letters.join("")), size.cols, size.rows]);
        if (next === key && !force) {
            fit();
            return;
        }
        const same = key && JSON.parse(key).slice(0, 2).join() === JSON.parse(next).slice(0, 2).join();
        key = next;
        let seed = 7;
        for (const ch of next) {
            seed = (seed * 31 + ch.codePointAt(0)) | 0;
        }
        puzzle = layOut(words.live, words.more, size, seed);
        number();
        pick(-1);
        room.toggleAttribute("data-still", Boolean(same));
        room.replaceChildren(...puzzle.cells.map((c) => {
            const square = el("i", "", c.n ? el("small", "", String(c.n)) : null, el("b", "", c.ch));
            square.toggleAttribute("data-live", c.words.some((n) => puzzle.words[n].kind !== "past" && puzzle.words[n].kind !== "station"));
            const first = puzzle.words[c.words[0]];
            square.style.setProperty("--wait", Math.min(1.8, c.words[0] * 0.2 + (first.down ? c.y - first.y : c.x - first.x) * 0.045).toFixed(2) + "s");
            square.cell = c;
            c.square = square;
            return square;
        }));
        fit();
    }

    /* Numbers run left to right, top to bottom, like in the paper. */
    function number() {
        let n = 0;
        for (const c of puzzle.cells) {
            const starts = puzzle.words.filter((w) => w.x === c.x && w.y === c.y);
            if (starts.length) {
                c.n = ++n;
                starts.forEach((w) => { w.n = n; });
            }
        }
        const where = (kind) => {
            const list = puzzle.words.filter((w) => w.kind === kind);
            const say = (down) => { const ns = list.filter((w) => w.down === down).map((w) => w.n).sort((a, b) => a - b); return ns.length ? ns.join(", ") + (down ? " Down" : " Across") : ""; };
            return [say(false), say(true)].filter(Boolean).join(",\n");
        };
        byId("cross-title-at").textContent = where("title");
        byId("cross-artist-at").textContent = where("artist");
    }

    function fit() {
        if (!puzzle) {
            return;
        }
        const s = Math.floor(Math.min(room.clientWidth / puzzle.cols, room.clientHeight / puzzle.rows, 56) * 10) / 10;
        room.style.setProperty("--cell", s + "px");
        const left = (room.clientWidth - s * puzzle.cols) / 2, top = (room.clientHeight - s * puzzle.rows) / 2;
        puzzle.cells.forEach((c) => { c.square.style.translate = `${left + c.x * s}px ${top + c.y * s}px`; });
    }

    /* ------------------------------------------------ tapping a word */

    function pick(n) {
        picked = n;
        const word = puzzle?.words[n];
        puzzle?.cells.forEach((c) => c.square?.toggleAttribute("data-picked", c.words.includes(n)));
        main.toggleAttribute("data-asking", Boolean(word));
        if (!word) {
            return;
        }
        const { about, kind, id } = word;
        clue.replaceChildren(...[
            el("p", "cross-at", `${word.n} ${word.down ? "Down" : "Across"}`),
            el("p", "cross-was", about.title),
            el("p", "cross-by", [about.artist, about.when].filter(Boolean).join(", "))
        ]);
        if (kind === "station") {
            const go = el("button", "", "Listen to it");
            go.addEventListener("click", () => { const at = STATIONS.findIndex((s) => s.id === id); if (at >= 0) { radio.choose(at); } });
            clue.append(go);
        }
    }
    room.addEventListener("click", (e) => {
        const c = e.target.closest("i")?.cell;
        if (!c) {
            pick(-1);
            return;
        }
        /* Where two words cross, tapping again takes the other one. Black words are already explained. */
        const list = c.words.filter((n) => /past|station/.test(puzzle.words[n].kind));
        const at = list.indexOf(picked);
        pick(list.length ? (at < 0 ? list[0] : list[at + 1] ?? -1) : -1);
    });

    /* ------------------------------------------------ */

    new ResizeObserver(() => build()).observe(room);

    let keys = [];
    function rebuild() {
        keys = radio.stationButtons(byId("cross-keys"), (b, s) => { b.append(s.dial); });
    }
    rebuild();

    let on_ = -1;
    return {
        rebuild,
        draw() {
            const station = STATIONS[radio.index()], now = radio.lines(station);
            keys.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
            if (on_ !== radio.index()) {
                on_ = radio.index();
                keys[on_]?.scrollIntoView?.({ block: "nearest", inline: "center" });
            }
            if (now.isSong && now.artist && heard[0]?.title !== now.title) {
                heard.unshift({ title: now.title, artist: now.artist, station: station.name });
                heard.splice(HEARD);
            }
            artist.toggleAttribute("data-long", now.artist.length > 40);
            title.toggleAttribute("data-short", now.title.length < 12);
            build();
        },
        show() { build(); }
    };
}
