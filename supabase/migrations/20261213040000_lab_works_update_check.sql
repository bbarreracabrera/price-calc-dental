-- Migración: fix M3 — RLS de lab_works impide a un lab reasignar trabajos
-- =====================================================================
-- PROBLEMA (chequeo integral, hallazgo M3): la política de UPDATE
-- "Labs actualizan sus trabajos" (base_schema.sql:1722) solo definía USING
-- ((auth.jwt() ->> 'email') = lab_email). Para UPDATE, USING filtra la fila
-- VIEJA: un laboratorio podía ACTUALIZAR cualquier fila que le perteneciera
-- y, dentro de esa actualización, CAMBIAR lab_email para reasignar el
-- trabajo a otro laboratorio (o a un email propio distinto), sin ningún
-- WITH CHECK sobre la fila nueva.
--
-- CORRECCIÓN: se re-crea la política con el mismo USING (fila vieja: el lab
-- solo toca sus propios trabajos, expresión idéntica a la original y a la
-- política SELECT "Labs ven sus trabajos" de base_schema.sql:1736) y se
-- agrega WITH CHECK con la misma expresión evaluada contra la fila NUEVA:
-- el lab_email resultante del UPDATE debe seguir siendo el email del rol
-- actual, así que la reasignación a otro lab queda bloqueada por RLS.
--
-- Nota: es DROP + CREATE (y no CREATE OR REPLACE) porque PostgreSQL no
-- soporta ALTER de la cláusula WITH CHECK de una política existente.
-- =====================================================================

DROP POLICY IF EXISTS "Labs actualizan sus trabajos" ON public.lab_works;

CREATE POLICY "Labs actualizan sus trabajos" ON public.lab_works
    FOR UPDATE
    USING ((auth.jwt() ->> 'email'::text) = lab_email)
    WITH CHECK ((auth.jwt() ->> 'email'::text) = lab_email);

COMMENT ON POLICY "Labs actualizan sus trabajos" ON public.lab_works IS
'Fix M3: el lab solo actualiza sus propios trabajos (USING sobre la fila vieja) y el UPDATE no puede reasignar lab_email a otro laboratorio (WITH CHECK sobre la fila nueva). Sin WITH CHECK, un lab podía reasignar trabajos ajenos en bloque.';
