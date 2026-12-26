-- ORGULHO DA TRIBO • Posição do aluno entre os mais presentes da tribo dele.
-- Não muda nenhum dado. Pode rodar mais de uma vez. Se rodar o 01 de novo, rode este depois.
begin;

-- Conta as presenças do período atual, em todas as aulas. Devolve só os números do próprio aluno.
create or replace function public.posicao_na_tribo(p_whatsapp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with eu as (
    select whatsapp, tribo from public.alunos where whatsapp = p_whatsapp and tribo not in ('', 'Sem tribo')
  ), placar as (
    select a.whatsapp, count(distinct (m.class_id, c.lesson_date)) as presencas
    from public.alunos a
    join eu on eu.tribo = a.tribo
    join public.alunos_aulas m on public.so_numeros(m.whatsapp) = a.whatsapp
    join public.grade_aulas g on g.id = m.class_id
    join public.chamada_presencas c on c.enrollment_id = m.id and c.present and c.arquivado_em is null
    -- Mesmo período usado nas outras conquistas (sem data definida: 3 meses desde 22/11/2026)
    cross join lateral (select coalesce(g.periodo_inicio, date '2026-11-22') as inicio,
      coalesce(nullif(g.duracao_semanas, 0), round(coalesce(nullif(g.duracao_meses, 0), 3) * 13 / 3.0))::int as semanas) p
    where c.lesson_date between p.inicio and p.inicio + p.semanas * 7 - 1
    group by a.whatsapp
  ), ordem as (
    select whatsapp, presencas, rank() over (order by presencas desc) as posicao from placar
  )
  select jsonb_build_object('tribo', eu.tribo, 'presencas', coalesce(o.presencas, 0), 'posicao', o.posicao)
  from eu left join ordem o on o.whatsapp = eu.whatsapp
$$;
revoke execute on function public.posicao_na_tribo(text) from public, anon, authenticated;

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
      'orgulho', public.posicao_na_tribo(v_whats),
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

commit;
notify pgrst, 'reload schema';
select case when pg_get_functiondef('public.aluno_dados(text)'::regprocedure) like '%orgulho%'
  and not has_function_privilege('anon', 'public.posicao_na_tribo(text)', 'execute')
  and has_function_privilege('anon', 'public.aluno_dados(text)', 'execute') then 'PRONTO' else 'REVISAR' end as orgulho_da_tribo;
