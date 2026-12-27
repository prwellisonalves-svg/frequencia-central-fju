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
