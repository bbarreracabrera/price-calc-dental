// Fechas de calendario (YYYY-MM-DD) interpretadas en hora local de Chile.
// new Date('2026-12-20') se interpreta UTC y en America/Santiago muestra 19.
export function parseLocalDate(value) {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    const s = String(value).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
}

export function toLocalDateKey(value) {
    const d = parseLocalDate(value);
    if (!d) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

export function formatDateCL(value, options = { day: '2-digit', month: 'short', year: 'numeric' }) {
    const d = parseLocalDate(value);
    return d ? d.toLocaleDateString('es-CL', options) : String(value ?? '');
}
