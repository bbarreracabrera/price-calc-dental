# Consentimiento de imágenes clínicas, faciales y DSD — texto revisado

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR NI USAR SIN REDLINE — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Reemplazo propuesto de la plantilla `imagenes` de `src/constants.js:115-118`. Insumos: `analysis/legal-review-chile-2027.md` §4.4 y §5.3; `docs/REMEDIACION-2026-12-19.md` §37/50; `analysis/research-dsd-workflow.md` (recomendaciones de consentimiento granular y DSD como simulador de comunicación estética); coordinación con `architect` (`main` `27e6158`). **Coordinación con `dsd-researcher`:** se intentó contactar por mensaje; al cierre no hubo respuesta (límite de cupo de subagentes). Este texto se basa en el informe DSD y en el código; el dueño/`dsd-researcher` debe confirmar los puntos de la sección 7 antes de publicar.
> **Problema del texto actual:** no menciona DSD, DICOM/STL, ni la retención de 15 años; promete “solicitar la eliminación de las imágenes” sin salvedad legal. El gate `hasImageConsent` es de cliente; DSD guarda directo a Storage; hay imágenes legacy; GIF/fallback y DICOM/PDF/STL conservan metadatos.

## 1. Estado real al corte (para el abogado)

- Existe plantilla y gate de consentimiento de imágenes en cliente (`hasImageConsent` acepta cualquier consentimiento firmado cuyo tipo contenga “imagen”, sin versión ni alcance); el bucket `patient-images` es privado (verificado en su momento), URLs firmadas, borrado real con auditoría y retiro de EXIF en JPG/PNG/WebP.
- **No hay enforcement de servidor** del gate: un usuario autenticado podría subir directo a Storage si las policies lo permiten; **DSD guarda PNG directo a `patient-images` sin consultar el gate**; las policies de Storage no están versionadas en el repo.
- Imágenes legacy sin consentimiento específico siguen visibles; la política dice que no se autorizan retroactivamente.
- **Limitaciones de metadatos:** GIF no se re-codifica; si falla la decodificación se sube el original con metadatos; DICOM/PDF/STL no se sanan (pueden contener nombre, institución, fechas). No hay verificación en servidor de que el archivo sea el procesado. `getPublicUrl` residual en `uploadHandlers.js` y `DSDTab.jsx`.
- **DSD:** el módulo es un simulador 2D de comunicación estética; no predice resultados clínicos; no hay reconocimiento facial ni identificación biométrica; el PNG generado se guarda en `patient-images` y puede quedar vinculado a la ficha. El investigador DSD recomienda finalidades granulares y compuerta de consentimiento.
- **Menores:** sin campos de representante; ver [`08-MENORES.md`](08-MENORES.md).
- `patient_consents` append-only (sello de servidor) ya existe, pero sin versión de texto versionada, sin campos de representante y con `consent_version` por defecto `v1`.

## 2. Texto propuesto — Consentimiento para imágenes clínicas, faciales y DSD (v1.1)

**Título:** Consentimiento para imágenes clínicas, faciales y simulaciones DSD — versión [1.1] — [fecha]

> Yo, **[nombre]**, RUT [•], en mi calidad de paciente / padre, madre, tutor o representante legal de **[nombre del menor]**, autorizo a **[Clínica]**, RUT [•], domicilio [•], a registrar, almacenar y usar las imágenes clínicas y faciales que se obtengan durante mi atención (fotografías intraorales y faciales, radiografías, estudios de imagen, DICOM/CBCT, STL y las simulaciones o imágenes DSD generadas a partir de ellas) para las siguientes finalidades: **diagnóstico, planificación y seguimiento de mi tratamiento** y, cuando corresponda, **comunicación de una simulación estética con mi profesional**.
>
> Entiendo que estas imágenes son datos sensibles y que se almacenan en un entorno privado con acceso restringido al equipo tratante, con URLs firmadas temporales. La clínica usa Chronoa Solutions y proveedores de infraestructura [•] para almacenar y procesar las imágenes; algunos pueden procesarlas fuera de Chile, según se indica en la política de privacidad [enlace]. **No autorizo** su uso en redes sociales, publicidad, docencia, investigación ni entrenamiento de modelos sin una autorización adicional, separada y por escrito. No se usan para identificación biométrica automatizada ni reconocimiento facial.
>
> Entiendo que las imágenes que forman parte de mi ficha clínica se conservarán por al menos **15 años desde el último ingreso de información** (Ley 20.584 y Decreto 41/2012), y que puedo revocar este consentimiento para usos futuros y solicitar la eliminación de las imágenes que no sean necesarias para la ficha o para cumplir una obligación legal. Si la imagen debe conservarse como parte de la ficha, se mantendrá solo para fines clínicos o legales y no para nuevos usos. La revocación no afecta la atención ya prestada ni la atención futura. La eliminación en la ficha se realiza de forma real en el almacenamiento y se audita; pueden persistir copias en respaldos hasta su rotación [plazo].
>
> Entiendo que las simulaciones DSD son representaciones referenciales de comunicación estética y no constituyen un diagnóstico, una predicción ni una garantía del resultado clínico. [Si se entrega copia digital:] Se me podrá entregar una copia de la simulación para conversarla con mi profesional; no se publicará en redes ni se usará en marketing sin mi autorización adicional.
>
> [Para representantes:] Declaro que soy el padre/madre/tutor/representante legal de [nombre del menor], que fui informado/a y que el niño, niña o adolescente fue oído/a según su edad y madurez.
>
> Declaro haber recibido la información, haber podido hacer preguntas y que me fueron respondidas. Se me entregó copia de este documento. Puedo revocar este consentimiento escribiendo a [correo] o solicitándolo en [clínica].
>
> Nombre y firma del paciente / representante: ______________________
> RUT: ______________ Fecha y hora: ______________
> Nombre y firma del profesional que informa: ______________________
> Versión del documento: [1.1] · Registro de firma: [ID/hash] · Teléfono/correo de contacto: [•]

**Notas para el abogado:**
- Sustituir `[•]`, `[enlace]`, `[plazo]` con datos verificados; incluir proveedores/país solo si están confirmados.
- Si la clínica hará usos opcionales (redes, docencia, investigación, marketing), agregar casillas separadas, **no premarcadas**, con finalidad, plazo, retiro y sin condicionar la atención; no usar este mismo consentimiento para ellos (ver sección 3).
- Si algún día se usa reconocimiento facial o verificación de identidad, eliminar “no se usan para identificación biométrica” y cumplir el art. 16 ter de la Ley 21.719 (sistema, finalidad, plazo, derechos, consentimiento expreso); hoy no se usa.
- Para menores de 14 y datos sensibles de 14–16, el representante debe firmar; registrar identidad; ver [`08-MENORES.md`](08-MENORES.md).
- La eliminación en respaldos puede demorar; informar el plazo real cuando se conozca.
- Validar si DSD requiere consentimiento aparte o casilla adicional; se propone que la finalidad “comunicación de simulación estética” quede cubierta expresamente en este consentimiento y que se registre la finalidad/versión del proyecto DSD.

## 3. Autorización opcional separada (solo si existe el uso; hoy NO se usa)

> **Autorización opcional — usos adicionales de imágenes.** [ ] Autorizo el uso de [imágenes/simulación] para **[redes sociales / publicidad / docencia / investigación]** en [canal/ámbito], por [plazo], sin que ello sea necesario para mi atención. Entiendo que puedo retirar esta autorización en cualquier momento para usos futuros escribiendo a [correo]. [Firma aparte y fecha.] Esta casilla no está premarcada.

**Regla:** no condicionar la atención; no usar imágenes de pacientes en landing/marketing sin autorización separada, documentada y revisada por abogado; verificar que las imágenes de la landing sean mockups/sintéticas o tengan autorización. Para NNA, no marketing.

## 4. Aviso previo a la carga (microcopy)

> **Antes de subir imágenes:** las fotografías clínicas y faciales son datos sensibles. Se usarán para diagnóstico, planificación, seguimiento y, si corresponde, simulación DSD, y se conservarán como parte de su ficha por al menos 15 años desde el último ingreso de información. No se publicarán ni usarán para marketing, docencia o investigación sin su autorización adicional. Se retiran los metadatos EXIF/GPS cuando el formato lo permite; DICOM, PDF, STL y GIF pueden conservar metadatos. [Ver consentimiento y política.]

## 5. Registro y evidencia (propuesta)

Extender `patient_consents` (o tabla equivalente) con: `consent_version` real del texto, `text_hash`, `scope` (`clinical_images`, `dsd_simulation`, `optional_use`), `signed_by_type`, datos del representante (ver [`08-MENORES.md`](08-MENORES.md)), `professional_name/email`, `captured_by`, `signed_at` servidor, `ip_address`, `user_agent`, `status`, `revoked_at`, `revocation_reason`, vínculo al estudio/imagen. El gate debe validarse en **servidor** (Edge Function/RLS) y cubrir también el guardado DSD; no confiar solo en el cliente. La firma es electrónica simple; el hash cliente + sello de servidor no acredita autenticidad ni sustituye firma avanzada.

## 6. Imágenes legacy, metadatos y DSD

- **Legacy:** definir si se conservan como parte de la ficha, se restringen usos opcionales, se pide reconsentimiento en la próxima atención o se eliminan si no son necesarias; documentar caso a caso. No borrar prueba clínica sin evaluación.
- **Metadatos:** documentar que GIF/fallback y DICOM/PDF/STL pueden conservar metadatos; evaluar sanitización de DICOM/PDF o advertir; no usar imágenes fuera de la ficha sin anonimizar.
- **DSD:** guardar con consentimiento vigente que cubra la finalidad de simulación; registrar versión del proyecto y finalidad; no usar para diagnóstico/predicción; mostrar disclaimer de simulación referencial; marca de agua/versión [según dsd-researcher]; no biometría; no marketing.
- **URLs:** eliminar `getPublicUrl` residual para bucket privado; guardar solo `path` y firmar al mostrar; probar E2E de bucket privado y de acceso cruzado entre clínicas.
- **Servidor:** validar MIME/magic bytes/tamaño en servidor; versionar policies de Storage; documentar límites (CBCT 400 MB, cuota 1 GB/paciente es solo cliente).

## 7. Puntos a confirmar con `dsd-researcher` / dueño antes de publicar

1. Finalidades reales del DSD: ¿diagnóstico/planificación/seguimiento, simulación estética y comunicación con el paciente? ¿Alguna otra (p. ej. derivación a laboratorio, presentación de casos)?
2. ¿DSD guarda PNG en `patient-images`? ¿Se requiere consentimiento aparte o basta la finalidad “simulación estética” en este consentimiento?
3. ¿Hay identificación biométrica, reconocimiento facial, publicación en landing/marketing, docencia o investigación con imágenes de pacientes? (Se asume que no; confirmar.)
4. ¿Qué cambios de DSD (v2, calibración, versionado, disclaimer, marca de agua, presentación) afectan el texto o el aviso?
5. ¿Hay compartición de imágenes/DSD con laboratorios o terceros? Si sí, requiere finalidad, destinatario, consentimiento y evaluación de transferencia.
6. ¿Qué limitaciones de metadatos y de imagen deben declararse al paciente?

## 8. Preguntas abiertas para el abogado

1. ¿Un consentimiento por finalidad o uno con finalidades enumeradas? ¿DSD es finalidad clínica cubierta o requiere casilla aparte?
2. ¿Cómo se redacta la revocación sin prometer eliminar lo que la ficha debe conservar? ¿Qué decir sobre respaldos?
3. ¿Qué hacer con imágenes legacy y con imágenes de NNA?
4. ¿Cómo se debe documentar el consentimiento de imágenes para que sea evidencia robusta (versión, firma, representante, sello, testigo, PDF)?
5. ¿Qué obligaciones aplican a metadatos DICOM/PDF/STL y a imágenes faciales? ¿Se requiere DPIA?
6. ¿Qué se puede decir en landing/marketing sobre DSD (“simulación estética”, “no predice resultados”) sin publicidad engañosa?
7. ¿Se requiere autorización adicional para compartir imágenes/DSD con laboratorios o terceros?
