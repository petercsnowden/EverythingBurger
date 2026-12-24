/* Saving songs and opening them in a streaming service. Songs are kept on this
 * device. Services open at a search for the song. Apple Music's app ignores
 * searches and opens at its front page, so phones and tablets go to the song's
 * own page: the exact one if it's known, otherwise the first one a web search of
 * Apple Music finds (DuckDuckGo's "!ducky" goes straight there). */

const enc = encodeURIComponent;
const handheld = matchMedia("(pointer: coarse)").matches || /iPhone|iPad|Android/.test(navigator.userAgent);
/* Search engines read signs like - and " as orders. */
const words = (q) => q.replace(/[^\p{L}\p{N}\p{M}'’]+/gu, " ").trim();
const apple = (q) => (handheld
    ? "https://duckduckgo.com/?q=" + enc("!ducky site:music.apple.com/us " + words(q))
    : "https://music.apple.com/us/search?term=" + enc(q));
const SERVICES = {
    spotify: ["Spotify", (q) => "https://open.spotify.com/search/" + enc(q)],
    apple: ["Apple Music", (q, song) => song.apple || apple(q)],
    ytmusic: ["YouTube Music", (q) => "https://music.youtube.com/search?q=" + enc(q)],
    youtube: ["YouTube", (q) => "https://www.youtube.com/results?search_query=" + enc(q)],
    tidal: ["TIDAL", (q) => "https://tidal.com/search?q=" + enc(q)],
    amazon: ["Amazon Music", (q) => "https://music.amazon.com/search/" + enc(q)],
    deezer: ["Deezer", (q) => "https://www.deezer.com/search/" + enc(q)],
    soundcloud: ["SoundCloud", (q) => "https://soundcloud.com/search?q=" + enc(q)],
    bandcamp: ["Bandcamp", (q) => "https://bandcamp.com/search?q=" + enc(q)]
};
const MOST = 1000;
const HEART = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 20.3 4.6 13a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 6.9 0l.5.5.5-.5a4.9 4.9 0 0 1 6.9 0 4.9 4.9 0 0 1 0 7z\"/></svg>";
const byId = (id) => document.getElementById(id);
const keyOf = (s) => (s.artist + "|" + s.title).toLowerCase();

function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.append(...children.filter(Boolean));
    return node;
}

/* "Good & Plenty - Remix (Remastered 2011)" finds more as "Good & Plenty - Remix". */
export function searchWords({ artist, title }) {
    const tidy = title.replace(/\s*[([][^)\]]*\b(remaster(ed)?|version|soundtrack|from the|mono|stereo|explicit|clean)\b[^)\]]*[)\]]/gi, "").replace(/\s+-\s+(from the|\d{4} remaster|remaster).*$/i, "").trim();
    return (tidy || title) + " " + artist;
}

export function setUpSongs(radio) {
    const panel = byId("songs");
    const picker = byId("songs-service");
    const heart = byId("song-save");
    const toast = byId("toast");
    let saved = [];
    try {
        saved = JSON.parse(radio.store.get("eb_radio_songs") || "[]").filter((s) => s && typeof s.title === "string" && typeof s.artist === "string");
    } catch { /* fine */ }
    let service = SERVICES[radio.store.get("eb_radio_service")] ? radio.store.get("eb_radio_service") : "spotify";

    const isSaved = (song) => saved.some((s) => keyOf(s) === keyOf(song));
    const keep = () => radio.store.set("eb_radio_songs", JSON.stringify(saved));
    const linkTo = (song) => SERVICES[service][1](searchWords(song), song);

    function current() {
        const d = radio.data();
        return d.kind === "song" && d.title && d.artist
            ? { title: d.title, artist: d.artist, album: d.album || "", art: /^https:/.test(d.art) ? d.art : "", apple: d.apple || "", station: radio.station().name }
            : null;
    }
    function toggle(song) {
        if (isSaved(song)) {
            saved = saved.filter((s) => keyOf(s) !== keyOf(song));
        } else {
            saved.unshift({ ...song, at: Date.now() });
            saved.length = Math.min(saved.length, MOST);
        }
        keep();
        draw();
        return isSaved(song);
    }

    /* ------------------------------------------------ the note after saving */

    let hiding = 0;
    function say(text, ...actions) {
        clearTimeout(hiding);
        if (!text) {
            return;
        }
        toast.replaceChildren(el("span", "", text), ...actions);
        toast.hidden = false;
        hiding = setTimeout(() => { toast.hidden = true; }, actions.length ? 7000 : 4000);
    }
    function goLink(song, text) {
        const a = el("a", "songs-go", text);
        a.href = linkTo(song);
        a.target = "_blank";
        a.rel = "noopener";
        a.setAttribute("aria-label", `Open ${song.title} in ${SERVICES[service][0]}`);
        return a;
    }
    heart.addEventListener("click", () => {
        const song = current();
        if (!song) {
            say(radio.data().kind === "show" ? "This is a show, not a song, so there's nothing to save." : "This station isn't saying what song is on.");
            return;
        }
        if (!toggle(song)) {
            say(`Removed “${song.title}”`);
            return;
        }
        const open = goLink(song, "Open in " + SERVICES[service][0]);
        open.className = "";
        const all = el("button", "", "All songs");
        all.addEventListener("click", show);
        say(`Saved “${song.title}”`, open, all);
    });

    /* ------------------------------------------------ the panel */

    picker.append(...Object.entries(SERVICES).map(([id, [name]]) => new Option(name, id)));
    picker.value = service;
    picker.addEventListener("change", () => {
        service = picker.value;
        radio.store.set("eb_radio_service", service);
        drawn = "";
        draw();
    });

    function row(song, about) {
        const button = el("button", "songs-heart");
        const on = isSaved(song);
        button.innerHTML = HEART;
        button.setAttribute("aria-pressed", String(on));
        button.setAttribute("aria-label", (on ? "Remove " : "Save ") + song.title);
        button.addEventListener("click", () => {
            toggle(song);
            /* The list was redrawn: stay on the same heart if it's still there. */
            [...panel.querySelectorAll(".songs-heart")].find((b) => b.dataset.key === keyOf(song))?.focus({ preventScroll: true });
        });
        button.dataset.key = keyOf(song);
        return el("li", "", button, el("div", "",
            el("p", "catalog-name", song.title),
            el("p", "catalog-about", [song.artist, about].filter(Boolean).join(" · "))), goLink(song, "Open"));
    }

    let drawn = "";
    function draw() {
        const song = current();
        const on = Boolean(song) && isSaved(song);
        heart.setAttribute("aria-pressed", String(on));
        heart.toggleAttribute("data-none", !song);
        heart.setAttribute("aria-label", song ? (on ? "Remove " : "Save ") + song.title : "Save this song");
        heart.querySelector("span").textContent = on ? "Saved" : "Save";
        if (!panel.open) {
            return;
        }
        const recent = (radio.data().recent || []).filter((r) => r.title && r.artist && (!song || keyOf(r) !== keyOf(song)))
            .map((r) => ({ ...r, station: radio.station().name }));
        const state = JSON.stringify([song, recent, saved, service]);
        if (state === drawn) {
            return;
        }
        drawn = state;
        byId("songs-now").replaceChildren(song ? row(song, song.album) : el("li", "none", radio.station().name + " isn't naming a song right now."));
        byId("songs-recent-box").hidden = !recent.length;
        byId("songs-recent").replaceChildren(...recent.map((r) => row({ title: r.title, artist: r.artist, album: r.album || "", art: "", apple: "", station: r.station }, r.time)));
        byId("songs-heading").textContent = saved.length ? `Saved (${saved.length})` : "Saved";
        byId("songs-saved").replaceChildren(...(saved.length
            ? saved.map((s) => row(s, [s.station, s.at && new Date(s.at).toLocaleDateString([], { month: "short", day: "numeric" })].filter(Boolean).join(", ")))
            : [el("li", "none", "Tap a heart to keep a song here.")]));
        const note = byId("songs-note");
        note.replaceChildren();
        if (saved.length) {
            const copy = el("button", "", "Copy list");
            copy.addEventListener("click", async () => {
                try {
                    await navigator.clipboard.writeText(saved.map((s) => `${s.artist} - ${s.title}`).join("\n"));
                    copy.textContent = "Copied";
                } catch {
                    copy.textContent = "Couldn't copy";
                }
            });
            note.append(copy);
        }
        note.append("Saved songs stay on this device.");
    }
    function show() {
        toast.hidden = true;
        drawn = "";
        if (!panel.open) {
            panel.showModal();
        }
        draw();
    }
    byId("songs-open").addEventListener("click", show);
    byId("songs-close").addEventListener("click", () => panel.close());
    panel.addEventListener("click", (e) => { if (e.target === panel) { panel.close(); } });

    return { draw, say, hush() { toast.hidden = true; } };
}
