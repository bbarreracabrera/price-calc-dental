-- =================================================================
-- ShiningCloud Dental — Migración 2026-12-19
-- Límites de tamaño/MIME a nivel de Storage para los buckets que usa
-- la app. Complementa la validación de cliente (que es bypassable
-- llamando directo a la API de Storage).
--
-- Solo aplica a buckets existentes: un UPDATE con 0 filas no falla.
-- No crea ni modifica policies de storage.objects (requieren revisar
-- las que ya existan en el proyecto); ver supabase/audits/storage_security_audit.sql.
-- =================================================================

-- Logos públicos de clínicas y laboratorios: solo imágenes, máximo 5 MB.
UPDATE storage.buckets
SET file_size_limit = LEAST(COALESCE(NULLIF(file_size_limit, 0), 5242880), 5242880),
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'clinic-logos';

-- Archivos de laboratorio: máximo 50 MB (uploadHandlers / validateFileSecurity).
UPDATE storage.buckets
SET file_size_limit = LEAST(COALESCE(NULLIF(file_size_limit, 0), 52428800), 52428800)
WHERE id = 'lab-work-files';

-- Bucket legado todavía usado por uploadPatientImage cuando fileType='lab'.
UPDATE storage.buckets
SET file_size_limit = LEAST(COALESCE(NULLIF(file_size_limit, 0), 52428800), 52428800)
WHERE id = 'lab_works';

-- Imágenes/PDF/DICOM clínicos: hasta 200 MB (estudios CBCT/TAC).
UPDATE storage.buckets
SET file_size_limit = LEAST(COALESCE(NULLIF(file_size_limit, 0), 209715200), 209715200)
WHERE id = 'patient-images';
