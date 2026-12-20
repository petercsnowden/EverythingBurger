/* Touch controls for phones and tablets: the buttons (Carry, Ball, Snap, More), the small menu, first-visit hints and the
   "turn your device sideways" note. Walking and looking are the two floating thumbs handled in 3d.js; this file is the rest. */

export function createTouchUI({ prefs, savePrefs, has, grab, release, throwBall, snap, openAlbum, setKneel, isKneeling, resetObjects, resetJenga, canResetObjects, canResetJenga, toast, react = null, faceUrl = null, pvp = false, jump = null, hold = null, fullscreen = null, sound = null }) {
    const $ = id => document.getElementById(id);
    const root = document.createElement('div');
    root.id = 'touch-ui';
    root.innerHTML = `
        <div id="t-cluster">
            <div class="t-row t-small">
                <button id="t-slide" class="tbtn sm" type="button" aria-label="Hold to slide down rails, or to hold your umbrella out" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8l16 8M4 16l16 0"/></svg><span>Slide</span></button>
                <button id="t-snap" class="tbtn sm" type="button" aria-label="Take a photo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg><span>Photo</span></button>
                <button id="t-more" class="tbtn sm" type="button" aria-label="More controls" aria-haspopup="true" aria-expanded="false" aria-controls="t-menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>More</span></button>
            </div>
            <div class="t-row t-big">
                <button id="t-jump" class="tbtn" type="button" aria-label="Jump" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6.5 11.5L12 6l5.5 5.5"/><path d="M7 20h10"/></svg><span>Jump</span></button>
                <button id="t-ball" class="tbtn" type="button" aria-label="Throw a ball"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M6.5 7.5c3 1.5 8 1.5 11 0M6.5 16.5c3-1.5 8-1.5 11 0"/></svg><span>Ball</span></button>
                <button id="t-carry" class="tbtn" type="button" aria-label="Hold to carry what you are looking at" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 12V6.5a1.3 1.3 0 0 1 2.6 0V11M9.6 11V5a1.3 1.3 0 0 1 2.6 0v6M12.2 11V5.6a1.3 1.3 0 0 1 2.6 0V12M14.8 12V8.2a1.3 1.3 0 0 1 2.6 0V15c0 3.6-2.2 6-5.6 6-2.6 0-4-1.2-5.4-3.4L4 13.6a1.4 1.4 0 0 1 2.3-1.6L7 13"/></svg><span>Carry</span></button>
            </div>
        </div>
        <div id="t-menu" role="group" aria-label="More controls" hidden>
            <button id="t-full" type="button" hidden>Full screen</button>
            <button id="t-sound" type="button" hidden>Sound: on</button>
            <button id="t-kneel" type="button" aria-pressed="false">Kneel</button>
            <button id="t-album" type="button">Photo album</button>
            <button id="t-reset" type="button">Reset the objects</button>
            <button id="t-jenga" type="button">Reset Jenga</button>
            <button id="t-hand" type="button">Left-handed: off</button>
            <button id="t-speed" type="button">Look speed: normal</button>
            <div id="t-react" role="group" aria-label="Reactions" hidden>
                <button type="button" data-k="0" aria-label="Happy"></button><button type="button" data-k="1" aria-label="Angry"></button><button type="button" data-k="2" aria-label="Laughing"></button>
            </div>
        </div>
        <div id="t-coach" hidden>
            <span class="c-left">Drag to <b>walk</b></span>
            <span class="c-right">Drag to <b>look</b>${has.toss() ? '<br>Hold to draw the bow, let go to shoot' : ''}</span>
        </div>
        <div id="t-rotate" role="note" hidden><span>Turn your device sideways for the best view</span><button type="button" aria-label="Dismiss">&#10005;</button></div>`;
    document.body.append(root);

    const prompt = $('prompt');
    if (prompt && !pvp) prompt.innerHTML = 'Hold <b>Carry</b> to pick it up · tap to shove';

    const q = id => root.querySelector(id);
    const ball = q('#t-ball'), carry = q('#t-carry'), snapB = q('#t-snap'), more = q('#t-more'), menu = q('#t-menu');
    ball.hidden = !has.toss(); carry.hidden = !has.phys() || pvp;
    if (jump) {                                                                  // Jump is on everywhere (it is on by default)
        const jb = q('#t-jump');
        jb.hidden = false;
        jb.addEventListener('pointerdown', e => { e.preventDefault(); jump(); navigator.vibrate?.(10); jb.classList.add('held'); });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) jb.addEventListener(ev, () => jb.classList.remove('held'));
    }
    if (pvp) {                                                                   // the arena: no camera, no carrying; instead Slide (which also holds the umbrella out)
        snapB.hidden = true; root.classList.add('pvp');
        for (const id of ['#t-kneel', '#t-album', '#t-reset', '#t-jenga']) q(id).hidden = true;
        const sb = q('#t-slide');
        sb.hidden = false;
        let sliding = false;
        const sdown = e => { e.preventDefault(); try { sb.setPointerCapture(e.pointerId); } catch { /* fine */ } if (sliding) return; sliding = true; sb.classList.add('held'); hold?.(true); };
        const sup = () => { if (!sliding) return; sliding = false; sb.classList.remove('held'); hold?.(false); };
        sb.addEventListener('pointerdown', sdown);
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) sb.addEventListener(ev, sup);
        sb.addEventListener('contextmenu', e => e.preventDefault());
    }

    /* ---- buttons ---- */
    /* These fire on the press itself, not on the click: with another thumb already down (walking), iPad and iPhone can drop the click. */
    const onPress = (btn, fn) => {
        btn.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button !== 0) return; e.preventDefault(); fn(); });
        btn.addEventListener('click', e => { if (e.detail === 0) fn(); });                  // (a screen reader or the keyboard: a click with no press before it)
    };
    onPress(snapB, () => snap());
    onPress(ball, () => { throwBall(); navigator.vibrate?.(10); });

    let carrying = false;                                                       // held down with a finger (or toggled by a screen reader)
    const down = e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        try { carry.setPointerCapture(e.pointerId); } catch { /* fine */ }
        carrying = true; grab(); navigator.vibrate?.(10);
        carry.classList.add('held'); carry.setAttribute('aria-pressed', 'true');
    };
    const up = () => {
        if (!carrying) return;
        carrying = false; release();
        carry.classList.remove('held'); carry.setAttribute('aria-pressed', 'false');
    };
    carry.addEventListener('pointerdown', down);
    carry.addEventListener('pointerup', up);
    carry.addEventListener('pointercancel', up);
    carry.addEventListener('lostpointercapture', up);
    carry.addEventListener('contextmenu', e => e.preventDefault());
    carry.addEventListener('click', e => {                                      // a click with no finger down = a screen reader or keyboard: it toggles instead
        if (e.detail !== 0) return;
        if (carrying) up(); else { carrying = true; grab(); carry.classList.add('held'); carry.setAttribute('aria-pressed', 'true'); }
    });

    /* ---- the menu ---- */
    const speeds = [['slow', 0.6], ['normal', 1], ['fast', 1.7]];
    const label = () => {
        q('#t-kneel').setAttribute('aria-pressed', String(isKneeling()));
        q('#t-kneel').textContent = isKneeling() ? 'Stand up' : 'Kneel';
        q('#t-hand').textContent = `Left-handed: ${prefs.lefty ? 'on' : 'off'}`;
        const sp = speeds.find(s => Math.abs(s[1] - prefs.look) < 0.01) || speeds[1];
        q('#t-speed').textContent = `Look speed: ${sp[0]}`;
        q('#t-reset').hidden = pvp || !canResetObjects();
        q('#t-jenga').hidden = pvp || !canResetJenga();
        q('#t-kneel').hidden = pvp; q('#t-album').hidden = pvp;
        if (sound) sndb.textContent = `Sound: ${sound.muted() ? 'off' : 'on'}`;
        if (fullscreen) fsb.textContent = fullscreen.active() ? 'Leave full screen' : 'Full screen';
    };
    const setMenu = open => {
        root.classList.toggle('menu-open', open); menu.hidden = !open; more.setAttribute('aria-expanded', String(open)); more.classList.toggle('on', open);
        if (open) label();
    };
    more.addEventListener('click', () => setMenu(menu.hidden));
    addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) setMenu(false); }, true);
    const reactRow = q('#t-react');
    if (react && faceUrl) {                                                       // tap a face: it pops up over your head for everyone
        reactRow.hidden = false;
        reactRow.querySelectorAll('button').forEach(bn => { const k = +bn.dataset.k; bn.innerHTML = `<img alt="" src="${faceUrl(k)}">`; bn.addEventListener('click', () => { react(k); setMenu(false); }); });
    }
    const sndb = q('#t-sound');
    if (sound) { sndb.hidden = false; sndb.addEventListener('click', () => { sound.toggle(); label(); }); }
    const fsb = q('#t-full');
    if (fullscreen) {
        fsb.hidden = false;
        fsb.addEventListener('click', () => { fullscreen.toggle(); setMenu(false); });
    }
    q('#t-kneel').addEventListener('click', () => { setKneel(!isKneeling()); label(); });
    q('#t-album').addEventListener('click', () => { setMenu(false); openAlbum(); });
    q('#t-reset').addEventListener('click', () => { resetObjects(); setMenu(false); toast('Objects put back'); });
    q('#t-jenga').addEventListener('click', () => { resetJenga(); setMenu(false); toast('Jenga rebuilt'); });
    q('#t-hand').addEventListener('click', () => { prefs.lefty = !prefs.lefty; savePrefs(); label(); });
    q('#t-speed').addEventListener('click', () => {
        const i = speeds.findIndex(s => Math.abs(s[1] - prefs.look) < 0.01);
        prefs.look = speeds[(i + 1) % speeds.length][1]; savePrefs(); label();
    });

    /* ---- first-visit hints and the sideways note ---- */
    const coach = q('#t-coach');
    let coachTimer = 0;
    const showCoach = () => {
        try { if (localStorage.getItem('eb_touch_coach') === '1') return; } catch { /* show it */ }
        coach.hidden = false;
        clearTimeout(coachTimer); coachTimer = setTimeout(dismissCoach, 9000);
    };
    function dismissCoach() {
        if (coach.hidden) return;
        coach.hidden = true; clearTimeout(coachTimer);
        try { localStorage.setItem('eb_touch_coach', '1'); } catch { /* fine */ }
    }
    const rot = q('#t-rotate');
    let rotDismissed = false;
    const checkRotate = () => { rot.hidden = rotDismissed || innerHeight <= innerWidth || innerWidth > 900; };
    rot.querySelector('button').addEventListener('click', () => { rotDismissed = true; checkRotate(); });
    addEventListener('resize', checkRotate); addEventListener('orientationchange', checkRotate);
    checkRotate();

    /* ---- every frame: light up Carry when there is something to pick up ---- */
    let last = '';
    function update({ canCarry, holding, umbrella = false }) {
        const state = `${canCarry ? 1 : 0}${holding ? 1 : 0}${umbrella ? 1 : 0}`;
        if (state === last) return;
        last = state;
        if (pvp) { const sp = q('#t-slide span'); if (sp) sp.textContent = umbrella ? 'Guard' : 'Slide'; }
        carry.classList.toggle('ready', !!canCarry && !holding);
    }

    return { update, coach: showCoach, dismissCoach, setMenu, get carrying() { return carrying; } };
}
