import { STATIONS } from "../../radio/stations.js";
import { HttpError } from "./http-error.js";

/* What is on each radio station right now. Browsers may not read this from the
 * stations directly, so the page asks here. Only stations in
 * radio/stations.js are ever contacted. */

const FRESH_MS = 10 * 1000;
const EPISODE_MS = 30 * 60 * 1000;
const TIMEOUT_MS = 6000;
/* A track older than this has ended, and the DJ is talking or it's a talk show. */
const TRACK_MAX_AGE_MS = 15 * 60 * 1000;
const FEED_BYTES = 200 * 1024;
const USER_AGENT = "EverythingBurgerRadio/1.0 (+https://shop.everythingburger.studio/radio/)";

const cache = new Map();

/* Shares one upstream request between everyone asking within `ttl`. */
function cached(key, ttl, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) {
        return hit.value;
    }
    const entry = { at: Date.now(), value: load() };
    entry.value.catch(() => {
        if (cache.get(key) === entry) {
            cache.delete(key);
        }
    });
    cache.set(key, entry);
    if (cache.size > 300) {
        cache.delete(cache.keys().next().value);
    }
    return entry.value;
}

async function get(url, headers = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, {
            headers: { "user-agent": USER_AGENT, ...headers },
            signal: abort.signal
        });
        if (!res.ok) {
            throw new Error(url + " answered " + res.status);
        }
        return { res, done: () => { clearTimeout(timer); abort.abort(); } };
    } catch (err) {
        clearTimeout(timer);
        throw err;
    }
}

/* Reads at most `limit` bytes, then hangs up. */
async function readSome(res, limit) {
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    while (size < limit) {
        const { done, value } = await reader.read();
        if (done) {
            break;
        }
        chunks.push(value);
        size += value.length;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
        all.set(chunk, at);
        at += chunk.length;
    }
    return all;
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", middot: "·", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

function decode(text) {
    return String(text || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
        if (code[0] !== "#") {
            return NAMED[code.toLowerCase()] ?? whole;
        }
        const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    });
}

function clean(html) {
    return decode(String(html || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function pick(html, pattern) {
    const found = pattern.exec(html);
    return found ? clean(found[1]) : "";
}

function image(html) {
    const url = decode((/<img[^>]*\ssrc="(https:\/\/[^"]+)"/.exec(html) || [])[1] || "");
    /* Apple serves the same cover at any size: ask for one a car screen can use. */
    return url.replace(/\/\d+x\d+bb\./, "/600x600bb.");
}

/* ---------------------------------------------------------------- WYXR */

export function parseWyxr(html, now = Date.now()) {
    const live = (/<article[\s\S]*?<\/article>/.exec(html) || [""])[0];
    const header = (/<header[\s\S]*?<\/header>/.exec(live) || [""])[0];
    const track = live.replace(header, "").replace(/<footer[\s\S]*$/, "");

    const out = {
        show: pick(header, /<h2[^>]*>([\s\S]*?)<\/h2>/),
        host: pick(header, /<p[^>]*>([\s\S]*?)<\/p>/).replace(/^with\s+/i, ""),
        showArt: image(header).replace(/-150x150(\.\w+)$/, "$1"),
        recent: []
    };
    if (/^wyxr$/i.test(out.show)) {
        out.show = "";
    }

    const age = /Started\s+(\d+|an?)\s+(second|minute|hour|day)/i.exec(live);
    const unit = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5 };
    const ageMs = age ? (parseInt(age[1], 10) || 1) * unit[age[2].toLowerCase()] : 0;
    const title = pick(track, /<h3[^>]*>([\s\S]*?)<\/h3>/);
    if (title && ageMs <= TRACK_MAX_AGE_MS) {
        const lines = [...track.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1]);
        /* The second line is: Album <span>·</span> Record label */
        out.track = {
            title,
            artist: clean(lines[0]),
            album: clean(String(lines[1] || "").split(/<span[\s\S]*?<\/span>/)[0]),
            art: image(track),
            startedAt: age ? now - ageMs : null
        };
    }

    for (const [row] of [...html.matchAll(/<article[\s\S]*?<\/article>/g)].slice(1, 9)) {
        const lines = [...row.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => clean(m[1]));
        out.recent.push({
            title: pick(row, /<h3[^>]*>([\s\S]*?)<\/h3>/),
            artist: lines[0] || "",
            album: lines[1] || "",
            time: pick(row, /<time[^>]*>([\s\S]*?)<\/time>/)
        });
    }
    return out;
}

async function fromWyxr() {
    const { res, done } = await get("https://wyxr.org/wp-json/wyxr/v1/last-20-tracks");
    let data;
    try {
        data = parseWyxr(String((await res.json()).html || ""));
    } finally {
        done();
    }
    const { track, show, host, showArt, recent } = data;
    if (track) {
        return { kind: "song", ...track, show, host, recent };
    }
    if (show) {
        return { kind: "show", title: show, artist: host ? "with " + host : "", art: showArt, show, host, recent };
    }
    return { kind: "none", recent };
}

/* ---------------------------------------------------------------- titles inside the stream */

export function parseStreamTitle(raw) {
    const text = decode((/StreamTitle='([\s\S]*?)';/.exec(raw) || [])[1] || "").trim();
    if (!text || /^[\s-]*$/.test(text)) {
        return null;
    }
    const cut = text.indexOf(" - ");
    return cut > 0
        ? { artist: text.slice(0, cut).trim(), title: text.slice(cut + 3).trim() }
        : { artist: "", title: text };
}

async function fromStream(station) {
    const { res, done } = await get(station.stream, { "icy-metadata": "1" });
    try {
        const every = Number(res.headers.get("icy-metaint"));
        if (!(every > 0 && every <= 256 * 1024)) {
            return { kind: "none" };
        }
        /* `every` bytes of sound, one length byte, then up to 4080 of text. */
        const bytes = await readSome(res, every + 1 + 4080);
        const block = bytes.subarray(every + 1, every + 1 + (bytes[every] || 0) * 16);
        let raw;
        try {
            raw = new TextDecoder("utf-8", { fatal: true }).decode(block);
        } catch {
            raw = new TextDecoder("windows-1252").decode(block);
        }
        const found = parseStreamTitle(raw);
        if (!found) {
            return { kind: "none" };
        }
        const song = found.artist ? await lookUpSong(found.artist, found.title) : {};
        return { kind: found.artist ? "song" : "show", ...found, ...song };
    } finally {
        done();
    }
}

/* Streams only send "Artist - Title"; Apple's catalogue adds album and cover. */
const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^\p{L}\p{N}]+/gu, "");

function lookUpSong(artist, title) {
    return cached("song:" + plain(artist) + "|" + plain(title), 24 * 60 * 60 * 1000, async () => {
        const query = new URLSearchParams({ term: artist + " " + title, entity: "song", limit: "5" });
        const { res, done } = await get("https://itunes.apple.com/search?" + query);
        try {
            const { results = [] } = await res.json();
            const hit = results.find((r) => plain(r.artistName || "") === plain(artist) && plain(r.trackName || "") === plain(title));
            return hit
                ? { album: hit.collectionName || "", art: String(hit.artworkUrl100 || "").replace("100x100bb", "600x600bb") }
                : {};
        } finally {
            done();
        }
    }).catch(() => ({}));
}

/* ---------------------------------------------------------------- weekly timetable */

export function showAt(rules, date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: rules.timeZone, weekday: "short", hour: "numeric", hourCycle: "h23"
    }).formatToParts(date).map((p) => [p.type, p.value]));
    const hour = Number(parts.hour);
    const row = rules.week.find(([days, from, to]) => days.split(" ").includes(parts.weekday) && hour >= from && hour < to);
    return row ? row[3] : "";
}

export function newestEpisode(xml, { only, skip = [] } = {}) {
    for (const [item] of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
        const title = pick(item, /<title>([\s\S]*?)<\/title>/);
        if (title && !skip.some((s) => title.includes(s)) && (!only || title.includes(only))) {
            return only ? title.replace(only, "").trim() : title;
        }
    }
    return "";
}

async function fromSchedule(station) {
    const show = showAt(station.nowPlaying);
    if (!show) {
        return { kind: "none" };
    }
    const rule = station.nowPlaying.episodes?.[show];
    let subject = "";
    if (rule) {
        try {
            /* The newest episodes come first, so the start of the feed is enough. */
            const xml = await cached("feed:" + rule.feed, EPISODE_MS, async () => {
                const { res, done } = await get(rule.feed);
                try {
                    return new TextDecoder().decode(await readSome(res, FEED_BYTES));
                } finally {
                    done();
                }
            });
            subject = newestEpisode(xml, rule);
        } catch {
            /* The show's name alone is still right. */
        }
    }
    return { kind: "show", title: show, artist: subject ? "Latest: " + subject : "", show, scheduled: true };
}

/* ---------------------------------------------------------------- the endpoint */

const SOURCES = { wyxr: fromWyxr, icy: fromStream, schedule: fromSchedule, none: async () => ({ kind: "none" }) };

export async function radioNow(stationId) {
    const station = STATIONS.find((s) => s.id === stationId);
    if (!station) {
        throw new HttpError(404, "Unknown station.");
    }
    try {
        const now = await cached("now:" + station.id, FRESH_MS, () => SOURCES[station.nowPlaying?.type || "icy"](station));
        return { status: 200, body: { station: station.id, ok: true, ...now } };
    } catch (err) {
        console.warn("radio", station.id, err?.message || String(err));
        return { status: 200, body: { station: station.id, ok: false, kind: "none" } };
    }
}
