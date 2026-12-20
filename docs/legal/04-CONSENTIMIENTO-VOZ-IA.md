# Aviso y consentimiento de voz e IA — borradores para revisión

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR NI USAR CON PACIENTES SIN REDLINE — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Insumos: `analysis/legal-review-chile-2027.md` §4.7 y §5.4; `docs/REMEDIACION-2026-12-19.md` §37/39/41; `docs/PENDIENTES.md` C1–C4/A3; coordinación con `architect` (corte `main` `27e6158`). Sustituye y actualiza los borradores del informe legal para reflejar el estado real del dictado.
> **No es asesoría legal.** La exigencia de consentimiento del paciente y/o del profesional, su alcance y el texto definitivo deben ser validados por el abogado (preguntas 21–27 del checklist).

## 1. Estado real al 20-12-2026 (importante para redactar)

| Elemento | Estado | Consecuencia para el texto/aviso |
|---|---|---|
| Web Speech API (Chrome/Edge → Google/Microsoft) | **Apagada por defecto** (`VITE_ENABLE_BROWSER_VOICE` off). Permanece como piloto explícito si se enciende el flag | No describirla como el modo vigente. Si se enciende, aplicar el aviso A y no usarla con datos identificables |
| `voice-transcribe` (Edge Function) | **Desplegada**; usa OpenAI `gpt-transcribe` con `language=es`, `mode=verbatim`; JWT, 6 MB/90 s, magic bytes, cuota 500 min/usuario/30 días, kill switch; **sin `OPENAI_API_KEY` responde 503** `voice_not_configured` | El modo previsto es proveedor contratado. **No está activo** (`VITE_VOICE_PROVIDER` no activado) |
| Retención de audio/texto | El código no registra audio ni texto; `voice_usage` guarda `user_id`, `request_id`, duración, proveedor/modelo, estado y costo estimado. **No hay acuerdo ZDR/no-entrenamiento firmado** | La frase “no se almacena en Chronoa” es compatible con el diseño; **no afirmar** que el proveedor no retiene ni entrena hasta verificar contrato |
| Finalidad | Borrador editable; nunca guarda solo; el profesional revisa y decide. No hay limpieza con LLM (`mode=clean` no existe), no hay dictado ambiental | No presentar como IA diagnóstica ni autónoma; describir como transcripción literal/dictado asistido |
| Superficies | Evolución, nota de pieza (`tooth_note`), Anamnesis (varios campos), indicaciones de Receta | El aviso debe cubrir todas; el micrófono puede captar voz del paciente si se dicta delante de él |
| Consentimiento de voz/aviso | **No existe** en la ficha ni en el flujo | **Bloqueante** antes de activar con pacientes reales |
| DPA/transferencia con OpenAI | **No consta** | **Bloqueante**; ver [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md) |

**Regla operativa:** mientras no se cumpla el gate de la sección 6, el dictado debe permanecer apagado para pacientes reales. Este documento no autoriza activarlo.

## 2. Qué se pide al abogado que defina

1. ¿Se requiere consentimiento **del paciente** para que el dentista dicte notas durante la atención? ¿Basta aviso? ¿Cambia si el micrófono capta voz del paciente?
2. ¿Se requiere consentimiento o solo aviso al **profesional** cuya voz se procesa (trabajador/contratista)? ¿Quién es el responsable de esa relación?
3. ¿Es la voz un dato biométrico en este uso? (El diseño es transcripción literal, no identificación biométrica; confirmar art. 16 ter Ley 21.719.)
4. ¿Qué condiciones contractuales del proveedor (DPA, no-entrenamiento, retención cero/ZDR, región, subprocesadores) son exigibles antes de activar?
5. ¿Cómo se documenta la negativa del paciente sin afectar la atención? ¿Cómo se registra la revocación?
6. ¿Cómo se trata la voz de **menores** y de pacientes con apoyos? (Ver [`08-MENORES.md`](08-MENORES.md).)
7. ¿Qué aviso de IA se requiere para el asistente virtual (bot) y para una eventual limpieza con LLM? (Hoy no existen.)
8. ¿Qué textos de microcopy y qué evidencia de registro son suficientes?

## 3. Textos propuestos

### A. Aviso just-in-time para Web Speech API (solo si se mantiene el piloto; NO recomendado para datos identificables)

> **Dictado por voz (borrador).** Al activar el micrófono, el navegador envía el audio a su servicio de reconocimiento (en Chrome/Edge, Google/Microsoft) para convertirlo en texto. Chronoa no recibe el audio del micrófono directamente ni lo almacena; el texto se inserta como borrador editable y solo se guarda si usted lo confirma. El dictado puede contener datos de salud; no dicte en salas de espera ni frente a pacientes sin informarles. La transcripción puede contener errores; revísela antes de guardar. Esta función es un piloto y no está destinada a grabación ambiental. [Más información.]

**Notas:** el aviso debe mostrarse antes de activar el micrófono y registrarse la aceptación si el abogado lo exige. No usar con datos identificables. Este texto no describe el modo `voice-transcribe`.

### B. Aviso y consentimiento de voz con proveedor contratado (OpenAI u otro finalmente aprobado) — versión paciente

> **Consentimiento para dictado asistido por voz**
>
> El dentista tratante puede usar un sistema de dictado por voz para registrar la atención. Mientras lo activa, su voz se convierte en texto mediante **[proveedor, p. ej. OpenAI]**, que procesa el audio solo para transcribirlo, en **[país/región]**, **[sin almacenarlo / por X tiempo]** y **[sin usarlo para entrenar modelos — completar solo si el contrato lo confirma]**. El resultado se muestra al dentista como borrador editable; el dentista revisa, corrige y decide qué se guarda en la ficha. El sistema no diagnostica ni decide tratamientos.
>
> Puedo aceptar o negarme. Negarme no afecta mi atención ni su calidad; el dentista registrará la atención por escrito. Puedo revocar este consentimiento en cualquier momento, sin efecto retroactivo sobre lo ya registrado. La transcripción que se incorpore a la ficha se conserva por el plazo legal de la ficha (al menos 15 años desde el último ingreso de información). Para ejercer derechos o hacer consultas: **[clínica, correo]**.
>
> Paciente / representante: ______________________ RUT: ______________ Fecha y hora: ______________
> Profesional: ______________________ Versión del aviso: ______ Firma / registro: ______
>
> **[Si el micrófono puede captar voz del paciente]** Se le informó que el micrófono puede captar su voz mientras el profesional dicta; puede pedir que se detenga en cualquier momento.
>
> **[Si en el futuro se usara grabación ambiental — hoy NO existe]** Se grabará la consulta completa con indicador visible y posibilidad de pausa; se requiere consentimiento específico separado, retención y DPIA. [No incluir esta cláusula si no aplica.]

**Notas para el abogado:** (i) sustituir `[proveedor]`, país y condiciones solo cuando el contrato esté firmado y verificado; (ii) si el micrófono no capta voz del paciente, evaluar si basta aviso; (iii) si se exige consentimiento escrito, registrar versión, texto, firma y sello de servidor; (iv) para menores, ver sección 7; (v) no incluir “grabación ambiental” si no se usará.

### C. Aviso al profesional / usuario de la clínica (voz del dentista)

> **Dictado por voz — aviso para profesionales.** Cuando usted activa el dictado, su voz se convierte en texto mediante **[proveedor]** para generar un borrador editable de la ficha. El audio se envía a **[país/región]** y **[no se almacena por Chronoa / se rige por las condiciones del proveedor: completar]**. No use el dictado en salas de espera ni para conversaciones ajenas a la atención. El borrador puede contener errores y debe revisarlo antes de guardar. Su voz es un dato personal tratado para esta finalidad; para consultas sobre sus datos, escriba a **[correo]**.

**Notas:** validar si constituye aviso suficiente para el profesional; complementar con cláusula de confidencialidad/contrato laboral o de prestación de servicios. No afirmar “no se graba nada” sin verificar al proveedor; “Chronoa no almacena el audio” es correcto respecto del diseño actual.

### D. Aviso de IA / asistente virtual (para el bot futuro de WhatsApp; hoy no existe)

> Hola, soy el asistente virtual de **[Clínica]**. Puedo ayudarte a agendar, confirmar o reprogramar tu cita. Atiendo consultas administrativas; no doy diagnósticos ni indicaciones clínicas. Si tienes una urgencia o síntomas, escribe **HABLAR CON UNA PERSONA** o llama al **[teléfono]**. Tus datos se tratan según **[política]**. Puedes escribir **BAJA** para no recibir más mensajes.

**Nota de transparencia de IA (donde corresponda):** si el bot usa un modelo de lenguaje o si se incorpora limpieza/estructuración de notas con IA, debe indicarse de forma clara que se trata de un sistema automatizado/de apoyo, su proveedor, sus límites, la revisión humana obligatoria, la posibilidad de explicación/revisión cuando una decisión afecte significativamente (art. 8 bis Ley 21.719) y el canal para hablar con una persona. Hoy **no** hay bot ni limpieza con LLM; el dictado es ASR + transcripción literal.

### E. Microcopy en la app

- “Dictar borrador” / “Detener grabación” / “Detener dictado”; “Borrador por voz: revisa y edita antes de guardar”.
- “Transcripción: …” en lugar de “IA Escuchó: …” si no hay IA generativa. (Hoy el toast usa “IA Escuchó”; se recomienda cambiarlo.)
- “No se guarda solo. El audio no se almacena en Chronoa.” [Solo si se verifica que el proveedor no retiene y que el diseño no lo guarda.]
- “Puedes negarte al dictado; la atención se registra por escrito.”
- “No uses el dictado en salas de espera ni para conversaciones ajenas a la atención.”
- “Máximo 90 segundos por dictado.” [Dato del límite actual; confirmar si se muestra.]
- “El dictado no diagnostica ni decide tratamientos; revisa la transcripción antes de guardarla.”

### F. Aviso para el paciente cuando el profesional dicta delante de él

> Durante su atención, su dentista puede usar dictado por voz para registrar notas. Su voz podría ser captada por el micrófono mientras el dictado esté activo. Puede pedir que se detenga en cualquier momento y negarse a que se use el dictado; la atención se registrará por escrito y no se verá afectada. La transcripción se revisa y solo se guarda si el profesional lo decide.

**Nota:** validar si este aviso basta o si el abogado exige consentimiento específico del paciente (pregunta 22). En caso de duda, obtener consentimiento.

## 4. Registro y evidencia propuestos

| Campo | Descripción | ¿Existe hoy? |
|---|---|---|
| `patient_id`, `admin_email`, clínica | Vínculo al paciente y a la clínica | No para voz |
| `professional_email` / `professional_name` | Profesional que dicta | No |
| Tipo de consentimiento | `voz_dictado_paciente`, `aviso_profesional`, `voz_menor_representante` | No |
| Versión del texto y hash | Versión y hash del aviso/consentimiento | No |
| Proveedor, modelo, país/región | OpenAI/`gpt-transcribe`/región verificada | Parcial en `voice_usage` (sin paciente) |
| Fecha/hora del servidor, IP, user agent | Evidencia | No para voz |
| Estado y revocación | vigente / revocado; fecha, canal, quién | No |
| Negativa | Constancia de que se negó y se registró por escrito | No |
| Texto exacto aceptado | Snapshot | No |

**Recomendación:** extender el modelo de `patient_consents` (o crear una tabla análoga append-only) para voz y para el representante de menores; no guardar audio en la evidencia. Ver brechas de `patient_consents` en [`08-MENORES.md`](08-MENORES.md) y coordinación de imágenes en [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md).

## 5. Flujo propuesto antes de activar el dictado con un paciente

1. La clínica revisa y acepta el aviso/consentimiento de voz y el DPA; el proveedor tiene DPA/ZDR/no-entrenamiento verificados.
2. El profesional explica al paciente, muestra el aviso y registra consentimiento (o negativa) en la ficha antes de dictar. Para menores, firma el representante.
3. El profesional activa el micrófono; la app muestra “Borrador por voz” y el proveedor/país.
4. El audio se transcribe; el texto se inserta como borrador editable. No se guarda solo.
5. El profesional revisa; si acepta, el texto pasa a la ficha (con el plazo de conservación de esta). Si no, se descarta.
6. El audio no se registra en logs; `voice_usage` solo conserva métricas sin contenido clínico.
7. La negativa o revocación se registra; cesan los usos futuros; no afecta la atención.

## 6. Gate de activación — checklist bloqueante

- [ ] DPA con OpenAI (o proveedor final) firmado/aceptado y archivado.
- [ ] Confirmación contractual de no entrenamiento, ZDR/retención cero o plazo mínimo, región y subprocesadores.
- [ ] Evaluación de transferencia internacional aprobada por abogado.
- [ ] DPIA de voz/transcripción documentada y aprobada.
- [ ] Aviso y consentimiento revisados por abogado, versionados y publicados.
- [ ] Registro de consentimiento de voz en la ficha (tabla append-only o equivalente) y flujo de revocación.
- [ ] Flag por clínica / activación controlada; kill switch probado; cuota y límites revisados.
- [ ] Sin logs de audio ni de texto clínico; verificado en código y en producción.
- [ ] Prueba E2E con micrófono real, superficie y errores; no guardar solo.
- [ ] Textos de UI sin “IA diagnóstica” ni promesas de precisión; “IA Escuchó” reemplazado.
- [ ] Menores: consentimiento del representante y campos implementados.
- [ ] No dictado ambiental; no dictado en salas de espera.

**Al corte, varios de estos ítems no están completos** (DPA, ZDR, consentimiento, DPIA, registro, E2E). Por tanto, **no activar `VITE_VOICE_PROVIDER=openai` ni `VITE_ENABLE_BROWSER_VOICE=true` con pacientes reales**.

## 7. Menores y personas con apoyos

- Para menores de 14 años y para datos sensibles de adolescentes menores de 16, el consentimiento lo da el representante legal; se oirá al niño, niña o adolescente según su edad y madurez (Ley 21.719 art. 16 quáter; ver [`08-MENORES.md`](08-MENORES.md)).
- Registrar identidad y relación del representante; hoy `patient_consents` no tiene esos campos.
- No usar marketing ni dictado con fines publicitarios en menores.
- Para personas con discapacidad, considerar apoyos y formatos accesibles; validar con el abogado.

## 8. Preguntas abiertas (resumen)

1. ¿Consentimiento del paciente, del profesional, de ambos, o aviso?
2. ¿Voz como dato biométrico? ¿Cambia si no hay identificación?
3. ¿Qué condiciones del proveedor habilitan el uso y cómo se acreditan?
4. ¿Web Speech puede seguir disponible en piloto? ¿Con qué límites?
5. ¿Cómo se documenta negativa/revocación y cómo se refleja en la ficha?
6. ¿Se requiere aviso de IA para transcripción literal? ¿Y para un futuro LLM/bot?
7. ¿Qué aviso debe ver el paciente cuando su voz puede ser captada?
8. ¿Qué evidencia y retención aplican a consentimientos de voz?
