# Entrega: Agenda (búsqueda + conexión con el resto de la app)

Archivos tocados: SOLO `src/components/AgendaView.jsx` y `src/App.jsx` (App.jsx sin cambios).
No se tocaron SystemModals.jsx ni ningún otro componente. Sin commits. Sin cambios de modelo de datos.

## Verificación
- eslint src/components/AgendaView.jsx → OK (0 errores)
- vite build (Node v22.12.0, arm64) → ✓ built in ~13 s
- diff App.jsx contra la base recibida → sin diferencias

## Tarea 1: BUG de búsqueda
La base recibida ya tenía el input `agendaSearch` (estilo InventoryView, bajo el header)
pero el filtrado solo cubría nombre y tratamiento, en minúsculas simples:
- `filteredAppts` y `appointmentsForDay` ahora comparten un `matchesSearch` que
  busca por: nombre (de la cita y `personal.legalName` del paciente vinculado),
  RUT (`personal.rut`), teléfono (el `phone` de la cita y `personal.phone`),
  y tratamiento (`appt.treatment`).
- Case-insensitive e insensible a acentos (misma normalización NFD que App.jsx),
  y comparación "compacta" para RUT/teléfono: quita puntos, guiones y espacios
  para que "12.345.678-9" coincida con "123456789" y "+56 9 1234 5678" con "912345678".
- Aplica a AMBAS vistas (semana y día). Vacío con resultados cero → aviso "Sin resultados"
  en ambas vistas; al limpiar (X o borrado) vuelve a mostrarse todo.
- El filtro por dentista sigue funcionando en ambas vistas (se compone AND con la búsqueda);
  en vista semana se muestra el select como antes, en vista día las columnas de los demás
  dentistas se atenúan (opacity) para reflejar el filtro.

Nota: el filtro por dentista permanece visible solo en vista semana (como en la base,
porque en vista día cada columna ya es un dentista); el FILTRADO por dentista sí se aplica
en ambas vistas (la búsqueda y el filtro de agenda se combinan en `appointmentsForDay`).

## Tarea 2: Conexión agenda ↔ resto de la app
Barra de acciones flotante sobre cada tarjeta de cita (ambas vistas), iconos lucide
compactos, aparece al hover en escritorio y, en táctil, con el primer tap (el segundo
tap abre el modal de edición). Todos los targets son ≥44px en móvil (h-11 w-11) y 32px
en escritorio (md:h-8 md:w-8). `MoreVertical` actúa como toggle en táctil.

Acciones por estado:
- Cualquier cita:
  - Ficha del paciente (icono User; en citas atendidas/atendiendo, Stethoscope "Ficha:
    registrar atención") → usa el mecanismo real de la app: `onGoToPatient(patient_id)`
    que MainViewManager resuelve con `setSelectedPatientId(id); setActiveTab('ficha')`.
    Si la cita no tiene `patient_id`, el botón no se muestra (no se inventa id).
  - Historial de citas del paciente (icono History) → modal nuevo (interno de
    AgendaView, no toca SystemModals) que lista las citas del paciente ordenadas por
    fecha descendente; cada entrada abre el modal de edición de cita (reprogramar).
    Resuelve el paciente por `patient_id` y, si no hay, por nombre único
    (mismo criterio que `getPatientPhone` en App.jsx).
  - Reprogramar (CalendarDays) → abre el modal existente `appt` vía `onOpenModal(appt)`
    (ApptModal ya maneja edición con `newAppt.id`).
  - Llamar (Phone, `tel:`) y WhatsApp (MessageCircle, `https://wa.me/`) solo si hay
    teléfono (campo `phone` de la cita o `personal.phone` del paciente).
- Cita agendada/confirmada con pago requerido:
  - Etiqueta "Pago pendiente" en la tarjeta cuando `status === 'pending_payment'` o
    `require_payment_at_booking === true/'true'` con estado agendado/confirmado.
  - Botón Cobrar (CreditCard) solo en ese caso. Flujo idéntico al de PublicBooking por
    la ruta admin: `supabase.functions.invoke('create-payment', { body: { appointment_id,
    clinic_email, patient_name, description } })` SIN `amount` (el monto lo resuelve el
    servidor desde settings.appointment_price). `clinic_email` = email de la sesión
    admin (`supabase.auth.getSession()`), el admin ya está logueado.
  - Si la cita no tiene `cancel_token`, se genera (crypto.randomUUID), se persiste con
    `appointments.update({ data: {...appt, cancel_token} })` y recién entonces se invoca
    create-payment. El token queda en memoria local (tokenOverrides) para reintentos
    sin reescribir la prop `appointments`.
  - Abre `init_point` en pestaña nueva (`noopener,noreferrer`); si el navegador bloquea
    el popup, avisa con toast para permitir popups.
- Sin pago pendiente: el botón Cobrar no se renderiza.

## Decisiones
1. App.jsx no necesitó cambios: MainViewManager ya pasa `onOpenModal` (abre ApptModal,
   el modal existente de edición) y `onGoToPatient` (ficha) a AgendaView. Los props
   mínimos ya existían.
2. El modal de historial vive dentro de AgendaView.jsx (estado local), para no tocar
   SystemModals.jsx ni otros archivos prohibidos.
3. Toast directo de react-hot-toast en lugar de `notify` para no añadir props nuevas
   a AgendaView (el padre pidió props mínimas; `notify` no llega a la agenda).
4. En móvil, el primer tap sobre la cita abre la barra de acciones (no el modal):
   con targets de 44px y hover inexistente en táctil es la forma más segura de que las
   acciones sean alcanzables; el mismo tap repetido (o el botón MoreVertical) abre el
   modal de edición como antes.
5. El estado `status: 'atendida'/'atendido'` no existe en ApptModal pero se contempla
   en `isAttended` por si el backend lo registra; `atendiendo` (En Box) es el estado
   real del modelo actual.
