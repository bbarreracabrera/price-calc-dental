# Términos y Condiciones — observaciones y redline propuesto

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> `legal-docs` (`task-39`), 20-12-2026. Basado en `analysis/legal-review-chile-2027.md` §4.2 y §8.3; `docs/REMEDIACION-2026-12-19.md` §52; `docs/PENDIENTES.md` A2/G1. Debe revisarse contra el `LegalText.jsx` vigente al momento de publicar: §52 reporta que ya se retiraron “Propiedad Absoluta” y “grado bancario” y se cambió “borrador de trabajo” por “versión de trabajo pendiente de validación”. **No doy por hecho que el texto actual coincida con el del snapshot `d419f10`.** Las citas de línea son del informe legal.

## 1. Redline propuesto por cláusula

| Materia / texto del informe | Problema | Redacción propuesta (para redline) |
|---|---|---|
| Aceptación “al suscribirse y utilizar” (L27-29) | Aceptación por uso puede ser débil; sin versión, fecha ni registro | “Al crear una cuenta o utilizar el Servicio, el Usuario declara haber leído y aceptado esta versión [x] de los Términos. El uso continuado tras una actualización material implica aceptación, salvo [•]. Registrar aceptación (usuario, fecha, versión, hash).” |
| “Naturaleza del Servicio… IA… periodontograma por voz… no reemplaza el criterio” (L31-37) | “IA” puede sobreprometer; no dice que es herramienta de apoyo; no aclara relación médico-paciente ni voz/ambiental | “Chronoa es una herramienta de gestión y apoyo documental; no diagnostica, no prescribe, no trata y no sustituye el juicio del profesional. El profesional tratante es responsable de la atención, del diagnóstico, del plan, de la información y de los consentimientos. La transcripción por voz es un borrador editable y puede contener errores; el profesional debe revisarlo. No use el Servicio para urgencias.” |
| “Propiedad Absoluta… pertenecen íntegramente al Usuario… únicamente custodio y procesador tecnológico” (L39-47) | Los datos personales no son propiedad absoluta; “custodio” no es rol legal; “únicamente” ignora datos propios de Chronoa | “La clínica es responsable del tratamiento de la ficha y de los datos de sus pacientes y conserva la titularidad de sus registros. Los pacientes son titulares de sus datos y conservan los derechos que les reconoce la ley. Chronoa actúa como encargada del tratamiento respecto de los datos de pacientes, conforme al DPA y a la política de privacidad, y como responsable de los datos de cuentas, facturación y uso del sitio. Chronoa no adquiere propiedad sobre los datos de pacientes.” |
| “encriptación de grado bancario e infraestructura segura… usuario único responsable de claves” (L51-53) | “Grado bancario” no es estándar verificable; publicidad engañosa; la responsabilidad del usuario no elimina deberes de Chronoa | “Usamos TLS en tránsito, cifrado en reposo del proveedor de infraestructura, control de acceso por roles, registro de auditoría y respaldos [según plan verificado]. La seguridad es una responsabilidad compartida: el Usuario debe proteger sus credenciales y cerrar sesión en equipos compartidos; Chronoa responde por sus propios deberes de seguridad y confidencialidad. No hay cifrado de extremo a extremo ni garantía absoluta.” |
| “No vender, ceder ni perfilar comercialmente… bajo ninguna circunstancia” (L58-60) | “No ceder” no refleja encargados ni obligaciones legales; “ni perfilar” puede chocar con seguridad; “bajo ninguna circunstancia” ignora tribunales/autoridad | “No vendemos datos de pacientes ni los usamos para publicidad de terceros, perfilamiento comercial o entrenamiento de modelos con datos identificables. Solo los comunicamos a encargados listados en la política y a autoridades cuando la ley lo exige.” |
| Responsabilidades del Usuario: normativa sanitaria, exportaciones/respaldos (L65-67) | No puede trasladarse toda la carga de respaldo/seguridad; D41 exige respaldos al prestador y Chronoa debe facilitarlos | “El Usuario debe cumplir la normativa sanitaria y de protección de datos aplicable, obtener los consentimientos y mantener la confidencialidad de sus credenciales. Chronoa mantiene respaldos y medidas técnicas conforme al contrato y a la política de seguridad; el Usuario puede exportar sus datos en los formatos disponibles. Ambas partes colaboran en derechos, incidentes y conservación.” |
| Limitación: no responsable por lucro cesante, pérdida por contraseñas, cortes, tope 3 meses (L74-77) | Exoneración total puede ser objetable por dolo/culpa grave o normas imperativas; no se puede renunciar a derechos de titulares ni deberes de confidencialidad | “En la máxima medida permitida por la ley…; nada en estos Términos excluye responsabilidad por dolo o culpa grave, ni los derechos irrenunciables de los titulares de datos o de los consumidores. La limitación no se aplica a incumplimientos de confidencialidad, seguridad o protección de datos. [Validar tope y exclusiones.]” |
| Ausencias | Sin DPA, anexo de subencargados, cláusula de incidentes, devolución/eliminación al término, ley aplicable, versión, aceptación registrada | Añadir secciones y anexos; firmar DPA por separado; enlazar política y lista de subencargados; regular terminación, transición, devolución y conservación legal. |

## 2. Cláusulas que faltan (propuesta de estructura)

1. **Identidad del proveedor:** razón social, RUT, domicilio, correo; versión y fecha de los Términos.
2. **Rol y relación con la clínica:** la clínica es responsable; Chronoa encargada; no relación médico-paciente con Chronoa; el profesional decide.
3. **Uso aceptable:** prohibición de tratar datos sin base legal, de enviar marketing sin opt-in, de usar el Servicio para urgencias, de compartir credenciales, de subir contenido ilícito.
4. **Consentimientos y derechos:** la clínica obtiene consentimientos; Chronoa asiste; canal de derechos; conservación legal.
5. **Seguridad y responsabilidad compartida:** medidas reales; deberes del usuario; notificación de incidentes; sin garantía absoluta.
6. **Subencargados y transferencias:** remisión al DPA y a la lista vigente.
7. **Pagos, suscripciones y planes:** precios, IVA, renovación, cancelación, reembolsos, mora; coherencia con la landing y con Mercado Pago; funciones “en preparación” claramente marcadas.
8. **Propiedad intelectual:** software, marca, activos de terceros (RAO MIT, Servier CC BY 4.0, etc.), licencias y créditos; datos de la clínica y derechos de pacientes.
9. **Disponibilidad, soporte y continuidad:** nivel de servicio, ventanas de mantención, backups [según plan verificado], RPO/RTO; no prometer disponibilidad no medida.
10. **Terminación y transición:** exportación en formato estructurado, plazos, devolución/eliminación, conservación legal de la ficha, obligaciones subsistentes.
11. **Limitación de responsabilidad y seguro:** máxima medida permitida; excluir dolo/culpa grave y derechos irrenunciables; revisar tope; seguro [•].
12. **Indemnidad:** por usos ilícitos del usuario, datos que ingresa, instrucciones; con límites legales.
13. **Ley aplicable, solución de controversias y notificaciones:** Chile; [tribunales/arbitraje/mediación]; correos.
14. **Versionado y aceptación:** registro de versión/fecha/hash; aviso de cambios materiales; no aceptación tácita de cambios materiales.
15. **Privacidad y DPA:** enlace a la política, al DPA y a subencargados; el DPA prevalece en protección de datos.
16. **NNA y datos sensibles:** reglas especiales; no marketing a menores.
17. **IA y voz:** borrador editable, revisión humana, sin diagnóstico autónomo; aviso de IA si se activa; no uso para entrenamiento.
18. **Fuerza mayor, comunicaciones electrónicas y miscelánea.**

## 3. Afirmaciones a evitar (landing, ventas, docs)

| Evitar | Por qué | Alternativa defendible |
|---|---|---|
| “Cumplimos la Ley 21.719” / “la ley ya rige desde diciembre 2026” / “la Agencia ya nos fiscaliza” | La 21.719 entra el 15-10-2027; no hay certificación de cumplimiento | “Aplicamos las Leyes 19.628 y 20.584 y estamos adecuando nuestros procesos a la Ley 21.719, que entra en vigencia el 15-10-2027.” |
| “Los datos están 100 % en Chile” / “no salen de Chile” | Supabase, Vercel, Resend, OpenAI, Meta pueden procesar fuera; región no verificada | “Trabajamos con proveedores que pueden procesar datos fuera de Chile; la lista, países y garantías están en la política.” |
| “Cifrado de grado bancario” / “AES-256 en todos los datos clínicos locales” / “cifrado de extremo a extremo” | No existe “grado bancario”; AES local cubre solo la cola offline; no hay E2E | “TLS en tránsito, AES-256 en reposo del proveedor, RLS y control de acceso; la cola offline usa AES-256-GCM; no es cifrado de extremo a extremo.” |
| “Propiedad absoluta de la clínica” / “los datos son nuestros” | Los pacientes conservan derechos | “La clínica es responsable y titular de sus registros; los pacientes conservan sus derechos; Chronoa es encargada.” |
| “Consentimiento verificado” / “firma digital” / “documento público” | El hash cliente + sello no acredita autenticidad; firma electrónica simple | “Registro de firma electrónica simple con hash y copia append-only con sello de servidor; no es firma avanzada ni instrumento público.” |
| “IA que diagnostica” / “reemplaza al dentista” / “100 % preciso” | Hoy es transcripción literal (ASR) + parser; errores posibles | “Dictado asistido como borrador editable; el profesional revisa, edita y decide; no diagnostica ni reemplaza el juicio clínico.” |
| “WhatsApp oficial” / “recordatorios masivos automáticos” / “ilimitado” | Sin app/API en producción; depende de Meta | “Recordatorios con opt-in; conexión del número propio en piloto; el número y la cuenta son de la clínica.” |
| “Retención de 15 años garantizada” / “borramos todo a solicitud” / “eliminación inmediata de respaldos” | No hay job/acta; la ficha se conserva por ley | “Conservamos la ficha por al menos 15 años desde el último ingreso; si no hay obligación legal, eliminamos o bloqueamos; los respaldos rotan según [plazo].” |
| “Producto vendible legalmente” / “100 % seguro” / “ficha electrónica certificada” / “art. 10 bis cumplido” | No hay sustento; el gate legal está abierto | Describir solo funciones reales y estado de validación legal; no prometer certificaciones ni cumplimiento. |
| “Datos anónimos” / “desidentificados” sin prueba | Los datos de salud/imágenes identifican o permiten identificar | “Datos agregados/seudonimizados solo cuando corresponde y con medidas de seguridad; no afirmamos anonimato sin prueba.” |

## 4. Verificaciones antes de publicar

- [ ] Redline del abogado incorporado y versión/fecha definidas.
- [ ] Revisar el `LegalText.jsx` vigente (no solo el snapshot del informe) y confirmar que no quedan frases prohibidas.
- [ ] Coherencia entre Términos, Política, DPA, aviso de reserva, landing, correos y documentación interna.
- [ ] Retirar o marcar “en preparación” funciones no implementadas (Lab Pro, multi-técnico, trabajos externos, análisis de ingresos, facturación SII, etc.).
- [ ] Precios y planes unificados; “gratis”, promociones y “fundadores” con condiciones claras.
- [ ] Enlaces a política, subencargados y DPA operativos.
- [ ] Registro de aceptación (usuario, fecha, versión, hash) implementado.
- [ ] Revisión de cláusulas de limitación, arbitraje y ley aplicable por abogado.
- [ ] Documentación interna (`docs/PENDIENTES.md`, ventas) sin afirmaciones de cumplimiento no verificado.

## 5. Preguntas abiertas para el abogado

1. ¿Qué cláusulas actuales son nulas o riesgosas (limitación, exoneración, tope de 3 meses, arbitraje)?
2. ¿Cómo debe redactarse la aceptación y su registro para que sea oponible?
3. ¿Qué afirmaciones de landing/ventas son publicidad engañosa bajo Ley 19.496? ¿Cómo se coordina con el SERNAC?
4. ¿Qué obligaciones de consumidor aplican en la relación B2B con clínicas/dentistas?
5. ¿Cómo se limita la responsabilidad por daños derivados de un error de transcripción o de una brecha, sin vulnerar normas imperativas?
6. ¿Se requiere seguro de responsabilidad civil/cyber? ¿Qué coberturas?
7. ¿Qué ley aplicable y mecanismo de solución de controversias recomienda?
8. ¿Qué cláusulas de continuidad, exportación y devolución de datos deben incluirse?
