# README-PAGO-FLUJO: flujo de pago de la reserva pública

Este documento describe el flujo de pago de la reserva pública (PublicBooking →
MercadoPago → webhook) después de esta tanda de fixes, qué cambió en cada archivo
y cómo probarlo de punta a punta.

## Problemas corregidos

1. **Popup bloqueado SIEMPRE**: `window.open(init_point)` se ejecutaba después de
   varios `await` (create-booking + create-payment + notify), así que el
   navegador lo bloqueaba en PC y móvil. Ahora la redirección a MercadoPago es
   en la **misma pestaña** (`window.location.href = init_point`); MP es
   responsive y el flujo vuelve a la reserva con las back_urls.
2. **Back_urls a rutas inexistentes** (`/payment-success`, etc.): ahora vuelven
   a la MISMA reserva pública con el resultado del pago y el `cancel_token` de
   la cita: `?pago=success|pending|failure&cancel=<cancel_token>&reserva=<slug>`.
   El `cancel_token` se lee server-side de `appointments.data` (nunca del body).
3. **Consulta de estado sin exponer citas**: nueva Edge Function pública
   `payment-status` (rate limit 20/h por IP) que recibe `{ cancel_token }` y
   devuelve SOLO `{ status }` (`agendado | pending_payment | rechazado |
   cancelado`), nada de PII. `PublicBooking` ya NO consulta `appointments`
   directo ni usa `localStorage.pending_appointment_id`.
4. **Webhook destruía data**: `mercadopago-webhook` reemplazaba el JSONB
   `data` completo (perdiendo cancel_token, consent, teléfono, etc.). Ahora hace
   fetch del `data` actual y guarda `{ ...dataActual, status, payment_status,
   mp_payment_id, updated_at }` (merge parcial). Además es idempotente: si la
   cita ya quedó `agendado` con el mismo `mp_payment_id`, no reprocesa.
5. **Notificación solo tras pago aprobado**: el flujo con pago ya no llama a
   `notify-booking` desde el cliente. Al aprobarse el pago, el webhook envía la
   notificación al `admin_email` de la cita reutilizando la lógica de envío
   (`_shared/notify.ts`, template del mismo estilo; `notify-booking` exige JWT
   de sesión y el webhook no lo tiene, por eso la porción de envío vive en el
   módulo compartido). El flujo gratis (sin pago) sigue notificando desde el
   cliente igual que antes.
6. **Expiración de citas sin pagar**: nueva migración
   `20261206120000_pending_expiration.sql` con la función SECURITY DEFINER
   `public.expire_pending_appointments()` (cancela las `pending_payment` con
   `data.updated_at` de hace más de 2 horas → `status='cancelado'` con
   `canceled_reason='Pago no completado'`) y schedule pg_cron
   `expire-pending-bookings` cada 15 min (idempotente: unschedule + schedule).
7. **UI de vuelta**: pantallas de confirmación/reintento en `PublicBooking`
   según `?pago=` + estado real consultado a `payment-status`, con CTA
   "Reintentar el pago" (reinvoca `create-payment` con el mismo `cancel_token`,
   válido porque la cita sigue `pending_payment`; tras un rechazo,
   `create-payment` la resetea a `pending_payment` con merge parcial) y
   "Volver al inicio".

## Archivos modificados / creados (rutas relativas al repo)

| Archivo | Cambio |
| --- | --- |
| `src/components/PublicBooking.jsx` | Redirección misma pestaña, sin popup ni localStorage, notify solo en flujo gratis, pantallas de vuelta (success/pending/failure/expirada/error) con `payment-status` + CTA de reintento. |
| `src/App.jsx` | Fallback de enrutamiento: `?pago=...&cancel=...` sin `?reserva=` cae en PublicBooking (no en CancelBooking). |
| `supabase/functions/create-payment/index.ts` | Back_urls a la reserva con `pago`/`cancel`/`reserva`; FRONTEND_URL = Origin del request con fallback a secret `SaaS_FRONTEND_URL` y default `https://shiningclouddental.vercel.app`; path anónimo resuelve la cita por id o por `cancel_token` y permite reintento tras rechazo (reset a `pending_payment`, merge parcial); path admin también usa back_urls correctas (token + slug leídos server-side). |
| `supabase/functions/payment-status/index.ts` | NUEVA función pública: `{ cancel_token }` → `{ status }`; rate limit 20/h por IP; solo UUID v4; 403 genérico ante cualquier fallo; sin PII. |
| `supabase/functions/mercadopago-webhook/index.ts` | Merge parcial de `data` (conserva cancel_token/consent/teléfono/etc.), idempotencia por `mp_payment_id`, y notificación al admin vía `_shared/notify.ts` cuando el pago es `approved`. |
| `supabase/functions/_shared/notify.ts` | NUEVO módulo compartido: porción de envío de notify-booking (Resend) reutilizable desde el webhook, con escape HTML y marca de idempotencia (`data.notified`). |
| `supabase/migrations/20261206120000_pending_expiration.sql` | NUEVA migración: `expire_pending_appointments()` + pg_cron cada 15 min. |

NO se tocaron: `create-booking`, visores, SystemModals/AuthScreen.

## Flujo completo (con pago)

1. Paciente abre `https://<frontend>/?reserva=<slug>` (PublicBooking).
2. Completa datos y confirma → `create-booking` inserta la cita con
   `status='pending_payment'` y `cancel_token` (UUID) en `data`. **No se envía
   ninguna notificación todavía.**
3. `create-payment` (path anónimo, exige `cancel_token`, monto/token MP
   server-side) crea la preferencia con:
   - `back_urls.success = <Origin>/?pago=success&cancel=<token>&reserva=<slug>`
   - `back_urls.pending = <Origin>/?pago=pending&cancel=<token>&reserva=<slug>`
   - `back_urls.failure = <Origin>/?pago=failure&cancel=<token>&reserva=<slug>`
   - `notification_url = <SUPABASE_URL>/functions/v1/mercadopago-webhook?clinic=<admin_email>`
4. El navegador navega a `init_point` en la misma pestaña.
5. Al terminar, MP redirige a la reserva con `?pago=...`. PublicBooking llama a
   `payment-status` con el `cancel_token` y muestra:
   - `agendado` → confirmación (webhook llegó antes) + "Volver al inicio".
   - `pending_payment` con `pago=success` → "Estamos confirmando tu pago"
     (el webhook puede tardar unos segundos).
   - `pending_payment` con `pago=pending|failure` → "Tu pago está pendiente" +
     CTA reintentar.
   - `rechazado` → "El pago fue rechazado" + CTA reintentar.
   - `cancelado` → "La reserva expiró" (el cron la canceló) + "Volver al inicio".
6. El webhook (firmado, `MP_WEBHOOK_SECRET`) consulta el pago en MP y:
   - `approved` → merge parcial a `status='agendado'` + email al admin
     (`_shared/notify.ts`, `paid: true`, marca `data.notified=true`).
   - `rejected|cancelled` → merge parcial a `status='rechazado'`.
7. Si el paciente nunca paga, el cron `expire-pending-bookings` (cada 15 min)
   cancela la cita 2 h después del último `data.updated_at`. El reintento de
   pago tras rechazo renueva ese timestamp (reset en `create-payment`).

FRONTEND_URL de las back_urls: `req.headers.get('origin')` si existe, con
fallback a la secret `SaaS_FRONTEND_URL` y luego a
`https://shiningclouddental.vercel.app`.

## Despliegue

1. Migración SQL (SQL Editor o `supabase db push`):
   `supabase/migrations/20261206120000_pending_expiration.sql` (idempotente).
2. Edge Functions:

   ```
   supabase functions deploy create-payment
   supabase functions deploy payment-status
   supabase functions deploy mercadopago-webhook --no-verify-jwt
   ```

   (`payment-status` usa verificación de JWT estándar: el anon key la pasa a
   nivel de gateway, igual que create-payment/create-booking. El webhook
   sigue `--no-verify-jwt` porque la protección es la firma HMAC de MP.)
3. Secrets necesarias (ya existentes salvo indicación): `RESEND_API_KEY`,
   `RESEND_FROM_EMAIL` (para la notificación del webhook), `MP_WEBHOOK_SECRET`,
   y opcionalmente `SaaS_FRONTEND_URL` como fallback de dominio.

## Pruebas manuales

Precondiciones: clínica con `require_payment_at_booking=true` y
`appointment_price` > 0 en settings; MP conectado (fila en `secure_settings`
con `mp_access_token`); `MP_WEBHOOK_SECRET` configurada.

1. **Popup bloqueado (fix 1)**: abrir la reserva pública, completar el flujo
   con pago requerido → el navegador debe NAVEGAR a MercadoPago en la misma
   pestaña (sin popup ni aviso de bloqueo), en PC y móvil.
2. **Back_urls (fix 2)**: al pagar/cancelar en MP, el navegador debe volver a
   `https://<frontend>/?pago=success|failure|pending&cancel=<token>&reserva=<slug>`
   y caer en la reserva pública (no en un 404 ni en CancelBooking).
3. **Confirmación (fix 3 y 7)**: pagar aprobado → al volver debe mostrarse
   "¡Pago confirmado!" (o "Estamos confirmando tu pago" unos segundos si el
   webhook aún no llega; recargando el mismo link debe pasar a confirmación).
   Verificar en la BD: `appointments.data` conserva `cancel_token`, `consent_*`,
   `phone`, `email` y ahora tiene `status='agendado'`, `payment_status`,
   `mp_payment_id`, `notified=true`.
4. **Notificación (fix 5)**: con pago aprobado, el dentista debe recibir UN
   email de confirmación (Resend al `admin_email`). Reintentar el evento del
   webhook no debe duplicar el email. En el flujo gratis (clínica sin pago
   requerido) el email sigue saliendo del cliente (notify-booking) y NO debe
   llegar duplicado desde el webhook.
5. **Rechazo y reintento (fix 7)**: pagar con tarjeta rechazada → al volver,
   pantalla "El pago fue rechazado" con CTA "Reintentar el pago" → debe
   redirigir de nuevo a MP en la misma pestaña; la cita vuelve a
   `pending_payment` y un nuevo pago aprobado la confirma.
6. **Pendiente**: MP "pendiente" → pantalla de pendiente con CTA de reintento;
   la cita sigue `pending_payment`.
7. **Expiración (fix 6)**: crear una reserva con pago y NO pagar; ejecutar en
   SQL Editor `SELECT public.expire_pending_appointments();` con
   `data.updated_at` con más de 2 h de antigüedad (o esperar el cron) → la cita debe quedar
   `status='cancelado'`, `canceled_reason='Pago no completado'`, sin perder el
   resto del JSONB; el slot debe volver a estar disponible en la reserva.
   Re-ejecutar la función debe retornar 0 (idempotente). Verificar el schedule:
   `SELECT * FROM cron.job WHERE jobname='expire-pending-bookings';`.
8. **Seguridad de payment-status**: `POST` con un token inventado → 403; con un
   token válido → solo `{"status":"..."}` (sin nombre/teléfono/email); más de
   20 llamadas en la hora desde la misma IP → 429.
9. **Webhook no destruye data (fix 4)**: después de cualquier evento del
   webhook, `data.cancel_token`, `data.consent_*` y `data.phone` deben seguir
   intactos (comparar antes/después en la BD).
10. **Link de vuelta maltratado**: abrir `/?pago=success&cancel=<token>` sin
    `reserva` → debe caer en la reserva pública (fallback de App.jsx) y mostrar
    el estado correcto.

## Pendientes (no bloqueantes)

- **Email al admin por cita expirada**: la función SQL no puede invocar
  send-email; se dejó documentado (nice-to-have). El cron solo cancela.
- `notify-booking` sigue existiendo para el flujo gratis; si se quiere
  unificar, puede migrar su template a `_shared/notify.ts` en otra iteración.
