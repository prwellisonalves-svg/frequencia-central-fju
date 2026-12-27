// @ts-nocheck
// ARQUIVO GERADO por gerar.py. Não edite aqui.

// Envia para o celular os avisos novos do sininho. O banco chama esta função a cada 5 minutos.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const SITE = 'https://frequencia-central-fju.vercel.app';
const LEMBRETE_ANTES_MIN = 3 * 60; // lembrete sai até 3 horas antes da aula
const ACORDA = 7 * 60;             // nada é enviado antes das 7h nem depois das 22h
const DORME = 22 * 60;
const DIAS_DE_ATRASO = 7;          // presença lançada com mais atraso que isso não vira notificação
const MAXIMO_SEPARADOS = 3;        // acima disso, vai uma notificação só

const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const banco = createClient(
  Deno.env.get('SUPABASE_URL')!,
  chaves.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const responder = (corpo, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

const certo = async (consulta) => {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
};

/** As chaves nascem aqui, no primeiro uso, e ficam só no banco. */
async function lerConfig() {
  const ler = () => certo(banco.from('push_config').select('*').eq('id', true).single());
  const config = await ler();
  if (config.chave_privada) return config;
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  await certo(banco.from('push_config').update({ chave_publica: publicKey, chave_privada: privateKey }).eq('id', true).is('chave_privada', null));
  return ler();
}

/** Os mesmos avisos que o aluno vê no sininho. */
function avisosDoAluno(aluno, dados) {
  const minhas = new Set(aluno.matriculas.map((m) => m.class_id));
  state = {
    alunoToken: 'servidor',
    studentProfile: {},
    schedule: dados.grade.map((c) => ({
      id: c.id, day: c.day, time: c.time, name: c.name,
      duracaoMeses: c.duracao_meses, duracaoSemanas: c.duracao_semanas, periodoInicio: c.periodo_inicio,
    })),
    enrollments: aluno.matriculas.map((m) => ({ id: m.id, classId: m.class_id, studentName: '', createdAt: m.created_at })),
    rollCallRecords: [
      ...aluno.presencas.map((p) => ({ classId: p.class_id, lessonDate: p.lesson_date, enrollmentId: p.enrollment_id, present: true })),
      ...dados.aulas_dadas.filter((a) => minhas.has(a.class_id))
        .map((a) => ({ classId: a.class_id, lessonDate: a.lesson_date, enrollmentId: null, present: true })),
    ],
    orgulho: aluno.orgulho,
  };
  return Avisos.montar(dados.recados);
}

/** Lembrete espera as últimas horas antes da aula. */
function naHora(aviso, minutos) {
  if (aviso.tipo !== 'lembrete') return true;
  const cls = state.schedule.find((c) => aviso.id.startsWith(`lembrete:${c.id}:`));
  return minutos >= parseTimeMinutes(cls.time) - LEMBRETE_ANTES_MIN;
}

async function enviar(aparelho, aviso, config) {
  const pedido = webpush.generateRequestDetails(
    { endpoint: aparelho.endpoint, keys: { p256dh: aparelho.p256dh, auth: aparelho.auth } },
    JSON.stringify({ id: aviso.id, titulo: aviso.titulo, texto: aviso.texto }),
    {
      TTL: aviso.tipo === 'lembrete' ? LEMBRETE_ANTES_MIN * 60 : 24 * 60 * 60,
      urgency: 'high',
      vapidDetails: { subject: SITE, publicKey: config.chave_publica, privateKey: config.chave_privada },
    },
  );
  delete pedido.headers['Content-Length']; // o fetch calcula
  const r = await fetch(pedido.endpoint, { method: 'POST', headers: pedido.headers, body: pedido.body, signal: AbortSignal.timeout(10000) });
  await r.body?.cancel();
  if (r.status === 404 || r.status === 410) {
    // O aluno desligou no celular ou desinstalou
    await certo(banco.from('push_aparelhos').delete().eq('endpoint', aparelho.endpoint));
  } else if (!r.ok) {
    console.error('envio recusado', r.status, new URL(aparelho.endpoint).host);
  }
  return r.ok;
}

async function cuidarDoAluno(aluno, avisos, config) {
  const novos = aluno.aparelhos.filter((a) => !a.iniciado);
  const enviados = new Set(aluno.enviados);
  let pendentes = avisos.filter((a) => !enviados.has(a.id));

  if (novos.length > 0) {
    // Quem acabou de ligar não recebe de uma vez tudo o que já estava no sininho
    const antigos = pendentes.filter((a) => a.tipo !== 'lembrete').map((a) => a.id);
    if (antigos.length > 0) await certo(banco.rpc('push_reservar', { p_whatsapp: aluno.whatsapp, p_ids: antigos }));
    await certo(banco.from('push_aparelhos').update({ iniciado: true }).in('endpoint', novos.map((a) => a.endpoint)));
    pendentes = pendentes.filter((a) => a.tipo === 'lembrete');
  }

  const vistos = new Set(aluno.vistos);
  // Quem já leu no site não é avisado de novo, menos no lembrete, que serve para a hora da aula
  pendentes = pendentes.filter((a) => a.enviar && (a.tipo === 'lembrete' || !vistos.has(a.id)));
  if (pendentes.length === 0) return 0;
  const meus = new Set(await certo(banco.rpc('push_reservar', { p_whatsapp: aluno.whatsapp, p_ids: pendentes.map((a) => a.id) })));
  pendentes = pendentes.filter((a) => meus.has(a.id));
  if (pendentes.length > MAXIMO_SEPARADOS) {
    pendentes = [{ id: 'varios', tipo: 'varios', titulo: `Você tem ${pendentes.length} avisos novos`, texto: `${pendentes[0].titulo} e mais.` }];
  }
  const envios = await Promise.allSettled(pendentes.flatMap((aviso) => aluno.aparelhos.map((a) => enviar(a, aviso, config))));
  envios.filter((e) => e.status === 'rejected').forEach((e) => console.error('envio falhou', String(e.reason)));
  return envios.filter((e) => e.value === true).length;
}

Deno.serve(async (req) => {
  try {
    const config = await lerConfig();
    // Só o próprio banco conhece o segredo
    if (req.headers.get('x-segredo') !== config.segredo) return responder({ erro: 'Sem permissão.' }, 401);

    const [h, m] = new Date().toLocaleTimeString('pt-BR', { timeZone: APP_TIMEZONE, hour12: false }).split(':').map(Number);
    const minutos = h * 60 + m;
    if (minutos < ACORDA || minutos >= DORME) return responder({ ok: true, enviados: 0 });

    const dados = await certo(banco.rpc('push_dados'));
    const limite = addDaysISO(getTodayISOInTZ(), -DIAS_DE_ATRASO);
    let enviados = 0;
    for (let i = 0; i < dados.alunos.length; i += 20) {
      const lote = dados.alunos.slice(i, i + 20).map((aluno) => {
        // Tudo o que usa "state" acontece aqui, antes de qualquer espera
        const avisos = avisosDoAluno(aluno, dados)
          .filter((a) => a.tipo !== 'lembrete' || naHora(a, minutos))
          .map((a) => ({ ...a, enviar: a.quando.slice(0, 10) >= limite }));
        return cuidarDoAluno(aluno, avisos, config);
      });
      (await Promise.allSettled(lote)).forEach((r) => {
        if (r.status === 'fulfilled') enviados += r.value;
        else console.error('aluno sem envio', r.reason);
      });
    }
    return responder({ ok: true, enviados });
  } catch (err) {
    console.error(err);
    return responder({ erro: 'Algo deu errado.' }, 500);
  }
});


// ---------- Regras copiadas do site ----------
let state = {};

const APP_TIMEZONE = 'America/Sao_Paulo';

const DAYS_META = [
  { code: 'DOM', name: 'Domingo', short: 'DOM', offset: 0 },
  { code: 'SEG', name: 'Segunda-feira', short: 'SEG', offset: 1 },
  { code: 'TER', name: 'Terça-feira', short: 'TER', offset: 2 },
  { code: 'QUA', name: 'Quarta-feira', short: 'QUA', offset: 3 },
  { code: 'QUI', name: 'Quinta-feira', short: 'QUI', offset: 4 },
  { code: 'SEX', name: 'Sexta-feira', short: 'SEX', offset: 5 },
  { code: 'SAB', name: 'Sábado', short: 'SÁB', offset: 6 },
];

function getTodayISOInTZ() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: APP_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const map = {};
    parts.forEach(p => { map[p.type] = p.value; });
    return `${map.year}-${map.month}-${map.day}`;
  } catch (_) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

function parseISODateUTC(isoStr) {
  const [y, m, d] = String(isoStr).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatUTCDateToISO(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysISO(isoStr, days) {
  const dt = parseISODateUTC(isoStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUTCDateToISO(dt);
}

function getSundayOfWeek(isoStr) {
  const dt = parseISODateUTC(isoStr);
  const dayOfWeek = dt.getUTCDay(); // 0 = Domingo ... 6 = Sábado
  dt.setUTCDate(dt.getUTCDate() - dayOfWeek);
  return formatUTCDateToISO(dt);
}

function formatDateBR(isoStr) {
  if (!isoStr || !String(isoStr).includes('-')) return '—';
  const [y, m, d] = String(isoStr).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function getCurrentDayCodeInTZ() {
  const todayISO = getTodayISOInTZ();
  const dt = parseISODateUTC(todayISO);
  const idx = dt.getUTCDay();
  return DAYS_META[idx] ? DAYS_META[idx].code : 'DOM';
}

function parseTimeMinutes(timeStr) {
  const match = String(timeStr || '').match(/(\d{1,2})\D+(\d{1,2})?/);
  if (!match) return 9999;
  const h = parseInt(match[1], 10) || 0;
  const min = parseInt(match[2] || '0', 10) || 0;
  return h * 60 + min;
}

function formatClassTime(timeStr) {
  const match = String(timeStr || '').trim().match(/^(\d{1,2})\s*[h:]\s*(\d{2})?$/i);
  return match ? `${match[1].padStart(2, '0')}h${match[2] || '00'}` : String(timeStr || '');
}

function normalizeWhatsappDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function getStudentsAtRisk() {
  const hoje = getTodayISOInTZ();
  const datasPorAula = new Map();
  const presentes = new Set();
  state.rollCallRecords.forEach((r) => {
    if (!r.present || r.lessonDate > hoje) return;
    presentes.add(`${r.enrollmentId}|${r.lessonDate}`);
    if (!datasPorAula.has(r.classId)) datasPorAula.set(r.classId, new Set());
    datasPorAula.get(r.classId).add(r.lessonDate);
  });

  return state.enrollments.map((enr) => {
    const cls = state.schedule.find(c => c.id === enr.classId);
    if (!cls) return null;
    const desde = [Conquistas.periodoDaAula(cls).inicio, String(enr.createdAt || '').slice(0, 10)].sort().pop();
    const datas = [...(datasPorAula.get(cls.id) || [])]
      .filter(d => d >= desde && (d !== hoje || presentes.has(`${enr.id}|${d}`)))
      .sort()
      .reverse();
    const ultima = datas.findIndex(d => presentes.has(`${enr.id}|${d}`));
    return { enr, cls, faltas: ultima === -1 ? datas.length : ultima, ultimaPresenca: ultima === -1 ? null : datas[ultima], datasPerdidas: ultima === -1 ? datas : datas.slice(0, ultima) };
  }).filter(x => x && x.faltas >= 2)
    .sort((a, b) => b.faltas - a.faltas || a.enr.studentName.localeCompare(b.enr.studentName));
}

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
