/* Two rare skies.
   The aurora: on a few nights a month (the dates are picked from the calendar, so everybody who visits on one sees it) orange and blue ribbons flow
   across the night sky, and the music drops quieter. Add ?aurora to the page address to see it any night.
   A hot noon: on a clear day at midday the air shimmers, cicadas buzz and everything warms a little; under a roof or in a shadowed hall it cools off and the buzz fades. */
export function createSkyFx({ THREE, scene, camera, phys, sfx, music = null, museum = false, params = new URLSearchParams() }) {
    /* ------------------------------------------------ aurora */
    const hash = n => { const x = Math.sin(n * 91.3 + 17.7) * 43758.5453; return x - Math.floor(x); };
    const d = new Date(), dayKey = d.getFullYear() * 400 + Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
    const auroraDay = params.has('aurora') || hash(dayKey) < 0.12;
    const U = { uT: { value: 0 }, uAmt: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
        uniforms: U, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vUv; uniform float uT, uAmt;
            void main() {
                float a = vUv.x * 6.2831853, v = vUv.y;
                float sway = sin(a * 3.0 + uT * 0.18) * 1.4 + sin(a * 7.0 - uT * 0.11) * 0.7;
                float curtain = 0.5 + 0.5 * sin(a * 22.0 + sway * 2.0 + uT * 0.35);
                curtain *= 0.55 + 0.45 * sin(a * 5.0 - uT * 0.07 + 1.3);
                float edge = pow(max(0.0, 1.0 - v), 1.4) * smoothstep(0.0, 0.12, v);
                float band = smoothstep(0.25, 0.9, curtain) * edge;
                vec3 orange = vec3(1.0, 0.38, 0.19), blue = vec3(0.17, 0.55, 1.0), cream = vec3(1.0, 0.89, 0.62);
                float m = 0.5 + 0.5 * sin(a * 2.0 + uT * 0.05 + v * 3.0);
                vec3 col = mix(blue, orange, smoothstep(0.25, 0.75, m)); col = mix(col, cream, smoothstep(0.85, 1.0, band) * 0.35);
                gl_FragColor = vec4(col * band * uAmt * 2.2, 1.0);
            }`,
    });
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(1500, 1500, 900, 160, 1, true), mat);
    dome.frustumCulled = false; dome.renderOrder = -4; dome.visible = false; dome.raycast = () => {}; scene.add(dome);
    let amt = 0, photo = false;                          // (a ray-traced photo can't draw this shader sky: it breaks the photo, so the aurora is switched off while one is taken)
    dome.name = 'aurora_dome';

    /* ------------------------------------------------ hot noon */
    const css = document.createElement('style');
    css.textContent = `
    #hot-noon { position: fixed; inset: 0; z-index: 3; pointer-events: none; opacity: 0; transition: opacity 2.5s; background: radial-gradient(ellipse at 50% 22%, rgba(255,200,110,.30), rgba(255,140,50,.50) 78%); mix-blend-mode: multiply; }       /* (multiply: the white stone turns a baked amber, not snowy) */
    #hot-noon i { position: absolute; left: 0; right: 0; top: 38%; height: 34%; opacity: .55; background: repeating-linear-gradient(to bottom, rgba(255,236,200,.16) 0 2px, transparent 2px 9px); -webkit-mask-image: linear-gradient(transparent, #000 40%, #000 60%, transparent); mask-image: linear-gradient(transparent, #000 40%, #000 60%, transparent); animation: heat 2.6s ease-in-out infinite alternate; }
    @keyframes heat { from { transform: translate(-4px, 0) scaleY(1); } to { transform: translate(5px, -3px) scaleY(1.04); } }`;
    document.head.append(css);
    const heat = document.createElement('div'); heat.id = 'hot-noon'; heat.innerHTML = '<i></i>'; document.body.append(heat);
    let hot = 0, shade = 0, shadeT = 0, cic = -1;
    const up = { x: 0, y: 1, z: 0 }, pos = { x: 0, y: 0, z: 0 };
    const isNoon = (night, forced) => forced !== null ? forced === 0 : (() => { const t = (Date.now() / 1000 / 1800) % 1; return Math.abs(t - 0.3) < 0.09 && night < 0.03; })();
    let musicVol = 1;
    return {
        get aurora() { return amt; }, get hot() { return hot; },
        setPhotoMode(on) { photo = !!on; if (photo) dome.visible = false; heat.style.visibility = photo ? 'hidden' : ''; },
        update(dt, { night = 0, cloud = 0, kind = 'clear', forced = null, entered = true } = {}) {
            const t = performance.now() / 1000;
            /* aurora */
            const wantA = (auroraDay && night > 0.8 && cloud < 0.5 && (kind === 'clear' || kind === 'clock' || !kind)) ? 1 : 0;
            amt += (wantA - amt) * Math.min(1, dt * 0.5);
            dome.visible = amt > 0.01 && !photo; if (dome.visible) { U.uT.value = t; U.uAmt.value = amt; dome.position.set(camera.position.x, 620, camera.position.z); }
            { const mv = Math.round((1 - 0.65 * amt) * 20) / 20; if (mv !== musicVol) { musicVol = mv; sfx.setDuck('aurora', mv); } }
            /* hot noon */
            const wantH = museum && (kind === 'hotnoon' || ((kind === 'clear' || kind === 'clock' || !kind) && cloud < 0.3 && isNoon(night, forced))) ? 1 : 0;
            hot += (wantH - hot) * Math.min(1, dt * 0.35);
            shadeT -= dt;
            if (shadeT <= 0 && hot > 0.02 && phys?.castSurface) {                       // under a roof? (a ray straight up from your head)
                shadeT = 0.5; pos.x = camera.position.x; pos.y = camera.position.y; pos.z = camera.position.z;
                const h = phys.castSurface(pos, up, 14); shade = h && h.normal && h.normal.y < -0.4 ? 1 : 0;
            }
            const eff = hot * (shade ? 0.3 : 1);
            heat.style.opacity = String(Math.min(1, eff)); heat.style.display = hot > 0.01 ? 'block' : 'none';
            const cv = Math.round(eff * 20) / 20;
            if (cv !== cic && entered) { cic = cv; sfx.loop('cicadas', cv > 0.02, cv); }
        },
    };
}
