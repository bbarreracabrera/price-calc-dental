# Hardening del flujo de reserva pública (PublicBooking)

Archivos incluidos (rutas relativas al repo):

- `supabase/functions/create-booking/index.ts` (NUEVO)
- `supabase/migrations/20261128120000_booking_hardening.sql` (NUEVO)
- `src/components/PublicBooking.jsx` (MODIFICADO)

## Qué cambia en el flujo

ANTES (flujo auditado):

1. El cliente anónimo resolvía la clínica vía `public_clinic_info` por `publicSlug`.
2. Al confirmar, hacía INSERT directo en `appointments` (política `public_insert_appointments_v2`).
3. Hacía UPSERT en `patients` con `id = 'pac_' + RUT saneado` e `ignoreDuplicates: false`,
   es decir, si el RUT ya existía, SOBRESCRIBÍA la fila completa del paciente con
   `data = { id, personal }` perdiendo anamnesis, clínica, consents, imágenes, etc.
   El RUT como id además permitía enumeración de pacientes y spam sin CAPTCHA real.

AHORA:

1. El cliente sigue resolviendo la clínica para la UI (disponibilidad, horarios).
2. Al confirmar, hace UNA llamada: `supabase.functions.invoke('create-booking', { body })`.
3. La Edge Function (service_role, sin JWT, se despliega con `--no-verify-jwt`):
   - Aplica rate limit en memoria: máx 5 reservas por hora por IP (`x-forwarded-for`). 429 si excede.
   - Valida payload: RUT con la misma lógica módulo 11 del cliente, phone/email no vacíos,
     formato de fecha `YYYY-MM-DD` y hora `HH:MM`, honeypot vacío.
   - Resuelve `admin_email` server-side desde `settings` (id='general') por `data->>publicSlug`
     (fallback: `public_clinic_info`). NO confía en el admin_email del cliente.
   - Paciente: SELECT por rut + admin_email (match exacto y fallback normalizado).
     Si existe: REUTILIZA su id real y NO escribe nada en la fila existente (cero riesgo
     de sobrescritura). Si no existe: INSERT con id `pac_<timestamp>_<random>` (patrón
     de la app en ApptModal/QuoteView/etc.), NUNCA derivado del RUT.
   - Cita: INSERT en `appointments` con exactamente el mismo `data` JSONB que insertaba
     el cliente (consent, cancel_token, status 'pending_payment', etc.), añadiendo
     `patient_id` con el id real del paciente.
   - Errores genéricos al cliente; detalle solo en `console.error` de la función.
4. El resto del flujo client-side queda igual: `notify-booking`, pago con MercadoPago
   (`create-payment`), verificación de estado del pago y pantalla de confirmación.

## Cómo desplegar

1. Edge Function (desde la raíz del repo):

   ```
   supabase functions deploy create-booking --no-verify-jwt
   ```

   `--no-verify-jwt` es correcto acá: el endpoint es público (rol anon). La protección
   es rate limit por IP + validación server-side + honeypot client-side + restricción
   de Origin.

2. CORS: editar la constante `ALLOWED_ORIGIN` en
   `supabase/functions/create-booking/index.ts` (o definir la secret
   `BOOKING_ALLOWED_ORIGIN` en el proyecto Supabase) con la URL de producción de la
   app. Por defecto viene `https://TU-DOMINIO-DE-PRODUCCION.vercel.app` como placeholder
   configurable. Acepta lista separada por comas (ej. producción + previews de Vercel).
   Se aceptó restringir el `*` de `_shared/cors.ts` para este endpoint.

3. SQL (migración `20261128120000_booking_hardening.sql`):

   ```
   supabase db push
   ```

   o pegar el contenido del archivo en el SQL Editor de Supabase y ejecutarlo.
   Es idempotente (bloques DO con guard de excepción).

## Efecto de la migración en el flujo existente

- Se DROPEA `public_insert_appointments_v2` y cualquier otra política INSERT de
  anon/public en `appointments`. La cita la crea ahora la Edge Function con service_role.
- Se DROPEA cualquier política INSERT de anon/public en `patients` y NO se crea
  reemplazo (la creación de pacientes pasa por la función).
- Se DROPEA cualquier política UPDATE de anon/public en `patients` y, además, se crea
  `patients_block_anon_update` (USING false / WITH CHECK false) como negación explícita
  para anon: ya no existe la vía de sobrescribir fichas desde el cliente anónimo.
- IMPORTANTE: si existía alguna automatización o script pegado al INSERT directo de
  anon en `appointments` (o al upsert de patients), SE ROMPE con esta migración y hay
  que migrarlo a la Edge Function. La lectura de disponibilidad pública
  (`public_appointments_availability`, `public_clinic_info`) no cambia.
- Las políticas para `authenticated` (dentistas con sesión) no se tocan.

## Cómo probar después del deploy

1. Deploy de la función + SQL aplicado.
2. Abrir la URL pública de reserva de una clínica (slug válido).
3. Flujo feliz: elegir fecha/hora, completar nombre, RUT válido, teléfono, aceptar
   política de datos y confirmar. Verificar: pantalla "¡Cita Agendada!", y en la BD
   (service role) que la cita exista en `appointments` con el `data` completo y el
   `patient_id` apuntando al paciente.
4. Paciente existente: reservar dos veces con el mismo RUT. La segunda reserva debe
   reutilizar el mismo `patients.id` y NO debe alterar el resto de la ficha
   (comprobar que `data.clinical`, `data.anamnesis`, etc. siguen intactos).
5. RUT inválido: el cliente ya bloquea, pero forzando la API (curl) con RUT inválido
   debe responder 400 `invalid_rut`.
6. Rate limit: 6 reservas desde la misma IP en 1 hora → la 6ª responde 429 y la UI
   muestra "Demasiadas solicitudes, intenta más tarde."
7. Slug inválido → 404 `clinic_not_found`, sin detalles internos.
8. Origin no permitido → 403 `origin_not_allowed`.
9. Verificar con SQL que anon ya NO puede: `INSERT INTO patients ...` (debe fallar por
   RLS), `UPDATE patients ...` (debe fallar) e `INSERT INTO appointments ...` (debe fallar).
