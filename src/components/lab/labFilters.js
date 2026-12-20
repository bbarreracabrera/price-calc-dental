// src/components/lab/labFilters.js
// ============================================================================
// FILTROS DEL KANBAN DEL LABORATORIO — helpers puros (fecha, estado, clínica)
// ----------------------------------------------------------------------------
// El kanban (LabDashboard) recibe jobs ya fusionados ({...fila, ...data}).
// Estos helpers no tocan React ni Supabase: filtran, ordenan opciones y
// calculan vencimiento con una noción LOCAL de "hoy" (Chile), no UTC.
// ============================================================================

export const LAB_STATUS_COLUMNS = [
    { id: 'recibido',   label: 'Nuevos / Recibidos' },
    { id: 'cad_cam',    label: 'Diseño & Fresado' },
    { id: 'ceramica',   label: 'Cerámica / Terminado' },
    { id: 'listo',      label: 'Control & Despacho' },
    { id: 'despachado', label: 'Despachado' },
];

export const LAB_STATUS_VALUES = LAB_STATUS_COLUMNS.map(c => c.id);

export const LAB_DATE_PRESETS = [
    { key: 'all',     label: 'Todas las fechas' },
    { key: 'overdue', label: 'Vencidas' },
    { key: 'today',   label: 'Entregan hoy' },
    { key: 'week',    label: 'Próximos 7 días' },
    { key: 'custom',  label: 'Rango de fechas…' },
];

export const DEFAULT_LAB_FILTERS = {
    status: 'all',
    clinic: 'all',
    date: 'all',
    from: '',
    to: '',
    search: '',
};

/**
 * Estado normalizado del trabajo. Mismos buckets que el kanban:
 * 'sent'/'enviado'/'received'/'recibido' o desconocido → 'recibido'.
 */
export function normalizeLabStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'cad_cam') return 'cad_cam';
    if (s === 'ceramica') return 'ceramica';
    if (s === 'listo') return 'listo';
    if (s === 'despachado') return 'despachado';
    return 'recibido';
}

export function labStatusLabel(status) {
    const id = normalizeLabStatus(status);
    return LAB_STATUS_COLUMNS.find(c => c.id === id)?.label || 'Nuevos / Recibidos';
}

/** 'YYYY-MM-DD' local para una fecha (Date o string ISO/fecha). */
export function localDateISO(value = new Date()) {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/** Fecha de entrega (expectedDate) normalizada a 'YYYY-MM-DD', o ''. */
export function labDueDate(job) {
    const raw = job?.expectedDate;
    if (!raw) return '';
    const s = String(raw);
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    return localDateISO(s);
}

function sumarDias(iso, dias) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() + dias);
    return localDateISO(dt);
}

/** Un trabajo está atrasado si su entrega prometida ya pasó y no se despachó. */
export function isLabJobLate(job, now = new Date()) {
    const due = labDueDate(job);
    if (!due) return false;
    if (normalizeLabStatus(job?.data?.status || job?.status) === 'despachado') return false;
    return due < localDateISO(now);
}

/**
 * Filtra los trabajos del kanban.
 * @param {Array} jobs
 * @param {object} filters  { status, clinic, date, from, to, search }
 * @param {Date|string|number} now  referencia para "hoy" (tests inyectan fecha)
 */
export function filterLabJobs(jobs, filters = {}, now = new Date()) {
    const f = { ...DEFAULT_LAB_FILTERS, ...filters };
    const hoy = localDateISO(now);
    const q = String(f.search || '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    return (Array.isArray(jobs) ? jobs : []).filter(job => {
        if (!job) return false;
        const estado = normalizeLabStatus(job?.data?.status || job?.status);

        if (f.status !== 'all' && estado !== f.status) return false;

        if (f.clinic !== 'all' && String(job.admin_email || '') !== String(f.clinic)) return false;

        if (f.date !== 'all') {
            const due = labDueDate(job);
            if (!due) return false;
            if (f.date === 'overdue') {
                if (!(due < hoy && estado !== 'despachado')) return false;
            } else if (f.date === 'today') {
                if (due !== hoy) return false;
            } else if (f.date === 'week') {
                if (due < hoy || due > sumarDias(hoy, 7)) return false;
            } else if (f.date === 'custom') {
                if (f.from && due < String(f.from)) return false;
                if (f.to && due > String(f.to)) return false;
            }
        }

        if (tokens.length) {
            const heno = [
                job.patientName,
                job.workType,
                job.tooth,
                job.labName,
                job.admin_email,
                job.shade,
                job.id,
            ].filter(Boolean).join(' ').toLowerCase();
            if (!tokens.every(t => heno.includes(t))) return false;
        }

        return true;
    });
}

/** Clínicas presentes en los trabajos (para el selector), ordenadas. */
export function getLabClinicOptions(jobs) {
    const set = new Set();
    for (const job of Array.isArray(jobs) ? jobs : []) {
        const email = job?.admin_email;
        if (email) set.add(String(email));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
}

/** Nº de filtros activos (para el botón "Limpiar"). */
export function countActiveLabFilters(filters = {}) {
    const f = { ...DEFAULT_LAB_FILTERS, ...filters };
    let n = 0;
    if (f.status !== 'all') n++;
    if (f.clinic !== 'all') n++;
    if (f.date !== 'all') n++;
    if (String(f.search || '').trim()) n++;
    return n;
}

/** Opciones de estado para el selector (incluye "Todos"). */
export function getLabStatusOptions() {
    return [{ id: 'all', label: 'Todos los estados' }, ...LAB_STATUS_COLUMNS.map(c => ({ id: c.id, label: c.label }))];
}
