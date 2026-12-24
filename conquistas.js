/**
 * CONQUISTAS DO ALUNO • Central FJU
 *
 * Tudo é calculado a partir da lista de chamada: não existe tabela de conquistas.
 * Se o professor corrigir uma presença, a conquista se corrige junto.
 *
 * >>> NOVO PERÍODO: basta trocar a data de `inicio` abaixo. <<<
 */
const PERIODO_LETIVO = {
  inicio: '2026-11-22', // domingo da primeira semana de aula (AAAA-MM-DD)
  semanas: 13,          // 3 meses
  aulasPrevistas: 12    // aulas por turma no período (uma por semana)
};

const Conquistas = (() => {
  const CHAVE_VISTAS = 'central_fju_conquistas_vistas_v1';
  const MINIMO_FORMATURA = 0.75;
  const SEMANAS_MES = 4;

  const TRILHA = [
    { id: 'primeiro-passo', nome: 'Primeiro Passo', icone: 'broto' },
    { id: 'firme', nome: 'Firme', icone: 'chama', parte: 0.25 },
    { id: 'meio-caminho', nome: 'Meio Caminho', icone: 'raio', parte: 0.5 },
    { id: 'reta-final', nome: 'Reta Final', icone: 'alvo', parte: 0.75 },
    { id: 'formado', nome: 'Formado', icone: 'capelo' }
  ];

  const ICONES = {
    broto: '<path d="M12 21v-9"/><path d="M12 13c0-4-3-6-7-6 0 4 3 6 7 6Z"/><path d="M12 10c0-4 3-6 7-6 0 4-3 6-7 6Z"/>',
    chama: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2.5-5 0 2 1 3 2 3 1.5-2 .5-5 1.5-9Z"/>',
    raio: '<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z"/>',
    alvo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    capelo: '<path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c3 3 9 3 12 0v-5"/><path d="M22 9v6"/>',
    calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>',
    diamante: '<path d="M6 4h12l4 6-10 11L2 10l4-6Z"/><path d="M2 10h20M9 10l3 11 3-11"/>'
  };

  let ultimoHtml = '';
  let vistasMemoria = {};

  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /** Aulas dadas de uma turma: datas do período em que houve chamada. Aula cancelada não entra. */
  function aulasDadas(classId, chamada, fim) {
    const datas = new Set();
    chamada.forEach((r) => {
      if (r.present && r.classId === classId && r.lessonDate >= PERIODO_LETIVO.inicio && r.lessonDate <= fim) {
        datas.add(r.lessonDate);
      }
    });
    return datas;
  }

  /** Junta as turmas do mesmo curso (ex.: FJU DEV de terça e quinta) numa trilha só. */
  function calcular({ matriculas, grade, chamada, hoje }) {
    const fim = addDaysISO(PERIODO_LETIVO.inicio, PERIODO_LETIVO.semanas * 7 - 1);
    const encerrado = hoje > fim;
    const porId = new Map(grade.map((c) => [c.id, c]));
    const cursos = new Map();

    matriculas.forEach((m) => {
      const turma = porId.get(m.classId);
      if (!turma) return;
      const chave = semAcento(turma.name);
      if (!cursos.has(chave)) cursos.set(chave, { chave, nome: turma.name, matriculas: [] });
      cursos.get(chave).matriculas.push(m);
    });

    return [...cursos.values()].map((curso) => {
      const presentes = new Set(
        chamada.filter((r) => r.present).map((r) => `${r.enrollmentId}|${r.lessonDate}`)
      );
      const semanas = new Map(); // domingo -> true se foi a todas as aulas da semana
      let dadas = 0;
      let presencas = 0;

      curso.matriculas.forEach((m) => {
        aulasDadas(m.classId, chamada, fim).forEach((data) => {
          const veio = presentes.has(`${m.id}|${data}`);
          if (!veio && data === hoje) return; // a chamada de hoje ainda pode estar aberta
          dadas += 1;
          if (veio) presencas += 1;
          const domingo = getSundayOfWeek(data);
          semanas.set(domingo, veio && semanas.get(domingo) !== false);
        });
      });

      let seguidas = 0;
      let melhorSequencia = 0;
      [...semanas.keys()].sort().forEach((s) => {
        seguidas = semanas.get(s) ? seguidas + 1 : 0;
        melhorSequencia = Math.max(melhorSequencia, seguidas);
      });

      // Durante o período a meta é o previsto; no fim, vale o que realmente foi dado.
      const previstas = PERIODO_LETIVO.aulasPrevistas * curso.matriculas.length;
      const total = encerrado ? Math.max(dadas, Math.ceil(previstas / 2)) : previstas;

      const trilha = TRILHA.map((t) => {
        if (t.id === 'formado') {
          const meta = Math.ceil(total * MINIMO_FORMATURA);
          return { ...t, meta, ganha: encerrado && presencas >= meta };
        }
        const meta = t.parte ? Math.ceil(total * t.parte) : 1;
        return { ...t, meta, ganha: presencas >= meta };
      });

      const faltas = dadas - presencas;
      const especiais = [
        {
          id: 'mes-completo', nome: 'Mês Completo', icone: 'calendario',
          ganha: melhorSequencia >= SEMANAS_MES,
          texto: melhorSequencia >= SEMANAS_MES
            ? '4 semanas seguidas sem faltar'
            : `${seguidas} de ${SEMANAS_MES} semanas seguidas`
        },
        {
          id: 'presenca-de-ouro', nome: 'Presença de Ouro', icone: 'diamante', ouro: true,
          ganha: encerrado && faltas === 0 && presencas >= total,
          texto: faltas > 0
            ? 'Tente de novo no próximo período'
            : encerrado ? '100% de presença' : 'Não falte até o fim do período'
        }
      ];

      return { ...curso, presencas, total, encerrado, fim, trilha, especiais };
    }).sort((a, b) => b.presencas - a.presencas || a.nome.localeCompare(b.nome));
  }

  function proximoPasso(curso) {
    const proxima = curso.trilha.find((t) => !t.ganha);
    if (!proxima) return 'Trilha completa. Parabéns!';
    if (proxima.id === 'formado' && curso.presencas >= proxima.meta) {
      return `Presença garantida! Sua formatura sai em ${formatDateBR(addDaysISO(curso.fim, 1))}`;
    }
    if (curso.encerrado) return 'Período encerrado. Continue no próximo!';
    const faltam = proxima.meta - curso.presencas;
    return `${faltam === 1 ? 'Falta' : 'Faltam'} ${plural(faltam, 'aula', 'aulas')} para ${proxima.nome}`;
  }

  function medalha(item, nova) {
    const estado = item.ganha ? (item.ouro ? 'ganha ouro' : 'ganha') : 'bloqueada';
    return `<span class="medalha ${estado}${nova ? ' nova' : ''}" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[item.icone]}</svg>
    </span>`;
  }

  function htmlCurso(curso, novas) {
    const ehNova = (item) => novas.has(`${curso.chave}:${item.id}`);
    const ganhas = curso.trilha.filter((t) => t.ganha).length;
    const avanco = Math.max(0, ganhas - 1) / (curso.trilha.length - 1);
    const leitor = (item) => `<span class="sr-only">${item.ganha ? '(conquistada)' : '(bloqueada)'}</span>`;

    return `
      <article class="rounded-xl bg-[#0B1E47] border border-blue-800/70 p-4 space-y-4">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h4 class="text-base font-extrabold text-white">${escapeHTML(curso.nome)}</h4>
          <p class="text-xs font-semibold text-slate-300">${curso.presencas} de ${plural(curso.total, 'aula', 'aulas')}</p>
        </div>
        <ol class="trilha" style="--avanco:${avanco}">
          ${curso.trilha.map((t) => `
            <li>
              ${medalha(t, ehNova(t))}
              <span class="text-[11px] leading-tight font-bold ${t.ganha ? 'text-white' : 'text-slate-400'}">${t.nome}</span>
              ${leitor(t)}
            </li>`).join('')}
        </ol>
        <p class="text-xs font-bold text-fjuCyan">${proximoPasso(curso)}</p>
        <ul class="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3 pt-3 border-t border-blue-900/70">
          ${curso.especiais.map((e) => `
            <li class="flex items-center gap-3 min-w-0">
              ${medalha(e, ehNova(e))}
              <span class="min-w-0">
                <span class="block text-xs font-extrabold ${e.ganha ? 'text-white' : 'text-slate-300'}">${e.nome}</span>
                <span class="block text-[11px] text-slate-400">${e.texto}</span>
                ${leitor(e)}
              </span>
            </li>`).join('')}
        </ul>
      </article>`;
  }

  function lerVistas() {
    try {
      return JSON.parse(localStorage.getItem(CHAVE_VISTAS) || '{}') || {};
    } catch (_) {
      return vistasMemoria;
    }
  }

  /** Devolve só as conquistas que o aluno ainda não tinha visto neste aparelho. */
  function registrarNovas(aluno, ids) {
    const vistas = lerVistas();
    const antes = new Set(vistas[aluno] || []);
    const novas = ids.filter((id) => !antes.has(id));
    if (novas.length > 0) {
      vistas[aluno] = [...antes, ...novas];
      vistasMemoria = vistas;
      try {
        localStorage.setItem(CHAVE_VISTAS, JSON.stringify(vistas));
      } catch (_) {
        // Sem armazenamento: vale só para esta visita
      }
    }
    return new Set(novas);
  }

  function render(matriculas, aluno) {
    const secao = document.getElementById('studentAchievementsSection');
    const lista = document.getElementById('studentAchievementsContainer');
    if (!secao || !lista) return;

    const cursos = calcular({
      matriculas,
      grade: state.schedule,
      chamada: state.rollCallRecords,
      hoje: getTodayISOInTZ()
    });
    secao.classList.toggle('hidden', cursos.length === 0);
    if (cursos.length === 0) {
      ultimoHtml = '';
      return;
    }

    const ganhas = cursos.flatMap((c) =>
      [...c.trilha, ...c.especiais].filter((i) => i.ganha).map((i) => ({ id: `${c.chave}:${i.id}`, nome: i.nome, curso: c.nome }))
    );
    const base = cursos.map((c) => htmlCurso(c, new Set())).join('');
    if (base === ultimoHtml) return; // nada mudou: não repinta nem repete a animação
    ultimoHtml = base;

    const prefixo = PERIODO_LETIVO.inicio;
    const novas = new Set(
      [...registrarNovas(aluno, ganhas.map((g) => `${prefixo}|${g.id}`))].map((id) => id.slice(prefixo.length + 1))
    );

    document.getElementById('studentAchievementsBadge').textContent = plural(ganhas.length, 'conquista', 'conquistas');
    document.getElementById('studentAchievementsPeriod').textContent =
      `Período de ${formatDateBR(PERIODO_LETIVO.inicio)} a ${formatDateBR(cursos[0].fim)}`;
    lista.innerHTML = cursos.map((c) => htmlCurso(c, novas)).join('');

    if (novas.size === 1) {
      const g = ganhas.find((x) => novas.has(x.id));
      showToast(`Nova conquista: ${g.nome} em ${g.curso}!`, 'success');
    } else if (novas.size > 1) {
      showToast(`Você tem ${novas.size} novas conquistas!`, 'success');
    }
  }

  return { calcular, render };
})();
