-- AVISOS • Sininho do aluno e recados do ADM.
-- Só cria coisas novas: nenhum dado existente muda. Pode rodar mais de uma vez.
begin;

-- O que o aluno já leu fica no cadastro dele, para valer em qualquer aparelho
alter table public.alunos add column if not exists avisos_vistos text[] not null default '{}';

create table if not exists public.avisos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('recado', 'evento', 'cancelada')),
  titulo text not null check (char_length(btrim(titulo)) between 1 and 120),
  texto text not null default '' check (char_length(texto) <= 600),
  class_id text, -- vazio = todos os alunos
  data date,     -- dia da aula cancelada
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  check (tipo <> 'cancelada' or data is not null)
);
create index if not exists avisos_criado_em on public.avisos (criado_em desc);
alter table public.avisos enable row level security;
revoke all on public.avisos from public, anon, authenticated;
grant select, insert, delete on public.avisos to authenticated;
drop policy if exists "avisos: equipe ve" on public.avisos;
drop policy if exists "avisos: adm cria" on public.avisos;
drop policy if exists "avisos: adm exclui" on public.avisos;
create policy "avisos: equipe ve" on public.avisos for select to authenticated using ((select public.papel()) is not null);
create policy "avisos: adm cria" on public.avisos for insert to authenticated with check ((select public.papel()) = 'admin');
create policy "avisos: adm exclui" on public.avisos for delete to authenticated using ((select public.papel()) = 'admin');

-- Sem entrar, a pessoa recebe só os recados para todos. Com o PIN, também os das aulas dela.
create or replace function public.aluno_avisos(p_token text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with eu as (select public.aluno_da_sessao(p_token) as whatsapp)
  select jsonb_build_object(
    'vistos', coalesce((select to_jsonb(a.avisos_vistos) from public.alunos a join eu on eu.whatsapp = a.whatsapp), '[]'::jsonb),
    'recados', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'tipo', v.tipo, 'titulo', v.titulo, 'texto', v.texto,
        'class_id', v.class_id, 'data', v.data, 'criado_em', v.criado_em) order by v.criado_em desc)
      from public.avisos v
      where (v.criado_em > now() - interval '30 days' or v.data >= current_date)
        and (v.class_id is null or exists (
          select 1 from public.alunos_aulas m join eu on public.so_numeros(m.whatsapp) = eu.whatsapp where m.class_id = v.class_id))
    ), '[]'::jsonb))
$$;

create or replace function public.aluno_marcar_avisos(p_token text, p_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_whats text := public.aluno_da_sessao(p_token);
begin
  if v_whats is null or p_ids is null or cardinality(p_ids) > 200 then return; end if;
  -- Guarda os 300 mais recentes
  update public.alunos a set avisos_vistos = (
    select coalesce(array_agg(x.id order by x.ordem), '{}') from (
      select id, min(ordem) as ordem
      from unnest(p_ids || a.avisos_vistos) with ordinality as t(id, ordem)
      where char_length(id) between 1 and 200
      group by id order by min(ordem) limit 300
    ) x
  ) where a.whatsapp = v_whats;
end $$;

revoke execute on function public.aluno_avisos(text), public.aluno_marcar_avisos(text, text[]) from public, anon, authenticated;
grant execute on function public.aluno_avisos(text), public.aluno_marcar_avisos(text, text[]) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
select case when has_table_privilege('anon', 'public.avisos', 'select, insert, update, delete')
  or not (select relrowsecurity from pg_class where oid = 'public.avisos'::regclass)
  or not has_function_privilege('anon', 'public.aluno_avisos(text)', 'execute') then 'REVISAR' else 'PRONTO' end as avisos;
