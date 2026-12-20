import { sfx } from './sounds.js';
/* The PvP arena: the screen furniture and the rules as the page sees them.
   The server (multiplayer-server/room-logic.js) keeps the score; this file shows it and reacts:
   hearts and a clock at the top, a ranking at the side and the winner announced when a round ends. The all-time leaderboard hangs on the wall (leaderboardwall.js). */
export function createPvp({ mp, respawnMe, setDead, toast, onBoard, onKill = null, onRound = null, items = null, onPowers = null, onEaten = null }) {
    const css = document.createElement('style');
    css.textContent = `
    #pvp-top { position: fixed; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 20; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
    #pvp-top .pill { padding: 4px 16px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 999px; font: 700 18px var(--display, Georgia, serif); letter-spacing: .03em; }
    #pvp-hearts { font-size: 30px; line-height: 1; letter-spacing: 4px; filter: drop-shadow(0 2px 0 #000); }
    #pvp-hearts .off { opacity: .28; filter: grayscale(1); }
    #pvp-hearts .half { position: relative; display: inline-block; }
    #pvp-hearts .half i { font-style: normal; position: absolute; left: 0; top: 0; clip-path: inset(0 50% 0 0); }
    #pvp-status { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
    #pvp-status span { padding: 2px 10px; background: var(--cream, #FFE49F); color: #000; border: 2.5px solid #000; border-radius: 999px; font: 700 14px var(--display, Georgia, serif); }
    #pvp-status span.bomb { background: #ff5a1f; color: #fff; animation: pvp-pulse .5s infinite alternate; }
    @keyframes pvp-pulse { from { transform: scale(1); } to { transform: scale(1.12); } }
    #pvp-bomb-glow { position: fixed; inset: 0; z-index: 19; pointer-events: none; box-shadow: inset 0 0 90px 30px rgba(255, 120, 30, .55); animation: pvp-glow .35s infinite alternate; }
    @keyframes pvp-glow { from { opacity: .35; } to { opacity: 1; } }
    #pvp-hint { position: fixed; left: 50%; bottom: 24%; transform: translateX(-50%); z-index: 20; padding: 6px 16px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 999px; font: 700 15px var(--display, Georgia, serif); pointer-events: none; white-space: nowrap; }
    #pvp-side { position: fixed; right: max(12px, env(safe-area-inset-right)); top: calc(max(12px, env(safe-area-inset-top)) + 46px); z-index: 20; min-width: 170px; padding: 8px 12px; background: var(--cream, #FFE49F); color: #000; border: 3px solid #000; border-radius: 16px; font: 15px var(--body, Georgia, serif); pointer-events: none; }
    #pvp-side h4 { margin: 0 0 4px; font: 400 15px var(--display, Georgia, serif); letter-spacing: .04em; }
    #pvp-side .row { display: flex; justify-content: space-between; gap: 14px; } #pvp-side .row.me { font-weight: 700; }
    #pvp-feed { position: fixed; left: 50%; top: 96px; transform: translateX(-50%); z-index: 20; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
    #pvp-feed div { padding: 3px 12px; background: rgba(0,0,0,.72); color: #fff; border-radius: 999px; font: 15px var(--body, Georgia, serif); }
    #pvp-banner { position: fixed; left: 50%; top: 32%; transform: translate(-50%, -50%); z-index: 22; text-align: center; padding: 14px 30px; background: var(--cream, #FFE49F); color: #000; border: 4px solid #000; border-radius: 28px; font: 400 clamp(24px, 5vw, 46px) var(--display, Georgia, serif); pointer-events: none; max-width: 90vw; }
    #pvp-banner small { display: block; margin-top: 6px; font: 18px var(--body, Georgia, serif); }
    #pvp-dead { position: fixed; inset: 0; z-index: 21; display: flex; align-items: center; justify-content: center; background: rgba(160,0,0,.38); color: #fff; font: 400 clamp(26px, 6vw, 56px) var(--display, Georgia, serif); text-shadow: 0 3px 0 #000; text-align: center; pointer-events: none; }
    #intro:not(.hidden) ~ #pvp-top, #intro:not(.hidden) ~ #pvp-side, #intro:not(.hidden) ~ #pvp-feed, #intro:not(.hidden) ~ #pvp-banner, #intro:not(.hidden) ~ #pvp-dead, #intro:not(.hidden) ~ #pvp-bomb-glow, #intro:not(.hidden) ~ #pvp-hint { display: none !important; }
    body.touch #pvp-side { right: auto; left: max(12px, env(safe-area-inset-left)); top: calc(max(8px, env(safe-area-inset-top)) + 62px); min-width: 0; padding: 4px 8px; font-size: 12px; opacity: .85; }
    body.touch #pvp-side h4 { font-size: 12px; margin-bottom: 2px; }
    body.touch #pvp-side .row { gap: 8px; }
    body.touch #pvp-feed { top: 64px; }
    body.touch #pvp-feed div { font-size: 13px; padding: 2px 10px; }
    body.touch #pvp-hearts { font-size: 24px; }
    body.touch #pvp-hint { bottom: 34%; }
    .hidden { display: none; }`;
    document.head.append(css);
    const mkEl = (tag, id, parent = document.body) => { const e = document.createElement(tag); if (id) e.id = id; parent.append(e); return e; };
    const top = mkEl('div', 'pvp-top');
    const clockEl = mkEl('div', null, top); clockEl.className = 'pill';
    const heartsEl = mkEl('div', 'pvp-hearts', top);
    const statusEl = mkEl('div', 'pvp-status', top);
    const glowEl = mkEl('div', 'pvp-bomb-glow'); glowEl.classList.add('hidden');
    const hintEl = mkEl('div', 'pvp-hint'); hintEl.classList.add('hidden');
    const side = mkEl('div', 'pvp-side');
    const feed = mkEl('div', 'pvp-feed');
    const banner = mkEl('div', 'pvp-banner'); banner.classList.add('hidden');
    const deadEl = mkEl('div', 'pvp-dead'); deadEl.classList.add('hidden');

    let phase = 'game', round = 1, endAt = performance.now() + 180000, players = new Map(), me = { h: 3, k: 0, dead: 0 };
    let deadUntil = 0, bannerUntil = 0, bombAt = 0;

    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function say(text, ms = 4000) {
        const d = document.createElement('div'); d.textContent = text; feed.append(d);
        setTimeout(() => d.remove(), ms);
        while (feed.children.length > 4) feed.firstChild.remove();
    }
    function showBanner(html, ms) { banner.innerHTML = html; banner.classList.remove('hidden'); bannerUntil = performance.now() + ms; }

    function renderHearts() {
        heartsEl.innerHTML = [0, 1, 2].map(i => me.h >= i + 1 ? '<span>❤️</span>' : me.h >= i + 0.5 ? '<span class="half"><span class="off">❤️</span><i>❤️</i></span>' : '<span class="off">❤️</span>').join('');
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
                        if (me && p.h < me.h) sfx.play('pvp_hurt');
                        me = p; bombAt = p.bm ? performance.now() + p.bm : 0;
                        onPowers?.(p);
                        if (p.dead) { deadUntil = performance.now() + p.dead; setDead(true); }
                        else if (deadUntil) { deadUntil = 0; setDead(false); }
                    } else mp.setHearts(p.id, p.h, !!p.dead);
                }
                renderHearts(); renderSide(); items?.setPowers(m.players);
                break;
            }
            case 'items': for (const it of m.list || []) items?.add(it.iid, it.kind, it.p, it.age); break;
            case 'item': items?.add(m.iid, m.kind, m.p, m.age || 0); break;
            case 'gone':
                items?.remove(m.iid);
                if (m.by === mp.myId) { sfx.play('pvp_pickup'); const t = { triple: 'Triple shot! Your arrows fan out until you are eliminated.', umbrella: 'Umbrella! Slower, but you float down gently.', airraid: 'Air raid! Mortars are coming for everyone, you too. Get under cover!', bomb: 'Sparkling bomb! Get close to people: it goes off in 6 seconds.' }[m.kind]; if (t) showBanner(`<small>${t}</small>`, 2800); }
                break;
            case 'eaten': onEaten?.(m); if (m.by === mp.myId) { sfx.play('pvp_eat'); say('You ate a head: +\u00bd heart'); } break;
            case 'raid': items?.raid(m); if (m.first) { sfx.play('pvp_airraid'); showBanner('AIR RAID<small>Take cover, or get under an umbrella</small>', 3500); say(`${mp.nameOf(m.by)} called an air raid`); } break;
            case 'boom': sfx.play('pvp_boom', { at: Array.isArray(m.p) ? { x: m.p[0], y: m.p[1], z: m.p[2] } : undefined }); items?.boom(m); say(`${mp.nameOf(m.id)} blew up!`); break;
            case 'start': sfx.play('pvp_start'); items?.clear(); onRound?.(); showBanner('Go!<small>Knock out as many players as you can</small>', 3000); respawnMe(); break;
            case 'kill': {
                onKill?.(m);
                sfx.play(m.id === mp.myId ? 'pvp_eliminated' : m.by === mp.myId ? 'pvp_kill' : 'pvp_other_out');
                const pt = m.by >= 0 && m.byName ? ` (${m.byName} gets the point)` : '';
                if (m.runover) say(m.id === mp.myId ? `You were run over by a sparkler${pt}` : `${m.name} was run over by a sparkler${pt}`);
                else if (m.raid) say(m.id === mp.myId ? (m.by >= 0 ? `Air raid got you (${m.byName} gets the point)` : 'The air raid got you') : m.by >= 0 ? `${m.name} was caught in the air raid (${m.byName} gets the point)` : `${m.name} was caught in the air raid`);
                else if (m.boom) say(m.id === mp.myId ? (pt ? `You were caught in the blast${pt}` : 'You blew up') : `${m.name} was caught in the blast${pt}`);
                else if (m.fall) say(m.id === mp.myId ? (m.by >= 0 ? `You fell off the map (${m.byName} gets the point)` : 'You fell off the map') : m.by >= 0 ? `${m.name} fell off the map (${m.byName} gets the point)` : `${m.name} fell off the map`);
                else say(m.by === mp.myId ? `You eliminated ${m.name}` : m.id === mp.myId ? `${m.byName} eliminated you` : `${m.byName} eliminated ${m.name}`);
                break;
            }
            case 'respawn': if (m.id === mp.myId) { deadUntil = 0; setDead(false); respawnMe(); } break;
            case 'end': {
                sfx.play('pvp_end'); items?.clear(); onRound?.(); phase = 'break'; endAt = performance.now() + m.left; if (m.board) onBoard?.(m.board);
                const w = m.winners || [];
                if (w.length && w.includes(mp.name)) { try { const n = (Number(localStorage.getItem('eb_pvpwins')) || 0) + 1; localStorage.setItem('eb_pvpwins', String(n)); if (n >= 3) dispatchEvent(new CustomEvent('eb-sticker', { detail: 7 })); } catch { /* fine */ } }          // (three wins: the warrior)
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
            const tags = [];
            if (me.tr) tags.push('<span>Triple shot</span>');
            if (me.um) tags.push('<span>Umbrella</span>');
            if (bombAt) tags.push(`<span class="bomb">BOMB ${Math.max(0, (bombAt - now) / 1000).toFixed(1)}</span>`);
            const html = tags.join(''); if (statusEl._h !== html) { statusEl._h = html; statusEl.innerHTML = html; }
            glowEl.classList.toggle('hidden', !bombAt); sfx.loop('pvp_bomb', !!bombAt);
            if (bannerUntil && now > bannerUntil) { bannerUntil = 0; banner.classList.add('hidden'); }
            if (deadUntil) { deadEl.classList.remove('hidden'); deadEl.innerHTML = `Eliminated<br><small style="font-size:.5em">back in ${Math.max(1, Math.ceil((deadUntil - now) / 1000))}</small>`; }
            else deadEl.classList.add('hidden');
        },
        get hearts() { return me.h; },
        hint(text) { if (text) { hintEl.textContent = text; hintEl.classList.remove('hidden'); } else hintEl.classList.add('hidden'); },
        get dead() { return !!deadUntil; },
        get playing() { return phase === 'game'; },
    };
}
