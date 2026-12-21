// src/utils/dsdCalibration.js
// Calibración fotográfica real (mm/px) para DSD 2D.
//
// Una foto frontal 2D no tiene escala absoluta: sin un objeto de longitud
// conocida en el mismo plano que los dientes, cualquier medida en píxeles es
// arbitraria. Este módulo implementa la calibración por referencia conocida
// que usa la literatura DSD:
//
// 1. `reference_line`: el dentista dibuja una línea sobre una referencia
//    física de longitud conocida (regla milimetrada, contraster, etc.).
//    - Regla calibrada en imágenes: error 0,07–0,26 mm lineal (Kimoto &
//      Garrett 2006, J Oral Rehabil, DOI 10.1111/j.1365-2842.2006.01663.x).
//    - DSLR/smartphone a ≥ 24 cm vs escaneo: medidas lineales no difieren;
//      distorsión despreciable con fines documentales (Moussa et al. 2021,
//      BioMed Res Int, DOI 10.1155/2021/3910291).
//    - Protocolo DSD: cámara a ~1 m para limitar distorsión (Coachman &
//      Yoshinaga, DSD Video & Photo Protocol).
// 2. `incisor`: el propio incisivo central con valor medido clínicamente
//    (caliper al 0,1 mm; el flujo DSD clásico mide el central en el modelo
//    y transfiere la medida para calibrar la regla digital — Nouh et al.
//    2021, J Orthod Sci, DOI 10.4103/jos.jos_79_20; Souza et al. 2017;
//    J Esthet Restor Dent 2015, DOI 10.2341/13-295-s: 10,5 mm × 8 mm).
// 3. `average` (fallback): altura promedio del incisivo central superior
//    cuando no hay referencia en la foto. Medias poblacionales 10,2–10,4 mm
//    (Radia et al. 2016: 10,28 mm, DOI 10.1016/j.prosdent.2015.10.019;
//    Hossain et al. 2013: 10,37 mm, DE 0,90, DOI 10.3329/updcj.v2i1.13954;
//    Orozco-Varo et al. 2015: 10,23 mm, DOI 10.1016/j.prosdent.2014.11.006).
//
// Incertidumbre mostrada (±X% según método): ver docs/RESEARCH-DSD-CALIBRACION.md
// §2. Es una banda de comunicación orientada por la literatura, no un
// intervalo de confianza estadístico ni una garantía.
//
// Todas las funciones son puras (sin DOM) para poder probarlas en Node.

// Altura promedio del incisivo central superior usada como fallback cuando
// no hay referencia calibrada en la foto (10,4 mm; ver papers arriba).
export const DSD_DEFAULT_INCISOR_HEIGHT_MM = 10.4;

// Incertidumbre por método (fracción relativa, ej. 0.03 = ±3%).
// - reference_line: regla/contraster con longitud conocida en el plano de la
//   foto; error dominante = línea dibujada + distorsión residual (~1–3%).
// - incisor: valor clínico preciso (0,1 mm) pero con error de transferencia
//   al plano fotográfico (<0,5 mm ≈ 5% en ~10 mm; Normando et al. 2011,
//   DOI 10.1093/ejo/cjq149; Pioterek et al. 2026, DOI 10.17219/dmp/205471).
// - average: variabilidad poblacional ±1 DE = 0,90/10,37 ≈ ±8,7% → ±9%
//   (Hossain et al. 2013).
export const DSD_CALIBRATION_UNCERTAINTY = {
    reference_line: 0.03,
    incisor: 0.05,
    average: 0.09,
};

export const DSD_CALIBRATION_METHODS = {
    reference_line: {
        id: 'reference_line',
        label: 'Referencia física (regla / contraster)',
        hint: 'Dibuja la línea sobre una referencia de longitud conocida y entra su medida en mm.',
        fallback: false,
    },
    incisor: {
        id: 'incisor',
        label: 'Incisivo central (valor ingresado)',
        hint: 'Dibuja la línea sobre el borde incisal-cervical del incisivo central y entra su altura real en mm.',
        fallback: false,
    },
    average: {
        id: 'average',
        label: 'Promedio poblacional (sin calibración de la foto)',
        hint: 'Se usa la altura promedio del incisivo central (10,4 mm). Las medidas son estimaciones.',
        fallback: true,
    },
};

const isPositiveFinite = (value) => Number.isFinite(value) && value > 0;

/**
 * Calcula la calibración (escala px/mm) desde una referencia de longitud
 * conocida dibujada en la foto.
 *
 * @param {object} params
 * @param {string} params.method - 'reference_line' | 'incisor' | 'average'
 * @param {number} params.knownLengthMm - Longitud real de la referencia (mm)
 * @param {number} params.referencePixels - Longitud de la línea dibujada (px)
 * @param {string|null} [params.imageId] - Foto a la que aplica
 * @returns {object|null} calibration { id, imageId, method, pixelsPerMM, mmPerPixel, knownLengthMm, referencePixels, uncertainty, createdAt }
 */
export const computeCalibration = ({ method, knownLengthMm, referencePixels, imageId = null } = {}) => {
    const methodId = DSD_CALIBRATION_METHODS[method] ? method : null;
    if (!methodId || methodId === 'average') return null;
    const mm = Number(knownLengthMm);
    const px = Number(referencePixels);
    if (!isPositiveFinite(mm) || mm < 1 || mm > 120) return null;
    if (!isPositiveFinite(px) || px < 1) return null;
    const pixelsPerMM = px / mm;
    return {
        id: `cal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        imageId: imageId ?? null,
        method: methodId,
        pixelsPerMM,
        mmPerPixel: mm / px,
        knownLengthMm: mm,
        referencePixels: px,
        uncertainty: DSD_CALIBRATION_UNCERTAINTY[methodId],
        createdAt: new Date().toISOString(),
    };
};

/**
 * Fallback determinista: escala a partir del promedio poblacional del
 * incisivo central (10,4 mm). NO es una calibración real de la foto: sirve
 * para no bloquear el flujo y debe mostrarse con aviso visible.
 *
 * @param {number} incisorPixels - Altura del incisivo dibujada/estimada (px)
 * @param {string|null} [imageId]
 */
export const buildFallbackCalibration = (incisorPixels, imageId = null) => {
    const px = Number(incisorPixels);
    if (!isPositiveFinite(px)) return null;
    return {
        id: `cal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        imageId: imageId ?? null,
        method: 'average',
        pixelsPerMM: px / DSD_DEFAULT_INCISOR_HEIGHT_MM,
        mmPerPixel: DSD_DEFAULT_INCISOR_HEIGHT_MM / px,
        knownLengthMm: DSD_DEFAULT_INCISOR_HEIGHT_MM,
        referencePixels: px,
        uncertainty: DSD_CALIBRATION_UNCERTAINTY.average,
        createdAt: new Date().toISOString(),
    };
};

/**
 * Adaptador de compatibilidad: normaliza una calibración guardada.
 * Acepta la forma nueva (objeto con method/pixelsPerMM) y la legada
 * (solo `pixelPerMM` o `pixelsPerMM` suelto, que en proyectos viejos
 * provenía del promedio de 10,4 mm).
 */
export const normalizeCalibration = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const scale = Number(raw.pixelsPerMM ?? raw.pixelPerMM);
    if (!isPositiveFinite(scale)) return null;
    const method = DSD_CALIBRATION_METHODS[raw.method] ? raw.method : 'average';
    const knownLengthMm = Number(raw.knownLengthMm);
    return {
        id: raw.id || `cal_legacy_${Math.random().toString(36).slice(2, 8)}`,
        imageId: raw.imageId ?? null,
        method,
        pixelsPerMM: scale,
        mmPerPixel: isPositiveFinite(Number(raw.mmPerPixel)) ? Number(raw.mmPerPixel) : 1 / scale,
        knownLengthMm: isPositiveFinite(knownLengthMm) ? knownLengthMm : DSD_DEFAULT_INCISOR_HEIGHT_MM,
        referencePixels: isPositiveFinite(Number(raw.referencePixels)) ? Number(raw.referencePixels) : null,
        uncertainty: DSD_CALIBRATION_UNCERTAINTY[method],
        createdAt: raw.createdAt || null,
    };
};

/** Convierte píxeles de la foto a mm reales según la calibración. */
export const pixelsToMm = (pixels, calibration) => {
    const px = Number(pixels);
    if (!isPositiveFinite(px) || !calibration || !isPositiveFinite(Number(calibration.pixelsPerMM))) return null;
    return px / Number(calibration.pixelsPerMM);
};

/** Convierte mm reales a píxeles de la foto según la calibración. */
export const mmToPixels = (mm, calibration) => {
    const value = Number(mm);
    if (!isPositiveFinite(value) || !calibration || !isPositiveFinite(Number(calibration.pixelsPerMM))) return null;
    return value * Number(calibration.pixelsPerMM);
};

/**
 * Banda de incertidumbre de una medida en mm: [mm × (1−u), mm × (1+u)].
 * Es una banda de comunicación orientada por la literatura (ver cabecera),
 * no un intervalo de confianza estadístico.
 */
export const uncertaintyBandMm = (mm, calibration) => {
    const value = Number(mm);
    const u = Number(calibration?.uncertainty);
    if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(u) || u < 0) return null;
    return {
        mm: value,
        uncertainty: u,
        uncertaintyPct: Math.round(u * 100),
        lowMm: value * (1 - u),
        highMm: value * (1 + u),
    };
};

/** Formatea una medida con su banda, ej. "10,4 mm (±9%: 9,5–11,3)". */
export const formatMmWithUncertainty = (mm, calibration) => {
    const band = uncertaintyBandMm(mm, calibration);
    if (!band) return null;
    const fmt = (n) => n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${fmt(band.mm)} mm (±${band.uncertaintyPct}%: ${fmt(band.lowMm)}–${fmt(band.highMm)})`;
};

/** Longitud en px de una línea de calibración (dos puntos del canvas). */
export const lineLengthPx = (start, end) => {
    if (!start || !end) return null;
    const dx = Number(end.x) - Number(start.x);
    const dy = Number(end.y) - Number(start.y);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    return Math.hypot(dx, dy);
};

/**
 * Descripción para la UI: escala, método e incertidumbre, y si hay que
 * mostrar aviso (método fallback).
 */
export const describeCalibration = (calibration) => {
    const cal = normalizeCalibration(calibration);
    if (!cal) {
        return {
            active: false,
            fallback: true,
            methodId: 'average',
            methodLabel: DSD_CALIBRATION_METHODS.average.label,
            scaleText: `${DSD_DEFAULT_INCISOR_HEIGHT_MM.toLocaleString('es-CL')} mm promedio (sin escala de la foto)`,
            uncertaintyPct: Math.round(DSD_CALIBRATION_UNCERTAINTY.average * 100),
            warning: `Sin calibración por referencia: las medidas usan ${String(DSD_DEFAULT_INCISOR_HEIGHT_MM).replace('.', ',')} mm promedio (±${Math.round(DSD_CALIBRATION_UNCERTAINTY.average * 100)}%). Calibra con regla, contraster o el incisivo central para medidas reales.`,
        };
    }
    const meta = DSD_CALIBRATION_METHODS[cal.method];
    return {
        active: true,
        fallback: Boolean(meta.fallback),
        methodId: cal.method,
        methodLabel: meta.label,
        scaleText: `${cal.pixelsPerMM.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} px/mm`,
        uncertaintyPct: Math.round(cal.uncertainty * 100),
        warning: meta.fallback
            ? `Calibración por promedio poblacional (±${Math.round(cal.uncertainty * 100)}%): las medidas son estimaciones, no medidas reales de la foto.`
            : null,
    };
};
