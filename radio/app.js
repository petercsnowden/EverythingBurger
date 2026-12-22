/* The home screen app: how to get it, and taking your stations along. */
import { isApp, isApple, leaveForApp, makeLink, readLink, bring } from "./carry.js";

const byId = (id) => document.getElementById(id);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function setUpApp({ store, say, playing }) {
    const panel = byId("app");
    let install = null;                   /* Android and desktop Chrome can install at a tap */

    if ("serviceWorker" in navigator && isSecureContext && !/^(www\.)?everythingburger\.studio$/.test(location.hostname)) {
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
    }
    if (isApp) {
        navigator.storage?.persist?.().catch(() => {});
    }

    function fill() {
        const phone = matchMedia("(pointer: coarse)").matches;
        const kind = isApp ? "have" : install ? "install" : isApple ? "apple" : phone ? "android" : "desk";
        panel.dataset.kind = kind;
        byId("app-title").textContent = isApp ? "This is the app" : "Get the app";
        const left = leaveForApp();
        /* Chrome and others on iPhone keep their own cookies, which may not be copied. */
        const safari = !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo/.test(navigator.userAgent);
        byId("app-along").textContent = !safari
            ? "To bring your stations, tap Copy link below first, then Paste link in the app. Or add it from Safari, where they come along by themselves."
            : left
            ? `Your stations come along by themselves. ${plural(left, "older song")} won't fit, so use the link below for those.`
            : "Your stations and songs come along by themselves.";
        byId("app-paste-box").hidden = true;
        byId("app-said").textContent = "";
    }
    function show() {
        byId("looks").hidePopover?.();
        byId("toast").hidden = true;
        fill();
        panel.showModal();
    }
    byId("app-open").addEventListener("click", show);
    byId("app-close").addEventListener("click", () => panel.close());
    panel.addEventListener("click", (e) => { if (e.target === panel) { panel.close(); } });

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        install = e;
        if (panel.open) {
            fill();
        }
    });
    window.addEventListener("appinstalled", () => { install = null; panel.close(); });
    byId("app-install").addEventListener("click", async () => {
        const asking = install;
        install = null;
        await asking?.prompt();
        fill();
    });

    /* ------------------------------------------------ the link with your stations */

    byId("app-copy").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(makeLink());
            byId("app-said").textContent = "Copied. Open the link on the other phone, or paste it into the app there.";
        } catch {
            byId("app-said").textContent = "This browser wouldn't copy it.";
        }
    });
    byId("app-paste").addEventListener("click", async () => {
        let text = "";
        try { text = await navigator.clipboard.readText(); } catch { /* ask for it below */ }
        const d = readLink(text);
        if (d) {
            offer(d);
            return;
        }
        byId("app-paste-box").hidden = false;
        byId("app-link").focus();
        byId("app-said").textContent = text ? "What you copied isn't a radio link. Paste one here:" : "Paste the link here:";
    });
    byId("app-link").addEventListener("input", (e) => {
        const d = readLink(e.target.value);
        if (d) {
            e.target.value = "";
            offer(d);
        } else if (e.target.value) {
            byId("app-said").textContent = "That isn't a radio link.";
        }
    });

    const ask = byId("bring");
    function offer(d) {
        const what = [d.added.length && plural(d.added.length, "station"), d.songs.length && plural(d.songs.length, "song")].filter(Boolean).join(" and ");
        panel.close();
        if (!what) {
            say("That link has no added stations or songs in it.");
            return;
        }
        byId("bring-title").textContent = `Add ${what}?`;
        byId("bring-list").textContent = d.added.map((s) => s.name).slice(0, 8).join(", ") + (d.added.length > 8 ? ` and ${d.added.length - 8} more` : "");
        byId("bring-yes").onclick = () => { bring(d); location.reload(); };
        ask.showModal();
    }
    byId("bring-no").addEventListener("click", () => ask.close());
    function readAddress() {
        if (/^#bring=/.test(location.hash)) {
            const d = readLink(location.hash);
            history.replaceState(null, "", location.pathname + location.search);
            if (d) {
                offer(d);
            } else {
                say("That link is incomplete. Copy it again from the other phone.");
            }
        }
    }
    readAddress();
    window.addEventListener("hashchange", readAddress);

    /* ------------------------------------------------ one mention, once you've listened a while */

    leaveForApp();
    let heard = 0;
    const waiting = !isApp && matchMedia("(pointer: coarse)").matches && !store.get("eb_radio_app_said") && setInterval(() => {
        heard += playing() && !document.hidden && !document.querySelector("dialog[open]") && document.documentElement.dataset.look !== "car" ? 1 : 0;
        if (heard >= 25) {
            clearInterval(waiting);
            store.set("eb_radio_app_said", "1");
            const how = document.createElement("button");
            how.textContent = "Show me how";
            how.addEventListener("click", show);
            say("You can keep this radio on your home screen, like an app.", how);
        }
    }, 1000);
}
