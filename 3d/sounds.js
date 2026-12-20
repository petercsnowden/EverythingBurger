/* Sound effects for the 3D experience.

   HOW TO ADD A SOUND
   Every action in the game has a name in the list below. Its sound file lives in the "sounds" folder next to this file and has the
   same name with .mp3 on the end, for example  sounds/lightning.mp3  plays when lightning strikes.
   Every one of those files already exists as an empty placeholder. To give an action a sound, just drop your file over its placeholder
   (any kind of audio file works, wav or ogg too, as long as the file keeps the name  something.mp3 ). An empty placeholder plays nothing.
   Reload the page and it plays. sounds/_LIST.txt says what each name is for. Short clips work best (under a few seconds),
   except the ones marked LOOP, which repeat for as long as the thing is going on (rain, sliding...) and can be long.

   TUNING
   The table below also gives each sound's loudness (volume 0 to 1), and whether its pitch varies a little each time (variety) so
   repeated sounds like footsteps don't feel robotic. "far" means the sound comes from a place in the world (it gets quieter with
   distance and moves left and right as you turn); the others play straight into your ears.
   Press M in the game to mute everything. */
export const SOUNDS = {
    // name:              [loudness, pitch variety, from a place in the world, what it is]
    // -- movement
    step:                 [0.35, 0.12, false, 'a footstep (plays as you walk)'],
    jump:                 [0.5,  0.05, false, 'you jump'],
    land:                 [0.5,  0.08, false, 'you land after a jump or a fall'],
    slide:                [0.4,  0,    false, 'LOOP: sliding down a rail'],
    fall:                 [0.6,  0,    false, 'you fall off the edge and respawn'],
    // -- throwing and shooting
    ball_throw:           [0.5,  0.1,  true,  'a ball is thrown (by you or anyone near)'],
    ball_hit_me:          [0.7,  0.08, false, 'a ball hits you and shoves you'],
    player_hit:           [0.5,  0.08, true,  'somebody gets hit by a ball or an arrow'],
    bow_draw:             [0.4,  0,    false, 'you start drawing the bow'],
    arrow_shoot:          [0.5,  0.08, true,  'an arrow is fired (by you or anyone near)'],
    arrow_hit:            [0.5,  0.1,  true,  'an arrow sticks into something'],
    egg_crack:            [0.6,  0.1,  true,  'an egg cracks open'],
    water_splash:         [0.5,  0.1,  true,  'water gushes out of the tower'],
    firework:             [1.0,  0.08, true,  'a firework bursts (they burst high up: raise the number above 1 for even louder)'],
    firework_rainbow:     [1.0,  0.05, true,  'the rainbow tie firework bursts'],
    // -- weather
    lightning:            [0.7,  0,    false, 'a lightning bolt strikes (the flash)'],
    thunder:              [0.8,  0,    false, 'the thunder that rolls in a moment after the flash'],
    thunder_2:            [0.8,  0,    false, 'thunder, a second kind (the thunder cycles through every thunder file that has a sound)'],
    thunder_3:            [0.8,  0,    false, 'thunder, a third kind'],
    thunder_4:            [0.8,  0,    false, 'thunder, a fourth kind'],
    rain:                 [0.5,  0,    false, 'LOOP: rain falling (gets louder in heavier rain)'],
    wind:                 [0.4,  0,    false, 'LOOP: wind (gets louder in stormy weather)'],
    // -- the bedroom
    light_switch:         [0.6,  0,    false, 'the ceiling light is switched on or off'],
    blinds:               [0.6,  0,    false, 'the blinds go up or down'],
    laptop_open:          [0.6,  0,    false, 'you open the laptop'],
    laptop_close:         [0.6,  0,    false, 'you close the laptop'],
    chair_sit:            [0.6,  0,    false, 'you sit down in a chair'],
    chair_stand:          [0.6,  0,    false, 'you get up from a chair'],
    // -- carrying things
    grab:                 [0.5,  0.05, false, 'you pick something up'],
    release:              [0.4,  0.05, false, 'you put it down or let go'],
    // -- photos
    photo_shutter:        [0.7,  0,    false, 'you take a photo (the click)'],
    photo_done:           [0.6,  0,    false, 'the photo has finished developing'],
    album_open:           [0.5,  0,    false, 'you open the photo album'],
    // -- people
    tie_wear:             [0.6,  0,    false, 'you put on a tie'],
    head_change:          [0.6,  0,    false, 'you change your camera head at the mirror'],
    reaction:             [0.5,  0.05, true,  'somebody shows a face reaction over their head'],
    player_join:          [0.5,  0,    false, 'somebody joins the room'],
    player_leave:         [0.4,  0,    false, 'somebody leaves the room'],
    // -- the fish game
    fish_hit:             [0.6,  0.08, true,  'you hit a fish in the fish game'],
    fish_bullseye:        [0.8,  0,    true,  'you hit the bullseye'],
    // -- the PvP arena
    pvp_start:            [0.7,  0,    false, 'a round starts ("Go!")'],
    pvp_end:              [0.7,  0,    false, 'a round ends'],
    pvp_hurt:             [0.7,  0.05, false, 'you lose some health'],
    pvp_eliminated:       [0.8,  0,    false, 'you are eliminated'],
    pvp_kill:             [0.7,  0,    false, 'you eliminate someone'],
    pvp_other_out:        [0.5,  0.05, false, 'someone else is eliminated'],
    pvp_pickup:           [0.7,  0,    false, 'you pick up a power-up'],
    pvp_eat:              [0.7,  0.05, false, 'you eat a dropped head and gain health'],
    pvp_bomb:             [0.5,  0,    false, 'LOOP: your bomb is ticking'],
    pvp_boom:             [0.9,  0.05, true,  'a bomb explodes'],
    pvp_airraid:          [0.8,  0,    false, 'an air raid is called'],
    // -- the page itself
    enter:                [0.6,  0,    false, 'you press Enter to start'],
    door:                 [0.6,  0,    false, 'you leave through a door'],
    ui_click:             [0.35, 0.05, false, 'you press any button on the screen'],
    // -- more sounds (added as empty placeholders: some are already hooked up, the rest are ready for when the thing they belong to is made)
    rat_squeak:           [0.5, 0.15, true, 'a rat sits up and looks at someone (the swarm)'],
    rat_scurry:           [0.3, 0.1, true, 'rats run past (the swarm arrives)'],
    sprinkle_rain:        [0.45, 0, false, 'LOOP: the cake tie sprinkles patter down around the wearer (plays while rain is falling)'],
    backrooms_hum:        [0.5, 0, false, 'LOOP: the fluorescent-light hum in the backrooms'],
    backrooms_step:       [0.35, 0.1, false, 'a footstep in the backrooms (damp carpet)'],
    seat_bed:             [0.5, 0.05, false, 'you sit or bounce on the bed (springs)'],
    selfie_shutter:       [0.7, 0, false, 'the selfie camera click'],
    tie_swoosh:           [0.5, 0.08, true, 'a tie swooshes when somebody puts one on'],
    mirror_pop:           [0.5, 0, false, 'you step up to the mirror'],
    pvp_countdown:        [0.7, 0, false, 'the 3-2-1 beeps before a PvP round'],
    pvp_heartbeat:        [0.6, 0, false, 'LOOP: heartbeat when your health is low'],
    pvp_powerup_chime:    [0.6, 0, false, 'a power-up spawns somewhere in the arena'],
    jenga_knock:          [0.5, 0.1, true, 'a Jenga block is knocked or set down'],
    jenga_collapse:       [0.7, 0.05, true, 'the Jenga tower collapses'],
    basketball_bounce:    [0.5, 0.1, true, 'the basketball bounces'],
    basketball_swish:     [0.7, 0.05, true, 'a basket is scored'],
    thud:                 [0.5, 0.12, true, 'something heavy lands (a thrown object hits the floor)'],
    album_flip:           [0.4, 0.05, false, 'you turn a page in the photo album'],
    wall_pin:             [0.5, 0.05, false, 'you pin a photo to the wall'],
    operator_chime:       [0.5, 0, false, 'operator mode turns on or off'],
    announce:             [0.6, 0, false, 'an operator announcement appears'],
    whoosh_teleport:      [0.6, 0, false, 'you are moved by the operator or respawn'],
    crowd_cheer:          [0.6, 0, false, 'a fireworks finale or a big moment (a crowd cheers)'],
    door_creak:           [0.5, 0.08, true, 'a door creaks'],
    fish_splash:          [0.5, 0.1, true, 'a fish is caught or falls back in the water'],
    // -- from the latest batch of ideas
    conga_join:           [0.5, 0, false, 'you take somebody by the hand in a conga line'],
    conga_let_go:         [0.4, 0, false, 'you let go of the conga line'],
    egg_tick:             [0.45, 0, true, 'one tick of the hot egg (they come faster and faster)'],
    egg_splat:            [0.7, 0.05, true, 'the hot egg cracks open over somebody'],
    haunt_wind:           [0.45, 0, false, 'LOOP: a faint eerie wind while the place is haunted'],
    haunt_steps:          [0.5, 0.1, false, 'far-off footsteps during a haunting'],
    haunt_chime:          [0.5, 0, false, 'a haunting begins'],
    dust_pop:             [0.4, 0.1, true, 'a dust bunny pops out from under the bed'],
    dust_squeak:          [0.4, 0.15, true, 'a dust bunny is startled'],
    dust_merge:           [0.4, 0.1, true, 'two dust bunnies roll into one'],
    cicadas:              [0.5, 0, false, 'LOOP: cicadas on a hot noon'],
    radio_1:              [0.6, 0, false, 'LOOP: radio station 1 (a calm voice reading made-up weather for places that do not exist)'],
    radio_2:              [0.6, 0, false, 'LOOP: radio station 2 (a burger-shop jingle that never quite resolves)'],
    radio_3:              [0.6, 0, false, 'LOOP: radio station 3 (static with a faint tune in it)'],
    radio_static:         [0.5, 0, false, 'turning the record player dial between stations (and putting a record on)'],
    record_1:             [0.6, 0, false, 'SONG: record 1 on the record player (plays once; the needle crosses the record while it plays)'],
    record_2:             [0.6, 0, false, 'SONG: record 2 on the record player'],
    record_3:             [0.6, 0, false, 'SONG: record 3 on the record player'],
    record_4:             [0.6, 0, false, 'SONG: record 4 on the record player'],
    fan_hum:              [0.3, 0, false, 'LOOP: the ceiling fan turning'],
    fan_switch:           [0.5, 0, false, 'the ceiling fan is switched on or off'],
    parade_music:         [0.5, 0, false, 'LOOP: a tinny marching tune while the rat parade is on'],
    sticker_earned:       [0.6, 0, false, 'you earn a laptop sticker'],
    tag_change:           [0.4, 0, false, 'you change the shape of your name tag'],
    // -- background sound (LOOP, these can be long: music or the sound of the room)
    music_room:           [0.35, 0,    false, 'LOOP: background music or room sound in the bedroom'],
    music_museum:         [0.35, 0,    false, 'LOOP: background music or sound in the museum'],
    music_pvp:            [0.35, 0,    false, 'LOOP: background music in the PvP arena'],
    music_potato:         [0.35, 0,    false, 'LOOP: background music in the hot potato game'],
    music_potato_2:       [0.35, 0,    false, 'MUSIC: song 2 for hot potato (the songs play one after another, then start over; empty ones are skipped)'],
    music_potato_3:       [0.35, 0,    false, 'MUSIC: song 3 for hot potato (the songs play one after another, then start over; empty ones are skipped)'],
    music_potato_4:       [0.35, 0,    false, 'MUSIC: song 4 for hot potato (the songs play one after another, then start over; empty ones are skipped)'],
    music_potato_5:       [0.35, 0,    false, 'MUSIC: song 5 for hot potato (the songs play one after another, then start over; empty ones are skipped)'],
    music_potato_6:       [0.35, 0,    false, 'MUSIC: song 6 for hot potato (the songs play one after another, then start over; empty ones are skipped)'],
    music_room_2:         [0.35, 0,    false, 'MUSIC: song 2 for the bedroom (the songs play one after another, then start over; empty ones are skipped)'],
    music_room_3:         [0.35, 0,    false, 'MUSIC: song 3 for the bedroom (the songs play one after another, then start over; empty ones are skipped)'],
    music_room_4:         [0.35, 0,    false, 'MUSIC: song 4 for the bedroom (the songs play one after another, then start over; empty ones are skipped)'],
    music_room_5:         [0.35, 0,    false, 'MUSIC: song 5 for the bedroom (the songs play one after another, then start over; empty ones are skipped)'],
    music_room_6:         [0.35, 0,    false, 'MUSIC: song 6 for the bedroom (the songs play one after another, then start over; empty ones are skipped)'],
    music_museum_2:       [0.35, 0,    false, 'MUSIC: song 2 for the museum (the songs play one after another, then start over; empty ones are skipped)'],
    music_museum_3:       [0.35, 0,    false, 'MUSIC: song 3 for the museum (the songs play one after another, then start over; empty ones are skipped)'],
    music_museum_4:       [0.35, 0,    false, 'MUSIC: song 4 for the museum (the songs play one after another, then start over; empty ones are skipped)'],
    music_museum_5:       [0.35, 0,    false, 'MUSIC: song 5 for the museum (the songs play one after another, then start over; empty ones are skipped)'],
    music_museum_6:       [0.35, 0,    false, 'MUSIC: song 6 for the museum (the songs play one after another, then start over; empty ones are skipped)'],
    music_pvp_2:          [0.35, 0,    false, 'MUSIC: song 2 for the PvP arena (the songs play one after another, then start over; empty ones are skipped)'],
    music_pvp_3:          [0.35, 0,    false, 'MUSIC: song 3 for the PvP arena (the songs play one after another, then start over; empty ones are skipped)'],
    music_pvp_4:          [0.35, 0,    false, 'MUSIC: song 4 for the PvP arena (the songs play one after another, then start over; empty ones are skipped)'],
    music_pvp_5:          [0.35, 0,    false, 'MUSIC: song 5 for the PvP arena (the songs play one after another, then start over; empty ones are skipped)'],
    music_pvp_6:          [0.35, 0,    false, 'MUSIC: song 6 for the PvP arena (the songs play one after another, then start over; empty ones are skipped)'],
};

const BASE = new URL('./sounds/', import.meta.url).href;
let ctx = null, master = null, listener = null, muted = false, started = false, THREE_ = null, ready = false;
const buffers = new Map();                 // name -> decoded audio, or null (placeholder / missing)
const loops = new Map();
const muffles = new Map();                // name -> how muffled it is heard (0..1)
const muffleHz = a => 18000 * Math.pow(0.028, a);      // the low-pass cut-off: 18 kHz (clear) down to about 500 Hz (heard through a wall)
const songs = new Map();                   // name -> { src, gain }  (a record that is playing)                   // name -> { src, gain }
try { muted = localStorage.getItem('eb_muted') === '1'; } catch { /* fine */ }
const _p = [0, 0, 0], _fw = [0, 0, 0];

/* three volume groups the sound menu controls: music (records, radio, songs), ambience (weather, fan) and effects (everything else) */
const CATS = ['music', 'ambience', 'effects'], buses = {}, vols = { music: 1, ambience: 1, effects: 1 };
try { Object.assign(vols, JSON.parse(localStorage.getItem('eb_vol') || '{}')); } catch { /* fine */ }
const catOf = n => /^(music_|radio_|record_)/.test(n) ? 'music' : /^(rain|wind|thunder|fan_hum|lightning)/.test(n) ? 'ambience' : 'effects';
/* a live internet radio stream (a plain audio element: the browser plays it straight from the station) */
const live = { el: null, url: '', vol: 1 };
const applyLive = () => { if (live.el) live.el.volume = muted ? 0 : Math.max(0, Math.min(1, 0.6 * live.vol * (vols.music ?? 1))); };
const busFor = n => buses[catOf(n)] || master;
function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    const LOWMEM_AUDIO = (() => { try { return IS_XBOX || sessionStorage.getItem('eb_ultra') === '1'; } catch { return IS_XBOX; } })();      // (a device that has already had its page killed: sounds are kept at half the quality, in mono, which takes a quarter of the memory)
    try { ctx = LOWMEM_AUDIO ? new AC({ sampleRate: 22050 }) : new AC(); } catch { try { ctx = new AC(); } catch { return null; } }
    lowAudio = LOWMEM_AUDIO;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
    for (const c of CATS) { const g = ctx.createGain(); g.gain.value = vols[c]; g.connect(master); buses[c] = g; }
    return ctx;
}
let lowAudio = false;
async function load(name) {
    if (buffers.has(name)) return buffers.get(name);
    if (/[?&]nosound\b/.test(location.search)) { buffers.set(name, null); return null; }          // (?nosound: no sounds are loaded at all; a way to test whether sound is what runs a device out of memory)
    buffers.set(name, null);
    try {
        const res = await fetch(`${BASE}${name}.mp3`);
        if (!res.ok) return null;
        const data = await res.arrayBuffer();
        if (data.byteLength < 100) return null;                         // an empty placeholder
        const buf = await new Promise((ok, no) => ctx.decodeAudioData(data, ok, no));
        let out = buf;
        if (lowAudio && buf.numberOfChannels > 1) {                    // stereo to mono: the stereo copy is then thrown away
            const m = ctx.createBuffer(1, buf.length, buf.sampleRate), d = m.getChannelData(0), a = buf.getChannelData(0), b = buf.getChannelData(1);
            for (let i = 0; i < d.length; i++) d[i] = (a[i] + b[i]) * 0.5;
            out = m;
        }
        buffers.set(name, out); return out;
    } catch { return null; }                                            // not a real sound yet: stays silent
}

/* Sounds with several versions (thunder, thunder_2, thunder_3 ...): each time it plays, the next version that has a real sound in it is used,
   so the same one never plays twice in a row. A sound with only one version plays as always. */
const turn = new Map();
function variantOf(name) {
    const have = [name, ...[2, 3, 4, 5, 6].map(k => `${name}_${k}`)].filter(n => SOUNDS[n] && buffers.get(n));
    if (have.length < 2) return have[0] ?? name;
    const i = ((turn.get(name) ?? -1) + 1) % have.length; turn.set(name, i);
    return have[i];
}
/* Background music: music_room, music_room_2 ... play one after another (the empty ones are skipped) and then start over.
   One song alone just loops, as before. */
const IS_XBOX = /Xbox/i.test(navigator.userAgent) || /[?&]xbox\b/.test(location.search);          // (a console browser has little memory too: sounds are kept lighter, like on a phone)
const SMALL_DEVICE = (() => { try { return IS_XBOX || (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches); } catch { return IS_XBOX; } })();
const lists = new Map();            // name -> { idx, src, gain, want, vol }
const ducks = new Map();            // why the music is quieter right now (a radio playing, an aurora) -> a number between 0 and 1
const duckMul = () => { let m = 1; for (const v of ducks.values()) m *= v; return m; };
function playlist(self, name, on, volume) {
    const def = SOUNDS[name]; let L = lists.get(name);
    if (!L) { L = { idx: -1, src: null, gain: null, want: false, vol: 1 }; lists.set(name, L); }
    L.want = on; L.vol = volume;
    if (!ctx) return;
    const names = [name, ...[2, 3, 4, 5, 6].map(k => `${name}_${k}`)].filter(n => SOUNDS[n]);
    if (on && !L.fetching && !L.fetched) {                              // first time this place's music is wanted: fetch its songs (a phone keeps only the first real song: decoded songs are big, and the page is closed by the phone if memory runs out)
        L.fetching = true;
        (async () => { for (const n of names) { const b = await load(n); if (b && SMALL_DEVICE) break; } })().finally(() => { L.fetching = false; L.fetched = true; if (L.want && !L.src) self.loop(name, true, L.vol); });
        return;
    }
    const target = on && !muted ? def[0] * volume * duckMul() : 0;
    if (on && !L.src) {
        const loaded = names.filter(n => buffers.get(n));
        if (!loaded.length) { if (!L.tried) { L.tried = true; Promise.all(names.map(load)).then(() => { if (L.want && names.some(n => buffers.get(n))) self.loop(name, true, L.vol); }); } return; }      // (no song has any sound in it yet: nothing to play, and no retrying in circles)
        const first = L.idx < 0;                                                  // (joining: begin at a random song, part-way through it, so regular visitors don't always hear the same opening)
        L.idx = first ? Math.floor(Math.random() * loaded.length) : (L.idx + 1) % loaded.length;
        const src = ctx.createBufferSource(); src.buffer = buffers.get(loaded[L.idx]); src.loop = loaded.length === 1;
        L.gain ??= Object.assign(ctx.createGain(), {}); if (!L.gainOn) { L.gain.gain.value = 0; L.gain.connect(busFor(name)); L.gainOn = true; }
        src.connect(L.gain);
        src.onended = () => { if (L.src === src) { L.src = null; if (L.want) self.loop(name, true, L.vol); } };      // (the song is over: the next one starts)
        L.src = src; src.start(0, first ? Math.random() * 0.9 * src.buffer.duration : 0);
    }
    if (L.gain) L.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.25);
    if (!on && L.src) { const s = L.src; L.src = null; s.onended = null; setTimeout(() => { try { s.stop(); } catch { /* already stopped */ } }, 900); }
}

export const sfx = {
    SOUNDS,
    /** Call with the camera once, so sounds from a place in the world can be heard from where you are standing. */
    setListener(camera, THREE) { listener = camera; THREE_ = THREE; },
    /** Call from a tap or a key press (browsers only allow sound after one). Starts the sound system and loads every sound. */
    start() {
        if (started) return; started = true;
        if (!ensureCtx()) return;
        ctx.resume?.();
        const LOWMEM_NOW = IS_XBOX || (() => { try { return sessionStorage.getItem('eb_ultra') === '1'; } catch { return false; } })();
        const eager = LOWMEM_NOW ? [] : Object.keys(SOUNDS).filter(n => !/^music_/.test(n));          // (a console, or a device that ran out of memory: sounds are loaded only when first needed, not all at once)        // (the songs are long: they are loaded only when a place asks for them, one at a time on a phone)
        (async () => { for (let i = 0; i < eager.length; i += 4) await Promise.all(eager.slice(i, i + 4).map(load)); })().then(() => { ready = true; for (const [n, l] of loops) if (l.want) this.loop(n, true, l.vol); for (const [n, L] of lists) if (L.want && !L.src) this.loop(n, true, L.vol); });
    },
    /** Make the background music quieter (1 = normal, 0.3 = much quieter) for a reason of your own, like 'radio'. Set it back to 1 when the reason is over. */
    setDuck(key, mult) {
        if (mult >= 0.999) ducks.delete(key); else ducks.set(key, Math.max(0, mult));
        if (ctx) for (const [n, L] of lists) if (L.gain && L.want && !muted) L.gain.gain.setTargetAtTime(SOUNDS[n][0] * L.vol * duckMul(), ctx.currentTime, 0.4);
    },
    get audioMB() { let n = 0; for (const [, b] of buffers) if (b) n += b.length * b.numberOfChannels * 4; return Math.round(n / 1048576); },
    get debug() { return { ctx: ctx?.state, started, loaded: [...buffers].filter(([, b]) => b).map(([n]) => n), tried: buffers.size }; },
    get muted() { return muted; },
    /** Tune in to a live stream (url) or switch it off. volume 0..1. onFail() is called if the stream cannot be played (offline, blocked, a dead address). */
    liveStream(url, on, volume = 1, onFail = null) {
        live.vol = volume;
        if (!on) { if (live.el) { const e = live.el; live.el = null; live.url = ''; try { e.pause(); e.removeAttribute('src'); e.load(); } catch { /* fine */ } } return; }
        if (live.el && live.url === url) { applyLive(); return; }
        if (live.el) this.liveStream('', false);
        const el = new Audio(); el.preload = 'none'; el.src = url; live.el = el; live.url = url;
        let failed = false; const fail = () => { if (failed || live.el !== el) return; failed = true; this.liveStream('', false); onFail?.(); };
        el.addEventListener('error', fail);
        applyLive();
        el.play().catch(fail);
    },
    get liveOn() { return !!live.el; },
    /** The volume of a group ('music', 'ambience' or 'effects'), 0..1; it is remembered between visits. */
    volume(cat) { return vols[cat] ?? 1; },
    setVolume(cat, v) { if (!(cat in vols)) return; vols[cat] = Math.max(0, Math.min(1, +v || 0)); try { localStorage.setItem('eb_vol', JSON.stringify(vols)); } catch { /* fine */ } if (buses[cat]) buses[cat].gain.setTargetAtTime(vols[cat], ctx.currentTime, 0.05); applyLive(); },
    setMuted(m) { muted = !!m; try { localStorage.setItem('eb_muted', muted ? '1' : '0'); } catch { /* fine */ } if (master) master.gain.value = muted ? 0 : 1; applyLive(); },
    toggleMute() { this.setMuted(!muted); return muted; },
    /** Play a sound once. options: { at: {x,y,z} where it happens, volume: multiplier, rate: pitch multiplier, delay: seconds } */
    play(name, o = {}) {
        name = variantOf(name);
        const def = SOUNDS[name]; if (!def || !ctx || muted) return;
        const buf = buffers.get(name); if (!buf) { if (!buffers.has(name)) load(name); return; }
        const t0 = ctx.currentTime + (o.delay || 0);
        const src = ctx.createBufferSource(); src.buffer = buf;
        src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() * 2 - 1) * def[1]);
        const g = ctx.createGain(); let vol = def[0] * (o.volume ?? 1);
        let node = g;
        const at = o.at;
        if (at && def[2] && listener) {                                  // from a place in the world: quieter with distance, panned left or right
            const dx = at.x - listener.position.x, dy = at.y - listener.position.y, dz = at.z - listener.position.z, d = Math.hypot(dx, dy, dz);
            vol *= 1 / (1 + (d / (o.near ?? 12)) ** 1.5);
            if (vol < 0.005) return;
            if (ctx.createStereoPanner) {
                const e = listener.matrixWorld.elements, rx = e[0], rz = e[2], l = Math.hypot(rx, rz) || 1;      // (the camera's right-hand direction)
                const pan = d > 0.01 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / l / Math.max(d, 1) * 0.9)) : 0;
                const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p;
            }
        }
        const mf = o.muffle ?? muffles.get(name) ?? 0;
        if (mf > 0.01) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = muffleHz(mf); node.connect(f); node = f; vol *= 1 - 0.4 * mf; }
        g.gain.value = vol; src.connect(g); node.connect(busFor(name));
        src.start(t0);
        return src;
    },
    /** How long a loaded song lasts, in seconds (0 if it has no sound file yet). */
    duration(name) { return buffers.get(name)?.duration ?? 0; },
    /** Play a long sound once from its start (a record), or stop it. volume is a 0..1 multiplier you can change while it plays. */
    song(name, on, volume = 1) {
        const def = SOUNDS[name]; if (!def || !ctx) return;
        let s = songs.get(name); if (!s) { s = { src: null, gain: null, want: false, vol: 1 }; songs.set(name, s); }
        s.want = on; s.vol = volume;
        if (!on) { if (s.src) { const x = s.src, g = s.gain; s.src = null; x.onended = null; g.gain.setTargetAtTime(0, ctx.currentTime, 0.08); setTimeout(() => { try { x.stop(); } catch { /* already stopped */ } }, 400); } return; }
        if (!s.src) {
            const buf = buffers.get(name);
            if (!buf) { if (!buffers.has(name)) load(name).then(() => { if (s.want) this.song(name, true, s.vol); }); return; }
            s.gain = ctx.createGain(); s.gain.gain.value = 0; const src = ctx.createBufferSource(); src.buffer = buf;
            src.connect(s.gain); s.gain.connect(busFor(name)); s.src = src; src.onended = () => { if (s.src === src) s.src = null; }; src.start();
        }
        s.gain.gain.setTargetAtTime(muted ? 0 : def[0] * volume, ctx.currentTime, 0.1);
    },
    /** Muffle a sound, like hearing it from inside a room: 0 = clear, 1 = dull and quiet (a low-pass filter takes the highs away, so it needs no extra sound files). Works on loops and on the sounds played after the call. */
    muffle(name, amt = 0) {
        amt = Math.max(0, Math.min(1, amt)); if (Math.abs((muffles.get(name) || 0) - amt) < 0.01) return; muffles.set(name, amt);
        const l = loops.get(name); if (l?.filter && ctx) { l.filter.frequency.setTargetAtTime(muffleHz(amt), ctx.currentTime, 0.4); if (l.want && l.gain && !muted) l.gain.gain.setTargetAtTime((SOUNDS[name]?.[0] ?? 1) * l.vol * (1 - 0.4 * amt), ctx.currentTime, 0.4); }
    },
    /** Start or stop a sound that repeats. volume is a 0..1 multiplier you can change while it plays (the rain gets louder in a downpour). */
    loop(name, on, volume = 1) {
        const def = SOUNDS[name]; if (!def) return;
        if (/^music_/.test(name)) return playlist(this, name, on, volume);
        let l = loops.get(name);
        if (!l) { l = { src: null, gain: null, want: false, vol: 1 }; loops.set(name, l); }
        l.want = on; l.vol = volume;
        if (!ctx) return;
        const target = on && !muted ? def[0] * volume : 0;
        if (on && !l.src) {
            const buf = buffers.get(name);
            if (!buf) { if (!buffers.has(name)) load(name).then(() => { if (l.want) this.loop(name, true, l.vol); }); return; }
            l.gain = ctx.createGain(); l.gain.gain.value = 0;
            l.src = ctx.createBufferSource(); l.src.buffer = buf; l.src.loop = true;
            l.filter = ctx.createBiquadFilter(); l.filter.type = 'lowpass'; l.filter.Q.value = 0.4; l.filter.frequency.value = muffleHz(muffles.get(name) || 0);
            l.src.connect(l.gain); l.gain.connect(l.filter); l.filter.connect(busFor(name)); l.src.start(0, /^radio_/.test(name) ? Math.random() * buf.duration : 0);          // (a radio station is always already on air: you tune in part-way through)
        }
        if (l.gain) l.gain.gain.setTargetAtTime(target * (1 - 0.4 * (muffles.get(name) || 0)), ctx.currentTime, 0.25);
        if (!on && l.src) { const s = l.src; l.src = null; setTimeout(() => { try { s.stop(); } catch { /* already stopped */ } }, 900); }
    },
};
if (typeof window !== 'undefined') window.sfx = sfx;
