-- Envío de las nóminas por correo (Edge Function enviar-nominas), al publicarlas en el panel del asesor:
--   · a cada trabajador, su nómina con la plantilla «Nóminas» de la empresa;
--   · al propietario y a los administradores con Laboral, un resumen para pagar con todas en un PDF.
-- Aquí solo se apunta qué se ha enviado, para no mandarlo dos veces. Se puede ejecutar más de una vez.

alter table public.nominas add column if not exists enviada_at timestamptz;
alter table public.nominas add column if not exists enviada_a text;
alter table public.nominas add column if not exists resumen_enviado_at timestamptz;
