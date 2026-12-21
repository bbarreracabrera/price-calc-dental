# Chronoa Solutions

Software de gestión para clínicas dentales: agenda con conflicto server-side, fichas clínicas (anamnesis, evolución, recetas), odontograma y periodontograma, diseño de sonrisa digital (DSD), imágenes (DICOM y STL multi-modelo), portal de laboratorios con chat clínica↔lab, presupuesto/cobros con ledger atómico sobre MercadoPago (CxC y suscripciones SaaS), reserva pública por slug y dictado por voz (detrás de flags). PWA con soporte offline (cola de sincronización al recuperar red).

Producción: https://chronoasolutions.cl

## Stack

- **Frontend:** React 19 + Vite 7, Tailwind, PWA (`vite-plugin-pwa` + workbox). SPA en `src/`.
- **Backend:** Supabase (Postgres + Auth + Storage + Realtime). Edge Functions en Deno en `supabase/functions/` (una carpeta por función, cada una con su `README-*` cuando aplica).
- **Migraciones:** SQL versionado en `supabase/migrations/` (ejecución manual con pre-check; ver encabezado de cada archivo).
- **Tests:** Node puro (`node --test`-style, sin dependencias) en `tests/`.

## Requisitos

- **Node >= 24** (ver `engines` en `package.json`).
- Cuenta Supabase con el esquema de `supabase/migrations/` aplicado y Edge Functions desplegadas.

## Instalación

```bash
npm ci
npm run dev
```

Variables de entorno (`.env` local / Vercel en producción):

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | sí | Proyecto Supabase (`src/supabase.js`). |
| `VITE_SUPABASE_ANON_KEY` | sí | Anon key pública del proyecto. |
| `VITE_MP_CLIENT_ID` | para OAuth MP | Conexión de MercadoPago por clínica (CxC). |
| `VITE_MP_REDIRECT_URI` | para OAuth MP | Debe apuntar a `https://chronoasolutions.cl/mp-oauth-callback`. |
| `VITE_VOICE_PROVIDER` | no (flag) | `openai` activa dictado real; apagado por defecto. |
| `VITE_ENABLE_BROWSER_VOICE` | no (flag) | Web Speech API del navegador; apagado por defecto. |
| `VITE_ODONTOGRAM_ANATOMY` | no (flag) | Anatomía RAO beta en el odontograma; apagado por defecto. |

Los secretos de servidor (tokens de MercadoPago, `RESEND_API_KEY`, `MP_WEBHOOK_SECRET`, etc.) viven como secrets de las Edge Functions, **nunca** en el frontend. Ver `supabase/functions/README-SEGURIDAD.md` y `supabase/functions/README-SUSCRIPCIONES.md`.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo Vite. |
| `npm run build` | Build de producción a `dist/` (con PWA). `ANALYZE=1 npm run build` genera `dist/stats.html`. |
| `npm run preview` | Sirve el build local. |
| `npm test` | Suite completa (`tests/*.mjs` en cadena, ~40 archivos). Sin red ni credenciales. |
| `npm run lint` | ESLint sobre todo el repo. |
| `node scripts/retest-e2e-ola2.mjs [URL]` | Smoke HTTP post-deploy contra un despliegue real (ver `docs/RETEST-E2E-CHECKLIST.md`). |
| `node scripts/migrar-tokens.mjs` | Utilidad de migración de tokens. |

## Arquitectura (resumen)

- `src/` — SPA React: vistas de clínica (agenda, pacientes, odontograma/perio, imágenes, finanzas/CxC), portal de laboratorios (`LabView`, `LabDashboard`), landing pública y reserva (`LandingPage`, `PublicBooking`), settings multi-tenant. El estado offline y la cola de sincronización viven en `src/components/NetworkMonitor.jsx`.
- `supabase/functions/` — Edge Functions Deno: pagos y suscripciones (`create-payment`, `saas-subscribe`, `saas-webhook`, `mercadopago-webhook`, `mp-*`, `create-cxc-payment`), reservas (`create-booking`, `cancel-booking`), comunicaciones (`send-email`, `send-reminders`, `invite-lab`, `communication-unsubscribe`), voz (`voice-transcribe`) y utilidades. Regla transversal: errores genéricos al cliente, detalle solo en logs del servidor.
- `supabase/migrations/` — esquema y RLS. La migración `20261221100000_settings_publicslug_unique.sql` requiere ejecución manual del operador con su pre-check.
- `tests/` — **especificación ejecutable**: cada área crítica (pagos, permisos, precios de landing, multi-tenant, DSD, DICOM/STL, RLS vía SQL estático) tiene su test; `npm test` debe estar verde antes de cualquier despliegue.
- `docs/` — documentación operativa y de decisiones (índice en `docs/README-FILES.md`): flujo de pago (`README-PAGO-FLUJO.md`), seguridad, settings, decisión de RLS de settings (`DECISION-D-SETTINGS-TEAM-MEMBERS-RLS.md`), lista de pendientes y plan maestro.

**Nota:** los documentos de `docs/legal/` son **borradores de trabajo** para revisión del abogado del proyecto; no constituyen asesoría legal ni textos aprobados, y no deben publicarse tal cual.

## Despliegue

- Frontend en Vercel (producción: `chronoasolutions.cl`; `www` 308→apex).
- Edge Functions: `supabase functions deploy <nombre>` por función; los cambios de `supabase/migrations/` se aplican con pre-check manual.
- Post-deploy: ejecutar `node scripts/retest-e2e-ola2.mjs https://chronoasolutions.cl` y completar `docs/RETEST-E2E-CHECKLIST.md`.
