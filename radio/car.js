/* CAR MODE: the radio as a highway sign. Everything is big enough to read and hit
 * at a glance, and the screen stays awake. */
import { byId, isLook } from "./bits.js";

export function setUpCar(radio) {
    const { STATIONS } = radio;
    const on = () => isLook("car");
    const box = byId("car-now");
    const title = byId("car-title");
    const heart = byId("song-save");
    const save = byId("car-save");
    let lock = null;
    let last = "";

    /* The biggest type that fits. */
    function fit() {
        if (!on() || !box.clientHeight) {
            return;
        }
        let low = 26;
        let high = Math.min(190, box.clientHeight * 0.62);
        const fits = (size) => {
            box.style.setProperty("--size", size + "px");
            return box.scrollHeight <= box.clientHeight + 1 && title.scrollWidth <= title.clientWidth + 1;
        };
        box.removeAttribute("data-tight");
        while (high - low > 1) {
            const mid = (low + high) / 2;
            if (fits(mid)) {
                low = mid;
            } else {
                high = mid;
            }
        }
        box.toggleAttribute("data-tight", !fits(low));
    }
    new ResizeObserver(fit).observe(box);
    document.fonts?.ready.then(fit);
    document.fonts?.addEventListener?.("loadingdone", fit);

    async function stayAwake() {
        if (on() && !document.hidden) {
            try {
                if (!lock || lock.released) {
                    lock = await navigator.wakeLock?.request("screen");
                }
            } catch { /* low battery, or an older phone */ }
        } else if (!on()) {
            lock?.release?.().catch(() => {});
            lock = null;
        }
    }
    document.addEventListener("visibilitychange", stayAwake);

    /* A swipe across the sign changes the station too. */
    let from = null;
    box.addEventListener("pointerdown", (e) => { from = e; box.setPointerCapture(e.pointerId); });
    box.addEventListener("pointerup", (e) => {
        const dx = from ? e.clientX - from.clientX : 0;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - from.clientY) * 1.5) {
            radio.tune(radio.index() + (dx < 0 ? 1 : -1));
        }
        from = null;
    });
    box.addEventListener("pointercancel", () => { from = null; });

    const matchHeart = () => {
        save.setAttribute("aria-pressed", heart.getAttribute("aria-pressed"));
        save.setAttribute("aria-label", heart.getAttribute("aria-label"));
        save.hidden = heart.hasAttribute("data-none");
    };
    save.addEventListener("click", () => { heart.click(); matchHeart(); });

    function draw() {
        if (!on()) {
            return;
        }
        const n = STATIONS.length;
        const i = radio.index();
        const alone = n < 2;
        for (const [id, by, word] of [["car-prev", -1, "Previous"], ["car-next", 1, "Next"]]) {
            const s = STATIONS[(i + by + n) % n];
            const button = byId(id);
            button.disabled = alone;
            button.querySelector("span").textContent = alone ? "" : s.dial;
            button.style.setProperty("--long", Math.max(1, s.dial.length / 5));
            button.setAttribute("aria-label", `${word} station, ${s.name}`);
        }
        matchHeart();
        const status = radio.status();
        byId("car-station").textContent = radio.playing() && status !== "Live" ? status : STATIONS[i].name;
        const now = radio.lines(STATIONS[i]);
        const text = now.title + "|" + now.artist;
        if (text !== last) {
            last = text;
            fit();
        }
    }
    return { draw, rebuild: draw, show() { last = ""; draw(); stayAwake(); } };
}
