/* Photo looks that come with certain ties. Each one works on the finished picture (a canvas), after the denoise and halation, before the grain.
   Tie numbers follow the rack: 1 paper doll, 2 christmas tree, 5 blue, 6 window. */
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/* window: a light leak, as if the back of the camera let light in down one edge */
function lightLeak(cv) {
    const W = cv.width, H = cv.height, g = cv.getContext('2d');
    const side = Math.floor(Math.random() * 4), t = 0.25 + Math.random() * 0.5;            // which edge, and where along it
    const x0 = side === 0 ? 0 : side === 1 ? W : t * W, y0 = side === 2 ? 0 : side === 3 ? H : t * H;
    const R = Math.max(W, H) * (0.55 + Math.random() * 0.25);
    g.save();
    g.globalCompositeOperation = 'screen';
    let gr = g.createRadialGradient(x0, y0, 0, x0, y0, R);
    gr.addColorStop(0, 'rgba(255,236,170,0.95)'); gr.addColorStop(0.18, 'rgba(255,150,60,0.8)'); gr.addColorStop(0.45, 'rgba(255,70,50,0.38)'); gr.addColorStop(1, 'rgba(255,40,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // a second, smaller pink-orange bloom a little way along, and a faint streak across, like a stripe of fogged film
    const x1 = side < 2 ? x0 + (side === 0 ? 1 : -1) * W * 0.12 : x0 + W * 0.2, y1 = side < 2 ? y0 + H * 0.25 : y0 + (side === 2 ? 1 : -1) * H * 0.12;
    gr = g.createRadialGradient(x1, y1, 0, x1, y1, R * 0.4);
    gr.addColorStop(0, 'rgba(255,120,150,0.5)'); gr.addColorStop(1, 'rgba(255,90,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const horiz = side >= 2;
    const sl = horiz ? g.createLinearGradient(0, 0, W, 0) : g.createLinearGradient(0, 0, 0, H);
    const c = 0.2 + Math.random() * 0.6; sl.addColorStop(Math.max(0, c - 0.12), 'rgba(255,170,70,0)'); sl.addColorStop(c, 'rgba(255,170,70,0.22)'); sl.addColorStop(Math.min(1, c + 0.12), 'rgba(255,170,70,0)');
    g.fillStyle = sl; g.fillRect(0, 0, W, H);
    g.restore();
}

/* paper doll: halftone, a screen of round dots on cream paper, each dot in the colour of that bit of the picture */
function halftone(cv) {
    const W = cv.width, H = cv.height, cell = Math.max(5, Math.round(Math.max(W, H) / 130));
    const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
    const small = mk(gw, gh), sg = small.getContext('2d', { willReadFrequently: true });
    sg.imageSmoothingQuality = 'high'; sg.drawImage(cv, 0, 0, gw, gh);
    const d = sg.getImageData(0, 0, gw, gh).data;
    const g = cv.getContext('2d');
    g.save();
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff3da'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const i = (y * gw + x) * 4; let r = d[i], gg = d[i + 1], b = d[i + 2];
        const l = luma(r, gg, b), dark = Math.pow(1 - l, 0.8);
        const rad = cell * 0.78 * Math.sqrt(Math.min(1, dark * 1.15 + 0.06));
        if (rad < 0.5) continue;
        const m = Math.max(r, gg, b, 1), boost = Math.min(1.5, 200 / m);               // keep the ink colourful rather than dim
        g.fillStyle = `rgb(${Math.min(255, r * boost * 0.85) | 0},${Math.min(255, gg * boost * 0.85) | 0},${Math.min(255, b * boost * 0.85) | 0})`;
        const odd = (y & 1) ? cell * 0.5 : 0;                                              // every other row sits half a cell along, like a real screen
        g.beginPath(); g.arc(x * cell + cell / 2 + odd, y * cell + cell / 2, rad, 0, Math.PI * 2); g.fill();
    }
    g.restore();
}

/* christmas tree: a star filter, every bright point gets six streaking spikes */
function starFilter(cv) {
    const W = cv.width, H = cv.height, k = Math.min(1, 360 / Math.max(W, H));
    const small = mk(W * k, H * k), sg = small.getContext('2d', { willReadFrequently: true });
    sg.drawImage(cv, 0, 0, small.width, small.height);
    const sw = small.width, sh = small.height, d = sg.getImageData(0, 0, sw, sh).data;
    const cellSz = 7, best = new Map();
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4, l = luma(d[i], d[i + 1], d[i + 2]);
        if (l < 0.78) continue;
        const key = ((y / cellSz) | 0) * 1000 + ((x / cellSz) | 0), cur = best.get(key);
        if (!cur || l > cur.l) best.set(key, { x, y, l, r: d[i], g: d[i + 1], b: d[i + 2] });
    }
    const pts = [...best.values()].sort((a, b) => b.l - a.l).slice(0, 70);
    const g = cv.getContext('2d');
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const p of pts) {
        const x = p.x / k, y = p.y / k, s = (p.l - 0.7) / 0.3;
        const len = Math.max(W, H) * (0.025 + 0.07 * s * s), rot = 0.2;
        const mx = Math.max(p.r, p.g, p.b, 1), cr = 150 + 105 * p.r / mx, cg = 150 + 105 * p.g / mx, cb = 150 + 105 * p.b / mx;      // warm-white, leaning towards the light's own colour
        for (let a = 0; a < 6; a++) {
            const an = rot + a * Math.PI / 3, ex = Math.cos(an) * len, ey = Math.sin(an) * len;
            for (const sgn of [1, -1]) {
                const gr = g.createLinearGradient(x, y, x + sgn * ex, y + sgn * ey);
                gr.addColorStop(0, `rgba(${cr | 0},${cg | 0},${cb | 0},${0.55 * s + 0.15})`); gr.addColorStop(1, `rgba(${cr | 0},${cg | 0},${cb | 0},0)`);
                g.strokeStyle = gr; g.lineWidth = Math.max(1.2, W / 900 * (1 + s)); g.beginPath(); g.moveTo(x, y); g.lineTo(x + sgn * ex, y + sgn * ey); g.stroke();
            }
        }
        const gl = g.createRadialGradient(x, y, 0, x, y, len * 0.22);
        gl.addColorStop(0, `rgba(${cr | 0},${cg | 0},${cb | 0},${0.5 * s})`); gl.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gl; g.fillRect(x - len * 0.25, y - len * 0.25, len * 0.5, len * 0.5);
    }
    g.restore();
}

/* blue tie: a blue gel over the whole picture (shadows go deep blue, lights stay a pale blue) */
function blueGel(cv) {
    const W = cv.width, H = cv.height, g = cv.getContext('2d');
    g.save();
    g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgb(115,165,255)'; g.fillRect(0, 0, W, H);          // the gel itself
    g.globalCompositeOperation = 'screen'; g.fillStyle = 'rgba(10,30,150,0.35)'; g.fillRect(0, 0, W, H);        // lifts the shadows into blue rather than black
    g.restore();
}

const BY_TIE = { 1: halftone, 2: starFilter, 5: blueGel, 6: lightLeak };
export function applyTieFilter(cv, tie) { const f = BY_TIE[tie]; if (f) f(cv); return !!f; }
