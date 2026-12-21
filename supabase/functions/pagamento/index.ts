// Função "pagamento": cobrança da assinatura do BoiForteApp pela Asaas (Pix Automático, cartão de crédito e boleto).
// Três jeitos de chamar (a função confere sozinha quem chamou; no painel do Supabase, "Verify JWT" fica DESLIGADO):
//   * pelo app, com o login da pessoa e { acao, ... }: assinar, trocar_cartao, pagar, cancelar, desistir, cancelar_tudo;
//   * pela Asaas (aviso/webhook de cobranças, assinaturas e Pix Automático), com o cabeçalho asaas-access-token;
//   * pelo Cron do Supabase, uma vez por dia, com o cabeçalho x-cron-secret (tarefa diária: confere cobranças,
//     tenta o cartão recusado, fim de contrato, cancelamentos pendentes e e-mails de aviso).
// Segredos (só no servidor): ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, CRON_SECRET e APP_ORIGIN.
// Opcionais: ASAAS_AMBIENTE=sandbox (testes), RESEND_API_KEY + AVISO_REMETENTE (e-mail dos avisos), APP_ENDERECO,
// ASAAS_AVISOS=sim|nao (a Asaas também manda e-mail e SMS das cobranças; sem esse segredo, só quando não há e-mail próprio).
// A regra de tudo está em _shared/pagamento.ts e _shared/cobranca.ts; aqui só se liga o Deno, o banco e a Asaas.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ESCOLHA_PADRAO } from '../_shared/cobranca.ts';
import { acaoDoApp, ASAAS_PRODUCAO, ASAAS_SANDBOX, avisoDaAsaas, clienteAsaas, ErroAsaas, ErroPedido, tarefaDiaria, type Dependencias, type PedidoApp } from '../_shared/pagamento.ts';

// APP_ORIGIN aceita um ou vários endereços separados por vírgula (domínio próprio, github.io, capacitor://localhost).
const ORIGEM_APP = (Deno.env.get('APP_ORIGIN') ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
const CHAVE = Deno.env.get('ASAAS_API_KEY') ?? '';
const TOKEN_AVISO = Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? '';
const SEGREDO_CRON = Deno.env.get('CRON_SECRET') ?? '';
const SANDBOX = (Deno.env.get('ASAAS_AMBIENTE') ?? '').trim().toLowerCase() === 'sandbox' || CHAVE.includes('_hmlg_');
const RESEND = Deno.env.get('RESEND_API_KEY') ?? '';
const REMETENTE = Deno.env.get('AVISO_REMETENTE') ?? '';
const ENDERECO_APP = Deno.env.get('APP_ENDERECO') ?? 'https://boiforteapp.com.br/app/';
// Avisos da própria Asaas (e-mail e SMS com o boleto ou o Pix; a Asaas cobra um valor por cobrança paga).
// Sem o segredo: ligados só enquanto o BoiForteApp não manda os próprios e-mails (Resend).
const AVISOS_ASAAS = (Deno.env.get('ASAAS_AVISOS') ?? (RESEND && REMETENTE ? 'nao' : 'sim')).trim().toLowerCase() === 'sim';
console.log('pagamento: Asaas', SANDBOX ? 'sandbox (testes)' : 'produção', '- plano que vem marcado:', ESCOLHA_PADRAO.plano, ESCOLHA_PADRAO.prazo,
  '- avisos da Asaas:', AVISOS_ASAAS ? 'ligados' : 'desligados', '- e-mail próprio:', RESEND && REMETENTE ? 'sim' : 'não');

const cabecalhos = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGEM_APP.includes(origem) ? { 'Access-Control-Allow-Origin': origem } : {}),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});
const responder = (corpo: unknown, status: number, origem: string | null) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos(origem), 'Content-Type': 'application/json' } });

/** Comparação de segredo sem vazar pelo tempo. */
function segredoIgual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** IP de quem chamou (a Asaas usa na análise de fraude do cartão). */
function ipDe(req: Request): string | null {
  const direto = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip');
  const xff = req.headers.get('x-forwarded-for');
  const ip = (direto ?? (xff ? xff.split(',')[0] : '') ?? '').trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}

async function enviarEmail(para: string, assunto: string, texto: string) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: REMETENTE, to: [para], subject: assunto, text: texto }),
  });
  if (!r.ok) throw new Error(`e-mail recusado (${r.status})`);
}

Deno.serve(async (req) => {
  const origem = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabecalhos(origem) });
  if (req.method !== 'POST') return responder({ erro: 'Método não permitido.' }, 405, origem);
  if (!CHAVE) return responder({ erro: 'A cobrança ainda não foi ligada no servidor do BoiForteApp.' }, 503, origem);

  const servico = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const base: Dependencias = {
    asaas: clienteAsaas({ chave: CHAVE, base: SANDBOX ? ASAAS_SANDBOX : ASAAS_PRODUCAO, agente: 'BoiForteApp/1.0', buscar: fetch }),
    rpc: async (nome, args) => {
      const { data, error } = await servico.rpc(nome, args);
      if (error) throw new ErroPedido(error.code === 'P0001' ? error.message : 'Não deu para gravar agora. Tente de novo em alguns minutos.', error.code === 'P0001' ? 400 : 500);
      return data;
    },
    log: (...x) => console.warn(...x),
    avisosDaAsaas: AVISOS_ASAAS,
  };

  // ---------- aviso da Asaas (webhook) ----------
  const tokenAsaas = req.headers.get('asaas-access-token');
  if (tokenAsaas !== null) {
    if (!segredoIgual(tokenAsaas, TOKEN_AVISO)) return new Response(null, { status: 401 });
    const ev = await req.json().catch(() => null);
    try {
      const r = await avisoDaAsaas(base, ev);
      return new Response(JSON.stringify(r.corpo), { status: r.status, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      // Nem deu para gravar o aviso (banco fora): 500 para a Asaas mandar de novo depois.
      console.error('pagamento aviso', (e as Error).message);
      return new Response(null, { status: 500 });
    }
  }

  // ---------- tarefa diária (Cron) ----------
  const cron = req.headers.get('x-cron-secret');
  if (cron !== null) {
    if (!segredoIgual(cron, SEGREDO_CRON)) return new Response(null, { status: 401 });
    try {
      const rel = await tarefaDiaria({ ...base, avisar: RESEND && REMETENTE ? enviarEmail : undefined, enderecoApp: ENDERECO_APP }, Date.now);
      console.log('pagamento: tarefa diária', JSON.stringify(rel));
      return responder(rel, 200, origem);
    } catch (e) {
      console.error('pagamento tarefa', (e as Error).message);
      return responder({ erro: (e as Error).message }, 500, origem);
    }
  }

  // ---------- pelo app ----------
  if (!origem || !ORIGEM_APP.includes(origem)) return responder({ erro: 'Origem não permitida.' }, 403, origem);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return responder({ erro: 'Entre na sua conta primeiro.' }, 401, origem);
  const usuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u, error: eu } = await usuario.auth.getUser(auth.slice(7));
  if (eu || !u?.user) return responder({ erro: 'Sua entrada venceu. Entre de novo.' }, 401, origem);
  if (!u.user.email_confirmed_at) return responder({ erro: 'Confirme seu e-mail para continuar: abra o link que mandamos.' }, 403, origem);
  const texto = await req.text().catch(() => '');
  if (texto.length > 6000) return responder({ erro: 'Pedido grande demais.' }, 413, origem);
  let pedido: unknown;
  try { pedido = JSON.parse(texto); } catch { pedido = null; }
  if (!pedido || typeof pedido !== 'object') return responder({ erro: 'Pedido inválido.' }, 400, origem);
  try {
    return responder(await acaoDoApp({ ...base, ip: ipDe(req) }, u.user.id, pedido as PedidoApp), 200, origem);
  } catch (e) {
    if (e instanceof ErroPedido) return responder({ erro: e.message }, e.status, origem);
    if (e instanceof ErroAsaas) {
      console.warn('pagamento asaas', e.status, e.codigo ?? '', e.message);
      return responder({ erro: e.message }, e.status >= 500 || e.status === 401 ? 502 : 400, origem);
    }
    console.error('pagamento', (e as Error)?.message);
    return responder({ erro: 'Não deu para concluir agora. Tente de novo em alguns minutos.' }, 500, origem);
  }
});
