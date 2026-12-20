# Investigación PERIO E2/SEPA — decisiones clínicas con fuentes (2026-12-20)

**Alcance:** decisiones D-CLIN del periodontograma para E2/SEPA: furca por grado, denominadores BOP, umbral/objetivo O'Leary, `examNote` global, dentición mixta, restauración de estado y snapshot v2. Cada decisión incluye la fuente que la respalda y cómo se implementó.

**Regla transversal conservada (E1):** vacío ≠ 0. Un sitio sin dato (`''`, `'-'`, `null`) nunca se convierte en 0 ni infla denominadores de manera artificial; los sitios cuentan como "sondados" solo si tienen dato real o marca registrada.

---

## 1. Furca: POR GRADO (decisión del dueño), escala Hamp 0–3

**Decisión del dueño (dentista):** furca por grado, **por pieza** (per-tooth), NO por sitio. Se conserva el modelo actual `furcation` 0–3 dentro de cada pieza (`clinical.perio[pieza].furcation`). `furcationSites` (por sitio) queda como clave futura preservada por el adaptador pero no se usa.

**Justificación con literatura:** la escala de **Hamp, Nyman & Lindhe (1975)** es un sistema de **3 grados por pieza multirradicular**, medido por pérdida de inserción horizontal en la furca:

- Grado I: pérdida horizontal < 3 mm (≈ 1/3 del ancho de la pieza).
- Grado II: pérdida horizontal > 3 mm sin atravesar la furca (cul-de-sac).
- Grado III: destrucción horizontal "through-and-through" que atraviesa toda la furca.

Fuentes:
- BMC Oral Health 2015, tabla comparativa de sistemas: el sistema de 3 puntos de Hamp et al. 1975 frente al de 4 puntos de Glickman 1953. https://bmcoralhealth.biomedcentral.com/articles/10.1186/1472-6831-15-s1-s5/tables/5
- Sophie Well, Hamp Furcation Degree (cita: Hamp SE, Nyman S, Lindhe J. Periodontal treatment of multirooted teeth: results after 5 years. J Clin Periodontol. 1975;2(3):126-135). https://sophiewell.com/tools/hamp-furcation/
- Dental Height, Hamp's Classification (grados y descripción clínica). https://www.dentalheight.com/furcation-involvement-classification/

**Implementación:** el valor 0 = sin compromiso (no está en la escala original de Hamp; es el estado "sin furca comprometida" de la app). UI: clic cicla 0→1→2→3→0 y el color/etiqueta usa la paleta boutique con leyenda "Furca (Hamp)". El PDF y los tests no cambian la semántica del campo.

## 2. BOP: denominador = sitios sondados; umbrales 10% / 25%

**Decisión:** BOP % = sitios con sangrado / **sitios sondados** (sitios con dato de PD, MG o marca BOP), sobre piezas presentes (excluye ausentes), en la dentición activa. Antes el denominador era presencia×6 aunque el sitio no tuviera dato, lo que diluía el porcentaje en examenes parciales.

**Justificación con literatura:**
- **Lang & Tonetti 2003** (PRA/SPT): el % de BOP se calcula sobre los sitios sondados; "<10% de las superficies" = riesgo bajo de recurrencia; ">25%" = alto riesgo de ruptura periodontal; 25% fue el punto de corte entre estabilidad y recurrencia a 4 años (Joss et al. 1994); 20–30% define mayor riesgo (Claffey 1990, Badersten 1990). https://www.perio-tools.com/pra/downloads/Lang_&_Tonetti_2003.pdf
- **Joss, Adler & Lang 1994** (J Clin Periodontol): pacientes con BOP medio ≤20% tienen riesgo significativamente menor de pérdida de inserción; ≥30% concentra 2/3 de las pérdidas. DOI 10.1111/j.1600-051x.1994.tb00737.x
- **Lang et al. 1996 (Ausencia de BOP)**: valor predictivo negativo 98% de la ausencia sostenida de BOP como indicador de estabilidad. DOI 10.1111/j.1365-2710.1992.tb01203.x
- **Clasificación 2018 (AAP/EFP, Caton et al., J Periodontol 2018)**: BOP como medida primaria; corte de 10% de sitios con BOP para diferenciar salud/gingivitis. DOI 10.1002/jper.18-0157

**Implementación:** bandas de riesgo **<10% bajo, 10–25% moderado, >25% alto** (ya eran las de la UI; ahora el denominador es el correcto y la tarjeta muestra "de N sitios sondados"). Constantes en `src/utils/perioE2.js` (`BOP_LOW_PCT = 10`, `BOP_HIGH_PCT = 25`).

**Regla del denominador (caso borde):** un sitio cuenta como sondado si tiene PD con dato, MG con dato o **BOP verdadero**. Un `false`/`0` explícito en BOP sin PD/MG **no** prueba sondeo: la UI materializa `[false, false, false]` en toda la cara al escribir un solo toggle (artefacto de escritura de la grilla), por lo que un false no distingue "sondeado sin sangrado" de "nunca sondeado". Con PD o MG reales en el sitio, el sitio entra al denominador aunque su BOP sea false.

## 3. O'Leary (Plaque Control Record): 4 superficies, objetivo ≤ 20%

**Decisión:** se conserva el cálculo actual (4 superficies por pieza presente: vestibular, mesial, distal, lingual/palatino; sin fila de placa en la grilla, decisión ya tomada). Se **unifican las bandas** (la UI usaba 15/25 y el PDF decía <20%): **≤10% excelente, ≤20% aceptable/objetivo terapéutico, >25% deficiente**. En UI: verde <10, ámbar 10–25, rojo >25; objetivo impreso "<20%".

**Justificación:**
- **O'Leary TJ, Drake RB, Naylor JE. The plaque control record. J Periodontol 1972;43(1):38**: % de superficies con placa sobre el total de superficies examinadas, 4 superficies por pieza (mesial, distal, vestibular, lingual); piezas ausentes fuera del conteo.
- Umbrales de uso clínico: ≤10% "excelente" (meta de mantenimiento/implantes); ≤20% "aceptable" (umbral mínimo antes de SRP/cirugía/implante); >25% "pobre". https://dentelts.com/learn/frameworks/oleary-plaque-index ; https://sophiewell.com/tools/plaque-control-record/ ("≤10% good plaque control; some references use 20%"); https://eliexplains.org/subjects/nbdhe-review/... (meta razonable ≤10%, algunos usan 15–20% con destreza comprometida).

**Implementación:** `OLEARY_GOAL_PCT = 20` y `olearyRiskBand()` en `src/utils/perioE2.js`; tarjeta del PDF y tarjeta de UI leen la misma constante.

## 4. `examNote` global por examen + `dateISO` por snapshot

**Decisión:** cada snapshot v2 de `clinical.perioHistory` lleva:
- `schemaVersion: 2` (sello del snapshot, independiente del `schemaVersion: 3` por pieza del adaptador),
- `dateISO` (ISO-8601 del momento de guardado; `date` visual en es-CL se conserva),
- `examNote` (nota global del examen, opcional, la escribe el dentista al cerrar la ficha).

`getSnapshotNoteSummary` ya prefería `examNote` sobre `notes` (E1), por lo que historial y PDF lo muestran sin cambios adicionales. El diff de restauración y la comparativa del PDF usan `dateISO` para ordenar cuando existe.

## 5. Snapshot v2 con diff real entre snapshots

**Decisión:** `comparePerioSnapshots(a, b)` (en `perioE2.js`, patrón de `diffSnapshots.js`) compara sitio a sitio: PD/MG por cara e índice, BOP/supuración por sitio, movilidad, furca y nota por pieza. Devuelve estructura (`changes[]` con pieza/cara/campo/índice/antes/después) + conteo de sitios cambiados; la UI de historial muestra "Δ N sitios" entre el snapshot y el anterior.

**Justificación:** la evolución periodontal se interpreta por cambios por sitio (Lang et al.: pérdida ≥2 mm de inserción como umbral de progresión; el diff del app muestra el cambio crudo sin declarar progresión clínica). Fuentes: DOIs del punto 2.

## 6. Dentición mixta en la grilla

**Decisión:** se mantiene el modelo de la app (dentición única por paciente en `clinical.dentition`): en "mixto" se montan las 4 arcadas (adulto + temporal) como bloques separados con etiqueta; los denominadores (BOP, O'Leary, NIC) respetan la dentición activa y excluyen piezas ausentes. La grilla SEPA etiqueta cuadrantes: 1/2 (superior adulto), 4/3 (inferior adulto), 5/6 y 8/7 (temporales, numeración FDI de la IADR para dentición primaria).

**Justificación:** la numeración FDI de cuadrantes 1–4 (adulto) y 5–8 (temporal) es la usada por la clasificación y los registros periodontales estándar (Caton et al. 2018, DOI 10.1002/jper.18-0157; tabla SEPA/EFP). El registro por 6 sitios por pieza (3 vestibulares + 3 linguales/palatinos) es el estándar del examen periodontal (ver también Minenna, Farina & Trombelli 2005, parámetros del diagnóstico periodontal, OpenAlex W6995562832).

## 7. Recesión en la grilla (lectura derivada, sin campo nuevo)

**Decisión:** la recesión se muestra como fila derivada de solo lectura: cuando MG < 0 (margen apical al CEJ), la grilla muestra |MG| en la fila "Recesión". No se agrega un campo almacenado nuevo (NIC = PD + MG ya permite reconstruirla; esquema aditivo y sin migración destructiva). Convención: MG positivo = margen coronal al CEJ; MG negativo = recesión (NIC = PD + MG).

## 8. Restauración de estado (bug E1)

**Diagnóstico:** al navegar de pieza con `goToAdjacentTooth` (App.jsx) el modal siguiente se montaba **sin** `perio`, por lo que la UI mostraba vacíos y "Guardar Clínica" escribía `{}` sobre la pieza destino, borrando su periodontograma. Además la pieza origen se guardaba con reemplazo crudo (sin adaptador) y `setPerioData` recibía la forma legada.

**Decisión:** la navegación guarda la pieza origen por el adaptador (`updatePatientPerioTooth`, preserva claves desconocidas/legadas y sella `schemaVersion`), y monta la pieza destino con `editablePerioTooth` (base de edición normalizada, sin convertir vacíos en 0). Lógica extraída a `adjacentPerioTooth()` en `perioE2.js` para testarla en Node. `setSelectedToothId` también normaliza con `editablePerioTooth`. El guardado del modal sella con `stampPerioTooth`.

## 9. Esquema y migración

- `PERIO_SCHEMA_VERSION` 2 → **3** en `perioData.js` (sello aditivo por pieza; nunca degrada versiones futuras; `schemaVersion` vive dentro de la pieza, no como clave hermana de `clinical.perio`).
- Snapshot v2: `snapshot.schemaVersion = 2` (nuevo sello del snapshot).
- Sin migración SQL ni migración de datos: todo vive en `patients.data` (JSONB); los campos nuevos (`dateISO`, `examNote`, `schemaVersion` del snapshot) son aditivos y los snapshots v1 siguen leyéndose (el diff y el PDF toleran su ausencia).
- Integración tolerante: `perioData.js` preserva claves legadas/futuras por pieza (`furcationSites`, `plaque_*`, etc.).

## Tabla de decisiones

| Decisión | Valor adoptado | Fuente principal |
| --- | --- | --- |
| Furca | Por grado 0–3 por pieza (Hamp 1975; 0 = sin compromiso) | BMC Oral Health 2015 tabla 5; Sophie Well (Hamp 1975) |
| Denominador BOP | Sitios sondados (PD/MG/BOP con dato) en piezas presentes | Lang & Tonetti 2003; Joss et al. 1994 |
| Bandas BOP | <10% bajo, 10–25% moderado, >25% alto | Lang & Tonetti 2003 |
| O'Leary | 4 superficies/pieza presente; ≤10% excelente, ≤20% aceptable, >25% deficiente | O'Leary et al. 1972 |
| BOP como medida primaria | Corte 10% salud/gingivitis (referencia de clasificación) | Caton et al. 2018 (10.1002/jper.18-0157) |
| examNote / dateISO | Por snapshot v2, aditivo | Decisión de producto (informe E1 §9) |
| Dentición mixta | Arcadas separadas adulto/temporal, denominadores por dentición activa | FDI / Caton et al. 2018 |
| Recesión | Fila derivada de MG<0, sin campo nuevo | Convención NIC = PD + MG |
| Restauración de estado | Adaptador + base de edición normalizada al navegar pieza | Bug E1 |
| Vacío ≠ 0 | Se conserva de E1 | Adaptador perioData.js |
