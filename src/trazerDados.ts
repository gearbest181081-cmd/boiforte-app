// "Trazer dados": migra para o app o controle que o produtor já tem (planilha do Excel, CSV ou foto da ficha de papel).
// 1) acha a linha do cabeçalho e o que é cada coluna (pelo nome e pelo conteúdo);
// 2) adivinha o que é a planilha (lotes, pesos por brinco, pesagens dos lotes, animais da Cria ou dinheiro);
// 3) monta a prévia linha a linha (o que entra e o que fica de fora, com o motivo);
// 4) só grava depois que a pessoa confere, tudo de uma vez, e dá para desfazer (vai para a Lixeira).
// Funções puras até montarPrevia; testadas em trazerDados.test.ts.
import { db, naLixeira, sairamSemBrinco, FASES, type Animal, type CategoriaCria, type Fase, type Grupo, type Lote, type Sexo, type TipoGrupo } from './db';
import { cabecasComBrincosNovos, estaNoLote } from './cabecas';
import { media } from './calc';
import { custoCompra, type Categoria } from './financeiro';
import { normalizar } from './menu';
import { dataDoSerial, ehDataCel, textoCel, type Cel } from './lerPlanilha';

export type TipoDado = 'lotes' | 'animais' | 'pesagensLote' | 'cria' | 'financeiro';
type TipoCampo = 'texto' | 'num' | 'data';
export interface Campo { chave: string; rotulo: string; tipo: TipoCampo; obrigatorio?: boolean; palavras: string[] }

const LOTE: Campo = { chave: 'lote', rotulo: 'Lote', tipo: 'texto', palavras: ['lote', 'nome do lote', 'lote nome', 'nome lote', 'n lote', 'numero do lote'] };
const SEXO: Campo = { chave: 'sexo', rotulo: 'Sexo', tipo: 'texto', palavras: ['sexo', 'genero', 'm f'] };
const RACA: Campo = { chave: 'raca', rotulo: 'Raça', tipo: 'texto', palavras: ['raca', 'racas', 'grau de sangue', 'sangue'] };
const OBS: Campo = { chave: 'obs', rotulo: 'Observação', tipo: 'texto', palavras: ['obs', 'observacao', 'observacoes', 'anotacao', 'anotacoes', 'comentario'] };
const BRINCO: Campo = { chave: 'brinco', rotulo: 'Brinco', tipo: 'texto', obrigatorio: true,
  palavras: ['brinco', 'n brinco', 'numero do brinco', 'numero brinco', 'brinco n', 'n do brinco', 'identificacao', 'id', 'animal', 'n animal', 'numero', 'n', 'no', 'num', 'codigo', 'marca', 'manejo', 'n manejo'] };

export const TIPOS: Record<TipoDado, { titulo: string; icone: string; explica: string; campos: Campo[] }> = {
  lotes: {
    titulo: 'Lista de lotes', icone: '🐮', explica: 'Uma linha por lote: nome, cabeças, fase, data e peso de entrada, preço pago.',
    campos: [
      { ...LOTE, chave: 'nome', obrigatorio: true, palavras: [...LOTE.palavras, 'nome', 'descricao', 'identificacao do lote', 'lotes'] },
      { chave: 'cabecas', rotulo: 'Cabeças', tipo: 'num', obrigatorio: true, palavras: ['cabecas', 'cabeca', 'cab', 'qtd', 'qtde', 'quantidade', 'animais', 'n animais', 'numero de animais', 'total de animais', 'n cab', 'qtd cab', 'qtd animais'] },
      { chave: 'fase', rotulo: 'Fase', tipo: 'texto', palavras: ['fase', 'categoria', 'sistema', 'etapa', 'tipo', 'fase do lote'] },
      SEXO,
      { chave: 'dataEntrada', rotulo: 'Data de entrada', tipo: 'data', palavras: ['data de entrada', 'data entrada', 'entrada', 'data da compra', 'data compra', 'compra', 'chegada', 'data de chegada', 'data', 'inicio', 'data inicio'] },
      { chave: 'pesoEntrada', rotulo: 'Peso médio de entrada (kg)', tipo: 'num', palavras: ['peso de entrada', 'peso entrada', 'peso inicial', 'peso medio', 'peso medio de entrada', 'peso', 'kg', 'peso compra', 'peso de compra', 'pv entrada', 'peso kg'] },
      { chave: 'pesoAlvo', rotulo: 'Peso alvo (kg)', tipo: 'num', palavras: ['peso alvo', 'peso final', 'peso de saida', 'peso saida', 'meta de peso', 'peso meta', 'peso abate', 'peso de abate'] },
      { chave: 'gmdMeta', rotulo: 'GMD meta (kg/dia)', tipo: 'num', palavras: ['gmd', 'gmd meta', 'meta gmd', 'meta de gmd', 'ganho', 'ganho diario', 'gmd esperado', 'gmd previsto'] },
      { chave: 'precoCab', rotulo: 'Preço pago por cabeça (R$)', tipo: 'num', palavras: ['preco por cabeca', 'preco cab', 'preco cabeca', 'valor por cabeca', 'valor cab', 'valor cabeca', 'r cab', 'preco', 'valor', 'valor de compra', 'preco de compra', 'valor compra', 'preco compra'] },
      OBS,
    ],
  },
  animais: {
    titulo: 'Animais e pesos por brinco', icone: '🏷️', explica: 'Uma linha por animal: brinco e peso (pode ter uma coluna de peso para cada dia de pesagem).',
    campos: [
      BRINCO,
      { chave: 'peso', rotulo: 'Peso (kg)', tipo: 'num', palavras: ['peso', 'kg', 'peso kg', 'peso vivo', 'peso atual', 'pv', 'pesagem', 'peso do animal'] },
      { chave: 'data', rotulo: 'Data da pesagem', tipo: 'data', palavras: ['data', 'data da pesagem', 'data pesagem', 'dia', 'pesado em'] },
      LOTE, SEXO, RACA, OBS,
    ],
  },
  pesagensLote: {
    titulo: 'Pesagens dos lotes (peso médio)', icone: '⚖️', explica: 'Uma linha por pesagem: lote, data e peso médio.',
    campos: [
      { ...LOTE, obrigatorio: true },
      { chave: 'data', rotulo: 'Data da pesagem', tipo: 'data', obrigatorio: true, palavras: ['data', 'data da pesagem', 'data pesagem', 'dia', 'pesagem'] },
      { chave: 'peso', rotulo: 'Peso médio (kg)', tipo: 'num', obrigatorio: true, palavras: ['peso medio', 'media', 'peso', 'kg', 'pm', 'peso medio kg', 'media kg', 'peso medio do lote'] },
      { chave: 'cabecas', rotulo: 'Cabeças pesadas', tipo: 'num', palavras: ['cabecas', 'cab', 'qtd', 'qtde', 'quantidade', 'pesados', 'qtd pesada', 'animais', 'n animais', 'cabecas pesadas'] },
      OBS,
    ],
  },
  cria: {
    titulo: 'Vacas, touros e bezerros (Cria)', icone: '🐄', explica: 'Uma linha por animal da Cria: brinco, categoria (vaca, novilha, touro, bezerro), nascimento, mãe.',
    campos: [
      BRINCO,
      { chave: 'categoria', rotulo: 'Categoria', tipo: 'texto', palavras: ['categoria', 'tipo', 'classe', 'categoria animal', 'cat'] },
      SEXO, RACA,
      { chave: 'nascimento', rotulo: 'Nascimento', tipo: 'data', palavras: ['nascimento', 'data de nascimento', 'data nascimento', 'nasc', 'data nasc', 'dn', 'nascido em'] },
      { chave: 'mae', rotulo: 'Brinco da mãe', tipo: 'texto', palavras: ['mae', 'brinco da mae', 'brinco mae', 'n mae', 'matriz', 'mae n'] },
      { chave: 'pai', rotulo: 'Pai (touro ou sêmen)', tipo: 'texto', palavras: ['pai', 'touro', 'semen', 'reprodutor', 'touro pai'] },
      { chave: 'grupo', rotulo: 'Grupo de manejo', tipo: 'texto', palavras: ['grupo', 'grupo de manejo', 'lote', 'retiro', 'manejo grupo'] },
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', palavras: ['nome', 'apelido', 'nome do animal'] },
      { chave: 'chip', rotulo: 'Chip (RFID)', tipo: 'texto', palavras: ['chip', 'rfid', 'eletronico', 'brinco eletronico', 'bastao'] },
      { chave: 'sisbov', rotulo: 'SISBOV', tipo: 'texto', palavras: ['sisbov', 'pnib', 'codigo sisbov', 'bnd'] },
      OBS,
    ],
  },
  financeiro: {
    titulo: 'Despesas e receitas', icone: '💵', explica: 'Uma linha por lançamento: data, descrição e valor (ou colunas de entrada e saída).',
    campos: [
      { chave: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true, palavras: ['data', 'dia', 'data pagamento', 'data do pagamento', 'vencimento', 'data lancamento', 'pago em'] },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto', palavras: ['descricao', 'historico', 'item', 'discriminacao', 'produto', 'servico', 'fornecedor', 'despesa', 'o que', 'detalhe', 'referente'] },
      { chave: 'valor', rotulo: 'Valor (R$)', tipo: 'num', palavras: ['valor', 'valor r', 'total', 'r', 'quantia', 'preco total', 'valor total', 'valor pago', 'montante'] },
      { chave: 'entrada', rotulo: 'Entrada / receita (R$)', tipo: 'num', palavras: ['entrada', 'entradas', 'receita', 'receitas', 'credito', 'recebido', 'recebimento'] },
      { chave: 'saida', rotulo: 'Saída / despesa (R$)', tipo: 'num', palavras: ['saida', 'saidas', 'despesas', 'debito', 'pago', 'pagamento', 'gasto', 'gastos', 'despesa'] },
      { chave: 'categoria', rotulo: 'Categoria', tipo: 'texto', palavras: ['categoria', 'conta', 'tipo de despesa', 'classificacao', 'centro de custo', 'plano de contas', 'grupo'] },
      { chave: 'tipo', rotulo: 'Despesa ou receita', tipo: 'texto', palavras: ['tipo', 'natureza', 'd c', 'entrada saida', 'e s', 'despesa receita'] },
      LOTE,
    ],
  },
};
export const ORDEM_TIPOS: TipoDado[] = ['lotes', 'animais', 'pesagensLote', 'cria', 'financeiro'];

/** Prefixo da coluna "peso do dia": uma coluna de peso para cada pesagem (planilha larga). */
export const PESO_DIA = 'pesoDia:';

// ---------- Leitura de valores ----------

/** Número do jeito que o brasileiro escreve: "1.234,5", "320,5", "R$ 2.610,00", "320 kg", "0.850". */
export function lerNumero(c: Cel): number | null {
  if (c == null || ehDataCel(c)) return null;
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  let s = c.trim();
  if (!s) return null;
  const negativo = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^R\$\s*/i, '')) || /-\s*$/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const v = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (v >= 0 && p >= 0) {
    s = v > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (v >= 0) {
    s = (s.match(/,/g)!.length > 1 || /^\d{1,3}(,\d{3}){2,}$/.test(s)) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (p >= 0) {
    // "1.234" e "12.500.000": milhar. "320.5", "0.850": decimal.
    if (s.match(/\./g)!.length > 1 || /^[1-9]\d{0,2}\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? (negativo ? -n : n) : null;
}

/** Peso por cabeça em kg. "352.500" (balança que escreve três casas) é 352,5 kg: como milhar daria 352 toneladas. */
export function lerPeso(c: Cel): number | null {
  const n = lerNumero(c);
  return n != null && n > 2000 && typeof c === 'string' && /^\s*\d{1,3}\.\d{3}\s*(kg)?\s*$/i.test(c) ? n / 1000 : n;
}

const MESES: Record<string, number> = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const iso = (a: number, m: number, d: number): string | null => {
  if (a < 100) a += a >= 70 ? 1900 : 2000;
  const dt = new Date(Date.UTC(a, m - 1, d));
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (a < 1990 || a > 2100) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/**
 * Data em AAAA-MM-DD: célula de data do Excel, número de série, "10/01/2026", "10/1/26", "2026-01-10", "10-jan-2026".
 * Sem ano ("10/01", comum na ficha de papel): usa o ano de "hoje" (ou o anterior, se ficaria no futuro).
 */
export function lerData(c: Cel, hoje: string): string | null {
  if (c == null) return null;
  if (ehDataCel(c)) return c.data;
  if (typeof c === 'number') return c >= 25000 && c <= 80000 ? dataDoSerial(c) : null;
  const s = c.trim().toLowerCase();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2}|\d{4})\b/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})\s*(?:de\s*)?[-/. ]?\s*([a-zç]{3})[a-zç]*\.?\s*(?:de\s*)?[-/. ]?\s*(\d{2}|\d{4})\b/.exec(s);
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1]);
  // Sem ano: "10/01" ou "10 jan".
  let dia: number | null = null, mes: number | null = null;
  m = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})$/.exec(s);
  if (m) { dia = +m[1]; mes = +m[2]; }
  else {
    m = /^(\d{1,2})\s*(?:de\s*)?[-/. ]?\s*([a-zç]{3})[a-zç]*\.?$/.exec(s);
    if (m && MESES[m[2]]) { dia = +m[1]; mes = MESES[m[2]]; }
  }
  if (dia && mes) {
    const ano = Number(hoje.slice(0, 4));
    const d = iso(ano, mes, dia);
    return d && d > hoje ? iso(ano - 1, mes, dia) : d;
  }
  if (/^\d{5}$/.test(s)) return dataDoSerial(Number(s));
  return null;
}

export function lerSexo(c: Cel): Sexo | null {
  const s = normalizar(textoCel(c));
  if (!s) return null;
  if (/^(m|ma|macho|machos|boi|bois|garrote|garrotes|novilho|novilhos|touro|touros|tourinho|bezerro|bezerros|mamote)$/.test(s)) return 'macho';
  if (/^(f|fe|femea|femeas|vaca|vacas|novilha|novilhas|bezerra|bezerras|matriz|matrizes|mamota)$/.test(s)) return 'femea';
  if (/^(mi|misto|mista|mistos|ambos|m f|mf)$/.test(s)) return 'misto';
  return null;
}

export function lerFase(c: Cel): Fase | null {
  const s = normalizar(textoCel(c));
  if (!s) return null;
  if (/\brip\b/.test(s)) return 'rip';
  if (/\btip\b/.test(s)) return 'tip';
  if (/confin/.test(s)) return 'confinamento';
  // "Recria" e "Engorda a pasto" saíram do app (eram o mesmo que RIP e TIP): a planilha antiga entra na equivalente.
  if (/(engorda|terminacao|termin)/.test(s)) return 'tip';
  if (/recria/.test(s)) return 'rip';
  if (/\bcria\b/.test(s)) return 'cria';
  for (const [k, v] of Object.entries(FASES)) if (normalizar(v) === s || k === s) return k as Fase;
  return null;
}

/** Categoria da Cria pela palavra da planilha; a palavra também diz o sexo (bezerra, vaca). */
export function lerCategoriaCria(c: Cel): { categoria: CategoriaCria; sexo?: 'macho' | 'femea' } | null {
  const s = normalizar(textoCel(c));
  if (!s) return null;
  if (/(vaca|matriz|matrizes|parida|solteira|prenhe|multipara|primipara)/.test(s)) return { categoria: 'matriz', sexo: 'femea' };
  if (/novilh?a/.test(s)) return { categoria: 'novilha', sexo: 'femea' };
  if (/(touro|reprodutor)/.test(s)) return { categoria: 'touro', sexo: 'macho' };
  if (/bezerra/.test(s)) return { categoria: 'bezerro', sexo: 'femea' };
  if (/(bezerro|cria|mamote)/.test(s)) return { categoria: 'bezerro', sexo: /mamota/.test(s) ? 'femea' : 'macho' };
  return null;
}

/** Categoria do lançamento pela coluna de categoria ou pela descrição ("diesel" → combustível). */
export function lerCategoriaFin(texto: string, tipo: 'despesa' | 'receita'): Categoria {
  const s = normalizar(texto);
  if (tipo === 'receita') return /(venda|vendi|boi|bois|vaca|novilh|garrote|bezerr|gado|abate|frigorifico|arroba)/.test(s) ? 'venda_animais' : 'outras_receitas';
  const regras: [RegExp, Categoria][] = [
    [/(vacina|remedio|vermifug|ivermect|carrapat|antibiot|veterinari|sanidade|aftosa|brucelose|mosca|bicheira|medicamento|seringa)/, 'sanidade'],
    // nutrição antes de "pasto" e "mão de obra": "sal mineral para o pasto", "ração (trato)"...
    [/(racao|sal mineral|sal proteinado|\bsal\b|mineral|proteinado|suplement|nucleo|milho|farelo|ureia|silagem|ddg|caroco|polpa citrica|casquinha|\btrato\b|concentrado|creep|nutricao)/, 'nutricao'],
    [/(salario|diarista|diaria|peao|vaqueiro|funcionario|empregado|folha|ferias|decimo|fgts|inss|mao de obra|empreita)/, 'mao_obra'],
    [/(diesel|gasolina|combustivel|oleo|etanol|alcool|energia|luz|eletric|cemig|copel|enel|celesc|cpfl|equatorial|energisa)/, 'combustivel'],
    [/(frete|transporte|caminhao|carreta)/, 'frete'],
    [/(arrend|aluguel|pasto|adubo|semente|calcario|plantio|herbicida|roçada|rocada|formacao)/, 'pasto'],
    [/(imposto|itr|gta|taxa|funrural|ccir|car\b|cartorio|iagro|idaf|iagro|agrodefesa|emissao)/, 'impostos'],
    [/(cerca|arame|conserto|manutencao|reforma|mourao|mouroes|curral|bebedouro|peca|pecas|oficina|pneu|ferramenta)/, 'manutencao'],
    [/(compra.*(boi|gado|bezerr|garrote|novilh|vaca)|bezerros|garrotes|leilao)/, 'compra_animais'],
  ];
  for (const [re, cat] of regras) if (re.test(s)) return cat;
  return 'outros';
}

// ---------- Cabeçalho e colunas ----------

/** Nota de quanto o nome da coluna combina com o campo (0 = nada). */
function notaNome(h: string, c: Campo): number {
  if (!h) return 0;
  const hp = h.split(' ');
  let melhor = 0;
  for (const p0 of c.palavras) {
    const p = normalizar(p0);
    if (h === p) return 10 + p.length / 100;
    const pp = p.split(' ');
    if (pp.every((x) => hp.includes(x))) melhor = Math.max(melhor, 5 + pp.length + (hp[0] === pp[0] ? 1 : 0) - (hp.length - pp.length) * 0.3);
    else if (pp.length === 1 && p.length >= 4 && hp.some((x) => x.startsWith(p))) melhor = Math.max(melhor, 3.5);
  }
  return melhor;
}

interface PerfilColuna { num: number; data: number; texto: number; vazias: number }
function perfil(linhas: Cel[][], col: number, hoje: string): PerfilColuna {
  let num = 0, data = 0, texto = 0, vazias = 0;
  for (const l of linhas.slice(0, 200)) {
    const c = l[col];
    if (c == null || c === '') { vazias++; continue; }
    if (ehDataCel(c) || (typeof c === 'string' && /[/-]/.test(c) && lerData(c, hoje))) data++;
    else if (lerNumero(c) != null && !/[a-z]{3}/i.test(String(c))) num++;
    else texto++;
  }
  const n = Math.max(1, num + data + texto);
  return { num: num / n, data: data / n, texto: texto / n, vazias };
}

function notaColuna(h: string, c: Campo, pf: PerfilColuna): number {
  let n = notaNome(h, c);
  if (!n) return 0;
  if (c.tipo === 'num' && pf.num < 0.5) n *= pf.texto > 0.5 ? 0.1 : 0.3;
  if (c.tipo === 'data' && pf.data < 0.5) n *= 0.25;
  if (c.tipo === 'texto' && c.chave !== 'brinco' && c.chave !== 'mae' && c.chave !== 'nome' && c.chave !== 'lote' && pf.num > 0.8) n *= 0.3;
  return n;
}

/** Cabeçalho que é uma data ("10/01/2026", "Peso 10/01", "Pesagem 15-mar"): coluna de peso daquele dia. */
export function dataNoCabecalho(c: Cel, hoje: string): string | null {
  if (ehDataCel(c)) return c.data;
  if (typeof c === 'number') return c >= 25000 && c <= 80000 ? dataDoSerial(c) : null;
  if (typeof c !== 'string') return null;
  const s = c.trim().replace(/^(peso|pesagem|kg|pv)\s*(em|de|do dia|dia)?\s*/i, '').replace(/\s*\(?kg\)?$/i, '');
  return /\d/.test(s) && /[-/.]|[a-z]{3}/i.test(s) ? lerData(s, hoje) : null;
}

/** Linha do cabeçalho: a que tem mais nomes de coluna conhecidos entre as primeiras (planilhas costumam ter título em cima). */
export function acharCabecalho(linhas: Cel[][], hoje: string): number | null {
  let melhor: number | null = null, nota = 0;
  const todos = ORDEM_TIPOS.flatMap((t) => TIPOS[t].campos);
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const l = linhas[i] ?? [];
    const cheias = l.filter((c) => c != null && c !== '');
    if (cheias.length < 1) continue;
    let n = 0;
    for (const c of l) {
      if (c == null) continue;
      if (typeof c === 'string' && todos.some((k) => notaNome(normalizar(c), k) >= 5)) n += 1;
      else if (dataNoCabecalho(c, hoje)) n += 0.6;
    }
    // Cabeçalho é quase todo texto; linha de dados tem números.
    if (cheias.filter((c) => typeof c === 'number').length > cheias.length / 2) n *= 0.3;
    if (n > nota + 0.01) { nota = n; melhor = i; }
  }
  return nota >= 1.5 || (nota >= 1 && (linhas[melhor!]?.filter((c) => c != null).length ?? 0) <= 2) ? melhor : null;
}

export interface Leitura {
  /** Nome de cada coluna como está no arquivo (ou "Coluna A"). */
  colunas: string[];
  /** Linhas de dados, com o número da linha no arquivo (1 = primeira). */
  linhas: { n: number; cels: Cel[] }[];
}

export const letraColuna = (i: number): string => { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };

/** Separa o cabeçalho das linhas de dados (tira linhas vazias e de total). */
export function separarLinhas(todas: Cel[][], hoje: string, cab: number | null = acharCabecalho(todas, hoje)): Leitura {
  const ncol = Math.max(0, ...todas.map((l) => l.length));
  const nomes = cab != null ? (todas[cab] ?? []) : [];
  const colunas = Array.from({ length: ncol }, (_, i) => {
    const c = nomes[i];
    const t = c == null ? '' : textoCel(c);
    return t || `Coluna ${letraColuna(i)}`;
  });
  const linhas: Leitura['linhas'] = [];
  todas.forEach((cels, i) => {
    if (cab != null && i <= cab) return;
    const cheias = cels.filter((c) => c != null && c !== '');
    if (!cheias.length) return;
    // Frase solta embaixo ou no meio da tabela (nota, título de bloco): não é linha de dados.
    if (cheias.length === 1 && ncol >= 3 && typeof cheias[0] === 'string' && cheias[0].trim().split(/\s+/).length >= 4) return;
    linhas.push({ n: i + 1, cels });
  });
  return { colunas, linhas };
}

/** Mapa: para cada coluna, o campo (chave) ou null quando a coluna não é usada. */
export type Mapa = (string | null)[];

export function mapearColunas(tipo: TipoDado, leitura: Leitura, hoje: string, cabecalho?: Cel[]): { mapa: Mapa; nota: number } {
  const campos = TIPOS[tipo].campos;
  const cels = leitura.linhas.map((l) => l.cels);
  const perfis = leitura.colunas.map((_, i) => perfil(cels, i, hoje));
  const nomes = leitura.colunas.map((c) => normalizar(c));
  const mapa: Mapa = leitura.colunas.map(() => null);
  let nota = 0;
  // Planilha larga: coluna com data no nome e números embaixo é o peso daquele dia.
  if (tipo === 'animais') {
    leitura.colunas.forEach((nome, i) => {
      const d = dataNoCabecalho(cabecalho?.[i] ?? nome, hoje);
      if (d && perfis[i].num >= 0.5) { mapa[i] = PESO_DIA + d; nota += 4; }
    });
  }
  const pares: { col: number; campo: string; n: number }[] = [];
  nomes.forEach((h, col) => {
    if (mapa[col]) return;
    for (const c of campos) { const n = notaColuna(h, c, perfis[col]); if (n > 0) pares.push({ col, campo: c.chave, n }); }
  });
  pares.sort((a, b) => b.n - a.n);
  const usados = new Set<string>();
  for (const p of pares) {
    if (mapa[p.col] || usados.has(p.campo)) continue;
    mapa[p.col] = p.campo; usados.add(p.campo); nota += p.n;
  }
  const temPesoDia = mapa.some((m) => m?.startsWith(PESO_DIA));
  for (const c of campos) {
    if (!c.obrigatorio) continue;
    if (usados.has(c.chave)) nota += 6;
    else nota -= 12;
  }
  if (tipo === 'animais' && temPesoDia && !usados.has('peso')) nota += 3;
  return { mapa, nota };
}

/** O que é a planilha, pela combinação das colunas (a pessoa pode trocar). */
export function adivinharTipo(leitura: Leitura, hoje: string, cabecalho?: Cel[]): { tipo: TipoDado; mapa: Mapa } {
  const notas = ORDEM_TIPOS.map((tipo) => ({ tipo, ...mapearColunas(tipo, leitura, hoje, cabecalho) }));
  // Lote repetido em várias linhas, com data: é histórico de pesagens, não lista de lotes.
  const lotes = notas.find((n) => n.tipo === 'lotes')!;
  const colNome = lotes.mapa.indexOf('nome');
  if (colNome >= 0 && lotes.mapa.includes('dataEntrada')) {
    const nomesL = leitura.linhas.map((l) => normalizar(textoCel(l.cels[colNome] ?? null))).filter(Boolean);
    if (nomesL.length >= 3 && new Set(nomesL).size <= nomesL.length * 0.7) lotes.nota -= 15;
  }
  // Na Cria pesam as colunas que só ela tem (categoria, nascimento, mãe).
  const cria = notas.find((n) => n.tipo === 'cria')!;
  if (!cria.mapa.some((m) => m === 'categoria' || m === 'nascimento' || m === 'mae')) cria.nota -= 8;
  notas.sort((a, b) => b.nota - a.nota);
  return { tipo: notas[0].tipo, mapa: notas[0].mapa };
}

// ---------- Prévia ----------

export interface Opcoes {
  hoje: string;
  propriedadeId: number;
  /** Data usada quando a planilha não tem coluna de data. */
  dataPadrao: string;
  /** Lote quando a planilha não tem coluna de lote: id de um lote ou "novo". */
  loteDestino: number | 'novo' | null;
  nomeLoteNovo: string;
  /** Fase e sexo dos lotes criados pela importação (quando a planilha não diz). */
  faseNova: Fase;
  sexoNovo: Sexo;
  /** Grupo da Cria quando a planilha não tem coluna de grupo: id ou "novo". */
  grupoDestino: number | 'novo' | null;
  nomeGrupoNovo: string;
}

export interface Existentes {
  lotes: Pick<Lote, 'id' | 'nome' | 'encerrado' | 'controle' | 'qtdCabecas' | 'fase'>[];
  animais: Pick<Animal, 'id' | 'brinco' | 'loteId' | 'grupoId' | 'ativo' | 'saida' | 'sexo'>[];
  pesagens: { loteId: number; data: string }[];
  grupos: Pick<Grupo, 'id' | 'nome' | 'encerrado'>[];
  lancamentos: { data: string; valor: number; descricao?: string; tipo: string }[];
}

export type Ref = { id: number } | { novo: string };
export interface LoteNovo {
  chave: string; nome: string; fase: Fase; sexo: Sexo; controle: 'lote' | 'individual'; cabecas: number; dataEntrada: string;
  pesoEntrada?: number; pesoAlvo?: number; gmdMeta?: number; precoCab?: number; obs?: string;
}
export interface Plano {
  lotes: LoteNovo[];
  pesagensMedia: { lote: Ref; data: string; pesoMedio: number; qtd: number; obs?: string }[];
  /** Animais da Recria/Engorda (com ou sem peso) e pesagens por brinco. */
  animais: { lote: Ref; brinco: string; sexo?: Sexo; raca?: string; obs?: string }[];
  pesagensBrinco: { lote: Ref; data: string; itens: { brinco: string; peso: number; obs?: string }[] }[];
  grupos: { chave: string; nome: string; tipo: TipoGrupo }[];
  cria: { grupo: Ref; brinco: string; categoria: CategoriaCria; sexo: 'macho' | 'femea'; raca?: string; nascimento?: string; mae?: string; /** Mãe que já estava cadastrada (a da própria planilha vai pelo brinco). */ maeId?: number; paiTexto?: string; nome?: string; chip?: string; sisbov?: string; obs?: string }[];
  lancamentos: { data: string; tipo: 'despesa' | 'receita'; categoria: Categoria; valor: number; descricao?: string; lote?: Ref }[];
}
export interface LinhaPrevia { n: number; ok: boolean; texto: string; motivo?: string }
export interface Resumo { lotes: number; animais: number; pesagens: number; grupos: number; lancamentos: number; compras: number }
export interface Previa { linhas: LinhaPrevia[]; resumo: Resumo; plano: Plano; avisos: string[]; faltam: string[] }

const chave = (s: string) => normalizar(s);
const fmtN = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const fmtD = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const cortar = (s: string, n: number) => s.trim().slice(0, n);
const ehTotal = (cels: Cel[]) => {
  const t = cels.find((c) => typeof c === 'string' && c.trim());
  return typeof t === 'string' && /^(total|totais|soma|subtotal|media|médias?|saldo)\b/i.test(normalizar(t));
};

/** Animais que estão na fazenda hoje (sem os vendidos, mortos e os de lote encerrado), pelo brinco. */
function porBrinco(ex: Existentes): Map<string, Existentes['animais']> {
  const lotes = new Map(ex.lotes.map((l) => [l.id!, l]));
  const m = new Map<string, Existentes['animais']>();
  for (const a of ex.animais) {
    if (!estaNoLote(a, a.loteId ? lotes.get(a.loteId) : null)) continue;
    const k = chave(a.brinco);
    m.set(k, [...(m.get(k) ?? []), a]);
  }
  return m;
}

/**
 * A mãe já cadastrada, pelo brinco: a que está na Cria; senão a que já saiu dela ou está num lote (vaca vendida,
 * morta ou em engorda continua sendo a mãe).
 */
function acharMae(ex: Existentes, brinco: string): number | null {
  const iguais = ex.animais.filter((a) => a.sexo !== 'macho' && chave(a.brinco) === chave(brinco));
  const nota = (a: Existentes['animais'][number]) => (a.grupoId ? 2 : 0) + (a.ativo !== false && !a.saida ? 1 : 0);
  return iguais.sort((a, b) => nota(b) - nota(a))[0]?.id ?? null;
}

/** Observação da pesagem: de onde veio + a de cada animal ("1023: manca"), até onde cabe (300 letras). */
export function obsDaPesagem(origem: string, itens: { brinco: string; obs?: string }[]): { texto: string; faltaram: number } {
  const notas = itens.filter((i) => i.obs).map((i) => `${i.brinco}: ${i.obs}`);
  if (!notas.length) return { texto: origem, faltaram: 0 };
  let texto = `${origem}. Obs.: `, postas = 0;
  for (const n of notas) {
    const mais = (postas ? '; ' : '') + n;
    if (texto.length + mais.length > MAX_OBS_PESAGEM) break;
    texto += mais; postas++;
  }
  return postas ? { texto, faltaram: notas.length - postas } : { texto: cortar(`${origem}. Obs.: ${notas[0]}`, MAX_OBS_PESAGEM), faltaram: notas.length - 1 };
}
const MAX_OBS_PESAGEM = 300;

export function montarPrevia(tipo: TipoDado, leitura: Leitura, mapa: Mapa, ex: Existentes, op: Opcoes): Previa {
  const campos = TIPOS[tipo].campos;
  const col = (k: string) => mapa.indexOf(k);
  const faltam = campos.filter((c) => c.obrigatorio && col(c.chave) < 0).map((c) => c.rotulo);
  const plano: Plano = { lotes: [], pesagensMedia: [], animais: [], pesagensBrinco: [], grupos: [], cria: [], lancamentos: [] };
  const linhas: LinhaPrevia[] = [];
  const avisos: string[] = [];
  const vazio: Previa = { linhas, resumo: resumoDe(plano), plano, avisos, faltam };
  if (faltam.length) return vazio;

  const v = (cels: Cel[], k: string): Cel => {
    const i = col(k);
    const c = i >= 0 ? cels[i] ?? null : null;
    return typeof c === 'string' && !c.trim() ? null : c;
  };
  const txt = (cels: Cel[], k: string) => textoCel(v(cels, k)).trim();
  const lotesAtivos = new Map(ex.lotes.filter((l) => !l.encerrado).map((l) => [chave(l.nome), l]));
  const lotesNovos = new Map<string, LoteNovo>();
  /** Lotes novos que alguma linha aceita usa (linha recusada não cria lote). */
  const lotesUsados = new Set<string>();

  /** Lote pelo nome da planilha (ou o escolhido na tela): um que já existe ou um novo. */
  const refLote = (nome: string, extra: { data?: string; controle: 'lote' | 'individual' }): Ref | string => {
    if (!nome) {
      if (op.loteDestino === 'novo') nome = op.nomeLoteNovo.trim() || 'Lote trazido';
      else if (op.loteDestino) return { id: op.loteDestino };
      else return 'Sem lote: escolha o lote lá em cima.';
    }
    const k = chave(nome);
    const ja = lotesAtivos.get(k);
    if (ja) return { id: ja.id! };
    if (nome.length > 80) return 'Nome do lote comprido demais.';
    let n = lotesNovos.get(k);
    if (!n) {
      n = { chave: k, nome: cortar(nome, 80), fase: op.faseNova, sexo: op.sexoNovo, controle: extra.controle, cabecas: 0, dataEntrada: extra.data ?? op.dataPadrao };
      lotesNovos.set(k, n);
    } else if (extra.data && extra.data < n.dataEntrada) n.dataEntrada = extra.data;
    return { novo: k };
  };
  const dataOk = (d: string | null, rotulo: string): string | null => {
    if (!d) return `${rotulo} não entendida`;
    if (d > op.hoje) return `${rotulo} no futuro (${fmtD(d)})`;
    return null;
  };

  if (tipo === 'lotes') {
    const vistos = new Set<string>();
    for (const { n, cels } of leitura.linhas) {
      if (ehTotal(cels)) { linhas.push({ n, ok: false, texto: textoLinha(cels), motivo: 'Linha de total' }); continue; }
      const nome = txt(cels, 'nome');
      const cab = lerNumero(v(cels, 'cabecas'));
      const dataTxt = v(cels, 'dataEntrada');
      const data = dataTxt == null ? op.dataPadrao : lerData(dataTxt, op.hoje);
      const peso = lerPeso(v(cels, 'pesoEntrada'));
      const alvo = lerPeso(v(cels, 'pesoAlvo'));
      let gmd = lerNumero(v(cels, 'gmdMeta'));
      if (gmd != null && gmd > 5 && gmd <= 5000) gmd = gmd / 1000; // GMD em gramas (850 g/dia)
      const preco = lerNumero(v(cels, 'precoCab'));
      const fase = v(cels, 'fase') != null ? lerFase(v(cels, 'fase')) : op.faseNova;
      const sexo = v(cels, 'sexo') != null ? lerSexo(v(cels, 'sexo')) : op.sexoNovo;
      const texto = `${nome || '?'}: ${cab != null ? fmtN(cab) : '?'} cab${peso ? `, ${fmtN(peso)} kg` : ''}${data ? `, entrada ${fmtD(data)}` : ''}`;
      const k = chave(nome);
      const motivo = !nome ? 'Sem o nome do lote'
        : nome.length > 80 ? 'Nome comprido demais (até 80 letras)'
        : lotesAtivos.has(k) ? 'Já existe um lote com esse nome'
        : vistos.has(k) ? 'Lote repetido na planilha'
        : cab == null || !Number.isInteger(cab) || cab < 1 || cab > 1_000_000 ? 'Cabeças precisa ser um número inteiro'
        : dataOk(data, 'Data de entrada')
        ?? (peso != null && (peso < 1 || peso > 2000) ? 'Peso de entrada fora do normal'
          : alvo != null && (alvo < 1 || alvo > 2000) ? 'Peso alvo fora do normal'
          : gmd != null && (gmd < 0 || gmd > 5) ? 'GMD fora do normal'
          : preco != null && (preco < 0 || preco > 10_000_000) ? 'Preço fora do normal'
          : !fase ? `Fase "${txt(cels, 'fase')}" não reconhecida (use Cria, RIP, TIP ou Confinamento)`
          : !sexo ? `Sexo "${txt(cels, 'sexo')}" não reconhecido (use M, F ou Misto)`
          : null);
      if (motivo) { linhas.push({ n, ok: false, texto, motivo }); continue; }
      vistos.add(k);
      plano.lotes.push({
        chave: k, nome: cortar(nome, 80), fase: fase!, sexo: sexo!, controle: 'lote', cabecas: cab!, dataEntrada: data!,
        pesoEntrada: peso ?? undefined, pesoAlvo: alvo ?? undefined, gmdMeta: gmd ?? undefined, precoCab: preco && preco > 0 ? preco : undefined,
        obs: txt(cels, 'obs') ? cortar(txt(cels, 'obs'), 1000) : undefined,
      });
      linhas.push({ n, ok: true, texto });
    }
  }

  if (tipo === 'pesagensLote') {
    const vistas = new Set(ex.pesagens.map((p) => `${p.loteId}|${p.data}`));
    for (const { n, cels } of leitura.linhas) {
      if (ehTotal(cels)) { linhas.push({ n, ok: false, texto: textoLinha(cels), motivo: 'Linha de total' }); continue; }
      const nome = txt(cels, 'lote');
      const data = lerData(v(cels, 'data'), op.hoje);
      const peso = lerPeso(v(cels, 'peso'));
      const cab = lerNumero(v(cels, 'cabecas'));
      const texto = `${nome || '?'}: ${data ? fmtD(data) : '?'}, ${peso != null ? fmtN(peso) + ' kg' : '?'}${cab ? `, ${fmtN(cab)} cab` : ''}`;
      let motivo = !nome ? 'Sem o nome do lote' : dataOk(data, 'Data')
        ?? (peso == null || peso < 1 || peso > 2000 ? 'Peso médio fora do normal'
          : cab != null && (!Number.isInteger(cab) || cab < 1 || cab > 1_000_000) ? 'Cabeças precisa ser um número inteiro' : null);
      let ref: Ref | string | null = null;
      if (!motivo) {
        ref = refLote(nome, { data: data!, controle: 'lote' });
        if (typeof ref === 'string') motivo = ref;
        else if ('id' in ref && vistas.has(`${ref.id}|${data}`)) motivo = 'Esse lote já tem pesagem nesse dia';
        else {
          const k = 'id' in ref ? `${ref.id}|${data}` : `n:${ref.novo}|${data}`;
          if (vistas.has(k)) motivo = 'Pesagem repetida na planilha';
          vistas.add(k);
        }
      }
      if (motivo) { linhas.push({ n, ok: false, texto, motivo }); continue; }
      const r = ref as Ref;
      if ('novo' in r) { const ln = lotesNovos.get(r.novo)!; ln.cabecas = Math.max(ln.cabecas, cab ?? 0); lotesUsados.add(r.novo); }
      plano.pesagensMedia.push({ lote: r, data: data!, pesoMedio: peso!, qtd: cab ?? 0, obs: txt(cels, 'obs') ? cortar(txt(cels, 'obs'), 300) : undefined });
      linhas.push({ n, ok: true, texto });
    }
    // Lote novo sem cabeças na planilha: o número de cabeças fica para conferir depois.
    for (const ln of lotesNovos.values()) {
      if (!lotesUsados.has(ln.chave)) continue;
      if (!ln.cabecas) avisos.push(`O lote novo "${ln.nome}" vai entrar sem o número de cabeças. Confira na tela do lote depois.`);
      const prim = plano.pesagensMedia.filter((p) => 'novo' in p.lote && p.lote.novo === ln.chave).sort((a, b) => a.data.localeCompare(b.data))[0];
      if (prim) { ln.dataEntrada = prim.data; if (!ln.cabecas) ln.cabecas = prim.qtd; }
    }
    for (const p of plano.pesagensMedia) if (!p.qtd) {
      const l = 'id' in p.lote ? ex.lotes.find((x) => x.id === (p.lote as { id: number }).id) : lotesNovos.get(p.lote.novo);
      p.qtd = l ? ('qtdCabecas' in l ? l.qtdCabecas : l.cabecas) : 0;
    }
  }

  if (tipo === 'animais') {
    const colsDia = mapa.map((m, i) => (m?.startsWith(PESO_DIA) ? { i, data: m.slice(PESO_DIA.length) } : null)).filter((x): x is { i: number; data: string } => !!x);
    const temPeso = col('peso') >= 0;
    if (temPeso && col('data') < 0 && !colsDia.length) avisos.push(`Sem coluna de data: os pesos entram com a data ${fmtD(op.dataPadrao)}.`);
    const vistos = new Map<string, number>(); // brinco (no lote) → linha
    const presentes = porBrinco(ex);
    const pesag = new Map<string, { lote: Ref; data: string; itens: { brinco: string; peso: number; obs?: string }[] }>();
    const refKey = (r: Ref) => ('id' in r ? `i${r.id}` : `n${r.novo}`);
    const pesagensExistentes = new Set(ex.pesagens.map((p) => `i${p.loteId}|${p.data}`));
    for (const { n, cels } of leitura.linhas) {
      if (ehTotal(cels)) { linhas.push({ n, ok: false, texto: textoLinha(cels), motivo: 'Linha de total' }); continue; }
      const brinco = txt(cels, 'brinco').replace(/\s+/g, ' ');
      const pesos: { data: string; peso: number }[] = [];
      let motivo: string | null = null;
      if (temPeso && v(cels, 'peso') != null) {
        const p = lerPeso(v(cels, 'peso'));
        const d = col('data') >= 0 && v(cels, 'data') != null ? lerData(v(cels, 'data'), op.hoje) : col('data') >= 0 ? null : op.dataPadrao;
        if (p == null || p < 1 || p > 2000) motivo = `Peso "${txt(cels, 'peso')}" fora do normal`;
        else motivo = dataOk(d, 'Data da pesagem');
        if (!motivo) pesos.push({ data: d!, peso: p! });
      }
      for (const cd of colsDia) {
        const c = cels[cd.i];
        if (c == null || c === '') continue;
        const p = lerPeso(c);
        if (p == null || p < 1 || p > 2000) { motivo = `Peso "${textoCel(c)}" do dia ${fmtD(cd.data)} fora do normal`; break; }
        if (cd.data > op.hoje) { motivo = `Pesagem no futuro (${fmtD(cd.data)})`; break; }
        pesos.push({ data: cd.data, peso: p });
      }
      const nomeLote = txt(cels, 'lote');
      const obs = txt(cels, 'obs') ? cortar(txt(cels, 'obs'), 200) : undefined;
      const texto = `Brinco ${brinco || '?'}${nomeLote ? ` (${nomeLote})` : ''}${pesos.length ? ': ' + pesos.map((p) => `${fmtN(p.peso)} kg em ${fmtD(p.data)}`).join(', ') : ''}${obs ? ` · Obs.: ${obs}` : ''}`;
      if (!motivo && !brinco) motivo = 'Sem o brinco';
      if (!motivo && brinco.length > 30) motivo = 'Brinco comprido demais';
      const sexoC = v(cels, 'sexo');
      const sexo = sexoC != null ? lerSexo(sexoC) : null;
      if (!motivo && sexoC != null && !sexo) motivo = `Sexo "${textoCel(sexoC)}" não reconhecido`;
      let ref: Ref | string | null = null;
      if (!motivo) {
        const primeira = pesos.map((p) => p.data).sort()[0];
        ref = refLote(nomeLote, { data: primeira, controle: 'individual' });
        if (typeof ref === 'string') motivo = ref;
      }
      if (!motivo) {
        const r = ref as Ref;
        const k = `${refKey(r)}|${chave(brinco)}`;
        const iguais = presentes.get(chave(brinco)) ?? [];
        const nesteLote = 'id' in r && iguais.some((a) => a.loteId === r.id);
        const outro = nesteLote ? undefined : iguais[0];
        if (vistos.has(k)) motivo = `Brinco repetido (já está na linha ${vistos.get(k)})`;
        else if (outro && outro.grupoId) motivo = 'Esse brinco já é de um animal da Cria';
        else if (outro) motivo = `Esse brinco já está no lote ${ex.lotes.find((l) => l.id === outro.loteId)?.nome ?? 'outro'}`;
        else for (const p of pesos) if ('id' in r && pesagensExistentes.has(`i${r.id}|${p.data}`)) { motivo = `O lote já tem pesagem em ${fmtD(p.data)}`; break; }
        if (!motivo) vistos.set(k, n);
      }
      if (motivo) { linhas.push({ n, ok: false, texto, motivo }); continue; }
      const r = ref as Ref;
      const raca = txt(cels, 'raca') ? cortar(txt(cels, 'raca'), 40) : undefined;
      const jaNoLote = 'id' in r && (presentes.get(chave(brinco)) ?? []).some((a) => a.loteId === r.id);
      if (!jaNoLote) plano.animais.push({ lote: r, brinco, sexo: sexo && sexo !== 'misto' ? sexo : undefined, raca, obs });
      for (const p of pesos) {
        const k = `${refKey(r)}|${p.data}`;
        let pg = pesag.get(k);
        if (!pg) { pg = { lote: r, data: p.data, itens: [] }; pesag.set(k, pg); }
        pg.itens.push({ brinco, peso: p.peso, obs });
      }
      if ('novo' in r) { lotesNovos.get(r.novo)!.cabecas++; lotesUsados.add(r.novo); }
      linhas.push({ n, ok: true, texto });
    }
    plano.pesagensBrinco = [...pesag.values()].sort((a, b) => a.data.localeCompare(b.data));
    for (const p of plano.pesagensBrinco) {
      const { faltaram } = obsDaPesagem(OBS_FICHA, p.itens);
      if (faltaram) avisos.push(`Muitas observações na pesagem de ${fmtD(p.data)}: ${faltaram} não cabem nela${plano.animais.length ? ' (nos animais novos, cada um fica com a sua)' : ''}. Anote as importantes em Anotações.`);
    }
    for (const ln of lotesNovos.values()) {
      const datas = plano.pesagensBrinco.filter((p) => 'novo' in p.lote && p.lote.novo === ln.chave).map((p) => p.data).sort();
      if (datas.length) ln.dataEntrada = datas[0];
      const sexos = new Set(plano.animais.filter((a) => 'novo' in a.lote && a.lote.novo === ln.chave).map((a) => a.sexo).filter(Boolean));
      if (sexos.size === 1) ln.sexo = [...sexos][0]!; else if (sexos.size > 1) ln.sexo = 'misto';
    }
  }

  if (tipo === 'cria') {
    const ativos = porBrinco(ex);
    const gruposAtivos = new Map(ex.grupos.filter((g) => !g.encerrado).map((g) => [chave(g.nome), g]));
    const gruposNovos = new Map<string, { chave: string; nome: string; tipo: TipoGrupo; cats: Set<CategoriaCria> }>();
    const vistos = new Map<string, number>();
    const refGrupo = (nome: string): Ref | string => {
      if (!nome) {
        if (op.grupoDestino === 'novo') nome = op.nomeGrupoNovo.trim() || 'Rebanho trazido';
        else if (op.grupoDestino) return { id: op.grupoDestino };
        else return 'Sem grupo: escolha o grupo lá em cima.';
      }
      const k = chave(nome);
      const ja = gruposAtivos.get(k);
      if (ja) return { id: ja.id! };
      if (!gruposNovos.has(k)) gruposNovos.set(k, { chave: k, nome: cortar(nome, 80), tipo: 'misto', cats: new Set() });
      return { novo: k };
    };
    for (const { n, cels } of leitura.linhas) {
      if (ehTotal(cels)) { linhas.push({ n, ok: false, texto: textoLinha(cels), motivo: 'Linha de total' }); continue; }
      const brinco = txt(cels, 'brinco').replace(/\s+/g, ' ');
      const catC = v(cels, 'categoria');
      const cat = catC != null ? lerCategoriaCria(catC) : null;
      const sexoC = v(cels, 'sexo');
      const sexoL = sexoC != null ? lerSexo(sexoC) : null;
      const nascC = v(cels, 'nascimento');
      const nasc = nascC != null ? lerData(nascC, op.hoje) : null;
      const sisbov = txt(cels, 'sisbov').replace(/\D/g, '');
      const mae = txt(cels, 'mae');
      const nomeGrupo = txt(cels, 'grupo');
      const texto = `Brinco ${brinco || '?'}${cat ? ` (${cat.categoria === 'matriz' ? 'vaca' : cat.categoria})` : catC != null ? ` (${textoCel(catC)})` : ''}${nasc ? `, nasceu ${fmtD(nasc)}` : ''}${mae ? `, mãe ${mae}` : ''}`;
      const sexo = (sexoL === 'macho' || sexoL === 'femea' ? sexoL : null) ?? cat?.sexo ?? null;
      const categoria: CategoriaCria | null = cat?.categoria ?? (sexo === 'macho' ? 'touro' : sexo === 'femea' ? 'matriz' : null);
      let motivo = !brinco ? 'Sem o brinco'
        : brinco.length > 30 ? 'Brinco comprido demais'
        : catC != null && !cat ? `Categoria "${textoCel(catC)}" não reconhecida (use vaca, novilha, touro ou bezerro)`
        : !categoria ? 'Falta a categoria ou o sexo'
        : sexoL === 'femea' && categoria === 'touro' ? 'Touro marcado como fêmea'
        : sexoL === 'macho' && (categoria === 'matriz' || categoria === 'novilha') ? 'Vaca ou novilha marcada como macho'
        : nascC != null && !nasc ? 'Data de nascimento não entendida'
        : nasc && nasc > op.hoje ? 'Nascimento no futuro'
        : sisbov && sisbov.length !== 15 ? 'O SISBOV tem 15 números'
        : ativos.has(chave(brinco)) ? 'Já existe um animal com esse brinco'
        : vistos.has(chave(brinco)) ? `Brinco repetido (já está na linha ${vistos.get(chave(brinco))})`
        : null;
      let ref: Ref | string | null = null;
      if (!motivo) { ref = refGrupo(nomeGrupo); if (typeof ref === 'string') motivo = ref; }
      if (motivo) { linhas.push({ n, ok: false, texto, motivo }); continue; }
      vistos.set(chave(brinco), n);
      const r = ref as Ref;
      if ('novo' in r) gruposNovos.get(r.novo)!.cats.add(categoria!);
      plano.cria.push({
        grupo: r, brinco, categoria: categoria!, sexo: sexo!, nascimento: nasc ?? undefined, mae: mae || undefined,
        raca: txt(cels, 'raca') ? cortar(txt(cels, 'raca'), 40) : undefined, paiTexto: txt(cels, 'pai') ? cortar(txt(cels, 'pai'), 60) : undefined,
        nome: txt(cels, 'nome') ? cortar(txt(cels, 'nome'), 40) : undefined, chip: txt(cels, 'chip') ? cortar(txt(cels, 'chip'), 30) : undefined,
        sisbov: sisbov || undefined, obs: txt(cels, 'obs') ? cortar(txt(cels, 'obs'), 300) : undefined,
      });
      linhas.push({ n, ok: true, texto });
    }
    // A mãe precisa ser uma fêmea já cadastrada ou que vem na mesma planilha.
    const daPlanilha = new Set(plano.cria.filter((a) => a.sexo === 'femea').map((a) => chave(a.brinco)));
    for (const a of plano.cria) {
      if (!a.mae || (daPlanilha.has(chave(a.mae)) && chave(a.mae) !== chave(a.brinco))) continue;
      a.maeId = acharMae(ex, a.mae) ?? undefined;
      if (a.maeId) continue;
      avisos.push(`A mãe "${a.mae}" do brinco ${a.brinco} não está cadastrada: o bezerro entra sem a mãe.`);
      a.mae = undefined;
    }
    const TIPO_DA_CAT: Record<CategoriaCria, TipoGrupo> = { matriz: 'matrizes', novilha: 'novilhas', touro: 'touros', bezerro: 'bezerros' };
    plano.grupos = [...gruposNovos.values()].map((g) => ({ chave: g.chave, nome: g.nome, tipo: g.cats.size === 1 ? TIPO_DA_CAT[[...g.cats][0]] : 'misto' }));
  }

  if (tipo === 'financeiro') {
    const vistos = new Set(ex.lancamentos.map((l) => `${l.data}|${l.tipo}|${Math.round(l.valor * 100)}|${chave(l.descricao ?? '')}`));
    for (const { n, cels } of leitura.linhas) {
      if (ehTotal(cels)) { linhas.push({ n, ok: false, texto: textoLinha(cels), motivo: 'Linha de total ou saldo' }); continue; }
      const data = lerData(v(cels, 'data'), op.hoje);
      const desc = txt(cels, 'descricao');
      const tipoTxt = normalizar(txt(cels, 'tipo'));
      const valor = lerNumero(v(cels, 'valor'));
      const ent = lerNumero(v(cels, 'entrada'));
      const sai = lerNumero(v(cels, 'saida'));
      let tipoL: 'despesa' | 'receita' | null = null, val: number | null = null;
      if (ent && Math.abs(ent) > 0) { tipoL = 'receita'; val = Math.abs(ent); }
      else if (sai && Math.abs(sai) > 0) { tipoL = 'despesa'; val = Math.abs(sai); }
      else if (valor != null && valor !== 0) {
        val = Math.abs(valor);
        tipoL = /^(r|c|e|receita|receitas|entrada|entradas|credito|venda|recebimento)\b/.test(tipoTxt) ? 'receita'
          : /^(d|s|despesa|despesas|saida|saidas|debito|pagamento|gasto)\b/.test(tipoTxt) ? 'despesa'
          : valor < 0 ? 'despesa' : (col('tipo') < 0 ? 'despesa' : null);
      }
      const texto = `${data ? fmtD(data) : '?'}: ${desc || 'sem descrição'}${val != null ? ` — R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}${tipoL ? ` (${tipoL})` : ''}`;
      const k = `${data}|${tipoL}|${Math.round((val ?? 0) * 100)}|${chave(desc)}`;
      const motivo = dataOk(data, 'Data')
        ?? (val == null ? 'Sem valor' : val > 1_000_000_000 ? 'Valor grande demais'
          : !tipoL ? `Não deu para saber se "${txt(cels, 'tipo')}" é despesa ou receita`
          : vistos.has(k) ? 'Já lançado (mesma data, valor e descrição)' : null);
      let lote: Ref | undefined;
      const nomeLote = txt(cels, 'lote');
      if (!motivo && nomeLote) {
        const l = lotesAtivos.get(chave(nomeLote)) ?? ex.lotes.find((x) => chave(x.nome) === chave(nomeLote));
        if (l) lote = { id: l.id! };
        else avisos.push(`Linha ${n}: o lote "${nomeLote}" não existe; o lançamento entra como custo geral da fazenda.`);
      }
      if (motivo) { linhas.push({ n, ok: false, texto, motivo }); continue; }
      vistos.add(k);
      const catTxt = txt(cels, 'categoria');
      plano.lancamentos.push({ data: data!, tipo: tipoL!, categoria: lerCategoriaFin(`${catTxt} ${desc}`, tipoL!), valor: Math.round(val! * 100) / 100, descricao: desc ? cortar(desc, 120) : undefined, lote });
      linhas.push({ n, ok: true, texto });
    }
  }

  for (const k of [...lotesNovos.keys()]) if (!lotesUsados.has(k)) lotesNovos.delete(k);
  plano.lotes.push(...lotesNovos.values());
  return { linhas, resumo: resumoDe(plano), plano, avisos, faltam };
}

function textoLinha(cels: Cel[]): string {
  return cels.map((c) => textoCel(c)).filter(Boolean).join(' · ').slice(0, 120);
}

function resumoDe(p: Plano): Resumo {
  return {
    lotes: p.lotes.length,
    animais: p.animais.length + p.cria.length,
    pesagens: p.pesagensMedia.length + p.pesagensBrinco.length + p.lotes.filter((l) => l.pesoEntrada).length,
    grupos: p.grupos.length,
    lancamentos: p.lancamentos.length,
    compras: p.lotes.filter((l) => l.precoCab).length,
  };
}

/** Frase curta do que vai entrar: "2 lotes novos, 120 animais e 3 pesagens". */
export function fraseResumo(r: Resumo): string {
  const partes: string[] = [];
  const p = (n: number, um: string, varios: string) => { if (n) partes.push(`${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`); };
  p(r.lotes, 'lote novo', 'lotes novos');
  p(r.grupos, 'grupo novo', 'grupos novos');
  p(r.animais, 'animal', 'animais');
  p(r.pesagens, 'pesagem', 'pesagens');
  p(r.compras, 'compra de gado', 'compras de gado');
  p(r.lancamentos, 'lançamento de dinheiro', 'lançamentos de dinheiro');
  if (!partes.length) return 'nada';
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

// ---------- Gravar e desfazer ----------

export async function carregarExistentes(): Promise<Existentes> {
  const [lotes, animais, pesagens, grupos, lancamentos] = await Promise.all([
    db.lotes.toArray(), db.animais.toArray(), db.pesagens.toArray(), db.grupos.toArray(), db.lancamentos.toArray(),
  ]);
  return {
    lotes, animais, grupos,
    pesagens: pesagens.map((p) => ({ loteId: p.loteId, data: p.data })),
    lancamentos: lancamentos.map((l) => ({ data: l.data, valor: l.valor, descricao: l.descricao, tipo: l.tipo })),
  };
}

export interface Importacao {
  /** O que foi criado (para o "Desfazer"). */
  criados: { tabela: 'lotes' | 'pesagens' | 'animais' | 'grupos' | 'lancamentos'; id: number }[];
  /** Cabeças que a importação somou em cada lote que já existia (o "Desfazer" tira só elas). */
  cabecasSomadas: { loteId: number; qtd: number }[];
  resumo: Resumo;
  lotes: number[];
}

const OBS_TRAZIDO = 'Trazida da planilha';
/** Origem da ficha de papel (a tela usa ao gravar). */
export const OBS_FICHA = 'Trazida da ficha de papel';

/** Grava tudo de uma vez (se algo falhar, nada fica gravado). */
export async function gravarPlano(plano: Plano, propriedadeId: number, origem = OBS_TRAZIDO): Promise<Importacao> {
  const agora = Date.now();
  const criados: Importacao['criados'] = [];
  const cabecasSomadas: Importacao['cabecasSomadas'] = [];
  await db.transaction('rw', [db.lotes, db.pesagens, db.animais, db.grupos, db.lancamentos, db.vendas], async () => {
    const idLote = new Map<string, number>();
    const loteDe = (r: Ref) => ('id' in r ? r.id : idLote.get(r.novo)!);
    for (const l of plano.lotes) {
      const id = await db.lotes.add({
        propriedadeId, nome: l.nome, fase: l.fase, sexo: l.sexo, controle: l.controle, qtdCabecas: l.cabecas, dataEntrada: l.dataEntrada,
        pesoAlvo: l.pesoAlvo ?? null, gmdMeta: l.gmdMeta ?? null, obs: l.obs, criadoEm: agora,
      });
      idLote.set(l.chave, id);
      criados.push({ tabela: 'lotes', id });
      if (l.pesoEntrada) {
        criados.push({ tabela: 'pesagens', id: await db.pesagens.add({ loteId: id, data: l.dataEntrada, tipo: 'media', pesoMedio: l.pesoEntrada, qtdPesada: l.cabecas, obs: 'Entrada', criadoEm: agora }) });
      }
      if (l.precoCab) {
        const valor = custoCompra(l.cabecas, l.precoCab, 0, 0, 0);
        criados.push({ tabela: 'lancamentos', id: await db.lancamentos.add({
          data: l.dataEntrada, tipo: 'despesa', categoria: 'compra_animais', descricao: `${l.cabecas} cab × R$ ${l.precoCab.toLocaleString('pt-BR')} (${origem.toLowerCase()})`,
          valor: Math.round(valor * 100) / 100, loteId: id, origem: 'compra_lote', refId: id,
          compraQtd: l.cabecas, compraPreco: l.precoCab, compraComissao: 0, compraFrete: 0, compraNf: 0, criadoEm: agora,
        }) });
      }
    }
    for (const p of plano.pesagensMedia) {
      criados.push({ tabela: 'pesagens', id: await db.pesagens.add({ loteId: loteDe(p.lote), data: p.data, tipo: 'media', pesoMedio: p.pesoMedio, qtdPesada: p.qtd, obs: p.obs ?? origem, criadoEm: agora }) });
    }
    // Animais da Recria/Engorda e pesagens por brinco.
    const porLote = new Map<number, Map<string, number>>();
    const animaisDoLote = async (loteId: number) => {
      let m = porLote.get(loteId);
      if (!m) {
        m = new Map((await db.animais.where('loteId').equals(loteId).filter((a) => estaNoLote(a)).toArray()).map((a) => [chave(a.brinco), a.id!]));
        porLote.set(loteId, m);
      }
      return m;
    };
    for (const a of plano.animais) {
      const loteId = loteDe(a.lote);
      const m = await animaisDoLote(loteId);
      const k = chave(a.brinco);
      if (m.has(k)) continue;
      const id = await db.animais.add({ loteId, brinco: a.brinco.trim(), sexo: a.sexo, raca: a.raca, obs: a.obs, ativo: true, criadoEm: agora });
      m.set(k, id);
      criados.push({ tabela: 'animais', id });
    }
    for (const p of plano.pesagensBrinco) {
      const loteId = loteDe(p.lote);
      const m = await animaisDoLote(loteId);
      const pesos = p.itens.map((i) => ({ animalId: m.get(chave(i.brinco))!, peso: i.peso })).filter((x) => x.animalId);
      if (!pesos.length) continue;
      // Observação de cada animal (ex.: "1023: manca") fica na pesagem, que aparece na ficha do lote.
      const obs = obsDaPesagem(origem, p.itens).texto;
      criados.push({ tabela: 'pesagens', id: await db.pesagens.add({ loteId, data: p.data, tipo: 'individual', pesoMedio: media(pesos.map((x) => x.peso))!, qtdPesada: pesos.length, pesos, obs, criadoEm: agora }) });
    }
    const novos = new Set(idLote.values());
    // Lote que já existia e ganhou animais: as cabeças acompanham (como na pesagem por brinco).
    const trazidos = new Set(criados.filter((c) => c.tabela === 'animais').map((c) => c.id));
    for (const loteId of porLote.keys()) {
      if (novos.has(loteId)) continue;
      const lote = await db.lotes.get(loteId);
      if (lote?.controle !== 'individual') continue;
      const todos = await db.animais.where('loteId').equals(loteId).toArray();
      const antes = todos.filter((a) => estaNoLote(a) && !trazidos.has(a.id!));
      const qtd = cabecasComBrincosNovos(lote, antes.map((a) => a.criadoEm), todos.filter((a) => trazidos.has(a.id!)).length, await sairamSemBrinco(loteId, todos));
      if (qtd > lote.qtdCabecas) {
        cabecasSomadas.push({ loteId, qtd: qtd - lote.qtdCabecas });
        await db.lotes.update(loteId, { qtdCabecas: qtd });
      }
    }
    // Cria: grupos novos, depois os animais, depois a mãe de cada um (pode estar mais abaixo na planilha).
    const idGrupo = new Map<string, number>();
    for (const g of plano.grupos) {
      const id = await db.grupos.add({ propriedadeId, nome: g.nome, tipo: g.tipo, criadoEm: agora });
      idGrupo.set(g.chave, id);
      criados.push({ tabela: 'grupos', id });
    }
    const idCria = new Map<string, number>();
    for (const a of plano.cria) {
      const id = await db.animais.add({
        grupoId: 'id' in a.grupo ? a.grupo.id : idGrupo.get(a.grupo.novo)!, loteId: null, brinco: a.brinco.trim(), categoria: a.categoria, sexo: a.sexo, raca: a.raca,
        nascimento: a.nascimento ?? null, paiTexto: a.paiTexto, nome: a.nome, chip: a.chip, sisbov: a.sisbov, obs: a.obs, ativo: true, criadoEm: agora,
      });
      idCria.set(chave(a.brinco), id);
      criados.push({ tabela: 'animais', id });
    }
    const maes = plano.cria.filter((a) => a.mae);
    if (maes.length) {
      for (const a of maes) {
        const maeId = a.maeId ?? idCria.get(chave(a.mae!));
        const id = idCria.get(chave(a.brinco));
        if (maeId && id && maeId !== id) await db.animais.update(id, { maeId });
      }
    }
    for (const l of plano.lancamentos) {
      criados.push({ tabela: 'lancamentos', id: await db.lancamentos.add({ data: l.data, tipo: l.tipo, categoria: l.categoria, valor: l.valor, descricao: l.descricao, loteId: l.lote ? loteDe(l.lote) : null, origem: 'manual', criadoEm: agora }) });
    }
  });
  return { criados, cabecasSomadas, resumo: resumoDe(plano), lotes: criados.filter((c) => c.tabela === 'lotes').map((c) => c.id) };
}

/** Desfaz a importação: tudo o que entrou vai para a Lixeira (um pacote só) e as cabeças dos lotes voltam. */
export async function desfazerImportacao(imp: Importacao): Promise<string | null> {
  return naLixeira(async () => {
    for (const c of imp.cabecasSomadas) {
      const lote = await db.lotes.get(c.loteId);
      if (lote) await db.lotes.update(c.loteId, { qtdCabecas: Math.max(0, lote.qtdCabecas - c.qtd) });
    }
    // Ordem inversa: pesagens e lançamentos antes dos animais, animais antes dos lotes e grupos.
    const ordem: Importacao['criados'][number]['tabela'][] = ['lancamentos', 'pesagens', 'animais', 'grupos', 'lotes'];
    for (const t of ordem) {
      const ids = imp.criados.filter((c) => c.tabela === t).map((c) => c.id);
      if (ids.length) await db.table(t).bulkDelete(ids);
    }
  });
}

// ---------- Planilha modelo ----------

/** Abas da planilha modelo (uma por tipo), com exemplo preenchido, para quem quer começar do zero. */
export function abasModelo(hoje: string): { titulo: string; cabecalho: string[]; linhas: (string | number | { data: string })[][]; nota: string }[] {
  const d = (dias: number) => ({ data: new Date(Date.parse(hoje) - dias * 86400000).toISOString().slice(0, 10) });
  return [
    { titulo: 'Lotes', cabecalho: ['Lote', 'Cabeças', 'Fase', 'Sexo', 'Data de entrada', 'Peso de entrada', 'Peso alvo', 'GMD meta', 'Preço por cabeça', 'Observação'],
      linhas: [['Garrotes Nelore', 30, 'Recria', 'M', d(90), 260, 450, 0.7, 3260, ''], ['Novilhas 4º lote', 40, 'RIP', 'F', d(60), 230, 380, 0.75, 2610, '']],
      nota: 'Uma linha por lote. Fase: Cria, RIP (recria), TIP (engorda/terminação) ou Confinamento. Sexo: M, F ou Misto.' },
    { titulo: 'Pesos por brinco', cabecalho: ['Brinco', 'Lote', 'Sexo', 'Raça', 'Data', 'Peso'],
      linhas: [['101', 'Garrotes Nelore', 'M', 'Nelore', d(30), 312], ['102', 'Garrotes Nelore', 'M', 'Nelore', d(30), 298.5]],
      nota: 'Uma linha por animal. Também pode ter uma coluna de peso para cada dia, com a data no nome da coluna.' },
    { titulo: 'Pesagens dos lotes', cabecalho: ['Lote', 'Data', 'Peso médio', 'Cabeças'],
      linhas: [['Garrotes Nelore', d(60), 281, 30], ['Garrotes Nelore', d(30), 302, 30]],
      nota: 'Uma linha por pesagem do lote (peso médio).' },
    { titulo: 'Cria', cabecalho: ['Brinco', 'Categoria', 'Raça', 'Nascimento', 'Mãe', 'Grupo'],
      linhas: [['V-210', 'Vaca', 'Nelore', d(2200), '', 'Vacas paridas'], ['B-35', 'Bezerra', 'Nelore', d(120), 'V-210', 'Vacas paridas'], ['T-01', 'Touro', 'Nelore', d(1800), '', 'Touros']],
      nota: 'Categoria: vaca, novilha, touro, bezerro ou bezerra. Mãe: o brinco da vaca.' },
    { titulo: 'Dinheiro', cabecalho: ['Data', 'Descrição', 'Entrada', 'Saída', 'Lote'],
      linhas: [[d(20), 'Diesel do trator', '', 850, ''], [d(15), 'Vacina aftosa', '', 420, 'Garrotes Nelore'], [d(5), 'Venda de 10 vacas', 32000, '', '']],
      nota: 'Uma linha por lançamento. Use a coluna Entrada para receitas e Saída para despesas (ou uma coluna Valor e outra Tipo).' },
  ];
}

// ---------- Foto da ficha de papel ----------

export interface FichaLida { colunas: string[]; linhas: (string | null)[][]; dataGeral: string | null; loteGeral: string | null }

/**
 * A ficha lida pela foto vira uma "aba" como a da planilha (primeira linha = nomes das colunas).
 * Data ou lote escritos no alto da ficha viram uma coluna a mais, repetida em todas as linhas.
 * Com "antes", junta mais uma página: colunas de mesmo nome se encontram, as novas vão para o fim.
 */
export function abaDaFicha(f: FichaLida, antes?: { nome: string; linhas: Cel[][] }): { nome: string; linhas: Cel[][] } {
  const cols = [...f.colunas];
  const linhas = f.linhas.map((l) => cols.map((_, i) => l[i] ?? null) as Cel[]);
  const tem = (re: RegExp) => cols.some((c) => re.test(normalizar(c)));
  if (f.dataGeral && !tem(/\bdata\b|\bdia\b/)) { cols.push('Data (alto da ficha)'); linhas.forEach((l) => l.push(f.dataGeral)); }
  if (f.loteGeral && !tem(/\blote\b|\bgrupo\b/)) { cols.push('Lote (alto da ficha)'); linhas.forEach((l) => l.push(f.loteGeral)); }
  if (!antes || !antes.linhas.length) return { nome: 'Ficha de papel', linhas: [cols, ...linhas] };
  const cab = [...(antes.linhas[0] ?? []).map((c) => textoCel(c))];
  const pos = cols.map((c) => {
    const k = normalizar(c);
    let i = cab.findIndex((x) => normalizar(x) === k);
    if (i < 0) { cab.push(c); i = cab.length - 1; }
    return i;
  });
  const novas = linhas.map((l) => { const out: Cel[] = cab.map(() => null); pos.forEach((p, i) => { out[p] = l[i]; }); return out; });
  return { nome: antes.nome, linhas: [cab, ...antes.linhas.slice(1), ...novas] };
}
