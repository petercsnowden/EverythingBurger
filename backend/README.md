# Multiplayer server for Everything Burger

This is the small program that lets visitors see each other and share the chairs, bottles and blocks.
It runs on Cloudflare (nothing of yours has to stay switched on). Your site itself stays wherever it is now.

## Put it online (about 10 minutes, once)

1. Make a free account at https://dash.cloudflare.com
2. Install Node.js (https://nodejs.org) if you don't have it.
3. Open a terminal **in this folder** (`multiplayer-server`) and run:
   ```
   npm install
   npx wrangler login
   ```
4. Open `wrangler.toml` and put your real website address in `ALLOWED_ORIGINS`, for example
   `ALLOWED_ORIGINS = "https://www.example.com"` (several are fine, separated by commas; no slash at the end).
   Only pages on those sites will be allowed to connect.
5. Deploy:
   ```
   npx wrangler deploy
   ```
   It prints an address like `https://everything-burger-multiplayer.YOURNAME.workers.dev`.
6. In `multiplayer.js` (next to `3d.js`) set `url` to the same address but starting with `wss://`:
   ```js
   url: 'wss://everything-burger-multiplayer.YOURNAME.workers.dev',
   ```
   Upload `multiplayer.js` with the other site files. Done.

If Cloudflare asks you to pick a plan when you deploy, the free plan is enough to start. Check their pricing page
for the current free limits, since they change.

## Trying it on your own computer first
```
npm install
npm run local          # starts a test server on ws://localhost:8787
```
Then open the pages with `?mp=ws://localhost:8787` added to the address (in two browser windows).
`?room=anything` puts you in a private room that only people using the same word share.

## Notes
- Each world (bedroom, museum) has its own room. Private rooms: add `?room=yourword` to the page address.
- The server limits each room to 16 people, trims names to 20 characters, and ignores anyone sending too many messages.
- Where objects were last left is remembered while the room exists and is saved on Cloudflare, so latecomers see it.
- Photos, the album and camera settings never leave your browser.
- The PvP arena is the museum room called `pvp` (the red button on the landing takes you there with `museum.html?pvp`).
  It runs 3-minute rounds with a 20-second break, 4 hearts each, 3 seconds to come back, and keeps a leaderboard of the top 20 round-winners (saved on Cloudflare).

## Operator mode (optional)
Press **8** on the bedroom or museum page to fly around and pick other visitors up. It only works for someone who knows a secret key that you set on the server, so nobody else can do it.
1. In the `3d/multiplayer-server` folder run `npx wrangler secret put OPERATOR_KEY` and type a key (any word or phrase you like).
2. Press 8 on the page, enter that key when asked (the page remembers it for the tab), and you are the operator.
3. To try it locally: `OPERATOR_KEY=hello npm run local`.
Without the secret, operator mode is simply off.
