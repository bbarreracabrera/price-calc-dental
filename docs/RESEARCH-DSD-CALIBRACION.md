# RESEARCH — DSD Calibración fotográfica + Versionado del proyecto

Fecha: 2026-12-20. Base del repo: `9505e75` (fix(stl) PR #8).
Alcance: (1) calibración fotográfica real (mm/px) para DSD 2D con referencia conocida, (2) incertidumbre de medición fotográfica, (3) landmarks estándar del smile, (4) proporciones estéticas como guías (no reglas universales), (5) decisiones de diseño del código.

## 1. Por qué calibrar: la escala mm/px no viene gratis en una foto 2D

Una foto frontal es una proyección 2D: sin un objeto de longitud conocida en el mismo plano que los dientes, cualquier medida en "px" es arbitraria. El protocolo fotográfico de DSD exige distancia estandarizada (≈ 1 m, cámara a la altura de los ojos) precisamente para limitar la distorsión de perspectiva (Coachman & Yoshinaga, DSD Video & Photo Protocol; DSD Planning Center, sección "PROTOCOLS"), y la literatura de fotografía clínica insiste en el encuadre/luz estandarizados como base de las líneas de referencia faciales (Jafri et al. 2020).

Tres vías de calibración documentadas en la literatura DSD:

1. **Regla / objeto de referencia físico en la foto.** La fotografía cefalométrica usa desde hace décadas una regla milimetrada metálica como referencia de corrección de magnificación (Han et al. 2019). En DSD/estética se digitaliza una regla y se reescala hasta igualar una medida conocida del modelo de yeso; esa "regla digital calibrada" se usa como representación de las dimensiones reales (Mahmood/Wittneben-style workflow: *Predictable Restorative Work Flow... Virtual Smile Design Principle*, J Esthet Restor Dent 2015, DOI 10.2341/13-295-s: mide 10,5 mm × 8 mm del incisivo central en el modelo y calibra la regla digital). También existe una "régua milimetrada para fotografias odontológicas" como accesorio de calibración estandarizada (Silva et al. 2021, DOI 10.34117/bjdv7n11-009).
2. **El propio incisivo central con valor medido clínicamente.** El flujo DSD clásico mide el incisivo central en el modelo de yeso (o con caliper clínico) y transfiere la medida al software para calibrar la regla digital (Souza et al. 2017, ARCH Health Invest, DOI W2898960699/OpenAlex W2898960699). Un estudio con el software DSD oficial calibró automáticamente con la altura incisogingival del central medida con caliper al 0,1 mm (Nouh et al. 2021, J Orthod Sci, DOI 10.4103/jos.jos_79_20). El contraster negro (fondo intraoral) es parte del protocolo para la foto retraída donde se dibuja/verifica la referencia (J Esthet Restor Dent 2015, DOI 10.2341/13-295-s; Coachman & Calamita, "Communication in Esthetic Dentistry").
3. **Valor promedio poblacional (fallback).** Cuando no hay referencia en la foto, solo queda un promedio antropométrico. La altura media del incisivo central superior en adultos está en torno a **10,2–10,4 mm** (Radia et al. 2016: 10,28 mm, DE no reportado por sexo combinado; Hossain et al. 2013: media 10,37 mm, DE 0,90, rango 7,25–11,75 mm; Orozco-Varo et al. 2015: longitud media 10,23 mm). El ancho medio es 8,58–8,71 mm (Melo et al. 2019: 8,58 mm; Orozco-Varo et al. 2015: 8,71 mm). **El código ya usaba 10,4 mm como promedio; lo mantenemos como fallback explícito, con aviso visible.**

**Decisión:** el dentista dibuja en la foto una línea sobre la referencia conocida (regla, contraster con longitud conocida, o el propio incisivo central con su valor ingresado) y el sistema calcula `px/mm = píxeles_de_la_línea / mm_conocidos`. La escala se guarda **por foto** dentro del proyecto DSD (`dsdProject.projectImages[].calibration`), porque cada foto tiene su propia distancia/enfoque.

## 2. Incertidumbre de la medición fotográfica (fundamento del ±X%)

Evidencia recolectada:

- Fotografía dental (DSLR y smartphone a ≥ 24 cm) frente a escaneo: **las medidas lineales no difieren**; la distorsión es despreciable con fines documentales y "Dentists can rely on DSLR and smartphone cameras... for smile designs providing comparable and reliable linear measurements" (Moussa et al. 2021, BioMed Res Int, DOI 10.1155/2021/3910291).
- Fotogrametría odontológica (revisión sistemática 2026): errores de medida cefalométricos < 1 mm y de arcadas < 0,5 mm; alta reproducibilidad, pero la mayoría de estudios es in vitro (Pioterek et al. 2026, Dent Med Probl, DOI 10.17219/dmp/205471).
- Fotos oclusales estandarizadas vs modelos: error aleatorio < 0,48 mm (fotos) vs < 0,43 mm (modelos); diferencias inter-método ≈ 0,2 mm o menores en el sector anterior (Normando et al. 2011, Eur J Orthod, DOI 10.1093/ejo/cjq149).
- Smartphone con protocolo estandarizado vs medición clínica directa: sesgo lineal 0,066–0,095 mm, límites de acuerdo 95% dentro de ±1,0 mm, CCI ≥ 0,95 (Behera et al. 2026, DOI 10.66669/cineforum.v66is6.1617).
- Regla calibrada en imágenes: error medio 0,07–0,26 mm en distancias lineales (Kimoto & Garrett 2006, J Oral Rehabil, DOI 10.1111/j.1365-2842.2006.01663.x).
- **Cuidado con la medida individual:** para Little's Irregularity Index, los límites de acuerdo foto-vs-modelo a nivel individual fueron −1,97 a +1,29 mm aunque el ICC fue 0,986: "for the mean value of a group of subjects, the photographic method is valid, but care is needed in interpreting an individual measurement" (Almasoud & Bearn 2009, AJO-DO, DOI 10.1016/j.ajodo.2009.01.031).

**Decisión de producto** (constantes en `src/utils/dsdCalibration.js`, documentadas aquí):

| Método | Incertidumbre mostrada | Justificación citada |
|---|---|---|
| `reference_line` (regla/contraster dibujado sobre la referencia) | **±3%** | Con longitud conocida en el mismo plano, el error dominante es la línea dibujada + distorsión residual; a ~1 m la distorsión es despreciable (Moussa 2021; protocolo DSD 1 m) y la regla calibrada erra 0,07–0,26 mm (≈1–3% en un incisivo de ~10 mm) (Kimoto & Garrett 2006). |
| `incisor` (incisivo central con valor ingresado por el clínico) | **±5%** | El valor se mide con caliper al 0,1 mm (Nouh 2021) pero la transferencia al plano de la foto añade error de dibujo/paralaje; se aplica el margen inter-método de la literatura (<0,5 mm ≈ 5% en 10 mm) (Normando 2011; Pioterek 2026). |
| `average` (fallback 10,4 mm fijo, sin calibración de la foto) | **±9%** | La variabilidad poblacional domina: DE 0,90 mm sobre media 10,37 mm ≈ ±8,7% (≈ ±1 DE) (Hossain 2013). |

La banda de incertidumbre se calcula como `mm ± mm × incertidumbre` y se muestra en la UI y en el reporte. Es una banda de comunicación, no un intervalo de confianza estadístico: se declara así en la UI.

## 3. Landmarks estándar del smile (los que ya dibuja el studio, ahora con ids estables)

- **Líneas de referencia horizontales (interpapilar e intercomisural) y vertical (línea media facial)**: base del análisis DSD; se cruzan para medir simetría y cant (Jafri et al. 2020; Coachman & Calamita, flujo "The cross" + "Digital facebow").
- **Línea media dental vs facial**: coincide en ~94,3% de la población general; para cuantificar la desviación en fotos 2D, los puntos de referencia de la nariz (alas de la nariz) dan el menor error de medida frente a rotaciones de cabeza (Melo et al. 2020, BMC Oral Health, DOI 10.1186/s12903-020-1031-y; Alarabi et al. 2019, Int Orthod, DOI 10.1016/j.ortho.2019.03.014).
- **Línea/curva de la sonrisa y arco de sonrisa**: la sonrisa consonante (curva incisal paralela al labio inferior) es lo predominante (~80%) y el "arco consonante" con el borde incisal tocando o rozando el labio inferior es el patrón de la sonrisa promedio (Tjan et al. 1984, J Prosthet Dent, DOI 10.1016/s0022-3913(84)80097-9; Melo et al. 2020).
- **Show incisal en reposo**: la guía clásica de ~2 mm en reposo solo aplica a labio recto; con labio moderado/alto se prefieren 4–5 mm (Yong et al. 2022, AJO-DO, DOI 10.1016/j.ajodo.2021.07.015; hallazgo consistente en Pashapour et al. 2024). El borde incisal en reposo se referencia mejor en los caninos (más reproducibles) y el labio superior se alarga con la edad, reduciendo el show (Walter et al. 2021, J Prosthet Dent, DOI 10.1016/j.prosdent.2021.04.005).
- **Show incisal en sonrisa**: la sonrisa media (dientes hasta el segundo premolar visible) es la más frecuente (84,3%; 61,4% muestra hasta 2.º premolar) (Melo et al. 2020).

**Decisión:** los landmarks del proyecto se normalizan a una lista con `id` estable (`landmark.midline`, `landmark.interpupillary`, `landmark.commissural`, `landmark.smile_curve`, `landmark.incisal_edge`) y puntos en coordenadas normalizadas 0–1, para que el versionado/diff compare siempre los mismos ids aunque cambien los píxeles.

## 4. Proporciones: guías editables, nunca reglas universales

- La proporción áurea solo aparece en 14–25% de dentición natural y RED no es constante hacia distal; el "porcentaje áureo" (22/15/13%) es más estable pero dependiente de la población (Ramani & Murthy 2008, J Conserv Dent, DOI 10.4103/0972-0707.43413).
- 75% de los dentistas norteamericanos prefirió RED sobre la áurea para dientes de longitud normal; aplicar la áurea universalmente "should be reconsidered" (Ward 2007, J Esthet Restor Dent, DOI 10.1111/j.1708-8240.2007.00114.x).
- En 384 sujetos, las dimensiones reales no cumplieron áurea, RED ni porcentaje áureo (Melo et al. 2019, Sci Rep, DOI 10.1038/s41598-018-36770-w). Confirmado en población urbana india 2026: "ni la proporción áurea ni la RED se observaron de forma consistente... el diseño individualizado es más apropiado" (Cureus, DOI 10.7759/cureus.113953).
- Ratios corona ancho/largo de referencia: central 78% (sin desgaste, Magne et al. 2003, DOI 10.1016/s0022-3913(03)00125-2) a 85% (corona clínica, Orozco-Varo et al. 2015, DOI 10.1016/j.prosdent.2014.11.006); PDI/RED del código usa 0,75–0,82 como guía.

**Decisión:** sin calibración, las "medidas en mm" de las guías son estimaciones derivadas del fallback; con calibración pasan a mm reales de la foto. En ambos casos la UI declara que son guías editables de comunicación.

## 5. Decisiones de implementación (mapeo a código)

1. `src/utils/dsdCalibration.js` (nuevo): métodos de calibración con su incertidumbre, `computeCalibration()` (px/mm desde referencia conocida), conversión `pixelsToMm`/`mmToPixels`, banda de incertidumbre y descripción para UI; adaptador `normalizeCalibration()` para proyectos viejos (un `pixelPerMM` suelto se trata como método `average`).
2. `DSDStudio.jsx`: modo de dibujo **Calibrar** (línea sobre la referencia), formulario de método + mm conocidos, tarjeta "Calibración activa" con escala e incertidumbre, aviso ámbar visible si se usa el fallback de 10,4 mm; todas las cajas/guías siguen usando `pixelPerMM`, ahora con escala real; el reporte incluye calibración.
3. `dsdProject.js`: `schemaVersion` (2), `landmarks[]` normalizados con ids estables, `versions[]` con fecha + diff (`diffDsdVersions`), adaptador que **preserva claves legadas** (`normalizeDsdProject` ahora propaga campos desconocidos en vez de descartarlos).
4. `DSDTab.jsx` + `dsdImages.js`: la calibración se guarda por foto en el proyecto; cada guardado de diseño agrega una versión con fecha al `dsdProject`.
5. `smileStyles.js`: textos de personalidad/marketing reemplazados por descripciones geométricas neutras (la presentación ya era neutral; ahora el catálogo también).
6. Disclaimer de export/PNG: banda ampliada con "Medidas sujetas a calibración", además del disclaimer de simulación existente.

## Límites

- Una foto 2D no corrige por sí sola la inclinación de cabeza ni el paralaje: la calibración transfiere la escala del plano de la referencia; protocolos de captura estandarizados siguen siendo responsables (protocolo DSD: distancia ~1 m, cámara nivelada).
- La banda de incertidumbre es orientativa y se basa en errores reportados en la literatura para protocolos estandarizados; no sustituye la validación clínica ni predice el resultado.
- Las proporciones (RED/áurea/Chu/PDI) siguen siendo guías de comunicación; la evidencia muestra que no son universales.
