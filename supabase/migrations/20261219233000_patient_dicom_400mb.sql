-- =====================================================================
-- Sube el tope de archivo del bucket clínico a 400 MB para CBCT/DICOM.
-- GREATEST evita bajar un límite mayor si ya existiera; NULLIF/COALESCE
-- trata un límite 0 o ausente como "sin tope" y lo fija en 400 MB.
-- Solo cambia patient-images; lab-work-files/lab_works mantienen su tope.
-- =====================================================================

UPDATE storage.buckets
SET file_size_limit = GREATEST(COALESCE(NULLIF(file_size_limit, 0), 419430400), 419430400)
WHERE id = 'patient-images';
