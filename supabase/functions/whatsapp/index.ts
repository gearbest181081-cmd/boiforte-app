// Função "whatsapp": WhatsApp do Dono (resumo do dia, resumo da semana e avisos sérios).
// Dois jeitos de chamar:
//   * agendado (Cron do Supabase, de hora em hora), com o cabeçalho x-cron-secret = CRON_SECRET: manda para quem está na hora;
//   * pelo app, com o login da pessoa e { acao, fazenda }:
//       estado  -> diz se o envio automático está ligado no servidor;
//       codigo  -> manda o código de confirmação para o número que a pessoa salvou;
//       teste   -> manda o resumo de hoje agora (3 por dia).
// O resumo é montado aqui com os registros do banco e as mesmas contas do app (_shared/resumo.js, gerado de src/resumoDia.ts).
// Envio pela API oficial do WhatsApp (WhatsApp Cloud API, da Meta), com modelos de mensagem aprovados (ver CONFIGURAR.md).
// Segredos (só no servidor): WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, CRON_SECRET. Opcionais: WHATSAPP_MODELO_RESUMO,
// WHATSAPP_MODELO_ALERTA, WHATSAPP_MODELO_CODIGO, WHATSAPP_IDIOMA (pt_BR), WHATSAPP_API (versão da API da Meta).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import * as R from '../_shared/resumo.js';

// APP_ORIGIN aceita um ou vários endereços separados por vírgula (ex.: domínio próprio e github.io).
const ORIGEM_APP = (Deno.env.get('APP_ORIGIN') ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
const TOKEN_META = Deno.env.get('WHATSAPP_TOKEN') ?? '';
const NUMERO_META = Deno.env.get('WHATSAPP_PHONE_ID') ?? '';
const VERSAO_META = Deno.env.get('WHATSAPP_API') ?? 'v23.0';
const IDIOMA_META = Deno.env.get('WHATSAPP_IDIOMA') ?? 'pt_BR';
const MODELO = {
  resumo: Deno.env.get('WHATSAPP_MODELO_RESUMO') ?? 'boiforte_resumo',
  alerta: Deno.env.get('WHATSAPP_MODELO_ALERTA') ?? 'boiforte_alerta',
  codigo: Deno.env.get('WHATSAPP_MODELO_CODIGO') ?? 'boiforte_codigo',
};
const ligadoMeta = () => !!(TOKEN_META && NUMERO_META);

const cabecalhos = (origem: string | null): Record<string, string> => ({
  ...(origem && ORIGEM_APP.includes(origem) ? { 'Access-Control-Allow-Origin': origem } : {}),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});
const responder = (corpo: unknown, status: number, origem: string | null) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos(origem), 'Content-Type': 'application/json' } });
const RE_FAZENDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Comparação de segredo sem vazar pelo tempo. */
function segredoIgual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Erro da Meta em palavras (fica na tela do app e nos Logs). */
function motivoMeta(j: { error?: { code?: number; message?: string; error_data?: { details?: string } } } | null, status: number): string {
  const c = j?.error?.code;
  if (c === 131026 || c === 131030) return 'Este número não tem WhatsApp ou não pode receber mensagem.';
  if (c === 132001) return 'O modelo de mensagem não existe ou ainda não foi aprovado pela Meta (confira nome e idioma).';
  if (c === 132000 || c === 132012) return 'O modelo de mensagem da Meta não tem o mesmo número de variáveis do app.';
  if (c === 132015 || c === 132016) return 'O modelo de mensagem foi pausado ou desativado pela Meta.';
  if (c === 190 || status === 401) return 'A chave do WhatsApp (WHATSAPP_TOKEN) venceu ou está errada.';
  if (c === 131056 || c === 130429 || c === 80007 || status === 429) return 'Limite de mensagens da Meta atingido. Tente de novo mais tarde.';
  if (c === 131042) return 'Problema de pagamento na conta do WhatsApp Business.';
  return `WhatsApp recusou (${c ?? status}): ${(j?.error?.error_data?.details ?? j?.error?.message ?? '').slice(0, 160)}`;
}

/** Manda um modelo de mensagem aprovado. `botao`: texto do botão de copiar código (modelo de autenticação). */
async function mandarModelo(para: string, modelo: string, variaveis: string[], botao?: string) {
  const componentes: unknown[] = [{ type: 'body', parameters: variaveis.map((text) => ({ type: 'text', text })) }];
  if (botao) componentes.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: botao }] });
  const r = await fetch(`https://graph.facebook.com/${VERSAO_META}/${NUMERO_META}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN_META}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'template', template: { name: modelo, language: { code: IDIOMA_META }, components: componentes } }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    console.warn('whatsapp meta', r.status, JSON.stringify(j).slice(0, 400));
    throw new Error(motivoMeta(j, r.status));
  }
}

const TABELAS = ['lotes', 'pesagens', 'formulas', 'ingredientes', 'fornecimentos', 'movimentos', 'sanidade', 'lembretes', 'anotacoes',
  'animais', 'grupos', 'vendas', 'reproducao', 'pesosCria', 'desmamas', 'estacoes'];

// deno-lint-ignore no-explicit-any
async function dadosDaFazenda(servico: any, fazenda: string, nome: string, hoje: string) {
  const { data, error } = await servico.rpc('whatsapp_registros', { f: fazenda });
  if (error) throw new Error('Não deu para ler os registros da fazenda.');
  const d: Record<string, unknown> = { fazenda: nome, hoje };
  for (const t of TABELAS) d[t] = Array.isArray(data?.[t]) ? data[t] : [];
  return d;
}

/** Dia, hora e dia da semana agora em Brasília (UTC-3, sem horário de verão). */
function agoraBrasilia() {
  const hoje = R.hojeBrasilia();
  const hora = (new Date().getUTCHours() + 21) % 24;
  const diaSemana = new Date(hoje + 'T12:00:00Z').getUTCDay();
  return { hoje, hora, diaSemana };
}

/** Avisos já mandados (chave -> dia), sem os de mais de 7 dias, mais os novos. */
function juntarAvisos(antes: Record<string, string> | null, novos: string[], hoje: string): Record<string, string> {
  const limite = new Date(new Date(hoje + 'T12:00:00Z').getTime() - 7 * 86400_000).toISOString().slice(0, 10);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(antes ?? {})) if (typeof v === 'string' && v >= limite) out[k] = v;
  for (const k of novos) out[k] = hoje;
  // no máximo 200 chaves (as mais novas)
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 200));
}

interface DaVez {
  fazenda_id: string; usuario_id: string; telefone: string; fazenda: string; diario: boolean; semanal: boolean; alertas: boolean;
  avisos_enviados: Record<string, string> | null; alertas_hoje: number;
}

// deno-lint-ignore no-explicit-any
async function rodadaAgendada(servico: any) {
  const { hoje, hora, diaSemana } = agoraBrasilia();
  const { data, error } = await servico.rpc('whatsapp_da_vez', { p_hoje: hoje, p_hora: hora, p_dia_semana: diaSemana });
  if (error) throw new Error('Não deu para ler quem recebe.');
  const fila = (data ?? []) as DaVez[];
  const inicio = Date.now();
  const cont = { resumos: 0, avisos: 0, falhas: 0 };
  const cache = new Map<string, Record<string, unknown>>();
  for (const p of fila) {
    if (Date.now() - inicio > 120_000) break; // tempo da função é limitado: o resto vai na próxima hora
    try {
      if (!cache.has(p.fazenda_id)) cache.set(p.fazenda_id, await dadosDaFazenda(servico, p.fazenda_id, p.fazenda, hoje));
      const d = cache.get(p.fazenda_id)!;
      const marcar = (tipo: string, avisos?: Record<string, string>, erro?: string) =>
        servico.rpc('whatsapp_marcar', { f: p.fazenda_id, u: p.usuario_id, p_tipo: tipo, p_hoje: hoje, p_avisos: avisos ?? null, p_erro: erro ?? null });
      if (p.semanal || p.diario) {
        const r = R.montarResumo(d, p.semanal ? 'semanal' : 'diario');
        await mandarModelo(p.telefone, MODELO.resumo, R.variaveisResumo(r));
        // os avisos graves que foram no resumo não voltam como "aviso na hora"
        const graves = r.avisos.filter((a: { nivel: string }) => a.nivel === 'ruim').map(R.chaveAviso);
        await marcar(p.semanal ? 'semanal' : 'diario', juntarAvisos(p.avisos_enviados, graves, hoje));
        cont.resumos++;
      } else if (p.alertas) {
        const enviados = juntarAvisos(p.avisos_enviados, [], hoje);
        const novos = R.avisosSerios(d).filter((a: { titulo: string }) => !(R.chaveAviso(a) in enviados));
        if (!novos.length) continue;
        await mandarModelo(p.telefone, MODELO.alerta, R.variaveisAlerta(p.fazenda, novos));
        await marcar('alerta', juntarAvisos(enviados, novos.map(R.chaveAviso), hoje));
        cont.avisos++;
      }
    } catch (e) {
      cont.falhas++;
      const msg = (e as Error).message;
      console.warn('whatsapp', p.fazenda_id, msg);
      await servico.rpc('whatsapp_marcar', { f: p.fazenda_id, u: p.usuario_id, p_tipo: 'erro', p_hoje: hoje, p_avisos: null, p_erro: msg });
    }
  }
  console.log('whatsapp rodada', JSON.stringify({ hoje, hora, fila: fila.length, ...cont }));
  return { fila: fila.length, ...cont };
}

/** Código de 6 números, sorteado com o gerador seguro. */
function sortearCodigo(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0] % 1_000_000).padStart(6, '0');
}

Deno.serve(async (req) => {
  const origem = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabecalhos(origem) });
  if (req.method !== 'POST') return responder({ erro: 'Método não permitido.' }, 405, origem);
  const servico = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // ---------- agendado ----------
  if (segredoIgual(req.headers.get('x-cron-secret') ?? '', Deno.env.get('CRON_SECRET') ?? '')) {
    if (!ligadoMeta()) return responder({ ligado: false, erro: 'WhatsApp não configurado no servidor.' }, 200, origem);
    try { return responder(await rodadaAgendada(servico), 200, origem); } catch (e) {
      console.error('whatsapp rodada', (e as Error).message);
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
  const corpo = await req.json().catch(() => null) as { acao?: unknown; fazenda?: unknown } | null;
  if (corpo?.acao === 'estado') return responder({ ligado: ligadoMeta() }, 200, origem);
  if (typeof corpo?.fazenda !== 'string' || !RE_FAZENDA.test(corpo.fazenda)) return responder({ erro: 'Ligue o celular a uma fazenda na nuvem.' }, 400, origem);
  if (!ligadoMeta()) return responder({ erro: 'O envio automático pelo WhatsApp ainda não foi ligado no servidor do BoiForteApp.', ligado: false }, 503, origem);
  const fazenda = corpo.fazenda;
  const { hoje } = agoraBrasilia();

  if (corpo.acao === 'codigo') {
    // papel, número salvo e limite (3 por hora) conferidos no banco, como a própria pessoa
    const { data: tel, error } = await usuario.rpc('pedir_codigo_whatsapp', { f: fazenda });
    if (error) return responder({ erro: error.message }, 429, origem);
    const codigo = sortearCodigo();
    const { error: eg } = await servico.rpc('whatsapp_guardar_codigo', { f: fazenda, u: u.user.id, p_codigo: codigo });
    if (eg) return responder({ erro: 'Não deu para guardar o código. Tente de novo.' }, 500, origem);
    try { await mandarModelo(String(tel), MODELO.codigo, [codigo], codigo); } catch (e) {
      return responder({ erro: (e as Error).message }, 502, origem);
    }
    await servico.rpc('whatsapp_marcar', { f: fazenda, u: u.user.id, p_tipo: 'codigo', p_hoje: hoje, p_avisos: null, p_erro: null });
    return responder({ ok: true }, 200, origem);
  }

  if (corpo.acao === 'teste') {
    const { data: t, error } = await usuario.rpc('pedir_teste_whatsapp', { f: fazenda });
    if (error) return responder({ erro: error.message }, 429, origem);
    try {
      const d = await dadosDaFazenda(servico, fazenda, String(t?.fazenda ?? 'Fazenda'), hoje);
      await mandarModelo(String(t?.telefone), MODELO.resumo, R.variaveisResumo(R.montarResumo(d, 'diario')));
    } catch (e) {
      return responder({ erro: (e as Error).message }, 502, origem);
    }
    return responder({ ok: true }, 200, origem);
  }

  return responder({ erro: 'Pedido inválido.' }, 400, origem);
});
