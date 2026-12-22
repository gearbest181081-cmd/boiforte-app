// Importar o mapa inteiro da fazenda (KML ou KMZ do Google Earth, ou GeoJSON) de uma vez:
// cada área desenhada vira módulo, piquete ou fica de fora (reserva, APP, curral, praça...).
// A pessoa vê a prévia e confirma; os módulos e piquetes são criados pelas mesmas funções do cadastro
// (novoModulo/novoPiquete), então a regra da área do módulo vale aqui e no servidor.
import { unzipSync, strFromU8 } from 'fflate';
import { recusarProgramaDisfarcado } from './tipoArquivo';
import { db, type Modulo, type Piquete } from './db';
import { areaHa, limparContorno, type Ponto } from './pastoGeo';
import { FOLGA_AREA_HA, novoModulo, novoPiquete } from './pasto';
import { ErroValidacao } from './validar';
import { fmtNum } from './calc';

export type TipoArea = 'modulo' | 'piquete' | 'fora';

export interface AreaMapa {
  /** Número da área no arquivo (0, 1, 2...). */
  chave: number;
  nome: string;
  /** Nome como veio no arquivo (com a área escrita, se tinha). */
  original: string;
  contorno: Ponto[];
  areaHa: number;
  tipo: TipoArea;
  /** Para piquete: "n:<chave>" (módulo novo deste arquivo) ou "e:<id>" (módulo já cadastrado). */
  modulo?: string;
}

export const MAX_ARQUIVO_MAPA = 10 * 1024 * 1024;
const MAX_AREAS = 300;

export class ErroMapa extends Error { constructor(m: string) { super(m); this.name = 'ErroMapa'; } }

/** Tira a área escrita no nome ("PIQUETE_1 ( 5,76ha )" vira "PIQUETE_1") e os espaços a mais. */
export function limparNome(n: string): string {
  return n
    .replace(/\.km[lz]$/i, '')
    .replace(/\(\s*[\d.,]+\s*(ha|hectares?|mt|m)?\s*\)/gi, '')
    .replace(/\b[\d.,]+\s*ha\b/gi, '')
    .replace(/\b\d+\s*mt\b/gi, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function texto(xml: string): string {
  return xml
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') { const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m; }
      return ENTIDADES[e.toLowerCase()] ?? m;
    })
    .trim();
}

function pontosKml(b: string): Ponto[] {
  return b.trim().split(/\s+/).map((tr) => tr.split(',')).filter((x) => x.length >= 2).map((x) => ({ lon: Number(x[0]), lat: Number(x[1]) }));
}

/** Contorno de fora do maior polígono deste trecho do KML (linhas e pontos não contam). */
function maiorPoligonoKml(trecho: string): Ponto[] | null {
  let melhor: Ponto[] | null = null;
  for (const pol of trecho.matchAll(/<Polygon[\s>][\s\S]*?<\/Polygon>/gi)) {
    const ext = /<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pol[0]) ?? /<coordinates>([\s\S]*?)<\/coordinates>/i.exec(pol[0]);
    if (!ext) continue;
    const c = limparContorno(pontosKml(ext[1]));
    if (c.length >= 3 && (!melhor || areaHa(c) > areaHa(melhor))) melhor = c;
  }
  return melhor;
}

function areasKml(t: string): { nome: string; contorno: Ponto[] }[] {
  const out: { nome: string; contorno: Ponto[] }[] = [];
  for (const m of t.matchAll(/<Placemark[\s>][\s\S]*?<\/Placemark>/gi)) {
    const c = maiorPoligonoKml(m[0]);
    if (!c) continue;
    const nome = /<name>([\s\S]*?)<\/name>/i.exec(m[0]);
    out.push({ nome: nome ? texto(nome[1]) : '', contorno: c });
  }
  return out;
}

function areasGeoJson(j: unknown): { nome: string; contorno: Ponto[] }[] {
  const out: { nome: string; contorno: Ponto[] }[] = [];
  const anel = (c: unknown) => limparContorno(Array.isArray(c) ? c.filter((x) => Array.isArray(x) && x.length >= 2).map((x) => ({ lon: Number(x[0]), lat: Number(x[1]) })) : []);
  const visitar = (g: unknown, nome: string, prof = 0) => {
    if (!g || typeof g !== 'object' || prof > 6) return;
    const o = g as { type?: string; features?: unknown[]; geometry?: unknown; properties?: Record<string, unknown>; coordinates?: unknown };
    if (o.type === 'FeatureCollection' && Array.isArray(o.features)) o.features.slice(0, MAX_AREAS).forEach((f) => visitar(f, '', prof + 1));
    else if (o.type === 'Feature') {
      const p = o.properties ?? {};
      visitar(o.geometry, String(p.name ?? p.nome ?? p.Name ?? p.NOME ?? ''), prof + 1);
    } else if (o.type === 'Polygon' || o.type === 'MultiPolygon') {
      const aneis = o.type === 'Polygon' ? [anel((o.coordinates as unknown[])?.[0])] : ((o.coordinates as unknown[][]) ?? []).map((p) => anel(p?.[0]));
      const bons = aneis.filter((a) => a.length >= 3);
      if (bons.length) out.push({ nome, contorno: bons.reduce((m, a) => (areaHa(a) > areaHa(m) ? a : m)) });
    }
  };
  visitar(j, '');
  return out;
}

/** Texto do arquivo: o KMZ é um zip com o KML dentro (o doc.kml ou o primeiro .kml). */
export function textoDoArquivo(bytes: Uint8Array): string {
  if (bytes.length > MAX_ARQUIVO_MAPA) throw new ErroMapa('Arquivo grande demais (até 10 MB).');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let arqs: Record<string, Uint8Array>;
    try {
      let total = 0; // muitos KML dentro de um KMZ pequeno não podem encher a memória do celular
      arqs = unzipSync(bytes, { filter: (f) => /\.kml$/i.test(f.name) && f.originalSize <= MAX_ARQUIVO_MAPA && (total += f.originalSize) <= 2 * MAX_ARQUIVO_MAPA });
    } catch { throw new ErroMapa('Não consegui abrir este KMZ.'); }
    const nomes = Object.keys(arqs);
    const kml = nomes.find((n) => /(^|\/)doc\.kml$/i.test(n)) ?? nomes[0];
    if (!kml) throw new ErroMapa('Este KMZ não tem mapa (KML) dentro.');
    return strFromU8(arqs[kml]);
  }
  recusarProgramaDisfarcado(bytes);
  return strFromU8(bytes);
}

/** Lê todas as áreas (polígonos) do arquivo, com o nome e a área de cada uma, e já sugere o que é cada uma. */
export function lerMapa(bytes: Uint8Array): AreaMapa[] {
  const t = textoDoArquivo(bytes).trim();
  let brutas: { nome: string; contorno: Ponto[] }[];
  if (t.startsWith('{')) {
    let j: unknown;
    try { j = JSON.parse(t); } catch { throw new ErroMapa('Não consegui ler este arquivo GeoJSON.'); }
    brutas = areasGeoJson(j);
  } else if (/<kml|<Placemark/i.test(t)) {
    brutas = areasKml(t);
  } else {
    throw new ErroMapa('Use o arquivo do Google Earth (.kml ou .kmz) ou um GeoJSON.');
  }
  if (!brutas.length) throw new ErroMapa('Não achei nenhuma área desenhada (polígono) neste arquivo.');
  if (brutas.length > MAX_AREAS) throw new ErroMapa(`O arquivo tem ${brutas.length} áreas. O máximo de uma vez é ${MAX_AREAS}.`);
  const areas: AreaMapa[] = brutas.map((b, i) => ({
    chave: i, original: b.nome, nome: limparNome(b.nome) || `Área ${i + 1}`, contorno: b.contorno,
    areaHa: Math.round(areaHa(b.contorno) * 100) / 100, tipo: 'fora',
  }));
  return sugerir(areas);
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** Mesmo nome, sem ligar para acento, maiúscula, "_" e a área escrita no nome. */
export const mesmoNome = (a: string, b: string) => semAcento(limparNome(a)) === semAcento(limparNome(b));

/** Pelo nome: "MÓDULO..." é módulo, "PIQUETE..." é piquete, o resto fica de fora. O piquete vai para o módulo que o contém. */
export function sugerir(areas: AreaMapa[]): AreaMapa[] {
  const out = areas.map((a) => {
    const n = semAcento(a.original || a.nome);
    const tipo: TipoArea = /\bM[OÓ]DULO|\bRETIRO\b/.test(n) ? 'modulo' : /\bPIQUETE|\bPASTO\b|\bPASTAGEM\b/.test(n) ? 'piquete' : 'fora';
    return { ...a, tipo };
  });
  return out.map((a) => (a.tipo === 'piquete' ? { ...a, modulo: moduloQueContem(a, out) } : a));
}

/** O menor módulo do arquivo que tem o meio do piquete dentro. */
export function moduloQueContem(p: AreaMapa, areas: AreaMapa[]): string | undefined {
  const meio = centro(p.contorno);
  const dentro = areas.filter((m) => m.tipo === 'modulo' && m.chave !== p.chave && pontoDentro(meio, m.contorno));
  if (!dentro.length) return undefined;
  return `n:${dentro.reduce((a, b) => (b.areaHa < a.areaHa ? b : a)).chave}`;
}

export function centro(c: Ponto[]): Ponto {
  return { lat: c.reduce((s, p) => s + p.lat, 0) / c.length, lon: c.reduce((s, p) => s + p.lon, 0) / c.length };
}

export function pontoDentro(p: Ponto, poli: Ponto[]): boolean {
  let dentro = false;
  for (let i = 0, j = poli.length - 1; i < poli.length; j = i++) {
    const a = poli[i], b = poli[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) dentro = !dentro;
  }
  return dentro;
}

// ------------------------------------------------------------ conferir antes de criar

/** Os piquetes podem passar um pouquinho do desenho do módulo (traço do Google Earth); até 2% o módulo é aumentado. */
export const FOLGA_DESENHO = 0.02;

export interface PlanoModulo {
  /** "n:<chave>" ou "e:<id>". */
  ref: string; nome: string; novo: boolean;
  /** Área que o módulo vai ter (a do desenho, ou um pouco maior se os piquetes passam até 2%). */
  areaHa: number | null;
  /** Área do desenho, quando foi aumentada. */
  ajustadoDe?: number;
  piquetes: AreaMapa[];
  /** Soma dos piquetes do arquivo + os que o módulo já tem. */
  usada: number;
}
export interface Plano { modulos: PlanoModulo[]; fora: AreaMapa[]; problemas: string[]; avisos: string[] }

const ha = (v: number) => `${fmtNum(v, 2)} ha`;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Monta o que vai ser criado e confere tudo: piquete sem módulo, nome em branco, nome repetido e a regra
 * da área do módulo (a soma dos piquetes não passa da área do módulo). Com "problemas" não dá para importar.
 */
export function montarPlano(areas: AreaMapa[], existentes: { modulos: Modulo[]; piquetes: Piquete[] }): Plano {
  const problemas: string[] = [];
  const avisos: string[] = [];
  const modulos = new Map<string, PlanoModulo>();
  for (const a of areas.filter((x) => x.tipo === 'modulo')) {
    modulos.set(`n:${a.chave}`, { ref: `n:${a.chave}`, nome: a.nome.trim(), novo: true, areaHa: a.areaHa, piquetes: [], usada: 0 });
  }
  for (const m of existentes.modulos) {
    const doModulo = existentes.piquetes.filter((p) => p.moduloId === m.id);
    modulos.set(`e:${m.id}`, { ref: `e:${m.id}`, nome: m.nome, novo: false, areaHa: m.areaHa ?? null, piquetes: [], usada: doModulo.reduce((s, p) => s + (p.areaHa ?? 0), 0) });
  }
  for (const a of areas) {
    if (a.tipo !== 'fora' && !a.nome.trim()) problemas.push(`Dê um nome à área de ${ha(a.areaHa)}.`);
  }
  for (const p of areas.filter((x) => x.tipo === 'piquete')) {
    const m = p.modulo ? modulos.get(p.modulo) : undefined;
    if (!m) { problemas.push(`Escolha o módulo do piquete "${p.nome}".`); continue; }
    m.piquetes.push(p);
    m.usada += p.areaHa;
  }
  const nomesModulos = new Map<string, number>();
  for (const m of modulos.values()) nomesModulos.set(semAcento(m.nome), (nomesModulos.get(semAcento(m.nome)) ?? 0) + 1);
  for (const m of modulos.values()) {
    if (m.novo && (nomesModulos.get(semAcento(m.nome)) ?? 0) > 1) avisos.push(`Há mais de um módulo com o nome "${m.nome}".`);
    const nomes = [
      ...existentes.piquetes.filter((p) => !m.novo && `e:${p.moduloId}` === m.ref).map((p) => p.nome),
      ...m.piquetes.map((p) => p.nome),
    ].map((n) => semAcento(n.trim()));
    const repetidos = [...new Set(nomes.filter((n, i) => n && nomes.indexOf(n) !== i))];
    for (const n of repetidos) {
      const original = m.piquetes.find((p) => semAcento(p.nome.trim()) === n)?.nome ?? n;
      problemas.push(`O módulo "${m.nome}" ficaria com dois piquetes chamados "${original}". Mude o nome de um deles.`);
    }
    if (!m.piquetes.length || m.areaHa == null) continue;
    if (m.usada > m.areaHa + FOLGA_AREA_HA) {
      if (m.novo && m.usada <= m.areaHa * (1 + FOLGA_DESENHO)) {
        m.ajustadoDe = m.areaHa;
        m.areaHa = r2(Math.ceil(m.usada * 100) / 100);
        avisos.push(`Os piquetes do módulo "${m.nome}" somam ${ha(m.usada)}, um pouco mais que o desenho do módulo (${ha(m.ajustadoDe)}). O módulo vai ficar com ${ha(m.areaHa)}.`);
      } else {
        problemas.push(m.novo
          ? `Os piquetes do módulo "${m.nome}" somam ${ha(m.usada)}, mas o módulo tem ${ha(m.areaHa)}. Confira se algum piquete está no módulo errado.`
          : `O módulo "${m.nome}" tem ${ha(m.areaHa)} e os piquetes (os que já tem e os novos) somariam ${ha(m.usada)}. Aumente a área do módulo em Fazenda ou escolha outro módulo.`);
      }
    }
  }
  return {
    modulos: [...modulos.values()].filter((m) => m.novo || m.piquetes.length),
    fora: areas.filter((a) => a.tipo === 'fora'),
    problemas,
    avisos,
  };
}

/**
 * Cria os módulos e piquetes do plano, tudo junto: se um falhar, nada fica criado.
 * Usa novoModulo/novoPiquete, que conferem a área do módulo (o servidor confere de novo ao sincronizar).
 */
export async function importarPlano(propriedadeId: number, plano: Plano): Promise<{ modulos: number; piquetes: number }> {
  if (plano.problemas.length) throw new ErroValidacao(plano.problemas[0]);
  let nm = 0, np = 0;
  await db.transaction('rw', db.modulos, db.piquetes, async () => {
    for (const m of plano.modulos) {
      let id: number;
      if (m.novo) {
        id = await novoModulo({ propriedadeId, nome: m.nome, areaHa: m.areaHa });
        nm++;
      } else {
        id = Number(m.ref.slice(2));
        const mod = await db.modulos.get(id);
        if (!mod || mod.propriedadeId !== propriedadeId) throw new ErroValidacao(`O módulo "${m.nome}" não é desta fazenda.`);
      }
      for (const p of m.piquetes) {
        await novoPiquete({ moduloId: id, nome: p.nome.trim(), areaHa: p.areaHa, contorno: p.contorno });
        np++;
      }
    }
  });
  return { modulos: nm, piquetes: np };
}
