// Sugestão de rotação do pasto pelo satélite (NDVI) e pelos dias de descanso.
// Para cada piquete diz o que fazer agora: tirar o gado, deixar ficar, entrar, esperar ou cuidar.
// Junta três coisas que o produtor já lança ou o app já tem:
// - os dias de ocupação e de descanso (planejados no módulo);
// - o verde do capim pelo satélite (o piquete descansado só está pronto quando o verde voltou);
// - o histórico do próprio piquete: quantos dias o verde levou para voltar nas outras vezes.
// Tudo aqui é conta pura (testada em rotacao.test.ts); as telas só mostram.
import { diasEntre, fmtNum, somaDias } from './calc';
import type { Modulo, Ndvi, Ocupacao } from './db';
import type { AnaliseNdvi, EstadoPiquete, PontoNdvi } from './pasto';

/** Verde a partir do qual o capim está bom (mesma faixa do gráfico: fraco < 0,35 ≤ médio < 0,6 ≤ bom). */
export const NDVI_BOM = 0.6;
export const NDVI_FRACO = 0.35;
/** O verde "voltou" quando chega a 90% do que o próprio piquete costuma ter no auge (e pelo menos 0,45). */
export const VOLTOU_FRACAO = 0.9;
const VOLTOU_MIN = 0.45;
/** Queda do verde durante o pastejo que pede a saída (o gado já comeu a maior parte da folha). */
export const QUEDA_SAIR = 0.25;
/** Descanso usado quando o módulo não tem o planejado e o satélite ainda não aprendeu. */
export const DESCANSO_PADRAO = 30;
/** Na seca o capim rebrota mais devagar: o descanso sugerido aumenta 50%. */
export const FATOR_SECA = 1.5;

/** O que fazer com o piquete agora. */
export type Acao =
  | 'sair_agora' // com gado: hora de tirar
  | 'sair_logo' // com gado: tirar nos próximos dias
  | 'ficar' // com gado: ainda tem capim
  | 'entrar' // vazio e pronto: descansou e o verde voltou
  | 'quase' // vazio: o verde já voltou, faltam poucos dias de descanso
  | 'descansar' // vazio: ainda descansando
  | 'cuidado'; // vazio: descansou e o verde não voltou (ou está muito fraco)

export interface SugestaoPiquete {
  piqueteId: number;
  nome: string;
  acao: Acao;
  /** Frase curta para mostrar embaixo do nome. */
  texto: string;
  /** Último verde do satélite que vale para a decisão (no vazio, só leitura depois da saída). */
  ndvi: number | null;
  ndviData: string | null;
  /** Dias de descanso até agora (vazio). */
  diasDescanso?: number;
  /** Dias com gado até agora (ocupado). */
  diasOcupado?: number;
  /** Dias que faltam para sair (ocupado) ou para ficar pronto (vazio). */
  faltam: number | null;
  /** Quanto tempo o verde levou para voltar nas outras vezes (mediana), quando o satélite já viu. */
  diasParaVoltar: number | null;
  /** Posição na fila para receber o gado (1 = o próximo). */
  ordem?: number;
  /** Com gado: o satélite viu o verde cair desde a entrada (vira aviso no Início). */
  quedaVerde?: number;
}

export interface PassoEscala { piqueteId: number; nome: string; entrada: string; saida: string }

export interface PlanoRotacao {
  porPiquete: Map<number, SugestaoPiquete>;
  /** Piquetes com gado, o que tem que sair primeiro na frente. */
  comGado: SugestaoPiquete[];
  /** Piquetes vazios na ordem para receber o gado. */
  fila: SugestaoPiquete[];
  /** Descanso que o app está usando e de onde veio. */
  descanso: number;
  origemDescanso: 'planejado' | 'satelite' | 'padrao';
  /** Dias com gado em cada piquete (planejado no módulo ou o que fecha a volta). */
  ocupacao: number | null;
  seca: boolean;
  /** A frase principal: o que fazer agora no módulo. */
  frase: string;
  /** Próximas entradas com as datas (só com um lote ou grupo no módulo e os dias de ocupação conhecidos). */
  escala: PassoEscala[];
}

const ordenarData = <T extends { data: string }>(s: T[]) => [...s].sort((a, b) => (a.data < b.data ? -1 : 1));
const limpas = (s: PontoNdvi[]) => ordenarData(s.filter((x) => (x.nuvemPct ?? 0) <= 40));
const mediana = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** O auge do verde do piquete: 80% das leituras ficam abaixo dele (tira o pico isolado). */
function auge(serie: PontoNdvi[]): number | null {
  const v = limpas(serie).map((x) => x.ndvi).sort((a, b) => a - b);
  if (v.length < 3) return null;
  return v[Math.min(v.length - 1, Math.floor(v.length * 0.8))];
}

/** O verde voltou? Bom pela faixa ou perto do auge do próprio piquete. */
export function verdeVoltou(ndvi: number, topo: number | null): boolean {
  if (ndvi >= NDVI_BOM) return true;
  return topo != null && ndvi >= Math.max(VOLTOU_MIN, topo * VOLTOU_FRACAO);
}

/**
 * Quantos dias o verde levou para voltar depois de cada saída (o que o piquete costuma ter antes da entrada).
 * Antes: a última leitura até 15 dias antes da entrada. Volta: a primeira leitura depois da saída com 95% daquele verde.
 * Devolve a mediana das voltas que o satélite viu, ou null.
 */
export function diasParaRecuperar(serie: PontoNdvi[], ocupacoes: Pick<Ocupacao, 'entrada' | 'saida'>[]): number | null {
  const pts = limpas(serie);
  const voltas: number[] = [];
  for (const o of ocupacoes) {
    if (!o.saida) continue;
    const antes = pts.filter((x) => x.data <= o.entrada && diasEntre(x.data, o.entrada) <= 15).pop();
    if (!antes || antes.ndvi < VOLTOU_MIN) continue;
    const volta = pts.find((x) => x.data > o.saida! && x.ndvi >= antes.ndvi * 0.95);
    if (volta) voltas.push(diasEntre(o.saida, volta.data));
  }
  const m = mediana(voltas);
  return m == null ? null : Math.round(m);
}

/** Seca: o verde caindo em quase todos os piquetes ao mesmo tempo (não é problema de um piquete só). */
export function emSeca(analises: AnaliseNdvi[]): boolean {
  const com = analises.filter((a) => a.atual && a.tendencia);
  if (com.length < 2) return false;
  const caindo = com.filter((a) => a.tendencia === 'caindo').length;
  const med = mediana(com.map((a) => a.atual!.ndvi))!;
  return caindo / com.length >= 0.7 && med < NDVI_BOM;
}

const dias = (n: number) => `${n} dia${n === 1 ? '' : 's'}`;
const v2 = (n: number) => fmtNum(n, 2);

export interface EntradaRotacao {
  modulo: Pick<Modulo, 'id' | 'sistema' | 'diasOcupacao' | 'diasDescanso'>;
  estados: EstadoPiquete[];
  analises: Map<number, AnaliseNdvi>;
  series: Map<number, Pick<Ndvi, 'data' | 'ndvi' | 'nuvemPct'>[]>;
  ocupacoes: Pick<Ocupacao, 'piqueteId' | 'entrada' | 'saida'>[];
  /** Dias de ocupação que fecham a volta (ocupacaoIdeal), quando o módulo não tem o planejado. */
  ideal: number | null;
  hoje: string;
}

/** Monta a sugestão de rotação do módulo. Módulo contínuo não tem rotação: devolve null. */
export function planoRotacao(e: EntradaRotacao): PlanoRotacao | null {
  if (e.modulo.sistema === 'continuo' || !e.estados.length) return null;
  const { hoje } = e;
  const seca = emSeca([...e.analises.values()]);
  const ocupacao = e.modulo.diasOcupacao || e.ideal || null;

  // Quanto tempo o verde leva para voltar em cada piquete e no módulo (para quando o módulo não tem o planejado).
  const voltas = new Map(e.estados.map((s) => [s.piquete.id!, diasParaRecuperar(e.series.get(s.piquete.id!) ?? [], e.ocupacoes.filter((o) => o.piqueteId === s.piquete.id))]));
  const voltaModulo = mediana([...voltas.values()].filter((v): v is number => v != null));
  const base = e.modulo.diasDescanso || voltaModulo || DESCANSO_PADRAO;
  const origemDescanso = e.modulo.diasDescanso ? 'planejado' as const : voltaModulo ? 'satelite' as const : 'padrao' as const;
  const descanso = seca ? Math.round(base * FATOR_SECA) : base;

  const porPiquete = new Map<number, SugestaoPiquete>();
  for (const s of e.estados) {
    const id = s.piquete.id!;
    const nome = s.piquete.nome;
    const serie = limpas(e.series.get(id) ?? []);
    const topo = auge(serie);
    const atual = e.analises.get(id)?.atual ?? serie[serie.length - 1] ?? null;
    const diasParaVoltar = voltas.get(id) ?? null;

    if (s.situacao === 'ocupado') {
      const d = s.diasOcupado ?? 0;
      const entrada = s.atual?.entrada;
      // Verde na entrada (última leitura até 15 dias antes) e agora (leitura depois da entrada).
      const antes = entrada ? serie.filter((x) => x.data <= entrada && diasEntre(x.data, entrada) <= 15).pop() : undefined;
      const agora = entrada ? serie.filter((x) => x.data > entrada).pop() : undefined;
      const queda = antes && agora && antes.ndvi > 0 ? (antes.ndvi - agora.ndvi) / antes.ndvi : null;
      const restam = ocupacao ? ocupacao - d : null;
      let acao: Acao = 'ficar';
      let texto: string;
      if (agora && agora.ndvi < NDVI_FRACO) { acao = 'sair_agora'; texto = `Verde muito baixo (${v2(agora.ndvi)}): o capim acabou. Tire o gado.`; }
      else if (queda != null && queda >= QUEDA_SAIR) { acao = 'sair_agora'; texto = `O verde caiu ${Math.round(queda * 100)}% desde a entrada (${v2(antes!.ndvi)} → ${v2(agora!.ndvi)}). Hora de mudar.`; }
      else if (restam != null && restam <= 0) { acao = 'sair_agora'; texto = `${dias(d)} com gado: passou dos ${dias(ocupacao!)} planejados.`; }
      else if (restam != null && restam <= 2) { acao = 'sair_logo'; texto = `Sair em ${dias(restam)} (${dias(d)} de ${ocupacao}).`; }
      else texto = restam != null ? `Pode ficar mais ${dias(restam)} (${dias(d)} de ${ocupacao}).` : `${dias(d)} com gado. Tire quando o capim chegar na altura de saída.`;
      porPiquete.set(id, {
        piqueteId: id, nome, acao, texto, ndvi: agora?.ndvi ?? null, ndviData: agora?.data ?? null, diasOcupado: d, faltam: acao === 'sair_agora' ? 0 : restam, diasParaVoltar,
        ...(queda != null && queda >= QUEDA_SAIR && agora!.ndvi >= NDVI_FRACO ? { quedaVerde: queda } : {}),
      });
      continue;
    }

    // Vazio: o verde só conta se a leitura é de depois da saída (antes disso mostra o capim que o gado já comeu).
    const saida = s.ultima?.saida ?? null;
    const valido = atual && (!saida || atual.data > saida) ? atual : null;
    const dd = s.diasDescanso;
    const meta = diasParaVoltar ? Math.max(descanso, Math.min(diasParaVoltar, descanso * 2)) : descanso; // piquete que costuma demorar mais espera mais
    const faltam = dd == null ? 0 : Math.max(0, meta - dd);
    const voltou = valido ? verdeVoltou(valido.ndvi, topo) : null;
    let acao: Acao;
    let texto: string;
    const ver = valido ? ` (verde ${v2(valido.ndvi)})` : '';
    if (valido && valido.ndvi < NDVI_FRACO && (dd == null || dd >= 21)) {
      acao = 'cuidado'; texto = `Verde muito fraco${ver} mesmo descansando. Não ponha gado: veja falhas, cupim, invasoras e adubação.`;
    } else if (faltam === 0) {
      if (voltou === false) { acao = 'cuidado'; texto = `${dd != null ? `Descansou ${dias(dd)}, mas` : 'Sem gado, mas'} o verde ainda não voltou${ver}. Espere mais uns dias ou confira a altura do capim.`; }
      else { acao = 'entrar'; texto = `Pronto${dd != null ? `: descansou ${dias(dd)}` : ''}${voltou ? ` e o verde voltou${ver}` : '. Sem leitura do satélite depois da saída: confira a altura do capim'}.`; }
    } else if (voltou && faltam <= Math.max(3, Math.round(meta * 0.25))) {
      acao = 'quase'; texto = `O verde já voltou${ver}. Faltam ${dias(faltam)} de descanso: pode entrar antes se o capim já está na altura de entrada.`;
    } else {
      acao = 'descansar'; texto = `Descansando: ${dias(dd ?? 0)} de ${meta}. Faltam ${dias(faltam)}${ver}.`;
    }
    porPiquete.set(id, { piqueteId: id, nome, acao, texto, ndvi: valido?.ndvi ?? null, ndviData: valido?.data ?? null, diasDescanso: dd, faltam, diasParaVoltar });
  }

  // Fila para entrar: prontos (o mais verde primeiro; sem diferença clara de verde, o que descansou mais),
  // depois os quase prontos, os que descansam (o que fica pronto antes) e por último os que pedem cuidado.
  const grupo: Record<Acao, number> = { entrar: 0, quase: 1, descansar: 2, cuidado: 3, sair_agora: 9, sair_logo: 9, ficar: 9 };
  const fila = [...porPiquete.values()].filter((s) => grupo[s.acao] < 9).sort((a, b) => {
    if (grupo[a.acao] !== grupo[b.acao]) return grupo[a.acao] - grupo[b.acao];
    if (a.acao === 'descansar' && a.faltam !== b.faltam) return (a.faltam ?? 0) - (b.faltam ?? 0);
    if (a.ndvi != null && b.ndvi != null && Math.abs(a.ndvi - b.ndvi) >= 0.05) return b.ndvi - a.ndvi;
    return (b.diasDescanso ?? 9999) - (a.diasDescanso ?? 9999) || (b.ndvi ?? 0) - (a.ndvi ?? 0);
  });
  // Só ganha número quem pode receber gado; o que pede cuidado fica no fim, sem número.
  fila.filter((s) => s.acao !== 'cuidado').forEach((s, i) => { s.ordem = i + 1; });
  const comGado = [...porPiquete.values()].filter((s) => grupo[s.acao] === 9)
    .sort((a, b) => (a.faltam ?? 999) - (b.faltam ?? 999));

  // Frase principal: quem sai e para onde vai.
  const frases: string[] = [];
  const nomeOcupante = (id: number) => {
    const o = e.estados.find((s) => s.piquete.id === id)?.ocupante;
    return o?.nome ? `${o.tipo === 'grupo' ? 'o grupo' : 'o lote'} ${o.nome}` : null;
  };
  let i = 0;
  for (const s of comGado) {
    if (s.acao === 'ficar') continue;
    const destino = fila[i++];
    const quem = nomeOcupante(s.piqueteId);
    const quando = s.acao === 'sair_agora' ? 'agora' : `em ${dias(s.faltam ?? 0)}`;
    const para = !destino ? ' Não há outro piquete vazio no módulo.'
      : destino.acao === 'entrar' ? ` Leve para o ${destino.nome}.`
        : destino.acao === 'quase' ? ` O melhor destino é o ${destino.nome} (o verde já voltou).`
          : ` Nenhum piquete está pronto: o mais perto é o ${destino.nome}${destino.faltam ? ` (faltam ${dias(destino.faltam)})` : ''}. Segure com suplemento ou alivie a lotação.`;
    frases.push(`Tire ${quem ?? 'o gado'} do ${s.nome} ${quando}.${para}`);
  }
  if (!frases.length) {
    const prox = fila[0];
    if (comGado.length && prox) frases.push(`Próxima mudança: ${prox.nome}${comGado[0].faltam != null ? `, daqui a ${dias(comGado[0].faltam)}` : ''}.`);
    else if (prox && prox.acao === 'entrar') frases.push(`O ${prox.nome} está pronto para receber o gado.`);
    else if (prox) frases.push(`Nenhum piquete pronto ainda. O próximo é o ${prox.nome}${prox.faltam ? `, em ${dias(prox.faltam)}` : ''}.`);
  }
  if (seca) frases.push(`Todos os piquetes estão perdendo verde ao mesmo tempo (seca): o descanso sugerido subiu para ${dias(descanso)}. Reforce o suplemento.`);

  // Escala das próximas entradas (um lote ou grupo só): cada piquete entra quando o anterior sai e ele já descansou.
  const escala: PassoEscala[] = [];
  if (ocupacao && comGado.length <= 1) {
    let livre = comGado[0] ? somaDias(hoje, Math.max(0, comGado[0].faltam ?? 0)) : hoje;
    for (const s of fila.filter((x) => x.acao !== 'cuidado')) {
      const pronto = somaDias(hoje, s.faltam ?? 0);
      const entrada = pronto > livre ? pronto : livre;
      const saida = somaDias(entrada, ocupacao);
      escala.push({ piqueteId: s.piqueteId, nome: s.nome, entrada, saida });
      livre = saida;
    }
  }

  return { porPiquete, comGado, fila, descanso, origemDescanso, ocupacao, seca, frase: frases.join(' '), escala };
}
