// Contas de professores e ADMs. Só um ADM ativo cria, redefine ou desativa acessos.
import { createClient } from 'npm:@supabase/supabase-js@2';

const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  chaves.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Sem letras que se confundem (0/O, 1/l/I), porque a senha é digitada a partir do WhatsApp
function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let senha = '';
  while (senha.length < 12) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 256 - (256 % letras.length)) senha += letras[n % letras.length];
  }
  return senha;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return responder({ erro: 'Entre de novo para continuar.' }, 401);

    const { data: eu } = await admin.from('equipe').select('*').eq('user_id', user.id).maybeSingle();
    if (!eu?.ativo) return responder({ erro: 'Seu acesso está desativado.' }, 403);

    const { acao, ...dados } = await req.json();

    if (acao === 'trocar_minha_senha') {
      const senha = String(dados.senha ?? '');
      if (senha.length < 8) return responder({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400);
      const { error } = await admin.auth.admin.updateUserById(user.id, { password: senha });
      if (error) return responder({ erro: 'Não foi possível usar esta senha. Tente outra.' }, 400);
      const { error: erroPerfil } = await admin.from('equipe').update({ trocar_senha: false }).eq('user_id', user.id);
      if (erroPerfil) throw erroPerfil;
      return responder({ ok: true });
    }

    if (eu.tipo !== 'admin' || eu.trocar_senha) return responder({ erro: 'Só um ADM pode fazer isso.' }, 403);

    if (acao === 'criar') {
      const nome = String(dados.nome ?? '').trim().slice(0, 120);
      const email = String(dados.email ?? '').trim().toLowerCase();
      const tipo = dados.tipo === 'admin' ? 'admin' : 'professor';
      if (nome.length < 2 || !/^\S+@\S+\.\S+$/.test(email)) return responder({ erro: 'Confira o nome e o e-mail.' }, 400);

      const senha = senhaProvisoria();
      const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
      if (error) {
        const repetido = error.code === 'email_exists' || error.status === 422;
        return responder({ erro: repetido ? 'Este e-mail já tem uma conta.' : 'Não foi possível criar a conta.' }, 400);
      }
      const { error: erroPerfil } = await admin.from('equipe').insert({ user_id: data.user.id, nome, email, tipo });
      if (erroPerfil) {
        await admin.auth.admin.deleteUser(data.user.id); // não deixa conta pela metade
        throw erroPerfil;
      }
      return responder({ ok: true, senha });
    }

    const { data: pessoa } = await admin.from('equipe').select('*').eq('user_id', String(dados.user_id ?? '')).maybeSingle();
    if (!pessoa) return responder({ erro: 'Pessoa não encontrada.' }, 404);
    if (pessoa.user_id === user.id) return responder({ erro: 'Você não pode mudar o seu próprio acesso aqui.' }, 400);

    if (acao === 'nova_senha') {
      const senha = senhaProvisoria();
      // Primeiro tranca, depois troca: se algo falhar no meio, o acesso fica fechado
      const { error: erroPerfil } = await admin.from('equipe').update({ trocar_senha: true }).eq('user_id', pessoa.user_id);
      if (erroPerfil) throw erroPerfil;
      const { error } = await admin.auth.admin.updateUserById(pessoa.user_id, { password: senha });
      if (error) throw error;
      return responder({ ok: true, senha });
    }

    if (acao === 'definir_ativo') {
      const { error } = await admin.from('equipe').update({ ativo: Boolean(dados.ativo) }).eq('user_id', pessoa.user_id);
      if (error) throw error;
      return responder({ ok: true });
    }

    return responder({ erro: 'Ação desconhecida.' }, 400);
  } catch (err) {
    console.error(err);
    return responder({ erro: 'Algo deu errado. Tente de novo.' }, 500);
  }
});
