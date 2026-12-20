# Chronoa Solutions — Lista maestra de pendientes (20-12-2026)

**Corte:** 20-12-2026 ~01:45 CLT · **Repo (solo lectura):** `price-calc-dental` · **`main` remoto:** `6322f23` (PR #2 `988f734` + PR #3 `6322f23`, fusionados; CI `main` verde) · **Producción:** https://chronoasolutions.cl (deployment `6saf7mh71`, commit `6322f23`).
**Fuentes:** `docs/PENDIENTES.md` (histórico, plan de septiembre), `docs/REMEDIACION-2026-12-19.md` (§1–51), `docs/REBRANDING-CHRONOA.md`, `docs/PLAN-MAESTRO-2027.md`, informes de `analysis/` (legal, anatomía, bot, WhatsApp, voz, perio, odontograma); verificación propia de GitHub API, `git` y HTTPS del 20-12. No es asesoría legal.

**Leyenda.** **CERRADO** = implementado y verificado (tests, SQL real, smoke, HTTP). **PARCIAL**; **NO INICIADO**; **DECISIÓN** = dueño, abogado, Meta o MercadoPago. **P0** bloquea soft launch, pacientes reales o una afirmación legal/dinero; **P1** necesario para enero; **P2** posterior. Un check técnico **no** cierra el gate legal; “verificado” sin E2E se indica.

## 1. Cerrado y verificado (con su límite conocido)

| Área | Cerrado verificado | Límite / evidencia |
|---|---|---|
| **Release y dominio** | PR #2 `988f734` y PR #3 `6322f23` fusionados; `main` = `6322f23`; CI `main` success. Producción sirve Chronoa (deployment `6saf7mh71`): `/` re-verificado **HTTP 200**, título “Chronoa Solutions \| Software Dental”; `/laboratorios` y `/mp-oauth-callback` 200; bundle con `chronoasolutions.cl/mp-oauth-callback`. Auth (`site_url`/allowlist), secretos `SaaS_FRONTEND_URL`, `BOOKING_ALLOWED_ORIGIN`, `MP_REDIRECT_URI` y `VITE_MP_REDIRECT_URI` Production actualizados. Redirect MP **confirmado por el dueño**. | Login y OAuth real no probados en navegador. Deployment y Resend según reporte del lead; sin log en `analysis/`. |
| **Marca y precios** | Rebranding en 49 archivos (app, landing, login, PDFs, correos, PWA). Landing principal: Solo **$11.990**, Pro **$29.990**, Lab **$14.990** + IVA; IA $5.000; fundadores 12 meses; retiradas “de por vida”, “boleta SII”, “Ley 20.584 desde el primer paciente”, “firma válida”, “Dentalink garantizado”. `brand-pricing.test.mjs`. | Landing lab, `LegalText` y `PrivacyPolicy` **no** alineados (G1/A2); Lab Pro sigue mostrando $12.990 en tres UIs. |
| **Consentimientos, opt-in y baja** | `patient_consents` **append-only** + RPC `record_patient_consent` con sello de servidor; UI falla cerrada; SQL real con rollback (inserta, rechaza otra clínica, bloquea UPDATE/DELETE); retirado “Verificado”. Opt-in separado (3 toggles **false** por defecto), CRM bloquea sin `marketingWhatsApp`, `send-reminders` fail-closed; baja HMAC-SHA256 TTL 90 días (`communication-unsubscribe`); smoke token inválido → 400; función redesplegada. | Sin E2E de firma desde UI ni baja real por correo; no es firma avanzada ni prueba de autenticidad; **gate legal abierto**. |
| **Datos clínicos (P0)** | Guardar pieza ya no borra su perio; dentición única por paciente; voz aislada; FDI real; parser (negación, FDI inválida, buffer, undo acotado). Agenda: “Atendida”/“No asistió”, canceladas fuera de Hoy/Próxima, fechas locales, columna “Sin profesional”, cierre rápido, Hoy primero. Inventario editable; odontograma 52 px/contraste/leyenda; DSD con proporciones/FDI corregidos, presentación neutral, disclaimer y marca de agua; imágenes: bucket privado verificado, consentimiento específico, borrado real + auditoría, EXIF fuera, cuota 1 GB/paciente (cliente), CBCT 400 MB. | Casi todo con tests unitarios/estáticos; **sin E2E de navegador ni revisión visual**. DSD: calibración y versionado pendientes. |
| **Agenda server-side** | Índice único por `(admin_email, fecha, hora, profesional)` (SQL real: dos profesionales en paralelo OK; duplicado bloqueado); vista pública `DISTINCT`; RPC `find_appointment_conflicts` (solapamiento por rangos, solo `service_role`); `create-booking` ya la usa. | UI interna y `checkAppointmentConflict` siguen con lógica cliente; faltan `get_bot_availability` y reserva atómica idempotente; sin E2E de reserva pública. |
| **Odontograma, perio y RAO** | 40 SVG `measured` RAO vendorizados (MIT, hashes, LICENSE, NOTICE, LF) en `src/features/odontogram/anatomy/rao/`; adaptador FDI; `RAOTooth` beta en `ToothModal` tras `VITE_ODONTOGRAM_ANATOMY=true` (**apagado**); `updatePerio` preserva campos futuros; tarjeta editable de nota y pronóstico. | RAO no activado ni revisado visualmente; **no** hay rediseño SEPA completo; faltan decisiones clínicas (furca, BOP, denominador, historia). |
| **Voz / borradores** | `DraftDictationButton` en Evolución, pieza, Anamnesis e indicaciones de Receta; nunca guarda solo. Web Speech **apagado** (`VITE_ENABLE_BROWSER_VOICE`). `voice-transcribe` desplegada: JWT, 6 MB/90 s, magic bytes, sin loguear audio, cuota 500 min/usuario/30 días, kill switch; sin key → **503 `voice_not_configured`**; `VITE_VOICE_PROVIDER` no activado. | Sin `OPENAI_API_KEY`, sin audio real, sin consentimiento/DPA de voz; cuota no atómica ni por clínica; sin `mode=clean` ni dictado ambiental. |
| **Cobro CxC MercadoPago** | Ledger atómico (`cxc_payment_links`, `cxc_mp_payments`, RPC con `FOR UPDATE`) probado en SQL real con rollback (abono, boleta, pago MP, reintento, reembolso). `create-cxc-payment` desplegada (JWT/roles, saldo server-side, idempotencia); creó preferencia real de **$1 CLP** y el reintento reutilizó el link. Rama CxC en `mercadopago-webhook`; UI link/QR y “Actualizar estado”; OAuth `state` + `offline_access`; helper de refresh. | **Sin pago aprobado real** → no validado webhook→ledger→abono; sin polling automático ni conciliación; link queda `partial` tras reembolso total; refresh OAuth no probado en vivo. |
| **Labs y backlog recuperado** | Multi-archivo (`lab_work_files` + galerías clínica/lab), auto-precio de catálogo, notificaciones realtime, reseñas, PDFs de orden lab/comprobante/certificado, anamnesis con detalle por condición, importador Excel, DSD persistente. | Chat solo lo escribe el lab; estado online y filtros de fecha pendientes; Lab Pro no implementado; landing lab desalineada. |
| **Calidad** | Al cierre de PR #3: `npm test` **141/141**, build OK, lint sin errores (16 avisos heredados), CI `main` success; SQL real (conflictos, consentimiento, CxC); smokes 503 voz y 400 baja. | Sin E2E de navegador, micrófono real ni pago/correo reales; varios tests son estáticos; `docs/PENDIENTES.md` sigue siendo el documento viejo. |

**Resend (configurado, no verificado end-to-end):** dominio `chronoasolutions.cl` **verified** en la API de Resend (región `sa-east-1`) y `RESEND_FROM_EMAIL=hola@chronoasolutions.cl` cargado; **falta prueba real de envío** (B1). Consumidores: `invite-lab`, `send-email`, `send-reminders` y `_shared/notify.ts` (notificación de pago del webhook).

## 2. Parcial / bloqueado y por quién

| Código | Tema | Estado | Quién decide / bloquea | Efecto |
|---|---|---|---|---|
| **D-LEGAL** | Gate legal: abogado, DPA por clínica, política/términos, consentimiento voz/imágenes, retención/ARCO, DPO, DPIA, art. 10 bis Ley 20.584 | Abierto; textos aún borrador | **Dueño + abogado** (ya tiene abogado) | No usar con pacientes reales ni afirmar cumplimiento |
| **D-KEY** | `OPENAI_API_KEY`, presupuesto y techo de voz (informe sugiere CLP 30.000/mes) | Proveedor listo; 503 | **Dueño/lead**: cargar key y aprobar techo | Dictado real bloqueado |
| **D-RESEND** | Prueba real de envío, entrega y baja | Dominio verificado; sin envío real | **Dueño**: buzón de prueba; dev: smoke | No prometer correos hasta verificar |
| **D-META** | App de Meta, App Review, Tech Provider, Coexistence, decisiones D1–D6 | Solo arquitectura; sin app ni código | **Dueño**: D1–D6, responsable Meta, cuenta Business, 1–3 clínicas piloto | Bot no existe en producto; gate 15-ene; si no, febrero (Carril A) |
| **D-MP** | Pago aprobado real, OAuth en dominio nuevo, reembolsos, suscripciones | Link validado; redirect confirmado; resto sin E2E | **Dueño**: pagar link de bajo monto y probar su cuenta MP | Cobro automático no acreditado end-to-end |
| **D-CLIN** | Decisiones clínicas: furca sitio/grado, BOP, denominador, historia; calibración DSD; validación RAO/odonto/dictado | Abiertas | **Dueño/dentista** | Bloquean cierre SEPA/odonto/DSD y activar RAO |
| **D-PRO** | Alcance Lab Pro, planes/precios, add-ons IA/almacenamiento, WhatsApp, R2, SII | Parcial; `PLAN-MAESTRO-2027` §6 pide decisiones | **Dueño** | Precio Lab inconsistente; riesgo de margen |
| **D-INFRA** | Plan Supabase (Pro), región, backups/PITR, restauración, R2 | Sin verificar | **Dueño** (plan/presupuesto) | Riesgo de continuidad y afirmación “datos en Chile” |
| **D-EXPORT** | Export real de Dentalink / Clinic Cloud | Sin muestra | **Dueño** | No prometer importación específica |

## 3. Pendientes técnicos por área (prioridad, dependencia, aceptación y próximo paso)

### A. Legal, privacidad y seguridad

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| A1 | P0 | Cerrar gate legal: redline de política, términos, consentimientos y DPA; subencargados/transferencias; ARCO/ARSOP; retención; DPIA; DPO; art. 10 bis | D-LEGAL | Textos aprobados y versionados en producción; DPA aceptado en onboarding; procedimiento de derechos publicado | Enviar paquete legal (informe §5–§6) al abogado; agendar redline |
| A2 | P0 | Corregir sobreafirmaciones vivas: `LegalText` (“Propiedad Absoluta”, “grado bancario”), `PrivacyPolicy` (“borrador de trabajo”, AES-256 local) | Ninguna | Cero frases prohibidas en `src/` y build; política con fecha, versión, responsable y contacto | Reemplazar por borrador legal v1.1; test estático de frases |
| A3 | P0 | Consentimiento y aviso de voz (e imágenes) + DPA/transferencia con OpenAI/Meta antes de habilitar | D-LEGAL | Consentimiento registrado antes de dictar; aviso just-in-time; no-entrenamiento/retención documentados | Definir texto y flujo con abogado; no activar `VITE_VOICE_PROVIDER` antes |
| A4 | P1 | Retención: bloquear hard-delete de ficha, job/calendario 15 años desde último ingreso, acta, auditoría de accesos/export, backups/PITR probados | D-LEGAL, D-INFRA | Restauración probada; borrado bloqueado; registro de accesos; política por categoría | Inventariar hard-deletes y calendario de retención |
| A5 | P1 | Storage/RLS: versionar policies, MIME/tamaño server-side, quitar email personal de policies “God Mode”, auditar `storage.objects` | Dev | Policies versionadas y auditadas; sin acceso anónimo | Ejecutar `storage_security_audit.sql`; migrar policies y rol |
| A6 | P1 | Higiene: rotar PAT de Supabase expuesto en sesión (§11.4), confirmar `MP_WEBHOOK_SECRET`, revisar flags JWT; branch protection de `main` con checks; retirar `notify-booking` legacy | Dev/lead | PAT revocado; secreto MP confirmado; flags correctos (17 funciones); `main` protegido; función retirada | Rotar credenciales; verificar flags; configurar protección |

### B. Resend y comunicaciones

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| B1 | P0 | Probar envío real con `hola@chronoasolutions.cl` (invitación lab, recordatorio, notificación de pago); SPF/DKIM/DMARC; retirar fallbacks de marca/dominio viejo y verificar deploy de las 4 funciones | D-RESEND | Resend 200 + `delivered` + correo recibido; From correcto; sin fallback; plantillas Chronoa | Enviar a buzón interno; revisar logs; redesplegar y barrer con grep |
| B2 | P1 | E2E opt-in + baja real: sin toggles no recibe; con `emailReminders` recibe; clic de baja desactiva email/marketing y no vuelve a enviar | B1 | 3 escenarios evidenciados; baja idempotente y sin enumeración | Paciente de prueba; documentar con logs |

### C. Voz e IA

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| C1 | P1 | Cargar `OPENAI_API_KEY` y techo; activar `VITE_VOICE_PROVIDER=openai`; smoke 200/401/429; audio real; verificar que no se loguea audio | D-KEY | Transcripción es-CL real; 401 sin JWT; cuota y kill switch; 0 audio en logs | Cargar key + flag; 30–50 frases y un audio real |
| C2 | P0 | Aviso/consentimiento de voz, DPA/transferencia OpenAI y flag por clínica antes de pacientes reales | D-LEGAL | Gate documentado; consentimiento en ficha; retención/no-entrenamiento acordados | Cerrar con abogado en A1/A3 |
| C3 | P1 | Cuota atómica por clínica/tenant y rol; hoy 500 min/usuario/30 días sin atomicidad (`voice_usage`) | D-META (tenants) | Concurrencia no excede; cuota aislada por clínica; RLS | Migración + RPC + prueba SQL |
| C4 | P1 | Evaluación de exactitud y piloto: entidades críticas (pieza, negación, fármaco/dosis), 4 superficies E2E, guardado manual, 3–4 dentistas; tests unitarios puros del parser | C1 | Métricas del informe; 0 errores críticos sin confirmar; WER/CER aceptable | Corpus ciego; prueba con micrófono; documentar |

### D. Agenda y bot WhatsApp

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| D1 | P1 | `get_bot_availability` (horario/equipo/duración) + RPC atómica de reserva idempotente; tools de agenda/arancel | Dev; D-META | Dos reservas concurrentes → 1 cita; cupos reales; sin datos de paciente en errores | Diseñar sobre `find_appointment_conflicts`; test SQL |
| D2 | P1 | Núcleo del bot: webhook HMAC con raw body, cola/outbox idempotente, sesión 24 h, IA con tools, RAG aprobado, handoff, auditoría, topes atómicos, opt-in separado | D-META, D-LEGAL, D1 | Golden set y red team OK; 0 fuga cross-tenant; topes y kill switch; plantillas aprobadas | Construir tras D1 y D-META, detrás de flag |
| D3 | P1 | Meta: Tech Provider, Embedded Signup v4 + Coexistence, App Review, plantillas, 1–3 clínicas piloto | D-META | App Review aprobado; clínica conectada; gate **15-ene-2027**; si falla, bot a febrero | Designar responsable, abrir sandbox y guion de demo |
| D4 | P1 | Agenda UI restante: alergias en Día, validación inline de profesional, “Nuevo Paciente” propio, confirmación/undo del cierre; E2E | Dev | Checklist sin citas huérfanas; E2E manual | Completar y probar en producción |
| D5 | P2 | Multi-tenant: `admin_email` → `clinic_id`; `team` con especialidad/horario; `catalog` con duración | D-META | Migración con RLS y tests; compatibilidad | Planificar antes de escalar bot/planes |

### E. Odontograma, periodontograma y DSD

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| E1 | P1 | Activar y validar RAO beta: QA visual/clínica desktop y móvil, créditos “Acerca de”, revisión de PI | D-CLIN | Flag activable sin romper el editor; créditos visibles; QA firmado | QA adulto/temporal; agregar créditos y NOTICE en UI |
| E2 | P1 | Rediseño SEPA: arcadas/cuadrantes, gráfico por diente, nota que guarde, pronóstico en grilla, furca por sitio, BOP/O’Leary sin duplicar, totales sobre sitios sondados, historia/diff, PDF; re-anclar CEJ (49,6–63,0 %) y recalibrar mm/px | D-CLIN | Criterios §9 del informe; fixtures; v1/v2; preserva campos; overlay alineado a CEJ; sin activos SEPA | Tests de caracterización + adaptador de escritura; solo lectura tras flag |
| E3 | P1 | Odontograma “dos glifos, un solo modelo”: diente anatómico + roseta de 5 caras, lienzo grande, preserva `clinical.teeth/faces` | D-CLIN, E1 | Criterios §8 del informe; E2E; sin migración destructiva | F1 tokens/anatomía; prototipo con dentista |
| E4 | P1 | DSD 2D: calibración real con medida conocida + incertidumbre; versionado JSON/landmarks; E2E del lienzo; limpiar textos de marketing de estilos | D-CLIN | Medición reproducible; versión guardada; disclaimer en export | Protocolo de calibración; versionado |

### F. Cobros, CxC y MercadoPago

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| F1 | P0/P1 | E2E pago aprobado CxC: pagar link → webhook 200 → ledger/abono/saldo/UI; refresh OAuth; reembolso y estado del link (`partial`); conciliación automática y alertas | D-MP | Un pago acredita exactamente una vez; reembolso ajusta saldo; refresh tolera 401; link correcto | Generar link de $1–$1.000 y pagarlo; logs; corregir `refunded`; diseñar job |
| F2 | P1 | E2E OAuth MP en `chronoasolutions.cl`: login → “Conectar MercadoPago” → token → crear preferencia CxC desde producción | D-MP | Flujo completo en dominio nuevo; redirect confirmado; sin tokens en cliente | Probar con cuenta MP del dueño; revisar `secure_settings` |
| F3 | P1 | Probar pago/webhook de cita y suscripciones SaaS/Lab Pro; revisar cobro Lab Pro: **$12.990** en `LabShell`, `LabSubscriptionBanner`, `LandingLaboratorios` vs **$14.990** principal; `saas-subscribe` (lab) sin monto y banner con fallback `LAB_PRO_PLAN_ID` | D-PRO | Cobro verificado; precio único y monto correcto; sin placeholders | Revisar env/plan MP y payload; prueba sandbox; unificar precio |

### G. Producto, laboratorios y deuda

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| G1 | P0 | **Landing lab y precio**: $12.990 vs $14.990; Pro anuncia trabajos externos, multi-técnico, materiales/stock, analítica y onboarding no implementados; “cumpliendo Ley 19.628”; promete chat de doble vía cuando solo el lab escribe | Dev | Precio aprobado; solo funciones existentes; sin overclaim legal; test de landing lab | Corregir landing, `LabShell` y banner; ampliar `brand-pricing.test.mjs` |
| G2 | P1 | Chat clínica↔lab: `JobDetailModal` (lab) escribe, pero falta compositor/lectura clínica y no leídos | Dev | La clínica escribe y ve el hilo; no leídos; E2E | Implementar en `LabWorkModal` con `from:'clinic'`; test |
| G3 | P1 | Lab Pro: definir alcance; implementar y gatear por plan o retirar promesas; SII fuera de enero; onboarding autoinvitado | D-PRO | Matriz “plan = features reales” con tests; sin features fantasma | Decisión del dueño; implementar o retirar |
| G4 | P1 | Labs y PDFs: estado online (“última conexión”), filtros de fecha en kanban, `SupplyView` legado, lotes `Date.now()`; fuente incrustada en PDF (hoy Helvetica/WinAnsi sin −); revisar muestras | Dev | Online/filtros implementados o retirados; fuente embebida y signo − correcto; muestras revisadas | `last_seen` + UI; filtros; embeber fuente |
| G5 | P2 | Importación Dentalink/Clinic Cloud con export real, fixtures; no prometer cualquier archivo | D-EXPORT | Export real importado con mapeo, dedupe y reporte; tests | Pedir export; validar mapeo |
| G6 | P1 | E2E manual en producción: login, reserva pública, firma + RPC, subida/borrado de imagen, CxC, RAO, dictado | Dev + dueño | Checklist firmado; bugs P0 corregidos; evidencia | Sesión de QA guiada en `chronoasolutions.cl` |

### H. Infraestructura y operación

| ID | P | Pendiente | Depende | Criterio de aceptación | Próximo paso |
|---|---|---|---|---|---|
| H1 | P1 | Env Vercel: confirmar `VITE_MP_CLIENT_ID`/`VITE_MP_REDIRECT_URI` Production; agregar `VITE_VOICE_PROVIDER` y `VITE_ODONTOGRAM_ANATOMY` tras QA/key; retirar `SUPABASE_SERVICE_ROLE_KEY` y `MERCADO_PAGO_ACCESS_TOKEN` de Vercel; revisar `VITE_MP_LAB_PLAN_URL` | Dev | Env auditado; sin secretos de servidor en Vercel; flags correctos | Inventariar env y limpiar; documentar diff |
| H2 | P1 | Región Supabase, plan, backups/PITR y restauración; evaluar Pro (leaked-password devolvió 402; `password_min_length=6`, `mailer_autoconfirm=true`) | D-INFRA | Restore probado; región declarada en política; política de contraseñas decidida | Consultar plan/región; restore de prueba |
| H3 | P2 | Capacidad: cuota 1 GB/paciente solo cliente, sin enforcement server; decidir R2 y add-ons (50 GB $9.990 / 10 GB $2.990) vs Supabase; egress/CBCT | D-PRO | Decisión + modelo de costos; control server-side | Llevar números de `cost-plan-2027` a decisión |
| H4 | P2 | README/docs viejos, deps moderadas (`vtk`/cornerstone), `html2canvas`, E2E cross-browser/móvil | Dev | Docs actualizados; deuda listada | Archivar `PENDIENTES.md`; roadmap post-enero |

**Fuera de enero (P2, no prometer):** dictado ambiental y `mode=clean`; voz en Agenda/Finanzas; recordatorios repetidos 5/2/1; página de preferencias WhatsApp y bitácora de bajas; tutoriales Tier 1; CENS/ISO 27001; analítica de producto; SII/e-receta; CAD/CAM 3D.

## 4. Backlog histórico: qué quedó de `docs/PENDIENTES.md` (18-12-2026)

| Ítem viejo | Estado 20-12 | Evidencia / nota |
|---|---|---|
| Múltiples archivos lab (clínica y lab), auto-precio de catálogo, notificaciones de estado, reseñas, PDFs de orden lab/comprobante/certificado, anamnesis con detalle | **CERRADO** | `lab_work_files`, `LabWorkModal`, `LabFileGallery`, `aplicarCatalogo`, `useRealtimeNotifications`, `src/pdf/documents/`, `anamnesis.details`; sin E2E visual |
| Chat lab-clínica por trabajo | **PARCIAL** | Solo el laboratorio escribe (`lab/JobDetailModal.jsx`); falta lado clínica (G2); la landing promete doble vía |
| Estado online del lab y filtros de fecha en kanban | **NO INICIADO** | Sin `last_seen` ni filtros; G4 |
| Lab Pro: trabajos externos, facturación SII, onboarding autoinvitado, materiales/lotes, analítica, multi-técnico | **NO INICIADO** | La landing lo anuncia (G1/G3); SII fuera de enero |
| Landing de laboratorios, navegación y SEO | **PARCIAL** | `/laboratorios` existe; desalineada en precio, claims y features |
| Importación Dentalink / Clinic Cloud | **PARCIAL** | Importador Excel + mapeo genérico; falta export real (G5); landing ya no lo promete |
| Agenda, inventario, anamnesis y PDFs faltantes | **CERRADO/PARCIAL** | Agenda: estados/fechas/Hoy/cierre rápido; faltan alergias Día, validación inline y Nuevo Paciente (D4). Inventario: edición OK; `SupplyView` legado. Anamnesis: detalle OK |
| DSD 2D | **PARCIAL** | Persistente, matemática/presentación corregidas, marca de agua; calibración y versionado (E4) |
| Odontograma y periodontograma | **PARCIAL** | Legibilidad y RAO beta; SEPA y “dos glifos” pendientes (E1–E3) |
| Certificaciones CENS/ISO 27001, tutoriales Tier 1, analítica | **NO INICIADO** | Fuera de enero; requiere presupuesto/decisión; no prometer |
| Fuente incrustada en PDF; README, `PENDIENTES.md`, README de migraciones, deps moderadas, `html2canvas` | **PENDIENTE** | G4/H4; este documento reemplaza a `PENDIENTES.md` como lista vigente |
| Dominio, Resend, `invite-lab` | **PARCIAL** | Dominio productivo; Resend verificado sin prueba real; `invite-lab` listo para probar (B1) |

## 5. Riesgos y afirmaciones que NO se deben hacer

| No decir | Por qué | Decir en su lugar |
|---|---|---|
| “Cumplimos la Ley 21.719” / “ya rige desde diciembre 2026” | La Ley 21.855 la postergó al **15-10-2027**; hoy rigen 19.628, 20.584, Decretos 31/38/41, 19.799 y 19.496. El informe de WhatsApp tiene la fecha vieja; prevalece el legal | “Aplicamos las Leyes 19.628 y 20.584 y estamos adecuando procesos a la Ley 21.719 (vigencia 15-10-2027)” |
| “Datos 100 % en Chile” / “sin transferencia internacional” | Supabase, Vercel, Resend, OpenAI y Meta pueden procesar fuera de Chile; la región de Supabase no está verificada | “Trabajamos con proveedores que pueden procesar datos fuera de Chile; la lista y garantías está en la política” |
| “Cifrado de grado bancario” / “AES-256 en todos los datos” / “extremo a extremo” | No existe “grado bancario”; el AES local cubre solo la cola offline; no hay E2E | “TLS en tránsito, AES-256 en reposo del proveedor, RLS y control de acceso; la cola offline usa AES-256-GCM” |
| “Los datos son de propiedad absoluta de la clínica” | Los pacientes conservan derechos irrenunciables; la clínica es responsable, no dueña de los derechos | “La clínica es responsable del tratamiento y titular de sus registros; Chronoa actúa como encargada” |
| “Consentimiento verificado” / “firma digital” / “documento público” | El hash es de cliente; el sello append-only no prueba autenticidad; es firma electrónica simple | “Registro de firma electrónica simple con hash y copia append-only; no es firma avanzada ni documento público” |
| “IA que diagnostica / reemplaza al dentista / 100 % precisa” | Es dictado a borrador editable; hay errores clínicos posibles y el profesional decide | “Dictado asistido como borrador editable; el profesional revisa, edita y decide” |
| “WhatsApp oficial / ilimitado / Chronoa te da un número” | No hay app de Meta ni código del bot; número propio de la clínica sujeto a App Review y Coexistence; mensajes los paga la clínica | “Piloto cerrado de recepcionista virtual con número propio, sujeto a aprobación de Meta; sin diagnóstico” |
| “Recordatorios automáticos garantizados / masivos” | Requieren opt-in (false por defecto); Resend sin prueba real; marketing/recall fuera de enero | “Recordatorios con opt-in y baja; el envío real está en verificación” |
| “Retención de 15 años garantizada” / “borramos todo a solicitud” / “eliminación inmediata de respaldos” | No hay job/acta; la ficha se conserva por ley; los backups pueden persistir | “Conservamos la ficha al menos 15 años desde el último ingreso; si no hay obligación legal, eliminamos o bloqueamos” |
| “Boleta SII / receta electrónica / Ley 20.584 desde el primer paciente” | No hay proveedor SII ni e-receta; solo comprobante interno | “Comprobante interno; SII y receta electrónica quedan para una fase posterior” |
| “Lab Pro incluye trabajos externos, multi-técnico, materiales y analítica” | No están implementados (LabShell solo tiene perfil, resumen, clínicas, reputación, catálogo y suscripción) | “Lab Pro en definición; publicar solo lo disponible y gateado” |

**Riesgos operativos vivos:** (1) tests unitarios/estáticos no cierran el gate legal ni sustituyen E2E; (2) no usar pacientes reales antes de A1/A3 y de probar restauración; (3) `admin_email` como tenant es deuda estructural para bot/cuotas/planes; (4) 1 GB/paciente y CBCT de 400 MB son techo, no bolsa: sin R2/add-ons el egress puede comerse el margen; (5) quedan residuos de marca/dominio viejo en fallbacks (`shiningclouddental.cl`) y `tag` de notificaciones; (6) el informe de WhatsApp tiene la fecha vieja de la Ley 21.719; (7) la landing lab y `LegalText` contradicen el discurso legal corregido.

## 6. Top 10 de siguientes acciones, en orden

1. **Corregir hoy overclaims y precios inconsistentes** (G1/A2/F3): `LandingLaboratorios` ($12.990→$14.990, quitar features no implementadas y “Ley 19.628”), `LabShell`/`LabSubscriptionBanner`, `LegalText` (“Propiedad Absoluta”, “grado bancario”) y `PrivacyPolicy` (“borrador”). **Dev**; aceptación: tests sin frases prohibidas, precio único, landing lab solo con features reales.
2. **Abrir el gate legal con el abogado** (A1/A3): enviar paquete (política, términos, consentimientos, DPA, subencargados, retención/ARCO, DPIA, art. 10 bis, consentimiento de voz) y agendar redline. **Dueño + abogado**; sin esto no hay pacientes reales ni afirmaciones de cumplimiento.
3. **Prueba real de Resend** (B1/B2): invitación lab, recordatorio con opt-in y notificación de pago; confirmar `delivered`, From `.cl`, baja real y que sin opt-in no envía. **Dueño (buzón) + dev**; si falla, no habilitar campañas ni prometer correos.
4. **E2E de dinero con MercadoPago** (F1–F3): el dueño paga un link CxC de bajo monto; verificar webhook 200, ledger, abono, saldo y “Actualizar estado”; luego OAuth en el dominio nuevo, reembolso y cobro Lab Pro/SaaS. **Dueño + dev**.
5. **Activar la ruta de voz con key y consentimiento** (C1/C2/C4): cargar `OPENAI_API_KEY` y techo, definir `VITE_VOICE_PROVIDER=openai`, probar audio real, 401/429 y no loguear audio; en paralelo cerrar consentimiento/DPA. **Dueño/lead + abogado**; Web Speech sigue apagado.
6. **Sesión de QA E2E en producción** (G6): login, reserva pública, firma de consentimiento + RPC, subida/borrado de imagen, CxC, RAO beta, dictado. **Dev + dueño**; checklist firmado y bugs P0 corregidos.
7. **Cerrar decisiones WhatsApp/Meta y avanzar lo independiente** (D1–D3): confirmar D1–D6, responsable de Meta y 1–3 clínicas piloto; si no hay decisión al 29-dic, el bot pasa a febrero y se mantiene Carril A. En paralelo, `get_bot_availability` y reserva atómica. **Dueño + dev**.
8. **Definir alcance clínico y activar RAO con QA** (E1–E4): respuestas del dentista sobre furca/BOP/denominador/historia y calibración DSD; QA visual/clínica de RAO, créditos “Acerca de” y revisión de PI; luego SEPA y “dos glifos” por fases. **Dueño/dentista + dev**.
9. **Cerrar Lab Pro y el backlog de labs** (G2–G5): decidir si se implementan trabajos externos/multi-técnico/materiales/analítica o se retiran de la landing; completar chat clínica↔lab, estado online, filtros y PDF con fuente embebida. **Dueño + dev**.
10. **Higiene operativa y capacidad** (A5/A6/H1–H3): rotar PAT de Supabase, confirmar secreto MP y flags JWT, limpiar Vercel de secretos de servidor, activar branch protection, probar restore/PITR y región; llevar a decisión R2/add-ons de almacenamiento. **Dev/lead + dueño**.

---

*Documento vivo. Reemplaza a `docs/PENDIENTES.md` como lista maestra al 20-12-2026. Los informes de `analysis/` siguen siendo la fuente de detalle para legal, anatomía, bot, voz, perio y odontograma.*
