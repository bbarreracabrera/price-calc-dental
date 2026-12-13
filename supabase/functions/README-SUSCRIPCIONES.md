# Suscripciones ShiningCloud Dental (MercadoPago)

Este documento describe el flujo de suscripciones SaaS para clínicas y laboratorios, los secrets requeridos y cómo probar el sistema end-to-end.

## 1. Visión general del flujo (clínicas, SaaS)

1. El visitante abre la app y hace click en **Suscribirse** en `AuthScreen` (`src/components/SystemModals.jsx`).
2. Un mini-modal pide el **email de la clínica** (con honeypot anti-bots).
3. El frontend invoca la edge function `saas-subscribe` (anónima, `--no-verify-jwt`) con `{ email }`.
4. `saas-subscribe`:
   - Valida formato de email y aplica **rate limit de 5 requests/hora por IP** (`x-forwarded-for`).
   - Crea un **preapproval** en MercadoPago (`POST https://api.mercadopago.com/preapproval`) con `reason: 'ShiningCloud Dental'`, `payer_email`, `external_reference: email` y `auto_renewing: true`.
   - Devuelve `{ init_point }`.
5. El frontend redirige a `init_point` (checkout de MercadoPago).
6. Al terminar, MercadoPago redirige a:
   - Éxito: `FRONTEND_URL/?pago=exitoso&email=<email>`
   - Fallo: `FRONTEND_URL/?pago=fallido`
7. La `AuthScreen` detecta `?pago=exitoso`, prellena el formulario de registro con el `email` del query param y muestra modo registro.
8. En paralelo, MercadoPago notifica el webhook `saas-webhook`, que consulta el preapproval a la API de MP y hace **upsert en `saas_subscriptions`** con `status='active'` (si `authorized`).
9. El gate de registro de `AuthScreen` consulta `saas_subscriptions` con `clinic_email = email` y `status = 'active'`; sin registro activo no permite `signUp`.

> Nota: si el webhook llega antes de que el usuario vuelva al frontend, el gate ya estará abierto al volver con `?pago=exitoso`. Si por alguna razón la fila aún no existe (webhook retrasado), el gate muestra el mensaje "Debes tener una suscripción activa...": reintentar el registro tras unos segundos o verificar el webhook.

## 2. Edge functions nuevas

| Función | Ruta | Auth | Qué hace |
|---|---|---|---|
| `saas-subscribe` | `supabase/functions/saas-subscribe/index.ts` | anónima (`--no-verify-jwt`) | Crea preapproval MP y devuelve `{ init_point }` |
| `saas-webhook` | `supabase/functions/saas-webhook/index.ts` | anónima (`--no-verify-jwt`) | Recibe notificaciones MP, verifica HMAC, upsert en `saas_subscriptions` |

Ambas usan `_shared/cors.ts` (CORS real compartido) y `saas-webhook` usa `_shared/mp-signature.ts` (verificación HMAC-SHA256 del header `x-signature`, igual que `mp-lab-webhook`).

### Mapeo de estados MP → internos (`saas-webhook`)

| status MP | status en `saas_subscriptions` |
|---|---|
| `authorized` | `active` |
| `paused` | `past_due` |
| `cancelled` | `cancelled` |
| (desconocido) | `past_due` |

Columnas escritas (exactas según `supabase/migrations/base_schema.sql`): `clinic_email`, `clinic_name` (NOT NULL; se inicia con el email), `plan_type` (`pro`), `monthly_fee`, `status`, `next_billing_date` (desde `next_payment_date` si viene), `mp_preapproval_id`. Upsert con `onConflict: 'clinic_email'`.

El webhook **solo toca clínicas** (`saas_subscriptions`); `mp-lab-webhook` sigue siendo el encargado de laboratorios (`lab_subscriptions`).

## 3. Secrets requeridos en Supabase

```bash
# Token de la cuenta plataforma de MercadoPago (crea preapprovals y consulta webhooks)
supabase secrets set MP_PLATFORM_ACCESS_TOKEN=APP_USB-xxxxxxxxxxxxxxxx

# URL del frontend para las back_url del preapproval
supabase secrets set SaaS_FRONTEND_URL=https://shiningclouddental.vercel.app

# Secret de firma de webhooks MP (ya usado por mp-lab-webhook)
supabase secrets set MP_WEBHOOK_SECRET=xxxxxxxxxxxxxxxx

# (implícitas) SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY las inyecta Supabase
```

- `MP_PLATFORM_ACCESS_TOKEN`: token de la cuenta **plataforma** (la que factura a las clínicas). No es el `MP_ACCESS_TOKEN` OAuth por clínica ni el de laboratorios.
- `SaaS_FRONTEND_URL`: default `https://shiningclouddental.vercel.app` si no está seteada.

En el frontend no se requiere secret: `LabSubscriptionBanner` lee `import.meta.env.VITE_MP_LAB_PLAN_URL` (ver sección 5).

## 4. Deploy

```bash
# Función de suscripción (anónima: el usuario aún no tiene cuenta)
supabase functions deploy saas-subscribe --no-verify-jwt

# Webhook de suscripciones de clínicas (anónimo: las llamadas vienen de MP)
supabase functions deploy saas-webhook --no-verify-jwt
```

Ambas deben quedar con `--no-verify-jwt` porque no hay JWT de sesión en ninguno de los dos flujos (suscripción previa al registro / llamadas de MercadoPago). La seguridad va por rate limit + honeypot en `saas-subscribe`, y por verificación HMAC de firma en `saas-webhook`.

Configuración del webhook en el dashboard de MercadoPago:
- URL: `https://[SUPABASE_PROJECT_REF].supabase.co/functions/v1/saas-webhook`
- Evento: `preapproval` (suscripciones)
- El secret de firma (`MP_WEBHOOK_SECRET`) debe coincidir con el configurado en Supabase.

## 5. Plan Lab Pro en MercadoPago (laboratorios)

El banner `src/components/lab/LabSubscriptionBanner.jsx` apunta al checkout de un **Preapproval Plan** de suscripción:

1. Crear el plan en el dashboard de MercadoPago (Suscripciones → Crear suscripción):
   - Nombre: Lab Pro
   - Monto: $12.990 CLP, frecuencia mensual
   - Con trial opcional si se desea replicar los 30 días gratis
2. Copiar el `preapproval_plan_id` generado.
3. Configurar la URL en el frontend (Vercel → Environment Variables):

```
VITE_MP_LAB_PLAN_URL=https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=<PLAN_ID_REAL>
```

Si la variable no está definida, el banner cae al placeholder `...preapproval_plan_id=LAB_PRO_PLAN_ID` (no funcional hasta configurar).

El cobro de laboratorios se gestiona con `mp-lab-webhook` (ya existente), que escribe en `lab_subscriptions`; usa `MP_ACCESS_TOKEN` + `MP_WEBHOOK_SECRET`.

## 6. Prueba end-to-end (clínicas)

1. **Secrets**: verificar `MP_PLATFORM_ACCESS_TOKEN` y `SaaS_FRONTEND_URL` seteados y ambas funciones desplegadas con `--no-verify-jwt`.
2. **Frontend**: abrir la app → click **Suscribirse** → ingresar email de prueba → **Continuar al pago**. Debe redirigir al checkout de MP (producción) o sandbox según el token.
3. **Pago**: completar el flujo de MP con tarjeta de prueba (si el token es de test) y verificar la redirección a `FRONTEND_URL/?pago=exitoso&email=...`.
4. **Gate**: en `?pago=exitoso`, la `AuthScreen` debe estar en modo registro con el email prellenado; elegir contraseña y crear la clínica. Debe pasar el gate si el webhook ya insertó `status='active'`.
5. **Webhook**: en logs de `saas-webhook` (Supabase Dashboard → Edge Functions → Logs) verificar `success: true, clinic_email: ..., status: active`. En la tabla `saas_subscriptions` verificar fila con `clinic_email`, `mp_preapproval_id`, `next_billing_date`.
6. **Negativo**:
   - Sin suscripción (email distinto): el gate debe rechazar el registro con "Debes tener una suscripción activa...".
   - Rate limit: 6 POST seguidos a `saas-subscribe` desde la misma IP → el sexto responde 429.
   - Webhook sin firma válida → 401.
7. **Cancelación/pausa**: pausar o cancelar la suscripción desde el dashboard de MP → el webhook debe actualizar la fila a `past_due` o `cancelled`; el acceso queda bloqueado en el próximo login (el gate consulta `status='active'`).

## 7. Tanda 1 Shining Cloud Labs — suscripción Lab Pro (modelo enlazado)

Tanda 1 agrega el flujo de suscripción de laboratorios auto-registrados (tenant `public.labs`) **reutilizando el patrón de clínicas sin duplicar funciones**:

- **`saas-subscribe` se extiende con `entity_type`** (NO se crea una función labs-subscribe paralela): el frontend lab invoca `supabase.functions.invoke('saas-subscribe', { body: { email, entity_type: 'lab' } })`. Con `entity_type='lab'` la preapproval se crea con `reason: 'Shining Cloud Lab Pro'` y `external_reference: 'lab:<admin_email>'`; sin `entity_type` el flujo de clínicas queda byte a byte igual (`external_reference: email`). Rate limit, honeypot y validación de email se comparten.
- **Dispatcher en `mercadopago-webhook`** (MP permite una sola URL de webhook por app): en el branch `preapproval`, si `external_reference` empieza con `lab:` se actualiza **`labs.data.subscription` con merge parcial del JSONB** (se lee `data`, se re-escribe `{...dataActual, subscription: {...subActual, plan, status, mp_preapproval_id, current_period_end, cancelled_at, updated_at}}`, nunca se reemplaza el data completo) y **NO se toca `saas_subscriptions` ni `clinic_config`**. Si el lab no existe (eliminado / nunca auto-registrado) se responde 200 con `skipped: 'lab_not_found'` para que MP deje de reintentar.
- `mp-lab-webhook` (legacy, escribe `lab_subscriptions`) queda intacto y sin uso en el modelo enlazado; el nuevo estado del lab vive en `labs.data.subscription`.

### Mapeo de estados (idéntico a clínicas)

| status MP | `labs.data.subscription.status` |
|---|---|
| `authorized` | `active` |
| `paused` | `past_due` |
| `cancelled` | `cancelled` (se setea `cancelled_at`) |
| (desconocido) | `past_due` |

`current_period_end` se toma de `next_payment_date` (ISO); si el evento no lo trae, se conserva el valor previo. Este campo alimenta el guard de bloqueo unificado `src/utils/subscriptionGuard.js` (L6).

### Frontend

- CTA **"Suscribirse a Lab Pro"** / **"Renovar Lab Pro"** en `LabShell` → tab "Lab Pro" → `saas-subscribe` con `entity_type: 'lab'` → redirect a `init_point` (mismo patrón que el botón de suscripción de `SystemModals`).
- Al volver de MP (`?pago=exitoso&entity=lab`), el lab recarga `LabShell`: la fila `labs` se re-lee al montar y el estado de suscripción se refleja cuando el webhook ya procesó el evento.

### Secrets y deploy (sin cambios respecto a clínicas)

Usa las MISMAS secrets ya documentadas en la sección 3: `MP_PLATFORM_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `SaaS_FRONTEND_URL` (más las implícitas `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`). No se requiere ningún secret nuevo.

```bash
# Redesplegar las dos funciones tocadas por Tanda 1:
supabase functions deploy saas-subscribe --no-verify-jwt
supabase functions deploy mercadopago-webhook --no-verify-jwt
```

La URL de webhook registrada en el dashboard de MP sigue siendo la de `mercadopago-webhook` con evento `preapproval`: no hay que registrar URLs nuevas.

> Nota: el banner legacy `LabSubscriptionBanner` (`VITE_MP_LAB_PLAN_URL`, sección 5) sigue disponible para el portal invitado, pero el modelo enlazado NO lo usa: su checkout es el preapproval creado por `saas-subscribe`.
