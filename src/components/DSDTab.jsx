// src/components/DSDTab.jsx
// Flujo guiado de fotos DSD 2D:
//  1) slots estándar (frontal sonrisa/reposo, close-up, 12 en punto, etc.);
//  2) revisión local antes de subir (formato, tamaño, firma, resolución,
//     encuadre, exposición y nitidez) con errores/advertencias claros;
//  3) subida explícita y confirmada (nada se guarda en la ficha sin confirmar);
//  4) estados de carga/error reales y proyecto DSD persistente compatible.
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    Palette, Upload, Loader, X, Plus, Tag, Check, AlertCircle,
    Camera, RefreshCw, CheckCircle2, AlertTriangle, Info, ImageIcon, Save
} from 'lucide-react';
import { PrivateImage } from './SystemModals';
import DSDStudio from './DSDStudio';
import { normalizeDsdProject, buildDsdProject, pushProjectVersion } from '../utils/dsdProject';
import {
    DSD_SLOTS, DSD_UPLOAD_FOLDER, DSD_DESIGN_FOLDER, DSD_CATEGORY, DSD_ACCEPT_ATTR,
    getDsdSlotOrDefault, resolveImageSlot, suggestSlotFromFile,
    validateDsdFile, interpretUploadResult, prepareDsdEntry, mergeEntryIntoProject,
    assignSlotToProjectImage, slotCoverage, findUploadedImageEntry,
    describeSessionMismatch, findDuplicateByAHash, sameImageEntry, formatBytes,
    saveDsdDesignToGallery,
} from '../utils/dsdImages';

const STORAGE_BUCKET = 'patient-images';
const DEFAULT_LABELS = DSD_SLOTS.map((slot) => slot.label);
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];

const omitKey = (obj, key) => {
    const next = { ...obj };
    delete next[key];
    return next;
};

const sameId = (a, b) => a !== undefined && a !== null && b !== undefined && b !== null && String(a) === String(b);

const isImageEntry = (img) => {
    if (!img) return false;
    const mime = String(img.mimeType || '').toLowerCase();
    if (mime) return mime.startsWith('image/');
    const raw = String(img.path || img.url || img.name || '').split('?')[0];
    const ext = raw.split('.').pop().toLowerCase();
    return IMAGE_EXTENSIONS.includes(ext);
};

const SLOT_SECTIONS = [
    {
        id: 'required',
        title: 'Fotos clave (obligatorias)',
        hint: 'Set mínimo para iniciar el diseño 2D: frontal con sonrisa, frontal en reposo y close-up de sonrisa.',
        slots: DSD_SLOTS.filter((slot) => slot.requirement === 'required'),
    },
    {
        id: 'recommended',
        title: 'Recomendada fuerte',
        hint: 'El 12 en punto aporta el borde incisal y la forma de arcada; es una vista desde arriba, no una frontal “a las 12”.',
        slots: DSD_SLOTS.filter((slot) => slot.requirement === 'recommended'),
    },
    {
        id: 'optional',
        title: 'Opcionales y documentación',
        hint: 'Perfiles, oblicua, retraída, oclusales, sonrisa espontánea y otras fotos. Las intraorales y retraídas son de uso clínico/laboratorio, no de presentación al paciente.',
        slots: DSD_SLOTS.filter((slot) => slot.requirement === 'optional'),
    },
];

const CheckIcon = ({ status }) => {
    if (status === 'ok') return <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />;
    if (status === 'warn') return <AlertTriangle size={14} className="text-amber-600 shrink-0" />;
    if (status === 'error') return <AlertCircle size={14} className="text-red-600 shrink-0" />;
    return <Info size={14} className="text-[#8A8178] shrink-0" />;
};

export default function DSDTab({
    p,
    selectedPatientId,
    savePatientData,
    notify,
    supabase,
    handleImageUpload,
    setActiveFolder
}) {
    // --- Estado del proyecto ---
    const [projectImages, setProjectImages] = useState([]);
    const [currentImageId, setCurrentImageId] = useState(null);
    const [dsdModalOpen, setDsdModalOpen] = useState(false);
    const [labels, setLabels] = useState(DEFAULT_LABELS);
    const [newLabel, setNewLabel] = useState('');
    const [showLabelEditor, setShowLabelEditor] = useState(false);
    const [hydratedPatient, setHydratedPatient] = useState(null);

    // --- Estado del flujo guiado de fotos ---
    const [pendingUpload, setPendingUpload] = useState(null); // {slotId, file, previewUrl, validation, uploadError, uploadedEntry}
    const [validatingSlot, setValidatingSlot] = useState(null);
    const [uploadingSlot, setUploadingSlot] = useState(null);
    const [slotErrors, setSlotErrors] = useState({}); // slotId -> {message, hint}
    const [librarySlots, setLibrarySlots] = useState({}); // imgId -> slotId elegido

    // --- Estado de guardado del diseño final ---
    const [saveConfirm, setSaveConfirm] = useState(null); // dataUrl a confirmar
    const [savingDesign, setSavingDesign] = useState(false);
    const [saveError, setSaveError] = useState('');

    const pRef = useRef(p);
    useEffect(() => { pRef.current = p; }, [p]);

    // Revoca el preview temporal cuando se cierra la revisión.
    const pendingPreviewUrl = pendingUpload?.previewUrl || null;
    useEffect(() => () => {
        if (pendingPreviewUrl && pendingPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(pendingPreviewUrl);
    }, [pendingPreviewUrl]);

    // Recupera el proyecto DSD guardado en la ficha al abrir/otro paciente.
    useEffect(() => {
        if (!selectedPatientId || hydratedPatient === selectedPatientId) return;
        const saved = normalizeDsdProject(p?.dsdProject, DEFAULT_LABELS);
        setProjectImages(saved.projectImages);
        setCurrentImageId(saved.currentImageId);
        setLabels(saved.labels);
        setDsdModalOpen(false);
        setPendingUpload(null);
        setSlotErrors({});
        setLibrarySlots({});
        setSaveConfirm(null);
        setSaveError('');
        setHydratedPatient(selectedPatientId);
    }, [p, selectedPatientId, hydratedPatient]);

    const coverage = useMemo(() => slotCoverage(projectImages), [projectImages]);
    const currentImage = projectImages.find((img) => sameId(img.id, currentImageId)) || null;

    // Fotos de la ficha que aún no están en el proyecto (galería/biblioteca).
    const libraryImages = useMemo(() => {
        const images = Array.isArray(p?.images) ? p.images : [];
        const projectIds = new Set(projectImages.map((img) => (img?.id !== undefined && img?.id !== null ? String(img.id) : '')));
        const projectPaths = new Set(projectImages.map((img) => img?.path).filter(Boolean));
        return images
            .filter((img) => {
                if (!img || img.is_dsd) return false;
                if (projectIds.has(String(img.id)) || (img.path && projectPaths.has(img.path))) return false;
                return isImageEntry(img);
            })
            .sort((a, b) => {
                const aDsd = a.category === DSD_CATEGORY ? 0 : 1;
                const bDsd = b.category === DSD_CATEGORY ? 0 : 1;
                if (aDsd !== bDsd) return aDsd - bDsd;
                return String(b.date || '').localeCompare(String(a.date || ''));
            });
    }, [p?.images, projectImages]);

    // --- Persistencia del proyecto (compatible con dsdProject existente) ---
    const persistProject = async ({ nextImages, nextCurrentId, nextLabels }) => {
        if (!selectedPatientId || !savePatientData) {
            return { ok: false, error: 'No hay un paciente activo para guardar el proyecto DSD.' };
        }
        const base = pRef.current || p || {};
        // El proyecto se reconstruye preservando TODAS las claves existentes
        // (schemaVersion, versions, landmarks, calibrations, claves legadas);
        // buildDsdProject propaga extras sin pérdida.
        const project = buildDsdProject({
            projectImages: nextImages,
            currentImageId: nextCurrentId,
            labels: nextLabels,
            ...(base.dsdProject || {}),
        });
        const nextPatient = { ...base, dsdProject: project };
        try {
            await savePatientData(selectedPatientId, nextPatient);
            pRef.current = nextPatient;
            return { ok: true };
        } catch (error) {
            console.error('No se pudo guardar el proyecto DSD:', error);
            return { ok: false, error: error?.message || 'Error desconocido' };
        }
    };

    // Actualiza estado local de forma optimista y revierte si no se pudo guardar.
    const applyProjectUpdate = async ({
        nextImages,
        nextCurrentId,
        nextLabels,
        prevImages,
        prevCurrentId,
        prevLabels,
        successMessage,
    }) => {
        setProjectImages(nextImages);
        setCurrentImageId(nextCurrentId);
        if (nextLabels) setLabels(nextLabels);
        const res = await persistProject({ nextImages, nextCurrentId, nextLabels: nextLabels || labels });
        if (!res.ok) {
            setProjectImages(prevImages);
            setCurrentImageId(prevCurrentId);
            if (prevLabels) setLabels(prevLabels);
            notify('No se pudo guardar el proyecto DSD: ' + res.error, 'error');
            return false;
        }
        if (successMessage) notify(successMessage);
        return true;
    };

    // --- Bibliotecas de fotos del paciente ---
    const handleAddToProject = async (img, slotIdOverride) => {
        if (!img || !(img.url || img.path)) {
            notify('La imagen no tiene URL o ruta válida', 'error');
            return;
        }
        const slotId = slotIdOverride || librarySlots[img.id] || suggestSlotFromFile(img) || resolveImageSlot(img);
        const slot = getDsdSlotOrDefault(slotId);
        const prevImages = projectImages;
        const prevCurrentId = currentImageId;
        if (prevImages.some((pi) => sameImageEntry(pi, img) && resolveImageSlot(pi) === slot.id)) {
            notify('Esta imagen ya está en el proyecto en ese slot.', 'info');
            return;
        }
        const displaced = slot.id !== 'otra'
            ? prevImages.find((pi) => !sameImageEntry(pi, img) && resolveImageSlot(pi) === slot.id)
            : null;
        const nextImages = mergeEntryIntoProject(prevImages, img, slot.id);
        const nextCurrentId = prevCurrentId && nextImages.some((i) => sameId(i.id, prevCurrentId))
            ? prevCurrentId
            : (img.id ?? nextImages[nextImages.length - 1]?.id ?? null);
        const ok = await applyProjectUpdate({
            nextImages,
            nextCurrentId,
            prevImages,
            prevCurrentId,
            successMessage: displaced
                ? `Foto agregada como «${slot.label}». La referencia anterior de ese slot salió del proyecto (sigue en la galería clínica).`
                : `Foto agregada al proyecto como «${slot.label}».`,
        });
        if (ok) setLibrarySlots((prev) => omitKey(prev, img.id));
    };

    const handleRemoveFromProject = async (imgId) => {
        const prevImages = projectImages;
        const prevCurrentId = currentImageId;
        const nextImages = prevImages.filter((img) => !sameId(img.id, imgId));
        const nextCurrentId = sameId(prevCurrentId, imgId) ? (nextImages[0]?.id ?? null) : prevCurrentId;
        await applyProjectUpdate({
            nextImages,
            nextCurrentId,
            prevImages,
            prevCurrentId,
            successMessage: 'Imagen quitada del proyecto DSD. Sigue disponible en la galería clínica.',
        });
    };

    const handleSelectImage = async (imgId) => {
        const img = projectImages.find((i) => sameId(i.id, imgId));
        if (!img) return;
        if (!sameId(currentImageId, imgId)) {
            const prevCurrentId = currentImageId;
            setCurrentImageId(imgId);
            const res = await persistProject({ nextImages: projectImages, nextCurrentId: imgId, nextLabels: labels });
            if (!res.ok) {
                setCurrentImageId(prevCurrentId);
                notify('No se pudo guardar la imagen activa: ' + res.error, 'error');
                return;
            }
        }
        setDsdModalOpen(true);
    };

    const handleAssignSlot = async (imgId, slotId) => {
        const slot = getDsdSlotOrDefault(slotId);
        const target = projectImages.find((img) => sameId(img.id, imgId));
        if (!target) return;
        if (resolveImageSlot(target) === slot.id) return;
        const prevImages = projectImages;
        const displaced = slot.id !== 'otra'
            ? prevImages.filter((img) => !sameId(img.id, imgId) && resolveImageSlot(img) === slot.id)
            : [];
        const nextImages = assignSlotToProjectImage(prevImages, imgId, slot.id);
        await applyProjectUpdate({
            nextImages,
            nextCurrentId: currentImageId,
            prevImages,
            prevCurrentId: currentImageId,
            successMessage: displaced.length
                ? `Slot actualizado a «${slot.label}». La foto anterior de ese slot pasó a «Otra foto» (sigue en el proyecto).`
                : `Slot actualizado: «${slot.label}».`,
        });
    };

    // --- Etiquetas libres (compatibilidad) ---
    const handleAddLabel = async () => {
        const value = newLabel.trim();
        if (!value || labels.includes(value)) return;
        const prevLabels = labels;
        const nextLabels = [...labels, value];
        setLabels(nextLabels);
        setNewLabel('');
        const res = await persistProject({ nextImages: projectImages, nextCurrentId: currentImageId, nextLabels });
        if (!res.ok) {
            setLabels(prevLabels);
            notify('No se pudo guardar la etiqueta: ' + res.error, 'error');
        }
    };

    const handleRemoveLabel = async (label) => {
        const prevLabels = labels;
        const prevImages = projectImages;
        const nextLabels = labels.filter((l) => l !== label);
        const fallback = nextLabels[0] || 'Otra foto';
        const nextImages = projectImages.map((img) => {
            if (img.label !== label) return img;
            const slot = getDsdSlotOrDefault(resolveImageSlot(img));
            // Los slots estándar derivan su etiqueta del catálogo; solo se
            // reasigna la etiqueta libre de las fotos en 'otra'.
            return slot.id === 'otra' ? { ...img, label: fallback } : img;
        });
        setLabels(nextLabels);
        const ok = await applyProjectUpdate({
            nextImages,
            nextCurrentId: currentImageId,
            nextLabels,
            prevImages,
            prevCurrentId: currentImageId,
            prevLabels,
        });
        if (!ok) setNewLabel('');
    };

    // --- Flujo guiado: seleccionar archivo -> validar -> revisar -> confirmar ---
    const handleFileSelected = async (file, slotId) => {
        if (!file || uploadingSlot || validatingSlot) return;
        const slot = getDsdSlotOrDefault(slotId);
        setSlotErrors((prev) => omitKey(prev, slot.id));
        setValidatingSlot(slot.id);
        try {
            const validation = await validateDsdFile(file, slot.id);
            // Avisos que dependen del proyecto: posible duplicado / otra sesión.
            if (validation.ahash) {
                const duplicate = findDuplicateByAHash(projectImages, validation.ahash);
                if (duplicate) {
                    validation.warnings.push({
                        code: 'duplicate_photo',
                        message: `Esta foto se parece mucho a «${duplicate.image.label || 'otra foto'}» que ya está en el proyecto; ¿es la misma imagen?`,
                    });
                    validation.checks.push({ id: 'duplicado', label: 'Duplicado', status: 'warn', detail: 'Muy parecida a una foto ya incluida en el proyecto' });
                }
            }
            const sessionWarning = describeSessionMismatch(projectImages, file.lastModified);
            if (sessionWarning) {
                validation.warnings.push(sessionWarning);
                validation.checks.push({ id: 'sesion', label: 'Misma sesión', status: 'warn', detail: 'La fecha difiere en más de 24 h de las fotos del proyecto' });
            }
            const previewUrl = URL.createObjectURL(file);
            setPendingUpload({ slotId: slot.id, file, previewUrl, validation, uploadError: null, uploadedEntry: null });
            if (!validation.ok) {
                notify(`La foto no cumple los requisitos: ${validation.errors[0]?.message || 'revisa el detalle'}`, 'error');
            }
        } catch (error) {
            console.error('No se pudo revisar la foto DSD:', error);
            setSlotErrors((prev) => ({
                ...prev,
                [slot.id]: { message: 'No se pudo revisar la foto antes de subir.', hint: 'Vuelve a seleccionarla; si persiste, expórtala como JPG/PNG e inténtalo de nuevo.' },
            }));
            notify('No se pudo revisar la foto antes de subir.', 'error');
        } finally {
            setValidatingSlot(null);
        }
    };

    const confirmPendingUpload = async () => {
        if (!pendingUpload || uploadingSlot || !pendingUpload.validation.ok) return;
        const slot = getDsdSlotOrDefault(pendingUpload.slotId);
        const { file } = pendingUpload;
        setUploadingSlot(slot.id);
        setPendingUpload((prev) => (prev ? { ...prev, uploadError: null } : prev));
        try {
            let entry = pendingUpload.uploadedEntry || null;
            if (!entry) {
                if (typeof handleImageUpload !== 'function') {
                    throw new Error('La carga de imágenes no está disponible en este momento.');
                }
                // Contrato con uploadPatientImage: devuelve {ok, entry, error, code}.
                const result = await handleImageUpload(file, { folder: DSD_UPLOAD_FOLDER, category: DSD_CATEGORY });
                const outcome = interpretUploadResult(result);
                if (!outcome.ok) {
                    setPendingUpload((prev) => (prev ? { ...prev, uploadError: outcome } : prev));
                    setSlotErrors((prev) => ({ ...prev, [slot.id]: { message: outcome.message, hint: outcome.hint || '' } }));
                    notify(outcome.message, 'error');
                    return;
                }
                entry = outcome.entry || findUploadedImageEntry((pRef.current || p)?.images, file);
                if (!entry) {
                    const failure = {
                        message: 'La subida terminó pero no se recibió la foto.',
                        hint: 'Revisa la galería del paciente antes de reintentar; si no aparece, vuelve a subirla.',
                    };
                    setPendingUpload((prev) => (prev ? { ...prev, uploadError: failure } : prev));
                    notify(failure.message, 'error');
                    return;
                }
                setPendingUpload((prev) => (prev ? { ...prev, uploadedEntry: entry } : prev));
            }

            // La foto ya está en Storage (uploadPatientImage). Aquí se añade su
            // metadata DSD, se agrega al proyecto y se guarda UNA sola vez la
            // ficha con la entrada + dsdProject, preservando el resto de datos.
            const base = pRef.current || p || {};
            const prepared = {
                ...prepareDsdEntry(entry, slot.id),
                ahash: pendingUpload.validation.ahash || entry.ahash || undefined,
                lastModified: Number(file.lastModified) || undefined,
            };
            const replaceEntry = (list) => {
                const source = Array.isArray(list) ? list : [];
                let found = false;
                const next = source.map((item) => {
                    if (sameImageEntry(item, prepared)) {
                        found = true;
                        return { ...item, ...prepared };
                    }
                    return item;
                });
                return found ? next : [...next, prepared];
            };
            const updatedImages = replaceEntry(base.images);
            const updatedFiles = replaceEntry(base.files);
            const nextImages = mergeEntryIntoProject(projectImages, prepared, slot.id);
            const nextCurrentId = currentImageId && nextImages.some((i) => sameId(i.id, currentImageId))
                ? currentImageId
                : prepared.id;
            const project = buildDsdProject({ projectImages: nextImages, currentImageId: nextCurrentId, labels, ...(base.dsdProject || {}) });
            const nextPatient = {
                ...base,
                images: updatedImages,
                files: updatedFiles,
                dsdProject: project,
            };
            await savePatientData(selectedPatientId, nextPatient);
            pRef.current = nextPatient;
            setProjectImages(nextImages);
            setCurrentImageId(nextCurrentId);
            setSlotErrors((prev) => omitKey(prev, slot.id));
            setPendingUpload(null);
            // La Galería clínica abre en la carpeta donde quedó la foto; el
            // proyecto DSD no depende de la carpeta activa.
            setActiveFolder?.(DSD_UPLOAD_FOLDER);
            notify(`Foto «${slot.label}» subida y agregada al proyecto DSD.`);
        } catch (error) {
            console.error('Error al subir la foto DSD:', error);
            const failure = {
                message: 'No se pudo guardar la foto en la ficha: ' + (error?.message || 'error desconocido'),
                hint: 'Revisa tu conexión e inténtalo de nuevo. Si la subida ya se completó, no se volverá a subir el archivo.',
            };
            setPendingUpload((prev) => (prev ? { ...prev, uploadError: failure } : prev));
            setSlotErrors((prev) => ({ ...prev, [slot.id]: failure }));
            notify(failure.message, 'error');
        } finally {
            setUploadingSlot(null);
        }
    };

    const cancelPendingUpload = () => {
        if (uploadingSlot) return;
        setPendingUpload(null);
    };

    // --- Guardar diseño final: SIEMPRE pide confirmación explícita ---
    const requestSaveDesign = (dataUrl) => {
        if (!dataUrl) {
            notify('No hay diseño para guardar', 'error');
            return;
        }
        if (!supabase) {
            notify('Supabase no está disponible', 'error');
            return;
        }
        setSaveError('');
        setSaveConfirm(dataUrl);
    };

    const confirmSaveDesign = async () => {
        if (!saveConfirm || savingDesign) return;
        if (!selectedPatientId) {
            notify('No hay un paciente activo para guardar el diseño', 'error');
            return;
        }
        setSavingDesign(true);
        setSaveError('');
        try {
            const result = await saveDsdDesignToGallery({
                supabase,
                selectedPatientId,
                patient: pRef.current || p || {},
                savePatientData,
                dataUrl: saveConfirm,
                projectImages,
                currentImageId,
                labels,
                // Versionado E4: cada diseño guardado agrega una instantánea
                // fechada (landmarks/medidas/escala) al dsdProject.
                dsdProject: pushProjectVersion(
                    buildDsdProject({
                        projectImages,
                        currentImageId,
                        labels,
                        ...((pRef.current || p || {}).dsdProject || {}),
                    }),
                    { label: 'Diseño guardado' }
                ),
                bucket: STORAGE_BUCKET,
                folder: DSD_DESIGN_FOLDER,
                category: DSD_CATEGORY,
            });
            if (!result.ok) throw new Error(result.error || 'Error desconocido');
            if (result.patient) pRef.current = result.patient;

            setActiveFolder?.(DSD_DESIGN_FOLDER);
            notify('Diseño guardado en la galería del paciente (carpeta Diseños Sonrisa).');
            setSaveConfirm(null);
            setSaveError('');
            setDsdModalOpen(false);
        } catch (error) {
            console.error('Error al guardar diseño:', error);
            const message = 'Error al guardar el diseño: ' + (error?.message || 'error desconocido');
            setSaveError(message);
            notify(message, 'error');
        } finally {
            setSavingDesign(false);
        }
    };

    const handleDownload = (dataUrl) => {
        if (!dataUrl) {
            notify('No hay diseño para descargar', 'error');
            return;
        }
        try {
            const link = document.createElement('a');
            link.href = dataUrl;
            link.download = `DSD_${Date.now()}.png`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            notify('Diseño descargado localmente');
        } catch (error) {
            notify('Error al descargar: ' + error.message, 'error');
        }
    };

    const openDSD = () => {
        if (!currentImageId || !currentImage) {
            notify('Selecciona una imagen del proyecto', 'error');
            return;
        }
        setDsdModalOpen(true);
    };

    // --- Calibración por foto (mm/px) ---
    // DSDStudio calcula la escala desde una referencia conocida dibujada en
    // ESTA foto; aquí se persiste en dsdProject.projectImages[].calibration
    // para que la escala quede guardada por foto y se recargue con ella.
    const handleCalibrationChange = async (calibration) => {
        if (!currentImageId || !calibration) return;
        const alreadySaved = (() => {
            const prev = projectImages.find((img) => sameId(img.id, currentImageId));
            return Boolean(prev?.calibration) && JSON.stringify(prev.calibration) === JSON.stringify(calibration);
        })();
        if (alreadySaved) return;
        const prevImages = projectImages;
        const nextImages = projectImages.map((img) => (sameId(img.id, currentImageId) ? { ...img, calibration } : img));
        await applyProjectUpdate({
            nextImages,
            nextCurrentId: currentImageId,
            prevImages,
            prevCurrentId: currentImageId,
        });
    };

    // --- Render de una tarjeta de slot ---
    const renderSlotCard = (slot) => {
        const slotImages = coverage.bySlot[slot.id] || [];
        const img = slotImages[0] || null;
        const isUploading = uploadingSlot === slot.id;
        const isValidating = validatingSlot === slot.id;
        const error = slotErrors[slot.id];
        const busy = Boolean(uploadingSlot || validatingSlot);
        const disabled = busy || savingDesign;
        const badge = slot.requirement === 'required'
            ? 'Obligatoria'
            : slot.requirement === 'recommended'
                ? 'Recomendada'
                : 'Opcional';
        const badgeClass = slot.requirement === 'required'
            ? 'bg-purple-100 text-purple-800 border-purple-200'
            : slot.requirement === 'recommended'
                ? 'bg-amber-100 text-amber-800 border-amber-200'
                : 'bg-[#F1EEE8] text-[#5E554E] border-[#D9D2C7]';
        return (
            <div
                key={slot.id}
                data-slot={slot.id}
                className={`rounded-md border bg-white p-3 flex flex-col gap-2 transition ${
                    img ? 'border-[#46523C]/40' : 'border-[#D9D2C7]'
                }`}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-[12px] font-black text-[#241F1B] leading-tight">{slot.label}</p>
                        <p className="text-[10px] font-bold text-[#5E554E] mt-0.5 leading-snug">{slot.pose}</p>
                    </div>
                    <span className={`shrink-0 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded border ${badgeClass}`}>
                        {badge}
                    </span>
                </div>

                <div className="relative aspect-[4/3] bg-[#0a0a0a] rounded overflow-hidden border border-[#D9D2C7]/30">
                    {img ? (
                        <PrivateImage img={img} className="w-full h-full object-cover" />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-[#8A8178] bg-[#FBFAF8]">
                            <Camera size={22} />
                            <span className="text-[10px] font-bold mt-1">{isValidating ? 'Revisando foto…' : 'Sin foto en este slot'}</span>
                        </div>
                    )}
                    {(isUploading || isValidating) && (
                        <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center text-white">
                            <Loader size={22} className="animate-spin text-purple-300" />
                            <span className="text-[10px] font-bold mt-1">{isUploading ? 'Subiendo…' : 'Revisando…'}</span>
                        </div>
                    )}
                    {img && (
                        <span className="absolute top-1 left-1 inline-flex items-center gap-1 bg-emerald-700/90 text-white text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded">
                            <Check size={10} /> Cargada
                        </span>
                    )}
                    {slotImages.length > 1 && (
                        <span className="absolute bottom-1 right-1 bg-black/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                            +{slotImages.length - 1} en el proyecto
                        </span>
                    )}
                </div>

                {img && (
                    <p className="text-[10px] font-bold text-[#5E554E] truncate" title={img.name || ''}>
                        {img.name || 'Foto del proyecto'}
                    </p>
                )}

                {error && (
                    <div role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-[10px] text-red-800 leading-snug">
                        <p className="font-black flex items-start gap-1"><AlertCircle size={12} className="mt-0.5 shrink-0" /> {error.message}</p>
                        {error.hint && <p className="mt-1 text-red-700">{error.hint}</p>}
                        <button
                            type="button"
                            onClick={() => setSlotErrors((prev) => omitKey(prev, slot.id))}
                            className="mt-1 font-black underline"
                        >
                            Descartar aviso
                        </button>
                    </div>
                )}

                <div className="flex items-center gap-2 mt-auto">
                    <input
                        id={`dsd-file-${slot.id}`}
                        type="file"
                        accept={DSD_ACCEPT_ATTR}
                        className="sr-only"
                        disabled={disabled}
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) handleFileSelected(file, slot.id);
                        }}
                    />
                    <label
                        htmlFor={`dsd-file-${slot.id}`}
                        aria-disabled={disabled}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-[10px] font-black uppercase tracking-wider cursor-pointer transition ${
                            disabled
                                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                : img
                                    ? 'bg-[#FBFAF8] border border-[#D9D2C7] text-[#46523C] hover:border-purple-400'
                                    : 'bg-purple-600 text-white hover:bg-purple-700'
                        }`}
                    >
                        {isValidating || isUploading ? <Loader size={12} className="animate-spin" /> : <Upload size={12} />}
                        {img ? 'Cambiar foto' : 'Elegir foto'}
                    </label>
                    {img && (
                        <button
                            type="button"
                            onClick={() => handleRemoveFromProject(img.id)}
                            disabled={disabled}
                            className="px-2 py-1.5 rounded text-[10px] font-black uppercase tracking-wider bg-[#FBFAF8] border border-[#D9D2C7] text-[#5E554E] hover:text-red-600 hover:border-red-300 disabled:opacity-50"
                            title="Quitar del proyecto (la foto sigue en la galería clínica)"
                        >
                            <X size={12} className="inline" /> Quitar
                        </button>
                    )}
                </div>

                <details className="text-[10px] text-[#5E554E]">
                    <summary className="cursor-pointer font-black uppercase tracking-wider text-[#46523C] select-none">
                        Cómo tomarla
                    </summary>
                    <ul className="mt-1.5 space-y-1 leading-snug list-disc pl-4">
                        <li><span className="font-bold">Pose:</span> {slot.pose}</li>
                        <li><span className="font-bold">Expresión:</span> {slot.expression}</li>
                        <li><span className="font-bold">Encuadre:</span> {slot.framing}</li>
                        <li><span className="font-bold">Luz:</span> {slot.lighting}</li>
                        <li><span className="font-bold">Formato esperado:</span> {slot.aspectHint}</li>
                        <li>
                            <span className="font-bold">Revisa manualmente:</span>{' '}
                            {slot.manualChecks.join(' · ')}
                        </li>
                    </ul>
                </details>
            </div>
        );
    };

    const pendingSlot = pendingUpload ? getDsdSlotOrDefault(pendingUpload.slotId) : null;
    const pendingExisting = pendingUpload && pendingUpload.slotId !== 'otra'
        ? (coverage.bySlot[pendingUpload.slotId] || [])[0]
        : null;

    // --- RENDER ---
    return (
        <div className="space-y-6 animate-in fade-in">
            {/* Encabezado */}
            <div className="flex flex-wrap justify-between items-start gap-3 border-b border-[#D9D2C7]/50 pb-4">
                <div>
                    <h3 className="text-xl font-black text-[#241F1B] flex items-center gap-2">
                        <Palette className="text-purple-600" size={24} />
                        Diseño de Sonrisa (DSD)
                    </h3>
                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-1">
                        Proyecto: {projectImages.length} imágenes · Fotos clave {coverage.required.filled}/{coverage.required.total}
                        {coverage.recommended.total > 0 && ` · 12 en punto ${coverage.recommended.filled}/${coverage.recommended.total}`}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={openDSD}
                        disabled={!currentImageId || !currentImage}
                        className={`px-4 py-2 rounded-md text-[11px] font-black uppercase tracking-widest transition ${
                            currentImageId && currentImage
                                ? 'bg-purple-600 text-white hover:bg-purple-700 shadow-sm'
                                : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                        }`}
                    >
                        <Palette size={14} className="inline mr-1" /> Abrir Editor
                    </button>
                    <button
                        onClick={() => setShowLabelEditor(!showLabelEditor)}
                        className="px-3 py-2 bg-[#FBFAF8] border border-[#D9D2C7] rounded-md text-[11px] font-black text-[#5E554E] hover:text-[#46523C] transition"
                    >
                        <Tag size={14} className="inline mr-1" /> Etiquetas
                    </button>
                </div>
            </div>

            {/* Aviso del flujo + progreso */}
            <div className="rounded-md border border-purple-200 bg-purple-50/60 p-3 space-y-2">
                <p className="text-[11px] font-bold text-[#3B2B5C] leading-snug">
                    <Info size={13} className="inline mr-1 -mt-0.5" />
                    Sube fotos estandarizadas por tipo. Cada foto se revisa localmente (formato, tamaño, resolución, encuadre, luz y nitidez)
                    y <span className="font-black">solo se guarda en la ficha cuando confirmas</span>. La revisión automática es una ayuda de captura:
                    no detecta caras ni dientes ni reemplaza tu evaluación clínica.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="text-[10px] font-bold text-[#46523C]">
                        <span className="font-black uppercase tracking-wider">Fotos clave:</span>{' '}
                        {coverage.required.filled}/{coverage.required.total}
                        {coverage.required.missing.length > 0 && (
                            <span className="text-amber-800"> · Faltan: {coverage.required.missing.map((s) => s.label).join(', ')}</span>
                        )}
                    </div>
                    <div className="text-[10px] font-bold text-[#46523C]">
                        <span className="font-black uppercase tracking-wider">Opcionales:</span>{' '}
                        {coverage.optional.filled}/{coverage.optional.total} · las fotos intraorales/retraídas son de uso clínico, no de presentación.
                    </div>
                </div>
            </div>

            {/* Editor de etiquetas libres (compatibilidad) */}
            {showLabelEditor && (
                <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-md p-4 space-y-3">
                    <p className="text-[10px] font-bold text-[#5E554E]">
                        Etiquetas libres para fotos antiguas o casos especiales. Los slots guiados de arriba son la clasificación estándar.
                    </p>
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            value={newLabel}
                            onChange={(e) => setNewLabel(e.target.value)}
                            placeholder="Nueva etiqueta..."
                            className="flex-1 p-2 rounded-md border border-[#D9D2C7] bg-white text-sm font-bold outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10"
                            onKeyDown={(e) => e.key === 'Enter' && handleAddLabel()}
                        />
                        <button
                            onClick={handleAddLabel}
                            className="p-2 bg-[#46523C] text-white rounded-md hover:bg-[#36402F] transition"
                        >
                            <Plus size={16} />
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {labels.map((label) => (
                            <span key={label} className="flex items-center gap-1 bg-white border border-[#D9D2C7] rounded-[3px] px-3 py-1 text-[11px] font-bold text-[#46523C]">
                                {label}
                                <button onClick={() => handleRemoveLabel(label)} className="text-[#5E554E] hover:text-red-500 transition" title="Quitar etiqueta">
                                    <X size={12} />
                                </button>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Flujo guiado por slots */}
            {SLOT_SECTIONS.map((section) => (
                <div key={section.id}>
                    <div className="mb-2">
                        <p className="text-[11px] font-black text-[#241F1B] uppercase tracking-widest flex items-center gap-2">
                            <Camera size={14} className="text-purple-600" /> {section.title}
                            <span className="text-[10px] font-bold text-[#5E554E] normal-case tracking-normal">
                                ({coverage[section.id].filled}/{coverage[section.id].total})
                            </span>
                        </p>
                        <p className="text-[10px] font-bold text-[#5E554E] mt-0.5">{section.hint}</p>
                    </div>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 ${section.id === 'optional' ? 'lg:grid-cols-4' : ''}`}>
                        {section.slots.map((slot) => renderSlotCard(slot))}
                    </div>
                </div>
            ))}

            {/* Galería / biblioteca de fotos existentes de la ficha */}
            <div className="border-t border-[#D9D2C7]/40 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">
                        Galería del paciente · fotos disponibles ({libraryImages.length})
                    </p>
                    <p className="text-[10px] font-bold text-[#8A8178]">
                        Elige el slot y pulsa «Agregar al proyecto». Máximo una foto por slot estándar.
                    </p>
                </div>
                {libraryImages.length === 0 ? (
                    <div className="rounded-md border border-dashed border-[#D9D2C7] bg-[#FBFAF8] p-4 text-center text-[11px] font-bold text-[#5E554E]">
                        <ImageIcon size={18} className="mx-auto mb-1 opacity-60" />
                        No hay otras fotos en la ficha. Usa los slots de arriba para subir las primeras.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pr-1">
                        {libraryImages.map((img) => {
                            const chosenSlotId = librarySlots[img.id] || suggestSlotFromFile(img) || resolveImageSlot(img);
                            const chosenSlot = getDsdSlotOrDefault(chosenSlotId);
                            const occupant = chosenSlot.id !== 'otra' ? (coverage.bySlot[chosenSlot.id] || [])[0] : null;
                            return (
                                <div key={img.id} className="rounded-md border border-[#D9D2C7] bg-white p-2 flex gap-2">
                                    <div className="w-20 h-20 shrink-0 rounded overflow-hidden bg-[#0a0a0a] border border-[#D9D2C7]/30">
                                        <PrivateImage img={img} className="w-full h-full object-cover" />
                                    </div>
                                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                                        <p className="text-[10px] font-black text-[#241F1B] truncate" title={img.name || ''}>{img.name || 'Imagen'}</p>
                                        <p className="text-[9px] font-bold text-[#8A8178] uppercase tracking-wider truncate">
                                            {img.folder || 'Otros'}{img.category ? ` · ${img.category}` : ''}
                                        </p>
                                        <select
                                            value={chosenSlot.id}
                                            onChange={(e) => setLibrarySlots((prev) => ({ ...prev, [img.id]: e.target.value }))}
                                            aria-label={`Slot para ${img.name || 'imagen'}`}
                                            className="w-full rounded border border-[#D9D2C7] bg-[#FBFAF8] px-1.5 py-1 text-[10px] font-bold text-[#241F1B] outline-none focus:border-purple-400"
                                        >
                                            {DSD_SLOTS.map((slot) => (
                                                <option key={slot.id} value={slot.id}>{slot.label}</option>
                                            ))}
                                        </select>
                                        {occupant && (
                                            <p className="text-[9px] font-bold text-amber-800 leading-tight">
                                                Ese slot ya tiene una foto en el proyecto; al agregar se reemplaza su referencia (la anterior sigue en la galería).
                                            </p>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => handleAddToProject(img, chosenSlot.id)}
                                            disabled={Boolean(uploadingSlot || validatingSlot || savingDesign)}
                                            className="mt-auto inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#46523C] text-white text-[10px] font-black uppercase tracking-wider hover:bg-[#36402F] disabled:opacity-50"
                                        >
                                            <Plus size={11} /> Agregar al proyecto
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Storyboard del proyecto */}
            {projectImages.length > 0 && (
                <div className="border-t border-[#D9D2C7]/40 pt-4">
                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mb-3 flex items-center gap-2">
                        <Palette size={14} className="text-purple-600" /> Proyecto DSD ({projectImages.length})
                    </p>
                    <div className="flex flex-wrap gap-4">
                        {projectImages.map((img) => {
                            const imgSlot = getDsdSlotOrDefault(resolveImageSlot(img));
                            const isCurrent = sameId(currentImageId, img.id);
                            return (
                                <div
                                    key={img.id}
                                    onClick={() => handleSelectImage(img.id)}
                                    className={`group relative w-40 rounded-md border-2 overflow-hidden cursor-pointer transition bg-white ${
                                        isCurrent ? 'border-purple-600 shadow-sm' : 'border-[#D9D2C7] hover:border-purple-400'
                                    }`}
                                >
                                    <div className="aspect-square bg-[#0a0a0a]">
                                        <PrivateImage img={img} className="w-full h-full object-cover" />
                                    </div>
                                    <div className="p-2 space-y-1.5">
                                        <select
                                            value={imgSlot.id}
                                            onChange={(e) => { e.stopPropagation(); handleAssignSlot(img.id, e.target.value); }}
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={`Slot de ${img.name || 'imagen'}`}
                                            className="w-full rounded border border-[#D9D2C7] bg-[#FBFAF8] px-1.5 py-1 text-[10px] font-bold text-[#241F1B] outline-none focus:border-purple-400 cursor-pointer"
                                        >
                                            {DSD_SLOTS.map((slot) => (
                                                <option key={slot.id} value={slot.id}>{slot.label}</option>
                                            ))}
                                        </select>
                                        <p className="text-[9px] font-bold text-[#8A8178] truncate" title={img.name || ''}>
                                            {img.label || imgSlot.label}{img.source === 'dsd' ? '' : ' · foto de galería'}
                                        </p>
                                    </div>
                                    {isCurrent && (
                                        <span className="absolute top-1 left-1 bg-purple-600 text-white text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded">
                                            Foto base
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleRemoveFromProject(img.id); }}
                                        title="Quitar del proyecto (no borra la foto de la galería)"
                                        className="absolute top-1 right-1 p-1 bg-black/55 rounded text-white hover:bg-red-500 transition"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                    <p className="text-[10px] font-bold text-[#8A8178] mt-2">
                        Pulsa una foto para abrirla en el editor. Quitar del proyecto no borra la foto de la galería clínica.
                    </p>
                </div>
            )}

            {/* Revisión antes de subir (staging + confirmación explícita) */}
            {pendingUpload && pendingSlot && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Revisar foto antes de subir"
                    className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-3 overflow-y-auto"
                >
                    <div className="w-full max-w-2xl bg-[#FBFAF8] border border-[#D9D2C7] rounded-lg shadow-2xl my-6">
                        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#D9D2C7] bg-white rounded-t-lg">
                            <div>
                                <h4 className="text-sm font-black text-[#241F1B]">Revisar foto antes de subir</h4>
                                <p className="text-[10px] font-bold text-[#5E554E] uppercase tracking-wider mt-0.5">
                                    Slot: {pendingSlot.label}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={cancelPendingUpload}
                                disabled={Boolean(uploadingSlot)}
                                className="p-1.5 rounded hover:bg-[#F1EEE8] text-[#5E554E] disabled:opacity-40"
                                title="Cancelar"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-4 space-y-3 max-h-[70vh] overflow-y-auto">
                            <div className="flex flex-col sm:flex-row gap-3">
                                <div className="sm:w-56 shrink-0 rounded border border-[#D9D2C7] bg-[#0a0a0a] overflow-hidden flex items-center justify-center aspect-[4/3]">
                                    <img src={pendingUpload.previewUrl} alt={`Vista previa de ${pendingUpload.file.name}`} className="max-w-full max-h-full object-contain" />
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="text-[11px] font-black text-[#241F1B] break-all">{pendingUpload.file.name}</p>
                                    <p className="text-[10px] font-bold text-[#5E554E]">
                                        {formatBytes(pendingUpload.file.size)}
                                        {pendingUpload.validation.dimensions ? ` · ${pendingUpload.validation.dimensions.width}×${pendingUpload.validation.dimensions.height} px` : ''}
                                        {pendingUpload.validation.meta?.mimeType ? ` · ${pendingUpload.validation.meta.mimeType.replace('image/', '').toUpperCase()}` : ''}
                                    </p>
                                    <p className="text-[10px] font-bold text-[#5E554E] leading-snug">
                                        {pendingSlot.pose}
                                    </p>
                                    <p className="text-[10px] font-bold text-[#5E554E] leading-snug">
                                        Se guardará en la ficha (carpeta <span className="font-black">{DSD_UPLOAD_FOLDER}</span>, categoría {DSD_CATEGORY})
                                        y se agregará al proyecto DSD en este slot. No se modifica ninguna otra foto.
                                    </p>
                                </div>
                            </div>

                            {(pendingUpload.validation.errors.length > 0 || pendingUpload.validation.warnings.length > 0) && (
                                <div className="space-y-2">
                                    {pendingUpload.validation.errors.length > 0 && (
                                        <div role="alert" className="rounded border border-red-200 bg-red-50 p-2.5">
                                            <p className="text-[11px] font-black text-red-800 flex items-center gap-1">
                                                <AlertCircle size={14} /> Corrige esto antes de subir
                                            </p>
                                            <ul className="mt-1 space-y-1 list-disc pl-5 text-[10px] font-bold text-red-800 leading-snug">
                                                {pendingUpload.validation.errors.map((err, i) => (
                                                    <li key={`${err.code}-${i}`}>{err.message}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                    {pendingUpload.validation.warnings.length > 0 && (
                                        <div className="rounded border border-amber-200 bg-amber-50 p-2.5">
                                            <p className="text-[11px] font-black text-amber-900 flex items-center gap-1">
                                                <AlertTriangle size={14} /> Advertencias (puedes continuar si el encuadre es correcto)
                                            </p>
                                            <ul className="mt-1 space-y-1 list-disc pl-5 text-[10px] font-bold text-amber-900 leading-snug">
                                                {pendingUpload.validation.warnings.map((w, i) => (
                                                    <li key={`${w.code}-${i}`}>{w.message}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div>
                                <p className="text-[10px] font-black text-[#241F1B] uppercase tracking-widest mb-1">Comprobaciones automáticas</p>
                                <ul className="rounded border border-[#D9D2C7] bg-white divide-y divide-[#D9D2C7]/60">
                                    {pendingUpload.validation.checks.map((check) => (
                                        <li key={check.id} className="flex items-start gap-2 px-2.5 py-1.5">
                                            <span className="mt-0.5"><CheckIcon status={check.status} /></span>
                                            <span className="text-[10px] font-bold text-[#241F1B] w-24 shrink-0">{check.label}</span>
                                            <span className={`text-[10px] font-bold leading-snug ${check.status === 'error' ? 'text-red-700' : check.status === 'warn' ? 'text-amber-800' : 'text-[#5E554E]'}`}>
                                                {check.detail}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="rounded border border-[#D9D2C7] bg-white p-2.5">
                                <p className="text-[10px] font-black text-[#241F1B] uppercase tracking-widest mb-1">Antes de confirmar, revisa manualmente</p>
                                <p className="text-[10px] font-bold text-[#5E554E] leading-snug">{pendingSlot.framing}</p>
                                <ul className="mt-1 flex flex-wrap gap-1.5">
                                    {pendingSlot.manualChecks.map((item) => (
                                        <li key={item} className="text-[9px] font-bold text-[#46523C] bg-[#F1EEE8] rounded px-1.5 py-0.5">{item}</li>
                                    ))}
                                </ul>
                            </div>

                            {pendingExisting && (
                                <div className="rounded border border-[#D9D2C7] bg-[#F1EEE8] p-2 text-[10px] font-bold text-[#5E554E] leading-snug">
                                    Este slot ya tiene una foto en el proyecto ({pendingExisting.name || pendingExisting.label || 'foto'}). Al confirmar se reemplaza su
                                    referencia en el proyecto; la foto anterior <span className="font-black">sigue en la galería clínica</span>.
                                </div>
                            )}

                            {pendingUpload.uploadError && (
                                <div role="alert" className="rounded border border-red-300 bg-red-50 p-2.5">
                                    <p className="text-[11px] font-black text-red-800 flex items-center gap-1">
                                        <AlertCircle size={14} /> No se pudo subir la foto
                                    </p>
                                    <p className="text-[10px] font-bold text-red-800 mt-1 leading-snug">{pendingUpload.uploadError.message}</p>
                                    {pendingUpload.uploadError.hint && (
                                        <p className="text-[10px] font-bold text-red-700 mt-1 leading-snug">{pendingUpload.uploadError.hint}</p>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-[#D9D2C7] bg-white rounded-b-lg">
                            <button
                                type="button"
                                onClick={cancelPendingUpload}
                                disabled={Boolean(uploadingSlot)}
                                className="px-3 py-2 rounded-md border border-[#D9D2C7] bg-[#FBFAF8] text-[11px] font-black uppercase tracking-wider text-[#5E554E] hover:bg-white disabled:opacity-50"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={confirmPendingUpload}
                                disabled={!pendingUpload.validation.ok || Boolean(uploadingSlot)}
                                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-[11px] font-black uppercase tracking-wider transition ${
                                    pendingUpload.validation.ok && !uploadingSlot
                                        ? 'bg-purple-600 text-white hover:bg-purple-700'
                                        : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                }`}
                            >
                                {uploadingSlot ? <Loader size={14} className="animate-spin" /> : <Upload size={14} />}
                                {uploadingSlot
                                    ? 'Subiendo…'
                                    : pendingUpload.uploadError
                                        ? 'Reintentar subida'
                                        : 'Confirmar y subir'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmación antes de guardar el diseño en la ficha */}
            {saveConfirm && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Confirmar guardado del diseño"
                    className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-3 overflow-y-auto"
                >
                    <div className="w-full max-w-lg bg-[#FBFAF8] border border-[#D9D2C7] rounded-lg shadow-2xl my-6">
                        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#D9D2C7] bg-white rounded-t-lg">
                            <div>
                                <h4 className="text-sm font-black text-[#241F1B] flex items-center gap-2">
                                    <Save size={16} className="text-emerald-700" /> ¿Guardar el diseño en la ficha?
                                </h4>
                                <p className="text-[10px] font-bold text-[#5E554E] mt-0.5">
                                    Aún no se ha guardado nada. Confirma para agregar el PNG.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => { if (!savingDesign) { setSaveConfirm(null); setSaveError(''); } }}
                                disabled={savingDesign}
                                className="p-1.5 rounded hover:bg-[#F1EEE8] text-[#5E554E] disabled:opacity-40"
                                title="Cancelar"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="p-4 space-y-3">
                            <div className="rounded border border-[#D9D2C7] bg-[#0a0a0a] overflow-hidden max-h-56 flex items-center justify-center">
                                <img src={saveConfirm} alt="Vista previa del diseño a guardar" className="max-w-full max-h-56 object-contain" />
                            </div>
                            <ul className="text-[10px] font-bold text-[#5E554E] leading-snug list-disc pl-4 space-y-0.5">
                                <li>Se guardará una <span className="font-black">copia PNG</span> (con banda de simulación 2D) en la galería del paciente: carpeta {DSD_DESIGN_FOLDER}, categoría {DSD_CATEGORY}, y en Archivos.</li>
                                <li>Las <span className="font-black">fotos originales y el proyecto DSD no se modifican</span>.</li>
                                <li>El diseño es una simulación 2D editable; no predice el resultado clínico.</li>
                            </ul>
                            {saveError && (
                                <div role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-[10px] font-bold text-red-800">
                                    {saveError}
                                </div>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-[#D9D2C7] bg-white rounded-b-lg">
                            <button
                                type="button"
                                onClick={() => { if (!savingDesign) { setSaveConfirm(null); setSaveError(''); } }}
                                disabled={savingDesign}
                                className="px-3 py-2 rounded-md border border-[#D9D2C7] bg-[#FBFAF8] text-[11px] font-black uppercase tracking-wider text-[#5E554E] hover:bg-white disabled:opacity-50"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={confirmSaveDesign}
                                disabled={savingDesign}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-[11px] font-black uppercase tracking-wider bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                                {savingDesign ? <Loader size={14} className="animate-spin" /> : <Save size={14} />}
                                {savingDesign ? 'Guardando…' : saveError ? 'Reintentar guardado' : 'Confirmar y guardar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal DSDStudio */}
            {dsdModalOpen && currentImage && (
                <DSDStudio
                    imageUrl={currentImage.url}
                    imagePath={currentImage.path || null}
                    patientName={p.personal?.legalName || p.name || 'Paciente'}
                    photoSlotLabel={getDsdSlotOrDefault(resolveImageSlot(currentImage)).label}
                    onClose={() => {
                        setDsdModalOpen(false);
                    }}
                    onSave={requestSaveDesign}
                    onDownload={handleDownload}
                    notify={notify}
                    currentImageId={currentImageId}
                    initialCalibration={currentImage?.calibration || null}
                    onCalibrationChange={handleCalibrationChange}
                    supabase={supabase}
                />
            )}
        </div>
    );
}
