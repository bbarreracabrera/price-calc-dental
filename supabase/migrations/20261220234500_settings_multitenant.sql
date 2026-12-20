-- =====================================================================
-- Chronoa Solutions — Migración 2026-12-20
-- settings multi-tenant: PK compuesta (id, admin_email) + índice por clínica
-- =====================================================================
-- Problema (QA E2E): settings tenía PK solo (id). La primera clínica dejó
-- id='general'; una clínica nueva hacía upsert { id:'general',
-- admin_email:<nuevo>, data:... } y PostgREST resolvía ON CONFLICT (id),
-- intentando UPDATE de la fila ajena => RLS 403 => la app caía a Modo Offline
-- y no persistía schedule/publicSlug/tour.
--
-- Solución: PK compuesta (id, admin_email). El frontend (saveToSupabase y
-- replay offline) pasa onConflict:'id,admin_email' sólo para settings; cada
-- clínica mantiene su propia fila id='general'.
--
-- Garantías de esta migración:
--   * NO hace UPDATE ni DELETE de filas; no inventa admin_email.
--   * Antes de tocar DDL valida: admin_email NULL/vacío y duplicados
--     (id, admin_email). Si hay problemas, ABORTA con excepción clara y no
--     cambia nada (no hay DDL previo a las validaciones).
--   * Idempotente: si la PK ya es (id, admin_email) (en cualquier orden) no
--     hace nada. Si la PK no es (id) ni la compuesta, aborta por seguridad.
--   * No toca RLS, policies, triggers ni vistas. settings_strip_mp_tokens
--     sigue igual; public_clinic_info y public_appointments_availability
--     leen las mismas columnas (ahora pueden devolver varias clínicas, que
--     es justamente el objetivo multi-tenant).
--   * Agrega índice no único (admin_email) para MasterPanel; la PK lidera
--     por id y no sirve para búsquedas sólo por admin_email.
--
-- Compatibilidad de despliegue:
--   - Aplicar la migración y desplegar el frontend con onConflict; ambos
--     juntos es lo recomendado. Un frontend viejo (upsert sin onConflict)
--     usa por defecto la PK completa en PostgREST: la clínica existente
--     actualiza su fila y una nueva inserta la suya; no debería empeorar,
--     pero no reemplaza el fix explícito de onConflict.
--   - No aplicar a producción sin autorización del lead.
--
-- Rollback: sólo seguro si ningún id se repite entre tenants (hoy el id
-- esperado es 'general' por clínica). Ver
-- analysis/settings-multitenant-fix-2026-12-20.md §Rollback.
-- =====================================================================

DO $settings_mt$
DECLARE
    v_pk_name text;
    v_pk_cols text[];
    v_total bigint;
    v_null_or_empty bigint;
    v_dup bigint;
BEGIN
    -- 1) PK actual (si existe)
    SELECT c.conname, array_agg(a.attname::text ORDER BY k.ord)
      INTO v_pk_name, v_pk_cols
      FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = r.relnamespace
      JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
      JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = k.attnum
     WHERE n.nspname = 'public'
       AND r.relname = 'settings'
       AND c.contype = 'p'
     GROUP BY c.conname;

    -- 2) Idempotencia: la PK ya es (id, admin_email), en cualquier orden.
    IF v_pk_cols IS NOT NULL
       AND array_length(v_pk_cols, 1) = 2
       AND (SELECT array_agg(x ORDER BY x) FROM unnest(v_pk_cols) x)
           = ARRAY['admin_email', 'id'] THEN
        RAISE NOTICE 'settings ya tiene PK compuesta (id, admin_email); no-op.';
        RETURN;
    END IF;

    -- 3) Sólo se migra desde la PK legada (id). Cualquier otra PK => abortar
    --    sin tocar nada (no adivinar estructuras ajenas).
    IF v_pk_cols IS NULL
       OR array_length(v_pk_cols, 1) <> 1
       OR v_pk_cols[1] <> 'id' THEN
        RAISE EXCEPTION 'settings: PK inesperada % (%). Se esperaba (id) o (id, admin_email); no se modifica nada.',
            coalesce(v_pk_name, '<sin PK>'), coalesce(v_pk_cols::text, '{}');
    END IF;

    -- 4) Validaciones de datos ANTES de cualquier DDL.
    SELECT count(*) INTO v_total FROM public.settings;

    SELECT count(*) INTO v_null_or_empty
      FROM public.settings
     WHERE admin_email IS NULL OR btrim(admin_email) = '';
    IF v_null_or_empty > 0 THEN
        RAISE EXCEPTION 'settings: % de % fila(s) tienen admin_email NULL o vacío. No se cambia la PK ni se inventa admin_email; corregir los datos primero.',
            v_null_or_empty, v_total;
    END IF;

    SELECT count(*) INTO v_dup
      FROM (
          SELECT id, admin_email
            FROM public.settings
           GROUP BY id, admin_email
          HAVING count(*) > 1
      ) d;
    IF v_dup > 0 THEN
        RAISE EXCEPTION 'settings: % combinación(es) (id, admin_email) duplicada(s). No se cambia la PK; resolver duplicados primero.',
            v_dup;
    END IF;

    -- 5) Cambio de PK. PostgreSQL exige NOT NULL en columnas PK; se completa
    --    aquí de forma explícita tras validar que no hay NULL/vacíos.
    --    No se toca ninguna fila: los datos existentes quedan intactos.
    ALTER TABLE public.settings ALTER COLUMN admin_email SET NOT NULL;
    EXECUTE format('ALTER TABLE public.settings DROP CONSTRAINT %I', v_pk_name);
    ALTER TABLE public.settings ADD CONSTRAINT settings_pkey PRIMARY KEY (id, admin_email);

    RAISE NOTICE 'settings: PK migrada a (id, admin_email); % fila(s) preservada(s).', v_total;
END
$settings_mt$;

-- Índice de apoyo para MasterPanel / consultas por clínica (la PK lidera por id).
CREATE INDEX IF NOT EXISTS idx_settings_admin_email ON public.settings (admin_email);

COMMENT ON TABLE public.settings IS
'Configuración de clínica. Multi-tenant desde 2026-12-20: PK (id, admin_email); una fila id=''general'' por clínica. RLS: admin dueño (auth.email()).';
