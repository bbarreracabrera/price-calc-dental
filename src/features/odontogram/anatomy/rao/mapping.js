import { isValidFdiTooth } from '../../../../utils/dentalFdi.js';

// Plantillas oclusales disponibles en RAO measured (posiciones posteriores).
const OCCLUSAL_BASES = new Set([14, 15, 16, 17, 18, 34, 35, 36, 37, 38, 54, 55, 74, 75]);

// Traduce una pieza FDI a la plantilla RAO `measured` y si debe espejarse.
// - Permanentes: 11-18 usan plantillas 11-18; 21-28 espejan 11-18.
//   31-38 usan 31-38; 41-48 espejan 31-38.
// - Temporales: 51-55 y 71-75 propias; 61-65 y 81-85 espejan 51-55 / 71-75.
// Devuelve null si la pieza no es FDI válida o no hay plantilla.
export function resolveRaoTemplate(fdi) {
    const n = Number(fdi);
    if (!Number.isInteger(n) || !(isValidFdiTooth(n, 'adulto') || isValidFdiTooth(n, 'pediatrico'))) return null;
    const quadrant = Math.floor(n / 10);
    const position = n % 10;
    let base = null;
    let mirror = false;
    if (quadrant === 1) base = 10 + position;
    else if (quadrant === 2) { base = 10 + position; mirror = true; }
    else if (quadrant === 3) base = 30 + position;
    else if (quadrant === 4) { base = 30 + position; mirror = true; }
    else if (quadrant === 5) base = 50 + position;
    else if (quadrant === 6) { base = 50 + position; mirror = true; }
    else if (quadrant === 7) base = 70 + position;
    else if (quadrant === 8) { base = 70 + position; mirror = true; }
    if (base === null) return null;
    return {
        fdi: n,
        template: String(base),
        occlusalTemplate: OCCLUSAL_BASES.has(base) ? `${base}_occl` : null,
        mirror,
        dentition: quadrant <= 4 ? 'permanente' : 'temporal',
    };
}
