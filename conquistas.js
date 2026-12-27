/**
 * CONQUISTAS DO ALUNO • Central FJU
 *
 * Tudo é calculado a partir da lista de chamada: não existe tabela de conquistas.
 * Se o professor corrigir uma presença, a conquista se corrige junto.
 *
 * A duração e o início de cada aula são definidos pelo ADM no card da aula.
 * Os valores abaixo valem só para a aula que ainda não foi configurada.
 */
const PERIODO_PADRAO = {
  inicio: '2026-11-22', // domingo da primeira semana de aula (AAAA-MM-DD)
  meses: 3
};

const Conquistas = (() => {
  const CHAVE_VISTAS = 'central_fju_conquistas_vistas_v1';
  const MINIMO_FORMATURA = 0.75;
  const SEMANAS_MES = 4;
  const ORGULHO_LUGARES = 3;
  const ORGULHO_MINIMO = 3; // presenças para entrar na disputa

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
    escudo: '<path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6l-8-3Z"/><path d="m12 8 1.2 2.5 2.7.4-2 1.9.5 2.7-2.4-1.3-2.4 1.3.5-2.7-2-1.9 2.7-.4L12 8Z"/>',
    diamante: '<path d="M6 4h12l4 6-10 11L2 10l4-6Z"/><path d="M2 10h20M9 10l3 11 3-11"/>'
  };

  let ultimoHtml = '';
  let vistasMemoria = {};
  let cursoAberto = null;      // chave do curso em destaque
  const medalhaAberta = {};    // chave do curso -> medalha escolhida pelo aluno

  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /** Opções do seletor do ADM: s = semanas, m = meses. */
  const DURACOES = [...Array.from({ length: 20 }, (_, i) => `s${i + 1}`), 'm3', 'm6', 'm12'];

  function nomeDuracao(codigo) {
    const n = Number(codigo.slice(1));
    return codigo[0] === 's' ? plural(n, 'semana', 'semanas') : plural(n, 'mês', 'meses');
  }

  /**
   * Período de uma aula, com uma aula por semana.
   * Em semanas a conta é exata; em meses há folga para feriados (3 meses = 13 semanas e 12 aulas).
   */
  function periodoDaAula(turma) {
    const inicio = turma.periodoInicio || PERIODO_PADRAO.inicio;
    const emSemanas = Number(turma.duracaoSemanas) || 0;
    const meses = Number(turma.duracaoMeses) || PERIODO_PADRAO.meses;
    const semanas = emSemanas || Math.round((meses * 13) / 3);
    return {
      inicio,
      semanas,
      duracao: emSemanas ? `s${emSemanas}` : `m${meses}`,
      aulas: emSemanas || meses * 4,
      fim: addDaysISO(inicio, semanas * 7 - 1)
    };
  }

  /** Aulas dadas de uma turma: datas do período em que houve chamada. Aula cancelada não entra. */
  function aulasDadas(classId, chamada, periodo) {
    const datas = new Set();
    chamada.forEach((r) => {
      if (r.present && r.classId === classId && r.lessonDate >= periodo.inicio && r.lessonDate <= periodo.fim) {
        datas.add(r.lessonDate);
      }
    });
    return datas;
  }

  /** Junta as turmas do mesmo curso (ex.: FJU DEV de terça e quinta) numa trilha só. */
  function calcular({ matriculas, grade, chamada, hoje }) {
    const porId = new Map(grade.map((c) => [c.id, c]));
    const cursos = new Map();

    matriculas.forEach((m) => {
      const turma = porId.get(m.classId);
      if (!turma) return;
      const chave = semAcento(turma.name);
      if (!cursos.has(chave)) cursos.set(chave, { chave, nome: turma.name, matriculas: [] });
      cursos.get(chave).matriculas.push({ ...m, periodo: periodoDaAula(turma) });
    });

    return [...cursos.values()].map((curso) => {
      const periodos = curso.matriculas.map((m) => m.periodo);
      const inicio = periodos.map((p) => p.inicio).sort()[0];
      const fim = periodos.map((p) => p.fim).sort().pop();
      const encerrado = hoje > fim;
      const aulas = []; // { data, veio } de cada aula dada
      const presentes = new Set(
        chamada.filter((r) => r.present).map((r) => `${r.enrollmentId}|${r.lessonDate}`)
      );
      const semanas = new Map(); // domingo -> true se foi a todas as aulas da semana
      let dadas = 0;
      let presencas = 0;

      curso.matriculas.forEach((m) => {
        aulasDadas(m.classId, chamada, m.periodo).forEach((data) => {
          const veio = presentes.has(`${m.id}|${data}`);
          if (!veio && data === hoje) return; // a chamada de hoje ainda pode estar aberta
          dadas += 1;
          aulas.push({ data, veio });
          if (veio) presencas += 1;
          const domingo = getSundayOfWeek(data);
          semanas.set(domingo, veio && semanas.get(domingo) !== false);
        });
      });

      let seguidas = 0;
      let melhorSequencia = 0;
      let semanaDoMes = null; // domingo da semana que completou o mês
      [...semanas.keys()].sort().forEach((s) => {
        seguidas = semanas.get(s) ? seguidas + 1 : 0;
        melhorSequencia = Math.max(melhorSequencia, seguidas);
        if (!semanaDoMes && seguidas >= SEMANAS_MES) semanaDoMes = s;
      });

      // Durante o período a meta é o previsto; no fim, vale o que realmente foi dado.
      const previstas = periodos.reduce((soma, p) => soma + p.aulas, 0);
      const total = encerrado ? Math.max(dadas, Math.ceil(previstas / 2)) : previstas;

      // Dia em que cada conquista foi ganha, para o sininho de avisos
      const vindas = aulas.filter((a) => a.veio).map((a) => a.data).sort();
      const depoisDoFim = addDaysISO(fim, 1);
      const diaDoMes = semanaDoMes && vindas.filter((d) => getSundayOfWeek(d) === semanaDoMes).pop();

      const trilha = TRILHA.map((t) => {
        if (t.id === 'formado') {
          const meta = Math.ceil(total * MINIMO_FORMATURA);
          return { ...t, meta, ganha: encerrado && presencas >= meta, em: depoisDoFim };
        }
        const meta = t.parte ? Math.ceil(total * t.parte) : 1;
        return { ...t, meta, ganha: presencas >= meta, em: vindas[meta - 1] };
      }).filter((t, i, todas) => t.id === 'formado' || i === 0 || t.meta > todas[i - 1].meta); // curso curto: sem etapas repetidas

      const faltas = dadas - presencas;
      const especiais = [
        {
          id: 'mes-completo', nome: 'Mês Completo', icone: 'calendario',
          ganha: melhorSequencia >= SEMANAS_MES,
          em: diaDoMes,
          texto: melhorSequencia >= SEMANAS_MES
            ? '4 semanas seguidas sem faltar'
            : `${seguidas} de ${SEMANAS_MES} semanas seguidas`
        },
        {
          id: 'presenca-de-ouro', nome: 'Presença de Ouro', icone: 'diamante', ouro: true,
          ganha: encerrado && faltas === 0 && presencas >= total,
          em: depoisDoFim,
          texto: faltas > 0
            ? 'Tente de novo no próximo período'
            : encerrado ? '100% de presença' : 'Não falte até o fim do período'
        }
      ].filter((e) => e.id !== 'mes-completo' || periodos.some((p) => p.semanas >= SEMANAS_MES)); // curso curto não tem mês para completar

      aulas.sort((a, b) => a.data.localeCompare(b.data));
      return { ...curso, presencas, seguidas, total, encerrado, inicio, fim, aulas, trilha, especiais };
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

  function comoGanhar(t, curso) {
    if (t.id === 'primeiro-passo') return 'Participe da sua primeira aula.';
    if (t.id === 'formado') {
      return `Participe de pelo menos ${t.meta} das ${curso.total} aulas. Sai no fim do período, em ${formatDateBR(curso.fim)}.`;
    }
    return `Participe de ${t.meta} aulas.`;
  }

  function medalha(item, nova) {
    const estado = item.ganha ? (item.ouro ? 'ganha ouro' : 'ganha') : 'bloqueada';
    return `<span class="medalha ${estado}${nova ? ' nova' : ''}" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[item.icone]}</svg>
    </span>`;
  }

  const botaoCompartilhar = (item) =>
    `<button type="button" data-compartilhar="${item.id}" class="btn-compartilhar">Compartilhar conquista</button>`;

  function htmlSeletor(cursos, aberto) {
    if (cursos.length < 2) return '';
    return `<div class="flex flex-wrap gap-2" role="group" aria-label="Escolha a aula">
      ${cursos.map((c) => `
        <button type="button" class="chip-curso" data-curso="${escapeHTML(c.chave)}" aria-pressed="${c === aberto}">
          ${escapeHTML(c.nome)}
        </button>`).join('')}
    </div>`;
  }

  function htmlCurso(curso, novas) {
    const ehNova = (item) => novas.has(`${curso.chave}:${item.id}`);
    const ganhas = curso.trilha.filter((t) => t.ganha).length;
    const passos = curso.trilha.length;
    const avanco = Math.max(0, ganhas - 1) / (passos - 1);
    const parte = Math.min(1, curso.presencas / curso.total);
    const proxima = curso.trilha.find((t) => !t.ganha);
    const aberta = curso.trilha.find((t) => t.id === medalhaAberta[curso.chave]) || proxima || curso.trilha[passos - 1];
    const leitor = (item) => `<span class="sr-only">${item.ganha ? '(conquistada)' : '(bloqueada)'}</span>`;
    const proximas = Math.max(0, curso.total - curso.aulas.length);
    const faltas = curso.aulas.filter((a) => !a.veio).length;
    const contagem = Math.min(curso.presencas, aberta.meta);

    return `
      <article class="painel-conquistas">
        <div class="resumo-curso">
          <div class="anel" style="--parte:${parte}">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="52" pathLength="1" />
              <circle class="anel-valor" cx="60" cy="60" r="52" pathLength="1" />
            </svg>
            <p><strong>${curso.presencas}</strong><span>de ${plural(curso.total, 'aula', 'aulas')}</span></p>
          </div>
          <div class="min-w-0 space-y-1.5">
            <h4 class="text-xl font-black text-fjuNavy">${escapeHTML(curso.nome)}</h4>
            <p class="text-base font-bold text-blue-700">${proximoPasso(curso)}</p>
            <p class="text-xs text-slate-600">${formatDateBR(curso.inicio)} a ${formatDateBR(curso.fim)}</p>
            ${curso.seguidas > 1 ? `<p class="text-sm font-bold text-amber-700">${curso.seguidas} semanas seguidas sem faltar</p>` : ''}
          </div>
        </div>

        <div class="space-y-3">
          <ol class="trilha" style="--avanco:${avanco};--passos:${passos}">
            ${curso.trilha.map((t) => `
              <li>
                <button type="button" data-medalha="${t.id}" aria-pressed="${t === aberta}" class="${t === proxima ? 'proxima' : ''}">
                  ${medalha(t, ehNova(t))}
                  <span class="text-xs leading-tight font-bold ${t.ganha || t === proxima ? 'text-fjuNavy' : 'text-slate-600'}">${t.nome}</span>
                  ${leitor(t)}
                </button>
              </li>`).join('')}
          </ol>

          <div class="detalhe-medalha" aria-live="polite">
            <div class="flex items-baseline justify-between gap-3">
              <p class="text-sm font-extrabold text-fjuNavy">${aberta.nome}</p>
              <p class="text-xs font-bold ${aberta.ganha ? 'text-emerald-700' : 'text-slate-600'}">${aberta.ganha ? 'Conquistada!' : `${contagem} de ${aberta.meta}`}</p>
            </div>
            <p class="text-sm text-slate-600">${comoGanhar(aberta, curso)}</p>
            <div class="barra" aria-hidden="true"><span style="--parte:${contagem / aberta.meta}"></span></div>
            ${aberta.ganha ? botaoCompartilhar(aberta) : ganhas > 0 ? '<p class="text-xs text-slate-600">Toque em uma medalha azul para compartilhar.</p>' : ''}
          </div>
        </div>

        <div class="space-y-2">
          <p class="text-sm font-extrabold text-fjuNavy">Sua presença, aula por aula</p>
          <div class="cartela" aria-hidden="true">
            ${curso.aulas.map((a) => `<i class="${a.veio ? 'veio' : 'faltou'}" title="${formatDateBR(a.data)}: ${a.veio ? 'presente' : 'falta'}"></i>`).join('')}${'<i></i>'.repeat(proximas)}
          </div>
          <p class="text-xs text-slate-600">
            ${plural(curso.presencas, 'presença', 'presenças')}, ${plural(faltas, 'falta', 'faltas')}${curso.encerrado ? '' : ` e ${plural(proximas, 'aula', 'aulas')} pela frente`}
          </p>
        </div>

        <div class="space-y-2">
          <p class="text-sm font-extrabold text-fjuNavy">Desafios especiais</p>
          <ul class="grid grid-cols-1 min-[480px]:grid-cols-2 gap-3">
            ${curso.especiais.map((e) => `
              <li class="flex items-center gap-3 min-w-0">
                ${medalha(e, ehNova(e))}
                <span class="min-w-0">
                  <span class="block text-sm font-extrabold ${e.ganha ? 'text-fjuNavy' : 'text-fjuNavy'}">${e.nome}</span>
                  <span class="block text-xs text-slate-600">${e.texto}</span>
                  ${leitor(e)}
                  ${e.ganha ? botaoCompartilhar(e) : ''}
                </span>
              </li>`).join('')}
          </ul>
        </div>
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
    if (state.isDemoMode) return new Set();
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

  /** Orgulho da Tribo: vale para todas as aulas juntas. A posição vem pronta do banco, sem dados de outros alunos. */
  function orgulhoDaTribo() {
    const o = state.orgulho;
    if (o === undefined) return null;
    const item = { id: 'orgulho-da-tribo', nome: 'Orgulho da Tribo', icone: 'escudo' };
    if (o === null) return { ...item, ganha: false, texto: 'Escolha a sua tribo em Meus dados para participar.' };
    const faltam = ORGULHO_MINIMO - o.presencas;
    const ganha = faltam <= 0 && o.posicao <= ORGULHO_LUGARES;
    return {
      ...item,
      ganha,
      tribo: o.tribo,
      presencas: o.presencas,
      texto: faltam > 0
        ? `${faltam === 1 ? 'Falta' : 'Faltam'} ${plural(faltam, 'presença', 'presenças')} para entrar na disputa da tribo ${o.tribo}.`
        : ganha
          ? `Você está em ${o.posicao}º lugar em presenças na tribo ${o.tribo}. Continue vindo para não perder o lugar!`
          : `Você está em ${o.posicao}º lugar em presenças na tribo ${o.tribo}. Os ${ORGULHO_LUGARES} primeiros ganham.`
    };
  }

  function htmlOrgulho(novas) {
    const o = orgulhoDaTribo();
    if (!o) return '';
    return `
      <article class="painel-orgulho">
        ${medalha(o, novas.has(o.id))}
        <div class="min-w-0">
          <p class="text-xs font-bold text-blue-700">Desafio da tribo</p>
          <h4 class="text-base font-black text-fjuNavy">${o.nome}</h4>
          <p class="text-sm text-slate-600">${escapeHTML(o.texto)}</p>
          <span class="sr-only">${o.ganha ? '(conquistada)' : '(bloqueada)'}</span>
          ${o.ganha ? botaoCompartilhar(o) : ''}
        </div>
      </article>`;
  }

  const calcularAgora = (matriculas) => calcular({
    matriculas,
    grade: state.schedule,
    chamada: state.rollCallRecords,
    hoje: getTodayISOInTZ()
  });

  function listarGanhas(cursos) {
    const ganhas = cursos.flatMap((c) =>
      [...c.trilha, ...c.especiais].filter((i) => i.ganha).map((i) => ({
        id: `${c.chave}:${i.id}`, vista: `${c.inicio}|${c.chave}:${i.id}`, nome: i.nome, curso: c.nome, em: i.em
      }))
    );
    const o = cursos.length > 0 && orgulhoDaTribo();
    if (o && o.ganha) ganhas.push({ id: o.id, vista: `${o.id}|${o.tribo}`, nome: o.nome, curso: o.tribo, em: cursos.flatMap((c) => c.aulas.filter((a) => a.veio).map((a) => a.data)).sort().pop() });
    return ganhas;
  }

  /** Total de conquistas ganhas, para o card da área do aluno. */
  const contar = (matriculas) => listarGanhas(calcularAgora(matriculas)).length;

  /** As mesmas conquistas, com o dia em que cada uma foi ganha. */
  const ganhasComData = (matriculas) => listarGanhas(calcularAgora(matriculas)).filter((g) => g.em);

  function render(matriculas, aluno) {
    const lista = document.getElementById('studentAchievementsContainer');
    if (!lista) return;

    const cursos = calcularAgora(matriculas);
    if (cursos.length === 0) {
      ultimoHtml = '';
      lista.innerHTML = `
        <p class="rounded-xl bg-white p-4 text-sm text-slate-700">
          Suas conquistas começam na primeira aula. Toque em Aulas disponíveis para se cadastrar.
        </p>`;
      return;
    }

    const curso = cursos.find((c) => c.chave === cursoAberto) || cursos[0];
    const ganhas = listarGanhas(cursos);
    const vistasAgora = registrarNovas(aluno, ganhas.map((g) => g.vista));
    const novas = ganhas.filter((g) => vistasAgora.has(g.vista));
    const novaAqui = curso.trilha.filter((t) => novas.some((g) => g.id === `${curso.chave}:${t.id}`)).pop();
    if (novaAqui) medalhaAberta[curso.chave] = novaAqui.id; // abre a que acabou de ganhar, pronta para compartilhar

    const montar = (novas) => htmlSeletor(cursos, curso) + htmlCurso(curso, novas) + htmlOrgulho(novas);
    const base = aluno + montar(new Set());
    if (base === ultimoHtml) return; // nada mudou: não repinta nem repete a animação
    ultimoHtml = base;

    const foco = lista.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
    lista.innerHTML = montar(new Set(novas.map((g) => g.id)));

    lista.querySelectorAll('[data-curso]').forEach((b) => b.addEventListener('click', () => {
      cursoAberto = b.dataset.curso;
      render(matriculas, aluno);
    }));
    lista.querySelectorAll('[data-medalha]').forEach((b) => b.addEventListener('click', () => {
      medalhaAberta[curso.chave] = b.dataset.medalha;
      render(matriculas, aluno);
    }));
    lista.querySelectorAll('[data-compartilhar]').forEach((b) => b.addEventListener('click', () => {
      const orgulho = orgulhoDaTribo();
      const daTribo = orgulho && b.dataset.compartilhar === orgulho.id;
      const item = daTribo ? orgulho : [...curso.trilha, ...curso.especiais].find((i) => i.id === b.dataset.compartilhar);
      Compartilhar.abrir({
        nome: item.nome,
        icone: ICONES[item.icone],
        ouro: Boolean(item.ouro),
        curso: daTribo ? orgulho.tribo : curso.nome,
        presencas: daTribo ? orgulho.presencas : curso.presencas,
        aluno: state.studentProfile.name
      });
    }));
    if (foco) {
      [...lista.querySelectorAll('button')]
        .find((b) => b.dataset.curso === foco.curso && b.dataset.medalha === foco.medalha)?.focus();
    }

    if (novas.length === 1) {
      showToast(`Nova conquista: ${novas[0].nome} em ${novas[0].curso}!`, 'success');
    } else if (novas.length > 1) {
      showToast(`Você tem ${novas.length} novas conquistas!`, 'success');
    }
  }

  return { calcular, contar, ganhasComData, periodoDaAula, DURACOES, nomeDuracao, render };
})();
