-- Resumen de ventas: cierres de caja, liquidaciones de ticketeras, informes de Stripe…
-- Ventas sin factura a nombre de nadie. Se guardan como factura subida (origen 'externa')
-- con numeración propia R-AAAA-NNNN y lo leído en invoices.resumen (src/lib/resumenVentas.ts).
-- El tipo de IVA de cada cliente va en profiles.fiscal.ventas (no necesita columna nueva).
-- Se ejecuta una vez en Supabase → SQL Editor.

alter table public.invoices add column if not exists resumen jsonb;

comment on column public.invoices.resumen is
  'Resumen de ventas (cierre de caja, ticketera, Stripe): plataforma, ventas brutas, devoluciones, comisiones, neto liquidado, partidas por tipo de IVA y avisos. null = factura normal';

create index if not exists invoices_resumen_idx on public.invoices (owner_id, fecha) where resumen is not null;
