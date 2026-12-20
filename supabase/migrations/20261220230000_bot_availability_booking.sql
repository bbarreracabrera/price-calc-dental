-- =====================================================================
-- Bot de clínica — base server-side SIN Meta / webhook (Ola 2, task-46)
-- =====================================================================
-- Tres RPC para el futuro orquestador (solo service_role):
--   1) get_bot_availability(...)            -> slots reales o vacío con reason
--   2) book_appointment_from_bot(...)       -> reserva atómica e idempotente
--   3) cancel_appointment_from_bot(...)     -> cancelación idempotente (soft)
--
-- Decisiones de contrato (ver analysis/bot-availability-implementation-2026-12-20.md):
--   * Fuente de horario: SOLO settings (id='general', admin_email=tenant),
--     data->'schedule' con forma {Lunes..Domingo: {active,start1,end1,start2,end2}}.
--     NO se usa clinic_config.schedule (copia legada en columna text) ni se
--     inventan horas por defecto. Sin schedule estructurado => vacío + reason.
--   * No existe horario por profesional ni por sede ni feriados/bloqueos:
--     todos los profesionales elegibles (team.role admin|dentist, no borrados)
--     comparten el horario clínico. No se reparten pacientes.
--   * Los conflictos se resuelven con la RPC existente
--     public.find_appointment_conflicts(...) (migración 20261220140000),
--     que ya excluye cancelado/rechazado/deleted y considera pending_payment
--     como activo. Las citas sin dentist_email ('') bloquean a todos.
--   * book_appointment_from_bot NO crea pacientes ni acepta nombre/teléfono/
--     email del caller/LLM: recibe p_patient_id y deriva los datos de la fila
--     public.patients del tenant. Un paciente nuevo/ambiguo debe resolverse en
--     la capa de conversación (solicitud a recepción), no aquí.
--   * Idempotencia atómica en bot_action_idempotency (UNIQUE por tenant+key):
--     misma key + mismo payload => already_booked / already_cancelled;
--     misma key + payload distinto u otra acción => idempotency_conflict.
--   * RPC SECURITY DEFINER con search_path fijo, EXECUTE revocado de
--     public/anon/authenticated y otorgado solo a service_role.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Idempotencia de acciones del bot (solo service_role)
-- ---------------------------------------------------------------------
create table if not exists public.bot_action_idempotency (
    admin_email text not null,
    idempotency_key text not null,
    action text not null check (action in ('book', 'cancel')),
    request_hash text not null check (char_length(request_hash) = 64),
    appointment_id text,
    result jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    constraint bot_action_idempotency_pkey primary key (admin_email, idempotency_key)
);

create index if not exists idx_bot_action_idempotency_created_at
    on public.bot_action_idempotency (created_at);

alter table public.bot_action_idempotency enable row level security;
revoke all on table public.bot_action_idempotency from public, anon, authenticated;
grant select, insert on table public.bot_action_idempotency to service_role;

comment on table public.bot_action_idempotency is
'Idempotencia de acciones del bot (book/cancel) por clínica. Solo service_role. Misma key+payload devuelve el resultado guardado; payload distinto => idempotency_conflict. No guarda PII: solo ids, hash y resultado sin datos de paciente.';

-- Índice de apoyo para la RPC de conflictos / disponibilidad por día.
-- No cambia el índice único anti doble-booking por (clínica, fecha, hora, profesional).
create index if not exists idx_appointments_admin_date_active
    on public.appointments (admin_email, (data->>'date'))
    where deleted_at is null;

-- ---------------------------------------------------------------------
-- 2. get_bot_availability
-- ---------------------------------------------------------------------
-- Devuelve jsonb:
--   { ok, reason, timezone, generated_at, from_date, to_date, duration_minutes,
--     days: [ { date, weekday, slots: [ {time, dentist_email, dentist_name, duration} ] } ] }
-- ok=false con reason:
--   invalid_tenant | invalid_duration | schedule_not_configured |
--   no_professionals | dentist_not_eligible
-- ok=true con reason=null y days (posiblemente con slots vacíos: día cerrado,
-- sin cupo o fuera de lead time).
--
-- p_days se acota a 1..7; p_duration debe estar en 10..240; p_lead_minutes se
-- acota a 0..1440 (default 30). p_now permite pruebas deterministas y se usa
-- como "ahora" en todo el cálculo (zona America/Santiago).
-- ---------------------------------------------------------------------
create or replace function public.get_bot_availability(
    p_admin_email text,
    p_from_date date default null,
    p_days integer default 7,
    p_duration integer default 30,
    p_dentist_email text default null,
    p_now timestamptz default now(),
    p_lead_minutes integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin text := nullif(trim(coalesce(p_admin_email, '')), '');
    v_now timestamptz := coalesce(p_now, now());
    v_today date;
    v_start date;
    v_days integer;
    v_duration integer := coalesce(p_duration, 30);
    v_lead integer := greatest(0, least(coalesce(p_lead_minutes, 30), 1440));
    v_dentist text := nullif(lower(trim(coalesce(p_dentist_email, ''))), '');
    v_schedule jsonb;
    v_result jsonb;
begin
    if v_admin is null then
        return jsonb_build_object('ok', false, 'reason', 'invalid_tenant', 'timezone', 'America/Santiago', 'generated_at', v_now, 'days', '[]'::jsonb);
    end if;

    if v_duration < 10 or v_duration > 240 then
        return jsonb_build_object('ok', false, 'reason', 'invalid_duration', 'timezone', 'America/Santiago', 'generated_at', v_now, 'days', '[]'::jsonb);
    end if;

    v_today := (v_now at time zone 'America/Santiago')::date;
    v_start := greatest(coalesce(p_from_date, v_today), v_today);
    v_days := least(greatest(coalesce(p_days, 7), 1), 7);

    select s.data->'schedule'
      into v_schedule
      from public.settings s
     where s.id = 'general'
       and s.admin_email = v_admin
     limit 1;

    if v_schedule is null or jsonb_typeof(v_schedule) <> 'object' then
        return jsonb_build_object(
            'ok', false, 'reason', 'schedule_not_configured', 'timezone', 'America/Santiago',
            'generated_at', v_now, 'from_date', to_char(v_start, 'YYYY-MM-DD'),
            'to_date', to_char(v_start + (v_days - 1), 'YYYY-MM-DD'), 'days', '[]'::jsonb
        );
    end if;

    -- Profesional solicitado: debe ser miembro admin|dentist vigente del tenant.
    if v_dentist is not null and not exists (
        select 1
          from public.team t
         where t.admin_email = v_admin
           and t.deleted_at is null
           and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
           and lower(trim(coalesce(t.data->>'email', ''))) = v_dentist
    ) then
        return jsonb_build_object(
            'ok', false, 'reason', 'dentist_not_eligible', 'timezone', 'America/Santiago',
            'generated_at', v_now, 'from_date', to_char(v_start, 'YYYY-MM-DD'),
            'to_date', to_char(v_start + (v_days - 1), 'YYYY-MM-DD'), 'days', '[]'::jsonb
        );
    end if;

    if not exists (
        select 1
          from public.team t
         where t.admin_email = v_admin
           and t.deleted_at is null
           and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
           and nullif(trim(coalesce(t.data->>'email', '')), '') is not null
    ) then
        return jsonb_build_object(
            'ok', false, 'reason', 'no_professionals', 'timezone', 'America/Santiago',
            'generated_at', v_now, 'from_date', to_char(v_start, 'YYYY-MM-DD'),
            'to_date', to_char(v_start + (v_days - 1), 'YYYY-MM-DD'), 'days', '[]'::jsonb
        );
    end if;

    with day_rows as (
        select (v_start + g)::date as d
          from generate_series(0, v_days - 1) g
    ),
    dates as (
        select d,
               case extract(isodow from d)::int
                   when 1 then 'Lunes'
                   when 2 then 'Martes'
                   when 3 then 'Miércoles'
                   when 4 then 'Jueves'
                   when 5 then 'Viernes'
                   when 6 then 'Sábado'
                   when 7 then 'Domingo'
               end as weekday
          from day_rows
    ),
    eligible as (
        select lower(trim(t.data->>'email')) as email,
               min(coalesce(nullif(trim(t.data->>'name'), ''), trim(t.data->>'email'))) as dentist_name
          from public.team t
         where t.admin_email = v_admin
           and t.deleted_at is null
           and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
           and nullif(trim(coalesce(t.data->>'email', '')), '') is not null
         group by 1
    ),
    blocks as (
        -- Bloque 1 (mañana / primer tramo)
        select dm.d, dm.weekday, 1 as ord,
               public.appointment_minutes(c.cfg->>'start1') as s,
               public.appointment_minutes(c.cfg->>'end1') as e
          from dates dm
          cross join lateral (select v_schedule -> dm.weekday as cfg) c
         where lower(coalesce(c.cfg->>'active', 'false')) = 'true'
           and (c.cfg->>'start1') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
           and (c.cfg->>'end1') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
        union all
        -- Bloque 2 (tarde / segundo tramo)
        select dm.d, dm.weekday, 2 as ord,
               public.appointment_minutes(c.cfg->>'start2') as s,
               public.appointment_minutes(c.cfg->>'end2') as e
          from dates dm
          cross join lateral (select v_schedule -> dm.weekday as cfg) c
         where lower(coalesce(c.cfg->>'active', 'false')) = 'true'
           and (c.cfg->>'start2') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
           and (c.cfg->>'end2') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
    ),
    valid_blocks as (
        select * from blocks
         where s is not null and e is not null and e > s
    ),
    slot_starts as (
        -- Rejilla fija de 30 min (misma granularidad que la reserva pública).
        select b.d, b.weekday, b.ord, g as start_min
          from valid_blocks b
          cross join lateral generate_series(b.s, b.e - v_duration, 30) g
         where b.e - b.s >= v_duration
    ),
    candidates as (
        select ss.d, ss.weekday, ss.start_min, e.email, e.dentist_name
          from slot_starts ss
          cross join eligible e
         where (v_dentist is null or e.email = v_dentist)
           -- lead time: no ofrecer horas ya pasadas ni dentro del margen mínimo
           and ((ss.d + make_interval(mins => ss.start_min)) at time zone 'America/Santiago')
               >= (v_now + make_interval(mins => v_lead))
    ),
    free as (
        select c.d, c.weekday, c.start_min, c.email, c.dentist_name
          from candidates c
         where not exists (
             select 1
               from public.find_appointment_conflicts(
                        v_admin,
                        to_char(c.d, 'YYYY-MM-DD'),
                        lpad((c.start_min / 60)::text, 2, '0') || ':' || lpad((c.start_min % 60)::text, 2, '0'),
                        v_duration,
                        null::text,
                        true,
                        null::text
                    ) f
              where f.appt_dentist_email = ''
                 or lower(f.appt_dentist_email) = c.email
         )
    )
    select jsonb_build_object(
        'ok', true,
        'reason', null,
        'timezone', 'America/Santiago',
        'generated_at', v_now,
        'from_date', to_char(v_start, 'YYYY-MM-DD'),
        'to_date', to_char(v_start + (v_days - 1), 'YYYY-MM-DD'),
        'duration_minutes', v_duration,
        'days', coalesce((
            select jsonb_agg(jsonb_build_object(
                'date', to_char(dm.d, 'YYYY-MM-DD'),
                'weekday', dm.weekday,
                'slots', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'time', lpad((f.start_min / 60)::text, 2, '0') || ':' || lpad((f.start_min % 60)::text, 2, '0'),
                        'dentist_email', f.email,
                        'dentist_name', f.dentist_name,
                        'duration', v_duration
                    ) order by f.start_min, f.email)
                      from free f
                     where f.d = dm.d
                ), '[]'::jsonb)
            ) order by dm.d)
              from dates dm
        ), '[]'::jsonb)
    )
    into v_result;

    return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. book_appointment_from_bot
-- ---------------------------------------------------------------------
-- Crea una cita directa SOLO para un paciente ya existente del tenant.
-- Firma:
--   (p_admin_email, p_idempotency_key, p_patient_id, p_date 'YYYY-MM-DD',
--    p_time 'HH:MM', p_duration 10..240, p_dentist_email | null,
--    p_reason default 'Consulta', p_source default 'whatsapp_bot',
--    p_now default now(), p_lead_minutes default 30)
--
-- Retorno (sin PII de paciente):
--   { ok, status, appointment_id?, date?, time?, duration?,
--     dentist_email?, dentist_name? }
-- status ok=true:  booked | already_booked
-- status ok=false: slot_taken | invalid_schedule | too_soon |
--                  patient_not_found | dentist_required |
--                  dentist_not_eligible | idempotency_conflict |
--                  invalid_input
--
-- Atomicidad:
--   * pg_advisory_xact_lock por (tenant, idempotency_key) para idempotencia.
--   * pg_advisory_xact_lock por (tenant, fecha) para serializar reservas del
--     bot; luego find_appointment_conflicts + INSERT.
--   * Backstop: índice único uq_appointments_slot_activo
--     (tenant, fecha, hora, profesional) -> 23505 se traduce a slot_taken.
--   * Si p_dentist_email es null: elige determinísticamente el primer email
--     elegible y libre (orden por email); si no hay elegibles -> dentist_required;
--     si hay elegibles pero todos ocupados -> slot_taken.
-- ---------------------------------------------------------------------
create or replace function public.book_appointment_from_bot(
    p_admin_email text,
    p_idempotency_key text,
    p_patient_id text,
    p_date text,
    p_time text,
    p_duration integer,
    p_dentist_email text,
    p_reason text default 'Consulta',
    p_source text default 'whatsapp_bot',
    p_now timestamptz default now(),
    p_lead_minutes integer default 30
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin text := nullif(trim(coalesce(p_admin_email, '')), '');
    v_key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
    v_patient text := nullif(trim(coalesce(p_patient_id, '')), '');
    v_now timestamptz := coalesce(p_now, now());
    v_lead integer := greatest(0, least(coalesce(p_lead_minutes, 30), 1440));
    v_date date;
    v_date_txt text;
    v_time_clean text;
    v_duration integer := coalesce(p_duration, 30);
    v_reason text;
    v_source text;
    v_dentist_in text;
    v_hash text;
    v_prev record;
    v_pat record;
    v_schedule jsonb;
    v_day jsonb;
    v_minutes integer;
    v_end_min integer;
    v_in_block boolean := false;
    v_slot_ts timestamptz;
    v_target_email text;
    v_target_name text;
    v_conflict boolean := false;
    v_appt_id text;
    v_result jsonb;
begin
    -- --- Validación básica de entradas (sin tocar datos) -----------------
    if v_admin is null or v_key is null or v_patient is null then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;
    if char_length(v_admin) > 320 or char_length(v_key) > 200 or char_length(v_patient) > 100 then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;
    if p_date is null or trim(p_date) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;
    begin
        v_date := trim(p_date)::date;
    exception when others then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end;
    if p_time is null or trim(p_time) !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;
    if v_duration < 10 or v_duration > 240 then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;

    v_date_txt := to_char(v_date, 'YYYY-MM-DD');
    v_time_clean := lpad((split_part(trim(p_time), ':', 1))::int::text, 2, '0') || ':' ||
                    lpad((split_part(trim(p_time), ':', 2))::int::text, 2, '0');

    v_reason := left(trim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]', ' ', 'g')), 200);
    if v_reason is null or v_reason = '' then
        v_reason := 'Consulta';
    end if;

    v_source := lower(trim(coalesce(p_source, 'whatsapp_bot')));
    if v_source !~ '^[a-z0-9_:-]{1,40}$' then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;

    v_dentist_in := nullif(lower(trim(coalesce(p_dentist_email, ''))), '');

    -- Hash del payload CRUDO normalizado (antes de resolver dentista libre):
    -- así un reintento con los mismos argumentos siempre coincide.
    v_hash := encode(sha256(convert_to(concat_ws('|',
        'book', v_admin, v_patient, v_date_txt, v_time_clean,
        v_duration::text, coalesce(v_dentist_in, ''), v_reason, v_source
    ), 'UTF8')), 'hex');

    -- --- Idempotencia: lock por (tenant, key) antes de leer ------------------
    perform pg_advisory_xact_lock(hashtextextended('bot_idem:' || v_admin || ':' || v_key, 0));

    select *
      into v_prev
      from public.bot_action_idempotency
     where admin_email = v_admin
       and idempotency_key = v_key;

    if found then
        if v_prev.action = 'book' and v_prev.request_hash = v_hash then
            return coalesce(v_prev.result, '{}'::jsonb) || jsonb_build_object('ok', true, 'status', 'already_booked');
        end if;
        return jsonb_build_object('ok', false, 'status', 'idempotency_conflict');
    end if;

    -- --- Paciente: debe existir en el tenant y no estar borrado --------------
    -- Nombre/teléfono/email SIEMPRE se derivan de la fila; nunca del caller.
    select p.id,
           coalesce(nullif(trim(p.data->'personal'->>'legalName'), ''), nullif(trim(p.data->>'name'), ''), 'Paciente') as name,
           coalesce(nullif(trim(p.data->'personal'->>'phone'), ''), nullif(trim(p.data->>'phone'), '')) as phone,
           coalesce(nullif(trim(p.data->'personal'->>'email'), ''), nullif(trim(p.data->>'email'), '')) as email
      into v_pat
      from public.patients p
     where p.id = v_patient
       and p.admin_email = v_admin
       and p.deleted_at is null
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'status', 'patient_not_found');
    end if;

    -- --- Horario estructurado (solo settings.data.schedule) -----------------
    select s.data->'schedule'
      into v_schedule
      from public.settings s
     where s.id = 'general'
       and s.admin_email = v_admin
     limit 1;

    if v_schedule is null or jsonb_typeof(v_schedule) <> 'object' then
        return jsonb_build_object('ok', false, 'status', 'invalid_schedule');
    end if;

    v_day := v_schedule -> (case extract(isodow from v_date)::int
                                when 1 then 'Lunes'
                                when 2 then 'Martes'
                                when 3 then 'Miércoles'
                                when 4 then 'Jueves'
                                when 5 then 'Viernes'
                                when 6 then 'Sábado'
                                when 7 then 'Domingo'
                            end);

    if v_day is null or lower(coalesce(v_day->>'active', 'false')) <> 'true' then
        return jsonb_build_object('ok', false, 'status', 'invalid_schedule');
    end if;

    v_minutes := public.appointment_minutes(v_time_clean);
    v_end_min := v_minutes + v_duration;

    if (v_day->>'start1') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
       and (v_day->>'end1') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
       and v_minutes >= public.appointment_minutes(v_day->>'start1')
       and v_end_min <= public.appointment_minutes(v_day->>'end1') then
        v_in_block := true;
    end if;

    if not v_in_block
       and (v_day->>'start2') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
       and (v_day->>'end2') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
       and v_minutes >= public.appointment_minutes(v_day->>'start2')
       and v_end_min <= public.appointment_minutes(v_day->>'end2') then
        v_in_block := true;
    end if;

    if not v_in_block then
        return jsonb_build_object('ok', false, 'status', 'invalid_schedule');
    end if;

    -- --- Lead time (zona America/Santiago) -----------------------------------
    v_slot_ts := (v_date + make_interval(mins => v_minutes)) at time zone 'America/Santiago';
    if v_slot_ts < (v_now + make_interval(mins => v_lead)) then
        return jsonb_build_object('ok', false, 'status', 'too_soon');
    end if;

    -- --- Serializar reservas del bot por (tenant, fecha) ---------------------
    perform pg_advisory_xact_lock(hashtextextended('bot_book:' || v_admin || ':' || v_date_txt, 0));

    if v_dentist_in is not null then
        -- Profesional explícito: elegible y vigente del tenant.
        select lower(trim(t.data->>'email')),
               coalesce(nullif(trim(t.data->>'name'), ''), trim(t.data->>'email'))
          into v_target_email, v_target_name
          from public.team t
         where t.admin_email = v_admin
           and t.deleted_at is null
           and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
           and lower(trim(coalesce(t.data->>'email', ''))) = v_dentist_in
         order by t.id
         limit 1;

        if not found then
            return jsonb_build_object('ok', false, 'status', 'dentist_not_eligible');
        end if;

        select exists (
            select 1
              from public.find_appointment_conflicts(
                       v_admin, v_date_txt, v_time_clean, v_duration,
                       null::text, true, null::text
                   ) f
             where f.appt_dentist_email = ''
                or lower(f.appt_dentist_email) = v_target_email
        ) into v_conflict;

        if v_conflict then
            return jsonb_build_object('ok', false, 'status', 'slot_taken');
        end if;
    else
        -- Sin profesional explícito: primer elegible libre (orden por email).
        with eligible as (
            select lower(trim(t.data->>'email')) as email,
                   min(coalesce(nullif(trim(t.data->>'name'), ''), trim(t.data->>'email'))) as dentist_name
              from public.team t
             where t.admin_email = v_admin
               and t.deleted_at is null
               and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
               and nullif(trim(coalesce(t.data->>'email', '')), '') is not null
             group by 1
        ),
        free as (
            select e.email, e.dentist_name
              from eligible e
             where not exists (
                 select 1
                   from public.find_appointment_conflicts(
                            v_admin, v_date_txt, v_time_clean, v_duration,
                            null::text, true, null::text
                        ) f
                  where f.appt_dentist_email = ''
                     or lower(f.appt_dentist_email) = e.email
             )
        )
        select email, dentist_name
          into v_target_email, v_target_name
          from free
         order by email
         limit 1;

        if not found then
            if exists (
                select 1
                  from public.team t
                 where t.admin_email = v_admin
                   and t.deleted_at is null
                   and lower(coalesce(t.data->>'role', '')) in ('admin', 'dentist')
                   and nullif(trim(coalesce(t.data->>'email', '')), '') is not null
            ) then
                return jsonb_build_object('ok', false, 'status', 'slot_taken');
            end if;
            return jsonb_build_object('ok', false, 'status', 'dentist_required');
        end if;
    end if;

    -- --- INSERT atómico (mismo formato que create-booking) -------------------
    v_appt_id := 'appt_' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
                 || '_' || substr(md5(random()::text || clock_timestamp()::text), 1, 8);

    begin
        insert into public.appointments (id, admin_email, data)
        values (
            v_appt_id,
            v_admin,
            jsonb_build_object(
                'id', v_appt_id,
                'patient_id', v_patient,
                'name', v_pat.name,
                'phone', v_pat.phone,
                'email', v_pat.email,
                'treatment', v_reason,
                'date', v_date_txt,
                'time', v_time_clean,
                'duration', v_duration,
                'status', 'agendado',
                'dentist_email', v_target_email,
                'dentist_name', v_target_name,
                'created_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'updated_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'source', v_source,
                'created_by', v_source
            )
        );
    exception when unique_violation then
        -- Backstop del índice uq_appointments_slot_activo: otro flujo ganó el
        -- mismo inicio/profesional entre la verificación y el INSERT.
        return jsonb_build_object('ok', false, 'status', 'slot_taken');
    end;

    v_result := jsonb_build_object(
        'ok', true,
        'status', 'booked',
        'appointment_id', v_appt_id,
        'date', v_date_txt,
        'time', v_time_clean,
        'duration', v_duration,
        'dentist_email', v_target_email,
        'dentist_name', v_target_name
    );

    insert into public.bot_action_idempotency
        (admin_email, idempotency_key, action, request_hash, appointment_id, result)
    values
        (v_admin, v_key, 'book', v_hash, v_appt_id, v_result);

    return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. cancel_appointment_from_bot
-- ---------------------------------------------------------------------
-- Cancela (soft) una cita del tenant. No borra filas; libera el slot porque
-- uq_appointments_slot_activo excluye status 'cancelado'.
-- Firma: (p_admin_email, p_idempotency_key, p_appointment_id,
--         p_source default 'whatsapp_bot', p_now default now())
-- Retorno: { ok, status, appointment_id?, date?, time?, duration?,
--            dentist_email?, dentist_name? }
-- status ok=true:  cancelled | already_cancelled
-- status ok=false: appointment_not_found | not_cancellable |
--                  idempotency_conflict | invalid_input
--
-- Política conservadora vigente (lead, 20-dic-2026):
--   * ÚNICO estado cancelable: 'agendado' -> status 'cancelado' (soft).
--   * Alias legados de cita ya cancelada: 'cancelado' | 'cancelled' | 'cancelada'
--     => ok=true, status 'already_cancelled' (no se reescribe la fila).
--   * Todo lo demás (pending_payment, confirmado, atendiendo, atendida,
--     no_asistio, espera, rechazado y terminales) => not_cancellable.
-- Si el dueño define permitir 'confirmado' o 'pending_payment', debe hacerse
-- con un flag explícito y documentado, no ampliando el allowlist por defecto.
-- ---------------------------------------------------------------------
create or replace function public.cancel_appointment_from_bot(
    p_admin_email text,
    p_idempotency_key text,
    p_appointment_id text,
    p_source text default 'whatsapp_bot',
    p_now timestamptz default now()
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin text := nullif(trim(coalesce(p_admin_email, '')), '');
    v_key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
    v_appt_id text := nullif(trim(coalesce(p_appointment_id, '')), '');
    v_now timestamptz := coalesce(p_now, now());
    v_source text;
    v_hash text;
    v_prev record;
    v_appt record;
    v_status text;
    v_result jsonb;
    v_duration integer;
begin
    if v_admin is null or v_key is null or v_appt_id is null then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;
    if char_length(v_admin) > 320 or char_length(v_key) > 200 or char_length(v_appt_id) > 100 then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;

    v_source := lower(trim(coalesce(p_source, 'whatsapp_bot')));
    if v_source !~ '^[a-z0-9_:-]{1,40}$' then
        return jsonb_build_object('ok', false, 'status', 'invalid_input');
    end if;

    v_hash := encode(sha256(convert_to(concat_ws('|',
        'cancel', v_admin, v_appt_id, v_source
    ), 'UTF8')), 'hex');

    perform pg_advisory_xact_lock(hashtextextended('bot_idem:' || v_admin || ':' || v_key, 0));

    select *
      into v_prev
      from public.bot_action_idempotency
     where admin_email = v_admin
       and idempotency_key = v_key;

    if found then
        if v_prev.action = 'cancel' and v_prev.request_hash = v_hash then
            return coalesce(v_prev.result, '{}'::jsonb) || jsonb_build_object('ok', true, 'status', 'already_cancelled');
        end if;
        return jsonb_build_object('ok', false, 'status', 'idempotency_conflict');
    end if;

    select a.id, a.data
      into v_appt
      from public.appointments a
     where a.admin_email = v_admin
       and a.id = v_appt_id
       and a.deleted_at is null
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'status', 'appointment_not_found');
    end if;

    v_status := coalesce(v_appt.data->>'status', 'agendado');
    v_duration := case when (v_appt.data->>'duration') ~ '^[0-9]+$'
                       then (v_appt.data->>'duration')::int else null end;

    -- Alias legados de cancelación (la app usa isCancelledAppointment con
    -- 'cancelled'/'cancelada'); no se reescribe la fila, solo se responde.
    if v_status in ('cancelado', 'cancelled', 'cancelada') then
        v_result := jsonb_build_object(
            'ok', true, 'status', 'already_cancelled', 'appointment_id', v_appt_id,
            'date', v_appt.data->>'date', 'time', v_appt.data->>'time', 'duration', v_duration,
            'dentist_email', v_appt.data->>'dentist_email', 'dentist_name', v_appt.data->>'dentist_name'
        );
        insert into public.bot_action_idempotency
            (admin_email, idempotency_key, action, request_hash, appointment_id, result)
        values
            (v_admin, v_key, 'cancel', v_hash, v_appt_id, v_result);
        return v_result;
    end if;

    if v_status <> 'agendado' then
        return jsonb_build_object('ok', false, 'status', 'not_cancellable');
    end if;

    update public.appointments a
       set data = coalesce(a.data, '{}'::jsonb) || jsonb_build_object(
               'status', 'cancelado',
               'cancelled_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
               'cancelled_by', v_source,
               'cancelled_source', v_source,
               'updated_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
           ),
           updated_at = v_now
     where a.admin_email = v_admin
       and a.id = v_appt_id;

    v_result := jsonb_build_object(
        'ok', true, 'status', 'cancelled', 'appointment_id', v_appt_id,
        'date', v_appt.data->>'date', 'time', v_appt.data->>'time', 'duration', v_duration,
        'dentist_email', v_appt.data->>'dentist_email', 'dentist_name', v_appt.data->>'dentist_name'
    );

    insert into public.bot_action_idempotency
        (admin_email, idempotency_key, action, request_hash, appointment_id, result)
    values
        (v_admin, v_key, 'cancel', v_hash, v_appt_id, v_result);

    return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Permisos: solo service_role (nunca public/anon/authenticated)
-- ---------------------------------------------------------------------
revoke all on function public.get_bot_availability(text, date, integer, integer, text, timestamptz, integer) from public;
revoke all on function public.get_bot_availability(text, date, integer, integer, text, timestamptz, integer) from anon, authenticated;
grant execute on function public.get_bot_availability(text, date, integer, integer, text, timestamptz, integer) to service_role;

revoke all on function public.book_appointment_from_bot(text, text, text, text, text, integer, text, text, text, timestamptz, integer) from public;
revoke all on function public.book_appointment_from_bot(text, text, text, text, text, integer, text, text, text, timestamptz, integer) from anon, authenticated;
grant execute on function public.book_appointment_from_bot(text, text, text, text, text, integer, text, text, text, timestamptz, integer) to service_role;

revoke all on function public.cancel_appointment_from_bot(text, text, text, text, timestamptz) from public;
revoke all on function public.cancel_appointment_from_bot(text, text, text, text, timestamptz) from anon, authenticated;
grant execute on function public.cancel_appointment_from_bot(text, text, text, text, timestamptz) to service_role;

comment on function public.get_bot_availability(text, date, integer, integer, text, timestamptz, integer) is
'Disponibilidad real para el bot: schedule de settings.data, profesionales team admin|dentist, citas activas vía find_appointment_conflicts, lead time y ventana de días en America/Santiago. Sin horario estructurado => ok=false reason=schedule_not_configured (no inventa). Solo service_role.';

comment on function public.book_appointment_from_bot(text, text, text, text, text, integer, text, text, text, timestamptz, integer) is
'Reserva atómica e idempotente de una cita para un paciente existente del tenant. Valida schedule, lead time, profesional elegible, conflictos (find_appointment_conflicts) y deriva nombre/teléfono/email desde patients. No crea pacientes. Solo service_role.';

comment on function public.cancel_appointment_from_bot(text, text, text, text, timestamptz) is
'Cancelación soft e idempotente de una cita del tenant (status=cancelado; conserva la fila). Cancelable SOLO en estado agendado; alias legados cancelado/cancelled/cancelada => already_cancelled; cualquier otro estado => not_cancellable. Solo service_role.';

-- =====================================================================
-- Fin migración 20261220230000_bot_availability_booking.sql
-- =====================================================================
