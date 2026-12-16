/* A haunting (operator, key Y): for 45 seconds every light in the place flickers, a faint wind rises and somebody walks about a long way off.
   Nothing scary happens, it is only a little silly. The flicker is computed from the shared clock, so everybody's lights go out at about the same moment.
   The lights are dimmed just before each picture is drawn and put back straight after, so nothing else that sets a light is disturbed. */
export function createHaunt({ THREE, scene, sfx = null }) {
    let until = 0, fade = 0, lights = [], saved = [], rescan = 0, stepAt = 0;
    const vig = document.createElement('div');
    vig.style.cssText = 'position:fixed;inset:0;z-index:18;pointer-events:none;opacity:0;transition:opacity 1.6s;background:radial-gradient(ellipse at center, rgba(10,12,30,0) 35%, rgba(6,8,24,.88) 100%)';
    const dim = document.createElement('div');                                     // (a plain dark layer that flickers with the lights: much of the place is not lit by lights at all)
    dim.style.cssText = 'position:fixed;inset:0;z-index:17;pointer-events:none;opacity:0;background:#05061a';
    document.body.append(vig, dim);
    const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
    const noise = t => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; };
    function flicker(now) {                                                          // 0..1, from the shared clock
        const t = now / 1000, slow = 0.42 + 0.4 * noise(t * 0.7);
        const burst = Math.floor(t / 5);                                             // a burst of fast on/off every five seconds or so
        const into = t - burst * 5 - hash(burst) * 3;
        if (into > 0 && into < 0.7) return hash(Math.floor(t * 22)) > 0.5 ? 0.95 : 0.04;
        return slow;
    }
    return {
        start(ms) {
            if (ms <= 0) { until = 0; return; }
            until = performance.now() + ms; vig.style.opacity = '1'; sfx?.loop('haunt_wind', true, 1); sfx?.play('haunt_chime');
        },
        get on() { return until > performance.now() || fade > 0.01; },
        before() {
            const now = performance.now(), live = until > now;
            fade += ((live ? 1 : 0) - fade) * 0.08;
            if (!live && fade < 0.01) { fade = 0; dim.style.opacity = '0'; return; }
            if (now > rescan) { rescan = now + 2000; lights = []; scene.traverse(o => { if (o.isLight) lights.push(o); }); }
            const fl = flicker(Date.now()); dim.style.opacity = String(fade * (1 - fl) * 0.78);
            const f = 1 - fade * (1 - fl);
            saved = lights.map(l => l.intensity); for (const l of lights) l.intensity *= f;
        },
        after() { if (saved.length) { lights.forEach((l, i) => { l.intensity = saved[i]; }); saved = []; } },
        update() {
            const now = performance.now();
            if (until && now > until) { until = 0; vig.style.opacity = '0'; sfx?.loop('haunt_wind', false); }
            if (until && now > stepAt) { stepAt = now + 2500 + Math.random() * 4500; sfx?.play(Math.random() < 0.7 ? 'haunt_steps' : 'door_creak', { volume: 0.5 + Math.random() * 0.4 }); }
        },
    };
}
