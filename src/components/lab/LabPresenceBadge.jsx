import React, { useEffect, useState } from 'react';
import { getLabPresence } from './labPresence.js';

// Reloj encapsulado fuera del render (regla purity de react-hooks).
const ahoraMs = () => Date.now();

/**
 * Indicador "En línea / Última conexión…" del laboratorio invitado.
 * - team: arreglo aplanado que ya recibe LabView ({...data, id}).
 * - labEmail: work.lab_email.
 * - showUnknown: si true muestra "Sin señal" cuando el lab no es miembro del
 *   team (p. ej. lab tenant enlazado, sin heartbeat visible para la clínica).
 * Se refresca cada 30 s para que "En línea" caduque aunque no haya cambios.
 */
export default function LabPresenceBadge({ team, labEmail, showUnknown = false, className = '' }) {
    const [, setTick] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setTick(t => t + 1), 30000);
        return () => clearInterval(timer);
    }, []);

    const p = getLabPresence(team, labEmail, ahoraMs());
    if (!p.known && !showUnknown) return null;

    const texto = p.known ? p.label : 'Sin señal';
    const estado = p.known ? (p.online ? 'online' : 'offline') : 'unknown';
    const color = p.online ? 'bg-[#5F7A61]' : (p.known ? 'bg-[#B9AFA3]' : 'bg-[#D9D2C7]');

    return (
        <span
            className={`inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#5E554E] ${className}`}
            title={p.known ? texto : 'Este laboratorio no envía señal en línea desde el portal de trabajos'}
            data-lab-presence={estado}
        >
            <span className={`inline-block w-1.5 h-1.5 rounded-full ${color} ${p.online ? 'shadow-[0_0_0_2px_rgba(95,122,97,0.2)]' : ''}`} aria-hidden="true" />
            <span className="truncate max-w-[150px]">{texto}</span>
        </span>
    );
}
