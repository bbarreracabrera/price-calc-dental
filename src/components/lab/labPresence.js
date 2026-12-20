// src/components/lab/labPresence.js
// ============================================================================
// ESTADO EN LÍNEA DEL LABORATORIO INVITADO — helpers puros + heartbeat
// ----------------------------------------------------------------------------
// Sin migración: el lab invitado (rol 'lab' en team) puede actualizar su propia
// fila de team.data.last_seen (policy "Aislamiento total del Equipo"), y la
// clínica ya recibe team en LabView (data aplanada). El portal del lab manda un
// heartbeat cada PRESENCE_HEARTBEAT_MS; si el último latido tiene menos de
// PRESENCE_WINDOW_MS se muestra "En línea". Si no hay team row (lab tenant,
// p. ej. labs.admin_email sin invitación), no hay estado: se muestra "sin señal"
// solo si el llamador lo pide.
// ============================================================================

export const PRESENCE_WINDOW_MS = 2 * 60 * 1000;
export const PRESENCE_HEARTBEAT_MS = 45 * 1000;

const ahoraMs = () => Date.now();

/** ¿El último latido está dentro de la ventana de "en línea"? */
export function isOnline(lastSeen, now = ahoraMs(), windowMs = PRESENCE_WINDOW_MS) {
    if (!lastSeen) return false;
    const t = new Date(lastSeen).getTime();
    if (Number.isNaN(t)) return false;
    const delta = now - t;
    // Tolerancia a relojes ligeramente adelantados (hasta 1 min), sin aceptar
    // fechas futuras absurdas como "en línea".
    return delta >= -60 * 1000 && delta <= windowMs;
}

/** Texto relativo de la última conexión (es-CL). */
export function relativeLastSeen(lastSeen, now = ahoraMs()) {
    if (!lastSeen) return '';
    const t = new Date(lastSeen).getTime();
    if (Number.isNaN(t)) return '';
    const seg = Math.max(0, Math.floor((now - t) / 1000));
    if (seg < 60) return 'hace instantes';
    const min = Math.floor(seg / 60);
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.floor(h / 24);
    if (d < 7) return `hace ${d} d`;
    return new Date(t).toLocaleDateString('es-CL');
}

/**
 * Estado de presencia listo para UI.
 * @returns {{online: boolean, label: string, lastSeen: string|null}}
 */
export function describePresence(lastSeen, now = ahoraMs()) {
    if (isOnline(lastSeen, now)) {
        return { online: true, label: 'En línea', lastSeen: lastSeen || null };
    }
    if (lastSeen && !Number.isNaN(new Date(lastSeen).getTime())) {
        return { online: false, label: `Última conexión ${relativeLastSeen(lastSeen, now)}`, lastSeen };
    }
    return { online: false, label: 'Sin conexión registrada', lastSeen: null };
}

/** Busca al miembro del equipo que corresponde al email del laboratorio. */
export function findLabMember(team, labEmail) {
    if (!Array.isArray(team) || !labEmail) return null;
    const wanted = String(labEmail).trim().toLowerCase();
    return team.find(m => m && String(m.email || '').trim().toLowerCase() === wanted) || null;
}

/**
 * Presencia del lab para la clínica a partir del arreglo `team` de LabView
 * (miembros aplanados: {..., email, role, last_seen}).
 * @returns {{known: boolean, online: boolean, label: string, lastSeen: string|null}}
 */
export function getLabPresence(team, labEmail, now = ahoraMs()) {
    const member = findLabMember(team, labEmail);
    if (!member) {
        return { known: false, online: false, label: 'Sin señal en línea', lastSeen: null };
    }
    const lastSeen = member.last_seen || member.data?.last_seen || null;
    const estado = describePresence(lastSeen, now);
    return { known: true, ...estado };
}
