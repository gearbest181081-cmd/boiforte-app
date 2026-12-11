// Relatório em PDF de cada simulação (para imprimir ou mandar pelo WhatsApp).
// Também guarda as frases de conclusão de cada simulação: a tela e o PDF usam as mesmas palavras.
// Tudo aqui é conta pura, sem tela: funciona sem internet e é testado em simulacaoPdf.test.ts.
import { fmtData, fmtNum, somaDias } from './calc';
import type { Bloco, Tabela } from './exportar';
import type { ResultadoSimulador } from './simulacao';
import type { AnoProjecao } from './cria';
import { NOME_CHAVE_COMPRA, NUTRIENTE_CHAVE, precoQueEmpata, type ChaveCompra, type ResultadoComp, type ResultadoIng } from './comparar';
import { fmtValor, nivelStatus, ROTULO_STATUS, textoFaixa, type AvaliacaoNut } from './faixas';
import { TIPOS, type TipoFormula } from './nutricao';
import { nomeArquivo } from './relatorioPesagem';

export type Nivel = 'bom' | 'atencao' | 'ruim';
/** Conclusão da simulação: o quadro colorido da tela e do PDF. */
export interface Conclusao { nivel: Nivel; titulo: string; texto: string; id?: string }
/** O que o botão "Gerar PDF" precisa: o título, o nome do arquivo e o conteúdo. */
export interface RelatorioSimulacao { titulo: string; nomeArquivo: string; blocos: Bloco[]; /** Como a data aparece no alto (padrão: "simulação de"). */ rotuloData?: string }

export const rs = (v: number | null | undefined, casas = 2) =>
  v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
const kgDia = (v: number | null | undefined) => (v == null ? '—' : `${fmtNum(v, 3)} kg/dia`);
const kg = (v: number | null | undefined, c = 0) => (v == null ? '—' : `${fmtNum(v, c)} kg`);
const pct = (fracao: number | null | undefined, c = 1) => (fracao == null || !Number.isFinite(fracao) ? '—' : `${fmtNum(fracao * 100, c)}%`);
const nomeTipo = (t: TipoFormula) => TIPOS[t].nome.split(' (')[0];

/** Subtítulo de todo PDF de simulação: a fazenda e o dia. */
export const subtituloSimulacao = (fazenda: string | null | undefined, hoje: string, rotuloData = 'simulação de') => `${fazenda ? `${fazenda} · ` : ''}${rotuloData} ${fmtData(hoje)}`;

/** Tabela de duas colunas (o que é e quanto). */
function lista(titulo: string, itens: ([string, string] | null | false | undefined)[], nota?: string): Tabela {
  return { titulo, cabecalho: ['', ''], linhas: itens.filter((x): x is [string, string] => !!x), larguras: [3, 2], nota };
}
const quadro = (c: Conclusao): Bloco => ({ tipo: 'texto', titulo: c.titulo, texto: c.texto, nivel: c.nivel });
/** Lembrete no fim de todo PDF (vai em letra pequena embaixo dos números usados). */
const fecho = (hoje: string) =>
  `Simulação feita no app BoiForteApp em ${fmtData(hoje)}. Nada foi salvo nem mudou os lotes: são contas para ajudar a decidir. Confira com o seu técnico antes de fechar negócio.`;
const arquivo = (nome: string, hoje: string, ...extra: (string | null | undefined)[]) => nomeArquivo('simulacao', nome, ...extra.filter((x): x is string => !!x), hoje);

// ---------- Mudar o GMD ----------

export interface EntradaGmd { peso: number; alvo: number; gmdAgora: number; gmdNovo: number; custoDia: number; lote?: string | null; cabecas?: number | null }
export interface ResultadoGmd { diasAtual: number; diasNovo: number; antecipa: number; economiaCab: number }

export function conclusaoGmd(e: EntradaGmd, r: ResultadoGmd, hoje: string): Conclusao {
  const economia = e.custoDia
    ? ` ${r.economiaCab >= 0 ? 'Economia' : 'Gasto a mais'} de ${rs(Math.abs(r.economiaCab))} por cabeça${e.cabecas ? `, ${rs(Math.abs(r.economiaCab) * e.cabecas)} no lote` : ''}.`
    : '';
  return {
    nivel: r.antecipa >= 0 ? 'bom' : 'ruim',
    titulo: r.antecipa >= 0 ? `Antecipa a saída em ${r.antecipa} dias` : `Atrasa a saída em ${-r.antecipa} dias`,
    texto: `Hoje: ${r.diasAtual} dias (saída em ${fmtData(somaDias(hoje, r.diasAtual))}). Com o GMD novo: ${r.diasNovo} dias (saída em ${fmtData(somaDias(hoje, r.diasNovo))}).${economia}`,
  };
}

export function pdfGmd(e: EntradaGmd, r: ResultadoGmd, hoje: string): RelatorioSimulacao {
  return {
    titulo: 'Simulação: se eu mudar o GMD',
    nomeArquivo: arquivo('mudar-gmd', hoje, e.lote),
    blocos: [
      quadro(conclusaoGmd(e, r, hoje)),
      { tipo: 'indicadores', itens: [
        { rotulo: 'Dias até a saída hoje', valor: `${r.diasAtual} dias`, sub: `saída em ${fmtData(somaDias(hoje, r.diasAtual))}` },
        { rotulo: 'Dias com o GMD novo', valor: `${r.diasNovo} dias`, sub: `saída em ${fmtData(somaDias(hoje, r.diasNovo))}` },
        { rotulo: e.custoDia ? (r.economiaCab >= 0 ? 'Economia por cabeça' : 'Gasto a mais por cabeça') : 'Diferença', valor: e.custoDia ? rs(Math.abs(r.economiaCab)) : `${Math.abs(r.antecipa)} dias`, ruim: r.antecipa < 0 },
      ] },
      lista('Números usados', [
        e.lote ? ['Lote', e.lote] : null,
        e.cabecas ? ['Cabeças no lote', String(e.cabecas)] : null,
        ['Peso de hoje', kg(e.peso)],
        ['Peso de saída', kg(e.alvo)],
        ['GMD de agora', kgDia(e.gmdAgora)],
        ['GMD novo', kgDia(e.gmdNovo)],
        ['Custo por cabeça por dia', e.custoDia ? rs(e.custoDia) : 'não informado'],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Segurar o lote ----------

export interface EntradaSegurar { pesoHoje: number; gmd: number; dias: number; rendimento: number; arrobaHoje: number; arrobaTravada: number; custoDiaCab: number; lote?: string | null; cabecas?: number | null }
export interface ResultadoSegurar { pesoFuturo: number; arrobasGanhas: number; receitaHoje: number; receitaFutura: number; custo: number; retornoCab: number }

export function conclusaoSegurar(e: EntradaSegurar, r: ResultadoSegurar): Conclusao {
  return {
    nivel: r.retornoCab >= 0 ? 'bom' : 'ruim',
    titulo: r.retornoCab >= 0 ? `Ganha ${rs(r.retornoCab)} a mais por cabeça` : `Perde ${rs(-r.retornoCab)} por cabeça`,
    texto: `Vendendo hoje: ${rs(r.receitaHoje)}/cab. Daqui a ${e.dias} dias, com ${fmtNum(r.pesoFuturo, 0)} kg: ${rs(r.receitaFutura)}/cab, menos ${rs(r.custo)} de custo.`
      + (e.cabecas ? ` No lote todo (${e.cabecas} cab): ${rs(r.retornoCab * e.cabecas)}.` : ''),
  };
}

export function pdfSegurar(e: EntradaSegurar, r: ResultadoSegurar, hoje: string): RelatorioSimulacao {
  return {
    titulo: 'Simulação: segurar o lote com a @ travada',
    nomeArquivo: arquivo('segurar-lote', hoje, e.lote),
    blocos: [
      quadro(conclusaoSegurar(e, r)),
      { tipo: 'indicadores', itens: [
        { rotulo: 'Vendendo hoje', valor: rs(r.receitaHoje), sub: 'por cabeça' },
        { rotulo: `Vendendo daqui a ${e.dias} dias`, valor: rs(r.receitaFutura), sub: `${fmtNum(r.pesoFuturo, 0)} kg por cabeça` },
        { rotulo: 'Resultado por cabeça', valor: rs(r.retornoCab), ruim: r.retornoCab < 0, sub: e.cabecas ? `${rs(r.retornoCab * e.cabecas)} no lote` : undefined },
      ] },
      lista('A conta', [
        ['Peso daqui a ' + e.dias + ' dias', kg(r.pesoFuturo)],
        ['@ ganhas por cabeça', `${fmtNum(r.arrobasGanhas, 2)} @`],
        ['Custo de segurar por cabeça', rs(r.custo)],
      ]),
      lista('Números usados', [
        e.lote ? ['Lote', e.lote] : null,
        e.cabecas ? ['Cabeças no lote', String(e.cabecas)] : null,
        ['Peso de hoje', kg(e.pesoHoje)],
        ['GMD esperado', kgDia(e.gmd)],
        ['Segurar por', `${e.dias} dias`],
        ['Custo por cabeça por dia', rs(e.custoDiaCab)],
        ['@ se vender hoje', rs(e.arrobaHoje)],
        ['@ travada', rs(e.arrobaTravada)],
        ['Rendimento de carcaça', pct(e.rendimento)],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Comprar gado ----------

export interface EntradaCompraPdf {
  pesoEntrada: number; precoCompra: number; dias: number; precoArroba: number; custoKgSuplemento: number; consumoPctPV: number; gmd: number;
  rendimento: number; maoObraMes: number; outrosCab: number; oportunidadeMes: number; cabecas: number;
}

export function conclusaoCompra(r: ResultadoSimulador, cabecas: number): Conclusao {
  return {
    nivel: r.lucro >= 0 ? 'bom' : 'ruim',
    titulo: r.lucro >= 0 ? `Lucro de ${rs(r.lucro)} por cabeça` : `Prejuízo de ${rs(-r.lucro)} por cabeça`,
    texto: `${cabecas > 1 ? `${rs(r.lucro * cabecas)} nas ${cabecas} cabeças. ` : ''}Margem de ${fmtNum(r.margemCusto * 100, 1)}% sobre o custo (${fmtNum(r.margemMes * 100, 2)}% ao mês).`,
  };
}

/** Quanto o boi precisa ganhar para pagar o ágio e se pagar. */
export function conclusaoAgio(r: ResultadoSimulador, gmd: number): { agio: Conclusao; gmd: string } {
  const agio: Conclusao = r.agioTotal > 0.005
    ? { nivel: gmd >= r.gmdPagarAgio ? 'atencao' : 'ruim', titulo: `${fmtNum(r.arrobasPagarAgio, 2)} @ só para pagar o ágio`,
      texto: `Você paga ${rs(r.agioTotal)} a mais por cabeça do que valem as @ dele hoje. São ${fmtNum(r.kgPagarAgio, 0)} kg de peso vivo para ganhar.` }
    : { nivel: 'bom', titulo: 'Sem ágio nesta compra', texto: 'A @ do animal sai mais barata que a @ de venda. Não tem ágio para pagar.' };
  const textoGmd = r.gmdEmpate == null
    ? 'Nenhum GMD paga: cada kg que o boi ganha custa mais do que vale. Baixe o custo do suplemento ou o consumo.'
    : gmd >= r.gmdEmpate
      ? `Seu GMD esperado de ${kgDia(gmd)} passa do mínimo com folga de ${kgDia(gmd - r.gmdEmpate)}.`
      : `Seu GMD esperado de ${kgDia(gmd)} não paga. Faltam ${kgDia(r.gmdEmpate - gmd)}, ou pague menos na compra.`;
  return { agio, gmd: textoGmd };
}

export function pdfCompra(e: EntradaCompraPdf, r: ResultadoSimulador, hoje: string): RelatorioSimulacao {
  const ag = conclusaoAgio(r, e.gmd);
  const temAgio = r.agioTotal > 0.005;
  const paga = r.gmdEmpate != null && e.gmd >= r.gmdEmpate;
  return {
    titulo: 'Simulação: vale a pena comprar este gado?',
    nomeArquivo: arquivo('comprar-gado', hoje),
    blocos: [
      quadro(conclusaoCompra(r, e.cabecas)),
      { tipo: 'indicadores', itens: [
        { rotulo: 'Venda por cabeça', valor: rs(r.valorVenda), sub: `${fmtNum(r.pesoFinal, 0)} kg na saída` },
        { rotulo: 'Custo total por cabeça', valor: rs(r.custoTotal), sub: 'com a compra' },
        { rotulo: 'Pagar no máximo por cabeça', valor: rs(r.breakEvenCompra), ruim: e.precoCompra > r.breakEvenCompra, sub: `você paga ${rs(e.precoCompra)}` },
      ] },
      quadro(ag.agio),
      lista('Quanto o boi precisa ganhar', [
        temAgio && [`GMD só para pagar o ágio em ${e.dias} dias`, kgDia(r.gmdPagarAgio)],
        temAgio && r.diasPagarAgio != null && [`Com o GMD esperado (${fmtNum(e.gmd, 3)}), dias para pagar o ágio`, `${r.diasPagarAgio} dias`],
        ['GMD mínimo para se pagar (ágio + todos os custos)', r.gmdEmpate == null ? '—' : kgDia(r.gmdEmpate)],
        r.arrobasEmpate != null && [`@ para ganhar em ${e.dias} dias para se pagar`, `${fmtNum(r.arrobasEmpate, 2)} @`],
      ]),
      { tipo: 'texto', texto: ag.gmd, nivel: paga ? 'bom' : 'ruim' },
      lista('A conta por cabeça', [
        ['Compra', rs(e.precoCompra)],
        ['Suplemento', rs(r.custoSuplemento)],
        ['Mão de obra', rs(r.custoMaoObra)],
        ['Outros no período', rs(e.outrosCab)],
        ['Custo do dinheiro', rs(r.custoOportunidade)],
        ['Custo total por cabeça', rs(r.custoTotal)],
        ['@ produzidas por cabeça', fmtNum(r.arrobasProduzidas, 2)],
        ['Custo da @ produzida', rs(r.custoArrobaProduzida)],
        ['Ágio da compra', r.agioPct == null ? '—' : `${fmtNum(r.agioPct * 100, 1)}% (${rs(r.agioPorArroba)}/@)`],
        ['Preço mínimo da @ para empatar', rs(r.breakEvenVenda)],
        e.cabecas > 1 && [`Resultado nas ${e.cabecas} cabeças`, rs(r.lucro * e.cabecas)],
      ]),
      lista('Números usados', [
        ['Peso de compra', kg(e.pesoEntrada)],
        ['Preço por cabeça', rs(e.precoCompra)],
        ['Dias até vender', `${e.dias} dias`],
        ['GMD esperado', kgDia(e.gmd)],
        ['@ de venda', rs(e.precoArroba)],
        ['Rendimento de carcaça', pct(e.rendimento)],
        ['Suplemento', `${rs(e.custoKgSuplemento)}/kg`],
        ['Consumo', `${fmtNum(e.consumoPctPV * 100, 2)}% do peso vivo`],
        ['Mão de obra', `${rs(e.maoObraMes)} por cabeça por mês`],
        ['Outros no período', `${rs(e.outrosCab)} por cabeça`],
        ['Custo do dinheiro', `${fmtNum(e.oportunidadeMes * 100, 2)}% ao mês`],
        ['Cabeças', String(e.cabecas)],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Comparar produtos ----------

const SINAL: Record<string, string> = { bom: 'ok', atencao: '(!)', ruim: '(!!) crítico' };

export function conclusoesComparar(res: ResultadoComp): Conclusao[] {
  const { linhas, melhorTipo, melhorCusto } = res;
  const out: Conclusao[] = [];
  const chaveNome = NUTRIENTE_CHAVE[linhas[0].tipo].nome;
  if (!res.mesmoTipo) out.push({ id: 'tiposDiferentes', nivel: 'atencao', titulo: 'Os produtos são de tipos diferentes.', texto: 'Cada um foi conferido com a faixa do seu tipo. O custo-benefício compara o gasto por cabeça por dia.' });
  const mt = melhorTipo != null ? linhas[melhorTipo] : null;
  if (mt) out.push({
    id: 'melhorTipo', nivel: mt.criticos ? 'atencao' : 'bom',
    titulo: `Mais adequado${res.mesmoTipo ? ` para ${nomeTipo(mt.tipo)}` : ' ao seu tipo'}: ${mt.nome}`,
    texto: mt.pontos === 0
      ? (mt.avaliacao.some((x) => x.status === 'sem_dado') ? 'Nenhum item fora da faixa entre os que o rótulo informa.' : 'Todos os itens dentro da faixa.')
      : `${mt.criticos ? `${mt.criticos} item(ns) crítico(s) e ` : ''}${mt.atencao} item(ns) um pouco fora da faixa, o menor número entre os produtos.`,
  });
  const mc = melhorCusto != null ? linhas[melhorCusto] : null;
  if (mc) out.push({
    id: 'melhorCusto', nivel: mc.criticos ? 'atencao' : 'bom',
    titulo: `Melhor custo-benefício: ${mc.nome}`,
    texto: (res.criterioCusto === 'nutriente'
      ? `Cada kg de ${chaveNome} sai por ${rs(mc.chave.custoKg)}, o mais barato. Gasto de ${rs(mc.custoDia)} por cabeça por dia.`
      : `Gasto de ${rs(mc.custoDia)} por cabeça por dia, o menor.`) + (mc.criticos ? ' Atenção: todos os produtos têm algum item crítico.' : ''),
  });
  const ma = res.menorArroba != null ? linhas[res.menorArroba] : null;
  if (ma) out.push({
    id: 'menorArroba', nivel: ma.criticos ? 'atencao' : 'bom',
    titulo: `Menor custo da @ produzida: ${ma.nome}`,
    texto: `Cada @ ganha sai por ${rs(ma.custoArroba)} só com o produto, ganhando ${fmtNum(ma.gmd, 3)} kg por dia.`,
  });
  if (linhas.some((l) => l.criticos)) out.push({
    id: 'criticos', nivel: 'ruim', titulo: 'Itens críticos',
    texto: linhas.filter((l) => l.criticos).map((l) => `${l.nome}: ${[...l.avaliacao.filter((a) => a.critico).map((a) => `${a.curto} ${ROTULO_STATUS[a.status].toLowerCase()}`), ...(l.ureiaAcima ? ['ureia acima do limite'] : [])].join(', ')}`).join('. ') + '.',
  });
  return out;
}

export function pdfComparar(res: ResultadoComp, p: { pesoKg: number; cabecas: number; rendimento?: number }, hoje: string): RelatorioSimulacao {
  const { linhas, melhorTipo, melhorCusto, menorArroba } = res;
  const chaveNome = NUTRIENTE_CHAVE[linhas[0].tipo].nome;
  const destaque = (i: number) => {
    const d = [i === melhorTipo ? 'mais adequado' : '', i === melhorCusto ? 'melhor custo' : '', i === menorArroba ? 'menor custo da @' : ''].filter(Boolean);
    return d.length > 1 ? `${d.slice(0, -1).join(', ')} e ${d[d.length - 1]}` : d[0] ?? '—';
  };
  const tabela: Tabela = {
    titulo: 'Produto a produto',
    cabecalho: ['', ...linhas.map((l) => l.nome)],
    larguras: [1.4, ...linhas.map(() => 1)],
    linhas: [
      ['Destaque', ...linhas.map((_, i) => destaque(i))],
      ['Tipo', ...linhas.map((l) => nomeTipo(l.tipo))],
      ['Preço', ...linhas.map((l) => `${rs(l.custoKg)}/kg`)],
      ['Consumo', ...linhas.map((l) => `${fmtNum(l.gDia, 0)} g/cab/dia${l.consumoInformado ? ' (digitado)' : ''}`)],
      ['Gasto por cabeça/dia', ...linhas.map((l) => rs(l.custoDia))],
      [`Gasto em 30 dias${p.cabecas > 1 ? ` (${p.cabecas} cab)` : ''}`, ...linhas.map((l) => rs(l.custoMes, 0))],
      ['GMD esperado', ...linhas.map((l) => (l.gmd == null ? '—' : `${fmtNum(l.gmd, 3)} kg/dia`))],
      ['Custo da @ produzida', ...linhas.map((l) => rs(l.custoArroba))],
      [`R$ por kg de ${res.mesmoTipo ? chaveNome : 'nutriente principal'}`, ...linhas.map((l) => rs(l.chave.custoKg))],
      ...linhas[0].avaliacao.map((a0, k) => [a0.curto, ...linhas.map((l) => valorAvaliado(l.avaliacao[k]))]),
      ['Itens fora da faixa', ...linhas.map((l) => String(l.criticos + l.atencao))],
    ],
    nota: 'ok = dentro da faixa · (!) = um pouco fora · (!!) = crítico. As faixas dos minerais dependem do consumo de cada produto. Confirme com o seu nutricionista.',
  };
  return {
    titulo: 'Simulação: qual produto vale mais a pena?',
    nomeArquivo: arquivo('comparar-produtos', hoje),
    blocos: [
      ...conclusoesComparar(res).map(quadro),
      tabela,
      lista('Números usados', [
        ['Peso do animal', kg(p.pesoKg)],
        ['Cabeças', String(p.cabecas)],
        ...linhas.map((l): [string, string] => [`Consumo de ${l.nome}`,
          `${fmtNum(l.gDia, 0)} g por cabeça por dia = ${fmtNum(l.consumoPctPV * 100, 3)}% do peso vivo${TIPOS[l.tipo].base === 'ms' ? ' na matéria seca' : ''}${l.consumoInformado ? ' (digitado por você)' : ''}`]),
        ['Rendimento de carcaça', `${fmtNum((p.rendimento ?? 0.5) * 100, 1)}% (custo da @ = gasto do produto ÷ @ ganhas; sem pasto e outros gastos)`],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Comparar ingredientes (compra) ----------

const CHAVES_COMPRA: ChaveCompra[] = ['pb', 'ndt', 'p'];
const CURTO_COMPRA: Record<ChaveCompra, string> = { pb: 'PB', ndt: 'NDT', p: 'fósforo' };

export function conclusoesIngredientes(res: ResultadoIng): Conclusao[] {
  const { linhas } = res;
  const out: Conclusao[] = [];
  for (const k of CHAVES_COMPRA) {
    const i = res.maisBarato[k];
    if (i == null) continue;
    const l = linhas[i];
    const outros = linhas.filter((o, j) => j !== i && o.rsKg[k] != null).map((o) => `${o.nome}: ${rs(o.rsKg[k])}`).join('; ');
    out.push({
      id: `barato_${k}`, nivel: 'bom',
      titulo: `${k === 'p' ? 'Fósforo mais barato' : k === 'pb' ? 'Proteína mais barata' : 'Energia mais barata'}: ${l.nome}`,
      texto: `Cada kg de ${CURTO_COMPRA[k]} sai por ${rs(l.rsKg[k])}. ${outros}.`
        + (k === 'pb' && l.temUreia ? ' Atenção: parte dessa proteína vem de ureia, que tem limite de uso e não substitui toda a proteína verdadeira.' : ''),
    });
  }
  // Dois ingredientes e cada um ganha numa coisa: diz até quanto o outro poderia custar para empatar.
  const { pb, ndt } = res.maisBarato;
  if (linhas.length === 2 && pb != null && ndt != null && pb !== ndt) {
    const a = linhas[ndt], b = linhas[pb]; // a ganha na energia, b ganha na proteína
    const empata = precoQueEmpata(a, b, 'ndt');
    out.push({
      id: 'cadaUm', nivel: 'atencao',
      titulo: 'Cada um ganha numa coisa',
      texto: `${b.nome} é a proteína mais barata e ${a.nome} é a energia mais barata. Compre pensando no que falta na sua dieta.`
        + (empata != null ? ` Para ${b.nome} ganhar também na energia, teria que custar até ${rs(empata)} o kg.` : ''),
    });
  }
  const t = res.menorPorTon != null ? linhas[res.menorPorTon] : null;
  if (t) out.push({
    id: 'menorPorTon', nivel: 'bom',
    titulo: `Mais barato na mistura: ${t.nome}`,
    texto: `Gasta ${rs(t.custoTonRacao)} por tonelada de ração (${fmtNum(t.kgPorTon, 1)} kg por tonelada). `
      + linhas.filter((o, j) => j !== res.menorPorTon && o.custoTonRacao != null).map((o) => `${o.nome}: ${rs(o.custoTonRacao)}`).join('; ') + '.',
  });
  if (!out.length) out.push({ id: 'semConta', nivel: 'atencao', titulo: 'Faltam números para comparar', texto: 'Confira o preço e os nutrientes (PB, NDT, fósforo) de cada ingrediente no cadastro.' });
  return out;
}

export function pdfCompararIngredientes(res: ResultadoIng, hoje: string): RelatorioSimulacao {
  const { linhas } = res;
  const pct2 = (v: number) => `${fmtNum(v, 2)}%`;
  const tabela: Tabela = {
    titulo: 'Ingrediente a ingrediente',
    cabecalho: ['', ...linhas.map((l) => l.nome)],
    larguras: [1.4, ...linhas.map(() => 1)],
    linhas: [
      ['Preço por kg', ...linhas.map((l) => rs(l.preco))],
      ['Preço por tonelada', ...linhas.map((l) => rs(l.precoTon, 0))],
      ['Matéria seca', ...linhas.map((l) => pct2(l.ms))],
      ['Preço por kg de matéria seca', ...linhas.map((l) => rs(l.precoKgMs))],
      ['Proteína (PB)', ...linhas.map((l) => pct2(l.pb) + (l.temUreia ? ' (com ureia)' : ''))],
      ['NDT', ...linhas.map((l) => pct2(l.ndt))],
      ['Cálcio', ...linhas.map((l) => pct2(l.ca))],
      ['Fósforo', ...linhas.map((l) => pct2(l.p))],
      ...CHAVES_COMPRA.filter((k) => linhas.some((l) => l.rsKg[k] != null)).map((k) => [`R$ por kg de ${NOME_CHAVE_COMPRA[k]}`, ...linhas.map((l, i) => rs(l.rsKg[k]) + (res.maisBarato[k] === i ? ' (mais barato)' : ''))]),
      ...(linhas.some((l) => l.custoTonRacao != null) ? [
        ['Quanto vai por tonelada de ração', ...linhas.map((l) => (l.kgPorTon == null ? '—' : `${fmtNum(l.kgPorTon, 1)} kg`))],
        ['Gasto por tonelada de ração', ...linhas.map((l) => rs(l.custoTonRacao))],
      ] : []),
    ],
    nota: 'Teores na matéria natural, como no rótulo. R$ por kg do nutriente = preço por kg ÷ teor. Confirme com o seu nutricionista.',
  };
  return {
    titulo: 'Simulação: qual ingrediente comprar?',
    nomeArquivo: arquivo('comparar-ingredientes', hoje),
    blocos: [...conclusoesIngredientes(res).map(quadro), { ...tabela, nota: `${tabela.nota} ${fecho(hoje)}` }],
  };
}

function valorAvaliado(a: AvaliacaoNut): string {
  if (a.valor == null) return '—';
  const nivel = nivelStatus(a.status, a.critico);
  return `${fmtValor(a.valor, a.unidade)}${nivel ? ` ${SINAL[nivel]}` : ''}`;
}

// ---------- Cria: vender na desmama ou recriar ----------

export interface EntradaDesmamaPdf { cabecas: number; pesoDesmama: number; precoBezerroKg: number; diasRecria: number; gmd: number; custoCabDia: number; precoArrobaVenda: number; mortalidade: number; jurosMes: number }
export interface ResultadoDesmamaPdf { receitaAgora: number; receitaRecria: number; custo: number; oportunidade: number; ganhoRecria: number; pesoFinal: number; precoEmpate: number | null; melhor: 'recriar' | 'vender' }

export function conclusaoDesmama(r: ResultadoDesmamaPdf): Conclusao {
  return {
    nivel: r.melhor === 'recriar' ? 'bom' : 'atencao',
    titulo: r.melhor === 'recriar' ? `Recriar rende ${rs(r.ganhoRecria)} a mais` : `Vender na desmama é melhor por ${rs(-r.ganhoRecria)}`,
    texto: `Recriando, a venda empata com a desmama se a @ viva valer ${r.precoEmpate ? rs(r.precoEmpate) : '—'}.`,
  };
}

export function pdfDesmama(e: EntradaDesmamaPdf, r: ResultadoDesmamaPdf, hoje: string, kgArrobaViva: number): RelatorioSimulacao {
  return {
    titulo: 'Simulação da Cria: vender na desmama ou recriar?',
    nomeArquivo: arquivo('cria-vender-ou-recriar', hoje),
    blocos: [
      quadro(conclusaoDesmama(r)),
      { tipo: 'indicadores', itens: [
        { rotulo: 'Vendendo agora', valor: rs(r.receitaAgora) },
        { rotulo: 'Venda depois da recria', valor: rs(r.receitaRecria), sub: `${fmtNum(r.pesoFinal, 0)} kg por cabeça` },
        { rotulo: 'Custo da recria', valor: rs(r.custo) },
        { rotulo: 'Custo do dinheiro parado', valor: rs(r.oportunidade) },
        { rotulo: 'Diferença da recria', valor: rs(r.ganhoRecria), ruim: r.ganhoRecria < 0 },
        { rotulo: 'Preço de empate da @ viva', valor: r.precoEmpate ? rs(r.precoEmpate) : '—' },
      ] },
      lista('Vender na desmama', [
        ['Bezerros', String(e.cabecas)],
        ['Peso na desmama', kg(e.pesoDesmama, 1)],
        ['Preço do bezerro', `${rs(e.precoBezerroKg)}/kg`],
      ]),
      lista('Recriar e vender depois', [
        ['Dias de recria', `${e.diasRecria} dias`],
        ['GMD na recria', kgDia(e.gmd)],
        ['Custo por cabeça', `${rs(e.custoCabDia)}/dia`],
        ['Preço de venda', `${rs(e.precoArrobaVenda)}/@ viva`],
        ['Mortalidade', pct(e.mortalidade)],
        ['Custo do dinheiro', `${fmtNum(e.jurosMes * 100, 2)}% ao mês`],
      ], `Arroba de peso vivo = ${kgArrobaViva} kg. ${fecho(hoje)}`),
    ],
  };
}

// ---------- Cria: reter novilhas ----------

export interface EntradaNovilhasPdf { novilhas: number; valorVendaCab: number; custoMes: number; mesesAtePrimeiroParto: number; taxaPrenhez: number; valorBezerro: number; jurosMes: number }
export interface ResultadoNovilhasPdf { investimentoCab: number; investimentoTotal: number; retornoAnoCab: number; anosParaPagar: number | null; bezerrosAno: number }

export function conclusaoNovilhas(r: ResultadoNovilhasPdf): Conclusao {
  return {
    nivel: r.anosParaPagar != null && r.anosParaPagar <= 4 ? 'bom' : 'atencao',
    titulo: r.anosParaPagar == null ? 'Sem retorno com esses números' : `Cada novilha retida se paga em ${fmtNum(r.anosParaPagar, 1)} anos de bezerros`,
    texto: `Reter custa ${rs(r.investimentoCab)} por novilha (o que deixou de vender, com juros, mais a criação). Ela devolve uns ${rs(r.retornoAnoCab)} por ano em bezerro.`
      + (r.anosParaPagar != null && r.anosParaPagar > 4 ? ' Pode valer mais vender e comprar matriz pronta.' : ''),
  };
}

export function pdfNovilhas(e: EntradaNovilhasPdf, r: ResultadoNovilhasPdf, hoje: string): RelatorioSimulacao {
  return {
    titulo: 'Simulação da Cria: reter novilhas ou vender?',
    nomeArquivo: arquivo('cria-reter-novilhas', hoje),
    blocos: [
      quadro(conclusaoNovilhas(r)),
      { tipo: 'indicadores', itens: [
        { rotulo: 'Investimento por novilha', valor: rs(r.investimentoCab) },
        { rotulo: 'Investimento total', valor: rs(r.investimentoTotal) },
        { rotulo: 'Bezerros por ano', valor: String(r.bezerrosAno), sub: 'depois do 1º parto' },
        { rotulo: 'Retorno por ano', valor: rs(r.retornoAnoCab), sub: 'por novilha, em bezerro' },
        { rotulo: 'Anos para se pagar', valor: r.anosParaPagar == null ? '—' : fmtNum(r.anosParaPagar, 1), ruim: r.anosParaPagar == null || r.anosParaPagar > 4 },
      ] },
      lista('Números usados', [
        ['Novilhas', String(e.novilhas)],
        ['Valor se vender hoje', `${rs(e.valorVendaCab)} por cabeça`],
        ['Custo para criar', `${rs(e.custoMes)} por mês`],
        ['Meses até o 1º parto', `${e.mesesAtePrimeiroParto} meses`],
        ['Prenhez', pct(e.taxaPrenhez, 0)],
        ['Valor do bezerro desmamado', rs(e.valorBezerro)],
        ['Custo do dinheiro', `${fmtNum(e.jurosMes * 100, 2)}% ao mês`],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Cria: rebanho em 5 anos ----------

export interface EntradaRebanhoPdf { matrizes: number; novilhas: number; touros: number; natalidade: number; mortBezerros: number; mortAdultos: number; descarte: number; retencaoFemeas: number; idadePrimeiraCria: number }

export function pdfRebanho(e: EntradaRebanhoPdf, anos: AnoProjecao[], hoje: string): RelatorioSimulacao {
  const ultimo = anos[anos.length - 1];
  return {
    titulo: 'Simulação da Cria: o rebanho em 5 anos',
    nomeArquivo: arquivo('cria-rebanho-5-anos', hoje),
    blocos: [
      ...(ultimo ? [{ tipo: 'indicadores', itens: [
        { rotulo: `Matrizes no ano ${ultimo.ano}`, valor: String(ultimo.matrizes), sub: `hoje ${e.matrizes}` },
        { rotulo: `Bezerros no ano ${ultimo.ano}`, valor: String(ultimo.bezerros) },
        { rotulo: `Touros no ano ${ultimo.ano}`, valor: String(ultimo.tourosNecessarios), sub: '1 para 25 matrizes' },
      ] } as Bloco] : []),
      {
        titulo: 'Ano a ano',
        cabecalho: ['Ano', 'Matrizes', 'Bezerros', 'Machos vendidos', 'Fêmeas vendidas', 'Vacas de descarte', 'Retidas', 'Desfrute'],
        linhas: anos.map((a) => [a.ano, a.matrizes, a.bezerros, a.vendidosMachos, a.vendidasFemeas, a.descartadas, a.retidas, `${Math.round(a.desfrute * 100)}%`]),
        larguras: [0.6, 1, 1, 1.1, 1.1, 1.1, 0.9, 0.9],
        nota: 'Machos e fêmeas não retidas são vendidos na desmama. Desfrute = vendidos no ano ÷ rebanho no começo do ano.',
      },
      lista('Números usados', [
        ['Matrizes hoje', String(e.matrizes)],
        ['Novilhas hoje', String(e.novilhas)],
        ['Touros', String(e.touros)],
        ['Natalidade', pct(e.natalidade, 0)],
        ['Morte de bezerros', pct(e.mortBezerros, 0)],
        ['Morte de adultos', pct(e.mortAdultos, 0)],
        ['Descarte de vacas', `${pct(e.descarte, 0)} ao ano`],
        ['Fêmeas retidas', `${pct(e.retencaoFemeas, 0)} das bezerras`],
        ['Idade da novilha no 1º parto', `${e.idadePrimeiraCria} anos`],
      ], fecho(hoje)),
    ],
  };
}

// ---------- Fórmula de ração ----------

export interface DadosFormulaPdf {
  nome: string; fase?: string | null; tipo: TipoFormula; consumoPctPV: number; base: 'ms' | 'mn';
  ingredientes: { nome: string; qtd: number; pct: number; precoKg: number | null }[];
  unidade: 'kg' | 'pct';
  nutrientes: AvaliacaoNut[];
  /** Linha de baixo do resultado: a composição na outra base (MS ou MN) e a ureia. */
  composicao: string;
  alertas: { nivel: Nivel; texto: string; risco?: string }[];
  /** null = quem gera não vê dinheiro: o PDF vai sem preço. */
  dinheiro: { custoKg: number; custoInsumosKg: number; maoKg: number; diaria: number; custoArroba: number | null; precoArroba: number } | null;
  pesoRef: number | null; gmdRef: number | null; kgDia: number;
  desempenho?: { rendimentoGanho: number; ganhoCarcacaKg: number; arrobasMes: number; eficienciaBiologica: number; kgProdutoPorArroba: number; custoArroba: number | null } | null;
  batida: { kg: number; itens: { nome: string; kg: number; reais: number | null }[]; maoDeObra: number | null; total: number | null } | null;
  obs?: string;
}

export function pdfFormula(f: DadosFormulaPdf, hoje: string): RelatorioSimulacao {
  const d = f.dinheiro;
  const blocos: Bloco[] = [
    { tipo: 'texto', texto: `${f.fase ? `Fase: ${f.fase}. ` : ''}Tipo: ${TIPOS[f.tipo].nome}. Consumo de ${fmtNum(f.consumoPctPV * 100, 3)}% do peso vivo por dia${f.kgDia > 0 ? ` (${fmtNum(f.kgDia, 3)} kg por cabeça com ${fmtNum(f.pesoRef, 0)} kg)` : ''}.` },
    {
      titulo: 'Ingredientes',
      cabecalho: ['Ingrediente', f.unidade === 'kg' ? 'Quantidade (kg)' : 'Quantidade (%)', '% da mistura', ...(d ? ['Preço do kg'] : [])],
      linhas: f.ingredientes.map((i) => [i.nome, fmtNum(i.qtd, f.unidade === 'kg' ? 1 : 2), `${fmtNum(i.pct, 1)}%`, ...(d ? [rs(i.precoKg)] : [])]),
      larguras: d ? [2.4, 1.2, 1, 1] : [2.4, 1.2, 1],
    },
    {
      titulo: `Resultado (${f.base === 'ms' ? 'na matéria seca' : 'na matéria natural'})`,
      cabecalho: ['Nutriente', 'Valor', 'Faixa adequada', 'Situação'],
      linhas: f.nutrientes.filter((a) => a.valor != null || a.faixa).map((a) => {
        const nivel = nivelStatus(a.status, a.critico);
        return [a.rotulo, a.valor == null ? '—' : fmtValor(a.valor, a.unidade), a.faixa ? textoFaixa(a.faixa) : '—', `${ROTULO_STATUS[a.status]}${nivel === 'ruim' ? ' (crítico)' : ''}`];
      }),
      larguras: [2, 1, 1.4, 1.2],
      nota: f.composicao,
    },
    ...f.alertas.map((a): Bloco => ({ tipo: 'texto', titulo: a.texto, texto: a.risco ?? '', nivel: a.nivel })),
  ];
  if (d) {
    blocos.push({ tipo: 'indicadores', titulo: 'Consumo e custo', itens: [
      { rotulo: 'Custo do kg', valor: rs(d.custoKg, 3), sub: d.maoKg > 0 ? `insumos ${rs(d.custoInsumosKg, 3)} + mão de obra ${rs(d.maoKg, 3)}` : undefined },
      { rotulo: 'Consumo por cabeça', valor: `${fmtNum(f.kgDia, 3)} kg/dia` },
      { rotulo: 'Diária por cabeça', valor: rs(d.diaria) },
      { rotulo: 'Custo da @ produzida', valor: rs(d.custoArroba), sub: `só nutrição, GMD ${fmtNum(f.gmdRef, 3)}`, ruim: d.custoArroba != null && d.custoArroba > d.precoArroba },
      { rotulo: `Preço da @ (${rs(d.precoArroba, 0)})`, valor: d.custoArroba == null ? '—' : d.custoArroba > d.precoArroba ? 'Custa mais que a @' : `Sobra ${rs(d.precoArroba - d.custoArroba)}/@`, ruim: d.custoArroba != null && d.custoArroba > d.precoArroba },
    ] });
  } else {
    blocos.push(lista('Consumo', [['Peso do animal', kg(f.pesoRef)], ['GMD esperado', kgDia(f.gmdRef)], ['Consumo por cabeça', `${fmtNum(f.kgDia, 3)} kg/dia`]]));
  }
  if (f.desempenho) {
    const de = f.desempenho;
    blocos.push(lista('Rendimento de ganho e eficiência biológica', [
      ['Rendimento do ganho', pct(de.rendimentoGanho)],
      ['Ganho de carcaça', kgDia(de.ganhoCarcacaKg)],
      ['@ produzidas por cabeça', `${fmtNum(de.arrobasMes, 2)} @ por mês`],
      ['Eficiência biológica', `${fmtNum(de.eficienciaBiologica, 0)} kg de MS por @ (${fmtNum(de.kgProdutoPorArroba, 0)} kg de produto)`],
      d ? ['Custo da @ pelo rendimento do ganho', rs(de.custoArroba)] : null,
    ], 'Eficiência biológica é quanto de comida (matéria seca) o animal precisa para fazer 1 @ de carcaça: quanto menor, melhor.'));
  }
  if (f.batida && f.batida.itens.length) {
    const b = f.batida;
    blocos.push({
      titulo: `Batida de ${fmtNum(b.kg, 0)} kg`,
      cabecalho: ['Ingrediente', 'kg', ...(d ? ['R$'] : [])],
      linhas: [
        ...b.itens.map((i) => [i.nome, fmtNum(i.kg, 1), ...(d ? [rs(i.reais)] : [])]),
        ...(d && b.maoDeObra ? [['Mão de obra para bater', '', rs(b.maoDeObra)]] : []),
        ['Total', fmtNum(b.kg, 1), ...(d ? [rs(b.total)] : [])],
      ],
      larguras: d ? [2.4, 1, 1] : [2.4, 1],
    });
  }
  if (f.obs?.trim()) blocos.push({ tipo: 'texto', titulo: 'Observações', texto: f.obs.trim() });
  blocos.push({ tipo: 'texto', texto: `Gerado no app BoiForteApp em ${fmtData(hoje)}. Faixas de referência: PB, NDT e Ca:P de mercado; Ca, P, cobre e manganês pelo NASEM 2016 e BR-CORTE, descontando o que o pasto costuma dar (Embrapa); fibra pelos rótulos comuns. Confirme com o seu nutricionista.` });
  return { titulo: `Fórmula: ${f.nome || 'sem nome'}`, nomeArquivo: nomeArquivo('formula', f.nome || 'sem-nome', hoje), blocos, rotuloData: 'gerado em' };
}
