-- Migración: Tanda 1 Shining Cloud Labs — fundamento del modelo enlazado
-- =====================================================================
-- Diseño (decisión del usuario): se CONSERVA el flujo de invitado actual
-- (labs como filas en `team` invitadas por clínica vía invite-lab; el
-- portal del lab sigue leyendo lab_works por lab_email) y se AGREGA el
-- modelo enlazado:
--
--   * public.labs        → tenant propio del laboratorio auto-registrado.
--   * public.clinic_labs → enlace (edge) clínica ↔ laboratorio.
--
-- lab_works NO se toca: el flujo invitado queda funcionando igual.
--
-- Patrón RLS: replicas las políticas de clinic_config / patients
-- (base_schema.sql), es decir admin_email contra auth.jwt()->>'email'
-- vía public.get_my_email() (STABLE, SECURITY no-definer, search_path
-- fijado), más la política de servicio para webhooks/edge functions y
-- el acceso de lectura del master (patrón "God Mode").
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. public.labs — tenant del laboratorio
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.labs (
    id text NOT NULL,
    admin_email text NOT NULL,
    data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT labs_pkey PRIMARY KEY (id),
    CONSTRAINT labs_admin_email_key UNIQUE (admin_email),
    -- Formato del id: prefijo lab_ + epoch (igual convención que
    -- pacientes "pac_" en PatientSelect / MainViewManager).
    CONSTRAINT labs_id_format CHECK (id LIKE 'lab\_%' ESCAPE '\')
);

COMMENT ON TABLE public.labs IS
'Tanda 1 Shining Cloud Labs: tenant propio del laboratorio auto-registrado. El flujo invitado (team + lab_works) NO se migra: esta tabla convive con él. data = {name, logo, rut, phone, address, schedule, specialties[], catalog, settings, subscription{plan,status,mp_preapproval_id,current_period_end,cancelled_at}}.';

COMMENT ON COLUMN public.labs.admin_email IS
'Email del administrador del lab = auth del usuario (UNIQUE: un lab por cuenta). Duplica lab_subscriptions.lab_email como clave de enlace clínica↔lab.';

COMMENT ON COLUMN public.labs.data IS
'Perfil y estado del lab. subscription lo escribe el dispatcher de preapproval de mercadopago-webhook (merge parcial, nunca reemplaza el resto del JSONB).';

-- updated_at automático (mismo trigger que patients/appointments)
DROP TRIGGER IF EXISTS labs_set_updated_at ON public.labs;
CREATE TRIGGER labs_set_updated_at BEFORE UPDATE ON public.labs
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX IF NOT EXISTS idx_labs_admin_active
    ON public.labs USING btree (admin_email) WHERE (deleted_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_labs_name_search
    ON public.labs USING btree (((data ->> 'name'::text))) WHERE (deleted_at IS NULL);

ALTER TABLE public.labs ENABLE ROW LEVEL SECURITY;

-- SELECT: el lab ve su propia fila. Además, cualquier usuario autenticado
-- puede LISTAR labs registrados (directorio para "Buscar laboratorio", L4b):
-- data contiene solo información comercial (nombre, logo, especialidades,
-- teléfono/dirección de contacto), la misma información que el lab publicaría
-- en su landing. El enlace real lo controla RLS de clinic_labs.
CREATE POLICY "Labs leen su propio tenant" ON public.labs
    FOR SELECT TO authenticated
    USING ((admin_email = (SELECT public.get_my_email())));

CREATE POLICY "Directorio de labs para clínicas (búsqueda)" ON public.labs
    FOR SELECT TO authenticated
    USING ((deleted_at IS NULL));

-- INSERT: el lab se auto-registra (solo para su propio email).
CREATE POLICY "Labs se auto-registran" ON public.labs
    FOR INSERT TO authenticated
    WITH CHECK ((admin_email = (SELECT public.get_my_email())));

-- UPDATE: el lab edita su perfil (Mi Laboratorio). admin_email es
-- inmutable: no se puede re-apropiar una fila ajena cambiando la clave.
CREATE POLICY "Labs actualizan su perfil" ON public.labs
    FOR UPDATE TO authenticated
    USING ((admin_email = (SELECT public.get_my_email())))
    WITH CHECK ((admin_email = (SELECT public.get_my_email())));

-- Service role (edge functions: labs-subscribe / mercadopago-webhook)
CREATE POLICY "Service role full access labs" ON public.labs
    USING ((auth.role() = 'service_role'));

-- Master (mismo patrón God Mode que saas_subscriptions)
CREATE POLICY "God Mode Labs" ON public.labs
    TO authenticated
    USING ((auth.jwt() ->> 'email' = 'b.barreracabrera.dent@gmail.com'));

-- ---------------------------------------------------------------------
-- 2. public.clinic_labs — enlace clínica ↔ laboratorio
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_labs (
    id text NOT NULL,
    admin_email text NOT NULL,        -- clínica (dueño del enlace)
    lab_admin_email text NOT NULL,    -- lab (tenant en public.labs)
    data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT clinic_labs_pkey PRIMARY KEY (id),
    CONSTRAINT clinic_labs_par_key UNIQUE (admin_email, lab_admin_email),
    CONSTRAINT clinic_labs_estado_check
        CHECK ((data ->> 'estado') = ANY (ARRAY['pendiente'::text, 'activa'::text, 'rechazada'::text]))
);

COMMENT ON TABLE public.clinic_labs IS
'Tanda 1 Shining Cloud Labs: enlace (edge) clínica↔laboratorio del modelo enlazado. data = {estado: pendiente|activa|rechazada, requested_by: ''clinic''|''lab'', at: ISO}. Es INDEPENDIENTE del flujo invitado (settings.data.laboratories + team): ninguno de los dos flujos escribe en el otro.';

COMMENT ON COLUMN public.clinic_labs.admin_email IS
'Email del admin de la CLÍNICA (lado A del enlace).';

COMMENT ON COLUMN public.clinic_labs.lab_admin_email IS
'Email del admin del LABORATORIO (lado B; debe existir como fila activa en public.labs).';

DROP TRIGGER IF EXISTS clinic_labs_set_updated_at ON public.clinic_labs;
CREATE TRIGGER clinic_labs_set_updated_at BEFORE UPDATE ON public.clinic_labs
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX IF NOT EXISTS idx_clinic_labs_clinic_active
    ON public.clinic_labs USING btree (admin_email) WHERE (deleted_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_clinic_labs_lab_active
    ON public.clinic_labs USING btree (lab_admin_email) WHERE (deleted_at IS NULL);

ALTER TABLE public.clinic_labs ENABLE ROW LEVEL SECURITY;

-- SELECT: cualquiera de las dos partes ve sus enlaces (el lab ve todas
-- sus clínicas; la clínica ve todos sus labs).
CREATE POLICY "Enlaces visibles a ambas partes" ON public.clinic_labs
    FOR SELECT TO authenticated
    USING ((
        admin_email = (SELECT public.get_my_email())
        OR lab_admin_email = (SELECT public.get_my_email())
    ));

-- INSERT: la clínica solicita el enlace (requested_by='clinic') o el lab
-- lo hace desde su shell (requested_by='lab'); en ambos casos el INSERT
-- debe dejar a quien llama como una de las dos partes, y el estado inicial
-- es pendiente server-side (el cliente no puede crear enlaces ya activos).
CREATE POLICY "Crear solicitud de enlace" ON public.clinic_labs
    FOR INSERT TO authenticated
    WITH CHECK ((
        (admin_email = (SELECT public.get_my_email())
            OR lab_admin_email = (SELECT public.get_my_email()))
        AND data ->> 'estado' = 'pendiente'
        AND data ->> 'requested_by' IN ('clinic', 'lab')
    ));

-- UPDATE: cualquiera de las dos partes avanza el estado del enlace
-- (aceptar/rechazar). Con el WITH CHECK igual al USING, la fila sigue
-- perteneciendo a quien llama y no puede re-apropiarse de un enlace ajeno.
CREATE POLICY "Partes gestionan el estado del enlace" ON public.clinic_labs
    FOR UPDATE TO authenticated
    USING ((
        admin_email = (SELECT public.get_my_email())
        OR lab_admin_email = (SELECT public.get_my_email())
    ))
    WITH CHECK ((
        admin_email = (SELECT public.get_my_email())
        OR lab_admin_email = (SELECT public.get_my_email())
    ));

-- Service role (futuras funciones de email/notificación de enlaces)
CREATE POLICY "Service role full access clinic_labs" ON public.clinic_labs
    USING ((auth.role() = 'service_role'));

-- Master
CREATE POLICY "God Mode clinic_labs" ON public.clinic_labs
    TO authenticated
    USING ((auth.jwt() ->> 'email' = 'b.barreracabrera.dent@gmail.com'));

-- ---------------------------------------------------------------------
-- 3. saas_subscriptions: lectura de la propia fila (L6, bloqueo unificado)
-- ---------------------------------------------------------------------
-- Hoy saas_subscriptions solo es legible por el master ("God Mode
-- Subscriptions", base_schema.sql:1706). El bloqueo por suscripción
-- vencida del lado clínica necesita que la app lea SU PROPIA fila
-- (status / next_billing_date) para mostrar la pantalla de bloqueo con
-- CTA "Renovar". Se agrega SOLO el SELECT propio: la escritura sigue
-- exclusivamente en manos de los webhooks de MP y del master.
CREATE POLICY "Clinica lee su propia suscripcion" ON public.saas_subscriptions
    FOR SELECT TO authenticated
    USING ((clinic_email = (SELECT public.get_my_email())));

COMMENT ON POLICY "Clinica lee su propia suscripcion" ON public.saas_subscriptions IS
'Tanda 1 Shining Cloud Labs (L6): el gate de bloqueo por suscripción vencida del lado clínica consulta status/next_billing_date de su propia fila. Solo SELECT; el estado lo escriben los webhooks de MP (service role) y el master.';
