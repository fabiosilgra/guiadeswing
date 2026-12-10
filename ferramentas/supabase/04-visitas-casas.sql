-- =====================================================================
-- GUIA DE SWING · VISITAS DAS CASAS (ordem "mais procuradas")
-- Rode DEPOIS dos scripts 01 e 03 (que você já rodou antes).
-- Como usar: Supabase → SQL Editor → New query → cole TUDO → Run.
-- Pode rodar de novo sem medo: o script é "idempotente".
--
-- O que faz:
--   • tabela casa_visitas: 1 linha por casa, por dia, por visitante. O visitante é
--     guardado só como um código embaralhado (hash) do IP + dia: não dá para saber
--     quem é, e o código muda todo dia. Linhas com mais de 90 dias são apagadas sozinhas.
--   • função registrar_visita(slug): chamada pela página da casa. Conta no máximo
--     1 visita por pessoa por casa por dia, e no máximo 30 casas por pessoa por dia
--     (dificulta alguém "inflar" uma casa).
--   • função popularidade_casas(dias): total de visitas por casa no período. O site
--     lê isso ao ser gerado para colocar as mais procuradas primeiro.
-- Ninguém consegue ler ou mexer na tabela direto: só pelas duas funções.
-- =====================================================================

create table if not exists public.casa_visitas (
  slug       text not null,
  dia        date not null,
  visitante  text not null,
  primary key (slug, dia, visitante)
);
create index if not exists casa_visitas_dia_idx on public.casa_visitas (dia);
create index if not exists casa_visitas_visitante_idx on public.casa_visitas (dia, visitante);

alter table public.casa_visitas enable row level security;
-- Sem nenhuma "policy": o site não lê nem grava a tabela direto.
revoke all on public.casa_visitas from anon, authenticated;

create or replace function public.registrar_visita(p_slug text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  hs  json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  ip  text;
  d   date := (now() at time zone 'America/Sao_Paulo')::date;
  h   text;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,99}$' then
    return;
  end if;
  ip := coalesce(nullif(hs->>'cf-connecting-ip', ''), nullif(hs->>'x-real-ip', ''),
                 nullif(trim(split_part(coalesce(hs->>'x-forwarded-for', ''), ',', 1)), ''), 'sem-ip');
  h := md5(ip || '|' || d::text || '|guia-de-swing');

  if (select count(*) from public.casa_visitas where dia = d and visitante = h) >= 30 then
    return;
  end if;

  insert into public.casa_visitas (slug, dia, visitante)
  values (p_slug, d, h)
  on conflict do nothing;

  -- faxina de vez em quando: apaga visitas com mais de 90 dias
  if random() < 0.02 then
    delete from public.casa_visitas where dia < d - 90;
  end if;
end;
$$;

create or replace function public.popularidade_casas(p_dias int default 30)
returns table (slug text, visitas bigint)
language sql
stable
security definer
set search_path = public
as $$
  select v.slug, count(*)::bigint as visitas
  from public.casa_visitas v
  where v.dia > (now() at time zone 'America/Sao_Paulo')::date - least(greatest(coalesce(p_dias, 30), 1), 365)
  group by v.slug
  order by visitas desc, v.slug;
$$;

revoke all on function public.registrar_visita(text) from public;
revoke all on function public.popularidade_casas(int) from public;
grant execute on function public.registrar_visita(text) to anon, authenticated;
grant execute on function public.popularidade_casas(int) to anon, authenticated;

-- Conferir (opcional): as 10 casas mais visitadas nos últimos 30 dias
-- select * from public.popularidade_casas(30) limit 10;
