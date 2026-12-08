/* Photo denoiser for the room's ray-traced pictures.
 *
 * What it does, in order:
 *   1. measures how noisy the picture is (so a clean picture is barely touched and a grainy one is cleaned more),
 *   2. removes "fireflies" (single over-bright specks that path tracing leaves behind),
 *   3. runs a non-local-means filter: every pixel is averaged with pixels elsewhere whose *surroundings* look the
 *      same, which smooths flat areas and gradients but keeps edges, posters and text sharp,
 *   4. mixes a little of the original grain back in so the result doesn't look plastic.
 *
 * It works on plain RGBA pixels, so it needs no GPU. This one file is used two ways:
 *   - imported by 3d.js (export denoiseRGBA), and
 *   - started as a module Worker by 3d.js, so the page stays responsive while it works.
 */

export function denoiseRGBA(data, W, H, opts = {}, onProgress) {
    const strength = opts.strength ?? 1;          // 0.5 gentle ... 2 heavy
    const keepGrain = opts.keepGrain ?? 0.1;      // 0-1: how much of the original grain to leave in
    const N = W * H;

    /* ---- planes (0..255 floats) ---- */
    let R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) { R[i] = data[j]; G[i] = data[j + 1]; B[i] = data[j + 2]; }

    /* ---- 1. how noisy is it? (Immerkaer's method: the median response of a noise-only filter) ---- */
    const sigma = estimateSigma(R, G, B, W, H);
    if (sigma < 1.2) { onProgress?.(1); return { sigma, skipped: true }; }          // already clean

    /* ---- 2. fireflies ---- */
    despeckle(R, G, B, W, H, Math.max(28, 4.5 * sigma));

    /* ---- 3. non-local means ---- */
    const search = N > 2.6e6 ? 3 : 4;             // how far away (pixels) to look for look-alikes
    const pr = 2;                                 // patch radius: 5x5 patches
    const m = search + pr;                        // padding so no edge special-cases are needed
    const PW = W + 2 * m, PH = H + 2 * m;
    const PR = pad(R, W, H, m), PG = pad(G, W, H, m), PB = pad(B, W, H, m);

    const h = Math.max(0.5, 0.8 * strength) * sigma;
    const h2inv = 1 / (h * h);
    const noise2 = 2 * sigma * sigma;
    const LUT = new Float32Array(256);
    for (let i = 0; i < 256; i++) LUT[i] = Math.exp(-i / 16);

    const accR = new Float32Array(N), accG = new Float32Array(N), accB = new Float32Array(N);
    const wsum = new Float32Array(N), wmax = new Float32Array(N);

    const bw = W + 2 * pr, bh = H + 2 * pr;
    const D = new Float32Array(bw * bh);          // per-pixel colour difference for the current offset
    const Hs = new Float32Array(W * bh);          // ... summed across the patch width
    const area = (2 * pr + 1) * (2 * pr + 1);
    const win = 2 * pr + 1;

    const total = (2 * search + 1) * search + search;     // offsets in the half-plane
    let doneOff = 0, lastReport = -1;

    for (let dy = 0; dy <= search; dy++) {
        for (let dx = dy === 0 ? 1 : -search; dx <= search; dx++) {
            /* colour difference between every pixel and the one at (+dx,+dy) */
            for (let yy = 0; yy < bh; yy++) {
                const p0 = (m - pr + yy) * PW + (m - pr);
                const q0 = p0 + dy * PW + dx;
                let o = yy * bw;
                for (let xx = 0; xx < bw; xx++, o++) {
                    const dr = PR[p0 + xx] - PR[q0 + xx];
                    const dg = PG[p0 + xx] - PG[q0 + xx];
                    const db = PB[p0 + xx] - PB[q0 + xx];
                    D[o] = (dr * dr + dg * dg + db * db) * (1 / 3);
                }
            }
            /* sum over the patch: across, then down (running sums) */
            for (let yy = 0; yy < bh; yy++) {
                const row = yy * bw;
                let s = 0;
                for (let k = 0; k < win; k++) s += D[row + k];
                const out = yy * W;
                Hs[out] = s;
                for (let x = 1; x < W; x++) { s += D[row + x + win - 1] - D[row + x - 1]; Hs[out + x] = s; }
            }
            /* turn patch distance into a weight and accumulate (for both pixels of each pair) */
            for (let x = 0; x < W; x++) {
                let s = 0;
                for (let k = 0; k < win; k++) s += Hs[k * W + x];
                for (let y = 0; y < H; y++) {
                    if (y > 0) s += Hs[(y + win - 1) * W + x] - Hs[(y - 1) * W + x];
                    const ex = (s / area - noise2) * h2inv;
                    if (ex >= 16) continue;
                    const w = LUT[ex <= 0 ? 0 : (ex * 16) | 0];
                    const i = y * W + x;
                    const qi = (y + m + dy) * PW + (x + m + dx);
                    const pi = (y + m) * PW + (x + m);
                    accR[i] += w * PR[qi]; accG[i] += w * PG[qi]; accB[i] += w * PB[qi];
                    wsum[i] += w; if (w > wmax[i]) wmax[i] = w;
                    const qx = x + dx, qy = y + dy;
                    if (qx >= 0 && qx < W && qy < H) {
                        const j = qy * W + qx;
                        accR[j] += w * PR[pi]; accG[j] += w * PG[pi]; accB[j] += w * PB[pi];
                        wsum[j] += w; if (w > wmax[j]) wmax[j] = w;
                    }
                }
            }
            doneOff++;
        }
        const pct = Math.min(0.99, doneOff / total);
        if (onProgress && pct - lastReport >= 0.02) { lastReport = pct; onProgress(pct); }
    }

    /* ---- 4. write back, keeping a touch of the original grain ---- */
    const keep = Math.min(1, Math.max(0, keepGrain / Math.max(0.5, strength)));
    for (let i = 0, j = 0; i < N; i++, j += 4) {
        const wc = wmax[i] > 0 ? wmax[i] : 1, inv = 1 / (wsum[i] + wc);     // no look-alikes found: keep the pixel as it is
        const nr = (accR[i] + wc * R[i]) * inv, ng = (accG[i] + wc * G[i]) * inv, nb = (accB[i] + wc * B[i]) * inv;
        data[j] = nr + (R[i] - nr) * keep;
        data[j + 1] = ng + (G[i] - ng) * keep;
        data[j + 2] = nb + (B[i] - nb) * keep;
    }
    onProgress?.(1);
    return { sigma, skipped: false };
}

/* mirror-pad a plane by m pixels on every side */
function pad(src, W, H, m) {
    const PW = W + 2 * m, PH = H + 2 * m, out = new Float32Array(PW * PH);
    const refl = (i, n) => { if (i < 0) i = -i - 1; if (i >= n) i = 2 * n - 1 - i; return i < 0 ? 0 : i >= n ? n - 1 : i; };
    for (let y = 0; y < PH; y++) {
        const sy = refl(y - m, H) * W;
        for (let x = 0; x < PW; x++) out[y * PW + x] = src[sy + refl(x - m, W)];
    }
    return out;
}

/* Per-channel noise level. Looks at small blocks of the brightness plane: in flat areas the variation inside a block
   is pure noise, so a low percentile of the block variances is the noise level. (This still works when the noise is
   a little smoothed, which a "high-frequency only" measure would miss.) */
function estimateSigma(R, G, B, W, H) {
    const bs = 7, vars = [];
    for (let by = 0; by + bs <= H; by += bs) {
        for (let bx = 0; bx + bs <= W; bx += bs) {
            let s = 0, s2 = 0;
            for (let y = by; y < by + bs; y++) {
                for (let x = bx; x < bx + bs; x++) {
                    const i = y * W + x, l = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i];
                    s += l; s2 += l * l;
                }
            }
            const n = bs * bs;
            vars.push(Math.max(0, (s2 - s * s / n) / (n - 1)));
        }
    }
    if (!vars.length) return 0;
    vars.sort((p, q) => p - q);
    const p = vars[Math.floor(vars.length * 0.15)];
    const sigmaLuma = Math.sqrt(p / 0.79);          // 15th percentile of a chi-square with 48 degrees of freedom is about 0.79 of the mean
    return Math.min(40, sigmaLuma / 0.85);
}

/* replace isolated bright specks with the median of their neighbours */
function despeckle(R, G, B, W, H, margin) {
    const lum = new Float32Array(W * H);
    for (let i = 0; i < lum.length; i++) lum[i] = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i];
    const hits = [];
    for (let y = 0; y < H; y++) {
        const y0 = y > 0 ? y - 1 : y, y1 = y < H - 1 ? y + 1 : y;
        for (let x = 0; x < W; x++) {
            const x0 = x > 0 ? x - 1 : x, x1 = x < W - 1 ? x + 1 : x;
            let mx = -1;
            for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
                if (xx === x && yy === y) continue;
                const v = lum[yy * W + xx]; if (v > mx) mx = v;
            }
            if (lum[y * W + x] > mx + margin) hits.push(y * W + x);
        }
    }
    const med = a => { a.sort((p, q) => p - q); const n = a.length; return n & 1 ? a[n >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2; };
    const fix = (list, rad, skipInner) => {
        for (const i of list) {
            const x = i % W, y = (i / W) | 0, r = [], g = [], b = [];
            for (let yy = Math.max(0, y - rad); yy <= Math.min(H - 1, y + rad); yy++) for (let xx = Math.max(0, x - rad); xx <= Math.min(W - 1, x + rad); xx++) {
                if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) <= skipInner) continue;
                const j = yy * W + xx; r.push(R[j]); g.push(G[j]); b.push(B[j]);
            }
            if (r.length) { R[i] = med(r); G[i] = med(g); B[i] = med(b); }
        }
    };
    fix(hits, 1, 0);                                  // single-pixel specks: median of the 8 neighbours

    // Second look for 2x2 specks (their neighbours are bright too): compare against the ring two pixels out.
    for (let i = 0; i < lum.length; i++) lum[i] = 0.2126 * R[i] + 0.7152 * G[i] + 0.0722 * B[i];
    const big = [];
    for (let y = 2; y < H - 2; y++) {
        for (let x = 2; x < W - 2; x++) {
            let mx = -1;
            for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) {
                if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) < 2) continue;
                const v = lum[yy * W + xx]; if (v > mx) mx = v;
            }
            if (lum[y * W + x] > mx + margin * 1.5) big.push(y * W + x);
        }
    }
    fix(big, 2, 1);                                   // median of the ring around it
}

/* Worker entry: the page posts { data, W, H, opts } and gets progress messages, then { data } back. */
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    self.onmessage = e => {
        const { data, W, H, opts } = e.data;
        const px = new Uint8ClampedArray(data);
        const info = denoiseRGBA(px, W, H, opts, p => self.postMessage({ progress: p }));
        self.postMessage({ data: px.buffer, info }, [px.buffer]);
    };
}
