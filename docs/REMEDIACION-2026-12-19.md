# Remediación de seguridad y consistencia — 2026-12-19

**Rama:** `fix/seguridad-critica` (base `647b255`, `main`).

Este documento resume la primera tanda de correcciones derivadas de la auditoría del informe de deuda técnica. No reemplaza la evaluación completa; sirve como handoff de lo cambiado, lo verificado y lo que falta por aplicar en Supabase/MercadoPago.

---

## 1. Firma de webhooks de MercadoPago (crítico)

**Problema:** `_shared/mp-signature.ts` firmaba `manifest + rawBody`. El algoritmo oficial de MercadoPago es `HMAC-SHA256(secret, manifest)` **sin el body**, por lo que una notificación legítima habría recibido 401.

**Cambios:**

- `supabase/functions/_shared/mp-signature.ts` calcula ahora el HMAC solo sobre el manifest oficial.
- Normaliza `data.id` a minúsculas y omite `request-id`/`data.id` cuando no están presentes, según la documentación oficial.
- Compara los hashes en tiempo constante.
- Ventana anti-replay opcional mediante `MP_WEBHOOK_TOLERANCE_SECONDS` (desactivada por defecto; acepta `ts` en segundos o milisegundos). Se dejó desactivada a propósito para no rechazar reintentos legítimos de MP.
- Los tres handlers (`mercadopago-webhook`, `mp-lab-webhook`, `saas-webhook`) llaman al helper con la nueva firma; el body sigue leyéndose para parsear el JSON, pero ya no participa de la verificación.
- Además, los tres handlers usan el `data.id` **firmado** para consultar la API de MercadoPago y rechazan con 400 si el body intenta apuntar a otro recurso. (El `body.type` y `?clinic=` no están cubiertos por la firma de MP; el estado siempre se consulta en la API, pero conviene contrastar la clínica al cerrar el flujo.)
- Se actualizó la fila del helper en `supabase/functions/README-SEGURIDAD.md`.

**Pruebas:** `tests/mp-signature.test.mjs` (11 casos) usa `node:crypto` como oráculo independiente del algoritmo oficial. Cubre: firma oficial válida, rechazo de la firma histórica con body, body distinto con firma oficial, `data.id` alfanumérico en mayúsculas, `request-id` ausente, múltiples `v1`, firma alterada, header malformado, ausencia de secreto/header y tolerancia de timestamp.

---

## 2. Aislamiento de `reminder_log` (alto)

**Problema:** la tabla contiene `patient_email` pero su policy `"Allow all for authenticated users"` permitía a cualquier usuario autenticado leer/escribir toda la tabla (cross-tenant).

**Cambio:** migración `supabase/migrations/20261219120000_reminder_log_service_only.sql`.

- Elimina la policy permisiva.
- Revoca privilegios de `PUBLIC`, `anon` y `authenticated`.
- Concede acceso a `service_role`, único consumidor real (`send-reminders` vía `SUPABASE_SERVICE_ROLE_KEY`).
- Mantiene RLS habilitado y documenta la tabla.

**Importante:** la migración está en el repo pero **no fue aplicada a la base de Supabase** desde esta sesión. Hay que aplicarla antes de desplegar; no hay frontend que lea `reminder_log`, pero conviene confirmar el acceso real y probar `send-reminders`.

---

## 3. Drift de tablas clínicas (alto)

**Problema:** la migración `20261124120000_cleanup_and_public.sql` elimina `orthodontics_records`, `implantology_records` y `endodontics_records`, pero las tres pestañas clínicas seguían consultando esas tablas. `PatientWorkspace` ya consultaba `*_tracking` para detectar especialidades.

**Cambio:** `EndodonticsTrackingTab.jsx`, `ImplantologyTrackingTab.jsx` y `OrthodonticsTrackingTab.jsx` consultan ahora `endodontics_tracking`, `implantology_tracking` y `orthodontics_tracking`. Los campos de los formularios coinciden con las columnas creadas en `20261123120000_specialties_tracking_tables.sql`, y las policies de `20261123120001_specialties_rls.sql` filtran por clínica a través de `patients`.

**Fecha:** las columnas `archwire_change_date`/`placement_date` son `DATE`; los inputs vacíos llegan como `''` y Postgres los rechaza. Ahora se normalizan a `null` antes de update/insert y la vista de implantología muestra ``Sin fecha`` cuando corresponde.

**Prueba estática:** `tests/security-static.test.mjs` (5 guardas) impide que el código vuelva a referenciar las tablas `*_records` eliminadas, comprueba la normalización de fechas, el contenido clave de la migración de `reminder_log`, que ese nombre solo aparezca en `send-reminders` y que los tres webhooks usen el `data.id` firmado.

**Pendiente:** confirmar en producción que las migraciones `20261123*` y `20261124*` están aplicadas y hacer una prueba funcional de alta/edición/borrado en las tres pestañas con un paciente real de prueba.

---

## 4. Dependencias

| Cambio | Antes | Después |
|---|---:|---:|
| Vulnerabilidades npm (total) | 18 (10 altas, 8 moderadas) | **10 moderadas, 0 altas, 0 críticas** |
| Vulnerabilidades npm (producción) | 10 (4 altas, 6 moderadas) | **7 moderadas, 0 altas, 0 críticas** |
| `brace-expansion` | 1.1.13 | **1.1.22** (vía `npm audit fix` en rango) |
| `xlsx` | 0.18.5 (npm, abandonada) | **0.20.3** (build oficial de SheetJS desde su CDN) |
| `@kitware/vtk.js` / cadena cornerstone | 36.4.1 | Sin cambio: quedan avisos moderados sin parche compatible |

- El cambio de `xlsx` usa `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` en `package.json` y queda fijado en `package-lock.json`. Se mantiene la API usada por `ImportPatientsModal.jsx`, `CatalogView.jsx` y `FinanceCenter.jsx`.
- `html2canvas` sigue siendo una dependencia directa sin uso real; se dejó fuera de esta tanda para no mezclar limpieza con el cambio de versión de `xlsx`.

---

## 5. Pruebas y CI

- `npm test` ahora ejecuta: `tests/smoke.mjs` (29 casos DICOM/STL) + `tests/mp-signature.test.mjs` (11) + `tests/security-static.test.mjs` (9 guardas estáticas) + `tests/appointment-payment-state.test.mjs` (9) + `tests/notify-policy.test.mjs` (6) + `tests/file-validation.test.mjs` (6).
- CI pasa de Node 22 a **Node 24** (para importar el helper `.ts` con el type stripping nativo de Node en las pruebas), y `package.json` declara `engines.node >=24` para que local y CI coincidan.
- El step de auditoría de dependencias de producción dejó de tener `continue-on-error`: `npm audit --omit=dev --audit-level=high` devuelve **exit 0** ahora (7 moderadas, 0 altas/críticas) y bloqueará la introducción de nuevas altas/críticas de producción.
- **Lint:** al cierre de la cuarta tanda queda en **0 errores / 16 avisos** (eran 150/31); el step `Lint (bloqueante)` ya no tiene `continue-on-error`. Se retiró el gate incremental (redundante una vez que el lint completo pasa). Los 16 avisos restantes son informativos, principalmente `react-hooks/exhaustive-deps`; no bloquean `npm run lint`.

### Verificación ejecutada en local (Windows, Node 24.12.0, npm 11.6.2)

- `npm test` (cierre de la tercera tanda): **29 + 11 + 9 + 9 + 6 + 6 = 70 pruebas OK**; 0 fallos.
- `npm run build` (corrida final tras `npm ci` limpio): **exit 0**, `✓ built in 48.51s`; PWA 121 entries / 7862.99 KiB. Aviso de chunks >500 kB (incluye `Settings` 2,747.31 kB y `xlsx` 491.83 kB); no rompe el build.
- `npm run build` (cierre de la tercera tanda): **exit 0**, `✓ built in 52.56s`; PWA 121 entries / 7864.28 KiB; mismos warnings no bloqueantes.
- `npm audit`: 10 moderadas / 0 altas / 0 críticas (total); 7 moderadas / 0 altas / 0 críticas (producción).
- `npm audit --omit=dev --audit-level=high`: **exit 0**.
- `npm ci --ignore-scripts`: **exit 0** con el lock actualizado (652 paquetes, ~2 min); `npm ci --dry-run` también había dado exit 0. El primer `npm ci` real en el runner de GitHub queda por verse cuando se haga push.

---

## 6. Acciones manuales antes de llevar esto a producción

1. **Aplicar las migraciones** `20261219120000_reminder_log_service_only.sql`, `20261219130000_storage_bucket_limits.sql` y `20261219130001_lab_reviews_hide_soft_deleted.sql` con `supabase db push` o en SQL Editor.
2. **Verificar en Supabase** que `reminder_log` ya no es accesible con el rol `authenticated` y que `send-reminders` sigue insertando con `service_role`. Ejecutar `supabase/audits/storage_security_audit.sql` y revisar `storage.buckets`/`pg_policies` de `storage.objects`: el repo **no versiona las policies de Storage**; hay que confirmarlas en el proyecto real.
3. **Desplegar los tres webhooks** (y cualquier función tocada) con `--no-verify-jwt`:
   ```bash
   supabase functions deploy mercadopago-webhook --no-verify-jwt
   supabase functions deploy mp-lab-webhook --no-verify-jwt
   supabase functions deploy saas-webhook --no-verify-jwt
   ```
4. **Revisar secretos de MP:** `MP_WEBHOOK_SECRET` debe coincidir con el secret de firma del dashboard de MercadoPago. Opcionalmente definir `MP_WEBHOOK_TOLERANCE_SECONDS` (p. ej. `300`) solo después de confirmar que los reintentos de MP no reutilizan un `ts` viejo.
5. **Configurar `RESEND_API_KEY`** si se quiere notificación por email del pago aprobado. Si falta, la cita igual queda `agendado` y el webhook responde 200 (fallo permanente, sin bucle 500), pero el dentista no recibe el correo hasta configurarla o hasta un nuevo evento.
6. **Hacer una prueba end-to-end** con un pago y una suscripción de prueba: confirmar que el webhook responde 200, que la cita pasa a `agendado` y que una suscripción se activa. Revisar los logs de Supabase.
7. **Push y PR:** subir el nuevo commit de `fix/seguridad-critica` y abrir/actualizar el PR contra `main`. Activar branch protection con required checks; no fusionar sin revisar el diff.

---

## 7. Pendientes inmediatos (siguiente tanda)

1. **Probar en vivo** firma, migración y pestañas clínicas; no se pudo acceder a Supabase/MercadoPago desde la sesión.
2. **Idempotencia/reintentos (implementado en §8):** quedan como riesgos residuales la ventana de crash entre claim y envío (notificación at-most-once si el proceso muere), un posible email duplicado si Resend confirma pero la respuesta se pierde, y filas legadas con `notified` ausente (no se reintentan). No requiere migración SQL.
3. **Lint y CI:** **resuelto en §10** (0 errores, lint completo bloqueante). Queda activar protección de `main` (sigue `protected:false`) y ver el primer run de CI de esta rama.
4. **RLS y Storage:** revisar en vivo las policies de Storage (el repo no las versiona; usar el script de auditoría); las policies «God Mode» siguen usando un email personal hardcodeado (decisión de producto: migrar a un rol explícito); el enforcement de MIME/tamaño de Storage se endureció en migración, pero la validación de firmas de archivo sigue siendo de cliente (un atacante con JWT puede llamar directo a Storage si las policies lo permiten).
5. **Cifrado/retención:** AES-GCM actual solo cubre la cola offline con clave derivada de `userId`; definir cifrado de campos clínicos y política de retención/borrado de 15 años (hoy no hay job que la garantice; hay hard-deletes).
6. **Dependencias:** evaluar actualización de `@kitware/vtk.js`/cornerstone (10 moderadas); retirar `html2canvas` directo si no se usa; valorar fijar mínimos de `vite`/`postcss` en `package.json`.
7. **Documentación:** actualizar `README.md` raíz (sigue siendo plantilla de Vite), `PENDIENTES.md` (septiembre) y el README de migraciones (solo documenta 4 de 17); corregir la referencia a la migración inexistente `20260917_patients_rut_unico.sql`.

Las fases 2–4 del plan (errores funcionales/eficiencia, mejoras de producto, planes y voz/Diseño de Sonrisa) quedan fuera de esta tanda y deben priorizarse después de cerrar la verificación en vivo de estos cambios.

---

## 10. Cuarta tanda: lint a cero errores y gate bloqueante

**Resultado:** `npm run lint` pasa con **0 errores y 16 avisos** en 164 archivos (antes 150 errores y 31 avisos). El CI ya ejecuta `npm run lint` como paso **bloqueante**; se eliminaron `continue-on-error` y el gate incremental/fetch-depth que ya no aportaban.

- Se limpiaron **61 archivos de código/configuración** (60 en `src/` + `vite.config.js`): imports/props/estados/funciones muertas, handlers sin parámetros usados, reglas de hooks (`purity`, `immutability`, `static-components`, `set-state-in-effect`, `react-refresh`) y dependencias.
- **Bugs reales corregidos por el lint:**
  - `src/components/lab/MyPricingTab.jsx`: `notify` no estaba definido en `PricingModal`; ahora se pasa desde `MyPricingTab`. Evitaba un `ReferenceError` al intentar guardar con datos inválidos.
  - `src/pdf/documents/record.js`: se usaba `detalle` (inexistente) en vez de `c.detalle`, por lo que el detalle de antecedentes médicos no salía en la ficha PDF.
  - `vite.config.js`: `process` no estaba definido; se importa de `node:process`.
- **Seguridad preservada:** en `NetworkMonitor.jsx` y `useClinicData.js` los secretos `mp_*` se siguen excluyendo del payload, ahora con alias `_mp_*` (los alias son necesarios: renombrar sin alias habría dejado de filtrar las claves reales). En `App.jsx` el mismo filtro se aplicó a `saveToSupabase`.
- **Cambios de hooks/efectos revisados:** `notify` y `saveToSupabase` de `App.jsx` pasaron a `useCallback`; el tour usa refs para no reiniciar su temporizador; `LegalText` saca su subcomponente a nivel de módulo; `SterilizationView`, `PatientEvolutionTab`, `PatientWorkspace`, `LandingPage`, `PatientPersonalTab`, etc. evitan setState síncrono en effects; `DSDPresentationMode` deriva el índice seleccionado en render.
- **Supresiones locales:** solo se añadieron 2 `eslint-disable` nuevos y justificados (`DialogProvider` y `ToothSystem` exportan un helper junto al componente). Se eliminaron 2 directivas obsoletas (`App.jsx` y `FinanceCenter.jsx:84`) y se conservaron las preexistentes de `FinanceCenter`, `JobDetailModal` y `LabShell`. No se añadieron supresiones generales.

**Verificación:**

- `npm run lint` → **exit 0**, 0 errores, 16 avisos.
- `npm test` → **70 pruebas OK**, 0 fallos.
- `npm run build` → **exit 0**, `✓ built in 49.63s`; PWA 121 entries / 7864.28 KiB; solo warning de chunks >500 kB.
- `git diff --check` → limpio.
- No hubo prueba E2E de UI: conviene un smoke manual de las pantallas con hooks tocados (DSD, esterilización, agenda/paciente, landing, tour y notificaciones) antes de fusionar.

**Avisos restantes (16):** `AddItemModal` 1, `DSDAssistant` 2, `DSDStudio` 3, `MasterPanel` 2, `NetworkMonitor` 1, `QuoteView` 1, `SettingsView` 1, `StlViewerModal` 1, `SystemModals` 1, `useClinicData` 2 y `scripts/migrar-tokens.mjs` 1. Son casi todos `react-hooks/exhaustive-deps`; resolverlos exige memoizar/estabilizar callbacks o revisar cuándo se disparan los efectos, por lo que se dejaron documentados en vez de forzar dependencias que pudieran provocar bucles.

---

## 11. Quinta tanda: reconciliación de migraciones, Vercel y flags JWT

### 11.1 Las 12 migraciones “pendientes” ya estaban efectivas en producción

El 19-12-2026 `supabase migration list --remote` mostró **12 migraciones locales sin registro remoto**: las 9 del 13-12 (`20261213010000`…`20261213140000`) y las 3 del 19-12 (`20261219120000`, `20261219130000`, `20261219130001`). Antes de aplicar nada se consultó el esquema real por Management API (solo lectura) y se encontró que **todas las piezas ya existían**, aunque el historial del CLI no las tuviera registradas (fueron aplicadas manualmente por SQL Editor o equivalente):

| Migración | Evidencia verificada en remoto |
|---|---|
| `20261213010000` | `expire_pending_appointments()` usa `COALESCE(updated_at, created_at)`; job `pg_cron` `expire-pending-bookings` activo cada 15 min. |
| `20261213020000` | Índice `uq_appointments_slot_activo` presente. |
| `20261213030000` | Vista `public_appointments_availability` con filtro de status; SELECT anon responde. |
| `20261213040000` | Policy UPDATE de `lab_works` con `WITH CHECK` sobre `lab_email`. |
| `20261213100000` | Tablas `labs` y `clinic_labs` con constraints, índices y policies esperadas; policy `Clinica lee su propia suscripcion` en `saas_subscriptions`. |
| `20261213110000` | Tablas `lab_reviews`, vista `lab_ratings`, índices y trigger `lab_reviews_set_updated_at`; policies de INSERT/UPDATE/DELETE. |
| `20261213120000` | Trigger `labs_guard_subscription` y función `tg_guard_labs_subscription()`. |
| `20261213130000` | Vista `lab_directory` existe con grant solo a authenticated (anon recibe 42501); policy antigua “Directorio…” ausente. |
| `20261213140000` | Trigger `patients_evolution_seal` (UPDATE y DELETE) y función `tg_guard_evolutions_seal()`. |
| `20261219120000` | `reminder_log`: RLS activa, **0 policies**, solo `postgres`/`service_role` con grants; `authenticated` y `anon` sin SELECT. |
| `20261219130000` | Buckets ya en: `clinic-logos` 5 MB + MIME JPEG/PNG/WebP/GIF; `lab_works` y `lab-work-files` 50 MB; `patient-images` 200 MB. |
| `20261219130001` | Policy SELECT de `lab_reviews` ya es `USING (deleted_at IS NULL)`. |

**No se re-ejecutó DDL.** Re-aplicar habría sido redundante y algunas migraciones fallarían (p. ej. `CREATE POLICY` sin `DROP POLICY IF EXISTS` en `20261213100000`). Tampoco se tocaron datos.

**Reconciliación del historial (solo bookkeeping):**

- Se respaldó el historial previo (27 filas: 19 versiones antiguas del 21-06 al 17-09 que no existen en el repo + 9 locales aplicadas; 12 locales pendientes) en `analysis/migration-history-before.json`.
- `supabase migration repair --status applied` para las 12 migraciones verificadas.
- `supabase migration repair --status reverted` para las 19 versiones remotas antiguas ausentes del repo; esto solo elimina sus filas del historial, **no elimina objetos ni datos**.
- Resultado: `migration list --remote` muestra 20 filas locales = 20 remotas; `supabase db push --remote --dry-run` responde **“Remote database is up to date”** (exit 0).
- Conteos posteriores sin cambios de esquema: 32 tablas, 5 vistas, 89 policies y 11 triggers en `public`; triggers, policies y buckets re-consultados intactos.

**Límite de subida:** la migración de buckets ya está aplicada con 200 MB para `patient-images`, 50 MB para laboratorio y 5 MB para logos. Si se necesita más para DICOM/STL, hay que subir a la vez los topes de `uploadHandlers.js`/`securityFixes.js` y la migración de buckets.

### 11.2 Vercel

- `vercel login` renovado; proyecto `price-calc-dental` vinculado localmente (`vercel link`), con `.vercel` añadido a `.gitignore`.
- Proyecto: framework Vite, Node **24.x**, root `.`, build `npm run build`.
- Deployments recientes: todos **Ready**; último Preview hace ~9 h y último Production hace ~1 día. Sin fallos de build recientes.
- Variables en Vercel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_MP_CLIENT_ID`, `VITE_MP_REDIRECT_URI`, `SUPABASE_SERVICE_ROLE_KEY`, `MERCADO_PAGO_ACCESS_TOKEN`. Las dos últimas no se usan en `src/` (Vite no expone variables sin `VITE_`), conviene revisar si se pueden retirar de Vercel. Los secretos de Resend y MercadoPago para Edge Functions están en **Supabase secrets**, no en Vercel.
- No hay dominio propio conectado; el proyecto sigue en `shiningclouddental.vercel.app`.

### 11.3 Hallazgo de seguridad: flags JWT de Edge Functions

La Management API mostró que **7 funciones que la documentación exige con JWT tenían `verify_jwt=false`**: `create-payment`, `payment-status`, `cancel-booking`, `invite-lab`, `mp-oauth-exchange`, `verify-master` y `send-reminders`. Se corrigieron a `verify_jwt=true` vía `PATCH` de la Management API (sin redesplegar código).

- Las únicas funciones que deben quedar con `verify_jwt=false` son las 5 públicas/webhooks: `create-booking`, `saas-subscribe`, `mercadopago-webhook`, `mp-lab-webhook` y `saas-webhook`.
- Smoke test tras el cambio: `verify-master` con el anon JWT del frontend devuelve HTTP 200 `{is_master:false}`; sin header `Authorization` devuelve **HTTP 401**. Esto confirma que el flujo de `supabase.functions.invoke` sigue funcionando y el gateway ahora exige JWT.
- Queda una función legacy, `notify-booking` (v14, mayo 2026), desplegada con `verify_jwt=false` y **ausente del repo y del frontend actual**. No se tocó; conviene confirmar que ningún cliente externo la usa y eliminarla.

### 11.4 Nota de manejo de credenciales

La sesión de Supabase CLI ya estaba autenticada y se usó para las consultas/reparaciones; no se guardó ningún token en el repo. Durante la lectura local de la credencial, un mensaje de error mostró el PAT de Supabase en la salida de la sesión: **conviene revocarlo/regenerarlo** (`supabase logout` + `supabase login`, o revocar el token en el dashboard) una vez cerrada esta ronda. El archivo temporal usado para las consultas fue eliminado.

---

## 12. Sexta tanda: revisión del Advisor Center de Supabase (19-12-2026)

Se consultaron los endpoints de advisors de seguridad y performance del proyecto. Resultado antes del endurecimiento:

- **Seguridad: 16 hallazgos** — 3 `ERROR`, 12 `WARN`, 1 `INFO`.
- **Performance: 140 hallazgos** — 118 `WARN`, 22 `INFO`, **sin `ERROR`**.

### 12.1 Los 3 `ERROR`: vistas `SECURITY DEFINER` (intencionales, riesgo acotado)

| Vista | Qué expone | Quién puede leer |
|---|---|---|
| `lab_directory` | id, email del lab, nombre, logo, dirección, horario, especialidades y catálogo | solo `authenticated` |
| `public_clinic_info` | nombre, teléfono, dirección, horario y flags de reserva de la clínica con `publicSlug` | `anon` y `authenticated` |
| `public_appointments_availability` | `admin_email`, fecha, hora y duración de citas activas de clínicas públicas | `anon` y `authenticated` |

Las tres existen deliberadamente para exponer **solo columnas seguras** de tablas que tienen RLS restrictiva (`labs`, `settings`, `appointments`); cambiar a `security_invoker` obligaría a abrir policies sobre las tablas base y expondría más datos (p. ej. todo `settings.data`). No hay datos de pacientes en las proyecciones. El riesgo residual es que una modificación futura de la vista o de sus grants amplíe la exposición; por eso se limitaron sus privilegios a **SELECT** (antes tenían INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER para anon/authenticated) y se añadió guarda estática en tests.

### 12.2 Correcciones aplicadas (migración `20261219223000_advisor_hardening.sql`)

- Vistas: `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + `GRANT SELECT` solo a los roles que las consumen (ver tabla).
- `set_updated_at()` y `settings_strip_mp_tokens_fn()`: se revocó EXECUTE de PUBLIC/anon/authenticated (son trigger functions; los triggers siguen funcionando) y se fijó `search_path` en `set_updated_at`.
- `get_my_clinic_admin()`: sin uso actual; EXECUTE revocado a PUBLIC/anon/authenticated.
- `get_my_role()` y `my_clinic_admin()`: EXECUTE revocado a PUBLIC/anon; se mantiene para `authenticated` porque `get_my_role` se llama por RPC desde `useClinicData` y `my_clinic_admin` se usa en 5 policies RLS de tablas clínicas.
- `get_lab_work_file_signed_url(text, integer)`: se revocó EXECUTE a PUBLIC/anon y se fijó `search_path = public, pg_temp`.
- Se eliminó el índice duplicado `idx_lab_works_admin_email`; queda `idx_lab_works_admin_active`.
- Se añadió el test estático correspondiente en `tests/security-static.test.mjs`.

**Después:** seguridad **8 hallazgos** (3 `ERROR` de vistas definer + 4 `WARN` + 1 `INFO`), performance **139** (`WARN` 117 + `INFO` 22). `supabase db push --remote --dry-run` quedó al día y la migración se aplicó correctamente. Verificación anon tras el cambio: `public_clinic_info` y `public_appointments_availability` siguen respondiendo 200; `lab_directory` y `reminder_log` siguen dando 42501 (esperado).

### 12.3 Hallazgos restantes: evaluación

- **`auth_rls_initplan` (56):** las policies llaman `auth.<función>()` por fila en vez de `(select auth.<función>())`. Es rendimiento, no seguridad; con el volumen actual (50 pacientes, 103 citas) el impacto es bajo. Optimizarlo implica reescribir decenas de policies; se deja como deuda de rendimiento priorizada para cuando la clínica crezca.
- **`multiple_permissive_policies` (61):** existen policies permisivas solapadas (p. ej. “Aislamiento total de Agenda” + `master_appointments_auth`). No filtra datos; afecta planificación. Requiere consolidar policies (p. ej. combinar master dentro de las de clínica o usar RESTRICTIVE); no se tocó para no alterar la seguridad.
- **`unused_index` (22):** informativo; la base es pequeña y los índices pueden ser útiles al crecer. No se eliminan sin medir uso real.
- **`extension_in_public` (`pg_net`):** extensión gestionada por Supabase en `public`; moverla puede romper `pg_net`/webhooks. Se deja documentado.
- **`auth_leaked_password_protection`:** intenté activarla vía Management API y Supabase respondió `402 entitlement_required` (“available on Pro Plans and up”). No es configurable en el plan actual. Al pasar a Pro, activar “Prevent use of leaked passwords”. Además, la configuración actual observada tiene `password_min_length=6` y `mailer_autoconfirm=true`; conviene revisar si se quiere endurecer la contraseña/confirmación de email (decisión de producto, no aplicada).
- **`rls_enabled_no_policy` en `reminder_log`:** intencional; el acceso es solo `service_role` y no hay policies para usuarios.
- **`authenticated_security_definer_function_executable` (2 restantes: `get_my_role`, `my_clinic_admin`):** necesarios para la app/RLS; se mantienen y se justifica.

**Conclusión del Advisor:** no hay una fuga crítica evidente de datos clínicos. Los 3 `ERROR` son vistas definer deliberadas con proyección segura y privilegios ya reducidos a SELECT; los avisos de performance no son bloqueantes al volumen actual. Evidencia cruda posterior al cambio: `analysis/supabase-advisors-security.json` y `analysis/supabase-advisors-performance.json`; los conteos previos (16 y 140) quedaron registrados en esta sección.

---

## 13. Séptima tanda: contención P0 de producto (19-12-2026)

### 13.1 Contexto de producto acordado

El usuario confirmó: alcance **clínica propia + SaaS**, datos actuales de **demo/prueba** (49 pacientes, 103 citas, 4 miembros de equipo; `lab_works`/`labs`/`lab_clinic`/reseñas sin registros activos), todos los roles previstos (dueño/admin, dentistas, asistentes, portal de laboratorio, reserva pública) y prioridades de 30 días:

1. Cerrar el circuito **presupuesto → cuenta por cobrar → pago → caja**.
2. **Agenda, confirmaciones y menos ausencias**.
3. **Onboarding e importación de pacientes**.

La revisión completa de producto (15 hallazgos, evidencias y preguntas) está en `analysis/product-review-2026-12-19.md`.

### 13.2 Cambios de contención aplicados

1. **Retirado el “Sincronizar RX” falso.** `PatientImagesTab.jsx` creaba una imagen de Unsplash con `is_sync:true` y la insertaba en `patient.images`. Se eliminaron el botón, el estado `isSyncing`, la función `handleSyncRadiology`, el badge “Sincronizado” y el tip de “Carpeta Compartida”; ahora hay una nota clara de que la carga de radiografías es manual. No se borraron datos de demo existentes; si algún paciente de demo tiene una entrada `rad_sync_*`, conviene limpiarla al migrar a datos reales.
2. **Recetas persistentes y sin herencia entre pacientes.** `PrescriptionView.jsx` ahora:
   - limpia borrador y `medInput` al cambiar de paciente (no al re-seleccionar el mismo);
   - guarda un snapshot `{id, date, at, author, meds}` en `patient.clinical.prescriptions` al imprimir o descargar (antes de generar el PDF), con deduplicación si se imprime y descarga el mismo borrador;
   - muestra “Recetas guardadas en la ficha” y permite cargar una receta histórica al borrador;
   - si falla el guardado, no genera el PDF y avisa.
   - `MainViewManager` pasa `session` a `PrescriptionView` para registrar el autor.
3. **Saldo del Resumen con abonos reales.** Se creó `src/utils/quoteBalances.js` (`abonosDelQuote`, `saldoDePresupuestos`) y `PatientSummaryTab` ahora recibe `financialRecords` desde `PatientWorkspace` y calcula `total - abonos` igual que `ActiveQuotesTab` (pagos en `financials.payments[]` con `quote_id`). Se añadieron 3 pruebas de regresión (`tests/quote-balances.test.mjs`, incluido en `npm test`).
4. **Dentición coherente en periodontograma.** `getPerioStats(dentition)` y `savePerioSnapshot(dentition)` reciben la dentición visible; `PerioTab` pasa `perioDentition` al resumen, PDF y snapshot; el snapshot guarda `perioDentition`; `restoreSnapshot` devuelve si aplicó el cambio y la tarjeta histórica restaura la dentición. Antes los indicadores podían calcularse con la dentición del odontograma global mientras la tabla mostraba otra.

### 13.3 Verificación

- `npm run lint` sobre los archivos tocados: exit 0 con `--max-warnings=0`.
- `npm test`: **74 pruebas OK** (29 smoke + 11 firma + 10 estáticas + 9 payment state + 6 notify + 6 file validation + 3 quote balances).
- Build: **exit 0**, `✓ built in 47.63s`; PWA 121 entries / 7866.14 KiB; solo warning de chunks >500 kB.
- No hubo prueba E2E de UI de las pantallas modificadas (recetas, imágenes, periodontograma, resumen); conviene un smoke manual antes de fusionar.

### 13.4 P0 que siguen abiertos (siguiente iteración)

- Fichas de especialidades dentro de Anamnesis duplican/desconectan el seguimiento de las pestañas clínicas; definir una única fuente de verdad y ocultar las no conectadas hasta sanearlas.
- Consentimientos/anamnesis: el badge “Verificado” solo comprueba que exista un hash; falta sello server-side/verificación real del contenido, a validar con criterio legal.
- CxC: cuenta por cobrar al aceptar presupuesto, pago imputado y libro de caja; es la prioridad #1 del usuario y el siguiente bloque de trabajo.

### 13.5 Plan inicial de 30 días (a refinar con el usuario)

1. **Semana 1:** cerrar contención P0; implementar CxC básica (cuenta al aceptar presupuesto, saldo independiente del rango, pago imputado y registro de ingreso directo en caja); corregir agenda (precargar paciente, solapamientos, horarios fuera de ventana).
2. **Semana 2:** confirmaciones/recordatorios (email/WhatsApp, según dominio y proveedor), ausencias y waitlist; completar el circuito de cobranza y reportes base del dueño.
3. **Semana 3:** onboarding/importación de pacientes reales; roles/tenant (`clinicOwner` en esterilización, plantillas, cola offline); permisos de Caja/Honorarios; atribución de honorarios al dentista tratante.
4. **Semana 4:** portal operativo del lab (o simplificación del flujo si no es prioridad), DSD/IA según prioridad, pruebas E2E de los flujos críticos y preparación SaaS/planes.

---

## 14. Octava tanda: agenda sin sorpresas (19-12-2026)

Segundo bloque de la prioridad #2 del usuario (agenda/ausencias), sin cambiar reglas de negocio:

- **“Agendar” desde la ficha o el Resumen ahora precarga al paciente.** `MainViewManager` pasa `openApptModal` a `PatientWorkspace`; tanto la acción “Agendar” como el botón del Resumen llaman a `openApptModal({ patient_id, name })` en vez de abrir el modal con el estado anterior. `openApptModal` (App) ahora guarda `patient_id` además del nombre, por lo que la cita queda vinculada al paciente sin tener que volver a buscarlo.
- **Citas fuera de 08:00–19:59 visibles.** La grilla semanal y diaria amplía dinámicamente el rango de horas (mínimo 08–19, máximo según las citas filtradas) para no ocultar citas tempranas, nocturnas o de fin de semana. Se eliminó el uso de `useMemo` después de returns condicionales (regla de hooks).
- **Citas simultáneas en columnas.** En la vista semanal y en la diaria, si varias citas caen en la misma hora, se reparten en columnas proporcionales en vez de superponerse; se ordenan por hora. Esto evita que una cita tape a otra (dos dentistas o dos boxes a la misma hora).

**Límite conocido:** la separación es por hora (no por intervalos exactos de duración); citas solapadas parcialmente en horas distintas seguirán usando su posición vertical habitual. La agenda de un día en particular con varios profesionales está cubierta en la vista diaria por columna de dentista.

**Verificación:** ESLint de los 4 archivos tocados con `--max-warnings=0` → exit 0; `npm test` → 74/74; `npm run build` → exit 0 (`✓ built in 36.67s`; PWA 121 entries / 7866.70 KiB). Sin prueba E2E de UI; conviene smoke manual de abrir “Agendar” desde un paciente y de una semana con dos citas a la misma hora.

---

## 15. Novena tanda: CxC independiente del rango de fechas (19-12-2026)

Primer avance de la prioridad #1 (cerrar presupuesto → cuenta por cobrar → pago → caja), acotado a la lectura correcta de la deuda existente:

- **Deudores ya no depende de los 90 días del dashboard.** `FinanceCenter` ya tenía un fetch dedicado sin filtro de fecha para Honorarios; ahora también se dispara al abrir la pestaña Deudores. La planilla y el “Total por Recuperar” usan el histórico completo de `financials` del tenant; mientras carga se mantiene el rango actual como respaldo, y si el fetch falla se muestra un aviso con **Reintentar** (no un vacío silencioso).
- Se extrajo `saldoPendienteRegistro()` a `src/utils/quoteBalances.js`, reutilizada por FinanceCenter y cubierta con 4 pruebas (pagos, legacy `paid`, abono mayor al total y entradas inválidas). `npm test` queda en **75 pruebas**.
- **No se creó todavía la cuenta por cobrar automática al aceptar un presupuesto ni el alta directa de ingresos en Caja.** Eso requiere definir reglas de negocio (momento de reconocimiento, permisos, pagos parciales/directos y boletas) que están en las preguntas abiertas al usuario; este bloque solo corrige la visibilidad de deuda ya registrada.

**Verificación:** ESLint de los archivos tocados → exit 0; `npm test` → 75/75; build al cierre en §15.1.

### 15.1 Verificación de build

- `npm run build` → **exit 0**, `✓ built in 39.32s`; PWA 122 entries / 7867.47 KiB; solo warning de chunks >500 kB. Log en `analysis/turn16-build.txt`.

---

## 16. Dirección de producto y alcance enero 2027 (respuestas del usuario)

El usuario aclaró el rumbo:

- La atención clínica funciona bien; **el mayor punto débil es transaccional**: no hay un sistema legítimo de cobro en la app, ni integración SII para boletas/facturas, ni receta electrónica MINSAL.
- Confirmaciones: hoy WhatsApp/correo manual y textos preestablecidos poco atractivos; quieren **confirmaciones repetidas cada ciertos días** y explorar **IA para un bot barato**; falta dominio propio.
- Público objetivo: **dentistas solos, sin asistente ni secretaria**. Roles actuales suficientes; una sola clínica por seguridad.
- Ambición: clínica “todo en uno” multidispositivo y, a futuro, **CAD/CAM comparable a BlueSkyPlan/exocad/CEREC**. DSD: diseño y planificación 2D/3D personalizable, guiado, con simulaciones fidedignas; la IA acelera, no diseña.
- 200 MB DICOM / 50 MB lab probablemente no alcanzan; falta definir estrategia de almacenamiento.
- **Lanzamiento ideal: enero 2027.**

**Lectura:** en ~6 semanas no es realista tener CAD/CAM nivel exocad/CEREC + SII + receta electrónica + bot WhatsApp de producción. Se propone un **MVP de enero**:

1. Cobros internos/CxC: presupuesto aceptado → cuenta por cobrar, registro de pagos/abonos (efectivo/tarjeta/transferencia/MercadoPago), caja, saldo del paciente y comprobante interno PDF + exportación; SII después con proveedor certificado.
2. Confirmaciones repetidas (p. ej. 5/2/1 días antes) con plantillas; click-to-chat WhatsApp en el primer tramo y email cuando exista dominio; bot/API solo si hay presupuesto.
3. Onboarding con datos reales.
4. DSD 2D guiado y persistente para enero; 3D/CAD/CAM y receta electrónica como fases posteriores.

**Decisiones pendientes para congelar el alcance:** (1) ¿MercadoPago como pasarela de cobro o solo registro manual?; (2) ¿SII bloqueante para enero o comprobante interno + exportación primero?; (3) ¿WhatsApp Business API o click-to-chat + IA barata? ¿cuándo se compra dominio?; (4) ¿presupuesto/cuenta para IA?; (5) origen/volumen de importación; (6) si enero exige DSD 2D o 3D; (7) tamaños reales de DICOM/STL y presupuesto de almacenamiento; (8) quién valida y qué no se puede romper.

Detalle completo en `analysis/product-decisions-2026-12-19.md`.

---

## 17. Décima tanda: primera versión del circuito presupuesto → CxC → pago (19-12-2026)

Tras las respuestas del usuario, se priorizó la brecha de cobros. Esta tanda implementa la **base interna** del circuito, sin pasarela de pago ni integración SII/e-receta (esas siguen dependiendo de decisiones/proveedores):

- **Presupuesto aceptado → cuenta por cobrar.** Al cambiar un presupuesto a `aceptado` o `en_curso`, `ActiveQuotesTab` crea un registro `income` en `financials` con `total`, `quote_id`, paciente, fecha y `payments: []`, y guarda `financial_id` en el presupuesto. No crea duplicados si ya hay `financial_id` o un `income` con el mismo `quote_id`; ignora presupuestos con total ≤ 0. Si falla el guardado, no se cambia el estado y se avisa. Se probó con utilidad pura `src/utils/cxc.js` y 2 pruebas nuevas.
- **Registrar pago desde Deudores.** Cada cuenta por cobrar del listado tiene ahora botón “Registrar pago” que abre el `AbonoModal` existente; el pago se imputa al registro (con `quote_id`). `FinanceCenter` combina el histórico completo con los registros actualizados para que la planilla refleje el pago al instante; `AbonoModal` agrega el registro si no estaba en el rango visible y suma importes como números (no concatenación). Los totales del dashboard siguen filtrando por el rango de fechas para que un registro antiguo agregado no infle el rango actual.
- **Pruebas:** `tests/cxc.test.mjs` (2) → `npm test` = **77 pruebas**. Lint de archivos tocados 0E/0W.
- **Límites/decisiones aún abiertas:** no hay pasarela de cobro (MercadoPago link/QR) ni comprobante tributario/SII/e-receta; no hay alta directa de ingreso sin presupuesto; los presupuestos aceptados antes de esta tanda no se backfillean; si un presupuesto se revierte a propuesto/anulado, su CxC no se elimina automáticamente; no se probó E2E de UI. La creación automática al aceptar es una **suposición de producto** a confirmar por el usuario (alternativa: botón explícito).

**Verificación:** ESLint de archivos tocados con `--max-warnings=0` → exit 0; `npm test` → 77/77; `npm run build` → exit 0 (`✓ built in 28.90s`; PWA 122 entries / 7869.19 KiB); `git diff --check` limpio. Log en `analysis/turn18-build.txt`.

---

## 18. Respuestas de producto (segunda ronda) y cupo de almacenamiento

### 18.1 Decisiones confirmadas

- **Cobro:** hoy usan MercadoPago para reservas/lab, pero **no hay cobro real al paciente** desde la app. Cada admin/dentista debe conectar **su propia cuenta MP** en Ajustes para recibir el pago. Quieren link/QR MP **+ registro manual**; las cuotas son **financiamiento propio de la clínica**, sin institución financiera.
- **SII/e-receta:** no hay proveedor/API ni claridad de costo. Se lanza con **comprobante interno + exportación**; SII y e-receta quedan para después.
- **Confirmaciones:** dominio recién en **enero**; están evaluando cambiar el nombre a **Chronoa Dental / Chronoa Solutions**. Quieren un **bot** alimentado con datos de Ajustes (horarios, profesionales, costos), que converse de forma humanizada, ayude a vender y agende horas con pago. Presupuesto inicial **$5.000 CLP/mes**, escalando con el número de clínicas; DeepSeek Flash les parece bien. Debe restringirse a consultas de atención odontológica para evitar inyección de datos.
- **Onboarding:** Dentalink y otras agendas dentales; creen que ya está integrado en cierta medida.
- **DSD:** **2D guiado es suficiente por ahora**; 3D/CAD/CAM es un proyecto aparte, muy asociado a laboratorios.
- **Archivos:** CBCT de ~200 MB, varios por día; consideran razonable un **cupo de 1 GB por paciente** y cobrar extra por más espacio.
- **Validación:** el usuario valida los cambios, pero pide que además se prueben en sandbox. **Publicar y empezar a vender planes en enero**, aunque no esté todo lo “premium”.

### 18.2 Cupo de almacenamiento por paciente (implementado)

- Nueva utilidad `src/utils/storageQuota.js`: cupo por defecto **1 GB por paciente**, cálculo sin doble conteo (`images`/`files` comparten archivo), porcentaje de uso, validación de subida y formato MB/GB.
- `uploadPatientImage` guarda `size` y `mimeType` en cada archivo nuevo y **rechaza** una subida que exceda el cupo con aviso; los archivos antiguos sin `size` no se contabilizan hasta tener metadata.
- `PatientImagesTab` muestra una **barra de “Almacenamiento de la ficha”** (usado / 1 GB), cambia a ámbar al 80% y rojo al 100%, con mensaje de cupo completo.
- **Límite actual:** es una cuota de cliente; no reemplaza una política de Storage/plan de capacidad. El bucket `patient-images` sigue en 200 MB por archivo y el cliente en 200 MB por DICOM: un CBCT de ~200 MB puede quedar justo en el límite; si se necesita más, hay que subir el tope de archivo/bucket y el plan de capacidad. Los archivos antiguos sin `size` no se pueden cobrar/medir retroactivamente sin un backfill.
- `tests/storage-quota.test.mjs` (3 pruebas) → `npm test` = **80 pruebas**.
- Verificación: ESLint de archivos tocados con `--max-warnings=0` → exit 0; `npm test` → 80/80; `npm run build` → exit 0 (`✓ built in 29.05s`; PWA 122 entries / 7871.43 KiB); `git diff --check` limpio. Sin prueba E2E de la UI de la barra/cupo.

### 18.3 Propuesta de planes para lanzamiento (a validar)

Sin precios definitivos del usuario; propuesta base con los antecedentes de `PENDIENTES.md` (objetivos $9.990 dental / $12.990 lab):

- **Dental Solo (dentista sin asistente):** agenda, ficha clínica, presupuestos, CxC/cobros manuales, 1 GB por paciente, importación; sin bot/DSD avanzado.
- **Dental Pro:** + confirmaciones automáticas/bot IA, DSD 2D guiado, reportes del dueño, más almacenamiento; precio superior (p. ej. $19.990–$29.990 CLP/mes).
- **Laboratorio:** portal del lab, trabajos, archivos y reputación; mantener referencia $12.990 CLP/mes.
- **Add-on de almacenamiento:** GB extra por paciente o paquete mensual.

**No prometer para enero:** SII, receta electrónica MINSAL, CAD/CAM 3D, bot WhatsApp de producción sin proveedor/API. El bot con DeepSeek Flash requiere backend/API key y una decisión de canal (web vs WhatsApp); el presupuesto de $5.000 CLP/mes debe traducirse a límite de mensajes/tokens y a un tope de costo por clínica.

---

## 19. Décima primera tanda: DSD 2D persistente y clasificado (19-12-2026)

Con el usuario confirmado que **DSD 2D es suficiente para enero**, se corrigió lo que rompía la continuidad entre sesiones:

- **Proyecto DSD persistente en la ficha:** `patient.dsdProject` guarda `projectImages` (referencias con etiqueta), `currentImageId`, `labels` y `updatedAt` mediante `src/utils/dsdProject.js`. Al abrir la pestaña o cambiar de paciente se recupera el proyecto; agregar/quitar imágenes, seleccionar la actual, editar/agregar/quitar etiquetas persiste el estado. La imagen final se guarda además en `patient.images` y `patient.files`.
- **Diseño final bien clasificado:** se guarda con `folder: 'Diseños Sonrisa'`, `category: 'DSD/Estética'`, `path`, `size`, `mimeType` y `is_dsd: true` (antes quedaba sin categoría y la galería lo mandaba a “Otros”). La Galería Clínica incorpora la carpeta **Diseños Sonrisa** y `getCategory` mapea también antiguos diseños de esa carpeta a `DSD/Estética`.
- **Avisos internos conectados:** `DSDStudio` recibe `notify` desde `DSDTab` y lo usa antes del fallback; antes usaba `window.notify` (no definido) o `alert()`.
- Se justificaron localmente 3 `eslint-disable` preexistentes de dependencias de efectos de dibujo en DSDStudio (3 avisos menos en lint); no se cambió la lógica de dibujo.
- **Pruebas:** `tests/dsd-project.test.mjs` (3) → `npm test` = **83 pruebas**.

**Límites:** se persiste el proyecto de imágenes/etiquetas y el PNG final, no el estado interno completo del lienzo (paso, estilo seleccionado, trazos/overlays); hay un proyecto DSD por paciente; no hay 3D/CAD. Sin prueba E2E del lienzo.

**Verificación:** ESLint de archivos DSD/galería con `--max-warnings=0` → exit 0; `npm test` → 83/83; `npm run build` → exit 0 (`✓ built in 28.36s`; PWA 122 entries / 7872.83 KiB); `git diff --check` limpio. Log en `analysis/turn20-build.txt`.

---

## 20. Ajustes de capacidad y verificaciones (19-12-2026)

### 20.1 Tope DICOM/CBCT: 400 MB

- Cliente: `MAX_DICOM_SIZE` pasa de 200 MB a **400 MB** en `uploadHandlers.js`.
- Migración `20261219233000_patient_dicom_400mb.sql`: `patient-images` pasa a **400 MB** (`GREATEST` evita bajar un tope mayor; no toca `lab-work-files`/`lab_works`, que siguen en 50 MB).
- Aplicada y verificada en remoto: `patient-images.file_size_limit = 419430400`; los demás buckets mantienen sus topes (logos 5 MB, lab 50 MB).
- Aclaración de las alertas ámbar: son **de la app**, no de Supabase. La barra “Almacenamiento de la ficha” pasa a ámbar al 80% del cupo de 1 GB por paciente y a rojo al 100%; no indican cobro ni exceso de límite de Supabase. Con 400 MB por CBCT y 1 GB por paciente caben ~2 CBCT grandes; si el uso real es mayor, hay que ampliar el cupo o el add-on.
- Prueba estática nueva; `npm test` = **84 pruebas**.

### 20.2 Disponibilidad y costo de dominio (consulta NIC Chile)

Consulté Whois de NIC Chile el 19-12-2026 ~21:53 CLST:

- `chronoa.cl` → “Nombre de dominio no existe” (disponible para inscripción).
- `chronoadental.cl` → “Nombre de dominio no existe” (disponible).
- `chronoasolutions.cl` → “Nombre de dominio no existe” (disponible).

Tarifa de referencia publicada por NIC Chile: **$9.990 CLP/año** para `.cl` (tarifas vigentes desde nov-2023; confirmar el valor al momento de comprar). La consulta no reserva el dominio; si se decide, conviene inscribirlo pronto. No se cambió el nombre del código; se mantiene ShiningCloud hasta decisión definitiva. La disponibilidad de marca/registro no se verificó.

### 20.3 Formato de exportación Dentalink

La ayuda oficial de Dentalink documenta **Reportes → Reportes Excel** (más de 50 reportes; requiere plan Pro/Titanium), con categorías como Agenda, Arancel, Convenios, CRM, Finanzas, Inventarios, Laboratorios, Liquidaciones, **Pacientes** y Tratamientos. No publica un archivo de ejemplo ni un esquema fijo de columnas en ese artículo; el export real depende de los filtros/permisos del plan. El importador actual debe validarse cuando haya un export real o una muestra del formato; no se modificó a ciegas.

### 20.4 Decisiones de cobro y bot confirmadas

- Cobro: **link/QR MercadoPago por admin + registro manual**; las cuotas propias se anotan como abonos parciales.
- Planes: los tres niveles + add-on de almacenamiento les parecen bien; los precios finos y qué queda en Pro se definen al agregar funciones.
- Bot: prefieren WhatsApp, pero **empezar por el canal más sencillo**; el usuario puede crear una API key específica de DeepSeek; el tope de **$5.000 CLP/mes es por clínica**.

**Verificación:** ESLint de archivos tocados → exit 0; `npm test` → 84/84; `npm run build` → exit 0 (`✓ built in 34.93s`; PWA 122 entries / 7872.83 KiB); `git diff --check` limpio. Migración aplicada y bucket verificado en remoto (`patient-images = 419430400`). Log de build en `analysis/turn21-build.txt`.

---

## 21. Investigación previa obligatoria: DSD y cobro MercadoPago (19-12-2026)

Se creó `docs/RESEARCH-WORKFLOW.md`: antes de implementar funciones que toquen decisiones clínicas, dinero, IA, 3D/CAD, integraciones o datos sensibles se exige brief, investigación con papers/documentación oficial, síntesis de workflow, revisión y recién implementación verificada. No se implementaron features complejas durante esta investigación.

### 21.1 Informe DSD 2D/3D

`analysis/research-dsd-workflow.md` (34 fuentes con URL/fecha). Hallazgos que cambian el plan:

- El módulo actual es un **prototipo visual atractivo, pero no está listo para pacientes reales** ni para presentarse como predicción del resultado. Su alcance honesto es **simulador 2D asistido de comunicación/pre-planificación**.
- Brechas P0 antes de uso clínico real: consentimiento específico de imágenes faciales; bucket privado/borrado real/EXIF; **calibración real** (hoy usa 10,4 mm fijos y `tooth_bounds` sin usar); matemática de proporciones (RED/PDI con factor 6; Golden no sigue su definición); mapeo FDI de formas; landmarks/transformaciones reales; versionado inmutable y no solo PNG; retirar visagismo/claims; export honesto; tests.
- Evidencia: la fotografía 2D mostró discrepancias clínicamente relevantes frente a 3D; las proporciones áureas/RED no son universales. Deben ser **guías opcionales y editables**, no verdades automáticas. La persistencia de proyecto que acabamos de agregar es necesaria pero **no cierra los P0**.
- Recomendación: DSD 2D como comunicación/pre-planificación con consentimiento, privacidad, calibración declarada, versionado y disclaimers; 3D/CAD como integración/backlog posterior; no usar DSD con pacientes reales hasta cerrar P0.

### 21.2 Informe cobro MercadoPago por admin

`analysis/research-mercadopago-cxc.md` (17 fuentes oficiales consultadas el 19-12-2026). Arquitectura recomendada:

- Nueva Edge Function `create-cxc-payment` (Checkout Pro: link `init_point` + QR derivado del link) que crea una preferencia por pago parcial/cuota y usa el **token OAuth de la clínica dueña de la CxC** (`financials.admin_email`), nunca el email del body ni el del miembro del equipo.
- Extender `mercadopago-webhook` con la rama `external_reference = "cxc:<financial_id>"`, reutilizando la firma HMAC ya corregida. Solo `approved` acredita; monto neto (`transaction_amount − transaction_amount_refunded`); dedupe por `mp_payment_id`; guardar `metadata.cxc_link_id` para link/cuota; no confiar en `payment.preference_id` (no está en la referencia de Obtener pago).
- **Riesgo crítico detectado:** `AbonoModal` y `BoletaAssistantModal` hacen upsert del JSONB completo y la boleta marca por índice; un webhook que escriba el JSONB completo puede pisar un abono manual y viceversa. Antes del cobro MP hay que migrar a **RPC atómica con lock** y ledger `cxc_mp_payments`/`cxc_payment_links`; idempotencia propia porque Preferences no documenta `X-Idempotency-Key`.
- OAuth actual no envía `state` ni `scope=offline_access`; access token dura 180 días y el webhook no refresca. Hay que agregar state/PKCE y refresh con rotación segura antes de depender de pagos automáticos.
- QR: el producto “Código QR” de MercadoPago es presencial (Orders API), no Checkout Pro; para el MVP el QR es la imagen del link `init_point`. Reembolsos/cancelaciones se sincronizan desde el panel MP; SII sigue fuera del MVP.
- El informe incluye contrato de la función, rama del webhook, DDL propuesto, forma del abono en `financials.payments[]` con `quote_id`, tabla de idempotencia/reintentos y matriz de 19 pruebas sandbox.

### 21.3 Orden recomendado (a validar)

1. **Cobro MP** con la base atómica/ledger y OAuth robusto; es el mayor punto débil y el que habilita venta en enero.
2. **DSD P0** (consentimiento, privacidad, calibración, matemática, versionado, claims) antes de usar DSD con pacientes reales.
3. Bot/confirmaciones con presupuesto y tope por clínica; SII/e-receta como fase posterior.

No se implementó ninguna de estas dos features complejas: primero queda la revisión del usuario y el diseño validado.

---

## 22. Cobro CxC MercadoPago — fase 1: base atómica (20-12-2026)

Se siguió el informe de investigación (`analysis/research-mercadopago-cxc.md`). Antes de crear el link/QR se cerró el riesgo de concurrencia detectado:

- Migración `20261220003000_cxc_atomic_ledger.sql` (aplicada): tablas `cxc_payment_links` y `cxc_mp_payments` (ledger con PK `mp_payment_id`), RLS de solo lectura para el equipo de la clínica (`admin_email = my_clinic_admin()`), grants mínimos y tres RPC `SECURITY DEFINER` con `FOR UPDATE`:
  - `cxc_append_manual_abono(text, jsonb)`: agrega un abono manual con id estable, migra el `paid` legacy a pago “Histórico”, recalcula `paid`, marca boleta pendiente. Sin upsert del JSONB desde el cliente.
  - `cxc_mark_abonos_boleta(text, text[], integer[], timestamptz)`: marca por id de abono (índice solo como fallback legacy) y actualiza `boleta_emitida`/`boleta_fecha` del registro.
  - `cxc_register_mp_payment(...)`: solo `service_role`; registra/actualiza el ledger por `mp_payment_id`, crea o ajusta el abono `mp_<payment_id>` con `quote_id` heredado, `method: 'Mercado Pago'`, neto = monto − reembolsado, deduplica reintentos y actualiza el link.
- Migración `20261220004500_cxc_boleta_legacy_fix.sql` (aplicada): corrige el caso de un registro sin abonos en `payments[]` (pago legacy o boleta a nivel de registro), que debe poder quedar como boleta emitida.
- `AbonoModal` ahora llama a `cxc_append_manual_abono`, bloquea doble clic mientras registra y actualiza el estado solo con el resultado de la RPC. `BoletaAssistantModal` llama a `cxc_mark_abonos_boleta` y muestra error si falla; `FinanceCenter` envía los `abonoIds` (con fallback de índice para abonos antiguos).
- **Pruebas SQL contra la base real, con ROLLBACK** (`analysis/sql-cxc-*.sql`):
  - Abono manual + boleta sobre un ingreso sin pagos: `paid=50000`, abono con id, `boleta_emitida=true`, `boleta_fecha` persistida.
  - Pago MP aprobado 100.000: `paid=100000`, un solo abono `mp_<id>`; reintento del mismo `payment_id`: `duplicate=true` sin duplicar; reembolso total: `applied=0`, `paid=0`, ledger `refunded` y abono en 0.
  - `analysis/sql-cxc-mp-test2.sql` confirma el estado final dentro de la transacción.
- Pruebas nuevas `tests/cxc-rpc-static.test.mjs` (3): tablas/grants/locks y ausencia de upsert JSONB en abonos/boletas. `npm test` = **87 pruebas**.

**Aún no implementado (siguiente fase):** Edge Function `create-cxc-payment`, rama `cxc:` en `mercadopago-webhook`, UI de “Cobrar con MercadoPago” (link/QR), OAuth `offline_access`/`state` y refresh de token, job de reconciliación y pruebas sandbox reales. El estado del link tras un reembolso total queda `partial` en vez de `refunded`/`pending` (corregir en la migración de links/UI). No se ha probado el flujo con MercadoPago sandbox todavía.

**Verificación:** ESLint de archivos tocados → exit 0; `npm test` → 87/87; `npm run build` → exit 0 (`✓ built in 37.53s`; PWA 122 entries / 7873.04 KiB); `git diff --check` limpio. Migraciones aplicadas y RPCs probadas con ROLLBACK contra la base real (no quedaron datos de prueba). Logs en `analysis/test-cxc-atomico.txt`, `analysis/sql-cxc-*.sql` y `analysis/turn22-build.txt`.

---

## 23. Cobro CxC MercadoPago — fase 2: link/QR backend y UI (20-12-2026)

### 23.1 Backend desplegado

- Nueva Edge Function **`create-cxc-payment`** (JWT obligatorio; desplegada v1, `verify_jwt=true`):
  - Autoriza solo al dueño o a miembros `admin`/`assistant` de la clínica de la cuenta; nunca confía en `admin_email` del body.
  - Recalcula el saldo server-side (total − abonos − `paid` legacy); acepta monto total o parcial entero CLP; rechaza monto inválido/excedido; soporta cuota `{n,total}`.
  - Lee el token OAuth del **admin dueño** en `secure_settings`; crea una preferencia Checkout Pro por cada cobro, con `external_reference = "cxc:<financial_id>"`, `metadata.cxc_link_id`, `notification_url` a `mercadopago-webhook?clinic=<admin>`, `back_urls` a `/?cxc=<link_token>&result=…`, `auto_return` y vencimiento a 7 días.
  - Idempotencia propia en `cxc_payment_links (admin_email, idempotency_key)`; devuelve `init_point`, `link_id`, monto, vencimiento y `link_token`; nunca devuelve tokens MP.
  - Si MP falla, borra el link fallido y devuelve error genérico; no expone el detalle.
- **`mercadopago-webhook`** actualizado (v28, público con firma): rama nueva cuando `external_reference` empieza con `cxc:`; valida que la cuenta pertenezca a la clínica del token; llama a `cxc_register_mp_payment` y responde 200 idempotente; el flujo de citas/preapproval queda antes/después sin cambios.
- **`_shared/mp-token.ts`**: lectura del token OAuth por admin, refresh con rotación y CAS (`data->>mp_refresh_token`) y reintento único ante 401, usado por `create-cxc-payment` y por la rama de pago del webhook.
- **OAuth:** `SettingsView` agrega `state` aleatorio (guardado en `sessionStorage`) y `scope=offline_access`; `MPOAuthCallback` rechaza un callback cuyo `state` no coincida. Las conexiones ya existentes pueden requerir reconectar para obtener refresh_token.

### 23.2 UI

- Nuevo `CxcPaymentModal`: desde **Deudores → “Cobrar MP”** permite elegir monto (saldo total o parcial/cuota propia), genera link Checkout Pro y muestra **QR local** (`qrcode`), monto, vencimiento, copiar link, abrir link y enviar por WhatsApp con el texto actual.
- Estados de carga/error y mensajes para `mp_not_connected`, `sin_saldo`, monto inválido y error MP. El abono se refleja tras la aprobación del webhook; la UI no hace polling todavía.
- `qrcode@1.5.4` añadido a dependencias (genera el QR localmente; no se envía el link a un servicio de QR).

### 23.3 Verificación y límites

- `npm test` = **91 pruebas** (nuevas estáticas para función, webhook, helper OAuth y UI); lint de archivos tocados 0E/0W; build en `analysis/turn23-build.txt`.
- Verificado en remoto: `create-cxc-payment` v1 activa y sin Authorization responde **401** (`UNAUTHORIZED_NO_AUTH_HEADER`); `mercadopago-webhook` v28 pública llega a la función y sin firma responde **401 Firma inválida** (no bloqueada por JWT).
- **No se hizo todavía una prueba real/sandbox de punta a punta** (crear preferencia con un JWT real, pagar con tarjeta de prueba, recibir webhook). No hay pagos reales activos hasta validar eso. La rama CxC del webhook, el refresh OAuth y `create-cxc-payment` no tienen prueba de integración ejecutada; solo la RPC SQL fue probada con rollback.
- Pendiente: suscribir/registrar webhook en el panel MP si corresponde, probar sandbox con link/QR, polling/actualización de Deudores, estado de link `refunded`, job de reconciliación y prueba de concurrencia webhook+abono manual en vivo.

**Verificación de cierre:** `npm test` → 91/91; ESLint de archivos tocados → 0E/0W; `npm run build` → exit 0 (`✓ built in 39.48s`; PWA 122 entries / 7905.68 KiB); `git diff --check` limpio. `create-cxc-payment` desplegada (v1) y `mercadopago-webhook` v28; smoke remoto: 401 sin JWT en create-cxc-payment, 401 “Firma inválida” sin firma en webhook (público). Logs: `analysis/test-cxc-mp-ui.txt`, `analysis/turn23-build.txt`.

---

## 24. Validación viva de create-cxc-payment (20-12-2026)

Se validó la función desplegada contra el proyecto real usando una sesión temporal de admin generada server-side (sin enviar correo) y luego eliminada; no se compartió ningún link ni se hizo ningún cobro. Evidencia en `analysis/test-cxc-payment.mjs` (sin secretos; el `.env` temporal usado se eliminó):

- Sin Authorization → **401** (`Missing authorization header`).
- `financial_id` inexistente → **404** `cuenta_no_encontrada`.
- Monto mayor al saldo (999.999.999 sobre saldo 350.000) → **422** `monto_invalido` con `balance: 350000`.
- Monto 0 → **422**; `idempotency_key` vacía → **400**.
- **Creación real de preferencia de prueba por $1 CLP → 200**, con `init_point` presente y `link_id`.
- Reintento con la misma `idempotency_key` → **200 `reused: true`**, mismo `link_id` e `init_point`.
- El registro de prueba en `cxc_payment_links` se eliminó al terminar (DELETE 204). La preferencia de $1 CLP no se compartió; queda sin pagar y expira según MercadoPago.

**Validado:** autenticación/roles básicos, validación de monto, token OAuth de la clínica, creación de preferencia Checkout Pro e idempotencia de creación. **No validado aún:** pago aprobado real, entrega/firma del webhook, refresh OAuth en vivo y acreditación del abono tras pago; requiere que el usuario pague un link de prueba (idealmente monto bajo) o credenciales sandbox. `cxc_register_mp_payment` ya se validó por SQL con rollback en la fase 1.

---

## 25. Actualización de estado del pago en Deudores (20-12-2026)

- `CxcPaymentModal` agrega **“Actualizar estado del pago”** cuando ya hay link generado: relee la cuenta en `financials`, recalcula el saldo y, si bajó, muestra “Pago acreditado · saldo $X” y llama a `onRefresh`.
- `FinanceCenter` expone `refrescarHistorico`: limpia el histórico y fuerza una nueva lectura completa de Deudores/Honorarios sin recargar la app. El botón del modal sirve para comprobar el resultado justo después de que el paciente pague; no es polling automático.
- Pruebas estáticas ampliadas (`tests/cxc-mp-static.test.mjs`); `npm test` = **91/91**; lint de archivos tocados 0E/0W; build exit 0 (`✓ built in 35.12s`; PWA 122 entries / 7907.21 KiB). Log en `analysis/turn24-build.txt`.
- Al 23:08 del 20-12-2026 el ledger `cxc_mp_payments` sigue vacío: **no llegó ningún pago aprobado** desde la validación de creación. El botón de actualización aún no pudo comprobar un abono MP real; queda pendiente la prueba de pago aprobado + webhook.

---

## 26. DSD P0 (parcial): matemática de proporciones y mapeo FDI (20-12-2026)

Primera tanda de los P0 que levantó la investigación DSD, sin tocar aún calibración, privacidad ni presentación:

- **Eliminado el factor 6 de RED/PDI:** `referenceWidth` ahora significa siempre **ancho del incisivo central (mm)**. RED usa una razón recurrente (guía 0,72) desde la línea media; con 8 mm el central mide 8 mm (antes 18,24 mm) y el lateral 5,76 mm. PDI usa esos anchos y deriva el alto de cada diente con `pdiRatio`.
- **Golden corregido:** central:lateral y lateral:canino ≈ 1,618 (canino = lateral/1,618; antes 0,95×lateral). Molares/premolares se derivan como guía decreciente. Sigue siendo una guía opcional, no una regla universal.
- **FDI explícito:** nuevo `src/utils/dsdFdi.js`; 11/21 central, 12/22 lateral, 13/23 canino, 14/24 y 15/25 premolares, 16/26–18/28 molares. `DSDStudio.drawToothShapes` usa `getToothShapeType(box.id)` en vez de rangos numéricos.
- **Curva de sonrisa:** se corrigió el signo (en canvas Y crece hacia abajo); el centro queda más abajo que las comisuras. Sigue siendo una sinusoide guía no anclada a bordes incisales/labio inferior.
- **Lenguaje:** la UI habla de “Guía de proporciones (referencia editable)” y “Ancho del incisivo central”; se agregó nota de que son guías no universales y que la calibración actual es estimada (10,4 mm). `generateProportionReport` y las descripciones PDI dejaron de afirmar “universalmente bella”, “ideal”, “femenino/juvenil”, “datos clínicos reales” o “recomendada para la mayoría”.
- **Pruebas:** `tests/dsd-proportions.test.mjs` (7) cubren RED/Golden/PDI, cajas a 80 px (no 182,4), curva, FDI y lenguaje. `npm test` = **98 pruebas**.

**P0 DSD aún pendientes:** calibración real con medida conocida y persistencia de incertidumbre; consentimiento específico de imágenes faciales + bucket privado/borrado real; versionado JSON/landmarks; retirar visagismo/personalidad/beneficios de presentación y estilos; export honesto con disclaimer; E2E del lienzo. La matemática ya no produce el central de 18,24 mm, pero el DSD sigue siendo un simulador 2D de comunicación, no una predicción clínica.

**Verificación:** ESLint de archivos DSD → 0E/0W; `npm test` → 98/98; `npm run build` → exit 0 (`✓ built in 46.34s`; PWA 122 entries / 7907.90 KiB); `git diff --check` limpio. Logs: `analysis/test-dsd-math.txt`, `analysis/turn25-build.txt`. Sin prueba visual/E2E del lienzo: los cambios matemáticos están cubiertos por unitarios; falta validar en el preview que las cajas se vean razonables.

---

## 27. DSD P0 (parcial): presentación sin visagismo y con disclaimer (20-12-2026)

- `generateStylePresentation` ya no expone personalidad, beneficios ni “ideal para”: devuelve `personality: null`, `benefits: []`, `idealFor: ''` y una descripción neutral. Los textos de marketing antiguos siguen en las definiciones de estilos, pero **no se muestran** en la presentación.
- `DSDPresentationMode` elimina las secciones “Personalidad Asociada”, “Beneficios de Este Diseño” e “Ideal Para”; agrega un **aviso ámbar obligatorio** de simulación 2D (no es predicción del resultado; la forma final depende de evaluación, laboratorio y pruebas clínicas; proporciones guía no universales). El encabezado muestra “Simulación 2D (guía editable)” en vez de la descripción de marketing.
- Prueba nueva en `tests/dsd-proportions.test.mjs`: recorre todos los estilos y verifica presentación neutral + disclaimer + ausencia de secciones retiradas. `npm test` = **99 pruebas**.

**Sigue pendiente P0:** calibración real, consentimiento/privacidad de imágenes, versionado JSON/landmarks, export con marca de agua/disclaimer, y terminar de limpiar los textos de marketing de `smileStyles` (aunque ya no se muestran en la propuesta).

**Verificación:** lint de archivos DSD → 0E/0W; `npm test` → 99/99; `npm run build` → exit 0 (`✓ built in 1m 4s`; PWA 122 entries / 7907.21 KiB); `git diff --check` limpio. Logs: `analysis/test-dsd-presentation.txt`, `analysis/turn26-build.txt`. Sin E2E visual de la presentación.

**Export con marca de simulación:** `getExportDataUrl` en `DSDStudio` dibuja una banda inferior “SIMULACIÓN 2D · Guía editable · No predice el resultado clínico” al descargar, al guardar el diseño y al descargar desde la presentación. La vista previa/presentación muestra el disclaimer visible. Verificación: lint 0E/0W; `node tests/dsd-proportions.test.mjs` → 8/8; build exit 0 (`✓ built in 42.82s`; PWA 122 entries / 7907.59 KiB); log `analysis/turn27-build.txt`. Sin E2E visual del PNG exportado.

---

## 28. P0 de datos clínicos: perio, dentición por paciente y voz (20-12-2026)

Primera tanda de los P0 del plan de experiencia:

- **Guardar una pieza desde odontograma ya no borra su periodontograma:** `ToothModal` solo reemplaza `clinical.perio[id]` cuando `mode === 'perio'`; en modo hallazgos/brush conserva el perio existente. Antes guardaba `toothModalData.perio || {}` y lo dejaba vacío.
- **Dentición única por paciente:** `App` deriva `odontogramType` de `patient.clinical.dentition` (fallback `adulto` para fichas antiguas) y `setOdontogramType` persiste el cambio en la ficha. `PerioTab` ya no tiene estado local: recibe `odontogramType`/`setOdontogramType`; el selector de perio, `getPerioStats`, snapshots y voz usan la misma dentición. Restaurar un snapshot de perio aplica también su dentición.
- **Voz aislada por paciente:** `useVoiceAssistant` limpia `activeToothRef`, `activeFaceRef`, confirmación pendiente, undo y buffer al cambiar `selectedPatientId`, y detiene la escucha; `App` limpia `toothModalData`/`perioData` al cambiar de paciente. Antes la voz podía escribir un hallazgo en la última pieza del paciente anterior.
- **FDI real:** nuevo `src/utils/dentalFdi.js` con 32 piezas adultas y 20 temporales; la voz ya no acepta 19, 20, 29, 30, 39, 40, etc. (antes usaba rango 11–48).
- **Pruebas:** `tests/clinical-data-safety.test.mjs` (4) cubren FDI, preservación de perio, dentición única y reset de voz. `npm test` = **103 pruebas**.

**Pendiente de esta área:** undo de voz aún restaura una copia completa de la ficha (puede pisar cambios concurrentes); el buffer podría incluir palabras de comando en frases mixtas; borradores de evolución/presupuesto aún no son por paciente; falta prueba E2E manual de los flujos (cambiar paciente a mitad de dictado, guardar pieza con perio, snapshot pediátrico).

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **103/103**; `npm run build` → exit 0 (`✓ built in 38.16s`; PWA 122 entries / 7908.53 KiB); `git diff --check` limpio. Logs: `analysis/test-clinical-safety.txt`, `analysis/turn28-build.txt`. Sin E2E manual todavía: los fixes están cubiertos por estáticas y unitarios FDI; conviene probar en el preview los tres flujos críticos.

---

## 29. P0 de Agenda e Inicio (20-12-2026)

- **Atendida:** `ApptModal` agrega la opción `atendida`; antes no se podía cerrar una cita como atendida desde el selector.
- **Canceladas fuera de “Hoy”:** `App.todaysAppointments` excluye estados `cancelled/cancelado/cancelada`; **Próxima cita** en `PatientSummaryTab` excluye canceladas y `no_asistio`.
- **Fecha local:** nuevo `src/utils/dates.js` (`parseLocalDate`, `toLocalDateKey`, `formatDateCL`). `PatientSummaryTab` usa `getLocalDate()` para el corte de hoy y `formatDateCL` para mostrar; una cita `2026-12-20` ya no se muestra como `19`.
- **Vista Día sin citas huérfanas:** si hay citas sin `dentist_email` o con un email que ya no está en el equipo, se agrega la columna **“Sin profesional”** y se muestran ahí (antes desaparecían).
- **Inicio:** las filas de Agenda de Hoy ahora navegan al paciente (`patient_id` → ficha) o abren la cita; se pasa `isLoading` al dashboard; “Utilidad Neta del Mes” pasa a **“Utilidad Neta del Período”** y el gráfico dice **“Según rango activo”** (los datos son del rango seleccionado, no de 6 meses).
- **Pruebas:** `tests/agenda-data-safety.test.mjs` (5) cubren fechas, estados, opción Atendida, próxima cita, columna sin profesional y navegación/carga del Inicio. `npm test` = **108 pruebas**.

**Pendiente de Agenda/Inicio:** mover la Agenda de Hoy arriba de las tarjetas de dinero (solo se mejoró la navegación); agregar cierre rápido Atendida/No asistió en la tarjeta; alergias también en vista Día; validación inline de cita sin profesional al crear; “Nuevo Paciente” del Inicio aún no abre un modal propio; `chartData` sigue siendo de 90 días aunque la etiqueta ahora es honesta. Sin E2E manual.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **108/108**; `npm run build` → exit 0 (`✓ built in 35.73s`; PWA 122 entries / 7909.53 KiB); `git diff --check` limpio. Logs: `analysis/test-agenda-safety.txt`, `analysis/turn29-build.txt`. Sin E2E manual de Agenda/Inicio; las pruebas son unitarias de fechas/estados y estáticas de UI.

---

## 30. Privacidad de imágenes clínicas (P0 parcial) (20-12-2026)

- **Bucket verificado:** consulta remota a `storage.buckets`: `patient-images` y los buckets de laboratorio ya son **privados** (`public=false`); solo `clinic-logos` es público (esperado). La app ya usaba `PrivateImage` con `createSignedUrl`; se documenta que la afirmación de la investigación sobre un bucket público no aplica al estado actual.
- **Consentimiento específico:** nueva plantilla **“Consentimiento para Imágenes Clínicas y Faciales”** en `CONSENT_TEMPLATES` (finalidades asistenciales; no autoriza redes/publicidad/docencia/investigación sin autorización aparte; revocación). Es un **borrador sujeto a revisión legal/DPO**.
- **Compuerta de subida:** `hasImageConsent(patient)` exige un consentimiento firmado/registrado cuyo tipo sea de imágenes (los consentimientos generales antiguos no habilitan). `uploadPatientImage` bloquea la subida con aviso si falta. La plantilla se firma desde la pestaña Consentimientos existente.
- **Borrado real:** `PatientImagesTab.handleDeleteImage` ahora elimina el objeto de Storage (`patient-images`; `lab_works` si es archivo de lab), quita la copia duplicada en `patient.files` y solo entonces actualiza la ficha. Si Storage falla, no borra el registro y pide reintentar. Antes el archivo quedaba en Storage.
- **DSD con URL firmada:** `DSDStudio` recibe `imagePath` y firma con `createSignedUrl(storagePath, 300)` en vez de `download(imageUrl.split('/').pop())`, que perdía el prefijo `patientId/` y fallaba en DSD. `DSDTab` pasa el path de la imagen actual; también puede derivar el path desde una URL legacy.
- **Pruebas:** `tests/privacy-images.test.mjs` (4): consentimiento firmado/específico, plantilla + compuerta, borrado real, DSD firmado. `npm test` = **112 pruebas**.

**Pendiente de privacidad:** revisión legal del texto y política de retención/eliminación; las imágenes antiguas sin consentimiento siguen visibles (no se puede asumir consentimiento retroactivo); no se elimina EXIF; los archivos nuevos aún guardan un `url` de tipo público (no funcional en bucket privado) aunque la visualización use path firmado; no hay auditoría de accesos/exportaciones ni backup/PITR probado; DSD no tiene versionado JSON; sin E2E con bucket privado real. No lanzar con pacientes reales hasta validar estos puntos.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **112/112**; `npm run build` → exit 0 (`✓ built in 41.77s`; PWA 122 entries / 7911.51 KiB); `git diff --check` limpio. Logs: `analysis/test-privacy-images.txt`, `analysis/turn30-build.txt`, consulta `analysis/sql-buckets-public.sql` (bucket privado). Sin E2E del flujo de consentimiento/subida/borrado ni prueba visual del DSD con URL firmada.

---

## 31. Cierre rápido de cita y Agenda de Hoy primero (20-12-2026)

- **Acciones rápidas en la tarjeta de Agenda:** `Atendida` y `No asistió` se pueden marcar desde la barra de acciones (hover en escritorio, primer tap en táctil), sin abrir el modal. `App.updateAppointmentStatus` actualiza el estado optimista, persiste con `saveToSupabase('appointments', id, …)` y revierte si falla; `MainViewManager` pasa el handler a `AgendaView`.
- **Inicio con “Hoy” primero:** el dashboard pasó a layout flex con `order`: cabecera (1), Agenda de Hoy + Accesos (2), tarjetas de dinero (3), alertas/laboratorio (4), gráficos (5). Para el dentista la agenda queda arriba; el dinero del dueño sigue disponible debajo.
- **Pruebas:** se amplió `tests/agenda-data-safety.test.mjs` (6 en total) con acciones rápidas, persistencia y orden del dashboard. `npm test` = **113 pruebas**.

**Pendiente de Agenda/Inicio:** alergias en la vista Día; validación inline al crear cita sin profesional; “Nuevo Paciente” del Inicio con modal propio; el cierre rápido no pide confirmación ni ofrece deshacer (se puede corregir reabriendo la cita); `chartData` sigue siendo de 90 días; sin E2E manual de los botones nuevos.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **113/113**; `npm run build` → exit 0 (`✓ built in 40.60s`; PWA 122 entries / 7912.81 KiB); `git diff --check` limpio. Logs: `analysis/test-agenda-close.txt`, `analysis/turn31-build.txt`. Sin E2E manual del cierre rápido ni del nuevo orden visual.

---

## 32. Inventario: edición funcional y retiro del falso reabastecimiento (20-12-2026)

- **Editar insumo ahora funciona:** `App` renderiza `AddItemModal` para `modal === 'editItem'` (antes solo `addItem`); el lápiz de `InventoryView` ya abría `editItem`, pero no había modal. El componente ya soportaba actualizar por `newItem.id` (`inventory.map(...)`) y mostraba “Editar Insumo”.
- **Retirado “Reabastecer con Supply”:** el botón creaba una fila en `supply_orders` sin proveedor/flujo real y con un formato cuestionado por el plan de experiencia. Se eliminó el botón y `handleQuickOrder` (y el prompt de teléfono); quedan edición, lotes, descuento de stock y filtros de inventario.
- **Pruebas:** `tests/inventory-safety.test.mjs` (2): modal de edición + actualización por id; ausencia del botón/insert de Supply. `npm test` = **115 pruebas**.

**Pendiente de inventario:** SupplyView y el estado `supplyOrders`/`handleOrderCreate` siguen como código legado no alcanzable (conviene retirarlos en una limpieza); no hay proveedor real ni historial de movimientos; los ids de lote usan `Date.now()`; falta E2E manual de editar un insumo y recargar para confirmar persistencia.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **115/115**; `npm run build` → exit 0 (`✓ built in 38.17s`; PWA 121 entries / 7911.23 KiB); `git diff --check` limpio. Logs: `analysis/test-inventory.txt`, `analysis/turn32-build.txt`. Sin E2E manual de editar/guardar/recargar inventario.

---

## 33. Odontograma más legible (20-12-2026)

- **Dientes más grandes:** `ToothSVG` en odontograma pasa de 42 a **52 px** (`flex-shrink-0` para que no se compriman en pantallas angostas; el lienzo ya tenía scroll horizontal). Las etiquetas V/L/P suben de opacidad 40% a 70%.
- **Caras visibles:** el borde de las 5 zonas clínicas pasa de `#D9D2C7` / 1,2 a **`#8A7F74` / 2**, y la cara activa usa un rosa más notorio (`#D3A9A066`). Antes los bordes se veían casi invisibles al tamaño real.
- **Leyenda:** sobre el lienzo se muestran los colores (Caries, Restauración, Sellante, Carilla) y la orientación de caras (Superior V/P; Inferior L/V). Colores centralizados en `src/utils/toothLegend.js`.
- **Pruebas:** `tests/odontogram-legibility.test.mjs` (2) validan tamaño, bordes, leyenda y orientación. `npm test` = **117 pruebas**.

**Pendiente de odontograma/perio:** la anatomía sigue siendo vectorial esquemática (no fotorrealista); no se tocaron todavía hallazgos/edición, la duplicación BOP/O'Leary, la fila Nota ni las notas de snapshot del perio; sin revisión visual/E2E. El usuario pidió además una estética más realista: eso requiere una tanda de diseño específica, no solo tamaño/contraste.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **117/117**; `npm run build` → exit 0 (`✓ built in 42.77s`; PWA 121 entries / 7912.12 KiB); `git diff --check` limpio. Logs: `analysis/test-odontogram.txt`, `analysis/turn33-build.txt`. Sin revisión visual en navegador; conviene mirar el odontograma en desktop y móvil para confirmar tamaño/scroll y que la leyenda no desplace demasiado el lienzo.

---

## 34. Gate de privacidad: EXIF, auditoría de borrado y política de imágenes (20-12-2026)

- **EXIF/GPS fuera de las fotos:** nuevo `src/utils/imagePrivacy.js` (`stripImageMetadata`). Antes de subir una foto JPG/PNG/WebP se decodifica con `createImageBitmap` y se re-codifica en canvas; se sube el archivo procesado (sin metadatos), con su nuevo tamaño/mime. GIF, DICOM, PDF y STL no se re-codifican. Si el navegador no puede decodificar, se conserva el original y siguen aplicando validación de magic bytes, consentimiento y bucket privado.
- **Auditoría de borrado:** `PatientImagesTab` registra `DELETE_PATIENT_IMAGE` con imageId, nombre y paths mediante `logAction` (ahora pasado desde `PatientWorkspace`). El borrado de Storage ya era real desde la tanda anterior.
- **Política de privacidad:** nueva sección 8 “Imágenes clínicas, consentimiento y eliminación”: bucket privado/URLs firmadas, consentimiento específico, EXIF, borrado real, responsable clínica vs Chronoa, retención 15 años, imágenes antiguas y límites del texto (borrador sujeto a abogado/DPO; firma en pantalla no es firma electrónica avanzada).
- **Pruebas:** `tests/privacy-images.test.mjs` ampliado (6); `npm test` = **120 pruebas**.

**Aún pendiente para cerrar el gate:** revisión legal formal del consentimiento/política; probar restore de backup/PITR; imágenes antiguas sin consentimiento específico; auditoría de accesos/exportaciones/descargas (hoy solo hay log de subida y borrado); DSD sin versionado JSON; E2E del stripping EXIF en navegador real y del borrado con Storage. **No dar por cerrado el gate hasta validar esto.**

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **120/120**; `npm run build` → exit 0 (`✓ built in 35.74s`; PWA 117 entries / 7886.79 KiB); `git diff --check` limpio. Logs: `analysis/test-privacy-gate.txt`, `analysis/turn37-build.txt`. Sin prueba en navegador real del re-codificado EXIF ni del flujo completo de consentimiento/borrado.

---

## 35. Voz: correcciones críticas del parser antes de ampliar el dictado (20-12-2026)

Basado en `analysis/research-ai-voice-dictation.md`:

- **Negación en “sano/limpiar”:** “no está sano” ya no borra hallazgos. La rama de saneamiento revisa `negated`; si la frase está negada no aplica nada y pide indicar el hallazgo concreto.
- **FDI inválida:** cualquier mención explícita “diente N” / “pieza N” se valida contra `isValidFdiTooth`; “diente 19”, “diente 30”, “diente 40”, etc. se rechazan con aviso y **no caen en la pieza activa**. Antes solo se validaba si la regex de dos dígitos 1–8 encontraba match.
- **Buffer de notas:** antes de agregar una frase al buffer se retiran comandos (`avanza`, `siguiente`, `listo`, `guardar`, `cerrar`, `deshacer`, `insertar/guardar/descartar notas`); si no queda texto útil no se agrega.
- **Undo acotado:** `pushUndo` guarda solo la pieza afectada (teeth + perio, con indicador de existencia) en vez de la ficha completa; `undoLastVoice` relee la ficha actual y restaura solo esa pieza. Antes “deshacer” podía pisar cambios manuales de otras piezas del paciente.
- **Pruebas:** se amplió `tests/clinical-data-safety.test.mjs` (6 en total) con negación, FDI inválida, limpieza de buffer y undo parcial. `npm test` = **122 pruebas**.

**Pendiente de voz:** aún no se agregó dictado a Evolución, Anamnesis, Recetas ni notas de pieza como borrador editable (es el siguiente bloque); falta decisión de proveedor/presupuesto y consentimiento; el parser no tiene tests unitarios puros del comportamiento (solo estáticas); sin E2E con micrófono real. El “diente 9” aislado o frases sin “diente/pieza” siguen dependiendo de la pieza activa por diseño.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **122/122**; `npm run build` → exit 0 (`✓ built in 41.84s`; PWA 117 entries / 7888.03 KiB); `git diff --check` limpio. Logs: `analysis/test-voice-fixes.txt`, `analysis/turn38-build.txt`. Sin prueba con micrófono real; los cambios del parser están cubiertos por aserciones estáticas, no por una suite unitaria de frases.

---

## 36. Dictado como borrador editable en Evolución y notas de pieza (20-12-2026)

- Nuevo componente `DraftDictationButton`: usa Web Speech API del navegador (`es-CL`, continuo, solo resultados finales), agrega el texto al campo correspondiente y **nunca guarda solo**. Muestra estado “Detener dictado”, errores de permiso y aviso “no se guarda solo”.
- **Evolución clínica:** botón “Dictar borrador” debajo del textarea; el texto se concatena a `newEvolution` para revisión/edición y luego se guarda con el botón existente “Guardar Evolución”.
- **Observaciones de pieza (ToothModal):** botón “Dictar observaciones” que concatena a `toothModalData.notes`; se persiste solo al pulsar “Guardar Clínica”.
- Aviso visible: “Borrador por voz (experimental). Revisa y edita antes de guardar”. Es el carril de piloto sin backend; **no reemplaza** al proveedor con acuerdo de datos que se recomienda para datos identificables.
- **Pruebas:** `tests/voice-draft.test.mjs` (2) validan Web Speech es-CL, ausencia de guardado en el componente y wiring en ambas superficies. `npm test` = **124 pruebas**.

**Pendiente:** Anamnesis, Recetas, Agenda/Finanzas y dictado ambiental siguen sin botón; no hay proveedor Edge Function ni limpieza/estructuración IA de notas; Web Speech puede enviar audio a servidores del navegador (revisar privacidad antes de pacientes reales); sin prueba con micrófono real; no se tocó el parser de comandos de odontograma/perio (sigue siendo el flujo aparte).

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **124/124**; `npm run build` → exit 0 (`✓ built in 38.28s`; PWA 117 entries / 7890.06 KiB); `git diff --check` limpio. Logs: `analysis/test-voice-draft.txt`, `analysis/turn39-build.txt`. Sin prueba con micrófono real ni E2E del borrador.

---

## 37. Informes legales, activos anatómicos y bot estándar; gate de voz (20-12-2026)

### 37.1 Revisión legal chilena (`analysis/legal-review-chile-2027.md`)

- **Ley 21.719 rige desde el 15-10-2027** (postergada por Ley 21.855); en enero rigen 19.628, 20.584, Decretos 31/38/41, 19.799 y 19.496. No afirmar “cumplimos 21.719”.
- La política actual es **borrador no defendible**: no identifica responsable legal, encargados/subencargados, transferencias ni procedimiento de derechos; afirma AES-256 local y “no se ceden” de forma exagerada; falta DPA por clínica (art. 8 Ley 19.628).
- **Riesgo inmediato voz:** Web Speech puede enviar audio a servidores del navegador (Google/Microsoft) sin DPA ni consentimiento. Se implementó **gate por `VITE_ENABLE_BROWSER_VOICE === 'true'`**: botones de borrador se ocultan y el asistente de voz avisa que está deshabilitado hasta conectar el proveedor con acuerdo de datos. **Por defecto queda apagado.**
- **Consentimientos:** hash SHA-256 en cliente no es prueba de autenticidad; “Verificado” sobreafirma; falta tabla append-only, versión, profesional, representante de menores y sello de servidor.
- **Retención:** 15 años desde el último ingreso de información (Decreto 41 art. 11), no “última atención”; faltan control técnico, bloqueo de borrado y acta de eliminación (Dec. 41 art. 12).
- **Comunicaciones:** no hay opt-in operativo/marketing separado ni baja; los recordatorios por email salen sin verificar consentimiento. **Bot:** opt-in Meta ≠ base de licitud; RAG solo documentos aprobados; NNA; DPIA; art. 10 bis Ley 20.584 (acreditación MINSAL) es pregunta abierta para el abogado.
- Se preparó checklist de 10 acciones y textos sugeridos (no asesoría legal). **El gate de privacidad NO está cerrado**; falta abogado, DPA, consentimientos, opt-in, retención y proveedor de voz.

### 37.2 Activos anatómicos abiertos (`analysis/open-anatomy-assets.md`)

- **Fuente recomendada:** `React-Advanced-Odontogram` (ZoliQua), perfil `measured`, **MIT © 2026 Zoltán Dul**; 40 SVG (26 laterales + 14 oclusales), dentición permanente y temporal, raíces/CEJ/furca, espejo contralateral. Licencia cubre expresamente los dibujos; conservar LICENSE + avisos in-file + NOTICE/CRÉDITOS; fijar versión (npm 2.9.0 o commit `93b774b` 2.9.1) y hashes.
- **Ruta:** vendorizar solo el arte medido + adaptador/renderer Chronoa (`ToothAnatomy`, `FaceRosette`, `PerioTooth`); **no** reemplazar el motor completo en enero ni dibujar 40 plantillas desde cero. CEJ varía 49,6–63,0 % de altura: hay que re-anclar el overlay perio (hoy asume 50 %) y recalibrar regla/px-mm.
- Complementos: Servier Medical Art **CC BY 4.0** directo del sitio (solo modal educativo/arcadas); PD: `Tooth Section numbered.svg`, `Gray997.png`. **Descartados:** Open Dental y wpoch (GPL), repos sin licencia/procedencia, Tandil; **no copiar** SEPA ni Dododentist.
- Falta validación de abogado de PI, aprobación del dueño para vendorizar RAO y QA visual/clínico. La fila de placa no se agrega (decisión del dueño).

### 37.3 Arquitectura estándar del bot (`analysis/bot-standard-architecture.md`)

- Estándar adoptado: WhatsApp Cloud API con número propio de cada clínica (Tech Provider, Embedded Signup v4 + Coexistence), webhook HMAC con raw body, cola/outbox idempotente, sesión 24 h, IA con **tools** sobre agenda/arancel reales (nunca inventa disponibilidad/precios), RAG solo documentos aprobados, ejecución determinista en servidor, handoff, plantillas/opt-in/opt-out, auditoría y topes atómicos por clínica.
- **Bloqueantes del código:** `uq_appointments_slot_activo` es único por `(admin_email, date, time)` sin profesional (bloquearía a dos profesionales a la misma hora); `checkAppointmentConflict` es lógica de cliente sin RPC de disponibilidad; `team` sin especialidad/horario; `catalog` sin duración; `create-booking` anónimo; `send-reminders` en UTC y `clinicName` cae a admin_email. Resolver antes de que el bot reserve.
- **MVP enero:** recepcionista administrativo (horarios, dirección, profesionales, valores, disponibilidad real, agendar/confirmar/cancelar, derivar); **no** diagnóstico, triage, tratamiento ni recetas. 10 tenants, piloto API 1–3 clínicas, gate 15-ene. Topes: CLP 5.000 IA/mes, 100 conversaciones IA, 8 turnos, 600 mensajes servicio y 500 utility; Meta lo paga la clínica vía Tech Provider.
- **Decisiones abiertas:** D1 ¿10 dentistas = 10 clinicas/tenants? · D2 responsable Meta/App Review · D3 proveedor IA con no-training/transferencia o flujo determinista · D4 nuevo paciente = solicitud que recepción aprueba · D5 link de pago recién F3 (febrero) · D6 topes/add-on.

**Gate de voz:** lint 0E/0W; `tests/voice-draft.test.mjs` → 3 pruebas; `npm test` = **125 pruebas**; `npm run build` → exit 0 (`✓ built in 38.26s`; PWA 117 entries / 7871.53 KiB); logs `analysis/test-voice-gate.txt`, `analysis/turn40-build.txt`. Sin API key de proveedor todavía; sin Edge Function `voice-transcribe`; sin consentimiento/DPA/transferencia de voz. Con el flag apagado (default), los botones de dictado no se muestran y el asistente avisa que está deshabilitado.

---

## 38. Agenda: índice único por profesional y vista pública sin duplicados (20-12-2026)

**Problema (bloqueante del bot):** `uq_appointments_slot_activo` era único por `(admin_email, fecha, hora)` **sin profesional**. Dos dentistas de la misma clínica no podían atender a la misma hora.

**Migración aplicada:** `supabase/migrations/20261220120000_appointment_slot_by_dentist.sql`.

- Pre-chequeo de duplicados con la clave nueva (aborta sin cambios si existieran).
- Se elimina el índice anterior y se crea único por `(admin_email, data->>'date', data->>'time', COALESCE(dentist_email, dentist_name, ''))`, con el mismo predicado de citas activas (no soft-deleted, no cancelado/rechazado).
- Citas públicas sin profesional comparten `''` y siguen protegidas contra doble reserva; dos profesionales con distinto email pueden coexistir a la misma hora.
- `public_appointments_availability` pasó a `SELECT DISTINCT` para no devolver franjas repetidas cuando hay dos profesionales en paralelo; se conservan `security_barrier`, `security_invoker=false` y `GRANT SELECT TO anon`.

**Verificación real en Supabase:**
- `pg_indexes`: índice con la expresión `COALESCE(NULLIF(data->>'dentist_email',''), NULLIF(data->>'dentist_name',''), '')` verificado.
- `pg_get_viewdef`: vista con `SELECT DISTINCT` verificada.
- Prueba transaccional con rollback (`analysis/test-appt-index-func.sql`): insertar dentista A y dentista B a las 09:00 → permitido; insertar otro dentista A a las 09:00 → `unique_violation` bloqueado. Resultado: `ok: dos profesionales en paralelo permitidos; duplicado del mismo profesional bloqueado`.
- `tests/appointment-index.test.mjs` (2) + `npm test` = **127 pruebas**. Migración aplicada con `supabase db push` (`exit=0`).

**Pendiente relacionado:** sigue faltando una RPC de disponibilidad server-side (el chequeo de solapamientos parciales de 30 min sigue en cliente y `create-booking` mantiene su propio SELECT); el bot necesita ruta server-side de agendamiento. No se tocó la UI de agenda; validar en preview que el filtro por profesional y las citas sin profesional se comportan igual.

---

## 39. Transcripción con proveedor: Edge Function `voice-transcribe` + MediaRecorder (20-12-2026)

**Sin API key todavía:** la función desplegada responde `503 {"error":"voice_not_configured"}` (smoke real) y la UI no muestra el grabador hasta configurar `VITE_VOICE_PROVIDER=openai`.

- **Edge Function** `supabase/functions/voice-transcribe/index.ts` (desplegada): exige JWT (`auth.getUser()`), valida `Content-Length`, `audio` ≤ 6 MB, formatos webm/ogg/wav/mp4/mp3 por **firma real** (no solo MIME), `field` en allowlist (`evolution`, `anamnesis`, `tooth_note`, `rx_indications`), `mode=verbatim`, `request_id` UUID, `duration_ms` 0,5–90 s; `VOICE_KILL_SWITCH=1` apaga; sin key devuelve `voice_not_configured`.
- **OpenAI** `/v1/audio/transcriptions` con `gpt-transcribe` (configurable por `OPENAI_TRANSCRIBE_MODEL`), `language=es`, prompt dental fijo que pide literalidad/negaciones/FDI; timeout 25 s; nunca registra audio, texto, nombre ni RUT. Devuelve `{text, provider, model, usage, warnings}`.
- **Cuota MVP:** tabla `voice_usage` (migración `20261220130000_voice_usage.sql`, aplicada) solo guarda `user_id`, `request_id`, duración, proveedor/modelo, estado y costo estimado; RLS + `revoke` a anon/auth. Límite móvil de 30 días: **500 min/usuario** (`VOICE_MONTHLY_LIMIT_MIN`), idempotencia por `request_id`; **no** es aún cuota atómica por clínica ni resuelve rol/tenant (se hará con el bot/tenant).
- **UI:** `DraftDictationButton` con dos caminos: `VITE_VOICE_PROVIDER=openai` → `MediaRecorder` mono + `getUserMedia` + `supabase.functions.invoke('voice-transcribe')`, muestra “Detener grabación”/“Transcribiendo…”, máximo 90 s, agrega el texto al borrador y nunca guarda solo; `VITE_ENABLE_BROWSER_VOICE=true` mantiene Web Speech solo para piloto explícito. Si ninguno está activo, el botón no se muestra (default actual). Evolución y notas de pieza envían `field` correcto (`evolution` / `tooth_note`).
- **Pruebas:** `tests/voice-provider.test.mjs` (3) + `tests/voice-draft.test.mjs` actualizado; `npm test` = **130 pruebas**.

**Para activarlo:** cargar `OPENAI_API_KEY` como secreto de Supabase (idealmente proyecto con retención/ZDR y DPA revisado), luego definir `VITE_VOICE_PROVIDER=openai` en Vercel y redeploy del frontend. **Falta:** probar transcripción real con audio, consentimiento de voz + aviso, resolver rol/clínica, cuota atómica por clínica, `mode=clean` (limpieza IA), Anamnesis/Recetas y evaluar es-CL con corpus propio. El gate legal de voz sigue pendiente.

**Verificación:** `npm test` → **130/130**; `npm run build` → exit 0 (`✓ built in 39.81s`; PWA 117 entries / 7871.91 KiB); migración `voice_usage` aplicada (`supabase db push`, exit 0); Edge Function `voice-transcribe` desplegada; smoke real sin key → `503 {"error":"voice_not_configured"}`. No se probó transcripción real ni 401 con sesión (falta API key); no se activó `VITE_VOICE_PROVIDER` en Vercel.

---

## 40. Opt-in/opt-out de comunicaciones: CRM y recordatorios (20-12-2026)

- Nuevo `src/utils/communicationPrefs.js`: `emailReminders`, `marketingWhatsApp`, `marketingEmail`, todos **false por defecto**. `getCommunicationPrefs` mezcla defaults sin marcar nada.
- `PatientConsentTab` agrega “Autorizaciones de contacto” (3 toggles, no premarcados, texto de separación operativo/marketing y revocación); guarda `patient.communicationPrefs` con `updatedAt` y `source='patient_consent_tab'`.
- **CRM (recall WhatsApp):** el botón “Contactar por WhatsApp” ahora bloquea si `patientRecords[patientId].communicationPrefs.marketingWhatsApp !== true` y muestra aviso para registrar la autorización en la ficha.
- **Recordatorios email (`send-reminders`, redesplegada):** tras obtener citas consulta los pacientes vinculados (`data.patient_id` + `admin_email`) y solo envía si `communicationPrefs.emailReminders === true`. Sin paciente vinculado o sin autorización → `skipped` (fail-closed). Si falla la consulta de autorizaciones → 500 y no envía. Se añadió el gate antes del envío.
- **Pruebas:** `tests/voice-provider.test.mjs` incluye caso de opt-in (CRM, recordatorios, UI); `npm test` = **131 pruebas**.

**Pendiente:** no hay aún link de baja/unsubscribe ni endpoint de revocación; el marketing masivo por email no existe; el opt-in se registra manualmente en la ficha (sin sello de servidor ni evidencia independiente); `send-reminders` usa correo con remitente antiguo hasta verificar Resend; revisar UX de que nuevos pacientes no reciben recordatorios hasta marcar la casilla. No se tocó `ApptModal`/recordatorios manuales por WhatsApp (mensaje de confirmación de cita) — definir si requieren su propio aviso/opt-in.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **131/131**; `npm run build` → exit 0 (`✓ built in 50.51s`; PWA 117 entries / 7874.17 KiB); `send-reminders` redesplegada (`exit=0`); `tests/voice-provider.test.mjs` cubre opt-in (CRM, recordatorios, UI). Logs: `analysis/test-optin.txt`, `analysis/turn45-build.txt`. Sin E2E con pacientes reales de las casillas/bloqueo; sin link de baja.

---

## 41. Dictado de borrador extendido a Anamnesis e indicaciones de receta (20-12-2026)

- `UIComponents.InputField` acepta prop opcional `dictation`; renderiza `DraftDictationButton` debajo del campo solo si existe `dictation` y el campo no está `disabled` (modo lectura no muestra dictado). No cambia el guardado ni el `onChange`.
- **Anamnesis:** `dictationFor(field)` agrega texto al borrador general activo (`setDraft('general', field, ...)`) con `field='anamnesis'`; habilitado en Motivo, Historia, Médicos/Quirúrgicos, Fármacos/Alergias, Hábitos, Antecedentes, Extraoral, Intraoral, Oclusión, Periodonto, Diagnóstico y Plan.
- **Receta:** botón “Dictar indicaciones” en el campo de indicaciones/posología (`field='rx_indications'`), concatena a `medInput.dosage`; el médico debe revisar y pulsar “Agregar a la Receta”. No dicta nombre de fármaco ni dosis automáticamente.
- Sigue el mismo gate: sin `VITE_VOICE_PROVIDER=openai` (y sin key) los botones no se muestran; con Web Speech solo si el flag explícito de piloto. No se agregó dictado a campos numéricos, cirugía/endodoncia/ortodoncia/implantología ni a la receta completa.
- `tests/voice-provider.test.mjs` ampliado (4 casos); `npm test` = **132 pruebas**.

**Verificación:** ESLint de archivos tocados → 0E/0W; `npm test` → **132/132**; `npm run build` → exit 0 (`✓ built in 38.30s`; PWA 117 entries / 7875.01 KiB); logs `analysis/test-voice-fields.txt`, `analysis/turn46-build.txt`. Sin prueba con micrófono ni E2E del dictado en Anamnesis/Receta; los botones siguen ocultos sin proveedor configurado.

---

## 42. RPC server-side de conflictos de agenda para el bot (20-12-2026)

- Migración aplicada `20261220140000_appointment_conflict_rpc.sql`: `public.appointment_minutes(text)` y `public.find_appointment_conflicts(p_admin_email, p_date, p_time, p_duration, p_dentist_email, p_match_all_dentists, p_exclude_id)`.
- Detecta **solapamientos de rangos** (no solo hora exacta), por profesional; `p_match_all_dentists=true` sirve para la reserva pública que no elige dentista; excluye canceladas/rechazadas/soft-deleted y la propia cita (`p_exclude_id`). Devuelve solo `appt_id`, `appt_time`, `appt_duration`, `appt_dentist_email` (sin datos de paciente).
- Seguridad: `SECURITY DEFINER`, `REVOKE ALL` de public/anon/authenticated y `GRANT EXECUTE` solo a **service_role** (no se puede invocar desde el navegador).
- **Prueba real en Supabase** (transacción con rollback, `analysis/test-conflict-rpc.sql`): dentista A 09:15 → 1 conflicto (su cita 09:00–09:30); dentista C 09:15 → 0; `match_all` 09:15 → 2; 09:30 (fin exclusivo) → 0. Resultado `ok`.
- `tests/appointment-index.test.mjs` ampliado; `npm test` = **133 pruebas**. Migración aplicada (`supabase db push`, exit 0).

**Pendiente:** `create-booking` y el cliente aún no consumen esta RPC (sigue su lógica propia); el bot debe llamarla vía Edge Function con `service_role`; faltan `get_bot_availability` (slots reales según `schedule`/team/duración) y la RPC atómica de reserva con idempotencia. No se tocó UI de agenda.

---

## 43. Vendorización del arte anatómico RAO MIT `measured` (20-12-2026)

- Paquete npm fijado `react-advanced-odontogram@2.9.0` verificado: tarball SHA-256 `FE64BD83143775BDC4759F587F733838173D53D4B1F1A4E9B42CE62ADC0ABD24` (coincide con el informe). El npm empaqueta los SVG en `measured-*.js`; para arte auditable se usó el commit fijado `93b774b11b37ce0a7621643d093325525e197c37` (2.9.1) vía API de GitHub.
- **Vendorizado:** 40 SVG medidos (26 laterales + 14 oclusales), 3.888.501 bytes; cada uno con aviso in-file “free to use with MIT license”. Se copiaron sin modificar, junto con `LICENSE` (MIT © 2026 Zoltán Dul), `THIRD-PARTY-NOTICES.md`, `manifest.json` (SHA-256 y bytes por archivo) y `NOTICE.md` propio con fuente, commit, licencia, alcance y no-endoso.
- Ubicación aislada: `src/features/odontogram/anatomy/rao/`. **No se importó aún** en `ToothSVG`/`PerioChart`; no cambia el render, datos ni tests de UI. No se adoptó el motor RAO ni fuentes/estilos.
- **Pruebas:** `tests/anatomy-license.test.mjs` verifica 40 archivos, licencia MIT, aviso in-file, hashes, tamaño y NOTICE. `npm test` = **134 pruebas**.

**Pendiente F1–F4:** adaptador FDI→plantilla, espejo por cuadrante, roseta de 5 caras propia, CEJ medido para perio (re-anclar overlay/regla), flags `odontogram_v3`/`perio_v2`, QA visual/clínica, créditos visibles (“Acerca de”) y validación de abogado de PI. No se ha revisado visualmente el arte dentro de Chronoa.

---

## 44. `create-booking` conectado a la RPC de conflictos (20-12-2026)

- Se reemplazó el SELECT manual de citas del mismo día en `supabase/functions/create-booking/index.ts` por `supabase.rpc('find_appointment_conflicts', { p_admin_email, p_date, p_time, p_duration, p_dentist_email: null, p_match_all_dentists: true, p_exclude_id: null })`.
- La reserva pública no elige profesional; la RPC revisa solapamiento de rangos contra **toda** la agenda activa de la clínica. Se mantiene el fail-open ante error de la RPC (se registra y sigue el índice único atómico como backstop del mismo slot), igual que antes. Un resultado con conflictos devuelve 409 `slot_taken`.
- `create-booking` **redesplegada con `--no-verify-jwt`** (flujo anónimo de reservas; conserva sus propias validaciones/honeypot). `tests/appointment-index.test.mjs` ampliado; `npm test` = **135 pruebas**.

**Pendiente:** `get_bot_availability` (slots reales con `schedule`/profesionales/duración) y RPC atómica de reserva del bot con idempotencia; la UI interna y `checkAppointmentConflict` (cliente) siguen sin consumir la RPC; no se hizo prueba E2E de una reserva pública real tras el cambio.

---

## 45. Consentimientos: retirada la sobreafirmación “Verificado” (20-12-2026)

- En el archivo legal de `PatientConsentTab`, la insignia verde “Verificado” pasó a **“Registro con hash (no verificado)”** (ámbar), con tooltip explicando que el hash se calcula en el navegador sobre texto+firma.
- Se agregó un aviso antes del archivo: “Registro con hash” no acredita autenticidad ni sustituye firma electrónica avanzada; el texto/hash viven en la ficha editable y no hay sello de servidor ni registro inmutable; se requiere revisión del abogado y endurecer el registro antes de usarlo como prueba legal.
- `tests/voice-provider.test.mjs` ampliado; `npm test` = **136 pruebas**.

**Pendiente (no resuelto por este cambio):** tabla append-only de consentimientos con sello de servidor, versión/profesional/representante de menores, firma avanzada o atestación, y texto revisado por abogado. Es solo corrección de comunicación; no cierra el gate legal.

**Verificación:** ESLint 0E/0W; `npm test` → **136/136**; `npm run build` → exit 0 (`✓ built in 45.14s`; PWA 117 entries / 7875.66 KiB); logs `analysis/test-consent-hash.txt`, `analysis/turn48-build.txt`. Sin revisión visual ni prueba de consentimientos en navegador.

---

## 46. Periodontograma: `updatePerio` preserva campos futuros (20-12-2026)

- `src/components/PerioChart.jsx` `updatePerio` ahora parte de `{ ...existing, ... }` antes de normalizar PD/MG/BOP/PUS/movilidad/furca, y agrega `note` y `prognosis` con default vacío. Antes reconstruía un objeto cerrado y **descartaba** cualquier campo nuevo (nota, pronóstico, `furcationSites`, versión) al editar una celda.
- Esto habilita el modelo del rediseño SEPA sin romper datos existentes; la UI todavía no muestra nota/prognóstico ni cambia el layout.
- `tests/perio-future-fields.test.mjs` (1); `npm test` = **137 pruebas**.

**Pendiente:** `useVoiceAssistant`/`handlePerioChange`/`PerioTab` pueden seguir construyendo objetos parciales al guardar dictado o al abrir el modal; revisar antes de exponer esos campos en UI. Falta la migración/UI SEPA completa (arcadas, gráfico por diente, pronóstico, furca, BOP, totales) y decisión de furca por sitio/BOP/denominador; no se agregó fila de placa (decisión del dueño).

**Verificación:** ESLint 0E/0W; `npm test` → **137/137**; `npm run build` → exit 0 (`✓ built in 44.10s`; PWA 117 entries / 7875.71 KiB); logs `analysis/test-perio-future.txt`, `analysis/turn49-build.txt`. Sin prueba en navegador de edición de perio ni del modal.

---

## 47. RAO: adaptador FDI → plantilla measured (20-12-2026)

- Nuevo `src/features/odontogram/anatomy/rao/mapping.js`: `resolveRaoTemplate(fdi)` traduce piezas FDI adultas/temporales a la plantilla RAO `measured`, indica espejo por cuadrante y plantilla oclusal cuando existe (14-18, 34-38, 54-55, 74-75).
- Mapeo: 11-18 → 11-18; 21-28 espejan 11-18; 31-38 → 31-38; 41-48 espejan 31-38; 51-55 / 71-75 propias; 61-65/81-85 espejan. Piezas inválidas (19, 20, 29, 39, 40, 56, 86…) devuelven `null`.
- `tests/rao-adapter.test.mjs` (2 casos con permanentes, temporales, oclusal, espejo y FDI inválidas); `npm test` = **138 pruebas**.
- Sigue sin usarse en `ToothSVG`/`OdontogramTab`; no cambia el render. Falta el componente `RAOTooth`/`FaceRosette`, el layout con roseta de 5 caras, el recálculo CEJ del perio, flags y QA visual/clínica.

---

## 48. Vista anatómica RAO beta en el detalle de pieza (20-12-2026)

- Nuevo `adapter.js` (`getRaoSvg`) carga los SVG `measured` con `import.meta.glob(..., { eager: true, query: '?raw', import: 'default' })`, quita la declaración XML y devuelve `{ svg, mirror, view, template }`.
- Nuevo `RAOTooth.jsx`: render no interactivo con `dangerouslySetInnerHTML`, espejo horizontal por cuadrante, tamaño configurable y fallback “Sin vista anatómica”. No se usa el motor RAO ni se modifican los SVG.
- `ToothModal` muestra un `<details>` “Vista anatómica (beta)” bajo el editor actual **solo si `VITE_ODONTOGRAM_ANATOMY === 'true'`**; por defecto está oculto. El editor de caras (`ToothSVG`) sigue siendo el único interactivo.
- `tests/rao-adapter.test.mjs` ampliado a 3 casos; `npm test` = **139 pruebas**.

**Pendiente:** habilitar el flag y revisar visualmente (no se vio en navegador); el SVG es referencia sin clics por cara; el odontograma completo y el periodontograma siguen con el render anterior. La vista anatómica no reemplaza todavía al editor; créditos visibles en “Acerca de” y abogado de PI pendientes.

**Verificación:** ESLint 0E/0W; `npm test` → **138/138**; `npm run build` → exit 0 (`✓ built in 39.41s`; 4.259 módulos; PWA 117 entries / 7875.71 KiB); logs `analysis/test-rao-beta.txt`, `analysis/turn50-build.txt`. El build confirma que `?raw` con los 40 SVG compila; **no se activó el flag** ni se revisó la estética en navegador. `VITE_ODONTOGRAM_ANATOMY=true` en Vercel es necesario para ver el `<details>` beta.

---

## 49. Periodontograma: nota y pronóstico individual editable (20-12-2026)

- Nueva tarjeta en `PerioTab`, debajo del Índice de O'Leary y antes del historial: **“Nota y pronóstico por pieza”**.
  - Selector de pieza según dentición (adulto / pediátrico / mixto), textarea de nota y select de pronóstico: Sin determinar, Favorable, Reservado, Desfavorable.
  - Al cambiar de pieza o paciente carga `clinical.perio[pieza].note/prognosis`; botón **Guardar nota y pronóstico** persiste el objeto completo (`{ ...existing, note, prognosis }`), registra `PERIO_NOTE_SAVE` en `logAction` y notifica.
  - No se toca la grilla de PD/MG/BOP/PUS, ni la fila “Nota” del gráfico (sigue como layout sin campo), ni se agrega fila de placa. La evaluación de placa sigue en O'Leary.
- `tests/perio-future-fields.test.mjs` ampliado (2); `npm test` = **139 pruebas**.

**Pendiente:** la fila “Nota” del gráfico no edita aún; la sección es una tarjeta aparte. Falta el rediseño SEPA completo (arcadas, gráfico por diente, pronóstico en la grilla, furca por sitio, totales), decisiones de BOP/furca/denominador, y probar en navegador que el textarea no se pierda al guardar. Sin prueba visual.

**Verificación:** ESLint 0E/0W (se añadió dependencia del efecto para `p?.clinical?.perio`); `npm test` → **139/139**; `npm run build` → exit 0 (`✓ built in 50.77s`; PWA 117 entries / 7878.78 KiB); logs `analysis/test-perio-note.txt`, `analysis/turn51-build.txt`. Sin prueba en navegador de la nueva tarjeta.

---

## 50. Registro append-only de consentimientos con sello de servidor (rama `feat/registro-consentimientos`)

- Migración **aplicada** `20261220150000_patient_consents_registry.sql`: tabla `public.patient_consents` (id uuid, admin_email, patient_id, type, text, signature_data, full_hash, client_signed_at, **signed_at default now()**, professional_email, consent_version, ip, user_agent, created_by). RLS activada; `REVOKE ALL` a anon/authenticated; solo `service_role` lee/escribe; **no hay UPDATE/DELETE** para usuarios → append-only.
- RPC `public.record_patient_consent(...)` (`SECURITY DEFINER`, solo `authenticated`): toma el email del JWT, exige que el paciente pertenezca a su `admin_email`, valida texto/hash y guarda con sello de servidor; devuelve UUID. No acepta `admin_email` del body.
- `PatientConsentTab.handleSignConsent`: tras calcular hash/firma llama la RPC; guarda `server_record_id` dentro del consentimiento JSON de la ficha. **Falla cerrado**: si la RPC falla, no guarda el consentimiento y avisa “No se pudo registrar… No se guardó”.
- Texto actualizado: “Registro con hash (no verificado)” sigue; ahora aclara que existe copia append-only con sello de servidor (`signed_at`), pero el hash se calcula en el navegador y no acredita autenticidad ni sustituye firma avanzada.
- **Integridad RAO en Windows:** se añadió `.gitattributes` con `src/features/odontogram/anatomy/rao/** -text` y se renormalizaron los archivos a LF; el test de hashes fallaba localmente por CRLF (CI Linux pasaba). Ahora coinciden bytes/hashes en checkout Windows.
- `tests/voice-provider.test.mjs` ampliado (RPC, falla cerrada, migración) y `tests/anatomy-license.test.mjs` pasa en checkout local. `npm test` = **140 pruebas**.

**Pendiente:** esto no convierte el consentimiento en firma electrónica avanzada ni prueba autenticidad; falta validación del abogado, versión del texto, representante de menores, lectura/exportación del registro por la clínica y prueba E2E real de firma contra Supabase. La rama queda en PR aparte (no fusionada) para revisión.

**Verificación:** ESLint 0E/0W; `npm test` → **140/140**; `npm run build` → exit 0 (`✓ built in 42.58s`; PWA 117 entries / 7879.28 KiB); migración aplicada con `supabase db push` (exit 0); logs `analysis/test-consent-registry.txt`, `analysis/turn52-build.txt`. Sin prueba E2E de la RPC con sesión real ni lectura del registro desde la UI.

**Prueba real en Supabase (transacción con rollback, `analysis/test-consent-rpc.sql`):** con un paciente de prueba y JWT simulado de su clínica, `record_patient_consent` insertó 1 fila con `signed_at` no nulo y `admin_email` correcto; una **segunda clínica fue rechazada**; con rol `authenticated` el **UPDATE y DELETE fueron bloqueados**. Resultado: `ok: RPC registra consentimiento con sello y bloquea otra clínica`. No se probó aún desde la UI/consola del navegador ni lectura del registro por la clínica.

**Verificación de producción (20-12-2026, `chronoasolutions.cl`):** `/`, `/laboratorios` y `/mp-oauth-callback` → 200, HTML de la SPA con título “Chronoa Solutions | Software Dental”. Se inspeccionaron 73 bundles referenciados: `SettingsView-Di408u5C.js` contiene `chronoasolutions.cl/mp-oauth-callback` (la URL nueva de OAuth está en el build de producción). No se probó el inicio de sesión ni el OAuth real con una cuenta de MercadoPago. `analysis/verify-production.mjs`.

---

## 51. Link de baja firmado en recordatorios por email (20-12-2026)

- Nuevo `_shared/unsubscribe.ts`: token HMAC-SHA256 con payload `{p: patient_id, a: admin_email, e: exp}` y **TTL 90 días**, secreto `UNSUBSCRIBE_SECRET` (generado aleatorio y cargado en Supabase; no se imprime).
- Nueva Edge Function pública `communication-unsubscribe` (`--no-verify-jwt`): valida firma/expiración, busca al paciente por id + admin_email, actualiza `communicationPrefs` → `emailReminders=false`, `marketingEmail=false` (WhatsApp no se toca), `source='email_unsubscribe_link'`, y responde una página HTML genérica. No revela datos ni permite enumerar.
- `send-reminders` (redesplegada): si hay secreto, agrega al footer “Darse de baja de estos recordatorios” con URL a la función y token firmado; si no hay secreto, no inventa link y deja error en logs. Sigue exigiendo JWT de service role y opt-in `emailReminders=true`.
- Pruebas: `tests/unsubscribe.test.mjs`; `npm test` = **141 pruebas**. Smoke real: `communication-unsubscribe?token=invalido` → **400** con página “Enlace no válido” (no se imprimen datos).

**Pendiente:** no se probó una baja real desde un correo (requiere envío Resend + token válido); no hay página de preferencias para marketing WhatsApp; el link solo da de baja email. La baja queda registrada en el JSON del paciente (no en tabla append-only). Revisar con abogado el texto y la retención de evidencia.

---

## 52. Consistencia de precios y afirmaciones Lab/legal (rama `fix/claims-precios-consistencia`)

- **Lab Pro $14.990** en `LandingLaboratorios`, `LabShell` y `LabSubscriptionBanner` (antes $12.990).
- Retiradas de la landing/banner las features no implementadas (trabajos externos, multi-técnico, materiales/stock, análisis de ingresos, facturación SII); ahora se indican como **“en preparación”** y se listan onboarding/soporte/acceso anticipado. FAQ y texto de “plan básico gratuito” actualizados; filtros avanzados/estado en línea marcados como en preparación.
- Retirado “Cumplimiento Ley 19.628”/“cumpliendo la Ley 19.628” de Lab; se describe bucket privado + URLs firmadas y validación legal pendiente.
- `LegalText`: “Propiedad Absoluta” → “Titularidad de la ficha”; “encriptación de grado bancario” → cifrado TLS y controles de rol, sin certificaciones especiales.
- `SystemModals` login: retirada “encriptación de grado bancario y trazabilidad absoluta”; texto ahora acota alcance.
- `PrivacyPolicy`: “borrador de trabajo” → “versión de trabajo pendiente de validación”.
- `tests/claims-pricing.test.mjs` y `privacy-images.test.mjs` actualizado; dependencia `adminEmail` añadida al efecto de búsqueda de pacientes (warning de hooks). `npm test` = **142 pruebas**.

**Pendiente:** revisar si Lab Pro se sigue vendiendo pese a funciones “en preparación” (decisión del dueño; no se desactivó el link de pago); alinear el plan Lab de la landing principal con el plan gratuito/Pro de la landing de labs; revisión legal definitiva de textos. Rama queda en PR aparte para autorización.

---

## 53. Ola 1 del equipo (20-12-2026): DSD, DICOM/CBCT, STL, uploads, landing y Lab

Trabajo coordinado por 10 agentes (arquitecto + 9) sobre `feat/equipo-2026-12-20`, con PR #5 ya en `main` (`27e6158`).

### DSD con imágenes (P1 resuelto)
- **Causa raíz CORS:** `loadDsdImage` usaba `fetch(url, { credentials:'include' })` contra URL firmada de Storage con `ACAO: *`; Chrome la bloqueaba. Ahora `fetch(url, { signal })`. QA lo revalidó en Chrome headless.
- Flujo guiado con 12 slots (3 obligatorios: `frontal_sonrisa`, `frontal_reposo`, `closeup_sonrisa`; recomendado `doce_en_punto`; 7 opcionales), guía pose/encuadre/luz, validación de tipo/HEIC/tamaño/magic bytes/resolución/exposición/nitidez/duplicados, staging + confirmación explícita, error real (sin toast optimista), reintento seguro.
- Fotos fuente → `Fotos Clínicas` + `DSD/Estética`; PNG final → `Diseños Sonrisa`; guardado real desde Galería con `saveDsdDesignToGallery`; borrado limpia `dsdProject`; carga por path firmado completo (sin perder `patientId/`); `storage_error` ya no se confunde con cuota.
- Evidencia: `tests/dsd-images.test.mjs` 34/34; `privacy-images` 6/6; `dsd-project` 3/3. Informe: `analysis/research-dsd-images-paper.md` (787 líneas, 14 fuentes).
- Limitación: validación heurística (no detecta caras/dientes); calibración/versionado fino pendiente; sin E2E con sesión/foto real.

### DICOM/CBCT por carpeta y múltiples series
- Subida de carpeta/múltiples archivos DICOM (`webkitdirectory` + selección múltiple), clasificación por `kind:'dicom'`, parser de cabecera (DICM, Study/Series UID, SeriesNumber, InstanceNumber, modalidad), agrupación por estudio/serie.
- Visor con selector de serie/archivo, orden por IPP proyectado → InstanceNumber → nombre, huecos rellenados con aire −1000 HU y aviso, corruptos/ilegibles listados, límites de memoria y liberación de buffers; fallback single intacto.
- Evidencia: `tests/dicom-multifile.test.mjs` 25/25; sin E2E con CBCT real (limitación declarada).

### STL múltiple y relación de arcadas
- Varios STL por caso con `stlFiles`/`activeFileId`/`caseLabel`, lista mostrar/ocultar, “Solo”, selector de arcada, toggle “Comparar arcadas”; emparejamiento solo con 1 sup + 1 inf identificados, traslación sin espejo/escala (1 mm de separación), sin clasificar no apila; corte 2D sobre unión visible; copy “preparado para CAD/CAM, sin fresado”.
- Evidencia: `tests/stl-multi.test.mjs` 24/24; sin prueba visual en navegador.

### Uploads y galería
- `uploadPatientImage` devuelve `{ok, entry, error, code}`; `uploadPatientFiles`/`uploadDicomFolder`/`uploadStlSet`; metadata `kind/group/relativePath/series/arch`; DICOM/STL solo en `files`, fotos/PDF espejo en `images`; lote con un solo `savePatientData`, cuota por suma, rollback de Storage, borrado de grupo con confirmación y limpieza DSD; `PrivateImage` enruta por `kind`/`.ima`/sin extensión.
- Evidencia: `imaging-upload` 33/33, `file-validation` 9/9; QA sin E2E real de subida.

### Landing y Lab
- **Landings:** planes Solo/Pro/Lab consistentes; Lab Pro “en preparación” sin cobro; IA y WhatsApp “en preparación/habilitación”; CTAs de labs a “Iniciar sesión” + soporte (alta por invitación); capturas como vistas ilustrativas; corregidos claims PRA/Cariogram y marca; `landing-consistency` 7/7.
- **Lab:** chat clínica↔lab bidireccional en `lab_works.data.messages` (hilo compartido, badges, marcar leído), estado en línea por heartbeat de `team.data.last_seen`, filtros de kanban por texto/estado/clínica/fecha, PDF de orden con DejaVu Sans embebida (FontFile2+ToUnicode) y corrección de fechas YYYY-MM-DD; Lab Pro sin checkout placeholder/`LAB_PRO_PLAN_ID`, banner $14.990 + IVA “en preparación” y WhatsApp; retirado badge “Ley 19.628”; `lab-functions` 20/20.
- Limitaciones: chat JSONB read-modify-write (última escritura gana), sin push nuevo, solo admin clínica/lab asignado, realtime clínico no; lab tenant sin kanban/chat; PDF suma ~524 KB; sin E2E real.

### Otros
- `PublicBooking`: retirado el falso “recibirás un correo”; ahora “la clínica te contactará”.
- `www.chronoasolutions.cl` agregado a Vercel y certificado OK (HTTPS 200).
- `mp-lab-webhook` `LAB_PRO_MONTHLY_FEE` actualizado 12990 → 14990; **pendiente** revisar `SAAS_MONTHLY_FEE=12990`/plan MP de clínicas (pre-existente, no tocar sin verificar plan real).
- Legal: 14 documentos en `docs/legal/` (~199 KB) y `analysis/legal-paquete-2026-12-20.md`, marcados BORRADOR para abogado; sin revisión legal real.
- QA detectó P2/P3; la mayoría corregidos; queda documentar limitaciones y E2E reales.

**Verificación al congelar (20-12 ~02:31):** `npm test` → exit 0, **33 archivos / 214 casos node:test + 29 smoke + 25 DICOM + 24 STL = 292 casos, 0 fallos**; `npm run lint` → exit 0, 0 errores, 9 warnings preexistentes; `npm run build` → exit 0 (`✓ built in 52.36s`; PWA 120 entries / 8523.10 KiB); `git diff --check` limpio; sin temporales `tmp-*`. No se probó login/OAuth/pago/micrófono ni DSD/DICOM/STL con archivos reales en navegador (QA lo declara); el build cubre compilación, tests y estática.

---

## 54. Ola 2 (20-12-2026): P0 DSD, settings multi-tenant, bot RPC, precios SaaS, perio E1

### Correcciones de la ola
- **P0 DSD `Trash2`:** `DSDStudio` usaba `<Trash2>` sin importarlo; al pasar a “Ajuste Fino” lanzaba `ReferenceError` y dejaba pantalla blanca, haciendo inalcanzable “Presentación” (Guardar/Descargar). Corregido el import y agregado `tests/jsx-imports.test.mjs` (escanea íconos de lucide usados sin importar; ESLint/Vite no lo detectaban).
- **PRA:** leía `clinical.odontogram` en vez de `clinical.teeth`; ahora soporta `status` string/array y fallback legado. `tests/pra-data.test.mjs`.
- **`www`:** redirect 308 → `chronoasolutions.cl` configurado en Vercel; certificado válido.
- **Resend real:** función temporal envió desde `hola@chronoasolutions.cl` a `delivered@resend.dev`; Resend devolvió `last_event: delivered`. Función y archivo eliminados. (Baja por correo con clic real sigue pendiente.)
- **settings multi-tenant (D6):** QA E2E confirmó 403 en clínica nueva porque PK era solo `id` ('general'). Migración `20261220234500_settings_multitenant.sql` → PK `(id, admin_email)` + índice; `saveToSupabase` con `onConflict:'id,admin_email'` solo settings; `markLabAsAccepted`/`MasterPanel`/`NetworkMonitor` acotados a `id='general'`; migración aplicada y verificada (1 fila real preservada; `data` 1691 bytes); SQL real con rollback 19/19. QA retest E2E pendiente de deploy.
- **DSD/E2E real (QA):** login real con cuenta sintética en producción; consentimiento de imágenes firmado por UI → RPC `record_patient_consent` + `server_record_id`; DSD 3 slots subidos por UI (Storage/files/images/dsdProject); negativos (oscura, baja resolución, HEIC, >25MB) bloquean correctamente. Guardado PNG/reload/borrado pendientes de retest tras deploy del fix `Trash2`.

### Base server-side del bot (sin Meta)
- Migración `20261220230000_bot_availability_booking.sql` **aplicada a producción**: `get_bot_availability`, `book_appointment_from_bot`, `cancel_appointment_from_bot` (`SECURITY DEFINER`, `EXECUTE` solo `service_role`; verificado por SQL), `bot_action_idempotency`, advisory locks e idempotencia, paciente existente del tenant; nuevo paciente → `patient_not_found` para que el caller derive a solicitud. `cancel` solo `agendado` (política conservadora). **73/73 checks reales** con rollback; 8/8 tests (SQL real opt-in). Sin horario por profesional/sede/feriados; settings sigue una fila por clínica (D6 resuelto con PK compuesta). No hay webhook/UI Meta aún.

### Precios/checkout SaaS (cobro apagado)
- `_shared/saas-plans.ts` catálogo server-side Solo 11990 / Pro 29990; `saas-subscribe` valida `plan_type` y monto solo servidor, crea preapproval con `auto_recurring`; webhooks derivan plan/monto de `GET /preapproval`; modal con selector Solo/Pro. Se eliminó `MP_SUBSCRIPTION_LINK` muerto. **`SAAS_BILLING_ENABLED` ausente → 503 `billing_not_enabled`** (no se llama a MP). MP no verificado (tokens 403/401/400; no existen plan IDs); no se afirma “+ IVA” en modal; preselección desde CTA de landing = follow-up P2. No tocar `mp-lab-webhook` (14990) ni CxC.

### Perio E1
- Nuevo `src/utils/perioData.js`: lectura tolerante (arrays/legado `pd/mg/bop`, vacío ≠ 0), preservación de claves desconocidas/legado/histórico/notas, escritura por sitio, `schemaVersion:2` por pieza (no como hermana de `perio`), implante sin `missing+implant`; integración en `PerioChart`/`PerioTab`/PDF (nota/pronóstico con paciente fresco; página aditiva). `tests/perio-e1.test.mjs` 23 tests (31 con regresión); sin fila de placa, sin O'Leary modificado, sin decisiones clínicas nuevas. E2 (layout SEPA, furca sitio, BOP/denominadores, snapshot v2/diff) pendiente.
- **Limitaciones:** `create-booking` busca settings por slug sin admin (slug duplicado → PGRST116; follow-up); team member sigue bloqueado por RLS de settings (preexistente); `markLabAsAccepted` elige primera clínica si un lab está en varias; replay offline usa `currentEmail`.

---

## 8. Segunda tanda: idempotencia de pagos y lint incremental

### 8.1 Webhook de pagos: máquina de estados atómica

Archivo nuevo `supabase/functions/_shared/appointment-payment-state.ts` (reglas puras) y cambios en `mercadopago-webhook/index.ts`:

- **Transición atómica:** el paso `pending_payment → agendado/rechazado` ahora es un `UPDATE` condicionado por `data->>status = 'pending_payment'` y `SELECT id`. Si dos entregas concurrentes leyeron `pending_payment`, solo una actualiza; la perdedora responde `200 { skipped: "concurrent_transition" }` y no notifica. Se eliminó la rama de idempotencia inalcanzable anterior.
- **Claim de notificación:** tras confirmar el pago, el envío se reclama con un `UPDATE` condicionado por `status = agendado`, `mp_payment_id` y `notified = false`; solo una entrega envía el correo. El merge inicial sella `notified: false`.
- **Reintento real:** si el envío falla de forma transitoria, se libera el claim (`notified: false`) y el webhook responde **500** para que MercadoPago reintente; el siguiente intento entra por `retry_notification` y reenvía solo la notificación, sin tocar la cita.
- **Sin bucle por configuración:** `notify.ts` ahora informa `retryable`. Sin `RESEND_API_KEY` o con 4xx de Resend el fallo es permanente: la cita queda `agendado` (el dinero sí se confirmó), se responde **200** y se registra el error; solo 408/425/429/5xx/red devuelven 500.
- **Rollback seguro:** antes de liberar el claim se relee la cita y se exige `agendado` + mismo `mp_payment_id` + `notified=true`, para no revivir estados ni pisar ediciones hechas durante el envío.
- **Riesgos residuales conocidos:** si el proceso muere justo después del claim, `notified=true` puede quedar sin email (at-most-once; mitigable con lease/outbox/alerta); si Resend confirma pero la respuesta se pierde, el reintento puede duplicar el correo; las filas legadas con `notified` ausente no se reenvían. No se añadió dedupe por `event_id` porque el estado + payment id ya hacen idempotentes los reintentos; si se quiere trazabilidad por evento, una tabla `webhook_events` sería el siguiente paso.

**Pruebas:** `tests/appointment-payment-state.test.mjs` (9) cubre decisiones y merges; `tests/notify-policy.test.mjs` (6) cubre clasificación de errores, ausencia de API key y payload inválido; `tests/security-static.test.mjs` añade guardas de las condiciones atómicas. No hay test de integración contra Postgres: la atomicidad real se apoya en la semántica de `UPDATE` con filtros JSONB y debe validarse con un pago de prueba real.

### 8.2 Lint incremental bloqueante

- Las tres pestañas clínicas quedaron limpias: se eliminaron 3 props sin uso por archivo y el efecto de carga se corrigió con `useCallback` + `setTimeout(..., 0)` cancelable (sin setState síncrono en effect). La notificación de error usa un `notifyRef` para no depender de la identidad no memoizada de `notify` en `App.jsx` y evitar re-fetches en cada render.
- `npm run lint` completo baja de 163/34 a **151 errores / 31 avisos** (la deuda heredada sigue en el job informativo).
- `.github/workflows/ci.yml` incorpora `fetch-depth: 0` y un step bash bloqueante que ejecuta ESLint con `--max-warnings=0` solo sobre los `.js/.jsx/.mjs` modificados respecto de la base del PR/push (`pull_request.base.sha` o `event.before`).
- `main` sigue sin branch protection: el gate solo será realmente obligatorio cuando se active en GitHub.

---

## 9. Tercera tanda: validaciones de archivos, Storage y revisión de RLS

### 9.1 Magic bytes fail-closed y cobertura

- Nuevo módulo puro `src/utils/fileSignatures.js` con `hasSafeFileSignature(bytes, mimeType)` y `MAGIC_CHECK_MIME_TYPES`; sirve para imágenes JPEG/PNG/WebP/GIF y PDF, y rechaza SVG/XML/`<script>` sin importar el MIME declarado.
- `uploadHandlers.js` usa ese módulo; se exportó `validateMagicBytes` y se eliminó el `catch` que **dejaba pasar** el archivo ante error de lectura. Ahora un fallo de FileReader rechaza la subida.
- `uploadPatientImage` valida también PDF (antes solo `ALLOWED_IMAGE_TYPES`) y rechaza si la firma no coincide con el MIME. Los tipos no soportados por la comprobación (p. ej. DICOM/STL/ZIP) siguen dependiendo de otras validaciones; no se bloquean para no romper los flujos existentes.
- `LabShell.jsx` ahora valida magic bytes del logo de laboratorio (antes solo MIME/extensión), con rechazo si falla la lectura.
- Se bloquean además tipos activos/peligrosos (HTML, XHTML, SVG, JavaScript) por MIME o extensión antes de subir, incluso si el MIME es genérico. La firma PNG ahora se compara completa (8 bytes).
- Pruebas: `tests/file-validation.test.mjs` (6) + guarda estática en `security-static`.

**Límite importante:** esto es validación de **cliente**; no reemplaza policies de Storage ni validación server-side. Un usuario autenticado puede llamar directo a la API de Storage. La migración de límites de bucket reduce tamaño/MIME declarado, pero el servidor no inspecciona magic bytes. Endurecerlo del todo requiere proxy/Edge Function o policies/bucket restrictions verificadas en el proyecto.

### 9.2 Límites de Storage y auditoría de policies

- Migración `20261219130000_storage_bucket_limits.sql`:
  - `clinic-logos`: máximo 5 MB y `allowed_mime_types` solo JPEG/PNG/WebP/GIF.
  - `lab-work-files` y `lab_works` legacy: máximo 50 MB.
  - `patient-images`: máximo 200 MB (DICOM/CBCT).
  - Usa `LEAST(COALESCE(NULLIF(file_size_limit, 0), tope), tope)`; si un bucket no existe, no falla (0 filas); un límite 0 se trata como ausente. No cambia la visibilidad `public` ni crea policies.
- Script de solo lectura `supabase/audits/storage_security_audit.sql` para ejecutar en SQL Editor: lista configuración de los cuatro buckets, policies actuales de `storage.objects`, volumen de objetos, policies/grants/RLS de `reminder_log` y RLS de `storage.objects`/`buckets`.

**Revisión de RLS hecha en el repo:** 35/35 tablas versionadas tienen RLS y al menos una policy; `reminder_log` queda restringido a `service_role`. `lab_reviews` tenía `USING (true)` para `authenticated` y exponía también reseñas retiradas; la migración `20261219130001_lab_reviews_hide_soft_deleted.sql` la reemplaza por `USING (deleted_at IS NULL)`, alineada con el filtro de la app. Siguen como decisión/deuda: policies «God Mode» con un email personal hardcodeado (`b.barreracabrera.dent@gmail.com`), `service_role` que bypasea RLS, y las policies de Storage que **no están versionadas**. No se cambiaron las God Mode sin definir antes un rol explícito; se dejó documentado.

### 9.3 Estado de pruebas y lint al cierre de esta tanda

- `npm test`: **70 pruebas OK** (29 smoke + 11 firma + 9 estáticas + 9 payment state + 6 notify + 6 file validation).
- `npm run lint`: **150 E / 31 W** heredados (bajó 1 error más al limpiar `uploadHandlers.js`); archivos JS/JSX/MJS tocados en `--max-warnings=0`: **exit 0** (11 archivos).
