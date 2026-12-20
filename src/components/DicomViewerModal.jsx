import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertCircle, RotateCcw, Contrast, Move, Ruler, Camera, Layers, Info, Circle, Triangle, Box, Spline } from 'lucide-react';
import {
    buildDicomVolume, extractAxial, extractCoronal, extractSagittal,
    applyWindowLUT, distanceMm, angleDeg, densityStats, PRESETS, CLAMP,
    quantizeVolume, catmullRomSpline, resampleByStep, curveFromCandidates,
    probeDicom, groupDicomSeries, orderDicomSlices, buildDicomVolumeFromSlices,
    MAX_MULTISLICE_VOXELS,
} from '../utils/dicomCore';
import PanoCrossPanel from './PanoCrossPanel';

// V2: render 3D (DVR/MIP) con three.js — lazy para no meter three en el chunk del MPR
const DicomVolumeRender = React.lazy(() => import('./DicomVolumeRender'));

/**
 * DicomViewerModal (rediseño CBCTHub/OHIF)
 * Visor DICOM/CBCT con MPR por reconstrucción CPU propia (dicom-parser + canvas 2D,
 * sin WebGL/RenderingEngine en el camino crítico). Cornerstone wadouri queda como
 * respaldo para transfer syntax comprimidos y stack 2D.
 *
 * Cubre el caso real del CBCT multi-frame: N cortes (frames), frame 0 vacío
 * (JUMP automático al primer frame con contenido, media de voxels > 0), HU con
 * slope/intercept (12 bits en 16), presets de ventana, W/L por arrastre,
 * medición en mm con PixelSpacing, crosshair sincronizado en los 3 planos,
 * info del estudio y captura PNG a la ficha vía window.__scUploadBridge.
 *
 * Props: { file?: File|Blob, signedUrl?: string, storagePath?: string, fileName?: string, onClose: () => void }
 */

const PLANES = [
    { key: 'ax', label: 'Axial', axisLabel: 'Z' },
    { key: 'co', label: 'Coronal', axisLabel: 'Y' },
    { key: 'sa', label: 'Sagital', axisLabel: 'X' },
];

// --- Singleton de módulo: cornerstone (solo respaldo) se importa una sola vez ---
let cornerstoneCache = null;
async function getCornerstone() {
    if (!cornerstoneCache) {
        const [core, loader] = await Promise.all([
            import('@cornerstonejs/core'),
            import('@cornerstonejs/dicom-image-loader'),
        ]);
        if (!window.__dicomLoaderInitialized) {
            await loader.init({ maxWebWorkers: 2 });
            await core.init();
            try {
                const c = document.createElement('canvas');
                const hasWebGL = !!(c.getContext('webgl') || c.getContext('experimental-webgl'));
                core.setUseCPURendering(!hasWebGL);
            } catch { core.setUseCPURendering(true); }
            core.setPreferSizeOverAccuracy(true);
            window.__dicomLoaderInitialized = true;
        }
        cornerstoneCache = { core, loader };
    }
    return cornerstoneCache;
}

// Captura PNG de un nodo DOM (mismo patrón que PerioTab: html-to-image)
async function captureNode(node) {
    const { toPng } = await import('html-to-image');
    if (document.fonts?.ready) { try { await document.fonts.ready; } catch { /* noop */ } }
    return toPng(node, { pixelRatio: 2, backgroundColor: '#161311' });
}

function deliverCapture(dataUrl) {
    if (typeof window.__scUploadBridge === 'function') {
        try {
            if (window.__scUploadBridge(dataUrl)) return true;
        } catch { /* cae al respaldo */ }
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `captura-dicom-${Date.now()}.png`;
    a.click();
    return false;
}

// --- Multiarchivo (carpeta de cortes DICOM / varias series) ---
const DICOM_FETCH_CONCURRENCY = 4;

// Limita descargas simultáneas para no saturar red/memoria en carpetas con cientos de cortes.
async function mapWithConcurrency(list, limit, fn, isCancelled) {
    let next = 0;
    const n = Math.max(1, Math.min(limit, list.length));
    const workers = Array.from({ length: n }, async () => {
        while (!isCancelled()) {
            const i = next++;
            if (i >= list.length) return;
            await fn(list[i], i);
        }
    });
    await Promise.all(workers);
}

function isDicomFileEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    // DICOMDIR es el índice de la carpeta (sin pixel data): no es un corte.
    const leaf = String(entry.name || entry.path || entry.url || '').split(/[\\/]/).pop().toLowerCase();
    if (leaf === 'dicomdir') return false;
    if (entry.kind) return entry.kind === 'dicom';
    const name = String(entry.name || entry.path || entry.url || '').toLowerCase();
    if (/\.(dcm|dicom|ima)$/.test(name)) return true;
    const mime = String(entry.mimeType || entry.type || '').toLowerCase();
    return mime === 'application/dicom' || mime === 'application/dicom+json';
}

// Lee los bytes de un corte: File/Blob si ya está en memoria; si no, descarga
// desde el bucket privado firmando el path con getSecureUrl EN ESTE MOMENTO
// (las URLs firmadas nunca se persisten en el JSON del paciente ni en storage).
async function readEntryBytes(entry) {
    if (entry.file && typeof entry.file.arrayBuffer === 'function') {
        return new Uint8Array(await entry.file.arrayBuffer());
    }
    if (entry.blob && typeof entry.blob.arrayBuffer === 'function') {
        return new Uint8Array(await entry.blob.arrayBuffer());
    }
    let url = entry.signedUrl || '';
    if (!url) {
        const ref = entry.path || entry.storagePath || entry.url || '';
        if (!ref) throw new Error('El corte no tiene ruta ni URL.');
        if (/^blob:/i.test(ref)) {
            url = ref;
        } else {
            const { getSecureUrl } = await import('../utils/securityFixes');
            url = await getSecureUrl('patient-images', ref);
        }
    }
    if (!url) throw new Error('No se pudo generar la URL firmada del corte.');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo descargar el corte (HTTP ${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
}

// Etiqueta legible para el selector de serie/archivo.
function seriesOptionLabel(s) {
    const base = s.label || (s.seriesNumber != null ? `Serie ${s.seriesNumber}` : 'Serie');
    const mod = s.modality ? ` · ${s.modality}` : '';
    const readable = s.readableCount ?? s.validCount;
    const frames = s.frameCount || readable;
    const count = readable > 0
        ? `${frames} ${frames === 1 ? 'corte' : 'cortes'}`
        : 'sin cortes legibles';
    const extra = s.invalidCount > 0 && readable > 0 ? ` (+${s.invalidCount} con problemas)` : '';
    return `${base}${mod} · ${count}${extra}`;
}

export default function DicomViewerModal({ file, signedUrl, storagePath, fileName, onClose, dicomFiles, activeFileId, caseLabel }) {
    const [status, setStatus] = useState('loading'); // loading | ready | fallback-loading | fallback-ready | error
    const [errorMsg, setErrorMsg] = useState('');
    const [errorDetails, setErrorDetails] = useState([]); // modo multi: [{ name, message, error }]
    const [notice, setNotice] = useState('');
    const [warnings, setWarnings] = useState([]); // modo multi: [{ code, message }] de la serie elegida
    const [progress, setProgress] = useState(null); // modo multi: { phase, done, total, label }
    const [studyInfo, setStudyInfo] = useState(null); // modo multi: { studies, series, selectedKey }
    const [fallbackTask, setFallbackTask] = useState(null); // { blobs, label } para el respaldo 2D cornerstone
    const [tool, setTool] = useState('wl'); // wl | pan | measure | roi | angle
    const [presetId, setPresetId] = useState('auto');
    const [window_, setWindow] = useState({ wc: 500, ww: 2500 });
    const [invert, setInvert] = useState(false);
    const [slices, setSlices] = useState({ ax: 0, co: 0, sa: 0 });
    const [focused, setFocused] = useState('ax');
    const [meta, setMeta] = useState(null);
    const [measurements, setMeasurements] = useState({ ax: [], co: [], sa: [] });
    const [capturing, setCapturing] = useState(false);
    const [toast, setToast] = useState('');
    const [view3d, setView3d] = useState(false);   // V2: tab 3D exclusivo (DVR/MIP)
    const [built3d, setBuilt3d] = useState(null);  // snapshot del volumen para el render 3D
    const [panoCtrl, setPanoCtrl] = useState(null);     // V4: puntos de control (voxel axial)
    const [panoInfo, setPanoInfo] = useState(null);     // { pts, cum, totalMm, count }
    const [panoIndex, setPanoIndex] = useState(0);
    const [panoSection, setPanoSection] = useState(null);

    const volumeRef = useRef(null);      // resultado de buildDicomVolume
    const panelsRef = useRef(null);      // estado de render por panel (canvas, buffers, zoom/pan)
    const stageRef = useRef(null);       // contenedor capturable (MPR o fallback)
    const fallbackElRef = useRef(null);  // div del modo respaldo
    const fallbackVpRef = useRef(null);  // viewport cornerstone del respaldo
    const pendingMeasureRef = useRef(null); // { panel, mode:'dist'|'angle', a/pts } medición en curso
    const roiPreviewRef = useRef(null); // { panel, cx, cy, r } ROI en curso
    const liveRafRef = useRef(0);
    const panoWorkerRef = useRef(null);
    const panoDragRef = useRef(-1);
    const panoSamplesRef = useRef(null);
    const panoReqId = useRef(0);
    const panoSuggestedRef = useRef(false);
    const canvasElsRef = useRef({});     // canvas DOM por panel (sobrevive ready→loading→ready al cambiar de serie)
    const studyRef = useRef(null);       // modo multi: { filesKey, records, series, studies, selectedKey }
    const dicomFilesRef = useRef(dicomFiles);
    dicomFilesRef.current = dicomFiles;
    const activeFileIdRef = useRef(activeFileId);
    activeFileIdRef.current = activeFileId;

    // Clave estable del grupo DICOM: si el padre re-crea el array con las mismas
    // entradas no se vuelve a descargar todo; si cambia un id/path, sí.
    const dicomFilesKey = useMemo(() => {
        if (!Array.isArray(dicomFiles) || dicomFiles.length === 0) return '';
        return dicomFiles
            .map((f) => `${f?.id ?? ''}:${f?.path || f?.storagePath || f?.url || f?.name || ''}:${f?.relativePath || ''}:${f?.size ?? ''}`)
            .join('|');
    }, [dicomFiles]);

    const showToast = useCallback((msg) => {
        setToast(msg);
        window.clearTimeout(showToast._t);
        showToast._t = window.setTimeout(() => setToast(''), 2000);
    }, []);

    const applyPresetValues = useCallback((built, id) => {
        const preset = PRESETS.find((p) => p.id === id);
        if (!preset) return;
        let wc, ww;
        if (preset.auto === 'percentile') {
            wc = (built.autoRange.lower + built.autoRange.upper) / 2;
            ww = Math.max(1, built.autoRange.upper - built.autoRange.lower);
        } else if (preset.auto === 'full') {
            wc = (built.fullRange.lower + built.fullRange.upper) / 2;
            ww = Math.max(1, built.fullRange.upper - built.fullRange.lower);
        } else {
            wc = preset.wc; ww = preset.ww;
        }
        setWindow({ wc: Math.round(wc), ww: Math.round(ww) });
        setPresetId(id);
    }, []);

    // =====================================================================
    // CARGA: fetch + parse + decisión CPU-MPR vs respaldo cornerstone
    // (modo archivo único: sin `dicomFiles`; el modo carpeta/series va aparte)
    // =====================================================================
    useEffect(() => {
        if (dicomFilesKey) return;
        let cancelled = false;
        const run = async () => {
            try {
                setStatus('loading');
                setErrorMsg('');
                setErrorDetails([]);
                setWarnings([]);
                setProgress(null);
                setNotice('');
                setFallbackTask(null);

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

                const bytes = new Uint8Array(await fileObj.arrayBuffer());
                const built = buildDicomVolume(bytes);
                if (cancelled) return;

                if (built.ok) {
                    volumeRef.current = built;
                    setBuilt3d(built);
                    setView3d(false);
                    setPanoCtrl(null); setPanoInfo(null); setPanoSection(null);
                    panoSuggestedRef.current = false;
                    setMeta({
                        dims: built.dims,
                        spacing: built.spacing,
                        info: built.info,
                        huMin: built.huMin,
                        huMax: built.huMax,
                    });
                    applyPresetValues(built, 'auto');
                    // JUMP al primer frame con contenido (el frame 0 suele venir vacío)
                    const z0 = built.firstContentFrame;
                    setSlices({ ax: z0, co: Math.floor(built.dims.y / 2), sa: Math.floor(built.dims.x / 2) });
                    setStatus('ready');
                    if (z0 > 0) setNotice(`Salto automático: ${z0} ${z0 === 1 ? 'corte' : 'cortes'} iniciales sin contenido`);
                    return;
                }

                if (built.compressed) {
                    // Respaldo: cornerstone wadouri (decodifica comprimidos vía codecs)
                    setFallbackTask({ blobs: [fileObj], label: '' });
                    setNotice('DICOM comprimido: vista 2D (sin MPR)');
                    setStatus('fallback-loading');
                    return;
                }
                throw new Error('DICOM no soportado o sin pixel data legible.');
            } catch (err) {
                console.error('[DicomViewerModal]', err);
                if (!cancelled) {
                    setErrorMsg(
                        err?.message?.includes('URL') || err?.message?.includes('descargar') || err?.message?.includes('firmada')
                            ? err.message
                            : 'No se pudo abrir el archivo DICOM. Puede estar corrupto o usar una transferencia no soportada.'
                    );
                    setStatus('error');
                }
            }
        };
        run();
        return () => {
            cancelled = true;
            volumeRef.current = null;
            pendingMeasureRef.current = null;
        };
    }, [file, signedUrl, storagePath, fileName, applyPresetValues, dicomFilesKey]);

    // =====================================================================
    // MODO CARPETA / VARIAS SERIES (prop `dicomFiles`)
    // 1) descarga con concurrencia limitada + progress
    // 2) probe de cabeceras DICOM (sin copiar pixel data)
    // 3) agrupa por estudio/serie y elige la serie del archivo activo
    // =====================================================================
    useEffect(() => {
        if (!dicomFilesKey) return;
        let cancelled = false;
        const run = async () => {
            setStatus('loading');
            setErrorMsg('');
            setErrorDetails([]);
            setWarnings([]);
            setNotice('');
            setMeta(null);
            setStudyInfo(null);
            setProgress({ phase: 'download', done: 0, total: 0, label: 'Preparando cortes' });
            volumeRef.current = null;
            setBuilt3d(null);
            setView3d(false);
            setPanoCtrl(null); setPanoInfo(null); setPanoSection(null);
            panoSuggestedRef.current = false;
            setMeasurements({ ax: [], co: [], sa: [] });
            pendingMeasureRef.current = null;
            roiPreviewRef.current = null;
            setFallbackTask(null);
            studyRef.current = null;

            const all = Array.isArray(dicomFilesRef.current) ? dicomFilesRef.current : [];
            const entries = all.filter(isDicomFileEntry);
            if (!entries.length) throw new Error('El grupo seleccionado no contiene archivos DICOM.');

            const records = entries.map((entry, i) => ({
                entry,
                bytes: null,
                meta: null,
                fetchError: '',
                name: entry.name || entry.fileName || String(entry.path || entry.url || '').split('/').pop() || `corte-${i + 1}`,
            }));
            const total = records.length;
            let done = 0;
            setProgress({ phase: 'download', done: 0, total, label: 'Descargando cortes' });
            await mapWithConcurrency(records, DICOM_FETCH_CONCURRENCY, async (rec) => {
                try {
                    const bytes = await readEntryBytes(rec.entry);
                    rec.bytes = bytes;
                    rec.meta = probeDicom(bytes);
                } catch (err) {
                    rec.fetchError = err?.message || 'Error de descarga';
                    rec.meta = { ok: false, reason: 'download', error: rec.fetchError };
                }
                done++;
                if (!cancelled) setProgress({ phase: 'download', done, total, label: 'Descargando cortes' });
            }, () => cancelled);
            if (cancelled) return;

            if (records.every((r) => r.meta?.reason === 'download')) {
                const why = records[0]?.fetchError || 'error de red';
                throw new Error(`No se pudieron descargar los cortes del estudio (${why}). Revisa la conexión e inténtalo de nuevo.`);
            }
            setProgress({ phase: 'probe', done: total, total, label: 'Agrupando series' });
            const descriptors = records.map((rec, i) => ({
                id: rec.entry.id ?? `dicom-${i}`,
                name: rec.name,
                relativePath: rec.entry.relativePath || rec.entry.path || rec.entry.url || '',
                group: rec.entry.group || '',
                study: rec.entry.study || '',
                studyUid: rec.entry.studyUid || '',
                series: rec.entry.series || '',
                seriesUid: rec.entry.seriesUid || '',
                seriesNumber: rec.entry.seriesNumber ?? null,
                seriesDescription: rec.entry.seriesDescription || '',
                modality: rec.entry.modality || '',
                meta: rec.meta,
                record: rec,
            }));
            const grouped = groupDicomSeries(descriptors);
            if (!grouped.series.length) throw new Error('No se encontraron series DICOM en el grupo.');

            // Serie inicial: la del archivo activo; si no, la más grande con cortes legibles.
            let selKey = null;
            const activeId = activeFileIdRef.current;
            if (activeId !== undefined && activeId !== null && activeId !== '') {
                const active = grouped.series.find((s) => s.items.some((it) => String(it.id) === String(activeId)));
                if (active) selKey = active.key;
            }
            if (!selKey) {
                const withData = grouped.series.filter((s) => (s.readableCount ?? s.validCount) > 0);
                const pool = withData.length ? withData : grouped.series;
                selKey = pool.slice().sort((a, b) => (b.frameCount || b.validCount) - (a.frameCount || a.validCount) || a.firstIndex - b.firstIndex)[0]?.key || null;
            }
            if (!selKey) throw new Error('No se encontraron series DICOM en el grupo.');

            studyRef.current = { filesKey: dicomFilesKey, records, series: grouped.series, studies: grouped.studies, selectedKey: selKey };
            setStudyInfo({ studies: grouped.studies, series: grouped.series, selectedKey: selKey });
            setProgress(null);
        };
        run().catch((err) => {
            if (cancelled) return;
            console.error('[DicomViewerModal multi]', err);
            setErrorMsg(err?.message || 'No se pudo leer la carpeta DICOM.');
            setErrorDetails([]);
            setProgress(null);
            setStatus('error');
        });
        return () => {
            cancelled = true;
            studyRef.current = null;
            volumeRef.current = null;
        };
    }, [dicomFilesKey]);

    // Construye el volumen de la serie elegida. Reutiliza los bytes ya descargados
    // y los libera al terminar (el volumen HU Float32 queda como única copia
    // pesada); si se vuelve a una serie ya construida, se re-descarga esa serie.
    const selectedSeriesKey = studyInfo?.selectedKey || '';
    useEffect(() => {
        if (!dicomFilesKey || !selectedSeriesKey) return;
        let cancelled = false;
        const run = async () => {
            const st = studyRef.current;
            if (!st || st.filesKey !== dicomFilesKey) return;
            const ser = st.series.find((s) => s.key === selectedSeriesKey);
            if (!ser) return;

            setStatus('loading');
            setErrorMsg('');
            setErrorDetails([]);
            setWarnings([]);
            setNotice('');
            setMeta(null);
            setProgress({ phase: 'build', done: 0, total: 1, label: 'Reconstruyendo volumen' });
            volumeRef.current = null;
            setBuilt3d(null);
            setView3d(false);
            setPanoCtrl(null); setPanoInfo(null); setPanoSection(null);
            panoSuggestedRef.current = false;
            setMeasurements({ ax: [], co: [], sa: [] });
            pendingMeasureRef.current = null;
            roiPreviewRef.current = null;
            setFallbackTask(null);

            const buildItems = ser.items.map((d) => ({
                entry: d.record.entry,
                name: d.name,
                relativePath: d.relativePath,
                bytes: d.record.bytes,
                meta: d.record.meta,
                record: d.record,
            }));

            // Re-descargar solo lo que no esté en memoria (p.ej. al volver a una serie ya construida).
            const missing = buildItems.filter((it) => !it.bytes);
            if (missing.length) {
                let done = 0;
                setProgress({ phase: 'download', done: 0, total: missing.length, label: 'Descargando cortes' });
                await mapWithConcurrency(missing, DICOM_FETCH_CONCURRENCY, async (it) => {
                    try {
                        const bytes = await readEntryBytes(it.entry);
                        it.record.bytes = bytes;
                        it.bytes = bytes;
                        it.record.fetchError = '';
                        if (!it.meta || it.meta.reason === 'download') {
                            const m = probeDicom(bytes);
                            it.meta = m;
                            it.record.meta = m;
                        }
                    } catch (err) {
                        it.record.fetchError = err?.message || 'Error de descarga';
                        it.meta = { ok: false, reason: 'download', error: it.record.fetchError };
                        it.record.meta = it.meta;
                    }
                    done++;
                    if (!cancelled) setProgress({ phase: 'download', done, total: missing.length, label: 'Descargando cortes' });
                }, () => cancelled);
                if (cancelled) return;
            }

            // Serie comprimida (p.ej. JPEG): respaldo 2D con cornerstone, ordenada por geometría.
            const decodable = buildItems.filter((it) => it.meta?.ok).length;
            const compressed = buildItems.filter((it) => it.meta?.reason === 'compressed').length;
            if (decodable === 0 && compressed > 0) {
                const compressedItems = buildItems.filter((it) => it.meta?.reason === 'compressed');
                const ordered = orderDicomSlices(compressedItems);
                const blobs = [];
                for (const it of ordered) {
                    if (!it.bytes?.length) continue;
                    blobs.push(new Blob([it.bytes], { type: 'application/dicom' }));
                }
                if (!blobs.length) throw new Error('No se pudieron preparar los cortes para la vista 2D.');
                for (const d of ser.items) if (d.record) d.record.bytes = null;
                setFallbackTask({ blobs, label: ser.label || '' });
                const ignored = buildItems.length - blobs.length;
                setWarnings(ignored > 0 ? [{
                    code: 'unusable-files',
                    message: `${ignored} archivo(s) de la serie no se ${ignored === 1 ? 'pudo' : 'pudieron'} incluir en la vista 2D (corruptos o no soportados).`,
                }] : []);
                setNotice(`DICOM comprimido: vista 2D de ${blobs.length} ${blobs.length === 1 ? 'corte' : 'cortes'} (sin MPR)`);
                setProgress(null);
                setStatus('fallback-loading');
                return;
            }

            setProgress({ phase: 'build', done: 0, total: 1, label: 'Reconstruyendo volumen' });
            // Cede un frame para que se pinte el progreso antes del trabajo CPU intenso.
            await new Promise((resolve) => setTimeout(resolve, 0));
            if (cancelled) return;

            const built = buildDicomVolumeFromSlices(buildItems, { maxVoxels: MAX_MULTISLICE_VOXELS });
            if (cancelled) return;

            if (!built.ok) {
                setErrorMsg(built.message || 'No se pudo reconstruir el volumen de la serie.');
                setErrorDetails(built.errors || []);
                setProgress(null);
                setStatus('error');
                return;
            }

            // Liberar los bytes crudos de esta serie: el volumen Float32 es la copia pesada.
            for (const d of ser.items) if (d.record) d.record.bytes = null;

            volumeRef.current = built;
            setBuilt3d(built);
            setView3d(false);
            setMeta({
                dims: built.dims,
                spacing: built.spacing,
                info: built.info,
                huMin: built.huMin,
                huMax: built.huMax,
                seriesLabel: ser.label,
                studyLabel: ser.studyLabel,
                seriesKey: ser.key,
                sliceCount: built.sliceCount,
                fileCount: built.fileCount,
                filledSlices: built.filledSlices,
                incomplete: built.incomplete,
            });
            setWarnings(built.warnings || []);
            applyPresetValues(built, 'auto');
            const z0 = built.firstContentFrame;
            setSlices({ ax: z0, co: Math.floor(built.dims.y / 2), sa: Math.floor(built.dims.x / 2) });
            setProgress(null);
            setStatus('ready');
            if (z0 > 0) setNotice(`Salto automático: ${z0} ${z0 === 1 ? 'corte' : 'cortes'} iniciales sin contenido`);
        };
        run().catch((err) => {
            if (cancelled) return;
            console.error('[DicomViewerModal multi]', err);
            setErrorMsg(err?.message || 'No se pudo abrir la serie DICOM.');
            setErrorDetails([]);
            setProgress(null);
            setStatus('error');
        });
        return () => { cancelled = true; };
    }, [dicomFilesKey, selectedSeriesKey, applyPresetValues]);

    // =====================================================================
    // MODO RESPALDO: cornerstone stack 2D (multi-frame con ?frame=N, 1-based;
    // o varios archivos comprimidos, uno por corte, en el orden de la serie)
    // OJO: la dependencia es `fallbackTask`, no `status`: al pasar de
    // fallback-loading a fallback-ready el efecto NO debe desmontar el engine.
    // =====================================================================
    useEffect(() => {
        if (!fallbackTask) return;
        let cancelled = false;
        let cleanup = null;
        const mount = async () => {
            try {
                setStatus('fallback-loading');
                const pending = fallbackTask;
                if (!pending.blobs?.length || !fallbackElRef.current) throw new Error('sin contenedor');
                const { core, loader } = await getCornerstone();
                if (cancelled) return;

                const imageIds = [];
                for (const blob of pending.blobs) {
                    const baseId = loader.wadouri.fileManager.add(blob);
                    // ¿multi-frame? -> imageIds con ?frame=N (1-based)
                    let nFrames = 1;
                    try {
                        const md = loader.wadouri.metaData ?? cornerstoneCache?.loader?.wadouri?.metaData;
                        const mf = md?.get?.('multiFrameModule', baseId);
                        nFrames = Math.max(1, Number(mf?.numberOfFrames) || 1);
                    } catch { nFrames = 1; }
                    for (let f = 0; f < nFrames; f++) imageIds.push(nFrames > 1 ? `${baseId}?frame=${f + 1}` : baseId);
                }
                if (!imageIds.length) throw new Error('sin cortes');
                const totalFrames = imageIds.length;

                const engine = new core.RenderingEngine('dicomViewerFallbackEngine');
                engine.enableElement({
                    viewportId: 'dicomViewerFallbackVP',
                    element: fallbackElRef.current,
                    type: core.Enums.ViewportType.STACK,
                });
                const vp = engine.getViewport('dicomViewerFallbackVP');
                fallbackVpRef.current = vp;
                await vp.setStack(imageIds);
                if (cancelled) {
                    try { engine.destroy?.(); } catch { /* noop */ }
                    return;
                }

                // VOI de respaldo si el archivo no trae ventana válida
                let voi = vp.getProperties?.()?.voiRange;
                if (!voi || (voi.upper - voi.lower) <= 0) {
                    voi = { lower: -1000, upper: 3095 };
                    vp.setProperties({ voiRange: { ...voi } });
                }
                setWindow({ wc: Math.round((voi.upper + voi.lower) / 2), ww: Math.round(voi.upper - voi.lower) });
                setMeta({
                    dims: { x: 0, y: 0, z: totalFrames },
                    spacing: null,
                    info: { seriesDescription: pending.label || 'Vista 2D (archivo comprimido)' },
                    huMin: null, huMax: null,
                    seriesLabel: pending.label || '',
                    fileCount: pending.blobs.length,
                    sliceCount: totalFrames,
                });
                setSlices({ ax: 0, co: 0, sa: 0 });
                setStatus('fallback-ready');

                // Rueda: avanzar/retroceder corte
                const el = fallbackElRef.current;
                const onWheel = (e) => {
                    e.preventDefault();
                    const cur = vp.getCurrentImageIdIndex?.() ?? 0;
                    const next = CLAMP(cur + (e.deltaY > 0 ? 1 : -1), 0, imageIds.length - 1);
                    if (next === cur) return;
                    try { vp.setCurrentImageIdIndex(next); } catch { vp.scroll?.(next - cur); }
                    setSlices((s) => ({ ...s, ax: next }));
                };
                // Arrastre: W/L
                let drag = null;
                const onDown = (e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    drag = { x: e.clientX, y: e.clientY, ...(() => { const v = vp.getProperties?.()?.voiRange || voi; return { w: v.upper - v.lower, c: (v.upper + v.lower) / 2 }; })() };
                };
                const onMove = (e) => {
                    if (!drag) return;
                    const dx = e.clientX - drag.x;
                    const dy = e.clientY - drag.y;
                    const ww = CLAMP(drag.w + dx * 3, 1, 20000);
                    const wc = drag.c - dy * 3;
                    vp.setProperties({ voiRange: { lower: wc - ww / 2, upper: wc + ww / 2 } });
                    setWindow({ wc: Math.round(wc), ww: Math.round(ww) });
                };
                const onUp = () => { drag = null; };
                el.addEventListener('wheel', onWheel, { passive: false });
                el.addEventListener('pointerdown', onDown);
                el.addEventListener('pointermove', onMove);
                el.addEventListener('pointerup', onUp);
                el.addEventListener('pointercancel', onUp);

                cleanup = () => {
                    el.removeEventListener('wheel', onWheel);
                    el.removeEventListener('pointerdown', onDown);
                    el.removeEventListener('pointermove', onMove);
                    el.removeEventListener('pointerup', onUp);
                    el.removeEventListener('pointercancel', onUp);
                    try { engine.destroy?.(); } catch { /* noop */ }
                    fallbackVpRef.current = null;
                };
            } catch (err) {
                console.error('[DicomViewerModal fallback]', err);
                if (!cancelled) {
                    setErrorMsg('No se pudo abrir el DICOM comprimido. Prueba descargando el archivo y abriéndolo localmente.');
                    setStatus('error');
                }
            }
        };
        mount();
        return () => { cancelled = true; cleanup?.(); };
    }, [fallbackTask]);

    // =====================================================================
    // V4: WORKER DE PANORÁMICA (sugerencia + cross-sections oblicuas)
    // =====================================================================
    useEffect(() => {
        if (tool !== 'pano' || status !== 'ready') return;
        const built = volumeRef.current;
        if (!built || panoWorkerRef.current) return;
        let w;
        try {
            w = new Worker(new URL('../workers/dicomPanoWorker.js', import.meta.url), { type: 'module' });
        } catch (err) {
            console.error('[pano worker]', err);
            showToast('Muestreo en segundo plano no disponible');
            return;
        }
        w.onmessage = (e) => {
            const m = e.data;
            if (m.type === 'result' && m.kind === 'suggest') {
                const curve = curveFromCandidates(m.cands, 14);
                if (curve) {
                    setPanoCtrl(curve);
                    showToast('Curva sugerida: arrastra los puntos en el axial');
                } else {
                    showToast('No se detectó arco con el umbral de hueso');
                }
            } else if (m.type === 'result' && m.kind === 'section') {
                setPanoSection({ w: m.w, h: m.h, stepMm: m.stepMm, data: m.data });
            } else if (m.type === 'error') {
                console.error('[pano worker]', m.message);
            }
        };
        const q = quantizeVolume(built.volume, built.huMin ?? -1000, built.huMax ?? 3095);
        w.postMessage({ type: 'init', grid: q, dims: built.dims, spacing: built.spacing, huMin: built.huMin ?? -1000, huMax: built.huMax ?? 3095 }, [q.buffer]);
        if (!panoSuggestedRef.current) {
            panoSuggestedRef.current = true;
            w.postMessage({ type: 'suggest', id: ++panoReqId.current, threshold: 350 });
        }
        panoWorkerRef.current = w;
        return () => {
            w.terminate();
            panoWorkerRef.current = null;
        };
    }, [tool, status, showToast]);

    const resuggestPano = useCallback(() => {
        panoSuggestedRef.current = false;
        panoWorkerRef.current?.postMessage({ type: 'suggest', id: ++panoReqId.current, threshold: 350 });
    }, []);

    // spline para dibujar + re-muestreo a paso fijo 5 mm
    useEffect(() => {
        const built = volumeRef.current;
        if (!panoCtrl || panoCtrl.length < 4 || !built) {
            panoSamplesRef.current = null;
            setPanoInfo(null);
            return;
        }
        panoSamplesRef.current = catmullRomSpline(panoCtrl, 16);
        const r = resampleByStep(panoSamplesRef.current, 5, built.spacing);
        setPanoInfo({ pts: r.pts, cum: r.cum, totalMm: r.totalMm, count: r.count });
        setPanoIndex((i) => Math.min(i, Math.max(0, r.count - 1)));
    }, [panoCtrl]);

    // pedir la cross-section del índice actual
    useEffect(() => {
        const w = panoWorkerRef.current;
        if (!w || !panoInfo || !panoInfo.pts?.length) return;
        const built = volumeRef.current;
        const i = Math.min(panoIndex, panoInfo.count - 1);
        const pts = panoInfo.pts;
        const ia = Math.max(0, i - 1), ib = Math.min(panoInfo.count - 1, i + 1);
        const tx = (pts[2 * ib] - pts[2 * ia]) * built.spacing.x;
        const ty = (pts[2 * ib + 1] - pts[2 * ia]) * built.spacing.y;
        const tl = Math.hypot(tx, ty) || 1;
        setPanoSection(null);
        w.postMessage({
            type: 'section',
            id: ++panoReqId.current,
            o: {
                px: pts[2 * i], py: pts[2 * i + 1], pz: built.dims.z / 2,
                nX: -ty / tl, nY: tx / tl,
                wMm: Math.min(80, Math.hypot(built.dims.x * built.spacing.x, built.dims.y * built.spacing.y) * 0.5),
                hMm: built.dims.z * built.spacing.z,
                stepMm: Math.min(built.spacing.x, built.spacing.z),
            },
        });
    }, [panoIndex, panoInfo, tool, status]);

    // =====================================================================
    // ESTADO DE RENDER POR PANEL (MPR CPU)
    // =====================================================================
    useEffect(() => {
        if (status !== 'ready') return;
        const built = volumeRef.current;
        if (!built) return;
        const { dims } = built;
        const mkPanel = (w, h) => ({
            w, h,
            src: new Float32Array(w * h),
            off: document.createElement('canvas'),
            imgData: null,
            canvas: null,
            zoom: 1, panX: 0, panY: 0, drag: null, transform: null,
        });
        panelsRef.current = {
            ax: mkPanel(dims.x, dims.y),
            co: mkPanel(dims.x, dims.z),
            sa: mkPanel(dims.y, dims.z),
        };
        // Al cambiar de serie el estado pasa por loading→ready y los canvas se
        // remontan: recuperamos las referencias DOM ya montadas en este commit.
        for (const key of ['ax', 'co', 'sa']) {
            if (canvasElsRef.current[key]) panelsRef.current[key].canvas = canvasElsRef.current[key];
        }
        return () => { panelsRef.current = null; };
    }, [status]);

    const setPanelCanvas = useCallback((key, el) => {
        canvasElsRef.current[key] = el;
        if (panelsRef.current?.[key]) panelsRef.current[key].canvas = el;
    }, []);

    // =====================================================================
    // DIBUJO
    // =====================================================================
    const drawPanel = useCallback((key) => {
        const built = volumeRef.current;
        const p = panelsRef.current?.[key];
        if (!built || !p || !p.canvas) return;
        const { volume, dims } = built;

        const ext = key === 'ax'
            ? extractAxial(volume, dims, slices.ax, p.src)
            : key === 'co'
                ? extractCoronal(volume, dims, slices.co, p.src)
                : extractSagittal(volume, dims, slices.sa, p.src);
        const w = ext.w, h = ext.h;

        if (p.off.width !== w || p.off.height !== h) {
            p.off.width = w; p.off.height = h;
            p.imgData = p.off.getContext('2d').createImageData(w, h);
        }
        applyWindowLUT(p.src, w * h, p.imgData.data, window_.wc, window_.ww, invert);
        p.off.getContext('2d').putImageData(p.imgData, 0, 0);

        const canvas = p.canvas;
        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth || 300;
        const ch = canvas.clientHeight || 300;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
            canvas.width = Math.round(cw * dpr);
            canvas.height = Math.round(ch * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, cw, ch);

        const fit = Math.min(cw / w, ch / h);
        const scale = fit * p.zoom;
        const dw = w * scale, dh = h * scale;
        const dx = (cw - dw) / 2 + p.panX;
        const dy = (ch - dh) / 2 + p.panY;
        ctx.drawImage(p.off, dx, dy, dw, dh);
        p.transform = { dx, dy, scale, cw, ch };

        // Crosshair sincronizado: voxel compartido (x=slices.sa, y=slices.co, z=slices.ax)
        ctx.lineWidth = 1;
        const drawCross = (u, v) => {
            const px = dx + (u + 0.5) * scale;
            const py = dy + (v + 0.5) * scale;
            ctx.strokeStyle = 'rgba(211, 169, 160, 0.8)';
            ctx.beginPath();
            ctx.moveTo(px - 16, py); ctx.lineTo(px - 5, py);
            ctx.moveTo(px + 5, py); ctx.lineTo(px + 16, py);
            ctx.moveTo(px, py - 16); ctx.lineTo(px, py - 5);
            ctx.moveTo(px, py + 5); ctx.lineTo(px, py + 16);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(211, 169, 160, 0.12)';
            ctx.beginPath();
            ctx.moveTo(0, py); ctx.lineTo(cw, py);
            ctx.moveTo(px, 0); ctx.lineTo(px, ch);
            ctx.stroke();
        };
        if (key === 'ax') drawCross(slices.sa, slices.co);
        else if (key === 'co') drawCross(slices.sa, slices.ax);
        else drawCross(slices.co, slices.ax);

        // Mediciones
        const drawSeg = (a, b, label) => {
            const ax = dx + (a.u + 0.5) * scale;
            const ay = dy + (a.v + 0.5) * scale;
            const bx = dx + (b.u + 0.5) * scale;
            const by = dy + (b.v + 0.5) * scale;
            ctx.strokeStyle = '#7FC8A9';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
            ctx.fillStyle = '#7FC8A9';
            for (const [px, py] of [[ax, ay], [bx, by]]) {
                ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
            }
            const mx = (ax + bx) / 2, my = (ay + by) / 2;
            ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
            const tw = ctx.measureText(label).width + 10;
            ctx.fillStyle = 'rgba(11, 10, 9, 0.85)';
            ctx.fillRect(mx - tw / 2, my - 22, tw, 17);
            ctx.fillStyle = '#7FC8A9';
            ctx.fillText(label, mx - tw / 2 + 5, my - 9);
        };
        for (const m of (measurements[key] || [])) {
            if (m.type === 'roi') {
                // ROI circular con densidad HU (V1)
                const [cx, cy] = [dx + (m.c.u + 0.5) * scale, dy + (m.c.v + 0.5) * scale];
                ctx.strokeStyle = '#E8C468';
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(cx, cy, m.r * scale, 0, Math.PI * 2); ctx.stroke();
                const label = `${m.stats.mean.toFixed(0)} HU (σ ${m.stats.sd.toFixed(0)})`;
                ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
                const tw = ctx.measureText(label).width + 10;
                ctx.fillStyle = 'rgba(11, 10, 9, 0.85)';
                ctx.fillRect(cx - tw / 2, cy - m.r * scale - 24, tw, 17);
                ctx.fillStyle = '#E8C468';
                ctx.fillText(label, cx - tw / 2 + 5, cy - m.r * scale - 11);
            } else if (m.type === 'angle') {
                // Ángulo 3 puntos, vértice en b (V1)
                const P = (pt) => [dx + (pt.u + 0.5) * scale, dy + (pt.v + 0.5) * scale];
                const [axp, ayp] = P(m.a), [bxp, byp] = P(m.b), [cxp, cyp] = P(m.c);
                ctx.strokeStyle = '#8FA8E8';
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(axp, ayp); ctx.lineTo(bxp, byp); ctx.lineTo(cxp, cyp); ctx.stroke();
                ctx.fillStyle = '#8FA8E8';
                for (const [px, py] of [[axp, ayp], [bxp, byp], [cxp, cyp]]) {
                    ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
                }
                // arco en el vértice
                const a1 = Math.atan2(ayp - byp, axp - bxp), a2 = Math.atan2(cyp - byp, cxp - bxp);
                ctx.beginPath(); ctx.arc(bxp, byp, 16, a1, a2, Math.abs(a2 - a1) > Math.PI); ctx.stroke();
                const label = `${m.deg.toFixed(1)}°`;
                ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
                const mid = (a1 + a2) / 2;
                const lx = bxp + Math.cos(mid) * 34, ly = byp + Math.sin(mid) * 34;
                const tw = ctx.measureText(label).width + 10;
                ctx.fillStyle = 'rgba(11, 10, 9, 0.85)';
                ctx.fillRect(lx - tw / 2, ly - 8, tw, 17);
                ctx.fillStyle = '#8FA8E8';
                ctx.fillText(label, lx - tw / 2 + 5, ly + 5);
            } else {
                drawSeg(m.a, m.b, `${m.mm.toFixed(1)} mm`);
            }
        }
        // V4: curva panorámica + handles sobre el axial
        if (tool === 'pano' && key === 'ax' && panoSamplesRef.current && panoSamplesRef.current.length >= 4) {
            const s = panoSamplesRef.current;
            ctx.strokeStyle = '#D3A9A0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(dx + (s[0] + 0.5) * scale, dy + (s[1] + 0.5) * scale);
            for (let i = 2; i < s.length; i += 2) ctx.lineTo(dx + (s[i] + 0.5) * scale, dy + (s[i + 1] + 0.5) * scale);
            ctx.stroke();
            for (let i = 0; i < (panoCtrl?.length ?? 0) / 2; i++) {
                const hx = dx + (panoCtrl[2 * i] + 0.5) * scale, hy = dy + (panoCtrl[2 * i + 1] + 0.5) * scale;
                ctx.beginPath(); ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
                ctx.fillStyle = panoDragRef.current === i ? '#E8C468' : '#D3A9A0';
                ctx.fill();
                ctx.strokeStyle = 'rgba(11,10,9,0.8)';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        }
        // ROI en curso (preview del arrastre)
        const rp = roiPreviewRef.current;
        if (rp && rp.panel === key && rp.r > 0) {
            const [cx, cy] = [dx + (rp.cx + 0.5) * scale, dy + (rp.cy + 0.5) * scale];
            ctx.strokeStyle = '#E8C468';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.arc(cx, cy, rp.r * scale, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
        }
        const pend = pendingMeasureRef.current;
        if (pend && pend.panel === key) {
            const pts = pend.mode === 'angle' ? (pend.pts || []) : [pend.a];
            for (const pt of pts) {
                const px = dx + (pt.u + 0.5) * scale;
                const py = dy + (pt.v + 0.5) * scale;
                ctx.fillStyle = pend.mode === 'angle' ? '#8FA8E8' : '#D3A9A0';
                ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
            }
        }
    }, [slices, window_, invert, measurements, tool, panoCtrl]);

    useEffect(() => {
        if (status !== 'ready') return;
        const raf = requestAnimationFrame(() => {
            drawPanel('ax'); drawPanel('co'); drawPanel('sa');
        });
        const onResize = () => { drawPanel('ax'); drawPanel('co'); drawPanel('sa'); };
        window.addEventListener('resize', onResize);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
    }, [status, drawPanel]);

    // =====================================================================
    // INTERACCIÓN POR PANEL
    // =====================================================================
    const voxelFromEvent = useCallback((key, e) => {
        const p = panelsRef.current?.[key];
        if (!p || !p.transform) return null;
        const rect = p.canvas.getBoundingClientRect();
        const t = p.transform;
        const u = (e.clientX - rect.left - t.dx) / t.scale - 0.5;
        const v = (e.clientY - rect.top - t.dy) / t.scale - 0.5;
        if (u < -2 || v < -2 || u > p.w + 1 || v > p.h + 1) return null;
        return { u, v };
    }, []);

    const onPanelWheel = useCallback((key, e) => {
        if (status !== 'ready') return;
        const p = panelsRef.current?.[key];
        if (!p) return;
        e.preventDefault();
        if (e.shiftKey) {
            const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
            p.zoom = CLAMP(p.zoom * factor, 0.3, 12);
            drawPanel(key);
            return;
        }
        const dims = volumeRef.current.dims;
        const maxIdx = key === 'ax' ? dims.z - 1 : key === 'co' ? dims.y - 1 : dims.z - 1;
        const cur = key === 'ax' ? slices.ax : key === 'co' ? slices.co : slices.sa;
        const next = CLAMP(cur + (e.deltaY > 0 ? 1 : -1), 0, maxIdx);
        if (next !== cur) {
            setSlices((s) => ({ ...s, [key]: next }));
            setFocused(key);
        }
    }, [status, slices, drawPanel]);

    const onPanelPointerDown = useCallback((key, e) => {
        if (status !== 'ready') return;
        const p = panelsRef.current?.[key];
        if (!p) return;
        // V4: arrastrar handles de la curva panorámica (solo axial)
        if (tool === 'pano') {
            if (key !== 'ax' || !panoCtrl) return;
            const pt = voxelFromEvent(key, e);
            if (!pt) return;
            let best = -1, bestD = 14 / Math.max(1e-6, p.transform?.scale || 1);
            for (let i = 0; i < panoCtrl.length / 2; i++) {
                const d = Math.hypot(panoCtrl[2 * i] - pt.u, panoCtrl[2 * i + 1] - pt.v);
                if (d < bestD) { bestD = d; best = i; }
            }
            if (best >= 0) {
                panoDragRef.current = best;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                requestAnimationFrame(() => drawPanel(key));
            }
            return;
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (tool === 'roi') {
            const pt = voxelFromEvent(key, e);
            if (!pt) return;
            p.drag = { x: e.clientX, y: e.clientY, mode: 'roi', cx: pt.u, cy: pt.v, moved: false };
            roiPreviewRef.current = { panel: key, cx: pt.u, cy: pt.v, r: 0 };
            return;
        }
        p.drag = { x: e.clientX, y: e.clientY, mode: tool, panX: p.panX, panY: p.panY, moved: false };
        if (tool === 'wl') {
            p.drag.startW = window_.ww;
            p.drag.startC = window_.wc;
        }
    }, [status, tool, window_, panoCtrl, voxelFromEvent, drawPanel]);

    const onPanelPointerMove = useCallback((key, e) => {
        const p = panelsRef.current?.[key];
        // V4: arrastre activo de un handle
        if (tool === 'pano' && panoDragRef.current >= 0 && panoCtrl) {
            const pt = voxelFromEvent(key, e);
            if (pt) {
                const built = volumeRef.current;
                const i = panoDragRef.current;
                setPanoCtrl((c) => {
                    const n = Float32Array.from(c);
                    n[2 * i] = CLAMP(Math.round(pt.u), 0, built.dims.x - 1);
                    n[2 * i + 1] = CLAMP(Math.round(pt.v), 0, built.dims.y - 1);
                    return n;
                });
            }
            return;
        }
        const d = p?.drag;
        if (!p || !d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        if (d.mode === 'wl') {
            const ww = CLAMP(d.startW + dx * 3, 1, 20000);
            const wc = d.startC - dy * 3;
            cancelAnimationFrame(liveRafRef.current);
            liveRafRef.current = requestAnimationFrame(() => {
                setWindow({ wc: Math.round(wc), ww: Math.round(ww) });
                setPresetId('custom');
            });
            drawPanel(key);
        } else if (d.mode === 'pan') {
            p.panX = d.panX + dx;
            p.panY = d.panY + dy;
            drawPanel(key);
        } else if (d.mode === 'roi') {
            const pt = voxelFromEvent(key, e);
            if (pt) {
                roiPreviewRef.current = {
                    panel: key,
                    cx: d.cx, cy: d.cy,
                    r: Math.hypot(pt.u - d.cx, pt.v - d.cy),
                };
                drawPanel(key);
            }
        }
    }, [drawPanel, voxelFromEvent, tool, panoCtrl]);

    const onPanelPointerUp = useCallback((key, e) => {
        // V4: fin del arrastre del handle
        if (tool === 'pano' && panoDragRef.current >= 0) {
            panoDragRef.current = -1;
            requestAnimationFrame(() => drawPanel(key));
            return;
        }
        const p = panelsRef.current?.[key];
        const d = p?.drag;
        if (!p || !d) return;
        p.drag = null;

        // ROI: commit al soltar (V1)
        if (d.mode === 'roi') {
            const rp = roiPreviewRef.current;
            roiPreviewRef.current = null;
            if (d.moved && rp && rp.panel === key && rp.r >= 1) {
                const stats = densityStats(p.src, p.w, p.h, { cx: rp.cx, cy: rp.cy, r: rp.r });
                if (stats) {
                    setMeasurements((ms) => ({ ...ms, [key]: [...ms[key], { type: 'roi', c: { u: rp.cx, v: rp.cy }, r: rp.r, stats }] }));
                }
            }
            requestAnimationFrame(() => drawPanel(key));
            return;
        }
        if (d.moved) return; // fue arrastre, no click

        const pt = voxelFromEvent(key, e);
        if (!pt) return;
        const dims = volumeRef.current.dims;
        const cu = CLAMP(Math.round(pt.u), 0, (key === 'sa' ? dims.y : dims.x) - 1);
        const cv = CLAMP(Math.round(pt.v), 0, (key === 'ax' ? dims.y : dims.z) - 1);
        // Click: mover el crosshair (cada plano aporta sus 2 coordenadas)
        setSlices((s) => {
            if (key === 'ax') return { ...s, sa: cu, co: cv };
            if (key === 'co') return { ...s, sa: cu, ax: cv };
            return { ...s, co: cu, ax: cv };
        });
        setFocused(key);

        if (tool === 'measure' || tool === 'angle') {
            const point2D = { u: pt.u, v: pt.v };
            if (tool === 'measure') {
                const pend = pendingMeasureRef.current;
                if (pend && pend.panel === key) {
                    const mm = distanceMm(point2D.u - pend.a.u, point2D.v - pend.a.v, volumeRef.current.spacing, key);
                    setMeasurements((ms) => ({ ...ms, [key]: [...ms[key], { type: 'dist', a: pend.a, b: point2D, mm }] }));
                    pendingMeasureRef.current = null;
                } else {
                    pendingMeasureRef.current = { panel: key, mode: 'dist', a: point2D };
                }
            } else {
                // ángulo: 3 clicks, vértice en el 2° (V1)
                const pend = pendingMeasureRef.current;
                if (pend && pend.mode === 'angle' && pend.panel === key) {
                    const pts = [...pend.pts, point2D];
                    if (pts.length < 3) {
                        pendingMeasureRef.current = { panel: key, mode: 'angle', pts };
                    } else {
                        const deg = angleDeg(pts[0], pts[1], pts[2], volumeRef.current.spacing, key);
                        setMeasurements((ms) => ({ ...ms, [key]: [...ms[key], { type: 'angle', a: pts[0], b: pts[1], c: pts[2], deg }] }));
                        pendingMeasureRef.current = null;
                    }
                } else {
                    pendingMeasureRef.current = { panel: key, mode: 'angle', pts: [point2D] };
                }
            }
            // redibujar para mostrar el punto pendiente
            requestAnimationFrame(() => drawPanel(key));
        }
    }, [tool, voxelFromEvent, drawPanel]);
    // =====================================================================
    // ACCIONES
    // =====================================================================
    const applyPreset = useCallback((id) => {
        if (status === 'ready') {
            applyPresetValues(volumeRef.current, id);
        } else if (status === 'fallback-ready') {
            const preset = PRESETS.find((p) => p.id === id);
            if (!preset) return;
            const vp = fallbackVpRef.current;
            if (preset.auto) { showToast('Preset automático disponible solo con MPR'); return; }
            if (vp) {
                vp.setProperties({ voiRange: { lower: preset.wc - preset.ww / 2, upper: preset.wc + preset.ww / 2 } });
                setWindow({ wc: preset.wc, ww: preset.ww });
            }
            setPresetId(id);
        }
    }, [status, applyPresetValues, showToast]);

    const handleReset = useCallback(() => {
        const panels = panelsRef.current;
        if (panels) {
            for (const key of ['ax', 'co', 'sa']) {
                if (panels[key]) { panels[key].zoom = 1; panels[key].panX = 0; panels[key].panY = 0; }
            }
        }
        setInvert(false);
        setMeasurements({ ax: [], co: [], sa: [] });
        pendingMeasureRef.current = null;
        roiPreviewRef.current = null;
        const built = volumeRef.current;
        if (built) {
            applyPresetValues(built, 'auto');
            setSlices({ ax: built.firstContentFrame, co: Math.floor(built.dims.y / 2), sa: Math.floor(built.dims.x / 2) });
        } else if (fallbackVpRef.current) {
            try { fallbackVpRef.current.resetCamera(); } catch { /* noop */ }
        }
    }, [applyPresetValues]);

    const handleCapture = useCallback(async () => {
        if (!stageRef.current || capturing) return;
        setCapturing(true);
        try {
            const dataUrl = await captureNode(stageRef.current);
            const ok = deliverCapture(dataUrl);
            showToast(ok ? 'Captura enviada a la ficha' : 'Captura descargada (sin ficha activa)');
        } catch (err) {
            console.error('[DicomViewerModal captura]', err);
            showToast('No se pudo capturar la imagen');
        } finally {
            setCapturing(false);
        }
    }, [capturing, showToast]);

    const clearMeasurements = useCallback(() => {
        setMeasurements({ ax: [], co: [], sa: [] });
        pendingMeasureRef.current = null;
        roiPreviewRef.current = null;
    }, []);

    // =====================================================================
    // TECLADO
    // =====================================================================
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') { onClose?.(); return; }
            if (e.key === 'i' || e.key === 'I') { setInvert((v) => !v); return; }
            if (e.key === 'r' || e.key === 'R') { handleReset(); return; }
            if (status !== 'ready') return;
            const dims = volumeRef.current?.dims;
            if (!dims) return;
            const maxIdx = focused === 'ax' ? dims.z - 1 : focused === 'co' ? dims.y - 1 : dims.z - 1;
            const step = e.shiftKey ? 10 : 1;
            let delta = 0;
            if (e.key === 'ArrowDown' || e.key === 'ArrowRight') delta = step;
            else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') delta = -step;
            if (delta) {
                e.preventDefault();
                setSlices((s) => ({ ...s, [focused]: CLAMP(s[focused] + delta, 0, maxIdx) }));
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, handleReset, status, focused]);

    // =====================================================================
    // SLIDER DEL PANEL ENFOCADO
    // =====================================================================
    const sliceValue = focused === 'ax' ? slices.ax : focused === 'co' ? slices.co : slices.sa;
    const sliceMax = useMemo(() => {
        const d = meta?.dims;
        if (!d || status !== 'ready') return 0;
        return focused === 'ax' ? d.z - 1 : focused === 'co' ? d.y - 1 : d.z - 1;
    }, [meta, focused, status]);
    const setFocusedSlice = useCallback((v) => {
        setSlices((s) => ({ ...s, [focused]: CLAMP(v, 0, Math.max(0, sliceMax)) }));
    }, [focused, sliceMax]);

    const isFallback = status === 'fallback-ready' || status === 'fallback-loading';
    const isMulti = !!dicomFilesKey;
    const selectedSeriesInfo = studyInfo?.series?.find((s) => s.key === studyInfo.selectedKey) || null;
    const headerTitle = isMulti ? (caseLabel || fileName || 'Estudio DICOM') : (fileName || caseLabel || 'Estudio DICOM');
    const selectSeries = useCallback((key) => {
        setStudyInfo((prev) => (prev && prev.selectedKey !== key ? { ...prev, selectedKey: key } : prev));
    }, []);
    const hasMeasurements = (measurements.ax.length + measurements.co.length + measurements.sa.length) > 0 || !!pendingMeasureRef.current;

    // =====================================================================
    // RENDER
    // =====================================================================
    const toolBtn = (id, icon, label, title) => (
        <button
            onClick={() => { setTool(id); pendingMeasureRef.current = null; }}
            title={title}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${tool === id ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
        >
            {icon} <span className="hidden lg:inline">{label}</span>
        </button>
    );

    return createPortal(
        <div
            className="fixed inset-0 z-[300] bg-black/90 flex items-center justify-center p-1 md:p-4 animate-in fade-in duration-150"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
        >
            <div className="w-full max-w-[1500px] h-full max-h-[96vh] bg-[#161311] border border-[#3a332e] rounded-xl shadow-2xl flex flex-col overflow-hidden relative">
                {/* Toolbar oscura estilo OHIF */}
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-[#241F1B] border-b border-[#3a332e] shrink-0 overflow-x-auto">
                    <div className="flex items-center gap-1 min-w-0">
                        <div className="w-7 h-7 rounded-[3px] bg-[#D3A9A0] text-[#241F1B] flex items-center justify-center shrink-0">
                            <Layers size={14} />
                        </div>
                        <span className="text-[11px] font-black uppercase tracking-widest text-white mr-2 hidden xl:inline truncate max-w-[240px]">{headerTitle}</span>
                        <div className="w-px h-5 bg-[#3a332e] mx-0.5 shrink-0" />
                        {toolBtn('wl', <Contrast size={13} />, 'W/L', 'Arrastre horizontal: ancho (W), vertical: centro (L)')}
                        {toolBtn('pan', <Move size={13} />, 'Pan', 'Arrastra para desplazar')}
                        {toolBtn('measure', <Ruler size={13} />, 'Medir', 'Click en 2 puntos para medir en mm')}
                        {toolBtn('roi', <Circle size={13} />, 'HU', 'Arrastra un círculo: densidad HU promedio, σ, mín/máx')}
                        {toolBtn('angle', <Triangle size={13} />, 'Ángulo', 'Click en 3 puntos: ángulo en el segundo punto')}
                        {toolBtn('pano', <Spline size={13} />, 'Pano', 'Curva panorámica editable + cross-sections perpendiculares (paso 5 mm)')}
                        {tool === 'pano' && status === 'ready' && (
                            <button onClick={resuggestPano} title="Volver a sugerir la curva desde el umbral de hueso" className="px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 shrink-0">
                                Re-sugerir
                            </button>
                        )}
                        <div className="w-px h-5 bg-[#3a332e] mx-0.5 shrink-0" />
                        <button
                            onClick={() => setView3d((v) => !v)}
                            disabled={status !== 'ready' || !built3d?.ok}
                            title="Render 3D volumétrico (DVR/MIP). Requiere WebGL2."
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 disabled:opacity-40 ${view3d ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            <Box size={13} /> <span className="hidden lg:inline">3D</span>
                        </button>
                        {tool === 'roi' && status === 'ready' && (
                            <span className="text-[9px] font-bold uppercase tracking-widest text-[#E8C468]/90 shrink-0" title="Los HU de CBCT no son densidad absoluta (difieren de MDCT entre equipos)">HU orientativo, no diagnóstico</span>
                        )}
                        <div className="w-px h-5 bg-[#3a332e] mx-0.5 shrink-0" />
                        {PRESETS.map((p) => (
                            <button
                                key={p.id}
                                onClick={() => applyPreset(p.id)}
                                title={p.auto ? 'Ventana automática' : `WC ${p.wc} / WW ${p.ww}`}
                                className={`px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${presetId === p.id ? 'bg-[#46523C] text-white' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                            >
                                {p.label}
                            </button>
                        ))}
                        <button
                            onClick={() => setInvert((v) => !v)}
                            title="Invertir escala de grises (I)"
                            className={`px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${invert ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                        >
                            Inv
                        </button>
                        {hasMeasurements && status === 'ready' && (
                            <button onClick={clearMeasurements} title="Borrar mediciones" className="px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#7FC8A9]/80 hover:text-[#7FC8A9] hover:bg-white/10 transition-colors shrink-0">
                                Borrar med.
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <button onClick={handleCapture} disabled={status === 'loading' || status === 'fallback-loading' || status === 'error' || capturing} title="Captura PNG a la ficha" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 shrink-0">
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

                {/* Selector de serie/archivo cuando el estudio trae varias series */}
                {studyInfo?.series?.length > 1 && (
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-[#1B1714] border-b border-[#3a332e] shrink-0 overflow-x-auto">
                        <Layers size={12} className="text-[#D3A9A0] shrink-0" />
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 shrink-0">Serie / archivo</span>
                        <select
                            value={studyInfo.selectedKey || ''}
                            onChange={(e) => selectSeries(e.target.value)}
                            title="Elegir serie o archivo DICOM del estudio"
                            aria-label="Elegir serie o archivo DICOM"
                            className="bg-[#241F1B] border border-[#3a332e] rounded-[3px] text-[11px] font-bold text-white px-2 py-1 focus:outline-none focus:border-[#D3A9A0] max-w-[440px]"
                        >
                            {studyInfo.studies.length > 1
                                ? studyInfo.studies.map((st) => (
                                    <optgroup key={st.key} label={st.label}>
                                        {st.series.map((s) => <option key={s.key} value={s.key}>{seriesOptionLabel(s)}</option>)}
                                    </optgroup>
                                ))
                                : studyInfo.series.map((s) => <option key={s.key} value={s.key}>{seriesOptionLabel(s)}</option>)}
                        </select>
                        {selectedSeriesInfo && (
                            <span className="text-[10px] font-bold text-[#D9D2C7]/50 shrink-0">
                                {selectedSeriesInfo.readableCount ?? selectedSeriesInfo.validCount} {(selectedSeriesInfo.readableCount ?? selectedSeriesInfo.validCount) === 1 ? 'corte' : 'cortes'}
                                {selectedSeriesInfo.invalidCount > 0 ? ` · ${selectedSeriesInfo.invalidCount} con problemas` : ''}
                                {selectedSeriesInfo.dims ? ` · ${selectedSeriesInfo.dims.x}×${selectedSeriesInfo.dims.y}` : ''}
                            </span>
                        )}
                    </div>
                )}

                {/* Avisos de la serie: cortes faltantes, corruptos o duplicados */}
                {warnings.length > 0 && (status === 'ready' || status === 'fallback-ready') && (
                    <div className="flex items-start gap-2 px-3 py-2 bg-[#E8C468]/10 border-b border-[#E8C468]/30 text-[#E8C468] shrink-0 max-h-24 overflow-y-auto">
                        <AlertCircle size={14} className="mt-0.5 shrink-0" />
                        <div className="space-y-0.5 min-w-0">
                            {warnings.map((w, i) => (
                                <p key={`${w.code || 'w'}-${i}`} className="text-[10px] font-bold leading-relaxed">{w.message}</p>
                            ))}
                        </div>
                    </div>
                )}

                <div className="flex-1 flex min-h-0">
                    {/* Área de paneles */}
                    <div className="flex-1 min-w-0 flex flex-col p-1.5 gap-1.5">
                        <div ref={stageRef} className="flex-1 min-h-0 relative">
                            {(status === 'loading' || status === 'fallback-loading') && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#D9D2C7]">
                                    <Loader2 size={32} className="animate-spin text-[#D3A9A0]" />
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#D9D2C7]/70">
                                        {progress?.phase === 'build' ? 'Reconstruyendo volumen…' : isMulti ? 'Cargando cortes DICOM…' : 'Cargando estudio DICOM...'}
                                    </p>
                                    {progress && progress.total > 0 && status === 'loading' && (
                                        <p className="text-[10px] font-bold text-[#D9D2C7]/50 tabular-nums">
                                            {progress.phase === 'build' ? 'Reconstruyendo serie' : (progress.label || 'Cargando')} {progress.done}/{progress.total}
                                        </p>
                                    )}
                                    {isMulti && progress?.phase === 'download' && (
                                        <div className="w-48 h-1 rounded-full bg-white/10 overflow-hidden">
                                            <div className="h-full bg-[#D3A9A0] transition-all" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
                                        </div>
                                    )}
                                </div>
                            )}
                            {status === 'error' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-8">
                                    <AlertCircle size={32} className="text-red-400" />
                                    <p className="text-sm font-black text-white uppercase tracking-widest">{isMulti ? 'No se pudo abrir la serie' : 'Error al abrir el archivo'}</p>
                                    <p className="text-[12px] text-white/60 max-w-sm font-medium">{errorMsg}</p>
                                    {errorDetails.length > 0 && (
                                        <ul className="text-left text-[11px] font-medium text-white/60 max-w-lg w-full max-h-40 overflow-y-auto space-y-1 border border-white/10 rounded-[3px] p-2 bg-black/30">
                                            {errorDetails.slice(0, 12).map((e, i) => (
                                                <li key={`${e.name || 'err'}-${i}`}>
                                                    <span className="text-white/80 font-bold">{e.name || 'archivo'}:</span>{' '}
                                                    {e.message || 'no se pudo leer'}{e.error ? ` — ${e.error}` : ''}
                                                </li>
                                            ))}
                                            {errorDetails.length > 12 && <li className="text-white/40">… y {errorDetails.length - 12} archivo(s) más</li>}
                                        </ul>
                                    )}
                                    {isMulti && (
                                        <p className="text-[10px] text-white/40 max-w-md font-medium leading-relaxed">
                                            Revisa la carpeta subida: pueden faltar cortes o estar dañados. Vuelve a subir la serie completa para reconstruirla.
                                        </p>
                                    )}
                                </div>
                            )}
                            {isFallback && (
                                <div
                                    ref={fallbackElRef}
                                    className={`absolute inset-0 ${status === 'fallback-ready' ? 'cursor-grab active:cursor-grabbing' : ''}`}
                                    style={{ touchAction: 'none' }}
                                />
                            )}
                            {status === 'ready' && view3d && built3d?.ok && (
                                <React.Suspense
                                    fallback={(
                                        <div className="absolute inset-0 flex items-center justify-center">
                                            <Loader2 size={28} className="animate-spin text-[#D3A9A0]" />
                                        </div>
                                    )}
                                >
                                    <DicomVolumeRender built={built3d} onClose3d={() => setView3d(false)} />
                                </React.Suspense>
                            )}
                            {status === 'ready' && !(view3d && built3d?.ok) && (
                                <div className="absolute inset-0 grid grid-rows-1 md:grid-cols-3 gap-1.5">
                                    {PLANES.map(({ key, label }) => {
                                        const d = meta?.dims;
                                        const cur = key === 'ax' ? slices.ax : key === 'co' ? slices.co : slices.sa;
                                        const max = !d ? 1 : key === 'ax' ? d.z - 1 : key === 'co' ? d.y - 1 : d.z - 1;
                                        return (
                                            <div
                                                key={key}
                                                className={`relative bg-black rounded-[3px] overflow-hidden min-h-[140px] ${focused === key ? 'ring-1 ring-[#D3A9A0]/70' : ''}`}
                                                onMouseDown={() => setFocused(key)}
                                            >
                                                <canvas
                                                    ref={(el) => setPanelCanvas(key, el)}
                                                    className={`absolute inset-0 w-full h-full ${tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
                                                    style={{ touchAction: 'none' }}
                                                    onWheel={(e) => onPanelWheel(key, e)}
                                                    onPointerDown={(e) => onPanelPointerDown(key, e)}
                                                    onPointerMove={(e) => onPanelPointerMove(key, e)}
                                                    onPointerUp={(e) => onPanelPointerUp(key, e)}
                                                    onPointerCancel={() => { const p = panelsRef.current?.[key]; if (p) p.drag = null; }}
                                                />
                                                <div className="absolute top-1.5 left-2 pointer-events-none select-none">
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-[#D3A9A0]/90">{label}</span>
                                                    <span className="text-[10px] font-bold text-white/50 ml-2">{cur + 1}/{max + 1}</span>
                                                </div>
                                                <div className="absolute bottom-1.5 left-2 pointer-events-none select-none text-[9px] font-bold text-white/40 uppercase tracking-widest">
                                                    WW {window_.ww} · WC {window_.wc}{invert ? ' · INV' : ''}
                                                </div>
                                                {measurements[key]?.length > 0 && (
                                                    <button
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        onClick={() => setMeasurements((ms) => ({ ...ms, [key]: [] }))}
                                                        className="absolute top-1.5 right-2 px-2 py-0.5 rounded-[3px] bg-black/60 text-[9px] font-black uppercase tracking-widest text-white/60 hover:text-white"
                                                    >
                                                        Borrar
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* V4: cross-sections perpendiculares a la curva */}
                        {tool === 'pano' && status === 'ready' && panoInfo && (
                            <PanoCrossPanel
                                section={panoSection}
                                index={Math.min(panoIndex, Math.max(0, panoInfo.count - 1))}
                                maxIndex={Math.max(0, panoInfo.count - 1)}
                                posMm={panoInfo.cum?.[Math.min(panoIndex, Math.max(0, panoInfo.count - 1))] ?? 0}
                                wc={window_.wc}
                                ww={window_.ww}
                                invert={invert}
                                onIndex={setPanoIndex}
                            />
                        )}

                        {/* Slider de corte del panel enfocado (oculto en vista 3D) */}
                        {(status === 'ready' || status === 'fallback-ready') && !(view3d && built3d?.ok) && (
                            <div className="flex items-center gap-2 px-1 shrink-0">
                                <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/60 shrink-0 w-16">
                                    {focused === 'ax' ? 'Axial' : focused === 'co' ? 'Coronal' : 'Sagital'}
                                </span>
                                <input
                                    type="range"
                                    min={0}
                                    max={Math.max(0, sliceMax)}
                                    value={Math.min(sliceValue, sliceMax)}
                                    onChange={(e) => setFocusedSlice(parseInt(e.target.value, 10))}
                                    className="flex-1 accent-[#D3A9A0] h-1"
                                    disabled={sliceMax === 0}
                                />
                                <input
                                    type="number"
                                    min={0}
                                    max={Math.max(0, sliceMax)}
                                    value={sliceValue}
                                    onChange={(e) => setFocusedSlice(parseInt(e.target.value || '0', 10))}
                                    className="w-16 bg-[#241F1B] border border-[#3a332e] rounded-[3px] text-[11px] font-bold text-white text-center px-1 py-0.5 focus:outline-none focus:border-[#D3A9A0]"
                                    disabled={sliceMax === 0}
                                />
                            </div>
                        )}
                    </div>

                    {/* Sidebar info del estudio */}
                    <div className="w-56 shrink-0 border-l border-[#3a332e] bg-[#1B1714] p-3 overflow-y-auto hidden md:block">
                        <div className="flex items-center gap-2 mb-3">
                            <Info size={13} className="text-[#D3A9A0]" />
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/80">Estudio</span>
                        </div>
                        {meta ? (
                            <div className="space-y-1.5 text-[10px] font-bold text-[#D9D2C7]/80">
                                {meta.info?.patientName && <p><span className="text-white/40">Paciente:</span> {meta.info.patientName}</p>}
                                {meta.info?.studyDate && <p><span className="text-white/40">Fecha:</span> {meta.info.studyDate}</p>}
                                {meta.info?.modality && <p><span className="text-white/40">Modalidad:</span> {meta.info.modality}</p>}
                                {meta.studyLabel && <p><span className="text-white/40">Estudio:</span> {meta.studyLabel}</p>}
                                {(meta.info?.seriesDescription || meta.seriesLabel) && <p><span className="text-white/40">Serie:</span> {meta.info?.seriesDescription || meta.seriesLabel}</p>}
                                {meta.info?.manufacturer && <p><span className="text-white/40">Equipo:</span> {meta.info.manufacturer}</p>}
                                {meta.info?.kvp != null && <p><span className="text-white/40">kVp/mAs:</span> {meta.info.kvp}{meta.info.mas != null ? `/${meta.info.mas}` : ''}</p>}
                                <div className="h-px bg-[#3a332e] my-2" />
                                {status === 'ready' && meta.dims && (
                                    <>
                                        <p><span className="text-white/40">Volumen:</span> {meta.dims.x}×{meta.dims.y}×{meta.dims.z}</p>
                                        {meta.spacing && <p><span className="text-white/40">Voxel mm:</span> {meta.spacing.x.toFixed(2)}×{meta.spacing.y.toFixed(2)}×{meta.spacing.z.toFixed(2)}</p>}
                                        <p><span className="text-white/40">Rango HU:</span> {Math.round(meta.huMin ?? 0)} … {Math.round(meta.huMax ?? 0)}</p>
                                        <p><span className="text-white/40">FOV mm:</span> {meta.spacing ? `${Math.round(meta.dims.x * meta.spacing.x)}×${Math.round(meta.dims.y * meta.spacing.y)}` : '-'}</p>
                                    </>
                                )}
                                {meta.fileCount > 0 && (
                                    <p><span className="text-white/40">Archivos:</span> {meta.sliceCount} de {meta.fileCount}{meta.filledSlices ? ` · ${meta.filledSlices} relleno(s) con aire` : ''}</p>
                                )}
                            </div>
                        ) : (
                            <p className="text-[10px] font-bold text-[#D9D2C7]/40">Cargando metadatos...</p>
                        )}
                        <div className="h-px bg-[#3a332e] my-3" />
                        <div className="space-y-1 text-[9px] font-bold text-[#D9D2C7]/40 uppercase tracking-wider leading-relaxed">
                            <p>Rueda: corte · Shift+rueda: zoom</p>
                            <p>Arrastre: {tool === 'pan' ? 'pan' : tool === 'measure' ? 'click 2 puntos' : tool === 'angle' ? 'click 3 puntos' : tool === 'roi' ? 'arrastra círculo HU' : 'W/L'}</p>
                            <p>Click: mueve crosshair</p>
                            <p>I: invertir · R: reset · Esc: cerrar</p>
                            <p>Flechas: corte (Shift ×10)</p>
                        </div>
                    </div>
                </div>

                {(notice || toast) && (
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-black/80 border border-[#3a332e] text-[10px] font-black uppercase tracking-widest text-[#D3A9A0] pointer-events-none whitespace-nowrap">
                        {toast || notice}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
