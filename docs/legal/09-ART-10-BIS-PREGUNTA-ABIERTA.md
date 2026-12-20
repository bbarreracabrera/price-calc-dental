# Art. 10 bis Ley 20.584 (acreditación de plataformas de salud digital) — pregunta abierta

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Este memorando **no responde** la pregunta: la formula para consulta formal al abogado. Se basa exclusivamente en lo que reporta `analysis/legal-review-chile-2027.md` §0, §1.1, §3.4 (S6) y §6.1; **no se verificó de forma independiente el texto oficial, los reglamentos ni la respuesta de la autoridad**. No afirma que Chronoa esté o no esté alcanzada, ni que exista acreditación, certificación o período de gracia aplicable.

## 1. Por qué es una pregunta abierta

- La **Ley 21.668** (publicada 28-05-2024) introdujo el **art. 10 bis** en la Ley 20.584 y modificó el art. 13 sobre **interoperabilidad** de las fichas clínicas. Según el informe legal, el art. 10 bis exige que las plataformas tecnológicas empleadas en salud digital y las que almacenan y tratan datos personales estén **acreditadas conforme a reglamentos y normas técnicas del MINSAL**.
- Al corte del informe (20-12-2026), **el MINSAL no habría dictado toda la reglamentación** y la Superintendencia de Salud describiría un **período transitorio** (circular en borrador de 23-10-2026; un borrador de norma técnica de marzo de 2026). Son documentos en borrador, **no normas finales**.
- El producto no aborda acreditación ni interoperabilidad estándar: no hay mención en la app, en la landing ni en los documentos de producto; no hay plan de certificación ni integración con ficha electrónica. El repositorio no contiene evidencia de acreditación.
- Es una obligación **distinta** de la Ley 21.719 (protección de datos) y puede afectar el producto, la comercialización y la responsabilidad de la clínica usuaria.

## 2. Lo que se sabe / no se sabe (según el informe)

| Afirmación | Estado |
|---|---|
| La Ley 21.668 modificó la Ley 20.584 e incorporó el art. 10 bis y cambios al art. 13 | Reportado por el informe; verificar texto oficial |
| El art. 10 bis exige acreditación de plataformas tecnológicas de salud digital y de las que almacenan/tratan datos personales | Reportado; verificar sujeto pasivo, alcance y excepciones |
| Existe reglamentación pendiente y un período transitorio descrito por la Superintendencia | Reportado; verificar estado actual y fuente |
| Chronoa cae en el ámbito del art. 10 bis | **NO DETERMINADO** — requiere análisis del abogado |
| Chronoa debe acreditarse o puede hacerlo la clínica | **NO DETERMINADO** |
| Chronoa debe interoperar con la ficha electrónica y en qué estándar | **NO DETERMINADO** |
| Existe un plazo o sanción concreta para Chronoa | **NO DETERMINADO** |

**No afirmar** “cumplimos el art. 10 bis”, “estamos acreditados”, “no nos aplica”, “la clínica se acredita” ni “tenemos hasta [fecha]”. Tampoco prometer “ficha electrónica certificada” ni “interoperable” en la landing o en ventas.

## 3. Preguntas para el abogado (consulta formal)

1. **Ámbito subjetivo:** ¿Chronoa Solutions, como software de gestión de fichas clínicas para clínicas y dentistas, es una “plataforma tecnológica empleada en salud digital” o una de las que “almacena y tratan datos personales” del art. 10 bis? ¿Cambia si la clínica es la que contrata y usa el software? ¿Cambia si Chronoa aloja, procesa imágenes, ofrece DSD, voz o bot?
2. **Obligación:** ¿La acreditación es exigible a Chronoa, a la clínica o a ambas? ¿Hay obligaciones directas para Chronoa como proveedor de tecnología?
3. **Reglamento y autoridad:** ¿Qué reglamento, norma técnica o estándar aplica hoy? ¿Qué autoridad acredita (MINSAL, Superintendencia de Salud, otra)? ¿Cuál es el procedimiento, costo y plazo?
4. **Estado transitorio:** ¿Qué período transitorio existe, con qué condiciones y hasta qué fecha? ¿Qué se exige mientras tanto?
5. **Consecuencias:** ¿Qué ocurre si Chronoa no está acreditada? ¿Puede la clínica ser sancionada? ¿Hay riesgo de nulidad, responsabilidad civil o penal? ¿Afecta la venta o la contratación pública?
6. **Interoperabilidad (art. 13):** ¿Qué obligaciones de interoperabilidad y de exportación estructurada aplican a la ficha que soporta Chronoa? ¿Qué estándares (p. ej. FHIR, CDA) se exigen o recomiendan? ¿Quién responde: la clínica o Chronoa?
7. **Datos personales y seguridad:** ¿Qué exigencias adicionales impone el art. 10 bis en materia de seguridad, auditoría, consentimiento, retención o derechos?
8. **Titularidad y contratos:** ¿Cómo se debe repartir la obligación en el DPA y en los términos? ¿Se requiere una declaración de la clínica o de Chronoa?
9. **Hoja de ruta:** ¿Qué pasos mínimos y en qué orden recomienda para 2027? ¿Qué documentación y evidencia debe prepararse para una eventual acreditación o fiscalización?
10. **Comunicación:** ¿Qué puede decir Chronoa en landing, ventas y propuestas sobre cumplimiento, acreditación e interoperabilidad? ¿Qué afirmaciones deben evitarse?
11. **Vigilancia:** ¿Qué fuentes oficiales y plazos de revisión recomienda para monitorear reglamentos, normas técnicas y circulares? ¿Conviene consultar formalmente a MINSAL/Superintendencia? ¿Por qué canal?

## 4. Impacto potencial en el producto (hipótesis a validar)

Si el abogado concluye que aplica, podrían requerirse, entre otros: acreditación institucional; estándares de seguridad y auditoría; registro de accesos; interoperabilidad/exportación estructurada; trazabilidad y sellos; gestión de identidad; continuidad y respaldos; procedimientos de consentimiento; y obligaciones contractuales hacia las clínicas. Nada de esto está implementado ni presupuestado al corte; no incluir en promesas comerciales sin decisión.

## 5. Qué hacer mientras tanto (recomendación operativa, no legal)

1. **No afirmar cumplimiento ni acreditación.** Retirar de landing/ventas cualquier frase que sugiera certificación, “ficha electrónica certificada” o interoperabilidad no verificada.
2. **Encargar opinión escrita al abogado** con las preguntas de la sección 3; documentar fecha, fuente y conclusión.
3. **Monitorear fuentes oficiales** (MINSAL, Superintendencia de Salud, BCN, Diario Oficial) y revisar mensualmente; archivar borradores y normas.
4. **Preparar evidencia base:** ROPA, DPA, política de seguridad, backups/PITR, registro de accesos, exportación estructurada, DPIA y política de retención. Sirven para 21.719 y para una eventual acreditación.
5. **Diseñar interoperabilidad y exportación** como capacidad evaluable, sin prometer estándares hasta que el abogado/técnico lo validen.
6. **Incluir una cláusula en el DPA** sobre cooperación en acreditación, auditoría e interoperabilidad, y sobre cambios regulatorios.
7. **Revisar el plan de producto y precios** si la acreditación implica costos o plazos.
8. **No usar la circular borrador** como norma vigente ni citarla como obligación actual.

## 6. Fuentes citadas por el informe legal (verificar vigencia y texto oficial)

- Ley 20.584 (texto BCN al 16-02-2026), arts. 10, 10 bis, 13: https://www.bcn.cl/leychile/navegar?idNorma=1039348
- Ley 21.668 (publicada 28-05-2024): https://www.bcn.cl/leychile/navegar?idNorma=1203827
- Superintendencia de Salud, circular en **borrador** de 23-10-2026 (O-78205-2026), sobre condiciones de funcionamiento, atención a distancia y verificación de identidad: https://www.suseso.gob.cl/612/articles-792641_archivo_01.pdf?ts=1792765648 — **borrador, no norma final**.
- Superintendencia de Salud, *Recomendaciones para el cumplimiento de la característica REG 1.1* (agosto 2026): https://www.superdesalud.gob.cl/app/uploads/2026/08/reg-1-1-sis.pdf — contexto de fiscalización; no es opinión sobre Chronoa.
- MINSAL, *Borrador de norma técnica / estándar de acreditación para plataformas de telemedicina* (marzo 2026): https://www.minsal.cl/wp-content/uploads/2026/03/BORRADOR-NORMA-TECNICA-ESTANDAR-DE-ACREDITACION-PARA-PLATAFORMAS-DE-TELEMEDICINA.pdf — borrador, no vinculante.
- Ley 21.719 y Ley 21.855: https://www.bcn.cl/leychile/navegar?idNorma=1209272 · https://www.bcn.cl/leychile/navegar?idNorma=1230520

**Fecha de consulta de estas fuentes en el informe:** 20-12-2026. Verificar siempre el texto oficial vigente antes de decidir.

## 7. Respuesta del abogado (a completar)

| Fecha | Consulta | Respuesta / conclusión | Fuente / documento | Decisión de producto | Responsable | Plazo |
|---|---|---|---|---|---|---|
| | | | | | | |

**Cierre:** este memorando solo ordena la consulta. No concluye que Chronoa esté alcanzada ni que esté exenta. La respuesta del abogado y la de la autoridad, si se consulta, deben documentarse y comunicarse al dueño, al arquitecto y al responsable de producto antes de modificar landing, precios o compromisos contractuales.
