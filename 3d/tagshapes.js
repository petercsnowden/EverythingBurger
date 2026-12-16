/* The shapes a floating name can have (press O to change yours). Each one is drawn with the same fat black marker outline as the original pill.
   drawTag(context, text, shape, width, height) paints the name, centred, into a width x height picture (512 x 128 is what the game uses). */
export const TAG_SHAPES = ['Pill', 'Speech bubble', 'Ticket stub', 'Price tag', 'Luggage label', 'Starburst', 'Sticky note', 'Banner'];

export function drawTag(c, text, shape, W, H) {
    c.clearRect(0, 0, W, H);
    shape = Number.isInteger(shape) && shape >= 0 && shape < TAG_SHAPES.length ? shape : 0;
    const font = s => `700 ${s}px "Averia Serif Libre", Georgia, serif`;
    const pad = [56, 70, 84, 96, 84, 140, 56, 100][shape];                     // (room the shape needs around the letters)
    let size = 66; c.font = font(size);
    while (c.measureText(text).width > W - pad - 14 && size > 22) { size -= 4; c.font = font(size); }
    const tw = c.measureText(text).width, w = Math.min(W - 8, tw + pad), x = (W - w) / 2;
    const ink = '#000';
    const fillStroke = (fill, lw = 10) => { c.fillStyle = fill; c.fill(); c.lineWidth = lw; c.strokeStyle = ink; c.lineJoin = 'round'; c.stroke(); };
    let ty = H / 2 + 3;
    c.save();
    if (shape === 0) {                                                       // the pill
        const y = 14, h = H - 28; c.beginPath(); c.roundRect(x, y, w, h, h / 2); fillStroke('#FFE49F');
    } else if (shape === 1) {                                                // a wobbly speech bubble with a tail
        const y = 10, h = H - 36, r = 22; ty = y + h / 2 + 3;
        c.beginPath(); c.moveTo(x + r, y);
        for (let i = 1; i <= 6; i++) c.quadraticCurveTo(x + r + (w - 2 * r) * (i - 0.5) / 6, y + (i % 2 ? -4 : 4), x + r + (w - 2 * r) * i / 6, y);
        c.quadraticCurveTo(x + w + 2, y, x + w, y + r); c.lineTo(x + w - 2, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        c.lineTo(W / 2 + 22, y + h); c.lineTo(W / 2 - 4, H - 8); c.lineTo(W / 2 - 14, y + h); c.lineTo(x + r, y + h);
        c.quadraticCurveTo(x, y + h, x + 2, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath(); fillStroke('#FFFFFF');
    } else if (shape === 2) {                                                // a ticket stub: notched ends and a dotted tear line
        const y = 16, h = H - 32, n = 14; ty = y + h / 2 + 3;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + w, y); c.arc(x + w, y + h / 2, n, -Math.PI / 2, Math.PI / 2, true); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.arc(x, y + h / 2, n, Math.PI / 2, -Math.PI / 2, true); c.closePath(); fillStroke('#FF9A66');
        c.setLineDash([2, 9]); c.lineCap = 'round'; c.lineWidth = 5; c.beginPath(); c.moveTo(x + 26, y + 8); c.lineTo(x + 26, y + h - 8); c.stroke(); c.setLineDash([]);
    } else if (shape === 3) {                                                // a price tag on a string
        const y = 14, h = H - 28, p = 40; ty = y + h / 2 + 3;
        c.beginPath(); c.moveTo(x + p, y); c.lineTo(x + w, y); c.lineTo(x + w, y + h); c.lineTo(x + p, y + h); c.lineTo(x, y + h / 2); c.closePath(); fillStroke('#FFE49F');
        c.beginPath(); c.arc(x + p - 4, y + h / 2, 8, 0, Math.PI * 2); fillStroke('#fff', 5);
        c.lineWidth = 5; c.strokeStyle = ink; c.beginPath(); c.moveTo(x + p - 4, y + h / 2); c.bezierCurveTo(x - 10, y + h / 2 - 20, x - 24, y + 8, x - 8, y + 2); c.stroke();
    } else if (shape === 4) {                                                // a luggage label with a stamp
        const y = 12, h = H - 24, p = 34; ty = y + h / 2 + 3;
        c.beginPath(); c.moveTo(x + p, y); c.lineTo(x + w - p, y); c.lineTo(x + w, y + p); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.lineTo(x, y + p); c.closePath(); fillStroke('#F4EBD0');
        c.beginPath(); c.arc(x + w / 2, y + 14, 6, 0, Math.PI * 2); fillStroke('#fff', 4);
        c.save(); c.translate(x + w - 30, y + h - 26); c.rotate(-0.35); c.strokeStyle = '#FF6031'; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(-10, 0); c.lineTo(10, 0); c.stroke(); c.restore();
    } else if (shape === 5) {                                                // a starburst
        const cy = H / 2, rx = w / 2, ry = H / 2 - 8, n = 18; c.beginPath();
        for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, k = i % 2 ? 0.82 : 1; c.lineTo(W / 2 + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k); }
        c.closePath(); fillStroke('#FFD23F', 9);
    } else if (shape === 6) {                                                // a sticky note, a little crooked
        const y = 14, h = H - 28; c.translate(W / 2, H / 2); c.rotate(-0.03); c.translate(-W / 2, -H / 2);
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w, y + h - 18); c.lineTo(x + w - 18, y + h); c.lineTo(x, y + h); c.closePath(); fillStroke('#FFF27A');
    } else {                                                                 // a banner ribbon with swallow-tail ends
        const y = 18, h = H - 36, t = 26; ty = y + h / 2 + 3;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w - t, y + h / 2); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.lineTo(x + t, y + h / 2); c.closePath(); fillStroke('#7CC6FF');
    }
    c.restore();
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font(size);
    c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = ink; c.strokeText(text, W / 2, ty); c.fillText(text, W / 2, ty);
}
