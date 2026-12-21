// Regras da leitura por foto. Sem dependências (roda no Deno da função e nos testes do app).
// Nunca confiamos na resposta do modelo: cada número passa por limites antes de voltar para o app,
// e o app mostra tudo para a pessoa conferir antes de salvar.

// balanca_lote: o visor com o lote (ou um grupo) inteiro em cima; o app divide pelas cabeças.
// brinco: foto do brinco na orelha do animal (Cria): devolve o número impresso.
// ficha: ficha ou caderno de papel (pesagem, animais, lotes, despesas): devolve a tabela transcrita para o "Trazer dados".
// nota: nota fiscal de compra ou de venda de gado (DANFE escaneado ou foto); o app só manda para cá quando não consegue ler o PDF no celular.
export type TipoFoto = 'rotulo' | 'balanca' | 'balanca_lote' | 'brinco' | 'ficha' | 'nota';
export const TIPOS_FOTO: readonly TipoFoto[] = ['rotulo', 'balanca', 'balanca_lote', 'brinco', 'ficha', 'nota'];
/** Limites da ficha transcrita (o que passar disso é cortado). */
export const FICHA_MAX_LINHAS = 300;
export const FICHA_MAX_COLUNAS = 15;
/** Limite de produtos lidos de uma nota (o resto é cortado). */
export const NOTA_MAX_ITENS = 30;
export const CATEGORIAS = ['ingrediente', 'nucleo', 'sal_mineral', 'sal_adensado', 'proteinado', 'proteico_energetico', 'racao'] as const;
export type Categoria = (typeof CATEGORIAS)[number];
/** Equivalente proteico da ureia: 1% de ureia dá ~2,81% de PB. */
export const PB_POR_UREIA = 2.81;
export const MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_BASE64 = 6_000_000; // ~4,5 MB de imagem

export interface PedidoFoto { tipo: TipoFoto; imagem: string; mime: (typeof MIMES)[number]; fazenda: string }

/**
 * O que a imagem É de verdade, pelos primeiros bytes (e não pelo tipo que o app informou). Um PDF, programa
 * ou página disfarçado de foto não passa: o app manda só a imagem (a nota em PDF é lida no celular e, se for
 * escaneada, vai como JPEG da 1ª página). Mesma ideia de src/tipoArquivo.ts, repetida aqui porque a função
 * do servidor é publicada num arquivo só.
 */
export function assinaturaDaImagem(base64: string): 'image/jpeg' | 'image/png' | 'image/webp' | 'pdf' | null {
  let b: string;
  try { b = atob(base64.slice(0, 24)); } catch { return null; }
  if (b.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (b.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (b.startsWith('RIFF') && b.slice(8, 12) === 'WEBP') return 'image/webp';
  if (/^[\s\ufeff]*%PDF-/.test(b)) return 'pdf';
  return null;
}

export function validarPedido(corpo: unknown): PedidoFoto {
  const c = corpo as Record<string, unknown> | null;
  if (!c || typeof c !== 'object') throw new Error('Pedido inválido.');
  if (!(TIPOS_FOTO as readonly unknown[]).includes(c.tipo)) throw new Error('Tipo de foto inválido.');
  if (typeof c.mime !== 'string' || !(MIMES as readonly string[]).includes(c.mime)) throw new Error('A foto precisa ser JPG, PNG ou WebP.');
  if (typeof c.imagem !== 'string' || c.imagem.length < 100) throw new Error('Foto vazia.');
  if (c.imagem.length > MAX_BASE64) throw new Error('Foto grande demais.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(c.imagem)) throw new Error('Foto inválida.');
  const real = assinaturaDaImagem(c.imagem);
  if (real === 'pdf') throw new Error('PDF não é aceito aqui: o app manda só a imagem da página.');
  if (real !== c.mime) throw new Error('O arquivo não é uma foto de verdade (JPG, PNG ou WebP).');
  // A fazenda decide o plano e a cota; o banco confere se a pessoa é mesmo dela.
  if (typeof c.fazenda !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.fazenda)) throw new Error('Ligue o celular a uma fazenda na nuvem.');
  return { tipo: c.tipo as TipoFoto, imagem: c.imagem, mime: c.mime as PedidoFoto['mime'], fazenda: c.fazenda };
}

const num = { type: ['number', 'null'] } as const;

const ESQUEMA_COM_NULL: Record<TipoFoto, Record<string, unknown>> = {
  rotulo: {
    type: 'object', additionalProperties: false,
    required: ['legivel', 'categoria', 'nome', 'umidade', 'pb', 'ndt', 'ca', 'p', 'fb', 'cobre', 'manganes', 'sodio', 'monensina', 'nnp_pb', 'consumo_texto', 'consumo_pct_pv', 'observacao'],
    properties: {
      legivel: { type: 'boolean' }, categoria: { type: ['string', 'null'], enum: [...CATEGORIAS, null] },
      nome: { type: ['string', 'null'] }, umidade: num, pb: num, ndt: num, ca: num, p: num, fb: num, cobre: num, manganes: num, sodio: num, monensina: num, nnp_pb: num,
      consumo_texto: { type: ['string', 'null'] }, consumo_pct_pv: num,
      observacao: { type: ['string', 'null'] },
    },
  },
  balanca: {
    type: 'object', additionalProperties: false, required: ['legivel', 'peso', 'brinco'],
    properties: { legivel: { type: 'boolean' }, peso: num, brinco: { type: ['string', 'null'] } },
  },
  brinco: {
    type: 'object', additionalProperties: false, required: ['legivel', 'brinco'],
    properties: { legivel: { type: 'boolean' }, brinco: { type: ['string', 'null'] } },
  },
  balanca_lote: {
    type: 'object', additionalProperties: false, required: ['legivel', 'peso_total', 'quantidade', 'peso_medio'],
    properties: { legivel: { type: 'boolean' }, peso_total: num, quantidade: { type: ['integer', 'null'] }, peso_medio: num },
  },
  ficha: {
    type: 'object', additionalProperties: false, required: ['legivel', 'colunas', 'linhas', 'data_geral', 'lote_geral', 'observacao'],
    properties: {
      legivel: { type: 'boolean' },
      colunas: { type: 'array', items: { type: 'string' } },
      linhas: { type: 'array', items: { type: 'array', items: { type: ['string', 'null'] } } },
      data_geral: { type: ['string', 'null'] }, lote_geral: { type: ['string', 'null'] },
      observacao: { type: ['string', 'null'] },
      },
    },
  nota: {
    type: 'object', additionalProperties: false,
    required: ['legivel', 'numero', 'serie', 'data_emissao', 'data_saida', 'fornecedor', 'documento_fornecedor', 'municipio', 'uf', 'comprador', 'documento_comprador', 'itens', 'frete', 'valor_total_nota', 'volumes', 'peso_liquido', 'peso_bruto', 'informacoes'],
    properties: {
      legivel: { type: 'boolean' }, numero: { type: ['string', 'null'] }, serie: { type: ['string', 'null'] },
      data_emissao: { type: ['string', 'null'] }, data_saida: { type: ['string', 'null'] },
      fornecedor: { type: ['string', 'null'] }, documento_fornecedor: { type: ['string', 'null'] }, municipio: { type: ['string', 'null'] }, uf: { type: ['string', 'null'] },
      comprador: { type: ['string', 'null'] }, documento_comprador: { type: ['string', 'null'] },
      itens: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['descricao', 'unidade', 'quantidade', 'valor_unitario', 'valor_total'],
          properties: { descricao: { type: 'string' }, unidade: { type: ['string', 'null'] }, quantidade: num, valor_unitario: num, valor_total: num },
        },
      },
      frete: num, valor_total_nota: num, volumes: num, peso_liquido: num, peso_bruto: num,
      informacoes: { type: ['string', 'null'] },
    },
  },
};

/**
 * A IA da Anthropic aceita no máximo 16 campos "pode ser vazio" (tipo ['string', 'null']) por pedido; a nota passava disso
 * e o rótulo ficava no limite, e o pedido inteiro era recusado. Por isso o esquema enviado não tem null:
 * número ausente = -1 (faixa() já descarta) e texto ausente = "" (texto() já descarta); categoria ausente = "outro".
 */
export const VAZIO_NUMERO = -1;
function semNull(e: unknown): unknown {
  if (Array.isArray(e)) return e.map(semNull);
  if (!e || typeof e !== 'object') return e;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) {
    if (k === 'type' && Array.isArray(v)) o[k] = v.filter((t) => t !== 'null')[0];
    else if (k === 'enum' && Array.isArray(v)) o[k] = v.map((x) => (x === null ? 'outro' : x));
    else o[k] = semNull(v);
  }
  return o;
}
export const ESQUEMA = Object.fromEntries(Object.entries(ESQUEMA_COM_NULL).map(([t, e]) => [t, semNull(e)])) as Record<TipoFoto, Record<string, unknown>>;
/** Vai no fim de todo pedido: as instruções falam em null, mas o esquema não tem null. */
export const REGRA_VAZIO = 'Onde as instruções dizem null (valor que não está na foto): para número use -1, para texto use "" e, na categoria, "outro".';

/** A ficha escrita à mão precisa de mais texto na resposta e de uma leitura mais cuidadosa. */
export const MAX_TOKENS: Record<TipoFoto, number> = { rotulo: 8000, balanca: 4000, balanca_lote: 4000, brinco: 4000, ficha: 16000, nota: 12000 };
export const ESFORCO: Record<TipoFoto, 'low' | 'medium'> = { rotulo: 'low', balanca: 'low', balanca_lote: 'low', brinco: 'low', ficha: 'medium', nota: 'low' };

export const PROMPT: Record<TipoFoto, string> = {
  rotulo: [
    'A imagem é o rótulo (níveis de garantia / tabela nutricional) de um produto para bovinos, no Brasil.',
    'categoria: "nucleo" se for núcleo/premix para misturar com milho e farelo na fazenda;',
    '"sal_mineral" (mineral puro), "sal_adensado" (mineral com ureia/proteína, "adensado"), "proteinado" (proteico ou proteico-mineral pronto),',
    '"proteico_energetico" (proteico-energético pronto), "racao" (ração pronta: RIP, TIP, creep, engorda) ou "ingrediente" (grão, farelo, ureia...).',
    'Para produto pronto para uso, use o modo de uso / consumo indicado no rótulo.',
    'Leia os valores impressos na matéria natural, como está no rótulo. Devolva em porcentagem (%), menos cobre, manganês e monensina:',
    '- converta g/kg dividindo por 10 (ex.: 400 g/kg = 40%); mg/kg dividindo por 10000.',
    '- umidade: o valor de "Umidade (máx.)". pb: "Proteína bruta (mín.)". ndt: "NDT" se houver.',
    '- ca: "Cálcio" (se vier mínimo e máximo, use a média). p: "Fósforo (mín.)".',
    '- fb: "Fibra bruta (máx.)" em %.',
    '- cobre e manganes: "Cobre (mín.)" e "Manganês (mín.)" em mg/kg (NÃO converta para %). ppm = mg/kg; g/kg × 1000 = mg/kg.',
    '- sodio: "Sódio (mín.)" em % (ex.: 120 g/kg = 12%). Se só houver "Cloreto de sódio" ou "sal", sodio = esse valor × 0,39.',
    '- monensina: "Monensina" ou "Monensina sódica" em mg/kg (NÃO converta para %); null se o produto não tiver.',
    '- nnp_pb: "Equivalente proteico de NNP" (proteína vinda de ureia), se houver.',
    '- consumo_texto: o consumo indicado, curto, como está no rótulo (ex.: "1 g por kg de peso vivo" ou "100 a 200 g/cab/dia").',
    '- consumo_pct_pv: o mesmo consumo em % do peso vivo só se o rótulo der assim (1 g/kg PV = 0,1; 0,3% PV = 0,3); senão null.',
    'Use null para o que não estiver na foto. Não invente nem estime valores. nome: nome comercial do produto.',
    'legivel = false se a foto não for um rótulo ou não der para ler. observacao: algo importante em uma frase curta (ou null).',
  ].join('\n'),
  balanca: [
    'A imagem é o visor de uma balança de gado. Leia o peso mostrado em kg.',
    'Se houver um número de brinco/identificação na tela, devolva em brinco; senão null.',
    'legivel = false se não der para ler o peso com segurança. Não estime.',
  ].join('\n'),
  brinco: [
    'A imagem mostra o brinco de identificação na orelha de um bovino (ou um bastão/leitor de chip com o número na tela).',
    'brinco: o número ou código impresso no brinco, exatamente como está (letras e números, sem espaços). Se houver dois números, o maior/principal.',
    'legivel = false se não der para ler com segurança. Não invente.',
  ].join('\n'),
  balanca_lote: [
    'A imagem é o visor de uma balança de gado com um lote (vários animais) em cima, ou a tela de um indicador com o resumo da pesagem.',
    'peso_total: o peso total mostrado, em kg (se estiver em toneladas, converta para kg).',
    'quantidade: o número de animais, só se o visor mostrar (ex.: "QTD", "N", "Animais", "Cab"); senão null.',
    'peso_medio: o peso médio por animal, só se o visor mostrar (ex.: "Média", "MED"); senão null.',
    'Não calcule nem estime nada que não esteja na tela. legivel = false se não der para ler com segurança.',
  ].join('\n'),
  ficha: [
    'A imagem é uma ficha, caderno ou planilha impressa de controle de gado de uma fazenda no Brasil, escrita à mão ou impressa:',
    'pesagem, lista de animais por brinco, lista de lotes, nascimentos da cria ou despesas e receitas.',
    'Transcreva a tabela exatamente como está escrita, linha por linha. Não calcule, não some, não corrija e não complete nada.',
    'colunas: o nome de cada coluna como está no cabeçalho da ficha. Coluna sem nome: dê um nome curto pelo que ela contém',
    '(Brinco, Peso, Data, Lote, Sexo, Raça, Categoria, Nascimento, Mãe, Descrição, Valor, Entrada, Saída).',
    'linhas: uma lista por linha da tabela, com um valor por coluna, na mesma ordem das colunas.',
    'Números como estão escritos (ex.: "312,5"); datas como estão (ex.: "10/03/26").',
    'Célula com aspas, "idem" ou traço de repetir: escreva o valor da linha de cima.',
    'Use null para célula vazia ou que não dá para ler com segurança. Não invente.',
    'Ignore linhas riscadas, de total, de soma e de média.',
    'data_geral: a data escrita no alto da ficha que vale para todas as linhas, como está; senão null.',
    'lote_geral: o lote, pasto ou grupo escrito no alto da ficha que vale para todas as linhas; senão null.',
    'legivel = false se a imagem não for uma ficha ou tabela, ou se não der para ler. observacao: algo importante em uma frase curta (ou null).',
  ].join('\n'),
  nota: [
    'A imagem é uma nota fiscal (DANFE da NF-e, nota de produtor rural ou nota avulsa) de compra e venda de gado no Brasil.',
    'fornecedor: quem VENDEU os animais. Na nota de saída é o emitente; na nota de ENTRADA (emitida pelo comprador, CFOP 1xxx/2xxx) é o destinatário/remetente.',
    'documento_fornecedor: CNPJ ou CPF do fornecedor, como está. municipio e uf: a cidade e o estado do fornecedor.',
    'comprador: quem COMPROU os animais (o outro lado da nota). Na nota de saída é o destinatário; na nota de ENTRADA é o emitente (ex.: o frigorífico). documento_comprador: CNPJ ou CPF do comprador, como está.',
    'numero e serie da nota, sem zeros à esquerda. data_emissao e data_saida (data da saída/entrada) como dd/mm/aaaa.',
    'itens: cada produto da tabela, com a descrição como está, a unidade (CB, UN, KG, @...), a quantidade, o valor unitário e o valor total, em números.',
    'frete: "Valor do frete". valor_total_nota: "Valor total da nota". volumes, peso_liquido e peso_bruto: do quadro do transportador (kg).',
    'informacoes: as informações complementares, curtas (até 400 letras), principalmente número da GTA, série, peso médio e descontos (Funrural, RAT, SENAR) com o valor em R$, se houver.',
    'Números com ponto decimal (2.700,00 na nota = 2700). Use null para o que não estiver na nota. Não calcule nem invente.',
    'legivel = false se a imagem não for uma nota fiscal ou não der para ler.',
  ].join('\n'),
};

const faixa = (v: unknown, min: number, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 1000) / 1000 : null;
const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, max);
  return s || null;
};

export interface LeituraRotulo {
  legivel: boolean; categoria: Categoria | null; nome: string | null;
  ms: number | null; pb: number | null; ndt: number | null; ca: number | null; p: number | null;
  /** Fibra bruta (%), cobre e manganês (mg/kg). */
  fb: number | null; cobre: number | null; manganes: number | null;
  /** Sódio (%) e monensina (mg/kg). */
  sodio: number | null; monensina: number | null;
  /** true só quando o produto é a própria ureia. */
  ureia: boolean;
  /** % de ureia contida no produto, pelo equivalente proteico de NNP do rótulo. */
  ureiaTeor: number | null;
  consumo: string | null; consumoPctPV: number | null; observacao: string | null;
}
export interface LeituraBalanca { legivel: boolean; peso: number | null; brinco: string | null }
export interface LeituraBrinco { legivel: boolean; brinco: string | null }
export interface LeituraFicha { legivel: boolean; colunas: string[]; linhas: (string | null)[][]; dataGeral: string | null; loteGeral: string | null; observacao: string | null }
export interface LeituraNota {
  legivel: boolean; numero: string | null; serie: string | null; dataEmissao: string | null; dataSaida: string | null;
  fornecedor: string | null; documento: string | null; municipio: string | null; uf: string | null;
  /** Quem comprou (venda do lote pela nota). Opcional: a ler-foto publicada antes não manda. */
  comprador?: string | null; documentoComprador?: string | null;
  itens: { descricao: string; unidade: string | null; quantidade: number | null; valorUnit: number | null; valorTotal: number | null }[];
  frete: number | null; valorNota: number | null; volumes: number | null; pesoLiquido: number | null; pesoBruto: number | null; informacoes: string | null;
}
export interface LeituraBalancaLote { legivel: boolean; pesoTotal: number | null; quantidade: number | null; pesoMedio: number | null }

/** Limpa o que o modelo respondeu: só números plausíveis passam. */
export function limparLeitura(tipo: TipoFoto, bruto: unknown): LeituraRotulo | LeituraBalanca | LeituraBalancaLote | LeituraBrinco | LeituraFicha | LeituraNota {
  const r = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>;
  if (tipo === 'ficha') {
    const colunas = (Array.isArray(r.colunas) ? r.colunas : []).slice(0, FICHA_MAX_COLUNAS).map((c, i) => texto(c, 60) ?? `Coluna ${i + 1}`);
    const linhas = (Array.isArray(r.linhas) ? r.linhas : []).slice(0, FICHA_MAX_LINHAS)
      .map((l) => (Array.isArray(l) ? l : []).slice(0, Math.max(colunas.length, 1)).map((c) => (typeof c === 'number' && Number.isFinite(c) ? String(c) : texto(c, 80))))
      .filter((l) => l.some((c) => c != null));
    return {
      legivel: r.legivel === true && colunas.length > 0 && linhas.length > 0, colunas, linhas,
      dataGeral: texto(r.data_geral, 40), loteGeral: texto(r.lote_geral, 80), observacao: texto(r.observacao, 200),
    };
  }
  if (tipo === 'nota') {
    const dinheiro = (v: unknown) => faixa(v, 0, 1e9);
    const itens = (Array.isArray(r.itens) ? r.itens : []).slice(0, NOTA_MAX_ITENS).map((x) => {
      const i = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      return { descricao: texto(i.descricao, 200) ?? '', unidade: texto(i.unidade, 10), quantidade: faixa(i.quantidade, 0, 1e7), valorUnit: dinheiro(i.valor_unitario), valorTotal: dinheiro(i.valor_total) };
    }).filter((i) => i.descricao || i.valorTotal);
    const uf = texto(r.uf, 2)?.toUpperCase() ?? null;
    return {
      legivel: r.legivel === true && itens.length > 0, numero: texto(r.numero, 20), serie: texto(r.serie, 5),
      dataEmissao: texto(r.data_emissao, 20), dataSaida: texto(r.data_saida, 20),
      fornecedor: texto(r.fornecedor, 100), documento: texto(r.documento_fornecedor, 20), municipio: texto(r.municipio, 60), uf: uf && /^[A-Z]{2}$/.test(uf) ? uf : null,
      comprador: texto(r.comprador, 100), documentoComprador: texto(r.documento_comprador, 20),
      itens, frete: dinheiro(r.frete), valorNota: dinheiro(r.valor_total_nota), volumes: faixa(r.volumes, 0, 1e6),
      pesoLiquido: faixa(r.peso_liquido, 0, 1e7), pesoBruto: faixa(r.peso_bruto, 0, 1e7), informacoes: texto(r.informacoes, 400),
    };
  }
  if (tipo === 'brinco') {
    const b = texto(r.brinco, 30)?.replace(/\s+/g, '') ?? null;
    return { legivel: r.legivel === true && !!b, brinco: b || null };
  }
  if (tipo === 'balanca_lote') {
    const pesoTotal = faixa(r.peso_total, 1, 200_000);
    const q = faixa(r.quantidade, 1, 5000);
    const quantidade = q != null && Number.isInteger(q) ? q : null;
    let pesoMedio = faixa(r.peso_medio, 1, 2000);
    // média que não bate com o total e a quantidade da própria tela não é confiável
    if (pesoMedio != null && pesoTotal != null && quantidade != null && Math.abs(pesoMedio * quantidade - pesoTotal) > pesoTotal * 0.05) pesoMedio = null;
    return { legivel: r.legivel === true && (pesoTotal != null || pesoMedio != null), pesoTotal, quantidade, pesoMedio };
  }
  if (tipo === 'balanca') {
    const peso = faixa(r.peso, 1, 2000);
    return { legivel: r.legivel === true && peso != null, peso, brinco: texto(r.brinco, 30) };
  }
  const umidade = faixa(r.umidade, 0, 99);
  const pb = faixa(r.pb, 0, 300);
  const nnp = faixa(r.nnp_pb, 0, 300);
  const pura = pb != null && pb >= 200;
  const pct = faixa(r.consumo_pct_pv, 0.005, 5);
  return {
    legivel: r.legivel === true,
    categoria: (CATEGORIAS as readonly unknown[]).includes(r.categoria) ? (r.categoria as Categoria) : null,
    nome: texto(r.nome, 80),
    ms: umidade == null ? null : Math.round((100 - umidade) * 1000) / 1000,
    pb, ndt: faixa(r.ndt, 0, 100), ca: faixa(r.ca, 0, 40), p: faixa(r.p, 0, 25),
    fb: faixa(r.fb, 0, 100), cobre: faixa(r.cobre, 0, 50000), manganes: faixa(r.manganes, 0, 50000),
    sodio: faixa(r.sodio, 0, 40), monensina: faixa(r.monensina, 0, 10000),
    ureia: pura,
    ureiaTeor: pura || !nnp ? null : Math.min(100, Math.round((nnp / PB_POR_UREIA) * 100) / 100),
    consumo: texto(r.consumo_texto, 80),
    consumoPctPV: pct == null ? null : pct / 100,
    observacao: texto(r.observacao, 200),
  };
}

/** Comparação de segredo em tempo constante (para a chamada agendada das cotações). */
export function segredoConfere(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
