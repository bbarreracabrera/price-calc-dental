# Retest E2E post-deploy — Checklist (Chronoa Solutions)

**Origen:** §4 «Próximos pasos recomendados y checklist de smoke real» de `analysis/PENDIENTES-FINAL-2026-12-20.md` (corte 20-12-2026 03:15 CLT, fuera del repo). Este archivo lo lleva al repo para que QA lo ejecute y firme tras cada despliegue.

**Regla del corte:** lo no probado se declara; no se convierte en «pasa». Sin secretos ni datos reales en la evidencia. Los pasos marcados «solo si el dueño autoriza» no se ejecutan sin esa autorización.

## 0. Pre-check automatizado (script)

```bash
node scripts/retest-e2e-ola2.mjs https://chronoasolutions.cl
```

Cubre la parte HTTP del checklist: apex 200 + título + bundle servido, `/laboratorios` y `/mp-oauth-callback` 200, `www` 308→apex, claims de precios (`14.990` presente; sin `12.990` ni `LAB_PRO_PLAN_ID`, buscando en HTML + bundle + chunks lazy) y `saas-subscribe` → 503 `billing_not_enabled` con un payload válido (invocación real por `fetch`, sin credenciales de MercadoPago y sin crear cobros; la URL/anon key de Supabase se leen del bundle porque son públicos).

El script **no reemplaza** el checklist manual: cubre solo lo verificable sin navegador ni credenciales.

## 1. Datos del despliegue (completar al ejecutar)

- Fecha/hora y ejecutor: ______
- Producción: https://chronoasolutions.cl — deployment: ______
- Bundle principal: `assets/index-*.js`: ______ (el script lo imprime)
- Resultado del script (10 checks): PASS/FAIL por línea: ______

## 2. Release y dominio

- [ ] `/` 200, título Chronoa, bundle principal servido; `/laboratorios` y `/mp-oauth-callback` 200; `www` 308→apex; `http`→HTTPS.
- [ ] Claims/precios: `14.990 + IVA`, sin `12.990`, sin `LAB_PRO_PLAN_ID`, sin «Recibirás un correo…», sin «grado bancario»/«Propiedad Absoluta»; Settings contiene `chronoasolutions.cl/mp-oauth-callback`.
- [ ] PRA con paciente sintético con diente ausente (`status` string y array) cuenta bien.

## 3. Auth y multi-tenant

- [ ] Login real (cuenta sintética), rol admin, `/laboratorios`, logout/login; sin errores de consola.
- [ ] Ajustes: guardar horario, `publicSlug`, tour → **sin 403** y sin Modo Offline; recargar y verificar que persisten; `settings` tiene 2 filas `general` (real + sintética); la real intacta; upsert no duplica.

## 4. DSD

- [ ] Firmar consentimiento de imágenes (UI→RPC, `server_record_id`); subir 3 slots obligatorios; negativos (oscura, baja resolución, HEIC, >25 MB) bloquean.
- [ ] Abrir editor; «Ajuste Fino» **sin pantalla blanca** (fix `Trash2`); guardar PNG en `Diseños Sonrisa`; recargar y verificar persistencia; probar «DSD Digital Studio» desde Galería; borrar imagen y verificar `dsdProject` limpio.

## 5. Imágenes / DICOM / STL

- [ ] DICOM: `.dcm` único y carpeta 10–30 cortes (ideal 2 series + `.ima`/sin extensión); abrir, cambiar serie, corrupto/faltante; no se cuelga; borrar lote completo y verificar Storage.
- [ ] STL: único, sup+inf, 3 modelos; mostrar/ocultar, «Solo», comparar arcadas, corte; copy sin fresado. Idealmente con muestra real; si no, declararlo.

## 6. Lab, agenda y cobros

- [ ] Chat clínica↔lab en ambos lados, badges/leídos; filtros de kanban; presencia «En línea»; PDF de lab con acentos, `−`, `≥`, `→` y fechas correctas; Lab Pro sin checkout.
- [ ] Reserva pública real (schedule/slug ya guardados) y reserva gratuita; conflicto; cancelación; sin pagar.
- [ ] **Solo si el dueño autoriza:** pago CxC de bajo monto → webhook 200 → ledger → abono/saldo/UI → «Actualizar estado»; OAuth en dominio nuevo; reembolso. No probar con dinero sin autorización.
- [ ] Bot: `get_bot_availability` con schedule real; dos sesiones concurrentes al mismo slot → una `booked`, una `slot_taken`; idempotencia; `cancel` solo `agendado`; limpiar citas sintéticas.

## 7. Perio, PDF y flags

- [ ] Perio: editar PD/MG/BOP, nota y pronóstico; recargar; PDF con página «Notas y pronóstico por pieza»; datos legados y pieza con implante no pierden campos; sin fila de placa.
- [ ] Voz: botones ocultos con flags por defecto; `voice-transcribe` responde 503/401 sin key; RAO off (`VITE_ODONTOGRAM_ANATOMY` ausente) y sin errores de consola.

## 8. Cierre y limpieza

- [ ] Borrar clínica/usuario sintético, fila `settings` sintética, pacientes, citas, `financials`, `lab_works`, archivos Storage; verificar conteo real de `settings` = 1 y datos reales intactos.
- [ ] Adjuntar evidencia a `qa-e2e-ola2`: fecha, deployment, bundle, resultados PASA/FALLA/NO PROBADO, bugs con owner, evidencia de limpieza y lista de lo no probado (pago real, micrófono, CBCT grande, Safari/iOS, etc.). Sin secretos ni datos reales.

## 9. Rollback

Si el deploy falla, el deployment anterior de Ola 1 es `5j5362iyc` (según plan Ola 2). La migración del bot es aditiva; la de `settings` (PK compuesta) ya está aplicada y verificada y no debe revertirse sin revisar. No desplegar `dist/` local (redirect MP viejo): desplegar vía Vercel. La migración `20261221100000_settings_publicslug_unique.sql` **requiere ejecución manual del dueño/dev con su pre-check** (ver `docs/DECISION-D-SETTINGS-TEAM-MEMBERS-RLS.md` y el encabezado del SQL).
