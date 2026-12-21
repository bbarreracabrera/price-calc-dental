# D-SETTINGS — Team members bloqueados por RLS en `settings` (memoria de decisión)

**Fecha:** 21-12-2026 · **Estado:** ABIERTA — requiere decisión del dueño · **Dueño:** Dueño + lead
**Origen:** deuda documentada P1-7 (PENDIENTES 20-12-2026) y fix de settings multi-tenant (PK `(id, admin_email)`, 2026-12-20).
**Este memo NO cambia RLS.** Ningún cambio de políticas se aplica sin esta decisión firmada.

## 1. Problema

La policy de RLS de `settings` restringe escritura/lectura al admin dueño
(`admin_email = auth.email()`). Un **team member** (dentista asistente,
secretaria, o un lab invitado con rol en `team`) queda bloqueado:

- No puede guardar preferencias propias de la clínica (horario, `publicSlug`,
  tour) desde Ajustes: el upsert cae a Modo Offline (403 silencioso).
- `markLabAsAccepted` escribe en la fila `settings` de la clínica; invocado
  desde la sesión de un lab invitado puede ser rechazado por RLS (la
  aceptación queda sin registrar aunque el resto del portal funcione).
- No es un bug introducido por el fix multi-tenant: la policy es
  preexistente y protege datos sensibles (MP, integraciones) que viven en
  `settings.data`.

## 2. Opciones

| # | Opción | Efecto | Riesgos / costo |
|---|---|---|---|
| A | **No cambiar nada** (status quo) | Solo el admin configura la clínica; team members ven Ajustes en lectura. | Fricción operativa (el admin centraliza todo); errores "403 → Modo Offline" confunden al equipo. |
| B | **RPC `security definer` para preferencias no sensibles** (recomendada) | Funciones server-side que validan rol vía `get_my_role` y escriben SOLO claves de preferencias (horario, slug, tour) en la fila del tenant. Tokens MP e integraciones jamás pasan por el RPC. | SQL nuevo + tests; superficie a auditar (validar pertenencia al team con `deleted_at IS NULL`); RLS queda intacto. |
| C | **Aflojar la policy de settings** (insert/update para miembros del team) | Menos código. | Expone `settings.data` completo (tokens MP si reaparecieran, flags de cobro) a roles no admin; rompe el patrón "secretos nunca al navegador"; mayor blast radius. No recomendada. |
| D | **Tabla aparte `clinic_preferences`** con RLS propio (admin + team) | Aislamiento limpio; `settings` queda para el admin. | Migración + refactor de lectores/escritores; duplicación temporal de claves; más trabajo para enero. |

## 3. Recomendación

**B** (RPC acotada) como paso intermedio, migrando a **D** si el equipo
crece o si Ajustes necesita más campos compartidos. La RPC debe:

1. Verificar pertenencia al tenant (`team` con `admin_email = p_admin_email`,
   `data->>'email' = auth.email()`, `deleted_at IS NULL`, rol habilitado).
2. Whitelist explícita de claves escribibles por team (empezar con
   `schedule`, `publicSlug`, `tour_completed`; NUNCA claves `mp_*`).
3. Usar la PK compuesta `(id, admin_email)` y ser idempotente.
4. Registrar auditoría (`logAction` server-side si existe el patrón).

## 4. Impacto de no decidir

Los P1 quedan documentados y no bloquean la Ola 2; el equipo no-admin
sigue dependiendo del admin para todo cambio de configuración. Sin decisión
al planificar enero, el ítem muere en backlog y la fracción operativa se
acumula.

## 5. Checklist de implementación (cuando se apruebe)

- [ ] Dueño elige A/B/C/D y firma este memo (fecha + nombre).
- [ ] Si B: migración con la RPC + revokes (`EXECUTE` solo a
      `authenticated`), tests SQL con rollback, y cliente en
      `SettingsView` usando el RPC para roles no admin.
- [ ] Si D: migración de tabla + RLS + fan-out de lectores/escritores.
- [ ] Re-test E2E: guardar horario/slug/tour como team member sin 403 y
      sin Modo Offline; admin conserva control total.
- [ ] Actualizar `docs/README-SETTINGS.md` y el checklist de QA.
