// Banco de dados local (IndexedDB via Dexie). Tudo fica guardado no próprio celular.
import Dexie, { type Transaction, type DBCore, type DBCoreMutateRequest, type DBCoreMutateResponse, type DBCoreTransaction, type Middleware, type Table } from 'dexie';
import { assinaturaParada, MSG_PARADA } from './bloqueio';
import { fmtData, media, ordenar, type PontoPeso } from './calc';
import { calcularFormula, custoKgDaFormula, INGREDIENTES_PADRAO, maoDeObraKg, type FaseFormula, type IngredienteNut, type ItemFormula, type TipoFormula } from './nutricao';
import { custoMedioEstoque, precoMedioAposCompra, saldo, type TipoMov } from './estoque';
import { ErroValidacao, MAX_BACKUP_BYTES, MAX_LINHAS_TABELA, trocarFasesAntigas, validarRegistro } from './validar';
import { calcularVenda, custoCompra, type Categoria } from './financeiro';
import { LEMBRETES_PADRAO, type TipoSanidade } from './sanidade';
import { somaDias, hojeISO } from './calc';
import type { Ponto } from './geo';
import { recusaDoPapel, trocarReferencias } from './nuvem/esquema';
import { cabecasComBrincosNovos, estaNoLote } from './cabecas';

/**
 * Fases do lote. "Recria" e "Engorda a pasto" saíram (pedido do Luiz, 2026-12-02): eram o mesmo que RIP e TIP.
 * Lote antigo com elas passa sozinho para a equivalente (FASE_ANTIGA): recria → RIP, engorda a pasto → TIP.
 */
export type Fase = 'cria' | 'rip' | 'tip' | 'confinamento';
export type Sexo = 'macho' | 'femea' | 'misto';
export type Controle = 'lote' | 'individual';

export const FASES: Record<Fase, string> = {
  cria: 'Cria',
  rip: 'RIP (recria intensiva a pasto)',
  tip: 'TIP (terminação intensiva a pasto)',
  confinamento: 'Confinamento',
};
export const SEXOS: Record<Sexo, string> = { macho: 'Macho', femea: 'Fêmea', misto: 'Misto' };

export interface Propriedade {
  id?: number; gid?: string; nome: string; municipio?: string; uf?: string; areaHa?: number; criadoEm: number;
  // Rastreabilidade e exportação (EUDR): localização e documentos da fazenda.
  produtor?: string; // nome do produtor (como no CAR / ITR)
  lat?: number | null; lon?: number | null; // sede (WGS84)
  contorno?: Ponto[]; // divisa da fazenda (polígono)
  semDesmate?: boolean; // produtor declara: sem desmatamento depois de 31/12/2020
  car?: string; carSituacao?: SituacaoCar; // recibo do CAR (Cadastro Ambiental Rural)
  cib?: string; itrAno?: number | null; // CIB/NIRF da Receita e último ano em que a declaração do ITR foi entregue
  ccir?: string; ccirAno?: number | null; // CCIR (INCRA) e ano pago
  codEstab?: string; // código do estabelecimento no órgão de defesa do estado (usado na GTA e no PNIB)
  ie?: string; // inscrição estadual de produtor rural
  // Passaporte do boi (exportação para a União Europeia)
  eras?: boolean; // fazenda aprovada no SISBOV (ERAS), na lista das que vendem para a UE
  erasVistoria?: string | null; // data da última vistoria da certificadora
  certificadora?: string; // nome da certificadora do SISBOV
}
export type SituacaoCar = 'ativo' | 'pendente' | 'cancelado' | 'suspenso';
/** GTA (Guia de Trânsito Animal): entrada ou saída de animais da fazenda. */
export interface Gta {
  id?: number; gid?: string; propriedadeId: number; loteId?: number | null; sentido: 'entrada' | 'saida';
  numero: string; serie?: string; uf?: string; emissao: string; finalidade?: FinalidadeGta;
  machos: number; femeas: number;
  outroNome?: string; outroMunicipio?: string; outroUf?: string; outroCodigo?: string; // de onde veio / para onde foi
  obs?: string; criadoEm: number;
}
export type FinalidadeGta = 'abate' | 'engorda' | 'recria' | 'reproducao' | 'exposicao' | 'outra';
/**
 * Módulo de pastejo: o conjunto de piquetes por onde os mesmos animais rodam.
 * sistema: rotacionado (os animais mudam de piquete) ou contínuo. diasOcupacao/diasDescanso: o planejado.
 * capacidadeUA: quantas UA por hectare o módulo aguenta (lotação de suporte), para o aviso de lotação alta.
 * areaHa: área do módulo inteiro. A soma das áreas dos piquetes não pode passar dela (conferido no celular e no
 * servidor) e é ela que divide as UA na lotação do módulo. Módulo antigo sem área: sem limite, a lotação usa a soma dos piquetes.
 */
export interface Modulo {
  id?: number; gid?: string; propriedadeId: number; nome: string; areaHa?: number;
  sistema?: 'rotacionado' | 'continuo'; diasOcupacao?: number; diasDescanso?: number; capacidadeUA?: number;
  criadoEm: number;
}
/**
 * Piquete: a variável de decisão do pasto (quem entra, quando entra, quando sai).
 * alturaEntrada/alturaSaida: altura do capim (cm) para entrar e para tirar os animais.
 * kgMsCm: kg de matéria seca por hectare para cada cm de capim (estima a massa de forragem pela altura).
 * contorno: pontos {lat, lon} do piquete (o satélite usa para o NDVI).
 */
export interface Piquete {
  id?: number; gid?: string; moduloId: number; nome: string; areaHa?: number; capim?: string;
  alturaEntrada?: number; alturaSaida?: number; kgMsCm?: number; contorno?: { lat: number; lon: number }[];
  criadoEm: number;
}
/** Arquivo de foto ou áudio guardado com a ocupação (o arquivo fica em fotosAnotacao e no Storage). */
export interface Midia { arq: string; ext: ExtMidia } // arq: id do arquivo (o servidor descarta campos chamados "id")
export type ExtMidia = 'jpg' | 'webm' | 'ogg' | 'm4a';
/**
 * Ocupação de um piquete: quem entrou, quando entrou e quando saiu, com a altura do capim, foto e áudio
 * na entrada e na saída. tipo "lote" (recria/engorda) ou "grupo" (grupo de manejo da cria).
 * Um piquete só tem um ocupante por vez (conferido no celular e no servidor).
 */
export interface Ocupacao {
  id?: number; gid?: string; piqueteId: number; tipo: 'lote' | 'grupo'; ocupanteId: number;
  entrada: string; saida?: string | null; cabecas: number; pesoMedio?: number | null;
  alturaEntrada?: number | null; alturaSaida?: number | null; massaEntrada?: number | null;
  notaEntrada?: string; notaSaida?: string; midiasEntrada?: Midia[]; midiasSaida?: Midia[];
  criadoEm: number;
}
/** NDVI do satélite (Sentinel-2) num piquete, numa data. Quem grava é o servidor; o celular só lê. */
export interface Ndvi { id?: number; gid?: string; piqueteId: number; data: string; ndvi: number; min?: number; max?: number; nuvemPct?: number; criadoEm?: number }
export interface Lote {
  id?: number;
  gid?: string;
  propriedadeId: number;
  piqueteId?: number | null;
  nome: string;
  fase: Fase;
  sexo: Sexo;
  controle: Controle;
  qtdCabecas: number;
  dataEntrada: string;
  pesoAlvo?: number | null;
  gmdMeta?: number | null;
  formulaId?: number | null; // dieta/suplemento do lote
  consumoPctPV?: number | null; // consumo do lote (se vazio, usa o da fórmula)
  encerrado?: boolean;
  dataSaida?: string | null; // quando o lote acabou (última venda/baixa)
  obs?: string;
  fases?: MudancaFase[]; // histórico: cada vez que o lote mudou de fase (ex.: RIP → TIP)
  entradas?: EntradaAnimais[]; // animais acrescentados depois que o lote começou (pedido do Luiz, 2026-12-11)
  criadoEm: number;
}
/** Uma mudança de fase do lote. "dieta" guarda o nome da dieta que o lote comia ATÉ essa data. */
export interface MudancaFase { data: string; de: Fase; para: Fase; pesoMedio?: number; dieta?: string }
/**
 * Animais acrescentados a um lote que já existia (src/entradas.ts). qtdCabecas do lote já conta com eles.
 * - cabecasAntes: quantas cabeças o lote tinha nesse dia, antes de juntar.
 * - pesoMedio: peso médio dos animais que entraram. pesoLote: peso médio do lote nesse dia, antes de juntar (pesado ou
 *   estimado). Com os dois, o app sabe quanto o peso médio mudou só por causa dos novos e tira isso do GMD.
 * - criadoEm liga a entrada à compra (lançamento com origem "entrada_lote") e à pesagem que juntou os pesos.
 */
export interface EntradaAnimais {
  data: string; cabecas: number; cabecasAntes: number; pesoMedio?: number | null; pesoLote?: number | null;
  /** O peso do lote antes de juntar foi estimado pelo app (não foi pesado). */
  pesoLoteEstimado?: boolean;
  /** De onde vieram (fazenda, vendedor, leilão). */
  origem?: string; obs?: string; criadoEm: number;
}
/**
 * Animal identificado. Na Recria/Engorda fica num lote (loteId); na Cria fica num grupo de manejo (grupoId).
 * Na desmama o bezerro continua o MESMO registro (sai do grupo e entra no lote), então a rastreabilidade
 * vai do nascimento à venda.
 */
export interface Animal {
  id?: number; gid?: string; loteId?: number | null; brinco: string; sexo?: Sexo; raca?: string; ativo: boolean; criadoEm: number;
  // ----- Cria -----
  grupoId?: number | null;
  categoria?: CategoriaCria;
  chip?: string; // RFID
  sisbov?: string; // código oficial PNIB/SISBOV (15 dígitos)
  sisbovData?: string | null; // quando entrou na BND (Base Nacional de Dados do SISBOV)
  nome?: string;
  nascimento?: string | null;
  maeId?: number | null; paiId?: number | null;
  paiTexto?: string; // sêmen (touro de central) ou touro de fora da fazenda
  foto?: string; // id da foto (fica com as fotos das anotações)
  pesoNascer?: number | null;
  creep?: boolean; // bezerro recebe creep feed
  formulaCreepId?: number | null;
  entrada?: string | null; // entrou no rebanho de cria (compra ou virou matriz)
  permanenciaMeses?: number | null; // tempo que fica no rebanho antes de sair (no lugar do peso alvo)
  qtd?: number | null; // touros lançados por lote, sem brinco de cada um
  saida?: string | null; motivoSaida?: MotivoSaida;
  descarte?: boolean; motivoDescarte?: string; // marcada para descarte
  obs?: string;
}
export type CategoriaCria = 'matriz' | 'novilha' | 'touro' | 'bezerro';
export type MotivoSaida = 'venda' | 'descarte' | 'morte' | 'desmama' | 'outro';
/** Grupo de manejo da Cria (no lugar de "lote", para não misturar com Recria/RIP/TIP/Confinamento). */
export interface Grupo {
  id?: number; gid?: string; propriedadeId: number; nome: string; tipo: TipoGrupo; piqueteId?: number | null;
  encerrado?: boolean; obs?: string; criadoEm: number;
}
export type TipoGrupo = 'matrizes' | 'paridas' | 'novilhas' | 'touros' | 'bezerros' | 'misto';
/** Estação de monta: período em que as vacas ficam com o touro ou são inseminadas. */
export interface Estacao { id?: number; gid?: string; nome: string; inicio: string; fim: string; metodo: MetodoMonta; obs?: string; criadoEm: number }
export type MetodoMonta = 'monta' | 'ia' | 'iatf' | 'ia_repasse';
/** Evento reprodutivo de uma matriz (ou novilha). */
export interface EventoReprodutivo {
  id?: number; gid?: string; matrizId: number; data: string; tipo: TipoReproducao;
  touroId?: number | null; semen?: string; estacaoId?: number | null;
  resultado?: 'prenhe' | 'vazia'; diasGestacao?: number | null; // diagnóstico
  bezerroId?: number | null; partoTipo?: 'normal' | 'assistido' | 'natimorto'; // parto
  obs?: string; criadoEm: number;
}
export type TipoReproducao = 'monta' | 'ia' | 'diagnostico' | 'parto' | 'aborto';
/** Pesagem de um animal da Cria (nascimento até a desmama, matrizes e touros). */
export interface PesoCria { id?: number; gid?: string; animalId: number; data: string; peso: number; obs?: string; criadoEm: number }
/**
 * Pacote da desmama: retrato congelado dos bezerros desmamados (versão numerada por ano).
 * Vira um lote de RIP com o peso médio ponderado.
 */
export interface Desmama {
  id?: number; gid?: string; data: string; ano: number; versao: number; grupoId?: number | null;
  loteId?: number | null; loteFemeasId?: number | null; fase: 'rip'; // desmama antiga com "recria" vira rip
  itens: { animalId: number; peso: number; sexo: 'macho' | 'femea'; idadeDias: number; destino: 'lote' | 'reposicao'; grupoId?: number | null }[]; // grupoId: de onde o bezerro saiu
  cabecas: number; kgTotal: number; pesoMedio: number; p205Medio?: number | null; obs?: string; criadoEm: number;
}
export interface PesoAnimal { animalId: number; peso: number }
export interface Pesagem {
  id?: number;
  gid?: string;
  loteId: number;
  data: string;
  tipo: 'media' | 'individual';
  pesoMedio: number;
  qtdPesada: number;
  pesos?: PesoAnimal[];
  obs?: string;
  criadoEm: number;
}

export interface Ingrediente extends IngredienteNut { id?: number; gid?: string; diasAlerta?: number; ativo?: boolean; criadoEm: number }
export interface Formula {
  id?: number;
  gid?: string;
  nome: string;
  tipo: TipoFormula;
  fase?: FaseFormula; // fase do gado: cria, rip (recria) ou tip (terminação). Fórmula antiga pode não ter.
  unidade: 'pct' | 'kg';
  modo: 'direto' | 'batida'; // direto: desconta os ingredientes no trato; batida: mistura feita antes e estocada
  consumoPctPV: number;
  itens: ItemFormula[];
  custoEstoque?: number; // R$/kg médio da mistura batida em estoque
  /** R$ pago por tonelada para alguém bater a ração (vazio = a própria fazenda bate). Entra no R$/kg. */
  maoDeObraTon?: number;
  /** Rendimento do ganho (fração: 0,6 = 60%) usado na TIP e no confinamento. Vazio = o padrão do tipo. */
  rendimentoGanho?: number;
  diasAlerta?: number;
  obs?: string;
  criadoEm: number;
}
export interface Movimento {
  id?: number;
  gid?: string;
  ingredienteId?: number; // estoque de um insumo...
  formulaId?: number; // ...ou de uma mistura batida
  data: string;
  tipo: TipoMov;
  kg: number;
  valor?: number; // R$ total (compras)
  origem: 'compra' | 'batida' | 'fornecimento' | 'ajuste';
  refId?: number;
  obs?: string;
  criadoEm: number;
}
export interface Batida {
  id?: number; gid?: string; formulaId: number; data: string; kg: number;
  /** insumos + mão de obra */
  custoTotal: number;
  itens: { ingredienteId: number; kg: number; custo: number }[];
  /** R$ pago para alguém bater a ração (vazio = a própria fazenda bateu) */
  maoDeObra?: number;
  criadoEm: number;
}
export interface Fornecimento {
  id?: number;
  gid?: string;
  loteId: number;
  formulaId: number;
  data: string;
  cabecas: number;
  pesoRef: number;
  kgPrevisto: number;
  kgFornecido: number;
  custo: number;
  criadoEm: number;
}
export interface Config { chave: string; valor: number }
export interface Lancamento {
  id?: number; gid?: string; data: string; tipo: 'despesa' | 'receita'; categoria: Categoria; descricao?: string; valor: number;
  loteId?: number | null; // vazio = custo indireto, rateado entre os lotes
  grupoId?: number | null; // custo de um grupo de manejo da Cria (entra no custo do bezerro desmamado)
  propriedadeId?: number | null; // gasto geral de uma fazenda só (rateia entre o gado dela). Vazio = de todas as fazendas
  origem?: 'manual' | 'compra_lote' | 'entrada_lote' | 'sanidade'; refId?: number; criadoEm: number;
  compraQtd?: number; compraPreco?: number; compraComissao?: number; compraFrete?: number; compraNf?: number;
}
/** propriedadeId: custo de uma fazenda só (rateia entre o gado dela). Vazio = de todas as fazendas. */
export interface CustoFixo { id?: number; gid?: string; propriedadeId?: number | null; nome: string; valorMensal: number; desde: string; ate?: string | null; criadoEm: number }
export interface Venda {
  id?: number; gid?: string; loteId: number; data: string; tipo: 'venda' | 'morte'; cabecas: number; pesoMedio?: number; modo?: 'arroba' | 'cabeca'; preco?: number;
  rendimento?: number; comissaoPct?: number; frete?: number; outros?: number; valorBruto: number; valorLiquido: number; comprador?: string; obs?: string; criadoEm: number;
}
export interface EventoSanitario {
  id?: number; gid?: string; loteId?: number | null; grupoId?: number | null; animalId?: number | null; // lote (Recria/Engorda) ou grupo/animal da Cria
  data: string; feito: boolean; tipo: TipoSanidade; produto: string; dose?: string; qtdAnimais?: number; custo?: number;
  carenciaDias?: number; repetirDias?: number; obs?: string; criadoEm: number;
}
export interface Lembrete { id?: number; gid?: string; titulo: string; mes: number; dia: number; antecedenciaDias: number; obs?: string; criadoEm: number }
/** Funcionário da fazenda. Salário + encargos (por mês) entram no custo da fazenda e da @ produzida. */
export interface Funcionario {
  id?: number; gid?: string; propriedadeId?: number | null; // fazenda onde trabalha (vazio = todas)
  nome: string; funcao: string; salario: number; encargos?: number; admissao: string; saida?: string | null;
  telefone?: string; usuarioId?: string | null; // conta do app (pessoa da equipe na nuvem); vazio = não usa o app
  obs?: string; criadoEm: number;
}

/** Anotação da ronda: o que precisa ser corrigido na fazenda, com foto e lugar (módulo/piquete). */
export interface Anotacao {
  id?: number; gid?: string; texto: string; categoria?: CategoriaAnotacao; moduloId?: number | null; piqueteId?: number | null;
  urgente?: boolean; feita?: boolean; data: string; feitaEm?: string | null;
  fotos?: { foto: string }[]; // ids das fotos (os arquivos ficam em fotosAnotacao e no Storage da nuvem)
  autor?: string; autorId?: string; feitaPor?: string; // quem anotou / quem resolveu (na nuvem, o servidor é quem preenche)
  criadoEm: number;
}
export type CategoriaAnotacao = 'cerca' | 'agua' | 'cocho' | 'pasto' | 'animal' | 'estrutura' | 'outro';
/**
 * Foto de anotação guardada no celular (não vai na cópia de segurança nem na fila de registros).
 * estado: "enviar" = ainda não subiu para a nuvem; "ok" = igual à nuvem; "apagar" = apagar da nuvem.
 */
export interface FotoLocal { id: string; dados?: ArrayBuffer; estado: 'enviar' | 'ok' | 'apagar'; em: number; erro?: string; ext?: ExtMidia } // ext vazio = foto jpg

/**
 * Registro na lixeira. Nada do que a pessoa apaga some: o registro sai da tabela dele e fica aqui até alguém restaurar.
 * pacote: o que foi apagado junto num toque (ex.: o lote com as pesagens e as vacinas).
 * dados: o registro como vai para a nuvem (referências pelo gid), para voltar certo em qualquer celular da equipe.
 * idLocal: o id que ele tinha neste celular (volta com o mesmo, se estiver livre). por: quem apagou (vem da nuvem).
 * tabela "*" (COPIA_INTEIRA): cópia inteira do celular, guardada antes de "Apagar todos os dados", de restaurar uma cópia
 * por cima ou de entrar numa fazenda da nuvem. Aí "dados" é só o resumo (SobreCopia); o conteúdo fica na tabela "copias".
 */
export interface Apagado { tabela: string; gid: string; pacote: string; dados: Record<string, unknown>; idLocal?: number; em: number; por?: string }
export const COPIA_INTEIRA = '*';
/** Por que a cópia inteira foi guardada (aparece no título dela na lixeira). */
export type MotivoCopia = 'apagar_tudo' | 'restaurar_arquivo' | 'entrar_fazenda' | 'voltar_copia';
export interface SobreCopia { motivo: MotivoCopia; fazenda?: string; resumo: Record<string, number> }
/** Conteúdo da cópia inteira: os dados, as fotos guardadas no celular e o que já estava na lixeira. */
export interface CopiaInteira { gid: string; backup: Backup; fotos: FotoLocal[]; lixeira: Apagado[] }
/** Quantas cópias inteiras ficam guardadas no celular (as mais novas). Cada uma pode ser grande, por causa das fotos. */
export const MAX_COPIAS = 3;

export const TABELAS = ['propriedades', 'modulos', 'piquetes', 'lotes', 'animais', 'pesagens', 'ingredientes', 'formulas', 'movimentos', 'batidas', 'fornecimentos', 'config', 'lancamentos', 'custosFixos', 'vendas', 'sanidade', 'lembretes', 'funcionarios', 'anotacoes', 'ocupacoes', 'ndvi',
  'grupos', 'estacoes', 'reproducao', 'pesosCria', 'desmamas', 'gtas'] as const;

export class BoiForteDB extends Dexie {
  propriedades!: Table<Propriedade, number>;
  modulos!: Table<Modulo, number>;
  piquetes!: Table<Piquete, number>;
  lotes!: Table<Lote, number>;
  animais!: Table<Animal, number>;
  pesagens!: Table<Pesagem, number>;
  ingredientes!: Table<Ingrediente, number>;
  formulas!: Table<Formula, number>;
  movimentos!: Table<Movimento, number>;
  batidas!: Table<Batida, number>;
  fornecimentos!: Table<Fornecimento, number>;
  config!: Table<Config, string>;
  lancamentos!: Table<Lancamento, number>;
  custosFixos!: Table<CustoFixo, number>;
  vendas!: Table<Venda, number>;
  sanidade!: Table<EventoSanitario, number>;
  lembretes!: Table<Lembrete, number>;
  funcionarios!: Table<Funcionario, number>;
  anotacoes!: Table<Anotacao, number>;
  ocupacoes!: Table<Ocupacao, number>;
  ndvi!: Table<Ndvi, number>;
  gtas!: Table<Gta, number>;
  fotosAnotacao!: Table<FotoLocal, string>;
  grupos!: Table<Grupo, number>;
  estacoes!: Table<Estacao, number>;
  reproducao!: Table<EventoReprodutivo, number>;
  pesosCria!: Table<PesoCria, number>;
  desmamas!: Table<Desmama, number>;
  lixeira!: Table<Apagado, [string, string]>;
  copias!: Table<CopiaInteira, string>;
  pendentes!: Table<Pendente, [string, number | string]>;
  sincEstado!: Table<{ chave: string; valor: unknown }, string>;
  sincEspera!: Table<{ tabela: string; gid: string; linha: unknown; erro?: string }, [string, string]>;

  constructor(nome = 'boiforte') {
    super(nome);
    this.version(1).stores({
      propriedades: '++id, nome',
      modulos: '++id, propriedadeId',
      piquetes: '++id, moduloId',
      lotes: '++id, propriedadeId, piqueteId, encerrado',
      animais: '++id, loteId, brinco',
      pesagens: '++id, loteId, data',
    });
    this.version(2).stores({
      lotes: '++id, propriedadeId, piqueteId, encerrado, formulaId',
      ingredientes: '++id, nome',
      formulas: '++id, tipo',
      movimentos: '++id, ingredienteId, formulaId, data, [origem+refId]',
      batidas: '++id, formulaId, data',
      fornecimentos: '++id, loteId, data, [loteId+data], formulaId',
      config: 'chave',
    });
    this.version(3).stores({
      lancamentos: '++id, data, loteId, categoria, [origem+refId]',
      custosFixos: '++id',
      vendas: '++id, loteId, data',
      sanidade: '++id, loteId, data, feito',
      lembretes: '++id',
    });
    // Etapa 4: cada registro ganha um identificador global (gid) para a nuvem, e toda gravação
    // fica anotada em "pendentes" (na mesma transação) até ser enviada.
    this.version(4).stores({
      propriedades: '++id, nome, &gid',
      modulos: '++id, propriedadeId, &gid',
      piquetes: '++id, moduloId, &gid',
      lotes: '++id, propriedadeId, piqueteId, encerrado, formulaId, &gid',
      animais: '++id, loteId, brinco, &gid',
      pesagens: '++id, loteId, data, &gid',
      ingredientes: '++id, nome, &gid',
      formulas: '++id, tipo, &gid',
      movimentos: '++id, ingredienteId, formulaId, data, [origem+refId], &gid',
      batidas: '++id, formulaId, data, &gid',
      fornecimentos: '++id, loteId, data, [loteId+data], formulaId, &gid',
      lancamentos: '++id, data, loteId, categoria, [origem+refId], &gid',
      custosFixos: '++id, &gid',
      vendas: '++id, loteId, data, &gid',
      sanidade: '++id, loteId, data, feito, &gid',
      lembretes: '++id, &gid',
      pendentes: '[tabela+chave], tabela',
      sincEstado: 'chave',
      sincEspera: '[tabela+gid]',
    }).upgrade(async (tx) => {
      (tx as Transaction & { __silencioso?: boolean }).__silencioso = true;
      for (const t of TABELAS) {
        // tabelas criadas em versões depois da 4 ainda não existem aqui (e nascem já com gid)
        if (t === 'config' || !tx.idbtrans.objectStoreNames.contains(t)) continue;
        await tx.table(t).toCollection().modify((r: { gid?: string }) => { if (!r.gid) r.gid = novoGid(); });
      }
    });
    this.version(5).stores({ funcionarios: '++id, &gid' });
    // Anotações e tarefas da ronda.
    this.version(6).stores({
      anotacoes: '++id, &gid, moduloId, piqueteId, data',
      fotosAnotacao: 'id, estado',
    });
    // Pasto: ocupação dos piquetes (entrada/saída) e NDVI do satélite.
    this.version(8).stores({
      ocupacoes: '++id, &gid, piqueteId, [tipo+ocupanteId], entrada',
      ndvi: '++id, &gid, piqueteId, data',
    });
    // 9: rastreabilidade (GTAs).
    this.version(9).stores({ gtas: '++id, &gid, propriedadeId, loteId, emissao' });
    // Lixeira: o que foi apagado fica guardado para poder voltar.
    this.version(10).stores({ lixeira: '[tabela+gid], pacote, tabela, em', copias: 'gid' });
    // Cria: grupos de manejo, estação de monta, reprodução, pesagens até a desmama e pacotes de desmama.
    // Versão 11 (e não 7): o Pasto (8) já foi publicado antes; um número menor não atualizaria os celulares que já estão na 8.
    this.version(11).stores({
      animais: '++id, loteId, brinco, &gid, grupoId, maeId',
      sanidade: '++id, loteId, data, feito, &gid, grupoId',
      lancamentos: '++id, data, loteId, categoria, [origem+refId], &gid, grupoId',
      grupos: '++id, &gid, propriedadeId, piqueteId',
      estacoes: '++id, &gid, inicio',
      reproducao: '++id, &gid, matrizId, data, estacaoId',
      pesosCria: '++id, &gid, animalId, data',
      desmamas: '++id, &gid, data',
    });
    // 12: as fases "Recria" e "Engorda a pasto" saíram (eram o mesmo que RIP e TIP). Os lotes e desmamas deste
    // celular passam para a fase equivalente, com o histórico de fases junto. Não sobe para a nuvem: lá a
    // migração 20261202150000 faz a mesma troca (e o app troca de novo o que vier antigo, em validarRegistro).
    this.version(12).stores({}).upgrade(async (tx) => {
      (tx as Transaction & { __silencioso?: boolean }).__silencioso = true;
      await tx.table('lotes').toCollection().modify((l: Record<string, unknown>) => { Object.assign(l, trocarFasesAntigas('lotes', l)); });
      await tx.table('desmamas').toCollection().modify((d: Record<string, unknown>) => { Object.assign(d, trocarFasesAntigas('desmamas', d)); });
    });
    this.use(middlewarePendentes);
    // Toda gravação passa pela validação, venha de onde vier.
    for (const t of TABELAS) {
      const tabela = this.table(t);
      tabela.hook('creating', (_pk, obj) => {
        if (t !== 'config' && !(obj as { gid?: string }).gid) (obj as { gid?: string }).gid = novoGid();
        const limpo = validarRegistro(t, obj);
        for (const k of Object.keys(obj)) if (!(k in limpo)) delete (obj as any)[k];
        Object.assign(obj, limpo);
      });
      tabela.hook('updating', (mods, _pk, obj) => {
        const junto: Record<string, unknown> = { ...(obj as object) };
        for (const [k, v] of Object.entries(mods)) { if (v === undefined) delete junto[k]; else junto[k] = v; }
        const limpo = validarRegistro(t, junto);
        const out: Record<string, unknown> = {};
        for (const k of Object.keys(mods)) out[k] = k in limpo ? limpo[k] : undefined;
        return out;
      });
    }
  }
}

// ---------- Anotação das alterações para a nuvem ----------

export function novoGid(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (c.randomUUID) return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16)); // navegadores antigos, sem randomUUID
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Alteração esperando para subir. lixeira, no "del": o pacote da lixeira (a nuvem guarda o registro apagado junto com ele),
 * ou false quando foi o próprio app que trocou um registro por outro (trocaDoApp), que não vai para a lixeira.
 * Sem lixeira (fila de antes da lixeira), a nuvem põe o que veio no mesmo envio num pacote só.
 */
export interface Pendente { tabela: string; chave: number | string; op: 'put' | 'del'; gid?: string; em: number; erro?: string; lixeira?: string | false }
// O NDVI vem só do servidor (satélite): o celular nunca manda.
export const SO_DO_SERVIDOR = new Set<string>(['ndvi']);
const SINC = new Set<string>(TABELAS.filter((t) => !SO_DO_SERVIDOR.has(t)));

/** Marca a transação atual (e as de dentro dela) para NÃO irem para a nuvem. */
function silenciosa(): boolean {
  for (let t = Dexie.currentTransaction as (Transaction & { __silencioso?: boolean; parent?: unknown }) | null; t; t = t.parent as typeof t) if (t.__silencioso) return true;
  return false;
}

/** Apagando dentro de naLixeira: tudo o que sair das tabelas vai para a lixeira com o mesmo pacote. */
interface CtxLixeira { pacote: string; em: number; apagados: { tabela: string; reg: Record<string, unknown> }[] }
type TxMarcada = Transaction & { __lixeira?: CtxLixeira; __troca?: boolean; parent?: unknown };
function lixeiraAtual(): CtxLixeira | null {
  for (let t = Dexie.currentTransaction as TxMarcada | null; t; t = t.parent as typeof t) if (t.__lixeira) return t.__lixeira;
  return null;
}
function trocaAtual(): boolean {
  for (let t = Dexie.currentTransaction as TxMarcada | null; t; t = t.parent as typeof t) if (t.__troca) return true;
  return false;
}
/**
 * O próprio app trocando um registro por outro (não é a pessoa apagando): o que sair das tabelas aqui não vai para
 * a lixeira, nem no celular nem na nuvem (a nuvem guarda os dados mesmo assim). Tudo o que a PESSOA apaga usa naLixeira.
 */
export function trocaDoApp<T>(tabelas: Table[], fn: () => Promise<T>): Promise<T> {
  return db.transaction('rw', tabelas, async (tx) => {
    (tx as TxMarcada).__troca = true;
    return fn();
  });
}

/**
 * Apaga mandando para a lixeira: tudo o que fn tirar das tabelas (o lote, as pesagens dele...) fica guardado num pacote
 * e pode voltar com restaurarPacote (src/lixeira.ts). Na nuvem, o servidor também guarda (só marca como apagado).
 * Devolve o pacote (ou null se nada foi apagado). Dentro de outra naLixeira, usa o pacote dela.
 */
export async function naLixeira(fn: () => Promise<unknown>): Promise<string | null> {
  const ja = lixeiraAtual();
  if (ja) { await fn(); return ja.pacote; }
  const ctx: CtxLixeira = { pacote: novoGid(), em: Date.now(), apagados: [] };
  await db.transaction('rw', db.tables, async (tx) => {
    (tx as Transaction & { __lixeira?: CtxLixeira }).__lixeira = ctx;
    await fn();
    if (!ctx.apagados.length) return;
    // Referências viram gid: do que continua no celular ou do que foi apagado junto (já não está na tabela).
    const gidApagado = new Map(ctx.apagados.map((a) => [`${a.tabela}:${a.reg.id}`, a.reg.gid as string]));
    const tabelas = new Set(db.tables.map((t) => t.name));
    const linhas: Apagado[] = [];
    for (const a of ctx.apagados) {
      if (typeof a.reg.gid !== 'string') continue;
      const dados = await trocarReferencias(a.tabela, a.reg, async (alvo, v) => {
        if (v == null || !alvo || typeof v !== 'number') return undefined;
        return gidApagado.get(`${alvo}:${v}`) ?? (tabelas.has(alvo) ? ((await db.table(alvo).get(v)) as { gid?: string } | undefined)?.gid : undefined);
      });
      linhas.push({ tabela: a.tabela, gid: a.reg.gid, pacote: ctx.pacote, dados, idLocal: a.reg.id as number, em: ctx.em });
    }
    await db.lixeira.bulkPut(linhas);
  });
  return ctx.apagados.length ? ctx.pacote : null;
}

/**
 * Grava sem marcar para envio (apagar o celular, aplicar o que veio da nuvem).
 * Tudo o que for feito dentro de fn, na mesma transação, fica de fora da fila.
 */
export function semAnotar<T>(tabelas: string[], fn: () => Promise<T>): Promise<T> {
  return db.transaction('rw', tabelas, async (tx) => {
    (tx as Transaction & { __silencioso?: boolean }).__silencioso = true;
    return fn();
  });
}

const middlewarePendentes: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'pendentes',
  create(down) {
    return {
      ...down,
      transaction(stores, mode, opts) {
        const junto = mode === 'readwrite' && stores.some((s) => SINC.has(s)) ? ['pendentes', 'sincEstado'].filter((s) => !stores.includes(s)) : [];
        return down.transaction(junto.length ? [...stores, ...junto] : stores, mode, opts);
      },
      table(nome) {
        const t = down.table(nome);
        if (!SINC.has(nome)) return t;
        const anotar = (trans: DBCoreTransaction, lista: Pendente[]) =>
          lista.length ? down.table('pendentes').mutate({ type: 'put', trans, values: lista }) : Promise.resolve();
        return {
          ...t,
          async mutate(req: DBCoreMutateRequest): Promise<DBCoreMutateResponse> {
            if (silenciosa()) return t.mutate(req);
            // Assinatura parada: só ver e baixar (src/bloqueio.ts). O que vem da nuvem e os ajustes do próprio app passam.
            if (assinaturaParada()) throw new Error(MSG_PARADA);
            // O consultor só olha e o vaqueiro não muda cadastro: recusa aqui, como o servidor recusaria.
            const ligada = (await down.table('sincEstado').get({ trans: req.trans, key: 'fazenda' })) as { valor?: { papel?: string } } | undefined;
            const recusa = recusaDoPapel(ligada?.valor?.papel, nome);
            if (recusa) throw new ErroValidacao(recusa);
            const em = Date.now();
            if (req.type === 'delete' || req.type === 'deleteRange') {
              let chaves: unknown[];
              if (req.type === 'delete') chaves = req.keys;
              else chaves = (await t.query({ trans: req.trans, query: { index: t.schema.primaryKey, range: req.range }, values: false })).result;
              const antes = nome === 'config' ? [] : await t.getMany({ trans: req.trans, keys: chaves });
              const lx = lixeiraAtual();
              if (lx) for (const r of antes) if (r) lx.apagados.push({ tabela: nome, reg: r as Record<string, unknown> });
              const res = await t.mutate(req);
              await anotar(req.trans, chaves.map((k, i) => ({
                tabela: nome, chave: k as number | string, op: 'del', gid: nome === 'config' ? String(k) : (antes[i] as { gid?: string } | undefined)?.gid, em,
                ...(lx ? { lixeira: lx.pacote } : trocaAtual() ? { lixeira: false as const } : {}),
              })));
              return res;
            }
            const res = await t.mutate(req);
            const chaves = (res.results ?? []).filter((_, i) => !res.failures?.[i]);
            await anotar(req.trans, chaves.map((k) => ({ tabela: nome, chave: k as number | string, op: 'put', em })));
            return res;
          },
        };
      },
    };
  },
};

/**
 * Modo exemplo (src/exemplo.ts): a fazenda de exemplo fica num banco SEPARADO, para nunca misturar com os dados
 * de verdade (que ficam em "boiforte") nem ir para a nuvem. O app escolhe o banco uma vez, ao abrir;
 * entrar e sair do exemplo recarregam a página.
 */
export const BANCO_EXEMPLO = 'boiforte-exemplo';
/** Chave no localStorage: "1" = o app abre no exemplo. */
export const CHAVE_MODO_EXEMPLO = 'boiforte-modo-exemplo';
function lerModoExemplo(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(CHAVE_MODO_EXEMPLO) === '1'; } catch { return false; }
}
/** Esta página abriu no exemplo? (fixo até recarregar, igual ao banco aberto) */
export const MODO_EXEMPLO = lerModoExemplo();

export let db = new BoiForteDB(MODO_EXEMPLO ? BANCO_EXEMPLO : 'boiforte');
/** Só para testes: troca o banco por outro isolado. */
export function usarBanco(novo: BoiForteDB) { db = novo; }


// ---------- Regras de negócio ----------

/** Cria o lote e, se informado, registra a pesagem de entrada. */
export async function criarLote(dados: Omit<Lote, 'id' | 'criadoEm'>, pesoEntrada?: number | null): Promise<number> {
  return db.transaction('rw', db.lotes, db.pesagens, async () => {
    const id = await db.lotes.add({ ...dados, criadoEm: Date.now() });
    if (pesoEntrada && pesoEntrada > 0) {
      await db.pesagens.add({ loteId: id, data: dados.dataEntrada, tipo: 'media', pesoMedio: pesoEntrada, qtdPesada: dados.qtdCabecas, obs: 'Entrada', criadoEm: Date.now() });
    }
    return id;
  });
}

/** Registra pesagem individual: cria os animais que ainda não existem pelo brinco. */
export async function registrarPesagemIndividual(loteId: number, data: string, itens: { brinco: string; peso: number }[], obs?: string): Promise<number> {
  const validos = itens.filter((i) => i.brinco.trim() && i.peso > 0);
  if (!validos.length) throw new Error('Informe ao menos um animal com peso.');
  return db.transaction('rw', db.animais, db.pesagens, db.lotes, db.vendas, async () => {
    const existentes = await db.animais.where('loteId').equals(loteId).toArray();
    // Brinco usado duas vezes no lote (o primeiro já saiu): vale o que está no lote.
    const porBrinco = new Map([...existentes].sort((a, b) => Number(estaNoLote(a)) - Number(estaNoLote(b))).map((a) => [a.brinco.trim().toUpperCase(), a]));
    let novos = 0;
    const pesos: PesoAnimal[] = [];
    for (const it of validos) {
      const chave = it.brinco.trim().toUpperCase();
      let a = porBrinco.get(chave);
      if (!a) {
        const id = await db.animais.add({ loteId, brinco: it.brinco.trim(), ativo: true, criadoEm: Date.now() });
        a = { id, loteId, brinco: it.brinco.trim(), ativo: true, criadoEm: Date.now() };
        porBrinco.set(chave, a);
        novos++;
      } else if (a.saida && data > a.saida) {
        // Foi marcado como saído por engano: se subiu na balança depois disso, está no lote. As cabeças não mudam
        // (na saída valeu o número de cabeças, não o brinco).
        await db.animais.update(a.id!, { ativo: true, saida: null, motivoSaida: undefined });
        a.saida = null; a.ativo = true;
      }
      const ja = pesos.findIndex((p) => p.animalId === a!.id);
      if (ja >= 0) pesos[ja].peso = it.peso; // brinco repetido: vale o último
      else pesos.push({ animalId: a.id!, peso: it.peso });
    }
    const pesoMedio = media(pesos.map((p) => p.peso))!;
    const id = await db.pesagens.add({ loteId, data, tipo: 'individual', pesoMedio, qtdPesada: pesos.length, pesos, obs, criadoEm: Date.now() });
    const lote = await db.lotes.get(loteId);
    if (lote?.controle === 'individual') {
      const cadastrados = existentes.filter((a) => estaNoLote(a)).map((a) => a.criadoEm);
      const qtd = cabecasComBrincosNovos(lote, cadastrados, novos, await sairamSemBrinco(loteId, existentes));
      if (qtd > lote.qtdCabecas) await db.lotes.update(loteId, { qtdCabecas: qtd });
    }
    return id;
  });
}

/** Cabeças vendidas ou mortas do lote sem dizer quais brincos (os brincos marcados como saídos não contam aqui). */
export async function sairamSemBrinco(loteId: number, animais: Pick<Animal, 'ativo' | 'saida'>[]): Promise<number> {
  const cabecas = (await db.vendas.where('loteId').equals(loteId).toArray()).reduce((t, v) => t + v.cabecas, 0);
  return Math.max(0, cabecas - animais.filter((a) => !estaNoLote(a)).length);
}

// os pontos da curva moram num arquivo sem banco, para o servidor (resumo do WhatsApp) fazer a mesma conta
export { pontosDoLote, saltoDaEntrada } from './pontos';

export function pontosDoAnimal(pesagens: Pesagem[], animalId: number): PontoPeso[] {
  const out: PontoPeso[] = [];
  for (const p of pesagens) {
    const pa = p.pesos?.find((x) => x.animalId === animalId);
    if (pa) out.push({ data: p.data, peso: pa.peso });
  }
  return ordenar(out);
}

// Tudo o que a pessoa apaga vai para a lixeira (naLixeira) e pode voltar. Cada função devolve o pacote da lixeira,
// que a tela usa no botão "Desfazer".

/** Apaga o lote com tudo o que é dele: pesagens, animais, trato, vendas, vacinas, lançamentos e entradas em piquetes. */
export async function excluirLote(id: number) {
  return naLixeira(async () => {
    await db.ocupacoes.where('[tipo+ocupanteId]').equals(['lote', id]).delete();
    // A GTA é documento oficial: fica guardada, só perde o lote.
    await db.gtas.where('loteId').equals(id).modify({ loteId: null });
    await db.lancamentos.where('loteId').equals(id).delete();
    await db.vendas.where('loteId').equals(id).delete();
    await db.sanidade.where('loteId').equals(id).delete();
    const fs = await db.fornecimentos.where('loteId').equals(id).primaryKeys();
    for (const f of fs) await db.movimentos.where('[origem+refId]').equals(['fornecimento', f]).delete();
    await db.fornecimentos.where('loteId').equals(id).delete();
    await db.pesagens.where('loteId').equals(id).delete();
    // Animal que veio da Cria (desmama) traz os pesos e a reprodução dele: vão junto, senão ficam sem dono no banco.
    const animais = await db.animais.where('loteId').equals(id).primaryKeys();
    await db.reproducao.where('matrizId').anyOf(animais).delete();
    await db.pesosCria.where('animalId').anyOf(animais).delete();
    await db.animais.bulkDelete(animais);
    await db.lotes.delete(id);
  });
}

/** Apaga piquetes com o histórico de ocupação e o NDVI deles; lote que estava lá fica sem piquete. */
export async function excluirPiquetes(ids: number[]) {
  if (!ids.length) return null;
  return naLixeira(async () => {
    await db.lotes.where('piqueteId').anyOf(ids).modify({ piqueteId: null });
    await db.grupos.where('piqueteId').anyOf(ids).modify({ piqueteId: null });
    await db.ocupacoes.where('piqueteId').anyOf(ids).delete();
    // O NDVI só vem do satélite: some daqui e, na nuvem, fica guardado e volta junto com o piquete.
    await db.ndvi.where('piqueteId').anyOf(ids).delete();
    await db.piquetes.bulkDelete(ids);
  });
}

/** Apaga o módulo com os piquetes dele. */
export async function excluirModulo(id: number) {
  return naLixeira(async () => {
    await excluirPiquetes(await db.piquetes.where('moduloId').equals(id).primaryKeys());
    await db.modulos.delete(id);
  });
}

/** Cria: apaga o grupo de manejo com os animais e tudo o que é deles (reprodução, pesagens, vacinas, lançamentos, desmamas). */
export async function excluirGrupoInteiro(g: number) {
  return naLixeira(async () => {
    const animais = await db.animais.where('grupoId').equals(g).primaryKeys();
    await db.reproducao.where('matrizId').anyOf(animais).delete();
    await db.pesosCria.where('animalId').anyOf(animais).delete();
    await db.sanidade.filter((e) => e.grupoId === g || (e.animalId != null && animais.includes(e.animalId))).delete();
    await db.lancamentos.where('grupoId').equals(g).delete();
    await db.ocupacoes.where('[tipo+ocupanteId]').equals(['grupo', g]).delete();
    await db.desmamas.filter((d) => d.grupoId === g).delete();
    await db.animais.bulkDelete(animais);
    await db.grupos.delete(g);
  });
}

export async function excluirPropriedade(id: number) {
  return naLixeira(async () => {
    // Os lotes saem antes dos piquetes: assim cada lote vai para a lixeira ainda com o piquete onde estava
    // e, se a fazenda voltar, volta para o mesmo lugar.
    for (const l of await db.lotes.where('propriedadeId').equals(id).primaryKeys()) await excluirLote(l);
    // Cria: grupos de manejo com os animais e tudo o que é deles.
    for (const g of await db.grupos.where('propriedadeId').equals(id).primaryKeys()) await excluirGrupoInteiro(g);
    for (const m of await db.modulos.where('propriedadeId').equals(id).primaryKeys()) await excluirModulo(m);
    await db.gtas.where('propriedadeId').equals(id).delete();
    // Gastos gerais, custos fixos e funcionários só desta fazenda (os de todas as fazendas ficam).
    for (const t of [db.lancamentos, db.custosFixos, db.funcionarios]) await t.filter((r: { propriedadeId?: number | null }) => r.propriedadeId === id).delete();
    await db.propriedades.delete(id);
  });
}

/** Apaga um registro sozinho (pesagem, lançamento, custo fixo, lembrete, funcionário...), mandando para a lixeira. */
export async function excluirRegistro(tabela: (typeof TABELAS)[number], id: number) {
  return naLixeira(() => db.table(tabela).delete(id));
}

// ---------- Cópia de segurança ----------

// app: 'BoiForte' é a marca interna do arquivo de cópia. Fica com o nome antigo de propósito (o app virou BoiForteApp):
// assim as cópias feitas antes da troca de nome continuam abrindo.
export interface Backup { app: 'BoiForte'; versao: 1 | 2; geradoEm: string; dados: Record<string, unknown[]> }

export async function exportarBackup(): Promise<Backup> {
  const dados: Record<string, unknown[]> = {};
  for (const t of TABELAS) dados[t] = await db.table(t).toArray();
  return { app: 'BoiForte', versao: 2, geradoEm: new Date().toISOString(), dados };
}

/** Lê o texto de um arquivo de cópia com limite de tamanho. */
export function lerArquivoBackup(texto: string): unknown {
  if (texto.length > MAX_BACKUP_BYTES) throw new ErroValidacao('Arquivo grande demais para ser uma cópia do BoiForteApp.');
  try { return JSON.parse(texto); } catch { throw new ErroValidacao('Este arquivo não é uma cópia do BoiForteApp.'); }
}

/**
 * Restaura uma cópia. Cada linha passa pela validação do banco; se qualquer linha
 * for inválida, nada é alterado (a transação inteira é desfeita).
 */
export async function importarBackup(b: unknown): Promise<void> {
  const bk = b as Backup;
  if (!bk || typeof bk !== 'object' || bk.app !== 'BoiForte' || !bk.dados || typeof bk.dados !== 'object') throw new ErroValidacao('Este arquivo não é uma cópia do BoiForteApp.');
  if (bk.versao !== 1 && bk.versao !== 2) throw new ErroValidacao('Cópia feita por uma versão desconhecida do BoiForteApp.');
  for (const t of TABELAS) {
    const linhas = bk.dados[t];
    if (linhas !== undefined && !Array.isArray(linhas)) throw new ErroValidacao('Cópia corrompida.');
    if (Array.isArray(linhas) && linhas.length > MAX_LINHAS_TABELA) throw new ErroValidacao('Cópia com registros demais.');
  }
  await db.transaction('rw', TABELAS.map((t) => db.table(t)), async () => {
    for (const t of TABELAS) {
      await db.table(t).clear();
      const linhas = bk.dados[t];
      if (Array.isArray(linhas) && linhas.length) await db.table(t).bulkAdd(linhas.map((l) => (l && typeof l === 'object' ? { ...l } : l)));
    }
  });
}

// ---------- Cópia inteira na lixeira ----------

/**
 * Guarda na lixeira uma cópia inteira do celular (dados, fotos e o que já estava na lixeira), antes de apagar tudo,
 * de restaurar uma cópia por cima ou de entrar numa fazenda da nuvem. Fica só neste celular (as MAX_COPIAS mais novas)
 * e volta com voltarCopiaInteira (src/lixeira.ts). Devolve null se o celular estava vazio.
 */
export async function guardarCopiaInteira(motivo: MotivoCopia, fazenda?: string): Promise<string | null> {
  return db.transaction('rw', [...TABELAS.map((t) => db.table(t)), db.fotosAnotacao, db.lixeira, db.copias], async () => {
    const backup = await exportarBackup();
    const lixeira = await db.lixeira.where('tabela').notEqual(COPIA_INTEIRA).toArray();
    const resumo: Record<string, number> = {};
    for (const t of TABELAS) if (t !== 'config' && t !== 'ndvi' && backup.dados[t].length) resumo[t] = backup.dados[t].length;
    if (!Object.keys(resumo).length && !lixeira.length) return null;
    const fotos = await db.fotosAnotacao.filter((f) => !!f.dados).toArray();
    const gid = novoGid();
    const sobre: SobreCopia = { motivo, resumo, ...(fazenda ? { fazenda } : {}) };
    await db.copias.put({ gid, backup, fotos, lixeira });
    await db.lixeira.put({ tabela: COPIA_INTEIRA, gid, pacote: gid, dados: sobre as unknown as Record<string, unknown>, em: Date.now() });
    const velhas = (await db.lixeira.where('tabela').equals(COPIA_INTEIRA).toArray()).sort((a, b) => b.em - a.em).slice(MAX_COPIAS);
    for (const v of velhas) { await db.lixeira.delete([v.tabela, v.gid]); await db.copias.delete(v.gid); }
    return gid;
  });
}

// ---------- Nutrição, estoque e fornecimento ----------

/** Coloca os ingredientes de partida na primeira vez que o produtor abre a nutrição. */
export async function garantirIngredientesPadrao() {
  await db.transaction('rw', db.ingredientes, db.config, async () => {
    const feito = await db.config.get('ingredientesPadrao');
    if (feito) return;
    if ((await db.ingredientes.count()) === 0) {
      await db.ingredientes.bulkAdd(INGREDIENTES_PADRAO.map((i) => ({ ...i, ativo: true, diasAlerta: 7, criadoEm: Date.now() })));
    }
    await db.config.put({ chave: 'ingredientesPadrao', valor: 1 });
  });
}

export const CONFIG_PADRAO = { precoArroba: 320, rendimento: 0.5 } as const;
export async function lerConfig(): Promise<{ precoArroba: number; rendimento: number }> {
  const [a, r] = await Promise.all([db.config.get('precoArroba'), db.config.get('rendimento')]);
  return { precoArroba: a?.valor ?? CONFIG_PADRAO.precoArroba, rendimento: r?.valor ?? CONFIG_PADRAO.rendimento };
}

export async function saldoIngrediente(id: number) {
  return saldo(await db.movimentos.where('ingredienteId').equals(id).toArray());
}
export async function saldoMistura(formulaId: number) {
  return saldo(await db.movimentos.where('formulaId').equals(formulaId).toArray());
}

/** Compra de insumo: entra no estoque e atualiza o preço médio. */
export async function comprarInsumo(ingredienteId: number, data: string, kg: number, valorTotal: number, obs?: string) {
  if (!(kg > 0)) throw new ErroValidacao('Informe a quantidade comprada em kg.');
  if (!(valorTotal >= 0)) throw new ErroValidacao('Informe o valor pago.');
  return db.transaction('rw', db.ingredientes, db.movimentos, async () => {
    const ing = await db.ingredientes.get(ingredienteId);
    if (!ing) throw new ErroValidacao('Insumo não encontrado.');
    const s = await saldoIngrediente(ingredienteId);
    const novoPreco = precoMedioAposCompra(s, ing.preco, kg, valorTotal / kg);
    await db.ingredientes.update(ingredienteId, { preco: Math.round(novoPreco * 10000) / 10000 });
    return db.movimentos.add({ ingredienteId, data, tipo: 'entrada', kg, valor: valorTotal, origem: 'compra', obs, criadoEm: Date.now() });
  });
}

export async function ajustarEstoque(alvo: { ingredienteId?: number; formulaId?: number }, data: string, kgContado: number) {
  return db.transaction('rw', db.movimentos, async () => {
    const atual = alvo.ingredienteId ? await saldoIngrediente(alvo.ingredienteId) : await saldoMistura(alvo.formulaId!);
    const dif = kgContado - atual;
    if (Math.abs(dif) < 1e-9) return null;
    return db.movimentos.add({ ...alvo, data, tipo: 'ajuste', kg: dif, origem: 'ajuste', obs: `Contagem: ${kgContado} kg`, criadoEm: Date.now() });
  });
}

async function ingredientesDaFormula(f: Formula): Promise<Ingrediente[]> {
  const ids = [...new Set(f.itens.map((i) => i.ingredienteId))];
  const ings = await db.ingredientes.bulkGet(ids);
  return ings.filter((x): x is Ingrediente => !!x);
}

/** Texto que marca as compras feitas pela "Entrada pela fórmula" (o desfazer acha e tira junto). */
export const OBS_ENTRADA_FORMULA = 'Entrada pela fórmula';

/**
 * Bate a mistura dentro de uma transação já aberta: tira os ingredientes do estoque, põe a mistura no estoque
 * e refaz o R$/kg da ração (preço médio). `precoPago` = insumos comprados agora (vale o preço pago, não o do cadastro).
 */
async function baterMistura(f: Formula, data: string, kg: number, criadoEm: number, precoPago = new Map<number, number>(), maoDeObra = 0) {
  if (!Number.isFinite(maoDeObra) || maoDeObra < 0 || maoDeObra > 100_000_000) throw new ErroValidacao('Valor da mão de obra inválido.');
  const mo = Math.round(maoDeObra * 100) / 100;
  const ings = await ingredientesDaFormula(f);
  const r = calcularFormula(f.itens, ings);
  if (r.ingredientesFaltando.length) throw new ErroValidacao('A fórmula tem ingrediente que não existe mais.');
  if (!r.inclusao.length) throw new ErroValidacao('A fórmula não tem ingredientes.');
  const precos = new Map(ings.map((i) => [i.id!, i.preco]));
  const itens = r.inclusao.map((i) => {
    const kgI = (i.pct / 100) * kg;
    const preco = precoPago.get(i.ingredienteId) ?? precos.get(i.ingredienteId) ?? 0;
    return { ingredienteId: i.ingredienteId, kg: kgI, custo: kgI * preco };
  });
  const custoTotal = itens.reduce((s, i) => s + i.custo, 0) + mo;
  const batidaId = await db.batidas.add({ formulaId: f.id!, data, kg, custoTotal, itens, ...(mo > 0 ? { maoDeObra: mo } : {}), criadoEm });
  for (const i of itens) await db.movimentos.add({ ingredienteId: i.ingredienteId, data, tipo: 'saida', kg: i.kg, origem: 'batida', refId: batidaId, criadoEm });
  const s = await saldoMistura(f.id!);
  const novoCusto = precoMedioAposCompra(s, f.custoEstoque ?? r.custoKg, kg, custoTotal / kg);
  await db.movimentos.add({ formulaId: f.id!, data, tipo: 'entrada', kg, valor: custoTotal, origem: 'batida', refId: batidaId, criadoEm });
  await db.formulas.update(f.id!, { custoEstoque: Math.round(novoCusto * 10000) / 10000 });
  return { batidaId, custoTotal, custoKg: custoTotal / kg, custoEstoque: novoCusto };
}

/** Bate X kg de uma mistura com o que já tem no depósito: tira os ingredientes do estoque e põe a mistura no estoque. */
export async function registrarBatida(formulaId: number, data: string, kg: number, maoDeObra = 0) {
  if (!(kg > 0)) throw new ErroValidacao('Informe quantos kg foram batidos.');
  return db.transaction('rw', [db.formulas, db.ingredientes, db.movimentos, db.batidas], async () => {
    const f = await db.formulas.get(formulaId);
    if (!f) throw new ErroValidacao('Fórmula não encontrada.');
    return (await baterMistura(f, data, kg, Date.now(), undefined, maoDeObra)).batidaId;
  });
}

/** Insumo da fórmula na "Entrada pela fórmula": comprado agora (com o preço pago) ou tirado do que já tinha no depósito. */
export interface InsumoDaEntrada { ingredienteId: number; comprado: boolean; precoKg?: number | null }

/**
 * Entrada pela fórmula: a pessoa diz quantos kg de ração fez e quanto pagou em cada insumo.
 * Numa vez só: entra a compra de cada insumo (e o preço dele vira o que foi pago), os insumos saem para a
 * mistura e a ração pronta entra no estoque com o R$/kg refeito. O estoque que conta passa a ser o da ração.
 * A fórmula que era "direto no cocho" vira "bato antes", senão o trato tiraria os insumos de novo.
 */
export async function entradaPelaFormula(formulaId: number, data: string, kg: number, insumos: InsumoDaEntrada[], maoDeObra = 0) {
  if (!(kg > 0) || kg > 10_000_000) throw new ErroValidacao('Informe quantos kg de ração foram feitos.');
  return db.transaction('rw', [db.formulas, db.ingredientes, db.movimentos, db.batidas], async () => {
    const f = await db.formulas.get(formulaId);
    if (!f) throw new ErroValidacao('Fórmula não encontrada.');
    const ings = await ingredientesDaFormula(f);
    const r = calcularFormula(f.itens, ings);
    if (r.ingredientesFaltando.length) throw new ErroValidacao('A fórmula tem ingrediente que não existe mais.');
    const criadoEm = Date.now();
    const precoPago = new Map<number, number>();
    for (const i of r.inclusao) {
      const pedido = insumos.find((x) => x.ingredienteId === i.ingredienteId);
      if (!pedido?.comprado) continue;
      const ing = ings.find((x) => x.id === i.ingredienteId)!;
      const preco = pedido.precoKg;
      if (preco == null || !Number.isFinite(preco) || preco < 0 || preco > 100_000) throw new ErroValidacao(`Informe o preço por kg de ${ing.nome}.`);
      const kgI = (i.pct / 100) * kg;
      if (!(kgI > 0)) continue;
      precoPago.set(i.ingredienteId, preco);
      await db.movimentos.add({ ingredienteId: i.ingredienteId, data, tipo: 'entrada', kg: kgI, valor: Math.round(kgI * preco * 100) / 100, origem: 'compra', obs: `${OBS_ENTRADA_FORMULA} ${f.nome}`.slice(0, 300), criadoEm });
      // O preço do insumo passa a ser o último que foi pago: é o que vale para montar e simular as próximas fórmulas.
      await db.ingredientes.update(i.ingredienteId, { preco: Math.round(preco * 10000) / 10000 });
    }
    const virouBatida = f.modo !== 'batida';
    if (virouBatida) await db.formulas.update(f.id!, { modo: 'batida' });
    const res = await baterMistura({ ...f, modo: 'batida' }, data, kg, criadoEm, precoPago, maoDeObra);
    return { ...res, virouBatida };
  });
}

/** Refaz o R$/kg da ração em estoque a partir das entradas e saídas (usado depois de desfazer ou voltar uma batida). */
export async function recalcularCustoMistura(formulaId: number) {
  const f = await db.formulas.get(formulaId);
  if (!f) return;
  const custo = custoMedioEstoque(await db.movimentos.where('formulaId').equals(formulaId).toArray());
  if (custo == null) { if (f.custoEstoque != null) await db.formulas.update(formulaId, { custoEstoque: undefined }); return; }
  const novo = Math.round(custo * 10000) / 10000;
  if (novo !== f.custoEstoque) await db.formulas.update(formulaId, { custoEstoque: novo });
}

/** Desfaz a batida (ou a entrada pela fórmula, com as compras que vieram junto). O R$/kg da ração é refeito. */
export async function desfazerBatida(batidaId: number) {
  return naLixeira(async () => {
    const b = await db.batidas.get(batidaId);
    await db.movimentos.where('[origem+refId]').equals(['batida', batidaId]).delete();
    if (b) {
      const ids = new Set(b.itens.map((i) => i.ingredienteId));
      await db.movimentos.where('ingredienteId').anyOf([...ids])
        .filter((m) => m.origem === 'compra' && m.criadoEm === b.criadoEm && (m.obs ?? '').startsWith(OBS_ENTRADA_FORMULA))
        .delete();
    }
    await db.batidas.delete(batidaId);
    if (b) await recalcularCustoMistura(b.formulaId);
  });
}
export interface DadosFornecimento { loteId: number; /** dieta do dia; sem ela, a do lote hoje */ formulaId?: number; data: string; kgFornecido: number; kgPrevisto: number; cabecas: number; pesoRef: number }

export async function registrarFornecimento(dados: DadosFornecimento) {
  if (!(dados.kgFornecido >= 0)) throw new ErroValidacao('Quantidade fornecida inválida.');
  return db.transaction('rw', [db.lotes, db.formulas, db.ingredientes, db.movimentos, db.fornecimentos], () => fornecer(dados));
}

/** Marca o trato (dentro de uma transação já aberta): grava o fornecimento, tira do estoque e calcula o custo. */
async function fornecer(dados: DadosFornecimento): Promise<number> {
  const lote = await db.lotes.get(dados.loteId);
  if (!lote) throw new ErroValidacao('Lote não encontrado.');
  const formulaId = dados.formulaId ?? lote.formulaId; // a dieta do dia (antes de mudar de fase era outra)
  if (!formulaId) throw new ErroValidacao('Este lote não tem dieta definida.');
  const f = await db.formulas.get(formulaId);
  if (!f) throw new ErroValidacao('A dieta deste lote foi apagada.');
  const ja = await db.fornecimentos.where('[loteId+data]').equals([dados.loteId, dados.data]).first();
  if (ja) throw new ErroValidacao('O trato deste lote já foi marcado neste dia.');
  const ings = await ingredientesDaFormula(f);
  const r = calcularFormula(f.itens, ings);
  let custo: number;
  const fid = await db.fornecimentos.add({ ...dados, formulaId: f.id!, custo: 0, criadoEm: Date.now() });
  if (f.modo === 'batida') {
    custo = dados.kgFornecido * custoKgDaFormula(f, r);
    await db.movimentos.add({ formulaId: f.id!, data: dados.data, tipo: 'saida', kg: dados.kgFornecido, origem: 'fornecimento', refId: fid, criadoEm: Date.now() });
  } else {
    const precos = new Map(ings.map((i) => [i.id!, i.preco]));
    custo = dados.kgFornecido * maoDeObraKg(f.maoDeObraTon); // mão de obra de bater, se a fórmula tiver
    for (const i of r.inclusao) {
      const kgI = (i.pct / 100) * dados.kgFornecido;
      custo += kgI * (precos.get(i.ingredienteId) ?? 0);
      await db.movimentos.add({ ingredienteId: i.ingredienteId, data: dados.data, tipo: 'saida', kg: kgI, origem: 'fornecimento', refId: fid, criadoEm: Date.now() });
    }
  }
  await db.fornecimentos.update(fid, { custo: Math.round(custo * 100) / 100 });
  return fid;
}

/**
 * Marca de uma vez vários tratos em aberto como fornecidos (cada um com a quantidade da conta do app).
 * Tudo numa gravação só: ou entram todos, ou nenhum. O que já foi marcado (por outro celular, por exemplo) é pulado.
 * Devolve os ids dos tratos marcados, para poder desfazer.
 */
export async function registrarFornecimentos(lista: DadosFornecimento[]): Promise<{ marcados: number[]; pulados: number }> {
  if (lista.length > 5000) throw new ErroValidacao('Tratos demais de uma vez. Escolha menos dias.');
  for (const d of lista) if (!(d.kgFornecido >= 0)) throw new ErroValidacao('Quantidade fornecida inválida.');
  return db.transaction('rw', [db.lotes, db.formulas, db.ingredientes, db.movimentos, db.fornecimentos], async () => {
    const marcados: number[] = [];
    let pulados = 0;
    for (const d of lista) {
      if (await db.fornecimentos.where('[loteId+data]').equals([d.loteId, d.data]).first()) { pulados++; continue; }
      marcados.push(await fornecer(d));
    }
    return { marcados, pulados };
  });
}

/** Desfaz vários tratos marcados juntos (o estoque volta). Vão para a lixeira num pacote só. */
export async function desfazerFornecimentos(ids: number[]) {
  return naLixeira(async () => {
    for (const id of ids) {
      await db.movimentos.where('[origem+refId]').equals(['fornecimento', id]).delete();
      await db.fornecimentos.delete(id);
    }
  });
}

/** Desmarca o trato do dia (o estoque volta). O trato desmarcado fica na lixeira. */
export async function desfazerFornecimento(fornecimentoId: number) {
  return naLixeira(async () => {
    await db.movimentos.where('[origem+refId]').equals(['fornecimento', fornecimentoId]).delete();
    await db.fornecimentos.delete(fornecimentoId);
  });
}

/**
 * Salva a fórmula e, junto, o preço novo dos insumos que a pessoa mudou na tela da fórmula (pedido do Luiz:
 * ao montar a fórmula, já atualizar o preço dos insumos para o R$/kg da ração sair certo).
 * O preço novo vale para as próximas contas e para as outras fórmulas com o mesmo insumo. O estoque de ração já
 * batida não muda (foi feito com o que se pagou antes). Tudo junto: ou grava tudo, ou nada.
 */
export async function salvarFormulaComPrecos(id: number | null, dados: Omit<Formula, 'id' | 'gid' | 'criadoEm'>, precos: { ingredienteId: number; preco: number }[] = []): Promise<number> {
  for (const p of precos) if (!Number.isFinite(p.preco) || p.preco < 0 || p.preco > 100_000) throw new ErroValidacao('Preço do insumo inválido.');
  return db.transaction('rw', [db.formulas, db.ingredientes], async () => {
    for (const p of precos) {
      const g = await db.ingredientes.get(p.ingredienteId);
      if (!g) throw new ErroValidacao('Um dos insumos não existe mais. Atualize a tela.');
      const novo = Math.round(p.preco * 10000) / 10000;
      if (novo !== g.preco) await db.ingredientes.update(p.ingredienteId, { preco: novo });
    }
    if (id != null) {
      if (!(await db.formulas.get(id))) throw new ErroValidacao('Fórmula não encontrada.');
      await db.formulas.update(id, { ...dados, maoDeObraTon: dados.maoDeObraTon, rendimentoGanho: dados.rendimentoGanho }); // sem mão de obra / RG: apaga o antigo
      return id;
    }
    return (await db.formulas.add({ ...dados, criadoEm: Date.now() })) as number;
  });
}

export async function excluirFormula(id: number) {
  const emUso = await db.lotes.where('formulaId').equals(id).count();
  if (emUso) throw new ErroValidacao(`Esta fórmula é a dieta de ${emUso} lote(s). Troque a dieta deles antes de apagar.`);
  return naLixeira(() => db.formulas.delete(id));
}

export async function excluirIngrediente(id: number) {
  const fs = await db.formulas.toArray();
  const usado = fs.filter((f) => f.itens.some((i) => i.ingredienteId === id));
  if (usado.length) throw new ErroValidacao(`Este ingrediente está em ${usado.length} fórmula(s): ${usado.map((f) => f.nome).join(', ')}.`);
  return naLixeira(async () => {
    await db.movimentos.where('ingredienteId').equals(id).delete();
    await db.ingredientes.delete(id);
  });
}

// ---------- Financeiro ----------

export const CONFIG_FIN_PADRAO = { oportunidadeMes: 0.01, comissaoVenda: 0.02 } as const;
export async function lerConfigFin() {
  const [o, c] = await Promise.all([db.config.get('oportunidadeMes'), db.config.get('comissaoVenda')]);
  return { oportunidadeMes: o?.valor ?? CONFIG_FIN_PADRAO.oportunidadeMes, comissaoVenda: c?.valor ?? CONFIG_FIN_PADRAO.comissaoVenda };
}

/** Cabeças com que o lote começou: as de hoje + as que saíram − as que foram acrescentadas depois. */
export function cabecasDoComeco(lote: Pick<Lote, 'qtdCabecas' | 'entradas'>, saidas: { cabecas: number }[]): number {
  return Math.max(0, lote.qtdCabecas + saidas.reduce((t, v) => t + v.cabecas, 0) - (lote.entradas ?? []).reduce((t, e) => t + e.cabecas, 0));
}

/** Lança a compra do lote com a fórmula da planilha (comissão, frete e NF/GTA). */
export async function registrarCompraLote(loteId: number, d: { data: string; precoCab: number; comissaoPct: number; frete: number; nfGta: number }) {
  if (!(d.precoCab > 0)) throw new ErroValidacao('Informe o preço pago por cabeça.');
  return db.transaction('rw', db.lotes, db.lancamentos, db.vendas, async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) throw new ErroValidacao('Lote não encontrado.');
    const vendidas = await db.vendas.where('loteId').equals(loteId).toArray();
    // só as cabeças do começo do lote: os animais acrescentados depois têm a compra deles (src/entradas.ts)
    const qtd = cabecasDoComeco(lote, vendidas);
    const valor = custoCompra(qtd, d.precoCab, d.comissaoPct, d.frete, d.nfGta);
    const desc = `${qtd} cab × R$ ${d.precoCab.toLocaleString('pt-BR')} + ${(d.comissaoPct * 100).toLocaleString('pt-BR')}% comissão + frete + NF/GTA`;
    const novo = {
      data: d.data, tipo: 'despesa' as const, categoria: 'compra_animais' as const, descricao: desc, valor: Math.round(valor * 100) / 100, loteId,
      origem: 'compra_lote' as const, refId: loteId, compraQtd: qtd, compraPreco: d.precoCab, compraComissao: d.comissaoPct, compraFrete: d.frete, compraNf: d.nfGta,
    };
    // Refazer a compra atualiza o mesmo lançamento (não apaga: não vai para a lixeira).
    const [atual, ...sobra] = await db.lancamentos.where('[origem+refId]').equals(['compra_lote', loteId]).toArray();
    if (sobra.length) await trocaDoApp([db.lancamentos], () => db.lancamentos.bulkDelete(sobra.map((x) => x.id!)));
    if (atual) { await db.lancamentos.update(atual.id!, novo); return atual.id!; }
    return db.lancamentos.add({ ...novo, criadoEm: Date.now() });
  });
}

// ---------- Piquete de quem encerra ou reabre ----------

/** O lote (ou grupo) foi embora ou encerrou: a entrada aberta dele no piquete fecha nesse dia, e o capim começa a descansar. */
export async function fecharOcupacao(tipo: Ocupacao['tipo'], ocupanteId: number, data: string): Promise<void> {
  const aberta = await db.ocupacoes.where('[tipo+ocupanteId]').equals([tipo, ocupanteId]).filter((o) => !o.saida).first();
  if (aberta) await db.ocupacoes.update(aberta.id!, { saida: data > aberta.entrada ? data : aberta.entrada });
}

/**
 * O lote (ou grupo) encerrado vai reabrir: volta para o piquete onde estava, com a entrada dele aberta de novo. Se outro
 * gado já passou por lá, fica sem piquete (um piquete recebe um lote ou grupo por vez; o servidor confere igual).
 */
export async function piqueteAoReabrir(tipo: Ocupacao['tipo'], quem: { id?: number; encerrado?: boolean; piqueteId?: number | null }): Promise<{ piqueteId?: null }> {
  if (!quem.encerrado || quem.piqueteId == null) return {};
  const eu = (t: Ocupacao['tipo'], id?: number) => t === tipo && id === quem.id;
  const ocs = await db.ocupacoes.where('piqueteId').equals(quem.piqueteId).toArray();
  const minha = ocs.filter((o) => eu(o.tipo, o.ocupanteId)).sort((a, b) => (a.entrada < b.entrada ? -1 : 1)).pop();
  const outroAgora = (await db.lotes.where('piqueteId').equals(quem.piqueteId).filter((l) => !l.encerrado && !eu('lote', l.id)).count())
    + (await db.grupos.where('piqueteId').equals(quem.piqueteId).filter((g) => !g.encerrado && !eu('grupo', g.id)).count());
  const passouOutro = !!minha && ocs.some((o) => !eu(o.tipo, o.ocupanteId) && (o.saida ?? '9999-12-31') > minha.entrada);
  if (outroAgora || passouOutro) return { piqueteId: null };
  if (minha?.saida) await db.ocupacoes.update(minha.id!, { saida: null });
  return {};
}

/** Encerra o lote. dataSaida: sem ela o lote encerrado continuaria recebendo a parte dele nos gastos gerais e na folha. */
export async function encerrarLote(id: number, data: string): Promise<void> {
  await db.transaction('rw', db.lotes, db.ocupacoes, async () => {
    if (!(await db.lotes.get(id))) throw new ErroValidacao('Lote não encontrado.');
    await db.lotes.update(id, { encerrado: true, dataSaida: data });
    await fecharOcupacao('lote', id, data);
  });
}

/** Reabre o lote encerrado. false: o piquete dele já tem outro gado, e ele ficou sem piquete. */
export async function reabrirLote(id: number): Promise<boolean> {
  return db.transaction('rw', db.lotes, db.grupos, db.ocupacoes, async () => {
    const lote = await db.lotes.get(id);
    if (!lote) throw new ErroValidacao('Lote não encontrado.');
    const onde = await piqueteAoReabrir('lote', lote);
    await db.lotes.update(id, { encerrado: false, dataSaida: null, ...onde });
    return !('piqueteId' in onde);
  });
}

/**
 * Venda (ou morte) de animais do lote: baixa as cabeças e encerra o lote se zerar.
 * brincos (lote por brinco, opcional): ids dos animais que saíram. Eles deixam de aparecer na pesagem e no passaporte
 * dos que estão na fazenda. Saindo o lote todo, todos ficam marcados.
 */
export async function registrarSaida(loteId: number, { brincos = [], ...d }: { data: string; tipo: 'venda' | 'morte'; cabecas: number; pesoMedio?: number; modo?: 'arroba' | 'cabeca'; preco?: number; rendimento?: number; comissaoPct?: number; frete?: number; outros?: number; comprador?: string; obs?: string; brincos?: number[] }) {
  return db.transaction('rw', [db.lotes, db.vendas, db.animais, db.ocupacoes], async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) throw new ErroValidacao('Lote não encontrado.');
    if (!Number.isInteger(d.cabecas) || d.cabecas < 1) throw new ErroValidacao('Informe quantas cabeças saíram.');
    if (d.cabecas > lote.qtdCabecas) throw new ErroValidacao(`O lote só tem ${lote.qtdCabecas} cabeças.`);
    if (d.data < lote.dataEntrada) throw new ErroValidacao('A data é antes da entrada do lote.');
    // Lote que recebeu animais: numa data antes da entrada deles, só os que já estavam podem sair.
    const entraramDepois = (lote.entradas ?? []).filter((e) => e.data > d.data).reduce((t, e) => t + e.cabecas, 0);
    if (entraramDepois) {
      const saiamDepois = (await db.vendas.where('loteId').equals(loteId).toArray()).filter((v) => v.data > d.data).reduce((t, v) => t + v.cabecas, 0);
      const naData = lote.qtdCabecas + saiamDepois - entraramDepois;
      if (d.cabecas > naData) throw new ErroValidacao(`Em ${fmtData(d.data)} o lote tinha ${Math.max(0, naData)} cabeças: os animais acrescentados depois dessa data não podem sair nela.`);
    }
    let valorBruto = 0, valorLiquido = 0;
    if (d.tipo === 'venda') {
      if (!(d.preco! > 0)) throw new ErroValidacao('Informe o preço da venda.');
      if (d.modo === 'arroba' && !(d.pesoMedio! > 0)) throw new ErroValidacao('Para vender por arroba, informe o peso médio de saída.');
      const v = calcularVenda({ cabecas: d.cabecas, pesoMedio: d.pesoMedio ?? 0, rendimento: d.rendimento ?? 0.5, modo: d.modo ?? 'arroba', preco: d.preco!, comissaoPct: d.comissaoPct ?? 0, frete: d.frete ?? 0, outros: d.outros });
      valorBruto = Math.round(v.bruto * 100) / 100; valorLiquido = Math.round(v.liquido * 100) / 100;
    }
    const resto = lote.qtdCabecas - d.cabecas;
    const presentes = (await db.animais.where('loteId').equals(loteId).toArray()).filter((a) => estaNoLote(a));
    const saem = resto === 0 ? presentes : presentes.filter((a) => brincos.includes(a.id!));
    if (saem.length > d.cabecas && resto > 0) throw new ErroValidacao(`Você marcou ${saem.length} brincos, mas a saída é de ${d.cabecas} cabeça${d.cabecas === 1 ? '' : 's'}.`);
    const id = await db.vendas.add({ loteId, ...d, valorBruto, valorLiquido, criadoEm: Date.now() });
    await marcarSaidaDosBrincos(saem, d);
    await db.lotes.update(loteId, resto === 0 ? { qtdCabecas: 0, encerrado: true, dataSaida: d.data } : { qtdCabecas: resto });
    if (resto === 0) await fecharOcupacao('lote', loteId, d.data);
    return id;
  });
}

/** Marca os animais do lote que saíram numa venda ou morte. */
export async function marcarSaidaDosBrincos(animais: Pick<Animal, 'id'>[], v: Pick<Venda, 'data' | 'tipo'>) {
  for (const a of animais) await db.animais.update(a.id!, { ativo: false, saida: v.data, motivoSaida: v.tipo });
}

/**
 * Desfaz a venda/morte: as cabeças voltam para o lote, com os brincos marcados nela. A saída fica na lixeira
 * (restaurar tira as cabeças de novo).
 */
export async function desfazerSaida(vendaId: number) {
  return naLixeira(async () => {
    const v = await db.vendas.get(vendaId);
    if (!v) return;
    const lote = await db.lotes.get(v.loteId);
    if (lote) await db.lotes.update(v.loteId, { qtdCabecas: lote.qtdCabecas + v.cabecas, encerrado: false, dataSaida: null, ...(await piqueteAoReabrir('lote', lote)) });
    await db.animais.where('loteId').equals(v.loteId).filter((a) => a.saida === v.data && a.motivoSaida === v.tipo)
      .modify((a) => { a.ativo = true; a.saida = null; delete a.motivoSaida; });
    await db.vendas.delete(vendaId);
  });
}

// ---------- Sanidade ----------

/** Grava uma aplicação (feita ou agendada). O custo vira despesa de sanidade do lote. */
export async function salvarEventoSanitario(ev: Omit<EventoSanitario, 'id' | 'criadoEm'>, id?: number) {
  return db.transaction('rw', db.sanidade, db.lancamentos, async () => {
    const eid = id ?? (await db.sanidade.add({ ...ev, criadoEm: Date.now() }));
    if (id) await db.sanidade.update(id, ev);
    // A despesa acompanha a aplicação: atualiza a mesma; some só se a aplicação deixou de ter custo
    // (isso é o app ajustando, não a pessoa apagando: não vai para a lixeira).
    const [atual, ...sobra] = await db.lancamentos.where('[origem+refId]').equals(['sanidade', eid]).toArray();
    const temCusto = !!(ev.feito && ev.custo && ev.custo > 0);
    const tirar = [...sobra, ...(atual && !temCusto ? [atual] : [])];
    if (tirar.length) await trocaDoApp([db.lancamentos], () => db.lancamentos.bulkDelete(tirar.map((x) => x.id!)));
    if (temCusto) {
      const novo = { data: ev.data, tipo: 'despesa' as const, categoria: 'sanidade' as const, descricao: ev.produto, valor: ev.custo!, loteId: ev.loteId ?? null, grupoId: ev.grupoId ?? null, origem: 'sanidade' as const, refId: eid };
      if (atual) await db.lancamentos.update(atual.id!, novo);
      else await db.lancamentos.add({ ...novo, criadoEm: Date.now() });
    }
    return eid;
  });
}

/** Lança uma aplicação nova. Já aplicada e com repetição: a próxima dose fica agendada junto, na mesma gravação. */
export async function lancarAplicacao(ev: Omit<EventoSanitario, 'id' | 'criadoEm'>, hoje = hojeISO()): Promise<number> {
  if (ev.feito && ev.data > hoje) throw new ErroValidacao('A data da aplicação ainda não chegou. Para uma dose futura, escolha “Agendar”.');
  return db.transaction('rw', db.sanidade, db.lancamentos, async () => {
    const id = await salvarEventoSanitario(ev);
    if (ev.feito && ev.repetirDias) await db.sanidade.add({ ...ev, feito: false, data: somaDias(ev.data, ev.repetirDias), criadoEm: Date.now() });
    return id;
  });
}

/** Marca uma aplicação agendada como feita e, se repetir, agenda a próxima. */
export async function concluirEventoSanitario(id: number, data: string, custo?: number) {
  return db.transaction('rw', db.sanidade, db.lancamentos, async () => {
    const e = await db.sanidade.get(id);
    if (!e) throw new ErroValidacao('Este agendamento não existe mais.');
    if (e.feito) throw new ErroValidacao('Esta dose já foi marcada como feita.'); // toque duplo ou outro celular: não agenda duas vezes
    const { id: _i, criadoEm: _c, gid: _g, ...resto } = e;
    await salvarEventoSanitario({ ...resto, feito: true, data, custo: custo ?? e.custo }, id);
    if (e.repetirDias) await db.sanidade.add({ ...resto, feito: false, data: somaDias(data, e.repetirDias), custo: e.custo, criadoEm: Date.now() });
  });
}

/** Apaga a aplicação (ou o agendamento) com a despesa dela. Vai para a lixeira. */
export async function excluirEventoSanitario(id: number) {
  return naLixeira(async () => {
    await db.lancamentos.where('[origem+refId]').equals(['sanidade', id]).delete();
    await db.sanidade.delete(id);
  });
}

export async function garantirLembretesPadrao() {
  await db.transaction('rw', db.lembretes, db.config, async () => {
    if (await db.config.get('lembretesPadrao')) return;
    if ((await db.lembretes.count()) === 0) await db.lembretes.bulkAdd(LEMBRETES_PADRAO.map((l) => ({ ...l, criadoEm: Date.now() })));
    await db.config.put({ chave: 'lembretesPadrao', valor: 1 });
  });
}
