import { sfx } from './sounds.js';
import { STICKERS, stickerImage, packRows, splitRegions } from './stickers.js';
import { createBedroomFx } from './bedroomfx.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
/* Things to use in the bedroom (press E at them):
     the ceiling light  - look up at the fixture: switches it on and off
     the laptop         - it stands open on the desk with the website on its screen; E opens the real site in a window
     the chairs         - E sits you down; the chair carries you if somebody lifts or pushes it. E, Space or a walking key gets you up. */

const KEY = 'everythingBurger.roomLight';


/* The laptop's screen: the website's front page, put together from the site's own pictures in the same places the page puts them
   (positions are in 'vw', a hundredth of the page width, exactly as in styles.css). Anything that can't be loaded is just left out. */
function drawScreen(cv, done) {
    const work = document.createElement('canvas'); work.width = cv.width; work.height = cv.height;
    const ctx0 = cv.getContext('2d'), ctx = work.getContext('2d'), W = cv.width, H = cv.height, BAR = 34, vw = W / 100, B = '../assets/images/';
    const paint = () => {
        ctx.fillStyle = '#FFE49F'; ctx.fillRect(0, 0, W, H);
        ctx.save(); ctx.beginPath(); ctx.rect(0, BAR, W, H - BAR); ctx.clip(); ctx.translate(0, BAR);
        for (const L of layers) L.draw?.(ctx);
        ctx.restore();
        ctx.fillStyle = '#e9e9ec'; ctx.fillRect(0, 0, W, BAR);                              // a browser bar along the top
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect?.(W * 0.18, 6, W * 0.64, BAR - 12, 10); ctx.fill();
        ctx.fillStyle = '#555'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('everythingburger.studio', W / 2, BAR / 2);
        ctx.fillStyle = '#ff5f57'; ctx.beginPath(); ctx.arc(16, BAR / 2, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#febc2e'; ctx.beginPath(); ctx.arc(32, BAR / 2, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#28c840'; ctx.beginPath(); ctx.arc(48, BAR / 2, 5, 0, 7); ctx.fill();
        // stylise: chunky pixels and faint scan lines, so it reads as a screen and costs less to look at
        const small = document.createElement('canvas'); small.width = 176; small.height = 110;
        small.getContext('2d').drawImage(work, 0, 0, small.width, small.height);
        ctx0.imageSmoothingEnabled = false; ctx0.drawImage(small, 0, 0, W, H);
        ctx0.fillStyle = 'rgba(0,0,0,0.10)'; for (let y = 0; y < H; y += 6) ctx0.fillRect(0, y, W, 2);
        done();
    };
    const circle = (color, left, top, size) => ({ z: 0, draw: c => { c.fillStyle = color; c.beginPath(); c.arc((left + size / 2) * vw, (top + size / 2) * vw, size / 2 * vw, 0, Math.PI * 2); c.fill(); } });
    const img = (file, z, left, top, width) => { const L = { z, im: null, draw(c) { if (this.im) c.drawImage(this.im, left * vw, top * vw, width * vw, width * vw * this.im.naturalHeight / this.im.naturalWidth); } }; L.load = new Promise(res => { const i = new Image(); i.onload = () => { L.im = i; res(); }; i.onerror = res; i.src = B + file; }); return L; };
    const text = (str, z, left, top, size, rot) => ({ z, draw(c) { c.save(); c.translate(left * vw, top * vw); c.rotate(rot * Math.PI / 180); c.fillStyle = '#000'; c.font = `${size * vw}px Damsterdam, Georgia, serif`; c.textBaseline = 'top'; c.fillText(str, 0, 0); c.restore(); } });
    const layers = [circle('#95D4F0', -14, 55, 97), circle('#FF6031', 45, -40, 73),
        img('EverythingBurgerText.svg', 1, 12, 0, 40), img('LazerBaby.webp', 2, 7, 0, 90), img('ColumnAndArm.webp', 2, 20, 45, 60),
        img('PaperStar.webp', 3, 20, 35, 25), img('Foot.webp', 3, 50, 30, 13), img('AboutMePortraitButton.webp', 25, 70, 40, 12),
        text('About me', 25, 67, 56, 3.8, 0)];
    layers.sort((a, b) => a.z - b.z);
    paint();
    const font = new FontFace('Damsterdam', 'url(../assets/fonts/Damsterdam.ttf)');
    Promise.allSettled([font.load().then(f => document.fonts.add(f)), ...layers.map(l => l.load)]).then(paint);
}

export function createBedroom({ focusAid = null, THREE, scene, root, camera, player, phys, fanLight, eyeOffset, canAct, onModal, isTouch = false, toast = () => {}, onSit = () => {}, headsNear = () => [], fanSpin = null, getNight = () => 0, crowd = () => 1, others = () => [], stickers = () => [] }) {
    /* ---------------------------------------------------------------- the light */
    const fan = root.getObjectByName('fan_body');
    if (fan) fan.userData.hlSolid = true;
    const glow = [];
    fan?.traverse(o => { if (o.isMesh && o.material?.name === 'glow') glow.push({ m: o.material, on: o.material.emissiveIntensity }); });
    const fanAt = new THREE.Vector3();
    if (fan) new THREE.Box3().setFromObject(fan).getCenter(fanAt); else fanAt.set(3, 2.2, -0.4);
    /* the desk lamp: a real warm light at its bulb, brighter the darker it is outside, so the desk and the records are lit at night */
    let deskLamp = null, lampPhoto = false, lampNode = null, lampBulb = null, lampOn = true;
    try { lampOn = sessionStorage.getItem('eb_lamp') !== '0'; } catch { /* fine */ }
    function setLamp(on) { lampOn = !!on; if (lampBulb) lampBulb.material.emissiveIntensity = lampOn ? 6 : 0.1; try { sessionStorage.setItem('eb_lamp', lampOn ? '1' : '0'); } catch { /* fine */ } sfx.play('ui_click'); }
    {
        let bulb = null;
        root.traverse(o => { if (!bulb && o.isMesh && o.material?.name === 'glow' && !(fan && (o === fan || fan.getObjectById(o.id)))) bulb = o; });
        const lampMain = (() => { let m = null; root.traverse(o => { if (!m && o.isMesh && o.material?.name === 'lamp main') m = o; }); return m; })();
        const src = bulb || lampMain;
        if (src) {
            root.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(src), c = bb.getCenter(new THREE.Vector3());
            if (bulb) { bulb.material = bulb.material.clone(); bulb.material.emissiveIntensity = Math.max(bulb.material.emissiveIntensity, 6); lampBulb = bulb; }
            lampNode = (lampMain ?? bulb)?.parent ?? null; if (lampNode === root || lampNode === scene) lampNode = lampMain ?? bulb;
            const L = new THREE.PointLight(0xffc880, 0, 5.5, 1.6); L.name = 'desk_lamp_light'; L.castShadow = false;
            L.position.set(c.x, bulb ? c.y - 0.03 : bb.max.y - 0.05, c.z); scene.add(L);
            deskLamp = L; if (!lampOn && lampBulb) lampBulb.material.emissiveIntensity = 0.1;
        }
    }
    const lightOnValue = fanLight.intensity;
    let lightOn = true;
    function setLight(on, quiet) {
        lightOn = !!on;
        fanLight.visible = lightOn; fanLight.intensity = lightOn ? lightOnValue : 0;
        for (const g of glow) g.m.emissiveIntensity = lightOn ? g.on : 0.15;
        try { sessionStorage.setItem(KEY, lightOn ? '1' : '0'); } catch { /* fine */ }
        if (!quiet) { toast(lightOn ? 'Light on' : 'Light off', 1200); sfx.play('light_switch'); }
    }
    try { if (sessionStorage.getItem(KEY) === '0') setLight(false, true); } catch { /* fine */ }

    /* ---------------------------------------------------------------- the fan: look at the blades (not the light in the middle) to switch it on or off */
    const fanBlades = root.getObjectByName('fan_blades');
    let fanR = 0.6;
    if (fanBlades) { const bb = new THREE.Box3().setFromObject(fanBlades); fanR = Math.max(0.35, Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2 * 0.97); }
    const setFan = on => { if (!fanSpin) return; fanSpin.set(on); toast(on ? 'Fan on' : 'Fan off', 1200); sfx.play('fan_switch'); };

    {   /* the glass sheet on the desk top: its underside sat exactly on the wood, so the two surfaces flickered against each other. Lifted a hair so they no longer touch. */
        const sheet = root.getObjectByName('Desk001');
        if (sheet) { sheet.position.y += 0.0025; sheet.traverse(m => { if (m.isMesh) for (const x of [].concat(m.material)) { x.polygonOffset = true; x.polygonOffsetFactor = -1; x.polygonOffsetUnits = -1; } }); }
    }
    /* ---------------------------------------------------------------- the desk record player (E on the dial turns it: off, three radio stations, the record; E on a record in the crate puts it on) */
    const STATIONS = ['Station 1: WYXR 91.7 Memphis, live', 'Station 2: the burger-shop jingle', 'Station 3: NPR, live'];
    /* THE RECORD COLLECTION. Add a line for every record you make:
         title - shown when it is put on        sound - the song's name in sounds.js (drop sounds/<sound>.mp3 in to hear it)
         model - the record's .glb in models/ (every record can have its own label)       tint - colours the placeholder label (leave out for a real label) */
    const RECORDS = [
        { title: '', sound: 'record_1', model: 'record-1.glb' },
        { title: 'I Been Young - George Clanton', sound: 'record_2', model: 'record-1.glb', tint: 0xffa890 },
        { title: 'Flying Beagle - Himiko Kikuchi', sound: 'record_3', model: 'record-1.glb', tint: 0x9cc8ff },
        { title: "Big Mike's - Dijon", sound: 'record_4', model: 'record-1.glb', tint: 0xa8e8a0 },
    ];
    const PLACEHOLDER_SECONDS = 60;                    // (how long the needle takes when a song has no sound file yet)
    const DIAL_STOPS = [{ name: 'Off', a: 0.8 }, { name: 'WYXR 91.7', a: 0.4 }, { name: 'Station 2', a: 0 }, { name: 'NPR', a: -0.4 }, { name: 'Record', a: -0.8 }];
    let radio = null, radioStation = 0, dialAngle = DIAL_STOPS[0].a;
    const radioBox = new THREE.Box3();
    const PLAYER_SCALE = 0.72;                         // (the model is life size: smaller, so it fits on the desk beside the laptop)
    const dialBox = new THREE.Box3(), slotBox = new THREE.Box3();
    const rec = { playing: false, t: 0, dur: PLACEHOLDER_SECONDS, spin: 0, spinSpeed: 0, land: 0, swap: [] };      // (onDeck = which record is on the turntable)
    const loader = new GLTFLoader();
    const modelUrl = f => new URL('./models/' + f, import.meta.url).href;
    {
        const shelf = root.getObjectByName('Desk');                           // (the player sits on the desk, to the right of the laptop)
        if (shelf) Promise.all([loader.loadAsync(modelUrl('record-player.glb')), loader.loadAsync(modelUrl('record-case.glb')), ...[...new Set(RECORDS.map(r => r.model))].map(f => loader.loadAsync(modelUrl(f)).then(g => [f, g]))]).then(([pl, caseGltf, ...models]) => {
            const byFile = new Map(models);
            root.updateMatrixWorld(true);
            const sb = new THREE.Box3().setFromObject(shelf), c = sb.getCenter(new THREE.Vector3());
            const g = new THREE.Group(); g.name = 'desk_record_player';
            const body = pl.scene; g.add(body);
            body.traverse(o => { if (o.isMesh && /brass/i.test(o.material?.name ?? '')) o.geometry = toCreasedNormals(o.geometry, 0.62); });          // (the brass keeps its crisp edges but stays smooth between them: normals are split where the surface turns sharply, not flattened everywhere)
            const pointer = body.getObjectByName('Cube002'), arm = body.getObjectByName('Plane'), dialFace = body.getObjectByName('Cube001_1'), wood = body.getObjectByName('Cube001');
            body.updateMatrixWorld(true);
            const armHome = { y: arm.position.y, r: arm.rotation.y };
            /* where the needle is: the point of the arm farthest from its pivot; and its distance from the record's middle for any swing of the arm */
            const piv = arm.position.clone(), tip = new THREE.Vector3(), tmpv = new THREE.Vector3(); let far = 0;
            arm.traverse(o => { if (o.isMesh) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { tmpv.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); const d = Math.hypot(tmpv.x - piv.x, tmpv.z - piv.z); if (d > far) { far = d; tip.copy(tmpv); } } } });
            const vx = tip.x - piv.x, vz = tip.z - piv.z;
            const radiusAt = th => { const x = piv.x + vx * Math.cos(th) + vz * Math.sin(th), z = piv.z - vx * Math.sin(th) + vz * Math.cos(th); return Math.hypot(x, z); };
            let thMin = 0, rMin = 9; for (let th = -1.4; th <= 0.8; th += 0.005) { const r = radiusAt(th); if (r < rMin) { rMin = r; thMin = th; } }
            const swingFor = r => { let lo = thMin, hi = 0.8; if (r <= rMin) return thMin; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (radiusAt(m) < r) lo = m; else hi = m; } return (lo + hi) / 2; };      // (radius grows as the arm swings out)
            const thStart = swingFor(0.138), thEnd = swingFor(0.062), thRest = swingFor(0.2);
            const deckY = wood ? new THREE.Box3().setFromObject(wood).max.y + 0.003 : 0.175;
            const deck = new THREE.Group(); deck.position.set(0, deckY, 0); g.add(deck);          // (the turntable: the record on it spins)
            /* a record: the model's disc, centred on its own middle so it can be turned and moved */
            const makeRecord = r => {
                const src = byFile.get(r.model); const pivot = new THREE.Group(); pivot.userData.record = r;
                const m = src.scene.clone(true); m.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); if (r.tint != null) o.material.color.setHex(r.tint); o.castShadow = true; o.receiveShadow = true; } });
                const disc = m.children[0] ?? m; disc.position.set(0, 0, 0);
                pivot.add(m); return pivot;
            };
            /* the crate beside the player: the records stand in it, side on, with their tops showing */
            const rack = new THREE.Group(); rack.name = 'record_crate'; scene.add(rack);
            const slotGap = 0.03, crateL = 0.142, crateW = 0.31, floorY = 0.003;
            const caseM = caseGltf.scene; caseM.position.set(0.3652, 0, 0.003); const cg = new THREE.Group(); cg.add(caseM); cg.rotation.y = Math.PI / 2; rack.add(cg);          // (the case model is centred, and turned so that its long side runs along the desk)
            const LEAN = 0.2, standRx = Math.PI / 2 - LEAN;          // (the records lean a little, like in a record shop, so each one shows)
            const slotPos = i => new THREE.Vector3(0, floorY + 0.15 * Math.cos(LEAN), (i - (RECORDS.length - 1) / 2) * slotGap - 0.15 * Math.sin(LEAN));          // (the bottom edges stand inside the case, the tops lean back)
            const pivots = RECORDS.map(makeRecord);
            rec.slotPos = slotPos; rec.deck = deck; rec.standRx = standRx;
            rec.slotContent = pivots.map((p, i) => i === 0 ? null : p);                 // (what waits in each slot: record 0 starts on the turntable, so its slot is empty)
            pivots.forEach((p, i) => { if (i === 0) { deck.add(p); rec.deckPivot = p; } else { p.rotation.x = standRx; p.position.copy(slotPos(i)); rack.add(p); } });
            const S = PLAYER_SCALE, lb = lap ? new THREE.Box3().setFromObject(lap) : new THREE.Box3(new THREE.Vector3(c.x - 0.15, 0, c.z), new THREE.Vector3(c.x + 0.15, 0, c.z));
            g.scale.setScalar(S); rack.scale.setScalar(S);
            g.position.set((sb.min.x + lb.min.x) / 2 + 0.01, sb.max.y, c.z - 0.02);                 // (the player stands left of the laptop, the crate of records to its right)
            g.lookAt(3.0, sb.max.y, -0.9);                                       // (the front faces the middle of the room)
            g.rotation.x = 0; g.rotation.z = 0;
            rack.position.set(Math.min(sb.max.x - crateW * S / 2 - 0.015, lb.max.x + 0.03 + crateW * S / 2), sb.max.y, c.z - 0.02); rack.rotation.y = g.rotation.y;
            g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
            scene.add(g); g.updateMatrixWorld(true); rack.updateMatrixWorld(true); focusAid?.(g); focusAid?.(rack);          // (so the orange focus line crosses them too)
            radioBox.setFromObject(g);
            const needle = new THREE.Group(); needle.position.copy(pointer.position); needle.position.z = 0.1735; body.add(needle);          // (a thin red needle on the gauge: the knob itself is round, so turning it would not show)
            const nb = new THREE.Mesh(new THREE.BoxGeometry(0.0036, 0.046, 0.0012), new THREE.MeshBasicMaterial({ color: 0xc2260e })); nb.position.y = 0.021; needle.add(nb);
            radio = { g, body, pointer, needle, pointerX: pointer.position.x, arm, armHome, thStart, thEnd, thRest, swingFor, dialFace, rack };
            setDial(dialStop, true);
        }).catch(e => console.warn('record player did not load', e));
    }
    let dialStop = 0;
    const lapStations = ['radio_1', 'radio_2', 'radio_3'];
    const LIVE = { 1: 'https://crosstown.streamguys1.com/live-website-aac', 3: 'https://npr-ice.streamguys1.com/live.mp3' };          // stations on the dial that are real radio: 1 is WYXR 91.7 Memphis, 3 is NPR's live program stream (change an address here; if one cannot play, that stop's own recorded sound plays instead)
    const radioVol = () => { if (!radio) return 1; const d = camera.position.distanceTo(radio.g.position); return Math.max(0.15, Math.min(1, 1.25 - d / 7)); };
    let radioVolShown = 1;
    function stopRecord(quiet) {
        if (!rec.playing) return;
        rec.playing = false; const r = RECORDS[deckIndex()]; if (r) sfx.song(r.sound, false);
    }
    function startRecord() {
        const r = RECORDS[deckIndex()]; if (!r) return;
        rec.playing = true; rec.t = 0;
        const d = sfx.duration(r.sound); rec.dur = d > 1 ? d : PLACEHOLDER_SECONDS;
        sfx.song(r.sound, true, radioVol());
        if (r.title) toast('Now playing: ' + r.title, 2400);
    }
    function setDial(n, quiet) {              // 0 off, 1-3 the radio stations, 4 the record
        if (radioStation >= 1 && radioStation <= 3) { sfx.loop(lapStations[radioStation - 1], false); if (LIVE[radioStation]) sfx.liveStream('', false); }
        if (rec.playing) stopRecord();
        dialStop = n; radioStation = n;
        if (!quiet) sfx.play('radio_static');
        if (n >= 1 && n <= 3) {
            if (!quiet) {
                if (LIVE[n]) sfx.liveStream(LIVE[n], true, radioVol(), () => { if (radioStation === n) { sfx.loop(lapStations[n - 1], true, radioVol()); toast('Could not reach the live station: static instead', 2600); } });
                else sfx.loop(lapStations[n - 1], true, radioVol());
                toast(STATIONS[n - 1], 2200);
            }
        }
        else if (n === 4) { if (!quiet) startRecord(); }
        else if (!quiet) toast('Off', 1200);
        sfx.setDuck('radio', n >= 1 ? 0.35 : 1);
    }
    const setRadio = setDial;
    /* putting a record on: the one that is on the turntable goes back into the slot the new one comes from */
    const deckIndex = () => RECORDS.indexOf(rec.deckPivot?.userData.record);
    function swapRecord(i) {
        if (!radio || rec.swap.length) return;
        const incoming = rec.slotContent[i], outgoing = rec.deckPivot; if (!incoming || !outgoing) return;
        if (rec.playing) stopRecord();
        const wasOnRecord = dialStop === 4;
        for (const [obj, dest, pos, rx] of [[incoming, rec.deck, new THREE.Vector3(), 0], [outgoing, radio.rack, rec.slotPos(i), rec.standRx]]) {
            scene.attach(obj); rec.swap.push({ obj, from: obj.position.clone(), fromQ: obj.quaternion.clone(), dest, pos, rx, t: 0 });
        }
        rec.slotContent[i] = outgoing; rec.deckPivot = incoming;
        rec.after = () => { if (wasOnRecord && dialStop === 4) startRecord(); };
        if (incoming.userData.record.title) toast('Put on: ' + incoming.userData.record.title, 1800); sfx.play('radio_static', { volume: 0.5 });
    }
    const _rc = new THREE.Vector3(), _rn = new THREE.Vector3(), _ru = new THREE.Vector3(), _rt = new THREE.Vector3();
    const _rq = new THREE.Quaternion(), _re = new THREE.Euler(), _rwp = new THREE.Vector3();
    function swapUpdate(dt) {
        if (!rec.swap.length) return;
        for (const s of rec.swap) {
            s.t = Math.min(1, s.t + dt / 0.55); const k = s.t * s.t * (3 - 2 * s.t);
            s.dest.updateWorldMatrix(true, false); _rwp.copy(s.pos).applyMatrix4(s.dest.matrixWorld);
            s.dest.getWorldQuaternion(_rq); _rq.multiply(new THREE.Quaternion().setFromEuler(_re.set(s.rx, 0, 0)));
            s.obj.position.lerpVectors(s.from, _rwp, k); s.obj.position.y += Math.sin(Math.PI * k) * 0.2;
            s.obj.quaternion.slerpQuaternions(s.fromQ, _rq, k);
        }
        if (rec.swap.every(s => s.t >= 1)) {
            for (const s of rec.swap) { s.dest.attach(s.obj); s.obj.position.copy(s.pos); s.obj.rotation.set(s.rx, 0, 0); }
            rec.swap.length = 0; rec.after?.(); rec.after = null;
        }
    }

    /* ---------------------------------------------------------------- the blinds (down, as modelled; E at the window raises them) */
    const blinds = root.getObjectByName('Blinds');
    const blindBox = new THREE.Box3();
    let blindsUp = false, blindK = 1, blindTo = 1;
    const blind0 = blinds ? { top: (blindBox.setFromObject(blinds), blindBox.max.y), sy: blinds.scale.y, py: blinds.position.y } : null;
    function applyBlinds() { if (!blinds) return; blinds.scale.y = blind0.sy * blindK; blinds.position.y = blind0.top + blindK * (blind0.py - blind0.top); blinds.updateMatrixWorld(true); }
    function setBlinds(up) { blindsUp = !!up; blindTo = blindsUp ? 0.1 : 1; sfx.play('blinds'); }

    /* ---------------------------------------------------------------- the laptop, standing open */
    let lapG = null;
    const lap = root.getObjectByName('Laptop');
    const lapBox = new THREE.Box3();
    let screenMat = null, deck0 = null;
    if (lap) {
        root.updateMatrixWorld(true);
        lapBox.setFromObject(lap);
        const w = lapBox.max.x - lapBox.min.x, d = lapBox.max.z - lapBox.min.z, top = lapBox.max.y, cx = (lapBox.min.x + lapBox.max.x) / 2;
        const g = new THREE.Group(); g.name = 'laptop_open'; scene.add(g); lapG = g;
        const metal = new THREE.MeshStandardMaterial({ color: 0xb9b9bd, metalness: 0.75, roughness: 0.38 });
        // keyboard deck on top of the closed slab
        const S = 2, kc = document.createElement('canvas'); kc.width = 512 * S; kc.height = Math.round(512 * S * d / w);
        const k = kc.getContext('2d');
        const kx = 14 * S, ky = 12 * S, kw = kc.width - 28 * S, kh = kc.height * 0.58, deckBottom = ky + kh;
        const paintBase = () => {                                        // the keyboard deck without stickers (it is repainted whenever the stickers change)
            k.fillStyle = '#c9c9cc'; k.fillRect(0, 0, kc.width, kc.height);
            k.fillStyle = '#1b1b1d';
            const rows = 5, cols = 14, cwid = kw / cols, chei = kh / rows;
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) k.fillRect(kx + c * cwid + 1.5 * S, ky + r * chei + 1.5 * S, cwid - 3 * S, chei - 3 * S);
            k.fillStyle = '#b3b3b7'; k.fillRect(kc.width * 0.33, kc.height * 0.74, kc.width * 0.34, kc.height * 0.2);      // the trackpad
        };
        paintBase();
        const kt = new THREE.CanvasTexture(kc); kt.colorSpace = THREE.SRGBColorSpace; kt.anisotropy = 4;
        deck0 = { k, kc, kt, paintBase, deckBottom };
        const deck = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.006, d - 0.006), new THREE.MeshStandardMaterial({ map: kt, roughness: 0.55, metalness: 0.2 }));
        deck.rotation.x = -Math.PI / 2; deck.position.set(cx, top + 0.0015, (lapBox.min.z + lapBox.max.z) / 2); g.add(deck);
        // the lid, hinged along the back edge and leaning back about 20 degrees
        const lid = new THREE.Group(); lid.position.set(cx, top + 0.002, lapBox.min.z + 0.003); lid.rotation.x = -0.36; g.add(lid);
        const shell = new THREE.Mesh(new THREE.BoxGeometry(w, d - 0.006, 0.007), metal); shell.position.set(0, (d - 0.006) / 2, 0); lid.add(shell);
        screenMat = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.35 });
        const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 640;
        const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4;
        screenMat.emissiveMap = st; screenMat.map = st;
        drawScreen(sc, () => { st.needsUpdate = true; });
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.016, d - 0.02), screenMat); scr.position.set(0, (d - 0.006) / 2 + 0.002, 0.0041); lid.add(scr);
        g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    }
    /* stickers on the laptop: the ones everybody in the room has earned, packed tightly onto the two palm rests beside the trackpad.
       Their pictures are in the "stickers" folder (see stickers.js); every picture keeps its own shape, so the packing is not an even grid. */
    function drawOldArt(k, id, r) {                                      // the original little drawings (used until a sticker has its own picture)
        k.save(); k.rotate(0);
        k.fillStyle = '#fff'; k.strokeStyle = '#000'; k.lineWidth = 2; k.beginPath(); k.arc(0, 0, r, 0, 7); k.fill(); k.stroke();
        const u = r / 18; k.scale(u, u); k.lineWidth = 2 / u; k.lineJoin = 'round';
        const f = (col) => { k.fillStyle = col; k.fill(); k.stroke(); };
        if (id === 0) { k.beginPath(); k.ellipse(0, 3, 11, 8, 0, 0, 7); f('#b9b4a8'); for (const sx of [-1, 1]) { k.beginPath(); k.arc(sx * 7, -6, 4.5, 0, 7); f('#e9a3a3'); } k.fillStyle = '#000'; k.beginPath(); k.arc(-4, 1, 1.4, 0, 7); k.fill(); k.beginPath(); k.arc(4, 1, 1.4, 0, 7); k.fill(); }
        else if (id === 1) { k.beginPath(); k.rect(-10, 0, 20, 10); f('#f4d19b'); k.beginPath(); k.rect(-10, -4, 20, 5); f('#ff8fb8'); k.beginPath(); k.rect(-1.2, -11, 2.4, 7); f('#fff'); k.fillStyle = '#ff6031'; k.beginPath(); k.arc(0, -12, 2, 0, 7); k.fill(); }
        else if (id === 2) { k.beginPath(); k.ellipse(0, -5, 11, 6, 0, Math.PI, 0); f('#e8a24f'); k.beginPath(); k.rect(-11, -4, 22, 4); f('#4b2a14'); k.beginPath(); k.rect(-11, 0, 22, 3); f('#7bc96f'); k.beginPath(); k.ellipse(0, 6, 11, 4.5, 0, 0, Math.PI); f('#e8a24f'); }
        else if (id === 3) { k.beginPath(); k.ellipse(-2, 0, 11, 7, 0, 0, 7); f('#7cc6ff'); k.beginPath(); k.moveTo(8, 0); k.lineTo(15, -6); k.lineTo(15, 6); k.closePath(); f('#2d8cff'); k.fillStyle = '#000'; k.beginPath(); k.arc(-7, -1.5, 1.5, 0, 7); k.fill(); }
        else if (id === 4) { k.beginPath(); k.rect(-12, -7, 24, 15, 3); f('#ff6031'); k.beginPath(); k.arc(0, 1, 5.5, 0, 7); f('#cfe8ff'); k.fillStyle = '#000'; k.beginPath(); k.arc(0, 1, 2.2, 0, 7); k.fill(); }
        else { k.beginPath(); k.ellipse(0, 1, 9, 12, 0, 0, 7); f('#fff4d6'); k.fillStyle = '#ff6031'; for (const [x, y] of [[-3, -3], [3, 4], [-4, 6]]) { k.beginPath(); k.arc(x, y, 1.8, 0, 7); k.fill(); } }
        k.restore();
    }
    function drawPlain(k, name, r) {                                     // no picture yet: a white circle with the name
        k.fillStyle = '#fff'; k.strokeStyle = '#000'; k.lineWidth = Math.max(1.5, r * 0.06); k.beginPath(); k.arc(0, 0, r, 0, 7); k.fill(); k.stroke();
        k.fillStyle = '#1c1814'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `700 ${Math.max(7, r * 0.34)}px sans-serif`;
        const words = name.split(' '); words.forEach((wd, i) => k.fillText(wd, 0, (i - (words.length - 1) / 2) * r * 0.4));
    }
    const stickerImgs = new Map();
    let stickerSig = '';
    const imgFor = def => { let e = stickerImgs.get(def.file); if (!e) { e = stickerImage(def.file, () => { stickerSig = ''; }); stickerImgs.set(def.file, e); } return e; };
    function paintStickers() {
        if (!deck0) return; const list = stickers();
        const sig = list.join(',') + '|' + [...stickerImgs.values()].map(e => (e.ok ? 1 : 0)).join('');
        if (sig === stickerSig) return; stickerSig = sig;
        const { k, kc, kt, paintBase, deckBottom } = deck0;
        paintBase();
        const defs = list.map(id => STICKERS.find(s => s.id === id)).filter(Boolean);
        const items = defs.map(def => { const e = imgFor(def); return { def, e, a: e.ok ? e.w / e.h : 1 }; });
        // the two palm rests, either side of the trackpad (below the keys)
        const top = deckBottom + kc.height * 0.025, bot = kc.height - kc.height * 0.03, m = kc.width * 0.02;
        const regions = [{ x: m, y: top, w: kc.width * 0.33 - m * 2, h: bot - top }, { x: kc.width * 0.67 + m, y: top, w: kc.width * 0.33 - m * 2, h: bot - top }];
        const groups = splitRegions(items, regions);
        groups.forEach((idx, ri) => {
            const R = regions[ri], boxes = packRows(idx.map(i => items[i]), R.w, R.h, kc.width * 0.008, R.h * 0.5);
            idx.forEach((i, bi) => {
                const it = items[i], b = boxes[bi], cx = R.x + b.x + b.w / 2, cy = R.y + b.y + b.h / 2;
                k.save(); k.translate(cx, cy);
                if (it.e.ok) {                                         // (a thin white edge round the picture, like a die-cut sticker)
                    const o = Math.max(2, kc.width * 0.004);
                    k.shadowColor = '#fff'; k.shadowBlur = 0;
                    for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4; k.shadowOffsetX = Math.cos(an) * o + 4000; k.shadowOffsetY = Math.sin(an) * o; k.drawImage(it.e.img, -b.w / 2 - 4000, -b.h / 2, b.w, b.h); }
                    k.shadowColor = 'transparent'; k.shadowOffsetX = k.shadowOffsetY = 0;
                    k.drawImage(it.e.img, -b.w / 2, -b.h / 2, b.w, b.h);
                } else if (it.def.id < 6) { drawOldArt(k, it.def.id, Math.min(b.w, b.h) / 2); }
                else drawPlain(k, it.def.name, Math.min(b.w, b.h) / 2);
                k.restore();
            });
        });
        kt.needsUpdate = true;
    }
    paintStickers();

    // the window that opens on the laptop: the site's home page (an offline copy) in a frame
    const ui = document.createElement('div'); ui.id = 'laptop-ui';
    ui.innerHTML = `<div class="lap-frame" role="dialog" aria-label="Laptop">
        <div class="lap-screen-wrap">
            <div class="lap-menubar"><span class="lap-burger">\u25CF</span><b>Everything OS</b><span>File</span><span>Edit</span><span>View</span><span class="lap-gap"></span><span class="lap-clock"></span></div>
            <div class="lap-desktop">
                <div class="lap-win"><div class="lap-titlebar"><i></i><i></i><i></i><span>Everything Burger \u2014 Browser</span></div><iframe class="lap-screen" title="Everything Burger website" allow="fullscreen"></iframe><div class="lap-status">everythingburger.studio</div></div>
            </div>
            <div class="lap-taskbar"><button type="button" class="lap-start">\u{1F354} Start</button><span class="lap-task">Browser</span><button type="button" class="lap-off">Shut down</button></div>
            <div class="lap-scan"></div>
        </div>
        <div class="lap-chin"><span class="lap-led"></span><span class="lap-brand">EVERYTHING BURGER</span></div>
        <button type="button" class="lap-x" aria-label="Close laptop">\u2715</button>
    </div>`;
    document.body.append(ui);
    const frameEl = ui.querySelector('iframe');
    let lapOpen = false;
    /* Level 3 (the backrooms): when this room is itself on a laptop screen (the second level), the "3D experience" button on ITS laptop's website
       leads to the backrooms instead of a third room. (Same-origin, so the page in the frame can be watched for that click.) */
    const nested = (() => { try { return window.self !== window.top && !!window.parent.document.getElementById('laptop-ui'); } catch { return false; } })();
    if (nested) frameEl.addEventListener('load', () => {
        try {
            const here = frameEl.contentWindow.location.pathname;
            if (/\/3d\/(3d|museum)\.html$/.test(here)) { frameEl.contentWindow.location.replace(new URL('backrooms.html', location.href).href); return; }      // (however the page got there, a third room is never loaded)
            const d = frameEl.contentDocument; if (!d || d.__br) return; d.__br = true;
            d.addEventListener('click', e => {
                const a = e.target?.closest?.('a[href]'); if (!a) return;
                let u; try { u = new URL(a.getAttribute('href'), frameEl.contentWindow.location.href); } catch { return; }
                if (u.origin !== location.origin || !/\/3d(\/|\/[^/]*\.html)?$/.test(u.pathname) && !/\/3d\/(3d|museum)\.html$/.test(u.pathname)) return;
                e.preventDefault(); e.stopPropagation();
                frameEl.contentWindow.location.href = new URL('backrooms.html', location.href).href;
            }, true);
        } catch { /* a page we cannot look into: leave it alone */ }
    });
    function openLaptop() {
        if (!frameEl.src) {
            const copy = new URL(isTouch ? 'laptop-lite.html' : 'laptop-home.html', location.href).href;          // (a phone gets a small, light page: the full home page was too much to hold beside the room)          // (a copy of the home page kept in the 3d folder: nothing is loaded from the live website)
            frameEl.src = 'about:blank';
            fetch(copy, { method: 'HEAD', cache: 'no-store' }).then(r => { frameEl.src = r.ok ? copy : new URL('../', location.href).href; }).catch(() => { frameEl.src = new URL('../', location.href).href; });          // (if the copy is missing, the real home page is shown instead of a blank screen)
        }
        lapOpen = true; ui.classList.add('on'); onModal(true); sfx.play('laptop_open');
    }
    function closeLaptop() { if (!lapOpen) return; sfx.play('laptop_close'); lapOpen = false; ui.classList.remove('on'); onModal(false); }
    ui.querySelector('.lap-x').addEventListener('click', closeLaptop);
    ui.querySelector('.lap-off').addEventListener('click', closeLaptop);
    const clockEl = ui.querySelector('.lap-clock'); const tick = () => { clockEl.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }; tick(); setInterval(tick, 20000);
    ui.addEventListener('pointerdown', e => { if (e.target === ui) closeLaptop(); });

    /* ---------------------------------------------------------------- sitting */
    const SEAT = { chair_a: 0.66, Chair: 0.56 };          // eye height above the chair's middle
    /* Up to three people fit on one chair, side by side (the chair's own left-right axis), so their heads never overlap.
       The middle is taken first, then left, then right. Others are spotted by where their heads are (every page sees the same heads). */
    const SLOT_GAP = { chair_a: 0.3, Chair: 0.34 };
    const SLOT_ORDER = [0, -1, 1];
    const BED_EYE = 0.6;                                   // eye height above the mattress when sitting on the bed
    const bedBox = new THREE.Box3();
    for (const n of ['Bed', 'Bedframe', 'Sheets', 'Pillows']) { const o = root.getObjectByName(n); if (o) bedBox.expandByObject(o); }
    const bedTop = 0.63;
    /* Two or more people on the bed: everybody lies down with their head on the pillows, side by side along the pillows' length (four fit). */
    const pillowBox = new THREE.Box3(); { const p = root.getObjectByName('Pillows'); if (p) pillowBox.expandByObject(p); }
    const LIE_N = 4, LIE_ORDER = [1, 2, 0, 3];
    const lieX = k => { const w = pillowBox.isEmpty() ? 0.9 : pillowBox.max.x - pillowBox.min.x, cx = pillowBox.isEmpty() ? 4.15 : (pillowBox.min.x + pillowBox.max.x) / 2, step = Math.min(0.32, (w - 0.1) / (LIE_N - 1)); return cx + (k - (LIE_N - 1) / 2) * step; };
    const lieZ = () => pillowBox.isEmpty() ? -1.75 : (pillowBox.min.z + pillowBox.max.z) / 2 - 0.08;
    const lieY = () => (pillowBox.isEmpty() ? 0.9 : pillowBox.max.y) + 0.1;
    const onBed = h => { const e = 0.12; return h.x > bedBox.min.x - e && h.x < bedBox.max.x + e && h.z > bedBox.min.z - 0.6 && h.z < bedBox.max.z + e && h.y > 0.75 && h.y < 1.45; };
    const bedHeads = () => bedBox.isEmpty() ? [] : headsNear((bedBox.min.x + bedBox.max.x) / 2, 1.1, (bedBox.min.z + bedBox.max.z) / 2, 2.2).filter(onBed);
    function pickSlot(heads, mine) {
        for (const k of LIE_ORDER) { if (k === mine) return k; if (!heads.some(h => h.y < 1.2 && Math.hypot(h.x - lieX(k), h.z - lieZ()) < 0.1)) return k; }
        return null;
    }
    let seat = null;                                       // { item, off, yaw, slot }  or  { bed: true, x, z }
    const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), _from = { x: 0, y: 0, z: 0 }, _lat = new THREE.Vector3();
    const yawOf = r => _e.setFromQuaternion(_q.set(r.x, r.y, r.z, r.w), 'YXZ').y;
    function lateralOf(item) { const r = item.body.rotation(); _lat.set(1, 0, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)); _lat.y = 0; return _lat.lengthSq() > 1e-6 ? _lat.normalize() : _lat.set(1, 0, 0); }
    function freeSlot(item) {
        const t = item.body.translation(), gap = SLOT_GAP[item.node.name] ?? 0.3, lat = { x: Math.cos(player.yaw), z: -Math.sin(player.yaw) };          // (side by side = across the way you are looking)
        const heads = headsNear(t.x, t.y + (SEAT[item.node.name] ?? 0.6), t.z, gap * 2 + 0.6);
        for (const s of SLOT_ORDER) {
            const sx = t.x + lat.x * s * gap, sz = t.z + lat.z * s * gap;
            if (!heads.some(h => Math.hypot(h.x - sx, h.z - sz) < gap * 0.62)) return s;
        }
        return null;
    }
    function sitDown(item) {
        if (item.bed) {                                    // the bed: sit right where you were looking (the springy mattress)
            if (bedHeads().length >= LIE_N - 1) { toast('The bed is full', 1600); return false; }
            phys.release?.();
            seat = { bed: true, x: item.x, z: item.z, yaw: 0, lying: false, slot: null, cx: item.x, cy: bedTop + BED_EYE, cz: item.z };
            phys.setPlayerSolid?.(false);
            onSit(true); sfx.play('chair_sit'); toast('Sitting on the bed – E, Space or a move key to get up (more people on it: you all lie down)', 2600);
            return true;
        }
        const off = SEAT[item.node.name]; if (off === undefined) return false;
        const slot = freeSlot(item);
        if (slot === null) { toast('That chair is full', 1600); return false; }
        phys.release?.();
        seat = { item, off, yaw: yawOf(item.body.rotation()), slot, latA: player.yaw - yawOf(item.body.rotation()) };          // (latA: which way is sideways, kept relative to the chair so it swivels with it)
        phys.setPlayerSolid?.(false);
        onSit(true); sfx.play('chair_sit'); toast('Sitting – E, Space or a move key to get up', 2200);
        return true;
    }
    function standUp() {
        if (!seat) return;
        sfx.play('chair_stand');
        if (seat.bed) {                                    // off the bed: a step out toward the middle of the room
            const x = 3.25, z = Math.min(-0.2, Math.max(-1.6, seat.z));
            phys.setPlayerSolid?.(true); phys.teleportPlayer(x, z, 0); player.pos.set(x, eyeOffset(), z);
            seat = null; onSit(false); return;
        }
        const t = seat.item.body.translation(), base = player.yaw;
        const near = (seat.item.radius ?? 0.4) * 1.5 + 0.25 + 0.15;          // far enough that the body is clear of the chair's legs and arms
        let best = null;
        search: for (const d of [near, near + 0.25, near + 0.5]) {
            for (const a of [Math.PI, Math.PI / 2, -Math.PI / 2, 0, Math.PI * 0.75, -Math.PI * 0.75]) {          // behind you first, then the sides, then in front
                const ang = base + a, dx = -Math.sin(ang), dz = -Math.cos(ang);
                _from.x = t.x + dx * (near - 0.3); _from.y = t.y + 0.1; _from.z = t.z + dz * (near - 0.3);
                const hit = phys.castSurface?.(_from, { x: dx, y: 0, z: dz }, d - near + 0.6);
                if (!hit || hit.dist > d - near + 0.5) { best = { x: t.x + dx * d, z: t.z + dz * d }; break search; }
            }
        }
        best ??= { x: t.x - Math.sin(base + Math.PI) * near, z: t.z - Math.cos(base + Math.PI) * near };
        phys.setPlayerSolid?.(true);
        phys.teleportPlayer(best.x, best.z, 0);
        player.pos.set(best.x, eyeOffset() + 0, best.z);
        seat = null; onSit(false);
    }
    function seatUpdate(dt = 0.016) {
        if (!seat) return;
        if (seat.bed) {
            const heads = bedHeads(), want = true;                                  // (on the bed you always lie with your head on the pillow)
            if (want && !seat.lying) { seat.lying = true; seat.slot = null; player.yaw = Math.PI; player.pitch = 0.4; }
            else if (!want && seat.lying) { seat.lying = false; seat.slot = null; }
            let tx = seat.x, ty = bedTop + BED_EYE, tz = seat.z;
            if (seat.lying) {
                seat.slot = pickSlot(heads, seat.slot);
                if (seat.slot === null) seat.slot = 1;
                tx = lieX(seat.slot); ty = lieY(); tz = lieZ();
            }
            const k = Math.min(1, dt * 5); seat.cx += (tx - seat.cx) * k; seat.cy += (ty - seat.cy) * k; seat.cz += (tz - seat.cz) * k;      // (glide into place)
            player.pos.set(seat.cx, seat.cy, seat.cz); phys.placePlayer?.(seat.cx, seat.cz, bedTop); return;
        }
        const b = seat.item.body, t = b.translation(), yaw = yawOf(b.rotation());
        let dy = yaw - seat.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        player.yaw += dy; seat.yaw = yaw;                  // the chair swivels you with it
        const la = seat.latA + yaw, lat = { x: Math.cos(la), z: -Math.sin(la) }, gx = (SLOT_GAP[seat.item.node.name] ?? 0.3) * seat.slot, px = t.x + lat.x * gx, pz = t.z + lat.z * gx;      // (your place on the chair turns with it)
        player.pos.set(px, t.y + seat.off, pz);
        phys.placePlayer?.(px, pz, t.y + seat.off - eyeOffset());
    }

    /* ---------------------------------------------------------------- what is under the crosshair + the prompt */
    const chip = document.createElement('div'); chip.id = 'bed-prompt'; document.body.append(chip);
    const songLabel = document.createElement('div'); songLabel.id = 'song-label'; document.body.append(songLabel);          // the record's name, at the top of the screen while you look at it
    { const st = document.createElement('style'); st.textContent = '#song-label { position: fixed; top: max(64px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); z-index: 14; padding: 6px 20px 5px; font: 700 20px var(--body, Georgia, serif); letter-spacing: .01em; color: var(--ink, #1c1814); background: var(--cream, #FFE49F); border: var(--ink-line, 3px solid #000); border-radius: var(--wob-pill, 999px); box-shadow: 3px 4px 0 var(--ink, #000); pointer-events: none; opacity: 0; transition: opacity .15s; white-space: nowrap; } #song-label.on { opacity: 1; } body.photo-on #song-label, body.album-on #song-label { display: none; }'; document.head.append(st); }
    let songShown = '';
    chip.addEventListener('click', () => act());
    const css = document.createElement('style');
    css.textContent = `
    #bed-prompt { position: fixed; left: 50%; bottom: calc(112px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 13; display: none; padding: 7px 17px 6px; cursor: pointer; white-space: nowrap; font-size: 15px; background: var(--cream, #FFE49F); border: var(--ink-line, 3px solid #000); border-radius: var(--wob-pill, 999px); box-shadow: 3px 4px 0 var(--ink, #000); }
    #bed-prompt.on { display: block; }
    #bed-prompt b { font-family: var(--display, Georgia, serif); font-weight: 400; color: var(--orange, #FF6031); letter-spacing: .03em; font-size: 1.12em; }
    body.photo-on #bed-prompt, body.album-on #bed-prompt { display: none !important; }
    #laptop-ui { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center; padding: 14px; background: rgba(13,13,13,.88); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
    #laptop-ui.on { display: flex; }
    #laptop-ui.on .lap-frame { animation: lap-on .45s ease-out; }
    @keyframes lap-on { 0% { transform: scale(.9); filter: brightness(2.2); } 100% { transform: none; filter: none; } }
    #laptop-ui .lap-frame { position: relative; width: min(1120px, 96vw); height: min(740px, 92vh); padding: 18px 18px 8px; display: flex; flex-direction: column; background: linear-gradient(#d9d3c3, #c9c2b0); border: 3px solid #000; border-radius: 22px 22px 10px 10px; box-shadow: 0 10px 0 #8d8777, 0 12px 0 #000; }
    #laptop-ui .lap-screen-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: #FFE49F; border: 4px solid #1b1b1d; border-radius: 14px; box-shadow: inset 0 0 40px rgba(0,0,0,.35); font: 700 13px/1 'Courier New', monospace; color: #000; }
    #laptop-ui .lap-menubar { display: flex; align-items: center; gap: 14px; padding: 5px 12px; background: #fff; border-bottom: 3px solid #000; }
    #laptop-ui .lap-burger { color: #FF6031; }
    #laptop-ui .lap-gap { flex: 1; }
    #laptop-ui .lap-desktop { flex: 1; min-height: 0; padding: 12px; background: #FFE49F radial-gradient(circle, rgba(0,0,0,.14) 1.4px, transparent 1.6px) 0 0 / 14px 14px; display: flex; }
    #laptop-ui .lap-win { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #fff; border: 3px solid #000; border-radius: 8px; box-shadow: 6px 7px 0 #000; overflow: hidden; }
    #laptop-ui .lap-titlebar { display: flex; align-items: center; gap: 7px; padding: 5px 10px; background: repeating-linear-gradient(#FF6031 0 3px, #ff7a52 3px 6px); border-bottom: 3px solid #000; }
    #laptop-ui .lap-titlebar i { width: 12px; height: 12px; border: 2px solid #000; border-radius: 50%; background: #FFE49F; }
    #laptop-ui .lap-titlebar span { flex: 1; text-align: center; padding-right: 50px; letter-spacing: .06em; }
    #laptop-ui .lap-screen { flex: 1; min-height: 0; width: 100%; border: 0; background: #fff; }
    #laptop-ui .lap-status { padding: 3px 10px; font-size: 11px; background: #eee; border-top: 2px solid #000; }
    #laptop-ui .lap-taskbar { display: flex; align-items: center; gap: 10px; padding: 5px 10px; background: #95D4F0; border-top: 3px solid #000; }
    #laptop-ui .lap-taskbar button { font: inherit; padding: 3px 10px; background: #FFE49F; border: 2px solid #000; border-radius: 6px; box-shadow: 2px 2px 0 #000; cursor: pointer; }
    #laptop-ui .lap-taskbar .lap-off { margin-left: auto; }
    #laptop-ui .lap-task { padding: 3px 10px; background: #fff; border: 2px solid #000; border-radius: 6px; }
    #laptop-ui .lap-scan { position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(to bottom, rgba(0,0,0,.09) 0 1px, transparent 1px 3px), radial-gradient(ellipse at center, transparent 62%, rgba(0,0,0,.28) 100%); mix-blend-mode: multiply; }
    #laptop-ui .lap-chin { display: flex; align-items: center; justify-content: center; gap: 14px; height: 30px; }
    #laptop-ui .lap-led { width: 9px; height: 9px; border-radius: 50%; background: #43e05a; box-shadow: 0 0 6px #43e05a; }
    #laptop-ui .lap-brand { font: 400 13px var(--display, Georgia, serif); letter-spacing: .25em; color: #5b564a; }
    #laptop-ui .lap-x { position: absolute; right: -12px; top: -14px; z-index: 2; width: 34px; height: 34px; border-radius: 50%; border: 3px solid #000; background: var(--cream, #FFE49F); font-size: 16px; cursor: pointer; }`;
    document.head.append(css);

    const dir = new THREE.Vector3(), tmp = new THREE.Vector3(), ray = new THREE.Ray(), hitP = new THREE.Vector3();
    const lapHit = new THREE.Box3();
    let target = null;
    const rayc = new THREE.Raycaster();
    function aimed() {
        if (seat || lapOpen) return seat ? { kind: 'stand' } : null;
        camera.getWorldDirection(dir);
        ray.set(camera.position, dir);
        if (lap) {                                                                           // the laptop (its lid stands up above the slab)
            lapHit.copy(lapBox); lapHit.max.y += 0.1; lapHit.expandByScalar(-0.02);
            if (ray.intersectBox(lapHit, hitP) && hitP.distanceTo(camera.position) < 1.8) return { kind: 'laptop' };
        }
        if (radio && camera.position.distanceTo(radio.g.position) < 4) {                    // the records first (the whole disc counts; the nearest one the crosshair touches), then the player itself
            rayc.set(camera.position, dir); rayc.far = 3.6;
            let best = null, bd = 1e9;
            rec.slotContent?.forEach((p, i) => { if (!p) return; const h = rayc.intersectObject(p, true)[0]; if (h && h.distance < bd) { bd = h.distance; best = i; } });
            if (best !== null) return { kind: 'record', i: best };
            dialBox.setFromObject(radio.g).expandByScalar(0.06);                              // (a generous area: the whole record player, a little beyond it)
            if (ray.intersectBox(dialBox, hitP) && hitP.distanceTo(camera.position) < 3.6) return { kind: 'radio' };
        }
        if (lampNode && camera.position.distanceTo(lampNode.getWorldPosition(tmp)) < 3.6) {                              // the desk lamp: only where the crosshair is on the lamp itself
            rayc.set(camera.position, dir); rayc.far = 3.4;
            if (rayc.intersectObject(lampNode, true).length) return { kind: 'lamp' };
        }
        if (fanBlades && fanSpin && dir.y > 0.05) {
            const t = (fanAt.y - camera.position.y) / dir.y;
            if (t > 0 && t < 6) { const r = Math.hypot(camera.position.x + dir.x * t - fanAt.x, camera.position.z + dir.z * t - fanAt.z); if (r > 0.3 && r < fanR) return { kind: 'fanspin' }; }
        }
        if (blinds) {
            rayc.set(camera.position, dir); rayc.far = 3.2;                                       // (only where the crosshair is on the blinds themselves)
            if (rayc.intersectObject(blinds, true).length) return { kind: 'blinds' };
        }
        if (phys && !phys.grabbed) {
            const h = phys.pickChair(camera.position, dir, 2.4);
            if (h?.chair && SEAT[h.chair.node.name] !== undefined) return { kind: 'sit', item: h.chair };
        }
        if (!bedBox.isEmpty()) {                                                             // the bed: look at it to sit on it
            lapHit.copy(bedBox).expandByScalar(-0.12);
            if (ray.intersectBox(lapHit, hitP) && hitP.distanceTo(camera.position) < 2.4) return { kind: 'sit', item: { bed: true, x: Math.min(4.5, Math.max(3.85, hitP.x)), z: Math.min(-0.05, Math.max(-1.45, hitP.z)) } };
        }
        tmp.copy(fanAt).sub(camera.position);
        const dist = tmp.length();
        if (dist < 5 && tmp.normalize().dot(dir) > 0.985) return { kind: 'light' };
        return null;
    }
    const G_KINDS = ['fanspin', 'light', 'laptop', 'radio', 'record', 'blinds', 'lamp'];
    function act() {
        if (lapOpen) return;
        if (seat) return standUp();
        if (!canAct()) return;
        target = aimed();
        if (!target) return;
        if (!isTouch && G_KINDS.includes(target.kind)) return;          // (on a computer these are lit orange and used with G)
        if (target.kind === 'laptop') openLaptop();
        else if (target.kind === 'sit') sitDown(target.item);
        else if (target.kind === 'light') setLight(!lightOn);
        else if (target.kind === 'blinds') setBlinds(!blindsUp);
        else if (target.kind === 'lamp') setLamp(!lampOn);
        else if (target.kind === 'fanspin') setFan(!fanSpin.on);
        else if (target.kind === 'radio') setDial((dialStop + 1) % DIAL_STOPS.length);
        else if (target.kind === 'record') swapRecord(target.i);
    }
    const typing = () => /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '');
    addEventListener('keydown', e => {
        if (typing()) return;
        if (lapOpen) { if (e.code === 'Escape') { closeLaptop(); e.preventDefault(); } return; }
        if (seat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE'].includes(e.code) && !e.repeat) {
            e.stopImmediatePropagation(); e.preventDefault(); standUp(); return;
        }
        if (seat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) { e.stopImmediatePropagation(); return; }
        if (e.code === 'KeyE' && !e.repeat && canAct()) { act(); }
    }, true);

    const fx = createBedroomFx({ THREE, scene, root, camera, player, phys, bedBox, blindBox, blindsDown: () => !blindsUp && blindK > 0.5, blindK: () => blindK, getNight, crowd, others, floorY: 0, toast });
    let shown = '', hover = null, hoverHint = '';
    function update(dt = 0.016) {
        if (blinds && Math.abs(blindK - blindTo) > 0.001) { blindK += (blindTo - blindK) * Math.min(1, dt * 7); if (Math.abs(blindK - blindTo) < 0.004) blindK = blindTo; applyBlinds(); }
        let text = '';
        if (canAct() || seat) {
            target = aimed();
            if (target && !isTouch && G_KINDS.includes(target.kind)) text = '';
            else if (target) text = target.kind === 'fanspin' ? (isTouch ? `Fan ${fanSpin?.on ? 'off' : 'on'}` : `Press <b>E</b> to turn the fan <b>${fanSpin?.on ? 'off' : 'on'}</b>`) : target.kind === 'radio' ? (isTouch ? 'Dial' : `Press <b>E</b> to turn the <b>dial</b> (now: ${DIAL_STOPS[dialStop].name})`) : target.kind === 'record' ? (isTouch ? 'Put on a record' : `Press <b>E</b> to put on <b>${rec.slotContent[target.i].userData.record.title}</b>`) : target.kind === 'stand' ? (isTouch ? 'Stand up' : 'Press <b>E</b> to stand up') : target.kind === 'laptop' ? (isTouch ? 'Use the <b>laptop</b>' : 'Press <b>E</b> to use the <b>laptop</b>') : target.kind === 'sit' ? (isTouch ? '<b>Sit</b> down' : 'Press <b>E</b> to <b>sit</b>') : target.kind === 'lamp' ? (isTouch ? 'Desk lamp' : '') : target.kind === 'blinds' ? (isTouch ? `Blinds ${blindsUp ? 'down' : 'up'}` : `Press <b>E</b> to pull the blinds <b>${blindsUp ? 'down' : 'up'}</b>`) : (isTouch ? `Light ${lightOn ? 'off' : 'on'}` : `Press <b>E</b> to turn the light <b>${lightOn ? 'off' : 'on'}</b>`);
        }
        hover = !isTouch && !seat && !lapOpen && target ? (target.kind === 'fanspin' ? fanBlades : target.kind === 'light' ? fan : target.kind === 'laptop' ? lapG : target.kind === 'radio' ? radio?.g ?? null : target.kind === 'record' ? rec.slotContent?.[target.i] ?? null : target.kind === 'blinds' ? blinds : target.kind === 'lamp' ? lampNode : null) : null;
        hoverHint = !hover ? '' : target.kind === 'fanspin' || target.kind === 'light' ? 'switch it on / off' : target.kind === 'laptop' ? 'use the laptop' : target.kind === 'lamp' ? `switch the desk lamp ${lampOn ? 'off' : 'on'}` : target.kind === 'blinds' ? `${blindsUp ? 'lower' : 'raise'} the blinds` : target.kind === 'radio' ? `turn the dial (now: ${DIAL_STOPS[dialStop].name})` : `put on ${rec.slotContent[target.i].userData.record.title || 'this record'}`;
        { const sn = target?.kind === 'record' && !seat && !lapOpen ? rec.slotContent?.[target.i]?.userData.record.title ?? '' : ''; if (sn !== songShown) { songShown = sn; if (sn) songLabel.textContent = sn; songLabel.classList.toggle('on', !!sn); } }
        if (text !== shown) { shown = text; chip.innerHTML = text; chip.classList.toggle('on', !!text); }
        if (seat) seatUpdate(dt);
        if (radio) {
            swapUpdate(dt);
            dialAngle += (DIAL_STOPS[dialStop].a - dialAngle) * Math.min(1, dt * 7); radio.pointer.rotation.z = dialAngle * 1.3; radio.needle.rotation.z = dialAngle * 1.2;          // (the knob and its needle turn: off at the left, the record at the right)
            const cur = RECORDS[deckIndex()];
            if (rec.playing) { rec.t += dt; if (rec.t >= rec.dur) { rec.playing = false; if (cur) sfx.song(cur.sound, false); setDial(0, true); toast('End of the record', 1800); } }
            rec.land += ((rec.playing ? 1 : 0) - rec.land) * Math.min(1, dt * 2.2);
            rec.spinSpeed += ((rec.playing ? 3.49 : 0) - rec.spinSpeed) * Math.min(1, dt * (rec.playing ? 1.5 : 0.8));
            rec.deck.rotation.y -= rec.spinSpeed * dt;
            const prog = Math.min(1, rec.t / rec.dur), ease = Math.min(1, rec.land) ** 2 * (3 - 2 * Math.min(1, rec.land)), drop = Math.max(0, Math.min(1, (rec.land - 0.55) / 0.45));
            radio.arm.rotation.y = radio.armHome.r + radio.thRest + (radio.swingFor(0.138 - (0.138 - 0.062) * prog) - radio.thRest) * ease;
            radio.arm.position.y = radio.armHome.y + 0.022 * (1 - drop * drop * (3 - 2 * drop));          // (the arm is modelled with the needle just touching: raised until it lands)
            if (radioStation >= 1 && radioStation <= 3 || rec.playing) { const v = Math.round(radioVol() * 10) / 10; if (v !== radioVolShown) { radioVolShown = v; if (rec.playing && cur) sfx.song(cur.sound, true, v); else if (LIVE[radioStation] && sfx.liveOn) sfx.liveStream(LIVE[radioStation], true, v); else sfx.loop(lapStations[radioStation - 1], true, v); } }
        }
        if (deskLamp) { const n = Math.max(0, Math.min(1, getNight())); deskLamp.intensity = lampOn ? (1 + 7 * n) * (lampPhoto ? 7 : 1) : 0; }          // (a little by day, a warm pool of light at night)
        fx?.update(dt); paintStickers();
    }

    return {
        update, setLight, standUp, closeLaptop,
        setPhotoMode(on) {
            lampPhoto = !!on;
            if (!deskLamp) return;
            deskLamp.decay = on ? 2 : 1.6;
            if (!deskLamp.userData.home) deskLamp.userData.home = deskLamp.position.clone();
            deskLamp.position.copy(deskLamp.userData.home);
            if (on) { const h = deskLamp.userData.home; deskLamp.position.add(new THREE.Vector3(2.6 - h.x, 0.04, -0.3 - h.z).setLength(0.18)); }          // (in a photo the light steps out from under the lamp's shade, which would otherwise block all of it)
        },          // (the ray tracer needs a stronger light for the same look)
        get hoverNode() { return hover; }, get hoverHint() { return hoverHint; },
        fanAct() {
            if (!hover || !canAct()) return false;
            const k = target?.kind;
            if (k === 'laptop') openLaptop(); else if (k === 'radio') setDial((dialStop + 1) % DIAL_STOPS.length); else if (k === 'record') swapRecord(target.i); else if (k === 'blinds') setBlinds(!blindsUp); else if (k === 'lamp') setLamp(!lampOn);
            else if (hover === fanBlades) setFan(!fanSpin.on); else setLight(!lightOn);
            return true;
        },       // G, while the blades or the light glow orange
        get fx() { return fx; }, get rec() { return rec; }, get target() { return target; }, get radioParts() { return radio; }, get radioObj() { return radio?.g ?? null; }, get sitting() { return !!seat; }, get lying() { return !!seat?.lying; }, get bedSlot() { return seat?.slot ?? null; }, get stickerNames() { return STICKERS.map(x => x.name); }, get deckCanvas() { return deck0?.kc ?? null; }, get lightOn() { return lightOn; }, get laptopOpen() { return lapOpen; }, get screenMat() { return screenMat; },
    };
}
