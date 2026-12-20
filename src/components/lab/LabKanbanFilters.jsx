import React from 'react';
import { Search, X, Filter, CalendarDays, Building2 } from 'lucide-react';
import {
    DEFAULT_LAB_FILTERS,
    LAB_DATE_PRESETS,
    countActiveLabFilters,
    getLabClinicOptions,
    getLabStatusOptions,
} from './labFilters.js';

const fieldCls = 'w-full p-2.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] text-xs focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors';

/**
 * Barra de filtros del kanban del laboratorio: texto, estado, clínica y fecha.
 * Controlada: `filters` + `onChange(nuevoFiltro)` (LabDashboard guarda estado).
 */
export default function LabKanbanFilters({ jobs = [], filters = {}, onChange, onReset, resultCount = null, totalCount = null }) {
    const f = { ...DEFAULT_LAB_FILTERS, ...filters };
    const activos = countActiveLabFilters(f);
    const clinicas = getLabClinicOptions(jobs);
    const estados = getLabStatusOptions();
    const set = (key, value) => onChange?.({ ...f, [key]: value });

    return (
        <div className="bg-white border border-[#D9D2C7]/60 rounded-[3px] p-4 shadow-sm space-y-3 shrink-0" aria-label="Filtros del kanban">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] flex items-center gap-1.5">
                    <Filter size={12} /> Filtrar trabajos
                    {activos > 0 && (
                        <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#46523C] text-white text-[10px]">{activos}</span>
                    )}
                </p>
                <div className="flex items-center gap-2">
                    {resultCount != null && totalCount != null && (
                        <span className="text-[11px] font-bold text-[#5E554E]" data-lab-filter-count>
                            Mostrando {resultCount} de {totalCount}
                        </span>
                    )}
                    {activos > 0 && (
                        <button
                            type="button"
                            onClick={onReset}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[3px] text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] border border-[#D9D2C7] hover:text-[#241F1B] hover:border-[#46523C] transition-colors"
                        >
                            <X size={11} /> Limpiar filtros
                        </button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="relative">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A7F74] pointer-events-none" />
                    <input
                        type="text"
                        value={f.search}
                        onChange={(e) => set('search', e.target.value)}
                        placeholder="Paciente, tipo de trabajo, pieza…"
                        aria-label="Buscar trabajos por paciente o tipo"
                        className={`${fieldCls} pl-8`}
                    />
                </div>

                <select
                    value={f.status}
                    onChange={(e) => set('status', e.target.value)}
                    aria-label="Filtrar por estado"
                    className={fieldCls}
                >
                    {estados.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>

                <div className="relative">
                    <Building2 size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A7F74] pointer-events-none" />
                    <select
                        value={f.clinic}
                        onChange={(e) => set('clinic', e.target.value)}
                        aria-label="Filtrar por clínica"
                        className={`${fieldCls} pl-8`}
                    >
                        <option value="all">Todas las clínicas</option>
                        {clinicas.map(email => <option key={email} value={email}>{email}</option>)}
                    </select>
                </div>

                <div className="relative">
                    <CalendarDays size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A7F74] pointer-events-none" />
                    <select
                        value={f.date}
                        onChange={(e) => set('date', e.target.value)}
                        aria-label="Filtrar por fecha de entrega"
                        className={`${fieldCls} pl-8`}
                    >
                        {LAB_DATE_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </select>
                </div>
            </div>

            {f.date === 'custom' && (
                <div className="flex flex-wrap items-end gap-2 pt-1">
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#5E554E]">
                        Desde
                        <input
                            type="date"
                            value={f.from || ''}
                            onChange={(e) => set('from', e.target.value)}
                            aria-label="Fecha de entrega desde"
                            className={`${fieldCls} mt-1 w-auto`}
                        />
                    </label>
                    <label className="text-[10px] font-black uppercase tracking-widest text-[#5E554E]">
                        Hasta
                        <input
                            type="date"
                            value={f.to || ''}
                            onChange={(e) => set('to', e.target.value)}
                            aria-label="Fecha de entrega hasta"
                            className={`${fieldCls} mt-1 w-auto`}
                        />
                    </label>
                    <span className="text-[10px] font-bold text-[#8A7F74] pb-2">La fecha es la de entrega prometida (expectedDate).</span>
                </div>
            )}
        </div>
    );
}
