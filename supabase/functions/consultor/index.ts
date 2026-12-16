// Função "consultor": responde a pergunta (falada no app e virada em texto no próprio celular) sobre a fazenda.
// Segurança: exige login, ser da fazenda e plano Pro; limite por pessoa, por fazenda e geral no banco (pode_usar_consultor),
// e a chave da IA fica só aqui no servidor. O CORS (APP_ORIGIN) só impede outros sites de usar a função pelo navegador
// de alguém; não é a proteção principal, porque fora do navegador qualquer um escolhe o cabeçalho Origin.
// Custo: modelo pequeno (Haiku), esforço baixo e resposta curta; menos de R$ 0,01 por pergunta.
import Anthropic from 'npm:@anthropic-ai/sdk@1.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { manualParaIA, separarVideoDaResposta } from '../_shared/ajuda.ts';
import { SISTEMA_CONSULTOR, limparResposta, montarMensagem, validarPedidoConsultor } from '../_shared/consultor.ts';

// APP_ORIGIN aceita um ou vários endereços separados por vírgula (ex.: domínio próprio e github.io).
const ORIGEM_CONSULTOR = (Deno.env.get('APP_ORIGIN') ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
// Só manda Access-Control-Allow-Origin para o endereço do app (nunca o valor "null", que casaria com iframes isolados).
const corsConsultor = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGEM_CONSULTOR.includes(origem) ? { 'Access-Control-Allow-Origin': origem } : {}),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});
const responder = (corpo: unknown, status: number, origem: string | null) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsConsultor(origem), 'Content-Type': 'application/json' } });

const iaConsultor = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
// Instruções fixas + manual do app (para ensinar a usar e indicar o ponto certo do vídeo de ajuda).
const SISTEMA = `${SISTEMA_CONSULTOR}\n\n${manualParaIA()}`;

/** Data de hoje em Brasília, por extenso curto (ex.: "01/12/2026"). */
const hojeBrasil = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

Deno.serve(async (req) => {
  const origem = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsConsultor(origem) });
  if (req.method !== 'POST') return responder({ erro: 'Método não permitido.' }, 405, origem);
  if (!origem || !ORIGEM_CONSULTOR.includes(origem)) return responder({ erro: 'Origem não permitida.' }, 403, origem);
  if (Number(req.headers.get('Content-Length') ?? 0) > 40_000) return responder({ erro: 'Pergunta grande demais.' }, 413, origem);

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return responder({ erro: 'Entre na sua conta primeiro.' }, 401, origem);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: u, error: eu } = await sb.auth.getUser(auth.slice(7));
  if (eu || !u?.user) return responder({ erro: 'Sua entrada venceu. Entre de novo.' }, 401, origem);

  let pedido;
  try {
    const texto = await req.text();
    if (texto.length > 40_000) return responder({ erro: 'Pergunta grande demais.' }, 413, origem);
    pedido = validarPedidoConsultor(JSON.parse(texto));
  } catch (e) { return responder({ erro: e instanceof SyntaxError ? 'Pedido inválido.' : (e as Error).message }, 400, origem); }

  // Confere fazenda, plano Pro e limites, e já conta a pergunta.
  const { data: restam, error: ec } = await sb.rpc('pode_usar_consultor', { f: pedido.fazenda });
  if (ec) return responder({ erro: ec.message }, 429, origem);

  const mensagens: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const t of pedido.conversa) mensagens.push({ role: 'user', content: t.pergunta }, { role: 'assistant', content: t.resposta });
  mensagens.push({ role: 'user', content: montarMensagem(pedido, hojeBrasil()) });

  try {
    const r = await iaConsultor.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 4000,
      system: SISTEMA,
      output_config: { effort: 'low' },
      messages: mensagens,
    } as never) as unknown as { stop_reason: string; content: { type: string; text?: string }[] };
    if (r.stop_reason === 'refusal') return responder({ erro: 'Não consigo responder essa pergunta. Pergunte de outro jeito.' }, 422, origem);
    // A linha "VIDEO: codigo" vira o campo video (só código que existe); o texto volta sem ela.
    const { texto: resposta, video } = separarVideoDaResposta(limparResposta(r.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n')));
    if (!resposta) return responder({ erro: 'Não consegui responder agora. Tente de novo.' }, 502, origem);
    return responder({ resposta, video, restam: typeof restam === 'number' ? restam : null }, 200, origem);
  } catch (e) {
    console.error('consultor', (e as Error).message);
    return responder({ erro: 'O Consultor não respondeu agora. Tente de novo daqui a pouco.' }, 502, origem);
  }
});
