# Paquete legal — Chronoa Solutions (borradores para revisión de abogado)

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> Documento de trabajo elaborado por `legal-docs` (`task-39`) el **20-12-2026** (America/Santiago).
> Insumos: `analysis/legal-review-chile-2027.md` (corte 20-12-2026, snapshot `d419f10`), `docs/REMEDIACION-2026-12-19.md` §37/50/51, `docs/PENDIENTES.md` (actualizado 20-12-2026), coordinación con `architect` (corte `main` `27e6158`, PR #5 fusionado) y, cuando fue posible, con `dsd-researcher`.
> Nada de este paquete es dictamen, opinión legal ni recomendación profesional. Los textos son propuestas de trabajo para que un abogado chileno habilitado (protección de datos, salud y consumo) los corrija, valide y firme. Los `[•]`, `[COMPLETAR]` y `[CORCHETES]` son datos o decisiones **no confirmados** y no deben publicarse tal cual.

## 1. Qué contiene este paquete

| # | Archivo | Qué es | Para qué sirve |
|---|---|---|---|
| 00 | [`00-RESUMEN-PARA-ABOGADO.md`](00-RESUMEN-PARA-ABOGADO.md) | Carta de presentación y alcance de la revisión | Leer primero; llevarlo a la reunión |
| 01 | [`01-DPA-BORRADOR.md`](01-DPA-BORRADOR.md) | Contrato de encargo de tratamiento (DPA) por clínica, con anexos | Base del contrato clínica–Chronoa; revisar y firmar antes de pacientes reales |
| 02 | [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md) | Lista de encargados/subencargados, roles, países y estado | Anexo del DPA y evaluación de transferencias |
| 03 | [`03-CHECKLIST-ABOGADO.md`](03-CHECKLIST-ABOGADO.md) | **53 preguntas** para el abogado, con espacio de respuesta | Agenda de la reunión de redline y registro de decisiones |
| 04 | [`04-CONSENTIMIENTO-VOZ-IA.md`](04-CONSENTIMIENTO-VOZ-IA.md) | Aviso y consentimiento de voz; aviso de IA y microcopy | Cerrar el gate de voz antes de activar `voice-transcribe` o Web Speech |
| 05 | [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md) | Calendario de retención propuesto y procedimiento ARCO/ARSOP | Política de conservación, bloqueo de borrado y derechos |
| 06 | [`06-POLITICA-PRIVACIDAD-v1.1.md`](06-POLITICA-PRIVACIDAD-v1.1.md) | Borrador completo de Política de Privacidad v1.1 | Reemplazo de `PrivacyPolicy.jsx` tras redline |
| 07 | [`07-INCIDENTES.md`](07-INCIDENTES.md) | Protocolo de respuesta a incidentes y brechas | Obligación de seguridad, notificación y cláusula del DPA |
| 08 | [`08-MENORES.md`](08-MENORES.md) | Protocolo de niños, niñas y adolescentes | Representante, audiencia, imágenes, voz y reserva |
| 09 | [`09-ART-10-BIS-PREGUNTA-ABIERTA.md`](09-ART-10-BIS-PREGUNTA-ABIERTA.md) | Memorando de pregunta abierta sobre art. 10 bis Ley 20.584 | Consulta formal al abogado sobre acreditación e interoperabilidad |
| 10 | [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md) | Consentimiento de imágenes clínicas/faciales y DSD, revisado | Reemplazo de la plantilla `imagenes`; coordinación con DSD |
| 11 | [`11-AVISO-RESERVA-Y-COMUNICACIONES.md`](11-AVISO-RESERVA-Y-COMUNICACIONES.md) | Aviso de reserva, opt-in email/WhatsApp, bot, cookies | Reserva pública, recordatorios, CRM y futura API de WhatsApp |
| 12 | [`12-TERMINOS-REDLINE.md`](12-TERMINOS-REDLINE.md) | Observaciones y redline propuesto para Términos y Condiciones | Revisión de `LegalText.jsx` y afirmaciones públicas |

Resumen de entrega, evidencia y pendientes: `analysis/legal-paquete-2026-12-20.md` (en el workspace de análisis, no en el repo).

## 2. Estado de hechos al cierre (20-12-2026) — lo que el abogado debe saber

**Fecha legal que cambia el análisis.** La **Ley 21.719** fue postergada por la **Ley 21.855** al **15-10-2027**. En enero de 2027 rigen la **Ley 19.628** (texto vigente), la **Ley 20.584**, los **Decretos 31/2012, 38/2012 y 41/2012**, la **Ley 19.799** y la **Ley 19.496** en lo que corresponda. No debe afirmarse “cumplimos la Ley 21.719” ni que la Agencia ya fiscaliza. Los textos se redactan para sobrevivir al cambio de 2027.

**Lo que ya existe en el repo (verificado por quien suscribe vía `architect` y lectura de archivos):**
- `patient_consents` append-only + RPC `record_patient_consent` con sello `signed_at` de servidor; RLS sin `SELECT` directo para `anon`/`authenticated`; `service_role` solo `select`/`insert`; prueba SQL con rollback. Campos: `admin_email`, `patient_id`, `type`, `text`, `signature_data`, `full_hash` (calculado en el cliente), `client_signed_at`, `signed_at`, `professional_email` (= email del JWT que registra), `consent_version` por defecto `'v1'`, `ip_address`, `user_agent`, `created_by`.
- Se retiró la insignia “Verificado”: ahora dice “Registro con hash (no verificado)”. Es firma electrónica **simple**; no es firma avanzada ni instrumento público. El hash del cliente no acredita autenticidad por sí solo.
- Autorizaciones de contacto (`emailReminders`, `marketingWhatsApp`, `marketingEmail`) **no premarcadas, `false` por defecto**; `send-reminders` falla cerrado; el CRM bloquea recall sin `marketingWhatsApp`; link de baja por email HMAC-SHA256 TTL 90 días (`communication-unsubscribe`).
- **Voz:** `voice-transcribe` desplegada (JWT, 6 MB/90 s, magic bytes, cuota 500 min/usuario/30 días, kill switch, sin logs de audio/texto), con OpenAI `gpt-transcribe`; **sin `OPENAI_API_KEY`** responde 503. `VITE_VOICE_PROVIDER` **no activado**; Web Speech **apagado** por defecto (`VITE_ENABLE_BROWSER_VOICE` off). No hay consentimiento, DPA, ZDR ni no-entrenamiento acordados: **bloqueante antes de activar**.
- `docs/PENDIENTES.md` y la coordinación con `architect`: **no** hay DPA firmado, ni aceptación de DPA en onboarding, ni job/calendario de retención, ni bloqueo de hard-delete, ni acta de eliminación, ni procedimiento ARCO publicado, ni registro de accesos a ficha, ni región/plan/backups/PITR verificados, ni backup restaurado, ni DPIA, ni DPO/delegado, ni plan de incidentes probado, ni DPA con proveedores.
- **Pendientes de imagen/DSD:** el gate `hasImageConsent` es de cliente; el guardado DSD y las subidas directas a Storage requieren verificación de servidor; hay imágenes legacy; GIF y fallback conservan metadatos; DICOM/PDF/STL no se re-codifican; la plantilla actual de imágenes aún promete “solicitar la eliminación” sin salvedad de retención. Ver [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md).
- **Reserva pública:** el texto actual del checkbox aún es genérico y sin enlace; sigue usando `api.ipify.org`. Requiere el rediseño de [`11-AVISO-RESERVA-Y-COMUNICACIONES.md`](11-AVISO-RESERVA-Y-COMUNICACIONES.md).
- **Marca/afirmaciones:** `docs/REMEDIACION` §52 reporta retiradas “Propiedad Absoluta” y “grado bancario” de `LegalText`/`SystemModals`, y “borrador de trabajo” de `PrivacyPolicy` pasó a “versión de trabajo pendiente de validación”. Aun así, la política sigue incompleta y con afirmaciones no sustentadas (AES-256 local, 15 años desde “última atención”, “no se ceden”, sin contacto ni encargados). Verificar el estado exacto al momento de publicar.

**Lo que NO puede afirmarse:** cumplimiento de la Ley 21.719; “datos 100% en Chile”; “cifrado de grado bancario”; “cifrado de extremo a extremo”; “retención de 15 años garantizada”; “consentimiento verificado” o “firma digital”; “IA que diagnostica”; “producto vendible legalmente”; “100% seguro”; “WhatsApp oficial” o “recordatorios masivos automáticos”. Ver `analysis/legal-review-chile-2027.md` §8.3 y [`12-TERMINOS-REDLINE.md`](12-TERMINOS-REDLINE.md).

## 3. Datos que faltan y deben completarse antes de publicar o firmar

| Dato | Dónde se usa | Estado |
|---|---|---|
| Razón social, RUT, domicilio, representante legal y correo de privacidad de Chronoa | Todos los textos | **[COMPLETAR]** — no confirmado por el dueño |
| Correo/forma de contacto de soporte y privacidad; encargado de prevención/delegado (si existe) | Política, ARCO, aviso de reserva | **[COMPLETAR]** |
| Datos de cada clínica (razón social, RUT, domicilio, correo, representante) | DPA, aviso de reserva, aviso de clínica | Los completa la clínica en onboarding; falta el flujo |
| Región de Supabase, plan, backups/PITR, subprocesadores, países de tratamiento | Política, DPA, subencargados | **A confirmar**; no verificado |
| DPA/contratos aceptados con Supabase, Vercel, Resend, Mercado Pago, OpenAI, Meta | DPA, transferencias | **No consta**; verificar y archivar |
| Contrato/condiciones de OpenAI: no entrenamiento, ZDR, retención, región | Voz, política | **No consta**; bloqueante de activación |
| Plazo de retención de leads, correos, WhatsApp, logs, backups y transcripciones | Política y calendario | Propuestas en [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md); requiere abogado |
| Plazos internos de notificación de incidentes | DPA y protocolo | `[•]` horas; el abogado define |
| Decisión sobre art. 10 bis y hoja de ruta de acreditación/interoperabilidad | Producto y consulta legal | **Pregunta abierta**; ver doc 09 |

## 4. Orden de revisión sugerido para el abogado

1. [`00-RESUMEN-PARA-ABOGADO.md`](00-RESUMEN-PARA-ABOGADO.md) — alcance, hechos y decisiones que se le piden.
2. [`03-CHECKLIST-ABOGADO.md`](03-CHECKLIST-ABOGADO.md) — las 53 preguntas (marque prioridad y respuesta).
3. [`06-POLITICA-PRIVACIDAD-v1.1.md`](06-POLITICA-PRIVACIDAD-v1.1.md) + [`12-TERMINOS-REDLINE.md`](12-TERMINOS-REDLINE.md) — textos públicos.
4. [`01-DPA-BORRADOR.md`](01-DPA-BORRADOR.md) + [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md) — contrato y transferencias.
5. [`04-CONSENTIMIENTO-VOZ-IA.md`](04-CONSENTIMIENTO-VOZ-IA.md), [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md), [`08-MENORES.md`](08-MENORES.md), [`11-AVISO-RESERVA-Y-COMUNICACIONES.md`](11-AVISO-RESERVA-Y-COMUNICACIONES.md) — consentimientos y avisos.
6. [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md), [`07-INCIDENTES.md`](07-INCIDENTES.md) y [`09-ART-10-BIS-PREGUNTA-ABIERTA.md`](09-ART-10-BIS-PREGUNTA-ABIERTA.md) — gobernanza y preguntas abiertas.

## 5. Reglas de uso de estos borradores

- **No publicar** en `chronoasolutions.cl`, en la app, en correos ni en reservas mientras no exista redline firmado y versión/fecha aprobadas.
- No convertir los borradores en “política vigente” ni citarlos como prueba de cumplimiento. Son insumos de revisión.
- Sustituir los placeholders solo con datos verificados; no inventar razón social, RUT, región, país, plazos ni contratos.
- Mantener coherencia entre política, términos, DPA, anexo de subencargados, avisos y textos reales de la app. Si cambia un proveedor, una finalidad o un plazo, actualizar todos los documentos y versionar.
- Las citas normativas provienen del informe legal y deben ser verificadas contra el texto oficial vigente antes de firmar; el derecho y los reglamentos pueden cambiar.
