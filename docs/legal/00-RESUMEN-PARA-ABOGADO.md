# Resumen y encargo de revisión legal — Chronoa Solutions

> **BORRADOR PARA REVISIÓN DE ABOGADO — NO PUBLICAR — NO CONSTITUYE ASESORÍA LEGAL.**
> Preparado por `legal-docs` (`task-39`), 20-12-2026, a partir de `analysis/legal-review-chile-2027.md`, `docs/REMEDIACION-2026-12-19.md` §37/50/51, `docs/PENDIENTES.md` y coordinación con `architect`. Documento de trabajo; no es dictamen ni recomendación profesional.

## 1. Para quién y para qué

**Para:** abogado chileno habilitado que asesorará a Chronoa Solutions, idealmente con experiencia en protección de datos personales, salud digital y consumo.
**Para qué:** revisar, corregir y validar el paquete de documentos legales de Chronoa antes de usar la plataforma con **pacientes reales y datos identificables** en el soft launch 2027, y dejar una hoja de ruta hacia la **Ley 21.719** (vigencia **15-10-2027** por Ley 21.855).

**Se solicita al abogado:**
1. Un **redline** de la Política de Privacidad v1.1, Términos y Condiciones, avisos de reserva, consentimientos (voz, imágenes/DSD, menores) y del DPA modelo.
2. Un **dictamen de alcance y roles** (clínica responsable / Chronoa encargada; si algún flujo cambia el rol) y de la **cadena de subencargados y transferencias internacionales**.
3. Respuesta a las **53 preguntas** de [`03-CHECKLIST-ABOGADO.md`](03-CHECKLIST-ABOGADO.md), en especial: retención y supresión, ARCO/ARSOP, incidentes, menores, voz/IA, WhatsApp y art. 10 bis de la Ley 20.584.
4. Una **opinión escrita sobre el art. 10 bis** (acreditación de plataformas de salud digital) y la interoperabilidad del art. 13 de la Ley 20.584 (ver [`09-ART-10-BIS-PREGUNTA-ABIERTA.md`](09-ART-10-BIS-PREGUNTA-ABIERTA.md)).
5. Una **recomendación de go/no-go legal** por hito: piloto interno; soft launch con dentistas; uso con pacientes reales; activación de voz con proveedor; activación de WhatsApp/bot; venta a clínicas más grandes.
6. La lista de **afirmaciones permitidas y prohibidas** para landing, ventas y documentación interna.

**Lo que este paquete no es:** no es un informe legal, no certifica cumplimiento, no reemplaza la revisión de contratos, configuración de producción, pólizas ni términos de proveedores. No se revisaron contratos/DPA reales, región de Supabase, backups/PITR, configuración de bucket/RLS, ni pólizas.

## 2. El producto en una página

Chronoa Solutions es un software de gestión odontológica (ficha clínica, agenda, presupuestos, pagos, imágenes, odontograma/periodontograma, DSD y borradores por voz) para clínicas y dentistas independientes en Chile. La clínica o dentista contrata el Servicio y atiende a sus pacientes. El sistema trata datos de salud, imágenes clínicas/faciales, consentimientos, datos de pago y datos de usuarios de la clínica.

**Roles que se proponen y se piden validar:**
- **Clínica o dentista contratante:** responsable del tratamiento de la ficha y de los datos de sus pacientes; decide finalidades y bases; informa y obtiene consentimientos; responde derechos e incidentes ante sus pacientes.
- **Chronoa Solutions:** **encargada** del tratamiento de los datos de pacientes por cuenta de la clínica, conforme al DPA; **responsable** de sus propios datos (cuentas de clínicas/profesionales, facturación, prospectos, visitantes del sitio, soporte). No usa datos de pacientes para marketing, venta, perfilamiento comercial ni entrenamiento de modelos.
- **Proveedores:** encargados/subencargados según [`02-SUBENCARGADOS.md`](02-SUBENCARGADOS.md) (Supabase, Vercel, Resend, Mercado Pago; OpenAI y Meta/WhatsApp previstos pero **no activados**).

**Pregunta al abogado:** confirmar si esta separación es correcta en todos los flujos (voz, DSD, soporte, analítica futura, bot) y cómo documentarla en DPA, política y términos.

## 3. Marco normativo de referencia (según informe legal; verificar texto oficial)

| Norma | Estado al 20-12-2026 | Relevancia |
|---|---|---|
| Ley 19.628 (texto vigente) | Vigente | Consentimiento (art. 4), datos sensibles (arts. 2 g y 10), mandato escrito (art. 8), diligencia (art. 11), derechos (arts. 12-13) |
| Ley 20.584 (texto BCN 16-02-2026) | Vigente | Ficha = dato sensible (art. 12); consentimiento informado (art. 14); conservación 15 años e interoperabilidad (art. 13); art. 10 bis (acreditación) |
| Decreto 41/2012 | Vigente | Ficha clínica: contenido (art. 6 d), respaldos/seguridad (art. 8), registro de accesos (art. 9), **15 años desde el último ingreso de información** (art. 11), eliminación mediante acta protocolizada ante notario para privados (art. 12) |
| Decreto 31/2012 y Decreto 38/2012 | Vigentes | Contenido y constancia del consentimiento informado; el reglamento específico es el Dto. 31/2012 |
| Ley 19.799 | Vigente | Firma electrónica simple (art. 2 f), avanzada (art. 2 g), validez (art. 3), valor probatorio y fecha (art. 5) |
| Ley 19.496 | Vigente | Comunicaciones promocionales (art. 28 B); publicidad y consumo. Proyecto “No Molestar” en tramitación al corte: **watch item**, no norma vigente |
| **Ley 21.719** | **Vigencia diferida al 15-10-2027** (Ley 21.855) | Nuevo estándar: derechos ARSOP + bloqueo, consentimiento, datos sensibles/biométricos/NNA, DPA/subencargados, transferencias, seguridad, brechas, DPIA, sanciones. Los textos deben sobrevivir al cambio |
| Ley 21.668 | Vigente | Introduce art. 10 bis y modifica art. 13 de la Ley 20.584 (acreditación e interoperabilidad) |

**No afirmar** que la Ley 21.719 rige en enero de 2027 ni que existe certificación de cumplimiento. **No hay plazo legal fijo de 72 horas** en la ley chilena para notificar brechas: la 21.719 usa “sin dilaciones indebidas”; 72 h es buena práctica importada del GDPR. Los plazos internos del DPA y del protocolo de incidentes quedan a definición del abogado.

## 4. Estado de implementación que el abogado debe conocer (no es cumplimiento)

**Existe y es útil como base:**
- Registro **append-only** `patient_consents` con sello de servidor y RPC `record_patient_consent`; RLS restrictiva; falla cerrada si no se registra. El JSON editable del paciente sigue siendo la vista de la ficha. **No es firma electrónica avanzada ni prueba de autenticidad**: el hash se calcula en el cliente y el sello no acredita identidad.
- Se retiró “Verificado”; ahora se muestra “Registro con hash (no verificado)”.
- Opt-in de comunicaciones separado y **no premarcado** (`emailReminders`, `marketingWhatsApp`, `marketingEmail`, todos `false` por defecto); `send-reminders` falla cerrado; CRM bloquea recall sin `marketingWhatsApp`; link de baja por email firmado (HMAC-SHA256, TTL 90 días) y función `communication-unsubscribe`.
- `voice-transcribe` desplegada con OpenAI `gpt-transcribe`: JWT, límite 6 MB/90 s, magic bytes, cuota, kill switch, sin loguear audio ni texto; **sin `OPENAI_API_KEY`** → 503. `VITE_VOICE_PROVIDER` **no activado**; Web Speech **apagado** por defecto (`VITE_ENABLE_BROWSER_VOICE` off). Aún sin consentimiento, DPA, ZDR/no-entrenamiento: **bloqueante antes de activar**.
- Bucket `patient-images` privado verificado en su momento, URLs firmadas, borrado real con auditoría, retiro de EXIF en JPG/PNG/WebP; gate de consentimiento de imágenes en cliente. **No hay enforcement de servidor** para el gate; DSD guarda directo a Storage; imágenes legacy; GIF/fallback y DICOM/PDF/STL conservan metadatos.

**No existe / está abierto (no afirmar lo contrario):**
- DPA firmado por clínica, aceptación en onboarding, DPA con proveedores, anexo contractual de subencargados, evaluación de transferencias.
- Retención: sin job/calendario, sin bloqueo de hard-delete, sin acta de eliminación ni soporte de protocolización; sin política de backups.
- Derechos: sin procedimiento ARCO/ARSOP publicado, sin registro de solicitudes, sin portabilidad estructurada.
- Incidentes: sin plan probado, sin roles, sin registro; sin plazo pactado en DPA.
- Seguridad/gobernanza: sin DPIA, sin DPO/delegado, sin ROPA, sin registro de accesos/exportaciones, sin backups/PITR ni restauración verificada, sin región confirmada; sin MFA administrativo documentado.
- Menores: sin campos de representante/edad/audiencia en el consentimiento; la plantilla de “menor” existe pero `signed_by` toma el nombre del paciente; la reserva no pregunta edad/tutor.
- Reserva pública: texto de consentimiento genérico, sin enlace, sin identificación de la clínica responsable, sin opt-in separado, con `api.ipify.org`.
- Art. 10 bis / interoperabilidad: no abordado en el producto; reglamentación en desarrollo; **pregunta abierta**.

## 5. Las decisiones que se piden al dueño/abogado antes de pacientes reales

1. **Alcance y roles:** ¿Chronoa es encargada en todos los flujos? ¿Hay corresponsabilidad en voz, DSD, soporte o bot? ¿Quién obtiene consentimientos y responde derechos?
2. **DPA por clínica:** ¿firma electrónica simple/aceptación click-wrap o firma manuscrita? ¿Autorización general de subencargados lista cerrada con aviso y oposición, o autorización específica por cada uno? ¿Plazo de transición y devolución?
3. **Transferencias:** validez de Supabase/Vercel/Resend/Mercado Pago/OpenAI/Meta bajo Ley 19.628 y 21.719; garantías y consentimiento expreso si corresponde; país/región y cláusulas.
4. **Voz:** ¿se requiere consentimiento del paciente y del profesional? ¿Basta el consentimiento específico por paciente o también aviso por clínica? ¿Qué condiciones (DPA, no-entrenamiento, retención cero, región) habilitan `voice-transcribe`? ¿Web Speech puede usarse en piloto con datos no identificables?
5. **Imágenes/DSD:** ¿un consentimiento por finalidad? ¿DSD es finalidad clínica cubierta o requiere casilla aparte? ¿Cómo se redacta la revocación sin prometer borrar lo que la ficha debe conservar? ¿Qué hacer con imágenes legacy?
6. **Menores:** edades, representante, audiencia/assent, imágenes, voz, reserva y marketing. ¿Qué cambia con la Ley 21.719?
7. **Retención y supresión:** validar cada fila del calendario; cómo armonizar supresión con conservación de 15 años; acta y protocolización; backups.
8. **ARCO/ARSOP:** canal, identificación, plazos, prórroga, bloqueo, reclamación, registro y coordinación clínica–Chronoa.
9. **Incidentes:** plazos, umbral de notificación a titulares, quién notifica a la Agencia y a la clínica, comunicaciones y evidencia.
10. **Art. 10 bis e interoperabilidad:** si Chronoa cae en el ámbito, qué reglamento/norma técnica aplica y qué hoja de ruta seguir; no prometer acreditación ni certificación.
11. **Publicidad y términos:** redline de `LegalText`; frases permitidas/prohibidas; limitación de responsabilidad; seguro; go/no-go por hito.
12. **DPO/prevención:** ¿designar delegado de protección de datos? ¿Modelo de prevención de infracciones (arts. 48-50 Ley 21.719)? ¿Desde cuándo?

## 6. Documentos que componen el paquete

Ver tabla completa en [`README.md`](README.md). Los textos marcados `[•]` requieren datos o decisiones; los textos marcados “propuesta” no son plazos legales. Las citas de proveedores (no entrenamiento, ZDR, países, subprocesadores) deben **verificarse contractualmente** antes de afirmarse en la política o en ventas.

## 7. Cierre

Este paquete reduce el espacio de la revisión: distingue lo que el sistema hace, lo que no hace y lo que no puede afirmarse. La recomendación de quien suscribe es **no usar Chronoa con pacientes reales ni activar voz, WhatsApp o marketing automatizado** hasta que el abogado entregue el redline, se firmen los DPA (clínica y proveedores), se cierre el procedimiento de derechos y retención, y se documente el go/no-go por hito. Esa recomendación es operativa y no sustituye la opinión legal.
