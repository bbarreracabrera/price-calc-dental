import React from 'react';
import { MessageSquare } from 'lucide-react';

/**
 * Botón "Chat" de un trabajo en la vista de laboratorio de la clínica.
 * Muestra badge con los mensajes del laboratorio aún no leídos por la clínica.
 */
export default function LabChatButton({ unread = 0, onClick, className = '', label = 'Chat', compact = false }) {
    const n = Number(unread) || 0;
    return (
        <button
            type="button"
            onClick={onClick}
            title={n > 0 ? `Chat con el laboratorio (${n} sin leer)` : 'Chat con el laboratorio'}
            aria-label={n > 0 ? `Abrir chat con el laboratorio, ${n} mensajes sin leer` : 'Abrir chat con el laboratorio'}
            data-chat-unread={n}
            className={`relative inline-flex items-center justify-center gap-1.5 ${compact ? 'p-2' : 'px-3 py-2'} rounded-[3px] text-[11px] font-black uppercase tracking-widest bg-[#D3A9A0]/15 text-[#7D4A43] hover:bg-[#7D4A43] hover:text-white border border-[#D3A9A0]/40 hover:border-[#7D4A43] transition-all ${className}`}
        >
            <MessageSquare size={14} />
            {!compact && <span>{label}</span>}
            {n > 0 && (
                <span className="ml-0.5 min-w-[17px] h-[17px] px-1 inline-flex items-center justify-center rounded-full bg-[#46523C] text-white text-[10px] font-black leading-none">
                    {n > 99 ? '99+' : n}
                </span>
            )}
        </button>
    );
}
