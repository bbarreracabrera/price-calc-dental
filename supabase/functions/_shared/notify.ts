/**
 * Notificación de nueva reserva al admin de la clínica (Resend).
 *
 * La lógica de envío de `notify-booking` vive en la Edge Function del mismo
 * nombre (exige JWT de sesión; ver PENDIENTES.md). El webhook de MercadoPago
 * NO tiene JWT de usuario (viene firmado de MP), así que no puede invocarla
 * con el header Authorization de un usuario: por eso este módulo duplica la
 * parte mínima del envío (RESEND_API_KEY + template) y se consume desde
 * `mercadopago-webhook` cuando el pago se aprueba (el flujo de reserva pública
 * con pago NO manda la notificación desde el cliente: sale solo del webhook).
 *
 * REQUERIDO: secret RESEND_API_KEY (y opcional RESEND_FROM_EMAIL) en Supabase.
 */

export interface BookingNotificationData {
    clinicEmail: string;
    clinicName?: string | null;
    clinicPhone?: string | null;
    clinicAddress?: string | null;
    patientName: string;
    patientEmail?: string | null;
    patientPhone?: string | null;
    date?: string | null;
    time?: string | null;
    treatment?: string | null;
    /** true cuando la notificación sale del webhook tras pago aprobado. */
    paid?: boolean;
}

export function buildBookingEmail(d: BookingNotificationData): { subject: string; html: string } {
    const clinicName = d.clinicName || d.clinicEmail.split('@')[0] || 'la clínica';
    const subject = d.paid
        ? `✅ Nueva cita confirmada con pago — ${clinicName}`
        : `🗓️ Nueva cita agendada — ${clinicName}`;

    const dateFormatted = d.date
        ? new Date(`${d.date}T12:00:00`).toLocaleDateString('es-CL', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
        })
        : '—';

    const row = (label: string, value: string | null | undefined) =>
        value ? `<div class="card-row"><span class="card-label">${label}</span><span class="card-value">${escapeHtml(String(value))}</span></div>` : '';

    const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
body{margin:0;padding:0;background:#FDFBF7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
.wrapper{max-width:600px;margin:0 auto;background:#FDFBF7;border:1px solid #DFD2C4;border-radius:16px;overflow:hidden}
.header{background:#312923;padding:24px 32px;color:#fff}
.header-logo{font-weight:700;font-size:16px}
.header-logo span{color:#CBAAA2}
.content{padding:32px}
.badge{display:inline-block;padding:4px 12px;background:rgba(91,102,81,0.1);border:1px solid rgba(91,102,81,0.3);border-radius:999px;font-size:11px;font-weight:600;color:#5B6651;margin-bottom:16px;letter-spacing:1px;text-transform:uppercase}
.title{font-size:22px;font-weight:700;color:#312923;margin:0 0 12px;line-height:1.3}
.text{color:#9A8F84;font-size:14px;line-height:1.7;margin:0 0 24px}
.card{background:#fff;border:1px solid #DFD2C4;border-radius:12px;padding:20px;margin:0 0 24px}
.card-row{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #f0ebe4;font-size:14px}
.card-row:last-child{border-bottom:none}
.card-label{color:#9A8F84;font-weight:500}
.card-value{color:#312923;font-weight:700}
.footer{background:#fff;border-top:1px solid #DFD2C4;padding:16px 32px;text-align:center}
.footer p{font-size:11px;color:#9A8F84;margin:0}
</style></head>
<body><div class="wrapper">
<div class="header"><div class="header-logo">Chronoa<span>Dental</span></div></div>
<div class="content">
<div class="badge">${d.paid ? 'Cita confirmada (pago aprobado)' : 'Nueva reserva'}</div>
<h1 class="title">${d.paid ? 'Nuevo paciente confirmado con pago' : 'Nueva reserva online'}</h1>
<p class="text">Un paciente reservó una cita en <strong>${escapeHtml(clinicName)}</strong>${d.paid ? ' y el pago fue <strong>aprobado</strong> por MercadoPago' : ''}.</p>
<div class="card">
  ${row('Paciente', d.patientName)}
  ${row('Teléfono', d.patientPhone)}
  ${row('Email', d.patientEmail)}
  ${row('Fecha', dateFormatted)}
  ${row('Hora', d.time)}
  ${row('Tratamiento', d.treatment)}
  ${row('Dirección', d.clinicAddress)}
</div>
<p class="text" style="font-size:12px">Puedes contactar al paciente directamente para confirmar cualquier detalle.</p>
</div>
<div class="footer"><p>Enviado por Chronoa Solutions</p></div>
</div></body></html>`;

    return { subject, html };
}

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Envía la notificación al admin de la cita. Nunca lanza: devuelve el
 * resultado para que el caller decida (la cita ya quedó confirmada; un fallo
 * de email no debe romper el webhook).
 *
 * `retryable` distingue fallos transitorios (red, 408/425/429/5xx) de
 * configuración/errores permanentes (p. ej. RESEND_API_KEY ausente o 4xx).
 * El webhook solo debe devolver 500 a MercadoPago en los primeros.
 */
export function isRetryableResendStatus(status: number): boolean {
    return status === 408 || status === 425 || status === 429 || status >= 500;
}

export async function sendBookingNotificationToAdmin(
    d: BookingNotificationData,
): Promise<{ sent: boolean; error?: string; retryable?: boolean }> {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
        console.warn("[notify] RESEND_API_KEY no configurada: no se envía notificación de reserva");
        return { sent: false, error: "RESEND_API_KEY no configurada", retryable: false };
    }
    // Fallback legacy pendiente de retiro (PENDIENTES B1): configurar
    // RESEND_FROM_EMAIL=hola@chronoasolutions.cl en los secrets.
    const FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") || "hola@shiningclouddental.cl";
    let subject: string;
    let html: string;
    try {
        ({ subject, html } = buildBookingEmail(d));
    } catch (e) {
        // Un dato malformado (p. ej. clinicEmail ausente en una fila legada) es
        // permanente: reintentar no lo arregla y no debe crear un bucle 500.
        console.error("[notify] payload inválido para construir el email:", e);
        return { sent: false, error: "invalid_notification_payload", retryable: false };
    }
    try {
        const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${RESEND_API_KEY}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                from: `Chronoa Solutions <${FROM_EMAIL}>`,
                to: [d.clinicEmail],
                subject,
                html,
            }),
        });
        if (!res.ok) {
            const errText = await res.text();
            console.error("[notify] Resend error:", errText);
            return {
                sent: false,
                error: `Resend ${res.status}`,
                retryable: isRetryableResendStatus(res.status),
            };
        }
        return { sent: true };
    } catch (e) {
        console.error("[notify] error enviando email:", e);
        return { sent: false, error: "network_error", retryable: true };
    }
}
