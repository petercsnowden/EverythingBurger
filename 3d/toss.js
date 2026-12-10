/* Things to throw: a ball (press Q) and a bow (hold the left mouse button to pull the string back, let go to shoot).
   Everyone sees what anyone throws. A ball you throw is real physics on your computer, so it knocks the objects in the
   room about. When a ball or arrow hits a person, that person's own computer notices and knocks them back a little. */

export const TOSS = {
    ballSpeed: 11,           // m/s
    ballCooldown: 0.35,      // seconds between throws
    ballLife: 14,            // a ball disappears after this many seconds
    maxBalls: 12,            // ...or when there are more than this many in the room (oldest goes first)
    tapTime: 0.22,           // holding the mouse button longer than this starts pulling the bow
    drawTime: 0.9,           // seconds of pulling for a full draw
    arrowSpeedMin: 14, arrowSpeedMax: 40,
    arrowGravity: 6,         // (less than real gravity so shots fly nice and straight)
    arrowStick: 20,          // an arrow stays stuck in a wall this many seconds
    hitRadius: 0.38,         // how close to your body something has to pass to count as a hit (m)
    knock: 2.8,              // how hard a hit pushes you (m/s, it fades quickly: this is "a little")
    hitCooldown: 0.6,        // seconds before you can be hit again
};

export function createToss({ THREE, scene, camera, player, phys, mp, knockPlayer, eyeAboveFeet = 1.6 }) {
    const BALL_R = 0.09;
    const ORANGE = 0xff6031, INK = 0x1c1814, CREAM = 0xffe49f, BLUE = 0x95d4f0;

    /* ------------------------------------------------------------ what they look like */
    const ballGeo = new THREE.SphereGeometry(BALL_R, 20, 14);
    const ballMat = new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.6 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.8 });
    function makeBall() {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(ballGeo, ballMat));
        const band = new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 1.001, 0.008, 6, 28), stripeMat);
        g.add(band);
        return g;
    }
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xc58b4c, roughness: 0.8 });
    const tipMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.5 });
    const fletchMat = new THREE.MeshStandardMaterial({ color: BLUE, roughness: 0.9, side: THREE.DoubleSide });
    const ARROW_LEN = 0.78;
    function makeArrow() {                               // lies along +Z with the point forward
        const g = new THREE.Group();
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, ARROW_LEN, 6), shaftMat);
        shaft.rotation.x = Math.PI / 2; g.add(shaft);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 8), tipMat);
        tip.rotation.x = Math.PI / 2; tip.position.z = ARROW_LEN / 2 + 0.03; g.add(tip);
        for (let i = 0; i < 3; i++) {                                    // three little feathers at the back
            const fin = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.04), fletchMat);
            fin.rotation.y = Math.PI / 2; fin.position.set(0, 0.022, -ARROW_LEN / 2 + 0.06);
            const pivot = new THREE.Group(); pivot.rotation.z = (i * Math.PI * 2) / 3;
            pivot.add(fin); g.add(pivot);
        }
        g.traverse(o => { if (o.isMesh) o.castShadow = true; });
        return g;
    }

    /* ------------------------------------------------------------ everything in flight */
    const balls = [];                                    // { mesh, body, born, mine }
    const arrows = [];                                   // { mesh, p, v, stuck, age, mine }
    const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);

    function spawnBall(pos, vel, mine) {
        const mesh = makeBall();
        mesh.position.copy(pos); scene.add(mesh);
        const body = phys.addBall(pos, vel, mine, BALL_R);
        balls.push({ mesh, body, born: performance.now(), mine });
        while (balls.length > TOSS.maxBalls) removeBall(0);
    }
    function removeBall(i) {
        const b = balls[i];
        scene.remove(b.mesh); phys.removeBody(b.body);
        balls.splice(i, 1);
    }
    function spawnArrow(pos, vel, mine) {
        const mesh = makeArrow();
        mesh.position.copy(pos); scene.add(mesh);
        arrows.push({ mesh, p: pos.clone(), v: vel.clone(), stuck: false, age: 0, mine });
        orient(arrows[arrows.length - 1]);
        while (arrows.length > 24) { scene.remove(arrows[0].mesh); arrows.shift(); }
    }
    function orient(a) {
        _d.copy(a.v).normalize();
        a.mesh.quaternion.setFromUnitVectors(_z, _d);
        a.mesh.position.copy(a.p).addScaledVector(_d, -ARROW_LEN * 0.2);     // (the point leads; the middle follows)
    }

    /* ------------------------------------------------------------ BONK: a doodle where someone got hit */
    const splatTex = (() => {
        const c = document.createElement('canvas'); c.width = 256; c.height = 160;
        const g = c.getContext('2d');
        g.translate(128, 80);
        g.fillStyle = '#ffe49f'; g.strokeStyle = '#1c1814'; g.lineWidth = 7; g.lineJoin = 'round';
        g.beginPath();
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 54 : 78; g.lineTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.95); }
        g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#1c1814'; g.font = '44px "Damsterdam", "Averia Serif Libre", Georgia, cursive'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('BONK', 0, 4);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        return t;
    })();
    const splats = [];
    function splat(p) {
        const mat = new THREE.SpriteMaterial({ map: splatTex, transparent: true, depthTest: false, toneMapped: false });
        const s = new THREE.Sprite(mat);
        s.scale.set(0.8, 0.5, 1); s.position.set(p[0], p[1] + 0.3, p[2]); s.renderOrder = 998;
        s.raycast = () => {};
        scene.add(s); splats.push({ s, age: 0 });
    }

    /* ------------------------------------------------------------ throwing a ball */
    let ballCool = 0;
    function throwBall() {
        if (ballCool > 0) return;
        ballCool = TOSS.ballCooldown;
        camera.getWorldDirection(_d);
        const pos = camera.position.clone().addScaledVector(_d, 0.55); pos.y -= 0.12;
        const vel = _d.clone().multiplyScalar(TOSS.ballSpeed); vel.y += 1.8;
        spawnBall(pos, vel, true);
        mp?.sendToss('ball', [pos.x, pos.y, pos.z], [vel.x, vel.y, vel.z]);
    }

    /* ------------------------------------------------------------ the bow */
    const bow = new THREE.Group();
    bow.visible = false;
    {
        const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
        const limb = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.36, 0), new THREE.Vector3(0, 0, -0.26), new THREE.Vector3(0, -0.36, 0)), 24, 0.013, 6), wood);
        bow.add(limb);
        bow.userData.stringGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.36, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.36, 0)]);
        bow.userData.string = new THREE.Line(bow.userData.stringGeo, new THREE.LineBasicMaterial({ color: 0xfff3cf }));
        bow.add(bow.userData.string);
        const drawnArrow = makeArrow();
        drawnArrow.rotation.y = Math.PI;                              // (the point faces forward, which is -Z for a camera)
        drawnArrow.position.z = 0.04 - ARROW_LEN / 2;
        bow.userData.arrow = drawnArrow;
        bow.add(drawnArrow);
        bow.position.set(0.2, -0.18, -0.55);
        if (!camera.parent) scene.add(camera);
        camera.add(bow);
    }
    const meter = document.createElement('div');
    meter.id = 'draw-meter'; meter.className = 'hidden'; meter.innerHTML = '<i></i>';
    const style = document.createElement('style');
    style.textContent = `
    #draw-meter { position: fixed; left: 50%; top: calc(50% + 34px); z-index: 12; width: 120px; height: 12px; margin-left: -60px; background: var(--paper, #fff3cf); border: 2.5px solid var(--ink, #1c1814); border-radius: 30px 16px 28px 18px / 18px 28px 16px 30px; box-shadow: 2px 3px 0 var(--ink, #1c1814); overflow: hidden; pointer-events: none; }
    #draw-meter.hidden { display: none; }
    #draw-meter i { display: block; height: 100%; width: 0; background: var(--orange, #FF6031); }
    body.photo-on #draw-meter, body.album-on #draw-meter { display: none !important; }`;
    document.head.append(style, meter);

    let holding = false, holdT = 0, drawing = false, drawT = 0, bowCool = 0;
    function pressStart() { holding = true; holdT = 0; drawing = false; drawT = 0; }
    function cancel() { holding = false; drawing = false; bow.visible = false; meter.classList.add('hidden'); }
    /* Let go of the mouse button. Returns true if that was a quick tap (the caller then does its normal click action). */
    function pressEnd() {
        if (!holding) return false;
        const wasDrawing = drawing, charge = Math.min(1, drawT / TOSS.drawTime);
        cancel();
        if (!wasDrawing) return true;
        if (bowCool > 0) return false;
        bowCool = 0.5;
        const speed = TOSS.arrowSpeedMin + (TOSS.arrowSpeedMax - TOSS.arrowSpeedMin) * charge;
        camera.getWorldDirection(_d);
        const pos = camera.position.clone().addScaledVector(_d, 0.6); pos.y -= 0.08;
        const vel = _d.clone().multiplyScalar(speed);
        spawnArrow(pos, vel, true);
        mp?.sendToss('arrow', [pos.x, pos.y, pos.z], [vel.x, vel.y, vel.z]);
        return false;
    }

    /* ------------------------------------------------------------ somebody (else) was hit */
    let hitCool = 0;
    function distToSegment(p, a, b) {
        _v.copy(b).sub(a); const l2 = _v.lengthSq();
        const t = l2 > 0 ? THREE.MathUtils.clamp(_d.copy(p).sub(a).dot(_v) / l2, 0, 1) : 0;
        return _d.copy(a).addScaledVector(_v, t).distanceTo(p);
    }
    const _top = new THREE.Vector3(), _bot = new THREE.Vector3(), _pt = new THREE.Vector3();
    function hitMe(kind, at, vx, vz) {
        if (hitCool > 0) return false;
        hitCool = TOSS.hitCooldown;
        const l = Math.hypot(vx, vz) || 1;
        knockPlayer(vx / l * TOSS.knock, vz / l * TOSS.knock);
        splat(at);
        mp?.sendHit(kind, at);
        return true;
    }
    function bodyAxis() {                                    // my body as a line from head to waist
        _top.set(player.pos.x, player.pos.y - 0.1, player.pos.z);
        _bot.set(player.pos.x, player.pos.y - eyeAboveFeet + 0.35, player.pos.z);
    }

    mp?.setTossHandler({
        remote(m) {
            const pos = new THREE.Vector3(...m.p), vel = new THREE.Vector3(...m.v);
            if (m.k === 'ball') spawnBall(pos, vel, false); else spawnArrow(pos, vel, false);
        },
        hit(m) { splat(m.p); },
    });

    /* ------------------------------------------------------------ each frame */
    const _sp = new THREE.Vector3();
    function update(dt) {
        ballCool = Math.max(0, ballCool - dt); bowCool = Math.max(0, bowCool - dt); hitCool = Math.max(0, hitCool - dt);

        if (holding) {
            holdT += dt;
            if (!drawing && holdT > TOSS.tapTime) { drawing = true; drawT = 0; bow.visible = true; meter.classList.remove('hidden'); }
            if (drawing) {
                drawT += dt;
                const f = Math.min(1, drawT / TOSS.drawTime);
                meter.firstChild.style.width = `${Math.round(f * 100)}%`;
                const pull = 0.04 + f * 0.3;
                const pos = bow.userData.stringGeo.attributes.position;
                pos.setZ(1, pull); pos.needsUpdate = true;
                bow.userData.arrow.position.z = pull - ARROW_LEN / 2;
            }
        }

        bodyAxis();
        // balls: follow their physics bodies; a ball from someone else that reaches me bonks me
        for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            const t = b.body.translation(), r = b.body.rotation();
            b.mesh.position.set(t.x, t.y, t.z); b.mesh.quaternion.set(r.x, r.y, r.z, r.w);
            if (performance.now() - b.born > TOSS.ballLife * 1000 || t.y < -200) { removeBall(i); continue; }
            if (!b.mine && hitCool <= 0) {
                const lv = b.body.linvel();
                if (Math.hypot(lv.x, lv.y, lv.z) > 3 && distToSegment(_sp.set(t.x, t.y, t.z), _top, _bot) < TOSS.hitRadius) {
                    hitMe('ball', [t.x, t.y, t.z], lv.x, lv.z);
                    removeBall(i);
                }
            }
        }
        // arrows: fly in short straight steps, stopping at whatever they meet
        for (let i = arrows.length - 1; i >= 0; i--) {
            const a = arrows[i];
            a.age += dt;
            if (a.stuck) { if (a.age > a.expires) { scene.remove(a.mesh); arrows.splice(i, 1); } continue; }
            a.v.y -= TOSS.arrowGravity * dt;
            const step = a.v.length() * dt;
            _d.copy(a.v).normalize();
            const hit = phys.castShot(a.p, _d, step + 0.05);
            if (!a.mine && hitCool <= 0) {                      // does it pass through me?
                _pt.copy(a.p).addScaledVector(_d, Math.min(step, hit ? hit.dist : step));
                if (distToSegment(_pt, _top, _bot) < TOSS.hitRadius) {
                    hitMe('arrow', [_pt.x, _pt.y, _pt.z], a.v.x, a.v.z);
                    scene.remove(a.mesh); arrows.splice(i, 1);
                    continue;
                }
            }
            if (hit) {
                a.p.set(hit.point.x, hit.point.y, hit.point.z);
                a.stuck = true; a.age = 0;
                if (hit.item) {
                    if (a.mine) phys.pushItem(hit.item, _d, Math.min(6, a.v.length() * 0.14), hit.point);
                    a.expires = 0.6;                              // it bounces off things that move
                } else a.expires = TOSS.arrowStick;
                a.mesh.position.copy(a.p).addScaledVector(_d, -ARROW_LEN * 0.35);   // sunk in a little way
                if (a.expires === 0.6) a.mesh.visible = false;
            } else {
                a.p.addScaledVector(_d, step);
                orient(a);
            }
        }
        for (let i = splats.length - 1; i >= 0; i--) {
            const s = splats[i]; s.age += dt;
            s.s.position.y += dt * 0.35;
            s.s.material.opacity = Math.max(0, 1 - Math.max(0, s.age - 0.5) / 0.7);
            if (s.age > 1.2) { scene.remove(s.s); s.s.material.dispose(); splats.splice(i, 1); }
        }
    }

    return { update, throwBall, pressStart, pressEnd, cancel, get drawing() { return drawing; }, get holding() { return holding; } };
}
