/* A small paper flip clock: "Next round in" in marker lettering and two flip cards with the seconds left.
   Used between rounds in the PvP arena and in hot potato. */
let styled = false;
export function createFlipClock(label = 'Next round in', { inline = false } = {}) {
    if (!styled) {
        styled = true;
        const css = document.createElement('style');
        css.textContent = `
        .flipclock { position: fixed; left: 50%; top: max(10px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 22; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
        .flipclock .fc-label { font: 400 22px/1 var(--display, 'Damsterdam', serif); color: #fff; text-shadow: -2px -2px 0 #1c1814, 2px -2px 0 #1c1814, -2px 2px 0 #1c1814, 2px 2px 0 #1c1814, 0 3px 0 #1c1814; transform: rotate(-2deg); white-space: nowrap; }
        .flipclock .fc-cards { display: flex; gap: 7px; }
        .flipclock .fc-card { --h: 44px; --w: 32px; position: relative; box-sizing: content-box; width: var(--w); height: var(--h); perspective: 260px; background: #fff3cf; border: 3px solid #1c1814; border-radius: 8px; box-shadow: 0 4px 0 #1c1814; font: 700 32px/var(--h) var(--body, 'Averia Serif Libre', serif); color: #1c1814; text-align: center; }
        .flipclock .fc-card .h { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden; background: #fff3cf; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
        .flipclock .fc-card .h span { position: absolute; left: 0; right: 0; height: var(--h); line-height: var(--h); }
        .flipclock .fc-card .top { top: 0; border-radius: 5px 5px 0 0; transform-origin: 50% 100%; } .flipclock .fc-card .top span { top: 0; }
        .flipclock .fc-card .bot { bottom: 0; border-radius: 0 0 5px 5px; transform-origin: 50% 0; } .flipclock .fc-card .bot span { bottom: 0; }
        .flipclock .fc-card .leaf { display: none; z-index: 3; }
        .flipclock .fc-card .leaf.bot { transform: rotateX(90deg); }
        .flipclock .fc-card::after { content: ""; position: absolute; left: -3px; right: -3px; top: 50%; height: 2px; margin-top: -1px; background: #1c1814; opacity: .85; z-index: 6; }
        .flipclock .fc-card.flipping .leaf { display: block; }
        .flipclock .fc-card.flipping .leaf.top { animation: fc-down .22s cubic-bezier(.5, 0, 1, .6) forwards; }
        .flipclock .fc-card.flipping .leaf.bot { animation: fc-up .26s cubic-bezier(.2, .9, .4, 1.15) .22s forwards; }
        @keyframes fc-down { from { transform: rotateX(0); filter: brightness(1); } to { transform: rotateX(-90deg); filter: brightness(.7); } }
        @keyframes fc-up { from { transform: rotateX(90deg); filter: brightness(.7); } to { transform: rotateX(0); filter: brightness(1); } }
        .flipclock.inline { position: static; transform: none; z-index: auto; gap: 0; } .flipclock.inline .fc-label { display: none; }
        .flipclock.hot .fc-card, .flipclock.hot .fc-card .h { background: #ff6031; color: #fff; } .flipclock.hot .fc-cards { animation: fc-pulse .5s infinite alternate; }
        @keyframes fc-pulse { from { transform: scale(1); } to { transform: scale(1.08); } }
        .flipclock.hidden { display: none; }
        @media (max-width: 700px) { .flipclock .fc-label { font-size: 17px; } .flipclock .fc-card { --h: 34px; --w: 25px; font-size: 25px; } }`;
        document.head.append(css);
    }
    const root = document.createElement('div'); root.className = 'flipclock hidden' + (inline ? ' inline' : '');
    const card = () => '<div class="fc-card"><div class="h top"><span>0</span></div><div class="h bot"><span>0</span></div><div class="h top leaf"><span>0</span></div><div class="h bot leaf"><span>0</span></div></div>';
    root.innerHTML = `<div class="fc-label"></div><div class="fc-cards">${card()}${card()}</div>`;
    root.firstChild.textContent = label;
    document.body.append(root);
    const cards = [...root.querySelectorAll('.fc-card')], last = ['', ''];
    return {
        el: root,
        show(on) { root.classList.toggle('hidden', !on); },
        setHot(on) { root.classList.toggle('hot', !!on); },
        set(secs) {
            const t = String(Math.max(0, Math.min(99, Math.ceil(secs)))).padStart(2, '0');
            for (let i = 0; i < 2; i++) if (last[i] !== t[i]) {
                const c = cards[i], [top, bot, leafTop, leafBot] = [...c.querySelectorAll('.h span')], old = last[i] === '' ? t[i] : last[i];
                if (c._done) { c.removeEventListener('animationend', c._done); c._done = null; }
                if (c.classList.contains('flipping')) bot.textContent = c._to;          // (still turning from the last number: finish that one at once)
                last[i] = c._to = t[i];
                top.textContent = t[i]; leafTop.textContent = old; leafBot.textContent = t[i]; bot.textContent = old;
                c.classList.remove('flipping'); void c.offsetWidth;
                if (old === t[i]) { bot.textContent = t[i]; continue; }
                c.classList.add('flipping');
                c._done = e => { if (!e.target.classList.contains('bot')) return; bot.textContent = t[i]; c.classList.remove('flipping'); c.removeEventListener('animationend', c._done); c._done = null; };
                c.addEventListener('animationend', c._done);
            }
        },
        remove() { root.remove(); },
    };
}
