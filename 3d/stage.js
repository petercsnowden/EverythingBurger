/* A little preview picture (the tie in the tie box, the head in the mirror's box). Normally it has a small renderer of its own;
   on phones and tablets a second graphics context can use up the device's graphics memory (or fail to start at all, so the box would never open),
   so there the preview is drawn with the main renderer into a small off-screen target and copied onto a plain canvas. */
export function createStage({ THREE, main = null, canvas, w = 300, h = 400, shared = false }) {
    let own = null;
    if (!shared) {
        try {
            own = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
            own.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); own.setSize(w, h, false); own.outputColorSpace = THREE.SRGBColorSpace;
        } catch { own = null; }
    }
    if (own) return { render: (scene, cam) => own.render(scene, cam) };
    if (!main) return { render() {} };
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const buf = new Uint8Array(w * h * 4), img = new ImageData(w, h), row = w * 4, cc = new THREE.Color();
    return {
        render(scene, cam) {
            const prevRT = main.getRenderTarget(), prevA = main.getClearAlpha(); main.getClearColor(cc); const prevC = cc.getHex();
            main.setRenderTarget(rt); main.setClearColor(0x000000, 0); main.clear();
            main.render(scene, cam);
            main.readRenderTargetPixels(rt, 0, 0, w, h, buf);
            main.setRenderTarget(prevRT); main.setClearColor(prevC, prevA);
            for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);          // (turned the right way up)
            ctx.putImageData(img, 0, 0);
        },
    };
}
