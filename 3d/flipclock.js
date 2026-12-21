/* A small paper flip clock: "Next round in" in marker lettering and two flip cards with the seconds left.
   Used between rounds in the PvP arena and in hot potato. */
let styled = false;
export function createFlipClock(label = 'Next round in') {
    if (!styled) {
        styled = true;
        const css = document.createElement('style');
        css.textContent = `
        .flipclock { position: fixed; left: 50%; top: max(10px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 22; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
        .flipclock .fc-label { font: 400 22px/1 var(--display, 'Damsterdam', serif); color: #fff; text-shadow: -2px -2px 0 #1c1814, 2px -2px 0 #1c1814, -2px 2px 0 #1c1814, 2px 2px 0 #1c1814, 0 3px 0 #1c1814; transform: rotate(-2deg); white-space: nowrap; }
        .flipclock .fc-cards { display: flex; gap: 6px; }
        .flipclock .fc-card { position: relative; width: 38px; height: 50px; overflow: hidden; background: #fff3cf; border: 3px solid #1c1814; border-radius: 8px; box-shadow: 0 4px 0 #1c1814; font: 700 32px/44px var(--body, 'Averia Serif Libre', serif); color: #1c1814; text-align: center; }
        .flipclock .fc-card::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 2px; margin-top: -1px; background: #1c1814; opacity: .55; }
        .flipclock .fc-card.flip span { display: block; animation: fc-flip .32s ease-out; }
        @keyframes fc-flip { from { transform: translateY(-60%) scaleY(.2); opacity: 0; } to { transform: none; opacity: 1; } }
        .flipclock.hidden { display: none; }
        @media (max-width: 700px) { .flipclock .fc-label { font-size: 17px; } .flipclock .fc-card { width: 30px; height: 40px; font-size: 25px; line-height: 34px; } }`;
        document.head.append(css);
    }
    const root = document.createElement('div'); root.className = 'flipclock hidden';
    root.innerHTML = `<div class="fc-label"></div><div class="fc-cards"><div class="fc-card"><span>0</span></div><div class="fc-card"><span>0</span></div></div>`;
    root.firstChild.textContent = label;
    document.body.append(root);
    const cards = [...root.querySelectorAll('.fc-card')], last = ['', ''];
    return {
        el: root,
        show(on) { root.classList.toggle('hidden', !on); },
        set(secs) {
            const t = String(Math.max(0, Math.min(99, Math.ceil(secs)))).padStart(2, '0');
            for (let i = 0; i < 2; i++) if (last[i] !== t[i]) {
                last[i] = t[i]; const c = cards[i]; c.firstChild.textContent = t[i];
                c.classList.remove('flip'); void c.offsetWidth; c.classList.add('flip');
            }
        },
        remove() { root.remove(); },
    };
}
