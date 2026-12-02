-- =====================================================================
-- Llamamientos de fijos discontinuos (alta por días)
-- La empresa pide el alta de un fijo discontinuo para unos días y horas concretos
-- (ficha del trabajador → «Solicitar alta»). El asesor la tramita (alta y baja en la
-- Seguridad Social) y la marca como tramitada. Preaviso: 48 horas laborables.
-- Ejecutar una vez en Supabase → SQL Editor (después de usuarios.sql). Se puede repetir.
-- =====================================================================
create table if not exists public.llamamientos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  trabajador_id uuid not null references public.trabajadores(id) on delete cascade,
  -- [{ "fecha": "AAAA-MM-DD", "desde": "HH:MM", "hasta": "HH:MM" }, …]
  dias jsonb not null check (jsonb_typeof(dias) = 'array' and jsonb_array_length(dias) > 0),
  primer_dia date not null,
  ultimo_dia date not null,
  horas numeric(6,2),
  comentario text,
  fuera_plazo boolean not null default false,   -- pedida con menos de 48 h laborables
  estado text not null default 'pendiente' check (estado in ('pendiente', 'tramitada', 'anulada')),
  respuesta text,
  solicitada_por uuid default auth.uid() references public.profiles(id) on delete set null,
  resuelta_por uuid references public.profiles(id) on delete set null,
  resuelta_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists llamamientos_trab_idx on public.llamamientos(trabajador_id, primer_dia desc);
create index if not exists llamamientos_pend_idx on public.llamamientos(estado, primer_dia);

alter table public.llamamientos enable row level security;

drop policy if exists "llamamientos: ver" on public.llamamientos;
create policy "llamamientos: ver" on public.llamamientos
  for select using (public.is_advisor() or public.puede(owner_id, 'laboral') or trabajador_id = public.mi_trabajador(owner_id));

-- La empresa (quien lleva Laboral) o el asesor la piden, siempre como pendiente
drop policy if exists "llamamientos: pedir" on public.llamamientos;
create policy "llamamientos: pedir" on public.llamamientos
  for insert with check (estado = 'pendiente' and (public.puede(owner_id, 'laboral') or public.is_advisor()));

-- El asesor la tramita; la empresa solo puede anular una pendiente (lo controla el trigger)
drop policy if exists "llamamientos: cambiar" on public.llamamientos;
create policy "llamamientos: cambiar" on public.llamamientos
  for update using (public.is_advisor() or public.puede(owner_id, 'laboral'));

create or replace function public.llamamientos_proteger()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null and not public.is_advisor() then
    if old.estado <> 'pendiente' or new.estado not in ('pendiente', 'anulada')
       or new.dias is distinct from old.dias or new.trabajador_id is distinct from old.trabajador_id
       or new.respuesta is distinct from old.respuesta then
      raise exception 'Solo puedes anular una solicitud pendiente';
    end if;
  end if;
  if new.estado <> old.estado and new.estado <> 'pendiente' then
    new.resuelta_por := auth.uid();
    new.resuelta_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists llamamientos_proteger_trg on public.llamamientos;
create trigger llamamientos_proteger_trg before update on public.llamamientos
  for each row execute function public.llamamientos_proteger();
