/* GALLERY: each station has its own wall. The album cover hangs framed under a
 * picture light, with a label beside it. Walk along to change station. */
import { byId, calm, el, INKS, isLook } from "./bits.js";

const FRAMES = ["#1c1b1a", "#8a6a47", "#f4f2ec", "#4a3223", "#b79a63", "#2b2f33"];

/* Something to hang when there's no cover: a plain study in two inks, drawn from
 * the station's own number. */
function study(slot, ink) {
    const other = INKS[(slot + 3) % INKS.length];
    const pale = "#e9e4d8";
    const n = slot % 6;
    const shapes = [
        `<path d="M0 260H400V400H0Z" fill="${ink}"/><circle cx="250" cy="170" r="66" fill="${other}"/>`,
        `<path d="M60 340V200A140 140 0 0 1 340 200V340Z" fill="${ink}"/><path d="M130 341V200A70 70 0 0 1 270 200V341Z" fill="${pale}"/>`,
        [0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${56 + i * 42}" y="${70 + (i * 53) % 90}" width="26" height="${190 + (i * 37) % 80}" fill="${i === 4 ? other : ink}"/>`).join(""),
        `<path d="M50 330 200 70 350 330Z" fill="${ink}"/><path d="M50 330H200V200Z" fill="${other}"/>`,
        [150, 112, 74, 36].map((r, i) => `<circle cx="200" cy="200" r="${r}" fill="${[ink, pale, other, pale][i]}"/>`).join(""),
        `<rect x="60" y="60" width="180" height="280" fill="${ink}"/><rect x="200" y="140" width="140" height="140" fill="${other}"/>`
    ];
    return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${pale}"/>${shapes[n]}</svg>`);
}

export function setUpGallery(radio) {
    const { STATIONS } = radio;
    const walk = byId("gallery-walk");
    const on = () => isLook("gallery");
    let walls = [];
    let settle = 0;
    let own = false;                  /* the wall is moving by itself */

    function rebuild() {
        walls = STATIONS.map((station, i) => {
            const w = { station };
            const ink = station.color || INKS[station.slot % INKS.length];
            w.blank = study(station.slot, ink);
            w.img = el("img");
            w.img.alt = "";
            w.img.addEventListener("error", () => { if (w.img.src !== w.blank) { w.img.src = w.blank; } });
            w.frame = el("button", "gallery-frame", el("span", "gallery-mat", w.img));
            w.frame.style.setProperty("--frame", FRAMES[station.slot % FRAMES.length]);
            w.frame.addEventListener("click", () => radio.choose(i));
            w.title = el("h2");
            w.artist = el("p", "gallery-artist");
            w.album = el("p", "gallery-album");
            w.site = el("p", "gallery-site");
            w.play = el("button", "gallery-play");
            w.play.addEventListener("click", () => radio.choose(i));
            w.node = el("section", "gallery-wall",
                el("div", "gallery-hang", w.frame),
                el("div", "gallery-label", el("p", "gallery-room", station.name), w.title, w.artist, w.album, w.site, w.play));
            return w;
        });
        walk.replaceChildren(...walls.map((w) => w.node));
    }

    function set(node, text) {
        if (node.textContent !== text) {
            node.textContent = text;
        }
    }
    function goTo(smooth) {
        const wall = walls[radio.index()]?.node;
        if (!wall) {
            return;
        }
        const left = wall.offsetLeft - (walk.clientWidth - wall.offsetWidth) / 2;
        if (Math.abs(walk.scrollLeft - left) > 3) {
            own = true;
            walk.scrollTo({ left, behavior: smooth && !calm.matches ? "smooth" : "instant" });
        }
    }
    walk.addEventListener("scroll", () => {
        clearTimeout(settle);
        settle = setTimeout(() => {
            if (own) {
                own = false;
                return;
            }
            if (on()) {
                const mid = walk.scrollLeft + walk.clientWidth / 2;
                const gap = (w) => Math.abs(w.node.offsetLeft + w.node.offsetWidth / 2 - mid);
                radio.tune(walls.indexOf(walls.reduce((a, b) => gap(b) < gap(a) ? b : a)));
            }
        }, 170);
    }, { passive: true });
    walk.addEventListener("pointerdown", () => { own = false; });
    new ResizeObserver(() => { if (on()) { goTo(false); } }).observe(walk);

    let shown = -1;
    function draw() {
        if (!on()) {
            return;
        }
        walls.forEach((w, i) => {
            const now = radio.lines(w.station);
            const here = i === radio.index();
            const lit = here && radio.playing();
            const art = now.art.startsWith("data:") ? w.blank : now.art;
            if (w.art !== art) {
                w.art = art;
                w.img.src = art;
            }
            w.node.toggleAttribute("data-lit", lit);
            w.node.toggleAttribute("data-here", here);
            set(w.title, now.title);
            set(w.artist, now.artist);
            set(w.album, now.album);
            set(w.play, lit ? "Pause" : "Listen");
            w.play.setAttribute("aria-label", `${lit ? "Pause" : "Listen to"} ${w.station.name}`);
            w.frame.setAttribute("aria-label", `${lit ? "Pause" : "Listen to"} ${w.station.name}`);
            const site = radio.siteOf(w.station)?.host || "";
            if (w.host !== site) {
                w.host = site;
                w.site.replaceChildren(...(site ? [radio.siteLink(w.station, site)] : []));
            }
        });
        if (shown !== radio.index()) {
            goTo(shown >= 0);
            shown = radio.index();
        }
    }
    rebuild();
    return {
        draw,
        rebuild() { rebuild(); shown = -1; },
        show() { shown = -1; draw(); }
    };
}
