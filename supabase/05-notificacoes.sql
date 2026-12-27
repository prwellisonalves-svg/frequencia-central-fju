-- NOTIFICAÇÕES NO CELULAR • Aparelhos dos alunos e envio automático.
-- Só cria coisas novas: nenhum dado existente muda. Pode rodar mais de uma vez.
-- Depende do 04-avisos.sql e da função "avisos" (supabase/functions/avisos).
create extension if not exists pg_cron;
create extension if not exists pg_net;

begin;

-- Chaves do envio: a função "avisos" cria as dela no primeiro uso. Ninguém precisa copiar nada.
create table if not exists public.push_config (
  id boolean primary key default true check (id),
  chave_publica text,
  chave_privada text,
  segredo text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into public.push_config (id) values (true) on conflict do nothing;

-- Presos à sessão: sair, liberar PIN ou remover o aluno desliga o aparelho junto
create table if not exists public.push_aparelhos (
  endpoint text primary key check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  token_hash text not null references public.alunos_sessoes (token_hash) on delete cascade,
  p256dh text not null check (char_length(p256dh) between 80 and 100),
  auth text not null check (char_length(auth) between 16 and 40),
  iniciado boolean not null default false, -- falso até separar o que é anterior à ativação
  criado_em timestamptz not null default now()
);
create index if not exists push_aparelhos_sessao on public.push_aparelhos (token_hash);

create table if not exists public.push_enviados (
  whatsapp text not null references public.alunos (whatsapp) on update cascade on delete cascade,
  aviso_id text not null,
  enviado_em timestamptz not null default now(),
  primary key (whatsapp, aviso_id)
);

alter table public.push_config enable row level security;
alter table public.push_aparelhos enable row level security;
alter table public.push_enviados enable row level security;
revoke all on public.push_config, public.push_aparelhos, public.push_enviados from public, anon, authenticated;
grant select, update on public.push_config to service_role;
grant select, update, delete on public.push_aparelhos to service_role;
grant select, insert, delete on public.push_enviados to service_role;

-- ---------- Usadas pelo site ----------
create or replace function public.push_chave() returns text
language sql stable security definer set search_path = '' as $$ select chave_publica from public.push_config $$;

create or replace function public.aluno_ligar_push(p_token text, p_endpoint text, p_p256dh text, p_auth text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
  v_hash text := encode(extensions.digest(p_token, 'sha256'), 'hex');
begin
  if v_whats is null then return false; end if;
  insert into public.push_aparelhos as p (endpoint, token_hash, p256dh, auth) values (p_endpoint, v_hash, p_p256dh, p_auth)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, token_hash = excluded.token_hash,
    -- Outra pessoa entrou neste aparelho: recomeça do zero
    iniciado = p.iniciado and exists (select 1 from public.alunos_sessoes s where s.token_hash = p.token_hash and s.whatsapp = v_whats);
  -- No máximo 5 aparelhos por aluno: saem os mais antigos
  delete from public.push_aparelhos where endpoint in (
    select p.endpoint from public.push_aparelhos p join public.alunos_sessoes s on s.token_hash = p.token_hash
    where s.whatsapp = v_whats and p.endpoint <> p_endpoint order by p.criado_em desc offset 4);
  return true;
end $$;

create or replace function public.aluno_desligar_push(p_token text, p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_aparelhos p using public.alunos_sessoes s
  where p.endpoint = p_endpoint and s.token_hash = p.token_hash and s.whatsapp = public.aluno_da_sessao(p_token)
$$;

-- ---------- Usadas só pela função "avisos" ----------
-- Tudo o que o sininho de cada aluno com aparelho ligado precisa para montar os avisos
create or replace function public.push_dados() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ligados as (
    select s.whatsapp, jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'iniciado', p.iniciado)) as aparelhos
    from public.push_aparelhos p join public.alunos_sessoes s on s.token_hash = p.token_hash
    where s.expira_em > now() group by s.whatsapp
  ), minhas as (
    select l.whatsapp, m.id, m.class_id, m.created_at
    from ligados l join public.alunos_aulas m on public.so_numeros(m.whatsapp) = l.whatsapp
  )
  select jsonb_build_object(
    'grade', coalesce((select jsonb_agg(to_jsonb(g)) from public.grade_aulas g), '[]'),
    'aulas_dadas', coalesce((select jsonb_agg(d) from (
      select distinct c.class_id, c.lesson_date from public.chamada_presencas c
      where c.present and c.arquivado_em is null and c.class_id in (select class_id from minhas)) d), '[]'),
    'recados', coalesce((select jsonb_agg(to_jsonb(v) - 'criado_por') from public.avisos v
      where v.criado_em > now() - interval '30 days' or v.data >= current_date), '[]'),
    'alunos', coalesce((select jsonb_agg(jsonb_build_object(
      'whatsapp', l.whatsapp, 'aparelhos', l.aparelhos, 'vistos', to_jsonb(a.avisos_vistos),
      'orgulho', public.posicao_na_tribo(l.whatsapp),
      'enviados', coalesce((select jsonb_agg(e.aviso_id) from public.push_enviados e where e.whatsapp = l.whatsapp), '[]'),
      'matriculas', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'class_id', m.class_id, 'created_at', m.created_at))
        from minhas m where m.whatsapp = l.whatsapp), '[]'),
      'presencas', coalesce((select jsonb_agg(jsonb_build_object('class_id', c.class_id, 'lesson_date', c.lesson_date, 'enrollment_id', c.enrollment_id))
        from public.chamada_presencas c join minhas m on m.id = c.enrollment_id
        where m.whatsapp = l.whatsapp and c.present and c.arquivado_em is null), '[]')
    )) from ligados l join public.alunos a on a.whatsapp = l.whatsapp), '[]'))
$$;

-- Reserva os avisos antes do envio: duas execuções ao mesmo tempo não mandam o mesmo aviso
create or replace function public.push_reservar(p_whatsapp text, p_ids text[]) returns setof text
language sql security definer set search_path = '' as $$
  insert into public.push_enviados (whatsapp, aviso_id) select p_whatsapp, id from unnest(p_ids) as id
  on conflict do nothing returning aviso_id
$$;

revoke execute on function public.push_chave(), public.aluno_ligar_push(text, text, text, text), public.aluno_desligar_push(text, text),
  public.push_dados(), public.push_reservar(text, text[]) from public, anon, authenticated;
grant execute on function public.push_chave(), public.aluno_ligar_push(text, text, text, text), public.aluno_desligar_push(text, text)
  to anon, authenticated;
grant execute on function public.push_dados(), public.push_reservar(text, text[]) to service_role;

commit;
notify pgrst, 'reload schema';

-- A cada 5 minutos o banco chama a função "avisos", que envia o que for novo
select cron.schedule('central-fju-avisos', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://spieqosfssugylecxvik.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', (select segredo from public.push_config)),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$cron$);
-- Limpeza semanal do que não é mais usado
select cron.schedule('central-fju-avisos-limpeza', '0 7 * * 1', $cron$
  delete from public.push_enviados where enviado_em < now() - interval '120 days';
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$cron$);

select case when has_table_privilege('anon', 'public.push_config', 'select') or has_table_privilege('authenticated', 'public.push_aparelhos', 'select')
  or has_function_privilege('anon', 'public.push_dados()', 'execute')
  or not has_function_privilege('anon', 'public.push_chave()', 'execute')
  or (select count(*) from cron.job where jobname like 'central-fju-avisos%') <> 2 then 'REVISAR' else 'PRONTO' end as notificacoes;
