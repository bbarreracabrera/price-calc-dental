/**
 * F7: transiciones de estado validadas para el enlace clínica↔lab
 * (public.clinic_labs, columna data.estado).
 * =====================================================================
 *
 * Estados: 'pendiente' | 'activa' | 'rechazada' (data.requested_by marca
 * quién puso la solicitud: 'clinic' | 'lab').
 *
 * Reglas (M1):
 *  - pendiente → activa | rechazada: SOLO el destinatario de la solicitud
 *    (la parte que NO puso requested_by). El creador puede retirar su
 *    propia solicitud pendiente (pendiente → rechazada = retirar), pero
 *    NUNCA aceptarla (bloqueo de auto-aceptar).
 *  - rechazada → pendiente: re-solicitud (cualquiera de las partes).
 *  - activa → rechazada: "Terminar enlace" (cualquiera de las partes; el
 *    caller agrega la nota terminado_por_clinica/terminado_por_lab).
 *  - Cualquier otra transición (activa→pendiente, etc.) se bloquea.
 *
 * El helper es de VALIDACIÓN pura (no toca Supabase): cada punto que
 * cambia estado (LabShell aceptar/rechazar/retirar/terminar,
 * FindLabsSection aceptar/rechazar/terminar) lo consulta antes del
 * UPDATE y muestra el motivo si la transición no está permitida.
 */

export const ESTADOS_ENLACE = ['pendiente', 'activa', 'rechazada'];

/**
 * setEstadoEnlace(actual, nuevo, requester, requestedBy)
 *
 * @param {string} actual      Estado actual del enlace ('pendiente' por
 *                             defecto para filas legacy sin estado).
 * @param {string} nuevo       Estado destino.
 * @param {string} requester   Parte que ejecuta el cambio: 'clinic'|'lab'.
 * @param {string} requestedBy Parte que puso la solicitud
 *                             (link.data.requested_by): 'clinic'|'lab'.
 * @returns {{ ok: boolean, motivo?: string }}
 */
export function setEstadoEnlace(actual, nuevo, requester, requestedBy) {
    if (!ESTADOS_ENLACE.includes(nuevo)) {
        return { ok: false, motivo: `Estado destino inválido: ${nuevo}` };
    }
    const desde = actual || 'pendiente';
    if (desde === nuevo) {
        return { ok: false, motivo: 'El enlace ya está en ese estado' };
    }
    // Re-solicitud tras rechazo (cualquiera de las partes).
    if (desde === 'rechazada' && nuevo === 'pendiente') return { ok: true };
    // Pendiente → rechazada: el destinatario rechaza, o el creador retira
    // su propia solicitud ("Retirar solicitud").
    if (desde === 'pendiente' && nuevo === 'rechazada') return { ok: true };
    // Pendiente → activa: SOLO el destinatario (el que NO puso la
    // solicitud). Bloquea auto-aceptar: el creador no puede aceptarla.
    if (desde === 'pendiente' && nuevo === 'activa') {
        if (requester && requester === requestedBy) {
            return { ok: false, motivo: 'quien creó la solicitud no puede aceptarla' };
        }
        return { ok: true };
    }
    // Activa → rechazada: terminar el enlace (cualquiera de las partes).
    if (desde === 'activa' && nuevo === 'rechazada') return { ok: true };
    return { ok: false, motivo: `transición no permitida: ${desde} → ${nuevo}` };
}
