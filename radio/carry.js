/* Moves a listener's stations and songs from one place to another: into the home
 * screen app when it's first opened, or to another phone with a link. */

const read = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) ?? or; } catch { return or; } };
const write = (key, value) => { try { localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); } catch { /* fine */ } };
const get = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

export const isApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

function encode(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    let s = "";
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decode(text) {
    try {
        const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
        return check(JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))));
    } catch {
        return null;
    }
}

/* What comes in may have been written by anyone: keep only what a real list has. */
function check(d) {
    const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
    const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
    const web = (v) => (/^https?:\/\//.test(v) ? str(v, 500) : "");
    if (!d || typeof d !== "object") {
        return null;
    }
    const out = {
        added: list(d.a, 200).filter(Array.isArray).map(([id, name, dial, place, stream, site, hls, slot]) => ({
            id: str(id, 60), name: str(name, 120), dial: str(dial, 14), place: str(place, 60), stream: str(stream, 500), site: web(site),
            hls: Boolean(hls), slot: Number.isInteger(slot) && slot >= 0 && slot < 1000 ? slot : undefined
        })).filter((s) => /^rb:[0-9a-f-]{36}$/i.test(s.id) && s.name && s.dial && /^https:\/\//.test(s.stream)),
        removed: list(d.r, 50).filter((id) => /^[\w-]{1,40}$/.test(id)),
        songs: list(d.s, 1000).filter(Array.isArray).map(([title, artist, album, station, at]) => ({
            title: str(title, 300), artist: str(artist, 300), album: str(album, 300), station: str(station, 120), art: "", apple: "", at: Number(at) || 0
        })).filter((s) => s.title && s.artist),
        on: str(d.o, 60), look: /^[a-z]{1,12}$/.test(d.l) ? d.l : "", service: /^[a-z]{1,12}$/.test(d.v) ? d.v : ""
    };
    return out.added.length || out.songs.length || out.removed.length || out.look ? out : null;
}

const pack = (songs) => ({
    a: read("eb_radio_added", []).map((s) => [s.id, s.name, s.dial, s.place, s.stream, s.site || "", s.hls ? 1 : 0, s.slot]),
    r: read("eb_radio_removed", []),
    s: read("eb_radio_songs", []).slice(0, songs).map((s) => [s.title, s.artist, s.album || "", s.station || "", s.at || 0]),
    o: get("eb_radio_station") || "", l: get("eb_radio_look") || "", v: get("eb_radio_service") || ""
});
export const makeLink = () => "https://shop.everythingburger.studio/radio/#bring=" + encode(pack(1000));

export function readLink(text) {
    const m = /#bring=([\w-]+)/.exec(text || "");
    return m ? decode(m[1]) : null;
}

/* Adds to what's here; takes nothing away. */
export function bring(d) {
    const added = read("eb_radio_added", []);
    const songs = read("eb_radio_songs", []);
    const fresh = isFresh();
    const known = new Set(added.map((s) => s.id));
    const had = new Set(songs.map((s) => (s.artist + "|" + s.title).toLowerCase()));
    write("eb_radio_added", [...added, ...d.added.filter((s) => !known.has(s.id)).map((s) => (fresh ? s : { ...s, slot: undefined }))]);
    write("eb_radio_songs", [...songs, ...d.songs.filter((s) => !had.has((s.artist + "|" + s.title).toLowerCase()))].slice(0, 1000));
    if (fresh) {
        write("eb_radio_removed", d.removed);
        for (const [key, value] of [["eb_radio_station", d.on], ["eb_radio_look", d.look], ["eb_radio_service", d.service]]) {
            if (value) {
                write(key, value);
            }
        }
    }
}
const isFresh = () => !["added", "removed", "songs", "station"].some((k) => get("eb_radio_" + k) !== null);

/* ------------------------------------------------ into the home screen app
 *
 * An iPhone gives the app its own empty storage, but copies the site's cookies
 * into it when it's added. So in Safari the list is also kept in cookies, only
 * for this page, and the app unpacks them the first time it opens. */

const PART = 3600;
const PARTS = 3;
const cookies = () => Object.fromEntries(document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));

/* Returns how many saved songs didn't fit. */
export function leaveForApp() {
    if (isApp || !isApple) {
        return 0;
    }
    const total = read("eb_radio_songs", []).length;
    let songs = total;
    let text = encode(pack(songs));
    while (text.length > PART * PARTS && songs > 0) {
        songs = Math.floor(songs * 0.8);
        text = encode(pack(songs));
    }
    if (text.length > PART * PARTS) {
        return total;
    }
    for (let i = 0; i < PARTS; i++) {
        const part = text.slice(i * PART, (i + 1) * PART);
        document.cookie = `eb_radio_move${i}=${part}; path=/radio/; SameSite=Strict; max-age=${part ? 604800 : 0}${location.protocol === "https:" ? "; Secure" : ""}`;
    }
    return total - songs;
}
if (isApp) {
    const c = cookies();
    const text = [...Array(PARTS)].map((_, i) => c["eb_radio_move" + i] || "").join("");
    if (text) {
        const d = isFresh() && decode(text);
        if (d) {
            bring(d);
            if (d.look && !new URLSearchParams(location.search).get("look")) {
                document.documentElement.dataset.look = d.look;
            }
        }
        for (let i = 0; i < PARTS; i++) {
            document.cookie = `eb_radio_move${i}=; path=/radio/; max-age=0`;
        }
    }
}
