// Função "ler-foto": lê o rótulo de um núcleo/suplemento, o visor de uma balança, o brinco ou a ficha de papel a partir de uma foto.
// Segurança: exige login, ser da fazenda e plano Pro; cota mensal da fazenda, diária por pessoa e teto geral no banco (pode_usar_foto),
// e a chave da IA fica só aqui no servidor. O CORS (APP_ORIGIN) só impede outros sites de usar a função pelo navegador
// de alguém; não é a proteção principal, porque fora do navegador qualquer um escolhe o cabeçalho Origin.
// A resposta da IA é limpa por limparLeitura antes de voltar; o app ainda mostra tudo para conferir.
import Anthropic from 'npm:@anthropic-ai/sdk@1.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ESFORCO, ESQUEMA, MAX_TOKENS, PROMPT, REGRA_VAZIO, limparLeitura, validarPedido } from '../_shared/foto.ts';

// APP_ORIGIN aceita um ou vários endereços separados por vírgula (ex.: domínio próprio e github.io).
// Modelo da leitura por foto. Padrão: Claude Haiku 5.5 (o mais barato). Para voltar ao Opus sem publicar de novo,
// crie o segredo LER_FOTO_MODELO = claude-opus-5-5 no painel do Supabase (Edge Functions › Secrets).
const MODELO_FOTO = (Deno.env.get('LER_FOTO_MODELO') ?? '').trim() || 'claude-haiku-5-5';
// Reserva: tentado só quando o primeiro não consegue. LER_FOTO_RESERVA = nenhum desliga a reserva.
const RESERVA = (Deno.env.get('LER_FOTO_RESERVA') ?? '').trim();
const MODELO_RESERVA = RESERVA === 'nenhum' ? '' : RESERVA || 'claude-opus-5-5';
const ORIGEM = (Deno.env.get('APP_ORIGIN') ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
// Só manda Access-Control-Allow-Origin para o endereço do app (nunca o valor "null", que casaria com iframes isolados).
const cors = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGEM.includes(origem) ? { 'Access-Control-Allow-Origin': origem } : {}),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});
const resposta = (corpo: unknown, status: number, origem: string | null) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors(origem), 'Content-Type': 'application/json' } });

const ia = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

Deno.serve(async (req) => {
  const origem = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origem) });
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405, origem);
  if (!origem || !ORIGEM.includes(origem)) return resposta({ erro: 'Origem não permitida.' }, 403, origem);
  if (Number(req.headers.get('Content-Length') ?? 0) > 6_500_000) return resposta({ erro: 'Foto grande demais.' }, 413, origem);

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return resposta({ erro: 'Entre na sua conta primeiro.' }, 401, origem);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: u, error: eu } = await sb.auth.getUser(auth.slice(7));
  if (eu || !u?.user) return resposta({ erro: 'Sua entrada venceu. Entre de novo.' }, 401, origem);

  let pedido;
  try { pedido = validarPedido(await req.json()); } catch (e) { return resposta({ erro: (e as Error).message }, 400, origem); }

  const { error: ec } = await sb.rpc('pode_usar_foto', { f: pedido.fazenda });
  if (ec) return resposta({ erro: ec.message }, 429, origem);

  // Tenta primeiro o modelo barato; se ele não der conta (erro, recusa, resposta cortada ou "não legível"),
  // tenta uma vez o modelo de reserva (Opus). Assim só se paga o Opus nas fotos difíceis.
  const modelos = [MODELO_FOTO, ...(MODELO_RESERVA && MODELO_RESERVA !== MODELO_FOTO ? [MODELO_RESERVA] : [])];
  let ultimo: { status: number; erro: string } = { status: 502, erro: 'A leitura não funcionou agora. Tente de novo ou digite os valores.' };
  let ilegivel: unknown = null;
  for (const modelo of modelos) {
    const r = await lerCom(modelo, pedido);
    if ('lida' in r) {
      if ((r.lida as { legivel?: boolean }).legivel === false) { ilegivel = r.lida; console.warn('ler-foto', modelo, pedido.tipo, 'não legível'); continue; }
      return resposta(r.lida, 200, origem);
    }
    console.error('ler-foto', modelo, pedido.tipo, r.motivo);
    ultimo = r;
  }
  return ilegivel ? resposta(ilegivel, 200, origem) : resposta({ erro: ultimo.erro }, ultimo.status, origem);
});

type Resultado = { lida: unknown } | { status: number; erro: string; motivo: string };

async function lerCom(modelo: string, pedido: ReturnType<typeof validarPedido>): Promise<Resultado> {
  try {
    const r = await ia.beta.messages.create({
      model: modelo,
      max_tokens: MAX_TOKENS[pedido.tipo],
      // Recusa por segurança: no Opus o próprio servidor tenta outro modelo; o Haiku não tem esse recurso.
      ...(modelo.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      output_config: { effort: ESFORCO[pedido.tipo], format: { type: 'json_schema', schema: ESQUEMA[pedido.tipo] } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: pedido.mime, data: pedido.imagem } },
          { type: 'text', text: `${PROMPT[pedido.tipo]}\n${REGRA_VAZIO}` },
        ],
      }],
    } as never) as unknown as { stop_reason: string; content: { type: string; text?: string }[] };
    if (r.stop_reason === 'refusal') return { status: 422, erro: 'Não consegui ler esta foto. Digite os valores.', motivo: 'recusa' };
    if (r.stop_reason === 'max_tokens') return { status: 422, erro: 'Não consegui ler esta foto. Tente outra mais perto.', motivo: 'max_tokens' };
    const texto = r.content.find((b) => b.type === 'text')?.text ?? '';
    return { lida: limparLeitura(pedido.tipo, JSON.parse(texto)) };
  } catch (e) {
    return { status: 502, erro: 'A leitura não funcionou agora. Tente de novo ou digite os valores.', motivo: (e as Error).message };
  }
}
