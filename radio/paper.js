/* PAPER: a white sheet, pleated by the broadcast. Every fold is one moment of
 * sound: the louder it was, the deeper the fold. */
import { byId, calm, fitCanvas, isLook, animation } from "./bits.js";

const FOLDS = 64;
const FRAGMENT = `#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec2 size; uniform float head; uniform float unit; uniform float fold[${FOLDS}];
float deep(float k) {
    float j = mod(k, ${FOLDS}.0); float v = 0.0;
    for (int i = 0; i < ${FOLDS}; i++) { if (abs(float(i) - j) < 0.5) v = fold[i]; }
    return v;
}
float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
    vec2 p = gl_FragCoord.xy / unit;
    float H = size.y / unit;
    float y = p.y / H;
    /* The sheet hangs in a slow curve, and lies flat where the words are. */
    float x = p.x + 0.34 * sin(y * 2.3 + 0.5) + 0.1 * sin(y * 5.1 + p.x * 0.35);
    float s = head - (size.x / unit - x) * 2.35;
    float k = floor(s), f = s - k;
    float a = deep(k), b = deep(k - 1.0), c = deep(k + 1.0);
    float calmness = smoothstep(0.30, 0.66, y);
    /* One pleat: a long slope up, a short one down, sizes blending into neighbors. */
    float crest = 0.7;
    float up = mix(b, a, smoothstep(0.0, crest, f)), down = mix(a, c, smoothstep(crest, 1.0, f) * 0.5);
    float slope = f < crest ? up / crest * sin(f / crest * 3.14159) * 0.9 + up * 0.25 : -down / (1.0 - crest) * (0.55 + 0.45 * sin((f - crest) / (1.0 - crest) * 3.14159));
    slope *= calmness;
    float rise = (f < crest ? f / crest : (1.0 - f) / (1.0 - crest)) * a * calmness;
    vec3 n = normalize(vec3(-slope * 0.62, -0.06 * slope, 1.0));
    float light = dot(n, normalize(vec3(-0.62, 0.42, 0.78)));
    float flatLight = 0.78 / length(vec3(0.62, 0.42, 0.78));
    float v = mix(0.99, 0.925, calmness) + (light - flatLight) * 0.40;
    v -= (1.0 - smoothstep(0.0, 0.34, f)) * 0.12 * min(1.0, b * 1.5) * calmness;   /* the shade a fold casts on the next */
    v += (grain(gl_FragCoord.xy * 0.75) - 0.5) * 0.009;
    v = min(v, 1.0);
    vec3 shade = mix(vec3(0.50, 0.53, 0.60), vec3(1.0), clamp((v - 0.45) / 0.55, 0.0, 1.0));
    gl_FragColor = vec4(shade, 1.0);
}`;

export function setUpPaper(radio, music) {
    const { STATIONS } = radio;
    const canvas = byId("paper-canvas");
    const on = () => isLook("paper");
    const folds = new Float32Array(FOLDS);
    /* A gentle sheet to begin with. */
    folds.forEach((_, i) => { folds[i] = 0.2 + 0.16 * Math.sin(i * 0.7) + 0.08 * Math.sin(i * 2.3); });
    let head = FOLDS;
    let peak = 0;
    let gl = null;
    let at = null;
    let tried = false;
    let buttons = [];

    function start() {
        tried = true;
        gl = canvas.getContext("webgl", { antialias: false, alpha: false });
        if (!gl) {
            return;
        }
        gl.getExtension("OES_standard_derivatives");
        const program = gl.createProgram();
        for (const [type, source] of [[gl.VERTEX_SHADER, "attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
            const s = gl.createShader(type);
            gl.shaderSource(s, source);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
                console.error("paper", gl.getShaderInfoLog(s));
                gl = null;
                return;
            }
            gl.attachShader(program, s);
        }
        gl.linkProgram(program);
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const p = gl.getAttribLocation(program, "p");
        gl.enableVertexAttribArray(p);
        gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
        at = Object.fromEntries(["size", "head", "unit", "fold"].map((n) => [n, gl.getUniformLocation(program, n)]));
    }

    const wake = animation(() => on() && gl, (t, dt) => {
        const playing = radio.playing();
        const m = music.read(t, dt);
        const loud = Math.min(1, m.voice * 0.6 + m.low * 0.5 + m.high * 0.1);
        if (playing && (loud > 0 || music.real)) {
            const before = Math.floor(head);
            head += dt * (calm.matches ? 0.15 : 0.85);
            peak += (loud - peak) * Math.min(1, dt * (loud > peak ? 9 : 2.2));
            const k = Math.floor(head);
            if (k !== before) {
                folds[k % FOLDS] = 0;
            }
            /* The newest fold is still being made; the next waits off the edge. */
            folds[k % FOLDS] = Math.max(folds[k % FOLDS] * 0.995, 0.06 + peak * 0.95 * Math.min(1, (head - k) * 2.5));
            folds[(k + 1) % FOLDS] = 0.05;
        }
        const changed = fitCanvas(canvas, 1.5);
        gl.viewport(0, 0, canvas.width, canvas.height);
        const scale = canvas.width / Math.max(1, canvas.clientWidth);
        gl.uniform2f(at.size, canvas.width, canvas.height);
        gl.uniform1f(at.head, head);
        gl.uniform1f(at.unit, scale * Math.max(130, Math.min(canvas.clientWidth, 1100) * 0.24));
        gl.uniform1fv(at.fold, folds);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return playing || changed;
    });
    new ResizeObserver(() => wake()).observe(canvas);

    function rebuild() {
        buttons = radio.stationButtons(byId("paper-keys"), (b, s) => { b.textContent = s.dial; });
    }
    function draw() {
        if (!on()) {
            return;
        }
        if (!tried) {
            start();
        }
        buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === radio.index())));
        wake();
    }
    rebuild();
    return { draw, rebuild, show: draw };
}
