/* Egg hot potato. Press H when two or more people are here to start a round: one egg appears over somebody's head with a fuse nobody can see.
   The holder passes it on by looking at somebody and pressing H. When the fuse runs out the egg cracks over whoever has it, and they wear
   a marker-yolk splat for a minute. The server keeps the egg and the fuse, so everybody sees the same thing. */
export function createPotato({ THREE, scene, camera, player, mp, toast = () => {}, sfx = null }) {
    let holder = null, since = 0, fly = null;
    const REACH = 10, SPLAT_MS = 60000;
    const css = document.createElement('style');
    css.textContent = `
    #spud-hand { position: fixed; left: 50%; bottom: 7%; transform: translateX(-50%); z-index: 22; display: none; text-align: center; pointer-events: none; }
    #spud-hand.on { display: block; }
    #spud-hand svg { width: 96px; height: 120px; animation: spudwob .28s infinite alternate ease-in-out; filter: drop-shadow(0 4px 0 rgba(0,0,0,.25)); }
    #spud-hand b { display: block; margin-top: 4px; padding: 3px 12px; background: #FF6031; color: #fff; border: 3px solid #000; border-radius: 999px; font: 400 16px var(--display, Georgia, serif); letter-spacing: .04em; }
    @keyframes spudwob { from { transform: rotate(-7deg) translateY(0); } to { transform: rotate(7deg) translateY(-6px); } }
    #spud-splat { position: fixed; inset: 0; z-index: 21; pointer-events: none; opacity: 0; transition: opacity 1.5s; }
    #spud-splat.on { opacity: 1; }
    #spud-splat svg { position: absolute; width: min(24vw, 240px); }`;
    document.head.append(css);
    const hand = document.createElement('div'); hand.id = 'spud-hand';
    hand.innerHTML = `<svg viewBox="0 0 96 120"><ellipse cx="48" cy="66" rx="38" ry="48" fill="#FFF4D6" stroke="#000" stroke-width="7"/><circle cx="32" cy="48" r="5" fill="#FF6031"/><circle cx="62" cy="70" r="6" fill="#FF6031"/><circle cx="40" cy="86" r="4" fill="#FF6031"/><path d="M30 40 q8 -12 22 -10" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/></svg><b>HOT EGG! Look at someone and press H</b>`;
    document.body.append(hand);
    const splat = document.createElement('div'); splat.id = 'spud-splat';
    const blob = (x, y, r) => `<svg viewBox="0 0 200 200" style="left:${x}%;top:${y}%;transform:rotate(${r}deg)"><path d="M100 14c22 6 30 30 52 34 26 5 44 28 30 54-8 16 6 36-14 52-18 14-36 2-52 18-22 22-48 4-62-16-10-14-32-14-34-38-2-24 22-30 28-52C54 36 76 8 100 14z" fill="#FFD23F" stroke="#000" stroke-width="8"/><ellipse cx="98" cy="102" rx="34" ry="30" fill="#FF9A1F" stroke="#000" stroke-width="6"/></svg>`;
    splat.innerHTML = blob(-2, -3, 10) + blob(76, 60, -18);
    document.body.append(splat);
    let splatTimer = 0;

    /* the egg over somebody's head */
    const egg = new THREE.Group(); egg.visible = false; egg.name = 'hot_egg';
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), new THREE.MeshBasicMaterial({ color: 0xFFF4D6, toneMapped: false }));
    const edge = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, toneMapped: false }));
    edge.scale.setScalar(1.14); egg.add(edge, shell); egg.scale.set(0.9, 1.2, 0.9);
    for (let i = 0; i < 5; i++) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.018, 8), new THREE.MeshBasicMaterial({ color: 0xFF6031, side: THREE.DoubleSide })); const th = i * 2.1, ph = 1.1 + i * 0.35; d.position.set(Math.cos(th) * Math.sin(ph) * 0.123, Math.cos(ph) * 0.123, Math.sin(th) * Math.sin(ph) * 0.123); d.lookAt(d.position.clone().multiplyScalar(2)); egg.add(d); }
    egg.traverse(o => { o.raycast = () => {}; }); scene.add(egg);
    const posOf = id => id === mp.myId ? player.pos : mp.avatarPos(id);
    const aimed = () => {                                                            // the person nearest the middle of the screen
        const d = camera.getWorldDirection(new THREE.Vector3()), v = new THREE.Vector3(); let best = null, bs = 0.86;
        for (const o of mp.players) { v.copy(o.pos).sub(camera.position); const l = v.length(); if (l > REACH || l < 0.3) continue; const s = v.normalize().dot(d); if (s > bs) { bs = s; best = o; } }
        return best;
    };
    function press() {
        if (!mp?.connected) return;
        if (holder === null) { mp.sendSpud('start'); return; }
        if (holder !== mp.myId) { toast('Only the person holding the egg can pass it', 1600); return; }
        const t = aimed(); if (!t) { toast('Look at someone to pass the egg', 1500); return; }
        mp.sendSpud('pass', t.id);
    }
    function setHolder(id, from = null) {
        if (from != null && id != null) { const a = posOf(from), b = posOf(id); if (a && b) fly = { a: a.clone(), t: 0 }; }
        holder = id; since = performance.now();
        hand.classList.toggle('on', holder !== null && holder === mp.myId);
        egg.visible = holder !== null && holder !== mp.myId;
    }
    function splatOn(id) {
        const nm = mp.nameOf(id);
        if (id === mp.myId) { splat.classList.add('on'); clearTimeout(splatTimer); splatTimer = setTimeout(() => splat.classList.remove('on'), SPLAT_MS); }
        else {
            const g = mp.avatarGroup(id); if (!g) return;
            const s = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), new THREE.MeshBasicMaterial({ color: 0xFFD23F, side: THREE.DoubleSide, transparent: true, toneMapped: false }));
            s.position.set(0, 0.16, 0); s.rotation.x = -Math.PI / 2; s.raycast = () => {}; g.add(s); setTimeout(() => g.remove(s), SPLAT_MS);
        }
        return nm;
    }
    function handle(m) {
        if (m.op === 'start') { setHolder(m.id); toast(m.id === mp.myId ? 'You have the egg! Look at someone and press H' : `${mp.nameOf(m.id)} has the egg!`, 2400); sfx?.play('egg_tick'); }
        else if (m.op === 'sync') { setHolder(m.id); }
        else if (m.op === 'pass') { setHolder(m.to, m.from); sfx?.play('tie_swoosh'); if (m.to === mp.myId) toast(`${mp.nameOf(m.from)} passed you the egg!`, 1800); }
        else if (m.op === 'boom') {
            const at = posOf(m.id); setHolder(null); fly = null;
            sfx?.play('egg_crack', at ? { at } : {}); sfx?.play('egg_splat', at ? { at } : {});
            const nm = splatOn(m.id); if (m.id === mp.myId) { try { dispatchEvent(new CustomEvent('eb-sticker', { detail: 5 })); } catch { /* fine */ } } toast(m.id === mp.myId ? 'The egg cracked on you!' : `The egg cracked on ${nm}!`, 2600);
        }
        else if (m.op === 'end') setHolder(null);
        else if (m.op === 'no') toast('Egg hot potato needs two or more people here', 2200);
    }
    let tickAt = 0;
    return {
        press, handle,
        get holder() { return holder; },
        update(dt) {
            if (holder === null) return;
            const t = performance.now() / 1000, age = (performance.now() - since) / 1000;
            const p = posOf(holder);
            if (p && holder !== mp.myId) {
                egg.position.set(p.x, p.y + 0.62 + Math.sin(t * 8) * 0.03, p.z);
                if (fly) { fly.t += dt / 0.35; if (fly.t >= 1) fly = null; else { const k = fly.t; egg.position.x = fly.a.x + (p.x - fly.a.x) * k; egg.position.z = fly.a.z + (p.z - fly.a.z) * k; egg.position.y = fly.a.y + (p.y + 0.62 - fly.a.y) * k + Math.sin(Math.PI * k) * 0.7; } }
                egg.rotation.z = Math.sin(t * 14) * 0.25;
                shell.material.color.setRGB(1, 0.96 - Math.min(0.5, age * 0.02), 0.84 - Math.min(0.6, age * 0.025));
            }
            const gap = Math.max(0.28, 1.1 - age * 0.04);                                 // the ticking speeds up the longer it goes round
            if (t - tickAt > gap) { tickAt = t; sfx?.play('egg_tick', p && holder !== mp.myId ? { at: p } : {}); }
        },
    };
}
