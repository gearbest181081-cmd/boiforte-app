// Dados de exemplo baseados na planilha de recria/TIP. Os pesos são ilustrativos.
//
// Modo exemplo (pedido do Luiz, 2026-12-20: no primeiro acesso, perguntar se quer abrir um exemplo pronto para testar):
// o exemplo abre num banco SEPARADO (BANCO_EXEMPLO, escolhido ao abrir o app em db.ts). Os dados de verdade não mudam,
// nada do exemplo vai para a nuvem e, ao sair, o banco do exemplo é apagado. Entrar e sair recarregam a página.
import Dexie from 'dexie';
import { comprarInsumo, criarLote, db, garantirLembretesPadrao, registrarCompraLote, salvarEventoSanitario, garantirIngredientesPadrao, registrarBatida, registrarFornecimento, registrarPesagemIndividual, BANCO_EXEMPLO, CHAVE_MODO_EXEMPLO, MODO_EXEMPLO } from './db';
import { diasEntre, hojeISO, pesoEstimado, somaDias } from './calc';
import { pontosDoLote } from './db';
import { entrarNoPiquete } from './pasto';
import { apagarDadosDoCelular } from './nuvem/sinc';
import { NUCLEO_EXEMPLO, SAL_MINERAL_EXEMPLO } from './ingredientesExemplo';
import type { IngredienteNut } from './nutricao';

/** Cadastra o núcleo ou o sal mineral do exemplo (ou usa o mesmo, se o exemplo for aberto de novo). */
async function produtoDoExemplo(p: Omit<IngredienteNut, 'id'>): Promise<number> {
  const ja = await db.ingredientes.where('nome').equals(p.nome).first();
  return ja?.id ?? (await db.ingredientes.add({ ...p, ativo: true, diasAlerta: 7, criadoEm: Date.now() }));
}

export async function carregarExemplo() {
  // As datas da planilha andam junto com o calendário: aberto daqui a meses, o exemplo continua com pesagem de poucos
  // dias atrás (com datas fixas, o app avisava "sem pesagem há 200 dias" e o peso estimado não fazia sentido).
  const andar = Math.max(0, diasEntre('2026-11-23', hojeISO()));
  const d0 = (iso: string) => somaDias(iso, andar);
  const pid = await db.propriedades.add({ nome: 'Fazenda Exemplo', municipio: 'Exemplo', uf: 'TO', areaHa: 120, criadoEm: Date.now() });
  const mod = await db.modulos.add({ propriedadeId: pid, nome: 'Retiro 1', areaHa: 50, sistema: 'rotacionado', diasOcupacao: 5, diasDescanso: 30, capacidadeUA: 3, criadoEm: Date.now() });
  const pq1 = await db.piquetes.add({ moduloId: mod, nome: 'Piquete 1', areaHa: 15, capim: 'Mombaça', criadoEm: Date.now() });
  const pq2 = await db.piquetes.add({ moduloId: mod, nome: 'Piquete 2', areaHa: 20, capim: 'Brizantha', criadoEm: Date.now() });
  const pq3 = await db.piquetes.add({ moduloId: mod, nome: 'Piquete 3', areaHa: 15, capim: 'Mombaça', criadoEm: Date.now() });

  const machos = await criarLote({ propriedadeId: pid, nome: 'Macho — 1º lote', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 30, dataEntrada: d0('2026-09-28'), pesoAlvo: 360, gmdMeta: 0.75, obs: 'Exemplo. Compra a R$ 3.260/cab, proteinado 0,1% e depois proteico energético.' }, 200);
  await db.pesagens.bulkAdd([
    { loteId: machos, data: d0('2026-10-28'), tipo: 'media', pesoMedio: 222.5, qtdPesada: 30, criadoEm: Date.now() },
    { loteId: machos, data: d0('2026-11-17'), tipo: 'media', pesoMedio: 235.8, qtdPesada: 30, criadoEm: Date.now() },
  ]);

  const femeas = await criarLote({ propriedadeId: pid, nome: 'Fêmea — 4º lote', fase: 'rip', sexo: 'femea', controle: 'individual', qtdCabecas: 0, dataEntrada: d0('2026-09-30'), pesoAlvo: 330, gmdMeta: 0.6, obs: 'Exemplo. Compra a R$ 2.610/cab, RIP com milho, soja e núcleo.' });
  const base = [182, 175, 190, 168, 186, 179, 195, 171];
  await registrarPesagemIndividual(femeas, d0('2026-09-30'), base.map((p, i) => ({ brinco: String(101 + i), peso: p })), 'Entrada');
  await registrarPesagemIndividual(femeas, d0('2026-10-30'), base.map((p, i) => ({ brinco: String(101 + i), peso: p + [19, 16, 21, 9, 18, 17, 20, 12][i] })));
  await registrarPesagemIndividual(femeas, d0('2026-11-18'), base.map((p, i) => ({ brinco: String(101 + i), peso: p + [31, 27, 34, 14, 30, 28, 33, 20][i] })));

  // Pasto: os machos passaram pelo piquete 3 e estão no 1; as fêmeas, no 2.
  await entrarNoPiquete({ tipo: 'lote', ocupanteId: machos, piqueteId: pq3, data: somaDias(hojeISO(), -8), cabecas: 30, pesoMedio: 215, altura: 85 });
  await entrarNoPiquete({ tipo: 'lote', ocupanteId: machos, piqueteId: pq1, data: somaDias(hojeISO(), -3), cabecas: 30, pesoMedio: 238, altura: 92 });
  await entrarNoPiquete({ tipo: 'lote', ocupanteId: femeas, piqueteId: pq2, data: somaDias(hojeISO(), -4), cabecas: 8, pesoMedio: 205, altura: 28 });

  // Nutrição: fórmulas da planilha, compras, batida e o trato de ontem
  await garantirIngredientesPadrao();
  // Núcleo e sal mineral não vêm prontos no app (cada fabricante tem o seu): o exemplo cadastra os dele.
  const nucleo = await produtoDoExemplo(NUCLEO_EXEMPLO);
  const sal = await produtoDoExemplo(SAL_MINERAL_EXEMPLO);
  const ings = await db.ingredientes.toArray();
  const ing = (p: string) => ings.find((i) => i.nome.startsWith(p))!.id!;
  const hoje = hojeISO();
  const rip = await db.formulas.add({ nome: 'RIP fêmeas (planilha)', tipo: 'rip', unidade: 'kg', modo: 'batida', consumoPctPV: 0.007,
    itens: [{ ingredienteId: ing('Milho'), qtd: 575 }, { ingredienteId: ing('Farelo de soja'), qtd: 275 }, { ingredienteId: nucleo, qtd: 150 }], criadoEm: Date.now() });
  const pe = await db.formulas.add({ nome: 'Proteico energético machos', tipo: 'proteico_energetico', unidade: 'pct', modo: 'direto', consumoPctPV: 0.003,
    itens: [{ ingredienteId: ing('Milho'), qtd: 58 }, { ingredienteId: ing('Farelo de soja'), qtd: 25 }, { ingredienteId: ing('Ureia'), qtd: 3 }, { ingredienteId: sal, qtd: 14 }], criadoEm: Date.now() });
  await db.lotes.update(femeas, { formulaId: rip });
  await db.lotes.update(machos, { formulaId: pe });
  const d = somaDias(hoje, -6);
  await comprarInsumo(ing('Milho'), d, 1500, 1800);
  await comprarInsumo(ing('Farelo de soja'), d, 600, 1602);
  await comprarInsumo(nucleo, d, 150, 450);
  await comprarInsumo(sal, d, 120, 384);
  await comprarInsumo(ing('Ureia'), d, 25, 112.5);
  await registrarBatida(rip, somaDias(hoje, -5), 950);
  for (const [loteId, n] of [[machos, 30], [femeas, 8]] as const) {
    const pes = await db.pesagens.where('loteId').equals(loteId).toArray();
    for (let k = 5; k >= 1; k--) {
      const dia = somaDias(hoje, -k);
      const peso = pesoEstimado(pontosDoLote(pes), dia) ?? 0;
      const lote = (await db.lotes.get(loteId))!;
      const consumo = loteId === machos ? 0.003 : 0.007;
      const kg = Math.round(peso * consumo * n * 10) / 10;
      if (lote.dataEntrada <= dia) await registrarFornecimento({ loteId, data: dia, kgFornecido: kg, kgPrevisto: kg, cabecas: n, pesoRef: Math.round(peso * 10) / 10 });
    }
  }

  // Financeiro: compra dos lotes (planilha), custos fixos, o vaqueiro e uma despesa rateada
  await registrarCompraLote(machos, { data: d0('2026-09-28'), precoCab: 3260, comissaoPct: 0.02, frete: 1200, nfGta: 210 });
  await registrarCompraLote(femeas, { data: d0('2026-09-30'), precoCab: 2610, comissaoPct: 0.02, frete: 450, nfGta: 90 });
  await db.custosFixos.add({ nome: 'Arrendamento do pasto', valorMensal: 1500, desde: d0('2026-09-01'), criadoEm: Date.now() });
  await db.funcionarios.add({ nome: 'João', funcao: 'Vaqueiro', salario: 2400, encargos: 800, admissao: d0('2026-09-01'), criadoEm: Date.now() });
  await db.lancamentos.add({ data: d0('2026-10-15'), tipo: 'despesa', categoria: 'manutencao', descricao: 'Conserto da cerca', valor: 640, loteId: null, origem: 'manual', criadoEm: Date.now() });

  // Sanidade: vermífugo na entrada, reforço agendado e um carrapaticida com carência
  await salvarEventoSanitario({ loteId: machos, data: d0('2026-09-28'), feito: true, tipo: 'vermifugo', produto: 'Ivermectina 1%', dose: '1 ml / 50 kg', qtdAnimais: 30, custo: 186, carenciaDias: 35 });
  await salvarEventoSanitario({ loteId: machos, data: somaDias(hoje, 5), feito: false, tipo: 'vacina', produto: 'Clostridiose (reforço)', qtdAnimais: 30, custo: 96 });
  await salvarEventoSanitario({ loteId: femeas, data: somaDias(hoje, -3), feito: true, tipo: 'carrapaticida', produto: 'Fluazuron pour-on', qtdAnimais: 8, custo: 72, carenciaDias: 42 });
  await garantirLembretesPadrao();
  return pid;
}

// ---------- Modo exemplo ----------

/** Contas (id) que já responderam à pergunta do primeiro acesso neste celular: não pergunta de novo. */
export const CHAVE_PERGUNTA_EXEMPLO = 'boiforte-pergunta-exemplo';
/** Marca, só desta aba, para o aviso "você saiu do exemplo" depois de recarregar. */
const CHAVE_SAIU = 'boiforte-saiu-do-exemplo';
/** Em sincEstado do banco do exemplo: o exemplo terminou de ser montado. */
const EXEMPLO_PRONTO = 'exemploPronto';

/**
 * Pergunta do primeiro acesso: "quer abrir um exemplo pronto?". Só quando o celular está vazio, sem fazenda ligada,
 * a conta não tem fazenda na nuvem (essa é oferecida para baixar, em OferecerFazenda) e ainda não respondeu.
 * fazendasNaConta null = não deu para saber (sem internet): não pergunta agora, pergunta numa próxima vez.
 */
export function devePerguntarExemplo(x: { noExemplo: boolean; ligado: boolean; temDados: boolean; fazendasNaConta: number | null; jaRespondeu: boolean }): boolean {
  return !x.noExemplo && !x.ligado && !x.temDados && x.fazendasNaConta === 0 && !x.jaRespondeu;
}

function lerRespostas(): string[] {
  try { const l = JSON.parse(localStorage.getItem(CHAVE_PERGUNTA_EXEMPLO) ?? '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
export function jaRespondeuExemplo(conta: string): boolean { return lerRespostas().includes(conta); }
export function guardarRespostaExemplo(conta: string) {
  try { localStorage.setItem(CHAVE_PERGUNTA_EXEMPLO, JSON.stringify([...new Set([...lerRespostas(), conta])])); } catch { /* sem armazenamento */ }
}

/** Apaga o banco do exemplo. Se outra aba estiver com ele aberto, o navegador espera: não trava por isso. */
async function apagarBancoExemplo() {
  if (MODO_EXEMPLO) db.close();
  await Promise.race([Dexie.delete(BANCO_EXEMPLO).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]);
}

/** Recarrega o app no Início: o banco (de verdade ou do exemplo) é escolhido ao abrir. */
function recarregarNoInicio() {
  history.replaceState(null, '', location.pathname + location.search + '#/');
  location.reload();
}

/** Abre o exemplo, sempre do zero (um exemplo de antes, mexido por outra pessoa, não volta). Recarrega o app. */
export async function abrirExemplo(): Promise<void> {
  await apagarBancoExemplo();
  localStorage.setItem(CHAVE_MODO_EXEMPLO, '1');
  recarregarNoInicio();
}

/**
 * Sai do exemplo: o exemplo (e o que a pessoa mexeu nele) é apagado e o app volta aos dados de verdade, que não mudaram.
 * avisar: mostra "Pronto, você saiu do exemplo" depois de recarregar (não quando é outra conta entrando no celular).
 */
export async function sairDoExemplo({ avisar = true }: { avisar?: boolean } = {}): Promise<void> {
  try { localStorage.removeItem(CHAVE_MODO_EXEMPLO); } catch { /* sem armazenamento */ }
  try { if (avisar) sessionStorage.setItem(CHAVE_SAIU, '1'); } catch { /* sem armazenamento */ }
  await apagarBancoExemplo();
  recarregarNoInicio();
}

/** Acabou de sair do exemplo nesta aba? (lê uma vez só) */
export function acabouDeSairDoExemplo(): boolean {
  try {
    const saiu = sessionStorage.getItem(CHAVE_SAIU) === '1';
    sessionStorage.removeItem(CHAVE_SAIU);
    return saiu;
  } catch { return false; }
}

/** O exemplo já está montado neste banco? */
export async function exemploMontado(): Promise<boolean> {
  return !!(await db.sincEstado.get(EXEMPLO_PRONTO));
}

let preparando: Promise<boolean> | null = null;
/**
 * No exemplo: monta a fazenda de exemplo na primeira vez (o banco do exemplo começa vazio).
 * Se o app foi fechado no meio da montagem, começa de novo. Devolve true quando montou agora.
 */
export function prepararExemplo(): Promise<boolean> {
  if (!MODO_EXEMPLO) return Promise.resolve(false);
  if (!preparando) {
    preparando = (async () => {
      if (await exemploMontado()) return false;
      await apagarDadosDoCelular(); // só o banco do exemplo: o de verdade nem está aberto
      await carregarExemplo();
      await db.sincEstado.put({ chave: EXEMPLO_PRONTO, valor: Date.now() });
      return true;
    })();
    preparando.catch(() => { preparando = null; }); // deu erro: pode tentar de novo
  }
  return preparando;
}
