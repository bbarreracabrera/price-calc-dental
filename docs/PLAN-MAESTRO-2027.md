# Plan maestro ShiningCloud / Chronoa — lanzamiento 2027

**Fecha:** 20-12-2026 · **Estado:** síntesis para decisión del dueño · **No es cotización formal**

Fuentes completas (en `analysis/` y copia en el Escritorio):

- `product-experience-plan.md` — revisión como cliente, 30 hallazgos y plan paso a paso.
- `cost-plan-2027.md` — costos, márgenes, escenarios y fuentes oficiales.
- `marketing-plan.md` — mercado, nombre, oferta, canales, copy y calendario.

---

## 1. Resumen en una página

La app ya tiene un activo real en la ficha clínica (Resumen, odontograma por caras, periodontograma, evolución sellada). El problema ya no es “faltan funciones”: es que **hay datos clínicos que se pierden, botones que no hacen lo que prometen y una landing que promete más que el producto**. Para enero la prioridad es **confiabilidad y foco**, no sumar módulos.

Decisiones que ordenan todo lo demás:

1. **Nombre:** `chronoa.com` está tomado; `chronoa.cl`, `chronoadental.cl`, `chronoasolutions.cl`, `shiningcloud.cl` y `shiningclouddental.cl` estaban libres el 19-12-2026 (NIC Chile). “Shining” choca con Shining 3D; “Chronoa” choca con Dragon Ball/cripto. Si se cambia, debe ser **rebranding completo antes de fin de diciembre**; si no, mantener ShiningCloud 12 meses y registrar `shiningclouddental.cl`. Nunca dos marcas.
2. **Precios:** publicar **netos + IVA**. Solo $9.990 queda con margen insuficiente si incluye soporte; conviene self-service/anual o $11.990–$12.990. Pro recomendado **$29.990**; Lab **$14.990–$16.990**.
3. **IA:** el bot de texto cuesta bastante menos que $5.000/clínica/mes; ese monto puede ser un **add-on** con margen. WhatsApp Business sí es un riesgo de margen: cobrar packs o exigir número/cuenta de cada clínica; no incluir 500 mensajes “gratis”.
4. **Almacenamiento:** 1 GB/paciente es techo de cuota, no bolsa. CBCT de 400 MB y egress pueden costar más que el plan; migrar a R2 y vender add-ons (50 GB $9.990 o 10 GB $2.990), no regalar paquetes grandes.
5. **Marketing:** enero es **soft launch** con 12–20 clínicas fundadoras y 3–5 labs, sin pauta fuerte; campaña pública en marzo y ExpoDent en abril. Presupuesto recomendado CLP 2,1 M dic–mar (piso ~$520 k). Meta realista a 12 meses: 15–35 clínicas; 100 clínicas es una meta de ~3 años.
6. **Gate de privacidad:** no prometer “datos seguros/cifrados” ni lanzar con pacientes reales hasta cerrar consentimiento de imágenes faciales, bucket privado y política de retención/borrado. La Ley 21.719 ya está vigente.

---

## 2. Lo que hay que arreglar antes de vender (P0 producto)

Lo más grave, verificado en código por el agente de experiencia:

1. **Guardar una pieza en odontograma borra su periodontograma.** `ToothModal` no preserva `p.clinical.perio[id]` al guardar desde modo diente. Reproducible: PD 3/2/3 en 18 → caries → guardar.
2. **La dentición no es por paciente:** `odontogramType` es global y `perioDentition` local; la voz valida con la dentición equivocada.
3. **La voz puede escribir en la pieza de otro paciente:** `toothModalData.id` y buffer no se limpian al cambiar de paciente; undo restaura la ficha completa. El ejemplo “Diente 14 caries, avanza” no funciona.
4. **Agenda:** no se puede marcar “Atendida”; canceladas cuentan como de hoy/próxima cita; Día oculta citas sin profesional; alergias solo en Semana.
5. **Inicio:** la agenda de hoy está enterrada; filas sin onClick; “Utilidad Neta del Mes” usa 90 días; gráfico de 6 meses con 90 días; fechas con un día corrido por zona horaria.
6. **Inventario/Supply:** lápiz de edición muerto, Supply inalcanzable, catálogo equivocado e ids incompatibles.
7. **Estética:** 291 usos de pasteles antiguos (242 con contraste insuficiente), 910 `font-black`; onboarding viejo. No requiere rediseño: terminar la migración.
8. **Odontograma/perio poco legibles:** dientes ~28 px, caras 7–12 px, trazos ~0,5 px, rellenos casi blancos; BOP/O’Leary duplicados y fila Nota que no guarda.

**Regla de oro:** no agregar funciones nuevas mientras exista un P0 de datos, botón muerto o promesa falsa.

---

## 3. Plan paso a paso

### Fase 0 — Antes de enero (20–31 dic, ~8–10 días de desarrollo)

Objetivo: que ninguna acción borre datos, muestre una fecha/saldo incorrecto o prometa algo inexistente.

| Paso | Contenido | Días |
|---|---|---:|
| 0.1 | **Blindar datos clínicos:** preservar perio al guardar pieza; dentición por paciente y única para odonto/perio/voz; guardado seguro con confirmación/Deshacer; tests | 2–3 |
| 0.2 | **Aislar estado por paciente y voz:** limpiar `toothModalData`/buffer/undo al cambiar paciente; no meter comandos al buffer; validar piezas FDI reales; ejemplo de voz correcto | 1–2 |
| 0.3 | **Agenda e Inicio:** estados “Atendida/No asistió”, excluir canceladas de hoy/próxima cita, profesional obligatorio, alergias en Día, orden “Hoy” en Inicio, etiquetas de dinero honestas, fechas con `America/Santiago` | 2–3 |
| 0.4 | **Cerrar callejones muertos:** inventario editable o retirar edición; Supply fuera de menú; quitar promesas/ítems sin vista; revisar roles y menús | 1–2 |
| 0.5 | **Privacidad mínima:** bucket privado/URLs firmadas para imágenes clínicas; borrado real en Storage; consentimiento de imágenes; backup/restore probado | 2–3 |

Si solo hay 3 días: hacer 0.1, 0.2 y 0.4. Validar con tests unitarios y una pasada manual por rol.

### Enero 2027 (4 semanas) — MVP vendible

1. **Inicio “Hoy”:** siguiente paciente, agenda del día, pendientes/alertas y dinero debajo; filas navegables, loading y vacíos.
2. **Dictado de notas editable** en Evolución y observaciones de pieza; micrófono en modal de odontograma; arreglar comandos de hallazgos. No dictado ambiental ni comandos en toda la app todavía.
3. **Odontograma y periodontograma presentables:** mayor tamaño/contraste, leyenda, colores claros, anatomía más creíble; perio completo (BOP/O’Leary una vez, notas que guarden, furca, denominadores por dientes examinados).
4. **Agenda con cierre real** de cita (Atendida/No asistió) y **inventario confiable**. Finanzas solo con correcciones de etiquetas/fuentes.
5. **Cobro MP:** cerrar prueba de pago aprobado/webhook, polling/reconciliación, estado de link y refund; mantener comprobante interno sin prometer SII.
6. **DSD 2D:** cerrar P0 restante (calibración real, consentimiento/privacidad, versionado JSON/landmarks); presentarlo como simulación de comunicación, no predicción.

**Explícitamente fuera de enero:** SII/e-receta, voz por comandos en toda la app, dictado ambiental con IA, marketplace de insumos, CAD/CAM 3D, rediseño integral.

### Febrero–marzo 2027

- Voz en más superficies (Anamnesis, Recetas, Agenda) con cap de minutos y proveedor evaluado; dictado ambiental solo con privacidad resuelta.
- Odontograma con anatomía más realista y hallazgos con mejor visualización; periodontograma con evolución y comparación entre controles.
- Inventario real: catálogo propio, edición, proveedores y movimientos.
- Onboarding/importación con un export real de Dentalink; plan de migración autoservicio.
- Reconciliación de pagos, reportes del dueño y planes/gating de suscripción.

### Q2 2027 y después

- Bot WhatsApp/IA con piloto pagado y tope por clínica; confirmaciones automáticas.
- SII/e-receta con proveedor certificado (requiere decisión y credenciales).
- DSD 3D / CAD/CAM como integración con laboratorios; no antes.
- Optimización de almacenamiento (R2) y add-ons de capacidad.

---

## 4. Costos y precios: lo esencial

Base: 1 USD = CLP 1.010; precios netos + IVA; mix 50% Solo / 40% Pro / 10% Lab; 60 GB/clínica y 15 GB egress; sin WhatsApp API, voz cloud ni soporte incluido.

- **100 clínicas (base):** ingreso $1.629.000/mes; infraestructura $393.568 (24,2%); contribución tras soporte $827.110 (50,8%); resultado con 0,5 FTE ($2,5 M): **−$1,67 M/mes**. Equilibrio ≈302 clínicas (≈151 con 0,25 FTE).
- **Contribución/cuenta a 100 clínicas:** Solo $9.990 → $2.315 (23,2%); Pro $19.990 → $11.673; Pro $24.990 → $16.484; Pro $29.990 → $21.294 (71,0%); Lab $12.990 → $5.201.
- **Recomendación de precios:** Solo self-service/anual o $11.990–$12.990; Pro $29.990; Lab $14.990–$16.990; publicar +IVA. Si los precios son con IVA incluido, Solo cae a ~8,6% de contribución.
- **IA:** $5.000/clínica/mes es 10–20× el costo de un bot de texto (base ~$262/clínica/mes; pesado off-peak ~$1.236; pesado peak ~$2.472). Sirve como add-on; protege margen y cupo.
- **WhatsApp:** tarifa Chile (oct-2026): marketing $78,49; utility/auth/service $17,66 por mensaje entregado; 1.000 mensajes de servicio gratis/mes por número. 500 utility/Pro/mes cuesta $8.829; si Pro los regala, la contribución a 100 cae de 50,8% a 29,1%. MVP: click-to-chat + email, packs (250/$7.990; 500/$14.990) o WABA/número de cada clínica.
- **Voz:** Web Speech API $0 por defecto; DeepSeek ASR ~$1.718 por 880 min/clínica/mes; Deepgram ~$4.266; Google ~$14.221. Poner cap de minutos (p. ej. 300/mes en Pro).
- **Storage:** 150 GB/30 GB a 100 clínicas → $570.518/mes (35%). Migrar a Cloudflare R2 reduce ~53,5% a 100 y convierte el add-on en negocio; no vender 50 GB a $4.990 con Supabase.
- **Desarrollo:** 650–1.110 h ≈ $18,2–31,1 M/año a $28k/h; mantención 0,25–0,5 FTE. No está incluido en el margen bruto.
- **Marketing:** techo $3,0 M por 3 meses + $500–800k/mes; CAC caja $100k, CAC total $240k. Objetivo: CAC ≤$60k y soft launch; 100 clínicas es meta ~3 años.

Todo es **estimación con tarifas de lista**, no cotización; confirmar IVA, tipo de cambio, volumen real de CBCT, dueño del WABA y si la IA va incluida o como add-on.

---

## 5. Marketing y lanzamiento

- **Posicionamiento:** “la consulta dental que atiende sola” — ficha + imágenes/CBCT + laboratorio + cobro, precio publicado. No pelear de frente con IA barata ni con SII; Dentalink/NacarOS/Odeen/Dentidesk/VitalDesk ya ocupan esos discursos.
- **Audiencia inicial:** dentistas solos y clínicas pequeñas sin secretaria; dueño que atiende y cobra.
- **Landing actual promete de más:** boletas por abono (no hay SII), cumplimiento Ley 20.584/firma electrónica, “precio fijo de por vida”, recordatorios automáticos e importación Dentalink sin validar. Corregir antes de cualquier campaña.
- **Oferta:** planes Solo/Pro/Lab + add-ons; “Fundador” = precio congelado 12 meses, no de por vida. IA $5.000 solo como lista de espera hasta piloto.
- **Secuencia:** soft launch enero con 12–20 clínicas fundadoras y 3–5 labs (venta directa, referidos, contenido orgánico); campaña pública marzo; ExpoDent abril. No hacer pauta fuerte en enero por vacaciones.
- **Canales:** LinkedIn, Instagram, grupos de dentistas, sociedades/colegios, referidos, contenido de casos sintéticos, webinars/WhatsApp; presupuesto recomendado CLP 2,1 M dic–mar (piso $520k).
- **Métricas:** 12–20 pilotos enero; 20–26 pagando y 4–6 labs al 31-mar (meta base); CAC ≤$60k; retención; activación (primer presupuesto/cobro en 7 días); NPS.

---

## 6. Decisiones que necesito de ti

1. **Nombre:** ¿Chronoa (rebranding completo antes del 27-dic) o mantener ShiningCloud 12 meses y registrar `shiningclouddental.cl`?
2. **Precios:** ¿aceptas publicar **+IVA** con Solo $11.990–$12.990 / Pro $29.990 / Lab $14.990–$16.990? ¿O mantienes $9.990 como precio fundador self-service?
3. **IA/WhatsApp:** ¿IA como add-on de $5.000 y WhatsApp con packs/número propio de cada clínica, o WhatsApp incluido en Pro (con riesgo de margen)?
4. **Almacenamiento:** ¿aprobamos migrar a R2 y vender add-ons (50 GB $9.990 o 10 GB $2.990)? ¿O seguimos en Supabase con cuota más estricta?
5. **Privacidad y DSD:** ¿congelamos el uso clínico de DSD 2D y cualquier promesa de “datos seguros” hasta cerrar consentimiento, bucket privado y versionado?
6. **Alcance enero:** ¿aceptas el MVP propuesto (Fase 0 + Inicio Hoy + dictado de notas + odonto/perio presentables + Agenda/Inventario + cobro MP), dejando SII/e-receta/voz total/3D para después?
7. **Validación clínica:** ¿quién valida odontograma, periodontograma y dictado antes de publicar? Idealmente tú y un colega.
8. **Marketing:** ¿apruebas el soft launch de enero con 12–20 fundadores y presupuesto acotado (piso ~$520k / recomendado $2,1M dic–mar)?

**Siguiente acción inmediata propuesta:** cerrar P0 de datos (perio, dentición, voz entre pacientes) y el gate de privacidad antes de seguir sumando funciones; en paralelo, una prueba real de pago MP de bajo monto para cerrar el webhook.
