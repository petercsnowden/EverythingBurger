/* Cloudflare Worker: one Durable Object per room ("room" / "museum", optionally with a private room code).
   Visitors connect with:  wss://<your-worker>.workers.dev/ws/<world>?room=<optional code>  */
import { RoomLogic } from './room-logic.js';

const WORLDS = new Set(['room', 'museum']);

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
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
            this.logic = new RoomLogic({ rests, onRestsChanged: r => this.#save(r) });
        });
    }

    #save(rests) {                                        // saved a moment after the last change, not on every one
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.state.storage.put('rests', rests).catch(() => {}), 2000);
    }

    async fetch() {
        await this.ready;
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        server.accept();
        const conn = { send: t => server.send(t), close: () => { try { server.close(1000, 'bye'); } catch { /* already closed */ } } };
        this.logic.connect(conn);
        server.addEventListener('message', e => this.logic.message(conn, typeof e.data === 'string' ? e.data : ''));
        const gone = () => this.logic.disconnect(conn);
        server.addEventListener('close', gone);
        server.addEventListener('error', gone);
        return new Response(null, { status: 101, webSocket: client });
    }
}
