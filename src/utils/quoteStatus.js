// src/utils/quoteStatus.js
// Ciclo de vida de un presupuesto (tanda B1).
//
// Un presupuesto nace 'propuesto' cuando se guarda el plan y avanza por
// aceptado → en curso → terminado (o queda anulado). Todo vive en el JSONB
// data del paciente: no hay columnas ni migraciones nuevas.
//
// Los presupuestos viejos guardan estados legacy ('en_proceso', 'pending',
// 'active'): quoteStatusKey los resuelve al catálogo nuevo sin reescribir
// datos existentes.

export const QUOTE_STATUS = [
    { key: 'propuesto', label: 'Propuesto', color: '#D9D2C7', ink: '#5E554E' },
    { key: 'aceptado',  label: 'Aceptado',  color: '#46523C', ink: '#FFFFFF' },
    { key: 'en_curso',  label: 'En curso',  color: '#D3A9A0', ink: '#241F1B' },
    { key: 'terminado', label: 'Terminado', color: '#5F7A61', ink: '#FFFFFF' },
    { key: 'anulado',   label: 'Anulado',   color: '#8A7F74', ink: '#FFFFFF' },
];

// Estados legacy y alias que pueden venir de flujos anteriores del cotizador.
const LEGACY_MAP = {
    en_proceso: 'en_curso',
    pending: 'propuesto',
    active: 'aceptado',
    completed: 'terminado',
    terminado: 'terminado',
    cancelled: 'anulado',
    cancelado: 'anulado',
    propuesto: 'propuesto',
    aceptado: 'aceptado',
    en_curso: 'en_curso',
    anulado: 'anulado',
};

const STATUS_BY_KEY = QUOTE_STATUS.reduce((acc, s) => { acc[s.key] = s; return acc; }, {});

/**
 * Resuelve el estado normalizado de un presupuesto.
 * Acepta el estado crudo (string) y devuelve la clave del catálogo QUOTE_STATUS.
 * Desconocido → 'propuesto' (estado inicial).
 */
export function quoteStatusKey(status) {
    const raw = String(status || '').trim().toLowerCase();
    if (!raw) return 'propuesto';
    return LEGACY_MAP[raw] || (STATUS_BY_KEY[raw] ? raw : 'propuesto');
}

/** Devuelve la entrada completa { key, label, color, ink } de un estado. */
export function getQuoteStatus(status) {
    return STATUS_BY_KEY[quoteStatusKey(status)] || STATUS_BY_KEY.propuesto;
}

/**
 * ¿El presupuesto sigue vivo? Propuesto, aceptado y en curso cuentan como
 * activos (incluyendo sus equivalentes legacy en_proceso / pending / active).
 * Terminado y anulado salen del pipeline.
 */
export function isQuoteActiva(q) {
    const key = quoteStatusKey(q?.status);
    return key === 'propuesto' || key === 'aceptado' || key === 'en_curso';
}

/**
 * Valida pieza(s) FDI.
 *
 * Acepta una pieza suelta ("16", 16, notación decimal "1.6") o varias
 * separadas por coma ("16, 24" / "1.6, 2.4"). Rangos: adulto 11-48,
 * temporal 51-85. La notación de cuadrante "1.6" se normaliza a FDI 16.
 *
 * Devuelve { valid, error, tooth, teeth }:
 *  - tooth: string tal cual normalizado para mostrar ("16" o "16, 24")
 *  - teeth: array de códigos FDI normalizados (["16","24"])
 *  - vacío es válido (la pieza es opcional).
 */
export function validarPiezasFDI(input) {
    const crudo = String(input ?? '').trim();
    if (!crudo) return { valid: true, error: null, tooth: '', teeth: [] };

    const tokens = crudo.split(/[,;]/).map(t => t.trim()).filter(Boolean);
    if (tokens.length === 0) return { valid: true, error: null, tooth: '', teeth: [] };

    const enRangoAdulto = n => Number.isInteger(n) && n >= 11 && n <= 48;
    const enRangoTemporal = n => Number.isInteger(n) && n >= 51 && n <= 85;

    const teeth = [];
    for (const token of tokens) {
        let codigo = null;

        // Notación de cuadrante "q.t" (1.6 → 16, 5.4 → 54)
        const cuadrante = token.match(/^([1-8])[.,]([1-9])$/);
        if (cuadrante) {
            const q = Number(cuadrante[1]);
            const t = Number(cuadrante[2]);
            if (t >= 1 && t <= 8) {
                codigo = q * 10 + t;
                if (!(enRangoAdulto(codigo) || enRangoTemporal(codigo))) codigo = null;
            }
        }

        // FDI directo: 16, 24, 53...
        if (codigo === null) {
            const n = Number(token);
            if (Number.isInteger(n) && String(Math.abs(n)) === token.replace(/^[+]/, '')) {
                if (enRangoAdulto(n) || enRangoTemporal(n)) codigo = n;
            }
        }

        if (codigo === null) {
            return {
                valid: false,
                error: `Pieza FDI inválida: "${token}". Usa 11-48 (adulto), 51-85 (temporal) o cuadrante "1.6".`,
                tooth: '', teeth: [],
            };
        }
        teeth.push(String(codigo));
    }

    // Sin duplicados: "16, 16" se colapsa a una sola pieza.
    const unicas = [...new Set(teeth)];
    return { valid: true, error: null, tooth: unicas.join(', '), teeth: unicas };
}
