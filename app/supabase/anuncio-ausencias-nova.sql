-- =====================================================================
-- NomoTax · Correo único a los trabajadores de NOVA HIRING presentando «Ausencias»
-- Sale el lunes 30/11/2026 a las 09:00 de Madrid (08:00 UTC) y la tarea se borra sola después.
-- Necesita la función «jornada» publicada con la acción «anuncio».
-- CAMBIA_ESTO = la clave CRON_SECRET (~/.nomotax-cron-secret). Pegar en Supabase → SQL Editor → Run.
-- Para cancelarlo antes: select cron.unschedule('anuncio-ausencias-nova');
-- =====================================================================

select cron.unschedule('anuncio-ausencias-nova') where exists (select 1 from cron.job where jobname = 'anuncio-ausencias-nova');
select cron.schedule(
  'anuncio-ausencias-nova',
  '0 8 30 11 *',
  $$
  select net.http_post(
    url := 'https://oepixesrcjbpsqsjroam.supabase.co/functions/v1/jornada',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'CAMBIA_ESTO'),
    body := '{"accion":"anuncio","empresa":"nova hiring"}'::jsonb,
    timeout_milliseconds := 120000
  );
  select cron.unschedule('anuncio-ausencias-nova');
  $$
);
