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
