/**
 * Motor de guías de proporciones para DSD 2D.
 *
 * Las proporciones estéticas son guías opcionales y editables: la evidencia
 * muestra que las fórmulas matemáticas (áurea, RED, PDI) no son universales.
 * El "ancho de referencia" es siempre el ancho del incisivo central en mm.
 */

/**
 * Guía RED (Recurrent Esthetic Dental): cada diente es más estrecho que el
 * anterior desde la línea media según una razón recurrente editable.
 *
 * @param {number} centralWidth - Ancho del incisivo central en mm
 * @param {number} recurrentRatio - Razón entre dientes consecutivos (guía)
 * @returns {object} Anchuras guía por tipo de diente
 */
export const calculateREDProportion = (centralWidth, recurrentRatio = 0.72) => {
    const ratio = Number(recurrentRatio);
    if (!Number.isFinite(centralWidth) || centralWidth <= 0 || !Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) {
        return {};
    }
    const widths = {};
    let width = centralWidth;
    for (const tooth of ['central', 'lateral', 'canine', 'premolar1', 'premolar2', 'molar1', 'molar2']) {
        widths[tooth] = { width };
        width *= ratio;
    }
    return widths;
};

/**
 * Guía de proporción áurea: central:lateral = lateral:canino = 1,618.
 * Los molares se derivan con la misma razón como referencia decreciente.
 * No es una regla universal ni una predicción del resultado clínico.
 *
 * @param {number} centralWidth - Ancho del incisivo central en mm
 * @returns {object} Proporciones calculadas
 */
export const calculateGoldenProportion = (centralWidth) => {
    const phi = 1.618;
    const canine = centralWidth / phi / phi;
    const premolar1 = canine / phi;
    const premolar2 = premolar1 / phi;
    const molar1 = premolar2 / phi;
    const molar2 = molar1 / phi;
    return {
        central: { width: centralWidth },
        lateral: { width: centralWidth / phi },
        canine: { width: canine },
        premolar1: { width: premolar1 },
        premolar2: { width: premolar2 },
        molar1: { width: molar1 },
        molar2: { width: molar2 }
    };
};

/**
 * Rejilla de Mondelli: solo ubica líneas guía visuales; no mide al paciente.
 */
export const calculateMondelliGrid = (canineToCanineWidth, imageHeight) => {
    return {
        canineToCanineWidth,
        toothHeight: imageHeight * 0.25,
        gingivalHeight: imageHeight * 0.15,
        lines: {
            interpupillary: imageHeight * 0.25,
            commissural: imageHeight * 0.65,
            incisal: imageHeight * 0.70,
            gingival: imageHeight * 0.75
        }
    };
};

/**
 * Proporción Dentaria Individual (guía): alto = ancho / ratio.
 * @param {number} toothWidth - Ancho del diente en mm
 * @param {number} pdiRatio - Ratio ancho/alto (guía; típicamente 0.75–0.80)
 */
export const calculatePDI = (toothWidth, pdiRatio = 0.78) => {
    const ratio = Number(pdiRatio);
    if (!Number.isFinite(toothWidth) || toothWidth <= 0 || !Number.isFinite(ratio) || ratio <= 0) {
        return { width: toothWidth, height: 0, ratio, description: '' };
    }
    return {
        width: toothWidth,
        height: toothWidth / ratio,
        ratio,
        description: `${Math.round(ratio * 100)}% - ${getPDIDescription(ratio)}`
    };
};

const getPDIDescription = (ratio) => {
    if (ratio < 0.70) return 'Muy ancho';
    if (ratio < 0.75) return 'Ancho';
    if (ratio < 0.80) return 'Referencia';
    if (ratio < 0.85) return 'Estrecho';
    return 'Muy estrecho';
};

/**
 * Guía de proporciones de Stephen Chu (central como referencia).
 * Es una guía editable, no una regla clínica universal.
 */
export const calculateChuProportion = (upperCentralWidth) => {
    return {
        upper: {
            central: { width: upperCentralWidth },
            lateral: { width: upperCentralWidth * 0.85 },
            canine: { width: upperCentralWidth * 0.88 },
            premolar1: { width: upperCentralWidth * 0.80 },
            premolar2: { width: upperCentralWidth * 0.75 },
            molar1: { width: upperCentralWidth * 0.72 },
            molar2: { width: upperCentralWidth * 0.68 }
        },
        lower: {
            central: { width: upperCentralWidth * 0.75 },
            lateral: { width: upperCentralWidth * 0.80 },
            canine: { width: upperCentralWidth * 0.82 },
            premolar1: { width: upperCentralWidth * 0.78 },
            premolar2: { width: upperCentralWidth * 0.73 },
            molar1: { width: upperCentralWidth * 0.70 },
            molar2: { width: upperCentralWidth * 0.66 }
        }
    };
};

/**
 * Curva de sonrisa guía (sinusoide). En canvas Y crece hacia abajo, por lo
 * que el centro debe quedar más abajo que las comisuras (arco consonante);
 * antes se restaba y podía quedar invertida. No está anclada a bordes
 * incisales ni al labio inferior: es solo una referencia visual editable.
 */
export const calculateSmileCurve = (imageWidth, imageHeight, smileCurveIntensity = 0.5, commissuralY = 0.65) => {
    const points = [];
    const curveY = imageHeight * commissuralY;
    const curveAmplitude = imageHeight * 0.15 * smileCurveIntensity;
    for (let x = 0; x <= imageWidth; x += 10) {
        const normalizedX = imageWidth > 0 ? x / imageWidth : 0;
        const y = curveY + Math.sin(normalizedX * Math.PI) * curveAmplitude;
        points.push({ x, y });
    }
    return points;
};

/**
 * Calcula cajas dentales guía para visualización.
 * @param {object} params
 * @param {number} params.referenceWidth - Ancho del incisivo central (mm)
 * @param {number} [params.redRatio=0.72] - Razón recurrente guía RED/PDI
 * @param {number} [params.pdiRatio=0.78] - Ratio ancho/alto guía PDI
 */
export const calculateToothBoxes = (params) => {
    const {
        midlineX,
        toothStartY,
        toothHeight,
        proportionTheory = 'RED',
        referenceWidth = 8,
        pixelPerMM = 10,
        pdiRatio = 0.78,
        redRatio = 0.72
    } = params;

    let proportions = {};
    switch (proportionTheory) {
        case 'GOLDEN':
            proportions = calculateGoldenProportion(referenceWidth);
            break;
        case 'CHU':
            proportions = calculateChuProportion(referenceWidth).upper;
            break;
        case 'PDI':
            proportions = calculateREDProportion(referenceWidth, redRatio);
            break;
        case 'RED':
        default:
            proportions = calculateREDProportion(referenceWidth, redRatio);
            break;
    }

    const teeth = [
        { id: 11, name: 'Central', side: 'left', proportion: 'central' },
        { id: 12, name: 'Lateral', side: 'left', proportion: 'lateral' },
        { id: 13, name: 'Canino', side: 'left', proportion: 'canine' },
        { id: 14, name: 'Premolar 1', side: 'left', proportion: 'premolar1' },
        { id: 15, name: 'Premolar 2', side: 'left', proportion: 'premolar2' },
        { id: 16, name: 'Molar 1', side: 'left', proportion: 'molar1' },
        { id: 17, name: 'Molar 2', side: 'left', proportion: 'molar2' },
        { id: 18, name: 'Molar 3', side: 'left', proportion: 'molar2' },
        { id: 21, name: 'Central', side: 'right', proportion: 'central' },
        { id: 22, name: 'Lateral', side: 'right', proportion: 'lateral' },
        { id: 23, name: 'Canino', side: 'right', proportion: 'canine' },
        { id: 24, name: 'Premolar 1', side: 'right', proportion: 'premolar1' },
        { id: 25, name: 'Premolar 2', side: 'right', proportion: 'premolar2' },
        { id: 26, name: 'Molar 1', side: 'right', proportion: 'molar1' },
        { id: 27, name: 'Molar 2', side: 'right', proportion: 'molar2' }
    ];

    const boxes = [];
    const computeDims = (tooth) => {
        const proportion = proportions[tooth.proportion];
        if (!proportion) return null;
        const toothWidthMM = proportion.width;
        if (!Number.isFinite(toothWidthMM) || toothWidthMM <= 0) return null;
        const toothWidthPx = toothWidthMM * pixelPerMM;
        const boxHeightPx = proportionTheory === 'PDI'
            ? calculatePDI(toothWidthMM, pdiRatio).height * pixelPerMM
            : toothHeight;
        return { toothWidthPx, boxHeightPx };
    };

    let currentX = midlineX;
    for (const tooth of teeth.filter(t => t.side === 'right')) {
        const dims = computeDims(tooth);
        if (!dims) continue;
        boxes.push({ id: tooth.id, name: tooth.name, x: currentX, y: toothStartY, width: dims.toothWidthPx, height: dims.boxHeightPx, side: 'right' });
        currentX += dims.toothWidthPx;
    }

    currentX = midlineX;
    for (const tooth of teeth.filter(t => t.side === 'left')) {
        const dims = computeDims(tooth);
        if (!dims) continue;
        currentX -= dims.toothWidthPx;
        boxes.push({ id: tooth.id, name: tooth.name, x: currentX, y: toothStartY, width: dims.toothWidthPx, height: dims.boxHeightPx, side: 'left' });
    }

    return boxes;
};

/**
 * Resumen de la guía activa para la presentación. Usa lenguaje neutral y
 * recuerda que es una referencia editable, no una predicción del resultado.
 */
export const generateProportionReport = (params) => {
    const { proportionTheory } = params;
    const report = { theory: proportionTheory, description: '', advantages: [], clinical_use: '' };
    switch (proportionTheory) {
        case 'GOLDEN':
            report.description = 'Guía de proporción áurea (1,618)';
            report.advantages = ['Referencia matemática opcional', 'Punto de partida visual editable'];
            report.clinical_use = 'Guía opcional; las proporciones áureas no son universales ni predicen el resultado clínico.';
            break;
        case 'RED':
            report.description = 'Guía RED (proporción recurrente)';
            report.advantages = ['Referencia de proporciones recurrentes', 'Ajustable según el caso'];
            report.clinical_use = 'Guía opcional; la proporción estética varía entre pacientes y debe validarse clínicamente.';
            break;
        case 'CHU':
            report.description = 'Guía de proporciones de Stephen Chu';
            report.advantages = ['Referencia rápida de proporciones', 'Base editable para el diseño'];
            report.clinical_use = 'Guía opcional de comunicación; validar con el caso clínico.';
            break;
        case 'PDI':
            report.description = 'Proporción Dentaria Individual (guía 75–80%)';
            report.advantages = ['Referencia individual de ancho/alto', 'Permite ajustar cada diente'];
            report.clinical_use = 'Guía opcional; no sustituye la evaluación clínica ni predice el resultado.';
            break;
        default:
            report.description = 'Guía de proporciones';
            report.clinical_use = 'Guía opcional editable; no sustituye la evaluación clínica.';
    }
    return report;
};
