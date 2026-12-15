-- Migración: vista de directorio public.lab_directory (chequeo 2, A2/F2)
-- =====================================================================
-- HALLAZGO (alto): la policy "Directorio de labs para clínicas (búsqueda)"
-- (20261213100000_labs_tenant.sql:56-59) expone data COMPLETO de CUALQUIER
-- lab a cualquier usuario autenticado (USING deleted_at IS NULL, sin
-- restricción de columnas). FindLabsSection y LabWorkModal hacen
-- .select('id, admin_email, data') sobre labs → el cliente de cualquier
-- clínica recibe mp_preapproval_id, status de suscripción, settings
-- internos y TODO el JSONB de cada lab del directorio.
--
-- DECISIÓN DE DISEÑO (leído el SQL real):
--   Las policies de Postgres filtran FILAS, no columnas: no hay forma de
--   decir "el directorio ve solo name/logo/catalog". Con security_invoker
--   habría que mantener la policy abierta y el leak seguiría vivo para
--   cualquier SELECT directo a labs. La forma limpia es:
--
--     1. Vista public.lab_directory SECURITY DEFINER (propietario
--        postgres) que proyecta SOLO las columnas comerciales:
--        id, admin_email, name, logo, address, schedule, specialties,
--        catalog. NUNCA subscription ni mp_preapproval_id (ni siquiera
--        están en la definición: imposible exponerlos por más que el
--        cliente pida *) y filtra deleted_at IS NULL.
--     2. DROP de la policy "Directorio" sobre la tabla: después del drop,
--        un SELECT directo a labs solo devuelve la fila PROPIA
--        ("Labs leen su propio tenant"); data con subscription queda
--        exclusivamente para el dueño, service_role y master.
--     3. GRANT SELECT de la vista a authenticated (y REVOKE a anon: el
--        directorio es una superficie de usuarias autenticadas).
--
--   El flujo invitado (settings.data.laboratories) no se toca.

DROP VIEW IF EXISTS public.lab_directory;
CREATE VIEW public.lab_directory
    WITH (security_barrier = true) AS
SELECT
    labs.id,
    labs.admin_email,
    labs.data ->> 'name'        AS name,
    labs.data ->> 'logo'        AS logo,
    labs.data ->> 'address'     AS address,
    labs.data ->> 'schedule'    AS schedule,
    labs.data -> 'specialties'  AS specialties,
    labs.data -> 'catalog'      AS catalog
FROM public.labs
WHERE labs.deleted_at IS NULL;

COMMENT ON VIEW public.lab_directory IS
'Chequeo 2 (A2/F2): directorio público de labs para clínicas (búsqueda + catálogo al crear trabajos). Definida por el propietario de la tabla (la vista hereda el acceso a labs sin exponer columnas): proyecta SOLO columnas comerciales de labs.data (nunca subscription/mp_preapproval_id/settings) y sustituye a la antigua policy "Directorio" (dropeada: el SELECT directo a labs queda limitado a la fila propia). Consumida por FindLabsSection y LabWorkModal.';

REVOKE ALL ON public.lab_directory FROM anon;
GRANT SELECT ON public.lab_directory TO authenticated;

-- La policy abierta de la tabla se retira: era el leak (data completo a
-- cualquier autenticado). La lectura de la propia fila sigue viva.
DROP POLICY IF EXISTS "Directorio de labs para clínicas (búsqueda)" ON public.labs;

-- Verificación post-migración (psql):
--   SELECT * FROM public.lab_directory LIMIT 1;           -- columnas limitadas
--   SELECT has_table_privilege('authenticated','public.lab_directory','SELECT');
--   -- y con un JWT de lab distinto al dueño:
--   SELECT data FROM labs;   -- solo la fila propia (0 filas si no es lab)
