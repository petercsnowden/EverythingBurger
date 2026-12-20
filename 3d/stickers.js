/* The laptop stickers: the list of them, where their pictures live, and how they are packed onto the laptop.

   TO ADD OR CHANGE A STICKER PICTURE: put a picture in the "stickers" folder next to this file, named after the sticker's file name below
   (for example stickers/goldfish.png). A .png (best: with a see-through background) or a .webp works. Any shape is fine: wide, tall or square.
   The pictures are packed onto the laptop's palm rests, filling the space tightly, as the stickers are earned. A sticker with no picture yet
   shows a plain white circle with its name (the first six also still have their little drawings). */
export const STICKER_DIR = './stickers/';
export const MAX_STICKERS = 64;                                  // (the most sticker numbers the game will remember)

/* id: the sticker's number (never change an id once people have earned it; add new ones at the end)
   file: the picture's name (without .png), name: what the player sees, how: how it is earned */
export const STICKERS = [
    { id: 0,  file: 'rat',      name: 'Rat',          how: 'A rat from the rat parade sits down next to you' },
    { id: 1,  file: 'cake',     name: 'Cake',         how: 'Wear the cake tie' },
    { id: 2,  file: 'burger',   name: 'Burger',       how: 'Visit the bedroom, the museum and the PvP arena' },
    { id: 3,  file: 'fish',     name: 'Fish',         how: 'Play the fish game: shoot a fish' },
    { id: 4,  file: 'camera',   name: 'Camera',       how: 'Take a photo' },
    { id: 5,  file: 'egg',      name: 'Egg',          how: 'Get hit by the egg hot potato' },
    { id: 6,  file: 'goldfish', name: 'Goldfish',     how: 'Win 5 games of the fish game (against other players)' },
    { id: 7,  file: 'warrior',  name: 'Warrior',      how: 'Win 3 games of PvP' },
    { id: 8,  file: 'groomed',  name: 'Well Groomed', how: 'Wear a tie' },
    { id: 9,  file: 'groupies', name: 'Groupies',     how: 'Be followed by rats' },
    { id: 10, file: 'cans',     name: 'Cans',         how: 'Stack 3 cans in the bedroom' },
    { id: 11, file: 'huff',     name: 'Huff and Puff', how: 'Knock down the Jenga tower' },
    { id: 12, file: 'freedom',  name: 'Freedom',      how: 'Go past the edge of the museum and get sent back in' },
];
export const stickerName = id => STICKERS.find(s => s.id === id)?.name ?? 'Sticker';

/* ---- the pictures (loaded when first needed; tries .png, then .webp) ---- */
const images = new Map();                                        // file -> { img (a small canvas), ok, w, h }
const MAX_SIDE = 384;                                            // pictures are shrunk to this as soon as they load (big pictures would use a lot of memory, and phones/tablets restart the page when that happens)
let chain = Promise.resolve();                                   // one picture is decoded at a time
export function stickerImage(file, onLoad) {
    let e = images.get(file);
    if (e) return e;
    e = { img: null, ok: false, w: 1, h: 1 };
    images.set(file, e);
    const load = src => new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
    chain = chain.then(async () => {
        let im = null;
        for (const ext of ['png', 'webp']) { im = await load(`${STICKER_DIR}${file}.${ext}`); if (im) break; }
        if (!im) return;
        const nw = im.naturalWidth || 1, nh = im.naturalHeight || 1, k = Math.min(1, MAX_SIDE / Math.max(nw, nh));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(nw * k)); c.height = Math.max(1, Math.round(nh * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        im.src = ''; e.img = c; e.ok = true; e.w = c.width; e.h = c.height; onLoad?.();
    }).catch(() => {});
    return e;
}

/* ---- packing ----
   items: [{ a: width / height }]; the rectangle (w, h). Rows are filled left to right and each full row is stretched to the full width (so the
   pictures sit tightly together like a grid whose cells are not all the same size); the biggest row height that still fits in the space wins.
   Returns [{ x, y, w, h }] in the same order as the items. */
export function packRows(items, w, h, gap = 4, maxH = h) {
    if (!items.length) return [];
    const layout = rh => {
        const rows = []; let row = [], sum = 0;
        for (let i = 0; i < items.length; i++) {
            const a = items[i].a, need = sum + a * rh + (row.length ? gap : 0);
            if (row.length && need > w) { rows.push(row); row = []; sum = 0; }
            row.push(i); sum += a * rh + (row.length > 1 ? gap : 0);
        }
        if (row.length) rows.push(row);
        const out = new Array(items.length); let y = 0;
        rows.forEach((r, ri) => {
            const aSum = r.reduce((s, i) => s + items[i].a, 0), gaps = gap * (r.length - 1), last = ri === rows.length - 1;
            let hh = last ? rh : (w - gaps) / aSum;                                  // (full rows stretch to the width; the last row keeps its natural size)
            hh = Math.min(hh, rh * 1.45);
            const rw = aSum * hh + gaps; let x = (w - rw) / 2;
            for (const i of r) { out[i] = { x, y, w: items[i].a * hh, h: hh }; x += items[i].a * hh + gap; }
            y += hh + gap;
        });
        return { out, height: y - gap };
    };
    let lo = 4, hi = Math.min(h, maxH), best = layout(lo);
    for (let n = 0; n < 24; n++) {
        const mid = (lo + hi) / 2, L = layout(mid);
        if (L.height <= h && L.out.every(r => r.x > -0.5 && r.x + r.w <= w + 0.5)) { best = L; lo = mid; } else hi = mid;
    }
    const L = best.out, oy = Math.max(0, (h - best.height) / 2);
    return L.map(r => ({ x: r.x, y: r.y + oy, w: r.w, h: r.h }));
}

/* Splits the stickers between the laptop's two palm rests so both fill evenly (by area), keeping the order of the list. */
export function splitRegions(items, regions) {
    const sums = regions.map(() => 0), groups = regions.map(() => []);
    items.forEach((it, i) => {
        let k = 0; for (let j = 1; j < regions.length; j++) if (sums[j] < sums[k]) k = j;
        groups[k].push(i); sums[k] += it.a;
    });
    return groups;
}
