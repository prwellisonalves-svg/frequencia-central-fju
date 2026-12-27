/**
 * AVISOS • Central FJU
 * Sininho do aluno. Lembrete, conquista, falta e aula concluída são calculados pelos dados que o aluno já recebe,
 * então corrigir uma chamada corrige o aviso. Só os recados do ADM ficam gravados no banco.
 */
const Avisos = (() => {
  const $ = (id) => document.getElementById(id);
  const DIAS_GUARDADOS = 30;
  const CHAVE_VISTOS = 'central_fju_avisos_vistos_v1';
  const REVER_APOS_MS = 60 * 1000;

  const DESENHOS = {
    lembrete: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    conquista: '<path d="M8 4h8v6a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 14v3M9 20h6"/>',
    falta: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z"/>',
    concluida: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-4.9"/>',
    recado: '<path d="M4 10v4h3l7 4V6l-7 4H4ZM17.5 9.5a3.5 3.5 0 0 1 0 5"/>',
    evento: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    cancelada: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>'
  };

  let recados = [];
  let vistos = new Set();
  let lidosAgora = new Set(); // continuam marcados como novos enquanto a lista está aberta
  let ultimaBusca = 0;
  let chavePush = null; // vazia enquanto o envio ao celular não estiver ligado no banco
  let celular = '';     // situação deste aparelho: 'pode', 'ligado', 'negado', 'iphone' ou 'sem'

  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const diaDaSemana = (codigo) => (DAYS_META.find((d) => d.code === codigo) || DAYS_META[0]).name.toLowerCase();
  const hora = (cls) => formatClassTime(cls.time).replace(/h00$/, 'h');
  const horario = (iso) => new Date(iso).toLocaleString('sv-SE', { timeZone: APP_TIMEZONE }).replace(' ', 'T');
  const agoraEmMinutos = () => {
    const [h, m] = horario(Date.now()).slice(11, 16).split(':').map(Number);
    return h * 60 + m;
  };

  // ---------- O que já foi lido ----------
  const dono = () => normalizeWhatsappDigits(state.studentProfile.whatsapp) || 'visitante';

  function lerLocais() {
    try {
      return (JSON.parse(localStorage.getItem(CHAVE_VISTOS) || '{}') || {})[dono()] || [];
    } catch (_) {
      return [];
    }
  }

  function guardarLocais() {
    try {
      const todos = JSON.parse(localStorage.getItem(CHAVE_VISTOS) || '{}') || {};
      todos[dono()] = [...vistos].slice(-300);
      localStorage.setItem(CHAVE_VISTOS, JSON.stringify(todos));
    } catch (_) {
      // Sem armazenamento: o banco guarda o de quem entrou com PIN
    }
  }

  // ---------- Os avisos ----------
  /** Também roda no servidor, para o envio ao celular: não pode usar nada da tela. */
  function montar(doBanco = recados) {
    const hoje = getTodayISOInTZ();
    const limite = addDaysISO(hoje, -DIAS_GUARDADOS);
    const lista = [];
    const matriculas = state.alunoToken ? state.enrollments : [];
    const turma = new Map(state.schedule.map((c) => [c.id, c]));

    doBanco.forEach((r) => {
      const m = matriculas.find((x) => x.classId === r.class_id);
      if (r.class_id && (!m || new Date(r.criado_em) < new Date(m.createdAt || 0))) return; // recado de antes da matrícula
      lista.push({ id: `recado:${r.id}`, tipo: r.tipo, titulo: r.titulo, texto: r.texto, quando: horario(r.criado_em) });
    });

    matriculas.forEach((m) => {
      const cls = turma.get(m.classId);
      if (!cls) return;
      const periodo = Conquistas.periodoDaAula(cls);
      const minhas = state.rollCallRecords.filter((r) => r.present && r.enrollmentId === m.id);
      const cancelada = doBanco.some((r) => r.tipo === 'cancelada' && r.data === hoje && (!r.class_id || r.class_id === cls.id));

      if (cls.day === getCurrentDayCodeInTZ() && hoje >= periodo.inicio && hoje <= periodo.fim && !cancelada
        && agoraEmMinutos() < parseTimeMinutes(cls.time) && !minhas.some((r) => r.lessonDate === hoje)) {
        lista.push({
          id: `lembrete:${cls.id}:${hoje}`, tipo: 'lembrete', abrir: 'aulas', quando: `${hoje}T00:00:01`, primeiro: true,
          titulo: `Hoje tem ${cls.name} às ${hora(cls)}`, texto: 'Esperamos você na Central FJU!'
        });
      }

      minhas.forEach((r) => lista.push({
        id: `concluida:${cls.id}:${r.lessonDate}`, tipo: 'concluida', abrir: 'aulas', quando: `${r.lessonDate}T23:58`,
        titulo: `Aula de ${cls.name} concluída`, texto: `Sua presença de ${formatDateBR(r.lessonDate).slice(0, 5)} foi confirmada.`
      }));
    });

    if (matriculas.length > 0) {
      Conquistas.ganhasComData(matriculas).forEach((g) => lista.push({
        id: `conquista:${g.vista}`, tipo: 'conquista', abrir: 'conquistas', quando: `${g.em}T23:59`,
        titulo: `Você ganhou ${g.nome}!`, texto: `${g.curso}. Toque para ver e compartilhar.`
      }));
      getStudentsAtRisk().forEach(({ enr, cls, datasPerdidas }) => {
        if (hoje > Conquistas.periodoDaAula(cls).fim) return;
        lista.push({
          // Uma vez por sequência de faltas: some quando o aluno volta
          id: `falta:${cls.id}:${datasPerdidas[datasPerdidas.length - 1]}`, tipo: 'falta', abrir: 'aulas',
          quando: `${datasPerdidas[datasPerdidas.length - 2]}T23:57`,
          titulo: `Sentimos sua falta em ${cls.name}`,
          texto: `Volte na próxima aula: ${diaDaSemana(cls.day)}, às ${hora(cls)}. Esperamos você!`
        });
      });
    }

    return lista
      .filter((a) => a.quando.slice(0, 10) >= limite)
      .sort((a, b) => Boolean(b.primeiro) - Boolean(a.primeiro) || b.quando.localeCompare(a.quando));
  }

  function quandoFoi(a) {
    const dia = a.quando.slice(0, 10);
    const hoje = getTodayISOInTZ();
    if (dia === hoje) return 'Hoje';
    return dia === addDaysISO(hoje, -1) ? 'Ontem' : formatDateBR(dia).slice(0, 5);
  }

  // ---------- Tela ----------
  function render() {
    const aluno = state.userRole === 'aluno';
    $('btnAvisos').classList.toggle('hidden', !aluno);
    if (!aluno) return;

    const lista = montar();
    const novos = lista.filter((a) => !vistos.has(a.id)).length;
    $('avisosNumero').textContent = novos > 9 ? '9+' : novos;
    $('avisosNumero').classList.toggle('hidden', novos === 0);
    $('btnAvisos').setAttribute('aria-label', novos ? `Avisos: ${plural(novos, 'novo', 'novos')}` : 'Avisos');
    if (!$('avisosModal').classList.contains('hidden')) renderLista(lista);
  }

  function renderLista(lista) {
    const ul = $('avisosLista');
    ul.innerHTML = lista.length === 0
      ? '<li class="px-5 py-8 text-sm text-center text-slate-700">Nenhum aviso por enquanto.</li>'
      : '';
    lista.forEach((a) => {
      const novo = lidosAgora.has(a.id);
      const li = document.createElement('li');
      const conteudo = `
        <span class="aviso-icone ${a.tipo}"><svg viewBox="0 0 24 24" aria-hidden="true">${DESENHOS[a.tipo]}</svg></span>
        <span class="aviso-texto">
          <strong>${escapeHTML(a.titulo)}</strong>
          ${a.texto ? `<span>${escapeHTML(a.texto)}</span>` : ''}
          <small>${quandoFoi(a)}${novo ? ' <b>Novo</b>' : ''}</small>
        </span>`;
      li.innerHTML = a.abrir
        ? `<button type="button" class="aviso ${novo ? 'novo' : ''}">${conteudo}</button>`
        : `<div class="aviso ${novo ? 'novo' : ''}">${conteudo}</div>`;
      li.querySelector('button')?.addEventListener('click', () => {
        fechar();
        state.studentView = a.abrir;
        renderAll();
        $('studentPortalSection').scrollIntoView({ block: 'start' });
      });
      ul.appendChild(li);
    });
    $('avisosDica').classList.toggle('hidden', Boolean(state.alunoToken));
    renderCelular();
  }

  // ---------- Receber no celular ----------
  const ehIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  async function inscricaoAtual() {
    const sw = await navigator.serviceWorker.getRegistration();
    return sw ? sw.pushManager.getSubscription() : null;
  }

  function gravarAparelho(inscricao) {
    const { endpoint, keys } = inscricao.toJSON();
    return state.supabaseClient.rpc('aluno_ligar_push', {
      p_token: state.alunoToken, p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth
    });
  }

  /** Descobre a situação deste aparelho. Se já estava ligado, confirma no banco. */
  async function verCelular() {
    if (!state.alunoToken || state.isDemoMode) return;
    if (!chavePush) {
      const { data } = await state.supabaseClient.rpc('push_chave');
      chavePush = data || null;
      if (!chavePush) return;
    }
    if (!('Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator)) {
      celular = ehIphone() ? 'iphone' : 'sem';
    } else if (Notification.permission === 'denied') {
      celular = 'negado';
    } else {
      const inscricao = Notification.permission === 'granted' ? await inscricaoAtual() : null;
      const { data } = inscricao ? await gravarAparelho(inscricao) : {};
      celular = data ? 'ligado' : 'pode';
    }
    renderCelular();
  }

  function renderCelular() {
    const visivel = Boolean(state.alunoToken && chavePush && celular);
    $('avisosCelular').classList.toggle('hidden', !visivel);
    if (visivel) document.querySelectorAll('[data-celular]').forEach((el) => el.classList.toggle('hidden', el.dataset.celular !== celular));
  }

  async function ligarCelular() {
    const botao = $('btnLigarCelular');
    botao.disabled = true;
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') {
        celular = permissao === 'denied' ? 'negado' : 'pode';
        return;
      }
      await navigator.serviceWorker.register('sw.js');
      const sw = await navigator.serviceWorker.ready;
      const chave = Uint8Array.from(atob(chavePush.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const inscricao = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
      const { data, error } = await gravarAparelho(inscricao);
      if (error || !data) throw error || new Error('sessão inválida');
      celular = 'ligado';
      await sw.showNotification('Pronto!', { body: 'Os avisos da Central FJU vão chegar aqui.', icon: 'icone-192.png', badge: 'icone-aviso.png', tag: 'ligado', lang: 'pt-BR' });
    } catch (err) {
      console.error('ligar celular', err);
      showToast('Não deu para ligar as notificações neste celular. Verifique a internet e tente de novo.', 'error');
    } finally {
      botao.disabled = false;
      renderCelular();
    }
  }

  /** Para de receber neste aparelho. Também roda quando o aluno sai da conta. */
  async function desligarCelular(token = state.alunoToken) {
    try {
      const inscricao = 'serviceWorker' in navigator && 'PushManager' in window ? await inscricaoAtual() : null;
      if (inscricao) {
        await inscricao.unsubscribe();
        await state.supabaseClient.rpc('aluno_desligar_push', { p_token: token, p_endpoint: inscricao.endpoint });
      }
      celular = 'pode';
    } catch (err) {
      console.error('desligar celular', err);
    }
    renderCelular();
  }

  function abrir() {
    verCelular();
    const lista = montar();
    const novos = lista.filter((a) => !vistos.has(a.id)).map((a) => a.id);
    lidosAgora = new Set(novos);
    toggleModal('avisosModal', true);
    novos.forEach((id) => vistos.add(id));
    render();
    $('btnCloseAvisosModal').focus();
    if (novos.length === 0) return;
    guardarLocais();
    if (state.alunoToken) {
      state.supabaseClient.rpc('aluno_marcar_avisos', { p_token: state.alunoToken, p_ids: novos.slice(0, 200) })
        .then(({ error }) => { if (error) console.error('aluno_marcar_avisos', error); });
    }
  }

  function fechar() {
    toggleModal('avisosModal', false);
    $('btnAvisos').focus();
  }

  /** Busca os recados e o que já foi lido. Se falhar, o sininho segue com os avisos calculados aqui. */
  async function carregar() {
    ultimaBusca = Date.now();
    const { data, error } = await state.supabaseClient.rpc('aluno_avisos', { p_token: state.alunoToken });
    if (error) console.error('aluno_avisos', error);
    else recados = data.recados;
    vistos = new Set([...lerLocais(), ...(data?.vistos || [])]);
    verCelular();
  }

  function limpar() {
    recados = recados.filter((r) => !r.class_id);
    vistos = new Set();
    lidosAgora = new Set();
    celular = '';
  }

  // ===================================================================
  // RECADOS DO ADM
  // ===================================================================
  const turmaEscolhida = () => state.schedule.find((c) => c.id === $('inputAvisoTurma').value);
  const nomeTurma = (c) => `${c.name} (${diaDaSemana(c.day)}, ${hora(c)})`;

  function erroRecado(texto) {
    $('avisoErro').textContent = texto;
    $('avisoErro').classList.toggle('hidden', !texto);
  }

  function ajustarFormulario() {
    const cancelada = $('inputAvisoTipo').value === 'cancelada';
    const cls = turmaEscolhida();
    $('avisoCampoData').classList.toggle('hidden', !cancelada);
    $('avisoCampoTitulo').classList.toggle('hidden', cancelada);
    $('inputAvisoTitulo').required = !cancelada;
    $('avisoTextoRotulo').textContent = cancelada ? 'Motivo ou recado (opcional)' : 'Mensagem';
    if (cancelada) {
      // Sugere o próximo dia em que a turma tem aula
      const hoje = getTodayISOInTZ();
      const faltam = cls ? (DAYS_META.findIndex((d) => d.code === cls.day) - DAYS_META.findIndex((d) => d.code === getCurrentDayCodeInTZ()) + 7) % 7 : 0;
      $('inputAvisoData').value = addDaysISO(hoje, faltam);
      $('inputAvisoData').min = hoje;
    }
  }

  async function listarRecados() {
    const ul = $('recadosLista');
    const { data, error } = await state.supabaseClient
      .from('avisos').select('id, tipo, titulo, texto, class_id, criado_em').order('criado_em', { ascending: false }).limit(50);
    if (error) {
      console.error('avisos', error);
      ul.innerHTML = '<li class="p-5 text-sm text-slate-700">Não foi possível carregar os recados. Verifique a internet e tente de novo.</li>';
      return;
    }
    ul.innerHTML = data.length === 0 ? '<li class="p-5 text-sm text-slate-700">Nenhum recado enviado ainda.</li>' : '';
    data.forEach((r) => {
      const cls = state.schedule.find((c) => c.id === r.class_id);
      const li = document.createElement('li');
      li.className = 'px-5 py-4 flex items-start justify-between gap-3';
      li.innerHTML = `
        <div class="min-w-0">
          <p class="text-sm font-extrabold text-fjuNavy">${escapeHTML(r.titulo)}</p>
          ${r.texto ? `<p class="text-sm text-slate-700 whitespace-pre-line">${escapeHTML(r.texto)}</p>` : ''}
          <p class="text-xs text-slate-600 mt-1">${formatDateBR(horario(r.criado_em))} • ${r.class_id ? escapeHTML(cls ? nomeTurma(cls) : 'Aula removida') : 'Todos os alunos'}</p>
        </div>
        <button type="button" class="shrink-0 px-3 py-2 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer">Apagar</button>`;
      li.querySelector('button').addEventListener('click', () => openConfirm({
        title: 'Apagar recado',
        message: `"${r.titulo}" some do sininho de todos os alunos.`,
        onConfirm: async () => {
          const ok = await gravar(state.supabaseClient.from('avisos').delete().eq('id', r.id), 'O recado não foi apagado. Tente de novo.');
          if (ok) await listarRecados();
        }
      }));
      ul.appendChild(li);
    });
  }

  function abrirRecados() {
    if (state.isDemoMode) {
      showToast('Limpe os dados de teste antes de enviar recados.', 'error');
      return;
    }
    const ordem = (c) => DAYS_META.findIndex((d) => d.code === c.day) * 10000 + parseTimeMinutes(c.time);
    $('inputAvisoTurma').innerHTML = '<option value="">Todos os alunos</option>' + [...state.schedule]
      .sort((a, b) => a.name.localeCompare(b.name) || ordem(a) - ordem(b))
      .map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(nomeTurma(c))}</option>`).join('');
    $('recadoForm').reset();
    erroRecado('');
    ajustarFormulario();
    toggleModal('recadosModal', true);
    listarRecados();
  }

  function enviarRecado(e) {
    e.preventDefault();
    erroRecado('');
    const tipo = $('inputAvisoTipo').value;
    const cls = turmaEscolhida();
    const data = tipo === 'cancelada' ? $('inputAvisoData').value : null;
    if (tipo === 'cancelada') {
      if (!data || data < getTodayISOInTZ()) return erroRecado('Escolha a data da aula cancelada, de hoje em diante.');
      if (cls && DAYS_META[parseISODateUTC(data).getUTCDay()].code !== cls.day) {
        return erroRecado(`Essa data não cai em ${diaDaSemana(cls.day)}, o dia da aula de ${cls.name}.`);
      }
    }
    const recado = {
      tipo,
      titulo: tipo === 'cancelada'
        ? `${cls ? `Aula cancelada: ${cls.name}` : 'Não haverá aulas'}, ${formatDateBR(data).slice(0, 5)}`
        : $('inputAvisoTitulo').value.trim(),
      texto: $('inputAvisoTexto').value.trim(),
      class_id: cls ? cls.id : null,
      data
    };
    if (!recado.titulo) return erroRecado('Escreva um título.');

    openConfirm({
      title: 'Enviar recado',
      message: `"${recado.titulo}" vai para ${cls ? `os alunos de ${nomeTurma(cls)}` : 'todos os alunos'}.`,
      onConfirm: async () => {
        $('btnEnviarRecado').disabled = true;
        const ok = await gravar(state.supabaseClient.from('avisos').insert(recado), 'O recado não foi enviado. Tente de novo.');
        $('btnEnviarRecado').disabled = false;
        if (!ok) return;
        $('recadoForm').reset();
        ajustarFormulario();
        showToast('Recado enviado para o sininho dos alunos!', 'success');
        await listarRecados();
      }
    });
  }

  function ligar() {
    $('btnAvisos').addEventListener('click', abrir);
    $('btnCloseAvisosModal').addEventListener('click', fechar);
    $('btnLigarCelular').addEventListener('click', ligarCelular);
    $('btnDesligarCelular').addEventListener('click', () => desligarCelular());
    // Aluno tocou numa notificação com o site já aberto
    navigator.serviceWorker?.addEventListener('message', async (e) => {
      if (e.data !== 'abrir-avisos' || state.userRole !== 'aluno') return;
      await Acesso.atualizarAluno();
      abrir();
    });
    $('btnOpenRecados').addEventListener('click', abrirRecados);
    $('btnCloseRecadosModal').addEventListener('click', () => toggleModal('recadosModal', false));
    $('recadoForm').addEventListener('submit', enviarRecado);
    ['inputAvisoTipo', 'inputAvisoTurma'].forEach((id) => $(id).addEventListener('change', ajustarFormulario));
    // Quem volta para o site ou app vê o que mudou enquanto estava fora
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.userRole === 'aluno' && Date.now() - ultimaBusca > REVER_APOS_MS) {
        Acesso.atualizarAluno();
      }
    });
  }

  return { ligar, carregar, limpar, render, montar, abrir, desligarCelular };
})();
