/* Lays words out as a real crossword: every word crosses another, and no two
 * touch except where they cross. Used by crossword.js. */

/* "Good & Plenty - Remix (Remastered)" goes in as "Good & Plenty". */
export const plain = (text) => String(text || "")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+[-–—|]\s+.*$/, "")
    .replace(/\s+(feat|ft|with)\.? .*$/i, "").trim() || String(text || "");
export const letters = (text) => [...text.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "")];

/* Turns a title into entries: whole if it fits across, otherwise word by word. */
export function entries(text, most) {
    const whole = letters(text);
    if (whole.length <= most) {
        return whole.length > 1 ? [whole] : [];
    }
    const words = text.split(/[^\p{L}\p{N}\p{M}'’.&]+/u).map(letters).filter((w) => w.length);
    const out = [];
    /* Tiny words ride along with the next one: "ON THE" rather than "ON", "THE". */
    for (const w of words) {
        const last = out[out.length - 1];
        if (last && last.length < 3 && last.length + w.length <= most) {
            last.push(...w);
        } else {
            out.push([...w]);
        }
    }
    return out.map((w) => w.slice(0, most)).filter((w) => w.length > 1).slice(0, 6);
}

function random(seed) {
    let s = seed >>> 0 || 1;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), s | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/* One attempt. Cells are kept as "x,y" -> { ch, across, down }. */
class Grid {
    cells = new Map();
    words = [];
    box = [0, 0, 0, 0];
    at(x, y) { return this.cells.get(x + "," + y); }
    /* How many letters it shares if it goes there, or -1 if it can't. */
    fits(word, x, y, down) {
        const [dx, dy] = down ? [0, 1] : [1, 0], n = word.length;
        if (this.at(x - dx, y - dy) || this.at(x + dx * n, y + dy * n)) {
            return -1;
        }
        let shared = 0;
        for (let i = 0; i < n; i++) {
            const cx = x + dx * i, cy = y + dy * i, here = this.at(cx, cy);
            if (here) {
                if (here.ch !== word[i] || (down ? here.down : here.across)) {
                    return -1;
                }
                shared++;
            } else if (this.at(cx + dy, cy + dx) || this.at(cx - dy, cy - dx)) {
                return -1;
            }
        }
        return shared;
    }
    grown(word, x, y, down) {
        const [a, b, c, d] = this.box;
        return [Math.min(a, x), Math.min(b, y), Math.max(c, x + (down ? 1 : word.length)), Math.max(d, y + (down ? word.length : 1))];
    }
    put(entry, x, y, down) {
        const word = entry.letters;
        this.box = this.words.length ? this.grown(word, x, y, down) : [x, y, x + (down ? 1 : word.length), y + (down ? word.length : 1)];
        const n = this.words.push({ ...entry, x, y, down }) - 1;
        word.forEach((ch, i) => {
            const key = (x + (down ? 0 : i)) + "," + (y + (down ? i : 0));
            const cell = this.cells.get(key) || { ch, across: false, down: false, words: [] };
            cell[down ? "down" : "across"] = true;
            cell.words.push(n);
            this.cells.set(key, cell);
        });
    }
    /* Tries every place it could cross what's there; takes the neatest. */
    add(entry, size, rand) {
        const word = entry.letters;
        let best = null;
        for (const [key, cell] of this.cells) {
            const [cx, cy] = key.split(",").map(Number);
            word.forEach((ch, i) => {
                if (ch !== cell.ch) {
                    return;
                }
                for (const down of [false, true]) {
                    if (down ? cell.down : cell.across) {
                        continue;
                    }
                    const x = cx - (down ? 0 : i), y = cy - (down ? i : 0), shared = this.fits(word, x, y, down);
                    if (shared < 1) {
                        continue;
                    }
                    const [a, b, c, d] = this.grown(word, x, y, down);
                    if (c - a > size.cols || d - b > size.rows) {
                        continue;
                    }
                    /* Small, squarish for the space, well crossed. */
                    const score = Math.max((c - a) / size.cols, (d - b) / size.rows) * 6 + (c - a) * (d - b) * 0.012 - shared * 1.5 + rand() * 1.6;
                    if (!best || score < best.score) {
                        best = { score, x, y, down };
                    }
                }
            });
        }
        if (best) {
            this.put(entry, best.x, best.y, best.down);
        }
        return Boolean(best);
    }
}

/* now: entries that must be in it (the song). more: others, best first.
 * size: { cols, rows, w, h }, the most squares that still read, and the room in
 * pixels. Returns { words, cells, cols, rows }, starting at 0, 0. */
export function layOut(now, more, size, seed, tries = 70) {
    const rand = random(seed);
    let best = null;
    for (let n = 0; n < tries; n++) {
        const grid = new Grid();
        const must = [...now];
        const extra = more.filter((e) => e.letters.length > 1 && e.letters.length <= Math.max(size.cols, size.rows));
        grid.put(must.shift(), 0, 0, n % 3 === 2);
        let waiting = must;
        /* A song that won't cross its artist can meet it through another word. */
        for (let round = 0; round < 3 && waiting.length; round++) {
            waiting = waiting.filter((e) => !grid.add(e, size, rand));
            if (waiting.length && extra.length) {
                const i = Math.floor(rand() * Math.min(extra.length, 6));
                if (grid.add(extra[i], size, rand)) {
                    extra.splice(i, 1);
                }
            }
        }
        const missed = waiting.length;
        for (const e of waiting) {
            /* No letters in common at all: it goes underneath, on its own. */
            grid.put(e, grid.box[0], grid.box[3] + 1, false);
        }
        for (const e of extra) {
            if (grid.words.length < now.length + 5 && rand() < 0.9) {
                grid.add(e, size, rand);
            }
        }
        const [a, b, c, d] = grid.box;
        const cell = Math.min(size.w / (c - a), size.h / (d - b), 56);
        const score = Math.min(grid.words.length - now.length, 5) * 5 + cell * 0.55 - missed * 40 - (cell < size.least ? 30 : 0);
        if (!best || score > best.score) {
            best = { score, grid };
        }
    }
    const { grid } = best, [a, b, c, d] = grid.box;
    return {
        cols: c - a, rows: d - b,
        words: grid.words.map((w) => ({ ...w, x: w.x - a, y: w.y - b })),
        cells: [...grid.cells].map(([key, cell]) => { const [x, y] = key.split(",").map(Number); return { ...cell, x: x - a, y: y - b }; })
            .sort((p, q) => p.y - q.y || p.x - q.x)
    };
}
