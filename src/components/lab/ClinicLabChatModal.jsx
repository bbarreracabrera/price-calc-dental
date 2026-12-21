import React, { useEffect, useRef } from 'react';
import { X, MessageSquare, User, Calendar, Palette, Building2, ShieldCheck } from 'lucide-react';
import LabChatThread from './LabChatThread.jsx';
import LabPresenceBadge from './LabPresenceBadge.jsx';
import { normalizeMessages } from './labChat.js';
import { sendChatMessage, fetchThread, markChatRead, subscribeLabMessages } from './labChatService.js';
import { labStatusLabel } from './labFilters.js';

const fechaCorta = (str) => {
    if (!str) return 'Sin fecha';
    const s = String(str);
    if (s.includes('/')) return s;
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('es-CL');
};

/**
 * Chat clínica → laboratorio por trabajo (pestaña Laboratorio de la clínica).
 * La clínica lee el hilo completo, marca como leídos los mensajes del lab
 * (eso lo hace LabView al abrir, con markChatRead) y responde con
 * from:'clinic'. El estado es controlado por el padre: `work` es el trabajo
 * vivo de `labWorks` y `onMessagesChange(id, messages)` actualiza el estado.
 */
export default function ClinicLabChatModal({ work, team, supabase, notify, onClose, onMessagesChange }) {
    const messages = normalizeMessages(work?.messages);

    // P2-2 REALTIME: postgres_changes sobre lab_messages del hilo abierto.
    // Un mensaje nuevo del lab llega solo (sin refrescar), se marca como
    // leído (el modal abierto = la clínica está leyendo) y el hilo del padre
    // se actualiza vía onMessagesChange.
    const onChangeRef = useRef(onMessagesChange);
    useEffect(() => { onChangeRef.current = onMessagesChange; });

    useEffect(() => {
        if (!supabase || !work?.id) return undefined;
        let cancelled = false;
        const refrescar = async () => {
            // Nuevo mensaje del lab → marcar leído (UPDATE acotado vía RPC) y
            // releer el hilo de la tabla.
            await markChatRead(supabase, work.id, 'clinic').catch(() => {});
            const res = await fetchThread(supabase, work.id);
            if (!cancelled && res.ok) onChangeRef.current?.(work.id, res.messages);
        };
        const stop = subscribeLabMessages(supabase, {
            labWorkId: work.id,
            adminEmail: work.admin_email || null,
            onChange: () => { refrescar(); },
        });
        return () => { cancelled = true; stop?.(); };
    }, [supabase, work?.id, work?.admin_email]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    if (!work) return null;

    const enviar = async (texto) => {
        const res = await sendChatMessage(supabase, work.id, 'clinic', texto);
        if (!res.ok) {
            notify?.(res.message || 'No se pudo enviar el mensaje.', 'error');
            return false;
        }
        onMessagesChange?.(work.id, res.messages);
        return true;
    };

    return (
        <div
            className="fixed inset-0 bg-[#241F1B]/75 z-[200] backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
            role="dialog"
            aria-modal="true"
            aria-label="Chat con el laboratorio"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-[3px] max-w-lg w-full max-h-[90vh] overflow-y-auto custom-scrollbar shadow-2xl animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="sticky top-0 bg-white border-b border-[#D9D2C7] px-6 py-4 flex items-start justify-between gap-3 rounded-t-[3px] z-10">
                    <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black flex items-center gap-1.5">
                            <MessageSquare size={12} /> Chat con el laboratorio
                        </p>
                        <h2 className="text-lg font-black text-[#241F1B] leading-tight truncate">{work.workType || 'Trabajo de laboratorio'}</h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5E554E] truncate max-w-[220px]">
                                <Building2 size={11} /> {work.labName || work.lab_email || 'Laboratorio'}
                            </span>
                            <LabPresenceBadge team={team} labEmail={work.lab_email} />
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar chat"
                        title="Cerrar"
                        className="p-2 text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] rounded-[3px] transition-colors shrink-0"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="p-6 space-y-5">
                    {/* Resumen del trabajo */}
                    <div className="grid grid-cols-2 gap-3 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] p-4">
                        <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-widest text-[#5E554E] font-black flex items-center gap-1"><User size={11} /> Paciente</p>
                            <p className="text-sm font-black text-[#241F1B] truncate mt-0.5">{work.patientName || 'Sin nombre'}</p>
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-widest text-[#5E554E] font-black flex items-center gap-1"><Calendar size={11} /> Entrega</p>
                            <p className="text-sm font-black text-[#241F1B] mt-0.5">{fechaCorta(work.expectedDate)}</p>
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-widest text-[#5E554E] font-black flex items-center gap-1"><Palette size={11} /> Estado / pieza</p>
                            <p className="text-xs font-bold text-[#241F1B] mt-0.5 truncate">
                                {labStatusLabel(work.data?.status || work.status)}
                                {work.tooth ? ` · Pieza ${work.tooth}` : ''}
                                {work.shade ? ` · ${work.shade}` : ''}
                            </p>
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-widest text-[#5E554E] font-black flex items-center gap-1"><MessageSquare size={11} /> Mensajes</p>
                            <p className="text-xs font-bold text-[#241F1B] mt-0.5">{messages.length}</p>
                        </div>
                    </div>

                    {/* Hilo + compositor */}
                    <div>
                        <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black mb-2">
                            Conversación con el laboratorio{messages.length > 0 ? ` (${messages.length})` : ''}
                        </p>
                        <LabChatThread
                            messages={messages}
                            viewer="clinic"
                            onSend={enviar}
                            emptyText="Sin mensajes aún. Escribe abajo para coordinar este trabajo con el laboratorio."
                            placeholder="Escribe un mensaje al laboratorio..."
                        />
                    </div>

                    <p className="text-[11px] text-[#5E554E] font-bold flex items-start gap-1.5 leading-relaxed">
                        <ShieldCheck size={13} className="text-[#5F7A61] shrink-0 mt-0.5" />
                        El hilo se guarda cifrado en tránsito junto al trabajo y solo lo ven la clínica y el laboratorio asignado.
                    </p>
                </div>
            </div>
        </div>
    );
}
