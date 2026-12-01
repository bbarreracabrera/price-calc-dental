-- =================================================================
-- Migración 2026-12-01: columna tour_completed en clinic_config
-- La app la escribe al guardar el estado del tour de bienvenida
-- (App.jsx handleTourComplete) pero la tabla no la tenía.
-- Idempotente.
-- =================================================================
ALTER TABLE public.clinic_config ADD COLUMN IF NOT EXISTS tour_completed BOOLEAN DEFAULT FALSE;
