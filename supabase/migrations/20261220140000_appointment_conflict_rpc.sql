-- Disponibilidad/solapamiento server-side para agenda, create-booking y bot.
-- Solo service_role (no anon/authenticated). No devuelve datos de paciente:
-- solo id, hora, duración y profesional que bloquea.

create or replace function public.appointment_minutes(t text)
returns integer
language sql immutable
set search_path = pg_catalog
as $$
  select case
    when t ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]'
      then split_part(t, ':', 1)::int * 60 + substring(t from '^[0-9]{1,2}:([0-9]{2})')::int
    else 0
  end;
$$;

create or replace function public.find_appointment_conflicts(
    p_admin_email text,
    p_date text,
    p_time text,
    p_duration integer default 60,
    p_dentist_email text default null,
    p_match_all_dentists boolean default false,
    p_exclude_id text default null
)
returns table (appt_id text, appt_time text, appt_duration integer, appt_dentist_email text)
language sql stable security definer
set search_path = public
as $$
  select
    a.id as appt_id,
    a.data->>'time' as appt_time,
    case when (a.data->>'duration') ~ '^[0-9]+$' then (a.data->>'duration')::int else 60 end as appt_duration,
    coalesce(a.data->>'dentist_email', '') as appt_dentist_email
  from public.appointments a
  where a.admin_email = p_admin_email
    and a.deleted_at is null
    and coalesce(a.data->>'status', 'agendado') not in ('cancelado', 'rechazado')
    and a.data->>'date' = p_date
    and (p_exclude_id is null or a.id <> p_exclude_id)
    and (p_match_all_dentists or coalesce(a.data->>'dentist_email', '') = coalesce(p_dentist_email, ''))
    and public.appointment_minutes(p_time)
        < public.appointment_minutes(a.data->>'time')
          + case when (a.data->>'duration') ~ '^[0-9]+$' then (a.data->>'duration')::int else 60 end
    and public.appointment_minutes(p_time) + greatest(coalesce(p_duration, 60), 1)
        > public.appointment_minutes(a.data->>'time');
$$;

revoke all on function public.find_appointment_conflicts(text, text, text, integer, text, boolean, text) from public;
revoke all on function public.find_appointment_conflicts(text, text, text, integer, text, boolean, text) from anon, authenticated;
grant execute on function public.find_appointment_conflicts(text, text, text, integer, text, boolean, text) to service_role;

comment on function public.find_appointment_conflicts is
'Devuelve citas activas que solapan el rango pedido (inicio + duración) para una clínica/fecha/profesional. p_match_all_dentists=true ignora profesional (reserva pública). No usar desde el cliente; solo service_role.';
