/* The PvP arena: the screen furniture and the rules as the page sees them.
   The server (multiplayer-server/room-logic.js) keeps the score; this file shows it and reacts:
   hearts and a clock at the top, a ranking at the side and the winner announced when a round ends. The all-time leaderboard hangs on the wall (leaderboardwall.js). */
export function createPvp({ mp, respawnMe, setDead, toast, onBoard, onKill = null, onRound = null }) {
    const css = document.createElement('style');
    css.textContent = `
    #pvp-top { position: fixed; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 20; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
    #pvp-top .pill { padding: 4px 16px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 999px; font: 700 18px var(--display, Georgia, serif); letter-spacing: .03em; }
    #pvp-hearts { font-size: 30px; line-height: 1; letter-spacing: 4px; filter: drop-shadow(0 2px 0 #000); }
    #pvp-hearts .off { opacity: .28; filter: grayscale(1); }
    #pvp-side { position: fixed; right: max(12px, env(safe-area-inset-right)); top: calc(max(12px, env(safe-area-inset-top)) + 46px); z-index: 20; min-width: 170px; padding: 8px 12px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 16px; font: 15px var(--body, Georgia, serif); pointer-events: none; }
    #pvp-side h4 { margin: 0 0 4px; font: 400 15px var(--display, Georgia, serif); letter-spacing: .04em; }
    #pvp-side .row { display: flex; justify-content: space-between; gap: 14px; } #pvp-side .row.me { font-weight: 700; }
    #pvp-feed { position: fixed; left: 50%; top: 96px; transform: translateX(-50%); z-index: 20; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
    #pvp-feed div { padding: 3px 12px; background: rgba(0,0,0,.72); color: #fff; border-radius: 999px; font: 15px var(--body, Georgia, serif); }
    #pvp-banner { position: fixed; left: 50%; top: 32%; transform: translate(-50%, -50%); z-index: 22; text-align: center; padding: 14px 30px; background: var(--cream, #FFE49F); color: #000; border: 4px solid #000; border-radius: 28px; font: 400 clamp(24px, 5vw, 46px) var(--display, Georgia, serif); pointer-events: none; max-width: 90vw; }
    #pvp-banner small { display: block; margin-top: 6px; font: 18px var(--body, Georgia, serif); }
    #pvp-dead { position: fixed; inset: 0; z-index: 21; display: flex; align-items: center; justify-content: center; background: rgba(160,0,0,.38); color: #fff; font: 400 clamp(26px, 6vw, 56px) var(--display, Georgia, serif); text-shadow: 0 3px 0 #000; text-align: center; pointer-events: none; }
    #intro:not(.hidden) ~ #pvp-top, #intro:not(.hidden) ~ #pvp-side, #intro:not(.hidden) ~ #pvp-feed, #intro:not(.hidden) ~ #pvp-banner, #intro:not(.hidden) ~ #pvp-dead { display: none !important; }
    .hidden { display: none; }`;
    document.head.append(css);
    const mkEl = (tag, id, parent = document.body) => { const e = document.createElement(tag); if (id) e.id = id; parent.append(e); return e; };
    const top = mkEl('div', 'pvp-top');
    const clockEl = mkEl('div', null, top); clockEl.className = 'pill';
    const heartsEl = mkEl('div', 'pvp-hearts', top);
    const side = mkEl('div', 'pvp-side');
    const feed = mkEl('div', 'pvp-feed');
    const banner = mkEl('div', 'pvp-banner'); banner.classList.add('hidden');
    const deadEl = mkEl('div', 'pvp-dead'); deadEl.classList.add('hidden');

    let phase = 'game', round = 1, endAt = performance.now() + 180000, players = new Map(), me = { h: 4, k: 0, dead: 0 };
    let deadUntil = 0, bannerUntil = 0;

    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function say(text, ms = 4000) {
        const d = document.createElement('div'); d.textContent = text; feed.append(d);
        setTimeout(() => d.remove(), ms);
        while (feed.children.length > 4) feed.firstChild.remove();
    }
    function showBanner(html, ms) { banner.innerHTML = html; banner.classList.remove('hidden'); bannerUntil = performance.now() + ms; }

    function renderHearts() {
        heartsEl.innerHTML = [0, 1, 2, 3].map(i => `<span class="${i < me.h ? '' : 'off'}">❤️</span>`).join('');
    }
    function renderSide() {
        const rows = [...players.entries()].map(([id, p]) => ({ id, name: mp.nameOf(id), ...p })).sort((a, b) => b.k - a.k || a.d - b.d).slice(0, 6);
        side.innerHTML = `<h4>Eliminations</h4>${rows.map(r => `<div class="row${r.id === mp.myId ? ' me' : ''}"><span>${esc(r.name)}</span><span>${r.k}</span></div>`).join('')}`;
    }

    mp.setPvpHandler(m => {
        switch (m.op) {
            case 'board': onBoard?.(m.board || []); break;
            case 'state': {
                phase = m.phase; round = m.round; endAt = performance.now() + m.left;
                players = new Map(m.players.map(p => [p.id, p]));
                for (const p of m.players) {
                    if (p.id === mp.myId) {
                        me = p;
                        if (p.dead) { deadUntil = performance.now() + p.dead; setDead(true); }
                        else if (deadUntil) { deadUntil = 0; setDead(false); }
                    } else mp.setHearts(p.id, p.h, !!p.dead);
                }
                renderHearts(); renderSide();
                break;
            }
            case 'start': onRound?.(); showBanner('Go!<small>Knock out as many players as you can</small>', 3000); respawnMe(); break;
            case 'kill': {
                onKill?.(m);
                if (m.fall) say(m.id === mp.myId ? (m.by >= 0 ? `You fell off the map (${m.byName} gets the point)` : 'You fell off the map') : m.by >= 0 ? `${m.name} fell off the map (${m.byName} gets the point)` : `${m.name} fell off the map`);
                else say(m.by === mp.myId ? `You eliminated ${m.name}` : m.id === mp.myId ? `${m.byName} eliminated you` : `${m.byName} eliminated ${m.name}`);
                break;
            }
            case 'respawn': if (m.id === mp.myId) { deadUntil = 0; setDead(false); respawnMe(); } break;
            case 'end': {
                onRound?.(); phase = 'break'; endAt = performance.now() + m.left; if (m.board) onBoard?.(m.board);
                const w = m.winners || [];
                const line = !w.length ? 'No winner this round' : w.length === 1 ? `${esc(w[0])} wins!` : `${w.map(esc).join(' & ')} tie!`;
                showBanner(`${line}<small>${w.length ? `${m.best} elimination${m.best === 1 ? '' : 's'}` : 'Nobody got an elimination'} · next round soon</small>`, Math.min(m.left, 9000));
                break;
            }
        }
    });
    renderHearts();

    return {
        update() {
            const now = performance.now(), left = Math.max(0, endAt - now);
            const mm = Math.floor(left / 60000), ss = Math.floor(left / 1000) % 60;
            clockEl.textContent = phase === 'game' ? `${mm}:${String(ss).padStart(2, '0')}` : `Next round in ${Math.ceil(left / 1000)}`;
            if (bannerUntil && now > bannerUntil) { bannerUntil = 0; banner.classList.add('hidden'); }
            if (deadUntil) { deadEl.classList.remove('hidden'); deadEl.innerHTML = `Eliminated<br><small style="font-size:.5em">back in ${Math.max(1, Math.ceil((deadUntil - now) / 1000))}</small>`; }
            else deadEl.classList.add('hidden');
        },
        get dead() { return !!deadUntil; },
        get playing() { return phase === 'game'; },
    };
}
