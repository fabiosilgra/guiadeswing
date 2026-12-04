-- =====================================================================
-- GUIA DE SWING · CLASSIFICADOS · criação do banco (Supabase)
-- Como usar: Supabase → SQL Editor → New query → cole TUDO → Run.
--
-- ANTES DE RODAR: troque SEU_EMAIL_AQUI (1 vez, na função eh_moderador, mais abaixo)
-- pelo e-mail do usuário que vai moderar os anúncios (o mesmo que você criará em
-- Authentication → Users → Add user).
--
-- Segurança: o site NÃO lê nem grava direto na tabela. Ele usa:
--   • a visão  classificados_publicos  (só anúncios ativos e não vencidos, SEM o contato)
--   • funções: publicar_classificado, ver_contato, denunciar, remover_classificado
-- Dentro das funções há validação, bloqueio de termos proibidos e limite por IP.
-- Pode rodar de novo sem medo: o script é "idempotente".
-- =====================================================================

-- ---------- Tabela principal ----------
create table if not exists public.classificados (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '30 days',
  status        text not null default 'pendente' check (status in ('pendente', 'ativo', 'rejeitado')),
  titulo        text not null check (char_length(titulo) between 5 and 80),
  categoria     text not null check (categoria in ('Casais Procuram', 'Singles Procuram', 'Festas & Eventos', 'Serviços & Produtos')),
  perfil        text not null check (perfil in ('Casal Ele/Ela', 'Casal Ela/Ela', 'Casal Ele/Ele', 'Single Feminina', 'Single Masculino', 'Organizador / Empresa')),
  estado        text not null check (estado in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  cidade        text not null check (char_length(cidade) between 2 and 80),
  bairro        text check (bairro is null or char_length(bairro) <= 80),
  descricao     text not null check (char_length(descricao) between 20 and 500),
  contato_tipo  text not null check (contato_tipo in ('Telegram', 'WhatsApp', 'Instagram', 'E-mail')),
  contato_valor text not null check (char_length(contato_valor) between 3 and 120),
  denuncias     int not null default 0,
  codigo_hash   text,      -- código para o anunciante remover o próprio anúncio (guardado só como hash)
  ip_hash       text       -- hash do IP de quem enviou (para moderação de abuso)
);

create index if not exists classificados_status_idx on public.classificados (status, created_at desc);
create index if not exists classificados_estado_idx on public.classificados (estado, status);

create table if not exists public.classificados_denuncias (
  anuncio_id uuid not null references public.classificados (id) on delete cascade,
  ip_hash    text not null,
  created_at timestamptz not null default now(),
  primary key (anuncio_id, ip_hash)
);

create table if not exists public.classificados_limites (
  id         bigserial primary key,
  ip_hash    text not null,
  acao       text not null,
  created_at timestamptz not null default now()
);
create index if not exists classificados_limites_idx on public.classificados_limites (acao, ip_hash, created_at);

-- ---------- Quem é moderador ----------
create or replace function public.eh_moderador() returns boolean
language sql stable as $$
  select coalesce((auth.jwt() ->> 'email') = 'guiadeswing@gmail.com', false)
$$;

-- ---------- Segurança de linhas (RLS): ninguém de fora mexe nas tabelas ----------
alter table public.classificados enable row level security;
alter table public.classificados_denuncias enable row level security;
alter table public.classificados_limites enable row level security;

revoke all on public.classificados, public.classificados_denuncias, public.classificados_limites from anon, authenticated;
revoke all on sequence public.classificados_limites_id_seq from anon, authenticated;
grant select, update, delete on public.classificados to authenticated;
grant select, delete on public.classificados_denuncias to authenticated;

drop policy if exists "moderador le" on public.classificados;
drop policy if exists "moderador atualiza" on public.classificados;
drop policy if exists "moderador apaga" on public.classificados;
drop policy if exists "moderador le denuncias" on public.classificados_denuncias;
create policy "moderador le" on public.classificados for select to authenticated using (public.eh_moderador());
create policy "moderador atualiza" on public.classificados for update to authenticated using (public.eh_moderador()) with check (public.eh_moderador());
create policy "moderador apaga" on public.classificados for delete to authenticated using (public.eh_moderador());
create policy "moderador le denuncias" on public.classificados_denuncias for select to authenticated using (public.eh_moderador());

-- Ao aprovar (pendente → ativo), os 30 dias começam a contar a partir da aprovação.
create or replace function public._classificados_aprovacao() returns trigger
language plpgsql as $$
begin
  if new.status = 'ativo' and old.status is distinct from 'ativo' then
    new.expires_at := now() + interval '30 days';
  end if;
  return new;
end $$;
drop trigger if exists classificados_aprovacao on public.classificados;
create trigger classificados_aprovacao before update on public.classificados
  for each row execute function public._classificados_aprovacao();

-- ---------- Visão pública (sem o contato!) ----------
create or replace view public.classificados_publicos as
  select id, created_at, titulo, categoria, perfil, estado, cidade, bairro, descricao, contato_tipo
  from public.classificados
  where status = 'ativo' and expires_at > now();
grant select on public.classificados_publicos to anon, authenticated;

-- ---------- Funções internas (não ficam expostas ao site) ----------
create or replace function public._ip_hash() returns text
language plpgsql stable as $$
declare h json; ip text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then h := null; end;
  ip := trim(split_part(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', ''), ',', 1));
  if ip = '' then return null; end if;
  return md5('gds-sal:' || ip);
end $$;

create or replace function public._limite(p_acao text, p_max int, p_janela interval) returns void
language plpgsql security definer set search_path = public as $$
declare h text := public._ip_hash(); n int;
begin
  if h is null then return; end if;
  select count(*) into n from public.classificados_limites where acao = p_acao and ip_hash = h and created_at > now() - p_janela;
  if n >= p_max then
    raise exception 'Muitas tentativas em pouco tempo. Tente novamente mais tarde.' using errcode = 'P0001';
  end if;
  insert into public.classificados_limites (ip_hash, acao) values (h, p_acao);
  if random() < 0.02 then delete from public.classificados_limites where created_at < now() - interval '3 days'; end if;
end $$;

create or replace function public._sem_acento(t text) returns text
language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
$$;

revoke execute on function public._ip_hash(), public._limite(text, int, interval), public._sem_acento(text), public._classificados_aprovacao() from public, anon, authenticated;

-- ---------- Funções que o site usa ----------
-- 1) Publicar (entra como "pendente"; devolve o código para remover depois)
create or replace function public.publicar_classificado(
  p_titulo text, p_categoria text, p_perfil text, p_estado text, p_cidade text, p_bairro text,
  p_descricao text, p_contato_tipo text, p_contato_valor text,
  p_site text default '', p_segundos int default 0
) returns text
language plpgsql security definer set search_path = public as $$
declare
  titulo text := trim(coalesce(p_titulo, ''));
  descricao text := trim(coalesce(p_descricao, ''));
  cidade text := trim(coalesce(p_cidade, ''));
  bairro text := nullif(trim(coalesce(p_bairro, '')), '');
  estado text := upper(trim(coalesce(p_estado, '')));
  tipo text := trim(coalesce(p_contato_tipo, ''));
  valor text := trim(coalesce(p_contato_valor, ''));
  geral text; codigo text; n int;
begin
  -- armadilha para robôs: campo escondido preenchido ou envio rápido demais = finge sucesso e não grava
  if coalesce(p_site, '') <> '' or coalesce(p_segundos, 0) < 3 then
    return upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  end if;

  if char_length(titulo) < 5 or char_length(titulo) > 80 then raise exception 'O título precisa ter de 5 a 80 caracteres.' using errcode = 'P0001'; end if;
  if char_length(descricao) < 20 or char_length(descricao) > 500 then raise exception 'A descrição precisa ter de 20 a 500 caracteres.' using errcode = 'P0001'; end if;
  if char_length(cidade) < 2 or char_length(cidade) > 80 or char_length(coalesce(bairro, '')) > 80 then raise exception 'Confira a cidade e o bairro.' using errcode = 'P0001'; end if;
  if p_categoria not in ('Casais Procuram', 'Singles Procuram', 'Festas & Eventos', 'Serviços & Produtos') then raise exception 'Escolha uma categoria.' using errcode = 'P0001'; end if;
  if p_perfil not in ('Casal Ele/Ela', 'Casal Ela/Ela', 'Casal Ele/Ele', 'Single Feminina', 'Single Masculino', 'Organizador / Empresa') then raise exception 'Escolha um perfil.' using errcode = 'P0001'; end if;
  if estado !~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$' then raise exception 'Escolha um estado.' using errcode = 'P0001'; end if;

  geral := public._sem_acento(titulo || ' ' || descricao);
  if geral ~ '(https?://|www\.|\.com|\.net|t\.me/|wa\.me/)' then
    raise exception 'Não coloque links no título ou na descrição. Use o campo de contato.' using errcode = 'P0001';
  end if;
  if regexp_replace(geral, '[\s().+-]', '', 'g') ~ '[0-9]{8,}' or geral ~ '@[a-z0-9_.]{3,}' or geral ~ '[a-z0-9._-]+@[a-z0-9-]+\.' then
    raise exception 'Não coloque telefone, e-mail ou @ no título ou na descrição. Use o campo de contato.' using errcode = 'P0001';
  end if;
  if geral ~ '\m(acompanhante|garota de programa|garotas de programa|miche|massagem com final feliz|valor por hora|menor de idade|novinha|ninfeta|ninfetinha)\M'
     or geral ~ '\m(1[0-7])\s*(anos|aninhos)\M' or geral ~ '\m(menina|menino|garota|garoto) de [0-9]+' then
    raise exception 'O anúncio contém termos não permitidos (acompanhantes pagos, programas ou menores de idade). Revise o texto.' using errcode = 'P0001';
  end if;
  if p_categoria in ('Casais Procuram', 'Singles Procuram') and geral ~ '(r\$|\mpix\M|\mcache\M|\mpago\M)' then
    raise exception 'Anúncios pessoais não podem envolver pagamento. Revise o texto.' using errcode = 'P0001';
  end if;

  if tipo = 'WhatsApp' then
    valor := regexp_replace(valor, '[^0-9]', '', 'g');
    if char_length(valor) < 10 or char_length(valor) > 13 then raise exception 'Informe o WhatsApp com DDD, só números.' using errcode = 'P0001'; end if;
  elsif tipo in ('Telegram', 'Instagram') then
    valor := regexp_replace(valor, '^@', '');
    if valor !~ '^[A-Za-z0-9_.]{3,32}$' then raise exception 'Informe o usuário de % sem espaços (ex.: @seu_usuario).', tipo using errcode = 'P0001'; end if;
  elsif tipo = 'E-mail' then
    if valor !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(valor) > 120 then raise exception 'Informe um e-mail válido.' using errcode = 'P0001'; end if;
  else
    raise exception 'Escolha o tipo de contato.' using errcode = 'P0001';
  end if;

  select count(*) into n from public.classificados where contato_valor = valor and status in ('pendente', 'ativo') and expires_at > now();
  if n >= 3 then raise exception 'Este contato já tem 3 anúncios no ar. Remova um antes de publicar outro.' using errcode = 'P0001'; end if;

  perform public._limite('publicar', 3, interval '24 hours');

  codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.classificados (titulo, categoria, perfil, estado, cidade, bairro, descricao, contato_tipo, contato_valor, codigo_hash, ip_hash)
  values (titulo, p_categoria, p_perfil, estado, cidade, bairro, descricao, tipo, valor, md5(codigo), public._ip_hash());
  return codigo;
end $$;

-- 2) Ver contato (só de anúncio ativo; limitado por IP para dificultar cópia em massa)
create or replace function public.ver_contato(p_id uuid)
returns table (contato_tipo text, contato_valor text)
language plpgsql security definer set search_path = public as $$
begin
  perform public._limite('contato', 150, interval '1 hour');
  return query select c.contato_tipo, c.contato_valor from public.classificados c
    where c.id = p_id and c.status = 'ativo' and c.expires_at > now();
end $$;

-- 3) Denunciar (1 por pessoa; com 3 denúncias o anúncio sai do ar e volta para moderação)
create or replace function public.denunciar(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h text := public._ip_hash(); n int;
begin
  if h is null then raise exception 'Não foi possível registrar a denúncia agora.' using errcode = 'P0001'; end if;
  perform public._limite('denuncia', 20, interval '24 hours');
  insert into public.classificados_denuncias (anuncio_id, ip_hash)
    select id, h from public.classificados where id = p_id and status = 'ativo'
    on conflict do nothing;
  select count(*) into n from public.classificados_denuncias where anuncio_id = p_id;
  update public.classificados set denuncias = n,
    status = case when n >= 3 and status = 'ativo' then 'pendente' else status end
    where id = p_id;
end $$;

-- 4) Remover o próprio anúncio com o código recebido ao publicar
create or replace function public.remover_classificado(p_codigo text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public._limite('remover', 10, interval '1 hour');
  delete from public.classificados where codigo_hash = md5(upper(trim(coalesce(p_codigo, '')))) and char_length(trim(coalesce(p_codigo, ''))) >= 8;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke execute on function public.publicar_classificado(text, text, text, text, text, text, text, text, text, text, int),
  public.ver_contato(uuid), public.denunciar(uuid), public.remover_classificado(text) from public;
grant execute on function public.publicar_classificado(text, text, text, text, text, text, text, text, text, text, int),
  public.ver_contato(uuid), public.denunciar(uuid), public.remover_classificado(text) to anon, authenticated;

-- ---------- Limpeza opcional: apaga anúncios vencidos há mais de 90 dias ----------
-- (rode de vez em quando, ou agende em Database → Cron)
-- delete from public.classificados where expires_at < now() - interval '90 days';
