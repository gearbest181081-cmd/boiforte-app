// BoiForteApp Consultor: monta, no celular, o resumo da fazenda que vai junto com a pergunta e lê a resposta em voz alta.
// Quem responde é a função "consultor" no servidor (supabase/functions/consultor). Reconhecer a fala e ler a resposta
// é feito pelo próprio celular (de graça); só o texto da pergunta e o resumo vão para a internet.
import { hojeISO, pesoEstimado, diasEntre } from './calc';
import { FASES, pontosDoLote, SEXOS, type Movimento } from './db';
import { analisarLotes, montarEscala, type Tudo } from './hooks';
import { montarInfo } from './hooks';
import { custoKgDaFormula, TIPOS } from './nutricao';
import { ativoCria, cabecas, CATEGORIAS_CRIA } from './cria';
import { situacao } from './estoque';
import { MAX_DADOS, MAX_PERGUNTA, type TrocaConsultor } from '../supabase/functions/_shared/consultor';

export { MAX_PERGUNTA };

/** Perguntas de exemplo (botões para quem não sabe por onde começar). */
export const PERGUNTAS_EXEMPLO = [
  'Quanto de ração devo dar por dia para cada lote?',
  'Qual lote está ganhando menos peso e o que eu faço?',
  'Quando vale a pena vender o lote mais pesado?',
  'Como segurar o ganho de peso do gado na seca?',
  'Como eu lanço uma vacina aqui no app?',
];

const n1 = (v: number, casas = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const data = (iso: string) => iso.split('-').reverse().join('/');

/**
 * Resumo da fazenda em texto curto para o Consultor fazer as contas com os números reais.
 * Quem não vê dinheiro (vaqueiro) não manda preço nem custo. Fica sempre abaixo do limite do servidor.
 */
export function montarDadosFazenda(t: Tudo, veDinheiro: boolean, hoje = hojeISO()): string {
  const linhas: string[] = [];
  if (veDinheiro && t.precoArroba > 0) linhas.push(`Preço da arroba usado nas contas: ${reais(t.precoArroba)}; rendimento de carcaça ${n1(t.rendimento * 100, 0)}%.`);

  const ativos = t.lotes.filter((l) => !l.encerrado).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  const escala = montarEscala(ativos, t.pesagens, t.formulas, t.ingredientes, [], hoje, t.vendas);
  const dre = veDinheiro ? new Map(analisarLotes(t, hoje).map((a) => [a.info.lote.id, a.dre])) : new Map();
  if (ativos.length) linhas.push(`Lotes ativos (${ativos.length}):`);
  else linhas.push('Nenhum lote ativo cadastrado.');
  for (const l of ativos) {
    const pes = t.pesagens.filter((p) => p.loteId === l.id);
    const info = montarInfo(l, pes, hoje);
    const r = info.resumo;
    const est = pesoEstimado(pontosDoLote(pes, l), hoje, l.gmdMeta);
    const partes = [`- ${l.nome}: ${FASES[l.fase]}, ${SEXOS[l.sexo].toLowerCase()}, ${l.qtdCabecas} cabeças, ${Math.max(0, diasEntre(l.dataEntrada, hoje))} dias no lote`];
    if (r.pesoAtual != null && r.dataUltima) partes.push(`última pesagem ${n1(r.pesoAtual)} kg em ${data(r.dataUltima)}`);
    else partes.push('sem pesagem');
    if (est != null && r.dataUltima !== hoje) partes.push(`peso estimado hoje ${n1(est, 0)} kg`);
    if (r.pesoInicial != null && r.pesoAtual != null && r.pesoInicial !== r.pesoAtual) partes.push(`entrou com ${n1(r.pesoInicial)} kg`);
    if (r.gmdUltimo != null) partes.push(`GMD do último período ${n1(r.gmdUltimo, 3)} kg/dia`);
    if (r.gmdTotal != null) partes.push(`GMD desde a entrada ${n1(r.gmdTotal, 3)} kg/dia`);
    if (l.gmdMeta) partes.push(`meta de GMD ${n1(l.gmdMeta, 3)} kg/dia`);
    if (info.projecao) partes.push(info.projecao.jaAtingiu ? 'já atingiu o peso alvo' : `peso alvo ${n1(l.pesoAlvo ?? 0, 0)} kg previsto para ${data(info.projecao.dataPrevista)}`);
    const e = escala.find((x) => x.lote.id === l.id);
    if (e?.formula) {
      const nut = e.resultado ? `, ${n1(e.resultado.mn.pb)}% de PB e ${n1(e.resultado.mn.ndt)}% de NDT` : '';
      partes.push(`come "${e.formula.nome}" (${TIPOS[e.formula.tipo]?.nome ?? e.formula.tipo}${nut}) a ${n1(e.consumoPctPV * 100, 2)}% do peso vivo`);
      if (e.kgCab > 0) partes.push(`trato de hoje ${n1(e.kgCab, 2)} kg por cabeça, ${n1(e.kgTotal, 0)} kg no lote`);
      if (veDinheiro && e.resultado && e.resultado.custoKg > 0) partes.push(`ração a ${reais(custoKgDaFormula(e.formula, e.resultado))}/kg`);
    } else partes.push('sem ração ou suplemento cadastrado');
    const d = dre.get(l.id);
    if (d) {
      if (d.custoArrobaProduzida != null) partes.push(`custo da arroba produzida ${reais(d.custoArrobaProduzida)}`);
      if (d.custoCabeca != null) partes.push(`gasto até hoje ${reais(d.custoCabeca)} por cabeça`);
    }
    for (const a of info.alertas.filter((x) => x.nivel !== 'bom').slice(0, 2)) partes.push(`aviso: ${a.titulo}`);
    linhas.push(partes.join('; ') + '.');
  }

  // Cria: só as contas por categoria.
  const cria = new Map<string, number>();
  for (const a of t.animais) if (ativoCria(a) && a.categoria) cria.set(a.categoria, (cria.get(a.categoria) ?? 0) + cabecas(a));
  if (cria.size) linhas.push(`Rebanho de cria: ${[...cria].map(([c, q]) => `${q} ${CATEGORIAS_CRIA[c as keyof typeof CATEGORIAS_CRIA].toLowerCase()}`).join(', ')}.`);

  // Estoque que está acabando.
  const acabando: string[] = [];
  for (const g of t.ingredientes) {
    const m = (t.movimentos as unknown as Movimento[]).filter((x) => x.ingredienteId === g.id);
    if (!m.length) continue;
    const s = situacao(m, hoje, g.diasAlerta ?? 7, 0);
    if (s.nivel === 'ruim' || s.nivel === 'atencao') acabando.push(`${g.nome} (${n1(s.saldoKg, 0)} kg${s.diasRestantes != null ? `, dá para ${n1(s.diasRestantes, 0)} dias` : ''})`);
  }
  if (acabando.length) linhas.push(`Estoque acabando: ${acabando.slice(0, 8).join('; ')}.`);

  // Corta no limite do servidor sem quebrar uma linha no meio.
  let texto = '';
  for (const ln of linhas) {
    if ((texto + ln).length + 1 > MAX_DADOS - 40) { texto += '(mais lotes não couberam)'; break; }
    texto += ln + '\n';
  }
  return texto.trim();
}

/** Últimas trocas da conversa que vão junto (para entender "e o outro lote?"). Respostas longas são cortadas. */
export function conversaParaEnviar(conversa: TrocaConsultor[], quantas = 3): TrocaConsultor[] {
  return conversa.slice(-quantas).map((t) => ({ pergunta: t.pergunta.slice(0, MAX_PERGUNTA), resposta: t.resposta.slice(0, 1400) }));
}

/** Das alternativas do reconhecimento de voz ("a|b|c"), a primeira, com a primeira letra maiúscula. */
export function perguntaFalada(alternativas: string): string {
  const t = (alternativas.split('|')[0] ?? '').trim().slice(0, MAX_PERGUNTA);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Texto pronto para a voz do celular ler: sem símbolos que ela lê mal. */
export function textoParaFalar(t: string): string {
  return t
    .replace(/@/g, ' arroba ')
    .replace(/R\$\s?/g, '')
    .replace(/(\d)\s?kg\/dia/gi, '$1 quilos por dia')
    .replace(/(\d)\s?kg\b/gi, '$1 quilos')
    .replace(/(\d)\s?%/g, '$1 por cento')
    .replace(/\bGMD\b/g, 'G M D')
    .replace(/\bPB\b/g, 'proteína')
    .replace(/\bNDT\b/g, 'N D T')
    .replace(/^\s*-\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- Voz do celular lendo a resposta (de graça, sem internet) ----------

export function leituraDisponivel(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** Lê o texto em voz alta em português. `aoAcabar` roda quando termina ou é interrompido. */
export function lerEmVozAlta(texto: string, aoAcabar?: () => void): boolean {
  if (!leituraDisponivel()) return false;
  const s = window.speechSynthesis;
  s.cancel();
  const u = new SpeechSynthesisUtterance(textoParaFalar(texto));
  u.lang = 'pt-BR';
  u.rate = 0.95;
  const voz = s.getVoices().find((v) => v.lang === 'pt-BR') ?? s.getVoices().find((v) => v.lang?.startsWith('pt'));
  if (voz) u.voice = voz;
  u.onend = () => aoAcabar?.();
  u.onerror = () => aoAcabar?.();
  s.speak(u);
  return true;
}

export function pararLeitura() {
  if (leituraDisponivel()) window.speechSynthesis.cancel();
}
