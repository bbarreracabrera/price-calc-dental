// src/components/lab/LabTenantKanban.jsx
// ============================================================================
// Kanban de TRABAJOS para el lab TENANT (modelo enlazado, LabShell).
// Reusa exactamente la maquinaria del portal invitado (useLabData,
// LabKanbanFilters, JobDetailModal, labFilters y labChatService) pero en un
// componente PROPIO: el invitado (LabDashboard) queda intacto.
//
// Diferencia clave con el invitado: el tenant llega por lab_works.lab_email =
// labs.admin_email (trabajos enlazados desde LabWorkModal), sin fila en team.
// El chat usa labChatService (tabla lab_messages) con badge agregado y
// realtime, y el heartbeat de presencia ya corre en LabShell (labs.data).
// ============================================================================
import React, { useState, useMemo, useEffect } from 'react';
import { Clock, CheckCircle2, Truck, AlertCircle, Building2, MonitorPlay, Droplets, PaintBucket, ArrowRight, UserCircle, RefreshCcw, KanbanSquare } from 'lucide-react';
import { Card } from '../UIComponents';
import { useLabData } from '../../hooks/useLabData';
import JobDetailModal from './JobDetailModal';
import LabKanbanFilters from './LabKanbanFilters';
import { DEFAULT_LAB_FILTERS, filterLabJobs, labStatusLabel } from './labFilters.js';
import { markChatRead, fetchUnreadByWork, subscribeLabMessages } from './labChatService.js';

const COLUMNAS = [
    { id: 'recibido',   title: 'Nuevos / Recibidos',  icon: AlertCircle,  color: 'border-[#D3A9A0]/30 bg-[#D3A9A0]/10', textColor: 'text-[#9A6E2C]', nextStatus: 'cad_cam',    btnText: 'Confirmar & Iniciar' },
    { id: 'cad_cam',    title: 'Diseño & Fresado',    icon: MonitorPlay,  color: 'border-[#D9A86C]/30 bg-[#D9A86C]/10', textColor: 'text-[#9A6E2C]', nextStatus: 'ceramica',   btnText: 'A Cerámica' },
    { id: 'ceramica',   title: 'Cerámica / Terminado', icon: PaintBucket,  color: 'border-[#46523C]/25 bg-[#46523C]/10', textColor: 'text-[#46523C]', nextStatus: 'listo',      btnText: 'Aprobado' },
    { id: 'listo',      title: 'Control & Despacho',  icon: CheckCircle2, color: 'border-[#5F7A61]/25 bg-[#5F7A61]/10', textColor: 'text-[#5F7A61]', nextStatus: 'despachado', btnText: 'Despachar' },
    { id: 'despachado', title: 'Despachado',          icon: Truck,        color: 'border-[#D3A9A0]/30 bg-[#D3A9A0]/10', textColor: 'text-[#D3A9A0]',  nextStatus: null,         btnText: null },
];

const formatDueDate = (dueDate) => {
    if (!dueDate || typeof dueDate !== 'string') return 'Sin fecha';
    if (!dueDate.includes('-')) return dueDate;
    return dueDate.split('-').reverse().join('/');
};

export default function LabTenantKanban({ supabase, session, notify }) {
    const [filters, setFilters] = useState(DEFAULT_LAB_FILTERS);
    const [detailJobId, setDetailJobId] = useState(null);

    const { jobs, isLoading, refreshJobs, newJobsCount, markNewJobsSeen } = useLabData(session);
    const labEmail = session?.user?.email;

    // P2-2: badge agregado de no leídos (tabla lab_messages) + realtime.
    const [unreadMap, setUnreadMap] = useState({});
    const refrescarUnread = async () => {
        const res = await fetchUnreadByWork(supabase, 'lab', labEmail);
        if (res.ok) setUnreadMap(res.counts);
    };
    useEffect(() => {
        if (!supabase || !labEmail) return undefined;
        let cancelled = false;
        const cargar = async () => {
            const res = await fetchUnreadByWork(supabase, 'lab', labEmail);
            if (!cancelled && res.ok) setUnreadMap(res.counts);
        };
        cargar();
        const stop = subscribeLabMessages(supabase, {
            labEmail,
            onChange: () => { cargar(); },
        });
        return () => { cancelled = true; stop?.(); };
    }, [supabase, labEmail]);

    const filteredJobs = useMemo(() => filterLabJobs(jobs, filters), [jobs, filters]);

    const detailJob = useMemo(
        () => (detailJobId ? jobs.find(j => j.id === detailJobId) || null : null),
        [jobs, detailJobId]
    );

    // C6: marcar read_lab con el servicio (RPC lab_chat_mark_read / UPDATE
    // acotado); nunca reescribe lab_works.data.
    const marcarLeidoAlAbrir = async (jobId) => {
        try {
            const res = await markChatRead(supabase, jobId, 'lab');
            if (res.ok) {
                if (res.changed) refreshJobs();
                refrescarUnread();
            }
        } catch (e) {
            console.error('[LabTenantKanban] error marcando leído:', e?.message || e);
        }
    };

    const updateJobStatus = async (jobId, newStatus) => {
        const job = jobs.find(j => j.id === jobId);
        const { error } = await supabase
            .from('lab_works')
            .update({ status: newStatus, data: { ...(job?.data || {}), status: newStatus } })
            .eq('id', jobId);
        if (error) {
            notify?.('Error al actualizar estado', 'error');
            return;
        }
        notify?.(`Avanzando a: ${labStatusLabel(newStatus)}`, 'success');
        refreshJobs();
    };

    return (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] flex items-center gap-1.5">
                        <KanbanSquare size={12} /> Producción de trabajos enlazados
                    </p>
                    <p className="text-[11px] text-[#8A7F74] font-bold mt-1">
                        Órdenes que las clínicas enlazadas envían a tu laboratorio (modelo enlazado).
                    </p>
                </div>
                <button
                    onClick={() => { refreshJobs(); if (newJobsCount > 0) markNewJobsSeen(); }}
                    className="p-2 text-[#5E554E] hover:text-[#D3A9A0] hover:bg-[#D3A9A0]/10 rounded-[3px] transition-all"
                    title="Refrescar"
                >
                    <RefreshCcw size={14} className={isLoading ? 'animate-spin' : ''} />
                </button>
            </div>

            <LabKanbanFilters
                jobs={jobs}
                filters={filters}
                onChange={setFilters}
                onReset={() => setFilters(DEFAULT_LAB_FILTERS)}
                resultCount={filteredJobs.length}
                totalCount={jobs.length}
            />

            <div className="flex flex-col md:flex-row gap-5 overflow-x-auto pb-4 custom-scrollbar">
                {isLoading ? (
                    <div className="w-full flex items-center justify-center p-16 text-[#5E554E] font-bold">
                        <Droplets size={22} className="animate-bounce mr-2 text-[#D3A9A0]" /> Sincronizando órdenes...
                    </div>
                ) : COLUMNAS.map(col => {
                    const columnJobs = filteredJobs.filter(job => job.status === col.id);
                    return (
                        <div key={col.id} className="flex-1 min-w-[300px] bg-[#FBFAF8]/50 border border-[#D9D2C7]/60 rounded-[3px] p-4 flex flex-col">
                            <div className="flex justify-between items-center mb-4 px-2">
                                <div className="flex items-center gap-2">
                                    <div className={`p-1.5 rounded-[3px] border ${col.color}`}><col.icon size={16} className={col.textColor} /></div>
                                    <h3 className="font-black text-[#241F1B] text-sm tracking-tight">{col.title}</h3>
                                </div>
                                <span className="bg-white border border-[#D9D2C7] text-[#5E554E] text-xs font-black px-2.5 py-1 rounded-md shadow-sm">{columnJobs.length}</span>
                            </div>

                            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-2">
                                {columnJobs.length === 0 ? (
                                    <div className="h-20 border-2 border-dashed border-[#D9D2C7]/40 rounded-[3px] flex items-center justify-center text-[#5E554E] text-[11px] font-black uppercase tracking-[0.2em] bg-white/30">
                                        Vacío
                                    </div>
                                ) : columnJobs.map(job => (
                                    <Card
                                        key={job.id}
                                        onClick={() => { setDetailJobId(job.id); marcarLeidoAlAbrir(job.id); }}
                                        className="p-4 bg-white border border-[#D9D2C7]/60 shadow-sm hover:shadow-pop hover:border-[#D3A9A0]/60 transition-all group cursor-pointer rounded-[3px]"
                                    >
                                        <div className="flex justify-between items-start mb-2">
                                            <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] px-2 py-0.5 rounded-[3px] border border-[#D9D2C7]/50">
                                                #{String(job.id).substring(0, 6).toUpperCase()}
                                            </span>
                                            <div className="flex items-center gap-1.5">
                                                {(() => {
                                                    const unread = unreadMap[job.id] ?? (Array.isArray(job.messages) ? job.messages : [])
                                                        .filter(m => m.from === 'clinic' && !m.readLab).length;
                                                    return unread > 0 ? (
                                                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-[#46523C] text-white shadow-sm">{unread}</span>
                                                    ) : null;
                                                })()}
                                                <span className={`text-[11px] font-black px-2 py-0.5 rounded-[3px] border flex items-center gap-1 ${new Date(job.expectedDate) < new Date() && job.status !== 'despachado' ? 'text-red-600 bg-red-50 border-red-100' : 'text-[#9A6E2C] bg-[#D9A86C]/10 border-[#D9A86C]/30'}`}>
                                                    <Clock size={10} /> {formatDueDate(job.expectedDate)}
                                                </span>
                                            </div>
                                        </div>

                                        <h4 className="font-black text-[#241F1B] text-sm leading-tight mb-2 group-hover:text-[#5E554E] transition-colors">{job.workType || 'Trabajo Protésico'}</h4>

                                        <div className="border-t border-[#D9D2C7]/40 pt-3 mb-3 flex items-center justify-between text-[11px] font-bold text-[#5E554E]">
                                            <span className="flex items-center gap-1 truncate max-w-[150px]"><Building2 size={12} className="shrink-0" /> {job.admin_email?.split('@')[0] || 'Clínica'}</span>
                                            <span className="flex items-center gap-1 shrink-0"><UserCircle size={12} /> {job.patientName?.substring(0, 8)}…</span>
                                        </div>

                                        {col.nextStatus && (
                                            <button
                                                onClick={e => { e.stopPropagation(); updateJobStatus(job.id, col.nextStatus); }}
                                                className="w-full py-2 bg-[#241F1B] text-white hover:bg-[#1a1512] rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-md shadow-[#241F1B]/10"
                                            >
                                                {col.id === 'listo' && <Truck size={14} />}
                                                {col.btnText}
                                                {col.id !== 'listo' && <ArrowRight size={14} />}
                                            </button>
                                        )}
                                    </Card>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>

            {detailJob && (
                <JobDetailModal
                    job={detailJob}
                    onClose={() => setDetailJobId(null)}
                    notify={notify}
                    session={session}
                    onRefresh={refreshJobs}
                    onUpdateStatus={(id, status) => {
                        updateJobStatus(id, status);
                        setDetailJobId(null);
                    }}
                />
            )}
        </div>
    );
}
