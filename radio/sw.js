/* Keeps a copy of the radio's own files on the phone, so it opens on a weak signal
 * or none. Stations and song names always come from the internet and never pass
 * through here. Nothing to change when files are added: it finds them by itself. */

const CACHE = "radio-1";
const HOME = new URL("./", self.location).href;
const PATIENCE = 3500;                /* how long to wait for the internet before using the copy */

/* Reads the page, then every file it names, then every file those name. */
async function copyAll() {
    const cache = await caches.open(CACHE);
    const seen = new Set();
    async function copy(url) {
        if (seen.has(url)) {
            return;
        }
        seen.add(url);
        const res = await fetch(url, { cache: "no-cache" });
        if (!res.ok) {
            return;
        }
        await cache.put(url, res.clone());
        const type = url === HOME ? "html" : url.split(".").pop();
        const names = { html: /(?:href|src)="([\w./-]+\.\w+)"/g, js: /(?:from|import\()\s*"(\.[\w./-]+)"/g, css: /url\(([\w./-]+)\)/g }[type];
        if (names) {
            const text = await res.text();
            const found = [...text.matchAll(names)].map((m) => new URL(m[1], url).href).filter((u) => u.startsWith(HOME));
            await Promise.all(found.map((u) => copy(u).catch(() => {})));
        }
    }
    await copy(HOME);
}

self.addEventListener("install", (e) => {
    self.skipWaiting();
    e.waitUntil(copyAll().catch(() => {}));
});
self.addEventListener("activate", (e) => {
    e.waitUntil((async () => {
        await Promise.all((await caches.keys()).filter((k) => k.startsWith("radio-") && k !== CACHE).map((k) => caches.delete(k)));
        await self.clients.claim();
    })());
});

/* The newest from the internet if it comes in time, otherwise the copy. */
async function newest(request, key) {
    const cache = await caches.open(CACHE);
    const net = fetch(request, { cache: "no-cache" }).then(async (res) => {
        if (res.ok) {
            await cache.put(key, res.clone());
        }
        return res;
    });
    const late = new Promise((done) => setTimeout(done, PATIENCE));
    const first = await Promise.race([net.catch(() => null), late]);
    if (first && first.status < 500) {
        return [first, false];
    }
    const copy = await cache.match(key);
    return copy ? [copy, true] : [await net, false];
}
async function copyFirst(request) {
    const cache = await caches.open(CACHE);
    const copy = await cache.match(request.url);
    if (copy && /\.woff2$/.test(request.url)) {
        return copy;
    }
    const net = fetch(request, { cache: "no-cache" }).then((res) => {
        if (res.ok) {
            cache.put(request.url, res.clone());
        }
        return res;
    });
    net.catch(() => {});
    return copy || net;
}

/* A page that opened from the copy gets all its files from the copy, so old and
 * new versions never mix. */
const offline = new Set();

self.addEventListener("fetch", (e) => {
    const { request } = e;
    const url = new URL(request.url);
    if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
        return;
    }
    if (request.mode === "navigate") {
        e.respondWith(newest(HOME, HOME).then(([res, isCopy]) => {
            if (isCopy) {
                offline.add(e.resultingClientId);
            }
            return res;
        }));
    } else if (/\.(woff2|png)$|\/lib\//.test(url.pathname) || offline.has(e.clientId)) {
        e.respondWith(copyFirst(request));
    } else {
        e.respondWith(newest(request, request.url).then(([res]) => res));
    }
});
