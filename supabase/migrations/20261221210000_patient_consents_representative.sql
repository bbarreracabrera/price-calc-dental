-- Migración: representante legal de menores en consentimientos
-- =====================================================================
-- Ley 20.584 art. 14 (vigente hoy): el consentimiento en salud de un menor
-- lo otorgan sus padres o representante legal. Para el dato personal, el
-- art. 16 quáter NO es texto vigente de la Ley 19.628: lo introduce la
-- Ley 21.719 y rige desde el 15-10-2027 (menores de 14: representante;
-- adolescentes de 14-17 consienten como adultos, salvo datos sensibles de
-- menores de 16, que requieren autorización del representante). El umbral
-- <18 de la UI es más conservador que el de la ley nueva: decisión
-- pendiente del abogado (docs/CAMBIOS-CUMPLIMIENTO.md). Hoy patient_consents
-- no guarda quién representó al paciente: el dato solo viviría (si acaso) en el
-- JSON de la ficha, fuera del registro con sello de servidor.
--
-- FIX:
--  1) columna representative jsonb en patient_consents
--     ({ nombre, rut, relacion, verificado }).
--  2) record_patient_consent se reemplaza (CREATE OR REPLACE) con el
--     parámetro nuevo p_representative jsonb DEFAULT NULL al FINAL de
--     la firma: los llamados existentes (edge consent-register y
--     cualquier cliente que use argumentos nombrados) siguen válidos.
--  3) Si viene un representante, se exige objeto con nombre, rut y
--     relacion no vacíos y verificado = true (la UI exige lo mismo);
--     un representante declarado a medias no entra al registro legal.
--
-- Se elimina la firma antigua de 8 argumentos: dejarla sería mantener
-- una vía por la que un menor firma sin representante registrado.
-- =====================================================================

ALTER TABLE public.patient_consents
    ADD COLUMN IF NOT EXISTS representative jsonb;

COMMENT ON COLUMN public.patient_consents.representative IS
'Datos del representante legal cuando firma por un menor o interdicto (Ley 20.584 art. 14; Ley 21.719 art. 16 quáter, rige 15-10-2027): { nombre, rut, relacion, verificado }. Null si firmó el paciente.';

CREATE OR REPLACE FUNCTION public.record_patient_consent(
    p_patient_id text,
    p_type text,
    p_text text,
    p_full_hash text,
    p_signature text default null,
    p_client_signed_at timestamptz default null,
    p_ip text default null,
    p_user_agent text default null,
    p_representative jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_email text;
    v_id uuid;
begin
    v_email := auth.jwt() ->> 'email';
    if v_email is null or v_email = '' then
        raise exception 'unauthorized';
    end if;
    if not exists (
        select 1 from public.patients
        where id = p_patient_id and admin_email = v_email
    ) then
        raise exception 'forbidden';
    end if;
    if p_type is null or p_type = '' or p_text is null or p_text = '' or p_full_hash is null or length(p_full_hash) < 32 then
        raise exception 'invalid_consent';
    end if;
    -- Representante legal: completo y verificado, o nada. Sin reglas de
    -- parentesco en la base (eso es revisión del abogado): se exige el
    -- mínimo que la UI ya controla.
    if p_representative is not null then
        if jsonb_typeof(p_representative) <> 'object'
           or coalesce(p_representative ->> 'nombre', '') = ''
           or coalesce(p_representative ->> 'rut', '') = ''
           or coalesce(p_representative ->> 'relacion', '') = ''
           or (p_representative ->> 'verificado')::boolean is not true then
            raise exception 'representante_incompleto: se requiere nombre, rut, relacion y verificado=true';
        end if;
    end if;
    insert into public.patient_consents (
        admin_email, patient_id, type, text, signature_data, full_hash,
        client_signed_at, professional_email, ip_address, user_agent,
        representative
    ) values (
        v_email, p_patient_id, p_type, p_text, p_signature, p_full_hash,
        p_client_signed_at, v_email, p_ip, p_user_agent,
        p_representative
    ) returning id into v_id;
    return v_id;
end;
$$;

-- La firma nueva (9 argumentos) es distinta: re-otorgar execute y limpiar
-- la firma antigua para no dejar dos funciones con validaciones distintas.
revoke all on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text, jsonb) from public;
revoke all on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text, jsonb) from anon;
grant execute on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text, jsonb) to authenticated;

DROP FUNCTION IF EXISTS public.record_patient_consent(text, text, text, text, text, timestamptz, text, text);

COMMENT ON FUNCTION public.record_patient_consent(text, text, text, text, text, timestamptz, text, text, jsonb) IS
'Registra el consentimiento con sello de servidor. p_representative (opcional) guarda al representante legal del menor (nombre/rut/relacion/verificado) cuando no firma el paciente.';
