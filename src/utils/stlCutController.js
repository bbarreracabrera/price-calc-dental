/**
 * stlCutController.js — V3 CUT VIEW (lógica 3D sin React)
 * Controla el gizmo del plano de corte en la escena three.js del visor STL:
 *  - plano translúcido + borde + 3 manijas (central = mover, 2 de borde = girar)
 *  - arrastre por raycasting (desactiva OrbitControls mientras arrastra)
 *  - recalcula la intersección malla-plano en el Web Worker (stlCutWorker) con
 *    throttling, y entrega el resultado proyectado al plano 2D vía onResult.
 *
 * createStlCutController({
 *   THREE, renderer, scene, camera, controls,
 *   triangles: Float32Array, count,
 *   initialPoint: THREE.Vector3, initialNormal: THREE.Vector3,
 *   onResult({ main2d, band2d, origin, u, v, thickness }),  // mm en coords de plano
 *   onWorkerReady(),
 * })
 * -> { group, setThickness(mm), requestCut(), setPlane(point, normal), dispose() }
 */
import { planeFrame, projectSegments } from './stlCore';

export function createStlCutController(opts) {
    const {
        THREE, renderer, scene, camera, controls,
        triangles, count, initialPoint, initialNormal,
        onResult, onWorkerReady,
    } = opts;

    // --- Worker: los triángulos se transfieren una sola vez ---
    const worker = new Worker(new URL('../workers/stlCutWorker.js', import.meta.url), { type: 'module' });
    const trisCopy = triangles.slice();
    worker.postMessage({ type: 'init', triangles: trisCopy, count }, [trisCopy.buffer]);
    worker.onmessage = (e) => {
        const msg = e.data;
        if (msg.type === 'ready') { onWorkerReady?.(); return; }
        if (msg.type === 'result') {
            const { u, v } = planeFrame(plane.normal.toArray());
            const main2d = projectSegments(msg.main, [plane.point.x, plane.point.y, plane.point.z], u, v);
            const band2d = msg.band
                ? projectSegments(msg.band, [plane.point.x, plane.point.y, plane.point.z], u, v)
                : null;
            onResult?.({ main2d, band2d, origin: [plane.point.x, plane.point.y, plane.point.z], u, v, thickness: msg.bandOffset });
        }
    };

    // --- Estado del plano ---
    const { u: u0, v: v0 } = planeFrame(initialNormal.toArray());
    const plane = {
        point: initialPoint.clone(),
        normal: initialNormal.clone().normalize(),
        u: new THREE.Vector3(u0[0], u0[1], u0[2]),
        v: new THREE.Vector3(v0[0], v0[1], v0[2]),
    };
    let thickness = 0;

    // --- Gizmo ---
    const group = new THREE.Group();
    const size = Math.max(opts.planeSize ?? 40, 10);
    const planeGeo = new THREE.PlaneGeometry(size, size);
    const planeMat = new THREE.MeshBasicMaterial({
        color: 0xD3A9A0, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    group.add(planeMesh);

    const borderMat = new THREE.LineBasicMaterial({ color: 0xD3A9A0, transparent: true, opacity: 0.55 });
    const mkBorder = () => {
        const h = size / 2;
        const g = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-h, -h, 0), new THREE.Vector3(h, -h, 0),
            new THREE.Vector3(h, h, 0), new THREE.Vector3(-h, h, 0),
        ]);
        return new THREE.LineLoop(g, borderMat);
    };
    const border = mkBorder();
    group.add(border);

    const mkHandle = (color, r) => new THREE.Mesh(
        new THREE.SphereGeometry(r, 16, 12),
        new THREE.MeshBasicMaterial({ color }),
    );
    const moveHandle = mkHandle(0xD3A9A0, size * 0.035);
    const rotHandleU = mkHandle(0x7FC8A9, size * 0.028);
    const rotHandleV = mkHandle(0x8FA8E8, size * 0.028);
    group.add(moveHandle, rotHandleU, rotHandleV);
    scene.add(group);

    const syncGizmo = () => {
        group.position.copy(plane.point);
        group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), plane.normal);
        moveHandle.position.set(0, 0, size * 0.03);
        rotHandleU.position.set(plane.u.x * size / 2, plane.u.y * size / 2, plane.u.z * size / 2);
        rotHandleV.position.set(plane.v.x * size / 2, plane.v.y * size / 2, plane.v.z * size / 2);
    };
    syncGizmo();

    // --- Corte con throttling (~50 ms) ---
    let busy = false;
    let dirty = false;
    const requestCut = () => {
        if (busy) { dirty = true; return; }
        busy = true;
        worker.postMessage({
            type: 'cut',
            point: [plane.point.x, plane.point.y, plane.point.z],
            normal: [plane.normal.x, plane.normal.y, plane.normal.z],
            thickness,
        });
        const done = () => {
            busy = false;
            if (dirty) { dirty = false; requestCut(); }
        };
        // el onmessage responde async: liberar en el próximo tick tras respuesta
        worker.addEventListener('message', function h(e) {
            if (e.data?.type === 'result' || e.data?.type === 'error') {
                worker.removeEventListener('message', h);
                setTimeout(done, 0);
            }
        }, { once: true });
    };

    // --- Drag del gizmo ---
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let drag = null; // { type:'move'|'rot', startHit, startCenter, startAngle, startScreen }
    const toNdc = (e) => {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
    };
    const projectToScreen = (v3) => {
        const p = v3.clone().project(camera);
        const rect = renderer.domElement.getBoundingClientRect();
        return { x: (p.x + 1) / 2 * rect.width + rect.left, y: (1 - p.y) / 2 * rect.height + rect.top };
    };
    const planeAt = (point) => new THREE.Plane().setFromNormalAndCoplanarPoint(plane.normal, point);

    const onDown = (e) => {
        if (e.button !== 0) return;
        toNdc(e);
        group.updateMatrixWorld(true);
        const hits = raycaster.intersectObjects([moveHandle, rotHandleU, rotHandleV], false);
        if (!hits.length) return;
        e.preventDefault();
        controls.enabled = false;
        const type = hits[0].object === moveHandle ? 'move' : 'rot';
        if (type === 'move') {
            const hit = new THREE.Vector3();
            raycaster.ray.intersectPlane(planeAt(plane.point), hit);
            drag = { type, startCenter: plane.point.clone(), startHit: hit || plane.point.clone() };
        } else {
            const c = projectToScreen(plane.point);
            drag = { type, center: c, startAngle: Math.atan2(e.clientY - c.y, e.clientX - c.x) };
        }
        renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
        if (!drag) return;
        toNdc(e);
        if (drag.type === 'move') {
            const hit = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(planeAt(drag.startCenter), hit)) return;
            const d = hit.sub(drag.startHit).dot(plane.normal);
            plane.point.copy(drag.startCenter).addScaledVector(plane.normal, d);
        } else {
            const c = drag.center;
            const a = Math.atan2(e.clientY - c.y, e.clientX - c.x);
            let delta = a - drag.startAngle;
            drag.startAngle = a;
            // signo según el lado de la cámara para que se sienta agarrado
            const camDir = camera.position.clone().sub(plane.point);
            if (camDir.dot(plane.normal) > 0) delta = -delta;
            const q = new THREE.Quaternion().setFromAxisAngle(plane.normal, delta);
            plane.normal.applyQuaternion(q).normalize();
            plane.u.applyQuaternion(q).normalize();
            plane.v.applyQuaternion(q).normalize();
        }
        syncGizmo();
        requestCut();
    };
    const onUp = (e) => {
        if (!drag) return;
        drag = null;
        controls.enabled = true;
        renderer.domElement.releasePointerCapture?.(e.pointerId);
    };
    const el = renderer.domElement;
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    requestCut();

    return {
        group,
        setThickness(t) { thickness = t; requestCut(); },
        requestCut,
        setPlane(point, normal) {
            plane.point.copy(point);
            plane.normal.copy(normal).normalize();
            const { u, v } = planeFrame([plane.normal.x, plane.normal.y, plane.normal.z]);
            plane.u.set(u[0], u[1], u[2]);
            plane.v.set(v[0], v[1], v[2]);
            syncGizmo();
            requestCut();
        },
        dispose() {
            el.removeEventListener('pointerdown', onDown);
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onUp);
            worker.terminate();
            scene.remove(group);
            planeGeo.dispose(); planeMat.dispose();
            border.geometry.dispose(); borderMat.dispose();
            for (const h of [moveHandle, rotHandleU, rotHandleV]) {
                h.geometry.dispose(); h.material.dispose();
            }
        },
    };
}
