-- Registro append-only de consentimientos firmados. El JSON del paciente
-- sigue siendo la vista de la ficha; esta tabla conserva una copia con sello
-- de servidor. No es firma electrónica avanzada ni reemplaza validación legal.
create table if not exists public.patient_consents (
    id uuid primary key default gen_random_uuid(),
    admin_email text not null,
    patient_id text not null,
    type text not null,
    text text not null,
    signature_data text,
    full_hash text not null,
    client_signed_at timestamptz,
    signed_at timestamptz not null default now(),
    professional_email text,
    consent_version text not null default 'v1',
    ip_address text,
    user_agent text,
    created_by uuid default auth.uid()
);

create index if not exists idx_patient_consents_clinic_patient
    on public.patient_consents (admin_email, patient_id, signed_at desc);

alter table public.patient_consents enable row level security;

-- Append-only: anon/authenticated no pueden UPDATE/DELETE; solo la RPC
-- (SECURITY DEFINER) inserta validando clínica y paciente. No hay SELECT
-- directo desde el cliente; service_role puede auditarlo.
revoke all on table public.patient_consents from anon, authenticated;
grant select, insert on table public.patient_consents to service_role;

create or replace function public.record_patient_consent(
    p_patient_id text,
    p_type text,
    p_text text,
    p_full_hash text,
    p_signature text default null,
    p_client_signed_at timestamptz default null,
    p_ip text default null,
    p_user_agent text default null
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
    insert into public.patient_consents (
        admin_email, patient_id, type, text, signature_data, full_hash,
        client_signed_at, professional_email, ip_address, user_agent
    ) values (
        v_email, p_patient_id, p_type, p_text, p_signature, p_full_hash,
        p_client_signed_at, v_email, p_ip, p_user_agent
    ) returning id into v_id;
    return v_id;
end;
$$;

revoke all on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text) from public;
revoke all on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text) from anon;
grant execute on function public.record_patient_consent(text, text, text, text, text, timestamptz, text, text) to authenticated;

comment on table public.patient_consents is
'Registro append-only de consentimientos con sello de servidor (signed_at). El hash se calcula en el navegador; no acredita autenticidad por sí solo. El JSON editable del paciente conserva la firma para la ficha.';
