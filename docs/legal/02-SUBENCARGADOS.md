# Lista de encargados y subencargados — Chronoa Solutions

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Anexo C propuesto del [`01-DPA-BORRADOR.md`](01-DPA-BORRADOR.md). Estado según código, `docs/PENDIENTES.md` (20-12-2026) y confirmación de `architect` (corte `main` `27e6158`, PR #5 fusionado). **Países, regiones, garantías y DPA de proveedores no están verificados**; las celdas “a confirmar” no son afirmaciones de cumplimiento.
> **Advertencia:** esta lista no constituye aceptación de DPA ni autorización de subcontratación. Debe validarse con el abogado, actualizarse al momento de firmar y notificarse a las clínicas conforme al DPA.

## 1. Cómo leer esta lista

- **Actual / en uso:** el proveedor está conectado a la operación (aunque algún flujo no tenga E2E, como el envío real por Resend o un pago aprobado de Mercado Pago).
- **Previsto / no activado:** el código existe o está planificado, pero el flujo no está habilitado para pacientes reales (p. ej. OpenAI sin API key; Meta/WhatsApp sin app ni integración).
- **Tercero fuera del DPA:** el navegador del usuario contacta a un tercero sin contrato con Chronoa (Web Speech, IPify, Google Fonts). Debe eliminarse, informarse o regularse; no es un “subencargado” de Chronoa.
- **No usar:** evaluado y descartado o condicionado (DeepSeek con datos de salud).
- **Estado DPA:** al corte **no consta DPA/contrato aceptado con ningún proveedor**. “A confirmar” significa que el dueño debe verificar el panel/contrato y archivar evidencia. No afirmar que existe.

## 2. Tabla maestra (a la fecha de corte)

| Proveedor / tercero | Servicio y finalidad | Datos que trata | Rol propuesto | Estado en el producto | Ubicación / transferencia | DPA / garantías al corte | Acción mínima antes de pacientes reales |
|---|---|---|---|---|---|---|---|
| **Supabase** | Base de datos Postgres, Auth, Storage (`patient-images`), Edge Functions, backups | Ficha completa, pacientes, imágenes, citas, settings, `patient_consents`, `voice_usage`, audit logs, tokens de Mercado Pago en `secure_settings` | Encargado de infraestructura; subencargado de la clínica | **Actual / en uso** | Sede EE.UU.; **región del proyecto y subprocesadores: a confirmar** | **No consta**; verificar y aceptar DPA; confirmar plan, backups/PITR, región y lista de subprocesadores | Aceptar DPA; documentar región, plan, backups/PITR y restauración; evaluar transferencia; versionar policies de Storage |
| **Vercel** | Hosting del frontend y entrega de la aplicación | IP, user agent, logs de acceso; bundle estático | Encargado de hosting; subencargado | **Actual / en uso** | EE.UU./global; **a confirmar** | **No consta**; revisar/aceptar DPA | Aceptar DPA; no activar analytics sin aviso; documentar transferencia |
| **Resend** | Correo transaccional, invitaciones, recordatorios y notificaciones de pago | Email del paciente, nombre, clínica, fecha/hora de cita, contenido del correo; logs de entrega; `reminder_log` | Encargado de correo; subencargado | **Actual / en uso**; dominio `chronoasolutions.cl` verificado, sin envío real E2E al corte | EE.UU./global; **región `sa-east-1` reportada para configuración de dominio, a confirmar** | **No consta**; revisar/aceptar DPA y subprocesadores | Aceptar DPA; confirmar datos/región; no activar open/click tracking sin aviso; incluir privacidad y baja; probar envío real |
| **Mercado Pago** | Pasarela de pagos (Checkout Pro, suscripciones, CxC, OAuth) | Datos de pago, email, monto, referencia, posiblemente RUT; tokens OAuth de la clínica | Pasarela; **rol a calificar** (responsable independiente, encargado o corresponsable) | **Actual / en uso**; pagos reales no aprobados E2E al corte | Chile/región; **a confirmar** | **No consta**; revisar contrato, política y rol | Definir rol con el abogado; enlazar su política; no almacenar tarjetas; definir retención de datos financieros |
| **OpenAI** | Transcripción de voz (`gpt-transcribe`) para borradores clínicos editables | Audio del dictado (voz del profesional y, si el micrófono la capta, del paciente) y texto clínico; metadatos de uso (`voice_usage`: duración, modelo, costo estimado; sin audio ni texto) | Subencargado previsto; encargado del proveedor | **Previsto / no activado**: `voice-transcribe` desplegada; sin `OPENAI_API_KEY` → 503; `VITE_VOICE_PROVIDER` no activado | EE.UU.; **región/ZDR a confirmar** | **No consta**; no hay DPA/ZDR/no-entrenamiento acordados. Según informe de voz, la API de transcripción no se usaría para entrenar y sería elegible para ZDR: **verificar contractualmente** | **Bloqueante:** DPA, no-entrenamiento, retención/ZDR, región, análisis de transferencia, DPIA y consentimiento/aviso de voz antes de activar con pacientes reales |
| **Meta / WhatsApp** | Mensajería Cloud API con número propio por clínica; plantillas y webhooks | Teléfono, nombre, mensajes, metadatos, plantillas, estado de entrega | Proveedor de mensajería; rol a calificar | **Previsto / no activado**: sin app, sin App Review, sin integración API; hoy solo `wa.me` manual | EE.UU./global; **a confirmar** | **No consta**; revisar términos/DPA de Meta y de su proveedor de nube | No activar hasta tener DPA/rol definido, opt-in separado, plantillas aprobadas y evaluación de transferencia; el opt-in de Meta no sustituye la base legal chilena |
| **DeepSeek** | LLM/ASR evaluado para bot/voz | Mensajes, prompts, audio/transcripciones | Subencargado evaluado | **No usado / no aprobado** | China, según política citada en el informe de voz; verificar | **No consta**; no usar con datos de salud mientras no haya acuerdo escrito de no entrenamiento, análisis de transferencia y aprobación legal | Mantener fuera de producción con PHI; preferir proveedor con DPA/ZDR/región adecuada |

### Terceros que no son subencargados de Chronoa (pero tratan datos)

| Tercero | Cuándo se contacta | Datos | Estado | Riesgo / acción |
|---|---|---|---|---|
| **Google / Microsoft (Web Speech API)** | Solo si se enciende `VITE_ENABLE_BROWSER_VOICE=true` (piloto). **Apagado por defecto** | Audio del micrófono y transcripción; el navegador puede enviarlos a servidores del proveedor | Código presente como piloto explícito; **no activo** | No hay contrato entre Chronoa y el proveedor del navegador. No usar con datos identificables; si se mantiene el piloto, aviso/consentimiento y no dictar frente a pacientes sin informar. Ver [`04-CONSENTIMIENTO-VOZ-IA.md`](04-CONSENTIMIENTO-VOZ-IA.md) |
| **api.ipify.org** | Consentimientos (firma) y reserva pública: el cliente consulta la IP | IP del paciente/usuario | **Actual** en `PatientConsentTab` y `PublicBooking` | Tercero sin contrato. Ideal: eliminar y capturar IP en el servidor (Edge Function). Si se mantiene, informar y evaluar transferencia |
| **Google Fonts** | Carga de tipografías en `index.html` | IP, user agent del navegador | **Actual** | Tercero sin contrato. Autohospedar las fuentes o informar en la política |
| **Analítica / cookies publicitarias / píxeles** | No encontrados en el código revisado | — | **No usados** al corte | Si se agregan, actualizar política, evaluar consentimiento y minimización; no activar sin revisión |

> **Nota:** GitHub, npm u otros servicios de desarrollo no tratan datos de pacientes en producción y no se listan como subencargados. Si en el futuro se usan para telemetría, logs o IA, deben evaluarse e incorporarse.

## 3. Evaluación de transferencias internacionales — preguntas y evidencia

No se afirma que las transferencias sean lícitas ni que existan garantías adecuadas; esto es un marco de trabajo para el abogado (Ley 19.628 art. 8; Ley 21.719 arts. 14 ter h) y 27-28; verificar el texto vigente).

| Materia | Pregunta | Evidencia a obtener |
|---|---|---|
| País/región | ¿Dónde se almacenan y procesan los datos? ¿Hay centros en Chile/Latinoamérica? | Captura de panel/contrato; región de Supabase, Vercel, Resend, OpenAI; subprocesadores |
| Mecanismo | ¿Adecuación, cláusulas contractuales tipo, normas corporativas, certificación u otra base? ¿O consentimiento expreso para transferencia específica y determinada? | DPA/SCC firmados; anexo de subprocesadores; evaluación legal |
| Datos | ¿Qué categorías salen (salud, imágenes, voz, contacto, pagos)? ¿Se puede minimizar o seudonimizar? | Data map por flujo; decisión de minimización |
| Retención | ¿Cuánto retiene cada proveedor? ¿Se puede configurar retención cero/ZDR en voz? | Contrato/consola; confirmación de OpenAI |
| Información al Titular | ¿Está en la política, con proveedor, país y garantías? | Política v1.1 publicada; aviso de clínica |
| Responsabilidad | ¿Quién responde si el proveedor incumple? ¿Hay DPA y seguro? | Contrato y póliza |
| Cambios | ¿Cómo se notifica un nuevo subencargado o país? | Procedimiento y aviso en el DPA |

**Al corte:** no hay evaluación de transferencia documentada ni contratos aceptados; Supabase/Vercel/Resend/OpenAI/Meta pueden procesar fuera de Chile. **No afirmar “datos 100% en Chile” ni “sin transferencia internacional”.**

## 4. Procedimiento de cambios en la lista

1. El dueño/arquitecto identifica un proveedor nuevo o un cambio de alcance/datos/país.
2. Se revisa rol, datos, finalidad, DPA, subprocesadores, región y garantías; se actualiza el data map y la evaluación de transferencia.
3. El abogado valida si requiere autorización específica del Responsable, aviso, consentimiento o actualización de política/DPIA.
4. Se actualiza esta lista con versión y fecha; se avisa a las clínicas con `[•]` días (a definir) y se permite oposición.
5. Se archiva evidencia (DPA firmado, captura, fecha, versión) y se actualiza `02-SUBENCARGADOS.md` y la política.
6. Si el proveedor no supera la evaluación, no se activa el flujo o se usa una alternativa con garantías.

## 5. Checklist de verificación documental por proveedor (para el dueño)

- [ ] Razón social completa, país y domicilio del proveedor.
- [ ] DPA/contrato vigente firmado o aceptado (fecha, versión, enlace, PDF archivado).
- [ ] Lista de subprocesadores y países; cláusulas de transferencia aplicables.
- [ ] Región de almacenamiento y de procesamiento; configuración de backups y retención.
- [ ] Medidas de seguridad/certificaciones vigentes (SOC 2, ISO, etc.) y su alcance.
- [ ] Para OpenAI: no entrenamiento, ZDR/retención cero, retención de logs, región, tratamiento de audio.
- [ ] Para Meta/WhatsApp: rol, términos, DPA, retención, opt-in, plantillas y proceso de baja.
- [ ] Para Mercado Pago: rol, datos que recibe, política de privacidad, retención, seguridad.
- [ ] Evidencia de la evaluación de transferencia y aprobación del abogado.
- [ ] Fecha de próxima revisión y responsable interno.

## 6. Preguntas para el abogado

1. ¿Cuál es el rol de cada proveedor y de qué forma se documenta (encargado, subencargado, responsable independiente, corresponsable)?
2. ¿Qué proveedores requieren autorización específica del Responsable y cuáles pueden listarse en autorización general?
3. ¿Qué mecanismo de transferencia internacional corresponde exigir y cómo se informa? ¿Se requiere consentimiento expreso para OpenAI/Meta?
4. ¿Cómo se debe tratar a Google/Microsoft Web Speech, IPify y Google Fonts? ¿Deben informarse, eliminarse o contractualizarse?
5. ¿Qué DPA de proveedor es aceptable y cuáles deben negociarse? ¿Qué cláusulas mínimas faltan?
6. ¿Con qué plazo y forma se notifican cambios de subencargados y cómo se ejerce la oposición?
7. ¿Qué evidencia debe conservarse para una due diligence o fiscalización?
