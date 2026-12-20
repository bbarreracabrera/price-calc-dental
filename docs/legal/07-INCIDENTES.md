# Protocolo de respuesta a incidentes de seguridad y brechas de datos personales

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Basado en `analysis/legal-review-chile-2027.md` §3.3/§5.7, Decreto 41/2012 art. 8 y Ley 21.719 art. 14 sexies (desde 15-10-2027), y en `docs/PENDIENTES.md` A4. **Al corte no existe plan de incidentes, roles asignados, registro ni simulacro.** Este documento es una propuesta para que el abogado y el dueño aprueben y prueben antes del soft launch; los plazos `[•]` son contractuales/internos y deben ser definidos por el abogado.

## 1. Principios

1. **La clínica es la responsable** de la ficha y de decidir las notificaciones a sus pacientes y a la autoridad; **Chronoa es la encargada** y debe notificarle sin dilaciones, investigar, contener y colaborar.
2. **No hay plazo legal fijo de 72 horas** en la ley chilena. La Ley 21.719 exige notificar a la Agencia “sin dilaciones indebidas” las vulneraciones con riesgo razonable y, en ciertos casos (datos sensibles, NNA menores de 14, datos económicos/financieros), a los titulares. El plazo de 72 h es una buena práctica importada del GDPR; puede usarse como referencia interna, pero no debe presentarse como plazo legal.
3. **Ante la duda, escalar y notificar temprano.** No esperar la investigación completa para avisar a la clínica: la primera notificación es preliminar y se actualiza.
4. **Preservar evidencia antes de remediar:** no borrar logs, no reiniciar sistemas comprometidos sin capturar estado, no emitir comunicaciones públicas sin coordinación.
5. **Canal único y registro:** todo incidente se registra, aunque finalmente no se notifique. La decisión de no notificar debe motivarse y quedar documentada.

## 2. Roles (a designar; hoy no asignados)

| Rol | Nombre / contacto | Responsabilidad |
|---|---|---|
| Responsable de incidentes (Incident Commander) | **[nombre, teléfono, correo]** | Dirige respuesta; decide escalamiento; única voz operativa |
| Suplente | **[•]** | Cubre ausencias; turnos |
| Dueño / dirección | **[•]** | Decide notificaciones, comunicación pública, comunicación con abogado y aseguradora |
| Abogado externo | **[•]** | Asesora umbral de notificación, textos y relación con autoridad |
| Contacto de privacidad / DPO (si existe) | **[•]** | Coordina evaluación de riesgo y registro |
| Líder técnico / seguridad | **[•]** | Contención, forense, recuperación, evidencia |
| Soporte / relación con clínicas | **[•]** | Contacto con clínicas afectadas, seguimiento |
| Comunicaciones | **[•]** | Borradores y aprobación de mensajes |
| Proveedores críticos | Supabase, Vercel, Resend, Mercado Pago, OpenAI, Meta (según corresponda) | Notificación y cooperación; canales de soporte/seguridad |

**Suplencia y disponibilidad:** definir turnos y canal fuera de horario. Mientras no exista, el dueño asume el rol.

## 3. Clasificación y ejemplos

| Severidad | Criterio orientativo | Ejemplos | Plazo interno de triage/aviso a clínica |
|---|---|---|---|
| **S1 — Crítico** | Acceso no autorizado confirmado o probable a ficha/imágenes/datos de salud de uno o más pacientes; exfiltración; ransomware; compromiso de credenciales privilegiadas; fuga cross-tenant | Bucket público; token filtrado con acceso a datos; servidor comprometido; proveedor vulnerado con datos de pacientes | Triage inmediato; aviso preliminar a clínica afectada dentro de **[•] horas**; activar abogado y dirección |
| **S2 — Alto** | Riesgo razonable de acceso/comunicación no autorizada; pérdida de disponibilidad que afecta fichas; alteración de datos clínicos; incidente en proveedor con posible impacto | Caída prolongada de Supabase sin backup verificado; error de configuración de RLS; dispositivo perdido con sesión abierta; error de envío a destinatario equivocado | Triage **[•] horas**; aviso a clínica **[•] horas**; evaluar notificación |
| **S3 — Medio** | Incidente contenido sin evidencia de acceso a datos; afecta a un usuario o a datos no clínicos | Phishing bloqueado; acceso indebido a datos de contacto; error de permisos corregido antes de explotación | Triage **[•] días**; aviso según evaluación |
| **S4 — Bajo / casi incidente** | Sin impacto en datos personales; evento de seguridad o intento fallido | Escaneo bloqueado; dependencia vulnerable sin explotación; error de log sin datos | Registro y revisión periódica |

La clasificación es orientativa; la gravedad real la determina el riesgo para los titulares, no solo el volumen. **Ante duda entre dos niveles, aplicar el mayor.**

## 4. Ciclo de respuesta (fases y tiempos internos propuestos)

| Fase | Qué hacer | Responsable | Tiempo objetivo (propuesta) |
|---|---|---|---|
| 0. Detección y reporte | Cualquier persona reporta al canal `[•]` (correo/WhatsApp interno/teléfono). No investigar por cuenta propia ni borrar evidencia | Quien detecta → Incident Commander | Inmediato |
| 1. Triage inicial | Confirmar ocurrencia; asignar severidad preliminar; abrir registro; preservar evidencia; activar roles; evaluar si hay datos personales afectados | Incident Commander + técnico | ≤ [•] horas desde reporte |
| 2. Contención | Aislar sistemas/credenciales; revocar tokens/sesiones; rotar secretos; cerrar acceso; bloquear bucket; detener envíos; preservar copias forenses | Técnico + seguridad | ≤ [•] horas; proporcional al riesgo |
| 3. Aviso preliminar a clínica | Informar lo conocido, impacto preliminar, medidas, contacto; coordinar comunicación | Incident Commander / soporte | ≤ [•] horas desde conocimiento (cláusula DPA) |
| 4. Evaluación de riesgo | Naturaleza de datos (salud, imágenes, NNA, financieros), volumen, titulares, probabilidad de daño, medidas, riesgo para derechos; consultar abogado | DPO/abogado + dirección | ≤ [•] horas |
| 5. Decisión de notificación | ¿A la Agencia? ¿A titulares? ¿A quién, por qué canal, con qué texto? Documentar decisión y fundamentos | Dueño + abogado | Sin dilaciones indebidas; dentro de [•] horas desde conocimiento |
| 6. Notificación | A Agencia (cuando exista y corresponda), a titulares (cuando corresponda), a clínicas; conservar acuse y evidencia | Dueño + abogado + comunicaciones | Según decisión; actualizar si hay información nueva |
| 7. Erradicación y recuperación | Corregir causa; restaurar desde respaldo verificado; validar integridad; monitorear; pruebas | Técnico + seguridad | Según severidad |
| 8. Cierre y post-mortem | Informe final; lecciones aprendidas; acciones con responsable y plazo; actualizar DPIA/políticas; comunicar a clínica; archivar | Incident Commander + DPO | ≤ [•] días desde cierre |
| 9. Mejora continua | Revisar protocolo; simulacro anual; formar al equipo; revisar proveedores | DPO/dirección | Anual y tras cada S1/S2 |

## 5. Evaluación de riesgo — preguntas guía

- ¿Qué datos están afectados? ¿Incluyen datos de salud, imágenes, voz, datos de NNA, financieros o credenciales?
- ¿Cuántos titulares? ¿Hay pacientes identificables o solo datos técnicos?
- ¿Se confirmó acceso no autorizado, exfiltración, alteración o solo exposición potencial?
- ¿El dato estaba cifrado o seudonimizado? ¿La clave está comprometida?
- ¿El atacante es conocido? ¿Hay riesgo de extorsión, fraude o daño reputacional?
- ¿Puede el incidente provocar discriminación, daño físico, económico o moral?
- ¿Hay obligación legal de notificar a la Agencia, a titulares o a otra autoridad (Superintendencia de Salud, policía, CSIRT)?
- ¿Hay investigaciones en curso o requerimientos de autoridad?
- ¿Afecta a datos de otras clínicas o a infraestructura compartida?

**Umbral (a validar):** notificar a la Agencia cuando exista riesgo razonable de afectación de derechos; notificar a titulares cuando el incidente afecte datos sensibles, NNA menores de 14 o datos económicos/financieros, o cuando el riesgo sea alto. La ley chilena no exige notificar “todos” los incidentes a todos los titulares; el abogado debe definir el criterio y documentarlo.

## 6. Notificación — a quién y qué decir

### 6.1 A la clínica responsable (siempre, S1/S2 y según evaluación S3)
- Canal: contacto de seguridad/privacidad de la clínica registrado en onboarding `[•]`.
- Contenido mínimo: fecha/hora de detección; descripción; datos y titulares afectados (o estimación); causa probable; medidas de contención; riesgo preliminar; qué se pide a la clínica; próximo contacto; contacto de Chronoa.
- Actualizaciones periódicas hasta el cierre. No incluir datos de otros clientes.
- Si hay múltiples clínicas afectadas, notificar a cada una por separado y coordinar mensaje común si corresponde.

### 6.2 A la Agencia de Protección de Datos Personales (desde que exista y corresponda)
- Sin dilaciones indebidas; con la información disponible; actualizar si surge información nueva.
- Verificar el canal oficial (formulario, correo, instructivo) cuando la Agencia esté operativa; no inventar plazos ni formatos.
- La clínica es la responsable de la ficha; Chronoa notifica a la Agencia en lo que corresponda a su propio rol o cuando se lo instruya la clínica, y coopera. Validar con el abogado quién notifica qué.

### 6.3 A los titulares (cuando corresponda)
- La clínica decide y firma la comunicación, con asesoría de Chronoa y del abogado; Chronoa puede enviar el correo por cuenta de la clínica si se lo instruyen.
- Lenguaje claro, sin alarmismo ni minimización; qué pasó, qué datos, qué se hizo, qué pueden hacer (vigilar fraudes, cambiar contraseña si aplica), a quién contactar, cómo ejercer derechos.
- No incluir detalles técnicos que faciliten explotación ni datos de otros titulares.
- Para menores, comunicar al representante legal.
- Registrar envíos, rebotes y consultas.

### 6.4 Otras autoridades
- Superintendencia de Salud en su ámbito sanitario, CSIRT/policía/fiscalía si hay delito, aseguradora, proveedores. Validar con abogado.

### 6.5 Comunicación pública
- No emitir comunicados públicos sin aprobación del dueño y del abogado, salvo obligación legal o que la demora agrave el riesgo. Coordinar con la clínica.

## 7. Plantillas (para revisión)

**A) Aviso preliminar a la clínica afectada**
> Asunto: [URGENTE — Incidente de seguridad] Aviso preliminar — [Clínica] — [fecha/hora]
>
> Estimado/a [•]: Le informamos que el [fecha/hora] detectamos un incidente de seguridad que podría afectar datos de su clínica: [descripción breve]. Datos potencialmente afectados: [•]. Medidas adoptadas: [•]. Estamos investigando con [•] y coordinando con nuestro abogado. Riesgo preliminar: [•]. Próxima actualización: [fecha/hora]. Contacto: [•]. No hemos emitido comunicaciones públicas ni notificado a sus pacientes; coordinaremos con usted el texto y el canal cuando corresponda. [Si aplica: conserve evidencia / recomendamos...].

**B) Comunicación a titulares (borrador base; la clínica la adapta)**
> Asunto: Información sobre un incidente de seguridad que afectó sus datos — [Clínica]
>
> Estimado/a [nombre]: [Clínica] le informa que se detectó un incidente de seguridad ocurrido el [fecha] que afectó [tipo de datos]. [Qué ocurrió, en lenguaje claro]. Hemos [medidas]. Para protegerse, le recomendamos [•]. Puede contactarnos en [•] para consultas o ejercer sus derechos. Lamentamos [•]. [Equipo de privacidad de Clínica].

**C) Notificación a la Agencia (contenido mínimo, a adaptar al formulario oficial)**
> Identificación del responsable/encargado; fecha y hora de detección y conocimiento; descripción del incidente y causa; categorías y número aproximado de titulares; categorías de datos; posibles consecuencias; medidas adoptadas y propuestas; contacto; si se notificó a titulares; estado y actualizaciones.

## 8. Registro de incidentes (campos propuestos)

`id`, `fecha_deteccion`, `fecha_conocimiento`, `reportado_por`, `canal`, `severidad`, `tipo`, `sistemas_afectados`, `clínicas_afectadas`, `titulares_estimados`, `categorias_datos`, `descripcion`, `causa_probable`, `contencion`, `evidencia_preservada`, `evaluacion_riesgo`, `decision_notificacion`, `fundamento_decision`, `notificado_clinica_si_no_fecha`, `notificado_agencia_si_no_fecha`, `notificado_titulares_si_no_fecha`, `comunicaciones_publicas`, `responsable_cierre`, `post_mortem`, `acciones_correctivas`, `fecha_cierre`, `estado`.

El registro debe ser accesible solo a roles autorizados, conservarse por `[•]` y servir para auditoría y defensa.

## 9. Evidencia y preservación

- Copias de logs, capturas, configuraciones, correos, tickets y cronología con zona horaria; hash cuando sea posible.
- No alterar logs ni reiniciar sistemas comprometidos sin autorización del líder técnico; aislar en lugar de apagar cuando proceda.
- Cadena de custodia para evidencia forense; acceso restringido; conservar hasta cierre de investigación y prescripción.
- Guardar acuses de notificación, respuestas y comunicaciones.
- Coordinar con proveedores (Supabase/Vercel/Resend/OpenAI/Meta) y pedir informes de incidente.

## 10. Preparación mínima antes del soft launch (no implementado al corte)

- [ ] Designar Incident Commander, suplente, dueño, abogado y contactos; canal 24/7.
- [ ] Aprobar este protocolo y la cláusula de incidentes del DPA (plazo `[•]` horas).
- [ ] Registrar contactos de seguridad/privacidad de cada clínica en onboarding y en el DPA.
- [ ] Configurar alertas y logging suficiente (accesos, exportaciones, cambios de permisos, errores de auth); revisar que audit logs permitan reconstruir accesos.
- [ ] Verificar backups/PITR y **probar restauración**.
- [ ] Plan de comunicación (plantillas aprobadas por abogado) y contacto con Agencia/Superintendencia/CSIRT.
- [ ] Simulacro tabletop de un escenario S1 (p. ej. bucket expuesto o token filtrado) con acta y lecciones.
- [ ] Formar al equipo en reporte y confidencialidad.
- [ ] Contrato/DPA con proveedores exige notificación de incidentes a Chronoa.
- [ ] Revisar seguro cyber y requisitos de notificación a la aseguradora.
- [ ] Revisar el protocolo anualmente y tras cada incidente.

## 11. Preguntas abiertas para el abogado

1. ¿Cuál es el umbral exacto para notificar a la Agencia y a los titulares bajo la 21.719? ¿Qué debe notificarse hoy bajo 19.628/D41?
2. ¿Quién notifica qué: la clínica responsable, Chronoa o ambos? ¿Cómo se coordina cuando afecta a varias clínicas?
3. ¿Qué plazo contractual de aviso a la clínica es razonable? ¿Qué consecuencias tiene el incumplimiento?
4. ¿Debe notificarse la Superintendencia de Salud? ¿En qué casos?
5. ¿Qué comunicación pública procede y quién la autoriza?
6. ¿Qué registro y por cuánto tiempo debe conservarse? ¿Qué evidencia exige una fiscalización o due diligence?
7. ¿Se requiere designar un DPO y contratar seguro cyber?
8. ¿Qué obligaciones de notificación tienen los proveedores hacia Chronoa y cómo se hace cumplir?
