-- NomoTax · activa la facturación automática: cada día de 07:00 a 07:58 (Madrid, invierno; una hora más en verano),
-- cada 2 minutos, llama a la Edge Function facturar-planes. Cada llamada emite UNA factura (más agota los
-- recursos de la función), así que salen hasta 30 al día; las que no quepan salen al día siguiente. Ejecutar DESPUÉS de facturacion-automatica.sql y de probar la función.
-- CAMBIA_ESTO = la misma clave que el secreto CRON_SECRET (el comando de copiar ya la pone).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('facturar-planes') where exists (select 1 from cron.job where jobname = 'facturar-planes');
select cron.schedule(
  'facturar-planes',
  '*/2 6 * * *',
  $$
  select net.http_post(
    url := 'https://oepixesrcjbpsqsjroam.supabase.co/functions/v1/facturar-planes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'CAMBIA_ESTO'),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- Para pararla: select cron.unschedule('facturar-planes');
