import { supabase } from '../supabase';
import { hasSafeFileSignature, isBlockedUpload, MAGIC_CHECK_MIME_TYPES } from './fileSignatures';
import { canStoreFile, DEFAULT_PATIENT_STORAGE_MB } from './storageQuota';
import { hasImageConsent } from './consent';
import { stripImageMetadata } from './imagePrivacy';

const MAX_LOGO_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_PATIENT_SIZE = 25 * 1024 * 1024; // 25MB (imágenes y PDF clínicos)
const MAX_DICOM_SIZE = 400 * 1024 * 1024; // 400MB (estudios DICOM/CBCT)
const MAX_LAB_SIZE = 50 * 1024 * 1024; // 50MB para archivos de lab
const DICOM_EXTENSIONS = ['dcm', 'dicom'];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    // Permitir cualquier tipo de archivo para pacientes, pero mantener límites de seguridad para el visor
    const ALLOWED_PATIENT_TYPES = ['*']; 
    const ALLOWED_LAB_TYPES = ['*'];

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

// 2. FUNCIÓN PARA SUBIR IMÁGENES/ARCHIVOS DE PACIENTES
export const uploadPatientImage = async (file, context, fileType = 'clinical') => {
    const {
        selectedPatientId, setUploading, getPatient,
        activeFolder, category, savePatientData, notify, logAction,
    } = context;

    if (!file || !selectedPatientId) {
        console.error('No se detectó el archivo o el paciente', { file, selectedPatientId });
        return;
    }

    // DICOM por extensión: límite propio, mucho mayor (estudios CBCT/TAC)
    const ext = (file.name || '').split('.').pop().toLowerCase();
    if (isBlockedUpload(file.name, file.type)) {
        notify('Tipo de archivo no permitido por seguridad.');
        return;
    }
    const isDicom = DICOM_EXTENSIONS.includes(ext);
    const currentMaxSize = fileType === 'lab' ? MAX_LAB_SIZE : (isDicom ? MAX_DICOM_SIZE : MAX_PATIENT_SIZE);
    if (file.size > currentMaxSize) {
        notify(`El archivo es demasiado grande (máximo ${currentMaxSize / (1024 * 1024)}MB)`);
        return;
    }
    const currentAllowedTypes = fileType === 'lab' ? ALLOWED_LAB_TYPES : ALLOWED_PATIENT_TYPES;
    if (currentAllowedTypes[0] !== '*' && !currentAllowedTypes.includes(file.type)) {
        notify(`Tipo de archivo no permitido para ${fileType === 'lab' ? 'Laboratorio' : 'Ficha Clínica'}`);
        return;
    }

    // Cupo de almacenamiento por paciente (1 GB por defecto). Es una cuota de
    // producto en cliente; el límite de bucket sigue siendo el tope de archivo.
    const p = getPatient(selectedPatientId);
    // Gate de privacidad: sin consentimiento específico de imágenes clínicas
    // (firmado en la ficha) no se sube ningún archivo a patient-images.
    if (!hasImageConsent(p)) {
        notify('Falta el consentimiento de imágenes clínicas. Fírmalo en la pestaña Consentimientos antes de subir archivos.');
        return;
    }
    if (!canStoreFile(p, Number(file.size) || 0)) {
        notify(`La ficha alcanzó el cupo de almacenamiento (${DEFAULT_PATIENT_STORAGE_MB / 1024} GB). Elimina archivos o solicita ampliación de espacio.`);
        return;
    }
    
    // Validar imágenes y PDF por firma real. Ante error de lectura se rechaza
    // (fail-closed); antes se continuaba y el archivo llegaba a Storage.
    if (MAGIC_CHECK_MIME_TYPES.includes(file.type)) {
        try {
            const magicValid = await validateMagicBytes(file);
            if (!magicValid) {
                notify('El archivo no parece ser válido para su tipo.');
                return;
            }
        } catch (e) {
            console.error('Fallo validando magic bytes; se rechaza el archivo:', e);
            notify('No se pudo leer el archivo para validarlo.', 'error');
            return;
        }
    }

    // EXIF/GPS: las fotos se re-codifican antes de subir. DICOM/PDF/STL no.
    let uploadFile = file;
    if (fileType !== 'lab' && file.type?.startsWith('image/')) {
        uploadFile = await stripImageMetadata(file);
        if (!canStoreFile(p, Number(uploadFile.size) || 0)) {
            notify(`La ficha alcanzó el cupo de almacenamiento (${DEFAULT_PATIENT_STORAGE_MB / 1024} GB). Elimina archivos o solicita ampliación de espacio.`);
            return;
        }
    }

    setUploading(true);
    notify('Subiendo archivo...');

    try {
        const fileName = `${selectedPatientId}_${Date.now()}.${(uploadFile.name || file.name).split('.').pop()}`;
        const bucketName = fileType === 'lab' ? 'lab_works' : 'patient-images';
        const { error: uploadError } = await supabase.storage
            .from(bucketName)
            .upload(fileName, uploadFile);
        if (uploadError) throw uploadError;

        let fileUrl = fileName;
        if (fileType === 'lab') {
            // Para archivos de laboratorio, no guardamos la URL pública directamente, sino la ruta
            // La URL segura se generará al momento de la visualización
            fileUrl = fileName;
        } else {
            // Para imágenes clínicas, seguimos usando la URL pública si el bucket es público
            const { data: publicUrlData } = supabase.storage.from(bucketName).getPublicUrl(fileName);
            fileUrl = publicUrlData.publicUrl;
        }

        // Categoría por defecto según el tipo real del archivo (dcm→Radiografías,
        // image→Fotos Clínicas, pdf→Documentos, resto→carpeta activa).
        // La pasada explícita en context.category siempre gana.
        const inferCategory = () => {
            if (category) return category;
            if (isDicom) return 'Radiografías';
            if (file.type && file.type.startsWith('image/')) return 'Fotos Clínicas';
            if (file.type === 'application/pdf') return 'Documentos';
            return (activeFolder && ['Radiografías', 'Fotos Clínicas', 'Documentos'].includes(activeFolder))
                ? activeFolder
                : 'Otros';
        };

        // Mantenemos consistencia guardando en 'images' y 'files' para que aparezcan en todas las vistas
        const newFileEntry = {
            id: Date.now(),
            path: fileName,
            url: fileUrl,
            name: uploadFile.name || file.name,
            date: new Date().toISOString(),
            folder: activeFolder,
            category: inferCategory(),
            type: fileType,
            size: Number(uploadFile.size) || 0,
            mimeType: uploadFile.type || file.type || '',
        };

        const updatedFiles = [...(p.files || []), newFileEntry];
        const updatedImages = [...(p.images || []), newFileEntry];

        await savePatientData(selectedPatientId, { ...p, files: updatedFiles, images: updatedImages });
        notify(`Archivo guardado en ${activeFolder}`);
        logAction('UPLOAD_FILE', { fileName, folder: activeFolder, fileType }, selectedPatientId);
    } catch (err) {
        notify(`Error al subir: ${err.message}`);
    } finally {
        setUploading(false);
    }
};
