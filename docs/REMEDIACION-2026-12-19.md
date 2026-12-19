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

- `npm test` ahora ejecuta: `tests/smoke.mjs` (29 casos DICOM/STL) + `tests/mp-signature.test.mjs` (11 casos) + `tests/security-static.test.mjs` (5 guardas estáticas).
- CI pasa de Node 22 a **Node 24** (para importar el helper `.ts` con el type stripping nativo de Node en las pruebas), y `package.json` declara `engines.node >=24` para que local y CI coincidan.
- El step de auditoría de dependencias de producción dejó de tener `continue-on-error`: `npm audit --omit=dev --audit-level=high` devuelve **exit 0** ahora (7 moderadas, 0 altas/críticas) y bloqueará la introducción de nuevas altas/críticas de producción.
- **Lint sigue sin bloquear:** se mantienen 163 errores / 34 avisos heredados (`npm run lint` exit 1) y el step conserva `continue-on-error: true`. La rama no introduce errores nuevos de lint (mismo conteo que `main`; los dos tests nuevos pasan ESLint sin mensajes).

### Verificación ejecutada en local (Windows, Node 24.12.0, npm 11.6.2)

- `npm test`: **29 + 11 + 5 = 45 pruebas OK**; 0 fallos.
- `npm run build` (corrida final tras `npm ci` limpio): **exit 0**, `✓ built in 48.51s`; PWA 121 entries / 7862.99 KiB. Aviso de chunks >500 kB (incluye `Settings` 2,747.31 kB y `xlsx` 491.83 kB); no rompe el build.
- `npm audit`: 10 moderadas / 0 altas / 0 críticas (total); 7 moderadas / 0 altas / 0 críticas (producción).
- `npm audit --omit=dev --audit-level=high`: **exit 0**.
- `npm ci --ignore-scripts`: **exit 0** con el lock actualizado (652 paquetes, ~2 min); `npm ci --dry-run` también había dado exit 0. El primer `npm ci` real en el runner de GitHub queda por verse cuando se haga push.

---

## 6. Acciones manuales antes de llevar esto a producción

1. **Aplicar la migración** `20261219120000_reminder_log_service_only.sql` con `supabase db push` o en SQL Editor.
2. **Verificar en Supabase** que `reminder_log` ya no es accesible con el rol `authenticated` y que `send-reminders` sigue insertando con `service_role`.
3. **Desplegar los tres webhooks** (y cualquier función tocada) con `--no-verify-jwt`:
   ```bash
   supabase functions deploy mercadopago-webhook --no-verify-jwt
   supabase functions deploy mp-lab-webhook --no-verify-jwt
   supabase functions deploy saas-webhook --no-verify-jwt
   ```
4. **Revisar secretos de MP:** `MP_WEBHOOK_SECRET` debe coincidir con el secret de firma del dashboard de MercadoPago. Opcionalmente definir `MP_WEBHOOK_TOLERANCE_SECONDS` (p. ej. `300`) solo después de confirmar que los reintentos de MP no reutilizan un `ts` viejo.
5. **Hacer una prueba end-to-end** con un pago y una suscripción de prueba: confirmar que el webhook responde 200, que la cita pasa a `agendado` y que una suscripción se activa. Revisar los logs de Supabase.
6. **Push y PR:** `git push -u origin fix/seguridad-critica` y abrir PR contra `main`. Activar branch protection con required checks; no fusionar sin revisar el diff.

---

## 7. Pendientes inmediatos (siguiente tanda)

1. **Probar en vivo** firma, migración y pestañas clínicas; no se pudo acceder a Supabase/MercadoPago desde la sesión.
2. **Idempotencia/concurrencia de `mercadopago-webhook`:** rama de idempotencia inalcanzable (`:305-310`), ausencia de lock/dedupe por event id y notificación no reintentada si falla tras marcar `agendado`.
3. **Lint y CI:** bajar los 163 errores / 34 avisos, quitar `continue-on-error` del lint y activar protección de `main`; el comentario de `ci.yml` apunta a `docs/PENDIENTES.md`, que no documenta lint/CI.
4. **RLS y Storage:** revisar `reminder_log` en vivo; policies «God Mode» con email hardcodeado; policies de Storage no versionadas; validación de magic bytes solo cliente y con `catch` fail-open.
5. **Cifrado/retención:** AES-GCM actual solo cubre la cola offline con clave derivada de `userId`; definir cifrado de campos clínicos y política de retención/borrado de 15 años (hoy no hay job que la garantice; hay hard-deletes).
6. **Dependencias:** evaluar actualización de `@kitware/vtk.js`/cornerstone (10 moderadas); retirar `html2canvas` directo si no se usa; valorar fijar mínimos de `vite`/`postcss` en `package.json`.
7. **Documentación:** actualizar `README.md` raíz (sigue siendo plantilla de Vite), `PENDIENTES.md` (septiembre) y el README de migraciones (solo documenta 4 de 17); corregir la referencia a la migración inexistente `20260917_patients_rut_unico.sql`.

Las fases 2–4 del plan (errores funcionales/eficiencia, mejoras de producto, planes y voz/Diseño de Sonrisa) quedan fuera de esta tanda y deben priorizarse después de cerrar la verificación en vivo de estos cambios.
