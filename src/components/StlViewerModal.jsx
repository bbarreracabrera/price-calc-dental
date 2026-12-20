import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertCircle, RotateCcw, Box, Grid3x3, Ruler, Camera, Scissors, Info, Slice, Spline, Tag, Eye, EyeOff, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import {
    parseStl, splitJaws, dist3, boundsOf,
    groupStlFiles, resolveStlGroup, detectArch, normalizeArch, buildArchLayout, unionBounds, stlEntryKey,
    ARCH_COMPARE_GAP_MM,
} from '../utils/stlCore';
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
 * V6 — MULTI-STL: varios modelos por paciente/caso.
 *  - `stlFiles`: entradas de `patient.files` del grupo/paciente (se agrupan por
 *    `group`; `kind:'stl'` o extensión .stl). El visor resuelve el grupo que
 *    contiene el archivo activo y lista sus modelos para mostrar/ocultar.
 *  - `activeFileId`: id (o path/nombre) de la entrada clickeada en la ficha.
 *  - `caseLabel`: etiqueta opcional del caso para el título.
 *  - Sin `stlFiles`, o si no hay grupo, se comporta como el STL único de antes.
 * Comparación de arcadas: `detectArch` conservador (metadata/nombre/ruta) y
 * `buildArchLayout` coloca la superior encima de la inferior (solo traslación,
 * sin espejo/escala), con gap oclusal de 1 mm y X/Z centrados. Los modelos sin
 * clasificar van en fila y se pueden reclasificar a mano (Sup/Inf).
 * El corte 2D opera sobre la unión de mallas VISIBLES en su posición actual.
 *
 * Props: { file?, signedUrl?, storagePath?, fileName?, stlFiles?, activeFileId?, caseLabel?, onClose: () => void }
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

export default function StlViewerModal({
    file, signedUrl, storagePath, fileName,
    stlFiles, activeFileId, caseLabel,
    onClose,
}) {
    const [status, setStatus] = useState('loading'); // loading | ready | error
    const [errorMsg, setErrorMsg] = useState('');
    const [activeView, setActiveView] = useState(null);
    const [hud, setHud] = useState({
        triangles: 0, dims: null, jawMode: null, wireframe: false, opacity: 1,
        visibleCount: 0, totalCount: 0, layoutMode: 'empty', archSummary: '', hasUnclassified: false,
    });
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
    // V6 — multi-STL
    const [modelsMeta, setModelsMeta] = useState([]);    // [{ id, name, autoArch, isSplit, triangles }]
    const [loadErrors, setLoadErrors] = useState([]);    // [{ id, name, error }] modelos del grupo que fallaron
    const [groupInfo, setGroupInfo] = useState(null);    // { id, label, count }
    const [visibleIds, setVisibleIds] = useState([]);    // ids de modelos visibles
    const [archOverrides, setArchOverrides] = useState({}); // id -> 'upper' | 'lower' (manual)
    const [compareArchs, setCompareArchs] = useState(true);
    const [modelsCollapsed, setModelsCollapsed] = useState(false);
    const [loadingMsg, setLoadingMsg] = useState('');

    const containerRef = useRef(null);
    const stageRef = useRef(null);
    const threeRef = useRef(null); // { renderer, scene, camera, controls, ... } no reactivo
    const clipsRef = useRef(clips);
    const measureModeRef = useRef(measureMode);
    const showGridRef = useRef(showGrid);
    const pendingPointRef = useRef(null);
    const cutCtlRef = useRef(null);
    const cutThicknessRef = useRef(0);
    const cutModeRef = useRef(false);
    const polyToolRef = useRef('off');
    const pendingPolyRef = useRef([]);
    const noteElsRef = useRef(new Map()); // idx -> { el, p }
    const notesSyncRef = useRef(null);
    const notesOverlayRef = useRef(null);
    const stlFilesRef = useRef(stlFiles);
    stlFilesRef.current = stlFiles;
    const viewStateRef = useRef({ visibleIds: [], archOverrides: {}, compareArchs: true });
    const fitNextLayoutRef = useRef(false);
    cutThicknessRef.current = cutThickness;
    cutModeRef.current = cutMode;
    polyToolRef.current = polyTool;
    pendingPolyRef.current = pendingPoly;
    viewStateRef.current = { visibleIds, archOverrides, compareArchs };

    // Firma estable del contenido de `stlFiles`: si el padre re-renderiza y
    // entrega un array nuevo con la misma metadata, NO recargamos el visor.
    const stlFilesKey = useMemo(() => (Array.isArray(stlFiles)
        ? stlFiles.map((e) => [
            e?.id ?? '', e?.group ?? e?.groupId ?? e?.caseId ?? '', e?.arch ?? '',
            e?.path ?? e?.storagePath ?? e?.url ?? '', e?.name ?? e?.fileName ?? '',
        ].join('~')).join('|')
        : ''), [stlFiles]);

    const showToast = useCallback((msg) => {
        setToast(msg);
        window.clearTimeout(showToast._t);
        showToast._t = window.setTimeout(() => setToast(''), 2000);
    }, []);

    // Lerp suave de cámara + target + up (~350ms). Se define antes del efecto de
    // carga para poder re-encuadrar tras recomponer los modelos visibles.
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

    /**
     * Recompone la escena según `visibleIds`, `archOverrides` y `compareArchs`:
     * posiciona cada malla (solo traslación) con `buildArchLayout`, recalcula
     * bounds/luces/grid/clipping, actualiza el HUD y, si `fit`, re-encuadra la
     * cámara. Las mallas no visibles quedan con `visible=false` (no las toca el
     * raycasting de medición ni entran al worker de corte).
     */
    const applySceneLayout = useCallback(({ fit = false } = {}) => {
        const s = threeRef.current;
        if (!s || !s.models) return;
        const { visibleIds: visIds, archOverrides: overrides, compareArchs: compare } = viewStateRef.current;
        const visibleSet = new Set(visIds);
        const visibleModels = s.models.filter((m) => visibleSet.has(m.id));
        const layout = buildArchLayout(
            visibleModels.map((m) => ({
                id: m.id,
                arch: overrides[m.id] ? normalizeArch(overrides[m.id]) : (m.autoArch || null),
                jawMode: m.jaws?.jawMode === 'split' ? 'split' : null,
                bounds: m.bounds,
            })),
            { compare, gapMm: ARCH_COMPARE_GAP_MM }
        );
        s.layout = layout;
        for (const { mesh, modelId } of s.meshEntries) {
            const on = visibleSet.has(modelId);
            mesh.visible = on;
            const tf = on ? (layout.transforms[modelId] || [0, 0, 0]) : [0, 0, 0];
            mesh.position.set(tf[0], tf[1], tf[2]);
        }
        const frame = layout.frame;
        if (!frame) {
            s.hasVisible = false;
            setHud((h) => ({
                ...h, triangles: 0, dims: null, jawMode: null,
                visibleCount: 0, layoutMode: 'empty', archSummary: 'Sin modelos visibles', hasUnclassified: false,
            }));
            return;
        }
        s.hasVisible = true;
        const b = { min: frame.min.slice(), max: frame.max.slice(), size: frame.size.slice() };
        s.bounds = b;
        s.center.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
        const maxDim = Math.max(b.size[0], b.size[1], b.size[2]) || 1;
        s.maxDim = maxDim;
        s.floorY = b.min[1] - maxDim * 0.01;
        const center = s.center;

        // Luces y sombras siguen el encuadre actual (fila o comparación).
        const { key, fill, rim, floor } = s.lights;
        key.position.set(center.x + maxDim * 1.5, center.y + maxDim * 2.2, center.z + maxDim * 1.8);
        fill.position.set(center.x - maxDim * 1.5, center.y + maxDim * 0.6, center.z - maxDim * 1.2);
        rim.position.set(center.x - maxDim * 0.4, center.y - maxDim * 1.8, center.z - maxDim * 1.4);
        for (const light of [key, fill, rim]) {
            light.target.position.copy(center);
            light.target.updateMatrixWorld();
        }
        key.shadow.camera.left = -maxDim * 2;
        key.shadow.camera.right = maxDim * 2;
        key.shadow.camera.top = maxDim * 2;
        key.shadow.camera.bottom = -maxDim * 2;
        key.shadow.camera.near = 0.1;
        key.shadow.camera.far = maxDim * 8;
        key.shadow.camera.updateProjectionMatrix();
        floor.position.set(center.x, s.floorY, center.z);
        const floorScale = maxDim / (s.floorBaseMaxDim || maxDim);
        floor.scale.set(floorScale, floorScale, 1);

        s.buildGrid();
        s.controls.minDistance = maxDim * 0.2;
        s.controls.maxDistance = maxDim * 12;
        s.syncClips();

        const dist = maxDim * 2.4;
        s.homeTarget.copy(center);
        s.homePosition.set(center.x + dist * 0.55, center.y + dist * 0.35, center.z + dist * 0.95);
        if (fit) lerpCamera(s, s.homePosition, s.homeTarget, { x: 0, y: 1, z: 0 });

        const archOf = (m) => (m.jaws?.jawMode === 'split' ? null : (overrides[m.id] ? normalizeArch(overrides[m.id]) : (m.autoArch || null)));
        const anySplit = visibleModels.some((m) => m.jaws?.jawMode === 'split');
        const hasUpper = visibleModels.some((m) => archOf(m) === 'upper');
        const hasLower = visibleModels.some((m) => archOf(m) === 'lower');
        let archSummary;
        if (layout.mode === 'paired') archSummary = 'Superior + inferior · comparación oclusal';
        else if (anySplit) archSummary = 'Superior + inferior detectadas';
        else if (hasUpper && hasLower) archSummary = 'Superior + inferior · posición original';
        else if (layout.mode === 'row') archSummary = `Varios modelos en fila (${visibleModels.length})`;
        else if (hasUpper) archSummary = 'Arco superior';
        else if (hasLower) archSummary = 'Arco inferior';
        else archSummary = 'Malla única / sin clasificar';
        const triangles = visibleModels.reduce((acc, m) => acc + (m.triangles || 0), 0);
        setHud({
            triangles,
            dims: { x: b.size[0], y: b.size[1], z: b.size[2] },
            jawMode: anySplit || layout.mode === 'paired' ? 'split' : null,
            wireframe: s.material.wireframe,
            opacity: s.material.opacity,
            visibleCount: visibleModels.length,
            totalCount: s.models.length,
            layoutMode: layout.mode,
            archSummary,
            hasUnclassified: layout.unclassifiedIds.length > 0,
        });
    }, [lerpCamera]);

    // =====================================================================
    // CARGA + ESCENA (STL único o grupo multi-STL)
    // =====================================================================
    useEffect(() => {
        let cancelled = false;
        let cleanup = null;
        const run = async () => {
            try {
                setStatus('loading');
                setErrorMsg('');
                setBusy(true);
                setLoadingMsg('');
                setModelsMeta([]);
                setLoadErrors([]);
                setGroupInfo(null);
                setVisibleIds([]);
                setArchOverrides({});
                setCompareArchs(true);
                setCutMode(false);
                setCutResult(null);
                setActiveView(null);
                setMeasurements([]);
                setPendingPoint(null);
                pendingPointRef.current = null;
                setPolylines([]);
                setPendingPoly([]);
                setNotes([]);
                setHud((h) => ({
                    ...h, triangles: 0, dims: null, jawMode: null,
                    visibleCount: 0, totalCount: 0, layoutMode: 'empty', archSummary: '', hasUnclassified: false,
                }));

                // --- 1) Descriptores a cargar: grupo del STL activo o STL único ---
                const active = {
                    id: activeFileId ?? null,
                    fileId: activeFileId ?? null,
                    path: storagePath || null,
                    storagePath: storagePath || null,
                    name: fileName || null,
                    fileName: fileName || null,
                    signedUrl: signedUrl || null,
                };
                // `stlFilesKey` forma parte de las dependencias: si cambia el
                // contenido de la metadata se recarga; si solo cambia la identidad
                // del array (re-render del padre), no.
                const filesMeta = stlFilesKey && Array.isArray(stlFilesRef.current) ? stlFilesRef.current : [];
                const allGroups = filesMeta.length ? groupStlFiles(filesMeta) : [];
                const group = filesMeta.length
                    ? (resolveStlGroup(filesMeta, active) || (allGroups.length === 1 ? allGroups[0] : null))
                    : null;
                let groupData = null;
                let descriptors = [];
                if (group) {
                    descriptors = group.entries.map(descriptorFromEntry);
                    groupData = { id: group.id, label: caseLabel || group.label || 'Caso STL', count: group.count };
                    // Reutiliza blob/URL ya disponibles del archivo activo (sin re-descargar).
                    const idx = descriptors.findIndex((d) => descriptorMatchesActive(d, active));
                    if (idx >= 0) {
                        if (file) descriptors[idx].file = file;
                        if (signedUrl && !descriptors[idx].signedUrl) descriptors[idx].signedUrl = signedUrl;
                    } else if (file || signedUrl || storagePath || fileName) {
                        descriptors.unshift({
                            id: activeFileId || '__active__',
                            name: fileName || 'Modelo 3D',
                            path: storagePath || null,
                            signedUrl: signedUrl || null,
                            file: file || null,
                            entry: null,
                        });
                        groupData.count += 1;
                    }
                }
                if (!descriptors.length) {
                    descriptors = [{
                        id: activeFileId || '__active__',
                        name: fileName || 'Modelo 3D',
                        path: storagePath || null,
                        signedUrl: signedUrl || null,
                        file: file || null,
                        entry: null,
                    }];
                }
                // ids únicos por si la metadata trae duplicados
                const usedIds = new Set();
                for (let i = 0; i < descriptors.length; i++) {
                    let id = descriptors[i].id || `stl-${i}`;
                    if (usedIds.has(id)) {
                        let k = 2;
                        while (usedIds.has(`${id}#${k}`)) k++;
                        id = `${id}#${k}`;
                    }
                    usedIds.add(id);
                    descriptors[i].id = id;
                }

                // --- 2) Descarga + parseo + clustering por modelo (tolerante a fallos) ---
                const loadBuffer = async (desc) => {
                    if (desc.file && typeof desc.file.arrayBuffer === 'function') return desc.file.arrayBuffer();
                    let url = desc.signedUrl;
                    if (!url && desc.path) {
                        if (/^https?:\/\//i.test(desc.path)) {
                            url = desc.path;
                        } else {
                            const { getSecureUrl } = await import('../utils/securityFixes');
                            url = await getSecureUrl('patient-images', desc.path);
                            if (!url) throw new Error('No se pudo generar la URL firmada del archivo.');
                        }
                    }
                    if (!url) throw new Error('No hay archivo ni URL firmada disponible.');
                    const res = await fetch(url);
                    if (!res.ok) throw new Error(`No se pudo descargar el archivo (${res.status})`);
                    const blob = await res.blob();
                    return blob.arrayBuffer();
                };

                const loaded = [];
                const failed = [];
                const multi = descriptors.length > 1;
                for (let i = 0; i < descriptors.length; i++) {
                    if (cancelled) return;
                    const desc = descriptors[i];
                    if (multi) setLoadingMsg(`Analizando modelo ${i + 1} de ${descriptors.length}…`);
                    try {
                        const buffer = await loadBuffer(desc);
                        if (cancelled) return;
                        const parsed = parseStl(buffer);
                        if (!parsed.count) throw new Error('El STL no contiene geometría (0 triángulos).');
                        // yield para no congelar la UI entre modelos
                        await new Promise((r) => setTimeout(r, multi ? 16 : 30));
                        if (cancelled) return;
                        const jaws = splitJaws(parsed.triangles, parsed.count);
                        if (cancelled) return;
                        // Un archivo con 2 arcadas detectadas no se reclasifica por nombre.
                        const autoArch = jaws.jawMode === 'split' ? null : detectArch(desc.entry || { name: desc.name });
                        loaded.push({
                            id: desc.id,
                            name: desc.name,
                            parsed,
                            jaws,
                            bounds: boundsOf(parsed.triangles, parsed.count),
                            triangles: parsed.count,
                            autoArch,
                        });
                    } catch (err) {
                        console.error('[StlViewerModal modelo]', desc.name, err);
                        failed.push({ id: desc.id, name: desc.name, error: err?.message || 'No se pudo abrir el modelo STL.' });
                    }
                }
                if (cancelled) return;
                if (!loaded.length) {
                    const first = failed[0];
                    throw new Error(first?.error || 'No se pudo abrir el modelo STL. Puede estar corrupto o vacío.');
                }

                // --- 3) Composición inicial: todos visibles; comparación activa ---
                const initialVisible = loaded.map((m) => m.id);
                const initialLayout = buildArchLayout(
                    loaded.map((m) => ({
                        id: m.id,
                        arch: m.autoArch || null,
                        jawMode: m.jaws.jawMode === 'split' ? 'split' : null,
                        bounds: m.bounds,
                    })),
                    { compare: true, gapMm: ARCH_COMPARE_GAP_MM }
                );
                const initialFrame = initialLayout.frame || unionBounds(loaded.map((m) => m.bounds));
                if (!initialFrame) throw new Error('El STL no contiene geometría utilizable.');
                viewStateRef.current = { visibleIds: initialVisible, archOverrides: {}, compareArchs: true };

                const { THREE, OrbitControls } = await importThree();
                if (cancelled) return;

                const container = containerRef.current;
                if (!container) return;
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

                // Auto-centrado sobre el encuadre compuesto inicial
                const center = new THREE.Vector3(
                    (initialFrame.min[0] + initialFrame.max[0]) / 2,
                    (initialFrame.min[1] + initialFrame.max[1]) / 2,
                    (initialFrame.min[2] + initialFrame.max[2]) / 2
                );
                const maxDim = Math.max(initialFrame.size[0], initialFrame.size[1], initialFrame.size[2]) || 1;
                const dist = maxDim * 2.4;

                camera.position.set(center.x + dist * 0.55, center.y + dist * 0.35, center.z + dist * 0.95);
                camera.up.set(0, 1, 0);
                camera.near = dist / 200;
                camera.far = dist * 60;
                camera.updateProjectionMatrix();

                // Luz 3-puntos + sombras (targets al centro: encuadre estable en fila/comparación)
                const ambient = new THREE.HemisphereLight(0xfff6ec, 0x2a2420, 0.75);
                scene.add(ambient);
                const key = new THREE.DirectionalLight(0xffffff, 2.2);
                key.position.set(center.x + maxDim * 1.5, center.y + maxDim * 2.2, center.z + maxDim * 1.8);
                key.target.position.copy(center);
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
                scene.add(key.target);
                const fill = new THREE.DirectionalLight(0xdfe8f5, 0.7);
                fill.position.set(center.x - maxDim * 1.5, center.y + maxDim * 0.6, center.z - maxDim * 1.2);
                fill.target.position.copy(center);
                scene.add(fill);
                scene.add(fill.target);
                const rim = new THREE.DirectionalLight(0xffe4d0, 0.9);
                rim.position.set(center.x - maxDim * 0.4, center.y - maxDim * 1.8, center.z - maxDim * 1.4);
                rim.target.position.copy(center);
                scene.add(rim);
                scene.add(rim.target);

                // Suelo receptor de sombras
                const floorY = initialFrame.min[1] - maxDim * 0.01;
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

                // Mallas: una por modelo (dos si el archivo trae 2 arcadas por splitJaws)
                const meshGroup = new THREE.Group();
                scene.add(meshGroup);
                const meshEntries = []; // [{ mesh, modelId }]
                const makeMesh = (model, triIdxArray) => {
                    const srcTris = model.parsed.triangles;
                    const n = triIdxArray ? triIdxArray.length : model.parsed.count;
                    const pos = new Float32Array(n * 9);
                    for (let t = 0; t < n; t++) {
                        const src = (triIdxArray ? triIdxArray[t] : t) * 9;
                        pos.set(srcTris.subarray(src, src + 9), t * 9);
                    }
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
                    geo.computeVertexNormals();
                    geo.computeBoundingBox();
                    geo.computeBoundingSphere();
                    const mesh = new THREE.Mesh(geo, material);
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    mesh.userData.modelId = model.id;
                    const tf = initialLayout.transforms[model.id] || [0, 0, 0];
                    mesh.position.set(tf[0], tf[1], tf[2]);
                    meshGroup.add(mesh);
                    meshEntries.push({ mesh, modelId: model.id });
                    return mesh;
                };
                for (const model of loaded) {
                    if (model.jaws.jawMode === 'split' && model.jaws.upper && model.jaws.lower) {
                        makeMesh(model, model.jaws.upper.tris);
                        makeMesh(model, model.jaws.lower.tris);
                    } else {
                        makeMesh(model, null);
                    }
                }

                // Grid 10mm + ejes (alineado al bounding box actual; celda ~10mm)
                const gridGroup = new THREE.Group();
                const buildGrid = () => {
                    for (const child of [...gridGroup.children]) {
                        if (child.geometry) child.geometry.dispose();
                        if (child.material) {
                            if (Array.isArray(child.material)) child.material.forEach((mm) => mm.dispose());
                            else child.material.dispose();
                        }
                    }
                    gridGroup.clear();
                    if (!showGridRef.current) return;
                    const st = threeRef.current;
                    const gb = st?.bounds || initialFrame;
                    const gc = st?.center || center;
                    const gFloorY = st?.floorY ?? floorY;
                    const gMax = st?.maxDim || maxDim;
                    const gx = Math.max(1, gb.max[0] - gb.min[0]);
                    const gz = Math.max(1, gb.max[2] - gb.min[2]);
                    const divX = Math.max(1, Math.round(gx / 10));
                    const divZ = Math.max(1, Math.round(gz / 10));
                    const grid = new THREE.GridHelper(
                        Math.max(gx, gz),
                        Math.max(divX, divZ),
                        new THREE.Color(0x8a8177),
                        new THREE.Color(0x3a332e)
                    );
                    grid.position.set(gc.x, gFloorY, gc.z);
                    gridGroup.add(grid);
                    const axes = new THREE.AxesHelper(Math.max(8, gMax * 0.15));
                    axes.position.set(gc.x, gFloorY + 0.1, gc.z);
                    gridGroup.add(axes);
                };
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

                // Clipping planes (global, aplicado a los materiales); leen s.bounds actual
                const clipPlanes = {
                    x: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0),
                    y: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0),
                    z: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0),
                };
                const applyClips = (boundsNow) => {
                    const active = [];
                    const c = clipsRef.current;
                    for (const axis of ['x', 'y', 'z']) {
                        const state = c[axis];
                        if (!state.on) continue;
                        const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
                        const plane = clipPlanes[axis];
                        const neg = state.inv ? -1 : 1;
                        plane.normal.set(axis === 'x' ? -neg : 0, axis === 'y' ? -neg : 0, axis === 'z' ? -neg : 0);
                        const min = boundsNow.min[index];
                        const maxV = boundsNow.max[index];
                        const pos = min + (maxV - min) * state.t;
                        plane.constant = -pos * neg;
                        active.push(plane);
                    }
                    material.clippingPlanes = active;
                    material.clipShadows = true;
                    matcapMaterial.clippingPlanes = active;
                    matcapMaterial.clipShadows = true;
                };
                applyClips(initialFrame);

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

                // Medición / polilínea / anotaciones por raycasting (solo mallas visibles)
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
                    const visibleMeshes = meshEntries.filter((entry) => entry.mesh.visible).map((entry) => entry.mesh);
                    const hits = raycaster.intersectObjects(visibleMeshes, false);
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
                    meshes: meshEntries.map((entry) => entry.mesh),
                    meshEntries, meshGroup, gridGroup, buildGrid,
                    material, matcapMaterial,
                    clipPlanes,
                    // Los marcadores/notas de medición usan estas refs; si no
                    // están expuestas, ocultar/comparar modelos revienta en
                    // clearAnnotations → efecto (QA P0 20-12).
                    measureGroup, markerGeo, markerMat, lineMat,
                    syncClips: () => applyClips(threeRef.current?.bounds || initialFrame),
                    bounds: { min: initialFrame.min.slice(), max: initialFrame.max.slice(), size: initialFrame.size.slice() },
                    center, maxDim, floorY,
                    models: loaded,
                    lights: { ambient, key, fill, rim, floor },
                    floorBaseMaxDim: maxDim,
                    layout: initialLayout,
                    hasVisible: true,
                    animationId: 0, resizeObserver: ro,
                    homePosition: camera.position.clone(),
                    homeTarget: center.clone(),
                };
                // reenganchar animate a la ref (animationId real)
                threeRef.current.animationId = animationId;
                buildGrid();

                cleanup = () => {
                    cancelAnimationFrame(animationId);
                    ro.disconnect();
                    controls.dispose();
                    renderer.domElement.removeEventListener('click', onClick);
                    for (const { mesh } of meshEntries) mesh.geometry.dispose();
                    for (const child of [...gridGroup.children]) {
                        if (child.geometry) child.geometry.dispose();
                        if (child.material) {
                            if (Array.isArray(child.material)) child.material.forEach((mm) => mm.dispose());
                            else child.material.dispose();
                        }
                    }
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

                if (cancelled) { cleanup(); return; }

                // Estado React: modelos, grupo y visibilidad inicial
                setModelsMeta(loaded.map((m) => ({
                    id: m.id, name: m.name, autoArch: m.autoArch || null,
                    isSplit: m.jaws.jawMode === 'split', triangles: m.triangles,
                })));
                setLoadErrors(failed);
                setGroupInfo(groupData);
                setVisibleIds(initialVisible);
                setArchOverrides({});
                setCompareArchs(true);
                setBusy(false);
                setLoadingMsg('');
                // La ref puede haber quedado con el estado previo (vacío) durante
                // los awaits; fijamos la composición inicial justo antes de aplicar.
                viewStateRef.current = { visibleIds: initialVisible, archOverrides: {}, compareArchs: true };
                // Aplica layout inicial + HUD (idempotente con el efecto de layout)
                applySceneLayout({ fit: false });
                setStatus('ready');
            } catch (err) {
                console.error('[StlViewerModal]', err);
                if (!cancelled) {
                    setErrorMsg(err?.message?.includes('URL') || err?.message?.includes('descargar') || err?.message?.includes('firmada')
                        ? err.message
                        : (err?.message || 'No se pudo abrir el modelo STL. Puede estar corrupto o vacío.'));
                    setStatus('error');
                    setBusy(false);
                    setLoadingMsg('');
                }
            }
        };
        run();
        return () => { cancelled = true; cleanup?.(); };
    }, [file, signedUrl, storagePath, fileName, activeFileId, stlFilesKey, caseLabel, applySceneLayout]);

    // Marcadores de medición + polilíneas + anotaciones (sincronizados con el estado React)
    useEffect(() => {
        const s = threeRef.current;
        const THREE = s?.THREE;
        if (!s || !THREE || !s.measureGroup || !s.markerGeo || !s.markerMat || !s.lineMat) return;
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
    // V6 — RECOMPOSICIÓN DE LA ESCENA AL MOSTRAR/OCULTAR O COMPARAR
    // =====================================================================
    useEffect(() => {
        if (status !== 'ready') return;
        const fit = fitNextLayoutRef.current;
        fitNextLayoutRef.current = false;
        applySceneLayout({ fit });
    }, [status, visibleIds, archOverrides, compareArchs, applySceneLayout]);

    // =====================================================================
    // V3 CUT VIEW: gizmo del plano + worker de intersección
    // =====================================================================
    useEffect(() => {
        if (!cutMode || status !== 'ready') return undefined;
        const s = threeRef.current;
        if (!s) return undefined;
        // Corte 2D sobre la UNIÓN de mallas visibles, en su posición actual
        // (traslación de comparación incluida; sin espejo ni escala). El worker
        // recibe una copia en coordenadas de mundo para que el gizmo (que vive
        // en la escena) coincida con lo que se ve. Si hay comparación, actúa
        // sobre ambos modelos visibles, no sobre una arcada aislada.
        const chunks = [];
        let count = 0;
        for (const { mesh } of s.meshEntries) {
            if (!mesh.visible) continue;
            const attr = mesh.geometry?.attributes?.position;
            if (!attr || !attr.array) continue;
            chunks.push({ array: attr.array, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z });
            count += Math.floor(attr.array.length / 9);
        }
        if (!count) {
            showToast('No hay modelos visibles para cortar');
            setCutMode(false);
            return undefined;
        }
        const combined = new Float32Array(count * 9);
        let w = 0;
        for (const chunk of chunks) {
            const arr = chunk.array;
            for (let i = 0; i + 8 < arr.length; i += 9) {
                combined[w++] = arr[i] + chunk.x;
                combined[w++] = arr[i + 1] + chunk.y;
                combined[w++] = arr[i + 2] + chunk.z;
                combined[w++] = arr[i + 3] + chunk.x;
                combined[w++] = arr[i + 4] + chunk.y;
                combined[w++] = arr[i + 5] + chunk.z;
                combined[w++] = arr[i + 6] + chunk.x;
                combined[w++] = arr[i + 7] + chunk.y;
                combined[w++] = arr[i + 8] + chunk.z;
            }
        }
        let ctl = null;
        try {
            ctl = createStlCutController({
                THREE: s.THREE,
                renderer: s.renderer,
                scene: s.scene,
                camera: s.camera,
                controls: s.controls,
                triangles: combined,
                count,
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
            return undefined;
        }
        cutCtlRef.current = ctl;
        return () => {
            ctl?.dispose();
            cutCtlRef.current = null;
            setCutResult(null);
        };
    }, [cutMode, status, visibleIds, archOverrides, compareArchs, showToast]);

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
    }, [lerpCamera]);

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

    // --- V6: selección de modelos, arcadas y comparación ---
    // Al recomponer la vista se limpian mediciones/polilíneas/notas: sus puntos
    // viven en coordenadas de mundo y dejarían de corresponder a la superficie.
    const clearAnnotations = useCallback(() => {
        setMeasurements([]);
        pendingPointRef.current = null;
        setPendingPoint(null);
        setPolylines([]);
        setPendingPoly([]);
        setNotes([]);
    }, []);

    const handleToggleModel = useCallback((id) => {
        clearAnnotations();
        setActiveView(null);
        // Al mostrar/ocultar cambia la composición (p. ej. pareja -> arco único):
        // re-encuadramos para que el modelo restante no quede fuera de cámara.
        fitNextLayoutRef.current = true;
        setVisibleIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    }, [clearAnnotations]);

    const handleSoloModel = useCallback((id) => {
        clearAnnotations();
        setActiveView(null);
        fitNextLayoutRef.current = true;
        setVisibleIds([id]);
    }, [clearAnnotations]);

    const handleShowAll = useCallback(() => {
        clearAnnotations();
        setActiveView(null);
        fitNextLayoutRef.current = true;
        setVisibleIds(modelsMeta.map((m) => m.id));
    }, [clearAnnotations, modelsMeta]);

    const handleArchOverride = useCallback((id, value) => {
        const arch = normalizeArch(value);
        clearAnnotations();
        setActiveView(null);
        fitNextLayoutRef.current = true;
        setArchOverrides((prev) => {
            const next = { ...prev };
            if (arch) next[id] = arch;
            else delete next[id];
            return next;
        });
    }, [clearAnnotations]);

    const handleCompareToggle = useCallback(() => {
        clearAnnotations();
        setActiveView(null);
        fitNextLayoutRef.current = true;
        setCompareArchs((v) => !v);
    }, [clearAnnotations]);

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

    // V6: textos derivados del estado multi-STL / comparación / corte.
    const totalEntries = modelsMeta.length + loadErrors.length;
    const showModelsPanel = totalEntries > 1;
    // En un caso multi mostramos la etiqueta del caso; en STL único, el archivo.
    const displayTitle = (groupInfo && groupInfo.count > 1)
        ? (caseLabel || groupInfo.label || 'Caso STL')
        : (fileName || caseLabel || groupInfo?.label || 'Modelo 3D');
    const cutScopeNote = hud.layoutMode === 'paired'
        ? `Corte 2D sobre la malla visible combinada (${hud.visibleCount} modelos), en su posición de comparación.`
        : (hud.visibleCount > 1
            ? `Corte 2D sobre la malla visible combinada (${hud.visibleCount} modelos).`
            : 'Corte 2D sobre la malla visible.');
    const compositionNote = hud.layoutMode === 'paired'
        ? 'Superior sobre inferior: planos oclusales enfrentados con 1 mm de luz y X/Z centrados. Solo traslación, sin espejo ni escala.'
        : (hud.layoutMode === 'row'
            ? (hud.hasUnclassified
                ? 'Hay modelos sin arcada asignada: van en fila, no en oclusión. Elige Sup/Inf para compararlos.'
                : 'Modelos en fila, sin solape en X. Activa "Comparar arcadas" o ajusta las arcadas.')
            : (hud.layoutMode === 'original'
                ? (compareArchs
                    ? 'Posición original de cada archivo (un archivo con 2 arcadas ya trae su relación).'
                    : 'Comparación desactivada: posición original de cada archivo.')
                : ''));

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
                        <span title={displayTitle} className="text-[11px] font-black uppercase tracking-widest text-white mr-2 hidden xl:inline truncate max-w-[220px]">{displayTitle}</span>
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
                            disabled={!isReady || (hud.visibleCount ?? 0) === 0}
                            title="Cut view: sección 2D por plano libre con espesor y medición. Actúa sobre la malla visible (combinada si hay varios modelos)."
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

                            {/* V6: lista de modelos del caso (mostrar/ocultar, arcada, comparar) */}
                            {showModelsPanel && isReady && (
                                <div className="absolute top-3 left-3 z-20 w-64 max-w-[78vw] rounded-md border border-[#3a332e] bg-[#1B1714]/95 backdrop-blur-sm shadow-xl">
                                    <div className="flex items-center gap-1.5 px-2.5 py-2 border-b border-[#3a332e]">
                                        <Layers size={12} className="text-[#D3A9A0] shrink-0" />
                                        <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/80 truncate">
                                            Modelos <span className="text-[#D3A9A0] tabular-nums">{hud.visibleCount}/{totalEntries}</span>
                                        </span>
                                        <button
                                            onClick={() => setModelsCollapsed((v) => !v)}
                                            aria-label={modelsCollapsed ? 'Expandir lista de modelos' : 'Colapsar lista de modelos'}
                                            className="ml-auto p-0.5 text-[#D9D2C7]/60 hover:text-white"
                                        >
                                            {modelsCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                                        </button>
                                    </div>
                                    {!modelsCollapsed && (
                                        <div className="p-1.5 space-y-1 max-h-[46vh] overflow-y-auto">
                                            {modelsMeta.map((m) => {
                                                const on = visibleIds.includes(m.id);
                                                const effectiveArch = m.isSplit ? null : (archOverrides[m.id] || m.autoArch || null);
                                                return (
                                                    <div
                                                        key={m.id}
                                                        className={`rounded-[3px] border px-1.5 py-1.5 transition-colors ${on ? 'border-[#D3A9A0]/35 bg-[#241F1B]' : 'border-transparent opacity-60'}`}
                                                    >
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                onClick={() => handleToggleModel(m.id)}
                                                                aria-label={`${on ? 'Ocultar' : 'Mostrar'} ${m.name}`}
                                                                aria-pressed={on}
                                                                title={on ? 'Ocultar modelo' : 'Mostrar modelo'}
                                                                className={`shrink-0 p-1 rounded-[3px] transition-colors ${on ? 'text-[#D3A9A0] hover:bg-white/10' : 'text-[#D9D2C7]/50 hover:text-white hover:bg-white/10'}`}
                                                            >
                                                                {on ? <Eye size={13} /> : <EyeOff size={13} />}
                                                            </button>
                                                            <span title={m.name} className="flex-1 min-w-0 truncate text-[10px] font-bold text-[#D9D2C7]">{m.name}</span>
                                                            <button
                                                                onClick={() => handleSoloModel(m.id)}
                                                                title="Mostrar solo este modelo"
                                                                aria-label={`Mostrar solo ${m.name}`}
                                                                className="shrink-0 px-1 py-0.5 rounded-[3px] text-[8px] font-black uppercase tracking-widest text-[#D9D2C7]/50 hover:text-white hover:bg-white/10"
                                                            >
                                                                Solo
                                                            </button>
                                                        </div>
                                                        <div className="mt-1 pl-6 flex items-center gap-1.5">
                                                            {m.isSplit ? (
                                                                <span className="text-[8px] font-black uppercase tracking-widest text-[#7FC8A9]/80">2 arcadas en archivo · splitJaws</span>
                                                            ) : (
                                                                <>
                                                                    <select
                                                                        value={archOverrides[m.id] || 'auto'}
                                                                        onChange={(e) => handleArchOverride(m.id, e.target.value)}
                                                                        aria-label={`Arcada de ${m.name}`}
                                                                        title="Arcada del modelo: Auto (por metadata/nombre/ruta), Superior o Inferior"
                                                                        className="text-[9px] font-black uppercase tracking-wider bg-[#241F1B] border border-[#3a332e] rounded-[3px] px-1 py-0.5 text-[#D9D2C7]/80 outline-none focus:border-[#D3A9A0]"
                                                                    >
                                                                        <option value="auto">Auto ({m.autoArch === 'upper' ? 'sup' : m.autoArch === 'lower' ? 'inf' : 'sin pista'})</option>
                                                                        <option value="upper">Superior</option>
                                                                        <option value="lower">Inferior</option>
                                                                    </select>
                                                                    {effectiveArch && (
                                                                        <span className={`text-[8px] font-black uppercase tracking-widest px-1 py-0.5 rounded-[2px] ${effectiveArch === 'upper' ? 'bg-[#D3A9A0]/20 text-[#D3A9A0]' : 'bg-[#7FC8A9]/15 text-[#7FC8A9]'}`}>
                                                                            {effectiveArch === 'upper' ? 'Sup' : 'Inf'}
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                            {loadErrors.map((e) => (
                                                <div key={`err-${e.id}`} className="flex items-start gap-1.5 rounded-[3px] border border-red-400/20 bg-red-400/5 px-1.5 py-1.5">
                                                    <AlertCircle size={12} className="text-red-400 shrink-0 mt-0.5" />
                                                    <div className="min-w-0">
                                                        <p className="truncate text-[9px] font-bold text-[#D9D2C7]/70" title={e.name}>{e.name}</p>
                                                        <p className="text-[8px] font-bold text-red-300/70 leading-relaxed">No se pudo cargar: {e.error}</p>
                                                    </div>
                                                </div>
                                            ))}
                                            <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-[#3a332e]">
                                                <button
                                                    onClick={handleShowAll}
                                                    className="px-1.5 py-1 rounded-[3px] text-[8px] font-black uppercase tracking-widest text-[#D9D2C7]/60 hover:text-white hover:bg-white/10"
                                                >
                                                    Mostrar todos
                                                </button>
                                                <button
                                                    onClick={handleCompareToggle}
                                                    aria-pressed={compareArchs}
                                                    title="Comparar arcadas: superior sobre inferior en el plano oclusal (solo traslación, 1 mm de luz)"
                                                    className={`flex items-center gap-1 px-1.5 py-1 rounded-[3px] text-[8px] font-black uppercase tracking-widest transition-colors ${compareArchs ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/60 border border-[#3a332e] hover:text-white hover:bg-white/10'}`}
                                                >
                                                    <Layers size={10} /> Comparar arcadas
                                                </button>
                                            </div>
                                            <p className="px-1 pt-1 text-[8px] font-bold text-[#D9D2C7]/40 leading-relaxed">
                                                {compareArchs
                                                    ? 'La superior se coloca sobre la inferior (1 mm de luz). Solo si ambas arcadas están identificadas.'
                                                    : 'Comparación apagada: cada archivo conserva su posición original.'}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {status === 'loading' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#D9D2C7]">
                                    <Loader2 size={32} className="animate-spin text-[#D3A9A0]" />
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#D9D2C7]/70">
                                        {loadingMsg || (busy ? 'Analizando malla...' : 'Cargando modelo 3D...')}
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
                            {isReady && (hud.visibleCount ?? 0) === 0 && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none text-center px-6">
                                    <EyeOff size={24} className="text-[#D3A9A0]/60" />
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#D9D2C7]/70">Sin modelos visibles</p>
                                    <p className="text-[10px] font-bold text-[#D9D2C7]/40 max-w-xs">Activa uno o más modelos en la lista para verlos, medirlos o cortarlos.</p>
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
                            scopeNote={cutScopeNote}
                        />
                    )}

                    {/* Sidebar HUD */}
                    <div className="w-60 shrink-0 border-l border-[#3a332e] bg-[#1B1714] p-3 overflow-y-auto hidden md:block">
                        <div className="flex items-center gap-2 mb-3">
                            <Info size={13} className="text-[#D3A9A0]" />
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/80">Modelo</span>
                        </div>
                        {hud.dims && (
                            <div className="space-y-1.5 text-[10px] font-bold text-[#D9D2C7]/80">
                                {(hud.totalCount ?? 0) > 1 && (
                                    <p><span className="text-white/40">Visibles:</span> {hud.visibleCount} de {hud.totalCount}</p>
                                )}
                                <p><span className="text-white/40">Dimensiones:</span> {fmtMm(hud.dims.x)}×{fmtMm(hud.dims.y)}×{fmtMm(hud.dims.z)} mm</p>
                                <p><span className="text-white/40">Triángulos:</span> {hud.triangles.toLocaleString('es-CL')}</p>
                                <p><span className="text-white/40">Arcadas:</span> {hud.archSummary || (hud.jawMode === 'split' ? 'Superior + inferior detectadas' : 'Malla única')}</p>
                                {compositionNote && (
                                    <p className="text-[9px] font-bold text-[#7FC8A9]/70 leading-relaxed">{compositionNote}</p>
                                )}
                                {cutMode && (
                                    <p className="text-[9px] font-bold text-[#D3A9A0]/80 leading-relaxed">{cutScopeNote}</p>
                                )}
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
                        <div className="rounded-[3px] border border-[#3a332e] bg-[#241F1B] p-2">
                            <p className="text-[9px] font-black uppercase tracking-widest text-[#D3A9A0]/80">Flujo CAD/CAM</p>
                            <p className="mt-1 text-[9px] font-bold leading-relaxed text-[#D9D2C7]/50">
                                Preparado para revisión y flujo CAD/CAM. Sin fresado ni validación clínica; no reemplaza software CAD.
                            </p>
                        </div>
                        <div className="h-px bg-[#3a332e] my-3" />
                        <div className="space-y-1 text-[9px] font-bold text-[#D9D2C7]/40 uppercase tracking-wider leading-relaxed">
                            <p>Arrastre izq: rotar</p>
                            <p>Clic der: pan · Rueda: zoom</p>
                            <p>M: medir · R: reset · Esc: cerrar</p>
                            {cutMode && <p>Corte: manija central mueve el plano, bordes giran</p>}
                            {showModelsPanel && <p>Lista de modelos: ojo muestra/oculta · Solo aísla</p>}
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

// ============================================================================
// Helpers de carga multi-STL (fuera del componente; no importan three.js)
// ============================================================================
function baseNameOf(value) {
    return String(value || '').split('?')[0].split('#')[0].split(/[\\/]/).pop() || '';
}

/** Convierte una entrada de `patient.files` en descriptor de carga. */
function descriptorFromEntry(entry) {
    const rawUrl = typeof entry.url === 'string' ? entry.url : '';
    // Para STL el bucket es privado: si hay `path`/`storagePath`, SIEMPRE se
    // resuelve URL firmada (el `url` público legacy del entry puede dar 403).
    // `signedUrl` explícito (p. ej. el del archivo activo) sí se usa directo.
    const path = entry.path || entry.storagePath || (rawUrl && !/^https?:\/\//i.test(rawUrl) ? rawUrl : null);
    const direct = entry.signedUrl || (!path && /^https?:\/\//i.test(rawUrl) ? rawUrl : null);
    return {
        id: stlEntryKey(entry) || `stl-${Math.random().toString(36).slice(2, 9)}`,
        name: entry.name || entry.fileName || baseNameOf(path || direct) || 'Modelo STL',
        path: path || null,
        signedUrl: direct || null,
        file: entry.file || null,
        entry,
    };
}

/** ¿El descriptor corresponde a la entrada activa (id, path, url o nombre)? */
function descriptorMatchesActive(desc, active) {
    if (!desc || !active) return false;
    const activeVals = [active.id, active.fileId, active.path, active.storagePath, active.url, active.signedUrl, active.name, active.fileName]
        .filter((v) => v != null && String(v).trim() !== '').map(String);
    if (!activeVals.length) return false;
    const descVals = [desc.id, desc.path, desc.name, desc.signedUrl, desc.entry?.id, desc.entry?.fileId, desc.entry?.path, desc.entry?.storagePath, desc.entry?.url, desc.entry?.name, desc.entry?.fileName]
        .filter((v) => v != null && String(v).trim() !== '').map(String);
    if (activeVals.some((key) => descVals.includes(key))) return true;
    const activeBases = activeVals.map(baseNameOf).filter(Boolean);
    const descBases = descVals.map(baseNameOf).filter(Boolean);
    return activeBases.some((key) => descBases.includes(key));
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
