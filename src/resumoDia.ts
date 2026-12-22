// Resumo do dia e da semana para o WhatsApp do dono, e os avisos sérios que vão na hora.
//
// O MESMO código roda em dois lugares:
//   * no celular (tela "WhatsApp do Dono"), com os dados do Dexie, para mostrar e mandar pelo link do WhatsApp;
//   * no servidor (função "whatsapp" do Supabase), com os registros da nuvem, para mandar sozinho todo dia.
// Por isso aqui só entram funções puras: nada de Dexie, React ou navegador. O servidor recebe uma cópia
// empacotada deste arquivo (supabase/functions/_shared/resumo.ts, gerada por `npm run gerar-funcoes`).
// No servidor os ids são os gids (texto) da nuvem; as contas só comparam ids, então funciona igual.
import { fmtData, fmtGmd, fmtNum, projetar, resumo, somaDias, type PontoPeso } from './calc';
import { alertasDoLote, ordenarAlertas, type Alerta } from './alertas';
import { calcularFormula, custoKgDaFormula } from './nutricao';
import { pontosDoLote } from './pontos';
import { cabecasDoTrato, contaTrato, dietaNoDia } from './trato';
import { situacao } from './estoque';
import { eventosSanidadeAtivos, pendenciasSanidade } from './sanidade';
import { alertasCria, ativoCria, cabecas } from './cria';
import type {
  Anotacao, Animal, Desmama, Estacao, EventoReprodutivo, EventoSanitario, Formula, Fornecimento, Grupo, Ingrediente, Lembrete, Lote, Movimento,
  Pesagem, PesoCria, Venda,
} from './db';

/** Tudo o que o resumo usa. Tabelas que a pessoa não pode ver (ex.: vendas para o vaqueiro) podem vir vazias. */
export interface DadosResumo {
  fazenda: string;
  /** Dia do resumo (AAAA-MM-DD, horário de Brasília). */
  hoje: string;
  lotes: Lote[]; pesagens: Pesagem[]; formulas: Formula[]; ingredientes: Ingrediente[]; fornecimentos: Fornecimento[];
  movimentos: Movimento[]; sanidade: EventoSanitario[]; lembretes: Lembrete[]; anotacoes: Anotacao[];
  animais: Animal[]; grupos: Grupo[]; vendas: Venda[];
  reproducao: EventoReprodutivo[]; pesosCria: PesoCria[]; desmamas: Desmama[]; estacoes: Estacao[];
}

export type TipoResumo = 'diario' | 'semanal';

export interface ResumoWhats {
  tipo: TipoResumo;
  titulo: string;
  /** Uma frase: cabeças, lotes, peso médio e a Cria. */
  rebanho: string;
  /** Linhas do trato (diário) ou do que aconteceu na semana (semanal). */
  linhas: string[];
  /** Avisos a resolver (problema e atenção), do mais grave para o menos. */
  avisos: Alerta[];
}

export interface OpcoesResumo {
  /** Mostrar valores em R$ (o vaqueiro não vê dinheiro). */
  dinheiro?: boolean;
}

const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaSemana = (iso: string) => DIAS_SEMANA[new Date(iso + 'T12:00:00Z').getUTCDay()];
const ddmm = (iso: string) => fmtData(iso).slice(0, 5);
const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const kg = (v: number) => `${fmtNum(v, 0)} kg`;
const plural = (n: number, um: string, varios: string) => `${fmtNum(n, 0)} ${n === 1 ? um : varios}`;
const porNome = <T extends { nome: string }>(a: T, b: T) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true });

/** Curva do lote, a mesma das telas: o peso dos animais acrescentados não conta como ganho. */
const pontosDe = (pesagens: Pesagem[], lote: Lote): PontoPeso[] => pontosDoLote(pesagens.filter((p) => p.loteId === lote.id), lote);
/** Igual a pesoAlvoDoLote (src/fases.ts): a Cria não tem peso alvo. */
const pesoAlvo = (l: Lote) => (l.fase !== 'cria' && l.pesoAlvo ? l.pesoAlvo : null);

// ---------- trato do dia ----------

export interface LinhaTrato { lote: Lote; formula: Formula; kgCab: number; kgTotal: number; custo: number }

/**
 * Quanto cada lote recebe no dia. Mesma conta da escala do Trato (montarEscala, em src/hooks.ts):
 * peso estimado do dia × consumo × cabeças, com a matéria seca convertida no confinamento. O teste resumoDia.test.ts confere que as duas batem.
 */
export function tratoDoDia(d: Pick<DadosResumo, 'lotes' | 'pesagens' | 'formulas' | 'ingredientes' | 'vendas'>, data: string): LinhaTrato[] {
  const out: LinhaTrato[] = [];
  for (const lote of [...d.lotes].sort(porNome)) {
    if (lote.encerrado || lote.dataEntrada > data) continue;
    const { formula, consumoLote } = dietaNoDia(lote, data, d.formulas);
    if (!formula) continue;
    const resultado = calcularFormula(formula.itens, d.ingredientes);
    const { kgCab, kgTotal } = contaTrato({
      pontos: pontosDe(d.pesagens, lote), data, gmdMeta: lote.gmdMeta, cabecas: cabecasDoTrato(lote, data, d.vendas),
      consumoLote, consumoFormula: formula.consumoPctPV, tipo: formula.tipo, resultado,
    });
    out.push({ lote, formula, kgCab, kgTotal, custo: kgTotal * custoKgDaFormula(formula, resultado) });
  }
  return out;
}

// ---------- avisos ----------

/** Avisos do estoque (mesma conta da tela Estoque: consumo do histórico ou, sem histórico, o da escala de hoje). */
function avisosEstoque(d: DadosResumo, trato: LinhaTrato[]): Alerta[] {
  const planIng = new Map<unknown, number>();
  const planMist = new Map<unknown, number>();
  for (const l of trato) {
    if (l.formula.modo === 'batida') { planMist.set(l.formula.id, (planMist.get(l.formula.id) ?? 0) + l.kgTotal); continue; }
    for (const i of calcularFormula(l.formula.itens, d.ingredientes).inclusao) planIng.set(i.ingredienteId, (planIng.get(i.ingredienteId) ?? 0) + (l.kgTotal * i.pct) / 100);
  }
  const out: Alerta[] = [];
  const aviso = (nome: string, s: ReturnType<typeof situacao>, mistura: boolean) => {
    if (s.nivel !== 'ruim' && s.nivel !== 'atencao') return;
    out.push({ nivel: s.nivel, titulo: `Estoque: ${nome}`, texto: `${s.texto} Saldo de ${kg(Math.max(0, s.saldoKg))}.${mistura ? ' Hora de bater nova ração.' : ''}`, para: '/estoque' });
  };
  for (const f of d.formulas.filter((x) => x.modo === 'batida')) {
    aviso(f.nome, situacao(d.movimentos.filter((m) => m.formulaId === f.id), d.hoje, f.diasAlerta ?? 7, planMist.get(f.id) ?? 0), true);
  }
  for (const g of d.ingredientes) {
    const movs = d.movimentos.filter((m) => m.ingredienteId === g.id);
    const plan = planIng.get(g.id) ?? 0;
    if (!movs.length && !plan) continue;
    aviso(g.nome, situacao(movs, d.hoje, g.diasAlerta ?? 7, plan), false);
  }
  return out;
}

/** Todos os avisos de hoje que valem mandar para o dono (sem os "bom"). */
export function avisosDoDia(d: DadosResumo, trato = tratoDoDia(d, d.hoje)): Alerta[] {
  const out: Alerta[] = [];
  for (const l of d.lotes) {
    if (l.encerrado) continue;
    out.push(...alertasDoLote({ ...l, pesoAlvo: pesoAlvo(l) }, pontosDe(d.pesagens, l), d.hoje));
  }
  out.push(...avisosEstoque(d, trato));
  for (const p of pendenciasSanidade(eventosSanidadeAtivos(d.sanidade, d.lotes, d.grupos, d.animais), d.lembretes, d.hoje)) {
    out.push({ nivel: p.nivel, titulo: p.titulo, texto: p.texto, para: '/sanidade' });
  }
  if (d.animais.some(ativoCria)) {
    out.push(...alertasCria({ animais: d.animais, eventos: d.reproducao, pesos: d.pesosCria, desmamas: d.desmamas, estacoes: d.estacoes, hoje: d.hoje }));
  }
  for (const a of d.anotacoes) {
    if (a.feita || !a.urgente) continue;
    out.push({ nivel: 'ruim', titulo: `Tarefa urgente: ${curto(a.texto, 60)}`, texto: `Anotada em ${fmtData(a.data)}${a.autor ? ` por ${a.autor}` : ''}.`, para: '/anotacoes' });
  }
  // trato de ontem sem marcar no app (só para quem costuma marcar: algum trato marcado nos últimos 30 dias)
  const ontem = somaDias(d.hoje, -1);
  const marca = d.fornecimentos.some((f) => f.data >= somaDias(d.hoje, -30) && f.data <= d.hoje);
  const tratoOntem = marca ? tratoDoDia(d, ontem).filter((l) => l.kgTotal > 0) : [];
  const dadosOntem = new Set(d.fornecimentos.filter((f) => f.data === ontem).map((f) => f.loteId));
  const faltou = tratoOntem.filter((l) => !dadosOntem.has(l.lote.id!));
  if (faltou.length) {
    out.push({
      nivel: 'atencao', titulo: `Trato de ontem sem marcar: ${faltou.length} de ${plural(tratoOntem.length, 'lote', 'lotes')}`,
      texto: `${nomes(faltou.map((l) => l.lote.nome))}. Confira se o trato foi dado e marque no app.`, para: '/trato',
    });
  }
  return ordenarAlertas(out.filter((a) => a.nivel !== 'bom'));
}

/** Avisos graves, que vão na hora (sem esperar o resumo do dia seguinte). */
export function avisosSerios(d: DadosResumo): Alerta[] {
  return avisosDoDia(d).filter((a) => a.nivel === 'ruim');
}

/**
 * Chave do aviso para não mandar o mesmo duas vezes: o título sem números
 * ("Lote 3 está 12% abaixo…" e "… 14% abaixo…" são o mesmo aviso).
 */
export function chaveAviso(a: Pick<Alerta, 'titulo'>): string {
  return a.titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\d+([.,]\d+)?/g, '#').replace(/[^a-z#]+/g, ' ').trim().slice(0, 80);
}

// ---------- resumo ----------

function linhaRebanho(d: DadosResumo): string {
  const ativos = d.lotes.filter((l) => !l.encerrado);
  const cab = ativos.reduce((s, l) => s + (l.qtdCabecas || 0), 0);
  let somaPeso = 0, cabPeso = 0;
  for (const l of ativos) {
    const r = resumo(pontosDe(d.pesagens, l));
    if (r.pesoAtual != null) { somaPeso += r.pesoAtual * l.qtdCabecas; cabPeso += l.qtdCabecas; }
  }
  const partes: string[] = [];
  if (ativos.length) partes.push(`${plural(cab, 'cabeça', 'cabeças')} em ${plural(ativos.length, 'lote', 'lotes')}${cabPeso ? `, peso médio ${kg(somaPeso / cabPeso)}` : ''}`);
  const cria = d.animais.filter(ativoCria);
  if (cria.length) {
    const n = (c: string) => cria.filter((a) => a.categoria === c).reduce((s, a) => s + cabecas(a), 0);
    const total = cria.reduce((s, a) => s + cabecas(a), 0);
    partes.push(`Cria: ${plural(total, 'cabeça', 'cabeças')} (${plural(n('matriz'), 'matriz', 'matrizes')}, ${plural(n('bezerro'), 'bezerro', 'bezerros')})`);
  }
  return partes.length ? partes.join('. ') + '.' : 'Nenhum lote ativo.';
}

function linhasTrato(d: DadosResumo, o: OpcoesResumo): string[] {
  const t = tratoDoDia(d, d.hoje).filter((l) => l.kgTotal > 0);
  if (!t.length) return ['Nenhum lote com ração ou suplemento no cocho hoje.'];
  const total = t.reduce((s, l) => s + l.kgTotal, 0);
  const custo = t.reduce((s, l) => s + l.custo, 0);
  const out = [`Hoje: ${kg(total)} para ${plural(t.length, 'lote', 'lotes')}${o.dinheiro && custo > 0 ? ` (${moeda(custo)})` : ''}`];
  for (const l of t.slice(0, 8)) out.push(`${l.lote.nome}: ${kg(l.kgTotal)} de ${l.formula.nome}`);
  if (t.length > 8) out.push(`e mais ${t.length - 8} lotes`);
  return out;
}

function linhasSemana(d: DadosResumo, o: OpcoesResumo): string[] {
  const de = somaDias(d.hoje, -7), ate = somaDias(d.hoje, -1);
  const na = (data: string | null | undefined) => !!data && data >= de && data <= ate;
  const out: string[] = [];
  const lotes = new Map(d.lotes.map((l) => [l.id, l]));
  // pesagens da semana: peso e ganho de cada lote pesado
  const pesados = [...new Set(d.pesagens.filter((p) => na(p.data)).map((p) => p.loteId))].map((id) => lotes.get(id)).filter((l): l is Lote => !!l).sort(porNome);
  for (const l of pesados.slice(0, 6)) {
    const pts = pontosDe(d.pesagens.filter((p) => p.data <= ate), l);
    const r = resumo(pts);
    const alvo = pesoAlvo(l);
    const p = alvo ? projetar(pts, alvo, l.gmdMeta) : null;
    out.push(`Pesagem ${l.nome}: ${kg(r.pesoAtual ?? 0)}, ganho de ${fmtGmd(r.gmdUltimo ?? r.gmdTotal)}${p && !p.jaAtingiu ? `, chega a ${alvo} kg em ${fmtData(p.dataPrevista)}` : p?.jaAtingiu ? ', já no peso alvo' : ''}`);
  }
  if (!pesados.length) out.push('Nenhuma pesagem na semana.');
  const forn = d.fornecimentos.filter((f) => na(f.data));
  if (forn.length) {
    const kgSemana = forn.reduce((s, f) => s + f.kgFornecido, 0);
    const custo = forn.reduce((s, f) => s + f.custo, 0);
    out.push(`Ração dada na semana: ${kg(kgSemana)}${o.dinheiro && custo > 0 ? ` (${moeda(custo)})` : ''}`);
  }
  const vendas = d.vendas.filter((v) => na(v.data));
  const vendidos = vendas.filter((v) => v.tipo === 'venda');
  const mortes = vendas.filter((v) => v.tipo === 'morte').reduce((s, v) => s + v.cabecas, 0);
  if (vendidos.length) {
    const cab = vendidos.reduce((s, v) => s + v.cabecas, 0);
    const valor = vendidos.reduce((s, v) => s + v.valorLiquido, 0);
    out.push(`Vendidos: ${plural(cab, 'cabeça', 'cabeças')}${o.dinheiro && valor > 0 ? ` (${moeda(valor)} líquido)` : ''}`);
  }
  if (mortes) out.push(`Mortes: ${plural(mortes, 'cabeça', 'cabeças')}`);
  const partos = d.reproducao.filter((e) => e.tipo === 'parto' && na(e.data) && e.partoTipo !== 'natimorto').length;
  if (partos) out.push(`Nasceram ${plural(partos, 'bezerro', 'bezerros')}`);
  const vacinas = d.sanidade.filter((e) => e.feito && na(e.data)).length;
  if (vacinas) out.push(`Vacinas e remédios aplicados: ${vacinas}`);
  const abertas = d.anotacoes.filter((a) => !a.feita);
  const feitas = d.anotacoes.filter((a) => a.feita && na(a.feitaEm)).length;
  if (abertas.length || feitas) out.push(`Tarefas: ${feitas} resolvida${feitas === 1 ? '' : 's'}, ${abertas.length} a fazer${abertas.some((a) => a.urgente) ? ` (${abertas.filter((a) => a.urgente).length} urgente)` : ''}`);
  return out;
}

export function montarResumo(d: DadosResumo, tipo: TipoResumo = 'diario', o: OpcoesResumo = {}): ResumoWhats {
  const opc = { dinheiro: o.dinheiro ?? true };
  const titulo = tipo === 'diario'
    ? `Resumo do dia - ${d.fazenda} - ${diaSemana(d.hoje)}, ${ddmm(d.hoje)}`
    : `Resumo da semana - ${d.fazenda} - ${ddmm(somaDias(d.hoje, -7))} a ${ddmm(somaDias(d.hoje, -1))}`;
  return {
    tipo, titulo, rebanho: linhaRebanho(d),
    linhas: tipo === 'diario' ? linhasTrato(d, opc) : linhasSemana(d, opc),
    avisos: avisosDoDia(d),
  };
}

// ---------- textos ----------

function curto(t: string, max: number): string {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}
function nomes(l: string[], max = 4): string {
  return l.length <= max ? l.join(', ') : `${l.slice(0, max).join(', ')} e mais ${l.length - max}`;
}
const icone = (a: Alerta) => (a.nivel === 'ruim' ? '🔴' : '🟡');

/** Texto completo para o link do WhatsApp (com quebras de linha e negrito do WhatsApp). */
export function textoWhatsApp(r: ResumoWhats, maxAvisos = 8): string {
  const l: string[] = [`🐂 *${r.titulo}*`, '', `*Rebanho:* ${r.rebanho}`, ''];
  l.push(r.tipo === 'diario' ? '*Trato:*' : '*Na semana:*');
  for (const x of r.linhas) l.push(`• ${x}`);
  l.push('');
  if (!r.avisos.length) l.push('✅ *Nenhum aviso.* Tudo em dia.');
  else {
    l.push(`*Avisos (${r.avisos.length}):*`);
    for (const a of r.avisos.slice(0, maxAvisos)) l.push(`${icone(a)} ${a.titulo}. ${a.texto}`);
    if (r.avisos.length > maxAvisos) l.push(`… e mais ${r.avisos.length - maxAvisos} no app.`);
  }
  l.push('', '_Mandado pelo app BoiForteApp_');
  return l.join('\n');
}

/**
 * Texto de cada variável do modelo de mensagem da Meta. Lá a variável não aceita quebra de linha,
 * tabulação nem mais de 4 espaços seguidos, e o corpo inteiro tem limite: tudo vira uma linha só, cortada.
 */
export function limparVariavel(t: string, max: number): string {
  return curto(t.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' '), max) || '-';
}

/** As 4 variáveis do modelo "boiforte_resumo": título, rebanho, trato/semana, avisos. */
export function variaveisResumo(r: ResumoWhats, maxAvisos = 5): [string, string, string, string] {
  const avisos = r.avisos.length
    ? r.avisos.slice(0, maxAvisos).map((a, i) => `${i + 1}) ${icone(a)} ${a.titulo}`).join('  ') + (r.avisos.length > maxAvisos ? `  … e mais ${r.avisos.length - maxAvisos} no app` : '')
    : '✅ Nenhum aviso. Tudo em dia.';
  return [limparVariavel(r.titulo, 120), limparVariavel(r.rebanho, 200), limparVariavel(r.linhas.join('; '), 300), limparVariavel(avisos, 380)];
}

/** As 2 variáveis do modelo "boiforte_alerta": fazenda e os avisos. */
export function variaveisAlerta(fazenda: string, avisos: Alerta[], max = 3): [string, string] {
  const t = avisos.slice(0, max).map((a, i) => `${avisos.length > 1 ? `${i + 1}) ` : ''}${a.titulo}. ${a.texto}`).join('  ')
    + (avisos.length > max ? `  … e mais ${avisos.length - max} no app` : '');
  return [limparVariavel(fazenda, 80), limparVariavel(t, 600)];
}

/** Dia de hoje em Brasília (sem horário de verão desde 2019: UTC-3). */
export function hojeBrasilia(agora: Date = new Date()): string {
  return new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}

/** Número de WhatsApp do Brasil só com dígitos e o 55 na frente, ou null se não parece um celular/fixo válido. */
export function telefoneWhatsApp(t: string): string | null {
  let n = (t ?? '').replace(/\D/g, '');
  if (n.startsWith('0')) n = n.replace(/^0+/, '');
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return /^55[1-9][0-9]\d{8,9}$/.test(n) ? n : null;
}

/** "5562999998888" → "(62) 99999-8888". */
export function mostrarTelefone(n: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
}

