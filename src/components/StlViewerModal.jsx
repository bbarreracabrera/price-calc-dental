import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertCircle, RotateCcw, Box, Grid3x3, Ruler, Camera, Scissors, Info, Slice, Spline, Tag } from 'lucide-react';
import { parseStl, splitJaws, dist3, boundsOf } from '../utils/stlCore';
import { createStlCutController } from '../utils/stlCutController';
import StlCutPanel from './StlCutPanel';

/**
 * StlViewerModal (rediseño exocad)
 * Visor STL 3D dental con three.js: fondo #241F1B, luz 3-puntos + sombras,
 * material esmalte #F2EFE9 con clearcoat + matcap procedural (sin assets externos),
 * vistas preset con lerp, grid 10mm + ejes, medición 2 puntos por raycasting (mm),
 * clipping planes X/Y/Z con sliders, wireframe, opacidad, clustering de arcadas
 * (malla única -> jawMode null), HUD con dimensiones y triángulos,
 * captura PNG a la ficha y destroy completo.
 *
 * Props: { file?: File|Blob, signedUrl?: string, storagePath?: string, fileName?: string, onClose: () => void }
 */

const VIEWS = [
    { id: 'occlusal-upper', label: 'Oclusal sup' },
    { id: 'occlusal-lower', label: 'Oclusal inf' },
    { id: 'frontal', label: 'Frontal' },
    { id: 'lateral-left', label: 'Lat izq' },
    { id: 'lateral-right', label: 'Lat der' },
    { id: 'open-bite', label: 'Mordida' },
];

const CLIP_AXES = [
    { id: 'x', label: 'X', invLabel: 'X inv' },
    { id: 'y', label: 'Y', invLabel: 'Y inv' },
    { id: 'z', label: 'Z', invLabel: 'Z inv' },
];

const ESMALTE = 0xF2EFE9;
const FONDO = 0x241F1B;

function deliverCapture(dataUrl) {
    if (typeof window.__scUploadBridge === 'function') {
        try {
            if (window.__scUploadBridge(dataUrl)) return true;
        } catch { /* cae al respaldo */ }
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `captura-stl-${Date.now()}.png`;
    a.click();
    return false;
}

// Matcap procedural: gradiente radial claro->sombra pintado en canvas (sin assets externos)
function makeMatcapTexture(THREE) {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(size * 0.38, size * 0.32, size * 0.05, size * 0.5, size * 0.5, size * 0.72);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#e9e4dc');
    g.addColorStop(0.7, '#b9b2a6');
    g.addColorStop(1, '#6d675e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

export default function StlViewerModal({ file, signedUrl, storagePath, fileName, onClose }) {
    const [status, setStatus] = useState('loading'); // loading | ready | error
    const [errorMsg, setErrorMsg] = useState('');
    const [activeView, setActiveView] = useState(null);
    const [hud, setHud] = useState({ triangles: 0, dims: null, jawMode: null, wireframe: false, opacity: 1 });
    const [wireframe, setWireframe] = useState(false);
    const [opacity, setOpacity] = useState(1);
    const [showGrid, setShowGrid] = useState(true);
    const [measureMode, setMeasureMode] = useState(false);
    const [measurements, setMeasurements] = useState([]); // { a:[x,y,z], b:[x,y,z], mm }
    const [pendingPoint, setPendingPoint] = useState(null);
    const [clips, setClips] = useState({ x: { on: false, inv: false, t: 1 }, y: { on: false, inv: false, t: 1 }, z: { on: false, inv: false, t: 1 } });
    const [capturing, setCapturing] = useState(false);
    const [toast, setToast] = useState('');
    const [busy, setBusy] = useState(false);
    const [cutMode, setCutMode] = useState(false);       // V3: cut view 2D por plano libre
    const [cutThickness, setCutThickness] = useState(0); // mm hacia el plano paralelo
    const [cutResult, setCutResult] = useState(null);
    const [polyTool, setPolyTool] = useState('off');     // V5: 'off' | 'poly' | 'note'
    const [polylines, setPolylines] = useState([]);      // { pts, mm }
    const [pendingPoly, setPendingPoly] = useState([]);  // puntos en curso
    const [notes, setNotes] = useState([]);              // { p, text }

    const containerRef = useRef(null);
    const stageRef = useRef(null);
    const threeRef = useRef(null); // { renderer, scene, camera, controls, ... } no reactivo
    const clipsRef = useRef(clips);
    const measureModeRef = useRef(measureMode);
    const showGridRef = useRef(showGrid);
    const pendingPointRef = useRef(null);
    const parsedRef = useRef(null);   // STL parseado (triángulos para el worker de corte)
    const cutCtlRef = useRef(null);
    const cutThicknessRef = useRef(0);
    const cutModeRef = useRef(false);
    const polyToolRef = useRef('off');
    const pendingPolyRef = useRef([]);
    const noteElsRef = useRef(new Map()); // idx -> { el, p }
    const notesSyncRef = useRef(null);
    const notesOverlayRef = useRef(null);
    cutThicknessRef.current = cutThickness;
    cutModeRef.current = cutMode;
    polyToolRef.current = polyTool;
    pendingPolyRef.current = pendingPoly;

    const showToast = useCallback((msg) => {
        setToast(msg);
        window.clearTimeout(showToast._t);
        showToast._t = window.setTimeout(() => setToast(''), 2000);
    }, []);

    // =====================================================================
    // CARGA + ESCENA
    // =====================================================================
    useEffect(() => {
        let cancelled = false;
        let cleanup = null;
        const run = async () => {
            try {
                setStatus('loading');
                setErrorMsg('');
                setBusy(true);

                let fileObj = file;
                let url = signedUrl;
                if (!fileObj && !url && storagePath) {
                    const { getSecureUrl } = await import('../utils/securityFixes');
                    url = await getSecureUrl('patient-images', storagePath);
                    if (!url) throw new Error('No se pudo generar la URL firmada del archivo.');
                }
                if (!fileObj && url) {
                    const res = await fetch(url);
                    if (!res.ok) throw new Error(`No se pudo descargar el archivo (${res.status})`);
                    fileObj = await res.blob();
                }
                if (!fileObj) throw new Error('No hay archivo ni URL firmada disponible.');

                const buffer = await fileObj.arrayBuffer();
                if (cancelled) return;
                const parsed = parseStl(buffer);
                if (!parsed.count) throw new Error('El STL no contiene geometría (0 triángulos).');
                parsedRef.current = parsed;
                if (cancelled) return;

                // Clustering de arcadas (chunked con yield para no congelar la UI)
                await new Promise((r) => setTimeout(r, 30));
                if (cancelled) return;
                const jaws = splitJaws(parsed.triangles, parsed.count);

                const { THREE, OrbitControls } = await importThree();
                if (cancelled) return;

                const container = containerRef.current;
                const width = container.clientWidth || 800;
                const height = container.clientHeight || 600;

                const scene = new THREE.Scene();
                scene.background = new THREE.Color(FONDO);

                const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100000);

                const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setSize(width, height);
                renderer.outputColorSpace = THREE.SRGBColorSpace;
                renderer.toneMapping = THREE.ACESFilmicToneMapping;
                renderer.toneMappingExposure = 1.05;
                renderer.shadowMap.enabled = true;
                renderer.shadowMap.type = THREE.PCFSoftShadowMap;
                container.appendChild(renderer.domElement);

                // Auto-centrado
                const b = boundsOf(parsed.triangles, parsed.count);
                const center = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
                const size = new THREE.Vector3(b.size[0], b.size[1], b.size[2]);
                const maxDim = Math.max(b.size[0], b.size[1], b.size[2]) || 1;
                const dist = maxDim * 2.4;

                camera.position.set(center.x + dist * 0.55, center.y + dist * 0.35, center.z + dist * 0.95);
                camera.up.set(0, 1, 0);
                camera.near = dist / 200;
                camera.far = dist * 60;
                camera.updateProjectionMatrix();

                // Luz 3-puntos + sombras
                const ambient = new THREE.HemisphereLight(0xfff6ec, 0x2a2420, 0.75);
                scene.add(ambient);
                const key = new THREE.DirectionalLight(0xffffff, 2.2);
                key.position.set(center.x + maxDim * 1.5, center.y + maxDim * 2.2, center.z + maxDim * 1.8);
                key.castShadow = true;
                key.shadow.mapSize.set(2048, 2048);
                key.shadow.camera.left = -maxDim * 2;
                key.shadow.camera.right = maxDim * 2;
                key.shadow.camera.top = maxDim * 2;
                key.shadow.camera.bottom = -maxDim * 2;
                key.shadow.camera.near = 0.1;
                key.shadow.camera.far = maxDim * 8;
                key.shadow.bias = -0.0005;
                scene.add(key);
                const fill = new THREE.DirectionalLight(0xdfe8f5, 0.7);
                fill.position.set(center.x - maxDim * 1.5, center.y + maxDim * 0.6, center.z - maxDim * 1.2);
                scene.add(fill);
                const rim = new THREE.DirectionalLight(0xffe4d0, 0.9);
                rim.position.set(center.x - maxDim * 0.4, center.y - maxDim * 1.8, center.z - maxDim * 1.4);
                scene.add(rim);

                // Suelo receptor de sombras
                const floorY = b.min[1] - maxDim * 0.01;
                const floor = new THREE.Mesh(
                    new THREE.PlaneGeometry(maxDim * 8, maxDim * 8),
                    new THREE.ShadowMaterial({ opacity: 0.35 })
                );
                floor.rotation.x = -Math.PI / 2;
                floor.position.set(center.x, floorY, center.z);
                floor.receiveShadow = true;
                scene.add(floor);

                // Materiales: esmalte clearcoat + matcap procedural
                const matcap = makeMatcapTexture(THREE);
                const material = new THREE.MeshPhysicalMaterial({
                    color: ESMALTE,
                    roughness: 0.32,
                    metalness: 0.02,
                    clearcoat: 0.65,
                    clearcoatRoughness: 0.25,
                    envMapIntensity: 0.6,
                });
                const matcapMaterial = new THREE.MeshMatcapMaterial({ matcap: matcap, color: 0xffffff });

                // Mallas (una o dos arcadas)
                const meshGroup = new THREE.Group();
                scene.add(meshGroup);
                const meshes = [];
                const makeMesh = (triIdxArray) => {
                    // Submalla por índices de triángulos -> BufferGeometry no indexada
                    const n = triIdxArray ? triIdxArray.length : parsed.count;
                    const pos = new Float32Array(n * 9);
                    const tri = parsed.triangles;
                    for (let t = 0; t < n; t++) {
                        const src = (triIdxArray ? triIdxArray[t] : t) * 9;
                        pos.set(tri.subarray(src, src + 9), t * 9);
                    }
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
                    geo.computeVertexNormals();
                    geo.computeBoundingBox();
                    geo.computeBoundingSphere();
                    const mesh = new THREE.Mesh(geo, material);
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    meshGroup.add(mesh);
                    meshes.push(mesh);
                    return mesh;
                };
                let jawMode = null;
                if (jaws.jawMode === 'split') {
                    makeMesh(jaws.upper.tris);
                    makeMesh(jaws.lower.tris);
                    jawMode = 'split';
                } else {
                    makeMesh(null);
                }

                // Grid 10mm + ejes (alineado al bounding box, celda de 10mm asumiendo STL en mm)
                const gridGroup = new THREE.Group();
                const buildGrid = () => {
                    gridGroup.clear();
                    if (!showGridRef.current) return;
                    const divX = Math.max(1, Math.round(size.x / 10));
                    const divZ = Math.max(1, Math.round(size.z / 10));
                    const grid = new THREE.GridHelper(
                        Math.max(size.x, size.z),
                        Math.max(divX, divZ),
                        new THREE.Color(0x8a8177),
                        new THREE.Color(0x3a332e)
                    );
                    // GridHelper es cuadrado: usar la división media para celdas ~10mm
                    grid.position.set(center.x, floorY, center.z);
                    gridGroup.add(grid);
                    // Ejes RGB en el centro
                    const axes = new THREE.AxesHelper(Math.max(8, maxDim * 0.15));
                    axes.position.set(center.x, floorY + 0.1, center.z);
                    gridGroup.add(axes);
                };
                buildGrid();
                scene.add(gridGroup);

                // Controles orbitales
                const controls = new OrbitControls(camera, renderer.domElement);
                controls.target.copy(center);
                controls.enableDamping = true;
                controls.dampingFactor = 0.08;
                controls.screenSpacePanning = true;
                controls.minDistance = maxDim * 0.2;
                controls.maxDistance = maxDim * 12;
                controls.mouseButtons = {
                    LEFT: THREE.MOUSE.ROTATE,
                    MIDDLE: THREE.MOUSE.DOLLY,
                    RIGHT: THREE.MOUSE.PAN,
                };
                controls.update();

                // Clipping planes (global, aplicado a los materiales)
                const clipPlanes = {
                    x: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0),
                    y: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0),
                    z: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0),
                };
                const syncClips = () => {
                    const active = [];
                    const c = clipsRef.current;
                    for (const axis of ['x', 'y', 'z']) {
                        const s = c[axis];
                        if (!s.on) continue;
                        const plane = clipPlanes[axis];
                        const neg = s.inv ? -1 : 1;
                        plane.normal.set(axis === 'x' ? -neg : 0, axis === 'y' ? -neg : 0, axis === 'z' ? -neg : 0);
                        // t en [0,1]: 0 = borde min, 1 = borde max. Con normal invertida apuntando "hacia dentro",
                        // constant = -(posición del plano a lo largo de la normal)
                        const min = b.min[axis === 'x' ? 0 : axis === 'y' ? 1 : 2];
                        const maxV = b.max[axis === 'x' ? 0 : axis === 'y' ? 1 : 2];
                        const pos = min + (maxV - min) * s.t;
                        plane.constant = -pos * neg;
                        active.push(plane);
                    }
                    material.clippingPlanes = active;
                    material.clipShadows = true;
                    matcapMaterial.clippingPlanes = active;
                    matcapMaterial.clipShadows = true;
                };
                syncClips();

                // Loop de render
                let animationId = 0;
                const animate = () => {
                    animationId = requestAnimationFrame(animate);
                    controls.update();
                    renderer.render(scene, camera);
                    // V5: etiquetas de anotaciones ancladas al modelo (proyección por frame)
                    if (notesSyncRef.current) notesSyncRef.current();
                };
                animate();

                // Resize
                const ro = new ResizeObserver(() => {
                    if (!container.clientWidth || !container.clientHeight) return;
                    camera.aspect = container.clientWidth / container.clientHeight;
                    camera.updateProjectionMatrix();
                    renderer.setSize(container.clientWidth, container.clientHeight);
                });
                ro.observe(container);

                // Medición / polilínea / anotaciones por raycasting (click)
                const raycaster = new THREE.Raycaster();
                const onClick = (e) => {
                    const mode = polyToolRef.current;
                    if (!measureModeRef.current && mode === 'off') return;
                    const rect = renderer.domElement.getBoundingClientRect();
                    const ndc = new THREE.Vector2(
                        ((e.clientX - rect.left) / rect.width) * 2 - 1,
                        -((e.clientY - rect.top) / rect.height) * 2 + 1
                    );
                    raycaster.setFromCamera(ndc, camera);
                    const hits = raycaster.intersectObjects(meshes, false);
                    if (!hits.length) return;
                    const p = [hits[0].point.x, hits[0].point.y, hits[0].point.z];
                    if (measureModeRef.current) {
                        const pend = pendingPointRef.current;
                        if (pend) {
                            const mm = dist3(pend.p[0], pend.p[1], pend.p[2], p[0], p[1], p[2]);
                            setMeasurements((ms) => [...ms, { a: pend.p, b: p, mm }]);
                            pendingPointRef.current = null;
                            setPendingPoint(null);
                        } else {
                            pendingPointRef.current = { p };
                            setPendingPoint({ p });
                        }
                    } else if (mode === 'poly') {
                        // V5: polilínea multi-punto (raycasting por segmento)
                        const cur = pendingPolyRef.current;
                        // evitar puntos duplicados por doble evento
                        const last = cur[cur.length - 1];
                        if (last && dist3(last[0], last[1], last[2], p[0], p[1], p[2]) < 1e-4) return;
                        setPendingPoly([...cur, p]);
                    } else if (mode === 'note') {
                        setNotes((ns) => [...ns, { p, text: `Nota ${ns.length + 1}` }]);
                    }
                };
                renderer.domElement.addEventListener('click', onClick);

                // Marcadores 3D de medición (esferas + línea, refrescados al cambiar estado)
                const measureGroup = new THREE.Group();
                scene.add(measureGroup);
                const markerGeo = new THREE.SphereGeometry(maxDim * 0.008, 12, 12);
                const markerMat = new THREE.MeshBasicMaterial({ color: 0x7FC8A9 });
                const lineMat = new THREE.LineBasicMaterial({ color: 0x7FC8A9 });

                threeRef.current = {
                    THREE,
                    renderer, scene, camera, controls,
                    meshes, meshGroup, gridGroup, buildGrid,
                    material, matcapMaterial,
                    clipPlanes, syncClips, bounds: b, center, maxDim,
                    animationId: 0, resizeObserver: ro,
                    homePosition: camera.position.clone(),
                    homeTarget: center.clone(),
                };
                // reenganchar animate a la ref (animationId real)
                threeRef.current.animationId = animationId;

                if (cancelled) { cleanup?.(); return; }
                setHud({
                    triangles: parsed.count,
                    dims: { x: b.size[0], y: b.size[1], z: b.size[2] },
                    jawMode,
                    wireframe: false,
                    opacity: 1,
                });
                setStatus('ready');
                setBusy(false);

                cleanup = () => {
                    cancelAnimationFrame(animationId);
                    ro.disconnect();
                    controls.dispose();
                    renderer.domElement.removeEventListener('click', onClick);
                    for (const m of meshes) { m.geometry.dispose(); }
                    material.dispose();
                    matcapMaterial.dispose();
                    matcap.dispose();
                    markerGeo.dispose();
                    markerMat.dispose();
                    lineMat.dispose();
                    scene.remove(meshGroup, gridGroup, measureGroup, floor, ambient, key, fill, rim);
                    floor.geometry.dispose();
                    floor.material.dispose();
                    renderer.dispose();
                    if (renderer.domElement && renderer.domElement.parentNode === container) {
                        container.removeChild(renderer.domElement);
                    }
                    threeRef.current = null;
                };
            } catch (err) {
                console.error('[StlViewerModal]', err);
                if (!cancelled) {
                    setErrorMsg(err?.message?.includes('URL') || err?.message?.includes('descargar') || err?.message?.includes('firmada')
                        ? err.message
                        : (err?.message || 'No se pudo abrir el modelo STL. Puede estar corrupto o vacío.'));
                    setStatus('error');
                    setBusy(false);
                }
            }
        };
        run();
        return () => { cancelled = true; cleanup?.(); };
    }, [file, signedUrl, storagePath]);

    // Marcadores de medición + polilíneas + anotaciones (sincronizados con el estado React)
    useEffect(() => {
        const s = threeRef.current;
        const THREE = s?.THREE;
        if (!s || !THREE) return;
        // limpiar geometrías anteriores
        for (const child of [...s.measureGroup.children]) {
            if (child.isLine) child.geometry.dispose();
            s.measureGroup.remove(child);
        }
        const pts = measurements.flatMap((m) => [m.a, m.b]);
        if (pendingPointRef.current) pts.push(pendingPointRef.current.p);
        // V5: vértices y tramos de polilíneas (comprometidas + en curso)
        const polyPaths = [
            ...polylines.map((pl) => pl.pts),
            ...(pendingPoly.length >= 1 ? [pendingPoly] : []),
        ];
        for (const path of polyPaths) for (const p of path) pts.push(p);
        for (const n of notes) pts.push(n.p);
        for (const p of pts) {
            const sph = new THREE.Mesh(s.markerGeo, s.markerMat);
            sph.position.set(p[0], p[1], p[2]);
            s.measureGroup.add(sph);
        }
        for (const m of measurements) {
            const g = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(m.a[0], m.a[1], m.a[2]),
                new THREE.Vector3(m.b[0], m.b[1], m.b[2]),
            ]);
            s.measureGroup.add(new THREE.Line(g, s.lineMat));
        }
        for (const path of polyPaths) {
            for (let i = 1; i < path.length; i++) {
                const g = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(path[i - 1][0], path[i - 1][1], path[i - 1][2]),
                    new THREE.Vector3(path[i][0], path[i][1], path[i][2]),
                ]);
                s.measureGroup.add(new THREE.Line(g, s.lineMat));
            }
        }
        // V5: etiquetas HTML de anotaciones, proyectadas cada frame
        for (const { el } of noteElsRef.current.values()) el.remove();
        noteElsRef.current.clear();
        const overlay = notesOverlayRef.current;
        if (overlay) {
            notes.forEach((n, i) => {
                const el = document.createElement('div');
                el.textContent = n.text;
                el.style.cssText = 'position:absolute;transform:translate(-50%,-130%);padding:1px 6px;border-radius:3px;background:rgba(11,10,9,0.85);border:1px solid #D3A9A0;color:#D3A9A0;font:700 9px/1.6 ui-sans-serif,system-ui,sans-serif;letter-spacing:0.08em;text-transform:uppercase;white-space:nowrap;pointer-events:none;';
                overlay.appendChild(el);
                noteElsRef.current.set(i, { el, p: n.p });
            });
            notesSyncRef.current = () => {
                const rect = s.renderer.domElement.getBoundingClientRect();
                const v = new THREE.Vector3();
                for (const { el, p } of noteElsRef.current.values()) {
                    v.set(p[0], p[1], p[2]).project(s.camera);
                    const behind = v.z > 1;
                    el.style.display = behind ? 'none' : 'block';
                    el.style.left = `${((v.x + 1) / 2) * rect.width}px`;
                    el.style.top = `${((1 - v.y) / 2) * rect.height}px`;
                }
            };
            notesSyncRef.current();
        }
    }, [measurements, pendingPoint, polylines, pendingPoly, notes]);

    // =====================================================================
    // V3 CUT VIEW: gizmo del plano + worker de intersección
    // =====================================================================
    useEffect(() => {
        if (!cutMode || status !== 'ready') return;
        const s = threeRef.current;
        const parsed = parsedRef.current;
        if (!s || !parsed) return;
        let ctl = null;
        try {
            ctl = createStlCutController({
                THREE: s.THREE,
                renderer: s.renderer,
                scene: s.scene,
                camera: s.camera,
                controls: s.controls,
                triangles: parsed.triangles,
                count: parsed.count,
                initialPoint: s.center.clone(),
                initialNormal: new s.THREE.Vector3(0, 1, 0),
                planeSize: s.maxDim * 1.25,
                onResult: (res) => setCutResult(res),
            });
            ctl.setThickness(cutThicknessRef.current);
        } catch (err) {
            console.error('[StlViewerModal cut]', err);
            showToast('No se pudo iniciar el corte 2D');
            setCutMode(false);
            return;
        }
        cutCtlRef.current = ctl;
        return () => {
            ctl?.dispose();
            cutCtlRef.current = null;
            setCutResult(null);
        };
    }, [cutMode, status, showToast]);

    useEffect(() => {
        cutCtlRef.current?.setThickness(cutThickness);
    }, [cutThickness]);

    // =====================================================================
    // VISTAS PRESET CON LERP
    // =====================================================================
    const flyTo = useCallback((viewId) => {
        const s = threeRef.current;
        if (!s) return;
        const { camera, controls, center, maxDim, bounds } = s;
        const d = maxDim * 2.2;
        const bmin = bounds.min, bmax = bounds.max;
        let pos;
        const up = { x: 0, y: 1, z: 0 };
        switch (viewId) {
            case 'occlusal-upper':
                pos = new (camera.position.constructor)(center.x, bmax[1] + d * 0.9, center.z);
                break;
            case 'occlusal-lower':
                pos = new (camera.position.constructor)(center.x, bmin[1] - d * 0.9, center.z);
                break;
            case 'frontal':
                pos = new (camera.position.constructor)(center.x, center.y, center.z + d);
                break;
            case 'lateral-left':
                pos = new (camera.position.constructor)(center.x - d, center.y, center.z);
                break;
            case 'lateral-right':
                pos = new (camera.position.constructor)(center.x + d, center.y, center.z);
                break;
            case 'open-bite':
                pos = new (camera.position.constructor)(center.x + d * 0.45, center.y + d * 0.5, center.z + d * 0.85);
                break;
            default:
                pos = camera.position.clone();
        }
        // up vector por vista: oclusales miran el plano oclusal
        const targetUp = (viewId === 'occlusal-upper')
            ? { x: 0, y: 0, z: -1 }
            : (viewId === 'occlusal-lower')
                ? { x: 0, y: 0, z: 1 }
                : up;
        lerpCamera(s, pos, controls.target.clone(), targetUp);
        setActiveView(viewId);
    }, []);

    // Lerp suave de cámara + target + up (~350ms)
    const lerpCamera = useCallback((s, toPos, toTarget, toUp) => {
        cancelAnimationFrame(s.lerpRaf);
        const startPos = s.camera.position.clone();
        const startTarget = s.controls.target.clone();
        const startUp = s.camera.up.clone();
        const endUp = new (s.camera.up.constructor)(toUp.x, toUp.y, toUp.z);
        const t0 = performance.now();
        const DUR = 380;
        const step = () => {
            const k = Math.min(1, (performance.now() - t0) / DUR);
            const e = 1 - Math.pow(1 - k, 3); // easeOutCubic
            s.camera.position.lerpVectors(startPos, toPos, e);
            s.controls.target.lerpVectors(startTarget, toTarget, e);
            s.camera.up.lerpVectors(startUp, endUp, e);
            s.controls.update();
            if (k < 1) s.lerpRaf = requestAnimationFrame(step);
        };
        step();
    }, []);

    // =====================================================================
    // ACCIONES
    // =====================================================================
    const toggleWireframe = useCallback(() => {
        const s = threeRef.current;
        if (!s) return;
        const next = !s.material.wireframe;
        s.material.wireframe = next;
        s.matcapMaterial.wireframe = next;
        setWireframe(next);
        setHud((h) => ({ ...h, wireframe: next }));
    }, []);

    const changeOpacity = useCallback((v) => {
        const s = threeRef.current;
        if (!s) return;
        const val = parseFloat(v);
        s.material.transparent = val < 1;
        s.material.opacity = val;
        s.matcapMaterial.transparent = val < 1;
        s.matcapMaterial.opacity = val;
        setOpacity(val);
    }, []);

    const toggleGrid = useCallback(() => {
        const s = threeRef.current;
        if (!s) return;
        const next = !showGridRef.current;
        showGridRef.current = next;
        setShowGrid(next);
        s.buildGrid();
        s.gridGroup.visible = next;
    }, []);

    const setClip = useCallback((axis, patch) => {
        setClips((c) => {
            const next = { ...c, [axis]: { ...c[axis], ...patch } };
            clipsRef.current = next;
            threeRef.current?.syncClips();
            return next;
        });
    }, []);

    const commitPoly = useCallback(() => {
        const pts = pendingPolyRef.current;
        if (pts.length < 2) { setPendingPoly([]); return; }
        let mm = 0;
        for (let i = 1; i < pts.length; i++) mm += dist3(pts[i - 1][0], pts[i - 1][1], pts[i - 1][2], pts[i][0], pts[i][1], pts[i][2]);
        setPolylines((ps) => [...ps, { pts, mm }]);
        setPendingPoly([]);
        showToast(`Polilínea: ${mm.toFixed(1)} mm en ${pts.length} puntos`);
    }, [showToast]);

    const handleReset = useCallback(() => {
        const s = threeRef.current;
        if (!s) return;
        lerpCamera(s, s.homePosition, s.homeTarget, { x: 0, y: 1, z: 0 });
        setActiveView(null);
        setMeasurements([]);
        pendingPointRef.current = null;
        setPendingPoint(null);
    }, [lerpCamera]);

    const handleCapture = useCallback(async () => {
        const s = threeRef.current;
        if (!s || capturing) return;
        setCapturing(true);
        try {
            // El canvas WebGL se captura directo (preserveDrawingBuffer: true)
            const canvas = s.renderer.domElement;
            const dataUrl = canvas.toDataURL('image/png');
            const ok = deliverCapture(dataUrl);
            showToast(ok ? 'Captura enviada a la ficha' : 'Captura descargada (sin ficha activa)');
        } catch (err) {
            console.error('[StlViewerModal captura]', err);
            showToast('No se pudo capturar la imagen');
        } finally {
            setCapturing(false);
        }
    }, [capturing, showToast]);

    // =====================================================================
    // TECLADO
    // =====================================================================
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') {
                if (cutModeRef.current) { setCutMode(false); return; }
                if (polyToolRef.current !== 'off') { setPolyTool('off'); setPendingPoly([]); return; }
                if (measureModeRef.current) { setMeasureMode(false); measureModeRef.current = false; }
                else onClose?.();
                return;
            }
            if (e.key === 'Enter') { commitPoly(); return; }
            if (e.key === 'm' || e.key === 'M') { setMeasureMode((v) => { measureModeRef.current = !v; return !v; }); return; }
            if (e.key === 'r' || e.key === 'R') { handleReset(); return; }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, handleReset, commitPoly]);

    // =====================================================================
    // RENDER
    // =====================================================================
    const isReady = status === 'ready';

    const viewBtn = (v) => (
        <button
            key={v.id}
            onClick={() => flyTo(v.id)}
            className={`px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${activeView === v.id ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
        >
            {v.label}
        </button>
    );

    const fmtMm = (v) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));

    return createPortal(
        <div
            className="fixed inset-0 z-[300] bg-black/90 flex items-center justify-center p-1 md:p-4 animate-in fade-in duration-150"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
        >
            <div className="w-full max-w-[1500px] h-full max-h-[96vh] bg-[#241F1B] border border-[#3a332e] rounded-xl shadow-2xl flex flex-col overflow-hidden relative">
                {/* Toolbar */}
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-[#1B1714] border-b border-[#3a332e] shrink-0 overflow-x-auto">
                    <div className="flex items-center gap-1 min-w-0">
                        <div className="w-7 h-7 rounded-[3px] bg-[#D3A9A0] text-[#241F1B] flex items-center justify-center shrink-0">
                            <Box size={14} />
                        </div>
                        <span className="text-[11px] font-black uppercase tracking-widest text-white mr-2 hidden xl:inline truncate max-w-[200px]">{fileName || 'Modelo 3D'}</span>
                        <div className="w-px h-5 bg-[#3a332e] mx-0.5 shrink-0" />
                        {VIEWS.map(viewBtn)}
                        <div className="w-px h-5 bg-[#3a332e] mx-0.5 shrink-0" />
                        <button
                            onClick={() => { setMeasureMode((v) => { measureModeRef.current = !v; return !v; }); }}
                            title="Medir entre 2 puntos de la superficie (M)"
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${measureMode ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Ruler size={13} /> <span className="hidden lg:inline">Medir</span>
                        </button>
                        <button
                            onClick={toggleWireframe}
                            title="Wireframe"
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${wireframe ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Grid3x3 size={13} /> <span className="hidden lg:inline">Wire</span>
                        </button>
                        <button
                            onClick={toggleGrid}
                            title="Grid 10mm + ejes"
                            className={`px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${showGrid ? 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10' : 'text-white/25 hover:text-white'}`}
                        >
                            Grid
                        </button>
                        <button
                            onClick={() => setCutMode((v) => !v)}
                            disabled={!isReady}
                            title="Cut view: sección 2D por plano libre con espesor y medición"
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 disabled:opacity-40 ${cutMode ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Slice size={13} /> <span className="hidden lg:inline">Corte</span>
                        </button>
                        <button
                            onClick={() => { setPolyTool((t) => (t === 'poly' ? 'off' : 'poly')); setMeasureMode(false); measureModeRef.current = false; }}
                            disabled={!isReady}
                            title="Polilínea multi-punto sobre la superficie; Enter termina el tramo"
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 disabled:opacity-40 ${polyTool === 'poly' ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Spline size={13} /> <span className="hidden lg:inline">Polilínea</span>
                        </button>
                        <button
                            onClick={() => { setPolyTool((t) => (t === 'note' ? 'off' : 'note')); setMeasureMode(false); measureModeRef.current = false; }}
                            disabled={!isReady}
                            title="Anotación 3D: pin con texto anclado al modelo"
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 disabled:opacity-40 ${polyTool === 'note' ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Tag size={13} /> <span className="hidden lg:inline">Nota</span>
                        </button>
                        {polyTool === 'poly' && pendingPoly.length >= 2 && (
                            <button onClick={commitPoly} className="px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#7FC8A9] hover:bg-white/10 shrink-0">
                                Terminar ⏎
                            </button>
                        )}
                        {(polylines.length > 0 || notes.length > 0) && (
                            <button onClick={() => { setPolylines([]); setPendingPoly([]); setNotes([]); }} className="px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#7FC8A9]/80 hover:text-[#7FC8A9] hover:bg-white/10 shrink-0">
                                Borrar anot.
                            </button>
                        )}
                        {measurements.length > 0 && (
                            <button onClick={() => { setMeasurements([]); pendingPointRef.current = null; setPendingPoint(null); }} className="px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#7FC8A9]/80 hover:text-[#7FC8A9] hover:bg-white/10 shrink-0">
                                Borrar med.
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <button onClick={handleCapture} disabled={!isReady || capturing} title="Captura PNG a la ficha" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 shrink-0">
                            {capturing ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />} <span className="hidden md:inline">Captura</span>
                        </button>
                        <button onClick={handleReset} title="Reset (R)" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 transition-colors shrink-0">
                            <RotateCcw size={13} /> <span className="hidden md:inline">Reset</span>
                        </button>
                        <button onClick={onClose} className="p-1.5 rounded-[3px] text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 transition-colors shrink-0" aria-label="Cerrar visor">
                            <X size={18} />
                        </button>
                    </div>
                </div>

                <div className="flex-1 flex min-h-0">
                    {/* Área 3D + panel de clipping */}
                    <div className="flex-1 min-w-0 flex flex-col">
                        <div ref={stageRef} className="flex-1 min-h-0 relative">
                            <div ref={containerRef} className="absolute inset-0" style={{ touchAction: 'none' }} />
                            <div ref={notesOverlayRef} className="absolute inset-0 pointer-events-none overflow-hidden" />

                            {status === 'loading' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#D9D2C7]">
                                    <Loader2 size={32} className="animate-spin text-[#D3A9A0]" />
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#D9D2C7]/70">
                                        {busy ? 'Analizando malla...' : 'Cargando modelo 3D...'}
                                    </p>
                                </div>
                            )}
                            {status === 'error' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-8">
                                    <AlertCircle size={32} className="text-red-400" />
                                    <p className="text-sm font-black text-white uppercase tracking-widest">Error al abrir el archivo</p>
                                    <p className="text-[12px] text-white/60 max-w-sm font-medium">{errorMsg}</p>
                                </div>
                            )}
                            {isReady && measureMode && (
                                <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-black/70 border border-[#3a332e] text-[10px] font-black uppercase tracking-widest text-[#7FC8A9] pointer-events-none">
                                    {pendingPoint ? 'Click en el segundo punto' : 'Click en el primer punto de la superficie'}
                                </div>
                            )}
                            {isReady && polyTool !== 'off' && (
                                <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-black/70 border border-[#3a332e] text-[10px] font-black uppercase tracking-widest text-[#D3A9A0] pointer-events-none">
                                    {polyTool === 'poly'
                                        ? (pendingPoly.length >= 2 ? 'Click agrega puntos · Enter termina el tramo' : 'Click sobre la superficie: primer punto')
                                        : 'Click sobre la superficie para anclar la nota'}
                                </div>
                            )}
                            {isReady && (
                                <div className="absolute bottom-2 left-3 pointer-events-none select-none flex flex-col gap-0.5">
                                    {measurements.slice(-4).map((m, i) => (
                                        <span key={i} className="text-[10px] font-black text-[#7FC8A9] uppercase tracking-widest">{m.mm.toFixed(1)} mm</span>
                                    ))}
                                    {polylines.map((pl, i) => (
                                        <span key={`p${i}`} className="text-[10px] font-black text-[#D3A9A0] uppercase tracking-widest">Polilínea {pl.mm.toFixed(1)} mm</span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Barra de clipping planes */}
                        <div className="shrink-0 border-t border-[#3a332e] bg-[#1B1714] px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                            <div className="flex items-center gap-1.5">
                                <Scissors size={12} className="text-[#D3A9A0]" />
                                <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/60">Sección</span>
                            </div>
                            {CLIP_AXES.map(({ id, label }) => (
                                <div key={id} className="flex items-center gap-1.5">
                                    <button
                                        onClick={() => setClip(id, { on: !clips[id].on })}
                                        className={`px-1.5 py-0.5 rounded-[3px] text-[10px] font-black tracking-widest transition-colors ${clips[id].on ? 'bg-[#46523C] text-white' : 'text-[#D9D2C7]/50 hover:text-white border border-[#3a332e]'}`}
                                    >
                                        {label}
                                    </button>
                                    {clips[id].on && (
                                        <>
                                            <input
                                                type="range"
                                                min={0}
                                                max={1}
                                                step={0.01}
                                                value={clips[id].t}
                                                onChange={(e) => setClip(id, { t: parseFloat(e.target.value) })}
                                                className="w-24 accent-[#D3A9A0] h-1"
                                            />
                                            <button
                                                onClick={() => setClip(id, { inv: !clips[id].inv })}
                                                title="Invertir lado de corte"
                                                className={`px-1.5 py-0.5 rounded-[3px] text-[9px] font-black tracking-widest ${clips[id].inv ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/50 border border-[#3a332e] hover:text-white'}`}
                                            >
                                                inv
                                            </button>
                                        </>
                                    )}
                                </div>
                            ))}
                            <div className="flex items-center gap-2 ml-auto">
                                <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/60">Opacidad</span>
                                <input
                                    type="range" min={0.1} max={1} step={0.05}
                                    value={opacity}
                                    onChange={(e) => changeOpacity(e.target.value)}
                                    className="w-24 accent-[#D3A9A0] h-1"
                                />
                            </div>
                        </div>
                    </div>

                    {/* V3: panel de cut view 2D */}
                    {cutMode && isReady && (
                        <StlCutPanel
                            result={cutResult}
                            thickness={cutThickness}
                            onThickness={setCutThickness}
                            onClose={() => setCutMode(false)}
                        />
                    )}

                    {/* Sidebar HUD */}
                    <div className="w-52 shrink-0 border-l border-[#3a332e] bg-[#1B1714] p-3 overflow-y-auto hidden md:block">
                        <div className="flex items-center gap-2 mb-3">
                            <Info size={13} className="text-[#D3A9A0]" />
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/80">Modelo</span>
                        </div>
                        {hud.dims && (
                            <div className="space-y-1.5 text-[10px] font-bold text-[#D9D2C7]/80">
                                <p><span className="text-white/40">Dimensiones:</span> {fmtMm(hud.dims.x)}×{fmtMm(hud.dims.y)}×{fmtMm(hud.dims.z)} mm</p>
                                <p><span className="text-white/40">Triángulos:</span> {hud.triangles.toLocaleString('es-CL')}</p>
                                <p><span className="text-white/40">Arcadas:</span> {hud.jawMode === 'split' ? 'Superior + inferior detectadas' : 'Malla única'}</p>
                                {measurements.length > 0 && (
                                    <div className="pt-2">
                                        <p className="text-white/40 uppercase tracking-widest mb-1">Mediciones</p>
                                        {measurements.slice().reverse().slice(0, 8).map((m, i) => (
                                            <p key={i} className="text-[#7FC8A9]">{m.mm.toFixed(2)} mm</p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        <div className="h-px bg-[#3a332e] my-3" />
                        <div className="space-y-1 text-[9px] font-bold text-[#D9D2C7]/40 uppercase tracking-wider leading-relaxed">
                            <p>Arrastre izq: rotar</p>
                            <p>Clic der: pan · Rueda: zoom</p>
                            <p>M: medir · R: reset · Esc: cerrar</p>
                            {cutMode && <p>Corte: manija central mueve el plano, bordes giran</p>}
                        </div>
                    </div>
                </div>

                {toast && (
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-black/80 border border-[#3a332e] text-[10px] font-black uppercase tracking-widest text-[#D3A9A0] pointer-events-none whitespace-nowrap">
                        {toast}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

// three.js se importa dinámicamente una sola vez por sesión (singleton de módulo)
let threeCache = null;
async function importThree() {
    if (!threeCache) {
        const [THREE, { OrbitControls }] = await Promise.all([
            import('three'),
            import('three/examples/jsm/controls/OrbitControls.js'),
        ]);
        threeCache = { THREE, OrbitControls };
    }
    return threeCache;
}
