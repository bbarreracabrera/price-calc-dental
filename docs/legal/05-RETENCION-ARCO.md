# Retención, conservación y derechos ARCO/ARSOP — borradores para revisión

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Insumos: `analysis/legal-review-chile-2027.md` §3.3, §5.7, §8.1; `docs/REMEDIACION-2026-12-19.md` §37/50/51; `docs/PENDIENTES.md` A4 y coordinación con `architect` (`main` `27e6158`). Los plazos marcados **[propuesta]** no son plazos legales: deben ser validados por el abogado. Las obligaciones de conservación de la ficha prevalecen sobre la minimización.
> **Estado al corte:** no existe job/calendario de retención implementado, ni bloqueo de hard-delete, ni acta de eliminación, ni procedimiento ARCO/ARSOP publicado, ni registro de solicitudes, ni portabilidad estructurada. Este documento es el diseño propuesto, no una descripción de lo implementado.

---

# Parte I — Retención y conservación

## 1. Regla legal de base (según informe legal; verificar texto oficial)

- **Ficha clínica:** conservación mínima de **15 años desde el último ingreso de información** (Ley 20.584 art. 13; Decreto 41/2012 art. 11). No es “desde la última atención”. No destruir antes del plazo; puede conservarse más si es necesario para la atención o defensa de derechos.
- **Ficha = dato sensible** (Ley 20.584 art. 12; Decreto 41/2012 art. 2). Incluye identificación y contacto del paciente, anamnesis, odontograma/periodontograma, evoluciones, prescripciones, certificados, presupuestos clínicos, consentimientos y rechazos (Decreto 41/2012 art. 6).
- **Eliminación al término del plazo:** mediante acta; para prestadores privados, **acta protocolizada ante notario** (Decreto 41/2012 art. 12). El soporte técnico para listar fichas, generar acta/hash y coordinar la notaría no existe aún.
- **Respaldos:** el prestador debe mantener respaldo y medidas de seguridad (Decreto 41/2012 art. 8); la obligación de conservación se proyecta a los respaldos hasta su rotación documentada.
- La conservación es responsabilidad del **prestador/clínica**; Chronoa, como encargada, debe facilitarla y no borrar por su cuenta. La eliminación anticipada de la ficha está prohibida.
- **Ley 21.719 (desde 15-10-2027):** añade derechos de supresión, oposición, portabilidad y bloqueo, y deberes de limitación de plazo; debe armonizarse con la conservación legal. Validar con el abogado.

## 2. Calendario de retención propuesto (a validar fila por fila)

| Categoría | Retención propuesta | Fundamento / nota | Estado técnico al corte |
|---|---|---|---|
| Ficha clínica: anamnesis, odontograma, periodontograma, evoluciones, recetas, presupuestos clínicos, certificados, consentimientos y rechazos | **Al menos 15 años desde el último ingreso de información** | Ley 20.584 art. 13; D41 art. 11. No borrar antes; puede ser mayor por defensa de derechos | Sin job ni bloqueo de borrado; hay hard-deletes en flujos activos |
| Imágenes clínicas, radiografías, DICOM, STL, DSD que forman parte de la ficha | **Al mismo plazo de la ficha** | Ley 20.584 art. 12; D41 art. 11. Imágenes opcionales no necesarias podrían eliminarse antes; definir | Borrado real en Storage con auditoría para flujo de imágenes; gate cliente; imágenes legacy |
| Datos de identificación y contacto del paciente | **Al mismo plazo de la ficha** | Forman parte de la ficha (D41 art. 6 a); no prometer borrarlos a solicitud | Sin control específico |
| Consentimientos y evidencia (texto, firma, hash, sello, IP, user agent, audit) | **Al menos el plazo de la ficha + prescripción de responsabilidades [propuesta]** | D41 art. 6 d); prueba de cumplimiento; validar plazo | `patient_consents` append-only con sello de servidor; JSON de ficha; no hay política de retención |
| Registro de accesos a la ficha (D41 art. 9) | **Al menos 15 años** (como parte de la ficha) o el plazo que fije el abogado | D41 art. 9; Ley 20.584 art. 12. No confundir con logs técnicos | No existe registro de lecturas/exportaciones; auditoría parcial y desde cliente |
| Logs técnicos / seguridad (sin contenido clínico) | **[propuesta] 12 meses**, salvo incidente o investigación en curso | Minimización; 21.719 art. 14 quinquies; validar | Sin retención definida |
| Correos y recordatorios (`reminder_log`, Resend) | **[propuesta] 12 meses** si no se incorporan a la ficha; si se incorporan, plazo de ficha | Evitar copias eternas; `reminder_log` guarda email | Sin retención definida |
| Mensajes de WhatsApp (no incorporados a la ficha) | **[propuesta] 90–180 días**, alinear con `bot-architect` y validar | Si se usan para atención y se incorporan a la ficha, rige plazo de ficha; no guardar contenido clínico innecesario | Bot no implementado |
| Audios de voz | **0 — no se almacenan** | Diseño de `voice-transcribe`: no guarda audio; Web Speech no almacena en Chronoa | `voice_usage` guarda métricas sin audio; proveedor a confirmar (ZDR) |
| Transcripciones de voz | Solo si el profesional las guarda en la ficha → plazo de ficha; si no, descartar | No guardar en logs/analytics | El borrador no se guarda solo; no hay política de retención de logs |
| Prospectos, reservas no convertidas, leads de CRM | **[propuesta] 6–12 meses desde el último contacto**; reservas pendientes de pago: 30 días salvo conversión | No hay ficha clínica; minimización y consentimiento; validar | Reservas pendientes pueden crear paciente/lead; sin política |
| Cuentas de usuarios de la clínica (profesionales, personal) | **Duración de la relación + [propuesta] 2 años**; luego anonimizar/eliminar salvo obligación | Datos de profesionales; obligaciones laborales/contables a validar | Sin política definida |
| Datos de facturación/tributarios | **Plazo legal tributario/contable aplicable** — validar con contador/abogado; no inventar plazo | No es un plazo fijado en este documento | Sin política definida |
| Respaldos (backups/PITR) | **Según plan de Supabase/PITR** (p. ej. 35 días); documentar rotación | D41 art. 8; los borrados pueden persistir hasta rotación; acceso restringido | **Plan, región y restauración no verificados** |
| Cookies / almacenamiento local | Sesión: hasta cierre; preferencias: hasta limpieza; cola offline: hasta sincronizar | No hay analítica; informar en política | Existe localStorage/cola offline; Google Fonts; IPify |
| `patient_consents` y evidencia de baja | Según consentimiento/ficha y prescripción; documentar en política | Ver arriba | Append-only; las preferencias/bajas viven en JSON del paciente, no en tabla append-only |

**Regla de oro:** el calendario es una **propuesta de política** para discutir; el abogado debe confirmar cada fila. No publicar plazos `[propuesta]` como si fueran legales. Cuando una obligación legal exija conservar, prevalece sobre la supresión.

## 3. Eventos y controles que habría que implementar (propuesta técnica; no implementado)

1. **Bloqueo de hard-delete** de ficha e imágenes asociadas mientras esté dentro del plazo legal; el borrado solicitado por el paciente se evalúa y, si corresponde, se limita/bloquea en lugar de eliminar.
2. **Registro de último ingreso de información** por paciente/ficha y cálculo del plazo de 15 años; alertas antes del vencimiento.
3. **Job/calendario de retención** por categoría con revisión humana y acta; exclusión de fichas con litigio, investigación o solicitud de derechos en curso.
4. **Acta de eliminación** con listado de fichas, fechas, responsable, hash y constancia de protocolización notarial (clínica); coordinación con notaría.
5. **Política de respaldos** con plazo de rotación, acceso restringido, prueba de restauración y RPO/RTO documentados.
6. **Registro de accesos/exportaciones** a la ficha y auditoría append-only (D41 art. 9).
7. **Purga de leads/logs/correos** con evidencia; retención configurable.
8. **Respuesta a solicitudes de derechos** que documente por qué se conserva o elimina cada dato.
9. **Pruebas**: SQL real de retención/bloqueo, E2E de borrado y restauración, revisión periódica.

## 4. Preguntas para el abogado (retención)

1. ¿Se confirma “15 años desde el último ingreso de información”? ¿Qué práctica de la Superintendencia existe?
2. ¿Los plazos `[propuesta]` de leads, correos, WhatsApp, logs, cuentas, transcripciones y respaldos son razonables? ¿Qué debe decir la política?
3. ¿Cómo se armoniza la supresión del art. 7 (21.719) y del art. 12 (19.628) con la conservación legal? ¿Basta bloquear y limitar usos?
4. ¿Qué soporte debe proveer Chronoa en el acta y protocolización? ¿Quién es responsable del costo?
5. ¿Qué plazo de conservación aplica a consentimientos, evidencia de firma y registros de acceso?
6. ¿Cuándo y cómo se puede eliminar una imagen que no es necesaria para la ficha?
7. ¿Qué ocurre con los respaldos y con datos eliminados que persisten hasta la rotación?
8. ¿Se requiere conservar la evidencia de bajas/opt-out y por cuánto tiempo?

---

# Parte II — Procedimiento de derechos ARCO/ARSOP

## 5. Marco y plazos (según informe legal; verificar texto oficial)

| Materia | Ley 19.628 vigente | Ley 21.719 (desde 15-10-2027) |
|---|---|---|
| Derechos | Información/acceso, modificación, eliminación y bloqueo. La oposición se limita a datos voluntarios o comunicaciones comerciales (art. 12) | Acceso, rectificación, supresión, oposición, portabilidad y bloqueo (arts. 4–11) |
| Plazo de respuesta | El que fije la ley/reglamento vigente; el informe recomienda fijar 30 días corridos como estándar operativo [validar] | **30 días corridos**, prorrogables por **30** |
| Bloqueo temporal | Procede según ley | **2 días hábiles** |
| Acceso | Gratuito al menos cada trimestre | Gratuito al menos trimestralmente |
| Rectificación / supresión / oposición | Gratuitas | Gratuitas |
| Reclamación | Tribunales (no hay Agencia operativa) | Ante la **Agencia de Protección de Datos Personales** en **30 días hábiles** desde la respuesta/denegación, según corresponda |
| Portabilidad | No es derecho general en 19.628; sí en 21.719 | Derecho de portabilidad |
| Retiro de consentimiento | Revocable sin efecto retroactivo (art. 4) | Revocable sin expresión de causa y sin efecto retroactivo; el responsable debe probar el consentimiento |

**No afirmar** que la Agencia ya opera ni que los plazos de la 21.719 rigen hoy. El procedimiento debe quedar preparado para ambos regímenes. **No hay plazo de 72 horas** para incidentes; para derechos, los plazos son los de la tabla (validar con abogado).

## 6. Roles y canal

| Rol | Quién | Responsabilidad |
|---|---|---|
| Responsable del tratamiento | Clínica/dentista | Decide y responde la solicitud; verifica identidad; entrega respuesta; conserva evidencia; notifica al titular |
| Encargada (asistencia) | Chronoa Solutions | Recibe/deriva solicitudes; localiza y exporta datos; bloquea/elimina/restringe cuando corresponda; entrega información a la clínica; registra la asistencia |
| Contacto de derechos | **[correo/formulario de Chronoa]** y **[correo de la clínica]** | Canal visible en política, aviso de reserva, app y correos |
| Delegado/encargado de prevención | **[nombre/contacto o “no designado”]** | Supervisión; validar necesidad |

**Regla de derivación:** si el titular escribe a Chronoa sobre datos de pacientes, Chronoa acusa recibo, deriva a la clínica responsable y avisa a la clínica para coordinar la respuesta. No responde por la clínica sin instrucción escrita. Si escribe a la clínica, esta puede pedir asistencia a Chronoa.

## 7. Procedimiento paso a paso (propuesto)

### 7.1 Recepción
- Canales: correo dedicado `[•]`, formulario web `[•]`, presencial en la clínica `[•]`, y el canal que indique la política. Registrar fecha/hora de recepción y canal.
- Acusar recibo dentro de **[propuesta] 2 días hábiles** con el texto de la sección 9.
- No exigir más datos de los necesarios; no cobrar por el acceso ordinario.

### 7.2 Identificación y representación
- Verificar identidad del solicitante con documento o medio equivalente `[•]`; no pedir datos sensibles innecesarios; no usar la propia ficha como único medio si no corresponde.
- Si actúa un representante (menor, persona con apoyos, mandato): acreditar representación/relación; registrar.
- Si la solicitud es ambigua, pedir aclaración sin suspender el plazo salvo que corresponda.
- Registrar la verificación (método, fecha, resultado), sin conservar copias de documentos más allá de lo necesario.

### 7.3 Clasificación y admisibilidad
- Clasificar: acceso/información, rectificación, supresión/cancelación, oposición (solo casos legales), portabilidad, bloqueo, retiro de consentimiento.
- Determinar si el dato está en ficha clínica (conservación legal) o en otro tratamiento (leads, marketing, logs).
- Si falta base o el dato no existe, responder de forma motivada.
- Si hay una obligación legal de conservar, evaluar bloqueo/limitación de usos en lugar de supresión.

### 7.4 Búsqueda y preparación de la respuesta
- Chronoa localiza los datos: ficha, imágenes, consentimientos, preferencias, logs, correos. La clínica responsable valida el contenido clínico.
- **Acceso/información:** entregar datos, finalidades, base, destinatarios/transferencias, plazo, fuente, derechos; copia legible y, si aplica, formato estructurado.
- **Rectificación:** corregir datos inexactos; dejar constancia de la versión anterior cuando corresponda; notificar a terceros que hayan recibido el dato si sigue siendo necesario.
- **Supresión/cancelación:** eliminar lo que no esté sujeto a conservación; si es ficha, explicar la retención legal, bloquear usos no clínicos y eliminar lo innecesario. Registrar el acto.
- **Oposición:** cesar el tratamiento objeto de oposición en los casos que la ley permita (p. ej. marketing); no afecta la atención.
- **Portabilidad:** exportar en formato estructurado de uso común (JSON/CSV; evaluar FHIR) + copia legible; coordinar con la clínica.
- **Bloqueo:** conservar el dato sin usarlo para la finalidad cuestionada; plazo de 2 días hábiles desde 15-10-2027; validar alcance.
- **Retiro de consentimiento:** cesar usos futuros; sin efecto retroactivo; actualizar preferencias y registros.

### 7.5 Respuesta
- Responder por escrito al canal indicado, en lenguaje claro, dentro del plazo aplicable (30 días corridos, prorrogables por 30 desde 15-10-2027 [validar]; bajo 19.628, plazo que fije el abogado).
- Si se deniega total o parcialmente: motivar, indicar vía de reclamación y plazo; informar cómo reclamar ante la Agencia cuando esté vigente o ante los tribunales.
- Si se requiere prórroga: informar antes del vencimiento, con motivo y nuevo plazo.
- Guardar copia de la respuesta y fecha de envío.

### 7.6 Registro y seguimiento
- Registrar cada solicitud en un libro/registro (tabla `data_subject_requests` o similar, propuesta): `id`, `fecha_recepcion`, `canal`, `titular`, `representante`, `tipo`, `estado`, `clínica`, `fecha_verificacion_identidad`, `fecha_respuesta`, `plazo_aplicable`, `prórroga`, `resultado`, `motivo_denegacion`, `acciones`, `evidencia`.
- Reportar métricas: número, tipo, tiempo de respuesta, prórrogas, denegaciones, reclamos.
- Revisar el procedimiento al menos anualmente y cuando cambie la ley.

## 8. Casos especiales

| Caso | Tratamiento propuesto |
|---|---|
| Paciente pide borrar toda su ficha | Explicar conservación de 15 años; evaluar bloqueo/limitación de usos no clínicos; eliminar lo que no esté obligado a conservarse; no destruir la ficha; documentar |
| Paciente pide borrar imágenes | Distinguir imágenes necesarias para la ficha (se conservan) de imágenes opcionales/no necesarias (se pueden eliminar); revisar si son prueba clínica; documentar; ver [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md) |
| Titular pide marketing/oposición | Cesar marketing; actualizar `communicationPrefs`/bajas; no afecta recordatorios operativos, salvo que pida no recibir ninguno; bloquear envíos |
| Menores | Solicitud del representante legal; verificar; oír al NNA según edad y madurez; no marketing; ver [`08-MENORES.md`](08-MENORES.md) |
| Solicitud sobre datos de un profesional/staff | Aplicar según rol; puede corresponder a Chronoa como responsable de cuentas o a la clínica; coordinar |
| Solicitud de un tercero sin representación | No entregar datos; pedir acreditación; registrar |
| Requerimiento de autoridad/tribunal | Verificar autenticidad y competencia; escalar al abogado; responder en los términos legales; informar a la clínica salvo prohibición |
| Datos en respaldos | Informar que pueden persistir hasta la rotación; no prometer borrado inmediato de backups; bloquear su uso |
| Solicitud masiva o abusiva | Evaluar; no negar sin fundamento; escalar al abogado |

## 9. Plantillas de respuesta (para revisión)

**Acuse de recibo:**
> Hemos recibido su solicitud de [acceso/rectificación/supresión/oposición/portabilidad/bloqueo] sobre sus datos. Para proteger su información, verificaremos su identidad mediante [•]. Responderemos por escrito a [correo] dentro de [plazo legal aplicable]. Si su solicitud se refiere a una ficha clínica, la coordinaremos con [Clínica], responsable del tratamiento. Puede responder a este correo si necesita aclarar el alcance de su solicitud.

**Denegación por conservación legal:**
> Su solicitud de supresión de [datos/imágenes] no puede acogerse respecto de [•] porque la Ley 20.584 y el Decreto 41/2012 exigen conservar la ficha clínica por al menos 15 años desde el último ingreso de información. Sí hemos [cesado usos futuros / bloqueado el tratamiento para fines no clínicos / eliminado los datos que no están sujetos a conservación]. Puede solicitar la rectificación de datos inexactos o el bloqueo cuando corresponda. [Vía de reclamación.]

**Prórroga:**
> Su solicitud requiere [motivo]. Conforme al plazo aplicable, le informamos que la respuesta se emitirá a más tardar el [fecha], dentro de la prórroga permitida por la ley. [Canal de contacto.]

**Cierre con entrega:**
> Adjuntamos [copia/exportación] en formato [•]. Los datos provienen de [fuente], se usan para [finalidades] y se comunican a [encargados/terceros] conforme a [política]. Puede ejercer los derechos [•] escribiendo a [correo]. [Vía de reclamación.]

## 10. Registro de solicitudes y evidencia (campos propuestos)

`id`, `fecha_recepcion`, `canal`, `titular_nombre`, `titular_identificador`, `representante`, `tipo_solicitud`, `descripcion`, `clinica_responsable`, `fecha_verificacion_identidad`, `metodo_verificacion`, `plazo_aplicable`, `fecha_vencimiento`, `prorroga_motivo`, `fecha_respuesta`, `resultado`, `datos_entregados`, `acciones_realizadas`, `motivo_denegacion`, `via_reclamacion_informada`, `responsable_respuesta`, `evidencia_pdf/hash`, `estado`.

**Nota:** los plazos de conservación del propio registro de solicitudes deben validarse con el abogado (defensa de derechos; no conservar más de lo necesario).

## 11. Preguntas abiertas para el abogado

1. ¿Procedimiento, formulario, canal y plazos exactos bajo 19.628 y bajo 21.719?
2. ¿Cómo se coordina clínica–Chronoa cuando el titular escribe a cualquiera de los dos? ¿Quién responde formalmente?
3. ¿Qué verificación de identidad y representación se exige? ¿Qué datos se pueden pedir?
4. ¿Cómo se armoniza supresión con conservación de la ficha? ¿Basta bloqueo/limitación?
5. ¿Qué formato de portabilidad satisface art. 13 Ley 20.584 y art. 7 Ley 21.719 (JSON/CSV/FHIR)?
6. ¿Qué evidencia de consentimiento/revocación debe conservarse y por cuánto tiempo?
7. ¿Se requiere un delegado/encargado de prevención y un modelo de prevención?
8. ¿Cómo se notifica una denegación y qué vía de reclamación debe informarse antes y después del 15-10-2027?
