-- =====================================================================
-- Endurecimiento tras revisión del Advisor Center (2026-12-19)
-- =====================================================================
-- 1) Vistas SECURITY DEFINER: se mantienen (son proyecciones públicas
--    deliberadas sobre tablas con RLS), pero se les quita todo privilegio
--    salvo SELECT para los roles que las consumen. Antes tenían
--    INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER vía grants amplios.
-- 2) Funciones trigger/helpers: se revoca EXECUTE de PUBLIC/anon (y de
--    authenticated donde no lo necesita la app/RLS), y se fija search_path
--    en las dos funciones que el advisor marcó como mutable.
-- 3) Índice duplicado en lab_works: se conserva idx_lab_works_admin_active.
-- No cambia datos ni definiciones de vistas; solo privilegios y metadatos.
-- =====================================================================

-- 1) Vistas: solo SELECT, a los roles que realmente las usan -------------
REVOKE ALL ON public.lab_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lab_directory TO authenticated;

REVOKE ALL ON public.public_clinic_info FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_clinic_info TO anon, authenticated;

REVOKE ALL ON public.public_appointments_availability FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_appointments_availability TO anon, authenticated;

-- 2) Funciones -----------------------------------------------------------
-- Trigger de updated_at (legacy): no debe ser invocable por RPC.
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.set_updated_at() SET search_path = public, pg_temp;

-- Trigger que quita tokens MP de settings: no debe ser invocable por RPC.
REVOKE ALL ON FUNCTION public.settings_strip_mp_tokens_fn() FROM PUBLIC, anon, authenticated;

-- Helper sin uso actual en la app ni en policies: se revoca también a
-- authenticated. Si algún cliente legado lo necesita, se puede re-otorgar.
REVOKE ALL ON FUNCTION public.get_my_clinic_admin() FROM PUBLIC, anon, authenticated;

-- get_my_role() se invoca desde el frontend autenticado (useClinicData).
REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon;

-- my_clinic_admin() se usa en policies RLS de tablas clínicas para authenticated.
REVOKE ALL ON FUNCTION public.my_clinic_admin() FROM PUBLIC, anon;

-- Helper de signed URL: la app solo lo usaría autenticada; no hay llamadas anon.
REVOKE ALL ON FUNCTION public.get_lab_work_file_signed_url(text, integer) FROM PUBLIC, anon;
ALTER FUNCTION public.get_lab_work_file_signed_url(text, integer) SET search_path = public, pg_temp;

-- 3) Índice duplicado ----------------------------------------------------
DROP INDEX IF EXISTS public.idx_lab_works_admin_email;
