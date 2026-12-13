/**
 * Tanda 2 Shining Cloud Labs — Resumen (T2-2)
 * ===========================================
 * Dashboard del lab en LabShell: métricas reales desde lab_works del
 * laboratorio (lab_email = cuenta del lab enlazado):
 *
 *  - Trabajos por estado del mes (recibido → despachado).
 *  - Fechas prometidas de los próximos 7 días (atrasos destacados).
 *  - Producción del mes: suma de data.precio de trabajos entregados
 *    (listo / despachado). El precio lo guarda la clínica al autocompletar
 *    desde el catálogo del lab (T2-1c); trabajos sin precio no suman.
 *  - Top clínicas por volumen de trabajos.
 *  - Gráfico de barras SVG puro con la paleta boutique (sin librerías).
 *
 * El dashboard del portal invitado (LabDashboard.jsx) NO se toca.
 */
import React, { useEffect, useState, useMemo } from 'react';
import { LayoutDashboard, AlertCircle, Clock, CheckCircle2, Truck, MonitorPlay, PaintBucket, Building2, RefreshCcw, DollarSign } from 'lucide-react';

const ESTADOS = [
    { id: 'recibido',   label: 'Recibidos',   color: '#D3A9A0', icon: Clock },
    { id: 'cad_cam',    label: 'CAD/CAM',     color: '#D9A86C', icon: MonitorPlay },
    { id: 'ceramica',   label: 'Cerámica',    color: '#8A7F74', icon: PaintBucket },
    { id: 'listo',      label: 'Listos',      color: '#46523C', icon: CheckCircle2 },
    { id: 'despachado', label: 'Despachados', color: '#241F1B', icon: Truck },
];

// Normaliza estados legados ('sent'/'enviado') como LabDashboard.normalizeStatus
const normalizeStatus = (status) => {
    const valid = ['recibido', 'cad_cam', 'ceramica', 'listo', 'despachado'];
    return valid.includes(status) ? status : 'recibido';
};

const fmtFecha = (d) => (d ? String(d).split('-').reverse().join('/') : '—');
const fmtPrecio = (n) => '$' + (Number(n) || 0).toLocaleString('es-CL');

const toIsoDate = (d) => {
    const tz = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tz).toISOString().split('T')[0];
};

export default function LabResumenTab({ supabase, labEmail, labName }) {
    const [jobs, setJobs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [reloading, setReloading] = useState(false);

    // Tanda 1 patrón: la primera carga ocurre dentro del efecto (setState solo
    // tras el await, nunca sincrónico en el cuerpo del efecto).
    useEffect(() => {
        if (!labEmail) return;
        let cancelled = false;
        (async () => {
            const { data, error } = await supabase
                .from('lab_works')
                .select('id, admin_email, status, data, created_at')
                .eq('lab_email', labEmail)
                .is('deleted_at', null)
                .order('created_at', { ascending: false });
            if (cancelled) return;
            if (error) console.error('[LabResumen] error lab_works:', error.message);
            setJobs(data || []);
            setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [labEmail, supabase]);

    // Recarga manual (botón): setState sincrónico en handler es válido.
    const reload = async () => {
        if (!labEmail || reloading) return;
        setReloading(true);
        const { data, error } = await supabase
            .from('lab_works')
            .select('id, admin_email, status, data, created_at')
            .eq('lab_email', labEmail)
            .is('deleted_at', null)
            .order('created_at', { ascending: false });
        if (error) console.error('[LabResumen] error lab_works:', error.message);
        setJobs(data || []);
        setReloading(false);
    };

    const metrics = useMemo(() => {
        const hoy = toIsoDate(new Date());
        const mes = hoy.slice(0, 7);
        const en7 = new Date();
        en7.setDate(en7.getDate() + 7);
        const limite = toIsoDate(en7);

        const delMes = jobs.filter(j => (j.created_at || '').slice(0, 7) === mes);

        // 1. Trabajos por estado del mes
        const porEstado = {};
        ESTADOS.forEach(e => { porEstado[e.id] = 0; });
        delMes.forEach(j => { porEstado[normalizeStatus(j.status)]++; });

        // 2. Fechas prometidas próximos 7 días (y atrasos)
        const proximos = jobs
            .filter(j => {
                const exp = j.data?.expectedDate;
                const st = normalizeStatus(j.status);
                return exp && exp >= hoy && exp <= limite && st !== 'despachado';
            })
            .map(j => ({
                id: j.id,
                trabajo: j.data?.workType || 'Trabajo',
                paciente: j.data?.patientName || '',
                clinica: j.admin_email,
                expectedDate: j.data?.expectedDate,
            }))
            .sort((a, b) => (a.expectedDate < b.expectedDate ? -1 : 1))
            .slice(0, 8);

        const atrasados = jobs
            .filter(j => {
                const exp = j.data?.expectedDate;
                const st = normalizeStatus(j.status);
                return exp && exp < hoy && st !== 'listo' && st !== 'despachado';
            })
            .map(j => ({
                id: j.id,
                trabajo: j.data?.workType || 'Trabajo',
                paciente: j.data?.patientName || '',
                clinica: j.admin_email,
                expectedDate: j.data?.expectedDate,
            }))
            .sort((a, b) => (a.expectedDate < b.expectedDate ? -1 : 1))
            .slice(0, 8);

        // 3. Producción del mes: precios de trabajos entregados (listo/despachado)
        const produccionMes = delMes
            .filter(j => ['listo', 'despachado'].includes(normalizeStatus(j.status)))
            .reduce((acc, j) => acc + (Number(j.data?.precio) || 0), 0);

        // 4. Top clínicas por volumen (todos los tiempos, top 5)
        const porClinica = {};
        jobs.forEach(j => {
            if (!j.admin_email) return;
            porClinica[j.admin_email] = (porClinica[j.admin_email] || 0) + 1;
        });
        const topClinicas = Object.entries(porClinica)
            .map(([email, total]) => ({ email, total }))
            .sort((a, b) => b.total - a.total)
            .slice(0, 5);

        return { delMes, porEstado, proximos, atrasados, produccionMes, topClinicas };
    }, [jobs]);

    const maxBar = Math.max(1, ...ESTADOS.map(e => metrics.porEstado[e.id] || 0));

    if (loading && labEmail) {
        return (
            <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-10 text-center text-sm font-bold text-[#5E554E]">
                Calculando métricas del laboratorio…
            </div>
        );
    }

    return (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            {/* Encabezado con recarga */}
            <div className="flex items-center justify-between">
                <SectionTitle icon={<LayoutDashboard size={13} />} text={`Resumen · ${labName || 'Mi Laboratorio'}`} />
                <button
                    onClick={reload}
                    className="p-2 text-[#5E554E] hover:text-[#D3A9A0] hover:bg-[#D3A9A0]/10 rounded-[3px] transition-colors"
                    title="Recargar"
                >
                    <RefreshCcw size={14} className={reloading ? 'animate-spin' : ''} />
                </button>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Kpi label="Trabajos este mes" value={metrics.delMes.length} color="#241F1B" />
                <Kpi label="En proceso" value={metrics.delMes.filter(j => !['listo', 'despachado'].includes(normalizeStatus(j.status))).length} color="#9A6E2C" />
                <Kpi label="Atrasados" value={metrics.atrasados.length} color="#B92323" />
                <Kpi label="Producción del mes" value={fmtPrecio(metrics.produccionMes)} color="#46523C" small />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Gráfico de barras SVG puro: trabajos por estado del mes */}
                <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                    <SectionTitle icon={<LayoutDashboard size={12} />} text="Trabajos por estado (este mes)" />
                    <svg viewBox="0 0 340 190" className="w-full mt-3" role="img" aria-label="Trabajos por estado">
                        {/* línea base hairline */}
                        <line x1="30" y1="160" x2="330" y2="160" stroke="#D9D2C7" strokeWidth="1" />
                        {[0.5, 1].map(f => (
                            <line key={f} x1="30" y1={160 - 120 * f} x2="330" y2={160 - 120 * f} stroke="#D9D2C7" strokeWidth="0.5" strokeDasharray="3 3" />
                        ))}
                        {ESTADOS.map((e, i) => {
                            const v = metrics.porEstado[e.id] || 0;
                            const h = Math.round((v / maxBar) * 120);
                            const x = 48 + i * 58;
                            return (
                                <g key={e.id}>
                                    <rect x={x} y={160 - h} width="34" height={h} rx="2" fill={e.color} opacity={v ? 1 : 0.25} />
                                    <text x={x + 17} y={152 - h} textAnchor="middle" fontSize="12" fontWeight="900" fill="#241F1B">{v}</text>
                                    <text x={x + 17} y="176" textAnchor="middle" fontSize="8" fontWeight="700" fill="#5E554E" letterSpacing="0.5">{e.label.toUpperCase()}</text>
                                </g>
                            );
                        })}
                    </svg>
                </div>

                {/* Producción + top clínicas */}
                <div className="space-y-4">
                    <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                        <SectionTitle icon={<DollarSign size={12} />} text="Producción del mes (trabajos entregados)" />
                        <p className="text-3xl font-black text-[#46523C] mt-2 tracking-tight">{fmtPrecio(metrics.produccionMes)}</p>
                        <p className="text-[11px] text-[#8A7F74] font-bold mt-1">
                            Suma de precios de trabajos listos/despachados creados este mes. El precio se registra cuando la clínica autocompleta desde tu catálogo.
                        </p>
                    </div>

                    <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                        <SectionTitle icon={<Building2 size={12} />} text="Top clínicas por volumen" />
                        {metrics.topClinicas.length === 0 ? (
                            <p className="text-xs text-[#5E554E] font-bold mt-3">Sin trabajos todavía.</p>
                        ) : (
                            <div className="space-y-2 mt-3">
                                {metrics.topClinicas.map((c, i) => (
                                    <div key={c.email} className="flex items-center gap-3">
                                        <span className="w-5 text-[11px] font-black text-[#8A7F74]">{i + 1}</span>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-black text-[#241F1B] truncate">{c.email}</p>
                                            <div className="h-1.5 bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-full mt-1 overflow-hidden">
                                                <div className="h-full bg-[#46523C] rounded-full" style={{ width: `${Math.max(8, Math.round((c.total / metrics.topClinicas[0].total) * 100))}%` }} />
                                            </div>
                                        </div>
                                        <span className="text-[11px] font-black text-[#5E554E] shrink-0">{c.total}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Próximas entregas (7 días) */}
                <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                    <SectionTitle icon={<Clock size={12} />} text="Fechas prometidas · próximos 7 días" />
                    {metrics.proximos.length === 0 ? (
                        <p className="text-xs text-[#5E554E] font-bold mt-3">Nada programado para los próximos 7 días.</p>
                    ) : (
                        <div className="space-y-2 mt-3">
                            {metrics.proximos.map(j => (
                                <div key={j.id} className="flex items-center justify-between gap-3 p-2.5 bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-[3px]">
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-[#241F1B] truncate">{j.trabajo}{j.paciente ? ` · ${j.paciente}` : ''}</p>
                                        <p className="text-[10px] font-bold text-[#5E554E] truncate">{j.clinica}</p>
                                    </div>
                                    <span className="shrink-0 text-[10px] font-black px-2 py-1 rounded-[3px] bg-[#D9A86C]/10 text-[#9A6E2C] border border-[#D9A86C]/25">{fmtFecha(j.expectedDate)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Atrasos */}
                <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                    <SectionTitle icon={<AlertCircle size={12} />} text="Atrasos (fecha vencida sin entregar)" />
                    {metrics.atrasados.length === 0 ? (
                        <p className="text-xs text-[#46523C] font-bold mt-3">Sin atrasos. Todo al día.</p>
                    ) : (
                        <div className="space-y-2 mt-3">
                            {metrics.atrasados.map(j => (
                                <div key={j.id} className="flex items-center justify-between gap-3 p-2.5 bg-[#B92323]/5 border border-[#B92323]/20 rounded-[3px]">
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-[#241F1B] truncate flex items-center gap-1.5">
                                            <AlertCircle size={11} className="text-[#B92323] shrink-0" /> {j.trabajo}{j.paciente ? ` · ${j.paciente}` : ''}
                                        </p>
                                        <p className="text-[10px] font-bold text-[#5E554E] truncate">{j.clinica}</p>
                                    </div>
                                    <span className="shrink-0 text-[10px] font-black px-2 py-1 rounded-[3px] bg-[#B92323]/10 text-[#B92323] border border-[#B92323]/25">{fmtFecha(j.expectedDate)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function Kpi({ label, value, color, small = false }) {
    return (
        <div className="bg-white border border-[#D9D2C7]/60 rounded-[3px] p-3.5">
            <p className="text-[10px] uppercase tracking-widest text-[#5E554E] font-black mb-1">{label}</p>
            <p className={`font-black tracking-tight ${small ? 'text-lg' : 'text-2xl'}`} style={{ color }}>{value}</p>
        </div>
    );
}

function SectionTitle({ icon, text }) {
    return (
        <div className="flex items-center gap-2">
            <span className="text-[#46523C]">{icon}</span>
            <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">{text}</p>
        </div>
    );
}
