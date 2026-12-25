-- ETAPA 2 • Perfis da equipe e PIN do aluno. O site atual continua funcionando.
-- Antes: crie o primeiro ADM em Authentication > Users e troque o e-mail e o nome abaixo.
begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- Equipe ----------
create table if not exists public.equipe (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nome text not null,
  email text not null,
  tipo text not null check (tipo in ('admin', 'professor')),
  ativo boolean not null default true,
  trocar_senha boolean not null default true,
  criado_em timestamptz not null default now()
);

do $$
declare
  v_email text := 'EMAIL_DO_PRIMEIRO_ADM';
  v_nome text := 'NOME_DO_PRIMEIRO_ADM';
begin
  insert into public.equipe (user_id, nome, email, tipo, trocar_senha)
  select id, v_nome, email, 'admin', false from auth.users where lower(email) = lower(v_email)
  on conflict (user_id) do nothing;
  if not exists (select 1 from public.equipe where tipo = 'admin') then
    raise exception 'Usuário % não encontrado. Crie em Authentication > Users e rode de novo.', v_email;
  end if;
end $$;

-- 'admin', 'professor' ou nulo. Quem ainda usa a senha provisória não tem acesso a dados.
create or replace function public.papel() returns text
language sql stable security definer set search_path = '' as $$
  select tipo from public.equipe where user_id = (select auth.uid()) and ativo and not trocar_senha
$$;

alter table public.equipe enable row level security;
drop policy if exists "equipe: ver" on public.equipe;
create policy "equipe: ver" on public.equipe for select to authenticated
  using (user_id = (select auth.uid()) or (select public.papel()) = 'admin');
revoke all on public.equipe from anon, authenticated;
grant select on public.equipe to authenticated;
grant all on public.equipe to service_role; -- só a função "equipe" grava aqui

-- ---------- Alunos, PIN e sessões ----------
create table if not exists public.alunos (
  whatsapp text primary key, -- só números
  nome text not null,
  tribo text not null default '',
  pin_hash text,
  tentativas int not null default 0,
  bloqueado_ate timestamptz,
  criado_em timestamptz not null default now()
);
create table if not exists public.alunos_sessoes (
  token_hash text primary key,
  whatsapp text not null references public.alunos (whatsapp) on update cascade on delete cascade,
  expira_em timestamptz not null default now() + interval '180 days'
);
create index if not exists alunos_sessoes_whatsapp on public.alunos_sessoes (whatsapp);
alter table public.alunos enable row level security;
alter table public.alunos_sessoes enable row level security;
revoke all on public.alunos, public.alunos_sessoes from anon, authenticated;

create or replace function public.so_numeros(p text) returns text
language sql immutable set search_path = '' as $$ select regexp_replace(coalesce(p, ''), '\D', '', 'g') $$;

create or replace function public.mascara_whatsapp(p text) returns text
language sql immutable set search_path = '' as $$
  select '(' || substr(d, 1, 2) || ') ' || substr(d, 3, 5) || '-' || substr(d, 8) from (select public.so_numeros(p) d) x
$$;

-- A tribo do aluno entrou no site, mas a coluna ainda não existia no banco
alter table public.alunos_aulas add column if not exists tribe text;

insert into public.alunos (whatsapp, nome, tribo)
select distinct on (public.so_numeros(whatsapp)) public.so_numeros(whatsapp), student_name, coalesce(tribe, '')
from public.alunos_aulas where length(public.so_numeros(whatsapp)) >= 10
order by public.so_numeros(whatsapp), created_at desc
on conflict (whatsapp) do nothing;

-- Matrícula feita ou corrigida pela equipe mantém o cadastro do aluno em dia (e o PIN dele)
create or replace function public.sincronizar_aluno() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_novo text := public.so_numeros(new.whatsapp);
begin
  if length(v_novo) < 10 then return new; end if;
  if tg_op = 'UPDATE' and public.so_numeros(old.whatsapp) <> v_novo
     and not exists (select 1 from public.alunos where whatsapp = v_novo) then
    update public.alunos set whatsapp = v_novo where whatsapp = public.so_numeros(old.whatsapp);
  end if;
  insert into public.alunos (whatsapp, nome, tribo) values (v_novo, new.student_name, coalesce(new.tribe, ''))
  on conflict (whatsapp) do update set nome = excluded.nome, tribo = excluded.tribo;
  return new;
end $$;
drop trigger if exists sincronizar_aluno on public.alunos_aulas;
create trigger sincronizar_aluno after insert or update of whatsapp, student_name, tribe on public.alunos_aulas
  for each row execute function public.sincronizar_aluno();

create or replace function public.aluno_da_sessao(p_token text) returns text
language sql stable security definer set search_path = '' as $$
  select whatsapp from public.alunos_sessoes
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expira_em > now()
$$;

create or replace function public.abrir_sessao(p_whatsapp text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from public.alunos_sessoes where expira_em < now();
  insert into public.alunos_sessoes (token_hash, whatsapp)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_whatsapp);
  return v_token;
end $$;

-- Cria o PIN de quem ainda não tem: aluno novo ou cadastrado pelo professor
create or replace function public.aluno_criar_pin(p_whatsapp text, p_pin text, p_nome text default null, p_tribo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.so_numeros(p_whatsapp);
  v_aluno public.alunos;
begin
  if length(v_whats) not in (10, 11) then return jsonb_build_object('status', 'whatsapp_invalido'); end if;
  if p_pin !~ '^\d{4}$' then return jsonb_build_object('status', 'pin_invalido'); end if;
  if p_pin ~ '^(\d)\1{3}$' or p_pin in ('1234', '4321') then return jsonb_build_object('status', 'pin_fraco'); end if;

  select * into v_aluno from public.alunos where whatsapp = v_whats for update;
  if found and v_aluno.pin_hash is not null then return jsonb_build_object('status', 'ja_tem_pin'); end if;
  if not found then
    if length(trim(coalesce(p_nome, ''))) < 2 then return jsonb_build_object('status', 'nao_encontrado'); end if;
    insert into public.alunos (whatsapp, nome, tribo)
    values (v_whats, left(trim(p_nome), 120), left(coalesce(p_tribo, ''), 40));
  end if;
  update public.alunos
  set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), tentativas = 0, bloqueado_ate = null
  where whatsapp = v_whats;
  return jsonb_build_object('status', 'ok', 'token', public.abrir_sessao(v_whats));
end $$;

create or replace function public.aluno_entrar(p_whatsapp text, p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.so_numeros(p_whatsapp);
  v_aluno public.alunos;
  v_erros int;
begin
  select * into v_aluno from public.alunos where whatsapp = v_whats for update;
  if not found then return jsonb_build_object('status', 'nao_encontrado'); end if;
  if v_aluno.pin_hash is null then return jsonb_build_object('status', 'sem_pin'); end if;
  if v_aluno.bloqueado_ate > now() then
    return jsonb_build_object('status', 'bloqueado', 'minutos', ceil(extract(epoch from v_aluno.bloqueado_ate - now()) / 60));
  end if;
  if v_aluno.pin_hash = extensions.crypt(coalesce(p_pin, ''), v_aluno.pin_hash) then
    update public.alunos set tentativas = 0, bloqueado_ate = null where whatsapp = v_whats;
    return jsonb_build_object('status', 'ok', 'token', public.abrir_sessao(v_whats));
  end if;

  -- A cada 5 erros bloqueia: 15 minutos, depois 1 hora, depois 1 dia
  v_erros := v_aluno.tentativas + 1;
  update public.alunos set tentativas = v_erros, bloqueado_ate = case
    when v_erros % 5 <> 0 then null
    when v_erros = 5 then now() + interval '15 minutes'
    when v_erros = 10 then now() + interval '1 hour'
    else now() + interval '1 day' end
  where whatsapp = v_whats;
  return jsonb_build_object('status', 'pin_errado', 'restantes', (5 - v_erros % 5) % 5);
end $$;

create or replace function public.aluno_sair(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.alunos_sessoes where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

-- Tudo o que a área do aluno mostra: só os dados dele, mais as datas em que houve aula
create or replace function public.aluno_dados(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
begin
  if v_whats is null then return jsonb_build_object('status', 'sessao_invalida'); end if;
  return (
    with minhas as (select id, class_id, created_at from public.alunos_aulas where public.so_numeros(whatsapp) = v_whats)
    select jsonb_build_object(
      'status', 'ok',
      'nome', a.nome, 'whatsapp', public.mascara_whatsapp(a.whatsapp), 'tribo', a.tribo,
      'matriculas', coalesce((select jsonb_agg(to_jsonb(m)) from minhas m), '[]'),
      'presencas', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'class_id', c.class_id, 'lesson_date', c.lesson_date, 'enrollment_id', c.enrollment_id))
        from public.chamada_presencas c join minhas m on m.id = c.enrollment_id where c.present and c.arquivado_em is null), '[]'),
      'aulas_dadas', coalesce((select jsonb_agg(d) from (
        select distinct c.class_id, c.lesson_date from public.chamada_presencas c
        where c.present and c.arquivado_em is null and c.class_id in (select class_id from minhas)) d), '[]')
    ) from public.alunos a where a.whatsapp = v_whats
  );
end $$;

create or replace function public.aluno_matricular(p_token text, p_class_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
  v_aluno public.alunos;
  v_id text;
begin
  if v_whats is null then return jsonb_build_object('status', 'sessao_invalida'); end if;
  if not exists (select 1 from public.grade_aulas where id = p_class_id) then return jsonb_build_object('status', 'aula_invalida'); end if;
  select * into v_aluno from public.alunos where whatsapp = v_whats for update;
  if not exists (select 1 from public.alunos_aulas where class_id = p_class_id and public.so_numeros(whatsapp) = v_whats) then
    v_id := 'enr-' || p_class_id || '-' || v_whats;
    if exists (select 1 from public.alunos_aulas where id = v_id) then
      v_id := v_id || '-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    end if;
    insert into public.alunos_aulas (id, class_id, student_name, whatsapp, tribe)
    values (v_id, p_class_id, v_aluno.nome, public.mascara_whatsapp(v_whats), v_aluno.tribo);
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

create or replace function public.aluno_sair_da_aula(p_token text, p_matricula text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
begin
  if v_whats is null then return jsonb_build_object('status', 'sessao_invalida'); end if;
  delete from public.alunos_aulas where id = p_matricula and public.so_numeros(whatsapp) = v_whats;
  return jsonb_build_object('status', 'ok');
end $$;

create or replace function public.aluno_atualizar(p_token text, p_nome text, p_whatsapp text, p_tribo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
  v_novo text := public.so_numeros(p_whatsapp);
  v_nome text := left(trim(coalesce(p_nome, '')), 120);
  v_ids text[];
begin
  if v_whats is null then return jsonb_build_object('status', 'sessao_invalida'); end if;
  if length(v_novo) not in (10, 11) or length(v_nome) < 2 then return jsonb_build_object('status', 'dados_invalidos'); end if;
  if v_novo <> v_whats and exists (select 1 from public.alunos where whatsapp = v_novo) then
    return jsonb_build_object('status', 'numero_em_uso');
  end if;
  select array_agg(id) into v_ids from public.alunos_aulas where public.so_numeros(whatsapp) = v_whats;
  update public.alunos set whatsapp = v_novo, nome = v_nome, tribo = left(coalesce(p_tribo, ''), 40) where whatsapp = v_whats;
  update public.alunos_aulas set student_name = v_nome, whatsapp = public.mascara_whatsapp(v_novo), tribe = left(coalesce(p_tribo, ''), 40) where id = any (v_ids);
  update public.chamada_presencas set student_name = v_nome, whatsapp = public.mascara_whatsapp(v_novo) where enrollment_id = any (v_ids);
  return jsonb_build_object('status', 'ok');
end $$;

-- Quantos alunos há em cada aula, sem dizer quem são
create or replace function public.resumo_aulas() returns table (class_id text, total bigint)
language sql stable security definer set search_path = '' as $$
  select class_id, count(*) from public.alunos_aulas group by class_id
$$;

-- ---------- Ações da equipe sobre alunos ----------
create or replace function public.liberar_pin(p_whatsapp text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.so_numeros(p_whatsapp);
begin
  if public.papel() is null then raise exception 'Sem permissão' using errcode = '42501'; end if;
  delete from public.alunos_sessoes where whatsapp = v_whats;
  update public.alunos set pin_hash = null, tentativas = 0, bloqueado_ate = null where whatsapp = v_whats;
  return found;
end $$;

create or replace function public.remover_aluno(p_whatsapp text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.so_numeros(p_whatsapp);
begin
  if public.papel() is distinct from 'admin' then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if length(v_whats) < 10 then raise exception 'WhatsApp inválido'; end if;
  delete from public.chamada_presencas where public.so_numeros(whatsapp) = v_whats;
  delete from public.alunos_aulas where public.so_numeros(whatsapp) = v_whats;
  delete from public.alunos where whatsapp = v_whats;
end $$;

-- ---------- Quem pode chamar o quê ----------
revoke execute on function public.papel(), public.sincronizar_aluno(), public.aluno_da_sessao(text), public.abrir_sessao(text),
  public.aluno_criar_pin(text, text, text, text), public.aluno_entrar(text, text), public.aluno_sair(text), public.aluno_dados(text),
  public.aluno_matricular(text, text), public.aluno_sair_da_aula(text, text), public.aluno_atualizar(text, text, text, text),
  public.resumo_aulas(), public.liberar_pin(text), public.remover_aluno(text)
  from public, anon, authenticated;
grant execute on function public.aluno_criar_pin(text, text, text, text), public.aluno_entrar(text, text), public.aluno_sair(text),
  public.aluno_dados(text), public.aluno_matricular(text, text), public.aluno_sair_da_aula(text, text),
  public.aluno_atualizar(text, text, text, text), public.resumo_aulas() to anon, authenticated;
grant execute on function public.papel(), public.liberar_pin(text), public.remover_aluno(text) to authenticated;

commit;
notify pgrst, 'reload schema';
select nome, email, tipo from public.equipe;
