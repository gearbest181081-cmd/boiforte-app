// Leitura da nota fiscal dos animais (NF-e): a de compra preenche o Novo Lote; a de venda, a venda do lote (vendaNota.ts).
// Tudo aqui roda no próprio celular, sem internet: o texto do PDF (DANFE) chega como trechos com posição
// (lerPdf.ts) e o XML da NF-e chega como texto. A foto/PDF escaneado vai para a IA (ler-foto, tipo "nota")
// e volta no mesmo formato "bruto". O resultado é só uma sugestão: a pessoa confere tudo antes de salvar.
import type { Sexo } from './db';
import type { LeituraNota } from '../supabase/functions/_shared/foto';

/** Um pedaço de texto da página do PDF. y cresce para baixo (0 = topo da página). */
export interface Trecho { t: string; x: number; y: number; w: number; pagina: number }

export interface ItemNota { descricao: string; unidade: string | null; quantidade: number | null; valorUnit: number | null; valorTotal: number | null; cfop?: string | null }

/** O que dá para tirar da nota, antes de interpretar (igual para PDF, XML e IA). */
export interface NotaBruta {
  numero: string | null; serie: string | null; chave: string | null;
  emissao: string | null; saida: string | null; // dd/mm/aaaa ou aaaa-mm-dd
  /** Nota de entrada: quem emitiu foi o comprador e o vendedor está no "Destinatário/Remetente". */
  entrada: boolean;
  emitente: Parte; destinatario: Parte;
  itens: ItemNota[];
  frete: number | null; valorNota: number | null; valorProdutos: number | null;
  volumes: number | null; especie: string | null; pesoLiquido: number | null; pesoBruto: number | null;
  /** Informações complementares (onde costuma vir a GTA e o peso médio). */
  info: string;
  natureza: string | null;
  /** Previdência (Funrural) retida pelo comprador, quando o XML traz (retTrib/vRetPrev). */
  retencao?: number | null;
}
export interface Parte { nome: string | null; doc: string | null; municipio: string | null; uf: string | null }

export interface DadosNota {
  numero: string | null; serie: string | null; chave: string | null; data: string | null; emissao: string | null;
  fornecedor: string | null; docFornecedor: string | null; origem: string | null;
  descricao: string; cabecas: number | null; pesoTotal: number | null; pesoMedio: number | null;
  valorAnimais: number | null; precoCab: number | null; frete: number | null; valorNota: number | null;
  gta: string[]; sexo: Sexo | null; recria: boolean;
  /** O que não deu para achar (a pessoa preenche). */
  faltando: string[];
  avisos: string[];
  // ---- para a nota de VENDA (vendaNota.ts); a compra não usa ----
  /** Quem comprou: na nota de saída é o destinatário; na de entrada (emitida pelo frigorífico), o emitente. */
  comprador: string | null; docComprador: string | null; destino: string | null;
  /** Como os animais foram cobrados na nota (null: unidades misturadas ou desconhecidas). */
  unidade: 'cabeca' | 'kg' | 'arroba' | null;
  /** Total de arrobas e de quilos dos itens cobrados em @ e em kg. */
  arrobas: number | null; kg: number | null;
  /** "PESO MÉDIO ... KG" das informações e o peso do quadro do transportador (total). */
  pesoInfo: number | null; pesoTransporte: number | null;
  /** O que a nota diz do quilo: peso vivo ou peso de carcaça (morto). */
  pesoDe: 'vivo' | 'carcaca' | null;
  /** Funrural (INSS), RAT e SENAR que o comprador descontou. */
  descontos: number | null;
}

/** Aviso da compra em arroba (a venda trata as arrobas e não mostra este aviso). */
export const AVISO_ARROBA = 'A nota está em arroba (@): confira o peso médio.';

// ---------- utilidades ----------

/** Maiúsculas e sem acento, para comparar rótulos. */
export const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** Número no jeito brasileiro: "2.700,0000" → 2700; "14.820" → 14820; "60" → 60. */
export function numBR(s: string | null | undefined): number | null {
  if (s == null) return null;
  let t = String(s).replace(/R\$|\s/g, '');
  if (!/^-?[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** dd/mm/aaaa (ou aaaa-mm-dd...) → aaaa-mm-dd, só se for data de verdade. */
export function dataISO(s: string | null | undefined): string | null {
  if (!s) return null;
  let m = /(\d{2})[/.-](\d{2})[/.-](\d{4})/.exec(s);
  let a: number, me: number, d: number;
  if (m) { d = +m[1]; me = +m[2]; a = +m[3]; }
  else if ((m = /(\d{4})-(\d{2})-(\d{2})/.exec(s))) { a = +m[1]; me = +m[2]; d = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(a, me - 1, d));
  if (a < 2000 || a > 2100 || dt.getUTCMonth() !== me - 1 || dt.getUTCDate() !== d) return null;
  return `${a}-${String(me).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Confere o dígito da chave de acesso (módulo 11). */
export function chaveValida(k: string): boolean {
  if (!/^\d{44}$/.test(k)) return false;
  let s = 0;
  for (let i = 0; i < 43; i++) s += +k[42 - i] * (2 + (i % 8));
  const r = s % 11;
  return (r < 2 ? 0 : 11 - r) === +k[43];
}

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const limpo = (s: string | null | undefined, max = 120) => {
  // eslint-disable-next-line no-control-regex -- tira caracteres de controle de texto que vem de fora
  const t = (s ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return t || null;
};

// ---------- PDF (DANFE) ----------

interface Seg { t: string; s: string; x: number; x2: number; y: number; pagina: number }
interface Linha { y: number; pagina: number; segs: Seg[]; texto: string }

/** Junta os trechos em linhas (mesma altura) e, dentro da linha, em segmentos (pedaços colados). */
export function montarLinhas(trechos: Trecho[]): Linha[] {
  const ord = trechos.filter((t) => t.t.trim()).slice().sort((a, b) => a.pagina - b.pagina || a.y - b.y || a.x - b.x);
  const linhas: { y: number; pagina: number; ts: Trecho[] }[] = [];
  for (const t of ord) {
    const l = linhas.find((x) => x.pagina === t.pagina && Math.abs(x.y - t.y) <= 2.5);
    if (l) l.ts.push(t); else linhas.push({ y: t.y, pagina: t.pagina, ts: [t] });
  }
  return linhas.map((l) => {
    const ts = l.ts.sort((a, b) => a.x - b.x);
    const segs: Seg[] = [];
    for (const t of ts) {
      const u = segs[segs.length - 1];
      // vão pequeno = mesma palavra/frase (alguns PDFs quebram o texto em pedaços)
      if (u && t.x - u.x2 < 3.5) { u.t += (t.x - u.x2 > 0.8 && !u.t.endsWith(' ') ? ' ' : '') + t.t; u.x2 = Math.max(u.x2, t.x + t.w); }
      else segs.push({ t: t.t, s: '', x: t.x, x2: t.x + t.w, y: l.y, pagina: l.pagina });
    }
    for (const s of segs) { s.t = s.t.replace(/\s+/g, ' ').trim(); s.s = sem(s.t); }
    return { y: l.y, pagina: l.pagina, segs: segs.filter((s) => s.t), texto: segs.map((s) => s.t).join('  ') };
  }).filter((l) => l.segs.length);
}

/** Valor que fica embaixo de um rótulo (o desenho padrão do DANFE: rótulo pequeno no alto da caixa, valor embaixo). */
function abaixo(linhas: Linha[], rotulo: RegExp, depois?: { pagina: number; y: number }, janela = 26): string | null {
  for (const l of linhas) {
    if (depois && (l.pagina < depois.pagina || (l.pagina === depois.pagina && l.y <= depois.y))) continue;
    const i = l.segs.findIndex((s) => rotulo.test(s.s));
    if (i < 0) continue;
    const r = l.segs[i];
    // valor na mesma caixa, depois de dois-pontos: "DATA DE EMISSÃO: 14/11/2026"
    const mesmo = /[:]\s*(.+)$/.exec(r.t);
    if (mesmo && mesmo[1].trim()) return mesmo[1].trim();
    const limite = l.segs[i + 1]?.x ?? Infinity;
    for (const b of linhas) {
      if (b.pagina !== l.pagina || b.y <= l.y + 1 || b.y > l.y + janela) continue;
      const v = b.segs.find((s) => s.x >= r.x - 4 && s.x < limite - 2);
      if (v) return v.t;
    }
    return null;
  }
  return null;
}
const onde = (linhas: Linha[], re: RegExp) => {
  for (const l of linhas) for (const s of l.segs) if (re.test(s.s)) return { pagina: l.pagina, y: l.y, x: s.x };
  return null;
};

/** Tira os dados de uma linha de produto: acha três números seguidos em que quantidade × unitário = total. */
export function linhaDeProduto(texto: string): ItemNota | null {
  const tk = texto.split(/\s+/).filter(Boolean);
  for (let i = 0; i + 2 < tk.length; i++) {
    const a = numBR(tk[i]), b = numBR(tk[i + 1]), c = numBR(tk[i + 2]);
    if (a == null || b == null || c == null || !(a > 0) || !(c > 0)) continue;
    if (Math.abs(a * b - c) > Math.max(0.05, c * 0.005)) continue;
    // o código do produto e as colunas fiscais (NCM 8 dígitos, CST, CFOP) não entram na descrição
    const antes = tk.slice(0, i);
    let un: string | null = null;
    if (antes.length && /^[A-Za-z@$]{1,6}\.?$/.test(antes[antes.length - 1])) un = antes.pop()!.replace('.', '').toUpperCase();
    const iNcm = antes.findIndex((x, k) => k > 0 && /^\d{8}$/.test(x.replace(/\./g, '')));
    const cfop = antes.find((x) => /^[1-7]\d{3}$/.test(x)) ?? null;
    let desc = iNcm > 0 ? antes.slice(1, iNcm) : antes.slice(1).filter((x) => !/^\d{3,4}$/.test(x));
    if (!desc.length) desc = antes.slice(0, 1);
    return { descricao: desc.join(' '), unidade: un, quantidade: a, valorUnit: b, valorTotal: c, cfop };
  }
  return null;
}

/** Lê o DANFE (texto do PDF com posição). */
export function lerDanfe(trechos: Trecho[]): NotaBruta {
  const linhas = montarLinhas(trechos);
  const tudo = linhas.map((l) => l.texto).join('\n');
  const S = sem(tudo);

  // chave de acesso: 44 dígitos (em grupos de 4 no DANFE), com o dígito conferido
  let chave: string | null = null;
  for (const m of tudo.matchAll(/\d[\d .]{42,70}\d/g)) {
    const k = m[0].replace(/\D/g, '');
    for (let i = 0; i + 44 <= k.length; i++) if (chaveValida(k.slice(i, i + 44))) { chave = k.slice(i, i + 44); break; }
    if (chave) break;
  }

  // itens: entre o cabeçalho dos produtos e os "dados adicionais" (em cada página)
  const itens: ItemNota[] = [];
  const paginas = [...new Set(linhas.map((l) => l.pagina))];
  for (const p of paginas) {
    const ls = linhas.filter((l) => l.pagina === p);
    const ini = ls.findIndex((l) => l.segs.some((s) => /DESCRI[CÇ]AO/.test(s.s) && /PRODUTO|MERCADORIA/.test(s.s)) || (l.segs.some((s) => /^DESCRI/.test(s.s)) && l.segs.some((s) => /^(QUANT|QTD|QTDE)/.test(s.s))));
    if (ini < 0) continue;
    let ultimo: ItemNota | null = null, extras = 0;
    for (const l of ls.slice(ini + 1)) {
      if (l.segs.some((s) => /DADOS ADICIONAIS|INFORMACOES COMPLEMENTARES|CALCULO DO ISSQN|RESERVADO AO FISCO/.test(s.s))) break;
      if (l.segs.some((s) => /^(QUANT|QTD|V\.? ?UNIT|VALOR UNIT)/.test(s.s))) continue; // cabeçalho em duas linhas
      const it = linhaDeProduto(l.texto);
      if (it) { itens.push(it); ultimo = it; extras = 0; continue; }
      // descrição que continua na linha de baixo
      if (ultimo && extras < 3 && !/\d{2}\/\d{2}\/\d{4}/.test(l.texto)) { ultimo.descricao += ' ' + l.texto.replace(/\s+/g, ' ').trim(); extras++; }
    }
  }

  const destRot = onde(linhas, /^DESTINATARIO/);
  const transp = onde(linhas, /^TRANSPORTADOR/);
  const nomeDest = abaixo(linhas, /^NOME ?\/ ?RAZAO SOCIAL$|^RAZAO SOCIAL$|^NOME$/, destRot ?? undefined);
  // na caixa do destinatário, o CNPJ/CPF fica na mesma linha do nome
  const linhaNome = destRot ? linhas.find((l) => (l.pagina > destRot.pagina || l.y > destRot.y) && l.segs.some((s) => /^NOME ?\/ ?RAZAO SOCIAL$|^RAZAO SOCIAL$/.test(s.s))) : undefined;
  const docDest = linhaNome ? abaixo([linhaNome, ...linhas.filter((l) => l.pagina === linhaNome.pagina && l.y > linhaNome.y)], /^CNPJ ?\/ ?CPF$|^CNPJ$|^CPF$/) : null;
  const munDest = abaixo(linhas, /^MUNICIPIO$/, destRot ?? undefined);
  const ufDest = abaixo(linhas, /^UF$/, destRot ?? undefined);
  // CNPJ/CPF do emitente: o que vem antes do destinatário (ao lado da inscrição estadual)
  const antesDest = destRot ? linhas.filter((l) => l.pagina < destRot.pagina || (l.pagina === destRot.pagina && l.y < destRot.y)) : linhas;
  let docEmit = abaixo(antesDest, /^CNPJ ?\/ ?CPF$|^CNPJ$|^CPF$/);
  if (!docEmit && chave) docEmit = chave.slice(6, 20);

  // nome do emitente: no canhoto ("RECEBEMOS DE ... OS PRODUTOS") ou embaixo de "IDENTIFICAÇÃO DO EMITENTE"
  // (alguns DANFE escrevem "RECEBEMOS DE FULANO PRODUTOS...", sem o "OS")
  let nomeEmit = /RECEBEMOS DE (.+?) (?:OS )?(?:PRODUTOS|MERCADORIAS)/i.exec(tudo.normalize('NFC'))?.[1]?.trim() ?? null;
  if (!nomeEmit) nomeEmit = abaixo(linhas, /IDENTIFICACAO DO EMITENTE/, undefined, 40);
  // cidade do emitente: na caixa do emitente, algo como "CAMPO GRANDE - MS"
  let munEmit: string | null = null, ufEmit: string | null = null;
  const idEmit = onde(linhas, /IDENTIFICACAO DO EMITENTE/);
  const nat = onde(linhas, /^NATUREZA DA OPERACAO/);
  const danfe = onde(linhas, /^DANFE$/);
  if (idEmit) {
    for (const l of linhas) {
      if (l.pagina !== idEmit.pagina || l.y <= idEmit.y || (nat && l.y >= nat.y)) continue;
      for (const s of l.segs) {
        if (danfe && s.x >= danfe.x - 10) continue;
        const m = /(?:^|[\s,-])([A-Za-zÀ-ú' ]{3,40}?)\s*[-/]\s*([A-Z]{2})\b(?!.*\b[A-Z]{2}\b)/.exec(s.t);
        if (m && UFS.includes(m[2])) { munEmit = m[1].trim(); ufEmit = m[2]; }
      }
    }
  }

  const info = (() => {
    const i = linhas.findIndex((l) => l.segs.some((s) => /INFORMACOES COMPLEMENTARES/.test(s.s)));
    return i < 0 ? '' : linhas.slice(i, i + 25).map((l) => l.segs.filter((s) => !/RESERVADO AO FISCO|INFORMACOES COMPLEMENTARES/.test(s.s)).map((s) => s.t).join(' ')).join('\n');
  })();

  const natureza = abaixo(linhas, /^NATUREZA DA OPERACAO$/);
  const cfops = itens.map((i) => i.cfop).filter(Boolean) as string[];
  const entrada = cfops.length ? /^[123]/.test(cfops[0]) : /\bCOMPRA\b/.test(sem(natureza ?? ''));

  let numero = chave ? String(+chave.slice(25, 34)) : null;
  let serie = chave ? String(+chave.slice(22, 25)) : null;
  if (!numero) { const m = /N[º°O.]*\s*:?\s*(\d{1,3}(?:\.\d{3}){1,2}|\d{1,9})\b/.exec(S.replace(/NF-E/g, '')); if (m) numero = String(+m[1].replace(/\./g, '')); }
  if (!serie) { const m = /SERIE:?\s*(\d{1,3})/.exec(S); if (m) serie = String(+m[1]); }

  return {
    numero, serie, chave,
    emissao: abaixo(linhas, /^DATA D[AE] EMISSAO/) ?? /EMISSAO:?\s*(\d{2}\/\d{2}\/\d{4})/.exec(S)?.[1] ?? null,
    saida: abaixo(linhas, /^DATA D[AE] (SAIDA|ENTRADA)/),
    entrada,
    emitente: { nome: nomeEmit, doc: docEmit, municipio: munEmit, uf: ufEmit },
    destinatario: { nome: nomeDest, doc: docDest, municipio: munDest, uf: ufDest && UFS.includes(sem(ufDest)) ? sem(ufDest) : null },
    itens,
    frete: numBR(abaixo(linhas, /^(VALOR DO FRETE|V\.? ?FRETE|FRETE)$/)),
    valorNota: numBR(abaixo(linhas, /^(VALOR TOTAL DA NOTA|V\.? ?TOTAL DA NOTA|VALOR TOTAL DA NF|V\.? ?TOTAL NF)/)),
    valorProdutos: numBR(abaixo(linhas, /^(VALOR TOTAL D[OE]S? PRODUTOS|V\.? ?TOTAL (D[OE]S? )?PRODUTOS|VALOR DOS PRODUTOS)/)),
    volumes: transp ? numBR(abaixo(linhas, /^(QUANTIDADE|QTDE|QTD)$/, transp)) : null,
    especie: transp ? abaixo(linhas, /^ESPECIE$/, transp) : null,
    pesoLiquido: transp ? numBR(abaixo(linhas, /^PESO LIQUIDO$/, transp)) : null,
    pesoBruto: transp ? numBR(abaixo(linhas, /^PESO BRUTO$/, transp)) : null,
    info,
    natureza,
  };
}

// ---------- XML da NF-e ----------

const bloco = (xml: string, tag: string) => new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(xml)?.[1] ?? '';
const blocos = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g'))].map((m) => m[1]);
const desfazer = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]{1,5});/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const campo = (xml: string, tag: string) => { const v = bloco(xml, tag); return v ? desfazer(v).trim() : null; };
const numX = (xml: string, tag: string) => { const v = campo(xml, tag); const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null; };

/** Lê o XML da NF-e (o arquivo que vem junto com o PDF no e-mail). */
export function lerXmlNota(xml: string): NotaBruta {
  if (!/<(\w+:)?infNFe\b/.test(xml)) throw new Error('Este XML não é de uma nota fiscal eletrônica (NF-e).');
  const ide = bloco(xml, 'ide'), emit = bloco(xml, 'emit'), dest = bloco(xml, 'dest');
  const parte = (b: string): Parte => {
    const end = bloco(b, 'enderEmit') || bloco(b, 'enderDest');
    return { nome: campo(b, 'xNome'), doc: campo(b, 'CNPJ') ?? campo(b, 'CPF'), municipio: campo(end, 'xMun'), uf: campo(end, 'UF') };
  };
  const itens: ItemNota[] = blocos(xml, 'det').map((d) => {
    const p = bloco(d, 'prod');
    return { descricao: [campo(p, 'xProd'), campo(d, 'infAdProd')].filter(Boolean).join(' '), unidade: (campo(p, 'uCom') ?? '').toUpperCase() || null, quantidade: numX(p, 'qCom'), valorUnit: numX(p, 'vUnCom'), valorTotal: numX(p, 'vProd'), cfop: campo(p, 'CFOP') };
  });
  const tot = bloco(xml, 'ICMSTot'), tr = bloco(xml, 'transp'), vol = bloco(tr, 'vol');
  const id = /<(?:\w+:)?infNFe\b[^>]*\bId="NFe(\d{44})"/.exec(xml)?.[1] ?? null;
  const chave = campo(xml, 'chNFe') ?? id;
  const adic = bloco(xml, 'infAdic');
  return {
    numero: campo(ide, 'nNF'), serie: campo(ide, 'serie'), chave: chave && /^\d{44}$/.test(chave) ? chave : null,
    emissao: campo(ide, 'dhEmi') ?? campo(ide, 'dEmi'), saida: campo(ide, 'dhSaiEnt') ?? campo(ide, 'dSaiEnt'),
    entrada: campo(ide, 'tpNF') === '0',
    emitente: parte(emit), destinatario: parte(dest), itens,
    frete: numX(tot, 'vFrete'), valorNota: numX(tot, 'vNF'), valorProdutos: numX(tot, 'vProd'),
    volumes: numX(vol, 'qVol'), especie: campo(vol, 'esp'), pesoLiquido: numX(vol, 'pesoL'), pesoBruto: numX(vol, 'pesoB'),
    info: [campo(adic, 'infCpl'), ...itens.map((i) => i.descricao)].filter(Boolean).join('\n'),
    natureza: campo(ide, 'natOp'),
    retencao: numX(bloco(bloco(xml, 'total'), 'retTrib'), 'vRetPrev'),
  };
}

// ---------- interpretar (vale para PDF, XML e IA) ----------

const RE_ANIMAL = /BOVIN|\bBOIS?\b|GARROT|NOVILH|BEZERR|\bVACAS?\b|TOUR[OA]|NELORE|ANGUS|BRANGUS|GIROLANDO|\bGADO\b|ANIMA|CABE[CÇ]A|MACHO|FEMEA|BUBAL|ZEBU|CRUZAD|MESTI|MAMOTE|DESMAM/;
const UN_CABECA = /^(CB|CBS|CAB|CABS|CABECA|CABECAS|CBC|UN|UND|UNID|UNIDADE|UNI|U|PC|PCS|PECA|ANIMAL|ANIM)$/;
const UN_KG = /^(KG|KGS|KILO|QUILO|KGV)$/;
const UN_ARROBA = /^(@|ARR|ARRB|ARROBA|ARROBAS|AR)$/;
const RE_CABECAS = /(\d{1,5})\s*(?:CAB\b|CABS?\.|CABECAS?|CBS?\b|ANIMAIS|BOIS\b|BEZERR[OA]S|GARROTES|NOVILH[OA]S|VACAS|MACHOS|FEMEAS)/;

/** Junta o que veio da nota no que o Novo Lote precisa. */
export function interpretarNota(n: NotaBruta): DadosNota {
  const avisos: string[] = [];
  const animais = n.itens.filter((i) => RE_ANIMAL.test(sem(i.descricao)));
  const itens = animais.length ? animais : n.itens;
  if (animais.length && animais.length < n.itens.length) avisos.push(`A nota tem ${n.itens.length - animais.length} item(ns) que não parece(m) gado. Só os animais entraram no valor.`);

  let cab = 0, cabOk = itens.length > 0, peso = 0, temPeso = false, valor = 0, arr = 0;
  for (const it of itens) {
    const u = sem(it.unidade ?? '');
    const d = sem(it.descricao);
    valor += it.valorTotal ?? 0;
    if (UN_KG.test(u)) {
      peso += it.quantidade ?? 0; temPeso = true;
      const m = RE_CABECAS.exec(d);
      if (m) cab += +m[1]; else cabOk = false;
    } else if (UN_ARROBA.test(u)) {
      if (!avisos.includes(AVISO_ARROBA)) avisos.push(AVISO_ARROBA);
      arr += it.quantidade ?? 0;
      const m = RE_CABECAS.exec(d);
      if (m) cab += +m[1]; else cabOk = false;
    } else if (UN_CABECA.test(u) || !u) {
      const q = it.quantidade ?? 0;
      if (q > 0 && Number.isInteger(Math.round(q * 1000) / 1000)) cab += Math.round(q); else cabOk = false;
    } else {
      const m = RE_CABECAS.exec(d);
      if (m) cab += +m[1]; else cabOk = false;
    }
  }
  const infoS = sem(n.info);
  if (!cabOk || !cab) {
    // volumes do transporte ("60 CABEÇAS") ou o texto das informações
    const esp = sem(n.especie ?? '');
    if (n.volumes && Number.isInteger(n.volumes) && (!esp || /CAB|ANIM|BOV|GADO|UN/.test(esp))) cab = n.volumes;
    else { const m = RE_CABECAS.exec(infoS); cab = m ? +m[1] : 0; }
  }
  const cabecas = cab > 0 && cab <= 20000 ? cab : null;

  let pesoTotal: number | null = temPeso && peso > 0 ? peso : (n.pesoLiquido || n.pesoBruto || null);
  let pesoMedio: number | null = null;
  const pm = /PESO MEDIO[^\d]{0,25}([\d.,]+)\s*(KG|QUILOS)/.exec(infoS);
  const pesoInfo = pm ? numBR(pm[1]) : null;
  if (pm && numBR(pm[1])) pesoMedio = numBR(pm[1]);
  else if (pesoTotal && cabecas) pesoMedio = pesoTotal / cabecas;
  if (pesoMedio != null && (pesoMedio < 20 || pesoMedio > 1500)) {
    avisos.push('O peso da nota não parece o peso dos animais. Confira o peso médio.');
    pesoMedio = null; if (!temPeso) pesoTotal = null;
  }
  if (pesoMedio != null) pesoMedio = Math.round(pesoMedio * 10) / 10;

  const valorAnimais = valor > 0 ? Math.round(valor * 100) / 100 : (n.valorProdutos ?? null);
  const precoCab = valorAnimais && cabecas ? Math.round((valorAnimais / cabecas) * 100) / 100 : null;

  // GTA: costuma vir nas informações complementares ("GTA Nº 123456 SÉRIE E")
  const gta: string[] = [];
  for (const m of infoS.matchAll(/\bG\.?T\.?A\.?\b\s*(?:N[º°O.]*|NUMERO|NR\.?)?\s*[:-]?\s*([A-Z]{0,3}[- ]?\d[\d.\-/]{2,24}\d(?:-[A-Z]{2})?)(?:\s*,?\s*SERIE\s*:?\s*([A-Z0-9]{1,3})\b)?/g)) {
    const g = m[1].trim() + (m[2] ? ` série ${m[2]}` : '');
    if (!gta.includes(g)) gta.push(g);
  }

  const descs = sem(itens.map((i) => i.descricao).join(' '));
  const macho = /\bMACHOS?\b|\bBOIS?\b|GARROTES?\b|\bTOUROS?\b|BEZERROS?\b|NOVILHOS?\b|MAMOTES?\b/.test(descs);
  const femea = /FEMEAS?\b|\bVACAS?\b|NOVILHAS?\b|BEZERRAS?\b|MATRIZ(ES)?\b/.test(descs);
  const sexo: Sexo | null = macho && femea ? 'misto' : macho ? 'macho' : femea ? 'femea' : null;
  // idade da GTA/nota: "0 A 12 MESES", "13 A 24 MESES" = animal de recria
  const recria = /BEZERR|GARROT|DESMAM|NOVILH|RECRIA|MAMOTE|\b(0|00|ATE) A? ?12 MESES|\b13 A 24 MESES/.test(descs);

  // quem vendeu: na nota de entrada é o "remetente"; na de saída, o emitente (e quem comprou é o outro lado)
  const vend = n.entrada ? n.destinatario : n.emitente;
  const comp = n.entrada ? n.emitente : n.destinatario;
  const data = dataISO(n.saida) ?? dataISO(n.emissao);
  const faltando: string[] = [];
  if (!cabecas) faltando.push('quantidade de cabeças');
  if (pesoMedio == null) faltando.push('peso médio');
  if (!precoCab) faltando.push('valor dos animais');
  if (!data) faltando.push('data');
  if (!itens.length) avisos.push('Não achei os produtos da nota.');

  return {
    numero: /\d/.test(n.numero ?? '') ? String(Number((n.numero ?? '').replace(/\D/g, '').slice(0, 12))) : null, serie: limpo(n.serie, 5), chave: n.chave, data, emissao: dataISO(n.emissao),
    fornecedor: limpo(vend.nome, 80), docFornecedor: formatarDoc(vend.doc),
    origem: vend.municipio ? `${limpo(vend.municipio, 60)}${vend.uf ? ` - ${vend.uf}` : ''}` : null,
    descricao: limpo(itens.map((i) => i.descricao).join('; '), 200) ?? '',
    cabecas, pesoTotal: pesoTotal ? Math.round(pesoTotal * 10) / 10 : null, pesoMedio,
    valorAnimais, precoCab, frete: n.frete && n.frete > 0 ? n.frete : null, valorNota: n.valorNota,
    gta, sexo, recria, faltando, avisos,
    comprador: limpo(comp.nome, 80), docComprador: formatarDoc(comp.doc),
    destino: comp.municipio ? `${limpo(comp.municipio, 60)}${comp.uf ? ` - ${comp.uf}` : ''}` : null,
    unidade: unidadeDosItens(itens),
    arrobas: arr > 0 ? Math.round(arr * 10000) / 10000 : null, kg: temPeso && peso > 0 ? Math.round(peso * 1000) / 1000 : null,
    pesoInfo: pesoInfo != null && pesoInfo >= 20 && pesoInfo <= 1500 ? pesoInfo : null,
    pesoTransporte: n.pesoLiquido || n.pesoBruto || null,
    pesoDe: pesoDoKg(itens, n.info),
    descontos: descontosDaNota(n.info, valorAnimais, n.retencao),
  };
}

/** Como os animais foram cobrados: todos os itens por cabeça, todos por kg ou todos por arroba (misturado = null). */
function unidadeDosItens(itens: ItemNota[]): DadosNota['unidade'] {
  const tipos = new Set(itens.map((it) => {
    const u = sem(it.unidade ?? '');
    return UN_KG.test(u) ? 'kg' : UN_ARROBA.test(u) ? 'arroba' : UN_CABECA.test(u) || !u ? 'cabeca' : 'outra';
  }));
  if (tipos.size !== 1 || tipos.has('outra')) return null;
  return [...tipos][0] as DadosNota['unidade'];
}

/**
 * O quilo da nota é de peso vivo ou de carcaça? Só pelo que está escrito ("KG VIVO", "PESO MORTO", "CARCAÇA",
 * unidade KGV). Escrito dos dois jeitos ou nada escrito = null (vendaNota.ts decide pelo preço e pela pesagem).
 */
function pesoDoKg(itens: ItemNota[], info: string): DadosNota['pesoDe'] {
  const t = sem([...itens.map((i) => `${i.descricao} ${i.unidade ?? ''}`), info].join(' '));
  const vivo = /PESO VIVO|KGS? VIVO|\bP\.? ?VIVO\b|\bKGV\b/.test(t);
  const carcaca = /CARCACA|PESO MORTO|KGS? MORTO|\bP\.? ?MORTO\b|PESO (FRIO|QUENTE)|\bKGC\b/.test(t);
  return vivo === carcaca ? null : vivo ? 'vivo' : 'carcaca';
}

const RE_TRIBUTO = /\b(FUNRURAL|SENAR|GIL ?[-/]? ?RAT|RAT|INSS|CONTRIBUICAO PREVIDENCIARIA|CONTRIB\.? PREVIDENCIARIA)\b/g;
// dinheiro com centavos ("1.533,94", "127,83"); não pega percentual ("1,50%") nem peso com 3 casas ("11.920,000")
const RE_DINHEIRO = /(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?![\d,]|\s*%)/g;

/**
 * Funrural (INSS), RAT e SENAR que o comprador descontou do produtor. Do XML (retTrib/vRetPrev) ou das informações
 * complementares: cada nome com o primeiro valor em R$ que vem depois dele (o valor da nota, que é a base, fica de
 * fora por ser grande demais). Mais de 5% do valor dos animais não é desconto de tributo: não usa.
 */
export function descontosDaNota(info: string, valorAnimais: number | null, retencao?: number | null): number | null {
  const teto = valorAnimais && valorAnimais > 0 ? valorAnimais * 0.05 : Infinity;
  if (retencao != null && retencao > 0 && retencao <= teto) return Math.round(retencao * 100) / 100;
  const S = sem(info);
  const nomes = [...S.matchAll(RE_TRIBUTO)];
  const valores: number[] = [];
  nomes.forEach((m, i) => {
    const ini = m.index! + m[0].length;
    const fim = Math.min(nomes[i + 1]?.index ?? S.length, ini + 90);
    for (const v of S.slice(ini, fim).matchAll(RE_DINHEIRO)) {
      const n = numBR(v[1]);
      if (n != null && n > 0 && n <= teto) { valores.push(n); break; }
    }
  });
  if (!valores.length) return null;
  const soma = valores.reduce((t, v) => t + v, 0);
  // um valor que é a soma dos outros é o total (ou o mesmo valor escrito duas vezes)
  const total = valores.find((v) => valores.length > 1 && Math.abs(v * 2 - soma) < 0.05) ?? soma;
  return total > 0 && total <= teto ? Math.round(total * 100) / 100 : null;
}

export function formatarDoc(d: string | null | undefined): string | null {
  const x = (d ?? '').replace(/\D/g, '');
  if (x.length === 14) return x === '00000000000000' ? null : x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (x.length === 11) return x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return limpo(d, 20);
}

/** Texto curto para as observações do lote (fica guardado junto com o lote). */
export function resumoParaObs(d: DadosNota): string {
  // O vaqueiro também lê a observação do lote: CPF de pessoa não vai nela (CNPJ de empresa é público).
  const doc = d.docFornecedor && d.docFornecedor.replace(/\D/g, '').length !== 11 ? ` (${d.docFornecedor})` : '';
  const partes = [
    `Compra pela NF ${d.numero ?? '?'}${d.serie ? ` série ${d.serie}` : ''}${d.emissao ? ` de ${d.emissao.split('-').reverse().join('/')}` : ''}`,
    d.fornecedor ? `Vendedor: ${d.fornecedor}${doc}` : null,
    d.origem ? `Origem: ${d.origem}` : null,
    d.gta.length ? `GTA: ${d.gta.join(', ')}` : null,
    d.chave ? `Chave: ${d.chave}` : null,
  ];
  return partes.filter(Boolean).join('. ') + '.';
}

/** Nome sugerido: "Compra NF 4521 - Agropecuaria Boa Vista". */
export function nomeSugerido(d: DadosNota): string {
  const f = d.fornecedor ? d.fornecedor.split(' ').slice(0, 3).join(' ') : '';
  const bonito = f.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  return [`Compra${d.numero ? ` NF ${d.numero}` : ''}`, bonito].filter(Boolean).join(' - ').slice(0, 60);
}

/** Texto do PDF tão curto que só pode ser imagem (nota escaneada ou foto): precisa da IA. */
export const pdfSemTexto = (trechos: Trecho[]) => trechos.reduce((t, x) => t + x.t.trim().length, 0) < 80;

/**
 * O que a IA leu (já limpo no servidor) no mesmo formato do PDF. A IA já diz quem vendeu e quem comprou, então aqui
 * o vendedor fica no lugar do emitente e o comprador no do destinatário. (A ler-foto antiga não manda o comprador.)
 */
export function notaDaIA(r: LeituraNota): NotaBruta {
  return {
    numero: r.numero, serie: r.serie, chave: null, emissao: r.dataEmissao, saida: r.dataSaida, entrada: false,
    emitente: { nome: r.fornecedor, doc: r.documento, municipio: r.municipio, uf: r.uf },
    destinatario: { nome: r.comprador ?? null, doc: r.documentoComprador ?? null, municipio: null, uf: null },
    itens: r.itens.map((i) => ({ ...i, cfop: null })), frete: r.frete, valorNota: r.valorNota, valorProdutos: null,
    volumes: r.volumes, especie: null, pesoLiquido: r.pesoLiquido, pesoBruto: r.pesoBruto, info: r.informacoes ?? '', natureza: null,
  };
}
