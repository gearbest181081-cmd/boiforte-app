// PDF da fórmula de ração: as mesmas contas da tela da fórmula, para gerar tanto de dentro dela
// (com o que ainda não foi salvo) quanto direto da lista de fórmulas da Nutrição.
import {
  avaliarFormula, batida, calcularFormula, custoArrobaNutricao, desempenhoEsperado, eTerminacao, faseProvavel, FASES_FORMULA, kgCabDia,
  maoDeObraKg, perfilDe, rendimentoGanhoPadrao, type FaseFormula, type IngredienteNut, type TipoFormula,
} from './nutricao';
import { avaliarNutrientes } from './faixas';
import { referenciaDaFase, riscosDaFase } from './sugestoesFormula';
import { fmtNum } from './calc';
import { pdfFormula, type RelatorioSimulacao } from './simulacaoPdf';

const ORDEM_NIVEL = { ruim: 0, atencao: 1, bom: 2 } as const;

export interface EntradaRelFormula {
  nome: string; tipo: TipoFormula; fase: FaseFormula | null; unidade: 'kg' | 'pct'; consumoPctPV: number;
  itens: { ingredienteId: number; qtd: number }[];
  /** Ingredientes com o preço que vale para a conta. */
  ingredientes: IngredienteNut[];
  maoDeObraTon?: number | null;
  /** Fração (0,6 = 60%). Vazio = o padrão do tipo. */
  rendimentoGanho?: number | null;
  pesoRef: number | null; gmdRef: number | null; kgBatida: number;
  obs?: string;
  config: { precoArroba: number; rendimento: number } | null;
  veDinheiro: boolean;
}

/** Alertas da fórmula na ordem da tela (pior primeiro; com risco da fase, some o "tudo certo"). */
export function alertasDaFormula(tipo: TipoFormula, r: ReturnType<typeof calcularFormula>, consumoPctPV: number, fase: FaseFormula | null, ings: IngredienteNut[]) {
  const alertas = [...avaliarFormula(tipo, r, consumoPctPV, fase), ...riscosDaFase(fase, tipo, r, ings)].sort((a, b) => ORDEM_NIVEL[a.nivel] - ORDEM_NIVEL[b.nivel]);
  if (alertas.length > 1) { const i = alertas.findIndex((a) => a.nivel === 'bom'); if (i >= 0) alertas.splice(i, 1); }
  return alertas;
}

export function relatorioFormula(e: EntradaRelFormula, hoje: string): RelatorioSimulacao {
  const ings = e.ingredientes;
  const itens = e.itens.filter((i) => i.ingredienteId > 0 && i.qtd > 0);
  const r = calcularFormula(itens, ings);
  const perfil = perfilDe(e.tipo, e.fase);
  const maoKg = maoDeObraKg(e.maoDeObraTon);
  const custoKg = r.custoKg + maoKg;
  const kgDia = kgCabDia(e.pesoRef ?? 0, e.consumoPctPV);
  const diaria = kgDia * custoKg;
  const custoArroba = custoArrobaNutricao(diaria, e.gmdRef, e.config?.rendimento);
  const rg = e.rendimentoGanho ?? rendimentoGanhoPadrao(e.tipo);
  const desempenho = eTerminacao(e.tipo, e.fase) ? desempenhoEsperado({ gmd: e.gmdRef, rendimentoGanho: rg, kgDia, base: perfil.base, msPct: r.mn.ms }) : null;
  const nomeIng = (id: number) => ings.find((g) => g.id === id)?.nome ?? '?';
  const precoIng = (id: number) => ings.find((g) => g.id === id)?.preco ?? 0;
  const composicao = (perfil.base === 'ms' ? `Na matéria seca. Na matéria natural: PB ${fmtNum(r.mn.pb)}%, NDT ${fmtNum(r.mn.ndt)}%. MS da dieta ${fmtNum(r.mn.ms)}%.` : `Na matéria natural. Na matéria seca: PB ${fmtNum(r.ms.pb)}%, NDT ${fmtNum(r.ms.ndt)}%.`)
    + (r.ureiaPct > 0 ? ` Ureia: ${fmtNum(r.ureiaPct)}%.` : '');
  return pdfFormula({
    nome: e.nome.trim(), fase: e.fase ? FASES_FORMULA[e.fase].nome : null, tipo: e.tipo, consumoPctPV: e.consumoPctPV, base: perfil.base, unidade: e.unidade,
    ingredientes: itens.map((i) => ({ nome: nomeIng(i.ingredienteId), qtd: i.qtd, pct: r.inclusao.find((x) => x.ingredienteId === i.ingredienteId)?.pct ?? 0, precoKg: precoIng(i.ingredienteId) })),
    nutrientes: avaliarNutrientes(e.tipo, r, e.consumoPctPV, e.fase), composicao,
    alertas: alertasDaFormula(e.tipo, r, e.consumoPctPV, e.fase, ings),
    dinheiro: e.veDinheiro && e.config ? { custoKg, custoInsumosKg: r.custoKg, maoKg, diaria, custoArroba, precoArroba: e.config.precoArroba } : null,
    pesoRef: e.pesoRef, gmdRef: e.gmdRef, kgDia,
    desempenho: desempenho ? { rendimentoGanho: rg, ...desempenho, custoArroba: diaria / (desempenho.ganhoCarcacaKg / 15) } : null,
    batida: r.totalKg > 0 && e.kgBatida > 0 ? {
      kg: e.kgBatida,
      itens: batida(r, e.kgBatida).map((b) => ({ nome: nomeIng(b.ingredienteId), kg: b.kg, reais: b.kg * precoIng(b.ingredienteId) })),
      maoDeObra: maoKg > 0 ? e.kgBatida * maoKg : null, total: e.kgBatida * custoKg,
    } : null,
    obs: e.obs,
  }, hoje);
}

/** Fórmula salva, com o peso e o GMD de referência da fase e uma batida de 1.000 kg (como a tela abre). */
export function relatorioFormulaSalva(
  f: { nome: string; tipo: TipoFormula; fase?: FaseFormula; unidade: 'kg' | 'pct'; consumoPctPV: number; itens: { ingredienteId: number; qtd: number }[]; obs?: string; maoDeObraTon?: number; rendimentoGanho?: number },
  ingredientes: IngredienteNut[], config: { precoArroba: number; rendimento: number } | null, veDinheiro: boolean, hoje: string,
): RelatorioSimulacao {
  const fase = f.fase ?? faseProvavel(f.tipo) ?? null;
  const ref = referenciaDaFase(fase, f.tipo);
  return relatorioFormula({
    nome: f.nome, tipo: f.tipo, fase, unidade: f.unidade, consumoPctPV: f.consumoPctPV, itens: f.itens, ingredientes,
    maoDeObraTon: f.maoDeObraTon, rendimentoGanho: f.rendimentoGanho, pesoRef: ref.peso, gmdRef: ref.gmd, kgBatida: 1000, obs: f.obs, config, veDinheiro,
  }, hoje);
}
