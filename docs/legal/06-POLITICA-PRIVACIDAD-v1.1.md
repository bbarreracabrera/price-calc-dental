# Política de Privacidad — Chronoa Solutions — borrador v1.1

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Reemplazo propuesto de `src/components/PrivacyPolicy.jsx`. Basado en `analysis/legal-review-chile-2027.md` §5.1, actualizado al estado real del repo al corte (`main` `27e6158`; `patient_consents` append-only, opt-in/baja, `voice-transcribe` desplegada sin activar, Web Speech apagado). **No publicar** hasta redline del abogado; completar todos los `[•]` con datos verificados. Las notas internas al final no forman parte del texto publicable.
> **Marco:** Ley 19.628, Ley 20.584, Decretos 31/2012, 38/2012 y 41/2012, Ley 19.799 y Ley 19.496. La Ley 21.719 entra en vigencia el **15-10-2027** (postergada por Ley 21.855). Este borrador está redactado para sobrevivir a ese cambio.

---

# Política de Privacidad — Chronoa Solutions

**Versión:** 1.1 — **vigente desde:** [dd-mm-aaaa] · **Versión anterior:** [•] · **Próxima revisión:** [•]
**Ámbito:** sitio `chronoasolutions.cl`, aplicación Chronoa y comunicaciones relacionadas.

## 1. Quiénes somos y qué rol cumplimos

**Chronoa Solutions**, [razón social], RUT [•], domicilio [•], correo de privacidad [•], es responsable del tratamiento de los datos de las clínicas y profesionales que contratan el Servicio, de los prospectos, de los visitantes de nuestro sitio y de los datos de cuentas y facturación.

Respecto de los datos de pacientes que las clínicas ingresan en Chronoa (ficha clínica, imágenes, consentimientos, presupuestos, comunicaciones), **la clínica o el profesional que contrata el Servicio es el responsable del tratamiento**. Chronoa actúa como **encargada** de ese tratamiento, siguiendo sus instrucciones y el contrato de encargo (DPA) que suscribimos. Chronoa no adquiere propiedad sobre esos datos ni los usa para fines propios de marketing, venta, perfilamiento comercial o entrenamiento de modelos.

Para ejercer derechos sobre su ficha o sus imágenes, puede contactar a su clínica o a nosotros en [correo]. Si nos escribe, derivaremos la solicitud a la clínica y colaboraremos para responderla en los plazos legales. Para consultas sobre nuestras cuentas, nuestro sitio o nuestros propios datos, contáctenos en [correo].

## 2. Datos que tratamos

Tratamos las siguientes categorías, según el uso del Servicio:

- **Identificación y contacto:** nombre, RUT o pasaporte, fecha de nacimiento, sexo, domicilio, teléfonos, correo, ocupación, previsión y datos del representante legal.
- **Salud y anamnesis (datos sensibles):** condiciones médicas, alergias, medicamentos, antecedentes, embarazo, hábitos, historia de enfermedad y exámenes.
- **Ficha clínica:** odontograma, periodontograma, diagnósticos, evoluciones, tratamientos, prescripciones, indicaciones, certificados, presupuestos, consentimientos y rechazos.
- **Imágenes y estudios (datos sensibles):** fotografías intraorales y faciales, radiografías, DICOM/CBCT, STL, PDFs, imágenes y simulaciones DSD.
- **Consentimientos y evidencia:** texto, firma, hash, fecha y hora, IP, user agent, profesional/clínica, representante y metadatos asociados; en la reserva, consentimiento con IP, user agent, pantalla e idioma.
- **Comunicaciones:** correos, recordatorios, mensajes de WhatsApp y sus metadatos, preferencias de contacto y bajas.
- **Pagos y administración:** presupuestos, abonos, pagos, estados de cuenta y referencias de Mercado Pago. No almacenamos datos completos de tarjetas.
- **Voz y transcripción:** cuando el profesional activa el dictado, su voz y el texto resultante; el micrófono puede captar voz del paciente si se dicta frente a él. En la versión actual el audio se procesa mediante el proveedor de transcripción contratado y no lo almacena Chronoa; ver sección 8.
- **Datos técnicos y de seguridad:** IP, user agent, idioma, pantalla, logs de auditoría, sesiones y almacenamiento local.
- **Datos de usuarios de la clínica:** nombre, correo, rol, actividad y, si corresponde, voz o firma.
- **Datos de niños, niñas y adolescentes:** los anteriores asociados a pacientes menores, con las reglas de la sección 13.
- **Prospectos y reservas:** nombre, contacto, motivo de consulta, fecha/hora y estado de la reserva.

## 3. Para qué y con qué base

| Finalidad | Datos | Base de licitud |
|---|---|---|
| Prestar el Servicio, gestionar la ficha, agenda, presupuestos, pagos y soporte | Identificación, contacto, ficha, imágenes, pagos, técnicos | Ejecución del contrato con la clínica; consentimiento y/o excepciones sanitarias para datos de salud; obligación legal de ficha (Ley 20.584) |
| Conservar la ficha clínica por al menos 15 años y cumplir obligaciones legales, contables y tributarias | Ficha, imágenes, pagos, identificación | Obligación legal; interés legítimo en defensa de derechos |
| Enviar recordatorios y avisos operativos de la cita por email o WhatsApp | Nombre, contacto, cita | Consentimiento específico de comunicaciones operativas y/o ejecución de la atención; opt-in cuando la ley o Meta lo exigen |
| Marketing, recall o promociones de la clínica | Nombre, contacto, última visita | **Consentimiento separado, previo, libre, específico y revocable**; nunca condicionado a la atención |
| Gestionar imágenes clínicas y DSD para diagnóstico, planificación, seguimiento y simulación estética | Imágenes, DSD | Consentimiento específico de imágenes; excepciones legales cuando corresponda |
| Dictado por voz y transcripción | Voz, texto | Consentimiento específico de voz; medidas de la Ley 20.584; no entrenamiento de modelos |
| Seguridad, prevención de fraude, auditoría y mejora del Servicio | Técnicos, logs, uso agregado | Interés legítimo y/o obligación legal; datos agregados o anonimizados cuando sea posible |
| Atención de solicitudes de derechos y reclamaciones | Identificación, contacto, evidencia | Obligación legal e interés legítimo |
| Gestionar reservas públicas y prospectos | Nombre, contacto, motivo, fecha/hora | Consentimiento; medidas precontractuales; retención [•] |
| Cuentas, facturación y relación con clínicas y profesionales | Datos de usuarios, facturación | Ejecución del contrato; obligación legal |

No usamos datos de pacientes identificables para publicidad de terceros, perfilamiento comercial ni entrenamiento de modelos. Si queremos usar datos para una finalidad nueva, pediremos consentimiento o verificaremos otra base legal antes.

## 4. Con quién compartimos

Compartimos datos con proveedores que nos prestan servicios como encargados o subencargados, bajo contrato y con deberes de confidencialidad y seguridad, para las finalidades anteriores:

- **Supabase** — base de datos, autenticación, almacenamiento y funciones; región [•]; país [•].
- **Vercel** — alojamiento del sitio y de la aplicación; país [•].
- **Resend** — envío de correos transaccionales y recordatorios; país [•].
- **Mercado Pago** — procesamiento de pagos; país [•]; puede actuar como responsable independiente de los datos de pago.
- **OpenAI** — transcripción de voz, **solo si se activa**; país [•]. [Actualizar si el proveedor final es otro.]
- **Meta/WhatsApp** — mensajería, **solo si se activa**; país [•].
- **Google Fonts / [otros]** — según se indique en la versión vigente; [actualizar o eliminar].

También podemos comunicar datos a autoridades, tribunales o terceros cuando la ley lo exija, sea necesario para ejercer o defender derechos, o para proteger la vida o la salud de una persona. No vendemos datos personales.

La lista actualizada de encargados y subencargados, con países y garantías, está disponible en [enlace] y se actualizará con aviso razonable. [Enlazar `docs/legal/02-SUBENCARGADOS.md` aprobado o página pública equivalente.]

## 5. Transferencias internacionales

Algunos proveedores procesan datos fuera de Chile. Cuando corresponda, la transferencia se ampara en un nivel adecuado de protección, cláusulas contractuales tipo, normas corporativas vinculantes, certificación u otro mecanismo permitido por la ley, o en el consentimiento expreso para una transferencia específica y determinada. Puede solicitar información sobre las garantías aplicables a [correo]. Si una transferencia no cuenta con garantías adecuadas, se lo informaremos antes de obtener su consentimiento cuando este sea la base.

## 6. Cuánto tiempo los conservamos

- **Ficha clínica, imágenes, consentimientos y demás información que forme parte de ella:** al menos **15 años desde el último ingreso de información** (Ley 20.584 art. 13; Decreto 41/2012 art. 11), o el plazo legal mayor que aplique. La ficha puede conservarse por más tiempo si es necesaria para la atención o para defender derechos; la eliminación al término del plazo se hará con las formalidades legales (acta y protocolización cuando corresponda).
- **Datos de contacto de pacientes que forman parte de la ficha:** el mismo plazo de la ficha; no se eliminan mientras exista obligación legal de conservarla.
- **Prospectos y reservas no convertidas:** [•] desde el último contacto, salvo que se conviertan en pacientes o exista otra base.
- **Correos/recordatorios y mensajes:** [•], salvo que se incorporen a la ficha o exista una obligación mayor.
- **Audios de voz:** no se almacenan en Chronoa. Las transcripciones solo se guardan si el profesional las incorpora a la ficha.
- **Logs de seguridad y auditoría:** [•], salvo obligación legal o investigación en curso.
- **Respaldos:** [•] (plazo del plan de Supabase); los datos eliminados pueden permanecer en respaldos hasta su rotación, con acceso restringido.
- **Consentimientos y evidencia:** mientras dure la relación y por el plazo de conservación de la ficha o de prescripción de responsabilidades.
- **Registro de accesos a la ficha:** [•] (propuesta: al menos el plazo de la ficha).
- **Datos de cuentas y facturación:** [•] según obligaciones legales y contractuales.

Los plazos marcados `[•]` serán definidos en la política final y validados por el abogado.

## 7. Imágenes clínicas, faciales y DSD

Las imágenes clínicas y faciales que forman parte de la ficha son datos sensibles. Las usamos para diagnóstico, planificación, seguimiento y, cuando corresponda, simulaciones DSD y su comunicación al paciente con su profesional; no para redes sociales, publicidad, docencia, investigación ni entrenamiento de modelos, salvo autorización adicional separada y por escrito. Se almacenan en un entorno privado con control de acceso, URLs firmadas temporales y registro de accesos. Antes de subir fotografías, retiramos los metadatos EXIF/GPS cuando el formato y el navegador lo permiten; DICOM, PDF, STL y GIF pueden conservar metadatos o no re-codificarse. El consentimiento de imágenes se obtiene antes de la carga; su revocación cesa los usos futuros. Si una imagen debe conservarse como parte de la ficha, se mantendrá por el plazo legal y solo para fines clínicos o legales; si no es necesaria, se eliminará. La eliminación en la ficha se hace de forma real en Storage y se audita; pueden persistir copias en respaldos hasta su rotación. Las imágenes antiguas sin consentimiento específico no se consideran autorizadas retroactivamente. No usamos las imágenes para identificación biométrica automatizada ni reconocimiento facial. Las simulaciones DSD son representaciones referenciales de comunicación estética y no predicen ni garantizan un resultado clínico.

## 8. Dictado por voz y funciones de IA

El dictado es una herramienta de borrador: mientras el profesional mantiene activado el micrófono, su voz se convierte en texto mediante el proveedor de reconocimiento contratado y el resultado se muestra para revisión. El profesional revisa, corrige y decide qué guardar; el sistema no diagnostica ni decide tratamientos. En la versión con proveedor contratado, el audio se envía solo para transcribir, no se almacena en Chronoa y no se usa para entrenar modelos; el proveedor y país se indican en [enlace]. [**Nota interna:** confirmar contractualmente antes de publicar. Si el dictado no está activado al publicar, indicar que no está disponible; si se mantiene Web Speech, reemplazar por el aviso correspondiente y no usarlo con datos identificables.] El paciente puede negarse al dictado sin que ello afecte su atención; el profesional registrará por escrito. La voz del profesional también es un dato personal tratado para esta finalidad. Para menores se requiere el consentimiento del representante legal y se oirá al niño, niña o adolescente según su edad y madurez. No se realiza grabación ambiental en esta versión.

Cuando el Servicio use un asistente virtual o funciones de IA generativa, se informará de forma clara, se indicará su proveedor y sus límites, se ofrecerá la posibilidad de hablar con una persona y no se aplicarán decisiones clínicas automatizadas. [Actualizar si se activa el bot o limpieza con LLM; hoy no existen.]

## 9. WhatsApp, recordatorios y comunicaciones

Si la clínica activa WhatsApp, podrá enviar recordatorios y avisos operativos con el consentimiento u otra base que corresponda y, para marketing, solo con un **opt-in separado, previo, libre, específico y revocable**. Puede darse de baja respondiendo “BAJA” o por el canal indicado; la baja de marketing no impide los avisos esenciales de una cita, salvo que usted pida no recibir ninguno. El primer mensaje del asistente virtual indicará que es automatizado, la clínica responsable, su alcance administrativo y cómo hablar con una persona. No use WhatsApp para urgencias; no envíe datos clínicos innecesarios. Los mensajes se procesan por Meta/WhatsApp y por los proveedores indicados en la sección 4. [El bot no está disponible al corte; actualizar si se activa.]

Los recordatorios por correo se envían solo a pacientes que hayan autorizado ese canal; el enlace de baja permite dejar de recibirlos y se registra la preferencia. No incluimos diagnósticos, tratamientos ni presupuestos en las notificaciones.

## 10. Cookies y almacenamiento local

No usamos cookies publicitarias ni herramientas de analítica de terceros en la versión [•]. Usamos almacenamiento local esencial para mantener la sesión, preferencias y la cola de trabajo offline cifrada; el servicio puede cargar fuentes de Google o proveedores técnicos. [Si se mantiene IPify para registrar la IP en consentimientos/reserva, informarlo aquí; idealmente eliminarlo y capturar la IP en el servidor.] Si en el futuro incorporamos analítica o cookies no esenciales, lo informaremos y pediremos consentimiento cuando corresponda. Puede gestionar cookies y almacenamiento desde su navegador, con impacto en la sesión o el funcionamiento.

## 11. Seguridad e incidentes

Usamos medidas técnicas y organizativas apropiadas al riesgo: TLS en tránsito, cifrado AES-256 en reposo del proveedor de infraestructura, control de acceso por roles y RLS, URLs firmadas para archivos privados, registro de auditoría y cifrado AES-256-GCM de la cola offline. La seguridad es una responsabilidad compartida: el usuario debe proteger sus credenciales, usar MFA cuando esté disponible y cerrar sesión en equipos compartidos. Ningún sistema es 100 % seguro. No es cifrado de extremo a extremo ni ciframos todos los campos clínicos en el servidor. [Ajustar la mención a respaldos según plan verificado.] Si detectamos una vulneración que afecte datos personales, la gestionaremos y notificaremos a la clínica, a la Agencia y a los titulares cuando corresponda, sin dilaciones indebidas, conforme a la ley.

## 12. Derechos y cómo ejercerlos

Usted puede solicitar acceso a sus datos, su rectificación, supresión, oposición, portabilidad y bloqueo, y retirar su consentimiento, en los casos y con las limitaciones que establece la ley. Bajo la Ley 19.628 vigente, los derechos son información/acceso, modificación, eliminación y bloqueo; la oposición procede en los casos del art. 12 (datos voluntarios o comunicaciones comerciales). Desde el 15-10-2027 se aplican además los derechos y plazos de la Ley 21.719.

Para ejercerlos, escriba a **[correo/formulario]** o a la clínica responsable. Verificaremos su identidad; responderemos por escrito en [plazo actual; 30 días corridos prorrogables por 30 desde el 15-10-2027]. Si la solicitud se rechaza total o parcialmente, explicaremos el motivo y podrá reclamar ante la Agencia de Protección de Datos Personales cuando esté vigente (hoy puede acudir a los tribunales). No se le cobrará por rectificación, supresión u oposición; el acceso es gratuito al menos trimestralmente. Si sus datos están en una ficha clínica, la conservación legal puede impedir la supresión; en ese caso le explicaremos qué se conserva y por qué, y limitaremos los usos no clínicos. [Ver procedimiento en `docs/legal/05-RETENCION-ARCO.md`.]

## 13. Menores

Los datos de niños, niñas y adolescentes se tratan con interés superior y autonomía progresiva. Para datos de menores de 14 años se requiere el consentimiento de padres o representantes; para datos sensibles de adolescentes menores de 16, también. Oiremos al niño, niña o adolescente según su edad y madurez. No enviamos marketing a menores. Para imágenes y voz de menores, el representante debe consentir y se registrará su identidad. [Ver `docs/legal/08-MENORES.md`; validar con abogado el régimen vigente y el de la Ley 21.719.]

## 14. Decisiones automatizadas

No adoptamos decisiones automatizadas que produzcan efectos jurídicos o afecten significativamente a los titulares en la versión actual. El dictado por voz es un borrador editable que requiere revisión del profesional y no constituye diagnóstico ni decisión clínica automatizada. Si en el futuro incorporamos asistencia con IA que pueda afectar significativamente a una persona, informaremos conforme a la ley y ofreceremos explicación, intervención humana y revisión. [Actualizar si se activa el bot; ver `04-CONSENTIMIENTO-VOZ-IA.md`.]

## 15. Cambios

Podemos actualizar esta política. Publicaremos fecha y versión; si el cambio es material, lo comunicaremos por los medios disponibles y, cuando corresponda, pediremos nuevo consentimiento. La versión anterior queda disponible en [enlace]. [Definir plazo de aviso y mecanismo de aceptación.]

## 16. Contacto y responsable

- **Responsable de la plataforma:** [Chronoa Solutions, razón social, RUT, domicilio], correo de privacidad [•], representante [•].
- **Encargado de prevención / delegado de protección de datos:** [nombre/contacto o “no designado”].
- **Para pacientes:** clínica [•], correo [•], domicilio [•]. Chronoa actúa como encargada.
- **Autoridad:** Agencia de Protección de Datos Personales (desde su entrada en funcionamiento; verificar fecha) y Superintendencia de Salud en su ámbito. Hoy puede reclamar ante los tribunales.

## 17. Marco legal y definiciones

Esta política se rige por la Ley 19.628 sobre protección de la vida privada, la Ley 20.584 sobre derechos y deberes de los pacientes, los Decretos 31/2012, 38/2012 y 41/2012 del Ministerio de Salud, la Ley 19.799 sobre documentos electrónicos y firma electrónica y la Ley 19.496 sobre protección de los consumidores, en lo que corresponda. La Ley 21.719 entrará en vigencia el 15 de octubre de 2027, conforme a la Ley 21.855. Las definiciones de datos personales, datos sensibles, responsable, encargado y tratamiento son las de la ley aplicable. [Validar referencias y agregar definiciones si el abogado lo estima.]

**Historial de versiones**

| Versión | Fecha | Cambios | Aprobado por |
|---|---|---|---|
| 1.0 | [•] | Versión de trabajo anterior | — |
| 1.1 | [•] | Borrador para revisión de abogado: roles, categorías, finalidades/bases, encargados, transferencias, retención, imágenes/DSD, voz, WhatsApp, derechos, menores, incidentes, versión/contacto | **Pendiente** |

---

## Notas para el abogado (no publicar)

1. La **estructura de dos capas** exige que la clínica publique su propio aviso para pacientes. Este texto es la política de plataforma, pero incluye datos de pacientes porque Chronoa los trata como encargada; validar si se mantiene así o se separa en dos documentos (política de plataforma + aviso de clínica). Ver [`11-AVISO-RESERVA-Y-COMUNICACIONES.md`](11-AVISO-RESERVA-Y-COMUNICACIONES.md).
2. Las bases de la tabla §3 son **propuestas**; confirmar cada fila, en especial recordatorios operativos, seguridad, soporte, mejora del producto, pagos y marketing.
3. Los plazos `[•]` de §6 deben llenarse con el calendario aprobado de [`05-RETENCION-ARCO.md`](05-RETENCION-ARCO.md). No usar “15 años desde la última atención”.
4. La sección 8 debe reflejar el modo de voz realmente habilitado al publicar: si `VITE_VOICE_PROVIDER` sigue apagado, indicar que el dictado no está disponible; si se enciende, confirmar antes DPA/ZDR/no-entrenamiento; si se enciende Web Speech, no usar con datos identificables.
5. La sección 11 no debe afirmar respaldos, MFA ni certificaciones no verificadas. Ajustar “AES-256 en reposo” a la declaración del proveedor y no presentarlo como cifrado de campos ni E2E.
6. La sección 12 debe publicarse junto al procedimiento ARCO/ARSOP aprobado y al canal real. Verificar plazos bajo 19.628 y 21.719.
7. La sección 13 debe armonizarse con [`08-MENORES.md`](08-MENORES.md) y el régimen vigente.
8. Verificar la fecha de entrada en funcionamiento de la Agencia y la redacción de la vía de reclamación.
9. La afirmación “no usamos datos de pacientes para entrenar modelos” es un compromiso de Chronoa; confirmar que también cubre a los proveedores (OpenAI/Meta/DeepSeek) y que los contratos lo respaldan.
10. Datos societarios, correo de privacidad, representante, encargado de prevención, región y países están **sin confirmar**; no publicar placeholders.
