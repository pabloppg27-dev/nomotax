-- Idioma de la app y de los correos de NomoTax (español o inglés), por persona.
-- Lo elige cada uno en Configuración → «Idioma»; el asesor lo pone al dar de alta a un cliente
-- y puede cambiarlo dentro de su cuenta. null = el de su empresa (y si tampoco, español).
-- Se puede ejecutar más de una vez.

alter table public.profiles add column if not exists idioma text;

alter table public.profiles drop constraint if exists profiles_idioma_check;
alter table public.profiles add constraint profiles_idioma_check check (idioma is null or idioma in ('es', 'en'));

comment on column public.profiles.idioma is 'Idioma de la app y de los correos: es | en. null = el de su empresa';
