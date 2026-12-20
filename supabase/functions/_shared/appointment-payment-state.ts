/**
 * Reglas puras de idempotencia para el webhook de pagos de citas.
 *
 * La base de datos aplica las condiciones (`data->>status = pending_payment`
 * y `data->>notified = false`) de forma atómica; estas funciones deciden qué
 * acción corresponde según la foto leída y construyen los merges parciales.
 * Se mantienen separadas del handler para poder probarlas sin Supabase/Deno.
 */

export type AppointmentNextStatus = "agendado" | "rechazado" | "pending_payment";
export type AppointmentPaymentAction = "transition" | "retry_notification" | "idempotent" | "skip";

export interface AppointmentPaymentActionInput {
    currentStatus: string | null;
    currentPaymentId?: unknown;
    currentNotified?: unknown;
    nextStatus: AppointmentNextStatus;
    paymentId: string;
}

/**
 * Decide la acción para una notificación de pago ya verificada.
 *
 * - pending_payment: solo una entrega debe hacer la transición (la condición
 *   atómica del UPDATE decide cuál si hay carrera).
 * - agendado + mismo pago + notified === false: el intento anterior no pudo
 *   enviar la notificación; se reintenta sin tocar el estado de la cita.
 * - agendado + mismo pago + notified === true (o sin marca, filas legadas):
 *   entrega duplicada idempotente; no se reenvía.
 * - cualquier otro estado (rechazado, cancelado, expirado, otro pago): skip.
 */
export function resolveAppointmentPaymentAction({
    currentStatus,
    currentPaymentId,
    currentNotified,
    nextStatus,
    paymentId,
}: AppointmentPaymentActionInput): AppointmentPaymentAction {
    const samePayment =
        Boolean(paymentId) && String(currentPaymentId ?? "") === String(paymentId);

    if (currentStatus === "pending_payment") return "transition";

    if (currentStatus === "agendado" && samePayment) {
        if (nextStatus === "agendado" && currentNotified === false) {
            return "retry_notification";
        }
        return "idempotent";
    }

    return "skip";
}

/** Merge parcial del JSONB: conserva consentimiento, token, paciente, etc. */
export function buildMergedAppointmentData(
    currentData: Record<string, unknown>,
    {
        nextStatus,
        paymentStatus,
        paymentId,
        now,
    }: {
        nextStatus: AppointmentNextStatus;
        paymentStatus: unknown;
        paymentId: string;
        now: string;
    },
): Record<string, unknown> {
    return {
        ...currentData,
        status: nextStatus,
        payment_status: paymentStatus,
        mp_payment_id: paymentId,
        // false = el intento de notificación aún no terminó con éxito. El
        // handler lo cambia a true solo al reclamar el envío.
        notified: false,
        updated_at: now,
    };
}

/** Cambia solo la marca de notificación conservando el resto del JSONB. */
export function withAppointmentNotified(
    data: Record<string, unknown>,
    notified: boolean,
    now: string,
): Record<string, unknown> {
    return { ...data, notified, updated_at: now };
}
