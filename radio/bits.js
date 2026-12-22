/* Small things the newer looks share. */
/* Printing inks, one per station. */
export const INKS = ["#7b1e2b", "#17365c", "#1e4d3b", "#94640f", "#4d2a5a", "#8a3d17", "#2d5563", "#3b3f48"];
export const calm = matchMedia("(prefers-reduced-motion: reduce)");
export const byId = (id) => document.getElementById(id);
export const isLook = (name) => document.documentElement.dataset.look === name;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.append(...children.filter(Boolean));
    return node;
}

/* Runs `step(time, seconds)` every frame while `on()` is true. */
export function animation(on, step) {
    let frame = 0;
    let last = 0;
    function tick(now) {
        frame = 0;
        if (!on() || document.hidden) {
            return;
        }
        const dt = Math.min(0.05, (now - last) / 1000) || 0.016;
        last = now;
        if (step(now / 1000, dt) !== false) {
            frame = requestAnimationFrame(tick);
        }
    }
    const wake = () => {
        if (!frame && on() && !document.hidden) {
            last = performance.now();
            frame = requestAnimationFrame(tick);
        }
    };
    document.addEventListener("visibilitychange", wake);
    return wake;
}

/* Matches a canvas to its size on screen. True if it changed. */
export function fitCanvas(canvas, most = 2) {
    const k = Math.min(devicePixelRatio || 1, most);
    const w = Math.round(canvas.clientWidth * k), h = Math.round(canvas.clientHeight * k);
    if (canvas.width === w && canvas.height === h) {
        return false;
    }
    canvas.width = w;
    canvas.height = h;
    return true;
}
