/* A plain Node version of the same room, for trying things on your own computer without Cloudflare:
       npm install   (once)      npm run local      then add ?mp=ws://localhost:8787 to the page address */
import { WebSocketServer } from 'ws';
import { RoomLogic } from './room-logic.js';

const PORT = Number(process.env.PORT || 8787);
const rooms = new Map();
const wss = new WebSocketServer({ port: PORT });
wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/ws\/([a-z]+)$/);
    if (!m) return ws.close();
    const code = (url.searchParams.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    const key = `${m[1]}:${code || 'public'}`;
    if (!rooms.has(key)) rooms.set(key, new RoomLogic());
    const logic = rooms.get(key);
    const conn = { send: t => ws.send(t), close: () => ws.close() };
    logic.connect(conn);
    ws.on('message', d => logic.message(conn, d.toString()));
    ws.on('close', () => logic.disconnect(conn));
    ws.on('error', () => logic.disconnect(conn));
});
console.log(`multiplayer dev server on ws://localhost:${PORT}`);
