# Ajustes reorganizados: navegación por categorías

## Qué cambió

`src/components/SettingsView.jsx` era una sola página larga de ~860 líneas con los
10 bloques de configuración apilados verticalmente, lo que hacía difícil descubrir
todo lo que la clínica puede configurar. Ahora la vista tiene **navegación interna
por categorías**: menú lateral a la izquierda con resumen de estado por categoría y
el contenido de la categoría activa a la derecha.

**No cambió ninguna lógica de negocio.** Todos los handlers, estados (`useState`),
efectos (`useEffect`), llamadas a Supabase y textos son los mismos que antes; los
bloques de JSX se extrajeron a subcomponentes en archivos hermanos y se les pasan
props. El componente raíz conserva la misma firma de props que consume
`MainViewManager.jsx`, así que no hay que tocar nada fuera de estos archivos.

## Mapa de categorías

Al entrar, la categoría activa se mantiene en `useState` local (por defecto
"Clínica"). Si la URL trae un hash `#settings/<categoria>`, se abre esa categoría
(lectura inicial solamente; deep-linking opcional).

### 1. Clínica
- **Identidad Visual**: subida/cambio de logo de la clínica.
- **Datos de la Clínica**: nombre, RUT, especialidad, teléfono, dirección y el
  **Link de Reservas (slug público)** con botón de copiar.
- **Horarios de Atención Online**: toggles por día y bloques mañana/tarde.

### 2. Equipo y accesos
- **Gestión de Accesos y Equipo**: alta de usuarios (nombre, correo, rol,
  comisión % para dentistas), invitación por magic link, lista de usuarios con
  **selector de color por profesional** (paleta de 8 colores), roles
  (Administrador / Odontólogo / Laboratorio / Asistente) y eliminación con
  confirmación.
- Resumen en el menú: cantidad de miembros humanos del equipo.

### 3. Laboratorios
- **Directorio de Laboratorios**: alta de lab (nombre, correo, teléfono opcional)
  con invitación automática, lista con estado **Pendiente/Activo**, fecha de
  invitación, **reenvío de invitación** (con cooldown de 2 minutos) y eliminación.
- Resumen en el menú: total de laboratorios y pendientes.

### 4. Pagos
- **Cobros con MercadoPago**: estado de conexión OAuth, botón
  **Conectar MercadoPago**, toggle **Cobro al agendar**, monto de la cita en CLP
  (aparece solo si el toggle está activo) y **Desconectar cuenta**.
- Resumen en el menú: "MP conectado" / "MP no conectado".

### 5. Clínica avanzada
- **Medición Radiográfica**: selección del modelo de sensor intraoral para la
  regla automática en mm del visor DICOM, con tarjeta del sensor configurado.
- **Información Legal para Recetas**: registro MINSAL (RNPI), universidad de
  egreso y tamaño de papel de los documentos (A4/Carta).
- **Plantillas de WhatsApp**: mensaje de contacto general y de envío de
  presupuesto, con variables `{paciente}` y `{clinica}`.
- **Bioseguridad y Caducidad**: tiempo de caducidad del material estéril
  (Norma MINSAL).

## Responsive

- **Desktop (≥1024px)**: menú lateral fijo de 256px con las 5 categorías; el
  contenido hace scroll propio.
- **Móvil / tablet**: el menú se convierte en una fila de **chips horizontales
  scrolleables** sobre el contenido (cada chip mantiene icono, título y resumen).

## Archivos

| Archivo | Contenido |
| --- | --- |
| `src/components/SettingsView.jsx` | Componente raíz: header con "Repetir tour" y "Guardar Resto de Cambios", estado de categoría activa, menú de categorías, toda la lógica (MP, labs, equipo, backfill de labs) |
| `src/components/settings/ui.js` | Clases compartidas (`inputClass`, `labelClass`), `DEFAULT_SCHEDULE` y `validateEmail` |
| `src/components/settings/ClinicSections.jsx` | Identidad Visual, Datos de la Clínica, Horarios |
| `src/components/settings/TeamSection.jsx` | Gestión de Accesos y Equipo + paleta `TEAM_COLORS` |
| `src/components/settings/LabsSection.jsx` | Directorio de Laboratorios |
| `src/components/settings/PaymentsSection.jsx` | Cobros con MercadoPago |
| `src/components/settings/AdvancedSections.jsx` | WhatsApp, Bioseguridad, Legal Recetas, Medición Radiográfica |

## Decisiones

1. **Categoría "Clínica avanzada"**: agrupa lo que no es identidad/datos, equipo,
   labs ni pagos (radiología, legal de recetas, WhatsApp y bioseguridad), tal como
   se pidió; WhatsApp y Bioseguridad, que existían en el archivo original y no
   estaban en la lista propuesta, quedaron ahí para no inventar una sexta
   categoría.
2. **Estado y efectos intactos en el archivo raíz**: `mpConnected`, `newLab`,
   `colorPickerOpenFor`, el efecto de backfill de laboratorios y el polling de
   conexión MP viven en `SettingsView.jsx`; los subcomponentes son presentacionales
   y reciben todo por props.
3. **Hash solo de lectura**: se soporta `#settings/labs` al entrar, pero no se
   escribe el hash al navegar, para evitar colisiones con otros usos de la URL.
4. **Resúmenes del menú**: derivados solo lectura de `config` y `team`; el estado
   de MercadoPago reutiliza la consulta que ya se hacía al montar.
5. **Verificado**: `npx vite build` compila (Node 22.12) y `eslint` no reporta
   errores nuevos respecto del archivo original (los 4 avisos restantes ya
   existían: prop `t` sin uso, destructuring de `tour_completed`, dependencias del
   efecto de backfill y `Date.now` en el render de labs, patrón presente en otros
   archivos del repo).
