# MPTOKENS: Aislamiento de tokens OAuth de MercadoPago

Parche para el hallazgo del audit: `mp_access_token`, `mp_refresh_token` y
`mp_user_id` vivían en `settings.data` (fila `id='general'`), que se descarga
COMPLETA al cliente de cada miembro del equipo (RLS `master_settings_auth` /
`settings_*_admin_only` permiten SELECT al team en base_schema.sql). El strip
de esas llaves en NetworkMonitor/App.jsx solo las ocultaba en memoria: la
exposición real estaba en la base de datos y en la respuesta de PostgREST.

Trabajo en working tree (sin commits). Sin producción.

## 1. Puntos de la app que cambiaron

| # | Archivo | Cambio |
|---|---|---|
| 1 | `supabase/migrations/20261128130000_mp_tokens_isolation.sql` | NUEVO. (a) Crea `public.secure_settings` (id TEXT PK = admin_email, admin_email UNIQUE, data JSONB, updated_at) con RLS: solo `admin_email = auth.email()` puede SELECT/INSERT/UPDATE; sin políticas para el resto del team ni anon; REVOKE ALL a PUBLIC/anon y GRANT a authenticated y service_role. (b) MIGRA con guard los `mp_*` de `settings.data` a `secure_settings` y los BORRA de `settings.data` en el MISMO statement (CTE `migrated` con RETURNING: si el INSERT falla, settings no se toca). (c) Trigger `settings_strip_mp_tokens` (BEFORE INSERT/UPDATE, SECURITY DEFINER): remueve `mp_*` de `NEW.data` salvo que `auth.role()` sea `service_role`, para que ningún cliente reintroduzca los tokens. (d) Recrea `public_clinic_info` sin el `mp_user_id` que aún exponía base_schema.sql. (e) Anula columnas `mp_*` heredadas en `clinic_config` si existieran. (f) Idempotente: re-ejecutar no reescribe nada. |
| 2 | `supabase/functions/mp-proxy/index.ts` | NUEVO. Edge Function proxy: `{ action: 'create-preference'\|'get-payment'\|'refund', payload }`. Exige JWT; lee el token de `secure_settings` con service role; llama a MP server-side y NUNCA devuelve el token. Implementa REFRESH server-side: ante 401 hace grant `refresh_token` contra `api.mercadopago.com/oauth/token` con `MP_CLIENT_ID`/`MP_CLIENT_SECRET`, actualiza `secure_settings` y reintenta UNA vez. |
| 3 | `supabase/functions/mp-oauth-exchange/index.ts` | NUEVO (el frontend ya lo invocaba desde `MPOAuthCallback.jsx` pero no estaba en el repo). Intercambia el `code` OAuth por tokens server-side (secrets `MP_CLIENT_ID`/`MP_CLIENT_SECRET`) y guarda el par en `secure_settings` con service role. Exige JWT; ignora el `user_email` del body y usa el email verificado del JWT (no se puede conectar la cuenta de otro). |
| 4 | `supabase/functions/create-payment/index.ts` | Adaptada: el token ya no sale de la env var global `MP_ACCESS_TOKEN`; se lee de `secure_settings` por `admin_email` del JWT. Si la clínica no está conectada responde 400 con mensaje claro. La `notification_url` ahora incluye `?clinic=<admin_email>` para que el webhook resuelva el token por clínica. |
| 5 | `supabase/functions/mercadopago-webhook/index.ts` | Adaptada: resuelve el token desde `secure_settings` (service role) usando el query param `clinic` de la notification_url; si no hay query param (preferencias legadas), cae al token global `MP_ACCESS_TOKEN` (fallback temporal hasta reconectar). |
| 6 | `src/components/SettingsView.jsx` | El estado de conexión MP ya NO se lee de `config.mp_access_token` (que desaparece de settings): se consulta `secure_settings` con RLS de admin (`{ mpConnected }`). "Desconectar cuenta" escribe tokens `null` en `secure_settings` en vez de escribir `mp_access_token: null` en settings. El resto de la UI queda intacto. |
| 7 | `src/hooks/useClinicData.js` | Defensa en profundidad: al cargar la config desde settings se remueven `mp_access_token/mp_refresh_token/mp_user_id` del estado de React (independiente de la limpieza en la BD). |
| 8 | `src/components/MPOAuthCallback.jsx` | Ya no envía `user_email` en el body; la identidad sale del JWT (`supabase.functions.invoke` lo adjunta). |
| 9 | `src/App.jsx`, `src/components/NetworkMonitor.jsx` | SIN cambios funcionales: se mantienen los strips existentes como defensa en profundidad para `clinic_config` y la cola offline. |
| 10 | `supabase/functions/mp-lab-webhook/index.ts` | SIN cambios: usa el token de la PLATAFORMA (suscripciones Lab Pro de ShiningCloud, no de la clínica). No toca `secure_settings`. |

Diseño elegido para la RLS de settings (tarea 3): **trigger de remoción +
borrado en la migración**, no política SELECT que excluya claves. Razones:

- Las políticas existentes de settings son por FILA (`admin_email`), no por
  clave JSONB; filtrar claves exigía reescribir `master_settings_auth`,
  `settings_insert_admin_only` y `settings_update_admin_only` (o duplicar
  admin_email por fila) y no evita que el team siga descargando el resto de
  la fila con tokens dentro si alguien los vuelve a escribir.
- Con el borrado en la migración, `settings.data` ya no contiene `mp_*` (la
  fuga se corta en reposo) y el trigger impide que vuelva a entrar desde
  cualquier cliente (anon/authenticated), incluidos los writes de
  SettingsView y la cola offline. `service_role` queda exento (las Edge
  Functions pueden escribir tokens si un flujo server-side lo necesita).
- Es idempotente y a prueba de regresiones del cliente.

## 2. Cómo probar

1. Aplicar la migración en Supabase (SQL Editor o `supabase db push`):
   `supabase/migrations/20261128130000_mp_tokens_isolation.sql`.
2. Conectar MercadoPago de nuevo: Ajustes → "Cobros con MercadoPago" →
   "Conectar MercadoPago" (redirige a MP y vuelve por `/mp-oauth-callback`,
   que llama a `mp-oauth-exchange`).
3. Verificar en Dashboard → Table Editor:
   - `secure_settings` tiene UNA fila por clínica conectada (`id` y
     `admin_email` = email del admin, `data` con `mp_access_token`).
   - `settings` fila `id='general'`: `data` ya NO tiene `mp_access_token`,
     `mp_refresh_token` ni `mp_user_id`.
   - Como miembro del team (no admin), `SELECT * FROM secure_settings`
     desde el cliente devuelve 0 filas (RLS).
4. Probar el flujo de pago: landing pública → agendar con pago → debe
   abrirse el checkout de MP (usa `create-payment`, que ahora lee
   `secure_settings`) y el webhook debe marcar la cita como `agendado`.
5. Verificar que la respuesta de red de `GET /rest/v1/settings` ya no
   contiene ninguna llave `mp_*` en `data`.

## 3. Deploy de las funciones

```bash
supabase functions deploy mp-proxy
supabase functions deploy mp-oauth-exchange
supabase functions deploy create-payment
supabase functions deploy mercadopago-webhook --no-verify-jwt
```

- `mp-proxy` y `mp-oauth-exchange` exige JWT del usuario: NO se usa
  `--no-verify-jwt` (la verificación por defecto de la plataforma valida el
  JWT antes de que la función lo procese).
- `create-payment` ya exigía JWT (hallazgo del audit anterior): tampoco
  cambia.
- `mercadopago-webhook` SÍ necesita `--no-verify-jwt`: lo llama MercadoPago
  sin JWT de Supabase; la protección es la firma HMAC con
  `MP_WEBHOOK_SECRET` (ya implementada en `_shared/mp-signature.ts`).
- `mp-lab-webhook` sigue igual (`--no-verify-jwt` + firma HMAC; token de la
  plataforma).

## 4. Secrets a configurar (nuevos)

```bash
# Necesarios para mp-oauth-exchange (intercambio del code) y para el
# refresh server-side de mp-proxy:
supabase secrets set MP_CLIENT_ID=<client_id_de_la_app_MP>
supabase secrets set MP_CLIENT_SECRET=<client_secret_de_la_app_MP>

# (El redirect_uri de la app debe apuntar a https://<dominio>/mp-oauth-callback;
# si difiere del default, configurar también MP_REDIRECT_URI.)
```

El `VITE_MP_CLIENT_ID`/`VITE_MP_REDIRECT_URI` del frontend solo sirven para
construir la URL de autorización (no es secreto); el client secret NUNCA
debe ir en variables `VITE_`.

Acción post-migración recomendada: **revocar y rotar** los access/refresh
tokens que estuvieron expuestos (los usuarios del equipo los vieron en la
respuesta de `settings`) reconectando MercadoPago desde Ajustes.

## 5. Qué NO cambió

- `public_appointments_availability` y el resto de las vistas públicas.
- El flujo de reserva pública (PublicBooking) y su fallback a reserva sin
  pago si falla el cobro.
- `master_settings_auth` y las políticas de settings existentes (siguen
  igual; la protección es el borrado + trigger, documentado arriba).
- `mp-lab-webhook` y las suscripciones Lab Pro (token de plataforma).
