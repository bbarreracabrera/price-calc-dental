/**
 * Tanda 2 Shining Cloud Labs — Catálogo de trabajos del laboratorio
 * ================================================================
 * El catálogo vive dentro del tenant del lab (public.labs.data.catalog)
 * como una lista de ítems:
 *
 *   { id, nombre, categoria, material, precio, duracion_estimada_dias, notas }
 *
 * No requiere tabla nueva: la política "Directorio de labs para clínicas"
 * (migración 20261213100000) ya permite a la clínica leer labs.data, que es
 * donde vive el catálogo comercial que el lab publica.
 *
 * El arancel del portal invitado (lab_pricing / MyPricingTab) NO se toca:
 * ese flujo sigue siendo independiente.
 */

// Categorías del catálogo de trabajos (T2-1a)
export const CATALOGO_CATEGORIAS = [
    { id: 'corona',     label: 'Corona' },
    { id: 'bridge',     label: 'Bridge' },
    { id: 'protesis',   label: 'Prótesis' },
    { id: 'ortodoncia', label: 'Ortodoncia' },
    { id: 'otros',      label: 'Otros' },
];

export const categoriaLabel = (id) =>
    CATALOGO_CATEGORIAS.find(c => c.id === id)?.label || id;

// Fecha local YYYY-MM-DD (misma convención que getLocalDate)
const toIsoDate = (d) => {
    const tzoffset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzoffset).toISOString().split('T')[0];
};

// Fecha prometida sugerida: hoy + duracion_estimada_dias (T2-1c)
export const fechaSugerida = (dias) => {
    const d = new Date();
    d.setDate(d.getDate() + (parseInt(dias, 10) || 0));
    return toIsoDate(d);
};

// Normaliza un ítem del catálogo (defensivo frente a filas viejas a mano)
export const normalizeCatalogItem = (raw = {}) => ({
    id: raw.id || `cat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    nombre: (raw.nombre || '').trim(),
    categoria: CATALOGO_CATEGORIAS.some(c => c.id === raw.categoria) ? raw.categoria : 'otros',
    material: (raw.material || '').trim(),
    precio: Number(raw.precio) || 0,
    duracion_estimada_dias: Math.max(0, parseInt(raw.duracion_estimada_dias, 10) || 0),
    notas: (raw.notas || '').trim(),
});

// Formatea precio estilo CLP simple (sin decimales, separador de miles)
export const fmtPrecio = (n) => '$' + (Number(n) || 0).toLocaleString('es-CL');
