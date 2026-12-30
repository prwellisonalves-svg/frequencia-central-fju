/**
 * TURMA • Central FJU
 * Lista dos alunos de uma aula, com a situação de cada um e o WhatsApp. Só a equipe vê.
 */
const Turma = (() => {
  const $ = (id) => document.getElementById(id);
  // Na ordem em que aparecem: quem precisa de atenção vem primeiro
  const SITUACOES = {
    risco: { nome: 'Em risco', icone: '<path d="M12 4 3 19.5h18L12 4ZM12 10v4.5M12 17v.01"/>' },
    faltou: { nome: 'Não veio', icone: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>' },
    presente: { nome: 'Presente', icone: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-4.9"/>' },
    novo: { nome: 'Sem aula ainda', icone: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>' }
  };
  const ICONE_CONVERSA = '<path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5Z"/><path d="M9 8.3c-1 1.2.2 3.4 1.7 4.8 1.5 1.4 3.6 2.5 4.7 1.4l-1.7-1.6-1 .6c-.9-.4-1.7-1.2-2.1-2.1l.6-1L9 8.3Z"/>';
  const FALTAS_PARA_RISCO = 2; // o mesmo critério do quadro Alunos em risco

  const dia = (iso) => formatDateBR(iso).slice(0, 5);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /** Situação de cada aluno pela última aula dada desde que ele entrou na turma. */
  function situacoes(cls) {
    const hoje = getTodayISOInTZ();
    const presencas = state.rollCallRecords.filter((r) => r.classId === cls.id && r.present && r.lessonDate <= hoje);
    const dadas = [...new Set(presencas.map((r) => r.lessonDate))].sort().reverse();
    // Com a chamada de hoje em andamento, quem ainda não foi marcado não conta como falta
    const hojeFechado = state.records.some((r) => r.classId === cls.id && r.lessonDate === hoje);
    const ordem = Object.keys(SITUACOES);

    return state.enrollments.filter((e) => e.classId === cls.id).map((aluno) => {
      const veio = new Set(presencas.filter((r) => r.enrollmentId === aluno.id).map((r) => r.lessonDate));
      const desde = [Conquistas.periodoDaAula(cls).inicio, String(aluno.createdAt || '').slice(0, 10)].sort().pop();
      const datas = dadas.filter((d) => veio.has(d) || (d >= desde && (d !== hoje || hojeFechado)));
      const ultima = datas.findIndex((d) => veio.has(d));
      const faltas = ultima === -1 ? datas.length : ultima;

      let tipo = 'presente';
      if (datas.length === 0) tipo = 'novo';
      else if (faltas >= FALTAS_PARA_RISCO) tipo = 'risco';
      else if (faltas > 0) tipo = 'faltou';

      const partes = [];
      if (tipo === 'risco') partes.push(`${faltas} faltas seguidas`);
      if (tipo === 'faltou') partes.push(`Faltou em ${dia(datas[0])}`);
      if (tipo === 'novo') partes.push('Nenhuma chamada desde que entrou');
      else partes.push(ultima === -1 ? 'ainda não veio' : `${tipo === 'presente' ? 'Veio' : 'veio'} em ${dia(datas[ultima])}`, `${veio.size} de ${plural(datas.length, 'aula', 'aulas')}`);
      return { aluno, tipo, detalhe: partes.join(' • ') };
    }).sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) || a.aluno.studentName.localeCompare(b.aluno.studentName));
  }

  function linkWhatsapp(aluno, cls, tipo) {
    const link = `https://wa.me/55${normalizeWhatsappDigits(aluno.whatsapp)}`;
    if (tipo !== 'risco' && tipo !== 'faltou') return link;
    const texto = `Oi, ${aluno.studentName.split(' ')[0]}! Sentimos sua falta na aula de ${cls.name} da Central FJU. Está tudo bem? Esperamos você na próxima!`;
    return `${link}?text=${encodeURIComponent(texto)}`;
  }

  const etiqueta = (tipo, texto) =>
    `<span class="situacao ${tipo}"><svg viewBox="0 0 24 24" aria-hidden="true">${SITUACOES[tipo].icone}</svg>${texto}</span>`;

  function abrir(cls) {
    const lista = situacoes(cls);
    const nomeDia = (DAYS_META.find((d) => d.code === cls.day) || DAYS_META[0]).name;
    $('turmaTitulo').textContent = cls.name;
    $('turmaSubtitulo').textContent = `${nomeDia}, ${formatClassTime(cls.time)} • ${plural(lista.length, 'aluno', 'alunos')}`;
    $('turmaResumo').innerHTML = Object.keys(SITUACOES)
      .map((tipo) => [tipo, lista.filter((x) => x.tipo === tipo).length])
      .filter(([, n]) => n > 0)
      .map(([tipo, n]) => etiqueta(tipo, `${SITUACOES[tipo].nome}: ${n}`)).join('');
    $('turmaLista').innerHTML = lista.length === 0
      ? '<li class="px-5 py-8 text-sm text-center text-slate-700">Nenhum aluno cadastrado nesta aula.</li>'
      : lista.map(({ aluno, tipo, detalhe }) => `
        <li class="px-5 py-3.5 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-fjuNavy break-words">${escapeHTML(aluno.studentName)}</p>
            <div class="mt-1">${etiqueta(tipo, SITUACOES[tipo].nome)}</div>
            <p class="text-xs text-slate-600 mt-1">${detalhe}</p>
          </div>
          <a class="btn-whatsapp" href="${linkWhatsapp(aluno, cls, tipo)}" target="_blank" rel="noopener"
            title="Abrir no WhatsApp" aria-label="Chamar ${escapeHTML(aluno.studentName)} no WhatsApp">
            <svg viewBox="0 0 24 24" aria-hidden="true">${ICONE_CONVERSA}</svg>
          </a>
        </li>`).join('');
    toggleModal('turmaModal', true);
    $('turmaRolagem').scrollTop = 0;
    $('btnCloseTurmaModal').focus();
  }

  $('btnCloseTurmaModal').addEventListener('click', () => toggleModal('turmaModal', false));

  return { abrir, situacoes };
})();
