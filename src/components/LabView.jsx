import React, { useState, useEffect, useMemo } from 'react';
import { FlaskConical, Trash2, Plus, AlertCircle, CheckCircle2, Clock, User, Send, Paperclip, Search, X } from 'lucide-react';
import { Card, SecureFileLink } from './UIComponents';
import { supabase } from '../supabase';
import { getLocalDate } from '../constants';
import { useDialog } from './DialogProvider';
import ClinicLabChatModal from './lab/ClinicLabChatModal';
import LabPresenceBadge from './lab/LabPresenceBadge';
import LabChatButton from './lab/LabChatButton';
import { countUnreadForClinic } from './lab/labChat.js';
import { markChatRead, fetchUnreadByWork, subscribeLabMessages } from './lab/labChatService.js';

export default function LabView({ 
    labWorks, setLabWorks, setNewLabWork, setModal, notify, team,
    sendWhatsApp, config, session
}) {
    const { confirm, prompt } = useDialog();
    const [labSearch, setLabSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    // G2: chat clínica ↔ lab por trabajo. chatWorkId apunta al trabajo vivo
    // dentro de labWorks; el modal es controlado (mensajes en work.messages).
    const [chatWorkId, setChatWorkId] = useState(null);
    const chatWork = chatWorkId ? labWorks.find(w => w.id === chatWorkId) || null : null;

    // P2-2 REALTIME: badge agregado de no leídos para la clínica. Un solo
    // fetch de lab_messages (read_clinic=false, mensajes del lab) agregado
    // por trabajo + suscripción postgres_changes filtrada por el admin de la
    // clínica: un mensaje nuevo del lab actualiza el badge sin refrescar.
    const adminEmail = session?.user?.email || null;
    // COMIT 4 (lectura): presencia del lab TENANT. Si el lab no es miembro del
    // team (modelo enlazado), la clínica lee labs.data.last_seen (policy
    // "Directorio de labs") y lo agrega como miembro sintético para que el
    // badge muestre "En línea / Última conexión" con la misma ventana.
    const labEmailsKey = useMemo(
        () => [...new Set(labWorks.map(w => (w.lab_email || '').trim().toLowerCase()).filter(Boolean))].sort().join(','),
        [labWorks],
    );
    const [labsSenal, setLabsSenal] = useState({});
    useEffect(() => {
        if (!supabase || !labEmailsKey) return undefined;
        const faltantes = labEmailsKey.split(',').filter(e => !(team || []).some(m => String(m.email || '').trim().toLowerCase() === e));
        if (faltantes.length === 0) return undefined;
        let cancelled = false;
        supabase
            .from('labs')
            .select('admin_email, data')
            .in('admin_email', faltantes)
            .is('deleted_at', null)
            .then(({ data, error }) => {
                if (cancelled || error) return;
                const mapa = {};
                (data || []).forEach(r => { if (r?.data?.last_seen) mapa[String(r.admin_email).trim().toLowerCase()] = r.data.last_seen; });
                setLabsSenal(mapa);
            });
        return () => { cancelled = true; };
    }, [labEmailsKey, team]);
    const teamConTenant = useMemo(() => {
        const extras = Object.entries(labsSenal)
            .filter(([email]) => !(team || []).some(m => String(m.email || '').trim().toLowerCase() === email))
            .map(([email, last_seen]) => ({ email, last_seen, role: 'lab' }));
        return extras.length ? [...(team || []), ...extras] : team;
    }, [team, labsSenal]);

    const [unreadMap, setUnreadMap] = useState({});
    useEffect(() => {
        if (!supabase || !adminEmail) return undefined;
        let cancelled = false;
        const cargar = async () => {
            const res = await fetchUnreadByWork(supabase, 'clinic', adminEmail);
            if (!cancelled && res.ok) setUnreadMap(res.counts);
        };
        cargar();
        const stop = subscribeLabMessages(supabase, {
            adminEmail,
            onChange: () => { cargar(); },
        });
        return () => { cancelled = true; stop?.(); };
    }, [adminEmail]);

    const updateWorkMessages = (workId, messages) => {
        setLabWorks(prev => prev.map(w => (
            w.id === workId
                ? { ...w, messages, data: { ...(w.data || {}), messages } }
                : w
        )));
    };

    // Abrir el chat: relee el hilo fresco, marca como leídos los mensajes del
    // lab (readClinic:true) y recién entonces abre el modal. Si falla la red,
    // igual abre con lo que ya está en memoria (el chat reintenta al enviar).
    const openChat = async (work) => {
        try {
            const res = await markChatRead(supabase, work.id, 'clinic');
            if (res.ok) updateWorkMessages(work.id, res.messages);
            else console.error('[LabView] no se pudo marcar el chat como leído');
        } catch (e) {
            console.error('[LabView] error abriendo chat:', e?.message || e);
        }
        setChatWorkId(work.id);
    };

    const getStatusText = (status) => {
        const s = status?.toLowerCase() || '';
        if (s === 'enviado' || s === 'sent') return 'Enviado';
        if (s === 'recibido' || s === 'received') return 'Recibido por Lab';
        if (s === 'cad_cam') return 'En Diseño CAD/CAM';
        if (s === 'ceramica') return 'En Cerámica';
        if (s === 'listo' || s === 'despachado') return 'Terminado / Despachado';
        return 'Enviado';
    };

    const getStatusStyle = (workStatus, isLate, isReceivedOrProgress) => {
        if (workStatus === 'listo' || workStatus === 'despachado') return 'bg-[#5F7A61]/15 text-[#5F7A61] border border-[#5F7A61]/30';
        if (isReceivedOrProgress) return 'bg-[#D3A9A0]/10 text-[#46523C] border border-[#D3A9A0]/30';
        if (isLate) return 'bg-red-100 text-red-600 border border-red-200';
        return 'bg-[#D9A86C]/20 text-[#9A6E2C] border border-[#D9A86C]/35';
    };

    const LAB_STATUS_CHIPS = [
        { key: 'all', label: 'Todos' },
        { key: 'sent', label: 'Enviados' },
        { key: 'progress', label: 'En Proceso' },
        { key: 'listo', label: 'Listos' },
        { key: 'late', label: 'Atrasados' },
    ];

    const getLabBucket = (work) => {
        const ws = (work.data?.status || work.status || 'sent').toLowerCase();
        if (ws === 'listo' || ws === 'despachado') return 'listo';
        if (ws === 'sent' || ws === 'enviado') return 'sent';
        return 'progress';
    };

    const filteredWorks = labWorks.filter(w => {
        const bucket = getLabBucket(w);
        const isLate = new Date(w.expectedDate) < new Date() && bucket === 'sent';
        if (statusFilter === 'late') { if (!isLate) return false; }
        else if (statusFilter !== 'all' && bucket !== statusFilter) return false;
        if (labSearch.trim()) {
            const q = labSearch.trim().toLowerCase();
            const patient = (w.patientName || '').toLowerCase();
            const lab = (w.labName || '').toLowerCase();
            const type = (w.workType || '').toLowerCase();
            if (!patient.includes(q) && !lab.includes(q) && !type.includes(q)) return false;
        }
        return true;
    });

    const sortedWorks = [...filteredWorks].sort((a,b) => new Date(a.expectedDate) - new Date(b.expectedDate));

    return (
        <div className="space-y-6 animate-in fade-in h-full flex flex-col pb-10">
            
            {/* --- ENCABEZADO --- */}
            <div className="flex flex-col sm:flex-row justify-between sm:items-end gap-4 pb-4 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <FlaskConical size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Logística Externa</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Control de Laboratorio</h2>
                </div>
                <button 
                    onClick={() => {
                        setNewLabWork({ patientId: '', patientName: '', workType: '', tooth: '', labName: '', sendDate: getLocalDate(), expectedDate: '', status: 'sent', id: null });
                        setModal('labWork');
                    }}
                    className="flex items-center gap-2 px-5 py-3 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-all shadow-lg shadow-[#241F1B]/20 w-full sm:w-auto justify-center"
                >
                    <Plus size={16}/> Nuevo Trabajo
                </button>
            </div>

            {/* --- BÚSQUEDA Y CHIPS DE ESTADO (estilo InventoryView) --- */}
            <div className="relative shrink-0 group">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74] group-focus-within:text-[#D3A9A0] transition-colors" size={20}/>
                <input 
                    type="text" 
                    placeholder="Buscar por paciente, laboratorio o tipo de trabajo..." 
                    value={labSearch} 
                    onChange={e=>setLabSearch(e.target.value)} 
                    className="w-full p-4 pl-14 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                />
                {labSearch && (
                    <button onClick={() => setLabSearch('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8A7F74] hover:text-[#241F1B] transition-colors"><X size={16}/></button>
                )}
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
                {LAB_STATUS_CHIPS.map(chip => (
                    <button 
                        key={chip.key}
                        onClick={() => setStatusFilter(chip.key)}
                        className={`px-4 py-2 rounded-[3px] text-xs font-black uppercase tracking-widest transition-all ${statusFilter === chip.key ? 'bg-[#241F1B] text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                    >
                        {chip.label}
                    </button>
                ))}
            </div>

            {/* --- VISTA MÓVIL: Cards --- */}
            <div className="flex flex-col gap-4 lg:hidden">
                {sortedWorks.length === 0 ? (
                    <div className="p-10 border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5 my-2">
                        <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50"><FlaskConical size={30} className="text-[#D3A9A0]"/></div>
                        <div>
                            <h4 className="font-black text-[#241F1B] text-lg">Sin trabajos de laboratorio</h4>
                            <p className="text-xs text-[#5E554E] mt-2 font-bold max-w-xs">Envía el primer trabajo a tu laboratorio externo y sigue su estado desde aquí.</p>
                        </div>
                        <button onClick={() => {
                            setNewLabWork({ patientId: '', patientName: '', workType: '', tooth: '', labName: '', sendDate: getLocalDate(), expectedDate: '', status: 'sent', id: null });
                            setModal('labWork');
                        }} className="mt-2 px-6 py-3 bg-white border border-[#D9D2C7] text-[#241F1B] text-[11px] font-black uppercase tracking-widest rounded-[3px] hover:bg-[#241F1B] hover:text-white transition-all shadow-sm">
                            Enviar Primer Trabajo
                        </button>
                    </div>
                ) : (
                    sortedWorks.map(work => {
                        const workStatus = work.data?.status || work.status;
                        const isLate = new Date(work.expectedDate) < new Date() && (workStatus === 'sent' || workStatus === 'enviado');
                        const isReceivedOrProgress = workStatus !== 'sent' && workStatus !== 'enviado';
                        // P2-2: lookup del badge agregado (tabla) con fallback al JSONB legacy.
                        const unreadChat = unreadMap[work.id] ?? countUnreadForClinic(work.messages || work.data?.messages);

                        return (
                            <div key={work.id} className={`bg-white border rounded-[3px] p-4 shadow-sm ${isLate ? 'border-red-200 bg-red-50/20' : 'border-[#D9D2C7]/60'}`}>
                                {/* Header de la card */}
                                <div className="flex items-start justify-between gap-3 mb-3">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-10 h-10 rounded-[3px] flex items-center justify-center font-black text-sm shrink-0 ${isReceivedOrProgress ? 'bg-[#46523C]/10 text-[#46523C]' : isLate ? 'bg-red-100 text-red-500' : 'bg-[#D9D2C7]/30 text-[#8A7F74]'}`}>
                                            {work.patientName.charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <p className="font-black text-[#241F1B] text-sm">{work.patientName}</p>
                                            <p className="text-[11px] font-bold text-[#5E554E] truncate max-w-[160px]">{work.workType}</p>
                                        </div>
                                    </div>
                                    <div className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-widest shrink-0 ${getStatusStyle(workStatus, isLate, isReceivedOrProgress)}`}>
                                        {isReceivedOrProgress ? <CheckCircle2 size={10}/> : isLate ? <AlertCircle size={10}/> : <Clock size={10}/>}
                                        <span>{getStatusText(workStatus)}</span>
                                    </div>
                                </div>

                                {/* Detalles */}
                                <div className="grid grid-cols-2 gap-2 mb-3">
                                    <div className="bg-[#FBFAF8] rounded-[3px] p-2.5">
                                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-0.5">Laboratorio</p>
                                        <p className="text-xs font-bold text-[#241F1B] truncate">{work.labName || 'No especificado'}</p>
                                        <LabPresenceBadge team={teamConTenant} labEmail={work.lab_email} className="mt-1" />
                                    </div>
                                    <div className="bg-[#FBFAF8] rounded-[3px] p-2.5">
                                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-0.5">Entrega</p>
                                        <p className={`text-xs font-black ${isLate ? 'text-red-500' : 'text-[#241F1B]'}`}>
                                            {work.expectedDate?.split('-').reverse().join('/') || '—'}
                                        </p>
                                    </div>
                                </div>

                                {/* Adjuntos y pieza */}
                                {(work.tooth || work.file_url) && (
                                    <div className="flex flex-wrap gap-2 mb-3">
                                        {work.tooth && (
                                            <span className="inline-block text-[11px] bg-[#D3A9A0]/10 text-[#D3A9A0] px-2 py-0.5 rounded-full font-black border border-[#D3A9A0]/20">
                                                Pieza {work.tooth}
                                            </span>
                                        )}
                                        {work.file_url && (
                                            <SecureFileLink bucket="lab-work-files" filePath={work.file_url} fileName={work.file_name} />
                                        )}
                                        {work.data?.file_count > 1 && (
                                            <span className="text-[11px] font-black text-[#5E554E] bg-[#FBFAF8] px-2 py-0.5 rounded-full border border-[#D9D2C7]">
                                                +{work.data.file_count - 1} más
                                            </span>
                                        )}
                                    </div>
                                )}

                                {/* Acciones */}
                                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#D9D2C7]/40">
                                    <LabChatButton unread={unreadChat} onClick={() => openChat(work)} />
                                    <button 
                                        onClick={async () => {
                                            const labData = config?.laboratories?.find(l => l.name === work.labName);
                                            const labPhone = labData ? labData.phone : null;
                                            let message = `Hola${work.labName ? ` ${work.labName}` : ''}, nueva orden desde *${config?.name || 'la clínica'}*.\n🦷 *Trabajo:* ${work.workType}\n🗓️ *Entrega:* ${work.expectedDate?.split('-').reverse().join('/')}`;
                                            if(labPhone) { sendWhatsApp(labPhone, message); }
                                            else { const p = await prompt("Teléfono del laboratorio:"); if(p) sendWhatsApp(p, message); }
                                        }}
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-[#5F7A61]/10 text-[#5F7A61] hover:bg-[#46523C] hover:text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest border border-[#5F7A61]/30 transition-all"
                                    >
                                        <Send size={13}/> WhatsApp
                                    </button>
                                    {!isReceivedOrProgress && (
                                        <button onClick={async () => {
                                            // A2: actualizar columna Y espejo JSONB (useClinicData
                                            // prioriza job.data al recargar: si solo se toca la columna
                                            // el estado vuelve atrás). Mismo patrón que LabDashboard.updateJobStatus.
                                            const updated = { ...work, status: 'received' };
                                            setLabWorks(labWorks.map(w => w.id === work.id ? updated : w));
                                            await supabase.from('lab_works').update({
                                                status: 'received',
                                                data: { ...(work.data || {}), status: 'received' },
                                            }).eq('id', work.id);
                                            notify("Trabajo marcado como RECIBIDO");
                                        }} 
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-[#46523C] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all">
                                            <CheckCircle2 size={13}/> Recibido
                                        </button>
                                    )}
                                    <button onClick={async () => {
                                        if(await confirm("¿Eliminar este registro?")) {
                                            setLabWorks(labWorks.filter(w => w.id !== work.id));
                                            await supabase.from('lab_works').update({ deleted_at: new Date().toISOString() }).eq('id', work.id);
                                        }
                                    }} className="p-2 text-[#D9D2C7] hover:text-red-500 hover:bg-red-50 rounded-[3px] transition-all">
                                        <Trash2 size={16}/>
                                    </button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* --- VISTA DESKTOP: Tabla --- */}
            <div className="hidden lg:block flex-1 overflow-auto rounded-[3px] border border-[#D9D2C7]/60 bg-white shadow-pop custom-scrollbar relative">
                <div className="min-w-[900px]">
                    <div className="grid grid-cols-12 gap-4 p-5 border-b border-[#D9D2C7]/50 bg-[#FBFAF8]/90 backdrop-blur-md sticky top-0 z-30">
                        <div className="col-span-2 text-[11px] font-black text-[#5E554E] uppercase tracking-widest pl-2">Paciente</div>
                        <div className="col-span-3 text-[11px] font-black text-[#5E554E] uppercase tracking-widest">Trabajo y Adjuntos</div>
                        <div className="col-span-2 text-[11px] font-black text-[#5E554E] uppercase tracking-widest">Laboratorio</div>
                        <div className="col-span-2 text-[11px] font-black text-[#5E554E] uppercase tracking-widest text-center">Fechas</div>
                        <div className="col-span-1 text-[11px] font-black text-[#5E554E] uppercase tracking-widest text-center">Estado</div>
                        <div className="col-span-2 text-[11px] font-black text-[#5E554E] uppercase tracking-widest text-right pr-2">Acciones</div>
                    </div>
                    <div className="flex flex-col">
                        {sortedWorks.length === 0 ? (
                            <div className="col-span-full p-12 border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5">
                                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50"><FlaskConical size={30} className="text-[#D3A9A0]"/></div>
                                <div>
                                    <h4 className="font-black text-[#241F1B] text-lg">Sin trabajos de laboratorio</h4>
                                    <p className="text-xs text-[#5E554E] mt-2 font-bold max-w-xs">Envía el primer trabajo a tu laboratorio externo y sigue su estado desde aquí.</p>
                                </div>
                                <button onClick={() => {
                                    setNewLabWork({ patientId: '', patientName: '', workType: '', tooth: '', labName: '', sendDate: getLocalDate(), expectedDate: '', status: 'sent', id: null });
                                    setModal('labWork');
                                }} className="mt-2 px-6 py-3 bg-white border border-[#D9D2C7] text-[#241F1B] text-[11px] font-black uppercase tracking-widest rounded-[3px] hover:bg-[#241F1B] hover:text-white transition-all shadow-sm">
                                    Enviar Primer Trabajo
                                </button>
                            </div>
                        ) : (
                            sortedWorks.map(work => {
                                const workStatus = work.data?.status || work.status;
                                const isLate = new Date(work.expectedDate) < new Date() && (workStatus === 'sent' || workStatus === 'enviado');
                                const isReceivedOrProgress = workStatus !== 'sent' && workStatus !== 'enviado';
                                // P2-2: lookup del badge agregado (tabla) con fallback al JSONB legacy.
                                const unreadChat = unreadMap[work.id] ?? countUnreadForClinic(work.messages || work.data?.messages);

                                return (
                                    <div key={work.id} className={`grid grid-cols-12 gap-4 p-5 items-center border-b border-[#D9D2C7]/30 hover:bg-[#FBFAF8] transition-colors ${isLate ? 'bg-red-50/30' : ''}`}>
                                        <div className="col-span-2 pl-2 flex flex-col justify-center">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-xs shrink-0 ${isReceivedOrProgress ? 'bg-[#46523C]/10 text-[#46523C]' : isLate ? 'bg-red-100 text-red-500' : 'bg-[#D9D2C7]/30 text-[#8A7F74]'}`}>
                                                    {work.patientName.charAt(0).toUpperCase()}
                                                </div>
                                                <p className="font-black text-[#241F1B] truncate text-sm">{work.patientName}</p>
                                            </div>
                                            {work.created_by && (
                                                <div className="flex items-center gap-1 mt-1.5 ml-11 opacity-60">
                                                    <User size={10} className="text-[#8A7F74]"/>
                                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] truncate">
                                                        {team?.find(m => m.email === work.created_by)?.name || work.created_by.split('@')[0]}
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                        <div className="col-span-3">
                                            <p className="font-bold text-[#241F1B] truncate text-sm" title={work.workType}>{work.workType}</p>
                                            <div className="flex items-center gap-2 mt-1">
                                                {work.tooth && <span className="inline-block text-[11px] bg-[#D3A9A0]/10 text-[#D3A9A0] px-2 py-0.5 rounded-full font-black border border-[#D3A9A0]/20">Pieza {work.tooth}</span>}
                                                {work.file_url && <SecureFileLink bucket="lab-work-files" filePath={work.file_url} fileName={work.file_name} />}
                                            {work.data?.file_count > 1 && (
                                                <span className="text-[11px] font-black text-[#5E554E] bg-[#FBFAF8] px-2 py-0.5 rounded-full border border-[#D9D2C7] ml-1">
                                                    +{work.data.file_count - 1} archivos adicionales
                                                </span>
                                            )}
                                            </div>
                                        </div>
                                        <div className="col-span-2">
                                            <p className="text-sm font-bold text-[#5E554E] truncate">{work.labName || 'No especificado'}</p>
                                            <LabPresenceBadge team={teamConTenant} labEmail={work.lab_email} className="mt-1" />
                                        </div>
                                        <div className="col-span-2 text-center">
                                            <div className="flex flex-col items-center justify-center">
                                                <span className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">{work.sendDate?.split('-').reverse().join('/')}</span>
                                                <span className="text-stone-300 my-0.5">|</span>
                                                <div className={`flex items-center gap-1 text-[11px] font-black ${isLate ? 'text-red-500' : isReceivedOrProgress ? 'text-[#46523C]' : 'text-[#241F1B]'}`}>
                                                    {isLate && <AlertCircle size={12}/>}
                                                    <span>{work.expectedDate?.split('-').reverse().join('/')}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="col-span-1 flex justify-center">
                                            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-widest ${getStatusStyle(workStatus, isLate, isReceivedOrProgress)}`}>
                                                {isReceivedOrProgress ? <CheckCircle2 size={12}/> : isLate ? <AlertCircle size={12}/> : <Clock size={12}/>}
                                                <span className="hidden xl:inline">{getStatusText(workStatus)}</span>
                                            </div>
                                        </div>
                                        <div className="col-span-2 pr-2 flex items-center justify-end gap-2">
                                            <LabChatButton unread={unreadChat} onClick={() => openChat(work)} compact />
                                            <button 
                                                onClick={async () => {
                                                    const labData = config?.laboratories?.find(l => l.name === work.labName);
                                                    const labPhone = labData ? labData.phone : null;
                                                    let message = `Hola${work.labName ? ` ${work.labName}` : ''}, te enviamos una nueva orden desde *${config?.name || 'la clínica'}*.\n🦷 *Trabajo:* ${work.workType}\n🗓️ *Entrega:* ${work.expectedDate?.split('-').reverse().join('/')}`;
                                                    if(labPhone) { sendWhatsApp(labPhone, message); }
                                                    else { const p = await prompt("Teléfono del laboratorio:"); if(p) sendWhatsApp(p, message); }
                                                }}
                                                className="p-2 bg-[#5F7A61]/10 text-[#5F7A61] hover:bg-[#46523C] hover:text-white rounded-[3px] shadow-sm border border-[#5F7A61]/30 hover:border-[#5F7A61] transition-all"
                                                title="Avisar por WhatsApp"
                                            >
                                                <Send size={16}/>
                                            </button>
                                            {!isReceivedOrProgress && (
                                                <button onClick={async () => {
                                                    // A2: actualizar columna Y espejo JSONB (mismo patrón
                                                    // que LabDashboard.updateJobStatus). Ver comentario en la
                                                    // vista móvil.
                                                    const updated = { ...work, status: 'received' };
                                                    setLabWorks(labWorks.map(w => w.id === work.id ? updated : w));
                                                    await supabase.from('lab_works').update({
                                                        status: 'received',
                                                        data: { ...(work.data || {}), status: 'received' },
                                                    }).eq('id', work.id);
                                                    notify("Trabajo marcado como RECIBIDO");
                                                }} 
                                                className="p-2 bg-[#46523C] text-white rounded-[3px] shadow-md hover:-translate-y-0.5 transition-all"
                                                title="Marcar Recepción">
                                                    <CheckCircle2 size={16}/>
                                                </button>
                                            )}
                                            <button onClick={async () => {
                                                if(await confirm("¿Eliminar este registro?")) {
                                                    setLabWorks(labWorks.filter(w => w.id !== work.id));
                                                    await supabase.from('lab_works').update({ deleted_at: new Date().toISOString() }).eq('id', work.id);
                                                }
                                            }} className="p-2 text-[#D9D2C7] hover:text-red-500 hover:bg-red-50 rounded-[3px] transition-all">
                                                <Trash2 size={18}/>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>

            {/* G2: chat clínica → laboratorio por trabajo */}
            {chatWork && (
                <ClinicLabChatModal
                    work={chatWork}
                    team={teamConTenant}
                    supabase={supabase}
                    notify={notify}
                    onClose={() => setChatWorkId(null)}
                    onMessagesChange={updateWorkMessages}
                />
            )}
        </div>
    );
}
