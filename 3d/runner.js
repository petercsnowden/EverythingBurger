/* A tiny endless-runner (like the offline dino game) to pass the time while a photo develops.
   Space / Up / W / a tap jumps. The burger runs, pickles come at it, and it gets faster. Best score is remembered. */
export function createRunner(host) {
    const W = 560, H = 140, GROUND = 112;
    const wrap = document.createElement('div'); wrap.id = 'runner'; wrap.hidden = true;
    wrap.innerHTML = '<canvas aria-label="A small running game to play while the photo develops"></canvas><p>Space, W or tap to jump</p>';
    host.prepend(wrap);
    const cv = wrap.querySelector('canvas'), hint = wrap.querySelector('p');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);

    const css = document.createElement('style');
    css.textContent = `#runner { margin: 0 0 12px; text-align: center; }
    #runner[hidden] { display: none; }
    #runner canvas { display: block; width: min(560px, 82vw); aspect-ratio: ${W} / ${H}; margin: 0 auto; background: #FFF3CF; border: 3px solid #000; border-radius: 14px; touch-action: manipulation; cursor: pointer; box-shadow: 3px 4px 0 #000; }
    #runner p { margin: 6px 0 0 !important; font-size: 12px !important; opacity: .7; }`;
    document.head.append(css);

    let best = 0; try { best = +localStorage.getItem('eb_runner_best') || 0; } catch { /* fine */ }
    let on = false, raf = 0, last = 0;
    let s;
    function reset() { s = { y: 0, vy: 0, t: 0, speed: 230, score: 0, dead: false, obs: [], next: 0.9, clouds: [[120, 28], [330, 18], [500, 36]], ground: 0, deadT: 0 }; }
    reset();
    const jump = () => {
        if (!on) return;
        if (s.dead) { if (s.deadT > 0.35) reset(); return; }
        if (s.y === 0) s.vy = 470;
    };
    const onKey = e => { if (!on) return; if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) { if (!e.repeat) jump(); e.preventDefault(); } };
    addEventListener('keydown', onKey);
    cv.addEventListener('pointerdown', e => { e.preventDefault(); jump(); });

    function step(dt) {
        s.t += dt; s.ground = (s.ground + s.speed * dt) % 28;
        for (const c of s.clouds) { c[0] -= s.speed * 0.12 * dt; if (c[0] < -50) { c[0] = W + 30; c[1] = 14 + Math.random() * 32; } }
        if (s.dead) { s.deadT += dt; return; }
        s.speed = Math.min(520, 230 + s.t * 7); s.score += s.speed * dt * 0.05;
        s.vy -= 1500 * dt; s.y = Math.max(0, s.y + s.vy * dt); if (s.y === 0) s.vy = 0;
        s.next -= dt;
        if (s.next <= 0) {
            const k = Math.random(), w = k < 0.55 ? 16 : k < 0.85 ? 22 : 38, h = k < 0.55 ? 30 : k < 0.85 ? 44 : 30;
            s.obs.push({ x: W + 20, w, h, wide: w > 30 });
            s.next = 0.75 + Math.random() * 0.9 + 120 / s.speed;
        }
        for (const o of s.obs) o.x -= s.speed * dt;
        s.obs = s.obs.filter(o => o.x > -60);
        const bx = 56, bw = 26, bh = 30;                                  // the burger's body box (a little smaller than it looks)
        for (const o of s.obs) if (bx + bw - 4 > o.x + 3 && bx + 4 < o.x + o.w - 3 && s.y < o.h - 4) {
            s.dead = true; s.deadT = 0;
            if (s.score > best) { best = s.score; try { localStorage.setItem('eb_runner_best', String(Math.floor(best))); } catch { /* fine */ } }
        }
    }
    function line(w = 3) { g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = '#000'; }
    function burger(x, y, t) {                                           // x,y: bottom left of the body
        line(2.6);
        const run = s.dead ? 0 : Math.sin(t * 22) * 4, air = s.y > 0;
        g.fillStyle = '#FF6031';                                         // legs
        for (const [lx, ph] of [[x + 6, 1], [x + 17, -1]]) { g.beginPath(); g.moveTo(lx, y - 5); g.lineTo(lx + (air ? 3 : run * ph * 0.6), y + 0); g.stroke(); }
        g.fillStyle = '#E8A63C';                                         // bottom bun
        g.beginPath(); g.roundRect(x, y - 12, 28, 9, 4); g.fill(); g.stroke();
        g.fillStyle = '#5B2B14';                                         // patty
        g.beginPath(); g.roundRect(x - 2, y - 19, 32, 8, 4); g.fill(); g.stroke();
        g.fillStyle = '#7BC043';                                         // lettuce
        g.beginPath(); g.moveTo(x - 1, y - 19); for (let i = 0; i <= 6; i++) g.lineTo(x - 1 + i * 5, y - 19 + (i % 2 ? 4 : 0)); g.stroke();
        g.fillStyle = '#F4B547';                                         // top bun
        g.beginPath(); g.moveTo(x, y - 20); g.quadraticCurveTo(x + 14, y - 46, x + 28, y - 20); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#000';                                            // an eye (an X when it has lost)
        if (s.dead) { g.beginPath(); g.moveTo(x + 17, y - 33); g.lineTo(x + 22, y - 28); g.moveTo(x + 22, y - 33); g.lineTo(x + 17, y - 28); g.stroke(); }
        else { g.beginPath(); g.arc(x + 20, y - 30, 2, 0, 7); g.fill(); }
    }
    function pickle(o) {
        line(2.6); g.fillStyle = '#4C9A2A';
        g.beginPath(); g.roundRect(o.x, GROUND - o.h, o.w, o.h, 7); g.fill(); g.stroke();
        g.fillStyle = '#A8D86B'; for (let i = 0; i < Math.floor(o.h / 11); i++) { g.beginPath(); g.arc(o.x + o.w * (i % 2 ? 0.65 : 0.35), GROUND - o.h + 9 + i * 11, 2, 0, 7); g.fill(); }
    }
    function draw() {
        g.clearRect(0, 0, W, H);
        g.fillStyle = '#FFF3CF'; g.fillRect(0, 0, W, H);
        line(2); g.strokeStyle = 'rgba(0,0,0,.35)';
        for (const [cx, cy] of s.clouds) { g.beginPath(); g.moveTo(cx - 18, cy); g.quadraticCurveTo(cx - 10, cy - 12, cx, cy - 4); g.quadraticCurveTo(cx + 10, cy - 14, cx + 18, cy); g.stroke(); }
        line(3); g.beginPath(); g.moveTo(0, GROUND); g.lineTo(W, GROUND); g.stroke();
        g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,.45)'; g.beginPath(); for (let x = -s.ground; x < W; x += 28) { g.moveTo(x, GROUND + 8); g.lineTo(x + 8, GROUND + 8); g.moveTo(x + 14, GROUND + 15); g.lineTo(x + 17, GROUND + 15); } g.stroke();
        for (const o of s.obs) pickle(o);
        burger(56, GROUND - s.y, s.t);
        g.fillStyle = '#000'; g.font = '700 14px "Averia Serif Libre", Georgia, serif'; g.textAlign = 'right';
        g.fillText(`Best ${String(Math.floor(best)).padStart(4, '0')}   Score ${String(Math.floor(s.score)).padStart(4, '0')}`, W - 12, 20);
        if (s.dead) { g.textAlign = 'center'; g.font = '700 22px "Averia Serif Libre", Georgia, serif'; g.fillText('Game over', W / 2, 56); g.font = '14px "Averia Serif Libre", Georgia, serif'; g.fillText('Space or tap to play again', W / 2, 78); }
    }
    function loop(now) {
        if (!on) return;
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        step(dt); draw();
    }
    return {
        open() { if (on) return; reset(); on = true; wrap.hidden = false; last = performance.now(); raf = requestAnimationFrame(loop); },
        close() { on = false; wrap.hidden = true; cancelAnimationFrame(raf); },
        get active() { return on; },
    };
}
