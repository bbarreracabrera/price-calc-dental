-- =================================================================
-- ShiningCloud Dental — Migración 2026-12-19
-- Las reseñas retiradas (deleted_at IS NOT NULL) no deben seguir siendo
-- legibles por cualquier authenticated vía PostgREST. La app ya filtra
-- deleted_at IS NULL; esta policy alinea la RLS con ese comportamiento.
-- El master conserva su policy "God Mode lab_reviews" y service_role
-- mantiene acceso completo.
-- Idempotente.
-- =================================================================

DROP POLICY IF EXISTS "Resenas legibles por autenticados" ON public.lab_reviews;

CREATE POLICY "Resenas legibles por autenticados" ON public.lab_reviews
    FOR SELECT TO authenticated
    USING (deleted_at IS NULL);
