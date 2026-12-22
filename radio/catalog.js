/* The "Add a station" panel: search the Radio Browser directory, listen before
 * adding, and keep a list on this device. */

const IDEAS = ["Jazz", "Soul", "Hip-hop", "Classical", "College", "News", "Memphis"];
const GIVE_UP = 14 * 1000;
const byId = (id) => document.getElementById(id);

function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.append(...children.filter(Boolean));
    return node;
}

/* A short label for the dial, keys, balls and creatures. Tries the frequency,
 * then call letters, then the name's first word, then initials, and takes the
 * first that no other station is using. */
export function shortLabel(name, taken = []) {
    const words = name.replace(/[^\p{L}\p{N}.&' ]+/gu, " ").split(/\s+/).filter((w) => w && !/^(the|a|an|la|le|el|der|die|das|radio|fm|am|live|hd|online|station|\d+k(bps)?|mp3|aac)$/i.test(w));
    const frequency = [...name.matchAll(/\b(\d{2,3})[.,](\d)\b/g)].find((m) => m[1] >= 76 && m[1] <= 108);
    const options = [
        frequency && frequency[1] + "." + frequency[2],
        (/\b[KW][A-Z]{2,3}\b/.exec(name) || [])[0],
        words[0]?.length <= 8 && words[0],
        words[1]?.length <= 8 && words[1],
        words.length > 1 && words.slice(0, 4).map((w) => w[0]).join("").toUpperCase(),
        words.length > 1 && (words[0].slice(0, 4) + " " + words[words.length - 1].slice(0, 4)),
        words[0]?.slice(0, 7)
    ].filter(Boolean);
    return options.find((o) => !taken.includes(o)) || options[0] || name.trim().slice(0, 7) || "Radio";
}

const countries = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
function placeOf(s) {
    let country = s.country;
    try { country = (country && countries?.of(country)) || country; } catch { /* keep the code */ }
    return s.state || country || "Online";
}

/* Leaves out the few kinds of stream this browser can't play. */
const tester = document.createElement("audio");
const canPlay = (s) => {
    if (s.hls) {
        return Boolean(tester.canPlayType("application/vnd.apple.mpegurl"));
    }
    const type = /ogg|vorbis|opus/i.test(s.codec) ? "audio/ogg" : /flac/i.test(s.codec) ? "audio/flac" : "";
    return !type || Boolean(tester.canPlayType(type));
};

export function setUpCatalog(radio) {
    const { STATIONS } = radio;
    const panel = byId("catalog");
    const input = byId("catalog-search");
    const heading = byId("catalog-heading");
    const list = byId("catalog-results");
    const mine = byId("catalog-mine");
    const audio = new Audio();
    audio.preload = "none";

    let hearing = null;                   /* { station, state } being previewed */
    let resume = false;                   /* the radio was on before previewing */
    let timer = 0;
    let asked = 0;
    let shown = null;                     /* the search on screen */

    /* ------------------------------------------------ listening first */

    function hush() {
        clearTimeout(timer);
        if (hearing) {
            hearing = null;
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
            mark();
        }
    }
    function hear(station) {
        if (hearing?.station.id === station.id && hearing.state !== "failed") {
            hush();
            return;
        }
        resume = resume || radio.playing();
        hush();
        if (radio.playing()) {
            radio.pause();
        }
        const mine = hearing = { station, state: "loading" };
        const fail = () => {
            if (hearing === mine) {
                clearTimeout(timer);
                mine.state = "failed";
                audio.pause();
                mark();
            }
        };
        audio.src = station.stream;
        audio.play().catch((err) => { if (err.name !== "AbortError") { fail(); } });
        timer = setTimeout(fail, GIVE_UP);
        mark();
    }
    audio.addEventListener("playing", () => {
        if (hearing) {
            clearTimeout(timer);
            hearing.state = "playing";
            mark();
        }
    });

    /* ------------------------------------------------ rows */

    const ICONS = "<svg class=\"play-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M8 5v14l11-7z\"/></svg><svg class=\"stop-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M7 7h10v10H7z\"/></svg>";
    const isAdded = (id) => STATIONS.some((s) => s.id === id && !s.guest);

    function row(station) {
        const play = el("button", "catalog-hear");
        play.innerHTML = ICONS;
        play.addEventListener("click", () => hear(station));
        const put = el("button", "catalog-put");
        put.addEventListener("click", () => {
            if (isAdded(station.id)) {
                radio.removeStation(station.id, true);
            } else {
                radio.addStation({
                    id: station.id,
                    name: station.name,
                    dial: shortLabel(station.name, STATIONS.map((s) => s.dial)),
                    place: station.place || placeOf(station),
                    country: station.country,
                    stream: station.stream,
                    site: station.site,
                    hls: station.hls
                });
            }
            /* Taking one off "Your stations" leaves it there until the panel is
             * reopened, so a slip of the thumb can be undone. */
            mark();
        });
        const about = el("p", "catalog-about");
        about.dataset.text = [station.place || placeOf(station), ...(station.tags || [])].join(" · ");
        const li = el("li", "", play, el("div", "", el("p", "catalog-name", station.name), about), put);
        li.station = station;
        return li;
    }

    /* Brings every row's buttons up to date. */
    function mark() {
        panel.querySelectorAll("li").forEach((li) => {
            const { station } = li;
            const [play, put] = li.querySelectorAll("button");
            const about = li.querySelector(".catalog-about");
            const state = hearing?.station.id === station.id ? hearing.state : "";
            const added = isAdded(station.id);
            li.dataset.hear = state;
            play.setAttribute("aria-label", (state === "playing" || state === "loading" ? "Stop " : "Listen to ") + station.name);
            about.textContent = state === "failed" ? "This one won't play right now" : about.dataset.text;
            put.textContent = li.parentNode.closest("#catalog-mine") ? (added ? "Remove" : "Add") : (added ? "Added" : "Add");
            put.setAttribute("aria-pressed", String(added));
            put.setAttribute("aria-label", (added ? "Remove " : "Add ") + station.name);
        });
    }

    /* ------------------------------------------------ searching */

    async function search(q) {
        const turn = ++asked;
        shown = q;
        mine.hidden = Boolean(q) || !mine.querySelector("li");
        heading.textContent = q ? "Searching" : "Loading popular stations";
        try {
            const res = await fetch("/api/radio/search?q=" + encodeURIComponent(q));
            const data = await res.json();
            if (!data.ok) {
                throw new Error(data.error);
            }
            if (turn !== asked) {
                return;
            }
            const found = data.stations.filter(canPlay);
            list.replaceChildren(...found.map(row));
            heading.textContent = !q ? "Popular right now" : found.length ? `${found.length}${data.stations.length >= 60 ? "+" : ""} ${found.length === 1 ? "station" : "stations"}` : "No stations found";
            if (!found.length) {
                list.append(el("div", "catalog-empty", "Try fewer words, the call letters, or the city or state it's in."));
            }
            byId("catalog-body").scrollTop = 0;
            mark();
        } catch {
            if (turn !== asked) {
                return;
            }
            const again = el("button", "", "Try again");
            again.addEventListener("click", () => search(q));
            heading.textContent = "The station directory isn't answering";
            list.replaceChildren(el("div", "catalog-empty", again));
        }
    }

    let typing = 0;
    const query = () => input.value.replace(/\s+/g, " ").trim();
    function soon(wait) {
        clearTimeout(typing);
        typing = setTimeout(() => {
            if (query() !== shown && query().length !== 1) {
                search(query());
            }
        }, wait);
    }
    input.addEventListener("input", () => soon(350));
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            soon(0);
            input.blur();
        }
    });
    byId("catalog-ideas").append(...IDEAS.map((idea) => {
        const button = el("button", "", idea);
        button.addEventListener("click", () => { input.value = idea; soon(0); });
        return button;
    }));

    /* ------------------------------------------------ opening and closing */

    byId("catalog-open").addEventListener("click", () => {
        mine.querySelector("ul").replaceChildren(...STATIONS.filter((s) => !s.guest).map(row), ...radio.BUILT_IN.filter((s) => !STATIONS.includes(s)).map(row));
        input.value = "";
        resume = false;
        panel.showModal();
        if (matchMedia("(pointer: fine)").matches) {
            input.focus();
        }
        mark();
        search("");
    });
    byId("catalog-close").addEventListener("click", () => panel.close());
    panel.addEventListener("click", (e) => { if (e.target === panel) { panel.close(); } });
    panel.addEventListener("close", () => {
        /* Listening to one you added? Carry on with it. Otherwise go back to
         * whatever was playing before. */
        const last = hearing?.state !== "failed" && hearing?.station;
        hush();
        if (last && isAdded(last.id)) {
            radio.choose(last.id);
        } else if (resume && !radio.playing()) {
            radio.play();
        }
    });

    return { hush };
}
