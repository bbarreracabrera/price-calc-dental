// src/components/lab/labChat.js
// ============================================================================
// CHAT CLÍNICA ↔ LABORATORIO POR TRABAJO — helpers puros (sin React/Supabase)
// ----------------------------------------------------------------------------
// Persistencia (sin migración): lab_works.data.messages, un arreglo JSONB:
//   [{ id, from: 'clinic' | 'lab', text, at, readLab, readClinic }]
//
// - readLab:    true cuando el LABORATORIO ya leyó un mensaje de la clínica.
//               Los mensajes históricos de clínica sin flag cuentan como no
//               leídos para el lab (comportamiento previo).
// - readClinic: true cuando la CLÍNICA ya leyó un mensaje del laboratorio.
//               Solo los mensajes nuevos del lab llevan readClinic:false; los
//               históricos sin flag se consideran leídos para no llenar de
//               badges trabajos viejos.
//
// El flag del emisor siempre queda en true (quien escribe ya leyó lo suyo).
// Un mensaje del lab nace readLab:true/readClinic:false; uno de la clínica
// nace readLab:false/readClinic:true.
//
// Límite de concurrencia conocido: el hilo vive en un solo JSONB (no hay tabla
// de mensajes ni RPC atómica). labChatService relee la fila justo antes de
// escribir para minimizar la ventana; si clínica y lab escriben en el mismo
// instante, la última escritura gana. Ver reporte / docs de limitaciones.
// ============================================================================

export const CHAT_MAX_LENGTH = 2000;
export const CHAT_MAX_MESSAGES = 300;

const FROM_VALUES = ['clinic', 'lab'];

/** Normaliza el arreglo crudo de mensajes sin mutar la entrada. */
export function normalizeMessages(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const m of raw) {
        if (!m || typeof m !== 'object') continue;
        const text = typeof m.text === 'string' ? m.text : '';
        if (!text.trim()) continue;
        out.push({
            id: String(m.id || ''),
            from: m.from === 'clinic' ? 'clinic' : 'lab',
            text,
            at: m.at || null,
            // El emisor ya leyó lo suyo. Los históricos SIN flag del lab se
            // consideran leídos por la clínica (no generan badge retroactivo);
            // solo un readClinic:false explícito (mensajes nuevos) cuenta como
            // no leído. Los históricos de clínica sin readLab siguen contando
            // como no leídos para el lab (comportamiento previo).
            readLab: m.from === 'clinic' ? m.readLab === true : true,
            readClinic: m.from === 'clinic' ? true : m.readClinic !== false,
        });
    }
    return out;
}

/** Crea un mensaje nuevo (texto recortado, tope de largo). Devuelve null si es inválido. */
export function buildChatMessage(from, text, now = Date.now()) {
    if (!FROM_VALUES.includes(from)) return null;
    const limpio = String(text ?? '').replace(/\r\n/g, '\n').trim().slice(0, CHAT_MAX_LENGTH);
    if (!limpio) return null;
    const ts = Number.isFinite(now) ? now : Date.now();
    return {
        id: `m_${ts}_${Math.random().toString(36).slice(2, 8)}`,
        from,
        text: limpio,
        at: new Date(ts).toISOString(),
        readLab: from === 'lab',
        readClinic: from === 'clinic',
    };
}

/** Agrega un mensaje al final (normaliza y recorta al máximo de mensajes). */
export function appendChatMessage(rawMessages, message) {
    if (!message || typeof message !== 'object') return normalizeMessages(rawMessages);
    const base = normalizeMessages(rawMessages);
    const nuevo = {
        id: String(message.id || ''),
        from: message.from === 'clinic' ? 'clinic' : 'lab',
        text: String(message.text || ''),
        at: message.at || null,
        readLab: message.readLab === true,
        readClinic: message.readClinic === true,
    };
    if (!nuevo.text.trim()) return base;
    const todos = [...base, nuevo];
    return todos.length > CHAT_MAX_MESSAGES ? todos.slice(todos.length - CHAT_MAX_MESSAGES) : todos;
}

/** Mensajes de la clínica aún no leídos por el laboratorio. */
export function countUnreadForLab(rawMessages) {
    return normalizeMessages(rawMessages).filter(m => m.from === 'clinic' && m.readLab !== true).length;
}

/**
 * Mensajes del laboratorio aún no leídos por la clínica.
 * Solo cuenta los que traen readClinic:false explícito (los históricos sin
 * flag se normalizan a readClinic:true y no generan badge; ver cabecera).
 */
export function countUnreadForClinic(rawMessages) {
    return normalizeMessages(rawMessages).filter(m => m.from === 'lab' && m.readClinic === false).length;
}

export function hasUnreadForLab(rawMessages) {
    return countUnreadForLab(rawMessages) > 0;
}

export function hasUnreadForClinic(rawMessages) {
    return countUnreadForClinic(rawMessages) > 0;
}

/** Marca como leídos por el laboratorio todos los mensajes de la clínica. */
export function markReadForLab(rawMessages) {
    return normalizeMessages(rawMessages).map(m => (m.from === 'clinic' ? { ...m, readLab: true } : m));
}

/** Marca como leídos por la clínica todos los mensajes del laboratorio. */
export function markReadForClinic(rawMessages) {
    return normalizeMessages(rawMessages).map(m => (m.from === 'lab' ? { ...m, readClinic: true } : m));
}

/** Último mensaje del hilo (o null). */
export function lastChatMessage(rawMessages) {
    const msgs = normalizeMessages(rawMessages);
    return msgs.length ? msgs[msgs.length - 1] : null;
}

/** Texto corto para previews/notificaciones (sin saltos de línea, máx. `max`). */
export function chatPreview(rawMessages, max = 80) {
    const last = lastChatMessage(rawMessages);
    if (!last) return '';
    const plano = last.text.replace(/\s+/g, ' ').trim();
    return plano.length > max ? `${plano.slice(0, Math.max(1, max - 1))}…` : plano;
}
