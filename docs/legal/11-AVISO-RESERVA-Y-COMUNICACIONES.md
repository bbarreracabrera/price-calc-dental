# Aviso de reserva pública, opt-in de comunicaciones, bot y cookies — borradores

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Insumos: `analysis/legal-review-chile-2027.md` §4.5, §4.6, §5.2, §5.5 y §5.6; `docs/REMEDIACION-2026-12-19.md` §40/51; `docs/PENDIENTES.md`; coordinación con `architect` (`main` `27e6158`). **Estado actual:** el checkbox de reserva aún dice “Acepto la política de privacidad y el tratamiento de mis datos.” sin enlace ni identificación de la clínica, y el formulario sigue consultando `api.ipify.org`; el bot de WhatsApp **no existe**; los toggles de opt-in (`emailReminders`, `marketingWhatsApp`, `marketingEmail`) están `false` por defecto; el link de baja por email es HMAC-SHA256 con TTL 90 días. Todo lo siguiente es propuesta a validar.

## 1. Aviso y consentimiento en la reserva pública

**Texto visible antes del botón de reserva (propuesta):**

> **Quién trata sus datos:** **[Nombre de la clínica]**, RUT [•], domicilio [•], correo [•], es responsable de sus datos. Chronoa Solutions actúa como encargada de la plataforma. Usaremos su nombre, RUT (si lo entrega), teléfono, correo, motivo de consulta y fecha/hora para gestionar su reserva, confirmarla y coordinar su atención. La información clínica se conservará por al menos 15 años desde el último ingreso de información. Puede ejercer sus derechos escribiendo a [correo de la clínica] o a [correo de Chronoa]. Más información: [enlace a la política de la clínica] y [enlace a la política de Chronoa].
>
> ☐ **Acepto** que [Clínica] trate mis datos para gestionar mi reserva y mi atención. *(No premarcado; obligatorio para reservar.)*
>
> ☐ **Quiero recibir recordatorios y avisos de mi cita por email y/o WhatsApp** en los datos que indiqué. Puedo darme de baja en cualquier momento respondiendo “BAJA” o escribiendo a [correo]. *(Opcional; no premarcado; no condiciona la reserva; elegir canal.)*
>
> ☐ **Quiero recibir información sobre controles, tratamientos y promociones de [Clínica]** por email/WhatsApp. Esto no es necesario para mi atención y puedo darme de baja cuando quiera. *(Opcional; no premarcado; solo si la clínica hará marketing.)*
>
> [ ] Soy el paciente / [ ] Soy representante legal de un paciente menor de edad: nombre [•], RUT [•], relación [•]. **[Completar si aplica; ver `08-MENORES.md`.]**

**Registro mínimo propuesto:** clínica, paciente, fecha/hora del servidor, versión y hash del texto exacto aceptado, IP capturada en el **servidor**, user agent, canal y finalidades aceptadas, quién lo capturó. No guardar `consent_version: '1.0'` fijo sin texto. Capturar la IP en la Edge Function `create-booking` (no vía IPify); minimizar pantalla/idioma si no son necesarios para seguridad. La clínica debe tener su propio aviso de privacidad enlazado.

**Notas:** el aviso de reserva debe llevar la identidad de la clínica responsable; la política de Chronoa sola no basta. La reserva gratuita no debería prometer correo de confirmación si no se envía; alinear el texto con la funcionalidad real.

## 2. Opt-in de recordatorios y marketing

**Casilla operativa (recordatorios/avisos de cita):**
> ☐ Acepto que [Clínica] me envíe recordatorios y avisos de mi cita por [email / WhatsApp] al medio indicado. Puedo darme de baja respondiendo **BAJA** o escribiendo a [•]. [Política de privacidad.]

**Casilla de marketing/recall (separada, opcional, no premarcada):**
> ☐ **Opcional:** acepto que [Clínica] me envíe información sobre controles, tratamientos y promociones por [email / WhatsApp]. Esto no es necesario para mi atención. Puedo darme de baja respondiendo **BAJA** o solicitándolo en [•]. [Política de privacidad.]

**Registro propuesto:** `patient_id`, clínica, teléfono E.164 o email, propósito (`appointment`/`marketing`), canal, texto y versión, fecha/hora del servidor, origen (reserva web, ficha, papel, primer mensaje entrante), quién lo capturó, evidencia (IP/user agent si web; referencia/escaneo si papel). No premarcar; no condicionar la atención al marketing; no importar teléfonos y disparar plantillas; para pacientes antiguos, pedir opt-in en la próxima visita o conversación y documentar; no re-suscribir sin nueva manifestación.

**Estado actual:** los toggles viven en el JSON del paciente (`communicationPrefs`), no en una tabla append-only. El link de baja por email desactiva `emailReminders` y `marketingEmail`; no toca WhatsApp. La baja debería quedar registrada con evidencia y bloquear envíos; el CRM bloquea recall sin `marketingWhatsApp`. Validar si se requiere una bitácora append-only de opt-in/bajas.

## 3. WhatsApp y asistente virtual (futuro; hoy NO existe)

**Primer mensaje del asistente virtual:**
> Hola, soy el asistente virtual de [Clínica]. Puedo ayudarte a agendar, confirmar o reprogramar tu cita. Atiendo consultas administrativas; no doy diagnósticos ni indicaciones clínicas. Si tienes una urgencia o síntomas, escribe **HABLAR CON UNA PERSONA** o llama al [teléfono]. Tus datos se tratan según [política]. Puedes escribir **BAJA** para no recibir más mensajes.

**Plantilla utility de recordatorio (sujeta a aprobación de Meta):**
> Hola {{1}}. Te recordamos tu cita en {{2}} el {{3}} a las {{4}} (hora de Chile). Responde CONFIRMAR o CANCELAR. Si no puedes asistir, avísanos con anticipación. Responde BAJA para no recibir más mensajes.

**Plantilla de baja (dentro de ventana):**
> Listo, {{1}}. No te enviaremos más mensajes de {{2}}. Si necesitas agendar, escríbenos.

**Reglas de copy:** no incluir diagnóstico, tratamiento, presupuesto ni nombre del procedimiento en el mensaje; no mezclar promoción en utility; identificar a la clínica; no decir “masivo”, “ilimitado”, “automático sin intervención”, “IA que diagnostica”, “Chronoa te da un número” ni “WhatsApp oficial” si no está aprobado; no usar el nombre de Chronoa como remitente si el número es de la clínica; no vender “recordatorios masivos automáticos” mientras no esté operativo. El número es de la clínica; usar Cloud API con número propio (no WhatsApp Web/personal con librerías no oficiales); opt-in de Meta no sustituye la base legal chilena.

**Antes de activar:** DPA/rol de Meta definido, opt-in separado y registro, plantillas aprobadas, evaluación de transferencia, DPIA, handoff humano, no decisiones clínicas, sin datos clínicos innecesarios, baja efectiva. Ver [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md) y [`04-CONSENTIMIENTO-VOZ-IA.md`](04-CONSENTIMIENTO-VOZ-IA.md) (aviso de IA).

## 4. Aviso de cookies y almacenamiento local

> **Cookies y almacenamiento local.** No utilizamos cookies publicitarias ni herramientas de analítica de terceros en [versión/fecha]. Usamos almacenamiento local esencial para mantener tu sesión, tus preferencias y la cola de trabajo offline cifrada; la aplicación puede cachear archivos estáticos para funcionar sin conexión. Cargamos tipografías de Google Fonts y, en formularios de consentimiento/reserva, consultamos [IPify] para registrar la IP [eliminar si se migra al servidor]. Si en el futuro usamos cookies o identificadores no esenciales, te informaremos y pediremos consentimiento cuando corresponda. Puedes borrar cookies/almacenamiento desde tu navegador, con impacto en la sesión. [Política de privacidad.]

**Nota:** si se elimina IPify (recomendado) y se autohospedan las fuentes, actualizar el texto; si se agrega analítica (Google Analytics/PostHog/Sentry), añadir tabla de cookies (nombre, proveedor, finalidad, duración, tipo) y mecanismo de consentimiento/opt-out; validar con abogado si se requiere banner.

## 5. Preguntas abiertas para el abogado (resumen)

1. ¿Base y opt-in para recordatorios operativos y para marketing/recall? ¿Checkbox separado o basta consentimiento al agendar?
2. ¿Cómo se documenta y bloquea la baja en todos los canales? ¿Se requiere bitácora append-only?
3. ¿Qué exigen Ley 19.496 art. 28 B y el proyecto “No Molestar” si se promulga? ¿Cómo monitorearlo?
4. ¿Rol de Meta/WhatsApp y DPA/transferencia? ¿Se pueden importar contactos de Coexistence?
5. ¿Qué aviso y controles para que las notificaciones no revelen diagnóstico/tratamiento/presupuesto?
6. ¿Cómo se armoniza el aviso de reserva con la política de la clínica y la de Chronoa? ¿Quién publica qué?
7. ¿Qué aviso de cookies/almacenamiento local basta sin analítica? ¿Y con Google Fonts/IPify?
8. ¿Qué datos de menores se exigen en la reserva?
