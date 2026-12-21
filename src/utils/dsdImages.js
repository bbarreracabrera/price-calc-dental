// src/utils/dsdImages.js
// Flujo guiado de fotografías para DSD 2D: slots estándar, validación de
// archivo/encuadre/calidad y utilidades de carga. Las funciones puras no
// dependen del DOM para poder probarlas en Node.
//
// La validación automática es una AYUDA de captura (heurísticas de formato,
// resolución, relación de aspecto, exposición, contraste y nitidez). No
// detecta caras ni dientes, no reemplaza la revisión del odontólogo y no
// bloquea por estética: rechaza archivos inservibles (tipo/tamaño/firma/
// ilegibles, resolución mínima, exposición extrema) y advierte del resto para
// que el profesional confirme. Los umbrales son heurística de producto y
// deben calibrarse con fotos reales, no son estándar clínico.
//
// Marco de referencia (consultado 20-12-2026):
// - Jafri Z et al. Digital Smile Design—An innovative tool in aesthetic
//   dentistry. J Oral Biol Craniofac Res 2020;10(2):194-198.
//   https://pmc.ncbi.nlm.nih.gov/articles/PMC7193250/ (protocolo fotográfico)
// - Coachman C, Calamita MA, Sesma N. Dynamic documentation of the smile and
//   the 2D/3D DSD process. Int J Periodontics Restorative Dent 2017.
//   https://pubmed.ncbi.nlm.nih.gov/28196157/
// - DSD Planning Center. The basic DSD photo/video protocol.
//   https://dsdplanningcenter.com/pdf/dsd-video-photo-protocol.pdf
// - Nair AG, Santhanam A. Clinical Photography for Periorbital and Facial
//   Aesthetic Practice. J Cutan Aesthet Surg 2016;9(2):115-121.
//   https://pmc.ncbi.nlm.nih.gov/articles/PMC4924408/ (estandarización/luz)
// - Revisión interna: analysis/research-dsd-workflow.md y
//   analysis/research-dsd-images-paper.md.

import { hasSafeFileSignature } from './fileSignatures.js';

// Carpeta de la galería clínica para las FOTOS fuente de DSD. Los PNG de
// presentación/guardado final van a DSD_DESIGN_FOLDER ('Diseños Sonrisa').
export const DSD_UPLOAD_FOLDER = 'Fotos Clínicas';
export const DSD_DESIGN_FOLDER = 'Diseños Sonrisa';
export const DSD_CATEGORY = 'DSD/Estética';

export const DSD_MAX_FILE_BYTES = 25 * 1024 * 1024; // igual que uploadHandlers (25 MB)
export const DSD_ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
export const DSD_ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
export const DSD_HEIC_EXTENSIONS = ['heic', 'heif', 'heics', 'heifs'];
export const DSD_HEIC_MIME = ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'];
export const DSD_ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

// Umbrales heurísticos (ver cabecera). Bloqueo: lado corto < 800 px o
// < 0,7 MP; aviso: lado corto < 1200 px o < 2 MP.
export const DSD_MIN_SIDE = 800;
export const DSD_MIN_MEGAPIXELS = 0.7;
export const DSD_RECOMMENDED_SIDE = 1200;
export const DSD_RECOMMENDED_MEGAPIXELS = 2;

export const DSD_QUALITY_THRESHOLDS = {
    tooDark: 30, // brillo medio < 30/255 => bloqueado (subexpuesta)
    warnDark: 55, // brillo 30-55 => advertencia
    warnBright: 215, // brillo 215-245 => advertencia
    tooBright: 245, // brillo > 245/255 => bloqueado (sobreexpuesta)
    lowContrast: 16, // desviación estándar de luminancia < 16 => poco contraste
    blurStrong: 25, // varianza del laplaciano (muestreo 512 px) < 25 => parece borrosa
    blurWarn: 60, // 25-60 => posible desenfoque
    sampleSide: 512, // lado mayor de la muestra para métricas de calidad/aHash
    duplicateHamming: 6, // distancia de Hamming (aHash 8x8) <= 6 => probable duplicado
    sessionMaxAgeMs: 24 * 60 * 60 * 1000, // fotos del mismo caso: misma sesión ±24 h
};

const MIME_BY_EXT = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
};

const normalizeText = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const extensionOf = (name) => {
    const base = String(name || '').split('?')[0].split('#')[0];
    const dot = base.lastIndexOf('.');
    return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
};

// ---------------------------------------------------------------------------
// Catálogo de slots (taxonomía exportable y fácil de ajustar)
// ---------------------------------------------------------------------------
// requirement:
//   'required'    -> set mínimo de captura (3 fotos) para iniciar un DSD 2D
//   'recommended' -> recomendada fuerte (12 en punto)
//   'optional'    -> documentación adicional / laboratorio / casos especiales
// aspectRange: relación ancho/alto (width/height) orientativa; fuera de rango
//   solo genera advertencia (salvo imágenes extremas, que se rechazan).
export const DSD_SLOTS = [
    {
        id: 'frontal_sonrisa',
        label: 'Frontal con sonrisa social',
        shortLabel: 'Frontal sonrisa',
        group: 'extraoral',
        requirement: 'required',
        pose: 'Rostro completo de frente, cámara a la altura de los ojos, cabeza derecha y mirada al frente (plano de Frankfurt horizontal).',
        expression: 'Sonrisa social reproducible (la misma que usarás al presentar); labios separados y dientes anteriores (13–23) visibles.',
        framing: 'Incluye pelo, frente, mentón y ambos pómulos; rostro centrado (40–70 % del alto) con margen alrededor. Sin lentes, joyas ni pelo tapando.',
        lighting: 'Luz difusa y uniforme; evita sombras duras, contraluz, filtros y flash directo.',
        aspectRange: [0.55, 0.88],
        aspectHint: 'vertical (retrato)',
        keywords: ['sonrisa', 'smile'],
        legacyLabels: ['Frontal Sonrisa', 'Frontal con sonrisa', 'Sonrisa frontal', 'Sonrisa social'],
        manualChecks: ['Ojos abiertos y sin lentes', 'Cabello retirado del rostro', 'Sin filtros ni retoques', 'Dientes 13–23 visibles', 'Cabeza derecha'],
    },
    {
        id: 'frontal_reposo',
        label: 'Frontal en reposo',
        shortLabel: 'Frontal reposo',
        group: 'extraoral',
        requirement: 'required',
        pose: 'Mismo encuadre que la frontal con sonrisa: rostro completo de frente, cámara a la altura de los ojos, cabeza derecha.',
        expression: 'Labios juntos y relajados, sin sonreír; dientes no visibles.',
        framing: 'Pelo, frente, mentón y ambos pómulos incluidos; rostro centrado con margen alrededor.',
        lighting: 'Luz difusa y uniforme; evita sombras duras, contraluz y filtros.',
        aspectRange: [0.55, 0.88],
        aspectHint: 'vertical (retrato)',
        keywords: ['reposo', 'rest', 'relajad'],
        legacyLabels: ['Frontal Labios Reposo', 'Frontal en reposo', 'Frontal Reposo', 'Reposo'],
        manualChecks: ['Ojos abiertos y sin lentes', 'Cabello retirado del rostro', 'Sin filtros ni retoques', 'Labios en reposo'],
    },
    {
        id: 'closeup_sonrisa',
        label: 'Close-up de sonrisa',
        shortLabel: 'Close-up sonrisa',
        group: 'closeup',
        requirement: 'required',
        pose: 'Primer plano de frente, desde 1–2 cm sobre el margen gingival hasta el labio inferior; cámara perpendicular al plano dental.',
        expression: 'Sonrisa mostrando dientes anteriores (mínimo 13–23, ideal 14–24), labios separados y sin retractor.',
        framing: 'Incisales y margen gingival visibles, centrado en la línea media dental; el labio no debe cubrir el tercio incisal.',
        lighting: 'Luz difusa frontal; evita sombras de la nariz o del labio sobre los incisivos.',
        aspectRange: [0.9, 2.2],
        aspectHint: 'horizontal o cuadrada (primer plano)',
        keywords: ['close', 'closeup', 'primer plano', 'macro', 'detalle'],
        legacyLabels: ['Close-up Sonrisa', 'Close Up Sonrisa', 'Primer plano de sonrisa', 'Primer plano sonrisa'],
        manualChecks: ['Incisivos centrales enfocados', 'Sin saliva ni brillo excesivo', 'Margen gingival visible', 'Sin retractor'],
    },
    {
        id: 'doce_en_punto',
        label: "12 en punto (vista desde arriba)",
        shortLabel: '12 en punto',
        group: 'extraoral',
        requirement: 'recommended',
        strong: true,
        pose: 'Cámara arriba (12 h), paciente sentado o reclinado; cámara lo más coronal posible. No es una foto frontal “a las 12”.',
        expression: 'Sonrisa con el labio inferior casi tocando los incisales; incisales de 13–23 visibles.',
        framing: 'La punta de la nariz NO tapa los dientes; bordes incisales y arcada superior visibles.',
        lighting: 'Luz difusa que ilumine el borde incisal sin quemar el esmalte.',
        aspectRange: [0.9, 2.2],
        aspectHint: 'horizontal o cuadrada',
        keywords: ['12', 'doce', 'oclock', 'clock', 'en punto'],
        legacyLabels: ["12 O'Clock", '12 O Clock', '12 en punto', 'Doce en punto', '12 oclock'],
        manualChecks: ['Bordes incisales visibles', 'La nariz no tapa los dientes', 'Arcada superior visible'],
    },
    {
        id: 'perfil_reposo',
        label: 'Perfil en reposo (derecho o izquierdo)',
        shortLabel: 'Perfil reposo',
        group: 'extraoral',
        requirement: 'optional',
        pose: 'Perfil verdadero de 90°, mirada al frente, cámara a la altura de los ojos.',
        expression: 'Labios relajados, sin sonreír.',
        framing: 'Rostro completo de perfil: frente, nariz, labios, mentón y cuello.',
        lighting: 'Luz difusa; evita que la nariz proyecte sombra sobre los labios.',
        aspectRange: [0.55, 0.95],
        aspectHint: 'vertical (retrato)',
        keywords: ['perfil', 'lateral', 'profile', 'side'],
        legacyLabels: ['Perfil', 'Perfil en reposo', 'Perfil Derecho', 'Perfil Izquierdo'],
        manualChecks: ['Verdadero perfil (90°)', 'Labios en reposo', 'Frente, nariz, labios y mentón visibles', 'Solo contexto; no usar en la simulación frontal'],
    },
    {
        id: 'perfil_sonrisa',
        label: 'Perfil con sonrisa',
        shortLabel: 'Perfil sonrisa',
        group: 'extraoral',
        requirement: 'optional',
        pose: 'Perfil verdadero de 90° con sonrisa, cámara a la altura de los ojos.',
        expression: 'Sonrisa social mostrando dientes anteriores.',
        framing: 'Rostro completo de perfil: frente, nariz, labios, mentón y cuello.',
        lighting: 'Luz difusa; evita sombras de la nariz sobre los labios.',
        aspectRange: [0.55, 0.95],
        aspectHint: 'vertical (retrato)',
        keywords: ['perfil', 'lateral', 'profile', 'side'],
        legacyLabels: ['Perfil con sonrisa', 'Perfil Sonrisa'],
        manualChecks: ['Verdadero perfil (90°)', 'Sonrisa visible', 'Rostro completo de perfil'],
    },
    {
        id: 'oblicua_sonrisa',
        label: 'Oblicua 45° con sonrisa',
        shortLabel: 'Oblicua 45°',
        group: 'extraoral',
        requirement: 'optional',
        pose: 'Rostro girado aproximadamente 45° respecto a la cámara, a la altura de los ojos.',
        expression: 'Sonrisa social o ligera, con dientes anteriores visibles.',
        framing: 'Rostro completo, ambos ojos y la sonrisa visibles.',
        lighting: 'Luz difusa y uniforme.',
        aspectRange: null,
        aspectHint: 'libre',
        keywords: ['oblicua', 'oblicuo', '45', 'three quarter', '3 4'],
        legacyLabels: ['Oblicua', 'Oblicua 45°', 'Oblicua 45', 'Oblicua con sonrisa'],
        manualChecks: ['Rostro girado ~45°', 'Sin lentes', 'Sonrisa visible'],
    },
    {
        id: 'retraida_frontal',
        label: 'Frontal retraída (separadores)',
        shortLabel: 'Retraída frontal',
        group: 'intraoral',
        requirement: 'optional',
        pose: 'Frontal intraoral con separadores; dientes separados o en oclusión según el caso. Uso clínico/laboratorio, no de presentación al paciente.',
        expression: 'Labios retraídos mostrando ambas arcadas.',
        framing: 'Arcadas completas o al menos de canino a canino, con encías visibles.',
        lighting: 'Luz difusa frontal; evita sombras de los retractores.',
        aspectRange: [0.8, 2.2],
        aspectHint: 'cuadrada o algo horizontal',
        keywords: ['retra', 'retract'],
        legacyLabels: ['Frontal Retraída', 'Retraída', 'Retraida', 'Retraída frontal'],
        manualChecks: ['Dientes en oclusión o separados según necesidad', 'Retractores sin tapar encías', 'Sin saliva excesiva'],
    },
    {
        id: 'oclusal_superior',
        label: 'Oclusal superior (arcada maxilar)',
        shortLabel: 'Oclusal superior',
        group: 'intraoral',
        requirement: 'optional',
        pose: 'Con espejo intraoral; de 2.º premolar a 2.º premolar, rafe palatino vertical.',
        expression: 'Boca abierta con la arcada superior visible.',
        framing: 'Arcada superior completa, dientes y paladar; sin lengua tapando.',
        lighting: 'Luz difusa intraoral; evita sombras de los labios.',
        aspectRange: [0.9, 2.2],
        aspectHint: 'horizontal',
        keywords: ['oclusal', 'occlusal', 'superior', 'maxilar', 'upper'],
        legacyLabels: ['Oclusal Superior', 'Oclusal superior'],
        manualChecks: ['Arcada completa', 'Sin lengua ni carrillos tapando', 'Foco en molares y anteriores'],
    },
    {
        id: 'oclusal_inferior',
        label: 'Oclusal inferior (arcada mandibular)',
        shortLabel: 'Oclusal inferior',
        group: 'intraoral',
        requirement: 'optional',
        pose: 'Con espejo intraoral; de 2.º premolar a 2.º premolar.',
        expression: 'Boca abierta con la arcada inferior visible.',
        framing: 'Arcada inferior completa, dientes y encía; sin lengua tapando.',
        lighting: 'Luz difusa intraoral; evita sombras de los labios.',
        aspectRange: [0.9, 2.2],
        aspectHint: 'horizontal',
        keywords: ['oclusal', 'occlusal', 'inferior', 'mandibular', 'lower'],
        legacyLabels: ['Oclusal Inferior', 'Oclusal inferior'],
        manualChecks: ['Arcada completa', 'Sin lengua tapando', 'Foco en molares y anteriores'],
    },
    {
        id: 'sonrisa_espontanea',
        label: 'Sonrisa espontánea (video o frame)',
        shortLabel: 'Sonrisa espontánea',
        group: 'extraoral',
        requirement: 'optional',
        pose: 'Frame de video o foto espontánea, etiquetada como dinámica.',
        expression: 'Sonrisa espontánea, no forzada.',
        framing: 'Rostro completo o medio rostro, sin recortar la sonrisa.',
        lighting: 'Luz difusa y estable.',
        aspectRange: null,
        aspectHint: 'libre',
        keywords: ['espontanea', 'dinamica', 'dynamic', 'video', 'frame'],
        legacyLabels: ['Sonrisa espontánea', 'Sonrisa espontanea', 'Sonrisa dinámica', 'Dinámica'],
        manualChecks: ['Es una sonrisa espontánea (no la social)', 'No reemplaza la sonrisa social', 'Etiquetar como dinámica'],
    },
    {
        id: 'otra',
        label: 'Otra foto',
        shortLabel: 'Otra',
        group: 'otras',
        requirement: 'optional',
        pose: 'Foto adicional que no corresponde a un slot estándar (detalle, documentación, caso especial).',
        expression: 'Según el caso clínico.',
        framing: 'Sin encuadre estándar; usa una imagen nítida y bien iluminada.',
        lighting: 'Luz difusa y uniforme.',
        aspectRange: null,
        aspectHint: 'libre',
        keywords: [],
        legacyLabels: ['Otros', 'Otra', 'Otra foto'],
        manualChecks: ['Se entiende qué muestra la foto', 'Buena iluminación y foco'],
    },
];

export const DSD_SLOT_MAP = Object.freeze(
    DSD_SLOTS.reduce((acc, slot) => { acc[slot.id] = slot; return acc; }, {})
);

export function getDsdSlot(id) {
    return DSD_SLOT_MAP[id] || null;
}

export function getDsdSlotOrDefault(id) {
    return DSD_SLOT_MAP[id] || DSD_SLOT_MAP.otra;
}

export function getRequiredSlots() {
    return DSD_SLOTS.filter((slot) => slot.requirement === 'required');
}

export function getRecommendedSlots() {
    return DSD_SLOTS.filter((slot) => slot.requirement === 'recommended');
}

// ---------------------------------------------------------------------------
// Deducción de slot a partir de nombre/etiqueta y resolución de imágenes
// ---------------------------------------------------------------------------
export function suggestSlotFromName(name) {
    const text = normalizeText(String(name || '').replace(/\.[a-z0-9]+$/i, ''));
    if (!text) return null;
    const has = (...needles) => needles.some((needle) => text.includes(needle));

    if (has('closeup', 'close up', 'primer plano', 'macro', 'detalle')) return 'closeup_sonrisa';
    if (has('oclusal', 'occlusal')) {
        if (has('superior', 'maxilar', 'upper')) return 'oclusal_superior';
        if (has('inferior', 'mandibular', 'lower')) return 'oclusal_inferior';
        return null;
    }
    if (/\b12\s*(o\s*clock|oclock|clock|en punto|hora)\b/.test(text) || /\bdoce\b/.test(text)) return 'doce_en_punto';
    if (has('retra', 'retract')) return 'retraida_frontal';
    if (has('oblicua', 'oblicuo', 'three quarter', '3 4')) return 'oblicua_sonrisa';
    if (has('espontanea', 'dinamica', 'dynamic', 'video', 'frame')) return 'sonrisa_espontanea';
    if (has('perfil', 'lateral', 'profile')) return has('sonrisa', 'smile') ? 'perfil_sonrisa' : 'perfil_reposo';
    if (has('reposo', 'rest', 'relajad')) return 'frontal_reposo';
    if (has('sonrisa', 'smile')) return 'frontal_sonrisa';
    return null;
}

export function suggestSlotFromFile(file) {
    if (!file) return null;
    return suggestSlotFromName(file.name || '');
}

// Devuelve el slot de una imagen ya existente (proyecto antiguo o nueva).
// Prioriza metadatos explícitos; luego etiqueta/nombre; si no, 'otra'.
export function resolveImageSlot(img) {
    if (!img) return 'otra';
    for (const key of ['dsdSlot', 'slot', 'photoSlot']) {
        const candidate = img[key];
        if (candidate && DSD_SLOT_MAP[candidate]) return candidate;
    }
    const byLabel = suggestSlotFromName(img.label || '');
    if (byLabel) return byLabel;
    const byName = suggestSlotFromName(img.name || '');
    if (byName) return byName;
    return 'otra';
}

// ---------------------------------------------------------------------------
// Metadatos de archivo
// ---------------------------------------------------------------------------
export function isHeicFile(file) {
    const ext = extensionOf(file?.name);
    const mime = String(file?.type || '').toLowerCase();
    return DSD_HEIC_EXTENSIONS.includes(ext) || DSD_HEIC_MIME.includes(mime);
}

export function inspectDsdFileMeta(file) {
    const name = String(file?.name || 'archivo');
    const ext = extensionOf(name);
    const declaredType = String(file?.type || '').toLowerCase();
    const size = Number(file?.size) || 0;
    let mimeType = DSD_ALLOWED_MIME.includes(declaredType) ? declaredType : '';
    let inferredFromExtension = false;
    if (!mimeType && MIME_BY_EXT[ext]) {
        mimeType = MIME_BY_EXT[ext];
        inferredFromExtension = declaredType === '' || declaredType === 'application/octet-stream';
    }
    const heic = isHeicFile(file);
    const allowedByType = DSD_ALLOWED_MIME.includes(mimeType);
    const allowedByExtension = DSD_ALLOWED_EXTENSIONS.includes(ext);
    // Si el navegador declara un MIME no soportado (p. ej. image/avif o
    // image/heic) se rechaza aunque la extensión sea .jpg; si declara un MIME
    // permitido se acepta aunque el archivo no tenga extensión.
    const isAllowed = heic
        ? false
        : (allowedByType || (!declaredType && allowedByExtension));
    return {
        name,
        ext,
        declaredType,
        mimeType: mimeType || declaredType,
        inferredFromExtension,
        size,
        isHeic: heic,
        isAllowed,
        mayHaveMagicCheck: DSD_ALLOWED_MIME.includes(mimeType),
    };
}

// ---------------------------------------------------------------------------
// Métricas de calidad (probables con datos sintéticos y en navegador)
// ---------------------------------------------------------------------------
export function evaluateQuality(quality) {
    const errors = [];
    const warnings = [];
    if (!quality || !Number.isFinite(Number(quality.brightness))) {
        return { available: false, errors, warnings, level: 'skipped' };
    }
    const brightness = Number(quality.brightness);
    const contrast = Number(quality.contrast);
    const sharpness = Number(quality.sharpness);
    const T = DSD_QUALITY_THRESHOLDS;

    if (brightness < T.tooDark) {
        errors.push({ code: 'too_dark', message: `La foto está demasiado oscura (brillo medio ${Math.round(brightness)}/255). Toma otra con mejor iluminación.` });
    } else if (brightness < T.warnDark) {
        warnings.push({ code: 'dark_photo', message: `La foto parece oscura (brillo medio ${Math.round(brightness)}/255). Mejora la iluminación y repítela si puedes.` });
    } else if (brightness > T.tooBright) {
        errors.push({ code: 'too_bright', message: `La foto está demasiado sobreexpuesta (brillo medio ${Math.round(brightness)}/255). Evita flash directo o luz excesiva y repítela.` });
    } else if (brightness > T.warnBright) {
        warnings.push({ code: 'bright_photo', message: `La foto parece sobreexpuesta (brillo medio ${Math.round(brightness)}/255). Evita flash directo o luz demasiado intensa.` });
    }
    if (Number.isFinite(contrast) && contrast < T.lowContrast) {
        warnings.push({ code: 'low_contrast', message: 'La foto tiene poco contraste; puede deberse a niebla, lente sucio o iluminación plana.' });
    }
    if (Number.isFinite(sharpness)) {
        if (sharpness < T.blurStrong) {
            warnings.push({ code: 'blurry_photo', message: 'La foto parece borrosa (poco detalle). Sujeta la cámara con firmeza, enfoca los dientes y repítela si puedes.' });
        } else if (sharpness < T.blurWarn) {
            warnings.push({ code: 'blurry_photo', message: 'Posible desenfoque. Revisa la foto al 100 %; si los dientes no están nítidos, repítela.' });
        }
    }
    return {
        available: true,
        errors,
        warnings,
        level: errors.length ? 'error' : warnings.length ? 'warn' : 'ok',
    };
}

export function computeDsdQualityMetrics(rgba, width, height) {
    const w = Math.max(0, Number(width) | 0);
    const h = Math.max(0, Number(height) | 0);
    const n = w * h;
    if (!rgba || n < 16 || rgba.length < n * 4) return null;
    const luma = new Float32Array(n);
    let sum = 0;
    let sumSq = 0;
    let dark = 0;
    let bright = 0;
    for (let i = 0; i < n; i++) {
        const r = rgba[i * 4];
        const g = rgba[i * 4 + 1];
        const b = rgba[i * 4 + 2];
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        luma[i] = y;
        sum += y;
        sumSq += y * y;
        if (y < 40) dark++;
        if (y > 235) bright++;
    }
    const mean = sum / n;
    const variance = Math.max(0, sumSq / n - mean * mean);
    let lapSum = 0;
    let lapSq = 0;
    let lapCount = 0;
    if (w >= 3 && h >= 3) {
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const idx = y * w + x;
                const lap = 4 * luma[idx] - luma[idx - 1] - luma[idx + 1] - luma[idx - w] - luma[idx + w];
                lapSum += lap;
                lapSq += lap * lap;
                lapCount++;
            }
        }
    }
    const sharpness = lapCount > 0
        ? Math.max(0, lapSq / lapCount - (lapSum / lapCount) ** 2)
        : 0;
    return {
        brightness: Math.round(mean * 100) / 100,
        contrast: Math.round(Math.sqrt(variance) * 100) / 100,
        sharpness: Math.round(sharpness * 100) / 100,
        darkRatio: Math.round((dark / n) * 1000) / 1000,
        brightRatio: Math.round((bright / n) * 1000) / 1000,
        sampledWidth: w,
        sampledHeight: h,
        sampledPixels: n,
    };
}

// aHash 8x8 (64 bits en hex) para detectar fotos duplicadas dentro del
// proyecto. Se promedia la luminancia por celdas 8x8 y se compara con la
// media global. Es una heurística, no un hash criptográfico.
export function computeAHash(rgba, width, height) {
    const w = Math.max(0, Number(width) | 0);
    const h = Math.max(0, Number(height) | 0);
    const n = w * h;
    if (!rgba || w < 8 || h < 8 || n < 64 || rgba.length < n * 4) return null;
    const cells = new Float64Array(64);
    const counts = new Uint32Array(64);
    for (let y = 0; y < h; y++) {
        const cy = Math.min(7, Math.floor((y * 8) / h));
        for (let x = 0; x < w; x++) {
            const cx = Math.min(7, Math.floor((x * 8) / w));
            const i = (y * w + x) * 4;
            const yv = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
            const cell = cy * 8 + cx;
            cells[cell] += yv;
            counts[cell]++;
        }
    }
    let total = 0;
    for (let c = 0; c < 64; c++) {
        if (counts[c] > 0) cells[c] /= counts[c];
        total += cells[c];
    }
    const mean = total / 64;
    let hex = '';
    for (let row = 0; row < 8; row++) {
        let byte = 0;
        for (let col = 0; col < 8; col++) {
            byte = (byte << 1) | (cells[row * 8 + col] > mean ? 1 : 0);
        }
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

export function hammingDistanceHex(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return Infinity;
    let distance = 0;
    for (let i = 0; i < a.length; i++) {
        let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
        while (x) { distance += x & 1; x >>= 1; }
    }
    return distance;
}

// ---------------------------------------------------------------------------
// Validación de la foto (pura; el navegador añade dimensiones/calidad)
// ---------------------------------------------------------------------------
function pushCheck(checks, id, label, status, detail) {
    checks.push({ id, label, status, detail });
}

export function validateDsdPhoto({
    file,
    slotId = 'otra',
    dimensions = null,
    quality = null,
    ahash = null,
    magicValid = undefined,
    magicError = false,
    decodeError = false,
} = {}) {
    const slot = getDsdSlotOrDefault(slotId);
    const meta = inspectDsdFileMeta(file);
    const errors = [];
    const warnings = [];
    const checks = [];
    const addError = (code, message) => errors.push({ code, message });
    const addWarning = (code, message) => warnings.push({ code, message });

    // 1. Existencia / vacío
    if (!file) {
        addError('missing_file', 'No se seleccionó ninguna foto.');
        pushCheck(checks, 'formato', 'Formato', 'error', 'Sin archivo');
        return { ok: false, slotId: slot.id, slot, errors, warnings, checks, meta, dimensions: null, quality: null, ahash: null };
    }
    if (meta.size <= 0) {
        addError('empty_file', 'El archivo está vacío (0 bytes). Vuelve a copiar o exportar la foto.');
    }

    // 2. HEIC / formato
    if (meta.isHeic) {
        addError('heic_unsupported', 'Formato HEIC/HEIF no compatible. En iPhone: Ajustes → Cámara → Formatos → "Más compatible" y vuelve a subir en JPG, o exporta la foto como JPG/PNG.');
    } else if (!meta.isAllowed) {
        const shown = meta.declaredType || (meta.ext ? `.${meta.ext}` : 'desconocido');
        addError('unsupported_type', `Formato no compatible (${shown}). Sube una foto JPG, PNG o WEBP.`);
    }
    pushCheck(
        checks,
        'formato',
        'Formato',
        errors.some((e) => ['heic_unsupported', 'unsupported_type'].includes(e.code)) ? 'error' : 'ok',
        meta.isHeic
            ? 'HEIC/HEIF no soportado'
            : meta.isAllowed
                ? `${(meta.mimeType || '').replace('image/', '').toUpperCase() || 'Imagen'} válido`
                : 'Tipo no permitido'
    );

    // 3. Tamaño
    if (meta.size > DSD_MAX_FILE_BYTES) {
        addError('too_large', `La foto pesa ${formatBytes(meta.size)} y supera el máximo de ${formatBytes(DSD_MAX_FILE_BYTES)}. Redúcela o expórtala en JPG de menor calidad.`);
        pushCheck(checks, 'tamano', 'Tamaño', 'error', `${formatBytes(meta.size)} (máximo ${formatBytes(DSD_MAX_FILE_BYTES)})`);
    } else if (meta.size > 0) {
        pushCheck(checks, 'tamano', 'Tamaño', 'ok', `${formatBytes(meta.size)} (máximo ${formatBytes(DSD_MAX_FILE_BYTES)})`);
    } else {
        pushCheck(checks, 'tamano', 'Tamaño', 'error', 'Archivo vacío');
    }

    // 4. Firma real del archivo (magic bytes)
    if (magicError) {
        addError('read_error', 'No se pudo leer el archivo para comprobar que sea una imagen válida. Inténtalo de nuevo.');
        pushCheck(checks, 'firma', 'Integridad', 'error', 'No se pudo leer el archivo');
    } else if (magicValid === true) {
        pushCheck(checks, 'firma', 'Integridad', 'ok', 'La firma del archivo coincide con una imagen JPG/PNG/WEBP');
    } else if (magicValid === false) {
        addError('invalid_signature', 'El archivo no es una imagen JPG, PNG o WEBP válida (puede estar dañado o tener otra extensión).');
        pushCheck(checks, 'firma', 'Integridad', 'error', 'La firma no coincide con el tipo declarado');
    } else if (meta.mayHaveMagicCheck || meta.isAllowed) {
        pushCheck(checks, 'firma', 'Integridad', 'skipped', 'No verificada en este entorno');
    }

    // 5. Decodificación en el navegador
    if (decodeError) {
        addError('decode_error', 'El navegador no pudo abrir esta imagen; puede estar dañada o en un formato no compatible. Expórtala como JPG/PNG e inténtalo de nuevo.');
        pushCheck(checks, 'decodificacion', 'Lectura de la imagen', 'error', 'No se pudo decodificar');
    } else if (dimensions) {
        pushCheck(checks, 'decodificacion', 'Lectura de la imagen', 'ok', 'La imagen se abrió correctamente');
    } else {
        pushCheck(checks, 'decodificacion', 'Lectura de la imagen', 'skipped', 'Sin datos de resolución');
    }

    // 6. Resolución y encuadre (relación de aspecto orientativa)
    const width = Number(dimensions?.width) || 0;
    const height = Number(dimensions?.height) || 0;
    if (width > 0 && height > 0) {
        const minSide = Math.min(width, height);
        const megapixels = (width * height) / 1e6;
        const dimsLabel = `${width}×${height} px (${megapixels.toFixed(1)} MP)`;
        if (minSide < DSD_MIN_SIDE || megapixels < DSD_MIN_MEGAPIXELS) {
            addError('resolution_too_low', `Resolución insuficiente (${dimsLabel}): se requieren al menos ${DSD_MIN_SIDE} px por lado y ${DSD_MIN_MEGAPIXELS} MP. Toma la foto con más resolución (o acerca la cámara si es un primer plano).`);
            pushCheck(checks, 'resolucion', 'Resolución', 'error', `${dimsLabel} (mínimo ${DSD_MIN_SIDE} px por lado y ${DSD_MIN_MEGAPIXELS} MP)`);
        } else if (minSide < DSD_RECOMMENDED_SIDE || megapixels < DSD_RECOMMENDED_MEGAPIXELS) {
            addWarning('resolution_low', `Resolución baja (${dimsLabel}). Sirve para anotar, pero no para medir en mm con fiabilidad; se recomienda al menos ${DSD_RECOMMENDED_SIDE} px por lado y ${DSD_RECOMMENDED_MEGAPIXELS} MP.`);
            pushCheck(checks, 'resolucion', 'Resolución', 'warn', `${dimsLabel} (recomendado ≥ ${DSD_RECOMMENDED_SIDE} px por lado y ${DSD_RECOMMENDED_MEGAPIXELS} MP)`);
        } else {
            pushCheck(checks, 'resolucion', 'Resolución', 'ok', dimsLabel);
        }

        const aspect = width / height;
        const aspectLabel = `relación ${aspect.toFixed(2)} (${width}:${height})`;
        if (slot.aspectRange) {
            const [minAspect, maxAspect] = slot.aspectRange;
            if (aspect < 0.3 || aspect > 3.2) {
                addError('aspect_unsupported', `Encuadre incompatible: la foto es demasiado alargada (${aspectLabel}). Para «${slot.label}» usa una foto ${slot.aspectHint}. Recorta la imagen o toma otra.`);
                pushCheck(checks, 'encuadre', 'Encuadre', 'error', `${aspectLabel} — demasiado alargada para «${slot.label}»`);
            } else if (aspect < minAspect || aspect > maxAspect) {
                addWarning('aspect_off', `Encuadre a revisar: para «${slot.label}» se espera una foto ${slot.aspectHint} (relación ≈ ${minAspect}–${maxAspect}); la actual es ${aspect.toFixed(2)}. ¿Seguro que es esta vista? Puedes continuar si el encuadre es correcto.`);
                pushCheck(checks, 'encuadre', 'Encuadre', 'warn', `${aspectLabel}; se espera ${slot.aspectHint} (≈ ${minAspect}–${maxAspect})`);
            } else {
                pushCheck(checks, 'encuadre', 'Encuadre', 'ok', `${aspectLabel}; ${slot.aspectHint}`);
            }
        } else {
            pushCheck(checks, 'encuadre', 'Encuadre', 'ok', `${aspectLabel}; sin encuadre estándar para este slot`);
        }
    } else {
        pushCheck(checks, 'resolucion', 'Resolución', 'skipped', 'No se pudo leer la resolución en este entorno');
        pushCheck(checks, 'encuadre', 'Encuadre', 'skipped', 'Sin datos de resolución');
    }

    // 7. Calidad (exposición/contraste/nitidez) — bloquea solo exposición extrema
    const qualityResult = evaluateQuality(quality);
    if (!qualityResult.available) {
        pushCheck(checks, 'iluminacion', 'Iluminación', 'skipped', 'Sin análisis automático de luz');
        pushCheck(checks, 'nitidez', 'Nitidez', 'skipped', 'Sin análisis automático de nitidez');
    } else {
        qualityResult.errors.forEach((item) => addError(item.code, item.message));
        qualityResult.warnings.forEach((item) => addWarning(item.code, item.message));
        const lightProblems = [
            ...qualityResult.errors.filter((w) => ['too_dark', 'too_bright'].includes(w.code)),
            ...qualityResult.warnings.filter((w) => ['dark_photo', 'bright_photo', 'low_contrast'].includes(w.code)),
        ];
        const blur = qualityResult.warnings.filter((w) => w.code === 'blurry_photo');
        const lightDetail = `Brillo medio ${Math.round(quality.brightness)}/255 · contraste ${Math.round(quality.contrast)}`;
        pushCheck(
            checks,
            'iluminacion',
            'Iluminación',
            lightProblems.some((p) => ['too_dark', 'too_bright'].includes(p.code)) ? 'error' : lightProblems.length ? 'warn' : 'ok',
            lightProblems.length ? `${lightDetail} — revisar` : lightDetail
        );
        const sharpDetail = `Nitidez estimada ${Math.round(quality.sharpness)} (orientativa)`;
        pushCheck(checks, 'nitidez', 'Nitidez', blur.length ? 'warn' : 'ok', blur.length ? `${sharpDetail} — posible desenfoque` : sharpDetail);
    }

    return {
        ok: errors.length === 0,
        slotId: slot.id,
        slot,
        errors,
        warnings,
        checks,
        meta,
        dimensions: width > 0 && height > 0 ? { width, height } : null,
        quality: qualityResult.available ? quality : null,
        ahash: ahash || null,
    };
}

// Lee dimensiones y métricas de calidad en el navegador (best-effort).
export async function inspectDsdImageFile(file) {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
        return { supported: false, dimensions: null, quality: null, ahash: null, decodeError: false };
    }
    let bitmap;
    try {
        bitmap = await createImageBitmap(file);
    } catch {
        return { supported: true, dimensions: null, quality: null, ahash: null, decodeError: true };
    }
    try {
        const width = bitmap.width;
        const height = bitmap.height;
        let quality = null;
        let ahash = null;
        const maxSide = DSD_QUALITY_THRESHOLDS.sampleSide;
        const scale = Math.min(1, maxSide / Math.max(width || 1, height || 1));
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));
        try {
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
                ctx.drawImage(bitmap, 0, 0, w, h);
                const imageData = ctx.getImageData(0, 0, w, h);
                quality = computeDsdQualityMetrics(imageData.data, w, h);
                ahash = computeAHash(imageData.data, w, h);
            }
        } catch {
            quality = null; // el análisis de calidad es opcional; no bloquea
            ahash = null;
        }
        return { supported: true, dimensions: { width, height }, quality, ahash, decodeError: false };
    } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
}

// Orquestador asíncrono para el navegador: metadatos + firma + dimensiones + calidad.
export async function validateDsdFile(file, slotId = 'otra') {
    const slot = getDsdSlotOrDefault(slotId);
    if (!file) return validateDsdPhoto({ file: null, slotId: slot.id });

    const meta = inspectDsdFileMeta(file);
    // Si el archivo ya falla por tipo/tamaño/vacío, no gastamos lectura.
    if (!meta.isAllowed || meta.size <= 0 || meta.size > DSD_MAX_FILE_BYTES) {
        return validateDsdPhoto({ file, slotId: slot.id });
    }

    let magicValid;
    let magicError = false;
    try {
        const buffer = await file.slice(0, 256).arrayBuffer();
        magicValid = hasSafeFileSignature(new Uint8Array(buffer), meta.mimeType);
    } catch {
        magicError = true;
    }
    if (magicValid === false) {
        // Firma inválida: no intentamos decodificar.
        return validateDsdPhoto({ file, slotId: slot.id, magicValid: false, magicError: false });
    }

    const info = await inspectDsdImageFile(file);
    return validateDsdPhoto({
        file,
        slotId: slot.id,
        dimensions: info.dimensions,
        quality: info.quality,
        ahash: info.ahash,
        magicValid: magicError ? undefined : magicValid,
        magicError,
        decodeError: Boolean(info.decodeError),
    });
}

// Avisos no bloqueantes que dependen del proyecto: misma sesión y duplicados.
export function describeSessionMismatch(projectImages, candidateLastModified) {
    const candidate = Number(candidateLastModified);
    if (!Number.isFinite(candidate) || candidate <= 0) return null;
    const times = (Array.isArray(projectImages) ? projectImages : [])
        .filter((img) => img && Number.isFinite(Number(img.lastModified)) && Number(img.lastModified) > 0)
        .map((img) => Number(img.lastModified));
    if (!times.length) return null;
    const closest = Math.min(...times.map((t) => Math.abs(t - candidate)));
    if (closest <= DSD_QUALITY_THRESHOLDS.sessionMaxAgeMs) return null;
    return {
        code: 'session_mismatch',
        message: 'La fecha de esta foto difiere en más de 24 h de las otras fotos del proyecto; podría ser de otra sesión. Revisa que correspondan al mismo caso.',
    };
}

export function findDuplicateByAHash(projectImages, ahash) {
    if (!ahash) return null;
    const list = Array.isArray(projectImages) ? projectImages : [];
    for (const img of list) {
        if (!img || img.is_dsd || !img.ahash) continue;
        const distance = hammingDistanceHex(String(img.ahash), String(ahash));
        if (distance <= DSD_QUALITY_THRESHOLDS.duplicateHamming) return { image: img, distance };
    }
    return null;
}

// ---------------------------------------------------------------------------
// Resultado de la subida (contrato con uploadPatientImage)
// ---------------------------------------------------------------------------
export function describeUploadFailure(result) {
    const raw = String(result?.error || result?.message || '').trim();
    const code = String(result?.code || '').trim().toLowerCase();
    const text = normalizeText(`${raw} ${code}`);

    if (/consent/.test(text)) {
        return {
            ok: false,
            code: 'consent',
            message: raw || 'Falta el consentimiento de imágenes clínicas.',
            hint: 'Firma el consentimiento de imágenes en la pestaña Consentimientos y vuelve a intentarlo.',
        };
    }
    // OJO: no incluir 'storage' genérico: `storage_error` (RLS/red/413) no es
    // cupo agotado; solo los mensajes de cupo/cuota/espacio lo son.
    if (/cupo|cuota|almacenamiento|quota|espacio/.test(text)) {
        return {
            ok: false,
            code: 'quota',
            message: raw || 'La ficha alcanzó el cupo de almacenamiento (1 GB).',
            hint: 'Elimina archivos que no necesites o solicita ampliación de espacio.',
        };
    }
    if (/tipo|formato|magic|firma|no permitido|invalido|invalida|corrupt|bloquead|blocked/.test(text)) {
        return {
            ok: false,
            code: 'file_rejected',
            message: raw || 'El archivo no fue aceptado por el validador de seguridad.',
            hint: 'Exporta la foto como JPG, PNG o WEBP (máximo 25 MB) y vuelve a intentarlo.',
        };
    }
    if (/red|network|fetch|timeout|conexion|offline|failed to fetch/.test(text)) {
        return {
            ok: false,
            code: 'network',
            message: raw || 'No se pudo conectar con el almacenamiento.',
            hint: 'Revisa tu conexión a internet e inténtalo nuevamente.',
        };
    }
    return {
        ok: false,
        code: code || 'upload_failed',
        message: raw || 'No se pudo subir la foto a la ficha del paciente.',
        hint: 'Si el problema continúa, revisa tu conexión o inténtalo más tarde.',
    };
}

// Interpreta lo que devuelve `handleImageUpload`. Soporta el contrato nuevo
// ({ ok, entry, error, code }), una entrada directa (compatibilidad) y el caso
// en que el wrapper no devuelve nada (antes fallaba en silencio).
export function interpretUploadResult(result) {
    if (result && typeof result === 'object') {
        if (result.ok === true) return { ok: true, entry: result.entry || null, code: result.code || 'uploaded' };
        if (result.ok === false) return describeUploadFailure(result);
        if (result.url || result.path) return { ok: true, entry: result, code: 'uploaded' };
    }
    return {
        ok: false,
        code: 'no_result',
        message: 'No se recibió confirmación de la subida.',
        hint: 'Revisa la galería del paciente; si la foto no aparece, vuelve a intentarlo.',
    };
}

// ---------------------------------------------------------------------------
// Metadata de proyecto / slots
// ---------------------------------------------------------------------------
export function applySlotToImage(img, slotId) {
    const slot = getDsdSlotOrDefault(slotId);
    const customLabel = img?.label && !suggestSlotFromName(img.label) ? img.label : '';
    const label = slot.id === 'otra' && customLabel ? customLabel : slot.label;
    return {
        ...img,
        dsdSlot: slot.id,
        slot: slot.id,
        label,
        source: img?.source || 'dsd',
    };
}

// Prepara la entrada recién subida para la ficha: fotos fuente van a
// 'Fotos Clínicas' con categoría DSD; nunca pisa un diseño guardado.
export function prepareDsdEntry(entry, slotId) {
    const base = {
        ...entry,
        category: DSD_CATEGORY,
        folder: DSD_UPLOAD_FOLDER,
    };
    return applySlotToImage(base, slotId);
}

export function sameImageEntry(a, b) {
    if (!a || !b) return false;
    if (a.id !== undefined && a.id !== null && b.id !== undefined && b.id !== null && String(a.id) === String(b.id)) return true;
    if (a.path && b.path && a.path === b.path) return true;
    return false;
}

// Inserta/actualiza una imagen en el proyecto DSD. Si el slot es estándar
// (distinto de 'otra'), reemplaza la referencia que ya ocupaba ese slot: la
// foto anterior NO se borra de la galería clínica, solo sale del proyecto.
export function mergeEntryIntoProject(projectImages, entry, slotId, { replaceSlot = true } = {}) {
    const slot = getDsdSlotOrDefault(slotId);
    const target = applySlotToImage(entry, slot.id);
    const list = Array.isArray(projectImages) ? projectImages : [];
    const out = [];
    let inserted = false;
    for (const img of list) {
        if (sameImageEntry(img, target)) {
            if (!inserted) { out.push(target); inserted = true; }
            continue;
        }
        if (replaceSlot && slot.id !== 'otra' && resolveImageSlot(img) === slot.id) continue;
        out.push(img);
    }
    if (!inserted) out.push(target);
    return out;
}

// Reasigna el slot de una imagen que YA está en el proyecto. Si otro ocupaba
// ese slot, se mueve a 'otra' (no se borra del proyecto ni de la galería).
export function assignSlotToProjectImage(projectImages, imgId, slotId) {
    const slot = getDsdSlotOrDefault(slotId);
    const list = Array.isArray(projectImages) ? projectImages : [];
    const idx = list.findIndex((img) => String(img?.id) === String(imgId));
    if (idx < 0) return list;
    return list.map((img, i) => {
        if (i === idx) return applySlotToImage(img, slot.id);
        if (slot.id !== 'otra' && resolveImageSlot(img) === slot.id) {
            return { ...img, dsdSlot: 'otra', slot: 'otra', label: 'Otra foto' };
        }
        return img;
    });
}

export function slotCoverage(projectImages) {
    const valid = (Array.isArray(projectImages) ? projectImages : []).filter((img) => img && (img.url || img.path));
    const bySlot = {};
    DSD_SLOTS.forEach((slot) => { bySlot[slot.id] = []; });
    valid.forEach((img) => {
        const slotId = resolveImageSlot(img);
        bySlot[slotId].push(img);
    });
    const summarize = (requirement) => {
        const slots = DSD_SLOTS.filter((slot) => slot.requirement === requirement);
        const filledSlots = slots.filter((slot) => bySlot[slot.id].length > 0);
        return {
            total: slots.length,
            filled: filledSlots.length,
            missing: slots.filter((slot) => bySlot[slot.id].length === 0).map((slot) => ({ id: slot.id, label: slot.label })),
        };
    };
    return {
        total: valid.length,
        required: summarize('required'),
        recommended: summarize('recommended'),
        optional: summarize('optional'),
        bySlot,
    };
}

// Fallback si el wrapper no devolviera `entry`: busca la imagen recién
// agregada por nombre base en la ficha actual.
export function findUploadedImageEntry(images, file) {
    const list = Array.isArray(images) ? images : [];
    const baseName = (name) => normalizeText(String(name || '').replace(/\.[a-z0-9]+$/i, ''));
    const wanted = baseName(file?.name);
    for (let i = list.length - 1; i >= 0; i--) {
        const img = list[i];
        if (!img || img.is_dsd) continue;
        if (wanted && baseName(img.name) === wanted) return img;
        if (img.name && file?.name && img.name === file.name) return img;
    }
    return null;
}

// ---------------------------------------------------------------------------
// Carga de imágenes del estudio/asistente (bucket privado)
// ---------------------------------------------------------------------------
export function extractPatientImagesPath(url) {
    if (!url || typeof url !== 'string') return null;
    const match = url.match(/\/patient-images\/([^?#]+)/);
    if (!match) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return match[1];
    }
}

// Resuelve la URL a descargar para una foto DSD. Con Supabase y un path real
// (p. ej. 'pacienteId/DSD_123.png') firma la ruta completa; antes se hacía
// download(imageUrl.split('/').pop()) y se perdía el prefijo del paciente.
export async function resolveDsdImageSource({ imageUrl, imagePath, supabase } = {}) {
    let url = imageUrl || '';
    let storagePath = imagePath || null;
    let signedUrl = null;
    let usedStorage = false;
    if (supabase && url) {
        if (!storagePath && url.includes('supabase.co')) storagePath = extractPatientImagesPath(url);
        if (storagePath) {
            const { data, error } = await supabase.storage
                .from('patient-images')
                .createSignedUrl(storagePath, 300);
            if (error || !data?.signedUrl) {
                throw new Error('No se pudo firmar el acceso a la foto. Verifica tu sesión e inténtalo de nuevo.');
            }
            url = data.signedUrl;
            signedUrl = data.signedUrl;
            usedStorage = true;
        }
    }
    if (!url) throw new Error('La imagen no tiene una ruta o URL válida.');
    return { url, storagePath, signedUrl, usedStorage };
}

// Descarga + decodifica la foto para el canvas. Devuelve un HTMLImageElement
// ya cargado y revoca el objectURL temporal (no la URL remota/firmada).
export async function loadDsdImage({ imageUrl, imagePath, supabase, signal } = {}) {
    const { url } = await resolveDsdImageSource({ imageUrl, imagePath, supabase });
    let response;
    try {
        // La URL firmada de Storage no necesita cookies y Storage responde
        // `Access-Control-Allow-Origin: *`: enviar credenciales cross-origin
        // hace que Chrome bloquee la respuesta por CORS (TypeError: Failed
        // to fetch). Esa era la causa raíz de "no se pudo cargar la foto".
        response = await fetch(url, { signal });
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new Error('No se pudo descargar la foto. Revisa tu conexión e inténtalo de nuevo.');
    }
    if (!response.ok) throw new Error(`No se pudo descargar la foto (HTTP ${response.status}).`);
    const blob = await response.blob();
    if (!blob || !blob.size) throw new Error('La foto llegó vacía; vuelve a subirla.');
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Image === 'undefined') {
        throw new Error('Este entorno no puede mostrar imágenes.');
    }
    const objectURL = URL.createObjectURL(blob);
    try {
        return await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('El navegador no pudo decodificar la foto. Prueba con una imagen JPG, PNG o WEBP.'));
            img.src = objectURL;
        });
    } finally {
        URL.revokeObjectURL(objectURL);
    }
}

// ---------------------------------------------------------------------------
// Guardado del diseño final (PNG con marca de simulación) en la ficha
// ---------------------------------------------------------------------------
// Helper compartido para que cualquier punto de entrada (DSDTab o la galería)
// guarde el diseño de forma real y consistente. NO decide cuándo guardar:
// el llamador debe pedir confirmación explícita antes (el flujo histórico
// desde la galería anunciaba "Diseño guardado" sin subir nada).
export function dataUrlToBlob(dataUrl) {
    const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(String(dataUrl || ''));
    if (!match) throw new Error('El diseño no tiene un formato de imagen válido.');
    const mimeType = match[1] || 'image/png';
    if (!match[2]) return new Blob([decodeURIComponent(match[3])], { type: mimeType });
    const binary = atob(match[3]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mimeType });
}

export async function saveDsdDesignToGallery({
    supabase,
    selectedPatientId,
    patient,
    savePatientData,
    dataUrl,
    projectImages = [],
    currentImageId = null,
    labels = [],
    bucket = 'patient-images',
    folder = DSD_DESIGN_FOLDER,
    category = DSD_CATEGORY,
    now = Date.now(),
    // Proyecto DSD completo y versionado (opcional). Si no viene, se usa el
    // formato legado de 3 claves (compatibilidad con llamadores existentes).
    dsdProject = null,
} = {}) {
    if (!supabase) return { ok: false, error: 'Supabase no está disponible', code: 'no_storage' };
    if (!selectedPatientId || typeof savePatientData !== 'function') {
        return { ok: false, error: 'No hay un paciente activo para guardar el diseño.', code: 'no_patient' };
    }
    if (!dataUrl) return { ok: false, error: 'No hay diseño para guardar.', code: 'empty_design' };
    try {
        const blob = dataUrlToBlob(dataUrl);
        if (!blob || !blob.size) throw new Error('No se pudo preparar el PNG del diseño.');
        const fileName = `DSD_${now}.png`;
        const filePath = `${selectedPatientId}/${fileName}`;
        const { error: uploadError } = await supabase.storage
            .from(bucket)
            .upload(filePath, blob, {
                contentType: 'image/png',
                upsert: false,
                cacheControl: '3600',
            });
        if (uploadError) throw uploadError;

        const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(filePath);
        if (!urlData || !urlData.publicUrl) throw new Error('No se pudo obtener la URL pública de la imagen');

        const newImage = {
            id: `img_${now}`,
            url: urlData.publicUrl,
            name: fileName,
            date: new Date(now).toISOString(),
            folder,
            category,
            path: filePath,
            size: blob.size,
            mimeType: 'image/png',
            is_dsd: true,
            is_sync: false,
        };
        const base = patient || {};
        const nextPatient = {
            ...base,
            images: [newImage, ...(Array.isArray(base.images) ? base.images : [])],
            files: [newImage, ...(Array.isArray(base.files) ? base.files : [])],
            dsdProject: dsdProject && typeof dsdProject === 'object'
                ? { ...dsdProject, updatedAt: new Date(now).toISOString() }
                : {
                    projectImages: Array.isArray(projectImages) ? projectImages : [],
                    currentImageId: currentImageId ?? null,
                    labels: Array.isArray(labels) ? labels : [],
                    updatedAt: new Date(now).toISOString(),
                },
        };
        await savePatientData(selectedPatientId, nextPatient);
        return { ok: true, entry: newImage, patient: nextPatient };
    } catch (error) {
        return {
            ok: false,
            error: error?.message || 'Error desconocido',
            code: error?.code || 'save_failed',
        };
    }
}

export function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
