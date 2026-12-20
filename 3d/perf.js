/* Keeps the game smooth on slower computers by itself.
   It counts frames: if the picture stays choppy it steps down a "tier" (a little lower resolution, shadows refreshed less often,
   real glass swapped for plain glass, the mirror refreshed less often); if things are running comfortably for a good while it steps
   back up, and gives up trying once that has failed. Nothing is removed from the game, it only gets a bit softer.
   Add ?perf=0 (best) to ?perf=3 (lightest) to the page address to pick a tier yourself, and ?debug to see a small readout. */
export const TIERS = [
    { name: 'High', scale: 1,    shadowEvery: 1, plainGlass: false, mirrorEvery: 1 },
    { name: 'Medium', scale: 0.85, shadowEvery: 2, plainGlass: false, mirrorEvery: 2 },
    { name: 'Low', scale: 0.7,  shadowEvery: 4, plainGlass: true,  mirrorEvery: 3 },
    { name: 'Lowest', scale: 0.55, shadowEvery: 8, plainGlass: true,  mirrorEvery: 4 },
];

export function createPerf({ renderer, params, startTier = 0, initialTier = null, onTier, toast }) {
    const forced = params.get('perf');
    const fixed = forced !== null && forced !== 'auto' && Number.isFinite(+forced);
    let tier = fixed ? Math.max(0, Math.min(TIERS.length - 1, +forced)) : Math.max(0, Math.min(TIERS.length - 1, initialTier ?? startTier));          // (startTier is also the best level it will climb back to by itself)
    let frames = 0, winStart = 0, bad = 0, good = 0, settleUntil = 0, retried = false, gaveUp = false, fps = 60;
    const saved = (() => { try { return Number(sessionStorage.getItem('eb_perf_tier')); } catch { return NaN; } })();
    if (!fixed && Number.isFinite(saved) && saved > tier) tier = Math.min(TIERS.length - 1, saved);        // (a slow computer remembers, for this visit)

    let hud = null;
    if (params.has('debug')) {
        hud = document.createElement('pre');
        hud.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99;margin:0;padding:6px 8px;background:rgba(0,0,0,.7);color:#7CFF9B;font:11px/1.35 monospace;pointer-events:none;white-space:pre';
        document.body.append(hud);
    }
    const set = (t, why = '') => {
        t = Math.max(0, Math.min(TIERS.length - 1, t));
        if (t === tier && !why.startsWith('init')) return;
        const worse = t > tier; tier = t;
        try { sessionStorage.setItem('eb_perf_tier', String(tier)); } catch { /* fine */ }
        onTier?.(TIERS[tier], tier, worse);
        settleUntil = performance.now() + (worse ? 8000 : 15000); frames = 0; winStart = 0; bad = good = 0;
        if (why && why !== 'choose' && !why.startsWith('init')) toast?.(worse ? 'Switched to lighter graphics so it runs smoothly' : 'Graphics back to normal', 2600);
    };

    return {
        get tier() { return tier; },
        init() { set(tier, 'init'); },
        set: t => { set(t, 'manual'); gaveUp = true; },
        choose: t => set(t, 'choose'),          // (the visitor picks a level: it can still step down by itself if things run badly)
        tick(now) {                                              // call once per drawn frame
            if (document.hidden) { winStart = 0; return; }
            if (hud && frames % 20 === 0) {
                const i = renderer.info;
                hud.textContent = `fps ${fps.toFixed(0)}  tier ${tier}${fixed ? ' (fixed)' : gaveUp ? ' (locked)' : ''}\ncalls ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(0)}k\ngeometries ${i.memory.geometries}  textures ${i.memory.textures}\nsize ${renderer.domElement.width}x${renderer.domElement.height}`;
            }
            frames++;
            if (!winStart) { winStart = now; frames = 0; return; }
            if (now - winStart < 2000) return;
            fps = frames * 1000 / (now - winStart); frames = 0; winStart = now;
            if (fixed || now < settleUntil) return;
            if (fps < 38) {
                good = 0;
                if (++bad >= 2 && tier < TIERS.length - 1) { if (retried) gaveUp = true; set(tier + 1, 'auto'); }
            } else if (fps > 55 && tier > startTier && !gaveUp) {
                bad = 0;
                if (++good >= 45) {          // (a lighter mode stays for a good while, a minute and a half of smooth running, before it tries the better one)
                retried = true; set(tier - 1, 'auto'); }
            } else { bad = Math.max(0, bad - 1); good = 0; }
        },
    };
}
