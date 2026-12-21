import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('voice-transcribe: JWT, límites, OpenAI gpt-transcribe, cuota y sin audio/texto persistido', () => {
    const fn = read('supabase/functions/voice-transcribe/index.ts');
    assert.match(fn, /supabaseUser\.auth\.getUser\(\)/);
    assert.match(fn, /error: "unauthorized"/);
    assert.match(fn, /OPENAI_API_KEY/);
    assert.match(fn, /gpt-transcribe/);
    assert.match(fn, /api\.openai\.com\/v1\/audio\/transcriptions/);
    assert.match(fn, /MAX_BYTES = 6 \* 1024 \* 1024/);
    assert.match(fn, /MAX_DURATION_MS = 90_000/);
    assert.match(fn, /sniffAudioMime/);
    assert.match(fn, /ALLOWED_FIELDS/);
    assert.match(fn, /\.from\("voice_usage"\)/);
    assert.match(fn, /duplicate_request/);
    assert.match(fn, /quota_exceeded/);
    assert.match(fn, /VOICE_KILL_SWITCH/);
    assert.doesNotMatch(fn, /console\.(log|error)\([^)]*(text|audio|body)/);
});

test('DraftDictationButton: proveedor vía MediaRecorder y Edge Function, borrador editable', () => {
    const c = read('src/components/DraftDictationButton.jsx');
    assert.match(c, /VITE_VOICE_PROVIDER === 'openai'/);
    assert.match(c, /navigator\.mediaDevices\?\.getUserMedia/);
    assert.match(c, /new MediaRecorder/);
    assert.match(c, /supabase\.functions\.invoke\('voice-transcribe', \{ body: form \}\)/);
    assert.match(c, /form\.append\('audio'/);
    assert.match(c, /form\.append\('request_id', crypto\.randomUUID\(\)\)/);
    assert.match(c, /form\.append\('duration_ms', String\(elapsed\)\)/);
    assert.match(c, /onText\?\.\(String\(data\.text\)\.trim\(\)\)/);
    assert.match(c, /no se guarda solo/);
    assert.doesNotMatch(c, /savePatientData|saveToSupabase|OPENAI_API_KEY/);
});

test('voice_usage no almacena audio ni transcripción y está aislada de anon/auth', () => {
    const mig = read('supabase/migrations/20261220130000_voice_usage.sql');
    assert.match(mig, /create table if not exists public\.voice_usage/);
    assert.match(mig, /revoke all on table public\.voice_usage from anon, authenticated/);
    assert.match(mig, /enable row level security/);
    assert.doesNotMatch(mig, /^\s*(audio|text|transcript|transcription)\s+/im);
});

test('opt-in de comunicaciones: CRM y recordatorios bloquean sin autorización; separados por finalidad', () => {
    const prefs = read('src/utils/communicationPrefs.js');
    assert.match(prefs, /emailReminders: false/);
    assert.match(prefs, /marketingWhatsApp: false/);
    assert.match(prefs, /marketingEmail: false/);
    const crm = read('src/components/CRMView.jsx');
    assert.match(crm, /communicationPrefs\?\.marketingWhatsApp !== true/);
    assert.match(crm, /Sin autorización de marketing por WhatsApp/);
    const reminders = read('supabase/functions/send-reminders/index.ts');
    assert.match(reminders, /prefs\.emailReminders !== true/);
    assert.match(reminders, /autorizaciones; no se enviaron recordatorios/);
    assert.match(reminders, /pt\.data\?\.communicationPrefs/);
    const consent = read('src/components/PatientConsentTab.jsx');
    assert.match(consent, /Autorizaciones de contacto/);
    assert.match(consent, /marketingWhatsApp/);
    assert.match(consent, /emailReminders/);
    assert.match(consent, /No vienen marcadas/);
});

test('dictado de borrador extendido a Anamnesis (InputField) e indicaciones de receta', () => {
    const ui = read('src/components/UIComponents.jsx');
    assert.match(ui, /import DraftDictationButton/);
    assert.match(ui, /dictation && !domProps\.disabled/);
    assert.match(ui, /<DraftDictationButton \{\.\.\.dictation\} \/>/);
    const anam = read('src/components/PatientAnamnesisTab.jsx');
    assert.match(anam, /const dictationFor = \(field\) => \(\{[\s\S]{0,500}field: 'anamnesis'/);
    assert.match(anam, /dictationFor\('motivo'\)/);
    assert.match(anam, /dictationFor\('diagnostico'\)/);
    assert.match(anam, /setDraft\('general', field/);
    const rx = read('src/components/PrescriptionView.jsx');
    assert.match(rx, /field="rx_indications"/);
    assert.match(rx, /setMedInput\(prev => \(\{ \.\.\.prev, dosage:/);
});

test('consentimientos: no se afirma Verificado; se declara registro con hash y sus límites', () => {
    const c = read('src/components/PatientConsentTab.jsx');
    assert.match(c, /Registro con hash \(no verificado\)/);
    assert.match(c, /No acredita autenticidad por sí mismo ni sustituye una firma electrónica avanzada/);
    assert.match(c, /registro append-only en el servidor|append-only en el servidor|sello de tiempo/);
    assert.doesNotMatch(c, />\s*Verificado\s*</);
});

test('consentimiento firmado se registra en servidor vía Edge Function consent-register y falla cerrado si no se puede', () => {
    const c = read('src/components/PatientConsentTab.jsx');
    // C1: la firma ya no llama la RPC directo desde el cliente; va por la
    // Edge Function consent-register, que captura la IP real del request
    // (sin api.ipify.org) y llama la RPC con el JWT del usuario.
    assert.match(c, /functions\.invoke\('consent-register'/, 'la firma va por la Edge Function consent-register (IP en el edge, sin terceros)');
    assert.match(c, /full_hash: hashHex/);
    assert.match(c, /signature: signatureData/);
    assert.match(c, /No se pudo registrar el consentimiento en el servidor\. No se guardó/);
    assert.match(c, /newConsent\.server_record_id = serverConsentId/);
    const edge = read('supabase/functions/consent-register/index.ts');
    assert.match(edge, /record_patient_consent/, 'la Edge Function llama la RPC server-side con la IP real del request');
    assert.match(edge, /auth\.getUser/, 'la Edge Function exige JWT');
    const mig = read('supabase/migrations/20261220150000_patient_consents_registry.sql');
    assert.match(mig, /create table if not exists public\.patient_consents/);
    assert.match(mig, /signed_at timestamptz not null default now\(\)/);
    assert.match(mig, /security definer/);
    assert.match(mig, /v_email := auth\.jwt\(\) ->> 'email'/);
    assert.match(mig, /revoke all on table public\.patient_consents from anon, authenticated/);
    assert.match(mig, /grant execute on function public\.record_patient_consent[\s\S]{0,200}to authenticated/);
});
