// Suporte e ajuda: vídeos passo a passo (com o segundo de cada passo), procurar a dúvida, ajuda de cada tela e contato.
// Os textos dos vídeos e das dúvidas ficam em supabase/functions/_shared/ajuda.ts (a IA do Consultor usa os mesmos).
// Os segundos vêm de src/suporteTempos.ts, gerado pelo gravador dos vídeos (scripts/videos-suporte).
import { DUVIDAS_AJUDA, separarCodigo, separarVideoDaResposta, VIDEOS_AJUDA, type DuvidaAjuda, type PassoVideo, type VideoAjuda } from '../supabase/functions/_shared/ajuda';
import { ITENS_MENU, procurarPorPalavras, type ItemMenu } from './menu';
import { TEMPOS_VIDEOS } from './suporteTempos';

export { DUVIDAS_AJUDA, separarVideoDaResposta, type DuvidaAjuda };

/**
 * Contato do suporte do BoiForteApp. WhatsApp e telefone: só números, com 55 e o DDD (ex.: '5562999990000').
 * Vazio = o botão não aparece.
 */
export const CONTATO_SUPORTE = {
  email: 'boiforteapp@gmail.com',
  whatsapp: '5563984484457',
  telefone: '5563984484457',
};

export interface PassoPronto extends PassoVideo { seg: number }
export interface VideoPronto extends Omit<VideoAjuda, 'passos'> {
  arquivo: string;
  capa: string;
  duracao: number;
  passos: PassoPronto[];
}

/** Vídeos já gravados, com o segundo de cada passo. Vídeo sem gravação (ou com passo sem tempo) não aparece. */
export function videosProntos(
  tempos: Record<string, { duracao: number; passos: Record<string, number> }> = TEMPOS_VIDEOS, videos = VIDEOS_AJUDA,
): VideoPronto[] {
  const prontos: VideoPronto[] = [];
  for (const v of videos) {
    const t = tempos[v.id];
    if (!t || v.passos.some((p) => t.passos[p.id] == null)) continue;
    prontos.push({
      ...v, arquivo: `./suporte/${v.id}.mp4`, capa: `./suporte/${v.id}.jpg`, duracao: t.duracao,
      passos: v.passos.map((p) => ({ ...p, seg: t.passos[p.id] })).sort((a, b) => a.seg - b.seg),
    });
  }
  return prontos;
}

/** "pesar.umaum" → o vídeo e o passo (null se não existe ou o vídeo ainda não foi gravado). */
export function acharPasso(codigo: string | null | undefined, prontos = videosProntos()): { video: VideoPronto; passo: PassoPronto } | null {
  const c = codigo ? separarCodigo(codigo) : null;
  if (!c) return null;
  const video = prontos.find((v) => v.id === c.video);
  const passo = video?.passos.find((p) => p.id === c.passo);
  return video && passo ? { video, passo } : null;
}

/** Em que passo o vídeo está no segundo `t` (-1 = ainda na abertura). */
export function passoNoTempo(video: VideoPronto, t: number): number {
  let i = -1;
  video.passos.forEach((p, n) => { if (t + 0.05 >= p.seg) i = n; });
  return i;
}

/** Fim do passo `i` (começo do próximo, ou o fim do vídeo). */
export function fimDoPasso(video: VideoPronto, i: number): number {
  return i + 1 < video.passos.length ? video.passos[i + 1].seg : video.duracao;
}

/** 65 → "1:05". */
export function tempoTexto(seg: number): string {
  const s = Math.max(0, Math.floor(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Procura a dúvida pelo que a pessoa escreveu ou falou. A pergunta vale mais; depois as palavras; depois a resposta. */
export function procurarDuvidas(texto: string, duvidas = DUVIDAS_AJUDA): DuvidaAjuda[] {
  return procurarPorPalavras(texto, duvidas, (d) => [d.pergunta, d.palavras, d.resposta]);
}

/** Dúvidas que aparecem primeiro, sem procurar. */
export const DUVIDAS_COMUNS = ['pesar', 'novoLote', 'quantoTrato', 'vacina', 'vender', 'apagouSemQuerer', 'microfone', 'semInternet'];

export function duvidaPorId(id: string): DuvidaAjuda | undefined {
  return DUVIDAS_AJUDA.find((d) => d.id === id);
}

export function itemDoMenu(id: string | undefined): ItemMenu | undefined {
  return id ? ITENS_MENU.find((i) => i.id === id) : undefined;
}

// ---------- Ajuda de cada tela (botão "?" do topo) ----------
const LOTE_ESCOLHER: Record<string, string> = { saude: 'vacina.lote', venda: 'venda.abrir', compra: 'lote.compra', relatorio: 'pesar.relatorio' };

/**
 * Qual ponto de vídeo explica a tela em que a pessoa está ("/pesar", "/lotes/3?aba=saude").
 * null = nenhum vídeo dessa tela (a tela Suporte abre na busca).
 */
export function ajudaDaTela(caminho: string): string | null {
  const [rota, busca = ''] = caminho.split('?');
  const q = new URLSearchParams(busca);
  const aba = q.get('aba');
  if (rota === '/' || rota === '') return 'comecar.inicio';
  if (rota.startsWith('/mais')) return 'comecar.menu';
  if (rota === '/lotes') return LOTE_ESCOLHER[q.get('escolher') ?? ''] ?? (q.get('escolher') ? null : 'lote.abrir');
  if (rota === '/lotes/novo' || /^\/lotes\/\d+\/editar$/.test(rota)) return 'lote.nome';
  if (/^\/lotes\/\d+\/relatorio$/.test(rota)) return 'pesar.relatorio';
  if (/^\/lotes\/\d+$/.test(rota)) return aba === 'dinheiro' ? 'venda.minimo' : aba === 'saude' ? 'vacina.nova' : aba === 'pesagens' ? 'pesar.salvar' : 'lote.salvar';
  if (rota.startsWith('/pesar')) return 'pesar.lote';
  if (rota.startsWith('/trato')) return q.get('ver') === 'abertos' ? 'trato.abertos' : 'trato.quanto';
  if (rota.startsWith('/estoque')) return 'trato.estoque';
  if (rota.startsWith('/nutricao/ingrediente')) return 'racao.rotulo';
  if (rota.startsWith('/nutricao')) return /^\/nutricao\/formula\//.test(rota) ? 'racao.ingredientes' : 'racao.nova';
  if (rota.startsWith('/sanidade')) return 'vacina.sanidade';
  if (rota.startsWith('/fazenda')) return 'pasto.fazenda';
  if (rota === '/pasto/mover') return 'pasto.escolher';
  if (rota.startsWith('/pasto')) return 'pasto.pasto';
  if (rota.startsWith('/financeiro')) return aba === 'fixos' ? 'dinheiro.fixos' : aba === 'lancamentos' ? 'dinheiro.lancar' : 'dinheiro.resultado';
  if (rota.startsWith('/relatorios')) return 'dinheiro.relatorios';
  if (rota.startsWith('/whatsapp')) return 'dinheiro.whatsapp';
  if (rota.startsWith('/cria/evento/parto')) return 'cria.parto';
  if (rota.startsWith('/cria/desmama')) return 'cria.desmama';
  if (rota.startsWith('/cria/animal')) return 'cria.animal';
  if (rota.startsWith('/cria/grupo')) return 'cria.grupo';
  if (rota.startsWith('/cria')) return 'cria.abrir';
  if (rota.startsWith('/lixeira')) return 'lixeira.lixeira';
  if (rota.startsWith('/nuvem')) return 'lixeira.nuvem';
  return null;
}

/** Dúvidas ligadas ao mesmo vídeo de um ponto (para "outras dúvidas desta tela"). */
export function duvidasDoVideo(codigo: string, quantas = 5): DuvidaAjuda[] {
  const v = separarCodigo(codigo)?.video;
  if (!v) return [];
  const exata = DUVIDAS_AJUDA.filter((d) => d.video === codigo);
  const outras = DUVIDAS_AJUDA.filter((d) => d.video !== codigo && d.video?.startsWith(v + '.'));
  return [...exata, ...outras].slice(0, quantas);
}

// ---------- Contato ----------
const VERSAO_APP = '0.4';

/** Mensagem pronta para o suporte. Só vai o que a pessoa escreveu, a versão e a tela (nada da fazenda). */
export function mensagemSuporte(duvida = '', tela = ''): string {
  const d = duvida.trim().slice(0, 500);
  return ['Olá! Preciso de ajuda no BoiForteApp.', d ? `Minha dúvida: ${d}` : 'Minha dúvida: ', '', `(versão ${VERSAO_APP}${tela ? `, tela ${tela}` : ''})`].join('\n');
}

const soDigitos = (n: string) => n.replace(/\D/g, '');

export function linkWhatsApp(numero: string, texto: string): string | null {
  const n = soDigitos(numero);
  return n.length >= 12 ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null;
}

export function linkTelefone(numero: string): string | null {
  const n = soDigitos(numero);
  return n.length >= 12 ? `tel:+${n}` : null;
}

export function linkEmail(email: string, assunto: string, corpo: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
}

/** "5562999990000" → "(62) 99999-0000". */
export function telefoneTexto(numero: string): string {
  const n = soDigitos(numero).replace(/^55/, '');
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}
