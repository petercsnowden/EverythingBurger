/* The wins leaderboard of the PvP arena, hung on the big blank stucco wall beside the stairs above the red button (the wall that faces east, along the flight going up from the landing). */
export const BOARD = {
    wallX: -53.34,           // where that wall is (checked again with a ray when the board is made)
    z: 0.8, y: 4.4,          // the middle of the board
    w: 6.4, h: 2.6,          // metres: the clear stretch of the wall between the stairs and the walkway above
    from: [-51.2, 4.4, 0.8], // where the check ray starts (it fires west at the wall)
};

export function createLeaderboardWall({ THREE, scene, root }) {
    const W = BOARD.w, H = BOARD.h;
    let wallX = BOARD.wallX;
    {
        scene.updateMatrixWorld(true);
        const targets = [];
        root.traverse(o => { if (o.isMesh && o.visible && o.name !== 'barrier') targets.push(o); });
        const mats = [];
        for (const m of targets) if (m.material && !mats.some(e => e[0] === m.material)) mats.push([m.material, m.material.side]);
        for (const [mm] of mats) mm.side = THREE.DoubleSide;
        const hit = new THREE.Raycaster(new THREE.Vector3(...BOARD.from), new THREE.Vector3(-1, 0, 0), 0, 12).intersectObjects(targets, false)[0];
        if (hit && Math.abs(hit.point.x - BOARD.wallX) < 0.6) wallX = hit.point.x;
        for (const [mm, side] of mats) mm.side = side;
    }

    const CW = 3072, CH = Math.round(CW * H / W);
    const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    let board = [];
    function draw() {
        const c = cv.getContext('2d');
        c.clearRect(0, 0, CW, CH);
        c.beginPath(); c.roundRect(10, 10, CW - 20, CH - 20, 60); c.fillStyle = '#FFE49F'; c.fill(); c.lineWidth = 16; c.strokeStyle = '#000'; c.stroke();
        const K = CW / 2048, font = (s, w = 700) => `${w} ${s * K}px "Averia Serif Libre", Georgia, serif`;
        c.fillStyle = '#000'; c.textBaseline = 'middle'; c.textAlign = 'center';
        c.font = font(90); c.fillText('PvP Wins Leaderboard', CW / 2, 110 * K);
        c.fillStyle = '#e02b2b'; c.font = font(120); c.fillText('❤', 330, 120); c.fillText('❤', CW - 330, 120);
        const colW = (CW - 200) / 2, top = 200 * K, rowH = (CH - top - 50) / 10;
        if (!board.length) { c.fillStyle = '#000'; c.font = font(60, 400); c.fillText('No winners yet. Be the first!', CW / 2, CH / 2 + 60); return; }
        const fs = rowH * 0.74 / K;
        for (let i = 0; i < 20; i++) {
            const e = board[i]; if (!e) continue;
            const col = Math.floor(i / 10), row = i % 10, x0 = 100 + col * colW, y = top + row * rowH + rowH / 2;
            c.fillStyle = '#000'; c.font = font(fs); c.textAlign = 'left'; c.fillText(`${i + 1}.`, x0 + 10, y);
            c.font = font(fs, 700); c.textAlign = 'left';
            let name = e.name; while (c.measureText(name).width > colW - 400 * K && name.length > 3) name = name.slice(0, -2) + '…';
            c.fillText(name, x0 + 130 * K, y);
            c.font = font(fs); c.textAlign = 'right'; c.fillText(String(e.wins), x0 + colW - 40, y);
        }
    }
    draw();
    document.fonts?.load('700 60px "Averia Serif Libre"').catch(() => {}).then(() => document.fonts?.ready).then(draw);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    mesh.name = 'leaderboard-wall';
    mesh.rotation.y = Math.PI / 2;                                             // faces east, into the stairwell (its left-to-right runs north)
    mesh.position.set(wallX + 0.03, BOARD.y, BOARD.z);
    scene.add(mesh);
    return { mesh, set(b) { board = Array.isArray(b) ? b.slice(0, 20) : []; draw(); tex.needsUpdate = true; } };
}
