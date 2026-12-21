/* The rules of one shared room, written so it runs anywhere (Cloudflare, Node). It knows nothing about networks:
   the host program hands it "connections" ({ send(text), close() }) and passes it each message that arrives.

   What it keeps track of:
     players   who is here, their name tag and where they are (relayed to everyone else)
     owners    which player is currently "driving" each movable object (chair, bottle, block)
     rests     where objects were last left, so someone who joins later sees the room as it is now

   Objects are numbered 0, 1, 2 ... in the order the page creates them (the same on every browser). */

export const LIMITS = {
    maxPlayers: 16,        // per room; the 17th visitor is told the room is full
    maxNameLength: 20,
    maxObjects: 512,
    burst: 120,            // a connection may send this many messages at once...
    perSecond: 60,         // ...and this many per second after that (more is dropped)
    idleKickMs: 15000,     // a player we haven't heard from for this long has gone (closed laptop, dropped wifi, left the page): remove them
    maxPhotos: 12,         // the photo wall holds this many; a new photo replaces the oldest
    maxPhotoChars: 380000, // size of one uploaded photo (a data: URL); the page shrinks photos to about a quarter of this
    photoEveryMs: 8000,    // one wall photo per player per this long
    ownerTimeoutMs: 1500,  // an object nobody has updated for this long can be taken over
};

const finite = (n, lim = 1e5) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < lim;
const vec = (a, n, lim) => Array.isArray(a) && a.length === n && a.every(x => finite(x, lim));

import { isBadName } from './badnames.js';
import { PotatoGame } from './potato-logic.js';

export function cleanName(raw, fallback) {
    let s = String(raw ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩<>]/g, '').replace(/\s+/g, ' ').trim();
    s = Array.from(s).slice(0, LIMITS.maxNameLength).join('');
    return s || fallback;
}

export const FISH = { durMs: 120000, gap: 1.45 };
// The PvP arena (a room whose code is "pvp"): 3-minute rounds, a 20-second break between them, 4 hearts each, back after 3 seconds.
export const PVP = {
    gameMs: 180000, breakMs: 20000, respawnMs: 3000, hearts: 3, hitGapMs: 250, boardShown: 20, boardKept: 200,
    eatHearts: 0.5,                          // eating a dropped head heals this much (hearts are counted in halves)
    items: { firstMs: 8000, everyMs: [16000, 30000], max: 3, lifeMs: 70000, pickRange: 5,
        weights: { triple: 0.35, umbrella: 0.3, bomb: 0.2, airraid: 0.2 } },     // what falls from the sky, and how often each kind
    raid: { waves: 4, perWave: 3, waveGapMs: 2800, flightMs: 2600, hearts: 2, radius: 4.5 },     // the air raid orb: this many mortars, each taking 2 hearts from anybody in its blast who is not covered
    caps: { triple: 5, umbrella: 3, bomb: 3, airraid: 2 },           // the most of each kind that can fall in one round
    runoverR: 1.1,                                                 // a sparkling head that runs into somebody (this close) kills them on the spot
    bombMs: 6000, boomRadius: 12, boomHearts: 3,                    // the sparkling orb: 6 seconds, then everybody within this many metres loses 3 hearts
};
// Places where things can land (floors that are flat and open, measured from the museum model).
export const PVP_SPOTS = [[-42, 5.68, -9], [-56, 5.68, -5], [-50, 5.68, -9], [-56, 5.68, 3], [-42, -3.52, 3], [-48, -3.52, -5], [-48, -3.52, 1], [-56, 5.68, -2], [-52, 5.68, -8], [-48, 5.68, -10], [-44, 5.68, -10], [-48, -3.52, -4], [-46, -3.52, -2], [-44, -3.52, 0], [-44, -3.52, -4], [-42, -3.52, -3], [-36, -0.08, -4], [-32, -0.08, -6]];

export class RoomLogic {
    /* options.onRestsChanged(restsObject): called (rarely) when the remembered object positions change, so the host can save them. */
    constructor({ rests = {}, photos = [], board = [], onRestsChanged = null, onPhotos = null, onBoard = null, now = () => Date.now(), operatorKey = null, getTally = null } = {}) {
        this.getTally = getTally;                             // (asks wherever the votes are kept: only the operator may see it)
        this.operatorKey = operatorKey ? String(operatorKey) : null;          // (the secret that lets a visitor use operator mode; none set means nobody can)
        this.players = new Map();          // id -> { conn, name, pose, tokens, last }
        this.owners = new Map();           // object index -> { id, last, tf }
        this.rests = new Map(Object.entries(rests).map(([k, v]) => [Number(k), v]));
        this.onRestsChanged = onRestsChanged;
        this.photos = new Map(photos.map(p => [p.id, p]));   // the photo wall: id -> { id, name, slot, ts, data }
        this.onPhotos = onPhotos;                            // (added, droppedIds) so the host can save them
        this.now = now;
        this.potatoOn = false;             // is this the hot-potato room?
        this.potatoGame = new PotatoGame({ players: this.players, broadcast: (o, ex) => this.#broadcast(o, ex), now: () => this.now() });
        this.nextId = 1;
        this.fish = null;                  // the fish round that is on: { id, seed, start, claimed:Set, scores:Map(id -> {name, score}) }
        this.fishId = 0; this.fishFreeAt = 0;
        this.pvpOn = false;                // is this the PvP arena?
        this.pvp = null;                   // the round that is on: { phase: 'game' | 'break', until, round }
        this.pvpRound = 0;
        this.items = new Map(); this.itemSeq = 0; this.raidSeq = 0; this.spawned = {}; this.raids = new Map();      // what has fallen from the sky and is still lying there: iid -> { iid, kind, p, born }
        this.heads = new Set(); this.headSeq = 0;      // dropped heads that nobody has eaten yet
        this.board = board.map(e => ({ name: String(e.name), wins: Number(e.wins) || 0 }));      // the leaderboard: { name, wins }, best first
        this.onBoard = onBoard;
        this.spud = null; this.spudLast = 0;      // the egg hot potato that is going round: { holder, endsAt }
        this.haunt = null; this.parade = null;    // operator moments: the haunting ({ until }) and the rat parade ({ id: who leads it })
    }

    enablePotato() { this.potatoOn = true; }
    potatoMsLeft() { return this.potatoOn ? this.potatoGame.msLeft() : null; }
    potatoTick() { if (this.potatoOn) this.potatoGame.tick(); }

    get size() { return this.players.size; }
    census() { return [...this.players.values()].filter(p => p.name && !p.spy && !(p.pose && p.pose.p && p.pose.p[1] < -1000)).map(p => p.name); }          // who is here (visitors only; an operator who has hidden is not listed)

    visitors() { return [...this.players.entries()].filter(([, p]) => p.name && !p.spy && p.pose?.p && p.pose.p[1] > -1000).map(([id, p]) => [id, p.name, ...p.pose.p.map(x => Math.round(x * 10) / 10), Math.round(p.pose.y * 100) / 100]); }      // (for the bedroom window: where the visitors of this room are)
    spudMsLeft() { return this.spud ? Math.max(0, this.spud.endsAt - this.now()) : null; }
    spudTick(t = this.now()) {                                    // the egg's fuse ran out: it cracks over whoever is holding it
        if (!this.spud || t < this.spud.endsAt) return;
        const id = this.spud.holder; this.spud = null; this.spudLast = t;
        this.#broadcast({ t: 'spud', op: 'boom', id });
    }

    connect(conn) {
        conn.id = this.nextId++;
        this.players.set(conn.id, { conn, name: null, pose: null, op: false, tokens: LIMITS.burst, last: this.now(), seen: this.now(), hearts: PVP.hearts, kills: 0, deaths: 0, deadUntil: 0, lastLoss: 0, dmg: new Map(), triple: false, umbrella: false, bombUntil: 0 });
        if (this.pvpOn && !this.pvp) this.#pvpStart();
        return conn.id;
    }

    disconnect(conn) {
        const me = this.players.get(conn.id);
        if (!me) return;
        this.players.delete(conn.id);
        if (this.potatoOn && me.name) this.potatoGame.leave(conn.id);
        const dropped = [];
        for (const [i, o] of this.owners) if (o.id === conn.id) {          // what they were moving is left where it last was
            this.owners.delete(i);
            if (o.tf) { this.rests.set(i, o.tf); dropped.push([i, ...o.tf]); }
        }
        if (dropped.length) this.#changed();
        if (me.name) this.#broadcast({ t: 'leave', id: conn.id }, conn.id);
        for (const [id, p] of this.players) if (p.conga === conn.id) { p.conga = null; this.#broadcast({ t: 'conga', id, to: null }); }
        if (this.spud && this.spud.holder === conn.id) {
            const others = [...this.players.entries()].filter(([, p]) => p.name);
            if (others.length < 2) { this.spud = null; this.#broadcast({ t: 'spud', op: 'end' }); }
            else { const to = others[Math.floor(Math.random() * others.length)][0]; this.spud.holder = to; this.#broadcast({ t: 'spud', op: 'pass', from: conn.id, to }); }
        }
        if (this.parade && this.parade.id === conn.id) { this.parade = null; this.#broadcast({ t: 'parade', id: null }); }
        if (this.rats && this.rats.id === conn.id) { this.rats = null; this.#broadcast({ t: 'rats', id: null }, conn.id); }      // (the followed person left: the rats go home)
        if (this.pvpOn) { if (this.players.size === 0) this.pvp = null; else this.#pvpSend(); }
        if (dropped.length) this.#broadcast({ t: 'rest', list: dropped }, conn.id);
    }

    message(conn, text) {
        const me = this.players.get(conn.id);
        if (!me) return;
        const t = this.now();
        me.seen = t;
        if (this.pvpOn) this.pvpTick();
        if (this.potatoOn) this.potatoGame.tick();
        this.spudTick(t);
        if (t - (this.lastVis ?? 0) > 1500) { this.lastVis = t; const spies = [...this.players.values()].filter(q => q.spy && !q.name); if (spies.length) { const text = JSON.stringify({ t: 'vis', list: this.visitors() }); for (const q of spies) { try { q.conn.send(text); } catch { /* gone */ } } } }
        if (t - (this.lastSweep ?? 0) > 5000) { this.lastSweep = t; this.#sweep(t); }
        me.tokens = Math.min(LIMITS.burst, me.tokens + (t - me.last) / 1000 * LIMITS.perSecond);
        me.last = t;
        if (me.tokens < 1) return;
        me.tokens -= 1;
        if (typeof text !== 'string' || text.length > (text.startsWith('{"t":"photo"') ? LIMITS.maxPhotoChars + 200 : 20000)) return;
        let m;
        try { m = JSON.parse(text); } catch { return; }
        if (!m || typeof m.t !== 'string') return;

        if (m.t === 'hello') return this.#hello(conn, me, m);
        if (m.t === 'spy' && !me.name && !this.pvpOn) { me.spy = true; if (this.sky) { try { conn.send(JSON.stringify({ t: 'sky', ...this.sky })); } catch { /* gone */ } } return; }          // a listener that is not a visitor (the bedroom window watches the museum's fireworks this way): it only ever hears arrows being shot
        if (!me.name) return;                                   // nothing else is accepted before hello
        switch (m.t) {
            case 'name': {
                const nn = cleanName(m.name, me.name);
                if (isBadName(nn)) { conn.send(JSON.stringify({ t: 'taken', name: nn, rename: true, bad: true })); break; }
                if (this.#nameTaken(nn, conn.id)) { conn.send(JSON.stringify({ t: 'taken', name: nn, rename: true })); break; }
                me.name = nn;
                this.#broadcast({ t: 'name', id: conn.id, name: me.name }, conn.id);
                break;
            }
            case 'head': {                                        // which camera head this visitor picked at the mirror (-1: the one they were given)
                const i = Number.isInteger(m.i) && m.i >= -1 && m.i < 64 ? m.i : -1;
                me.head = i;
                this.#broadcast({ t: 'head', id: conn.id, i }, conn.id);
                break;
            }
            case 'tie': {                                         // which tie (if any) this visitor is wearing
                const i = Number.isInteger(m.i) && m.i >= -1 && m.i < 64 ? m.i : -1;
                me.tie = i;
                this.#broadcast({ t: 'tie', id: conn.id, i }, conn.id);
                break;
            }
            case 'pose': {
                if (!vec(m.p, 3, 1e4) || !finite(m.y, 1e6) || !finite(m.pt, 1e6)) return;
                m.y = Math.round(Math.atan2(Math.sin(m.y), Math.cos(m.y)) * 100) / 100; m.pt = Math.max(-3.2, Math.min(3.2, m.pt));          // (the way you face is kept to one turn: a player who has spun round many times, with a stick, used to be refused here and froze on everyone's screen)
                me.pose = { p: m.p, y: m.y, pt: m.pt };
                if (this.pvp?.phase === 'game') this.#pvpRunover();
                if (this.potatoOn && me.name) this.potatoGame.pose(conn.id);
                this.#broadcast({ t: 'pose', id: conn.id, p: m.p, y: m.y, pt: m.pt, ...(m.g ? { g: 1 } : {}) }, conn.id);
                break;
            }
            case 'prof': {                                        // the shape of your name tag and the stickers you have earned
                const tag = Number.isInteger(m.tag) && m.tag >= 0 && m.tag < 8 ? m.tag : 0;
                const stk = Array.isArray(m.stk) ? [...new Set(m.stk.filter(x => Number.isInteger(x) && x >= 0 && x < 64))].slice(0, 64) : [];
                me.prof = { tag, stk };
                return this.#broadcast({ t: 'prof', id: conn.id, tag, stk }, conn.id);
            }
            case 'conga': {                                       // "I am holding on to this person's hand" (null: let go). Nobody can end up leading themselves.
                let to = Number.isInteger(m.to) ? m.to : null;
                if (to !== null) {
                    let cur = this.players.get(to);
                    if (!cur || !cur.name || to === conn.id) to = null;
                    for (let i = 0; to !== null && cur && i < 40; i++) { if (cur.conga === conn.id) { to = null; break; } cur = this.players.get(cur.conga); }
                }
                me.conga = to;
                return this.#broadcast({ t: 'conga', id: conn.id, to });
            }
            case 'spud': return this.#spud(conn, me, m);
            case 'ophaunt': {                                     // the operator starts or stops a haunting: lights flicker, a wind rises, footsteps somewhere far off
                if (!me.op || this.pvpOn) return;
                this.haunt = m.on === false ? null : { until: this.now() + 45000 };
                return this.#broadcast(this.haunt ? { t: 'haunt', ms: 45000 } : { t: 'haunt', ms: 0 });
            }
            case 'opparade': {                                    // the operator starts or ends a parade of rats that follows them around
                if (!me.op || this.pvpOn) return;
                this.parade = m.on === false ? null : { id: conn.id };
                return this.#broadcast({ t: 'parade', id: this.parade ? conn.id : null });
            }
            case 'photo': return this.#photo(conn, me, m);
            case 'toss': return this.#toss(conn, m);
            case 'pvpfall': return this.#pvpFall(conn);
            case 'potatofall': if (this.potatoOn && me.name) this.potatoGame.fell(conn.id); return;
            case 'pvppick': return this.#pvpPick(conn, m);
            case 'pvpraid': return this.#pvpRaidHit(conn, m);
            case 'pvpeat': return this.#pvpEat(conn, m);
            case 'hit': return this.#hit(conn, m);
            case 'flash': return this.#broadcast({ t: 'flash', id: conn.id }, conn.id);      // "I took a photo": everyone else sees a flash
            case 'opauth': {                                      // "I am the operator": only with the secret key set on the server
                const ok = !!this.operatorKey && typeof m.key === 'string' && m.key.length < 200 && m.key === this.operatorKey;
                me.op = ok;
                conn.send(JSON.stringify({ t: ok ? 'opok' : 'opno', set: !!this.operatorKey }));
                break;
            }
            case 'opmove': {                                      // the operator picks somebody up / puts them somewhere / lets them go
                if (!me.op || this.pvpOn) return;
                const target = Number.isInteger(m.id) ? this.players.get(m.id) : null; if (!target || !target.name || target === me) return;
                const out = { t: 'opforce', hold: !!m.hold };
                if (m.spawn === true) out.spawn = true;                          // ("back to your own spawn point": each page knows where that is)
                if (vec(m.p, 3, 1e4)) out.p = m.p.map(x => Math.round(x * 100) / 100);
                if (vec(m.v, 3, 60)) out.v = m.v.map(x => Math.round(x * 100) / 100);
                try { target.conn.send(JSON.stringify(out)); } catch { /* gone */ }
                break;
            }
            case 'opall': {                                       // the operator brings everybody to a spot (spread out around it), or sends everybody back to their spawn points
                if (!me.op || this.pvpOn) return;
                const to = vec(m.p, 3, 1e4) ? m.p : null, spawn = m.spawn === true; if (!to && !spawn) return;
                let k = 0; const others = [...this.players.values()].filter(p => p !== me && p.name);
                for (const target of others) {
                    const out = { t: 'opforce', hold: false };
                    if (spawn) out.spawn = true;
                    else { const a = (k++ / Math.max(1, others.length)) * Math.PI * 2, r = 1.6 + others.length * 0.12; out.p = [to[0] + Math.cos(a) * r, to[1], to[2] + Math.sin(a) * r].map(x => Math.round(x * 100) / 100); }
                    try { target.conn.send(JSON.stringify(out)); } catch { /* gone */ }
                }
                break;
            }
            case 'opsky': {                                       // the operator sets the weather and the time of day for everybody (null = back to the clock)
                if (!me.op || this.pvpOn) return;
                const W = ['clear', 'drizzle', 'rain', 'storm', 'snow', 'fog', 'hotnoon'];
                this.sky = { weather: W.includes(m.weather) ? m.weather : null, night: typeof m.night === 'number' && m.night >= 0 && m.night <= 1 ? Math.round(m.night * 100) / 100 : null };
                const msg = { t: 'sky', ...this.sky };
                this.#broadcast(msg);
                try { conn.send(JSON.stringify(msg)); } catch { /* gone */ }
                for (const q of this.players.values()) if (q.spy && !q.name) { try { q.conn.send(JSON.stringify(msg)); } catch { /* gone */ } }        // (the bedroom window's quiet listeners see the same sky)
                break;
            }
            case 'oprats': {                                      // the operator sets a swarm of rats on one visitor (id = null: send them away)
                if (!me.op || this.pvpOn) return;
                const target = typeof m.id === 'number' ? this.players.get(m.id) : null;
                this.rats = target && target.name ? { id: m.id, n: Math.max(1, Math.min(40, Math.round(Number(m.n) || 24))), seed: (Math.random() * 4294967295) >>> 0 } : null;
                const msg = this.rats ? { t: 'rats', ...this.rats } : { t: 'rats', id: null };
                this.#broadcast(msg);
                try { conn.send(JSON.stringify(msg)); } catch { /* gone */ }
                break;
            }
            case 'optally': {                                     // the operator asks how the AI Notice votes stand
                if (!me.op || !this.getTally) return;
                Promise.resolve(this.getTally()).then(c => { try { conn.send(JSON.stringify({ t: 'optally', ...c })); } catch { /* gone */ } }).catch(() => {});
                break;
            }
            case 'opsay': {                                       // the operator says something to everyone
                if (!me.op || this.pvpOn || typeof m.text !== 'string') return;
                const text = m.text.replace(/\s+/g, ' ').trim().slice(0, 140); if (!text) return;
                this.#broadcast({ t: 'opsay', text });
                try { conn.send(JSON.stringify({ t: 'opsay', text })); } catch { /* gone */ }
                break;
            }
            case 'react': {                                                                    // a little face over your head: 0 happy, 1 angry, 2 laughing
                const k = m.k, t = this.now();
                if (!Number.isInteger(k) || k < 0 || k > 2 || t - (me.reactAt ?? -1e9) < 400) return;
                me.reactAt = t;
                return this.#broadcast({ t: 'react', id: conn.id, k }, conn.id);
            }
            case 'fishstart': return this.#fishStart();
            case 'fishhit': return this.#fishHit(conn, me, m);
            case 'claim': return this.#claim(conn, m);
            case 'objs': return this.#objs(conn, m);
            case 'rest': return this.#rest(conn, m);
            case 'reset': {
                // (optionally only for a run of object numbers: the Jenga tower and the other objects are reset separately)
                const ranged = Number.isInteger(m.lo) && Number.isInteger(m.hi) && m.lo >= 0 && m.hi >= m.lo && m.hi < LIMITS.maxObjects;
                if (ranged) {
                    for (const i of [...this.owners.keys()]) if (i >= m.lo && i <= m.hi) this.owners.delete(i);
                    for (const i of [...this.rests.keys()]) if (i >= m.lo && i <= m.hi) this.rests.delete(i);
                } else { this.owners.clear(); this.rests.clear(); }
                this.#changed();
                this.#broadcast(ranged ? { t: 'reset', lo: m.lo, hi: m.hi, jenga: m.jenga === true } : { t: 'reset' }, conn.id);
                break;
            }
        }
    }

    #fishMsg(f, left) {
        return { t: 'fish', op: 'start', id: f.id, seed: f.seed, left, claimed: [...f.claimed], scores: [...f.scores].map(([id, e]) => ({ id, name: e.name, score: e.score })) };
    }
    #fishStart() {                                                                          // somebody shot the bullseye
        const t = this.now();
        if (this.fish || t < this.fishFreeAt) return;
        this.fish = { id: ++this.fishId, seed: Math.floor(Math.random() * 1e9), start: t, claimed: new Set(), scores: new Map() };
        this.#broadcast(this.#fishMsg(this.fish, FISH.durMs));
    }
    #fishHit(conn, me, m) {
        const f = this.fish, t = this.now();
        if (!f || !Number.isInteger(m.i) || m.i < 0 || m.i > 120 || !Number.isInteger(m.v) || m.v < 1 || m.v > 5) return;
        if (f.claimed.has(m.i) || m.i * FISH.gap > (t - f.start) / 1000 + 2) return;       // already shot, or it can't be out yet
        f.claimed.add(m.i);
        const e = f.scores.get(conn.id) ?? { name: me.name, score: 0 }; e.score += m.v; e.name = me.name; f.scores.set(conn.id, e);
        this.#broadcast({ t: 'fish', op: 'hit', id: f.id, i: m.i, v: m.v, by: conn.id, name: e.name, score: e.score });
    }
    fishTick() {                                                                            // (the host calls this: ends the round when its time is up)
        const f = this.fish, t = this.now();
        if (!f || t - f.start < FISH.durMs) return;
        this.fish = null; this.fishFreeAt = t + 4000;
        const scores = [...f.scores].map(([id, e]) => ({ id, name: e.name, score: e.score })).sort((a, b) => b.score - a.score);
        this.#broadcast({ t: 'fish', op: 'end', id: f.id, scores });
    }
    fishMsLeft() { return this.fish ? Math.max(0, FISH.durMs - (this.now() - this.fish.start)) : null; }

    sweepIdle() { this.#sweep(this.now()); }          // (the host calls this on a timer, so a silent connection is let go even when nobody else is sending)

    #sweep(t) {
        for (const p of [...this.players.values()]) {
            if (p.conn.id === undefined || t - p.seen < LIMITS.idleKickMs) continue;
            try { p.conn.close(); } catch { /* already gone */ }
            this.disconnect(p.conn);
        }
    }

    #spud(conn, me, m) {                                      // egg hot potato: one egg, passed by throwing; a fuse nobody can see; it cracks over whoever has it
        const t = this.now(), S = this.spud;
        if (m.op === 'start') {
            if (S || this.pvpOn) return;
            const who = [...this.players.entries()].filter(([, p]) => p.name);
            if (who.length < 2) { try { conn.send(JSON.stringify({ t: 'spud', op: 'no', why: 'need' })); } catch { /* gone */ } return; }
            if (t - this.spudLast < 8000) return;
            const holder = who[Math.floor(Math.random() * who.length)][0];
            this.spud = { holder, endsAt: t + 14000 + Math.random() * 14000 };
            this.#broadcast({ t: 'spud', op: 'start', id: holder, by: conn.id });
        } else if (m.op === 'pass') {
            if (!S || S.holder !== conn.id || !Number.isInteger(m.to) || m.to === conn.id) return;
            const to = this.players.get(m.to); if (!to || !to.name) return;
            S.holder = m.to;
            this.#broadcast({ t: 'spud', op: 'pass', from: conn.id, to: m.to });
        }
    }

    #hello(conn, me, m) {
        if (me.name) return;
        if ([...this.players.values()].filter(p => !p.spy).length > LIMITS.maxPlayers) {
            conn.send(JSON.stringify({ t: 'full' }));
            setTimeout(() => conn.close(), 50);
            this.players.delete(conn.id);
            return;
        }
        const wanted = cleanName(m.name, `Guest ${conn.id}`);
        if (isBadName(wanted)) { conn.send(JSON.stringify({ t: 'taken', name: wanted, bad: true })); return; }
        if (this.#nameTaken(wanted, conn.id)) { conn.send(JSON.stringify({ t: 'taken', name: wanted })); return; }      // somebody here already has it: the page asks for another and says hello again
        me.name = wanted;
        const players = [];
        for (const [id, p] of this.players) if (id !== conn.id && p.name) players.push({ id, name: p.name, pose: p.pose, tie: p.tie ?? -1, head: p.head ?? -1, prof: p.prof ?? null, conga: p.conga ?? null });
        const owned = [];
        for (const [i, o] of this.owners) owned.push({ i, id: o.id, tf: o.tf });
        conn.send(JSON.stringify({ t: 'welcome', sky: this.sky ?? null, rats: this.rats ?? null, spud: this.spud ? { id: this.spud.holder } : null, haunt: this.haunt && this.haunt.until > this.now() ? this.haunt.until - this.now() : 0, parade: this.parade?.id ?? null, id: conn.id, name: me.name, wall: this.wall(), players, rests: [...this.rests].map(([i, tf]) => [i, ...tf]), owned }));
        this.#broadcast({ t: 'join', id: conn.id, name: me.name }, conn.id);
        if (this.fish) conn.send(JSON.stringify(this.#fishMsg(this.fish, this.fishMsLeft())));      // joined while a fish round is on
        if (this.pvpOn && this.pvp) { conn.send(JSON.stringify({ t: 'pvp', op: 'board', board: this.topBoard() })); this.#pvpSend(); conn.send(JSON.stringify({ t: 'pvp', op: 'items', list: [...this.items.values()].map(i => ({ iid: i.iid, kind: i.kind, p: i.p, age: this.now() - i.born })) })); }      // (everyone gets the state, so the newcomer's hearts show at once)
        if (this.potatoOn) this.potatoGame.join(conn);
    }

    #nameTaken(name, exceptId) {                                          // is somebody else in this room using this name? (a connection gone quiet for a few seconds doesn't count: that is usually you, coming back)
        const key = name.toLowerCase(), t = this.now();
        for (const [id, p] of this.players) if (id !== exceptId && p.name && p.name.toLowerCase() === key && t - p.seen < 4000) return true;
        return false;
    }

    wall() { return [...this.photos.values()].map(p => ({ id: p.id, name: p.name, slot: p.slot, ts: p.ts })); }
    photo(id) { return this.photos.get(id) ?? null; }

    // Someone hangs a photo on the wall. The picture itself is kept here and fetched by everyone over plain HTTP.
    #photo(conn, me, m) {
        const t = this.now();
        if (typeof m.data !== 'string' || m.data.length > LIMITS.maxPhotoChars || !m.data.startsWith('data:image/jpeg;base64,') || !/^[A-Za-z0-9+/=]+$/.test(m.data.slice(23, 400))) return;
        if (me.lastPhoto && t - me.lastPhoto < LIMITS.photoEveryMs) { conn.send(JSON.stringify({ t: 'wallno', why: 'wait' })); return; }
        me.lastPhoto = t;
        const id = Array.from({ length: 12 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
        const used = new Set([...this.photos.values()].map(p => p.slot));
        const dropped = [];
        let slot = -1;
        for (let i = 0; i < LIMITS.maxPhotos; i++) if (!used.has(i)) { slot = i; break; }
        if (slot < 0) {                                           // the wall is full: the oldest photo makes room
            const oldest = [...this.photos.values()].sort((a, b) => a.ts - b.ts)[0];
            slot = oldest.slot; dropped.push(oldest.id); this.photos.delete(oldest.id);
        }
        const p = { id, name: me.name, slot, ts: Date.now(), data: m.data };
        this.photos.set(id, p);
        this.onPhotos?.(p, dropped);
        const text = JSON.stringify({ t: 'wall', add: { id, name: p.name, slot, ts: p.ts }, drop: dropped });
        for (const q of this.players.values()) if (q.name) { try { q.conn.send(text); } catch { /* gone */ } }
    }

    // A thrown ball or a shot arrow: relayed so everyone sees it fly. [kind, px,py,pz, vx,vy,vz]
    #toss(conn, m) {
        if (!['ball', 'arrow'].includes(m.k) || !vec(m.p, 3, 1e4) || !vec(m.v, 3, 500)) return;
        this.#broadcast({ t: 'toss', id: conn.id, k: m.k, p: m.p, v: m.v }, conn.id);
        if (m.k === 'arrow') {
            const text = JSON.stringify({ t: 'toss', id: -1, k: 'arrow', p: m.p, v: m.v });
            for (const q of this.players.values()) if (q.spy && !q.name) { try { q.conn.send(text); } catch { /* gone */ } }
        }
    }

    // "I was hit": sent by the player who got hit; goes to the one who threw it (for a little feedback) and everyone else (for a splat).
    #hit(conn, m) {
        if (!vec(m.p, 3, 1e4) || !['ball', 'arrow'].includes(m.k)) return;
        this.#broadcast({ t: 'hit', id: conn.id, k: m.k, p: m.p }, conn.id);
        if (this.pvpOn && this.pvp?.phase === 'game') this.#pvpHit(conn, m);
    }

    /* ------------------------------------------------------------ the PvP arena */
    enablePvp() { this.pvpOn = true; if (!this.pvp && this.players.size) this.#pvpStart(); }
    pvpMsLeft() {                                                         // time until something happens (a round ends, somebody comes back)
        if (!this.pvpOn || !this.pvp) return null;
        let t = this.pvp.until;
        if (this.pvp.phase === 'game' && this.pvp.nextItemAt && this.pvp.nextItemAt < t) t = this.pvp.nextItemAt;
        for (const p of this.players.values()) if (p.bombUntil && p.bombUntil < t) t = p.bombUntil;
        for (const r of this.raids.values()) if (r.wavesLeft > 0 && r.nextAt && r.nextAt < t) t = r.nextAt;
        for (const p of this.players.values()) if (p.deadUntil && p.deadUntil < t) t = p.deadUntil;
        return Math.max(0, t - this.now());
    }
    topBoard() { return this.board.slice(0, PVP.boardShown); }
    #pvpScores() {
        return [...this.players.entries()].filter(([, p]) => p.name).map(([id, p]) => ({ id, name: p.name, kills: p.kills, deaths: p.deaths })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    }
    #pvpState() {
        const t = this.now();
        return { t: 'pvp', op: 'state', phase: this.pvp.phase, round: this.pvp.round, left: Math.max(0, this.pvp.until - t),
            players: [...this.players.entries()].filter(([, p]) => p.name).map(([id, p]) => ({ id, h: p.hearts, k: p.kills, d: p.deaths, dead: p.deadUntil ? Math.max(1, p.deadUntil - t) : 0, tr: p.triple ? 1 : 0, um: p.umbrella ? 1 : 0, bm: p.bombUntil ? Math.max(1, p.bombUntil - t) : 0 })) };
    }
    #pvpSend(to) {
        if (!this.pvp) return;
        const text = JSON.stringify(this.#pvpState());
        if (to) { try { to.send(text); } catch { /* gone */ } } else for (const p of this.players.values()) if (p.name) { try { p.conn.send(text); } catch { /* gone */ } }
    }
    #pvpStart() {
        this.pvp = { phase: 'game', until: this.now() + PVP.gameMs, round: ++this.pvpRound };
        for (const p of this.players.values()) { p.hearts = PVP.hearts; p.kills = 0; p.deaths = 0; p.deadUntil = 0; p.dmg.clear(); this.#strip(p); }
        this.items.clear(); this.heads.clear(); this.raids.clear(); this.spawned = {}; this.pvp.nextItemAt = this.now() + PVP.items.firstMs;
        this.#broadcast({ t: 'pvp', op: 'start', round: this.pvp.round, left: PVP.gameMs });
        this.#pvpSend();
    }
    #pvpEnd() {
        const scores = this.#pvpScores();
        const best = scores.length ? scores[0].kills : 0;
        const winners = best > 0 ? scores.filter(s => s.kills === best) : [];
        for (const w of winners) {
            const e = this.board.find(b => b.name === w.name);
            if (e) e.wins++; else this.board.push({ name: w.name, wins: 1 });
        }
        if (winners.length) {
            this.board.sort((a, b) => b.wins - a.wins);                       // (a stable sort: whoever got there first stays ahead on a tie)
            this.board.length = Math.min(this.board.length, PVP.boardKept);
            this.onBoard?.(this.board);
        }
        for (const p of this.players.values()) { p.deadUntil = 0; this.#strip(p); }
        this.items.clear(); this.heads.clear(); this.raids.clear();
        this.pvp = { phase: 'break', until: this.now() + PVP.breakMs, round: this.pvp.round };
        this.#broadcast({ t: 'pvp', op: 'end', round: this.pvp.round, left: PVP.breakMs, winners: winners.map(w => w.name), best, scores, board: this.topBoard() });
        this.#pvpSend();
    }
    pvpTick() {                                                           // (the host calls this often: ends rounds, brings people back)
        if (!this.pvpOn || !this.pvp) return;
        const t = this.now();
        let changed = false;
        if (this.pvp.phase === 'game') {
            for (const [id, p] of this.players) if (p.bombUntil && t >= p.bombUntil && p.name && !p.deadUntil) this.#pvpBoom(id);
            for (const it of [...this.items.values()]) if (t - it.born > PVP.items.lifeMs) { this.items.delete(it.iid); this.#broadcast({ t: 'pvp', op: 'gone', iid: it.iid, by: -1 }); }
            if (this.pvp.nextItemAt && t >= this.pvp.nextItemAt) this.#pvpDrop();
            for (const [rid, r] of this.raids) if (r.wavesLeft > 0 && r.nextAt && t >= r.nextAt) this.#raidWave(rid);
        }
        for (const [id, p] of this.players) if (p.deadUntil && t >= p.deadUntil) {
            p.deadUntil = 0; p.hearts = PVP.hearts; p.dmg.clear(); changed = true;
            this.#broadcast({ t: 'pvp', op: 'respawn', id });
        }
        if (t >= this.pvp.until) { if (this.pvp.phase === 'game') this.#pvpEnd(); else this.#pvpStart(); return; }
        if (changed) this.#pvpSend();
    }
    #strip(p) { p.triple = false; p.umbrella = false; p.bombUntil = 0; }                // (what you picked up is lost when you die)
    #newHead() { const hid = ++this.headSeq; this.heads.add(hid); if (this.heads.size > 80) this.heads.delete(this.heads.values().next().value); return hid; }

    #pvpDrop() {                                                          // something falls from the sky
        const I = PVP.items, t = this.now();
        this.pvp.nextItemAt = t + I.everyMs[0] + Math.random() * (I.everyMs[1] - I.everyMs[0]);
        if (this.items.size >= I.max || !this.players.size) return;
        const kinds = Object.keys(I.weights).filter(k => (this.spawned[k] ?? 0) < PVP.caps[k]);         // (kinds that have not used up their share of this round)
        if (!kinds.length) return;
        let r = Math.random() * kinds.reduce((a, k) => a + I.weights[k], 0), kind = kinds[kinds.length - 1];
        for (const k of kinds) if ((r -= I.weights[k]) < 0) { kind = k; break; }
        this.spawned[kind] = (this.spawned[kind] ?? 0) + 1;
        const taken = new Set([...this.items.values()].map(i => i.spot));
        const free = PVP_SPOTS.map((_, i) => i).filter(i => !taken.has(i));
        if (!free.length) return;
        const spot = free[Math.floor(Math.random() * free.length)];
        const it = { iid: ++this.itemSeq, kind, spot, p: PVP_SPOTS[spot], born: t };
        this.items.set(it.iid, it);
        this.#broadcast({ t: 'pvp', op: 'item', iid: it.iid, kind, p: it.p, age: 0 });
    }
    #pvpPick(conn, m) {                                                   // "I touched it"
        const me = this.players.get(conn.id), it = this.items.get(m.iid);
        if (!me || !it || !this.pvp || this.pvp.phase !== 'game' || me.deadUntil) return;
        const pp = me.pose?.p;
        if (pp && (Math.hypot(pp[0] - it.p[0], pp[2] - it.p[2]) > PVP.items.pickRange || Math.abs(pp[1] - it.p[1]) > 7)) return;      // (too far away: the claim is ignored)
        if (it.kind === 'airraid') {                                  // the air raid goes off straight away (and nobody is safe from it, the one who called it included)
            this.items.delete(it.iid);
            this.#broadcast({ t: 'pvp', op: 'gone', iid: it.iid, by: conn.id, kind: it.kind });
            this.#pvpRaid(conn);
            return;
        }
        if ((it.kind === 'triple' && me.triple) || (it.kind === 'umbrella' && me.umbrella) || (it.kind === 'bomb' && me.bombUntil)) return;      // (you already have one)
        if (it.kind === 'triple') me.triple = true; else if (it.kind === 'umbrella') me.umbrella = true; else me.bombUntil = this.now() + PVP.bombMs;
        this.items.delete(it.iid);
        this.#broadcast({ t: 'pvp', op: 'gone', iid: it.iid, by: conn.id, kind: it.kind });
        this.#pvpSend();
    }
    #pvpEat(conn, m) {                                                    // eat a dropped head: half a heart back
        const me = this.players.get(conn.id);
        if (!me || !this.pvp || me.deadUntil || !this.heads.has(m.hid) || me.hearts >= PVP.hearts) return;
        this.heads.delete(m.hid);
        me.hearts = Math.min(PVP.hearts, me.hearts + PVP.eatHearts);
        this.#broadcast({ t: 'pvp', op: 'eaten', hid: m.hid, by: conn.id });
        this.#pvpSend();
    }
    #pvpBoom(id) {                                                        // the sparkling head goes off: everybody close by loses hearts, and the bomber dies. The bomber is credited for the others; their own death is no point.
        const me = this.players.get(id), t = this.now(), at = me?.pose?.p;
        if (!me) return;
        me.bombUntil = 0;
        this.#broadcast({ t: 'pvp', op: 'boom', id, p: at ?? [0, 0, 0], r: PVP.boomRadius });
        const die = (p, pid) => {
            p.hearts = 0; p.deadUntil = t + PVP.respawnMs; p.deaths++; this.#strip(p);
            const credit = pid !== id;                                    // (whoever picked up the sparkle bomb gets the point for everybody it takes out; their own death is no point for anyone)
            if (credit) me.kills++;
            this.#broadcast({ t: 'pvp', op: 'kill', by: credit ? id : -1, id: pid, byName: credit ? me.name : '', name: p.name, boom: true, hid: this.#newHead() });
        };
        if (at) for (const [pid, p] of this.players) {
            if (pid === id || !p.name || p.deadUntil || !p.pose) continue;
            if (Math.hypot(p.pose.p[0] - at[0], p.pose.p[1] - at[1], p.pose.p[2] - at[2]) > PVP.boomRadius) continue;
            p.hearts = Math.max(0, p.hearts - PVP.boomHearts);
            if (p.hearts === 0) die(p, pid);
        }
        die(me, id);
        this.#pvpSend();
    }

    #creditFor(me, meId) {                                                // who gets the point when something other than a player kills you: most damage this life, on a tie the most recent hit
        let best = null, bestId = -1;
        for (const [id, d] of me.dmg) {
            const who = this.players.get(id);
            if (!who || !who.name || id === meId) continue;
            if (!best || d.n > best.n || (d.n === best.n && d.last > best.last)) { best = d; bestId = id; }
        }
        return best ? bestId : -1;
    }
    #pvpRunover() {                                                       // a sparkling head that touches somebody kills them outright (the point goes to whoever picked the bomb up)
        const t = this.now(); let any = false;
        for (const [bid, b] of this.players) {
            if (!b.name || b.deadUntil || t >= b.bombUntil || !b.pose) continue;
            for (const [vid, v] of this.players) {
                if (vid === bid || !v.name || v.deadUntil || !v.pose) continue;
                if (Math.hypot(v.pose.p[0] - b.pose.p[0], v.pose.p[2] - b.pose.p[2]) > PVP.runoverR || Math.abs(v.pose.p[1] - b.pose.p[1]) > 1.6) continue;
                v.hearts = 0; v.deadUntil = t + PVP.respawnMs; v.deaths++; this.#strip(v); any = true; b.kills++;
                this.#broadcast({ t: 'pvp', op: 'kill', by: bid, id: vid, byName: b.name, name: v.name, boom: true, runover: true, hid: this.#newHead() });
            }
        }
        if (any) this.#pvpSend();
    }
    #pvpRaid(conn) {                                                      // the air raid: mortars come in waves, each wave aimed at where people are by then
        const R = PVP.raid, rid = ++this.raidSeq, t = this.now();
        this.raids.set(rid, { until: t + (R.waves - 1) * R.waveGapMs + 1600 + R.flightMs + 4000, hit: new Set(), n: 0, wavesLeft: R.waves, nextAt: t, by: conn.id });
        if (this.raids.size > 12) this.raids.delete(this.raids.keys().next().value);
        this.#raidWave(rid);
    }
    #raidWave(rid) {
        const raid = this.raids.get(rid), R = PVP.raid; if (!raid || raid.wavesLeft <= 0) return;
        raid.wavesLeft--; raid.nextAt = raid.wavesLeft > 0 ? this.now() + R.waveGapMs : 0;
        const N = R.perWave, F = R.flightMs / 1000, targets = [];
        for (const p of this.players.values()) if (p.name && !p.deadUntil && p.pose?.p) targets.push([p.pose.p[0] + (Math.random() - 0.5) * 5, p.pose.p[1] - 1.6, p.pose.p[2] + (Math.random() - 0.5) * 5]);
        targets.sort(() => Math.random() - 0.5); targets.length = Math.min(targets.length, N - 1);      // (always at least one lands somewhere random)
        while (targets.length < N) targets.push([...PVP_SPOTS[Math.floor(Math.random() * PVP_SPOTS.length)]]);
        const rd = x => Math.round(x * 10) / 10, first = raid.n;
        const shells = targets.map((T, k) => {
            const a = Math.random() * 6.283, rad = 28 + Math.random() * 24, O = [T[0] + Math.cos(a) * rad, T[1] + 60 + Math.random() * 12, T[2] + Math.sin(a) * rad];
            return { n: first + k, delay: Math.round(k / N * 1600 + Math.random() * 250), o: O.map(rd), v: [rd((T[0] - O[0]) / F), rd((T[1] - O[1] + 0.5 * 9.81 * F * F) / F), rd((T[2] - O[2]) / F)] };
        });
        raid.n += shells.length;
        this.#broadcast({ t: 'pvp', op: 'raid', rid, by: raid.by, first: first === 0, shells });
    }
    #pvpRaidHit(conn, m) {                                                // the player under a mortar says so (cover and umbrellas were checked where they stand); the server keeps count
        const me = this.players.get(conn.id), t = this.now(), raid = this.raids.get(m.rid);
        if (!me || !me.name || !raid || !this.pvp || this.pvp.phase !== 'game' || me.deadUntil || me.umbrella || t > raid.until) return;
        if (!Number.isInteger(m.n) || m.n < 0 || m.n >= raid.n) return;
        const key = conn.id + ':' + m.n; if (raid.hit.has(key)) return; raid.hit.add(key);
        me.hearts = Math.max(0, me.hearts - PVP.raid.hearts);
        if (me.hearts === 0) {
            const by0 = raid.by !== conn.id && this.players.get(raid.by)?.name ? raid.by : -1, by = by0, hitter = by >= 0 ? this.players.get(by) : null;      // (the point goes to whoever called the raid; dying to your own raid is no point)
            me.deadUntil = t + PVP.respawnMs; me.deaths++; this.#strip(me); if (hitter) hitter.kills++;
            this.#broadcast({ t: 'pvp', op: 'kill', by, id: conn.id, byName: hitter?.name ?? '', name: me.name, raid: true, hid: this.#newHead() });
        }
        this.#pvpSend();
    }

    #pvpFall(conn) {                                                      // somebody fell off the map and was sent back: that is a death, and the point goes to whoever hurt them most
        const me = this.players.get(conn.id), t = this.now();
        if (!me || !this.pvp || this.pvp.phase !== 'game' || me.deadUntil) return;
        let best = null, bestId = -1;
        for (const [id, d] of me.dmg) {                                   // (most damage; on a tie, the most recent hit)
            const who = this.players.get(id);
            if (!who || !who.name || id === conn.id) continue;
            if (!best || d.n > best.n || (d.n === best.n && d.last > best.last)) { best = d; bestId = id; }
        }
        me.hearts = 0; me.deadUntil = t + PVP.respawnMs; me.deaths++; this.#strip(me);
        const hitter = best ? this.players.get(bestId) : null;
        if (hitter) hitter.kills++;
        this.#broadcast({ t: 'pvp', op: 'kill', by: hitter ? bestId : -1, id: conn.id, byName: hitter?.name ?? '', name: me.name, fall: true });
        this.#pvpSend();
    }
    #pvpHit(conn, m) {                                                    // the player who was hit says who threw it
        const me = this.players.get(conn.id), t = this.now();
        if (!me || me.deadUntil || t - me.lastLoss < PVP.hitGapMs) return;
        const by = Number.isInteger(m.by) ? m.by : -1;
        const hitter = by !== conn.id ? this.players.get(by) : null;
        if (!hitter || !hitter.name) return;                              // only a hit from another player counts
        me.lastLoss = t;
        me.hearts = Math.max(0, me.hearts - 1);
        const d = me.dmg.get(by) ?? { n: 0, last: 0 }; d.n++; d.last = t; me.dmg.set(by, d);          // (who has hurt me this life, how much, and when last)
        if (me.hearts === 0) {
            me.deadUntil = t + PVP.respawnMs; me.deaths++; hitter.kills++; this.#strip(me);
            this.#broadcast({ t: 'pvp', op: 'kill', by, id: conn.id, byName: hitter.name, name: me.name, hid: this.#newHead() });
        }
        this.#pvpSend();
    }

    // A player starts moving an object (grabs it, shoves it, or knocks it with something they moved).
    #claim(conn, m) {
        const i = m.i;
        if (!Number.isInteger(i) || i < 0 || i >= LIMITS.maxObjects) return;
        const cur = this.owners.get(i), t = this.now();
        const free = !cur || cur.id === conn.id || !this.players.has(cur.id) || t - cur.last > LIMITS.ownerTimeoutMs;
        if (free || m.force === true) {
            if (cur && cur.id !== conn.id) this.players.get(cur.id)?.conn.send(JSON.stringify({ t: 'own', i, id: conn.id, tf: cur.tf }));
            this.owners.set(i, { id: conn.id, last: t, tf: cur ? cur.tf : (this.rests.get(i) ?? null) });
            this.#broadcast({ t: 'own', i, id: conn.id }, conn.id);
        } else {
            conn.send(JSON.stringify({ t: 'own', i, id: cur.id, tf: cur.tf }));      // someone else got there first: follow them
        }
    }

    // Positions of objects the sender is driving: [[i, px,py,pz, qx,qy,qz,qw], ...]
    #objs(conn, m) {
        if (!Array.isArray(m.list) || m.list.length > 64) return;
        const t = this.now(), out = [];
        for (const e of m.list) {
            if (!Array.isArray(e) || e.length !== 8 || !Number.isInteger(e[0]) || e[0] < 0 || e[0] >= LIMITS.maxObjects || !e.slice(1).every(x => finite(x, 1e4))) continue;
            const o = this.owners.get(e[0]);
            if (!o || o.id !== conn.id) continue;                // only the one driving an object may move it
            o.last = t; o.tf = e.slice(1);
            out.push(e);
        }
        if (out.length) this.#broadcast({ t: 'objs', list: out }, conn.id);
    }

    // The sender's objects have come to rest where they are now: remember that, and let go of them.
    #rest(conn, m) {
        if (!Array.isArray(m.list) || m.list.length > 64) return;
        const out = [];
        for (const e of m.list) {
            if (!Array.isArray(e) || e.length !== 8 || !Number.isInteger(e[0]) || e[0] < 0 || e[0] >= LIMITS.maxObjects || !e.slice(1).every(x => finite(x, 1e4))) continue;
            const o = this.owners.get(e[0]);
            if (o && o.id !== conn.id && this.now() - o.last <= LIMITS.ownerTimeoutMs) continue;
            this.owners.delete(e[0]);
            this.rests.set(e[0], e.slice(1));
            out.push(e);
        }
        if (out.length) { this.#changed(); this.#broadcast({ t: 'rest', list: out }, conn.id); }
    }

    #broadcast(obj, exceptId) {
        const text = JSON.stringify(obj);
        for (const [id, p] of this.players) if (id !== exceptId && p.name) { try { p.conn.send(text); } catch { /* that player has gone */ } }
    }

    #changed() { this.onRestsChanged?.(Object.fromEntries(this.rests)); }
}
