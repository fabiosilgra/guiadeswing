-- =====================================================================
-- GUIA DE SWING · CLASSIFICADOS v2 · email obrigatório, foto, recusa com edição
-- Rode DEPOIS do 01-criar-tabelas.sql (que você já rodou antes).
-- Como usar: Supabase → SQL Editor → New query → cole TUDO → Run.
-- Pode rodar de novo sem medo: o script é "idempotente".
--
-- O que muda:
--   • novo status "aguardando" (esperando a pessoa confirmar o email). Só depois
--     de confirmar o anúncio vira "pendente" e aparece na moderação.
--   • colunas novas: email (privado), foto, motivo da recusa, links de confirmação/edição.
--   • 2 pastas de fotos (Storage): uma privada (fotos esperando moderação) e uma
--     pública (só fotos de anúncios aprovados).
--   • o site passa a enviar anúncios pela função "classificados" (Edge Function),
--     que grava a foto e manda os emails. A função antiga publicar_classificado
--     deixa de aceitar envios direto do site.
-- Anúncios que já existem continuam como estão (sem email, sem foto).
-- =====================================================================

-- ---------- Colunas novas ----------
alter table public.classificados add column if not exists email                  text;
alter table public.classificados add column if not exists email_confirmado_em    timestamptz;
alter table public.classificados add column if not exists confirmacao_hash       text;
alter table public.classificados add column if not exists confirmacao_expira     timestamptz;
alter table public.classificados add column if not exists confirmacao_enviada_em timestamptz;
alter table public.classificados add column if not exists reenvios               int not null default 0;
alter table public.classificados add column if not exists foto_pendente          text;  -- caminho na pasta privada
alter table public.classificados add column if not exists foto_publica           text;  -- caminho na pasta pública (só aprovados)
alter table public.classificados add column if not exists motivo_recusa          text;
alter table public.classificados add column if not exists edicao_hash            text;
alter table public.classificados add column if not exists edicao_expira          timestamptz;
alter table public.classificados add column if not exists moderado_em            timestamptz;

alter table public.classificados drop constraint if exists classificados_status_check;
alter table public.classificados add constraint classificados_status_check
  check (status in ('aguardando', 'pendente', 'ativo', 'rejeitado'));

create index if not exists classificados_email_idx on public.classificados (lower(email));
create index if not exists classificados_confirmacao_idx on public.classificados (confirmacao_hash);
create index if not exists classificados_edicao_idx on public.classificados (edicao_hash);

-- ---------- Visão pública: agora com a foto (continua SEM contato e SEM email) ----------
create or replace view public.classificados_publicos as
  select id, created_at, titulo, categoria, perfil, estado, cidade, bairro, descricao, contato_tipo, foto_publica
  from public.classificados
  where status = 'ativo' and expires_at > now();
grant select on public.classificados_publicos to anon, authenticated;

-- ---------- Pastas de fotos (Storage) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('classificados-pendentes', 'classificados-pendentes', false, 3145728, array['image/jpeg']),
       ('classificados-fotos', 'classificados-fotos', true, 3145728, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- O moderador pode ver as fotos que esperam moderação (o site não pode).
drop policy if exists "moderador ve fotos pendentes" on storage.objects;
create policy "moderador ve fotos pendentes" on storage.objects for select to authenticated
  using (bucket_id = 'classificados-pendentes' and public.eh_moderador());

-- ---------- Funções internas ----------
create or replace function public._limite_ip(p_ip_hash text, p_acao text, p_max int, p_janela interval) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_ip_hash is null or p_ip_hash = '' then return; end if;
  select count(*) into n from public.classificados_limites where acao = p_acao and ip_hash = p_ip_hash and created_at > now() - p_janela;
  if n >= p_max then
    raise exception 'Muitas tentativas em pouco tempo. Tente novamente mais tarde.' using errcode = 'P0001';
  end if;
  insert into public.classificados_limites (ip_hash, acao) values (p_ip_hash, p_acao);
end $$;

create or replace function public._token() returns text
language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- Valida e normaliza os campos do anúncio. Devolve os valores limpos (jsonb).
create or replace function public._validar_classificado(p jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  titulo text := trim(coalesce(p ->> 'titulo', ''));
  descricao text := trim(coalesce(p ->> 'descricao', ''));
  cidade text := trim(coalesce(p ->> 'cidade', ''));
  bairro text := nullif(trim(coalesce(p ->> 'bairro', '')), '');
  estado text := upper(trim(coalesce(p ->> 'estado', '')));
  categoria text := coalesce(p ->> 'categoria', '');
  perfil text := coalesce(p ->> 'perfil', '');
  tipo text := trim(coalesce(p ->> 'contato_tipo', ''));
  valor text := trim(coalesce(p ->> 'contato_valor', ''));
  geral text;
begin
  if char_length(titulo) < 5 or char_length(titulo) > 80 then raise exception 'O título precisa ter de 5 a 80 caracteres.' using errcode = 'P0001'; end if;
  if char_length(descricao) < 20 or char_length(descricao) > 500 then raise exception 'A descrição precisa ter de 20 a 500 caracteres.' using errcode = 'P0001'; end if;
  if char_length(cidade) < 2 or char_length(cidade) > 80 or char_length(coalesce(bairro, '')) > 80 then raise exception 'Confira a cidade e o bairro.' using errcode = 'P0001'; end if;
  if categoria not in ('Casais Procuram', 'Singles Procuram', 'Festas & Eventos', 'Serviços & Produtos') then raise exception 'Escolha uma categoria.' using errcode = 'P0001'; end if;
  if perfil not in ('Casal Ele/Ela', 'Casal Ela/Ela', 'Casal Ele/Ele', 'Single Feminina', 'Single Masculino', 'Organizador / Empresa') then raise exception 'Escolha um perfil.' using errcode = 'P0001'; end if;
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
  if categoria in ('Casais Procuram', 'Singles Procuram') and geral ~ '(r\$|\mpix\M|\mcache\M|\mpago\M)' then
    raise exception 'Anúncios pessoais não podem envolver pagamento. Revise o texto.' using errcode = 'P0001';
  end if;

  if tipo = 'WhatsApp' then
    valor := regexp_replace(valor, '[^0-9]', '', 'g');
    if char_length(valor) < 10 or char_length(valor) > 13 then raise exception 'Informe o WhatsApp com DDD, só números.' using errcode = 'P0001'; end if;
  elsif tipo in ('Telegram', 'Instagram') then
    valor := regexp_replace(valor, '^@', '');
    if valor !~ '^[A-Za-z0-9_.]{3,32}$' then raise exception 'Informe o usuário de % sem espaços (ex.: @seu_usuario).', tipo using errcode = 'P0001'; end if;
  elsif tipo = 'E-mail' then
    if valor !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(valor) > 120 then raise exception 'Informe um e-mail de contato válido.' using errcode = 'P0001'; end if;
  else
    raise exception 'Escolha o tipo de contato.' using errcode = 'P0001';
  end if;

  return jsonb_build_object('titulo', titulo, 'descricao', descricao, 'cidade', cidade, 'bairro', bairro, 'estado', estado,
    'categoria', categoria, 'perfil', perfil, 'contato_tipo', tipo, 'contato_valor', valor);
end $$;

-- ---------- Funções usadas pela Edge Function (só com a chave secreta) ----------
-- 1) Cria o anúncio como "aguardando" e devolve o link de confirmação
create or replace function public.cls_criar(p_dados jsonb, p_email text, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; em text := lower(trim(coalesce(p_email, ''))); tok text := public._token(); novo uuid; n int;
begin
  if em !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or char_length(em) > 120 then
    raise exception 'Informe um email válido. Vamos mandar um link para confirmar.' using errcode = 'P0001';
  end if;
  v := public._validar_classificado(p_dados);

  select count(*) into n from public.classificados where lower(email) = em and status in ('aguardando', 'pendente', 'ativo') and expires_at > now();
  if n >= 3 then raise exception 'Este email já tem 3 anúncios no ar ou em análise. Remova um antes de publicar outro.' using errcode = 'P0001'; end if;
  select count(*) into n from public.classificados where contato_valor = v ->> 'contato_valor' and status in ('aguardando', 'pendente', 'ativo') and expires_at > now();
  if n >= 3 then raise exception 'Este contato já tem 3 anúncios no ar. Remova um antes de publicar outro.' using errcode = 'P0001'; end if;

  perform public._limite_ip(p_ip_hash, 'publicar', 3, interval '24 hours');

  insert into public.classificados (status, titulo, categoria, perfil, estado, cidade, bairro, descricao, contato_tipo, contato_valor,
    ip_hash, email, confirmacao_hash, confirmacao_expira, confirmacao_enviada_em)
  values ('aguardando', v ->> 'titulo', v ->> 'categoria', v ->> 'perfil', v ->> 'estado', v ->> 'cidade', v ->> 'bairro', v ->> 'descricao',
    v ->> 'contato_tipo', v ->> 'contato_valor', p_ip_hash, em, md5(tok), now() + interval '48 hours', now())
  returning id into novo;

  -- limpeza: anúncios nunca confirmados e limites antigos
  if random() < 0.05 then
    delete from public.classificados where status = 'aguardando' and confirmacao_expira < now() - interval '1 day';
    delete from public.classificados_limites where created_at < now() - interval '3 days';
  end if;
  return jsonb_build_object('id', novo, 'token', tok, 'email', em, 'titulo', v ->> 'titulo');
end $$;

-- 2) Novo link de confirmação (botão "reenviar"): no máximo 3 vezes, 1 a cada 2 minutos
create or replace function public.cls_reenviar(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.classificados; tok text := public._token();
begin
  select * into r from public.classificados where id = p_id and status = 'aguardando';
  if not found then raise exception 'Este anúncio já foi confirmado ou não existe mais.' using errcode = 'P0001'; end if;
  if r.reenvios >= 3 then raise exception 'Limite de reenvios atingido. Confira a caixa de spam ou faça um novo anúncio amanhã.' using errcode = 'P0001'; end if;
  if r.confirmacao_enviada_em > now() - interval '2 minutes' then raise exception 'Aguarde 2 minutos antes de pedir outro email.' using errcode = 'P0001'; end if;
  update public.classificados set confirmacao_hash = md5(tok), confirmacao_expira = now() + interval '48 hours',
    confirmacao_enviada_em = now(), reenvios = reenvios + 1 where id = p_id;
  return jsonb_build_object('id', r.id, 'token', tok, 'email', r.email, 'titulo', r.titulo);
end $$;

-- 3) Salva a edição feita pelo link do email de recusa e devolve para a moderação
create or replace function public.cls_editar(p_token text, p_dados jsonb, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.classificados; v jsonb;
begin
  perform public._limite_ip(p_ip_hash, 'editar', 10, interval '24 hours');
  select * into r from public.classificados where edicao_hash = md5(coalesce(p_token, '')) and status = 'rejeitado' and edicao_expira > now();
  if not found then raise exception 'Este link de edição expirou ou já foi usado.' using errcode = 'P0001'; end if;
  v := public._validar_classificado(p_dados);
  update public.classificados set titulo = v ->> 'titulo', categoria = v ->> 'categoria', perfil = v ->> 'perfil', estado = v ->> 'estado',
    cidade = v ->> 'cidade', bairro = v ->> 'bairro', descricao = v ->> 'descricao', contato_tipo = v ->> 'contato_tipo',
    contato_valor = v ->> 'contato_valor', status = 'pendente', edicao_hash = null, edicao_expira = null, created_at = now()
  where id = r.id;
  return jsonb_build_object('id', r.id, 'foto_pendente', r.foto_pendente);
end $$;

-- 4) Moderação: aprovar (gera um código novo de remoção para mandar no email)
create or replace function public.cls_aprovar(p_id uuid, p_foto_publica text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.classificados; cod text := upper(substr(public._token(), 1, 12));
begin
  update public.classificados set status = 'ativo', denuncias = 0, motivo_recusa = null, moderado_em = now(),
    foto_publica = p_foto_publica, codigo_hash = md5(cod), edicao_hash = null, edicao_expira = null
  where id = p_id returning * into r;
  if not found then raise exception 'Anúncio não encontrado.' using errcode = 'P0001'; end if;
  return jsonb_build_object('email', r.email, 'titulo', r.titulo, 'codigo', cod);
end $$;

-- 5) Moderação: recusar com motivo (gera o link de edição, válido por 7 dias)
create or replace function public.cls_recusar(p_id uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.classificados; tok text := public._token();
begin
  if char_length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Escreva o motivo da recusa.' using errcode = 'P0001'; end if;
  update public.classificados set status = 'rejeitado', motivo_recusa = left(trim(p_motivo), 500), moderado_em = now(),
    edicao_hash = md5(tok), edicao_expira = now() + interval '7 days', foto_publica = null
  where id = p_id returning * into r;
  if not found then raise exception 'Anúncio não encontrado.' using errcode = 'P0001'; end if;
  return jsonb_build_object('email', r.email, 'titulo', r.titulo, 'token', tok, 'motivo', r.motivo_recusa);
end $$;

-- 6) Remover o próprio anúncio pelo código (devolve as fotos para a função apagar)
create or replace function public.cls_remover(p_codigo text, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.classificados; c text := upper(trim(coalesce(p_codigo, '')));
begin
  perform public._limite_ip(p_ip_hash, 'remover', 10, interval '1 hour');
  if char_length(c) < 8 then return null; end if;
  delete from public.classificados where codigo_hash = md5(c) returning * into r;
  if not found then return null; end if;
  return jsonb_build_object('foto_pendente', r.foto_pendente, 'foto_publica', r.foto_publica);
end $$;

-- ---------- Funções que o próprio site chama (chave pública) ----------
-- Confirmar o email pelo link. Responde: 'ok', 'ja' (já confirmado) ou 'invalido'.
create or replace function public.confirmar_email(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare r public.classificados;
begin
  perform public._limite('confirmar', 30, interval '1 hour');
  if char_length(coalesce(p_token, '')) < 32 then return 'invalido'; end if;
  select * into r from public.classificados where confirmacao_hash = md5(p_token);
  if not found then return 'invalido'; end if;
  if r.status <> 'aguardando' then return 'ja'; end if;
  if r.confirmacao_expira < now() then return 'invalido'; end if;
  update public.classificados set status = 'pendente', email_confirmado_em = now() where id = r.id;
  return 'ok';
end $$;

-- Carregar o anúncio recusado para editar (sem email; com o motivo)
create or replace function public.carregar_edicao(p_token text)
returns table (titulo text, categoria text, perfil text, estado text, cidade text, bairro text, descricao text,
               contato_tipo text, contato_valor text, motivo_recusa text, tem_foto boolean)
language plpgsql security definer set search_path = public as $$
begin
  perform public._limite('carregar_edicao', 30, interval '1 hour');
  return query select c.titulo, c.categoria, c.perfil, c.estado, c.cidade, c.bairro, c.descricao, c.contato_tipo, c.contato_valor,
      c.motivo_recusa, c.foto_pendente is not null
    from public.classificados c
    where c.edicao_hash = md5(coalesce(p_token, '')) and c.status = 'rejeitado' and c.edicao_expira > now();
end $$;

-- ---------- Permissões ----------
revoke execute on function public._limite_ip(text, text, int, interval), public._token(), public._validar_classificado(jsonb),
  public.cls_criar(jsonb, text, text), public.cls_reenviar(uuid), public.cls_editar(text, jsonb, text),
  public.cls_aprovar(uuid, text), public.cls_recusar(uuid, text), public.cls_remover(text, text)
  from public, anon, authenticated;
grant execute on function public.cls_criar(jsonb, text, text), public.cls_reenviar(uuid), public.cls_editar(text, jsonb, text),
  public.cls_aprovar(uuid, text), public.cls_recusar(uuid, text), public.cls_remover(text, text) to service_role;

revoke execute on function public.confirmar_email(text), public.carregar_edicao(text) from public;
grant execute on function public.confirmar_email(text), public.carregar_edicao(text) to anon, authenticated;

-- O envio direto pelo site (sem email) fica fechado: agora tudo passa pela função "classificados".
revoke execute on function public.publicar_classificado(text, text, text, text, text, text, text, text, text, text, int) from anon, authenticated;
-- A remoção também passa pela função (para apagar a foto junto).
revoke execute on function public.remover_classificado(text) from anon, authenticated;

-- eh_moderador precisa poder ser chamada pelo moderador logado (a função confere quem é)
grant execute on function public.eh_moderador() to authenticated;
