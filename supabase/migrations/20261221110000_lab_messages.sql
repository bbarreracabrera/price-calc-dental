-- =====================================================================
-- Chronoa Solutions — Migración 2026-12-21 11:00
-- P2-2: lab_messages — chat clínica ↔ laboratorio como TABLA + realtime
-- =====================================================================
-- Problema (P2-2 + hallazgo del audit): el hilo de chat vive dentro de
-- lab_works.data.messages (un solo JSONB). labChatService y el
-- markChatRead propio de LabDashboard.jsx:92-105 hacen read-modify-write
-- del JSONB cacheado: dos escrituras simultáneas (clínica y lab) pueden
-- perder mensajes, y cada UPDATE reescribe el JSONB COMPLETO del trabajo
-- compitiendo con el resto de las claves de data.
--
-- Solución:
--   1. Tabla public.lab_messages: una fila por mensaje, índices para el
--      hilo (lab_work_id, created_at), RLS replicando los patrones de
--      lab_works (master_lab_auth para la clínica + "Labs ven sus
--      trabajos" para el lab asignado).
--   2. UPDATE acotado a los flags de lectura: un trigger bloquea cualquier
--      cambio de sender/body/created_at y exige que cada parte solo toque
--      SU flag (read_clinic la clínica, read_lab el lab).
--   3. RPC public.lab_chat_mark_read(p_lab_work_id, p_viewer) para marcar
--      como leídos los mensajes de la CONTRAPARTE con un UPDATE acotado
--      (nunca un rewrite del trabajo). SECURITY INVOKER: RLS del llamador
--      scopea las filas.
--   4. BACKFILL idempotente de lab_works.data.messages → lab_messages con
--      clave determinista (work_id + created_at + sender_email + md5 del
--      body) y ON CONFLICT DO NOTHING. El JSONB queda INTACTO (no se
--      borra ni se reescribe): queda como respaldo de lectura mientras el
--      frontend lo usa como fallback si la tabla no tiene mensajes del
--      trabajo.
--
-- Segura de re-ejecutar (IF NOT EXISTS / DROP IF EXISTS / ON CONFLICT).
-- Aplicar con `supabase db push` o en SQL Editor antes de desplegar el
-- frontend que depende de ella. NO se aplica automáticamente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabla
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lab_messages (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    lab_work_id text NOT NULL,
    admin_email text,
    lab_email text,
    sender_role text NOT NULL,
    -- Nullable por datos legacy: trabajos viejos pueden tener lab_email o
    -- admin_email NULL (A7). RLS los trata como no visibles para la parte
    -- faltante; la clínica (admin_email) conserva su hilo.
    sender_email text,
    body text NOT NULL,
    read_clinic boolean NOT NULL DEFAULT false,
    read_lab boolean NOT NULL DEFAULT false,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    deleted_at timestamp with time zone,
    -- Huella del cuerpo para la clave determinista del backfill
    -- (work_id + created_at + sender_email + hash del body).
    body_digest text GENERATED ALWAYS AS (md5(body)) STORED,
    CONSTRAINT lab_messages_pkey PRIMARY KEY (id),
    CONSTRAINT lab_messages_sender_role_check
        CHECK (sender_role = ANY (ARRAY['clinic'::text, 'lab'::text])),
    CONSTRAINT lab_messages_body_len_check
        CHECK (char_length(body) BETWEEN 1 AND 2000),
    -- Unicidad idempotente: un mismo mensaje legacy (mismo trabajo, mismo
    -- instante, mismo emisor, mismo cuerpo) no se duplica al re-ejecutar.
    CONSTRAINT lab_messages_key_unica
        UNIQUE (lab_work_id, created_at, sender_email, body_digest),
    CONSTRAINT lab_messages_work_fk
        FOREIGN KEY (lab_work_id) REFERENCES public.lab_works(id) ON DELETE CASCADE
);

COMMENT ON TABLE public.lab_messages IS
'P2-2: hilo de chat clínica↔laboratorio por trabajo, una fila por mensaje (antes vivía en lab_works.data.messages). sender_role: clinic|lab. read_clinic/read_lab son los flags de lectura de CADA parte; un UPDATE solo puede tocar el flag propio (trigger lab_messages_guard). El JSONB legacy de lab_works.data.messages NO se borra: queda como respaldo de lectura.';

COMMENT ON COLUMN public.lab_messages.admin_email IS
'Email del admin de la clínica (dueño del trabajo). Copiado del lab_works al insertar; el trigger lo hace inmutable. NULL tolerado para datos legacy incompletos (RLS: sin acceso).';

COMMENT ON COLUMN public.lab_messages.lab_email IS
'Email del laboratorio asignado. Copiado del lab_works al insertar; el trigger lo hace inmutable. NULL tolerado para trabajos legacy sin lab_email (A7).';

COMMENT ON COLUMN public.lab_messages.body IS
'Texto del mensaje, tope 2000 caracteres (mismo CHAT_MAX_LENGTH del cliente).';

COMMENT ON COLUMN public.lab_messages.read_clinic IS
'True cuando la CLÍNICA leyó el mensaje (solo ella puede ponerlo true). Los mensajes del lab nacen false; los históricos del lab sin flag se backfill-ean como true (sin badge retroactivo, comportamiento previo).';

COMMENT ON COLUMN public.lab_messages.read_lab IS
'True cuando el LABORATORIO leyó el mensaje (solo él puede ponerlo true). Los mensajes de la clínica nacen false; los históricos de clínica sin flag se backfill-ean como false (siguen contando como no leídos para el lab, comportamiento previo).';

COMMENT ON COLUMN public.lab_messages.body_digest IS
'md5(body) generado: clave determinista del backfill idempotente (junto a lab_work_id, created_at y sender_email).';

DROP TRIGGER IF EXISTS lab_messages_guard ON public.lab_messages;

-- ---------------------------------------------------------------------
-- 2. Índices
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lab_messages_work_created
    ON public.lab_messages USING btree (lab_work_id, created_at);
CREATE INDEX IF NOT EXISTS idx_lab_messages_lab_email
    ON public.lab_messages USING btree (lab_email);
CREATE INDEX IF NOT EXISTS idx_lab_messages_admin_email
    ON public.lab_messages USING btree (admin_email);

-- ---------------------------------------------------------------------
-- 3. Trigger: UPDATE acotado a los flags de lectura
-- ---------------------------------------------------------------------
-- RLS puede exigir que la fila siga siendo accesible (USING/WITH CHECK),
-- pero NO puede comparar OLD contra NEW. El trigger completa esa garantía:
--   * sender/body/created_at/emails/trabajo: INMUTABLES.
--   * read_clinic solo la puede cambiar el admin de la clínica.
--   * read_lab solo la puede cambiar el laboratorio asignado.
-- (get_my_email() = auth.jwt()->>'email'; misma función que usa
-- master_lab_auth en lab_works.)
CREATE OR REPLACE FUNCTION public.tg_lab_messages_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $lab_messages_guard$
BEGIN
    IF NEW.lab_work_id IS DISTINCT FROM OLD.lab_work_id
       OR NEW.admin_email IS DISTINCT FROM OLD.admin_email
       OR NEW.lab_email IS DISTINCT FROM OLD.lab_email
       OR NEW.sender_role IS DISTINCT FROM OLD.sender_role
       OR NEW.sender_email IS DISTINCT FROM OLD.sender_email
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION
            'lab_messages: solo se pueden actualizar los flags de lectura (read_clinic/read_lab)';
    END IF;

    IF NEW.read_lab IS DISTINCT FROM OLD.read_lab
       AND NEW.read_lab = true
       AND OLD.sender_role = 'clinic'
       AND (SELECT public.get_my_email()) IS DISTINCT FROM OLD.lab_email THEN
        RAISE EXCEPTION
            'lab_messages: read_lab solo lo marca el laboratorio asignado';
    END IF;

    IF NEW.read_clinic IS DISTINCT FROM OLD.read_clinic
       AND NEW.read_clinic = true
       AND OLD.sender_role = 'lab'
       AND (SELECT public.get_my_email()) IS DISTINCT FROM OLD.admin_email THEN
        RAISE EXCEPTION
            'lab_messages: read_clinic solo la marca el admin de la clínica';
    END IF;

    RETURN NEW;
END;
$lab_messages_guard$;

CREATE TRIGGER lab_messages_guard BEFORE UPDATE ON public.lab_messages
    FOR EACH ROW EXECUTE FUNCTION public.tg_lab_messages_guard();

-- Defaults de lectura al INSERT: quien escribe ya leyó lo suyo y el otro
-- lado no (mismas reglas de buildChatMessage). El cliente manda los flags,
-- pero la BD no confía: el trigger los normaliza server-side.
-- El BACKFILL lo bypasa vía GUC transaccional (set_config local) porque los
-- mensajes históricos traen sus propios flags del JSONB legacy.
CREATE OR REPLACE FUNCTION public.tg_lab_messages_read_defaults() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $lab_messages_read_defaults$
BEGIN
    IF COALESCE(current_setting('app.lab_messages_backfill', true), 'off') = 'on' THEN
        RETURN NEW; -- backfill: los flags vienen del JSONB legacy
    END IF;
    IF NEW.sender_role = 'clinic' THEN
        NEW.read_clinic := true;
        NEW.read_lab := false;
    ELSE
        NEW.read_lab := true;
        NEW.read_clinic := false;
    END IF;
    RETURN NEW;
END;
$lab_messages_read_defaults$;

DROP TRIGGER IF EXISTS lab_messages_read_defaults ON public.lab_messages;
CREATE TRIGGER lab_messages_read_defaults BEFORE INSERT ON public.lab_messages
    FOR EACH ROW EXECUTE FUNCTION public.tg_lab_messages_read_defaults();

COMMENT ON FUNCTION public.tg_lab_messages_guard() IS
'P2-2: completa lo que RLS no puede (comparar OLD/NEW). El UPDATE de un mensaje solo puede tocar los flags de lectura, y cada flag lo marca únicamente su parte (clínica → read_clinic, lab → read_lab).';

-- ---------------------------------------------------------------------
-- 4. RLS — mismos patrones que lab_works
-- ---------------------------------------------------------------------
ALTER TABLE public.lab_messages ENABLE ROW LEVEL SECURITY;

-- SELECT: admin de la clínica (master_lab_auth: admin_email = get_my_email())
-- o el laboratorio asignado (lab_email = mi email; patrón "Labs ven sus
-- trabajos").
DROP POLICY IF EXISTS "Lab messages: parte del hilo lee" ON public.lab_messages;
CREATE POLICY "Lab messages: parte del hilo lee" ON public.lab_messages
    FOR SELECT TO authenticated
    USING ((
        admin_email = (SELECT public.get_my_email())
        OR lab_email = (SELECT public.get_my_email())
    ));

-- INSERT: mismas partes; el emisor debe ser quien dice ser (la clínica
-- escribe con sender_role 'clinic' y sender_email = admin_email; el lab con
-- 'lab' y sender_email = lab_email).
DROP POLICY IF EXISTS "Lab messages: parte del hilo escribe" ON public.lab_messages;
CREATE POLICY "Lab messages: parte del hilo escribe" ON public.lab_messages
    FOR INSERT TO authenticated
    WITH CHECK ((
        (
            admin_email = (SELECT public.get_my_email())
            AND sender_role = 'clinic'
            AND sender_email = admin_email
        )
        OR (
            lab_email = (SELECT public.get_my_email())
            AND sender_role = 'lab'
            AND sender_email = lab_email
        )
    ));

-- UPDATE: solo para marcar leído; el trigger acota las columnas y el
-- USING/WITH CHECK (idéntico) mantiene la fila dentro del hilo propio
-- (patrón fix M3 de lab_works: la fila no puede migrar a otro hilo).
DROP POLICY IF EXISTS "Lab messages: solo marcar leido" ON public.lab_messages;
CREATE POLICY "Lab messages: solo marcar leido" ON public.lab_messages
    FOR UPDATE TO authenticated
    USING ((
        admin_email = (SELECT public.get_my_email())
        OR lab_email = (SELECT public.get_my_email())
    ))
    WITH CHECK ((
        admin_email = (SELECT public.get_my_email())
        OR lab_email = (SELECT public.get_my_email())
    ));

-- Service role (edge functions / mantenimientos futuros)
DROP POLICY IF EXISTS "Service role full access lab_messages" ON public.lab_messages;
CREATE POLICY "Service role full access lab_messages" ON public.lab_messages
    USING ((auth.role() = 'service_role'));

-- Master (mismo patrón "God Mode" de lab_network / labs)
DROP POLICY IF EXISTS "God Mode lab_messages" ON public.lab_messages;
CREATE POLICY "God Mode lab_messages" ON public.lab_messages
    TO authenticated
    USING ((auth.jwt() ->> 'email' = 'b.barreracabrera.dent@gmail.com'));

-- ---------------------------------------------------------------------
-- 5. RPC: marcar leídos los mensajes de la CONTRAPARTE
-- ---------------------------------------------------------------------
-- p_viewer='clinic'  → read_clinic=true en los mensajes del lab.
-- p_viewer='lab'     → read_lab=true en los mensajes de la clínica.
-- SECURITY INVOKER (default): RLS del llamador scopea las filas; no
-- escapa del aislamiento multi-tenant. Devuelve la cantidad de filas
-- marcadas (0 si ya estaban todas leídas → el cliente no refresca).
CREATE OR REPLACE FUNCTION public.lab_chat_mark_read(p_lab_work_id text, p_viewer text)
    RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $lab_chat_mark_read$
DECLARE
    v_updated integer := 0;
BEGIN
    IF p_viewer NOT IN ('clinic', 'lab') THEN
        RAISE EXCEPTION 'lab_chat_mark_read: p_viewer debe ser clinic o lab';
    END IF;
    IF p_lab_work_id IS NULL OR p_lab_work_id = '' THEN
        RAISE EXCEPTION 'lab_chat_mark_read: p_lab_work_id requerido';
    END IF;

    IF p_viewer = 'clinic' THEN
        UPDATE public.lab_messages
           SET read_clinic = true
         WHERE lab_work_id = p_lab_work_id
           AND sender_role = 'lab'
           AND read_clinic = false;
    ELSE
        UPDATE public.lab_messages
           SET read_lab = true
         WHERE lab_work_id = p_lab_work_id
           AND sender_role = 'clinic'
           AND read_lab = false;
    END IF;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
END;
$lab_chat_mark_read$;

REVOKE ALL ON FUNCTION public.lab_chat_mark_read(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lab_chat_mark_read(text, text) TO authenticated;

COMMENT ON FUNCTION public.lab_chat_mark_read(text, text) IS
'P2-2: marca como leídos los mensajes de la contraparte de p_viewer en el hilo p_lab_work_id con un UPDATE acotado a los flags (nunca reescribe lab_works). Invoker: RLS scopea al llamador. Devuelve filas marcadas.';

-- ---------------------------------------------------------------------
-- 6. Backfill idempotente lab_works.data.messages → lab_messages
-- ---------------------------------------------------------------------
-- Clave determinista: (lab_work_id, created_at, sender_email, md5(body)).
-- Re-ejecutar NO duplica (ON CONFLICT DO NOTHING). El JSONB de lab_works
-- NO se toca: ni UPDATE ni DELETE (queda como respaldo de lectura).
--
-- Mapeo de flags (mismas reglas de labChat.js):
--   * from='clinic': read_clinic=true (emisor) y read_lab = readLab
--     del JSONB (ausente → false: sigue contando como no leído para el
--     lab, comportamiento previo).
--   * from='lab':    read_lab=true (emisor) y read_clinic = readClinic
--     del JSONB (ausente → true: los históricos no generan badge
--     retroactivo, comportamiento previo).
DO $lab_messages_backfill$
BEGIN
    -- GUC transaccional: el trigger de defaults deja pasar los flags legacy.
    PERFORM set_config('app.lab_messages_backfill', 'on', true);
    INSERT INTO public.lab_messages
    (lab_work_id, admin_email, lab_email, sender_role, sender_email,
     body, read_clinic, read_lab, created_at)
SELECT
    lw.id,
    lw.admin_email,
    lw.lab_email,
    CASE WHEN m->>'from' = 'clinic' THEN 'clinic' ELSE 'lab' END,
    CASE WHEN m->>'from' = 'clinic' THEN lw.admin_email ELSE lw.lab_email END,
    LEFT(COALESCE(m->>'text', ''), 2000),
    CASE WHEN m->>'from' = 'clinic' THEN true
         ELSE COALESCE((m->>'readClinic')::boolean, true) END,
    CASE WHEN m->>'from' = 'clinic' THEN COALESCE((m->>'readLab')::boolean, false)
         ELSE true END,
    COALESCE(
        CASE WHEN m->>'at' ~ '^\d{4}-\d{2}-\d{2}T' THEN (m->>'at')::timestamptz END,
        lw.created_at,
        now()
    )
FROM public.lab_works lw
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(lw.data->'messages', '[]'::jsonb)) AS m
WHERE lw.data ? 'messages'
  AND COALESCE(m->>'text', '') <> ''
ON CONFLICT (lab_work_id, created_at, sender_email, body_digest) DO NOTHING;
END;
$lab_messages_backfill$;

-- ---------------------------------------------------------------------
-- 7. Realtime: publicar lab_messages para postgres_changes
-- ---------------------------------------------------------------------
-- postgres_changes solo entrega eventos de tablas en la publicación
-- supabase_realtime. Se agrega si existe y aún no está (idempotente); en
-- entornos sin la publicación (tests locales) queda no-op.
DO $lab_messages_realtime$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
             WHERE pubname = 'supabase_realtime'
               AND schemaname = 'public'
               AND tablename = 'lab_messages'
        ) THEN
            EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.lab_messages';
        END IF;
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'lab_messages: no se pudo agregar a supabase_realtime (%)', SQLERRM;
END;
$lab_messages_realtime$;

-- ---------------------------------------------------------------------
-- 8. Grants explícitos (defensa en profundidad junto a RLS)
-- ---------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON TABLE public.lab_messages TO authenticated;
REVOKE DELETE ON TABLE public.lab_messages FROM authenticated;
