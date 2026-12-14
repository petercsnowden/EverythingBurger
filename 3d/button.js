/* The red PvP button on the landing at the top of the lower stairs.
   Look at it and click: it plays its press animation, then calls onPress (which takes you to / from the arena). */
export async function createPvpButton({ THREE, scene, camera, loader, phys, spot, hint = 'Click to enter the PvP arena', onPress, toast = null }) {
    const gltf = await loader.loadAsync('models/button.glb');
    const group = gltf.scene;
    group.scale.setScalar(spot.scale ?? 0.25);
    const floor = phys?.groundAt?.(spot.x, spot.z, spot.y + 3) ?? spot.y;
    group.position.set(spot.x, Number.isFinite(floor) && Math.abs(floor - spot.y) < 1 ? floor : spot.y, spot.z);
    group.rotation.y = spot.yaw ?? 0;
    group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.userData.pvpButton = true; } });
    scene.add(group);
    group.updateMatrixWorld(true);

    // a solid base, so you walk around it rather than through it
    const box = new THREE.Box3().setFromObject(group);
    const R = (box.max.x - box.min.x) / 2 * 0.9;
    phys?.addBox?.(spot.x - R, spot.x + R, box.min.y, box.max.y - 0.05, spot.z - R, spot.z + R);

    // The part you can click reaches a little higher than the button itself, so it is easy to hit without looking straight down at it.
    const pickBox = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, box.max.y - box.min.y + 0.6, 12), new THREE.MeshBasicMaterial({ visible: false }));
    pickBox.position.set(spot.x, (box.min.y + box.max.y + 0.6) / 2, spot.z);
    pickBox.userData.pvpButton = true;
    scene.add(pickBox); pickBox.updateMatrixWorld(true);

    const mixer = new THREE.AnimationMixer(group);
    const clip = gltf.animations?.[0] ?? null;
    let pressing = false;
    const ray = new THREE.Raycaster(); ray.far = 4.5;
    const ndc = new THREE.Vector2();

    function pick(x, y) {                                 // is the crosshair (or the tapped spot) on the button, near enough?
        if (x === undefined) ndc.set(0, 0); else ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const hit = ray.intersectObjects([group, pickBox], true)[0];
        if (!hit) return false;
        const wall = phys?.castStatic?.(ray.ray.origin, ray.ray.direction, hit.distance - 0.05);        // (not through a wall)
        return !wall;
    }
    function press() {
        if (pressing) return false;
        pressing = true;
        if (clip) { const a = mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; a.play(); }
        setTimeout(() => { try { onPress?.(); } finally { setTimeout(() => { pressing = false; }, 1500); } }, ((clip?.duration ?? 0.4) * 1000) + 350);
        return true;
    }

    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);z-index:20;padding:6px 16px;background:#FFE49F;color:#000;border:3px solid #000;border-radius:999px;font:700 15px var(--display,Georgia,serif);pointer-events:none;display:none;white-space:nowrap';
    el.textContent = hint; document.body.append(el);

    return {
        pick, press, group,
        update(dt, active) {
            mixer.update(dt);
            el.style.display = active && !pressing && pick() ? 'block' : 'none';
        },
    };
}
