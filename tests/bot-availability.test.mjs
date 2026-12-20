import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const MIGRATION = 'supabase/migrations/20261220230000_bot_availability_booking.sql';

const mig = read(MIGRATION);
// Suite SQL real embebida (misma versión que analysis/bot-availability-live-test.sql).
const LIVE_SQL_EMBEDDED = String.raw`
-- =====================================================================
-- Pruebas SQL REALES de la migración 20261220230000_bot_availability_booking.sql
-- =====================================================================
-- Se ejecutan contra la base real dentro de UNA transacción que termina en
-- ROLLBACK: no persiste la migración, ni fixtures, ni cambios de settings.
-- NO aplicar este archivo sin el bloque BEGIN/ROLLBACK completo.
--
-- Uso (con token de Management API en analysis/.supabase-session-token.tmp):
--   node analysis/supabase-sql.mjs <workspace> analysis/bot-availability-live-test.sql
-- o vía 'BOT_LIVE_SQL=1 SUPABASE_ACCESS_TOKEN=... node --test tests/bot-availability.test.mjs'.
--
-- Evidencia esperada: una fila 'result' con total/passed/tests; cualquier
-- assert fallido lanza excepción y aborta la transacción (sin cambios).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Infra de pruebas (temporales, desaparecen con rollback)
-- ---------------------------------------------------------------------
create temp table _bot_res (
    id serial primary key,
    name text not null,
    detail jsonb not null default '{}'::jsonb
) on commit drop;

create temp table _bot_sched (schedule jsonb not null) on commit drop;

create function pg_temp._check(p_name text, p_ok boolean, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
as $$
begin
    insert into pg_temp._bot_res (name, detail)
    values (p_name, coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('ok', coalesce(p_ok, false)));
    if not coalesce(p_ok, false) then
        raise exception 'CHECK FAILED [%]: %', p_name, coalesce(p_detail, '{}'::jsonb)::text;
    end if;
end;
$$;

create function pg_temp._times(p_res jsonb, p_dentist text default null)
returns text[]
language sql
as $$
    select coalesce(array_agg(s->>'time' order by (s->>'time')), '{}'::text[])
      from jsonb_array_elements(coalesce(p_res->'days'->0->'slots', '[]'::jsonb)) s
     where p_dentist is null or s->>'dentist_email' = p_dentist;
$$;

create function pg_temp._count_time(p_res jsonb, p_time text, p_dentist text default null)
returns integer
language sql
as $$
    select count(*)::int
      from jsonb_array_elements(coalesce(p_res->'days'->0->'slots', '[]'::jsonb)) s
     where s->>'time' = p_time
       and (p_dentist is null or s->>'dentist_email' = p_dentist);
$$;

-- ---------------------------------------------------------------------
-- 1. Fixtures sintéticos (tenant aislado dentro de la transacción)
-- ---------------------------------------------------------------------
-- La tabla settings tiene PK id y hoy existe una sola fila 'general'.
-- Dentro de esta transacción la re-apuntamos a un tenant sintético para no
-- mezclar datos reales. El ROLLBACK restaura admin_email y data originales.
insert into public.settings (id, admin_email, data)
select 'general', 'bot-test-tenant@example.invalid',
       jsonb_build_object('schedule', '{}'::jsonb)
 where not exists (select 1 from public.settings where id = 'general');

update public.settings
   set admin_email = 'bot-test-tenant@example.invalid',
       data = coalesce(data, '{}'::jsonb) || jsonb_build_object('schedule', '{
         "Lunes":     {"active": true,  "start1": "09:00", "end1": "13:00", "start2": "15:00", "end2": "19:00"},
         "Martes":    {"active": true,  "start1": "09:00", "end1": "13:00", "start2": "15:00", "end2": "19:00"},
         "Miércoles": {"active": true,  "start1": "09:00", "end1": "13:00", "start2": "15:00", "end2": "19:00"},
         "Jueves":    {"active": true,  "start1": "09:00", "end1": "13:00", "start2": "15:00", "end2": "19:00"},
         "Viernes":   {"active": true,  "start1": "09:00", "end1": "13:00", "start2": "15:00", "end2": "19:00"},
         "Sábado":    {"active": false, "start1": "09:00", "end1": "13:00", "start2": "", "end2": ""},
         "Domingo":   {"active": false, "start1": "", "end1": "", "start2": "", "end2": ""}
       }'::jsonb)
 where id = 'general';

truncate table _bot_sched;
insert into _bot_sched (schedule)
select data->'schedule' from public.settings where id = 'general';

insert into public.team (id, admin_email, data) values
('bot-t-dent-a',     'bot-test-tenant@example.invalid', '{"id":"bot-t-dent-a","name":"Dra. Bot A","email":"bot_dent_a@example.invalid","role":"dentist","commission":0,"color":"#46523C"}'::jsonb),
('bot-t-dent-b',     'bot-test-tenant@example.invalid', '{"id":"bot-t-dent-b","name":"Dr. Bot B","email":"bot_dent_b@example.invalid","role":"dentist","commission":0,"color":"#8A7F74"}'::jsonb),
('bot-t-admin',      'bot-test-tenant@example.invalid', '{"id":"bot-t-admin","name":"Admin Bot","email":"bot_zadmin@example.invalid","role":"admin","commission":0,"color":"#D3A9A0"}'::jsonb),
('bot-t-assist',     'bot-test-tenant@example.invalid', '{"id":"bot-t-assist","name":"Asistente Bot","email":"bot_assist@example.invalid","role":"assistant","commission":0,"color":"#D9A86C"}'::jsonb),
('bot-t-lab',        'bot-test-tenant@example.invalid', '{"id":"bot-t-lab","name":"Lab Bot","email":"bot_lab@example.invalid","role":"lab","commission":0,"color":"#B89B85"}'::jsonb),
('bot-t-deleted',    'bot-test-tenant@example.invalid', '{"id":"bot-t-deleted","name":"Dentista Borrado","email":"bot_dent_deleted@example.invalid","role":"dentist","commission":0,"color":"#9B7E7A"}'::jsonb),
('bot-t-other-dent', 'bot-other-tenant@example.invalid', '{"id":"bot-t-other-dent","name":"Dr. Otra Clínica","email":"bot_other_dent@example.invalid","role":"dentist","commission":0,"color":"#6B7B6E"}'::jsonb);

update public.team set deleted_at = now() where id = 'bot-t-deleted';

insert into public.patients (id, admin_email, data) values
('bot-t-pac-1', 'bot-test-tenant@example.invalid', '{"id":"bot-t-pac-1","personal":{"legalName":"Paciente Prueba Bot","phone":"+56900000001","email":"bot-paciente@example.invalid"}}'::jsonb),
('bot-t-pac-2', 'bot-test-tenant@example.invalid', '{"id":"bot-t-pac-2","personal":{"legalName":"Paciente Prueba Bot 2","phone":"+56900000002","email":"bot-paciente2@example.invalid"}}'::jsonb),
('bot-t-pac-other', 'bot-other-tenant@example.invalid', '{"id":"bot-t-pac-other","personal":{"legalName":"Paciente Otra Clínica","phone":"+56900000003","email":"bot-otro@example.invalid"}}'::jsonb);

-- Citas fixture (Lunes 2030-01-07; América/Santiago UTC-3 en enero).
insert into public.appointments (id, admin_email, data) values
-- A ocupada 10:00-10:30 (bloquea candidatos 09:30 y 10:00 con duración 45)
('bot-avail-a-1000', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-a-1000","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-07","time":"10:00","duration":30,"status":"agendado","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
-- Cita SIN profesional 15:00-15:45: bloquea a todos (incluye a A y B)
('bot-avail-unassigned-1500', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-unassigned-1500","patient_id":"bot-t-pac-2","name":"Paciente Prueba Bot 2","date":"2030-01-07","time":"15:00","duration":45,"status":"agendado","treatment":"Control"}'::jsonb),
-- B ocupado 11:00-11:30 (bloquea a B en 10:30 y 11:00; no a A)
('bot-avail-b-1100', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-b-1100","patient_id":"bot-t-pac-2","name":"Paciente Prueba Bot 2","date":"2030-01-07","time":"11:00","duration":30,"status":"agendado","dentist_email":"bot_dent_b@example.invalid","dentist_name":"Dr. Bot B","treatment":"Control"}'::jsonb),
-- Cancelada y rechazada: NO bloquean (12:00 sigue libre para A)
('bot-avail-a-cancelled-1200', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-a-cancelled-1200","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-07","time":"12:00","duration":60,"status":"cancelado","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
('bot-avail-a-rejected-1230', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-a-rejected-1230","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-07","time":"12:30","duration":30,"status":"rechazado","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
-- Cita atendida el martes 09:00 (para cancel => not_cancellable)
('bot-avail-atendida-tue', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-atendida-tue","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-08","time":"09:00","duration":30,"status":"atendida","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
-- Citas confirmada y pending_payment el martes: política conservadora => NO cancelables
('bot-avail-confirmado-tue', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-confirmado-tue","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-08","time":"10:00","duration":30,"status":"confirmado","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
('bot-avail-pending-tue', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-pending-tue","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-08","time":"10:30","duration":30,"status":"pending_payment","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
-- Alias legados de cancelación el martes: cancel => already_cancelled (sin reescribir)
('bot-avail-alias-cancelled-tue', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-alias-cancelled-tue","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-08","time":"11:00","duration":30,"status":"cancelled","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
('bot-avail-alias-cancelada-tue', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-alias-cancelada-tue","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-08","time":"11:30","duration":30,"status":"cancelada","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb),
-- Cita de otra clínica (para cancel => appointment_not_found)
('bot-avail-other-appt', 'bot-other-tenant@example.invalid',
 '{"id":"bot-avail-other-appt","patient_id":"bot-t-pac-other","name":"Paciente Otra Clínica","date":"2030-01-07","time":"09:00","duration":30,"status":"agendado","dentist_email":"bot_other_dent@example.invalid","dentist_name":"Dr. Otra Clínica","treatment":"Control"}'::jsonb);

-- Cita soft-deleted para A a las 16:30: NO debe bloquear (16:30 sigue libre)
insert into public.appointments (id, admin_email, data, deleted_at) values
('bot-avail-a-deleted-1630', 'bot-test-tenant@example.invalid',
 '{"id":"bot-avail-a-deleted-1630","patient_id":"bot-t-pac-1","name":"Paciente Prueba Bot","date":"2030-01-07","time":"16:30","duration":60,"status":"agendado","dentist_email":"bot_dent_a@example.invalid","dentist_name":"Dra. Bot A","treatment":"Control"}'::jsonb,
 now() - interval '1 hour');

-- ---------------------------------------------------------------------
-- 2. Disponibilidad
-- ---------------------------------------------------------------------
do $$
declare
    v_tenant constant text := 'bot-test-tenant@example.invalid';
    v_now constant timestamptz := '2030-01-07 08:00:00-03'::timestamptz;
    v_res jsonb;
    v_times text[];
    v_dates text[];
    v_cnt integer;
begin
    -- 2.1 A: 10 slots exactos con duración 45; respeta citas propias, ajenas,
    -- sin profesional, canceladas/rechazadas y soft-deleted.
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_A_exact_times',
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'reason' is null
        and v_res->>'timezone' = 'America/Santiago'
        and v_res->>'duration_minutes' = '45'
        and jsonb_array_length(v_res->'days') = 1
        and v_res->'days'->0->>'date' = '2030-01-07'
        and v_res->'days'->0->>'weekday' = 'Lunes'
        and v_times = array['09:00','10:30','11:00','11:30','12:00','16:00','16:30','17:00','17:30','18:00'],
        jsonb_build_object('times', to_jsonb(v_times), 'res_ok', v_res->>'ok', 'reason', v_res->>'reason'));

    -- 2.2 B: sus propias citas (11:00) y la no asignada (15:00); no le afecta la de A (10:00).
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_b@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_b@example.invalid');
    perform pg_temp._check('availability_B_exact_times',
        coalesce((v_res->>'ok')::boolean, false)
        and v_times = array['09:00','09:30','10:00','11:30','12:00','16:00','16:30','17:00','17:30','18:00'],
        jsonb_build_object('times', to_jsonb(v_times)));

    -- 2.3 Sin dentista explícito: lista de profesionales libres por hora, sin repartir pacientes.
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => null, p_now => v_now, p_lead_minutes => 30);
    -- Elegibles: A, B y el admin (3 profesionales). El admin no tiene citas
    -- propias; solo lo bloquea la cita sin profesional de las 15:00.
    perform pg_temp._check('availability_all_professionals_matrix',
        coalesce((v_res->>'ok')::boolean, false)
        and pg_temp._count_time(v_res, '09:00') = 3
        and pg_temp._count_time(v_res, '09:30', 'bot_dent_b@example.invalid') = 1
        and pg_temp._count_time(v_res, '09:30', 'bot_dent_a@example.invalid') = 0
        and pg_temp._count_time(v_res, '10:00', 'bot_dent_b@example.invalid') = 1
        and pg_temp._count_time(v_res, '10:30', 'bot_dent_a@example.invalid') = 1
        and pg_temp._count_time(v_res, '10:30', 'bot_dent_b@example.invalid') = 0
        and pg_temp._count_time(v_res, '11:00', 'bot_dent_a@example.invalid') = 1
        and pg_temp._count_time(v_res, '11:00', 'bot_dent_b@example.invalid') = 0
        and pg_temp._count_time(v_res, '11:30') = 3
        and pg_temp._count_time(v_res, '12:00') = 3
        and pg_temp._count_time(v_res, '15:00') = 0
        and pg_temp._count_time(v_res, '15:30') = 0
        and pg_temp._count_time(v_res, '16:00') = 3
        and pg_temp._count_time(v_res, '16:30') = 3
        and pg_temp._count_time(v_res, '18:00') = 3,
        jsonb_build_object(
            '09:00', pg_temp._count_time(v_res, '09:00'),
            '09:30_B', pg_temp._count_time(v_res, '09:30', 'bot_dent_b@example.invalid'),
            '10:30_A', pg_temp._count_time(v_res, '10:30', 'bot_dent_a@example.invalid'),
            '15:00', pg_temp._count_time(v_res, '15:00'),
            '16:30', pg_temp._count_time(v_res, '16:30')));

    -- 2.4 Lead time: a las 09:10 con 30 min => primer candidato 09:40 (A: 10:30).
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => '2030-01-07 09:10:00-03'::timestamptz, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_lead_time',
        coalesce((v_res->>'ok')::boolean, false)
        and v_times = array['10:30','11:00','11:30','12:00','16:00','16:30','17:00','17:30','18:00'],
        jsonb_build_object('times', to_jsonb(v_times)));

    -- 2.5 Lead time agresivo: 18:15 + 30 min => sin cupos (ok=true, slots vacíos).
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => '2030-01-07 18:15:00-03'::timestamptz, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_lead_time_late_empty',
        coalesce((v_res->>'ok')::boolean, false) and coalesce(array_length(v_times, 1), 0) = 0,
        jsonb_build_object('times', to_jsonb(v_times)));

    -- 2.6 Ventana: 2 días; tope 7; p_days<=0 => 1; fecha pasada se acota a hoy.
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 2,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    select coalesce(array_agg(d->>'date' order by d->>'date'), '{}') into v_dates
      from jsonb_array_elements(v_res->'days') d;
    perform pg_temp._check('availability_window_2_days',
        coalesce((v_res->>'ok')::boolean, false)
        and jsonb_array_length(v_res->'days') = 2
        and v_dates = array['2030-01-07','2030-01-08']
        and v_res->>'from_date' = '2030-01-07' and v_res->>'to_date' = '2030-01-08',
        jsonb_build_object('dates', to_jsonb(v_dates)));

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 99,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('availability_window_clamped_7',
        coalesce((v_res->>'ok')::boolean, false)
        and jsonb_array_length(v_res->'days') = 7
        and v_res->>'to_date' = '2030-01-13',
        jsonb_build_object('days', jsonb_array_length(v_res->'days'), 'to_date', v_res->>'to_date'));

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 0,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('availability_window_clamped_1',
        jsonb_array_length(v_res->'days') = 1 and v_res->>'to_date' = '2030-01-07',
        jsonb_build_object('days', jsonb_array_length(v_res->'days')));

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-06', p_days => 1,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('availability_past_from_date_clamped_to_today',
        v_res->'days'->0->>'date' = '2030-01-07',
        jsonb_build_object('first_date', v_res->'days'->0->>'date'));

    -- 2.7 Domingo (inactivo): ok=true, día incluido con slots vacíos.
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-06', p_days => 1,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => '2030-01-06 08:00:00-03'::timestamptz, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_sunday_closed',
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->'days'->0->>'weekday' = 'Domingo'
        and coalesce(array_length(v_times, 1), 0) = 0,
        jsonb_build_object('weekday', v_res->'days'->0->>'weekday', 'times', to_jsonb(v_times)));

    -- 2.8 Errores de configuración/entrada.
    perform pg_temp._check('availability_invalid_tenant',
        public.get_bot_availability(p_admin_email => '  ', p_now => v_now)->>'reason' = 'invalid_tenant');
    perform pg_temp._check('availability_invalid_duration',
        public.get_bot_availability(p_admin_email => v_tenant, p_duration => 5, p_now => v_now)->>'reason' = 'invalid_duration');
    perform pg_temp._check('availability_assistant_not_eligible',
        public.get_bot_availability(p_admin_email => v_tenant, p_dentist_email => 'bot_assist@example.invalid', p_now => v_now)->>'reason' = 'dentist_not_eligible');
    perform pg_temp._check('availability_other_tenant_dentist_not_eligible',
        public.get_bot_availability(p_admin_email => v_tenant, p_dentist_email => 'bot_other_dent@example.invalid', p_now => v_now)->>'reason' = 'dentist_not_eligible');
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Reserva atómica e idempotente
-- ---------------------------------------------------------------------
do $$
declare
    v_tenant constant text := 'bot-test-tenant@example.invalid';
    v_now constant timestamptz := '2030-01-07 08:00:00-03'::timestamptz;
    v_res jsonb;
    v_replay jsonb;
    v_id text;
    v_id2 text;
    v_row record;
    v_cnt integer;
    v_times text[];
begin
    -- 3.1 Reserva exitosa de paciente REGISTRADO (A, 09:00, 45 min).
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-1',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Limpieza dental', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    v_id := v_res->>'appointment_id';
    perform pg_temp._check('book_ok',
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'status' = 'booked'
        and v_id like 'appt_%'
        and v_res->>'date' = '2030-01-07' and v_res->>'time' = '09:00'
        and v_res->>'duration' = '45'
        and v_res->>'dentist_email' = 'bot_dent_a@example.invalid'
        and v_res->>'dentist_name' = 'Dra. Bot A'
        and not (v_res ? 'name') and not (v_res ? 'phone') and not (v_res ? 'email'),
        v_res);

    select count(*)::int,
           max(data->>'patient_id') as patient_id,
           max(data->>'name') as name,
           max(data->>'phone') as phone,
           max(data->>'email') as email,
           max(data->>'treatment') as treatment,
           max(data->>'status') as status,
           max(data->>'dentist_email') as dentist_email,
           max(data->>'dentist_name') as dentist_name,
           max(data->>'created_at') as created_at,
           max(data->>'updated_at') as updated_at,
           max(data->>'source') as source,
           max(data->>'created_by') as created_by
      into v_row
      from public.appointments
     where admin_email = v_tenant and id = v_id;

    perform pg_temp._check('book_row_shape_from_patient_db',
        v_row.count = 1
        and v_row.patient_id = 'bot-t-pac-1'
        and v_row.name = 'Paciente Prueba Bot'        -- derivado de patients, no del caller
        and v_row.phone = '+56900000001'
        and v_row.email = 'bot-paciente@example.invalid'
        and v_row.treatment = 'Limpieza dental'
        and v_row.status = 'agendado'
        and v_row.dentist_email = 'bot_dent_a@example.invalid'
        and v_row.dentist_name = 'Dra. Bot A'
        and v_row.created_at is not null and v_row.updated_at is not null
        and v_row.source = 'whatsapp_bot' and v_row.created_by = 'whatsapp_bot',
        to_jsonb(v_row));

    select count(*)::int into v_cnt from public.appointments
     where admin_email = v_tenant and data->>'date' = '2030-01-07'
       and data->>'time' = '09:00' and data->>'dentist_email' = 'bot_dent_a@example.invalid'
       and deleted_at is null and coalesce(data->>'status','agendado') not in ('cancelado','rechazado');
    perform pg_temp._check('book_single_row', v_cnt = 1, jsonb_build_object('count', v_cnt));

    -- 3.2 Reintento idempotente: misma key + mismo payload => already_booked, misma cita.
    v_replay := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-1',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Limpieza dental', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_idempotent_replay',
        coalesce((v_replay->>'ok')::boolean, false)
        and v_replay->>'status' = 'already_booked'
        and v_replay->>'appointment_id' = v_id,
        v_replay);

    select count(*)::int into v_cnt from public.appointments where admin_email = v_tenant and id = v_id;
    perform pg_temp._check('book_replay_no_duplicate', v_cnt = 1, jsonb_build_object('count', v_cnt));

    -- 3.3 Misma key + payload distinto => idempotency_conflict, sin escribir.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-1',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Limpieza dental', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_idempotency_conflict',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'idempotency_conflict',
        v_res);

    -- A esta altura: 6 fixtures del lunes (incluye cancelada/rechazada/soft-deleted) + 1 reserva exitosa (key-1) = 7 filas.
    select count(*)::int into v_cnt from public.appointments where admin_email = v_tenant and data->>'date' = '2030-01-07';
    perform pg_temp._check('book_idempotency_conflict_no_extra_row', v_cnt = 7, jsonb_build_object('total_monday', v_cnt));

    -- 3.4 Nueva key, mismo slot/profesional => slot_taken.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-2',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Limpieza dental', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_slot_taken_exact',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'slot_taken', v_res);

    -- 3.5 Solapamiento parcial (09:30-10:15 vs 09:00-09:45): slot_taken por RPC de conflictos.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-3',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:30',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Limpieza dental', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_slot_taken_overlap',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'slot_taken', v_res);

    -- 3.6 Otro profesional a la misma hora: permitido (índice por profesional).
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-4',
        p_patient_id => 'bot-t-pac-2', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_b@example.invalid',
        p_reason => 'Control', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    v_id2 := v_res->>'appointment_id';
    perform pg_temp._check('book_other_dentist_same_time_allowed',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'booked'
        and v_res->>'dentist_email' = 'bot_dent_b@example.invalid' and v_id2 like 'appt_%',
        v_res);

    -- 3.7 Sin dentista explícito: elige determinísticamente a B (A está ocupada a las 10:00).
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-5',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:00',
        p_duration => 45, p_dentist_email => null,
        p_reason => 'Control', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_auto_pick_free_dentist',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'booked'
        and v_res->>'dentist_email' = 'bot_dent_b@example.invalid',
        jsonb_build_object('status', v_res->>'status', 'dentist_email', v_res->>'dentist_email'));

    -- 3.8 Sin dentista explícito y todos ocupados => slot_taken (no inventa dentista).
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-6',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '15:00',
        p_duration => 45, p_dentist_email => null,
        p_reason => 'Control', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_auto_all_busy_slot_taken',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'slot_taken', v_res);

    -- 3.9 Paciente de otra clínica o inexistente => patient_not_found (no filtra existencia).
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-7',
        p_patient_id => 'bot-t-pac-other', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_patient_other_tenant_not_found',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'patient_not_found', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-8',
        p_patient_id => 'no-existe-paciente', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_patient_missing_not_found',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'patient_not_found', v_res);

    -- 3.10 Profesional no elegible (asistente / otra clínica) => dentist_not_eligible.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-9',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_assist@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_assistant_not_eligible',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'dentist_not_eligible', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-10',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_other_dent@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_other_tenant_dentist_not_eligible',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'dentist_not_eligible', v_res);

    -- 3.11 Horario: domingo, fuera de bloque, duración que no cabe.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-11',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-06', p_time => '09:00',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => '2030-01-06 08:00:00-03'::timestamptz, p_lead_minutes => 30);
    perform pg_temp._check('book_sunday_invalid_schedule',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_schedule', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-12',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '13:30',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_outside_block_invalid_schedule',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_schedule', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-13',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '12:00',
        p_duration => 90, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_duration_overflows_block_invalid_schedule',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_schedule', v_res);

    -- 3.12 Validaciones de entrada y lead time.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-14',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 5, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_duration_invalid_input',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_input', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-15',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-1-7', p_time => '09:00',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now);
    perform pg_temp._check('book_bad_date_invalid_input',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_input', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-16',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '9:7',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now);
    perform pg_temp._check('book_bad_time_invalid_input',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_input', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => '', p_idempotency_key => 'bot-book-key-17',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now);
    perform pg_temp._check('book_empty_tenant_invalid_input',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_input', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-18',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_source => 'fuente inválida!', p_now => v_now);
    perform pg_temp._check('book_bad_source_invalid_input',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_input', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-19',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => '2030-01-07 08:45:00-03'::timestamptz, p_lead_minutes => 30);
    perform pg_temp._check('book_too_soon',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'too_soon', v_res);

    -- 3.13 ¿Reserva una cita con datos inventados del paciente? No: el paciente se deriva de la BD.
    select count(*)::int into v_cnt from public.patients where admin_email = v_tenant;
    perform pg_temp._check('book_does_not_create_patients', v_cnt = 2, jsonb_build_object('patients', v_cnt));

    -- 3.14 La cita de B a las 09:00 quedó registrada con sus propios datos y no pisó la de A.
    select count(*)::int into v_cnt from public.appointments
     where admin_email = v_tenant and data->>'date' = '2030-01-07'
       and data->>'time' = '09:00' and deleted_at is null
       and coalesce(data->>'status','agendado') not in ('cancelado','rechazado');
    perform pg_temp._check('book_two_dentists_same_slot', v_cnt = 2, jsonb_build_object('active_09_00', v_cnt));

    -- 3.15 Disponibilidad refleja las reservas (A 09:00 ya no libre; B 09:00 tampoco).
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_after_booking_A',
        not ('09:00' = any(v_times)) and '10:30' = any(v_times),
        jsonb_build_object('times', to_jsonb(v_times)));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Cancelación soft e idempotente
-- ---------------------------------------------------------------------
do $$
declare
    v_tenant constant text := 'bot-test-tenant@example.invalid';
    v_now constant timestamptz := '2030-01-07 08:00:00-03'::timestamptz;
    v_appt text;
    v_res jsonb;
    v_cnt integer;
    v_status text;
    v_cancelled_at text;
    v_cancelled_by text;
    v_cancelled_source text;
    v_updated text;
    v_times text[];
begin
    select id into v_appt from public.appointments
     where admin_email = v_tenant and data->>'date' = '2030-01-07'
       and data->>'time' = '09:00' and data->>'dentist_email' = 'bot_dent_a@example.invalid'
       and coalesce(data->>'status','agendado') not in ('cancelado','rechazado')
     limit 1;
    perform pg_temp._check('cancel_fixture_booking_exists', v_appt is not null);

    -- 4.1 Cancelar cita agendada (soft: conserva la fila).
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-1',
        p_appointment_id => v_appt, p_source => 'whatsapp_bot',
        p_now => '2030-01-07 09:05:00-03'::timestamptz);
    perform pg_temp._check('cancel_ok',
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'status' = 'cancelled'
        and v_res->>'appointment_id' = v_appt
        and v_res->>'date' = '2030-01-07' and v_res->>'time' = '09:00'
        and v_res->>'dentist_email' = 'bot_dent_a@example.invalid'
        and not (v_res ? 'name') and not (v_res ? 'phone'),
        v_res);

    select count(*)::int,
           max(data->>'status') as status,
           max(data->>'cancelled_at') as cancelled_at,
           max(data->>'cancelled_by') as cancelled_by,
           max(data->>'cancelled_source') as cancelled_source,
           max(data->>'updated_at') as updated_at
      into v_cnt, v_status, v_cancelled_at, v_cancelled_by, v_cancelled_source, v_updated
      from public.appointments
     where admin_email = v_tenant and id = v_appt;

    perform pg_temp._check('cancel_row_soft_and_metadata',
        v_cnt = 1 and v_status = 'cancelado'
        and v_cancelled_at is not null and v_cancelled_by = 'whatsapp_bot'
        and v_cancelled_source = 'whatsapp_bot'
        and v_updated = '2030-01-07T12:05:00.000Z',
        jsonb_build_object('count', v_cnt, 'status', v_status, 'cancelled_at', v_cancelled_at,
                           'cancelled_by', v_cancelled_by, 'cancelled_source', v_cancelled_source,
                           'updated_at', v_updated));

    -- 4.2 Replay misma key => already_cancelled; no cambia nada.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-1',
        p_appointment_id => v_appt, p_source => 'whatsapp_bot',
        p_now => '2030-01-07 09:10:00-03'::timestamptz);
    perform pg_temp._check('cancel_idempotent_replay',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'already_cancelled'
        and v_res->>'appointment_id' = v_appt,
        v_res);

    -- 4.3 Nueva key sobre cita ya cancelada => already_cancelled (idempotente).
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-2',
        p_appointment_id => v_appt, p_source => 'whatsapp_bot',
        p_now => '2030-01-07 09:15:00-03'::timestamptz);
    perform pg_temp._check('cancel_already_cancelled',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'already_cancelled', v_res);

    -- 4.4 Cita atendida => not_cancellable (no toca la fila).
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-3',
        p_appointment_id => 'bot-avail-atendida-tue', p_source => 'whatsapp_bot',
        p_now => '2030-01-08 10:00:00-03'::timestamptz);
    perform pg_temp._check('cancel_attended_not_cancellable',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'not_cancellable', v_res);
    select data->>'status' into v_status from public.appointments where admin_email = v_tenant and id = 'bot-avail-atendida-tue';
    perform pg_temp._check('cancel_attended_unchanged', v_status = 'atendida', jsonb_build_object('status', v_status));

    -- 4.4b Política conservadora del lead: 'confirmado' y 'pending_payment' NO se cancelan.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-7',
        p_appointment_id => 'bot-avail-confirmado-tue', p_source => 'whatsapp_bot',
        p_now => '2030-01-08 09:30:00-03'::timestamptz);
    select data->>'status' into v_status from public.appointments where admin_email = v_tenant and id = 'bot-avail-confirmado-tue';
    perform pg_temp._check('cancel_confirmed_not_cancellable',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'not_cancellable'
        and v_status = 'confirmado',
        jsonb_build_object('response', v_res, 'db_status', v_status));

    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-8',
        p_appointment_id => 'bot-avail-pending-tue', p_source => 'whatsapp_bot',
        p_now => '2030-01-08 09:35:00-03'::timestamptz);
    select data->>'status' into v_status from public.appointments where admin_email = v_tenant and id = 'bot-avail-pending-tue';
    perform pg_temp._check('cancel_pending_payment_not_cancellable',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'not_cancellable'
        and v_status = 'pending_payment',
        jsonb_build_object('response', v_res, 'db_status', v_status));

    -- 4.4c Alias legados de cancelación => already_cancelled; la fila no se reescribe.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-9',
        p_appointment_id => 'bot-avail-alias-cancelled-tue', p_source => 'whatsapp_bot',
        p_now => '2030-01-08 09:40:00-03'::timestamptz);
    select data->>'status' into v_status from public.appointments where admin_email = v_tenant and id = 'bot-avail-alias-cancelled-tue';
    perform pg_temp._check('cancel_legacy_alias_cancelled',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'already_cancelled'
        and v_status = 'cancelled',
        jsonb_build_object('response', v_res, 'db_status', v_status));

    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-10',
        p_appointment_id => 'bot-avail-alias-cancelada-tue', p_source => 'whatsapp_bot',
        p_now => '2030-01-08 09:45:00-03'::timestamptz);
    select data->>'status' into v_status from public.appointments where admin_email = v_tenant and id = 'bot-avail-alias-cancelada-tue';
    perform pg_temp._check('cancel_legacy_alias_cancelada',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'already_cancelled'
        and v_status = 'cancelada',
        jsonb_build_object('response', v_res, 'db_status', v_status));

    -- 4.5 Cita rechazada => not_cancellable.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-4',
        p_appointment_id => 'bot-avail-a-rejected-1230', p_source => 'whatsapp_bot',
        p_now => '2030-01-07 09:20:00-03'::timestamptz);
    perform pg_temp._check('cancel_rejected_not_cancellable',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'not_cancellable', v_res);

    -- 4.6 Cita inexistente o de otra clínica => appointment_not_found.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-5',
        p_appointment_id => 'no-existe', p_now => '2030-01-07 09:20:00-03'::timestamptz);
    perform pg_temp._check('cancel_missing_not_found',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'appointment_not_found', v_res);

    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-cancel-key-6',
        p_appointment_id => 'bot-avail-other-appt', p_now => '2030-01-07 09:20:00-03'::timestamptz);
    perform pg_temp._check('cancel_other_tenant_not_found',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'appointment_not_found', v_res);
    select data->>'status' into v_status from public.appointments where admin_email = 'bot-other-tenant@example.invalid' and id = 'bot-avail-other-appt';
    perform pg_temp._check('cancel_other_tenant_untouched', v_status = 'agendado', jsonb_build_object('status', v_status));

    -- 4.7 Reusar una key de booking para cancel => idempotency_conflict.
    v_res := public.cancel_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-1',
        p_appointment_id => v_appt, p_source => 'whatsapp_bot',
        p_now => '2030-01-07 09:25:00-03'::timestamptz);
    perform pg_temp._check('cancel_reuses_booking_key_conflict',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'idempotency_conflict', v_res);

    -- 4.8 El slot cancelado se libera: A vuelve a tener 09:00 disponible.
    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now, p_lead_minutes => 30);
    v_times := pg_temp._times(v_res, 'bot_dent_a@example.invalid');
    perform pg_temp._check('availability_freed_after_cancel',
        '09:00' = any(v_times) and not ('09:30' = any(v_times)),
        jsonb_build_object('times', to_jsonb(v_times)));

    -- 4.9 El índice único permite reservar de nuevo el mismo slot tras cancelar.
    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-20',
        p_patient_id => 'bot-t-pac-2', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 45, p_dentist_email => 'bot_dent_a@example.invalid',
        p_reason => 'Reagendado', p_source => 'whatsapp_bot',
        p_now => v_now, p_lead_minutes => 30);
    perform pg_temp._check('book_slot_after_cancel_allowed',
        coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'booked'
        and v_res->>'appointment_id' <> v_appt,
        jsonb_build_object('status', v_res->>'status', 'new_id', v_res->>'appointment_id'));
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Errores de configuración: sin schedule / sin profesionales
-- ---------------------------------------------------------------------
do $$
declare
    v_tenant constant text := 'bot-test-tenant@example.invalid';
    v_now constant timestamptz := '2030-01-07 08:00:00-03'::timestamptz;
    v_res jsonb;
begin
    -- 5.1 Sin schedule estructurado: disponibilidad vacía con reason; reserva invalid_schedule.
    update public.settings set data = data - 'schedule' where id = 'general';

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid', p_now => v_now);
    perform pg_temp._check('availability_missing_schedule_no_inventa',
        not coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'reason' = 'schedule_not_configured'
        and jsonb_array_length(v_res->'days') = 0,
        v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-21',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '09:00',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid',
        p_now => v_now);
    perform pg_temp._check('book_missing_schedule_invalid_schedule',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'invalid_schedule', v_res);

    -- Restaurar el schedule de prueba.
    update public.settings
       set data = data || jsonb_build_object('schedule', (select schedule from _bot_sched))
     where id = 'general';

    -- 5.2 Sin profesionales elegibles (todos soft-deleted): availability no_professionals.
    update public.team set deleted_at = now() where admin_email = v_tenant;

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 30, p_dentist_email => null, p_now => v_now);
    perform pg_temp._check('availability_no_professionals',
        not coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'reason' = 'no_professionals'
        and jsonb_array_length(v_res->'days') = 0,
        v_res);

    v_res := public.get_bot_availability(
        p_admin_email => v_tenant, p_from_date => date '2030-01-07', p_days => 1,
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid', p_now => v_now);
    perform pg_temp._check('availability_no_professionals_dentist_not_eligible',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'reason' = 'dentist_not_eligible', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-22',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 30, p_dentist_email => null, p_now => v_now);
    perform pg_temp._check('book_no_professionals_dentist_required',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'dentist_required', v_res);

    v_res := public.book_appointment_from_bot(
        p_admin_email => v_tenant, p_idempotency_key => 'bot-book-key-23',
        p_patient_id => 'bot-t-pac-1', p_date => '2030-01-07', p_time => '10:30',
        p_duration => 30, p_dentist_email => 'bot_dent_a@example.invalid', p_now => v_now);
    perform pg_temp._check('book_no_professionals_explicit_not_eligible',
        not coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'dentist_not_eligible', v_res);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Seguridad: SECURITY DEFINER, search_path, solo service_role, RLS
-- ---------------------------------------------------------------------
do $$
declare
    v_ok boolean;
    v_detail jsonb;
begin
    select bool_and(prosecdef)
      into v_ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('get_bot_availability', 'book_appointment_from_bot', 'cancel_appointment_from_bot');
    perform pg_temp._check('security_all_three_security_definer', coalesce(v_ok, false));

    select bool_and(exists (select 1 from unnest(coalesce(proconfig, '{}'::text[])) c where c like 'search_path=%'))
      into v_ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('get_bot_availability', 'book_appointment_from_bot', 'cancel_appointment_from_bot');
    perform pg_temp._check('security_fixed_search_path', coalesce(v_ok, false));

    -- EXECUTE: anon/authenticated NO; service_role SÍ.
    perform pg_temp._check('security_execute_anon_denied',
        not has_function_privilege('anon', 'public.get_bot_availability(text,date,integer,integer,text,timestamptz,integer)', 'EXECUTE')
        and not has_function_privilege('anon', 'public.book_appointment_from_bot(text,text,text,text,text,integer,text,text,text,timestamptz,integer)', 'EXECUTE')
        and not has_function_privilege('anon', 'public.cancel_appointment_from_bot(text,text,text,text,timestamptz)', 'EXECUTE'));
    perform pg_temp._check('security_execute_authenticated_denied',
        not has_function_privilege('authenticated', 'public.get_bot_availability(text,date,integer,integer,text,timestamptz,integer)', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.book_appointment_from_bot(text,text,text,text,text,integer,text,text,text,timestamptz,integer)', 'EXECUTE')
        and not has_function_privilege('authenticated', 'public.cancel_appointment_from_bot(text,text,text,text,timestamptz)', 'EXECUTE'));
    perform pg_temp._check('security_execute_service_role_allowed',
        has_function_privilege('service_role', 'public.get_bot_availability(text,date,integer,integer,text,timestamptz,integer)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.book_appointment_from_bot(text,text,text,text,text,integer,text,text,text,timestamptz,integer)', 'EXECUTE')
        and has_function_privilege('service_role', 'public.cancel_appointment_from_bot(text,text,text,text,timestamptz)', 'EXECUTE'));

    -- Tabla de idempotencia: RLS activo, sin acceso anon/authenticated, solo service_role.
    select jsonb_build_object(
        'rls', (select relrowsecurity from pg_class where oid = 'public.bot_action_idempotency'::regclass),
        'anon_select', has_table_privilege('anon', 'public.bot_action_idempotency', 'SELECT'),
        'auth_select', has_table_privilege('authenticated', 'public.bot_action_idempotency', 'SELECT'),
        'anon_insert', has_table_privilege('anon', 'public.bot_action_idempotency', 'INSERT'),
        'auth_insert', has_table_privilege('authenticated', 'public.bot_action_idempotency', 'INSERT'),
        'service_select', has_table_privilege('service_role', 'public.bot_action_idempotency', 'SELECT'),
        'service_insert', has_table_privilege('service_role', 'public.bot_action_idempotency', 'INSERT')
    ) into v_detail;
    perform pg_temp._check('security_idempotency_table_rls_and_grants',
        (v_detail->>'rls')::boolean
        and not (v_detail->>'anon_select')::boolean and not (v_detail->>'auth_select')::boolean
        and not (v_detail->>'anon_insert')::boolean and not (v_detail->>'auth_insert')::boolean
        and (v_detail->>'service_select')::boolean and (v_detail->>'service_insert')::boolean,
        v_detail);

    -- PK compuesta (tenant, key) y acción restringida.
    perform pg_temp._check('security_idempotency_pk_and_action_check',
        exists (select 1 from pg_constraint where conrelid = 'public.bot_action_idempotency'::regclass
                 and contype = 'p' and pg_get_constraintdef(oid) like '%(admin_email, idempotency_key)%')
        and exists (select 1 from pg_constraint where conrelid = 'public.bot_action_idempotency'::regclass
                 and contype = 'c' and pg_get_constraintdef(oid) like '%action%'));

end;
$$;

-- ---------------------------------------------------------------------
-- 7. Resultado (y ROLLBACK: no persiste nada de lo anterior)
-- ---------------------------------------------------------------------
select jsonb_build_object(
    'total', (select count(*) from _bot_res),
    'passed', (select count(*) from _bot_res where (detail->>'ok')::boolean),
    'tests', (select jsonb_agg(jsonb_build_object(
                    'test', name,
                    'ok', (detail->>'ok')::boolean,
                    'detail', detail - 'ok'
                ) order by id) from _bot_res)
) as result;

rollback;

`;
const live = LIVE_SQL_EMBEDDED;

// Helpers de lectura estática (sin ejecutar SQL).
const fnBlock = (name) => {
    const start = mig.indexOf(`create or replace function public.${name}(`);
    assert.ok(start >= 0, `falta la función ${name}`);
    const next = mig.indexOf('create or replace function public.', start + 10);
    return mig.slice(start, next === -1 ? mig.length : next);
};

test('migración: existe y la ÚNICA fuente de horario es settings.data.schedule (sin inventar)', () => {
    assert.match(mig, /create or replace function public\.get_bot_availability\(/);
    assert.match(mig, /where s\.id = 'general'\s+and s\.admin_email = v_admin/);
    assert.match(mig, /s\.data->'schedule'/);
    assert.match(mig, /jsonb_typeof\(v_schedule\) <> 'object'/);
    assert.match(mig, /'schedule_not_configured'/);
    // No se usa clinic_config como fuente ni existe un horario por defecto embebido.
    assert.doesNotMatch(mig, /from\s+public\.clinic_config/i);
    assert.doesNotMatch(mig, /DEFAULT_SCHEDULE/);
    assert.doesNotMatch(mig, /"Lunes"\s*:\s*\{/);
    // El comentario sí puede mencionar clinic_config como limitación; no debe consultarlo.
});

test('get_bot_availability: firma, tenant, team admin|dentist, ventana, lead time y conflictos reales', () => {
    const fn = fnBlock('get_bot_availability');
    assert.match(fn, /p_admin_email text,\s+p_from_date date default null,\s+p_days integer default 7,\s+p_duration integer default 30,\s+p_dentist_email text default null,\s+p_now timestamptz default now\(\),\s+p_lead_minutes integer default 30/);
    assert.match(fn, /returns jsonb/);
    assert.match(fn, /stable\s+security definer\s+set search_path = public, pg_temp/);
    // Elegibles: solo admin|dentist vigentes del tenant; sin horario por profesional.
    assert.match(fn, /lower\(coalesce\(t\.data->>'role', ''\)\) in \('admin', 'dentist'\)/);
    assert.match(fn, /t\.deleted_at is null/);
    assert.match(fn, /t\.admin_email = v_admin/);
    assert.match(fn, /'dentist_not_eligible'/);
    assert.match(fn, /'no_professionals'/);
    assert.match(fn, /'invalid_tenant'/);
    assert.match(fn, /'invalid_duration'/);
    // Ventana y lead time acotados; zona horaria explícita.
    assert.match(fn, /greatest\(coalesce\(p_from_date, v_today\), v_today\)/);
    assert.match(fn, /least\(greatest\(coalesce\(p_days, 7\), 1\), 7\)/);
    assert.match(fn, /greatest\(0, least\(coalesce\(p_lead_minutes, 30\), 1440\)\)/);
    assert.match(fn, /America\/Santiago/);
    assert.match(fn, /make_interval\(mins => v_lead\)/);
    // Conflictos: usa la RPC existente; las citas sin profesional ('') bloquean a todos.
    assert.match(fn, /from public\.find_appointment_conflicts\(/);
    assert.match(fn, /f\.appt_dentist_email = ''/);
    assert.match(fn, /lower\(f\.appt_dentist_email\) = c\.email/);
    assert.doesNotMatch(fn, /data->>'status' not in/i); // el filtro de estados vive en la RPC, no se duplica
    // Rejilla fija de 30 min y duración respetada; sin cupos => arreglo vacío.
    assert.match(fn, /generate_series\(b\.s, b\.e - v_duration, 30\)/);
    assert.match(fn, /'slots', coalesce\(/);
    // No devuelve datos de pacientes.
    assert.doesNotMatch(fn, /public\.patients/);
    assert.doesNotMatch(fn, /'patient_id'/);
});

test('book_appointment_from_bot: paciente existente, reserva atómica, idempotencia y estados del contrato', () => {
    const fn = fnBlock('book_appointment_from_bot');
    assert.match(fn, /p_admin_email text,\s+p_idempotency_key text,\s+p_patient_id text,\s+p_date text,\s+p_time text,\s+p_duration integer,\s+p_dentist_email text,\s+p_reason text default 'Consulta',\s+p_source text default 'whatsapp_bot',\s+p_now timestamptz default now\(\),\s+p_lead_minutes integer default 30/);
    assert.match(fn, /returns jsonb/);
    assert.match(fn, /volatile\s+security definer\s+set search_path = public, pg_temp/);

    // Solo paciente existente del tenant; nombre/teléfono/email derivados de la fila.
    assert.match(fn, /from public\.patients p[\s\S]{0,220}p\.id = v_patient[\s\S]{0,160}p\.admin_email = v_admin[\s\S]{0,100}p\.deleted_at is null/);
    assert.match(fn, /p\.data->'personal'->>'legalName'/);
    assert.match(fn, /'name', v_pat\.name/);
    assert.match(fn, /'phone', v_pat\.phone/);
    assert.match(fn, /'email', v_pat\.email/);
    // No acepta PII del caller/LLM ni crea pacientes.
    assert.doesNotMatch(fn, /p_(name|patient_name|phone|email|rut)\b/);
    assert.doesNotMatch(fn, /insert into public\.patients/i);
    assert.doesNotMatch(fn, /'consent_/);

    // Idempotencia atómica: locks + hash + tabla única.
    assert.match(fn, /pg_advisory_xact_lock\(hashtextextended\('bot_idem:' \|\| v_admin \|\| ':' \|\| v_key, 0\)\)/);
    assert.match(fn, /pg_advisory_xact_lock\(hashtextextended\('bot_book:' \|\| v_admin \|\| ':' \|\| v_date_txt, 0\)\)/);
    assert.match(fn, /encode\(sha256\(convert_to\(concat_ws\('\|',/);
    assert.match(fn, /from public\.bot_action_idempotency/);
    assert.match(fn, /v_prev\.action = 'book' and v_prev\.request_hash = v_hash/);
    assert.match(fn, /'already_booked'/);
    assert.match(fn, /'idempotency_conflict'/);
    assert.match(fn, /insert into public\.bot_action_idempotency/);

    // Revalidación de horario, lead time, conflictos y backstop del índice.
    assert.match(fn, /'invalid_schedule'/);
    assert.match(fn, /'too_soon'/);
    assert.match(fn, /from public\.find_appointment_conflicts\(/);
    assert.match(fn, /'slot_taken'/);
    assert.match(fn, /exception when unique_violation then/);
    assert.match(fn, /'patient_not_found'/);
    assert.match(fn, /'dentist_required'/);
    assert.match(fn, /'dentist_not_eligible'/);
    assert.match(fn, /'invalid_input'/);
    // Cita con el mismo formato que create-booking + origen bot.
    assert.match(fn, /'status', 'agendado'/);
    assert.match(fn, /'dentist_email', v_target_email/);
    assert.match(fn, /'dentist_name', v_target_name/);
    assert.match(fn, /'created_at'/);
    assert.match(fn, /'updated_at'/);
    assert.match(fn, /'source', v_source/);
    assert.match(fn, /'created_by', v_source/);
    // Retorno sin PII de paciente.
    assert.match(fn, /'appointment_id', v_appt_id/);
    assert.doesNotMatch(fn, /'phone', v_pat\.phone,\s*'status'/); // no hay bloque de retorno con phone
});

test('cancel_appointment_from_bot: soft cancel, idempotencia, estados y sin hard-delete', () => {
    const fn = fnBlock('cancel_appointment_from_bot');
    assert.match(fn, /p_admin_email text,\s+p_idempotency_key text,\s+p_appointment_id text,\s+p_source text default 'whatsapp_bot',\s+p_now timestamptz default now\(\)/);
    assert.match(fn, /security definer\s+set search_path = public, pg_temp/);
    assert.match(fn, /from public\.appointments a[\s\S]{0,220}a\.admin_email = v_admin[\s\S]{0,120}a\.id = v_appt_id[\s\S]{0,80}for update/);
    // Política conservadora vigente (lead, 20-dic-2026): único estado cancelable = agendado.
    // Alias legados de cancelación => already_cancelled; confirmado/pending_payment => not_cancellable.
    assert.match(fn, /v_status in \('cancelado', 'cancelled', 'cancelada'\)/);
    assert.match(fn, /v_status <> 'agendado'/);
    assert.doesNotMatch(fn, /v_status not in \(/);
    assert.doesNotMatch(fn, /'confirmado'|'pending_payment'/);
    assert.match(fn, /'not_cancellable'/);
    assert.match(fn, /'appointment_not_found'/);
    assert.match(fn, /'already_cancelled'/);
    assert.match(fn, /'idempotency_conflict'/);
    // Soft: conserva la fila, fusiona data y agrega metadatos.
    assert.match(fn, /update public\.appointments a\s+set data = coalesce\(a\.data, '\{\}'::jsonb\) \|\| jsonb_build_object\(/);
    assert.match(fn, /'status', 'cancelado'/);
    assert.match(fn, /'cancelled_at'/);
    assert.match(fn, /'cancelled_by', v_source/);
    assert.match(fn, /'cancelled_source', v_source/);
    assert.match(fn, /'updated_at'/);
    assert.doesNotMatch(fn, /delete from public\.appointments/i);
    assert.doesNotMatch(fn, /'phone'/);
});

test('migración idempotente y aditiva: IF NOT EXISTS / CREATE OR REPLACE, sin DML ni DROP sobre datos existentes', () => {
    assert.match(mig, /create table if not exists public\.bot_action_idempotency/);
    assert.equal((mig.match(/create index if not exists/g) || []).length, 2);
    assert.equal((mig.match(/create or replace function public\./g) || []).length, 3);
    assert.match(mig, /alter table public\.bot_action_idempotency enable row level security;/);
    // Sin DDL destructivo ni DML de nivel superior (las líneas dentro de funciones están indentadas).
    assert.doesNotMatch(mig, /^(drop|truncate|delete from|update|insert into)\s+(table\s+|index\s+)?(if exists\s+)?public\./im);
    assert.doesNotMatch(mig, /^\s*alter table public\.(appointments|settings|team|patients)\b/im);
    // Los grants nuevos son solo a service_role (nunca a anon/authenticated/public).
    assert.doesNotMatch(mig, /grant\s+(all|select|insert|update|delete|execute)[^;]*\bto\s+(anon|authenticated|public)\b/i);
    // La tabla de la Ola 1 y sus datos no se alteran.
    assert.doesNotMatch(mig, /\b(alter|drop)\s+index\s+(if exists\s+)?public\.uq_appointments_slot_activo/i);
});

test('seguridad: RLS/SECURITY DEFINER, EXECUTE solo service_role, sin grants a anon/authenticated', () => {
    // Tres RPC SECURITY DEFINER + search_path fijo.
    assert.equal((mig.match(/security definer\s+set search_path = public, pg_temp/g) || []).length, 3);
    assert.match(mig, /alter table public\.bot_action_idempotency enable row level security;/);
    assert.match(mig, /revoke all on table public\.bot_action_idempotency from public, anon, authenticated;/);
    assert.match(mig, /grant select, insert on table public\.bot_action_idempotency to service_role;/);
    assert.match(mig, /constraint bot_action_idempotency_pkey primary key \(admin_email, idempotency_key\)/);
    assert.match(mig, /action text not null check \(action in \('book', 'cancel'\)\)/);
    assert.match(mig, /char_length\(request_hash\) = 64/);

    for (const [name, args] of [
        ['get_bot_availability', 'text, date, integer, integer, text, timestamptz, integer'],
        ['book_appointment_from_bot', 'text, text, text, text, text, integer, text, text, text, timestamptz, integer'],
        ['cancel_appointment_from_bot', 'text, text, text, text, timestamptz'],
    ]) {
        const sig = `public\\.${name}\\(${args.replace(/[()]/g, '\\$&')}\\)`;
        assert.match(mig, new RegExp(`revoke all on function ${sig} from public;`), `${name}: falta revoke from public`);
        assert.match(mig, new RegExp(`revoke all on function ${sig} from anon, authenticated;`), `${name}: falta revoke anon/auth`);
        assert.match(mig, new RegExp(`grant execute on function ${sig} to service_role;`), `${name}: falta grant a service_role`);
    }
    assert.doesNotMatch(mig, /grant execute on function public\.(get_bot_availability|book_appointment_from_bot|cancel_appointment_from_bot)[^;]*to (anon|authenticated|public)/);
    assert.doesNotMatch(mig, /grant (all|select|insert|update|delete) on table public\.bot_action_idempotency[^;]*to (anon|authenticated|public)/);
    // Sin escritura de pacientes desde el bot.
    assert.doesNotMatch(mig, /insert into public\.patients/i);
    // Sin WhatsApp/Meta/webhook/UI en esta ola.
    assert.doesNotMatch(mig, /whatsapp_webhook|whatsapp_messages|graph\.facebook|META_|fetch\(/i);
});

test('pruebas SQL reales: transacción con rollback, sin commit y cobertura de casos críticos', () => {
    assert.match(live, /^\s*begin;\s*$/m);
    assert.match(live, /rollback;\s*$/);
    assert.doesNotMatch(live, /^\s*commit\s*;/im);
    assert.doesNotMatch(live, /delete from public\.(appointments|patients|team|settings)/i);
    assert.doesNotMatch(live, /drop table (public\.)?(appointments|patients|team|settings)/i);
    // Aísla el tenant de prueba re-apuntando settings 'general' DENTRO de la transacción (se revierte).
    assert.match(live, /update public\.settings\s+set admin_email = 'bot-test-tenant@example\.invalid'/);
    assert.match(live, /update public\.settings[\s\S]{0,260}'schedule'/);
    assert.match(live, /rollback;/);

    const calls = (live.match(/perform pg_temp\._check\(/g) || []).length;
    assert.ok(calls >= 70, `se esperaban >=70 checks reales; hay ${calls}`);
    for (const name of [
        'availability_A_exact_times', 'availability_B_exact_times', 'availability_all_professionals_matrix',
        'availability_lead_time', 'availability_lead_time_late_empty', 'availability_window_2_days',
        'availability_window_clamped_7', 'availability_window_clamped_1', 'availability_sunday_closed',
        'availability_missing_schedule_no_inventa', 'availability_no_professionals',
        'book_ok', 'book_row_shape_from_patient_db', 'book_idempotent_replay', 'book_idempotency_conflict',
        'book_slot_taken_exact', 'book_slot_taken_overlap', 'book_other_dentist_same_time_allowed',
        'book_auto_pick_free_dentist', 'book_auto_all_busy_slot_taken', 'book_patient_other_tenant_not_found',
        'book_too_soon', 'book_does_not_create_patients', 'book_two_dentists_same_slot',
        'cancel_ok', 'cancel_row_soft_and_metadata', 'cancel_idempotent_replay', 'cancel_already_cancelled',
        'cancel_attended_not_cancellable', 'cancel_confirmed_not_cancellable',
        'cancel_pending_payment_not_cancellable', 'cancel_legacy_alias_cancelled',
        'cancel_legacy_alias_cancelada', 'cancel_other_tenant_not_found', 'availability_freed_after_cancel',
        'book_slot_after_cancel_allowed', 'security_execute_anon_denied',
        'security_execute_authenticated_denied', 'security_execute_service_role_allowed',
        'security_idempotency_table_rls_and_grants',
    ]) {
        assert.ok(live.includes(`'${name}'`), `falta el caso real ${name}`);
    }
    // La prueba real no debe contener datos reales de pacientes.
    assert.doesNotMatch(live, /b\.barreracabrera|@gmail\.com/i);
});

// ---------------------------------------------------------------------------
// Prueba SQL REAL opcional (opt-in). Requiere:
//   BOT_LIVE_SQL=1 y SUPABASE_ACCESS_TOKEN (o analysis/.supabase-session-token.tmp)
//   y supabase/.temp/project-ref.
// Aplica migración + pruebas dentro de UNA transacción y termina en ROLLBACK.
// No debe ejecutarse sin autorización del lead para tocar la base (solo rollback).
// ---------------------------------------------------------------------------
const liveEnabled = process.env.BOT_LIVE_SQL === '1';
let liveToken = process.env.SUPABASE_ACCESS_TOKEN || '';
if (!liveToken && existsSync(join(root, 'analysis/.supabase-session-token.tmp'))) {
    liveToken = readFileSync(join(root, 'analysis/.supabase-session-token.tmp'), 'utf8').trim();
}
let projectRef = '';
try { projectRef = readFileSync(join(root, 'supabase/.temp/project-ref'), 'utf8').trim(); } catch { /* sin ref */ }
const liveSkip = !liveEnabled
    ? 'BOT_LIVE_SQL != 1 (prueba real opt-in; ver analysis/bot-availability-implementation-2026-12-20.md)'
    : (!liveToken ? 'falta SUPABASE_ACCESS_TOKEN / token local' : (!projectRef ? 'falta supabase/.temp/project-ref' : false));

test('SQL real en base: migración aplicada 2 veces (idempotencia) + suite en transacción con ROLLBACK (>=73 checks)', { skip: liveSkip, timeout: 240000 }, async () => {
    assert.ok(liveToken && projectRef);
    // La migración se aplica DOS veces dentro de la misma transacción (idempotencia)
    // y luego corre la suite; el archivo analysis/bot-availability-live-test.sql ya trae begin; y rollback;.
    const body = live.replace(/^\s*begin;\s*/m, '');
    const query = 'begin;\n' + mig + '\n' + mig + '\n' + body;
    const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${liveToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
        },
        body: JSON.stringify({ query }),
    });
    const text = await res.text();
    assert.ok(res.ok, `Management API HTTP ${res.status}: ${text.slice(0, 1200)}`);
    let json;
    try { json = JSON.parse(text); } catch { assert.fail(`respuesta no JSON: ${text.slice(0, 500)}`); }
    const result = Array.isArray(json) ? json[0]?.result : json?.result;
    assert.ok(result && typeof result === 'object', `respuesta inesperada: ${text.slice(0, 600)}`);
    assert.ok(result.total >= 73, `se esperaban >=73 checks; total=${result.total}`);
    assert.equal(result.passed, result.total, `checks fallidos: ${JSON.stringify((result.tests || []).filter((t) => !t.ok)).slice(0, 1500)}`);
    assert.ok((result.tests || []).every((t) => t.ok === true), 'hay checks con ok=false');
});
