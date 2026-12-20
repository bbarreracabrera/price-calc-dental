# Niños, niñas y adolescentes (NNA) — protocolo y brechas para revisión legal

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Basado en `analysis/legal-review-chile-2027.md` §3.2 (L4), §5.1/§5.3 y `docs/PENDIENTES.md`; coordinación con `architect` (`main` `27e6158`). Las edades y reglas son las que reporta el informe legal; el abogado debe confirmar el régimen vigente (Ley 20.584 art. 14; Decretos 31/2012 y 38/2012) y su convivencia con la **Ley 21.719 art. 16 quáter** desde el **15-10-2027**.
> **No es asesoría legal.** Las preguntas 18–19 del checklist y la sección 8 quedan abiertas.

## 1. Por qué es prioridad

Chronoa tiene formularios pediátricos y una plantilla “Consentimiento de Atención a Menor de Edad”, pero **no hay campos de representante, edad, relación, RUT ni audiencia/assent**; `signed_by` toma el nombre del paciente; la reserva pública no pregunta edad ni tutor; el registro `patient_consents` no tiene columnas de representante; y la voz, imágenes, marketing y WhatsApp deben tratarse con reglas especiales. Es una brecha **P0/P1** antes de atender pacientes menores.

## 2. Reglas de referencia (según informe legal; verificar texto oficial)

| Materia | Ley 20.584 y reglamentos (vigente) | Ley 21.719 art. 16 quáter (desde 15-10-2027) |
|---|---|---|
| Menores de 14 años | Consentimiento del padre/madre/tutor/representante legal; derecho a ser oído según edad y madurez | Consentimiento de padres/representantes |
| Adolescentes 14–17 | Regla general de adultos, con autonomía progresiva y derecho a ser oído; validar consentimiento informado según procedimiento | Regla de adultos, **salvo datos sensibles de menores de 16**, que requieren consentimiento de padres/representantes |
| Datos sensibles (salud, imágenes, voz) | Datos sensibles; consentimiento informado específico; representante cuando corresponda | Consentimiento expreso; para sensibles de menores de 16, representante |
| Interés superior y autonomía progresiva | Decreto 31/2012 / Ley 20.584; oír al NNA | Principio rector; derecho a ser oído |
| Marketing | No dirigir marketing a menores; no condicionar atención | No marketing a menores; bases y consentimiento reforzados |
| Imágenes | Consentimiento específico; no publicidad/docencia sin autorización adicional | Datos sensibles/biométricos; consentimiento expreso; reglas NNA |
| Voz | Consentimiento específico si se capta voz del menor | Datos sensibles; representante según edad/tipo |

**No afirmar** una regla única para todos los NNA: la edad y el tipo de dato (sensible o no) cambian el régimen. La ley vigente y la 21.719 deben armonizarse con el abogado.

## 3. Brechas en el producto al corte

| # | Brecha | Evidencia / estado | Prioridad |
|---|---|---|---|
| M1 | Consentimiento de menor sin identificación del representante (nombre, RUT, relación, contacto) ni verificación | Plantilla `menor` en `constants.js:109-112`; `signed_by` = nombre del paciente en `PatientConsentTab.jsx` | P0 |
| M2 | Registro `patient_consents` sin campos de representante, edad, tipo de firmante ni audiencia/assent | Migración `20261220150000_patient_consents_registry.sql`: `professional_email` = email del JWT que registra; `consent_version` por defecto `v1` | P0 |
| M3 | La reserva pública no pregunta edad, tutor ni responsable legal | `PublicBooking.jsx` (revisar al rediseñar el aviso) | P0/P1 |
| M4 | No hay registro de audiencia/assent ni de que el NNA fue informado | No existe | P1 |
| M5 | Imágenes y voz de menores: sin flujo específico de representante; consentimiento de imágenes actual sin campos de tutor | Ver [`10-CONSENTIMIENTO-IMAGENES-DSD.md`](10-CONSENTIMIENTO-IMAGENES-DSD.md) y [`04-CONSENTIMIENTO-VOZ-IA.md`](04-CONSENTIMIENTO-VOZ-IA.md) | P0 |
| M6 | Marketing/WhatsApp a menores: sin bloqueo ni regla | Opt-in general no distingue NNA | P0/P1 |
| M7 | No hay verificación de identidad del representante ni de la relación | No existe | P1 |
| M8 | No hay plantillas específicas para procedimientos frecuentes en NNA (p. ej. ortodoncia, sedación) | Plantillas genéricas | P1 |
| M9 | No hay regla de retención específica para datos de NNA | Aplica el plazo de la ficha (15 años); validar | P1 |

## 4. Protocolo propuesto (a validar)

### 4.1 Identificación y registro
- Registrar fecha de nacimiento y edad al momento de la atención; calcular si es menor de 14, 14–15 o 16–17.
- Registrar al representante legal: nombre, RUT, relación (padre/madre/tutor/representante legal), teléfono, correo, documento de acreditación `[tipo]`.
- Registrar el tipo de firmante (`patient` / `representative` / `both`), nombre y RUT de quien firma.
- Cuando el NNA tenga edad y madurez suficientes, registrar que fue oído/informado y, si corresponde, su assent; para 14–17 en datos no sensibles, evaluar si el adolescente consiente y el representante ratifica.
- No usar una única firma “del paciente” para todos los casos.

### 4.2 Consentimiento informado clínico
- El profesional explica diagnóstico, alternativas, riesgos, beneficios y pronóstico en lenguaje adecuado a la edad; informa al representante y oye al NNA.
- Plantilla específica de menor con campos de representante y profesional; versión del texto; evidencia de entrega.
- Si el procedimiento es invasivo o de riesgo relevante y el paciente es adolescente, validar con abogado si requiere doble firma (paciente + representante).

### 4.3 Imágenes y DSD
- Consentimiento específico firmado por representante; registrar identidad y relación.
- Explicar que las imágenes faciales son datos sensibles; no publicidad, redes, docencia, investigación ni entrenamiento sin autorización adicional separada; no biometría.
- No usar imágenes de menores en landing/marketing sin autorización específica y revisión legal.
- Retención: igual a la ficha (al menos 15 años desde el último ingreso); explicar que no se eliminarán si son necesarias para la ficha.
- DSD: simulación estética referencial; no predice resultado; comunicación con el profesional y el representante.

### 4.4 Voz
- Si el dictado capta voz del menor, consentimiento del representante y aviso; para adolescentes, evaluar si además se requiere su assent.
- Informar que el NNA puede pedir detenerse; el profesional registra por escrito.
- No dictado ambiental ni en salas de espera; no marketing.

### 4.5 Reserva pública
- Preguntar si el paciente es menor de edad; si sí, exigir datos del representante y su consentimiento; no permitir reserva de menor sin representante.
- No solicitar datos innecesarios; minimizar.
- Enviar recordatorios solo al representante o al contacto autorizado; no marketing a menores.

### 4.6 Comunicaciones y marketing
- No marketing dirigido a menores ni a sus datos.
- Recordatorios operativos solo con base y autorización del representante; separar de marketing.
- WhatsApp: bloquear campañas a pacientes marcados como menores; opt-in del representante.

### 4.7 Retención y derechos
- Aplicar plazo de ficha; el representante ejerce derechos por el NNA; oír al NNA según edad y madurez; no eliminar la ficha antes del plazo legal.
- Documentar la solicitud y la verificación de representación.

## 5. Campos propuestos para el registro de consentimiento (extender `patient_consents` o tabla análoga)

`patient_id`, `admin_email`, `type`, `text`, `text_version`, `full_hash`, `signature_data`, `signed_at` (servidor), `signed_by_type` (`patient`/`representative`/`both`), `signed_by_name`, `signed_by_rut`, `representative_name`, `representative_rut`, `representative_relationship`, `representative_contact`, `minor_age_at_signing`, `minor_heard`, `assent_recorded`, `professional_email`, `professional_name`, `captured_by`, `ip_address`, `user_agent`, `status` (`vigente`/`revocado`), `revoked_at`, `revocation_reason`, `created_at`.

**Nota:** la tabla actual no tiene estos campos; la RPC no los recibe. Cualquier extensión requiere migración, RLS, pruebas SQL reales y revisión de la UI/PDF. No presentar como implementado.

## 6. Textos base

### 6.1 Bloque de representante para el consentimiento de menor
> En mi calidad de **[padre / madre / tutor / representante legal]** de **[nombre del menor]**, RUT [•], de **[edad]** años, declaro que fui informado/a de [diagnóstico, alternativas, riesgos, beneficios, pronóstico y costos], que pude hacer preguntas y que fueron respondidas. Autorizo la atención odontológica indicada. Se consideró la opinión del niño, niña o adolescente conforme a su edad y madurez.
>
> Nombre y firma del representante: ______________________ RUT: __________
> Relación con el paciente: __________ Fecha y hora: __________
> Nombre y firma del profesional: ______________________
> Nombre del paciente menor: ______________________ Edad: ____
> [ ] El paciente fue oído/informado. [ ] El paciente manifestó su opinión. [ ] Se registró assent.
> Versión del documento: ______

### 6.2 Aviso para imagen/voz de menor
> Autorizo, en mi calidad de representante legal de **[menor]**, el uso de [imágenes clínicas/faciales y simulaciones DSD] para [diagnóstico, planificación, seguimiento y comunicación con el profesional]; y/o el dictado por voz que puede captar su voz, con las condiciones de [enlace]. No autorizo su uso en redes sociales, publicidad, docencia, investigación ni entrenamiento de modelos sin autorización adicional. Las imágenes necesarias para la ficha se conservan al menos 15 años desde el último ingreso. Puedo revocar usos futuros.

## 7. Checklist operativo antes de atender menores

- [ ] Plantilla de menor revisada por abogado y odontólogo, con campos de representante, edad, audiencia/assent y profesional.
- [ ] Registro de consentimiento con campos de representante (migración + RPC + RLS + prueba SQL).
- [ ] UI y PDF muestran representante y tipo de firmante; no atribuyen la firma al paciente.
- [ ] Reserva pública pregunta edad/tutor y bloquea reserva sin representante.
- [ ] Imágenes/DSD y voz de menores con consentimiento del representante; sin marketing.
- [ ] WhatsApp/CRM bloquea marketing a menores.
- [ ] Capacitación al personal sobre interés superior, autonomía progresiva y audiencia.
- [ ] Revisión legal del régimen vigente y del que entra el 15-10-2027.

## 8. Preguntas abiertas para el abogado

1. ¿Qué edades y qué tipo de datos exigen consentimiento del representante bajo la ley vigente y bajo la 21.719? ¿Cómo se aplica la regla de datos sensibles de menores de 16?
2. ¿Debe firmar también el adolescente? ¿Cómo se documenta su assent/audiencia?
3. ¿Cómo se acredita la representación legal (documento, declaración, verificación)? ¿Qué datos del representante pueden pedirse?
4. ¿Cómo se tratan imágenes, DSD y voz de menores? ¿Se requiere autorización judicial en algún caso?
5. ¿Puede un adolescente de 14–17 consentir por sí mismo la atención, imágenes, voz o WhatsApp? ¿Y la reserva?
6. ¿Cómo se aplica el “no marketing a menores”? ¿Qué sanciones hay?
7. ¿Qué cambia exactamente el 15-10-2027 y qué debemos preparar desde ya?
8. ¿Cómo se ejerce el derecho de acceso/supresión de un NNA y quién lo solicita?
9. ¿Qué retención y resguardo especial aplican a datos de NNA? ¿Hay reglas de imágenes de NNA en la Ley 21.719 o reglamentos?
10. ¿Se requiere evaluación de impacto (DPIA) específica para datos de NNA?
