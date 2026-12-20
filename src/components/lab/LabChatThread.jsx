import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send } from 'lucide-react';
import { CHAT_MAX_LENGTH, normalizeMessages } from './labChat.js';

const horaCorta = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/**
 * Hilo de chat clínica ↔ laboratorio reutilizable.
 * - viewer: 'clinic' | 'lab' (quién mira; sus mensajes van a la derecha).
 * - messages: arreglo crudo de lab_works.data.messages.
 * - onSend(text): async; devuelve false si falló (mantiene el borrador).
 * - emptyText / placeholder / disabled.
 * Persistencia y refresco los decide el padre (labChatService).
 */
export default function LabChatThread({
    messages,
    viewer,
    onSend,
    disabled = false,
    emptyText = 'Sin mensajes aún.',
    placeholder = 'Escribe un mensaje…',
    maxLength = CHAT_MAX_LENGTH,
    className = '',
}) {
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    const endRef = useRef(null);
    const lista = normalizeMessages(messages);
    const total = lista.length;

    useEffect(() => {
        if (total > 0) endRef.current?.scrollIntoView({ block: 'end' });
    }, [total]);

    const enviar = async () => {
        const texto = draft.trim();
        if (!texto || sending || disabled || typeof onSend !== 'function') return;
        setSending(true);
        try {
            const ok = await onSend(texto);
            if (ok !== false) setDraft('');
        } finally {
            setSending(false);
        }
    };

    const onKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            enviar();
        }
    };

    return (
        <div className={className}>
            {total === 0 ? (
                <p className="text-xs text-[#8A7F74] font-bold italic py-1">{emptyText}</p>
            ) : (
                <div
                    className="max-h-64 overflow-y-auto custom-scrollbar bg-[#FBFAF8]/60 border border-[#D9D2C7]/40 rounded-[3px] p-3 space-y-2"
                    role="log"
                    aria-label="Conversación clínica y laboratorio"
                    aria-live="polite"
                >
                    {lista.map((m, i) => {
                        const propio = m.from === viewer;
                        const leido = viewer === 'lab' ? m.readClinic : m.readLab;
                        const quien = m.from === 'clinic' ? 'Clínica' : 'Laboratorio';
                        const cuando = horaCorta(m.at);
                        return (
                            <div key={m.id || `${m.at || 'msg'}-${i}`} className={`flex ${propio ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-[85%] px-3 py-2 rounded-[3px] ${
                                    propio
                                        ? 'bg-[#46523C] text-white rounded-br-sm'
                                        : 'bg-white border border-[#D9D2C7]/70 text-[#241F1B] rounded-bl-sm'
                                }`}>
                                    <p className={`text-[10px] font-black uppercase tracking-widest mb-0.5 ${propio ? 'text-white/70' : 'text-[#5E554E]'}`}>
                                        {propio ? 'Tú' : quien} · {cuando}
                                        {propio && (
                                            <span className={`ml-1 normal-case tracking-normal ${leido ? 'text-white/90' : 'text-white/60'}`}>
                                                · {leido ? 'Leído' : 'Enviado'}
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
                                </div>
                            </div>
                        );
                    })}
                    <div ref={endRef} />
                </div>
            )}

            <div className="flex items-center gap-2 mt-3">
                <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                    maxLength={maxLength}
                    disabled={disabled || sending}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    className="flex-1 min-w-0 px-4 py-2.5 bg-white border border-[#D9D2C7] rounded-[3px] text-sm text-[#241F1B] placeholder-[#8A7F74] focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors disabled:opacity-60"
                />
                <button
                    type="button"
                    onClick={enviar}
                    disabled={!draft.trim() || sending || disabled}
                    aria-label="Enviar mensaje"
                    title="Enviar mensaje"
                    className={`p-2.5 rounded-[3px] transition-colors shrink-0 ${draft.trim() && !sending && !disabled ? 'bg-[#241F1B] text-white hover:bg-[#1a1512]' : 'bg-[#FBFAF8] text-[#D9D2C7] cursor-not-allowed'}`}
                >
                    {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                </button>
            </div>
            <p className="mt-1.5 text-[10px] text-[#8A7F74] font-bold flex items-center gap-1">
                <MessageSquare size={10} /> El hilo queda guardado en este trabajo (Enter envía).
            </p>
        </div>
    );
}
