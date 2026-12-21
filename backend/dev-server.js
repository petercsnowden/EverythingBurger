/* A plain Node version of the same room, for trying things on your own computer without Cloudflare:
       npm install   (once)      npm run local      then add ?mp=ws://localhost:8787 to the page address */
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { RoomLogic, PVP } from './room-logic.js';
import { POTATO } from './potato-logic.js';
import { Tally } from './tally.js';
const tally = new Tally();
if (process.env.POTATO_FUSE_MS) POTATO.fuseMs = Number(process.env.POTATO_FUSE_MS);      // (only for trying the game quickly)
if (process.env.POTATO_LOBBY_MS) POTATO.lobbyMs = Number(process.env.POTATO_LOBBY_MS);
if (process.env.PVP_GAME_MS) PVP.gameMs = Number(process.env.PVP_GAME_MS);      // (only for trying the arena quickly)
if (process.env.PVP_ITEM_MS) { PVP.items.firstMs = 1500; PVP.items.everyMs = [Number(process.env.PVP_ITEM_MS), Number(process.env.PVP_ITEM_MS)]; }
if (process.env.PVP_ONLY) for (const k of Object.keys(PVP.items.weights)) PVP.items.weights[k] = k === process.env.PVP_ONLY ? 1 : 0;       // (testing: only this kind falls)
if (process.env.PVP_BREAK_MS) PVP.breakMs = Number(process.env.PVP_BREAK_MS);

const PORT = Number(process.env.PORT || 8787);
const rooms = new Map();
const roomFor = (world, code) => {
    const key = `${world}:${code || 'public'}`;
    if (!rooms.has(key)) { const r = new RoomLogic({ operatorKey: process.env.OPERATOR_KEY, getTally: () => tally.counts() }); if (code === 'pvp' || code.startsWith('pvp-')) r.enablePvp(); if (code === 'potato' || code.startsWith('potato-')) r.enablePotato(); rooms.set(key, r); }
    return rooms.get(key);
};
// photos from the wall are plain pictures over HTTP, the same address shape the Cloudflare version uses
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/census') {
        const names = k => rooms.get(k)?.census() ?? [];
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ room: names('room:public'), museum: names('museum:public'), pvp: names('museum:pvp') }));
    }
    if (url.pathname === '/vote') {
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
        if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
        let body = ''; req.on('data', c => { body += c; }); req.on('end', () => { let b = null; try { b = JSON.parse(body); } catch { /* no */ } if (b) tally.vote(b.d, b.v); res.writeHead(b ? 204 : 400, cors); res.end(); });
        return;
    }
    const pm = url.pathname.match(/^\/photo\/([a-z]+)\/([a-f0-9]{8,32})$/);
    const p = pm && roomFor(pm[1], (url.searchParams.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24)).photo(pm[2]);
    if (!p) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end('gone'); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' });
    res.end(Buffer.from(p.data.slice(23), 'base64'));
});
setInterval(() => { for (const r of rooms.values()) { r.fishTick(); r.pvpTick(); r.spudTick(); r.potatoTick(); } }, 500);
const wss = new WebSocketServer({ server });
server.listen(PORT);
wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/ws\/([a-z]+)$/);
    if (!m) return ws.close();
    const code = (url.searchParams.get('room') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    const logic = roomFor(m[1], code);
    const conn = { send: t => ws.send(t), close: () => ws.close() };
    logic.connect(conn);
    ws.on('message', d => logic.message(conn, d.toString()));
    ws.on('close', () => logic.disconnect(conn));
    ws.on('error', () => logic.disconnect(conn));
});
console.log(`multiplayer dev server on ws://localhost:${PORT}`);
