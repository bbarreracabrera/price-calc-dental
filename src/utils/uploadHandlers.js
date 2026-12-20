import { supabase } from '../supabase';
import { hasSafeFileSignature, isBlockedUpload, MAGIC_CHECK_MIME_TYPES } from './fileSignatures';
import {
    canStoreFile,
    DEFAULT_PATIENT_STORAGE_MB,
    patientStorageBytes,
    storageQuotaLimitBytes,
} from './storageQuota';
import { hasImageConsent } from './consent';
import { stripImageMetadata } from './imagePrivacy';
import {
    classifyImagingFile,
    normalizeRelativePath,
    readDicomInfoFromFile,
    sniffDicomFile,
    resolveDicomSeries,
    detectArch,
    createGroupId,
    createEntryId,
    fileExtension,
} from './imagingFiles';

const MAX_LOGO_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_PATIENT_SIZE = 25 * 1024 * 1024; // 25MB (imágenes y PDF clínicos)
const MAX_DICOM_SIZE = 400 * 1024 * 1024; // 400MB (estudios DICOM/CBCT)
const MAX_LAB_SIZE = 50 * 1024 * 1024; // 50MB para archivos de lab
const DICOM_EXTENSIONS = ['dcm', 'dicom'];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    // Permitir cualquier tipo de archivo para pacientes, pero mantener límites de seguridad para el visor
    const ALLOWED_PATIENT_TYPES = ['*']; 
    const ALLOWED_LAB_TYPES = ['*'];

class UploadReject extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'UploadReject';
        this.code = code;
    }
}

const quotaExceededMessage = () => `La ficha alcanzó el cupo de almacenamiento (${DEFAULT_PATIENT_STORAGE_MB / 1024} GB). Elimina archivos o solicita ampliación de espacio.`;

// Valida los primeros bytes reales del archivo contra su tipo MIME declarado.
// Previene upload de SVG maliciosos o archivos políglotos disfrazados de imagen.
export async function validateMagicBytes(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const arr = new Uint8Array(e.target.result);
            resolve(hasSafeFileSignature(arr, file.type));
        };
        reader.onerror = () => reject(new Error('Error leyendo archivo'));
        reader.readAsArrayBuffer(file.slice(0, 256));
    });
}

// 1. FUNCIÓN PARA SUBIR EL LOGO DE LA CLÍNICA
export const uploadLogo = async (e, context) => {
    const { setUploading, notify, config, setConfigLocal, saveToSupabase } = context;
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > MAX_LOGO_SIZE) {
        notify('El archivo es demasiado grande (máximo 5MB)');
        return;
    }
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        notify('Solo se permiten imágenes JPG, PNG, WEBP o GIF');
        return;
    }
    let magicValid = false;
    try {
        magicValid = await validateMagicBytes(file);
    } catch (e) {
        console.error('No se pudo validar el logo:', e);
    }
    if (!magicValid) {
        notify('El archivo no es una imagen válida');
        return;
    }

    setUploading(true);
    notify('Subiendo logo...');

    try {
        const fileExt = file.name.split('.').pop();
        const fileName = `logo_${crypto.randomUUID()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
            .from('clinic-logos')
            .upload(fileName, file, { upsert: true });
        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage
            .from('clinic-logos')
            .getPublicUrl(fileName);
        const newConfig = { ...config, logo: publicUrl };
        setConfigLocal(newConfig);
        await saveToSupabase('settings', 'general', newConfig);
        notify('Logo actualizado con éxito');
    } catch (err) {
        console.error(err);
        notify('Error subiendo el logo');
    } finally {
        setUploading(false);
    }
};

/**
 * Sube UNO O VARIOS archivos del paciente como un mismo lote (`group`).
 *
 * - Clasifica cada archivo (`kind`: image/pdf/dicom/stl/other). Los DICOM sin
 *   extensión se reconocen por la firma "DICM" de su cabecera.
 * - Conserva `name` original y `relativePath` (carpeta) normalizado. Para
 *   DICOM lee la cabecera (serie/UID/descripción/modalidad); para STL infiere
 *   `arch` solo si el nombre/ruta lo deja evidente.
 * - Valida tipo bloqueado, tamaño por tipo (DICOM 400MB), firma real de
 *   imágenes/PDF, consentimiento (una vez, fail-closed), cuota por la SUMA del
 *   lote y EXIF/GPS de fotos antes de subir. Los archivos inválidos se
 *   rechazan individualmente; si la cuota del lote no alcanza se rechaza todo.
 * - Sube a `patient-images` (o `lab_works` si fileType==='lab') con nombre
 *   único. Los lotes DICOM/STL van SOLO a `files`; imágenes/PDF simples se
 *   espejan también en `images` (compatibilidad con la galería/DSD).
 * - Relee el paciente fresco y hace un único `savePatientData` al final.
 *
 * @param {File[]|FileList} files
 * @param {object} context { selectedPatientId, getPatient, savePatientData, notify,
 *   logAction, activeFolder, folder, category, setUploading, onProgress }
 * @param {object} [options] { fileType:'clinical'|'lab', group, onlyKinds:['dicom'],
 *   onlyKindsLabel:'DICOM', onProgress(done,total,entry) }
 * @returns {Promise<{ok:boolean, entry:object|null, entries:object[], failed:Array,
 *   omitted?:string[], error?:string, code?:string, group?:string, partial?:boolean}>}
 */
export const uploadPatientFiles = async (files, context = {}, options = {}) => {
    const {
        selectedPatientId, setUploading, getPatient, activeFolder,
        savePatientData, notify = () => {}, logAction,
    } = context;
    const onProgress = options.onProgress || context.onProgress;
    const fileType = options.fileType || context.fileType || 'clinical';
    const inputFiles = Array.from(files || []).filter(Boolean);
    const failure = (code, error, extra = {}) => ({
        ok: false, entry: null, entries: [], failed: [], error, code, ...extra,
    });

    if (!selectedPatientId || inputFiles.length === 0) {
        const error = 'No se detectó el archivo o el paciente';
        console.error(error, { fileCount: inputFiles.length, selectedPatientId });
        return failure('invalid_input', error);
    }

    // 1) Clasificar y validar tipo/tamaño por archivo ANTES de tocar Storage.
    //    Un archivo inválido se rechaza solo; el resto del lote puede seguir.
    const rejected = [];
    const omitted = [];
    const candidates = [];
    for (const file of inputFiles) {
        if (isBlockedUpload(file.name, file.type)) {
            rejected.push({ name: file.name || 'archivo', code: 'blocked_type', error: 'Tipo de archivo no permitido por seguridad.' });
            continue;
        }
        let kind = classifyImagingFile(file);
        let info = null;
        if (kind === 'other' && Number(file.size) >= 132) {
            // Archivos sin extensión reconocible (DICOMDIR, series exportadas
            // sin extensión): sondear la firma DICM de la cabecera.
            try {
                const sniffed = await sniffDicomFile(file);
                if (sniffed) {
                    kind = 'dicom';
                    info = sniffed;
                }
            } catch {
                // No es DICOM o no se pudo leer: sigue como 'other'.
            }
        } else if (kind === 'dicom') {
            try {
                info = await readDicomInfoFromFile(file);
            } catch {
                info = null;
            }
        }
        if (Array.isArray(options.onlyKinds) && !options.onlyKinds.includes(kind)) {
            omitted.push(file.name || 'archivo');
            continue;
        }
        const ext = (file.name || '').split('.').pop().toLowerCase();
        const isDicom = kind === 'dicom' || DICOM_EXTENSIONS.includes(ext);
        const currentMaxSize = fileType === 'lab' ? MAX_LAB_SIZE : (isDicom ? MAX_DICOM_SIZE : MAX_PATIENT_SIZE);
        if (file.size > currentMaxSize) {
            rejected.push({
                name: file.name || 'archivo',
                code: 'too_large',
                error: `El archivo es demasiado grande (máximo ${currentMaxSize / (1024 * 1024)}MB)`,
            });
            continue;
        }
        const currentAllowedTypes = fileType === 'lab' ? ALLOWED_LAB_TYPES : ALLOWED_PATIENT_TYPES;
        if (currentAllowedTypes[0] !== '*' && !currentAllowedTypes.includes(file.type)) {
            rejected.push({
                name: file.name || 'archivo',
                code: 'blocked_type',
                error: `Tipo de archivo no permitido para ${fileType === 'lab' ? 'Laboratorio' : 'Ficha Clínica'}`,
            });
            continue;
        }
        candidates.push({ file, kind, info: info || null });
    }

    const onlyKindsLabel = options.onlyKindsLabel || 'permitidos';
    if (omitted.length > 0) {
        notify(`Se omitieron ${omitted.length} archivo(s) que no son ${onlyKindsLabel}.`);
    }
    if (candidates.length === 0) {
        if (rejected.length === 1 && inputFiles.length === 1) {
            notify(rejected[0].error);
        } else if (rejected.length > 0) {
            notify(`No se pudo subir ningún archivo: ${rejected.slice(0, 2).map(r => `${r.name}: ${r.error}`).join('; ')}`);
        } else if (omitted.length > 0) {
            notify(`No se encontraron archivos ${onlyKindsLabel} en la selección.`);
        }
        return {
            ok: false, entry: null, entries: [], failed: rejected, omitted,
            error: rejected[0]?.error || `No se encontraron archivos ${onlyKindsLabel}`,
            code: rejected[0]?.code || 'no_valid_files',
        };
    }

    const p = getPatient?.(selectedPatientId);
    // Gate de privacidad: sin consentimiento específico de imágenes clínicas
    // (firmado en la ficha) no se sube ningún archivo a patient-images.
    // Se evalúa UNA vez por lote (fail-closed).
    if (!hasImageConsent(p)) {
        notify('Falta el consentimiento de imágenes clínicas. Fírmalo en la pestaña Consentimientos antes de subir archivos.');
        return {
            ok: false, entry: null, entries: [], failed: rejected, omitted,
            error: 'Falta el consentimiento de imágenes clínicas', code: 'consent_required',
        };
    }

    // Cupo de almacenamiento por paciente (1 GB por defecto): se valida la SUMA
    // del lote antes de subir; si no cabe, se rechaza completo.
    const totalBytes = candidates.reduce((sum, c) => sum + (Number(c.file.size) || 0), 0);
    if (!canStoreFile(p, totalBytes)) {
        const error = quotaExceededMessage();
        notify(error);
        return {
            ok: false, entry: null, entries: [], failed: rejected, omitted,
            error, code: 'quota_exceeded',
        };
    }

    const kinds = new Set(candidates.map(c => c.kind));
    const onlyKind = kinds.size === 1 ? [...kinds][0] : 'mixed';
    const groupPrefix = onlyKind === 'dicom' ? 'dcm' : onlyKind === 'stl' ? 'stl' : 'batch';
    const groupId = options.group || context.group || createGroupId(groupPrefix);
    // Carpeta destino: context.folder (p.ej. DSD: 'Diseños Sonrisa'/'Fotos Clínicas')
    // gana sobre la carpeta activa; la categoría explícita se preserva tal cual.
    const targetFolder = context.folder || activeFolder || 'Otros';
    const explicitCategory = context.category;
    const inferCategory = (kind, file) => {
        if (explicitCategory) return explicitCategory;
        if (kind === 'dicom') return 'Radiografías';
        if (kind === 'image' || (file.type && file.type.startsWith('image/'))) return 'Fotos Clínicas';
        if (kind === 'pdf' || file.type === 'application/pdf') return 'Documentos';
        return ['Radiografías', 'Fotos Clínicas', 'Documentos'].includes(targetFolder)
            ? targetFolder
            : 'Otros';
    };

    const baseBytes = patientStorageBytes(p);
    const quotaLimitBytes = storageQuotaLimitBytes(DEFAULT_PATIENT_STORAGE_MB);
    const stamp = Date.now();
    const newEntries = [];
    const failed = [...rejected];
    let pendingBytes = 0;
    let dicomIndex = 0;
    const single = inputFiles.length === 1;

    setUploading?.(true);
    notify(single ? 'Subiendo archivo...' : `Subiendo ${candidates.length} archivo(s)...`);
    onProgress?.(0, candidates.length);

    try {
        for (let i = 0; i < candidates.length; i += 1) {
            const { file, kind, info } = candidates[i];
            try {
                // Validar imágenes y PDF por firma real. Ante error de lectura se
                // rechaza (fail-closed); antes se continuaba y llegaba a Storage.
                if (MAGIC_CHECK_MIME_TYPES.includes(file.type)) {
                    try {
                        const magicValid = await validateMagicBytes(file);
                        if (!magicValid) {
                            throw new UploadReject('invalid_signature', 'El archivo no parece ser válido para su tipo.');
                        }
                    } catch (e) {
                        if (e instanceof UploadReject) throw e;
                        console.error('Fallo validando magic bytes; se rechaza el archivo:', e);
                        throw new UploadReject('read_failed', 'No se pudo leer el archivo para validarlo.');
                    }
                }

                // EXIF/GPS: las fotos se re-codifican antes de subir. DICOM/PDF/STL no.
                let uploadFile = file;
                if (fileType !== 'lab' && file.type?.startsWith('image/')) {
                    uploadFile = await stripImageMetadata(file);
                }

                // Re-chequeo de cuota con el tamaño REAL que llega a Storage
                // (EXIF puede cambiar el tamaño) acumulando lo ya subido del lote.
                const processedSize = Number(uploadFile.size) || 0;
                if (baseBytes + pendingBytes + processedSize > quotaLimitBytes) {
                    throw new UploadReject('quota_exceeded', quotaExceededMessage());
                }

                const originalName = file.name || 'archivo';
                // Id y nombre en Storage únicos dentro del lote (Date.now() solo
                // colisionaba cuando se subían varios archivos en el mismo ms).
                const entryId = createEntryId(i, stamp);
                const extRaw = fileExtension(uploadFile.name || originalName) || fileExtension(originalName);
                const safeExt = /^[a-z0-9]{1,12}$/.test(extRaw) ? extRaw : 'bin';
                const fileName = `${selectedPatientId}_${entryId}.${safeExt}`;
                const bucketName = fileType === 'lab' ? 'lab_works' : 'patient-images';
                const { error: uploadError } = await supabase.storage
                    .from(bucketName)
                    .upload(fileName, uploadFile);
                if (uploadError) throw uploadError;

                let fileUrl = fileName;
                if (fileType !== 'lab') {
                    // Para imágenes clínicas se conserva la URL pública legacy;
                    // el contrato nuevo (DICOM/STL) usa `path` + bucket privado.
                    const { data: publicUrlData } = supabase.storage.from(bucketName).getPublicUrl(fileName);
                    fileUrl = publicUrlData.publicUrl;
                }

                const relativePath = normalizeRelativePath(file.relativePath || file.webkitRelativePath || '');
                // Mantenemos consistencia guardando en 'images' y 'files' para
                // imágenes/PDF simples (ver espejo más abajo).
                const newFileEntry = {
                    id: entryId,
                    path: fileName,
                    url: fileUrl,
                    name: originalName,
                    date: new Date().toISOString(),
                    folder: targetFolder,
                    category: inferCategory(kind, file),
                    type: fileType,
                    size: Number(uploadFile.size) || 0,
                    mimeType: uploadFile.type || file.type || '',
                    kind,
                    group: groupId,
                };
                if (relativePath) newFileEntry.relativePath = relativePath;
                if (kind === 'dicom') {
                    dicomIndex += 1;
                    Object.assign(newFileEntry, resolveDicomSeries({
                        info: info || {},
                        relativePath,
                        fallbackIndex: dicomIndex,
                    }));
                } else if (kind === 'stl') {
                    // Misma detección que el visor STL (stlCore.detectArch):
                    // prioriza nombre > ruta y no adivina si es ambiguo.
                    const arch = detectArch({ name: originalName, relativePath });
                    if (arch) newFileEntry.arch = arch;
                }

                newEntries.push(newFileEntry);
                pendingBytes += processedSize;
                onProgress?.(i + 1, candidates.length, newFileEntry);
            } catch (err) {
                const code = err?.code || 'storage_error';
                const error = err?.message || 'Error al subir el archivo';
                failed.push({ name: file.name || 'archivo', code, error });
                notify(single ? `Error al subir: ${error}` : `No se pudo subir ${file.name || 'un archivo'}: ${error}`);
            }
        }

        if (newEntries.length === 0) {
            return {
                ok: false, entry: null, entries: [], failed, omitted,
                error: failed[0]?.error || 'No se pudo subir ningún archivo',
                code: failed[0]?.code || 'upload_failed',
            };
        }

        // Releer el paciente FRESCO (no la copia leída antes de los uploads) y
        // guardar una sola vez: evita pisar archivos agregados en paralelo.
        // DICOM/STL van SOLO a `files` (no se duplican en `images`); imágenes y
        // PDF simples mantienen el espejo histórico en `images` (galería/DSD).
        let latest;
        try {
            latest = (typeof getPatient === 'function' && getPatient(selectedPatientId)) || p;
            const mirrorEntries = newEntries.filter(e => e.kind !== 'dicom' && e.kind !== 'stl');
            await savePatientData(selectedPatientId, {
                ...latest,
                files: [...(latest.files || []), ...newEntries],
                images: [...(latest.images || []), ...mirrorEntries],
            });
        } catch (err) {
            console.error('No se pudo guardar la ficha tras subir archivos:', err);
            // Mejor esfuerzo: no dejar objetos huérfanos en Storage si la ficha
            // no se pudo guardar.
            try {
                const bucketName = fileType === 'lab' ? 'lab_works' : 'patient-images';
                await supabase.storage.from(bucketName).remove(newEntries.map(e => e.path));
            } catch (cleanupError) {
                console.error('No se pudo limpiar Storage tras error de guardado:', cleanupError);
            }
            const error = `No se pudo guardar la ficha: ${err?.message || 'error desconocido'}`;
            notify(error);
            return {
                ok: false, entry: null, entries: [], omitted,
                failed: [...failed, ...newEntries.map(e => ({ name: e.name, code: 'save_failed', error }))],
                error, code: 'save_failed',
            };
        }

        newEntries.forEach(entry => logAction?.('UPLOAD_FILE', {
            fileName: entry.path,
            folder: targetFolder,
            fileType,
            kind: entry.kind,
            group: entry.group,
            relativePath: entry.relativePath || null,
            series: entry.series || null,
        }, selectedPatientId));

        if (failed.length === 0) {
            notify(single ? `Archivo guardado en ${targetFolder}` : `Se subieron ${newEntries.length} archivo(s) a ${targetFolder}`);
        } else {
            const names = failed.slice(0, 3).map(f => f.name).join(', ');
            notify(`Se subieron ${newEntries.length} de ${inputFiles.length} archivo(s); ${failed.length} fallaron: ${names}${failed.length > 3 ? '…' : ''}`);
        }

        return {
            ok: true,
            entry: single ? newEntries[0] : null,
            entries: newEntries,
            failed,
            omitted,
            group: groupId,
            ...(failed.length > 0 ? { partial: true } : {}),
        };
    } finally {
        setUploading?.(false);
    }
};

/**
 * Compatibilidad con el flujo de UN archivo (App/DSD/captura del visor).
 * Misma firma posicional histórica: (file, context, fileType='clinical').
 * Acepta `context.folder` y `context.category` por llamada.
 * @returns {Promise<{ok:boolean, entry:object|null, entries:object[], failed:Array,
 *   error?:string, code?:string}>} Nunca lanza hacia afuera.
 */
export const uploadPatientImage = async (file, context = {}, fileType = 'clinical') => {
    return uploadPatientFiles(file ? [file] : [], context, { fileType });
};

/** Sube una carpeta DICOM: conserva relativePath, detecta series y omite lo que no es DICOM. */
export const uploadDicomFolder = async (files, context = {}, options = {}) => {
    return uploadPatientFiles(files, context, {
        ...options,
        onlyKinds: ['dicom'],
        onlyKindsLabel: 'DICOM',
    });
};

/** Sube varios STL como un solo caso (mismo `group`); omite lo que no es STL. */
export const uploadStlSet = async (files, context = {}, options = {}) => {
    return uploadPatientFiles(files, context, {
        ...options,
        onlyKinds: ['stl'],
        onlyKindsLabel: 'STL',
    });
};
