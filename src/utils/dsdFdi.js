// Mapeo explícito FDI -> tipo de forma dental (silueta DSD).
// Evita los rangos numéricos antiguos (12–22 como central, etc.).
export const TOOTH_SHAPE_BY_FDI = {
    11: 'central', 12: 'lateral', 13: 'canine', 14: 'premolar', 15: 'premolar', 16: 'molar', 17: 'molar', 18: 'molar',
    21: 'central', 22: 'lateral', 23: 'canine', 24: 'premolar', 25: 'premolar', 26: 'molar', 27: 'molar', 28: 'molar',
};

export const getToothShapeType = (fdi) => TOOTH_SHAPE_BY_FDI[Number(fdi)] || 'central';
