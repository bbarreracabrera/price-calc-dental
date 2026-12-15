# Capturas reales de la app (`/public/screenshots/`)

Este sistema muestra **capturas reales de la aplicación** en las landings
(`/` y `/laboratorios`) en lugar de simulaciones. **No necesitas tocar
código**: basta soltar aquí los PNG con el nombre exacto del slot. En el
próximo deploy (`vite build`) la landing los levanta sola; mientras un slot
no tenga PNG, se muestra el panel mock de siempre (no se rompe nada).

## Reglas generales (para TODAS las capturas)

- Vista escritorio: ventana del navegador a **1440×900**, zoom del navegador
  al 100% (Cmd/Ctrl + 0).
- **Recorta solo el panel o pantalla** que corresponde (sin el borde del
  navegador, sin el escritorio). En macOS: Cmd+Shift+4; en Windows: Win+Shift+S.
- Formato **PNG**, fondo limpio (la app ya es crema #FBFAF8, no hace falta
  retocar). Peso razonable: si pasa de ~1,5 MB, comprime en
  https://squoosh.app sin cambiar el nombre.
- Guarda el archivo con el nombre EXACTO del slot (minúsculas, guiones):
  `public/screenshots/<slot>.png`.
- Datos de demo, no pacientes reales (Ley 19.628).

## Slots de la landing de clínicas (`/`)

### `dental-ficha.png` — Resumen de la ficha
1. Entra a una **ficha de paciente** (pestaña Resumen).
2. Paciente con algo de historial: al menos 3-4 evoluciones, condiciones en
   anamnesis y un presupuesto activo.
3. Recorta la tarjeta completa del resumen (con las pestañas visibles arriba).

### `dental-odontograma.png` — Odontograma con hallazgos
1. Ficha de paciente → pestaña **Odontograma**.
2. Prepara el estado: 3-4 hallazgos puestos con el modo pincel (caries en
   una pieza posterior, restauración en otra) para que se vea el colorcode.
3. Recorta solo el panel del odontograma (con la leyenda de colores abajo).

### `dental-periodontograma.png` — Periodontograma con sondaje
1. Ficha → pestaña **Periodontograma**.
2. Paciente con valores de sondaje registrados en un cuadrante (que se vean
   números en los 6 sitios y algún rojo de bolsillo ≥ 4 mm).
3. Recorta el panel del perio con la regla y la leyenda.

### `dental-dicom.png` — Visor CBCT/DICOM
1. Ficha → pestaña **Imágenes** (o donde cargaste un CBCT) → abre el visor.
2. Que se vea la reconstrucción MPR (axial/coronal/sagital) con imágenes
   reales cargadas.
3. Recorta solo el visor (los tres paneles), sin la barra lateral de la app.

### `dental-stl.png` — Visor STL con medición
1. Ficha → visor **STL** de un escaneo.
2. Activa la herramienta de sección y haz una medición en mm (que se vea el
   chip con la medida).
3. Recorta solo el visor 3D.

### `dental-presupuesto.png` — Plan de tratamiento
1. Ficha → pestaña **Presupuesto** con un plan con 2-3 piezas y al menos un
   abono pagado.
2. Recorta el panel del plan (líneas por pieza, abonos y saldo).

### `dental-caja.png` — Caja / honorarios
1. Abre **Caja** (Centro financiero), vista de honorarios/liquidación.
2. Debe verse al menos una fila de liquidación por profesional y el botón
   de export XLSX.
3. Recorta el panel de la vista (puedes tapar montos sensibles si quieres,
   pero mejor usa datos de demo).

## Slots de la landing de laboratorios (`/laboratorios`)

### `labs-dashboard.png` — Panel del laboratorio
1. Ingresa con una **cuenta de laboratorio** (lab tenant).
2. Panel principal con 4-5 órdenes en estados distintos (recibida, CAD/CAM,
   cerámica, lista).
3. Recorta el panel de órdenes con el encabezado del dashboard.

### `labs-catalogo.png` — Catálogo del lab
1. Con la cuenta del lab: sección **Catálogo**.
2. Con 4-6 trabajos publicados con precio y plazo.
3. Recorta la lista/tabla del catálogo.

### `labs-chat.png` — Chat por trabajo
1. Abre una orden que tenga conversación con una clínica.
2. Que se vean 3-4 mensajes de ida y vuelta (pregunta de la clínica y tu
   respuesta).
3. Recorta el panel del chat (con el encabezado de la orden visible).

### `labs-reputacion.png` — Evaluaciones y reputación
1. Sección de **evaluaciones** del lab (o tu ficha pública en el directorio).
2. Que se vea el promedio de estrellas y al menos 2 reseñas de clínicas.
3. Recorta el panel de evaluaciones.

## Checklist antes de soltar

- [ ] El nombre del archivo es exactamente el del slot (`.png` minúscula).
- [ ] Se ve texto legible al 100% (si la captura es de media pantalla, más
      grande que 800px de ancho).
- [ ] No hay datos de pacientes reales.
- [ ] La captura es de la app real corriendo (no de Figma ni un mock).

Suelta los archivos y haz deploy: la landing cambia sola.
