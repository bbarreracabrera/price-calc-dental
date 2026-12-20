// Mensajería unificada para errores de saas-subscribe (suscripción nueva y
// renovación). Con SAAS_BILLING_ENABLED ausente la Edge Function responde
// 503 { error: 'billing_not_enabled', message: '...' }: es un estado
// temporario por diseño (cobro apagado hasta decisión del dueño), no una
// falla técnica, así que la UI debe mostrarlo como tal y no como error
// genérico "intentaste más tarde".

/** Mensaje de UI cuando el cobro está apagado server-side. */
export const BILLING_DISABLED_MESSAGE = 'Cobros deshabilitados temporalmente';

/** true si el payload de saas-subscribe marca cobro deshabilitado. */
export function isBillingNotEnabled(payload) {
    return payload?.error === 'billing_not_enabled';
}

/**
 * Extrae el cuerpo JSON que supabase-js trae en `error.context`
 * (FunctionsHttpError). Devuelve null si no hay cuerpo legible.
 */
export async function readInvokeErrorPayload(fnError) {
    try {
        return (await fnError?.context?.json?.()) ?? null;
    } catch {
        return null;
    }
}

/**
 * Mensaje de UI para el payload de saas-subscribe (data exitosa con error
 * de negocio, o cuerpo del error HTTP). Siempre devuelve un string.
 */
export function saasSubscribeUserMessage(payload, fallback) {
    if (isBillingNotEnabled(payload)) return BILLING_DISABLED_MESSAGE;
    return payload?.message || payload?.error || fallback;
}
