-- Migración: índice único parcial anti doble-booking (C4)
-- =====================================================================
-- PROBLEMA (chequeo integral, hallazgo C4): create-booking no validaba
-- colisiones de horario server-side. El fix de código agrega un SELECT de
-- colisión, pero SELECT-then-INSERT no es atómico: dos reservas simultáneas
-- del mismo slot pueden pasar ambas el SELECT.
--
-- MITIGACIÓN: índice único PARCIAL sobre la clave del slot público
-- (admin_email, data->>'date', data->>'time') restringido a las citas que
-- bloquean la agenda (no eliminadas, status distinto de cancelado/rechazado,
-- mismo criterio que la vista pública de disponibilidad). Con este índice la
-- carrera queda resuelta a nivel de almacenamiento: el segundo INSERT
-- simultáneo recibe 23505 y create-booking lo traduce a HTTP 409 slot_taken.
--
-- POR QUÉ NO UN UNIQUE TOTAL:
--   - data->>'time' es campo libre en el modelo (las citas creadas a mano
--     pueden tener cualquier texto en hora/duración); el índice no impide
--     solapamientos parciales (p.ej. 09:15 contra 09:00 de 30 min) para
--     citas manuales. El SELECT de solapamiento en create-booking sigue
--     siendo la defensa principal; el índice es el backstop atómico del
--     slot EXACTO, que es el caso que ocurre en la carrera pública (la
--     reserva pública usa slots de 30 min alineados: dos pacientes que
--     compiten siempre envían el MISMO string de hora).
--   - admin_email + fecha + hora + status activo: el índice no impide
--     re-agendar un slot liberado (cancelado/rechazado o soft-delete),
--     porque esas filas quedan fuera del predicado WHERE.
--
-- PRE-CHECK: si la producción ya tuviera duplicados que violen el predicado,
-- CREATE UNIQUE INDEX fallaría. El bloque de abajo los detecta primero: si
-- existen, NO crea el índice y avisa (ver README-FIXES-CHEQUEO.md para el
-- SELECT de detección y limpieza); si no hay duplicados, lo crea.

DO $outer$
DECLARE
    dup_count integer;
BEGIN
    SELECT count(*) INTO dup_count
    FROM (
        SELECT admin_email, data->>'date' AS fecha, data->>'time' AS hora
        FROM public.appointments
        WHERE deleted_at IS NULL
          AND data->>'date' IS NOT NULL
          AND data->>'time' IS NOT NULL
          AND COALESCE(data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado')
        GROUP BY admin_email, data->>'date', data->>'time'
        HAVING count(*) > 1
    ) d;

    IF dup_count > 0 THEN
        RAISE NOTICE 'Hay % combinaciones (admin_email, fecha, hora) duplicadas en appointments activos: NO se crea el índice. Revisar y limpiar duplicados y re-ejecutar esta migración.', dup_count;
        RETURN;
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_slot_activo
        ON public.appointments (admin_email, (data->>'date'), (data->>'time'))
        WHERE deleted_at IS NULL
          AND COALESCE(data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado');

    -- FIX: el COMMENT va DENTRO del DO block. Antes quedaba fuera y, cuando el
    -- pre-check detectaba duplicados y hacía RETURN sin crear el índice, el
    -- COMMENT igual se ejecutaba y fallaba con 42P01 (el índice no existe).
    -- Al vivir dentro del bloque solo corre cuando el índice está garantizado
    -- (recién creado o ya existente y sin duplicados que lo impidan).
    COMMENT ON INDEX public.uq_appointments_slot_activo IS
    'Anti doble-booking (fix C4): un único appointment activo por (admin_email, fecha, hora). Las citas canceladas/rechazadas o soft-deleted quedan fuera del predicado y liberan el slot.';

    RAISE NOTICE 'Índice uq_appointments_slot_activo creado (o ya existía).';
END;
$outer$;
