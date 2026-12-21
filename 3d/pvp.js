import { sfx } from './sounds.js';
import { createFlipClock } from './flipclock.js';
/* The PvP arena: the screen furniture and the rules as the page sees them.
   The server (multiplayer-server/room-logic.js) keeps the score; this file shows it and reacts:
   hearts and a clock at the top, a ranking at the side and the winner announced when a round ends. The all-time leaderboard hangs on the wall (leaderboardwall.js). */
export function createPvp({ mp, respawnMe, setDead, toast, onBoard, onKill = null, onRound = null, items = null, onPowers = null, onEaten = null }) {
    const css = document.createElement('style');
    css.textContent = `
    :root { --pv-ink: #1c1814; }
    #pvp-top { position: fixed; left: 50%; top: 0; transform: translateX(-50%); z-index: 20; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
    #pvp-top .pill { padding: 22px 22px 6px; min-width: 70px; text-align: center; background: var(--cream, #FFE49F); color: var(--pv-ink); border: 4px solid var(--pv-ink); border-top: 0; border-radius: 0 0 18px 18px; box-shadow: 0 5px 0 var(--pv-ink); font: 400 30px/1 var(--display, Georgia, serif); }
    #pvp-top .pill.hidden { display: none; }
    #pvp-hearts { display: flex; gap: 4px; }
    #pvp-hearts svg { width: 34px; height: 31px; display: block; filter: drop-shadow(0 2px 0 var(--pv-ink)); }
    #pvp-status { position: fixed; left: 50%; bottom: 104px; transform: translateX(-50%); display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; pointer-events: none; }
    #pvp-status span { padding: 3px 14px 2px; background: var(--cream, #FFE49F); color: var(--pv-ink); border: 3px solid var(--pv-ink); border-radius: 999px; box-shadow: 0 3px 0 var(--pv-ink); font: 400 17px var(--display, Georgia, serif); }
    #pvp-status span.bomb { background: #ff6031; color: #fff; animation: pvp-pulse .5s infinite alternate; }
    @keyframes pvp-pulse { from { transform: scale(1); } to { transform: scale(1.12); } }
    #pvp-bomb-glow { position: fixed; inset: 0; z-index: 19; pointer-events: none; box-shadow: inset 0 0 90px 30px rgba(255, 96, 49, .55); animation: pvp-glow .35s infinite alternate; }
    @keyframes pvp-glow { from { opacity: .35; } to { opacity: 1; } }
    #pvp-hint { position: fixed; left: 50%; bottom: 24%; transform: translateX(-50%); z-index: 20; display: flex; align-items: center; gap: 10px; padding: 6px 18px 6px 8px; background: var(--cream, #FFE49F); color: var(--pv-ink); border: 3px solid var(--pv-ink); border-radius: 999px; box-shadow: 0 4px 0 var(--pv-ink); font: 700 16px var(--body, Georgia, serif); pointer-events: none; }
    #pvp-hint b { display: inline-grid; place-items: center; width: 30px; height: 30px; background: #fff; border: 2.5px solid var(--pv-ink); border-radius: 7px; box-shadow: 0 2px 0 var(--pv-ink); font-size: 17px; }
    #pvp-side { position: fixed; right: max(14px, env(safe-area-inset-right)); top: 74px; z-index: 20; width: 190px; overflow: hidden; background: var(--paper, #fff3cf); color: var(--pv-ink); border: 4px solid var(--pv-ink); border-radius: 16px; box-shadow: 3px 4px 0 var(--pv-ink); pointer-events: none; font: 700 15px var(--body, Georgia, serif); }
    #pvp-side h4 { margin: 0; padding: 5px 12px 3px; background: #ff6031; color: #fff; border-bottom: 4px solid var(--pv-ink); font: 400 18px var(--display, Georgia, serif); letter-spacing: .04em; }
    #pvp-side .row { display: flex; justify-content: space-between; gap: 14px; padding: 3px 12px; } #pvp-side .row.me { background: #ffe49f; }
    #pvp-feed { position: fixed; left: max(14px, env(safe-area-inset-left)); top: 66px; z-index: 20; display: flex; flex-direction: column; align-items: flex-start; gap: 5px; pointer-events: none; }
    #pvp-feed div { padding: 3px 12px; background: var(--paper, #fff3cf); color: var(--pv-ink); border: 2.5px solid var(--pv-ink); border-radius: 10px; box-shadow: 2px 3px 0 var(--pv-ink); font: 700 14px var(--body, Georgia, serif); }
    #pvp-banner { position: fixed; left: 50%; top: 30%; transform: translate(-50%, -50%); z-index: 22; text-align: center; color: #fff; pointer-events: none; font: 400 clamp(54px, 11vw, 120px)/1 var(--display, Georgia, serif); -webkit-text-stroke: 0; text-shadow: -4px -4px 0 var(--pv-ink), 4px -4px 0 var(--pv-ink), -4px 4px 0 var(--pv-ink), 4px 4px 0 var(--pv-ink), 0 8px 0 var(--pv-ink); animation: pvp-pop .35s ease-out; white-space: nowrap; }
    #pvp-banner small { display: block; margin-top: 10px; font: 400 clamp(22px, 3.4vw, 34px) var(--display, Georgia, serif); text-shadow: -2px -2px 0 var(--pv-ink), 2px -2px 0 var(--pv-ink), -2px 2px 0 var(--pv-ink), 2px 2px 0 var(--pv-ink), 0 4px 0 var(--pv-ink); }
    @keyframes pvp-pop { from { transform: translate(-50%, -50%) scale(.6) rotate(-4deg); opacity: 0; } to { transform: translate(-50%, -50%); opacity: 1; } }
    #pvp-dead { position: fixed; inset: 0; z-index: 21; display: flex; flex-direction: column; gap: 14px; align-items: center; justify-content: center; background: rgba(190, 20, 20, .34); color: #fff; font: 400 clamp(56px, 11vw, 110px)/1 var(--display, Georgia, serif); text-shadow: -4px -4px 0 var(--pv-ink), 4px -4px 0 var(--pv-ink), -4px 4px 0 var(--pv-ink), 4px 4px 0 var(--pv-ink), 0 8px 0 var(--pv-ink); text-align: center; pointer-events: none; }
    #pvp-dead small { padding: 4px 18px 2px; background: var(--paper, #fff3cf); color: var(--pv-ink); border: 3px solid var(--pv-ink); border-radius: 999px; box-shadow: 0 4px 0 var(--pv-ink); font: 400 24px var(--display, Georgia, serif); text-shadow: none; }
    #pvp-hotbar { position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 20; display: flex; gap: 14px; pointer-events: none; }
    #pvp-hotbar .slot { position: relative; width: 74px; height: 74px; display: grid; place-items: center; background: var(--paper, #fff3cf); border: 4px solid var(--pv-ink); border-radius: 18px; box-shadow: 0 5px 0 var(--pv-ink); }
    #pvp-hotbar .slot.shoot { background: #ff6031; }
    #pvp-hotbar .slot svg { width: 44px; height: 44px; }
    #pvp-hotbar .cap { position: absolute; top: -13px; left: 50%; transform: translateX(-50%); padding: 1px 9px 0; background: #fff; border: 2.5px solid var(--pv-ink); border-radius: 7px; box-shadow: 0 2px 0 var(--pv-ink); font: 700 14px var(--body, Georgia, serif); color: var(--pv-ink); white-space: nowrap; }
    body.touch #pvp-hotbar { display: none; }
    #intro:not(.hidden) ~ #pvp-top, #intro:not(.hidden) ~ #pvp-side, #intro:not(.hidden) ~ #pvp-feed, #intro:not(.hidden) ~ #pvp-banner, #intro:not(.hidden) ~ #pvp-dead, #intro:not(.hidden) ~ #pvp-bomb-glow, #intro:not(.hidden) ~ #pvp-hint, #intro:not(.hidden) ~ #pvp-hotbar, #intro:not(.hidden) ~ #pvp-status { display: none !important; }
    body.touch #pvp-side { top: auto; bottom: 150px; width: 150px; font-size: 12.5px; }
    body.touch #pvp-side h4 { font-size: 15px; }
    body.touch #pvp-feed { top: 60px; } body.touch #pvp-feed div { font-size: 12px; padding: 2px 9px; }
    body.touch #pvp-hearts svg { width: 26px; height: 24px; }
    body.touch #pvp-status { bottom: 20px; left: 30%; }
    body.touch #pvp-hint { bottom: 34%; }
    .hidden { display: none; }`;
    document.head.append(css);
    const mkEl = (tag, id, parent = document.body) => { const e = document.createElement(tag); if (id) e.id = id; parent.append(e); return e; };
    const top = mkEl('div', 'pvp-top');
    const clockEl = mkEl('div', null, top); clockEl.className = 'pill';
    const heartsEl = mkEl('div', 'pvp-hearts', top);
    const statusEl = mkEl('div', 'pvp-status');
    const glowEl = mkEl('div', 'pvp-bomb-glow'); glowEl.classList.add('hidden');
    const hintEl = mkEl('div', 'pvp-hint'); hintEl.classList.add('hidden');
    const side = mkEl('div', 'pvp-side');
    const feed = mkEl('div', 'pvp-feed');
    const banner = mkEl('div', 'pvp-banner'); banner.classList.add('hidden');
    const deadEl = mkEl('div', 'pvp-dead'); deadEl.classList.add('hidden');
    const bar = mkEl('div', 'pvp-hotbar');
    bar.innerHTML = `<div class="slot shoot"><span class="cap">Click</span><svg viewBox="0 0 44 44" fill="none" stroke="#1c1814" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c14 6 14 26 0 32"/><path d="M12 6v32"/><path d="M8 22h30"/><path d="M33 17l5 5-5 5"/></svg></div><div class="slot"><span class="cap">Q</span><svg viewBox="0 0 44 44" stroke="#1c1814" stroke-width="3.2"><circle cx="22" cy="22" r="14" fill="#95d4f0"/><path d="M10 18c8 3 16 3 24 0M10 27c8-3 16-3 24 0" fill="none" stroke-linecap="round"/></svg></div>`;
    const flip = createFlipClock('Next round in');

    let phase = 'game', round = 1, endAt = performance.now() + 180000, players = new Map(), me = { h: 3, k: 0, dead: 0 };
    let deadUntil = 0, bannerUntil = 0, bombAt = 0;

    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function say(text, ms = 4000) {
        const d = document.createElement('div'); d.textContent = text; feed.append(d);
        setTimeout(() => d.remove(), ms);
        while (feed.children.length > 4) feed.firstChild.remove();
    }
    function showBanner(html, ms) { banner.innerHTML = html; banner.classList.remove('hidden'); bannerUntil = performance.now() + ms; }

    function heartSvg(kind) {
        const d = 'M16 27C5 19 3 12 7 7.5c3-3.2 7.500-2.200 9 1.500 1.500-3.700 6-4.700 9-1.500 4 4.500 2 11.500-9 19.500z';
        const fill = kind === 'full' ? '#ff4d4d' : '#fff3cf';
        const half = kind === 'half' ? `<clipPath id="pvh"><rect x="0" y="0" width="16" height="32"/></clipPath><path d="${d}" fill="#ff4d4d" clip-path="url(#pvh)"/><path d="${d}" fill="none" stroke="#1c1814" stroke-width="2.600" stroke-linejoin="round"/>` : '';
        return `<svg viewBox="0 0 32 32" aria-hidden="true">${kind === 'half' ? `<path d="${d}" fill="#fff3cf"/>` + half : `<path d="${d}" fill="${fill}" stroke="#1c1814" stroke-width="2.600" stroke-linejoin="round"/>`}</svg>`;
    }
    function renderHearts() {
        heartsEl.innerHTML = [0, 1, 2].map(i => heartSvg(me.h >= i + 1 ? 'full' : me.h >= i + 0.5 ? 'half' : 'empty')).join('');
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
                if (m.by === mp.myId) { sfx.play('pvp_pickup'); const t = { triple: 'Triple shot', umbrella: 'Umbrella', airraid: '', bomb: 'Sparkler' }[m.kind]; if (t) showBanner(t, 2000); }
                break;
            case 'eaten': onEaten?.(m); if (m.by === mp.myId) { sfx.play('pvp_eat'); say('You ate a head: +\u00bd heart'); } break;
            case 'raid': items?.raid(m); if (m.first) { sfx.play('pvp_airraid'); showBanner('AIR RAID', 3000); say(`${mp.nameOf(m.by)} called an air raid`); } break;
            case 'boom': sfx.play('pvp_boom', { at: Array.isArray(m.p) ? { x: m.p[0], y: m.p[1], z: m.p[2] } : undefined }); items?.boom(m); say(`${mp.nameOf(m.id)} blew up!`); break;
            case 'start': sfx.play('pvp_start'); items?.clear(); onRound?.(); showBanner('Go!', 2200); respawnMe(); break;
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
                showBanner(`${line}${w.length ? `<small>${m.best} elimination${m.best === 1 ? '' : 's'}</small>` : ''}`, Math.min(m.left, 4500));
                break;
            }
        }
    });
    renderHearts();

    return {
        update() {
            const now = performance.now(), left = Math.max(0, endAt - now);
            const mm = Math.floor(left / 60000), ss = Math.floor(left / 1000) % 60;
            const showFlip = phase !== 'game' && !bannerUntil;                      // (the winner is shown alone for a few seconds, then the countdown)
            clockEl.classList.toggle('hidden', phase !== 'game'); clockEl.textContent = `${mm}:${String(ss).padStart(2, '0')}`;
            flip.show(showFlip); if (showFlip) flip.set(left / 1000);
            document.body.classList.toggle('pvp-round', phase === 'game');
            bar.style.display = top.style.display = statusEl.style.display = phase === 'game' ? '' : 'none';
            const tags = [];
            if (me.tr) tags.push('<span>Triple shot</span>');
            if (me.um) tags.push('<span>Umbrella</span>');
            if (bombAt) tags.push(`<span class="bomb">Sparkler ${Math.max(0, (bombAt - now) / 1000).toFixed(1)}</span>`);
            const html = tags.join(''); if (statusEl._h !== html) { statusEl._h = html; statusEl.innerHTML = html; }
            glowEl.classList.toggle('hidden', !bombAt); sfx.loop('pvp_bomb', !!bombAt);
            if (bannerUntil && now > bannerUntil) { bannerUntil = 0; banner.classList.add('hidden'); }
            if (deadUntil) { deadEl.classList.remove('hidden'); deadEl.innerHTML = `Eliminated<small>back in ${Math.max(1, Math.ceil((deadUntil - now) / 1000))}</small>`; }
            else deadEl.classList.add('hidden');
        },
        get hearts() { return me.h; },
        hint(text) { if (text) { hintEl.innerHTML = '<b>E</b>eat for half heart'; hintEl.classList.remove('hidden'); } else hintEl.classList.add('hidden'); },
        get dead() { return !!deadUntil; },
        get playing() { return phase === 'game'; },
    };
}
