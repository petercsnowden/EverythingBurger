/* The hot-potato arena (a room whose code is "potato"): games run one after another, forever.
   A game: everybody who is here joins. A round: a short random pick (the page plays the highlight animation), then a 20-second fuse.
   Whoever is holding a potato when the fuse runs out explodes and watches until the next game. Rounds repeat until one player is left.
   With more than 10 players there are two potatoes, until 8 are left. Handing a potato over = walking into somebody (the server checks the poses).
   Falling off the map hands you a potato from one of the players who has one. */
export const POTATO = {
    fuseMs: 20000,            // time to get rid of it
    pickMs: 4600,             // the random "who gets it" animation (for two potatoes it is shared out between them)
    boomMs: 3200,             // a pause after the explosions
    breakMs: 9000,            // after a game ends, before the next one
    lobbyMs: 8000,            // when the second player arrives: a short wait so that others can join the first game
    minPlayers: 2,
    twoAbove: 10,             // more than this many at the start of a game: two potatoes...
    oneAtOrBelow: 8,          // ...until this many are left
    passRange: 1.7,           // metres (sideways) between two players for a hand-over: close enough to nearly touch
    passHeight: 3.2,          // metres (up/down)
    passGapMs: 1400,          // somebody who has just been handed it can't hand it on at once...
    noBackMs: 2600,           // ...and can't give it straight back to the one who gave it
    fallGapMs: 2500,          // one fall-transfer per player this often
};

export class PotatoGame {
    constructor({ players, broadcast, now, send }) {
        this.players = players; this.broadcast = broadcast; this.now = now; this.send = send;
        this.g = null;                                   // { phase: "wait" | "lobby" | "pick" | 'play' | 'boom' | 'break', until, round, alive: Set, holders: Set, two, started }
        this.gameNo = 0;
        this.recv = new Map();                           // id -> { at, from }
        this.fallAt = new Map();
    }
    named() { return [...this.players.entries()].filter(([, p]) => p.name && !p.spy).map(([id]) => id); }
    msLeft() { return this.g && this.g.until ? Math.max(0, this.g.until - this.now()) : null; }

    state(extra = {}) {
        const g = this.g, t = this.now();
        return { t: 'potato', op: 'state', phase: g?.phase ?? 'wait', game: this.gameNo, round: g?.round ?? 0, left: g?.until ? Math.max(0, g.until - t) : 0,
            alive: g ? [...g.alive] : [], holders: g ? [...g.holders] : [], players: this.named().length, ...extra };
    }
    sendState(to) { const s = JSON.stringify(this.state()); if (to) { try { to.send(s); } catch { /* gone */ } } else this.broadcast(this.state()); }

    join(conn) {                                         // somebody came in: tell them what is going on (they watch until the next game)
        this.sendState(conn);
        this.tick();
    }
    leave(id) {
        const g = this.g;
        this.recv.delete(id); this.fallAt.delete(id);
        if (!g) return;
        const was = g.alive.has(id), held = g.holders.has(id);
        g.alive.delete(id); g.holders.delete(id);
        if (g.phase === 'play' || g.phase === 'pick') {
            if (g.alive.size <= 1 && g.started >= 2) { this.#win(); return; }
            if (held && g.phase === 'play') {            // the one holding it left: it goes to somebody else
                const others = [...g.alive].filter(i => !g.holders.has(i));
                if (others.length) { const to = others[Math.floor(Math.random() * others.length)]; g.holders.add(to); this.recv.set(to, { at: this.now(), from: id }); this.broadcast({ t: 'potato', op: 'pass', from: id, to, gone: true }); }
            }
        }
        if (this.named().length < POTATO.minPlayers && g.phase !== 'break' && g.phase !== 'lobby') { this.g = null; this.sendState(); return; }
        if (was) this.sendState();
    }

    tick() {
        const t = this.now(); let g = this.g;
        const people = this.named();
        if (!g || g.phase === 'wait') {
            if (people.length >= POTATO.minPlayers) { this.g = { phase: 'lobby', until: t + POTATO.lobbyMs, round: 0, alive: new Set(), holders: new Set(), two: false, started: 0 }; this.sendState(); }
            else if (!g) { this.g = { phase: 'wait', until: 0, round: 0, alive: new Set(), holders: new Set(), two: false, started: 0 }; this.sendState(); }
            return;
        }
        if (g.phase === 'lobby') {
            if (people.length < POTATO.minPlayers) { this.g = { phase: 'wait', until: 0, round: 0, alive: new Set(), holders: new Set(), two: false, started: 0 }; this.sendState(); }
            else if (t >= g.until) this.#startGame(people);
            return;
        }
        if (!g.until || t < g.until) return;
        if (g.phase === 'pick') { g.phase = 'play'; g.until = t + POTATO.fuseMs; this.sendState(); return; }
        if (g.phase === 'play') return this.#boom();
        if (g.phase === 'boom') { if (g.alive.size <= 1) return this.#win(); return this.#startRound(); }
        if (g.phase === 'break') {
            if (people.length >= POTATO.minPlayers) this.#startGame(people);
            else { this.g = { phase: 'wait', until: 0, round: 0, alive: new Set(), holders: new Set(), two: false, started: 0 }; this.sendState(); }
        }
    }

    #startGame(people) {
        this.gameNo++;
        const alive = new Set(people);
        this.g = { phase: 'pick', until: 0, round: 0, alive, holders: new Set(), two: alive.size > POTATO.twoAbove, started: alive.size };
        this.recv.clear();
        this.broadcast({ t: 'potato', op: 'start', game: this.gameNo, alive: [...alive], two: this.g.two });
        this.#startRound();
    }
    #startRound() {
        const g = this.g;
        const pool = [...g.alive];
        const n = Math.min(pool.length - 1, g.two && pool.length > POTATO.oneAtOrBelow ? 2 : 1) || 1;
        const chosen = [];
        while (chosen.length < n && pool.length) chosen.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        g.round++; g.phase = 'pick'; g.until = this.now() + POTATO.pickMs; g.holders = new Set(chosen);
        this.recv.clear();
        this.broadcast({ t: 'potato', op: 'pick', round: g.round, alive: [...g.alive], chosen, ms: POTATO.pickMs, fuse: POTATO.fuseMs });
        this.sendState();
    }
    #boom() {
        const g = this.g, gone = [...g.holders];
        for (const id of gone) g.alive.delete(id);
        g.holders = new Set(); g.phase = 'boom'; g.until = this.now() + POTATO.boomMs;
        this.broadcast({ t: 'potato', op: 'boom', ids: gone, left: g.alive.size });
        this.sendState();
    }
    #win() {
        const g = this.g, id = [...g.alive][0] ?? null;
        g.phase = 'break'; g.until = this.now() + POTATO.breakMs; g.holders = new Set();
        this.broadcast({ t: 'potato', op: 'end', winner: id, name: id != null ? this.players.get(id)?.name ?? '' : '', ms: POTATO.breakMs, game: this.gameNo });
        this.sendState();
    }

    pose(id) {                                           // somebody moved: if they hold a potato and are touching somebody else, it changes hands
        const g = this.g;
        if (!g || g.phase !== 'play' || !g.holders.has(id)) return;
        const me = this.players.get(id), t = this.now();
        if (!me?.pose?.p) return;
        const r = this.recv.get(id);
        if (r && t - r.at < POTATO.passGapMs) return;
        const [x, y, z] = me.pose.p;
        let best = null, bd = 1e9;
        for (const q of g.alive) {
            if (q === id || g.holders.has(q)) continue;
            const o = this.players.get(q); if (!o?.pose?.p) continue;
            const b = this.recv.get(id);
            if (b && b.from === q && t - b.at < POTATO.noBackMs) continue;
            const d = Math.hypot(o.pose.p[0] - x, o.pose.p[2] - z);
            if (d < POTATO.passRange && Math.abs(o.pose.p[1] - y) < POTATO.passHeight && d < bd) { bd = d; best = q; }
        }
        if (best == null) return;
        g.holders.delete(id); g.holders.add(best);
        this.recv.set(best, { at: t, from: id });
        this.broadcast({ t: 'potato', op: 'pass', from: id, to: best });
        this.sendState();
    }

    fell(id) {                                           // fell off the map: one of the potatoes comes over to them
        const g = this.g, t = this.now();
        if (!g || g.phase !== 'play' || !g.alive.has(id) || g.holders.has(id)) return;
        if (t - (this.fallAt.get(id) ?? 0) < POTATO.fallGapMs) return;
        this.fallAt.set(id, t);
        const from = [...g.holders]; if (!from.length) return;
        const src = from[Math.floor(Math.random() * from.length)];
        g.holders.delete(src); g.holders.add(id);
        this.recv.set(id, { at: t, from: -1 });
        this.broadcast({ t: 'potato', op: 'pass', from: src, to: id, fall: true });
        this.sendState();
    }
}
