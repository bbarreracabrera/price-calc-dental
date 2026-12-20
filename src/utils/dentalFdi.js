// Piezas FDI válidas por dentición. Antes la voz usaba rangos numéricos
// (11..48) y aceptaba piezas inexistentes como 19, 20, 29, 30, 39, 40.
export const ADULT_FDI = new Set([
    11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28,
    31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48,
]);
export const PRIMARY_FDI = new Set([
    51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 81, 82, 83, 84, 85,
]);

export function isValidFdiTooth(n, dentition = 'adulto') {
    const tooth = Number(n);
    if (dentition === 'pediatrico') return PRIMARY_FDI.has(tooth);
    if (dentition === 'adulto') return ADULT_FDI.has(tooth);
    return ADULT_FDI.has(tooth) || PRIMARY_FDI.has(tooth);
}
