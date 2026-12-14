-- Subidas de hasta 50 MB (notas simples, escrituras escaneadas…).
-- Antes el almacén «documentos» cortaba en 15 MB.
-- Pegar en Supabase → SQL Editor.
update storage.buckets
set file_size_limit = 52428800  -- 50 MB
where id = 'documentos';
