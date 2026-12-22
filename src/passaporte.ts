// Passaporte do boi: a história de UM animal (nascimento ou compra, GTA, por onde passou, pesos, vacinas e remédios)
// e a conferência do que o frigorífico pede para abater com destino à União Europeia (SISBOV/ERAS e EUDR).
// Tudo sai dos dados já lançados no app; nada aqui grava.
import { diasEntre, fmtData, fmtNum, hojeISO, somaDias } from './calc';
import { estaNoLote } from './cabecas';
import { idadeDias, idadeTexto, pontosAnimal } from './cria';
import { pontosDoAnimal, FASES, type Desmama, type EventoReprodutivo, type EventoSanitario, type Grupo, type Gta, type Lote, type Pesagem, type PesoCria, type Propriedade } from './db';
import { dataCel, type Bloco } from './exportar';
import { areaHa, EUDR_DATA_CORTE, EUDR_HA_SO_PONTO, semFechamento } from './geo';
import { limparCar, linhasDocumentos, numeroGta, outroLadoGta, sisbovValido, tabelaGtas, type AnimalId, type Nivel } from './rastreabilidade';
import { TIPOS_SANIDADE } from './sanidade';

// Prazos de referência para o abate com destino à União Europeia (IN SDA nº 6/2005, arts. 1º a 3º).
// Ficam aqui num lugar só: se a regra mudar, muda aqui.
/** Dias mínimos do animal na BND (Base Nacional de Dados do SISBOV) antes do abate. */
export const UE_DIAS_BND = 90;
/** Dias mínimos no mesmo estabelecimento de criação antes do abate. */
export const UE_DIAS_ESTABELECIMENTO = 40;
/** Dias mínimos em área habilitada para a União Europeia antes do abate. */
export const UE_DIAS_AREA = 90;
/** A certificação do ERAS vale 180 dias depois da vistoria (60 dias no confinamento). IN MAPA 51/2018. */
export const ERAS_VALIDADE_DIAS = 180;
export const ERAS_VALIDADE_CONFINAMENTO = 60;

export interface DadosPassaporte {
  animal: AnimalId;
  /** Todos os animais (para achar a mãe e o pai). */
  animais: AnimalId[];
  props: Propriedade[]; lotes: Lote[]; grupos: Grupo[]; gtas: Gta[];
  pesagens: Pesagem[]; pesosCria: PesoCria[]; sanidade: EventoSanitario[]; desmamas: Desmama[]; reproducao: EventoReprodutivo[];
  hoje: string;
}

export interface ItemUe {
  chave: 'sisbov' | 'bnd' | 'estabelecimento' | 'area' | 'eras' | 'gta' | 'carencia' | 'eudr' | 'origem' | 'car';
  titulo: string; nivel: Nivel; texto: string;
  /** Pendência que se resolve sozinha com o tempo: a data em que deixa de ser pendência. */
  ate?: string;
  onde: 'animal' | 'documentos' | 'gta' | 'sanidade';
}

export interface Passagem { de: string | null; ate: string | null; onde: string; fase?: string }
export interface Fato { data: string; texto: string }
export interface AplicacaoAnimal { e: EventoSanitario; liberaEm: string | null }

export interface Passaporte {
  animal: AnimalId;
  prop: Propriedade | null;
  lote: Lote | null;
  grupo: Grupo | null;
  nascidoAqui: boolean;
  /** Desde quando o animal está nesta fazenda (nascimento ou compra). */
  chegada: string | null;
  /** De onde veio a data de chegada, para explicar quando ela é estimada. */
  chegadaComo: 'nascimento' | 'entrada' | 'lote' | 'cadastro' | null;
  diasNaFazenda: number | null;
  diasNaBnd: number | null;
  gtaEntrada: Gta | null;
  gtas: Gta[];
  passagens: Passagem[];
  fatos: Fato[];
  pesos: { data: string; peso: number }[];
  aplicacoes: AplicacaoAnimal[];
  carencia: { data: string; produto: string } | null;
  mae?: AnimalId; pai?: AnimalId;
  itens: ItemUe[];
  /** Sem nenhuma pendência. */
  apto: boolean;
  /** Quando todas as pendências são só de tempo: a data em que o animal fica apto. */
  aptoEm: string | null;
  saiu: boolean;
  /** Dia em que saiu (venda, morte ou o fim do lote). null: ainda está, ou saiu sem data. */
  saida: string | null;
}

/** "fazenda Boa Vista", sem repetir quando o nome já começa com Fazenda. */
const aFazenda = (nome: string) => (/^(fazenda|faz\.|sítio|sitio|chácara|chacara|estância|estancia|rancho)\b/i.test(nome) ? nome : `fazenda ${nome}`);
const maior = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const isoDe = (ms: number) => hojeISO(new Date(ms)); // no fuso do celular: de noite o dia ainda é o mesmo
export const fmtSisbov = (v: string) => { const d = v.replace(/\D/g, ''); return d.length === 15 ? `${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 14)} ${d[14]}` : v; };

/**
 * Vacinas e remédios que pegaram este animal: os dele mesmo, os do grupo da Cria enquanto estava lá
 * (o grupo de antes da desmama até a desmama; o grupo atual desde que chegou) e os do lote depois que entrou nele.
 * Nada do que foi aplicado no lote ou no grupo depois que o animal saiu (`ate`).
 */
export function aplicacoesDoAnimal(a: AnimalId, sanidade: EventoSanitario[], o: { chegada: string | null; desmama?: Desmama; entradaLote: string | null; ate?: string }): EventoSanitario[] {
  const nasc = a.nascimento ?? '0000-00-00';
  const grupoAntes = o.desmama?.itens.find((i) => i.animalId === a.id)?.grupoId;
  return sanidade.filter((e) => {
    if (!e.feito) return false;
    if (e.animalId != null) return e.animalId === a.id;
    if (o.ate && e.data > o.ate) return false;
    if (e.grupoId != null) {
      if (o.desmama && grupoAntes === e.grupoId && e.data >= nasc && e.data <= o.desmama.data) return true;
      return a.grupoId != null && e.grupoId === a.grupoId && e.data >= (o.chegada ?? nasc);
    }
    if (e.loteId != null) return a.loteId != null && e.loteId === a.loteId && (!o.entradaLote || e.data >= o.entradaLote);
    return false;
  });
}

export function montarPassaporte(d: DadosPassaporte, opcoes: { comPesos?: boolean } = {}): Passaporte {
  const a = d.animal;
  const hoje = d.hoje;
  const lote = a.loteId != null ? d.lotes.find((l) => l.id === a.loteId) ?? null : null;
  const grupo = a.grupoId != null ? d.grupos.find((g) => g.id === a.grupoId) ?? null : null;
  const propId = lote?.propriedadeId ?? grupo?.propriedadeId;
  const prop = (propId != null ? d.props.find((p) => p.id === propId) : d.props.length === 1 ? d.props[0] : undefined) ?? null;
  const desmama = d.desmamas.find((x) => x.itens.some((i) => i.animalId === a.id));
  const parto = d.reproducao.find((e) => e.tipo === 'parto' && e.bezerroId === a.id);
  // Bezerro comprado e desmamado aqui não nasceu aqui: chegou depois de nascer e antes da desmama (a novilha de
  // reposição ganha a data de entrada no dia da desmama, então continua nascida na fazenda).
  const comprado = !!a.entrada && !a.maeId && !parto && (!desmama || a.entrada < desmama.data) && (!a.nascimento || a.entrada > a.nascimento);
  const nascidoAqui = !comprado && !!(a.maeId || parto || desmama || (a.categoria === 'bezerro' && !a.entrada));
  const saiu = !estaNoLote(a, lote);

  // Desde quando está na fazenda
  let chegada: string | null = null; let chegadaComo: Passaporte['chegadaComo'] = null;
  if (nascidoAqui && (a.nascimento || parto)) { chegada = a.nascimento ?? parto!.data; chegadaComo = 'nascimento'; }
  else if (a.entrada) { chegada = a.entrada; chegadaComo = 'entrada'; }
  else if (lote) { chegada = lote.dataEntrada; chegadaComo = 'lote'; }
  else if (a.criadoEm) { chegada = isoDe(a.criadoEm); chegadaComo = 'cadastro'; }
  // de quem já saiu, a conferência é a do dia da saída
  const saida = saiu ? a.saida ?? (lote?.encerrado ? lote.dataSaida : null) ?? null : null;
  const fim = saida ?? hoje;
  const diasNaFazenda = chegada ? Math.max(0, diasEntre(chegada, fim)) : null;
  const diasNaBnd = a.sisbovData ? Math.max(0, diasEntre(a.sisbovData, fim)) : null;

  // GTAs: a de entrada (animal comprado) e as do lote em que está, desde que ele entrou
  const entradaLote = lote ? (desmama && (desmama.loteId === lote.id || desmama.loteFemeasId === lote.id) ? desmama.data : maior(lote.dataEntrada, nascidoAqui ? null : chegada)) : null;
  const gtasLote = lote ? d.gtas.filter((g) => g.loteId === lote.id) : [];
  const perto = (g: Gta) => (chegada ? Math.abs(diasEntre(chegada, g.emissao)) : 0);
  const gtaEntrada = nascidoAqui ? null
    : [...gtasLote.filter((g) => g.sentido === 'entrada'), ...d.gtas.filter((g) => g.sentido === 'entrada' && g.loteId == null && g.propriedadeId === prop?.id && !!a.entrada && g.emissao === a.entrada)]
      .sort((x, y) => perto(x) - perto(y))[0] ?? null;
  const gtas = [...new Set([...(gtaEntrada ? [gtaEntrada] : []), ...gtasLote.filter((g) => g.sentido === 'saida' && (!entradaLote || g.emissao >= entradaLote))])]
    .sort((x, y) => x.emissao.localeCompare(y.emissao));

  // Por onde passou
  const passagens: Passagem[] = [];
  const itemDesmama = desmama?.itens.find((i) => i.animalId === a.id);
  const grupoAntes = itemDesmama?.grupoId != null ? d.grupos.find((g) => g.id === itemDesmama.grupoId) : undefined;
  if (desmama) passagens.push({ de: comprado ? a.entrada! : a.nascimento ?? null, ate: desmama.data, onde: grupoAntes ? `Grupo ${grupoAntes.nome} (Cria)` : 'Cria, ao pé da mãe', fase: 'Cria' });
  if (grupo && !(desmama && grupoAntes?.id === grupo.id)) passagens.push({ de: desmama ? desmama.data : chegada, ate: saida, onde: `Grupo ${grupo.nome} (Cria)`, fase: 'Cria' });
  if (lote) {
    let de = entradaLote;
    let fase = lote.fases?.[0]?.de ?? lote.fase;
    for (const m of [...(lote.fases ?? [])].sort((x, y) => x.data.localeCompare(y.data))) {
      if (de && m.data <= de) { fase = m.para; continue; }
      passagens.push({ de, ate: m.data, onde: `Lote ${lote.nome}`, fase: FASES[fase] });
      de = m.data; fase = m.para;
    }
    passagens.push({ de, ate: saida, onde: `Lote ${lote.nome}`, fase: FASES[fase] });
  }

  // Vacinas e remédios, e a carência
  const aplicacoes = aplicacoesDoAnimal(a, d.sanidade, { chegada, desmama, entradaLote, ate: fim })
    .map((e) => ({ e, liberaEm: e.carenciaDias ? somaDias(e.data, e.carenciaDias) : null }))
    .sort((x, y) => x.e.data.localeCompare(y.e.data));
  let carencia: Passaporte['carencia'] = null;
  for (const x of aplicacoes) if (x.liberaEm && x.liberaEm > fim && (!carencia || x.liberaEm > carencia.data)) carencia = { data: x.liberaEm, produto: x.e.produto };

  // Pesos (cria + pesagens por brinco no lote)
  let pesos: { data: string; peso: number }[] = [];
  if (opcoes.comPesos !== false) {
    const porData = new Map<string, number>();
    for (const p of pontosAnimal(a, d.pesosCria)) porData.set(p.data, p.peso);
    if (lote) for (const p of pontosDoAnimal(d.pesagens.filter((x) => x.loteId === lote.id), a.id!)) porData.set(p.data, p.peso);
    pesos = [...porData].map(([data, peso]) => ({ data, peso })).sort((x, y) => x.data.localeCompare(y.data));
  }

  const mae = a.maeId != null ? d.animais.find((x) => x.id === a.maeId) : undefined;
  const pai = a.paiId != null ? d.animais.find((x) => x.id === a.paiId) : undefined;

  // Linha do tempo
  const fatos: Fato[] = [];
  if (a.nascimento) fatos.push({ data: a.nascimento, texto: `Nasceu${nascidoAqui ? ` na ${prop ? aFazenda(prop.nome) : 'fazenda'}` : ''}${mae ? `, filho(a) da ${mae.brinco}` : ''}${a.pesoNascer ? ` (${fmtNum(a.pesoNascer, 0)} kg)` : ''}` });
  if (!nascidoAqui && chegada) fatos.push({ data: chegada, texto: `Chegou na ${prop ? aFazenda(prop.nome) : 'fazenda'}${gtaEntrada ? ` com a GTA ${numeroGta(gtaEntrada)}${gtaEntrada.outroNome ? `, vindo de ${outroLadoGta(gtaEntrada)}` : ''}` : ' (compra)'}${chegadaComo === 'cadastro' ? ' (data do cadastro no app)' : ''}` });
  if (a.sisbovData) fatos.push({ data: a.sisbovData, texto: `Entrou na BND do SISBOV${a.sisbov ? ` (${fmtSisbov(a.sisbov)})` : ''}` });
  if (desmama && itemDesmama) fatos.push({ data: desmama.data, texto: `Desmamado com ${fmtNum(itemDesmama.peso, 0)} kg${lote && (desmama.loteId === lote.id || desmama.loteFemeasId === lote.id) ? `, foi para o lote ${lote.nome}` : ''}` });
  if (lote) for (const m of lote.fases ?? []) if ((!entradaLote || m.data >= entradaLote) && m.de !== m.para) fatos.push({ data: m.data, texto: `Lote ${lote.nome} passou de ${FASES[m.de]} para ${FASES[m.para]}` });
  for (const g of gtas) if (g !== gtaEntrada) fatos.push({ data: g.emissao, texto: `GTA de saída ${numeroGta(g)}${g.outroNome ? ` para ${outroLadoGta(g)}` : ''}` });
  if (a.saida) fatos.push({ data: a.saida, texto: `Saiu do rebanho${a.motivoSaida ? ` (${a.motivoSaida})` : ''}` });
  fatos.sort((x, y) => x.data.localeCompare(y.data));

  // ---------- Conferência para a União Europeia ----------
  const itens: ItemUe[] = [];
  const temSisbov = !!a.sisbov && sisbovValido(a.sisbov);
  itens.push(temSisbov
    ? { chave: 'sisbov', titulo: 'Código SISBOV', nivel: 'bom', texto: fmtSisbov(a.sisbov!), onde: 'animal' }
    : { chave: 'sisbov', titulo: 'Código SISBOV', nivel: 'ruim', texto: a.sisbov ? 'O código não tem 15 números. Confira no brinco.' : 'Sem o código oficial de 15 números o animal não vai para o abate da União Europeia.', onde: 'animal' });

  if (temSisbov) {
    if (diasNaBnd == null) itens.push({ chave: 'bnd', titulo: `${UE_DIAS_BND} dias na BND`, nivel: 'atencao', texto: 'Informe a data em que o animal entrou na BND (está no comunicado da certificadora).', onde: 'animal' });
    else if (diasNaBnd >= UE_DIAS_BND) itens.push({ chave: 'bnd', titulo: `${UE_DIAS_BND} dias na BND`, nivel: 'bom', texto: `Na BND há ${diasNaBnd} dias (desde ${fmtData(a.sisbovData)}).`, onde: 'animal' });
    else { const ate = somaDias(a.sisbovData!, UE_DIAS_BND); itens.push({ chave: 'bnd', titulo: `${UE_DIAS_BND} dias na BND`, nivel: 'ruim', texto: `Na BND há ${diasNaBnd} dias. Completa ${UE_DIAS_BND} dias em ${fmtData(ate)}.`, ate, onde: 'animal' }); }
  }

  const estimada = chegadaComo === 'cadastro' ? ' (data do cadastro no app; informe a data de entrada se for outra)' : '';
  if (diasNaFazenda == null) itens.push({ chave: 'estabelecimento', titulo: `${UE_DIAS_ESTABELECIMENTO} dias na mesma fazenda`, nivel: 'atencao', texto: 'Não sei desde quando o animal está na fazenda. Informe a data de entrada ou de nascimento.', onde: 'animal' });
  else if (diasNaFazenda >= UE_DIAS_ESTABELECIMENTO) itens.push({ chave: 'estabelecimento', titulo: `${UE_DIAS_ESTABELECIMENTO} dias na mesma fazenda`, nivel: chegadaComo === 'cadastro' ? 'atencao' : 'bom', texto: `${nascidoAqui ? 'Nasceu aqui' : 'Na fazenda'} há ${diasNaFazenda} dias${estimada}.`, onde: 'animal' });
  else { const ate = somaDias(chegada!, UE_DIAS_ESTABELECIMENTO); itens.push({ chave: 'estabelecimento', titulo: `${UE_DIAS_ESTABELECIMENTO} dias na mesma fazenda`, nivel: 'ruim', texto: `Na fazenda há ${diasNaFazenda} dias. Completa ${UE_DIAS_ESTABELECIMENTO} dias em ${fmtData(ate)}${estimada}.`, ate, onde: 'animal' }); }

  if (diasNaFazenda != null && diasNaFazenda >= UE_DIAS_AREA) itens.push({ chave: 'area', titulo: `${UE_DIAS_AREA} dias em área habilitada`, nivel: prop?.eras ? 'bom' : 'atencao', texto: `${diasNaFazenda} dias nesta fazenda${prop?.eras ? '' : ', que precisa estar em área habilitada para a União Europeia'}.`, onde: 'documentos' });
  else if (diasNaFazenda != null) {
    const ate = somaDias(chegada!, UE_DIAS_AREA);
    itens.push({ chave: 'area', titulo: `${UE_DIAS_AREA} dias em área habilitada`, nivel: 'atencao', texto: `${diasNaFazenda} dias nesta fazenda (${UE_DIAS_AREA} dias em ${fmtData(ate)}). Se a fazenda de origem também fica em área habilitada, o tempo lá conta junto: confira com a certificadora.`, ate, onde: 'documentos' });
  }

  if (!prop) itens.push({ chave: 'eras', titulo: 'Fazenda aprovada no SISBOV (ERAS)', nivel: 'ruim', texto: 'O animal não está em lote ou grupo de uma fazenda cadastrada.', onde: 'documentos' });
  else if (!prop.eras) itens.push({ chave: 'eras', titulo: 'Fazenda aprovada no SISBOV (ERAS)', nivel: 'ruim', texto: 'Só fazenda aprovada no SISBOV (ERAS) vende para a União Europeia. Se a sua é, marque em Documentos da fazenda.', onde: 'documentos' });
  else {
    const prazo = lote?.fase === 'confinamento' ? ERAS_VALIDADE_CONFINAMENTO : ERAS_VALIDADE_DIAS;
    const vale = prop.erasVistoria ? somaDias(prop.erasVistoria, prazo) : null;
    const cert = prop.certificadora ? `Certificadora ${prop.certificadora}. ` : '';
    if (!vale) itens.push({ chave: 'eras', titulo: 'Fazenda aprovada no SISBOV (ERAS)', nivel: 'atencao', texto: `${cert}Informe a data da última vistoria: a aprovação vale ${prazo} dias depois dela.`, onde: 'documentos' });
    else if (vale < fim) itens.push({ chave: 'eras', titulo: 'Fazenda aprovada no SISBOV (ERAS)', nivel: 'ruim', texto: `${cert}A vistoria de ${fmtData(prop.erasVistoria)} venceu em ${fmtData(vale)}. Sem vistoria em dia o gado sai da lista da União Europeia.`, onde: 'documentos' });
    else itens.push({ chave: 'eras', titulo: 'Fazenda aprovada no SISBOV (ERAS)', nivel: !saiu && diasEntre(hoje, vale) <= 15 ? 'atencao' : 'bom', texto: `${cert}Vistoria de ${fmtData(prop.erasVistoria)}, vale até ${fmtData(vale)}.`, onde: 'documentos' });
  }

  if (nascidoAqui) itens.push({ chave: 'gta', titulo: 'GTA de entrada', nivel: 'bom', texto: 'Nasceu na fazenda: não tem GTA de entrada.', onde: 'gta' });
  else if (gtaEntrada) itens.push({ chave: 'gta', titulo: 'GTA de entrada', nivel: 'bom', texto: `GTA ${numeroGta(gtaEntrada)} de ${fmtData(gtaEntrada.emissao)}${gtaEntrada.outroNome ? `, de ${outroLadoGta(gtaEntrada)}` : ''}.`, onde: 'gta' });
  else itens.push({ chave: 'gta', titulo: 'GTA de entrada', nivel: 'ruim', texto: `Lance a GTA com que o animal chegou${lote ? ` (lote ${lote.nome})` : ''}. Ela prova de onde ele veio.`, onde: 'gta' });

  itens.push(carencia
    ? { chave: 'carencia', titulo: 'Carência de remédios', nivel: 'ruim', texto: `Em carência até ${fmtData(carencia.data)} por causa de ${carencia.produto}.`, ate: carencia.data, onde: 'sanidade' }
    : { chave: 'carencia', titulo: 'Carência de remédios', nivel: 'bom', texto: aplicacoes.length ? `${aplicacoes.length} aplicação(ões) lançada(s), nenhuma com carência pendente.` : 'Nenhum remédio com carência lançado.', onde: 'sanidade' });

  if (prop) {
    const contorno = semFechamento(prop.contorno ?? []);
    const geo = contorno.length >= 3 || (prop.lat != null && prop.areaHa != null && prop.areaHa > 0 && prop.areaHa <= EUDR_HA_SO_PONTO);
    const faltam = [geo ? '' : 'o contorno da fazenda', prop.semDesmate ? '' : 'a declaração de que não houve desmatamento'].filter(Boolean);
    itens.push(faltam.length
      ? { chave: 'eudr', titulo: 'Sem desmatamento (EUDR)', nivel: 'ruim', texto: `Falta ${faltam.join(' e ')}. A União Europeia exige área sem desmatamento depois de ${fmtData(EUDR_DATA_CORTE)} com a localização marcada.`, onde: 'documentos' }
      : { chave: 'eudr', titulo: 'Sem desmatamento (EUDR)', nivel: 'bom', texto: `${contorno.length >= 3 ? `Contorno de ${fmtNum(areaHa(contorno), 1)} ha` : 'Sede marcada'} e declaração de que não houve desmatamento depois de ${fmtData(EUDR_DATA_CORTE)}.`, onde: 'documentos' });
    itens.push(!prop.car
      ? { chave: 'car', titulo: 'CAR da fazenda', nivel: 'ruim', texto: 'Informe o recibo do CAR. O frigorífico confere antes de comprar.', onde: 'documentos' }
      : prop.carSituacao && prop.carSituacao !== 'ativo'
        ? { chave: 'car', titulo: 'CAR da fazenda', nivel: 'ruim', texto: `CAR ${prop.carSituacao}. Frigoríficos bloqueiam compra de CAR irregular.`, onde: 'documentos' }
        : { chave: 'car', titulo: 'CAR da fazenda', nivel: prop.carSituacao ? 'bom' : 'atencao', texto: `${limparCar(prop.car)}${prop.carSituacao ? ' (ativo)' : ' (informe a situação)'}`, onde: 'documentos' });
  }
  itens.push(nascidoAqui
    ? { chave: 'origem', titulo: 'Fazendas por onde passou (EUDR)', nivel: 'bom', texto: 'Nasceu e foi criado nesta fazenda: a localização dela basta.', onde: 'gta' }
    : { chave: 'origem', titulo: 'Fazendas por onde passou (EUDR)', nivel: 'atencao', texto: `A União Europeia pede a localização de todas as fazendas por onde o animal passou. Peça ${gtaEntrada?.outroNome ? `a ${gtaEntrada.outroNome}` : 'ao vendedor'} o CAR da fazenda de origem e guarde com a GTA.`, onde: 'gta' });

  const ruins = itens.filter((i) => i.nivel === 'ruim');
  const apto = ruins.length === 0;
  const aptoEm = !apto && ruins.every((i) => i.ate) ? ruins.reduce<string | null>((m, i) => maior(m, i.ate!), null) : null;
  return { animal: a, prop, lote, grupo, nascidoAqui, chegada, chegadaComo, diasNaFazenda, diasNaBnd, gtaEntrada, gtas, passagens, fatos, pesos, aplicacoes, carencia, mae, pai, itens, apto, aptoEm, saiu, saida };
}

/** Situação em poucas palavras (lista e etiqueta). */
export function situacaoUe(p: Pick<Passaporte, 'apto' | 'aptoEm' | 'itens' | 'saiu'>): { texto: string; nivel: Nivel } {
  if (p.apto) return { texto: 'Apto para a UE', nivel: 'bom' };
  if (p.aptoEm) return { texto: `Apto em ${fmtData(p.aptoEm)}`, nivel: 'atencao' };
  const n = p.itens.filter((i) => i.nivel === 'ruim').length;
  return { texto: `${n} pendência${n > 1 ? 's' : ''}`, nivel: 'ruim' };
}

const SEXO = { macho: 'Macho', femea: 'Fêmea', misto: '' } as const;
const NIVEL_PDF = { bom: 'OK', atencao: 'Atenção', ruim: 'Pendente' } as const;
const nomeArq = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').toLowerCase();

/** O passaporte em PDF (blocos do gerarPdf) e o resumo para o WhatsApp. */
export function documentoPassaporte(p: Passaporte, hoje: string): { titulo: string; subtitulo: string; blocos: Bloco[]; nomeArquivo: string; resumo: string } {
  const a = p.animal;
  const idade = idadeDias(a, p.saida ?? hoje);
  const ultimo = p.pesos[p.pesos.length - 1];
  const s = situacaoUe(p);
  const blocos: Bloco[] = [
    {
      tipo: 'indicadores', titulo: 'Animal', itens: [
        { rotulo: 'Brinco', valor: a.brinco, sub: a.nome || undefined },
        { rotulo: 'SISBOV', valor: a.sisbov ? fmtSisbov(a.sisbov) : 'Sem código', ruim: !a.sisbov || !sisbovValido(a.sisbov) },
        { rotulo: 'Idade', valor: idade != null ? idadeTexto(idade) : '—', sub: [a.sexo ? SEXO[a.sexo] : '', a.raca].filter(Boolean).join(' · ') || undefined },
        { rotulo: 'Último peso', valor: ultimo ? `${fmtNum(ultimo.peso, 0)} kg` : '—', sub: ultimo ? fmtData(ultimo.data) : undefined },
      ],
    },
    {
      tipo: 'texto', nivel: s.nivel,
      texto: p.saiu ? `O animal saiu do rebanho${p.saida ? ` em ${fmtData(p.saida)}` : ''}${a.motivoSaida ? ` (${a.motivoSaida})` : ''}. Conferência ${p.saida ? 'no dia da saída' : 'de hoje'}.`
        : p.apto ? 'APTO para o abate com destino à União Europeia, pela conferência do app. O frigorífico e a certificadora fazem a conferência oficial.'
          : p.aptoEm ? `Fica APTO para a União Europeia em ${fmtData(p.aptoEm)}: só falta completar os prazos abaixo.`
            : `Ainda NÃO apto para a União Europeia: ${p.itens.filter((i) => i.nivel === 'ruim').length} pendência(s) abaixo.`,
    },
    { titulo: 'Conferência para a União Europeia', cabecalho: ['Item', 'Situação', 'Detalhe'], larguras: [1.7, 0.7, 3], texto: true, linhas: p.itens.map((i) => [i.titulo, NIVEL_PDF[i.nivel], i.texto]) },
    {
      titulo: 'Identificação', cabecalho: ['Campo', 'Valor'], larguras: [1, 2], texto: true,
      linhas: [
        ['Brinco', a.brinco], ['Código SISBOV / PNIB', a.sisbov ? fmtSisbov(a.sisbov) : ''], ['Entrada na BND', a.sisbovData ? fmtData(a.sisbovData) : ''], ['Chip (RFID)', a.chip ?? ''],
        ['Sexo', a.sexo ? SEXO[a.sexo] : ''], ['Raça', a.raca ?? ''], ['Nascimento', a.nascimento ? dataCel(a.nascimento) : ''],
        ['Mãe', p.mae ? `${p.mae.brinco}${p.mae.sisbov ? ` · SISBOV ${fmtSisbov(p.mae.sisbov)}` : ''}` : ''], ['Pai', p.pai ? p.pai.brinco : a.paiTexto ?? ''],
        ['Origem', p.nascidoAqui ? 'Nascido na fazenda' : `Comprado${p.gtaEntrada?.outroNome ? ` de ${outroLadoGta(p.gtaEntrada)}` : ''}`],
        ['Na fazenda desde', p.chegada ? `${fmtData(p.chegada)}${p.diasNaFazenda != null ? ` (${p.diasNaFazenda} dias)` : ''}` : ''],
      ],
    },
  ];
  if (p.prop) blocos.push({ titulo: `Fazenda: ${p.prop.nome}${p.prop.municipio ? ` (${[p.prop.municipio, p.prop.uf].filter(Boolean).join('/')})` : ''}`, cabecalho: ['Documento', 'Número / situação'], larguras: [1, 2], texto: true, linhas: linhasDocumentos(p.prop) });
  blocos.push({ titulo: 'GTAs (trânsito)', ...tabelaGtas(p.gtas), nota: p.gtas.some((g) => g.sentido === 'saida') ? 'GTAs de saída do lote em que o animal estava; a GTA leva o lote todo, não um animal só.' : undefined });
  if (p.passagens.length) blocos.push({ titulo: 'Por onde passou', cabecalho: ['De', 'Até', 'Onde', 'Fase'], larguras: [1, 1, 2, 1.6], texto: true, linhas: p.passagens.map((x) => [x.de ? dataCel(x.de) : '', x.ate ? dataCel(x.ate) : 'hoje', x.onde, x.fase ?? '']) });
  if (p.fatos.length) blocos.push({ titulo: 'Linha do tempo', cabecalho: ['Data', 'O que aconteceu'], larguras: [1, 4], texto: true, linhas: p.fatos.map((f) => [dataCel(f.data), f.texto]) });
  blocos.push({
    titulo: 'Vacinas e remédios', cabecalho: ['Data', 'Tipo', 'Produto', 'Carência', 'Libera em'], larguras: [1, 1.2, 2, 0.8, 1], texto: true,
    linhas: p.aplicacoes.length ? p.aplicacoes.map(({ e, liberaEm }) => [dataCel(e.data), TIPOS_SANIDADE[e.tipo], e.produto, e.carenciaDias ? `${e.carenciaDias} dias` : '', liberaEm ? dataCel(liberaEm) : '']) : [['', 'Nada lançado', '', '', '']],
  });
  if (p.pesos.length) {
    blocos.push({
      titulo: 'Pesagens', cabecalho: ['Data', 'Peso (kg)', 'Ganho por dia (kg)'],
      linhas: p.pesos.map((x, i) => {
        const ant = p.pesos[i - 1]; const dias = ant ? diasEntre(ant.data, x.data) : 0;
        return [dataCel(x.data), Math.round(x.peso), ant && dias > 0 ? Math.round(((x.peso - ant.peso) / dias) * 1000) / 1000 : ''];
      }),
    });
  }
  blocos.push({ tipo: 'texto', texto: `Passaporte gerado pelo BoiForteApp em ${fmtData(hoje)} com os dados lançados pelo produtor. Não substitui a GTA, os documentos da certificadora nem a inspeção oficial. Prazos usados: ${UE_DIAS_BND} dias na BND, ${UE_DIAS_ESTABELECIMENTO} dias no mesmo estabelecimento e ${UE_DIAS_AREA} dias em área habilitada (IN SDA 6/2005); ERAS com vistoria em dia (IN MAPA 51/2018); área sem desmatamento depois de ${fmtData(EUDR_DATA_CORTE)} com localização (Regulamento UE 2023/1115). Confira as regras em vigor com a sua certificadora.` });

  const resumo = [
    `*Passaporte do boi · ${a.brinco}*${a.sisbov ? `\nSISBOV ${fmtSisbov(a.sisbov)}` : ''}`,
    [a.sexo ? SEXO[a.sexo] : '', a.raca, idade != null ? idadeTexto(idade) : '', ultimo ? `${fmtNum(ultimo.peso, 0)} kg` : ''].filter(Boolean).join(' · '),
    p.prop ? `${aFazenda(p.prop.nome).replace(/^f/, 'F')}${p.prop.municipio ? `, ${p.prop.municipio}${p.prop.uf ? `/${p.prop.uf}` : ''}` : ''}` : '',
    p.nascidoAqui ? 'Nascido na fazenda' : p.gtaEntrada ? `Entrou com a GTA ${numeroGta(p.gtaEntrada)} em ${fmtData(p.gtaEntrada.emissao)}` : 'Comprado (GTA de entrada não lançada)',
    `União Europeia: ${s.texto}`,
    ...p.itens.filter((i) => i.nivel === 'ruim').map((i) => `⛔ ${i.titulo}: ${i.texto}`),
  ].filter(Boolean).join('\n');
  return { titulo: `Passaporte do boi · ${a.brinco}`, subtitulo: `${p.prop?.nome ?? ''}${p.prop ? ' · ' : ''}${fmtData(hoje)}`, blocos, nomeArquivo: nomeArq(`passaporte-${a.brinco}`), resumo };
}

/** Lista dos animais de um lote (ou grupo) para o frigorífico: quem está apto para a União Europeia e o que falta. */
export function listaUe(nome: string, ps: Passaporte[], prop: Propriedade | null, hoje: string): { titulo: string; subtitulo: string; blocos: Bloco[]; nomeArquivo: string } {
  const ord = [...ps].sort((x, y) => x.animal.brinco.localeCompare(y.animal.brinco, 'pt-BR', { numeric: true }));
  const aptos = ord.filter((p) => p.apto).length;
  const emBreve = ord.filter((p) => !p.apto && p.aptoEm).length;
  const blocos: Bloco[] = [
    {
      tipo: 'indicadores', titulo: nome, itens: [
        { rotulo: 'Animais', valor: String(ord.length) },
        { rotulo: 'Aptos hoje', valor: String(aptos) },
        { rotulo: 'Aptos em breve', valor: String(emBreve), sub: 'só falta o prazo' },
        { rotulo: 'Com pendência', valor: String(ord.length - aptos - emBreve), ruim: ord.length - aptos - emBreve > 0 },
      ],
    },
    {
      titulo: 'Animais', cabecalho: ['Brinco', 'SISBOV', 'Dias BND', 'Dias fazenda', 'Carência até', 'Situação', 'O que falta'], larguras: [0.8, 1.6, 0.7, 0.8, 0.9, 1, 2.4], texto: true,
      linhas: ord.map((p) => [p.animal.brinco, p.animal.sisbov ? fmtSisbov(p.animal.sisbov) : '', p.diasNaBnd ?? '', p.diasNaFazenda ?? '', p.carencia ? dataCel(p.carencia.data) : '',
        situacaoUe(p).texto, p.itens.filter((i) => i.nivel === 'ruim').map((i) => i.titulo).join('; ')]),
    },
  ];
  if (prop) blocos.push({ titulo: `Fazenda: ${prop.nome}`, cabecalho: ['Documento', 'Número / situação'], larguras: [1, 2], texto: true, linhas: linhasDocumentos(prop) });
  blocos.push({ tipo: 'texto', texto: `Lista gerada pelo BoiForteApp em ${fmtData(hoje)} com os dados lançados pelo produtor. O passaporte de cada animal, com GTA, vacinas e pesos, sai na tela Passaporte do boi.` });
  return { titulo: `Lista para a União Europeia · ${nome}`, subtitulo: `${prop?.nome ?? ''}${prop ? ' · ' : ''}${fmtData(hoje)}`, blocos, nomeArquivo: nomeArq(`lista-ue-${nome}`) };
}
