import { isApp, leaveForApp } from "./carry.js";      /* first: it may fill in the saved list */
import { STATIONS } from "./stations.js";
import { setUpMoreLooks } from "./more-looks.js";
import { setUpCatalog } from "./catalog.js";
import { setUpSongs } from "./songs.js";
import { setUpMusic } from "./music.js";
import { setUpCar } from "./car.js";
import { setUpApp } from "./app.js";

const NOW_EVERY = 12 * 1000;          /* the station that's playing */
const OTHERS_EVERY = 60 * 1000;       /* the rest, only while the Board is on screen */
const KEEP_STALE = 3 * 60 * 1000;     /* how long to trust the last answer if the lookup fails */

const root = document.documentElement;
const audio = document.getElementById("audio");
const $$ = (selector) => [...document.querySelectorAll(selector)];
const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); leaveForApp(); } catch { /* fine */ } }
};

/* Stations the listener added come after the built-in ones, and built-in ones they
 * removed stay out until they put them back. */
const BUILT_IN = STATIONS.map((s, slot) => Object.assign(s, { slot }));
try {
    const gone = JSON.parse(store.get("eb_radio_removed") || "[]");
    BUILT_IN.forEach((s) => { if (gone.includes(s.id)) { STATIONS.splice(STATIONS.indexOf(s), 1); } });
} catch { /* fine */ }
try {
    for (const s of JSON.parse(store.get("eb_radio_added") || "[]")) {
        if (s?.id && s.name && s.dial && /^https:/.test(s.stream) && !STATIONS.some((t) => t.id === s.id)) {
            STATIONS.push({ ...s, slot: Number.isInteger(s.slot) ? s.slot : freeSlot(), added: true, nowPlaying: { type: "icy" } });
        }
    }
} catch { /* fine */ }
if (!STATIONS.length) {
    STATIONS.push(BUILT_IN[0]);
}

/* Each station keeps one number for life. It decides its color and character, so
 * those don't change when another station is removed. */
function freeSlot() {
    const taken = new Set([...BUILT_IN, ...STATIONS].map((s) => s.slot));
    let n = 0;
    while (taken.has(n)) {
        n++;
    }
    return n;
}

const asked = new URLSearchParams(location.search).get("station") || store.get("eb_radio_station");
let index = Math.max(0, STATIONS.findIndex((s) => s.id === asked));
let wanted = false;                   /* the listener wants sound */
let state = "off";                    /* off | connecting | live | retrying */
const info = new Map();               /* station id -> { data, at, asked } */

const current = () => STATIONS[index];

/* ---------------------------------------------------------------- what to say */

/* The three lines every look, the lock screen and the car all show. */
function lines(station) {
    const data = info.get(station.id)?.data;
    if (!data || data.kind === "none" || !data.title) {
        return { title: station.name, artist: station.place, album: "", art: tile(station) };
    }
    const isSong = data.kind === "song";
    return {
        title: data.title,
        artist: data.artist || "",
        album: isSong ? data.album || "" : "",
        art: data.art || tile(station),
        isSong
    };
}

/* The station's website, if it's known: { href, host } */
function siteOf(station) {
    try {
        const { protocol, href, hostname } = new URL(station.site || info.get(station.id)?.data?.site);
        return /^https?:$/.test(protocol) ? { href, host: hostname.replace(/^www\./, "") } : null;
    } catch {
        return null;
    }
}
function siteLink(station, text) {
    const link = document.createElement("a");
    link.dataset.site = "";
    link.textContent = text;
    pointToSite(link, station);
    return link;
}
function pointToSite(link, station) {
    const site = siteOf(station);
    if (!site) {
        link.removeAttribute("href");
        link.removeAttribute("aria-label");
    } else if (link.href !== site.href || !link.target) {
        link.href = site.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.setAttribute("aria-label", station.name + " website");
    }
}

/* A plain square with the station's label, for when there is no cover. */
const tiles = new Map();
function tile(station) {
    if (station.art) {
        return new URL(station.art, location.href).href;
    }
    if (!tiles.has(station.id)) {
        const c = document.createElement("canvas");
        c.width = c.height = 512;
        const g = c.getContext("2d");
        g.fillStyle = "#1f3fe0";
        g.fillRect(0, 0, 512, 512);
        g.fillStyle = "#fff";
        g.textBaseline = "alphabetic";
        let size = 220;
        do {
            size -= 6;
            g.font = `600 ${size}px "Helvetica Neue", Arial, sans-serif`;
        } while (g.measureText(station.dial).width > 424);
        g.fillText(station.dial, 42, 458);
        tiles.set(station.id, c.toDataURL("image/png"));
    }
    return tiles.get(station.id);
}

/* ---------------------------------------------------------------- the car and the lock screen */

let sent = "";
function tellCar() {
    if (!("mediaSession" in navigator)) {
        return;
    }
    const station = current();
    const now = lines(station);
    const show = info.get(station.id)?.data?.show;
    const card = {
        title: now.title,
        artist: now.artist || station.name,
        /* No album (talk, or the DJ left it out): that line carries the show or station. */
        album: now.album || (now.isSong && show ? show : station.name)
    };
    const key = JSON.stringify([card, now.art]);
    if (key !== sent) {
        sent = key;
        const type = /\.png|^data:image\/png/.test(now.art) ? "image/png" : "image/jpeg";
        /* A new object every time: phones ignore edits to the old one. */
        navigator.mediaSession.metadata = new MediaMetadata({
            ...card,
            artwork: [{ src: now.art, sizes: now.art.startsWith("data:") ? "512x512" : "600x600", type }]
        });
    }
    navigator.mediaSession.playbackState = wanted ? "playing" : "paused";
}

function setUpCarButtons() {
    if (!("mediaSession" in navigator)) {
        return;
    }
    const on = (action, run) => { try { navigator.mediaSession.setActionHandler(action, run); } catch { /* not on this phone */ } };
    on("play", play);
    on("pause", pause);
    on("stop", pause);
    on("nexttrack", () => step(1));
    on("previoustrack", () => step(-1));
    /* Without these, iPhones show "skip 10 seconds" in place of next/previous. */
    on("seekforward", null);
    on("seekbackward", null);
    on("seekto", null);
}

/* ---------------------------------------------------------------- sound */

let retryTimer = 0;
let retries = 0;
let connecting = 0;
let lastTime = 0;
let lastMoved = 0;

function connect() {
    clearTimeout(retryTimer);
    const mine = ++connecting;
    lastMoved = Date.now();
    lastTime = 0;
    /* Always start from a fresh connection, so "play" means live, not where you paused. */
    audio.src = current().stream;
    audio.play().catch((err) => {
        if (mine !== connecting || err.name === "AbortError") {
            return;
        }
        if (err.name === "NotAllowedError") {
            pause();
        } else {
            retry();
        }
    });
}

const reported = new Set();
function play() {
    catalog.hush();
    const { id, added, guest } = current();
    if ((added || guest) && !reported.has(id)) {
        reported.add(id);
        fetch("/api/radio/played?station=" + encodeURIComponent(id)).catch(() => {});
    }
    wanted = true;
    retries = 0;
    setState("connecting");
    connect();
    ask(current(), true);
}

function pause() {
    wanted = false;
    clearTimeout(retryTimer);
    connecting++;
    audio.pause();
    setState("off");
}

/* Tunnels and dead spots: keep trying, a little slower each time. */
function retry() {
    if (!wanted) {
        return;
    }
    clearTimeout(retryTimer);
    setState("retrying");
    retryTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** retries++));
}

function tune(to) {
    const next = (to + STATIONS.length) % STATIONS.length;
    if (next === index) {
        return;
    }
    index = next;
    store.set("eb_radio_station", current().id);
    const left = STATIONS.findIndex((s) => s.guest && s !== current());
    if (left >= 0) {
        STATIONS.splice(left, 1);         /* a guest is always last, so nothing else moves */
    }
    if (left >= 0) {
        redraw();
    }
    if (wanted) {
        play();
    } else {
        ask(current(), true);
    }
    draw();
    moveDial(true);
}
const step = (by) => tune(index + by);

/* Tapping a station plays it; tapping the one that's playing stops it. */
function choose(i) {
    if (i === index) {
        toggle();
    } else {
        wanted = true;
        tune(i);
    }
}

/* ---------------------------------------------------------------- guests
 *
 * A station found on a globe can be listened to without adding it. It sits at the
 * end of the list while it's on, isn't saved, and goes when another is chosen. */

function visit(station, sound) {
    const at = STATIONS.findIndex((s) => s.id === station.id);
    if (at === index) {
        if (sound && !wanted) {
            play();
        }
        return;
    }
    wanted = wanted || Boolean(sound);
    if (at >= 0) {
        tune(at);
        return;
    }
    const last = STATIONS.findIndex((s) => s.guest);
    if (last >= 0) {
        STATIONS.splice(last, 1);
    }
    STATIONS.push({ ...station, slot: freeSlot(), guest: true, nowPlaying: { type: "icy" } });
    index = STATIONS.length - 1;
    redraw();                             /* first: the lists need a place for it */
    if (wanted) {
        play();
    } else {
        ask(current(), true);
    }
}

function keep() {
    const station = current();
    if (station.guest) {
        addStation(station);
        songs.say(`Added ${station.name} to your stations`);
    }
}

/* ---------------------------------------------------------------- the listener's own stations */

function saveStations() {
    store.set("eb_radio_added", JSON.stringify(STATIONS.filter((s) => s.added)
        .map(({ id, name, dial, place, country, stream, site, hls, slot }) => ({ id, name, dial, place, country, stream, site, hls, slot }))));
    store.set("eb_radio_removed", JSON.stringify(BUILT_IN.filter((s) => !STATIONS.includes(s)).map((s) => s.id)));
}

function redraw() {
    buildBoard();
    buildDial();
    more.rebuild();
    moving.forEach((l) => l.rebuild());
    draw();
    moveDial(false);
}

function addStation(station, at = STATIONS.length) {
    const here = STATIONS.find((s) => s.id === station.id);
    if (here) {
        if (here.guest) {
            here.guest = false;
            here.added = true;
            saveStations();
            store.set("eb_radio_station", current().id);
            redraw();
        }
        return;
    }
    if (current().guest) {
        at = Math.min(at, STATIONS.length - 1);
    }
    const playing = current();
    const own = BUILT_IN.find((s) => s.id === station.id);
    if (own) {
        at = Math.min(at, BUILT_IN.indexOf(own));
    }
    STATIONS.splice(at, 0, own || { ...station, slot: station.slot ?? freeSlot(), added: true, nowPlaying: { type: "icy" } });
    index = STATIONS.indexOf(playing);
    saveStations();
    redraw();
}

/* Takes a station off the list, with a chance to change your mind. */
function removeStation(id, quietly) {
    const at = STATIONS.findIndex((s) => s.id === id);
    if (at < 0) {
        return;
    }
    const station = STATIONS[at];
    if (!station.guest && STATIONS.filter((s) => !s.guest).length === 1) {
        songs.say(quietly ? "" : "That's your only station. Add another before removing it.");
        return;
    }
    const wasOn = at === index;
    const wasPlaying = wasOn && wanted;
    if (wasPlaying) {
        pause();
    }
    STATIONS.splice(at, 1);
    if (at < index || index === STATIONS.length) {
        index--;
    }
    saveStations();
    store.set("eb_radio_station", current().id);
    redraw();
    ask(current(), true);
    if (!quietly && !station.guest) {
        const undo = el("button", "", "Undo");
        undo.addEventListener("click", () => {
            addStation(station, at);
            if (wasOn) {
                wanted = wasPlaying;
                tune(STATIONS.indexOf(station));
            }
            songs.hush();
        });
        songs.say(`Removed ${station.name}`, undo);
    }
}

function removeButton(station) {
    const x = el("button", "chan-x");
    x.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z\"/></svg>";
    x.setAttribute("aria-label", "Remove " + station.name);
    x.title = "Remove";
    x.addEventListener("click", () => removeStation(station.id));
    return x;
}

/* One button per station. */
function stationButtons(parent, fill) {
    parent.querySelectorAll("[data-station]").forEach((b) => b.remove());
    return STATIONS.map((station, i) => {
        const button = el("button");
        button.dataset.station = station.id;
        button.setAttribute("aria-label", station.name);
        fill(button, station, i);
        button.addEventListener("click", () => choose(i));
        parent.append(button);
        return button;
    });
}

function setState(next) {
    state = next;
    draw();
}

audio.addEventListener("playing", () => { retries = 0; setState("live"); });
audio.addEventListener("error", retry);
audio.addEventListener("ended", retry);
audio.addEventListener("pause", () => {
    /* Paused by the phone (a call, the car switching off), not by us. */
    if (wanted && !audio.ended && !audio.error && audio.paused && state === "live") {
        pause();
    }
});
window.addEventListener("online", () => { if (wanted && state !== "live") { retries = 0; connect(); } });

/* ---------------------------------------------------------------- asking what's on */

async function ask(station, now = false) {
    const known = info.get(station.id) || { data: null, at: 0, asked: 0 };
    if (Date.now() - known.asked < (now ? 4000 : NOW_EVERY - 1000)) {
        return;
    }
    known.asked = Date.now();
    info.set(station.id, known);
    try {
        const res = await fetch("/api/radio/now?station=" + encodeURIComponent(station.id), { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.ok) {
            throw new Error("no answer");
        }
        known.data = data;
        known.at = Date.now();
    } catch {
        if (Date.now() - known.at > KEEP_STALE) {
            known.data = null;
        }
    }
    draw();
}

let othersAt = 0;
function tick() {
    ask(current());
    if (/board|gallery/.test(root.dataset.look) && !document.hidden && Date.now() - othersAt > OTHERS_EVERY) {
        othersAt = Date.now();
        STATIONS.forEach((s) => { if (s !== current()) { ask(s); } });
    }
    if (wanted && state !== "retrying") {
        if (audio.currentTime !== lastTime) {
            lastTime = audio.currentTime;
            lastMoved = Date.now();
        } else if (Date.now() - lastMoved > 12000) {
            retry();
        }
    }
}
setInterval(tick, 3000);
/* With the phone locked, timers slow down but sound keeps reporting progress,
 * so the title on the car screen keeps changing with the songs. */
audio.addEventListener("timeupdate", () => ask(current()));
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); moveDial(false); } });

/* ---------------------------------------------------------------- drawing */

const STATUS = { off: "Off", connecting: "Tuning in", live: "Live", retrying: "Reconnecting" };
const setText = (el, text) => { if (el && el.textContent !== text) { el.textContent = text; } };

let announced = "";
function draw() {
    const station = current();
    const now = lines(station);
    const text = {
        station: station.name,
        status: STATUS[state],
        title: now.title,
        artist: now.artist,
        album: now.album,
        site: siteOf(station)?.host || "",
        action: wanted ? "Pause" : "Listen"
    };
    root.toggleAttribute("data-playing", wanted);
    $$("[data-bind]").forEach((el) => {
        const key = el.dataset.bind;
        if (key === "art") {
            showArt(el, station, now.art);
        } else {
            setText(el, text[key]);
            if (key === "title") {
                el.toggleAttribute("data-long", now.title.length > 34);
            }
        }
    });
    $$("main [data-site][data-bind]").forEach((link) => pointToSite(link, station));
    STATIONS.forEach(drawRow);
    songs.draw();
    more.draw();
    music.listen();
    moving.forEach((l) => l.draw());
    $$(".stop").forEach((el, i) => el.setAttribute("aria-pressed", String(i === index)));
    document.title = wanted ? [now.title, now.artist].filter(Boolean).join(" · ") : "Radio";
    const spoken = now.title + ", " + now.artist;
    if (wanted && spoken !== announced) {
        announced = spoken;
        setText(document.getElementById("announce"), spoken);
    }
    tellCar();
}

function showArt(img, station, src) {
    if (img.dataset.src !== src) {
        img.dataset.src = src;
        img.onerror = () => { img.onerror = null; img.src = tile(station); };
        img.src = src;
    }
}

function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.append(...children);
    return node;
}

const rows = [];
function buildBoard() {
    const icon = document.querySelector(".dash-play svg");
    const list = document.getElementById("board");
    list.replaceChildren();
    rows.length = 0;
    STATIONS.forEach((station, i) => {
        const row = {
            title: el("span", "row-title"), artist: el("span", "row-artist"),
            art: el("img"), facts: el("div", "row-facts"), recent: el("ul", "recent")
        };
        row.art.alt = "";
        row.button = el("button", "row-main",
            el("span", "row-dial", station.dial, el("small", "", station.place)),
            el("span", "row-text", row.title, row.artist),
            el("span", "row-key", icon.cloneNode(true)));
        row.button.style.setProperty("--fit", Math.min(1, 4.4 / station.dial.length));
        row.button.addEventListener("click", () => {
            choose(i);
        });
        row.li = el("li", "row", row.button, removeButton(station), el("div", "row-more", row.art, row.facts, row.recent));
        list.append(row.li);
        rows.push(row);
    });
}

function drawRow(station, i) {
    const row = rows[i];
    const now = lines(station);
    const data = info.get(station.id)?.data || {};
    const on = i === index;
    row.li.toggleAttribute("data-on", on);
    setText(row.title, now.title);
    setText(row.artist, now.artist);
    row.button.setAttribute("aria-label", `${on && wanted ? "Pause" : "Play"} ${station.name}. ${now.title}, ${now.artist}`);
    if (!on) {
        return;
    }
    showArt(row.art, station, now.art);
    const facts = JSON.stringify([now.album, data.show, data.host, data.scheduled, state, station.id, siteOf(station)?.href]);
    if (row.factsKey !== facts) {
        row.factsKey = facts;
        const line = (...parts) => el("p", "", ...parts);
        row.facts.replaceChildren(...[
            now.album && line(el("strong", "", now.album)),
            now.isSong && data.show && line(data.show + (data.host ? " with " + data.host : "")),
            data.scheduled && line("From the weekly schedule"),
            line(STATUS[state]),
            siteOf(station) && line(siteLink(station, siteOf(station).host))
        ].filter(Boolean));
    }
    const recent = JSON.stringify(data.recent || []);
    if (row.recentKey !== recent) {
        row.recentKey = recent;
        row.recent.replaceChildren(...(data.recent || []).slice(0, 5).map((r) =>
            el("li", "", el("time", "", r.time), el("div", "", r.title, el("span", "", " " + r.artist)))));
    }
}

/* ---------------------------------------------------------------- the tuning strip */

const strip = document.getElementById("tuner");
let settle = 0;
let movingItself = false;

function buildDial() {
    strip.replaceChildren();
    STATIONS.forEach((station, i) => {
        const stop = el("button", "stop", el("b", "", station.dial), el("span", "", station.place));
        stop.setAttribute("aria-label", station.name);
        stop.addEventListener("click", () => tune(i));
        strip.append(stop);
    });
}

function listenToDial() {
    strip.addEventListener("scroll", () => {
        clearTimeout(settle);
        settle = setTimeout(() => {
            if (movingItself) {
                movingItself = false;
                return;
            }
            if (root.dataset.look === "dial") {
                tune(Math.max(0, Math.min(STATIONS.length - 1, Math.round(strip.scrollLeft / 180))));
            }
        }, 160);
    }, { passive: true });
    /* A finger on the strip always wins over the strip moving by itself. */
    strip.addEventListener("pointerdown", () => { movingItself = false; });
}

function moveDial(smooth) {
    const left = index * 180;
    if (root.dataset.look !== "dial" || Math.abs(strip.scrollLeft - left) < 2) {
        return;
    }
    movingItself = true;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({ left, behavior: smooth && !calm ? "smooth" : "instant" });
}

/* ---------------------------------------------------------------- start */

const toggle = () => (wanted ? pause() : play());
const ACTS = { toggle, next: () => step(1), prev: () => step(-1) };
$$("[data-act]").forEach((b) => b.addEventListener("click", ACTS[b.dataset.act]));

function setLook(look) {
    if (look !== "car") {
        store.set("eb_radio_look", look);     /* car mode is only for now */
    }
    root.dataset.look = look;
    $$(".looks [data-look]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.look === look)));
    document.querySelector("meta[name=theme-color]").content = getComputedStyle(root).getPropertyValue("--bg").trim();
    window.scrollTo(0, 0);
    moveDial(false);
    more.show();
    music.listen();
    moving.forEach((l) => l.show());
    document.getElementById("looks").hidePopover?.();
    tick();
}
$$(".looks [data-look]").forEach((b) => b.addEventListener("click", () => setLook(b.dataset.look)));
document.getElementById("car-open").addEventListener("click", () => setLook("car"));
document.getElementById("car-exit").addEventListener("click", () => {
    const before = store.get("eb_radio_look");
    setLook(/^\w+$/.test(before) && isOn(before) ? before : "dial");
});
if (isApp) {
    document.getElementById("app-open").textContent = "About the app";
}

document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest("dialog, input")) {
        return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        step(e.key === "ArrowRight" ? 1 : -1);
    } else if (e.key === " " && !e.target.closest("button")) {
        e.preventDefault();
        toggle();
    }
});

/* iPhone: play even with the side switch on silent, and keep going when locked. */
try { if (navigator.audioSession) { navigator.audioSession.type = "playback"; } } catch { /* fine */ }

const parts = {
    STATIONS, lines, choose, siteLink, audio, stationButtons,
    slot: (i) => STATIONS[i].slot, tune, toggle: () => toggle(), siteOf,
    index: () => index,
    playing: () => wanted,
    status: () => STATUS[state],
    data: (station) => info.get(station.id)?.data || {},
    visit, keep
};
const more = setUpMoreLooks(parts);
const music = setUpMusic(parts, ["clay", "groove", "watch", "paper", "glow", "tuft", "doodle"]);
/* Looks that move are only loaded when they have a button in the Looks menu. */
const isOn = (look) => Boolean(document.querySelector(`.looks [data-look="${look}"]`));
const MOVING = {
    clay: () => import("./clay.js").then((m) => m.setUpClay),
    groove: () => import("./groove.js").then((m) => m.setUpGroove),
    watch: () => import("./watch.js").then((m) => m.setUpWatch),
    gallery: () => import("./gallery.js").then((m) => m.setUpGallery),
    paper: () => import("./paper.js").then((m) => m.setUpPaper),
    glow: () => import("./globe.js").then((m) => m.setUpGlow),
    tuft: () => import("./globe.js").then((m) => m.setUpTuft),
    crossword: () => import("./crossword.js").then((m) => m.setUpCrossword),
    doodle: () => import("./doodle.js").then((m) => m.setUpDoodle)
};
const moving = [setUpCar, ...await Promise.all(Object.keys(MOVING).filter(isOn).map((look) => MOVING[look]()))].map((setUp) => setUp(parts, music));
/* A phone may remember, or a link may ask for, a look that's been turned off. */
if (root.dataset.look !== "car" && !isOn(root.dataset.look)) {
    root.dataset.look = "dial";
}
const songs = setUpSongs({
    store,
    station: current,
    data: () => info.get(current().id)?.data || {}
});
const catalog = setUpCatalog({
    STATIONS, BUILT_IN, addStation, removeStation, pause, play,
    playing: () => wanted,
    choose(id) {
        const at = STATIONS.findIndex((s) => s.id === id);
        if (at === index) {
            play();
        } else {
            wanted = true;
            tune(at);
        }
    }
});
setUpApp({ store, say: songs.say, playing: () => wanted });
buildBoard();
buildDial();
listenToDial();
setUpCarButtons();
draw();
setLook(root.dataset.look);
