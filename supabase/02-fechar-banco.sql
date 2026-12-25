-- ETAPA 3 • Fecha o banco. Rode SÓ depois que o site novo estiver no ar e o login testado.
begin;

do $$
declare
  p record;
begin
  if not exists (select 1 from public.equipe where tipo = 'admin' and ativo and not trocar_senha) then
    raise exception 'Nenhum ADM pronto para entrar. Rode a etapa 2 antes.';
  end if;
  -- Regras antigas saem: no Postgres elas se somam, e uma regra aberta anularia as novas
  for p in select schemaname, tablename, policyname from pg_policies
    where (schemaname = 'public' and tablename in ('grade_aulas', 'alunos_aulas', 'chamada_presencas', 'checkin_sessoes', 'frequencia_aulas'))
       or (schemaname = 'storage' and tablename = 'objects' and coalesce(qual, '') || coalesce(with_check, '') like '%aula-fotos%')
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

alter table public.grade_aulas enable row level security;
alter table public.alunos_aulas enable row level security;
alter table public.chamada_presencas enable row level security;
alter table public.checkin_sessoes enable row level security; -- sem uso: fica trancada
alter table public.frequencia_aulas enable row level security;

revoke all on public.grade_aulas, public.alunos_aulas, public.chamada_presencas, public.checkin_sessoes, public.frequencia_aulas from anon, authenticated;
grant select on public.grade_aulas to anon;
grant select, insert, update, delete on public.grade_aulas, public.alunos_aulas, public.chamada_presencas, public.frequencia_aulas to authenticated;

create policy "grade: todos veem" on public.grade_aulas for select to anon, authenticated using (true);
create policy "grade: adm cria" on public.grade_aulas for insert to authenticated with check ((select public.papel()) = 'admin');
create policy "grade: adm edita" on public.grade_aulas for update to authenticated
  using ((select public.papel()) = 'admin') with check ((select public.papel()) = 'admin');
create policy "grade: adm exclui" on public.grade_aulas for delete to authenticated using ((select public.papel()) = 'admin');

create policy "matriculas: equipe ve" on public.alunos_aulas for select to authenticated using ((select public.papel()) is not null);
create policy "matriculas: equipe cria" on public.alunos_aulas for insert to authenticated with check ((select public.papel()) is not null);
create policy "matriculas: equipe edita" on public.alunos_aulas for update to authenticated
  using ((select public.papel()) is not null) with check ((select public.papel()) is not null);
create policy "matriculas: adm exclui" on public.alunos_aulas for delete to authenticated using ((select public.papel()) = 'admin');

create policy "chamada: equipe ve" on public.chamada_presencas for select to authenticated using ((select public.papel()) is not null);
create policy "chamada: equipe cria" on public.chamada_presencas for insert to authenticated with check ((select public.papel()) is not null);
create policy "chamada: equipe edita" on public.chamada_presencas for update to authenticated
  using ((select public.papel()) is not null) with check ((select public.papel()) is not null);
create policy "chamada: adm exclui" on public.chamada_presencas for delete to authenticated using ((select public.papel()) = 'admin');

create policy "lancamentos: equipe" on public.frequencia_aulas for all to authenticated
  using ((select public.papel()) is not null) with check ((select public.papel()) is not null);

create policy "aula-fotos: equipe" on storage.objects for all to authenticated
  using (bucket_id = 'aula-fotos' and (select public.papel()) is not null)
  with check (bucket_id = 'aula-fotos' and (select public.papel()) is not null);

commit;
notify pgrst, 'reload schema';

-- Confira: nenhuma linha com "anon" ou "public" além de "grade: todos veem"
select schemaname, tablename, policyname, roles, cmd from pg_policies
where schemaname = 'public' or (schemaname = 'storage' and tablename = 'objects') order by 1, 2, 3;
