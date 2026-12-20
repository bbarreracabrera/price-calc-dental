import React, { useState, useMemo, useEffect } from 'react';
import { FlaskConical, Clock, CheckCircle2, Truck, AlertCircle, Building2, MonitorPlay, Droplets, PaintBucket, ArrowRight, UserCircle, Users, Lock, DollarSign, RefreshCcw } from 'lucide-react';
import { Card } from './UIComponents';
import { useLabData } from '../hooks/useLabData';
import MyPricingTab from './lab/MyPricingTab';
import MyClinicsTab from './lab/MyClinicsTab';
import JobDetailModal from './lab/JobDetailModal';
import LabSubscriptionBanner from './lab/LabSubscriptionBanner';
import LabKanbanFilters from './lab/LabKanbanFilters';
import { DEFAULT_LAB_FILTERS, filterLabJobs } from './lab/labFilters.js';
import { useLabPresence } from './lab/useLabPresence.js';
import { markChatRead, fetchUnreadByWork, subscribeLabMessages } from './lab/labChatService.js';

export default function LabDashboard({ supabase, notify, session }) {
    const [activeTab, setActiveTab] = useState('kanban');
    // G4: filtros por fecha/estado/clínica + texto sobre el kanban.
    const [filters, setFilters] = useState(DEFAULT_LAB_FILTERS);
    // C6 FIX REALTIME: guardar solo el id, NO el snapshot del job. detailJob se deriva
    // de jobs por id para que el modal (y el thread de chat) vivan con realtime.
    const [detailJobId, setDetailJobId] = useState(null);

    const { jobs, pricing, isLoading, refreshJobs, refreshPricing, newJobsCount, markNewJobsSeen } = useLabData(session);

    // G4: heartbeat de presencia del lab invitado (team.data.last_seen). La
    // clínica lo lee desde su team y muestra "En línea / Última conexión".
    useLabPresence(supabase, session?.user?.email);

    const filteredJobs = useMemo(() => filterLabJobs(jobs, filters), [jobs, filters]);

    // C6: job vivo derivado del estado realtime (antes era un snapshot congelado
    // en useState que no se actualizaba con los refresh de la suscripción).
    const detailJob = useMemo(
        () => (detailJobId ? jobs.find(j => j.id === detailJobId) || null : null),
        [jobs, detailJobId]
    );

    const normalizeStatus = (status) => {
        const valid = ['recibido', 'cad_cam', 'ceramica', 'listo', 'despachado'];
        return valid.includes(status) ? status : 'recibido';
    };

    const kanbanStats = useMemo(() => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStr = today.toISOString().slice(0, 10);
        const weekFromNow = new Date(today);
        weekFromNow.setDate(weekFromNow.getDate() + 7);

        let receivedToday = 0;
        let inProgress = 0;
        let dueThisWeek = 0;

        jobs.forEach(job => {
            if (job.created_at?.slice(0, 10) === todayStr) receivedToday++;
            if (job.status !== 'despachado') inProgress++;
            if (job.expectedDate) {
                const exp = new Date(job.expectedDate);
                if (exp >= today && exp <= weekFromNow && job.status !== 'despachado') dueThisWeek++;
            }
        });

        return { receivedToday, inProgress, dueThisWeek };
    }, [jobs]);

    const updateJobStatus = async (jobId, newStatus) => {
        const job = jobs.find(j => j.id === jobId);
        const existingData = job?.data || {};

        const { error } = await supabase
            .from('lab_works')
            .update({
                status: newStatus,
                data: { ...existingData, status: newStatus },
            })
            .eq('id', jobId);

        if (error) {
            notify('Error al actualizar estado', 'error');
            return;
        }

        notify(`Avanzando a: ${newStatus.replace('_', ' ').toUpperCase()}`, 'success');
        refreshJobs();
    };

    const formatDueDate = (dueDate) => {
        if (!dueDate || typeof dueDate !== 'string') return 'Sin fecha';
        if (!dueDate.includes('-')) return dueDate;
        return dueDate.split('-').reverse().join('/');
    };

    // C6: al abrir un trabajo, marcar read_lab en los mensajes de la clínica
    // con el SERVICIO (RPC lab_chat_mark_read / UPDATE acotado): nunca se
    // reescribe lab_works.data (el audit señalaba el read-modify-write propio
    // de LabDashboard compitiendo con labChatService).
    const marcarLeidoAlAbrir = async (jobId) => {
        try {
            const res = await markChatRead(supabase, jobId, 'lab');
            if (res.ok) {
                if (res.changed) refreshJobs();
                refrescarUnread();
            } else {
                console.error('[LabDashboard] no se pudo marcar el chat como leído');
            }
        } catch (e) {
            console.error('[LabDashboard] error marcando leído:', e?.message || e);
        }
    };

    const columns = [
        { id: 'recibido',   title: 'Nuevos / Recibidos',    icon: AlertCircle,  color: 'border-[#D3A9A0]/30 bg-[#D3A9A0]/10', textColor: 'text-[#9A6E2C]', nextStatus: 'cad_cam',    btnText: 'Confirmar & Iniciar' },
        { id: 'cad_cam',    title: 'Diseño & Fresado',       icon: MonitorPlay,  color: 'border-[#D9A86C]/30 bg-[#D9A86C]/10', textColor: 'text-[#9A6E2C]', nextStatus: 'ceramica',   btnText: 'A Cerámica' },
        { id: 'ceramica',   title: 'Cerámica / Terminado',   icon: PaintBucket,  color: 'border-[#46523C]/25 bg-[#46523C]/10', textColor: 'text-[#46523C]', nextStatus: 'listo',      btnText: 'Aprobado' },
        { id: 'listo',      title: 'Control & Despacho',     icon: CheckCircle2, color: 'border-[#5F7A61]/25 bg-[#5F7A61]/10', textColor: 'text-[#5F7A61]', nextStatus: 'despachado', btnText: 'Despachar' },
        { id: 'despachado', title: 'Despachado',             icon: Truck,        color: 'border-[#D3A9A0]/30 bg-[#D3A9A0]/10', textColor: 'text-[#D3A9A0]',  nextStatus: null,         btnText: null },
    ];

    const labEmail = session?.user?.email;

    // P2-2 REALTIME: badge agregado de no leídos del lab. Un solo fetch de
    // lab_messages (read_lab=false, mensajes de la clínica) agregado por
    // trabajo + suscripción postgres_changes filtrada por el lab: un mensaje
    // nuevo de la clínica enciende el badge sin refrescar el kanban.
    const [unreadMap, setUnreadMap] = useState({});
    // Refresco manual (tras marcar leído); el effect define el suyo para no
    // llamar setState fuera de un handler (regla react-hooks/set-state-in-effect).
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

    return (
        <div className="space-y-6 animate-in fade-in h-full flex flex-col pb-10">

            {/* BANNER SUSCRIPCIÓN LAB PRO */}
            <LabSubscriptionBanner supabase={supabase} labEmail={labEmail} />

            {/* ENCABEZADO */}
            <div className="bg-white border border-[#D9D2C7]/50 rounded-[3px] p-6 shadow-sm shrink-0">
                <div className="flex flex-col lg:flex-row justify-between lg:items-start gap-6">
                    <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                            <FlaskConical size={14} className="text-[#D3A9A0]"/>
                            <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] border border-[#D9D2C7] px-3 py-1 rounded-md">Portal de Laboratorio</p>
                            <button onClick={refreshJobs} className="ml-2 p-1.5 text-[#5E554E] hover:text-[#D3A9A0] hover:bg-[#D3A9A0]/10 rounded-[3px] transition-all">
                                <RefreshCcw size={14} className={isLoading ? 'animate-spin' : ''}/>
                            </button>
                        </div>
                        <h1 className="text-4xl font-black text-[#241F1B] tracking-tighter mb-4">Panel de Producción</h1>

                        {!isLoading && (
                            <div className="grid grid-cols-3 gap-3">
                                <StatCard label="Recibidos hoy"      value={kanbanStats.receivedToday} color="#46523C" />
                                <StatCard label="En curso"           value={kanbanStats.inProgress}    color="#241F1B" />
                                <StatCard label="Vencen esta semana" value={kanbanStats.dueThisWeek}   color="#D9A86C" />
                            </div>
                        )}
                    </div>

                    <div className="flex gap-2 bg-[#FBFAF8] p-1.5 rounded-[3px] border border-[#D9D2C7]/50 w-fit overflow-x-auto shrink-0">
                        <TabBtn active={activeTab === 'kanban'}   onClick={() => { setActiveTab('kanban'); if (newJobsCount > 0) markNewJobsSeen(); }}   icon={<AlertCircle size={14}/>}  label="Órdenes"    activeColor="text-[#D3A9A0] border-[#D3A9A0]/30" badge={newJobsCount} />
                        <TabBtn active={activeTab === 'arancel'}  onClick={() => setActiveTab('arancel')}  icon={<DollarSign size={14}/>}   label="Arancel"  activeColor="text-[#5F7A61] border-[#5F7A61]/30" />
                        <TabBtn active={activeTab === 'clinicas'} onClick={() => setActiveTab('clinicas')} icon={<Users size={14}/>}        label="Clínicas" activeColor="text-[#5E554E] border-[#5E554E]/30" />
                    </div>
                </div>
            </div>

            {/* KANBAN */}
            {activeTab === 'kanban' && (
                <div className="flex-1 flex flex-col gap-4 min-h-0">
                    <LabKanbanFilters
                        jobs={jobs}
                        filters={filters}
                        onChange={setFilters}
                        onReset={() => setFilters(DEFAULT_LAB_FILTERS)}
                        resultCount={filteredJobs.length}
                        totalCount={jobs.length}
                    />
                    <div className="flex-1 flex flex-col md:flex-row gap-6 overflow-x-auto pb-4 custom-scrollbar">
                    {isLoading ? (
                        <div className="w-full flex items-center justify-center p-20 text-[#5E554E] font-bold">
                            <Droplets size={24} className="animate-bounce mr-2 text-[#D3A9A0]"/> Sincronizando órdenes...
                        </div>
                    ) : columns.map(col => {
                        const columnJobs = filteredJobs.filter(job => normalizeStatus(job.status) === col.id);

                        return (
                            <div key={col.id} className="flex-1 min-w-[320px] bg-[#FBFAF8]/50 border border-[#D9D2C7]/60 rounded-[3px] p-4 flex flex-col max-h-full">
                                <div className="flex justify-between items-center mb-4 px-2">
                                    <div className="flex items-center gap-2">
                                        <div className={`p-1.5 rounded-[3px] border ${col.color}`}><col.icon size={16} className={col.textColor} /></div>
                                        <h3 className="font-black text-[#241F1B] text-base tracking-tight">{col.title}</h3>
                                    </div>
                                    <span className="bg-white border border-[#D9D2C7] text-[#5E554E] text-xs font-black px-2.5 py-1 rounded-md shadow-sm">{columnJobs.length}</span>
                                </div>

                                <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-2">
                                    {columnJobs.length === 0 ? (
                                        <div className="h-24 border-2 border-dashed border-[#D9D2C7]/40 rounded-[3px] flex items-center justify-center text-[#5E554E] text-[11px] font-black uppercase tracking-[0.2em] bg-white/30">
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
                                                    #{job.id.substring(0, 6).toUpperCase()}
                                                </span>
                                                <div className="flex items-center gap-1.5">
                                                    {/* P2-2: badge de mensajes sin leer de la clínica (tabla lab_messages,
                                                        con fallback al JSONB legacy mientras el backfill no corra) */}
                                                    {(() => {
                                                        const unread = unreadMap[job.id] ?? (Array.isArray(job.messages) ? job.messages : [])
                                                            .filter(m => m.from === 'clinic' && !m.readLab).length;
                                                        return unread > 0 ? (
                                                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-[#46523C] text-white shadow-sm">
                                                                {unread}
                                                            </span>
                                                        ) : null;
                                                    })()}
                                                    <span className={`text-[11px] font-black px-2 py-0.5 rounded-[3px] border flex items-center gap-1 ${
                                                    new Date(job.expectedDate) < new Date() ? 'text-red-600 bg-red-50 border-red-100' : 'text-[#9A6E2C] bg-[#D9A86C]/10 border-[#D9A86C]/30'
                                                }`}>
                                                    <Clock size={10}/> {formatDueDate(job.expectedDate)}
                                                    </span>
                                                </div>
                                            </div>

                                            <h4 className="font-black text-[#241F1B] text-sm leading-tight mb-2 group-hover:text-[#5E554E] transition-colors">{job.workType || 'Trabajo Protésico'}</h4>

                                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-widest mb-3">
                                                {job.tooth && <span className="bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] px-2 py-0.5 rounded-[3px]">Pz: {job.tooth}</span>}
                                                {job.shade && job.shade !== 'N/A' && <span className="bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] px-2 py-0.5 rounded-[3px]">Color: {job.shade}</span>}
                                            </div>

                                            <div className="border-t border-[#D9D2C7]/40 pt-3 mb-4 flex items-center justify-between text-[11px] font-bold text-[#5E554E]">
                                                <span className="flex items-center gap-1 truncate max-w-[140px]"><Building2 size={12} className="text-[#5E554E] shrink-0"/> {job.admin_email?.split('@')[0] || 'Clínica'}</span>
                                                <span className="flex items-center gap-1 text-[#5E554E] shrink-0"><UserCircle size={12}/> {job.patientName?.substring(0, 8)}...</span>
                                            </div>

                                            {col.nextStatus && (
                                                <button
                                                    onClick={e => { e.stopPropagation(); updateJobStatus(job.id, col.nextStatus); }}
                                                    className="w-full py-2 bg-[#241F1B] text-white hover:bg-[#1a1512] rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-md shadow-[#241F1B]/10"
                                                >
                                                    {col.id === 'listo' && <Truck size={14}/>}
                                                    {col.btnText}
                                                    {col.id !== 'listo' && <ArrowRight size={14}/>}
                                                </button>
                                            )}
                                        </Card>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                    </div>
                </div>
            )}

            {/* MI ARANCEL */}
            {activeTab === 'arancel' && (
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <MyPricingTab
                        pricing={pricing}
                        refreshPricing={refreshPricing}
                        notify={notify}
                        session={session}
                    />
                </div>
            )}

            {/* MIS CLÍNICAS */}
            {activeTab === 'clinicas' && (
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <MyClinicsTab jobs={jobs} />
                </div>
            )}

            {/* MODAL DETALLE */}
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

function StatCard({ label, value, color }) {
    return (
        <div className="bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-[3px] p-3">
            <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black mb-1">{label}</p>
            <p className="text-2xl font-black" style={{ color }}>{value}</p>
        </div>
    );
}

function TabBtn({ active, onClick, icon, label, activeColor, badge = 0 }) {
    return (
        <button
            onClick={onClick}
            className={`relative flex items-center gap-2 px-5 py-2.5 rounded-[3px] font-black text-[11px] uppercase tracking-widest transition-all whitespace-nowrap ${active ? `bg-white shadow-sm border ${activeColor}` : 'text-[#5E554E] hover:text-[#241F1B]'}`}
        >
            {icon} {label}
            {/* C7: badge de trabajos nuevos recibidos por realtime */}
            {badge > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-[#46523C] text-white text-[10px] font-black shadow-sm">
                    {badge}
                </span>
            )}
        </button>
    );
}
