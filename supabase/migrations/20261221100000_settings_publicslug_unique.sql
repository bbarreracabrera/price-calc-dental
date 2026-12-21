-- =====================================================================
-- Chronoa Solutions — Migración 2026-12-21
-- settings: slug público único entre clínicas (P1-7a) — corregido: data es TEXT en producción, cast (data::jsonb)
-- =====================================================================
-- Problema: `create-booking` resuelve la clínica por settings.id='general'
-- + (data::jsonb)->>'publicSlug'. Con multi-tenant (PK (id, admin_email)) dos
-- clínicas pueden guardar el MISMO publicSlug; el lookup con .maybeSingle()
-- devuelve PGRST116 y la reserva pública muere con un error opaco.
--
-- Solución: índice único parcial sobre la expresión del slug en filas con
-- slug definido. La clave es la EXPRESIÓN (data::jsonb)->>'publicSlug' (exacta),
-- igual a la que usa create-booking al buscar, así el índice garantiza
-- exactamente la invarianta que la búsqueda asume: a lo más una clínica
-- por slug. Parcial (WHERE ... IS NOT NULL) porque las clínicas sin slug
-- público no compiten entre sí.
--
-- Nota: settings no tiene columna deleted_at (no hay soft-delete en esa
-- tabla), por eso la cláusula de borrado lógico no aplica aquí.
--
-- Garantías:
--   * Pre-check de duplicados ANTES del DDL (patrón appointment_slot /
--     settings_multitenant): si hay slug repetido entre clínicas, la
--     migración ABORTA sin cambiar nada y lista los slugs en conflicto.
--   * Aviso (NOTICE) por near-duplicados (mayúsculas/espacios distintos):
--     el índice es case-sensitive como el lookup; se informan pero no
--     bloquean. Resolución recomendada: que el dueño edite el slug.
--   * Idempotente: si el índice ya existe, no hace nada.
--   * No toca RLS ni datos; solo DDL aditivo.
--
-- Aplicar en SQL Editor de Supabase. Rollback: DROP INDEX IF EXISTS
-- settings_publicslug_unique; (el índice no bloquea lecturas ni la PK).
-- =====================================================================

DO $settings_slug_unique$
DECLARE
    v_exact_dupes text;
    v_near_dupes text;
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_indexes
         WHERE schemaname = 'public'
           AND tablename = 'settings'
           AND indexname = 'settings_publicslug_unique'
    ) THEN
        RAISE NOTICE 'settings_publicslug_unique ya existe; no-op.';
        RETURN;
    END IF;

    -- 1) Pre-check: duplicados EXACTOS de slug entre filas vivas.
    --    Con duplicados el índice no se puede crear y create-booking ya
    --    está roto para esos slugs: abortar con la lista completa.
    SELECT string_agg(quote_literal(slug) || ' -> ' || admin_emails, '; ')
      INTO v_exact_dupes
      FROM (
          SELECT (data::jsonb)->>'publicSlug' AS slug,
                 string_agg(admin_email, ', ') AS admin_emails
            FROM public.settings
           WHERE (data::jsonb)->>'publicSlug' IS NOT NULL
             AND btrim((data::jsonb)->>'publicSlug') <> ''
           GROUP BY 1
          HAVING count(*) > 1
      ) d;

    IF v_exact_dupes IS NOT NULL THEN
        RAISE EXCEPTION 'settings: publicSlug duplicado entre clínicas, no se crea el índice único. Resolver primero (editar el slug de una clínica o dejarlo vacío). Conflictos: %', v_exact_dupes;
    END IF;

    -- 2) Aviso: near-duplicados (solo difieren en mayúsculas/espacios).
    SELECT string_agg(quote_literal(slug_norm) || ' -> ' || admin_emails, '; ')
      INTO v_near_dupes
      FROM (
          SELECT lower(btrim((data::jsonb)->>'publicSlug')) AS slug_norm,
                 string_agg(admin_email || ' (slug: ' || ((data::jsonb)->>'publicSlug') || ')', ', ') AS admin_emails
            FROM public.settings
           WHERE (data::jsonb)->>'publicSlug' IS NOT NULL
             AND btrim((data::jsonb)->>'publicSlug') <> ''
           GROUP BY 1
          HAVING count(*) > 1
      ) d;

    IF v_near_dupes IS NOT NULL THEN
        RAISE NOTICE 'settings: hay slugs que solo difieren en mayúsculas/espacios (%). El índice es exacto, así que no bloquea, pero conviene unificarlos para no confundir a pacientes: %', 'near-duplicates', v_near_dupes;
    END IF;

    -- 3) Índice único parcial sobre la expresión exacta del slug.
    CREATE UNIQUE INDEX settings_publicslug_unique
        ON public.settings (((data::jsonb)->>'publicSlug'))
        WHERE (data::jsonb)->>'publicSlug' IS NOT NULL;

    RAISE NOTICE 'settings: índice único settings_publicslug_unique creado.';
END
$settings_slug_unique$;

COMMENT ON INDEX public.settings_publicslug_unique IS
'Un publicSlug por clínica (multi-tenant). create-booking resuelve la clínica por este slug; sin este índice un slug repetido rompía la reserva pública (PGRST116). Creado 2026-12-21 (P1-7a).';
