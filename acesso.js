/**
 * ACESSO • Central FJU
 * Equipe: e-mail e senha, conferidos pelo Supabase. Aluno: WhatsApp e PIN, conferidos pelo banco.
 * As regras de quem vê o quê ficam no banco (pasta supabase/); esconder um botão aqui não protege nada.
 */
const Acesso = (() => {
  const $ = (id) => document.getElementById(id);
  const SEM_REDE = 'Não foi possível conectar. Verifique a internet e tente de novo.';
  let aulaEscolhida = null; // aula que a pessoa tocou antes de entrar

  function erro(id, mensagem) {
    $(id).textContent = mensagem || '';
    $(id).classList.toggle('hidden', !mensagem);
  }

  function limparDados() {
    state.enrollments = [];
    state.rollCallRecords = [];
    state.archivedRollCalls = [];
    state.records = [];
    state.orgulho = undefined;
    setStudentProfile();
    Avisos.limpar();
  }

  /** Trava o botão enquanto espera, para um toque duplo não repetir a ação. */
  async function comEspera(botao, acao) {
    botao.disabled = true;
    try {
      return await acao();
    } finally {
      botao.disabled = false;
    }
  }

  // ===================================================================
  // ALUNO
  // ===================================================================
  const MENSAGENS = {
    whatsapp_invalido: 'Informe um WhatsApp válido com DDD.',
    pin_invalido: 'O PIN precisa ter 4 números.',
    pin_fraco: 'Escolha um PIN mais difícil de adivinhar.',
    ja_tem_pin: 'Este WhatsApp já tem cadastro. Feche esta janela e toque em Entrar.',
    nao_encontrado: 'WhatsApp não encontrado. Feche esta janela e toque em Cadastrar.',
    numero_em_uso: 'Este WhatsApp já é de outro aluno. Confira o número.',
    dados_invalidos: 'Confira o nome e o WhatsApp.',
    aula_invalida: 'Esta aula não está mais na grade. Atualize a página.'
  };

  async function chamar(funcao, dados) {
    const { data, error } = await state.supabaseClient.rpc(funcao, dados);
    if (error) {
      console.error(funcao, error);
      return { status: 'erro' };
    }
    if (data?.status === 'sessao_invalida') {
      esquecerAluno();
      renderAll();
      showToast('Entre de novo com seu WhatsApp e PIN.', 'info');
    }
    return data;
  }

  const mensagem = (r) => MENSAGENS[r.status] || SEM_REDE;

  function guardarToken(token) {
    state.alunoToken = token;
    try {
      if (token) localStorage.setItem(STORAGE_KEYS.alunoSessao, token);
      else localStorage.removeItem(STORAGE_KEYS.alunoSessao);
    } catch (_) {
      // Sem armazenamento: a entrada vale só até fechar a página
    }
  }

  function esquecerAluno() {
    guardarToken(null);
    state.studentView = null;
    limparDados();
  }

  async function carregarAluno({ silencioso = false } = {}) {
    if (!state.alunoToken) {
      await Avisos.carregar();
      return false;
    }
    const r = await chamar('aluno_dados', { p_token: state.alunoToken });
    if (r.status !== 'ok') {
      if (r.status === 'erro' && !silencioso) showToast(SEM_REDE, 'error');
      if (r.status === 'sessao_invalida') await Avisos.carregar();
      return false;
    }
    setStudentProfile(r.nome, r.whatsapp, r.tribo);
    state.orgulho = r.orgulho;
    state.enrollments = r.matriculas.map((m) => ({
      id: m.id, classId: m.class_id, studentName: r.nome, whatsapp: r.whatsapp, tribe: r.tribo, createdAt: m.created_at
    }));
    // As datas em que houve aula vêm sem nome: servem só para contar as faltas do próprio aluno
    state.rollCallRecords = [
      ...r.presencas.map((p) => ({ id: p.id, classId: p.class_id, lessonDate: p.lesson_date, enrollmentId: p.enrollment_id, present: true })),
      ...r.aulas_dadas.map((a) => ({ id: `aula-${a.class_id}-${a.lesson_date}`, classId: a.class_id, lessonDate: a.lesson_date, enrollmentId: null, present: true }))
    ];
    await Avisos.carregar();
    return true;
  }

  /** Atualiza em segundo plano, quando o aluno volta para o site. */
  async function atualizarAluno() {
    const token = state.alunoToken;
    await carregarAluno({ silencioso: true });
    if (state.userRole === 'aluno' && state.alunoToken === token) renderAll();
  }

  async function entrarComoAluno() {
    closeAuthModal();
    limparDados();
    applyAccessRole('aluno');
    await carregarAluno();
    renderAll();
  }

  async function matricular(cls) {
    const r = await chamar('aluno_matricular', { p_token: state.alunoToken, p_class_id: cls.id });
    if (r.status !== 'ok') {
      if (r.status !== 'sessao_invalida') showToast(mensagem(r), 'error');
      return false;
    }
    await carregarAluno();
    renderAll();
    showToast(`Você entrou em ${cls.name}!`, 'success');
    return true;
  }

  function escolherAula(cls) {
    if (!state.alunoToken) {
      aulaEscolhida = cls;
      openStudentEnrollModal(cls);
      return;
    }
    const dia = (DAYS_META.find((d) => d.code === cls.day) || DAYS_META[0]).name;
    openConfirm({
      title: 'Entrar na aula',
      message: `Quer participar de ${cls.name}, ${dia}, ${formatClassTime(cls.time)}?`,
      onConfirm: () => matricular(cls)
    });
  }

  async function sairDaAula(matriculaId) {
    const r = await chamar('aluno_sair_da_aula', { p_token: state.alunoToken, p_matricula: matriculaId });
    if (r.status !== 'ok') {
      if (r.status !== 'sessao_invalida') showToast(mensagem(r), 'error');
      return false;
    }
    await carregarAluno();
    renderAll();
    return true;
  }

  async function concluirEntrada(token) {
    guardarToken(token);
    const cls = aulaEscolhida;
    aulaEscolhida = null;
    if (cls && await matricular(cls)) return;
    if (!(await carregarAluno())) return;
    renderAll();
    showToast(`Olá, ${state.studentProfile.name.split(' ')[0]}!`, 'success');
  }

  async function enviarLogin(e) {
    e.preventDefault();
    const whatsapp = $('inputLoginStudentWhatsapp').value;
    const pin = $('inputLoginStudentPin').value;
    const criando = !$('confirmPinBox').classList.contains('hidden');
    erro('studentLoginErrorMsg', '');

    await comEspera($('btnSubmitStudentLogin'), async () => {
      if (criando && pin !== $('inputLoginStudentPinConfirm').value) {
        erro('studentLoginErrorMsg', 'Os dois PINs não são iguais.');
        return;
      }
      const r = criando
        ? await chamar('aluno_criar_pin', { p_whatsapp: whatsapp, p_pin: pin })
        : await chamar('aluno_entrar', { p_whatsapp: whatsapp, p_pin: pin });

      if (r.status === 'ok') {
        closeStudentLoginModal();
        await concluirEntrada(r.token);
      } else if (r.status === 'sem_pin') {
        $('confirmPinBox').classList.remove('hidden');
        $('btnSubmitStudentLogin').textContent = 'Criar PIN e entrar';
        $('inputLoginStudentPinConfirm').focus();
        erro('studentLoginErrorMsg', 'É seu primeiro acesso. Repita o PIN para confirmar.');
      } else if (r.status === 'pin_errado') {
        $('inputLoginStudentPin').value = '';
        erro('studentLoginErrorMsg', r.restantes > 0
          ? `PIN incorreto. ${r.restantes === 1 ? 'Resta 1 tentativa' : `Restam ${r.restantes} tentativas`}.`
          : 'PIN incorreto. Acesso bloqueado por um tempo. Peça ajuda ao professor.');
      } else if (r.status === 'bloqueado') {
        erro('studentLoginErrorMsg', `Muitas tentativas. Tente em ${r.minutos} min ou peça ao professor para liberar um novo PIN.`);
      } else {
        erro('studentLoginErrorMsg', mensagem(r));
      }
    });
  }

  async function enviarCadastro(e) {
    e.preventDefault();
    const dados = {
      p_nome: $('inputStudentName').value.trim(),
      p_whatsapp: $('inputStudentWhatsapp').value,
      p_tribo: $('inputStudentTribe').value
    };
    if (!dados.p_nome || normalizeWhatsappDigits(dados.p_whatsapp).length < 10 || !dados.p_tribo) {
      showToast('Informe seu nome, um WhatsApp com DDD e a tribo.', 'error');
      return;
    }

    await comEspera(e.submitter || e.target.querySelector('[type=submit]'), async () => {
      if (state.alunoToken) {
        const r = await chamar('aluno_atualizar', { p_token: state.alunoToken, ...dados });
        if (r.status !== 'ok') {
          if (r.status !== 'sessao_invalida') showToast(mensagem(r), 'error');
          return;
        }
        closeStudentEnrollModal();
        await carregarAluno();
        renderAll();
        showToast('Seus dados foram atualizados!', 'success');
        return;
      }
      const r = await chamar('aluno_criar_pin', { ...dados, p_pin: $('inputStudentPin').value });
      if (r.status !== 'ok') {
        showToast(mensagem(r), 'error');
        return;
      }
      closeStudentEnrollModal();
      await concluirEntrada(r.token);
    });
  }

  async function sairDoAluno() {
    const token = state.alunoToken;
    esquecerAluno();
    renderAll();
    showToast('Você saiu. Até a próxima aula!', 'info');
    await Avisos.desligarCelular(token);
    await state.supabaseClient.rpc('aluno_sair', { p_token: token });
    await Avisos.carregar();
    Avisos.render();
  }

  function liberarPin(aluno) {
    openConfirm({
      title: 'Liberar novo PIN',
      message: `O PIN atual de ${aluno.name} deixa de valer. No próximo acesso, a pessoa digita o WhatsApp e cria outro.`,
      onConfirm: async () => {
        if (state.isDemoMode) return showToast('No modo de teste nada é gravado.', 'info');
        const ok = await gravar(
          state.supabaseClient.rpc('liberar_pin', { p_whatsapp: aluno.whatsapp }),
          'O PIN não foi liberado. Tente de novo.'
        );
        if (ok) showToast(`${aluno.name} já pode criar um novo PIN.`, 'success');
      }
    });
  }

  // ===================================================================
  // EQUIPE
  // ===================================================================
  async function chamarEquipe(acao, dados = {}) {
    const { data, error } = await state.supabaseClient.functions.invoke('equipe', { body: { acao, ...dados } });
    if (!error) return data;
    console.error('equipe', acao, error);
    const corpo = await error.context?.json?.().catch(() => null);
    return { erro: corpo?.erro || SEM_REDE };
  }

  /** Confere o perfil de quem fez login e abre a tela certa. */
  async function abrirEquipe(user) {
    const { data: perfil, error } = await state.supabaseClient
      .from('equipe').select('nome, tipo, ativo, trocar_senha').eq('user_id', user.id).maybeSingle();
    if (error) return SEM_REDE;
    if (!perfil?.ativo) {
      await state.supabaseClient.auth.signOut();
      return 'Este acesso está desativado. Fale com um ADM.';
    }
    state.equipeUsuario = { id: user.id, email: user.email, nome: perfil.nome, tipo: perfil.tipo };
    closeAuthModal();
    if (perfil.trocar_senha) {
      $('newPasswordForm').reset();
      erro('newPasswordError', '');
      toggleModal('newPasswordModal', true);
      return null;
    }
    limparDados();
    applyAccessRole(perfil.tipo);
    await carregarDadosDaEquipe();
    renderAll();
    return null;
  }

  async function enviarLoginEquipe(e) {
    e.preventDefault();
    erro('authErrorMsg', '');
    await comEspera($('btnTeamLogin'), async () => {
      const { data, error } = await state.supabaseClient.auth.signInWithPassword({
        email: $('inputAccessEmail').value.trim(),
        password: $('inputAccessPassword').value
      });
      if (error) {
        erro('authErrorMsg', error.status === 400 ? 'E-mail ou senha incorretos.' : SEM_REDE);
        return;
      }
      const falha = await abrirEquipe(data.user);
      if (falha) erro('authErrorMsg', falha);
    });
  }

  async function enviarNovaSenha(e) {
    e.preventDefault();
    const senha = $('inputNewPassword').value;
    erro('newPasswordError', '');
    if (senha !== $('inputNewPasswordConfirm').value) {
      erro('newPasswordError', 'As duas senhas não são iguais.');
      return;
    }
    await comEspera($('btnSaveNewPassword'), async () => {
      const r = await chamarEquipe('trocar_minha_senha', { senha });
      if (r.erro) {
        erro('newPasswordError', r.erro);
        return;
      }
      const { data, error } = await state.supabaseClient.auth.signInWithPassword({ email: state.equipeUsuario.email, password: senha });
      toggleModal('newPasswordModal', false);
      if (error) {
        openAuthModal(true);
        showToast('Senha criada! Entre com ela para continuar.', 'success');
        return;
      }
      await abrirEquipe(data.user);
      showToast('Senha criada. Bem-vindo(a)!', 'success');
    });
  }

  async function sairDaEquipe() {
    if (state.isDemoMode) {
      state.isDemoMode = false;
      $('demoBanner').classList.add('hidden');
      $('btnClearDemoData').classList.add('hidden');
      $('btnLoadDemoData').classList.remove('hidden');
      initSupabaseClient();
      await fetchScheduleFromSupabase();
    }
    await state.supabaseClient.auth.signOut();
    state.equipeUsuario = null;
    limparDados();
    $('appMainContent').classList.add('hidden');
    openAuthModal();
  }

  function mostrarSenha(nome, email, senha) {
    const site = `${location.origin}${location.pathname}`;
    const texto = `Oi, ${nome.split(' ')[0]}! Seu acesso ao sistema da Central FJU está pronto.\n\nSite: ${site}\nE-mail: ${email}\nSenha provisória: ${senha}\n\nNo primeiro acesso você cria a sua própria senha.`;
    $('teamPasswordName').textContent = nome;
    $('teamPasswordValue').textContent = senha;
    $('teamPasswordWhats').href = `https://wa.me/?text=${encodeURIComponent(texto)}`;
    $('btnCopyTeamPassword').onclick = async () => {
      try {
        await navigator.clipboard.writeText(texto);
        showToast('Mensagem copiada!', 'success');
      } catch (_) {
        showToast('Não foi possível copiar. Selecione a senha e copie.', 'error');
      }
    };
    $('teamPassword').classList.remove('hidden');
    $('teamPassword').scrollIntoView({ block: 'nearest' });
  }

  async function listarEquipe() {
    const { data, error } = await state.supabaseClient
      .from('equipe').select('user_id, nome, email, tipo, ativo, trocar_senha').order('nome', { ascending: true });
    const lista = $('teamList');
    if (error) {
      lista.innerHTML = `<li class="p-5 text-sm text-slate-700">${SEM_REDE}</li>`;
      return;
    }
    lista.innerHTML = '';
    data.forEach((p) => {
      const euMesmo = p.user_id === state.equipeUsuario.id;
      const situacao = !p.ativo ? 'Desativado' : p.trocar_senha ? 'Aguardando primeiro acesso' : 'Ativo';
      const item = document.createElement('li');
      item.className = 'px-5 py-4 flex flex-wrap items-center justify-between gap-3';
      item.innerHTML = `
        <div class="min-w-0">
          <p class="text-sm font-extrabold ${p.ativo ? 'text-fjuNavy' : 'text-slate-500'}">${escapeHTML(p.nome)}${euMesmo ? ' (você)' : ''}</p>
          <p class="text-xs text-slate-600 break-all">${escapeHTML(p.email)}</p>
          <p class="text-xs font-semibold text-slate-700 mt-0.5">${p.tipo === 'admin' ? 'ADM' : 'Professor'} • ${situacao}</p>
        </div>
        ${euMesmo ? '' : `<div class="flex gap-2">
          ${p.ativo ? '<button type="button" data-senha class="px-3 py-2 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 cursor-pointer">Nova senha</button>' : ''}
          <button type="button" data-ativo class="px-3 py-2 rounded-lg text-xs font-bold cursor-pointer border ${p.ativo ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200' : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200'}">${p.ativo ? 'Desativar' : 'Reativar'}</button>
        </div>`}`;

      item.querySelector('[data-senha]')?.addEventListener('click', () => openConfirm({
        title: 'Gerar nova senha',
        message: `A senha atual de ${p.nome} deixa de valer. Você recebe uma provisória para enviar.`,
        onConfirm: async () => {
          const r = await chamarEquipe('nova_senha', { user_id: p.user_id });
          if (r.erro) return showToast(r.erro, 'error');
          mostrarSenha(p.nome, p.email, r.senha);
          await listarEquipe();
        }
      }));
      item.querySelector('[data-ativo]')?.addEventListener('click', () => openConfirm({
        title: p.ativo ? 'Desativar acesso' : 'Reativar acesso',
        message: p.ativo
          ? `${p.nome} deixa de ver e mudar os dados na hora. Os lançamentos já feitos continuam.`
          : `${p.nome} volta a entrar com a mesma senha.`,
        onConfirm: async () => {
          const r = await chamarEquipe('definir_ativo', { user_id: p.user_id, ativo: !p.ativo });
          if (r.erro) return showToast(r.erro, 'error');
          showToast(p.ativo ? 'Acesso desativado.' : 'Acesso reativado.', 'success');
          await listarEquipe();
        }
      }));
      lista.appendChild(item);
    });
  }

  async function criarMembro(e) {
    e.preventDefault();
    const dados = { nome: $('inputTeamName').value.trim(), email: $('inputTeamEmail').value.trim(), tipo: $('inputTeamType').value };
    await comEspera($('btnCreateMember'), async () => {
      const r = await chamarEquipe('criar', dados);
      if (r.erro) {
        showToast(r.erro, 'error');
        return;
      }
      $('teamForm').reset();
      mostrarSenha(dados.nome, dados.email, r.senha);
      await listarEquipe();
    });
  }

  function ligarEventos() {
    Avisos.ligar();
    $('authForm').addEventListener('submit', enviarLoginEquipe);
    $('btnSwitchRole').addEventListener('click', () => (state.userRole === 'aluno' ? openAuthModal(true) : sairDaEquipe()));
    $('btnShowTeamLogin').addEventListener('click', () => {
      mostrarLoginDaEquipe(true);
      $('inputAccessEmail').focus();
    });
    $('btnBackToChoices').addEventListener('click', () => {
      erro('authErrorMsg', '');
      mostrarLoginDaEquipe(false);
      $('btnShowTeamLogin').focus();
    });
    $('newPasswordForm').addEventListener('submit', enviarNovaSenha);
    $('btnCancelNewPassword').addEventListener('click', () => {
      toggleModal('newPasswordModal', false);
      sairDaEquipe();
    });

    $('studentLoginForm').addEventListener('submit', enviarLogin);
    $('studentEnrollForm').addEventListener('submit', enviarCadastro);
    $('btnStudentLogout').addEventListener('click', sairDoAluno);
    ['btnStudentRegister', 'btnStudentLogin'].forEach((id) => $(id).addEventListener('click', () => { aulaEscolhida = null; }));
    document.querySelectorAll('.campo-pin').forEach((c) => c.addEventListener('input', () => {
      c.value = c.value.replace(/\D/g, '').slice(0, 4);
    }));

    $('btnOpenTeam').addEventListener('click', () => {
      if (state.isDemoMode) {
        showToast('Limpe os dados de teste antes de abrir a equipe.', 'error');
        return;
      }
      $('teamPassword').classList.add('hidden');
      toggleModal('teamModal', true);
      listarEquipe();
    });
    $('btnCloseTeamModal').addEventListener('click', () => {
      $('teamPasswordValue').textContent = '';
      toggleModal('teamModal', false);
    });
    $('teamForm').addEventListener('submit', criarMembro);
  }

  async function iniciar() {
    ligarEventos();
    try {
      state.alunoToken = localStorage.getItem(STORAGE_KEYS.alunoSessao);
    } catch (_) {
      state.alunoToken = null;
    }
    const params = new URLSearchParams(location.search);
    if (params.get('aluno') === '1' || params.get('modo') === 'aluno') {
      await entrarComoAluno();
      if (params.get('avisos') === '1') Avisos.abrir(); // veio de uma notificação
      return;
    }
    const { data } = await state.supabaseClient.auth.getSession();
    const falha = data.session ? await abrirEquipe(data.session.user) : '';
    if (falha !== null) {
      openAuthModal(Boolean(falha));
      if (falha) erro('authErrorMsg', falha);
    }
  }

  return { iniciar, entrarComoAluno, atualizarAluno, escolherAula, sairDaAula, liberarPin };
})();
