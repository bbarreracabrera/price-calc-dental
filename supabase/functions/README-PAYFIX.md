# README-PAYFIX: pago desde la reserva pública (create-payment)

## Problema

`create-payment` estaba endurecido para exigir JWT de admin (verificación con
`auth.getUser()` usando el header `Authorization`). El paciente que reserva
desde `PublicBooking.jsx` llama a la función sin sesión (supabase-js envía el
anon key como Authorization), así que `getUser()` fallaba y la función
respondía 401: el flujo público con `require_payment_at_booking` quedaba
roto (el popup de MercadoPago nunca se abría).

La base ya estaba bien: `secure_settings` tiene el `mp_access_token` del
admin y `settings` (id `general`) tiene `appointment_price` = 25000.

## Fix

### `supabase/functions/create-payment/index.ts`

Ahora tiene dos paths que comparten la creación de la preferencia MP y la
respuesta `{ init_point }`:

1. **Path autenticado (admin desde la app)**: sin cambios de comportamiento.
   Sigue exigiendo JWT válido (getUser con el Authorization header), la cita
   debe pertenecer a la clínica del JWT (anti-IDOR), el token MP se lee de
   `secure_settings` del admin del JWT y el monto de `settings` del mismo
   admin (NUNCA del body).

2. **Path anónimo (booking público, nuevo)**: cuando NO hay JWT de usuario
   válido (o el rol del JWT es `anon`):
   - **Rate limit** 5 intentos/hora por IP (`x-forwarded-for`), igual que
     `create-booking`, con limpieza periódica del mapa en memoria.
   - Exige `cancel_token` en el body. Ese token lo genera `create-booking`
     (`crypto.randomUUID()`), lo inserta en `appointments.data.cancel_token`
     (JSONB) y lo devuelve en la respuesta (`cancelToken`) para que
     `PublicBooking.jsx` lo tenga en scope.
   - Verificación server-side con service-role: la cita debe existir
     (`appointments.id = appointment_id`), `data->>cancel_token` debe ser
     exactamente el token recibido y `data->>status` debe ser
     `pending_payment` (el estado inicial que inserta `create-booking`; el
     webhook `mercadopago-webhook` lo mueve después a `agendado` o
     `rechazado`).
   - **Cualquier fallo → 403 genérico** (`{"error":"No autorizado"}`): no se
     revela si la cita existe, si el token no coincide o si el estado no es
     el esperado.
   - **El body no manda**: `clinic_email` y `amount` del cliente se ignoran
     por completo. El admin de la cita manda: `admin_email =
     appointment.admin_email`; token MP desde `secure_settings` de ESE admin;
     monto desde `settings` de ESE admin (`appointment_price`). El payer
     (nombre/email) sale de los datos ya validados de la cita.

   Nota de despliegue: `supabase.functions.invoke` de supabase-js SIEMPRE
   envía un header Authorization (JWT de sesión si hay login, anon key si
   no), así que la bifurcación se hace con `getUser()` + chequeo de rol: si
   resuelve un usuario real → path admin; si falla o es `anon` → path
   anónimo. La función puede seguir desplegándose con verificación de JWT
   activada (`verify_jwt = true`), porque el anon key también pasa esa
   verificación a nivel de gateway.

### `src/components/PublicBooking.jsx`

Cambio mínimo (una línea): el `invoke('create-payment', ...)` ahora incluye
`cancel_token: cancelToken` en el body. El resto del flujo NO cambió: se
sigue insertando la cita antes (con su `cancel_token` en `data`), el paso 4,
el popup con `payData.init_point` y `localStorage.pending_appointment_id`
quedan iguales.

## Cómo probar de punta a punta

Precondiciones: clínica con `require_payment_at_booking = true` y
`appointment_price = 25000` en settings; MercadoPago conectado (fila en
`secure_settings` con `mp_access_token`).

1. **Flujo real**: abrir la página pública de la clínica (PublicBooking),
   completar el formulario del paso de datos, elegir fecha y hora con
   pago requerido → al confirmar se debe abrir la ventana de MercadoPago
   mostrando **25.000** (monto leído server-side, no el del navegador).
   Pagar de prueba o cerrar: la cita queda con `status = 'pending_payment'`
   hasta que el webhook la mueva a `agendado` (pago aprobado) o `rechazado`.
   En el paso 4 se muestra el mensaje de pago pendiente
   (`pending_appointment_id` en localStorage).

2. **curl sin token (debe fallar con 403)**:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' \
     -X POST 'https://<PROJECT_REF>.supabase.co/functions/v1/create-payment' \
     -H 'Authorization: Bearer <ANON_KEY>' \
     -H 'Content-Type: application/json' \
     -d '{"appointment_id":"appt_xxx","description":"Reserva"}'
   # esperado: 403

   # sin cancel_token, con appointment_id real de una cita pendiente → 403
   # con cancel_token incorrecto → 403
   # con cancel_token correcto pero cita ya pagada (status agendado) → 403
   ```

3. **Rate limit**: 6ª petición anónima desde la misma IP dentro de la hora
   → 429 `{"error":"rate_limited"}`.

4. **Path admin sigue protegido**: desde la app loggeada como admin,
   cobrar/generar pago de una cita propia sigue funcionando; y una llamada
   con JWT válido pero de una cita ajena sigue dando 404. Un anon key como
   Authorization sin `cancel_token` válido → 403 (nunca 200).

## Verificaciones hechas

- `deno check supabase/functions/create-payment/index.ts` → sin errores.
- `npx vite build` (Node 22.12) → build OK.
- Nombres de campo confirmados en el código: `create-booking` inserta
  `data.cancel_token` y devuelve `cancelToken`; el estado inicial con pago
  es `pending_payment`.
