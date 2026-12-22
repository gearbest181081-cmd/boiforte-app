// Ligação com o Supabase (login, equipe, sincronização e leitura por foto).
// O endereço e a chave pública vêm do build (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY). A chave pública
// pode estar no app: ela só deixa chegar até as regras do servidor, que conferem tudo (ver SEGURANCA.md).
// A biblioteca só é carregada quando a nuvem é usada, para o app continuar leve e abrir sem internet.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Papel } from './esquema';
import { CACHE_SATELITE } from './rastros';
import type { LinhaRemota, OpEnvio, Resultado, Transporte } from './sinc';
import { ErroFoto, MIME_EXT, type ArmazemFotos, type TipoErroFoto } from '../anotacoes';
import { ERRO_SEM_INTERNET } from '../erros';
import type { TipoFoto } from '../../supabase/functions/_shared/foto';
import { separarVideoDaResposta } from '../../supabase/functions/_shared/ajuda';
import type { Escolha, FormaId, PlanoId, PrazoId } from '../../supabase/functions/_shared/cobranca';

const URL_NUVEM = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const CHAVE_PUBLICA = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const nuvemConfigurada = () => !!(URL_NUVEM && CHAVE_PUBLICA && /^https:\/\//.test(URL_NUVEM));

export const CHAVE_SESSAO = 'boiforte-sessao';

let cliente: Promise<SupabaseClient> | null = null;
export function sb(): Promise<SupabaseClient> {
  if (!nuvemConfigurada()) return Promise.reject(new Error('A nuvem ainda não foi configurada neste app.'));
  if (!cliente) {
    const c = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(URL_NUVEM!, CHAVE_PUBLICA!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: CHAVE_SESSAO } }));
    // Não carregou (sem internet na primeira vez): esquece, para tentar de novo quando o sinal voltar.
    c.catch(() => { if (cliente === c) cliente = null; });
    cliente = c;
  }
  return cliente;
}

/** Erro do servidor já traduzido. O texto técnico fica em `tecnico`, só para o app decidir o que fazer (não vai para a tela). */
export class ErroServidor extends Error {
  constructor(msg: string, public tecnico: string) { super(msg); }
}

/** Mensagem de erro em português simples (sem detalhe técnico). */
export function erro(e: { message?: string; code?: string } | null | undefined): Error {
  const m = e?.message ?? '', cod = e?.code ?? '';
  // Mensagem escrita por nós nas funções do banco (raise exception): já é para a pessoa.
  if (cod === 'P0001' && m) return new Error(m);
  const dizer = (msg: string) => new ErroServidor(msg, m);
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return dizer(ERRO_SEM_INTERNET);
  if (/Invalid login credentials/i.test(m)) return dizer('E-mail ou senha errados. Confira e tente de novo. Se ainda não criou sua senha, toque em "Primeiro acesso".');
  if (/Email not confirmed/i.test(m)) return dizer('Seu e-mail ainda não foi confirmado. Toque em "Primeiro acesso" para receber o link.');
  if (/weak|Password should|password.*(characters|contain)/i.test(m)) return dizer(`Senha fraca: use pelo menos ${SENHA_MINIMA} letras e números misturados.`);
  if (/already registered/i.test(m)) return dizer('Este e-mail já tem conta. Entre com a senha ou toque em "Esqueci a senha".');
  if (/Error sending/i.test(m)) return dizer('Não consegui mandar o e-mail agora. Espere uns minutos e tente de novo.');
  if (/address.*not authorized|email address.*invalid|invalid format/i.test(m)) return dizer('Não consegui mandar o e-mail para este endereço. Confira o e-mail.');
  if (/signups? not allowed|signups? (is|are) disabled/i.test(m)) return dizer('O cadastro de contas novas está fechado agora. Fale com o suporte.');
  if (/banned/i.test(m)) return dizer('Esta conta está bloqueada. Fale com o suporte.');
  if (/Token has expired or is invalid|otp/i.test(m)) return dizer('Código ou link errado ou vencido. Peça outro.');
  if (/JWT|token|session/i.test(m)) return dizer('Sua entrada venceu. Entre de novo.');
  if (/rate limit|Too many|security purposes/i.test(m)) return dizer('Muitas tentativas. Espere um minuto e tente de novo.');
  if (cod === '57014' || /timeout|timed out/i.test(m)) return dizer('O servidor demorou para responder. Tente de novo.');
  if (FALTA_NO_SERVIDOR.test(m)) return dizer('Esta parte ainda não está ligada no servidor. Tente mais tarde ou avise o suporte.');
  // Texto técnico em inglês (do banco ou do serviço de login): a pessoa vê um aviso simples, com o código para o suporte.
  if (cod || /\b(the|is|not|error|failed|invalid|function|relation|column|constraint|unexpected|denied|violates)\b/i.test(m)) return dizer(`Não deu certo no servidor${cod ? ` (código ${cod})` : ''}. Tente de novo daqui a pouco.`);
  return new Error(m || 'Não deu certo. Tente de novo.');
}

async function rpc<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (await sb()).rpc(nome, args);
  if (error) throw erro(error);
  return data as T;
}

// ---------- entrada com e-mail e senha ----------
// Primeiro acesso: link no e-mail -> a pessoa entra por ele -> cadastra a senha.
// Depois: e-mail e senha. Esqueceu: outro link -> senha nova.
// Quem decide se a senha é forte e limita as tentativas é o servidor (painel do Supabase, ver CONFIGURAR.md);
// a conferência daqui só evita mandar uma senha que ele vai recusar.

const RE_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export const SENHA_MINIMA = 8;
const CHAVE_ULTIMO_EMAIL = 'boiforte-ultimo-email';

function emailLimpo(email: string) {
  const e = email.trim().toLowerCase();
  if (!RE_EMAIL.test(e)) throw new Error('Confira o e-mail.');
  return e;
}
const enderecoDoApp = () => location.origin + location.pathname;

/** O que falta na senha, em português simples (ou null se está boa). */
export function problemaNaSenha(senha: string): string | null {
  if (senha.length < SENHA_MINIMA) return `A senha precisa de pelo menos ${SENHA_MINIMA} letras ou números.`;
  if (senha.length > 72) return 'Senha comprida demais (até 72).';
  if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) return 'Misture letras e números (exemplo: boi2026forte).';
  return null;
}

export function ultimoEmail(): string {
  try { return localStorage.getItem(CHAVE_ULTIMO_EMAIL) ?? ''; } catch { return ''; }
}
function lembrarEmail(e: string) { try { localStorage.setItem(CHAVE_ULTIMO_EMAIL, e); } catch { /* sem armazenamento */ } }

export async function entrarComSenha(email: string, senha: string) {
  const e = emailLimpo(email);
  if (!senha) throw new Error('Digite sua senha.');
  const { error } = await (await sb()).auth.signInWithPassword({ email: e, password: senha });
  if (error) throw erro(error);
  lembrarEmail(e);
}

/** Primeiro acesso: manda o link de confirmação (cria a conta se ainda não existe). */
export async function mandarLinkPrimeiroAcesso(email: string) {
  const e = emailLimpo(email);
  const { error } = await (await sb()).auth.signInWithOtp({ email: e, options: { shouldCreateUser: true, emailRedirectTo: enderecoDoApp() } });
  if (error) throw erro(error);
  lembrarEmail(e);
}

/** Esqueci a senha: manda o link para cadastrar outra. Não diz se o e-mail tem conta (para ninguém descobrir quem usa o app). */
export async function mandarLinkNovaSenha(email: string) {
  const e = emailLimpo(email);
  const { error } = await (await sb()).auth.resetPasswordForEmail(e, { redirectTo: enderecoDoApp() });
  if (error) throw erro(error);
  lembrarEmail(e);
}

/** Quando o e-mail traz um código de 6 números (aberto em outro aparelho, por exemplo). */
export async function confirmarCodigo(email: string, codigo: string, tipo: 'email' | 'recovery' = 'email') {
  const token = codigo.replace(/\D/g, '');
  if (token.length < 6) throw new Error('O código tem 6 números.');
  const { error } = await (await sb()).auth.verifyOtp({ email: emailLimpo(email), token, type: tipo });
  if (error) throw erro(error);
}

/** Cadastra (ou troca) a senha de quem entrou pelo link do e-mail. */
export async function definirSenha(senha: string) {
  const p = problemaNaSenha(senha);
  if (p) throw new Error(p);
  const { error } = await (await sb()).auth.updateUser({ password: senha });
  if (error && !/same_password|different from the old/i.test(`${(error as { code?: string }).code} ${error.message}`)) throw erro(error);
}

// ---------- entrada com Google e Apple ----------
// O Google/Apple confirmam o e-mail da pessoa e devolvem para o app já com a sessão (o servidor guarda a conta
// como e-mail confirmado). Assim ninguém precisa criar senha nem esperar e-mail chegar.
// O botão só aparece se o provedor estiver ligado no painel do Supabase (pergunta ao servidor, ver CONFIGURAR.md).

export type Provedor = 'google' | 'apple';
export const NOME_PROVEDOR: Record<Provedor, string> = { google: 'Google', apple: 'Apple' };
const CHAVE_PROVEDORES = 'boiforte-provedores';

/** Provedores que estavam ligados da última vez que o servidor respondeu (lido na hora, sem internet). */
export function provedoresGuardados(): Provedor[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_PROVEDORES) ?? '[]');
    return Array.isArray(v) ? v.filter((p): p is Provedor => p === 'google' || p === 'apple') : [];
  } catch { return []; }
}

/** Pergunta ao servidor quais entradas estão ligadas (Google, Apple). Sem internet, fica o que estava guardado. */
export async function provedoresLigados(): Promise<Provedor[]> {
  if (!nuvemConfigurada()) return [];
  const r = await fetch(`${URL_NUVEM!.replace(/\/+$/, '')}/auth/v1/settings`, { headers: { apikey: CHAVE_PUBLICA! } });
  if (!r.ok) throw new Error(`settings ${r.status}`);
  const ext = ((await r.json()) as { external?: Record<string, unknown> }).external ?? {};
  const lista = (['google', 'apple'] as const).filter((p) => ext[p] === true);
  try { localStorage.setItem(CHAVE_PROVEDORES, JSON.stringify(lista)); } catch { /* sem armazenamento */ }
  return lista;
}

/** Vai para a tela do Google/Apple; de lá a pessoa volta para o app já dentro. */
export async function entrarCom(provedor: Provedor) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Sem internet agora. Tente quando pegar sinal.');
  const { error } = await (await sb()).auth.signInWithOAuth({
    provider: provedor,
    options: {
      redirectTo: enderecoDoApp(),
      // Google: deixa escolher a conta (quem tem mais de uma no celular). Apple: pede só o e-mail e o nome.
      ...(provedor === 'google' ? { queryParams: { prompt: 'select_account' } } : { scopes: 'name email' }),
    },
  });
  if (error) throw erro(error);
}

/**
 * Entrou pelo Google ou pela Apple? Então não precisa cadastrar senha: o Google/Apple é que conferem quem é.
 * Lido da sessão guardada no aparelho. Só decide se a TELA pede senha; não libera nada no servidor.
 */
export function entrouPorGoogleOuApple(): boolean {
  try {
    const u = JSON.parse(localStorage.getItem(CHAVE_SESSAO) ?? 'null')?.user;
    const lista: unknown[] = [...(u?.app_metadata?.providers ?? []), u?.app_metadata?.provider, ...((u?.identities ?? []) as { provider?: string }[]).map((i) => i?.provider)];
    return lista.some((p) => p === 'google' || p === 'apple');
  } catch { return false; }
}

/** Erro que o Google/Apple mandaram de volta no endereço (pessoa cancelou, provedor desligado...), em português. */
export function erroDaVolta(endereco: string): string | null {
  const m = /(?:^|[#&?])error_description=([^&#]*)/.exec(endereco) ?? /(?:^|[#&?])error=([^&#]*)/.exec(endereco);
  if (!m) return null;
  let d: string;
  try { d = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch { d = m[1]; }
  if (/otp_expired|expired|invalid/i.test(d) || /error_code=otp_expired/.test(endereco)) return 'O link venceu ou já foi usado. Peça outro ou toque de novo no botão.';
  if (/not enabled|unsupported provider/i.test(d)) return 'Esta forma de entrar ainda não está ligada. Use o e-mail e a senha.';
  if (/access_denied|cancel|denied/i.test(d) || /(?:^|[#&?])error=access_denied/.test(endereco)) return 'A entrada foi cancelada. Toque de novo no botão para tentar.';
  return 'Não deu para entrar agora. Tente de novo ou use o e-mail e a senha.';
}

/** A conta já tem senha? (pergunta ao servidor; só sobre a própria conta) */
export const tenhoSenha = () => rpc<boolean>('tenho_senha', {});

export async function usuarioAtual(): Promise<{ id: string; email: string } | null> {
  if (!nuvemConfigurada()) return null;
  const { data } = await (await sb()).auth.getSession(); // lê do aparelho: funciona sem internet
  const u = data.session?.user;
  return u ? { id: u.id, email: u.email ?? '' } : null;
}

export interface Conta { id: string; email: string }

/**
 * Conta guardada neste aparelho, lida direto do armazenamento (sem internet e sem esperar a biblioteca).
 * A biblioteca só apaga a sessão guardada quando a pessoa sai ou quando o servidor diz que ela não vale mais;
 * sem sinal ela continua guardada, então o app segue aberto no pasto mesmo com a entrada vencida.
 * Isto só decide o que a TELA mostra: quem libera os dados da nuvem é o servidor, conferindo a sessão.
 */
export function contaGuardada(): Conta | null {
  if (!nuvemConfigurada()) return null;
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE_SESSAO) ?? 'null');
    const u = s?.user;
    return s?.refresh_token && typeof u?.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : '' } : null;
  } catch { return null; }
}

export async function sair() { await (await sb()).auth.signOut({ scope: 'local' }); }

// ---------- fazendas e equipe ----------

/** bloqueado: a pessoa está "pausada" porque a equipe passou do limite do plano (decidido no servidor). */
export interface MinhaFazenda { fazenda_id: string; nome: string; papel: Papel; bloqueado?: boolean }
export interface Membro { usuario_id: string; nome: string; papel: Papel; entrou_em: string; eu: boolean; bloqueado?: boolean }
export interface PlanoFazenda { plano: 'basico' | 'pro'; usuarios_extras: number; limite: number; pessoas: number; convites_abertos: number; eu_pausado: boolean; fotos_usadas?: number; fotos_limite?: number }
/** Preço de cada pessoa a mais na equipe, além das que o plano já inclui. */
export const PRECO_PESSOA_EXTRA = 'R$ 14,90';
export const NOME_PLANO: Record<string, string> = { basico: 'Básico', pro: 'Pro' };

export const minhasFazendas = () => rpc<MinhaFazenda[]>('minhas_fazendas', {});
export const criarFazenda = (nome: string, meuNome: string) => rpc<string>('criar_fazenda', { p_nome: nome, meu_nome: meuNome });
export const criarConvite = (f: string, papel: Papel) => rpc<string>('criar_convite', { f, p_papel: papel });
export async function aceitarConvite(codigo: string, meuNome: string): Promise<string> {
  const id = await rpc<string | null>('aceitar_convite', { p_codigo: codigo, meu_nome: meuNome });
  if (!id) throw new Error('Código inválido ou vencido. Peça um novo ao dono da fazenda.');
  return id;
}
export const equipe = (f: string) => rpc<Membro[]>('equipe', { f });
/** Plano e vagas da fazenda. Só para mostrar: quem limita é o servidor. */
export const planoDaFazenda = (f: string) => rpc<PlanoFazenda[]>('plano_da_fazenda', { f }).then((r) => r[0] ?? null);
export const mudarPapel = (f: string, usuario: string, papel: Papel) => rpc<void>('mudar_papel', { f, usuario, p_papel: papel });
export async function apagarMinhaConta() {
  // As fazendas em que a pessoa está sozinha somem junto com a conta: antes, apaga as fotos delas do Storage.
  try {
    for (const f of (await minhasFazendas()).filter((x) => x.papel === 'dono' && !x.bloqueado)) {
      if ((await equipe(f.fazenda_id)).length === 1) await apagarFotosDaFazenda(f.fazenda_id);
    }
  } catch { /* não impede de apagar a conta */ }
  // Cobrança automática na Asaas: cancela antes (se falhar, a tarefa diária do servidor cancela a da conta apagada).
  try { await funcaoPagamento({ acao: 'cancelar_tudo' }, ''); } catch { /* não impede de apagar a conta */ }
  await rpc<void>('apagar_minha_conta', { confirmar: 'APAGAR' });
  await sair();
}
export const removerMembro = (f: string, usuario: string) => rpc<void>('remover_membro', { f, usuario });

export interface ConvitePendente { codigo: string; papel: Papel; expira_em: string }
/** Convites ainda não usados (só o dono enxerga, pela regra do servidor). */
export async function convitesPendentes(f: string): Promise<ConvitePendente[]> {
  const { data, error } = await (await sb()).from('convites').select('codigo, papel, expira_em')
    .eq('fazenda_id', f).is('usado_por', null).gt('expira_em', new Date().toISOString()).order('criado_em');
  if (error) throw erro(error);
  return (data ?? []) as ConvitePendente[];
}
export const cancelarConvite = (f: string, codigo: string) => rpc<void>('cancelar_convite', { f, p_codigo: codigo });

// ---------- sincronização ----------

export const transporteNuvem: Transporte = {
  enviar: (f: string, ops: OpEnvio[]) => rpc<Resultado[]>('enviar_alteracoes', { f, ops }),
  baixar: (f: string, desde: number, limite: number) => rpc<LinhaRemota[]>('baixar_alteracoes', { f, desde, limite }),
};

// ---------- foto ----------

/** Manda a foto para o servidor ler (rótulo do núcleo ou visor da balança). */
export async function lerFoto<T>(fazenda: string, tipo: TipoFoto, imagemBase64: string, mime: string): Promise<T> {
  const { data, error } = await (await sb()).functions.invoke('ler-foto', { body: { fazenda, tipo, imagem: imagemBase64, mime } });
  if (error) throw await erroDaFuncao(error, 'A leitura da foto não funcionou agora. Tente de novo ou digite os valores.');
  return data as T;
}

// ---------- BoiForteApp Consultor ----------

/**
 * Manda a pergunta (já em texto) para o Consultor. O servidor confere o plano Pro e os limites.
 * `dados`: resumo da fazenda montado no celular (src/consultor.ts); `conversa`: últimas trocas, para entender "e o outro lote?".
 */
export async function perguntarConsultor(fazenda: string, pergunta: string, dados: string, conversa: { pergunta: string; resposta: string }[]): Promise<{ resposta: string; restam: number | null; video: string | null }> {
  const { data, error } = await (await sb()).functions.invoke('consultor', { body: { fazenda, pergunta, dados, conversa } });
  if (error) throw await erroDaFuncao(error, 'O Consultor não respondeu agora. Tente de novo.');
  const r = data as { resposta: string; restam: number | null; video?: unknown };
  // "VIDEO: pesar.umaum" no fim da resposta vira o botão do vídeo; o código só vale se existir neste app.
  const sep = separarVideoDaResposta(String(r.resposta ?? ''));
  const pedido = typeof r.video === 'string' ? separarVideoDaResposta(`VIDEO: ${r.video}`).video : null;
  return { resposta: sep.texto, restam: r.restam ?? null, video: pedido ?? sep.video };
}

// ---------- NDVI do satélite ----------

/** Pede para buscar agora o NDVI dos piquetes da fazenda (dono/gerente; o servidor limita a 2 por hora). */
/**
 * Erro de uma função do servidor em palavras, com um código curto no fim para achar a causa:
 * (sem conexão) = o pedido nem chegou (função não publicada, bloqueio de origem/CORS ou sem internet);
 * (erro N) = a função respondeu com o código N sem explicar.
 */
async function erroDaFuncao(error: unknown, padrao: string): Promise<Error> {
  const ctx = (error as { context?: Response }).context;
  const corpo = await ctx?.clone?.().json?.().catch(() => null);
  if (corpo?.erro) return new Error(String(corpo.erro));
  const status = ctx && typeof ctx.status === 'number' ? ctx.status : null;
  return new Error(`${padrao} (${status ? `erro ${status}` : 'sem conexão'})`);
}

export async function atualizarNdvi(fazenda: string): Promise<{ piquetes: number; leituras: number; falhas?: number; motivo?: string }> {
  const { data, error } = await (await sb()).functions.invoke('ndvi', { body: { fazenda } });
  if (error) {
    throw await erroDaFuncao(error, 'Não deu para falar com o satélite agora. Tente mais tarde.');
  }
  return data as { piquetes: number; leituras: number; falhas?: number; motivo?: string };
}

/**
 * Foto do satélite de um piquete ('cor' = como o olho vê; 'verde' = mapa do verde). Fica guardada no celular:
 * a mesma foto não é pedida de novo (cada pedido gasta a cota gratuita do Copernicus).
 */
export async function fotoSatelite(fazenda: string, piquete: string, data: string, tipo: 'cor' | 'verde'): Promise<Blob> {
  const chave = `https://boiforte.local/foto-satelite/${piquete}/${data}/${tipo}.png`;
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_SATELITE).catch(() => null) : null;
  const guardada = await cache?.match(chave).catch(() => undefined);
  if (guardada) return guardada.blob();
  const { data: img, error } = await (await sb()).functions.invoke('ndvi', { body: { fazenda, foto: tipo, piquete, data } });
  if (error) {
    throw await erroDaFuncao(error, 'Não deu para buscar a foto do satélite agora. Tente mais tarde.');
  }
  if (!(img instanceof Blob) || !img.size) throw new Error('O satélite não mandou a foto.');
  const png = img.type === 'image/png' ? img : new Blob([await img.arrayBuffer()], { type: 'image/png' });
  await cache?.put(chave, new Response(png, { headers: { 'Content-Type': 'image/png' } })).catch(() => {});
  return png;
}

// ---------- fotos das anotações (Storage) ----------
// Balde privado "anotacoes", uma pasta por fazenda: "<fazenda>/<foto>.jpg". Quem decide quem lê, envia e
// apaga são as regras do servidor (20261123170000_anotacoes.sql); o app só leva e traz.

export const BALDE_FOTOS = 'anotacoes';

function erroFoto(e: unknown): ErroFoto {
  const x = e as { status?: number; statusCode?: string; message?: string; name?: string };
  const m = x?.message ?? '';
  const cod = String(x?.statusCode ?? x?.status ?? '');
  let tipo: TipoErroFoto = 'outro';
  let msg = 'Não foi possível enviar a foto agora.';
  if (x?.status == null || /Failed to fetch|NetworkError|network|fetch failed/i.test(m)) { tipo = 'rede'; msg = 'Sem internet agora.'; }
  else if (/jwt|token/i.test(m)) { tipo = 'rede'; msg = 'Sua entrada venceu. Entre de novo.'; } // tenta de novo depois de entrar
  else if (cod === '409' || /already exists|duplicate/i.test(m)) { tipo = 'existe'; msg = 'Esta foto já está na nuvem.'; }
  else if (cod === '404' || /not.?found/i.test(m)) { tipo = 'nao_existe'; msg = 'Esta foto não está mais na nuvem.'; }
  else if (cod === '403' || cod === '401' || /row-level security|unauthorized|permission/i.test(m)) { tipo = 'proibido'; msg = 'Seu papel na fazenda não permite mexer nesta foto.'; }
  else if (cod === '413' || /too large|size/i.test(m)) msg = 'Foto grande demais.';
  return new ErroFoto(tipo, msg);
}

export const armazemNuvem: ArmazemFotos = {
  async enviar(caminho, dados) {
    const { error } = await (await sb()).storage.from(BALDE_FOTOS).upload(caminho, dados, { contentType: MIME_EXT[caminho.split('.').pop() ?? ''] ?? 'image/jpeg', upsert: false, cacheControl: '31536000' });
    if (error) throw erroFoto(error);
  },
  async baixar(caminho) {
    const { data, error } = await (await sb()).storage.from(BALDE_FOTOS).download(caminho);
    if (error || !data) throw erroFoto(error);
    return data.arrayBuffer();
  },
  async apagar(caminho) {
    const { data, error } = await (await sb()).storage.from(BALDE_FOTOS).remove([caminho]);
    if (error) throw erroFoto(error);
    if (!data?.length) throw new ErroFoto('nao_existe', 'A foto não estava lá (ou não é sua).');
  },
};

/** Antes de apagar a fazenda da nuvem: apaga as fotos dela (o banco não consegue apagar arquivos do Storage). */
export async function apagarFotosDaFazenda(f: string) {
  const c = await sb();
  for (let rodada = 0; rodada < 100; rodada++) {
    const { data, error } = await c.storage.from(BALDE_FOTOS).list(f, { limit: 1000 });
    if (error) throw erroFoto(error);
    if (!data?.length) return;
    const { data: foram, error: e2 } = await c.storage.from(BALDE_FOTOS).remove(data.map((o) => `${f}/${o.name}`));
    if (e2) throw erroFoto(e2);
    if (!foram?.length) return; // sem permissão para o resto
  }
}

// ---------- WhatsApp do Dono ----------
// Quem confere papel, número, código e limites é o servidor (20261201120000_whatsapp.sql e a função "whatsapp").

export interface MeuWhatsApp {
  telefone: string; diario: boolean; semanal: boolean; alertas: boolean; hora: number; dia_semana: number;
  confirmado: boolean; ultimo_diario: string | null; ultimo_semanal: string | null; ultimo_erro: string | null; codigo_pendente?: boolean;
}
export interface EscolhaWhatsApp { telefone: string; diario: boolean; semanal: boolean; alertas: boolean; hora: number; diaSemana: number }

export const meuWhatsApp = (f: string) => rpc<MeuWhatsApp | null>('meu_whatsapp', { f });
export const salvarWhatsApp = (f: string, e: EscolhaWhatsApp) => rpc<MeuWhatsApp>('salvar_whatsapp', {
  f, p_telefone: e.telefone, p_diario: e.diario, p_semanal: e.semanal, p_alertas: e.alertas, p_hora: e.hora, p_dia_semana: e.diaSemana,
});
export const pararWhatsApp = (f: string) => rpc<void>('parar_whatsapp', { f });
export async function confirmarWhatsApp(f: string, codigo: string): Promise<MeuWhatsApp> {
  const r = await rpc<{ ok: boolean; erro?: string } & MeuWhatsApp>('confirmar_whatsapp', { f, p_codigo: codigo });
  if (!r.ok) throw new Error(r.erro ?? 'Código errado.');
  return r;
}

/** Chama a função "whatsapp" do servidor: estado (está ligada?), codigo (manda o código) ou teste (manda o resumo agora). */
async function funcaoWhatsApp<T>(corpo: Record<string, unknown>, padrao: string): Promise<T> {
  const { data, error } = await (await sb()).functions.invoke('whatsapp', { body: corpo });
  if (error) throw await erroDaFuncao(error, padrao);
  return data as T;
}
/** O envio automático está ligado no servidor? false também quando a função ainda não foi publicada. */
export async function whatsAppLigado(): Promise<boolean> {
  try { return !!(await funcaoWhatsApp<{ ligado: boolean }>({ acao: 'estado' }, '')).ligado; } catch { return false; }
}
export const mandarCodigoWhatsApp = (fazenda: string) => funcaoWhatsApp<{ ok: boolean }>({ acao: 'codigo', fazenda }, 'Não deu para mandar o código agora.');
export const testarWhatsApp = (fazenda: string) => funcaoWhatsApp<{ ok: boolean }>({ acao: 'teste', fazenda }, 'Não deu para mandar o resumo agora.');

// ---------- termos, LGPD e assinatura ----------
// Quem registra o aceite (com IP e aparelho), conta o teste grátis, numera os pedidos e decide a assinatura é o
// servidor (20261214120000_lgpd_termos_assinatura.sql). O app só mostra e pede.

/** A função ainda não existe no servidor (migração não rodada): o app guarda e tenta depois. */
const FALTA_NO_SERVIDOR = /Could not find the function|schema cache|PGRST202|does not exist/i;
export const faltaNoServidor = (e: unknown) => FALTA_NO_SERVIDOR.test((e as ErroServidor)?.tecnico ?? (e as Error)?.message ?? '');

export interface MeuAceite { vigente: string | null; versao: string | null; aceito_em: string | null }
export const meuAceite = () => rpc<MeuAceite>('meu_aceite', {});
export const aceitarTermosNoServidor = (versao: string, noCelularEm: string) =>
  rpc<{ versao: string; aceito_em: string }>('aceitar_termos', { p_versao: versao, p_no_celular_em: noCelularEm });
/** Registro de acesso que o Marco Civil manda guardar (IP, data e hora; o servidor pega o IP). */
export const registrarAcesso = () => rpc<void>('registrar_acesso', {});

export interface AssinaturaServidor {
  situacao?: 'teste' | 'ativa' | 'cortesia' | 'encerrada';
  plano?: 'basico' | 'pro' | null;
  pessoas_extras?: number;
  valor_mensal?: number | null;
  teste_inicio?: string;
  teste_ate?: string;
  primeira_cobranca_em?: string | null;
  pago_ate?: string | null;
  renovacao_automatica?: boolean;
  vale?: boolean;
  coberta_por?: string | null;
  meses_contrato?: 0 | 12 | 24;
  contrato_inicio?: string | null;
  contrato_ate?: string | null;
  valor_sem_contrato?: number | null;
  /** Quanto custa sair do contrato agora (conta do servidor). */
  custo_saida?: number;
  /** Vai haver cobrança no fim do período pago (renovação ligada ou contrato que continua)? */
  vai_cobrar?: boolean;
  // ----- cobrança pela Asaas (20261220150000_cobranca_asaas.sql) -----
  /** Plano escolhido para depois do teste (já vem Básico de 24 meses). */
  plano_escolhido?: PlanoId;
  prazo_escolhido?: PrazoId;
  extras_escolhidas?: number;
  forma_pagamento?: FormaId | null;
  proxima_cobranca?: string | null;
  cartao_final?: string | null;
  cartao_bandeira?: string | null;
  /** Autorização do Pix Automático no banco da pessoa (ACTIVE = o Pix sai sozinho). */
  pix_automatico?: 'CREATED' | 'ACTIVE' | 'CANCELLED' | 'EXPIRED' | 'REFUSED' | null;
  em_atraso_desde?: string | null;
  erro_pagamento?: string | null;
  /** Quando a forma de pagamento foi cadastrada (no teste grátis: cartão, Pix ou boleto escolhido). */
  pagamento_configurado_em?: string | null;
  /** Plano que vale agora (o do teste é Básico; o Pro só depois de pago). */
  plano_agora?: PlanoId | null;
  /** A cobrança é pela Asaas (cancelar, trocar e desistir passam pela função "pagamento"). */
  pela_asaas?: boolean;
  /** Já tem cadastro de quem paga na Asaas (nome, CPF/CNPJ e celular não precisam ser digitados de novo). */
  tem_cadastro?: boolean;
  /** Fazendas da pessoa que estão só para ver e baixar (assinatura do dono parada). */
  fazendas_paradas?: string[];
  contratacao?: ContratacaoServidor | null;
  cobranca_aberta?: CobrancaAberta | null;
  agora: string;
}
export interface ContratacaoServidor {
  tipo: 'assinatura' | 'avista'; plano: PlanoId; prazo: PrazoId; extras: number; forma: FormaId; valor: number; valor_mes: number;
  valor_sem_contrato: number | null; primeiro_vencimento: string; contrato_inicio: string | null; contrato_ate: string | null;
}
export interface CobrancaAberta {
  id: string; valor: number; vencimento: string; situacao: string; forma: FormaId | null; link: string | null; link_boleto: string | null;
  tipo: 'assinatura' | 'avista' | 'diferenca' | 'saida' | null;
}
export const minhaAssinatura = () => rpc<AssinaturaServidor>('minha_assinatura', {});
export const mudarRenovacao = (ligar: boolean) => rpc<AssinaturaServidor>('mudar_renovacao', { p_ligar: ligar });
export const registrarAvisoAssinatura = (tipo: string, referencia: string) => rpc<void>('registrar_aviso_assinatura', { p_tipo: tipo, p_referencia: referencia });

export interface Solicitacao {
  protocolo: string; assunto: 'lgpd' | 'assinatura'; tipo: string; descricao: string; criado_em: string; prazo: string;
  situacao: 'aberta' | 'em_andamento' | 'respondida' | 'recusada'; resposta: string | null; respondido_em: string | null; dentro_do_prazo: boolean | null;
  valor?: number | null;
}
export const fazerSolicitacao = (tipo: string, descricao: string) =>
  rpc<{ protocolo: string; prazo: string; dentro_do_prazo: boolean | null; valor: number | null }>('fazer_solicitacao', { p_tipo: tipo, p_descricao: descricao });
export const minhasSolicitacoes = () => rpc<Solicitacao[]>('minhas_solicitacoes', {});
/** Tudo o que o servidor guarda sobre quem está logado (LGPD art. 19). */
export const meusDados = () => rpc<Record<string, unknown>>('meus_dados', {});

// ---------- pagamento da assinatura (Asaas) ----------
// O app manda a escolha e os dados do cartão direto para a função "pagamento" (pela internet com cadeado). Ela
// troca o cartão por um "token" da Asaas: o número do cartão não fica guardado em lugar nenhum nosso.
// Quem confere preço, prazo, desconto e o que pode mudar é a função (mesma regra de _shared/cobranca.ts).

export interface DadosPessoaPagamento { nome: string; documento: string; celular: string; cep?: string; numero?: string }
export interface DadosCartaoPagamento { numero: string; validade: string; cvv: string; nome: string }
/** O que a pessoa precisa para pagar agora: Pix copia e cola (e o QR Code), linha do boleto ou link da fatura. */
export interface DadosParaPagar {
  id: string; valor: number; vencimento: string; forma: FormaId | null; link: string | null; link_boleto: string | null;
  pix?: { copia_e_cola: string | null; imagem: string | null }; linha?: string | null;
}
export interface RespostaPagamento { ok: true; mensagem: string; protocolo?: string | null; pagar?: DadosParaPagar; links?: string[] }

async function funcaoPagamento(corpo: Record<string, unknown>, padrao: string): Promise<RespostaPagamento> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Sem internet agora. Tente quando pegar sinal.');
  const { data, error } = await (await sb()).functions.invoke('pagamento', { body: corpo });
  if (error) throw await erroDaFuncao(error, padrao);
  return data as RespostaPagamento;
}

export const assinarPlano = (escolha: Escolha, extra: { usarJa?: boolean; dados?: DadosPessoaPagamento; cartao?: DadosCartaoPagamento } = {}) =>
  funcaoPagamento({ acao: 'assinar', escolha, ...extra }, 'Não deu para salvar agora. Tente de novo.');
export const trocarCartao = (cartao: DadosCartaoPagamento, dados?: DadosPessoaPagamento) =>
  funcaoPagamento({ acao: 'trocar_cartao', cartao, ...(dados ? { dados } : {}) }, 'Não deu para trocar o cartão agora. Tente de novo.');
/** Pagar a cobrança em aberto: no cartão tenta de novo; no Pix e no boleto devolve o código para pagar. */
export const pagarCobranca = (id?: string) => funcaoPagamento({ acao: 'pagar', ...(id ? { id } : {}) }, 'Não deu para buscar a cobrança agora. Tente de novo.');
/** Cancela a cobrança automática (renovação). No meio do contrato, o custo de saída é cobrado na mesma forma de pagamento. */
export const cancelarCobranca = () => funcaoPagamento({ acao: 'cancelar' }, 'Não deu para cancelar agora. Tente de novo.');
/** Desistência em 7 dias (CDC art. 49): cancela e devolve o que foi pago. */
export const desistirDaAssinatura = () => funcaoPagamento({ acao: 'desistir' }, 'Não deu para registrar a desistência agora. Tente de novo.');

export interface CobrancaFeita {
  id: string; valor: number; vencimento: string; situacao: string; forma: FormaId | null; pago_em: string | null; estornado_em: string | null;
  link: string | null; link_boleto: string | null; tipo: 'assinatura' | 'avista' | 'diferenca' | 'saida' | null; plano: PlanoId | null; prazo: PrazoId | null;
}
/** As cobranças da conta (as mais recentes primeiro). */
export const minhasCobrancas = () => rpc<CobrancaFeita[]>('minhas_cobrancas', {});

// ---------- painel do administrador ----------
// Quem é administrador e o que ele vê ou muda decide o servidor (20261220120000_painel_administrador.sql);
// o app só pergunta para saber se mostra o painel no Menu.

export interface FazendaAdmin {
  id: string; nome: string; papel: Papel; pausado: boolean; plano: 'basico' | 'pro'; usuarios_extras: number; limite: number; pessoas: number;
  /** e-mail do dono da fazenda */
  dono: string | null;
  fotos_mes: number; cota_foto: number; registros: number;
}
export interface AssinaturaAdmin extends Omit<AssinaturaServidor, 'agora' | 'coberta_por' | 'custo_saida'> {
  atualizado_em?: string;
  /** cobrança automática ligada na Asaas (assinatura ou boleto do contrato): à mão, só cortesia ou encerrar */
  asaas_contratacao?: string | null;
}
export interface ContaAdmin {
  id: string; email: string; nome: string | null; criada_em: string; ultima_entrada: string | null; email_confirmado: boolean;
  /** como entra: email, google, apple */
  entrada_por: string[]; admin: boolean;
  /** última versão dos termos aceita (vazio = nunca aceitou) */
  termos: string | null; termos_em: string | null;
  assinatura: AssinaturaAdmin | null;
  /** fazenda em que a conta é da equipe e cujo dono tem assinatura valendo (usa o plano dela) */
  coberta_por: string | null;
  fazendas: FazendaAdmin[]; pedidos_abertos: number;
}
export interface MudancaAssinatura {
  usuario: string; situacao: 'teste' | 'ativa' | 'cortesia' | 'encerrada'; plano: 'basico' | 'pro' | null; extras: number;
  valor: number | null; pagoAte: string | null; renovacao: boolean; testeAte: string | null; meses: 0 | 12 | 24; valorSemContrato: number | null;
  aplicarFazendas: boolean;
}

/** Esta conta é administradora do app? (só para mostrar o painel no Menu; quem confere de verdade é o servidor) */
export const souAdministrador = () => rpc<boolean>('sou_administrador', {});
export const contasDoAdmin = () => rpc<{ agora: string; contas: ContaAdmin[] }>('admin_contas', {});
export const adminMudarAssinatura = (m: MudancaAssinatura) => rpc<{ assinatura: AssinaturaAdmin; fazendas_mudadas: number }>('admin_mudar_assinatura', {
  p_usuario: m.usuario, p_situacao: m.situacao, p_plano: m.plano, p_extras: m.extras, p_valor: m.valor, p_pago_ate: m.pagoAte,
  p_renovacao: m.renovacao, p_teste_ate: m.testeAte, p_meses_contrato: m.meses, p_valor_sem_contrato: m.valorSemContrato,
  p_aplicar_fazendas: m.aplicarFazendas,
});
