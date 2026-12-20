/* Cloudflare Worker: one Durable Object per room ("room" / "museum", optionally with a private room code).
   Visitors connect with:  wss://<your-worker>.workers.dev/ws/<world>?room=<optional code>  */
import { RoomLogic } from './room-logic.js';

const WORLDS = new Set(['room', 'museum']);

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const code0 = (url.searchParams.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
        if (url.pathname === '/census') {                                                  // who is online in every room: bedroom, museum and the PvP arena
            const ask = async (world, code) => { try { const r = await env.ROOMS.get(env.ROOMS.idFromName(`${world}:${code || 'public'}`)).fetch(new Request(`https://room/census${code ? `?room=${code}` : ''}`)); return await r.json(); } catch { return []; } };
            const [room, museum, pvp] = await Promise.all([ask('room', ''), ask('museum', ''), ask('museum', 'pvp')]);
            return new Response(JSON.stringify({ room, museum, pvp }), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
        }
        const pm = url.pathname.match(/^\/photo\/([a-z]+)\/([a-f0-9]{8,32})$/);          // a photo from the wall (a plain picture, fetched by the page)
        if (pm && WORLDS.has(pm[1])) return env.ROOMS.get(env.ROOMS.idFromName(`${pm[1]}:${code0 || 'public'}`)).fetch(request);
        const m = url.pathname.match(/^\/ws\/([a-z]+)$/);
        if (!m || !WORLDS.has(m[1])) return new Response('Everything Burger multiplayer server. Nothing to see here.', { status: 200 });
        if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });

        // Only your own site may connect (ALLOWED_ORIGINS is set in wrangler.toml; empty = anyone).
        const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
        const origin = request.headers.get('Origin') || '';
        if (allowed.length && !allowed.includes(origin)) return new Response('Origin not allowed', { status: 403 });

        const code = (url.searchParams.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
        const name = `${m[1]}:${code || 'public'}`;
        return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request);
    },
};

export class Room {
    constructor(state, env) {
        this.state = state;
        this.logic = null;
        this.saveTimer = null;
        // Load the remembered object positions before accepting anyone.
        this.ready = state.blockConcurrencyWhile(async () => {
            const rests = (await state.storage.get('rests')) || {};
            const photos = [...(await state.storage.list({ prefix: 'photo:' })).values()];
            const board = (await state.storage.get('board')) || [];
            this.logic = new RoomLogic({
                rests, photos, board, operatorKey: env.OPERATOR_KEY,
                onBoard: b => state.storage.put('board', b).catch(() => {}),
                onRestsChanged: r => this.#save(r),
                onPhotos: (added, dropped) => {                 // each photo is stored on its own (one value per picture)
                    state.storage.put(`photo:${added.id}`, added).catch(() => {});
                    for (const id of dropped) state.storage.delete(`photo:${id}`).catch(() => {});
                },
            });
        });
    }

    #save(rests) {                                        // saved a moment after the last change, not on every one
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.state.storage.put('rests', rests).catch(() => {}), 2000);
    }

    #nextAlarm() {                                        // every 20 s, or sooner when a fish round is about to end
        if (this.logic.size <= 0) return;
        const left = this.logic.fishMsLeft(), pv = this.logic.pvpMsLeft(), sp = this.logic.spudMsLeft(), po = this.logic.potatoMsLeft();
        const wait = Math.min(left == null ? 20000 : Math.min(20000, left + 100), pv == null ? 20000 : pv + 100, sp == null ? 20000 : sp + 100, po == null ? 20000 : po + 100);
        return this.state.storage.setAlarm(Date.now() + wait).catch(() => {});
    }

    async alarm() {                                       // every 20 s while anyone is here: let go of connections that have gone quiet
        await this.ready;
        this.logic.sweepIdle();
        this.logic.fishTick();
        this.logic.pvpTick();
        this.logic.spudTick();
        this.logic.potatoTick();
        this.#nextAlarm();
    }

    async fetch(request) {
        await this.ready;
        if (new URL(request.url).pathname === '/census') return new Response(JSON.stringify(this.logic.census()), { headers: { 'Content-Type': 'application/json' } });
        const pm = new URL(request.url).pathname.match(/^\/photo\/[a-z]+\/([a-f0-9]{8,32})$/);
        if (pm) {
            const p = this.logic.photo(pm[1]);
            const cors = { 'Access-Control-Allow-Origin': '*' };
            if (!p) return new Response('That photo is gone', { status: 404, headers: cors });
            const bytes = Uint8Array.from(atob(p.data.slice(23)), c => c.charCodeAt(0));
            return new Response(bytes, { headers: { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
        }
        const room = (new URL(request.url).searchParams.get('room') || '').toLowerCase();
        if (room === 'potato' || room.startsWith('potato-')) this.logic.enablePotato();
        if (room === 'pvp' || room.startsWith('pvp-')) this.logic.enablePvp();            // the PvP arena is the room called "pvp"
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        server.accept();
        const conn = { send: t => server.send(t), close: () => { try { server.close(1000, 'bye'); } catch { /* already closed */ } } };
        this.logic.connect(conn);
        this.state.storage.setAlarm(Date.now() + 20000).catch(() => {});          // start checking for silent connections
        server.addEventListener('message', e => {
            const had = this.logic.fishMsLeft() != null, hadPvp = this.logic.pvpMsLeft() != null, hadSpud = this.logic.spudMsLeft() != null, hadPot = this.logic.potatoMsLeft() != null;
            this.logic.message(conn, typeof e.data === 'string' ? e.data : '');
            if ((!had && this.logic.fishMsLeft() != null) || (!hadPvp && this.logic.pvpMsLeft() != null) || (!hadSpud && this.logic.spudMsLeft() != null) || (!hadPot && this.logic.potatoMsLeft() != null)) this.#nextAlarm();                // a round just started: wake up when it ends
        });
        const gone = () => this.logic.disconnect(conn);
        server.addEventListener('close', gone);
        server.addEventListener('error', gone);
        return new Response(null, { status: 101, webSocket: client });
    }
}
