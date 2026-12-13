-- Migración: Tanda 3 Shining Cloud Labs — evaluaciones de clínicas a labs
-- =====================================================================
-- Cierra el modelo marketplace: la clínica evalúa al laboratorio con el
-- que tiene un enlace ACTIVO (public.clinic_labs, data.estado = 'activa').
--
--   * public.lab_reviews  → una evaluación por par (clínica, lab) activo.
--   * public.lab_ratings  → vista de agregación (promedio + conteo) que
--     consume el directorio (FindLabsSection) en una sola query extra.
--
-- PRIVACIDAD: la tabla guarda SOLO el email del admin de la clínica que
-- evalúa y el del admin del lab. Nunca guarda datos de pacientes: el
-- trabajo referenciado (data.trabajo_id) es opcional y es el id técnico
-- de lab_works, no información clínica. La vista de reputación del lab
-- (T3-4) muestra únicamente nombre/email de la clínica, estrellas,
-- comentario y fecha.
--
-- Patrón RLS: mismas convenciones que 20261213100000_labs_tenant.sql
-- (get_my_email() STABLE, service_role para edge functions, God Mode del
-- master). La política de INSERT valida server-side que exista un enlace
-- ACTIVO entre la clínica que llama y el lab evaluado: el cliente no
-- puede saltarse el guard de enlace.
--
-- Pre-chequeo de dependencias (patrón booking_hardening): avisa con
-- NOTICE si falta alguna pieza de la Tanda 1 antes de crear nada.
-- Idempotente: CREATE TABLE IF NOT EXISTS + DROP/CREATE de políticas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Pre-chequeo de dependencias (to_regclass / funciones T1)
-- ---------------------------------------------------------------------
DO $$
DECLARE
    missing text := '';
BEGIN
    IF to_regclass('public.labs') IS NULL THEN
        missing := missing || ' public.labs';
    END IF;
    IF to_regclass('public.clinic_labs') IS NULL THEN
        missing := missing || ' public.clinic_labs';
    END IF;
    IF to_regprocedure('public.get_my_email()') IS NULL THEN
        missing := missing || ' public.get_my_email()';
    END IF;
    IF to_regprocedure('public.tg_set_updated_at()') IS NULL THEN
        missing := missing || ' public.tg_set_updated_at()';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'clinic_labs'
    ) THEN
        missing := missing || ' RLS de clinic_labs';
    END IF;
    IF missing <> '' THEN
        RAISE NOTICE 'lab_reviews: faltan dependencias de la Tanda 1:% — aplica 20261213100000_labs_tenant.sql primero', missing;
    ELSE
        RAISE NOTICE 'lab_reviews: dependencias OK (labs, clinic_labs, get_my_email, tg_set_updated_at, RLS)';
    END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. public.lab_reviews — evaluación de un lab por una clínica
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lab_reviews (
    id text NOT NULL,
    admin_email text NOT NULL,       -- clínica que evalúa (autora)
    lab_admin_email text NOT NULL,   -- lab evaluado (tenant public.labs)
    rating integer NOT NULL,
    comentario text,
    data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT lab_reviews_pkey PRIMARY KEY (id),
    -- Formato del id: prefijo rev_ + epoch (convención lab_/link_/pac_).
    CONSTRAINT lab_reviews_id_format CHECK (id LIKE 'rev\_%' ESCAPE '\'),
    CONSTRAINT lab_reviews_rating_range CHECK (rating >= 1 AND rating <= 5)
);
-- Una evaluación vigente por par (clínica, lab): índice UNIQUE PARCIAL
-- (PostgreSQL no permite constraints únicos con WHERE). La re-evaluación
-- es un UPDATE de la fila existente, no un segundo INSERT; tras un
-- soft-delete la pareja puede volver a evaluar.
CREATE UNIQUE INDEX IF NOT EXISTS lab_reviews_autor_lab_unico
    ON public.lab_reviews USING btree (admin_email, lab_admin_email)
    WHERE deleted_at IS NULL;

COMMENT ON TABLE public.lab_reviews IS
'Tanda 3 Shining Cloud Labs: evaluaciones de clínicas a laboratorios (modelo enlazado). Una fila vigente por par (admin_email, lab_admin_email); re-evaluar = UPDATE (upsert en el cliente). data = {trabajo_id opcional, categorias[]: calidad|puntualidad|comunicacion}. PRIVACIDAD: sin datos de pacientes; el lado lab solo muestra el email de la clínica.';

COMMENT ON COLUMN public.lab_reviews.admin_email IS
'Email del admin de la CLÍNICA que evalúa (autora: única que puede UPDATE/DELETE).';

COMMENT ON COLUMN public.lab_reviews.lab_admin_email IS
'Email del admin del LABORATORIO evaluado (debe existir enlace activo en clinic_labs al momento del INSERT).';

COMMENT ON COLUMN public.lab_reviews.data IS
'{trabajo_id: id opcional de lab_works que motivó la evaluación, categorias: [] de calidad|puntualidad|comunicacion}.';

DROP TRIGGER IF EXISTS lab_reviews_set_updated_at ON public.lab_reviews;
CREATE TRIGGER lab_reviews_set_updated_at BEFORE UPDATE ON public.lab_reviews
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- Índice de agregación por lab (la vista lab_ratings y la tab Reputación
-- agrupan por lab_admin_email). Parcial: solo filas vigentes.
CREATE INDEX IF NOT EXISTS idx_lab_reviews_lab_active
    ON public.lab_reviews USING btree (lab_admin_email) WHERE (deleted_at IS NULL);
-- Índice del autor (guard "¿ya evalué?" / edición de la propia reseña).
CREATE INDEX IF NOT EXISTS idx_lab_reviews_admin_active
    ON public.lab_reviews USING btree (admin_email) WHERE (deleted_at IS NULL);

ALTER TABLE public.lab_reviews ENABLE ROW LEVEL SECURITY;

-- SELECT: todos los usuarios autenticados. Es el insumo del directorio
-- (T3-2: estrellas + conteo en FindLabsSection) y de la Reputación del
-- lab (T3-4). El contenido es comercial (email de la clínica, rating,
-- comentario), nunca clínico.
DROP POLICY IF EXISTS "Resenas legibles por autenticados" ON public.lab_reviews;
CREATE POLICY "Resenas legibles por autenticados" ON public.lab_reviews
    FOR SELECT TO authenticated
    USING (true);

-- INSERT: solo la clínica de un enlace ACTIVO. EXISTS contra clinic_labs
-- (el RLS de clinic_labs permite a la clínica leer sus propios enlaces,
-- así que la subconsulta es evaluable por el propio usuario).
DROP POLICY IF EXISTS "Clinica con enlace activa evalua" ON public.lab_reviews;
CREATE POLICY "Clinica con enlace activa evalua" ON public.lab_reviews
    FOR INSERT TO authenticated
    WITH CHECK ((
        admin_email = (SELECT public.get_my_email())
        AND EXISTS (
            SELECT 1 FROM public.clinic_labs cl
            WHERE cl.admin_email = (SELECT public.get_my_email())
              AND cl.lab_admin_email = lab_reviews.lab_admin_email
              AND cl.deleted_at IS NULL
              AND cl.data ->> 'estado' = 'activa'
        )
    ));

-- UPDATE / DELETE: solo la autora (re-evaluar reemplaza; retirar es
-- soft-delete del cliente: deleted_at = now()).
DROP POLICY IF EXISTS "Autora actualiza su resena" ON public.lab_reviews;
CREATE POLICY "Autora actualiza su resena" ON public.lab_reviews
    FOR UPDATE TO authenticated
    USING ((admin_email = (SELECT public.get_my_email())))
    WITH CHECK ((admin_email = (SELECT public.get_my_email())));

DROP POLICY IF EXISTS "Autora elimina su resena" ON public.lab_reviews;
CREATE POLICY "Autora elimina su resena" ON public.lab_reviews
    FOR DELETE TO authenticated
    USING ((admin_email = (SELECT public.get_my_email())));

-- Service role (edge functions futuras: email de reseñas, moderación)
DROP POLICY IF EXISTS "Service role full access lab_reviews" ON public.lab_reviews;
CREATE POLICY "Service role full access lab_reviews" ON public.lab_reviews
    USING ((auth.role() = 'service_role'));

-- Master (mismo patrón God Mode que labs / clinic_labs)
DROP POLICY IF EXISTS "God Mode lab_reviews" ON public.lab_reviews;
CREATE POLICY "God Mode lab_reviews" ON public.lab_reviews
    TO authenticated
    USING ((auth.jwt() ->> 'email' = 'b.barreracabrera.dent@gmail.com'));

-- ---------------------------------------------------------------------
-- 2. public.lab_ratings — promedio y conteo por lab (T3-2)
-- ---------------------------------------------------------------------
-- DECISIÓN (documentada): FindLabsSection consulta labs con UN solo
-- select (search + limit 10). Un helper JS que agregara en cliente
-- requeriría traer TODAS las reseñas (tabla abierta a authenticated);
-- una vista SQL agrega server-side y la clínica trae una fila por lab
-- de su resultado con .in('lab_admin_email', …): 1 query extra, sin
-- duplicar lógica. security_invoker = true (PG15/Supabase): la vista NO
-- escapa del RLS de lab_reviews; la política de SELECT autenticados la
-- hace legible y el grant explícito la expone a PostgREST.
CREATE OR REPLACE VIEW public.lab_ratings
    WITH (security_invoker = true) AS
SELECT
    lab_reviews.lab_admin_email,
    round(avg(lab_reviews.rating)::numeric, 1) AS promedio,
    count(*) AS conteo
FROM public.lab_reviews
WHERE lab_reviews.deleted_at IS NULL
GROUP BY lab_reviews.lab_admin_email;

GRANT SELECT ON public.lab_ratings TO authenticated;

COMMENT ON VIEW public.lab_ratings IS
'Tanda 3 (T3-2): promedio (1 decimal) y conteo de evaluaciones vigentes por lab_admin_email. security_invoker = true: hereda el RLS de lab_reviews (SELECT autenticados). La consume FindLabsSection con .in(lab_admin_email) sobre los resultados de búsqueda.';
