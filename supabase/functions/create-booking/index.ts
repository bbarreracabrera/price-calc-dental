// Edge Function: create-booking
//
// Reserva pública SIN login (rol anon). La protección NO es JWT (se despliega con
// --no-verify-jwt): es rate-limit por IP + validación server-side + honeypot client-side.
//
// Flujo:
//   1. Rate limit en memoria: máx 5 reservas por hora por IP (x-forwarded-for).
//   2. Valida el payload (RUT con la misma lógica del cliente, phone, email).
//   3. Resuelve admin_email server-side desde settings (id='general') por publicSlug.
//      NO se confía en el admin_email que envíe el cliente.
//   4. Paciente: SELECT por rut+admin_email. Si existe se REUTILIZA su id real
//      (no se escribe nada en la fila existente, evita sobrescritura de data).
//      Si no existe, INSERT con id no determinista (anti-enumeración): el RUT
//      NUNCA se usa como id.
//   5. Inserta la cita en appointments con el MISMO formato que usaba PublicBooking
//      (data JSONB con consent, cancel_token, etc.) usando service_role.
//
// CORS restringido: ver ALLOWED_ORIGIN más abajo (configurable via env
// BOOKING_ALLOWED_ORIGIN). Ajustar a la URL de producción de la app (vercel).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ---------------------------------------------------------------- CORS
// RESTRICTED: reemplaza el '*' de _shared/cors.ts para este endpoint.
// Configurable con la env var BOOKING_ALLOWED_ORIGIN en el proyecto Supabase
// (Dashboard → Edge Functions → Secrets). Dejar UNA sola origin de producción;
// si se necesitan varias (preview de Vercel), separar por coma y comparar en lista.
const ALLOWED_ORIGIN = Deno.env.get('BOOKING_ALLOWED_ORIGIN') ?? 'https://TU-DOMINIO-DE-PRODUCCION.vercel.app';

const allowedOrigins = ALLOWED_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);

const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigins[0] ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};

function withCors(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ---------------------------------------------------------------- Rate limit (en memoria)
// Nota: es por instancia de la función. Para un límite global habría que usar
// una tabla o un store compartido; para frenar spam automatizado básico alcanza.
const RATE_LIMIT_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hora
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  return false;
}

// Limpieza periódica del mapa para no acumular memoria
setInterval(() => {
  const now = Date.now();
  for (const [ip, hits] of ipHits) {
    const alive = hits.filter((t) => now - t < RATE_WINDOW_MS);
    if (alive.length === 0) ipHits.delete(ip);
    else ipHits.set(ip, alive);
  }
}, 10 * 60 * 1000);

// ---------------------------------------------------------------- Validaciones
// Puerto de src/utils/rutValidator.js (misma lógica módulo 11 que usa el cliente)
function validateRUT(rutInput: unknown): boolean {
  if (!rutInput || typeof rutInput !== 'string') return false;
  const clean = rutInput.replace(/[.\-\s]/g, '').toLowerCase();
  if (clean.length < 2) return false;

  const num = clean.slice(0, -1);
  const dv = clean.slice(-1);

  if (!/^\d+$/.test(num)) return false;

  let sum = 0;
  let mult = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    sum += parseInt(num[i], 10) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }

  const expected = 11 - (sum % 11);
  const dvCalc = expected === 11 ? '0' : expected === 10 ? 'k' : String(expected);

  return dv === dvCalc;
}

function normalizeRut(rutInput: string): string {
  return String(rutInput ?? '').replace(/[.\-\s]/g, '').toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------- Handler
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return withCors({ error: 'method_not_allowed' }, 405);

  // Origin check: si el header viene y no coincide, rechazar (evita abuso desde
  // otras páginas aunque el CORS del navegador no es una barrida de seguridad).
  const origin = req.headers.get('origin');
  if (origin && allowedOrigins.length > 0 && !allowedOrigins.includes(origin)) {
    return withCors({ error: 'origin_not_allowed' }, 403);
  }

  try {
    // --- 1. Rate limit por IP
    const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim() || 'unknown';
    if (isRateLimited(ip)) {
      console.warn(`[create-booking] rate limit alcanzado para ip=${ip}`);
      return withCors({ error: 'rate_limited' }, 429);
    }

    // --- 2. Payload y validaciones
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return withCors({ error: 'bad_request' }, 400);

    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    const patient = body.patientData ?? {};
    const appt = body.appointmentData ?? {};

    const name = typeof patient.name === 'string' ? patient.name.trim() : '';
    const phone = typeof patient.phone === 'string' ? patient.phone.trim() : '';
    const email = typeof patient.email === 'string' ? patient.email.trim() : '';
    const rutRaw = typeof patient.rut === 'string' ? patient.rut.trim() : '';
    const treatment = typeof appt.treatment === 'string' && appt.treatment.trim()
      ? appt.treatment.trim()
      : 'Consulta General (Agendado Online)';
    const date = typeof appt.date === 'string' ? appt.date.trim() : '';
    const time = typeof appt.time === 'string' ? appt.time.trim() : '';
    const duration = Number(appt.duration) || 30;
    const consent = appt.consent ?? {};

    if (!slug) return withCors({ error: 'bad_request' }, 400);
    if (!name || !phone) return withCors({ error: 'bad_request' }, 400);
    if (rutRaw && !validateRUT(rutRaw)) return withCors({ error: 'invalid_rut' }, 400);
    if (email && !EMAIL_RE.test(email)) return withCors({ error: 'bad_request' }, 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return withCors({ error: 'bad_request' }, 400);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return withCors({ error: 'bad_request' }, 400);
    // Honeypot: si el bot llenó el campo oculto, el cliente no debería llegar acá,
    // pero se rechaza de todos modos en defensa en profundidad.
    if (typeof body.honeypot === 'string' && body.honeypot !== '') {
      console.warn('[create-booking] honeypot lleno, rechazando');
      return withCors({ error: 'bad_request' }, 400);
    }

    // --- 3. Cliente service_role y resolución de clínica server-side
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Ruta principal: settings (id='general') por publicSlug
    let clinicRow: { admin_email: string; data: Record<string, unknown> } | null = null;
    {
      const { data, error } = await supabase
        .from('settings')
        .select('admin_email, data')
        .eq('id', 'general')
        .eq('data->>publicSlug', slug)
        .maybeSingle();
      if (error) console.error('[create-booking] error buscando settings por slug:', error.message);
      clinicRow = data ?? null;
    }
    // Fallback: misma resolución que hacía el cliente vía la vista pública
    if (!clinicRow) {
      const { data, error } = await supabase
        .from('public_clinic_info')
        .select('admin_email, data')
        .eq('data->>publicSlug', slug)
        .maybeSingle();
      if (error) console.error('[create-booking] error buscando public_clinic_info:', error.message);
      clinicRow = data ?? null;
    }

    if (!clinicRow?.admin_email) {
      console.error('[create-booking] clínica no encontrada para slug:', slug);
      return withCors({ error: 'clinic_not_found' }, 404);
    }
    const adminEmail = clinicRow.admin_email;
    const clinicConfig = clinicRow.data ?? {};

    // Email: requerido solo si la clínica lo exige (misma condición que la UI)
    const requireEmail = clinicConfig.require_email_for_booking === true
      || clinicConfig.require_email_for_booking === 'true';
    const requirePayment = clinicConfig.require_payment_at_booking === true
      || clinicConfig.require_payment_at_booking === 'true';
    if ((requireEmail || requirePayment) && !email) {
      return withCors({ error: 'bad_request' }, 400);
    }

    // --- 4. Paciente: SELECT por rut+admin_email, sin upsert
    // Anti-enumeración: id NO derivado del RUT (patrón de la app: timestamp+random)
    const nowIso = new Date().toISOString();
    const newPatientId = `pac_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    let patientId: string | null = null;

    if (rutRaw) {
      const rutNorm = normalizeRut(rutRaw);
      // Match exacto primero (la fila guarda el RUT tal como se ingresó)
      const { data: exact, error: exactErr } = await supabase
        .from('patients')
        .select('id')
        .eq('admin_email', adminEmail)
        .eq('data->personal->>rut', rutRaw)
        .limit(1);
      if (exactErr) console.error('[create-booking] error buscando paciente exacto:', exactErr.message);

      if (exact && exact.length > 0) {
        patientId = exact[0].id as string;
      } else {
        // Fallback: comparación normalizada (puntos/guion/espacios/mayúsculas)
        const { data: candidates, error: candErr } = await supabase
          .from('patients')
          .select('id, data->personal->>rut')
          .eq('admin_email', adminEmail)
          .limit(10000);
        if (candErr) console.error('[create-booking] error buscando pacientes:', candErr.message);
        const match = (candidates ?? []).find(
          (r: { id: string; rut: string | null }) => r.rut && normalizeRut(r.rut) === rutNorm,
        );
        if (match) patientId = match.id as string;
      }
      // IMPORTANTE: si existe, se REUTILIZA el id y NO se escribe nada en la fila
      // existente (protección contra sobrescritura de la ficha completa).
    }

    if (!patientId) {
      const personal: Record<string, unknown> = { legalName: name, phone };
      if (rutRaw) personal.rut = rutRaw;
      if (email) personal.email = email;

      const { data: inserted, error: insertErr } = await supabase
        .from('patients')
        .insert({
          id: newPatientId,
          admin_email: adminEmail,
          data: { id: newPatientId, personal },
        })
        .select('id')
        .single();
      if (insertErr || !inserted) {
        console.error('[create-booking] error insertando paciente:', insertErr?.message);
        return withCors({ error: 'internal_error' }, 500);
      }
      patientId = inserted.id as string;
    }

    // --- 5. Cita: mismo formato exacto que insertaba PublicBooking.jsx
    // FIX C3: el status inicial se decide server-side según si la cita
    // requiere pago. Antes se hardcodeaba 'pending_payment' incluso en el
    // flujo gratis (la cita nunca quedaba 'agendada' para la clínica).
    // 'agendado' es el status que la app usa para citas confirmadas (es lo
    // que el webhook escribe tras pago aprobado y el default de ApptModal).
    const requiresPayment = requirePayment && Number(clinicConfig.appointment_price) > 0;
    const initialStatus = requiresPayment ? 'pending_payment' : 'agendado';

    // --- 5b. FIX C4: colisión de horario server-side (la UI no puede ser la
    // única defensa). Criterio alineado con la vista pública de disponibilidad
    // (20261124120000 + fix C6 20261213020000): bloquean las citas NO
    // eliminadas cuyo status NO sea 'cancelado'/'rechazado'. La UI interna
    // (checkAppointmentConflict) además compara por dentista; el flujo
    // público no elige dentista, así que la comparación es contra TODA la
    // agenda de la clínica (admin_email), igual que la vista pública.
    const toMin = (t) => {
        const [h, m] = String(t || '').split(':').map(Number);
        return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
    };
    const startMin = toMin(time);
    const endMin = startMin === null ? null : startMin + duration;

    let hasCollision = false;
    if (startMin !== null && endMin !== null) {
        const { data: sameDay, error: colErr } = await supabase
            .from('appointments')
            .select('time:data->>time, duration:data->>duration, status:data->>status, deleted_at')
            .eq('admin_email', adminEmail)
            .eq('data->>date', date)
            .limit(2000);
        if (colErr) {
            // Fail-open ante error de lectura: no bloqueamos la reserva por un
            // problema nuestro, pero queda registrado. La segunda línea de
            // defensa es el índice único parcial (20261213020000), que hace
            // imposible el doble booking del MISMO slot aunque este SELECT
            // no alcance a correr.
            console.error('[create-booking] error revisando colisiones:', colErr.message);
        } else {
            hasCollision = (sameDay ?? []).some((row: { time: string | null; duration: string | null; status: string | null; deleted_at: string | null }) => {
                if (row.deleted_at !== null && row.deleted_at !== undefined) return false;
                const st = typeof row.status === 'string' && row.status ? row.status : 'agendado';
                if (st === 'cancelado' || st === 'rechazado') return false;
                const apptStart = toMin(row.time);
                if (apptStart === null) return false; // hora libre/malformada: mismo criterio que la UI (NaN no colisiona)
                const apptEnd = apptStart + (Number(row.duration) || 30);
                return startMin < apptEnd && endMin > apptStart;
            });
        }
    }
    if (hasCollision) {
        console.warn(`[create-booking] slot ocupado: ${adminEmail} ${date} ${time}`);
        return withCors({ error: 'slot_taken' }, 409);
    }

    const apptId = `appt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const cancelToken = crypto.randomUUID();

    const { error: apptErr } = await supabase
      .from('appointments')
      .insert([{
        id: apptId,
        admin_email: adminEmail,
        data: {
          id: apptId,
          patient_id: patientId,
          name,
          phone,
          email: email || null,
          treatment,
          date,
          time,
          duration,
          status: initialStatus, // 'pending_payment' (con pago) | 'agendado' (flujo gratis)
          cancel_token: cancelToken,
          created_at: nowIso,
          // FIX C2: data.updated_at es la referencia del cron de expiración
          // (20261206120000 compara data->>'updated_at'). Sin este campo la cita
          // nacía con NULL y nunca expiraba; la migración 20261213010000 además
          // cubre las filas históricas con COALESCE(updated_at, created_at).
          updated_at: nowIso,
          consent_accepted: consent.accepted === true,
          consent_version: '1.0',
          consent_timestamp: nowIso,
          consent_user_agent: typeof consent.userAgent === 'string' ? consent.userAgent : null,
          consent_screen: typeof consent.screen === 'string' ? consent.screen : null,
          consent_language: typeof consent.language === 'string' ? consent.language : null,
          consent_ip: typeof consent.ip === 'string' ? consent.ip : 'unknown',
        },
      }]);
    if (apptErr) {
      // FIX C4: carrera SELECT-then-INSERT. El índice único parcial de la
      // migración 20261213020000 hace atómica la defensa: dos reservas
      // simultáneas del mismo slot no pueden pasar ambas el INSERT (la
      // perdedora recibe 23505) → 409 al cliente.
      if ((apptErr as { code?: string }).code === '23505') {
        console.warn(`[create-booking] slot tomado (índice único): ${adminEmail} ${date} ${time}`);
        return withCors({ error: 'slot_taken' }, 409);
      }
      console.error('[create-booking] error insertando cita:', apptErr.message);
      return withCors({ error: 'internal_error' }, 500);
    }

    return withCors({
      ok: true,
      appointmentId: apptId,
      patientId,
      cancelToken,
      // FIX C3: la rama del cliente se decide con la respuesta server-side,
      // no con el cálculo local del formulario.
      requiresPayment,
      status: initialStatus,
    });
  } catch (err) {
    // Error genérico al cliente; detalle solo en logs de la función
    console.error('[create-booking] error interno:', err);
    return withCors({ error: 'internal_error' }, 500);
  }
});
