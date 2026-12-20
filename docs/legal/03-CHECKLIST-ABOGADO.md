# Checklist de 53 preguntas para el abogado — Chronoa Solutions

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Preguntas adaptadas de `analysis/legal-review-chile-2027.md` §6 (53 preguntas), actualizadas con el estado del repo al corte (`main` `27e6158`; `patient_consents` append-only, opt-in/baja, `voice-transcribe` desplegada sin activar, Web Speech apagado). **Prioridad** es una sugerencia de trabajo (P0 = antes de pacientes reales/soft launch; P1 = antes de escalar o del 15-10-2027), no una calificación jurídica.
> **Cómo usarla:** llevar a la reunión junto a `00-RESUMEN-PARA-ABOGADO.md`; marcar la respuesta y la decisión en las columnas en blanco o en el registro final. Las respuestas del abogado son las que prevalecen sobre cualquier propuesta de este paquete.

## 0. Material a llevar a la reunión

- Este paquete (`docs/legal/`) y el informe `analysis/legal-review-chile-2027.md`.
- Código/textos relevantes: `PrivacyPolicy.jsx`, `LegalText.jsx`, `PatientConsentTab.jsx`, `constants.js`, `consent.js`, `communicationPrefs.js`, `imagePrivacy.js`, `uploadHandlers.js`, `DSDTab.jsx`, `DSDStudio.jsx`, `PublicBooking.jsx`, `CRMView.jsx`, `send-reminders/index.ts`, `communication-unsubscribe`, `voice-transcribe/index.ts`, `DraftDictationButton.jsx`, `useVoiceAssistant.js`; migración `20261220150000_patient_consents_registry.sql`.
- `docs/PENDIENTES.md` (20-12-2026), `docs/REMEDIACION-2026-12-19.md` §37/50/51; informes de voz, WhatsApp, bot y DSD.
- Datos que el dueño debe llevar: razón social/RUT/domicilio/representante de Chronoa; región/plan/backups de Supabase; DPA/contratos vigentes de proveedores; ROPA, DPIA, política de seguridad, respaldo, accesos y retención si existen; lista de imágenes en landing y su origen; decisión sobre voz y WhatsApp en enero; usos propios de Chronoa; estado de art. 10 bis.

## 6.1 Alcance, roles y calificación

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 1 | P0 | ¿Chronoa es **encargada** en todos los tratamientos de datos de pacientes, o en algún flujo (analítica propia, mejora de modelos, marketing, soporte, DSD, bot) pasa a ser **responsable** o **corresponsable**? ¿Cómo debe redactarse el DPA? | |
| 2 | P0 | ¿La clínica o Chronoa debe obtener el consentimiento y entregar la información al paciente? ¿Cómo se reparten los deberes de transparencia y de respuesta a derechos? | |
| 3 | P0 | ¿El servicio cae en el ámbito del **art. 10 bis de la Ley 20.584** (acreditación de plataformas tecnológicas de salud digital y de las que almacenan/tratan datos personales)? ¿Qué reglamento/norma técnica aplica, cuál es el plazo y qué autoridad acredita? ¿Aplica también el art. 13 (interoperabilidad) a la ficha que soporta Chronoa? Ver memorando [`09-ART-10-BIS-PREGUNTA-ABIERTA.md`](09-ART-10-BIS-PREGUNTA-ABIERTA.md). | |
| 4 | P0 | ¿Qué calificación tienen las **imágenes faciales** y las **simulaciones DSD** bajo la Ley 19.628 actual y bajo la Ley 21.719? ¿Son datos sensibles, biométricos o ambos? ¿Cambia si no se usa identificación biométrica? (Hoy no se usa reconocimiento facial; ver [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md).) | |
| 5 | P1 | ¿La Ley 19.496 (consumidor) aplica a la relación con clínicas/dentistas (B2B) y a la landing? ¿Qué riesgos hay por “grado bancario”, “propiedad absoluta”, “gratis”, “IA”, precios y promesas de resultados? (Ver [`12-TERMINOS-REDLINE.md`](12-TERMINOS-REDLINE.md).) | |

## 6.2 Política de privacidad y transparencia

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 6 | P0 | ¿La estructura de **dos capas** (política de plataforma + aviso de clínica para pacientes) es la correcta? ¿Quién debe publicar cada una, dónde y con qué aceptación? ¿Basta enlazar la política en la reserva o se requiere un aviso resumido antes del checkbox? | |
| 7 | P0 | ¿La tabla de finalidades/bases de §3 de la política v1.1 es defendible? En particular: ¿qué base tienen los recordatorios operativos (consentimiento, ejecución del contrato, obligación legal, interés legítimo)? ¿Y la gestión de pagos, la seguridad, el soporte y la mejora del producto? | |
| 8 | P1 | ¿Qué **plazos de retención** recomienda para leads, reservas no convertidas, correos/recordatorios, logs, mensajes de WhatsApp, audios de voz, transcripciones, consentimientos, backups y datos de usuarios? ¿Qué debe decir exactamente la política? (Ver propuesta en [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md).) | |
| 9 | P1 | ¿Cómo se debe redactar “no vendemos ni cedemos” para que sea coherente con los encargados, autoridades, tribunales y una eventual reestructuración/venta de Chronoa? ¿Se requiere consentimiento para la cesión en una venta? | |
| 10 | P2 | ¿Qué debe decir la política sobre **cookies/analytics** si no hay analítica? ¿Basta un aviso de almacenamiento local? ¿Se requiere banner si se agrega Google Analytics/PostHog/Sentry? ¿Y para Google Fonts/IPify? (Hoy se usa IPify en consentimiento y reserva, y Google Fonts en `index.html`.) | |
| 11 | P1 | ¿Cómo debe individualizarse a Chronoa (razón social, RUT, domicilio, representante, correo) y al encargado de prevención/delegado de datos? ¿Es recomendable designar un DPO externo desde enero, aunque no sea obligatorio? | |

## 6.3 Consentimiento informado y evidencia

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 12 | P1 | ¿Las plantillas actuales (`constants.js:88-119`) cumplen el estándar de información del art. 10 Ley 20.584 y del art. 1 del Decreto 31/2012? ¿Qué campos mínimos deben tener por procedimiento (diagnóstico, alternativas, riesgos, beneficios, pronóstico, costos, pieza, profesional, lugar, fecha)? | |
| 13 | P1 | ¿El consentimiento debe ser firmado también por el **profesional tratante** o basta la identificación/atestación? ¿Cómo se acredita que la información fue efectivamente entregada y las preguntas respondidas? | |
| 14 | P0 | ¿Qué valor probatorio tiene hoy la firma en pantalla + hash SHA-256 en cliente + IP + user agent + copia append-only con sello `signed_at` del servidor? ¿Es suficiente para Ley 19.799 art. 3 y 5? ¿Se recomienda firma electrónica avanzada, fechado electrónico, proveedor de confianza o sello de servidor? ¿Puede usarse un OTP/email al paciente? | |
| 15 | P0 | ¿Qué se requiere para que el registro sea **append-only** y resista impugnación? ¿Basta la tabla `patient_consents` con RLS y sello de servidor (ya implementada) o se necesita un tercero de confianza? ¿Cómo se conserva la evidencia (15 años) y cómo se exporta al paciente? La RLS actual no permite `SELECT` directo a la clínica; solo `service_role` lee. | |
| 16 | P0 | ¿El consentimiento de imágenes actual cubre DSD, radiografías, DICOM, STL y usos de planificación? ¿Debe ser uno por finalidad? ¿Cómo se redacta la revocación sin prometer eliminación de lo que la ley obliga a conservar? Ver plantilla revisada en [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md). | |
| 17 | P1 | ¿Qué hacer con las **imágenes antiguas** sin consentimiento específico que siguen en la ficha? ¿Se pueden conservar como parte de la ficha? ¿Se debe pedir reconsentimiento, bloquear usos no clínicos o eliminarlas si no son necesarias? ¿Riesgo de destruir prueba clínica? | |
| 18 | P0 | ¿Cómo se deben tratar los **menores**: edad para consentir, tutor, audiencia/assent, imágenes, voz, marketing y reserva? ¿Qué cambia entre la Ley 20.584 actual y la 21.719? Ver [`08-MENORES.md`](08-MENORES.md). | |
| 19 | P0 | ¿El “Consentimiento de Atención a Menor de Edad” actual es suficiente? ¿Debe firmar el paciente adolescente además del tutor? ¿Cómo se registra la identidad del representante? (Hoy el registro no tiene campos de representante y `signed_by` toma el nombre del paciente.) | |
| 20 | P1 | ¿Qué procedimiento y texto se requieren para **revocación** de consentimiento y oposición, y cómo se refleja en la ficha y en los usos futuros? | |

## 6.4 Voz, IA y datos sensibles

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 21 | P0 | ¿El dictado por voz del dentista requiere consentimiento del **paciente**? ¿Y de la voz del propio profesional (como trabajador/contratista)? ¿Qué aviso debe recibir? | |
| 22 | P0 | Si el micrófono capta la voz del paciente, ¿se requiere consentimiento específico? ¿Se considera dato biométrico o solo dato de salud/voz? ¿Cambia si se usa para identificación? | |
| 23 | P0 | ¿Podemos usar la **Web Speech API** actual con pacientes reales? ¿Bajo qué condiciones (solo piloto, solo datos no identificables, consentimiento, aviso)? ¿Se requiere desactivarla hasta tener proveedor con DPA? **Estado:** apagada por defecto (`VITE_ENABLE_BROWSER_VOICE` off); `voice-transcribe` con OpenAI está desplegada pero sin key (503) y `VITE_VOICE_PROVIDER` no activado. | |
| 24 | P0 | Si migramos a **OpenAI** (`gpt-transcribe`/LLM): ¿qué DPA, cláusulas de no entrenamiento/ZDR, regiones, retención, transferencia y consentimiento se requieren? ¿Es suficiente el estándar del proveedor o se requiere consentimiento expreso del titular para la transferencia? **No hay acuerdo/ZDR confirmado al corte.** | |
| 25 | P0 | ¿Se puede usar **DeepSeek** para el bot o la voz con datos de salud? Si no, ¿qué condiciones mínimas (acuerdo escrito de no entrenamiento, datos seudonimizados, evaluación de transferencia, DPIA, consentimiento)? ¿Hay alternativa preferida? (DeepSeek está evaluado, no integrado.) | |
| 26 | P1 | ¿El bot puede confirmar/reprogramar/cancelar citas o responder consultas administrativas sin ser “decisión automatizada” del art. 8 bis? ¿Qué decisiones exigirían explicación/intervención humana? ¿Qué debe decir el primer mensaje? | |
| 27 | P1 | ¿El dictado de notas o la limpieza con LLM requiere aviso de IA? ¿Cómo se evita que la salida del modelo se aplique automáticamente o invente hallazgos? ¿Qué responsabilidad civil hay si un error causa daño? (Hoy `voice-transcribe` solo hace transcripción literal, `mode=verbatim`; no hay limpieza con LLM.) | |

## 6.5 WhatsApp, marketing y comunicaciones

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 28 | P0 | ¿Qué base de licitud y qué opt-in se requieren para **recordatorios operativos** por email/WhatsApp? ¿Basta el consentimiento del paciente al agendar o se requiere checkbox separado? ¿Y para pacientes antiguos? (Hoy `emailReminders` está `false` por defecto y `send-reminders` falla cerrado.) | |
| 29 | P0 | ¿Qué opt-in se requiere para **recall/marketing**? ¿Puede obtenerse en la ficha, en la reserva o solo después de la atención? ¿Puede condicionarse a un descuento o promoción? ¿Qué límites de frecuencia/horario recomienda? (Hoy `marketingEmail`/`marketingWhatsApp` son toggles separados, `false` por defecto.) | |
| 30 | P0 | ¿Cómo se implementa y documenta la **baja** (“BAJA”, “STOP”, etc.)? ¿Basta registrarlo en la ficha o se requiere bloqueo técnico? ¿La baja de marketing permite seguir enviando recordatorios operativos? ¿Qué texto debe informarlo? (Hoy el link de email desactiva email y marketingEmail; no toca WhatsApp; la baja queda en el JSON del paciente, no en tabla append-only.) | |
| 31 | P1 | ¿Qué exigen exactamente la Ley 19.496 art. 28 B y el proyecto “No Molestar” si se promulga? ¿Hay riesgo de sanción si se envía marketing por WhatsApp sin opt-in antes de que el proyecto sea ley? ¿Cómo monitorearlo? | |
| 32 | P1 | ¿Cuál es el rol de **Meta/WhatsApp** (encargado, responsable independiente, corresponsable)? ¿Qué DPA/términos hay que aceptar y qué datos retiene Meta? ¿Cómo se documenta la transferencia? (Hoy no hay app ni integración API; solo `wa.me` manual.) | |
| 33 | P1 | ¿Se pueden importar contactos/historial de WhatsApp Business (Coexistence) a Chronoa? ¿Con qué consentimiento, finalidad y retención? ¿Se puede usar la lista de contactos para recall? | |
| 34 | P1 | ¿Qué controles se requieren para que las plantillas/notificaciones no revelen diagnóstico, tratamiento o presupuesto en la pantalla bloqueada? ¿Basta nombre, clínica, fecha y hora? | |

## 6.6 Derechos, retención y ciclo de vida

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 35 | P1 | ¿La retención de 15 años corre desde la **última atención** o desde el **último ingreso de información**? ¿Qué dice la práctica de la Superintendencia? ¿Qué ocurre con imágenes, consentimientos, logs de acceso, transcripciones y mensajes? (El informe cita D41 art. 11: último ingreso de información.) | |
| 36 | P0 | ¿Cómo se armoniza la **supresión** del art. 7 de la 21.719 (y del art. 12 de la 19.628) con la obligación de conservar la ficha? ¿Basta bloquear y limitar usos? ¿Cómo se responde al titular que pide borrar imágenes que forman parte de la ficha? | |
| 37 | P0 | ¿Cuál es el procedimiento de **ARCO/ARSOP** que debe publicarse: formulario, identificación, representante, plazos, prórroga, bloqueo, respuesta, reclamación, registro? ¿Cómo se coordina clínica/Chronoa cuando el titular escribe a cualquiera de los dos? Ver [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md). | |
| 38 | P1 | ¿Qué debe hacer Chronoa ante una solicitud de **portabilidad** de la ficha? ¿Basta PDF/Excel o se requiere formato estructurado (JSON/CSV/FHIR)? ¿Cómo se cumple el art. 13 Ley 20.584 (copia estructurada)? | |
| 39 | P1 | ¿Cómo se debe documentar la **eliminación** a los 15 años (acta, notario, hash, respaldos)? ¿La obligación es de la clínica o también de Chronoa como encargada? ¿Qué soporte debe proveer el software? (Hoy no hay job, acta ni bloqueo de hard-delete.) | |
| 40 | P0 | ¿Qué procedimiento de **incidentes/brechas** se requiere, con qué plazos y a quién se notifica? ¿Qué debe decir el DPA? ¿Hay obligación de notificar a todos los titulares de datos de salud? Ver [`07-INCIDENTES.md`](07-INCIDENTES.md). | |

## 6.7 Encargados, transferencias, seguridad y gobernanza

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 41 | P0 | ¿Qué DPA se requiere con cada clínica, Supabase, Vercel, Resend, Mercado Pago, OpenAI, Meta y DeepSeek? ¿Basta el DPA del proveedor o se requiere contrato adicional? ¿Qué cláusulas mínimas debe contener el DPA de Chronoa? Ver [`01-DPA-BORRADOR.md`](01-DPA-BORRADOR.md) y [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md). | |
| 42 | P0 | ¿Las transferencias a EE.UU. (Supabase, Vercel, Resend, OpenAI, Meta) y China (DeepSeek) son lícitas bajo 19.628 y bajo 21.719? ¿Se requiere consentimiento expreso, cláusulas contractuales, evaluación de adecuación o alguna autorización? ¿Cómo se informa en la política? | |
| 43 | P1 | ¿Qué **DPIA** se requiere y para qué tratamientos (ficha, imágenes, voz, WhatsApp/bot, DSD, analítica)? ¿Debe hacerla cada clínica o Chronoa? ¿Cómo se reparte la responsabilidad? ¿Qué metodología y aprobación recomienda? | |
| 44 | P1 | ¿Se requiere **delegado de protección de datos/encargado de prevención**? ¿Obligatorio para Chronoa o las clínicas? ¿Conviene un modelo de prevención de infracciones (arts. 48-49) y desde cuándo? | |
| 45 | P1 | ¿Qué medidas de seguridad y evidencia debe poder demostrar Chronoa (MFA, cifrado de campos, gestión de secretos, backups, PITR, registro de accesos, pruebas, respuesta a incidentes)? ¿El nivel actual de Supabase/Vercel/Resend es suficiente o se requiere cifrado de campos/KMS? (Hoy no hay backup/PITR ni restauración verificados; no hay cifrado de campos en servidor.) | |
| 46 | P1 | ¿Cómo se debe documentar el **registro de actividades de tratamiento** (ROPA), la lista de subencargados y la matriz de accesos? ¿Quién es el dueño interno de esa documentación? | |
| 47 | P1 | ¿Qué responsabilidad civil/administrativa tiene Chronoa si una clínica incumple (p. ej. envía marketing sin opt-in) o si un proveedor filtra datos? ¿Cómo se limita en el contrato sin vulnerar normas imperativas? | |
| 48 | P1 | ¿Se necesita seguro de responsabilidad civil/cyber para el soft launch? ¿Qué coberturas y exclusiones revisar? | |

## 6.8 Términos, publicidad y salida al mercado

| # | P | Pregunta | Respuesta / decisión del abogado |
|---|---|---|---|
| 49 | P1 | ¿Puede revisar y firmar el redline de `LegalText.jsx` (propiedad, seguridad, limitación de responsabilidad, ley aplicable, solución de controversias, terminación, devolución de datos)? ¿Qué cláusulas son nulas o riesgosas? Ver [`12-TERMINOS-REDLINE.md`](12-TERMINOS-REDLINE.md). | |
| 50 | P1 | ¿Qué afirmaciones están prohibidas en landing/ventas y cuáles son defendibles? (Ver §8.3 del informe legal.) ¿“Grado bancario”, “propiedad absoluta”, “IA”, “Verificado”, “producto vendible legalmente”, “100% seguro” son publicidad engañosa? | |
| 51 | P1 | ¿Qué se debe corregir en `docs/PENDIENTES.md` y en los argumentarios para no afirmar cumplimiento no verificado? | |
| 52 | P0 | ¿Qué **go/no-go legal** recomienda para: (a) piloto interno sin pacientes reales; (b) soft launch con 10 dentistas; (c) uso con pacientes reales y datos identificables; (d) activación de voz con proveedor; (e) activación de WhatsApp/bot; (f) venta a clínicas más grandes? ¿Qué firmas/controles deben estar antes de cada hito? | |
| 53 | P1 | ¿Qué documentación y evidencias debe tener Chronoa lista para una due diligence o para una fiscalización de la Agencia/Superintendencia de Salud? | |

## 7. Entregables que se piden al abogado

- Dictamen de alcance y roles (clínica/Chronoa/proveedores), con recomendación de redacción del DPA.
- Redline de Política de Privacidad v1.1, Términos y Condiciones, aviso de reserva y consentimientos (voz, imágenes/DSD, menores, comunicación).
- DPA modelo y anexo de subencargados revisados; cláusulas de transferencia; indicación de qué DPA de proveedores aceptar y cuáles negociar.
- Opinión escrita sobre art. 10 bis e interoperabilidad (Ley 20.584), con hoja de ruta.
- Opinión sobre voz/IA y WhatsApp/bot; umbrales de consentimiento y avisos.
- Guía de retención y procedimiento ARCO/ARSOP; protocolo de incidentes y plazos.
- Revisión de DPIA y de modelo de gobernanza (DPO/delegado/prevención).
- Minuta go/no-go por hito y lista de afirmaciones permitidas/prohibidas.
- Lista de evidencia documental para due diligence/fiscalización.

## 8. Registro de la sesión (completar a mano)

| Campo | Detalle |
|---|---|
| Fecha y hora de la reunión | |
| Abogado/a (nombre, firma, contacto) | |
| Participantes Chronoa | |
| Documentos entregados | |
| Preguntas respondidas (N°) | |
| Preguntas pendientes (N°) | |
| Decisiones adoptadas | |
| Redlines recibidos (fecha) | |
| Próxima revisión | |
| Observaciones | |

## 9. Cierre

Las 53 preguntas cubren el alcance del informe legal. Ninguna respuesta de este documento debe interpretarse como asesoría legal. Las propuestas de texto asociadas están marcadas como borrador y requieren redline antes de publicarse o firmarse. La revisión del abogado debe quedar documentada por escrito, con versión y fecha, y archivada junto al DPA firmado.
