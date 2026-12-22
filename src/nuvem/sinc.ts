// Sincronização com a nuvem. O celular continua sendo o lugar onde se trabalha (funciona sem sinal);
// quando tem internet, envia o que mudou e baixa o que outras pessoas da equipe lançaram.
// Conflito: vale a última gravação que chegou ao servidor. O servidor confere e pode corrigir tudo.
import Dexie from 'dexie';
import { COPIA_INTEIRA, db, guardarCopiaInteira, MODO_EXEMPLO, semAnotar, SO_DO_SERVIDOR, TABELAS, type Pendente } from '../db';
import { ORDEM_SINC, trocarReferencias, type Papel } from './esquema';
import { ASSINATURA_PARADA, assinaturaParada } from '../bloqueio';

/**
 * lixeira, no "del": o pacote da lixeira (o servidor guarda o registro apagado, que pode voltar), ou false quando
 * o próprio app troca um registro por outro (ex.: o lançamento da compra refeito), que não vai para a lixeira.
 */
export interface OpEnvio { tabela: string; gid: string; op: 'put' | 'del'; dados?: Record<string, unknown>; lixeira?: string | false }
export interface Resultado { tabela: string; gid: string; ok: boolean; erro?: string; versao?: number }
/**
 * Linha que vem da nuvem. Apagada (excluido) com "lixeira": está na lixeira da fazenda, com os dados
 * (apagado_em: quando; apagado_por: o nome de quem apagou). Servidor sem a lixeira manda só as 5 primeiras.
 */
export interface LinhaRemota {
  tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean; versao: number | string;
  lixeira?: string | null; apagado_em?: string | Date | null; apagado_por?: string | null;
}
export interface Transporte {
  enviar(fazendaId: string, ops: OpEnvio[]): Promise<Resultado[]>;
  baixar(fazendaId: string, desde: number, limite: number): Promise<LinhaRemota[]>;
}
export interface FazendaNuvem { id: string; nome: string; papel: Papel }
export interface RelatorioSinc { enviados: number; recebidos: number; erros: { tabela: string; erro: string }[] }

const LOTE_ENVIO = 200;
/** Começo da mensagem do servidor quando o piquete já tem outro lote/grupo (gatilho em 20261124150000_pasto.sql). */
export const PIQUETE_OCUPADO = 'Piquete ocupado';
/** Começo da mensagem do servidor quando os piquetes passariam da área do módulo (gatilho em 20261124204700_area_modulo.sql). */
export const AREA_DO_MODULO = 'Área do módulo';
/**
 * Recusas que dependem da ordem de envio e somem depois que o resto subiu. Ex.: diminuiu um piquete e depois o módulo;
 * o módulo sobe antes (ordem das tabelas) e é recusado porque, na nuvem, o piquete ainda está grande.
 */
const TENTAR_DEPOIS = [PIQUETE_OCUPADO, AREA_DO_MODULO];
const tentarDepois = (erro?: string) => !!erro && TENTAR_DEPOIS.some((x) => erro.startsWith(x));
const LOTE_BAIXA = 500;
const ordem = (t: string) => { const i = (ORDEM_SINC as readonly string[]).indexOf(t); return i < 0 ? 99 : i; };
const TABS_SINC = [...TABELAS, 'pendentes', 'sincEstado', 'sincEspera', 'fotosAnotacao', 'lixeira', 'copias'];

// ---------- estado ----------

export async function lerEstado<T>(chave: string): Promise<T | undefined> {
  return (await db.sincEstado.get(chave))?.valor as T | undefined;
}
async function gravarEstado(chave: string, valor: unknown) { await db.sincEstado.put({ chave, valor }); }

export const fazendaLigada = () => lerEstado<FazendaNuvem>('fazenda');
/** Recusa de ligar a nuvem dentro do exemplo. */
export const NA_NUVEM_NAO_NO_EXEMPLO = 'Você está no exemplo. Saia do exemplo antes de usar a nuvem.';

/** Tabelas que o app já preenche sozinho num celular vazio (ingredientes e lembretes prontos, configuração). */
const COM_PADRAO = new Set<string>(['ingredientes', 'lembretes', 'config', 'ndvi']);
/** Há dados no celular? (para não misturar fazendas nem contas sem querer). O que está na lixeira também conta. */
export async function temDadosLocais(): Promise<boolean> {
  for (const t of TABELAS) if (!COM_PADRAO.has(t) && (await db.table(t).count()) > 0) return true;
  return (await db.lixeira.count()) > 0;
}

/**
 * Liga o celular a uma fazenda da nuvem.
 * "enviar": os dados deste celular sobem para a fazenda (fazenda nova).
 * "baixar": o celular é limpo e recebe os dados da fazenda (entrar numa equipe).
 */
export async function ligarFazenda(f: FazendaNuvem, modo: 'enviar' | 'baixar') {
  // No exemplo (banco separado, src/exemplo.ts) nada vai para a nuvem nem desce dela.
  if (MODO_EXEMPLO) throw new Error(NA_NUVEM_NAO_NO_EXEMPLO);
  await semAnotar(TABS_SINC, async () => {
    // O que estava no celular fica numa cópia inteira na lixeira (volta só fora da nuvem, para não ir para a fazenda).
    if (modo === 'baixar') await guardarCopiaInteira('entrar_fazenda', f.nome);
    await db.pendentes.clear();
    await db.sincEspera.clear();
    await db.sincEstado.clear();
    if (modo === 'baixar') {
      for (const t of TABELAS) await db.table(t).clear();
      await db.fotosAnotacao.clear();
      // A lixeira da fazenda desce da nuvem; a de antes foi junto na cópia inteira.
      await db.lixeira.where('tabela').notEqual(COPIA_INTEIRA).delete();
    } else {
      const em = Date.now();
      for (const t of TABELAS) {
        if (SO_DO_SERVIDOR.has(t)) continue;
        const chaves = (await db.table(t).toCollection().primaryKeys()) as (number | string)[];
        if (chaves.length) await db.pendentes.bulkPut(chaves.map((chave) => ({ tabela: t, chave, op: 'put' as const, em })));
      }
      // as fotos das anotações também sobem para a pasta da fazenda nova
      await db.fotosAnotacao.filter((f) => f.estado === 'apagar' || !f.dados).delete();
      await db.fotosAnotacao.toCollection().modify((f) => { f.estado = 'enviar'; delete f.erro; });
    }
    await gravarEstado('fazenda', f);
    await gravarEstado('versao', 0);
  });
}

/** Desliga da nuvem. Os dados continuam no celular. */
export async function desligarFazenda() {
  await semAnotar(TABS_SINC, async () => {
    await db.pendentes.clear();
    await db.sincEspera.clear();
    await db.sincEstado.clear();
  });
}

/** Quantas mudanças deste celular ainda não chegaram à nuvem (0 se não está ligado a uma fazenda). */
export async function mudancasSemEnviar(): Promise<number> {
  return (await fazendaLigada()) ? db.pendentes.count() : 0;
}

/** Apaga tudo deste celular (dados e ligação com a nuvem). Na nuvem nada muda. */
export async function apagarDadosDoCelular() {
  await semAnotar(TABS_SINC, async () => {
    for (const t of TABS_SINC) await db.table(t).clear();
  });
}

// ---------- tradução entre o celular (ids numéricos) e a nuvem (gid) ----------

type Reg = Record<string, unknown>;

/** Em sincEstado: o id deste celular guardado para um registro que não está nele ("ref:formulas:<gid>" → 12). */
const RESERVA = 'ref:';

/** Gasta um id da tabela sem deixar nada nela: nenhum registro novo vai usar este número. */
function reservarId(tabela: string): Promise<number> {
  const loja = Dexie.currentTransaction!.idbtrans.objectStore(tabela);
  return new Dexie.Promise<number>((ok, erro) => {
    const r = loja.add({});
    r.onsuccess = () => { loja.delete(r.result); ok(r.result as number); };
    r.onerror = () => erro(r.error);
  }) as unknown as Promise<number>;
}

class Tradutor {
  private gidPorId = new Map<string, string | null>();
  private idPorGid = new Map<string, number | null>();
  /**
   * reservas: ids já guardados (RESERVA). acabou: a nuvem já mandou tudo o que tinha, então o que ainda falta
   * não vem mais (foi apagado de vez): quem aponta para ele não precisa esperar.
   */
  constructor(private reservas = new Map<string, number>(), private acabou = false) {}
  async gid(tabela: string, id: unknown): Promise<string | null> {
    if (typeof id !== 'number') return null;
    const k = `${tabela}:${id}`;
    if (!this.gidPorId.has(k)) this.gidPorId.set(k, ((await db.table(tabela).get(id)) as Reg | undefined)?.gid as string ?? null);
    return this.gidPorId.get(k)!;
  }
  async id(tabela: string, gid: unknown): Promise<number | null> {
    if (typeof gid !== 'string') return null;
    const k = `${tabela}:${gid}`;
    if (!this.idPorGid.has(k) || this.idPorGid.get(k) == null) {
      const r = (await db.table(tabela).where('gid').equals(gid).first()) as Reg | undefined;
      this.idPorGid.set(k, (r?.id as number) ?? (await this.idDeQuemNaoEsta(tabela, gid)));
    }
    return this.idPorGid.get(k)!;
  }
  /**
   * O registro apontado não está neste celular. Apagado na fazenda (está na lixeira): vale o id que ele tinha aqui, ou um
   * guardado para ele se voltar. Sem isto, tudo o que usou uma fórmula ou um insumo apagado (os tratos, as batidas e o
   * estoque deles) ficava esperando para sempre num celular novo, e as contas saíam diferentes de um celular para o outro.
   */
  private async idDeQuemNaoEsta(tabela: string, gid: string): Promise<number | null> {
    const lx = await db.lixeira.get([tabela, gid]);
    if (lx?.idLocal != null) return lx.idLocal;
    const k = `${tabela}:${gid}`;
    const guardado = this.reservas.get(k);
    if (guardado != null) return guardado;
    if (!lx && !this.acabou) return null;
    const id = await reservarId(tabela);
    if (lx) await db.lixeira.put({ ...lx, idLocal: id });
    else { this.reservas.set(k, id); await gravarEstado(RESERVA + k, id); }
    return id;
  }
  lembrar(tabela: string, id: number, gid: string) { this.idPorGid.set(`${tabela}:${gid}`, id); this.gidPorId.set(`${tabela}:${id}`, gid); }
}

async function traduzir(tabela: string, r: Reg, para: 'nuvem' | 'local', tr: Tradutor): Promise<{ reg: Reg; faltou: boolean }> {
  let faltou = false;
  const reg = await trocarReferencias(tabela, r, async (alvo, v) => {
    if (v == null || !alvo) return undefined;
    const x = para === 'nuvem' ? await tr.gid(alvo, v) : await tr.id(alvo, v);
    if (x == null) faltou = true;
    return x ?? undefined;
  });
  // referência para algo que não existe mais no celular: para a nuvem é só deixar sem; do servidor, espera chegar.
  return { reg, faltou: para === 'local' && faltou };
}

// ---------- envio ----------

async function enviar(t: Transporte, f: FazendaNuvem, rel: RelatorioSinc) {
  for (let rodada = 0; rodada < 50; rodada++) {
    const todos = (await db.pendentes.toArray()).filter((p) => !p.erro).sort((a, b) => ordem(a.tabela) - ordem(b.tabela));
    if (!todos.length) return;
    const lote = todos.slice(0, LOTE_ENVIO);
    const tr = new Tradutor();
    const ops: OpEnvio[] = [];
    const de: Pendente[] = [];
    const sobra: Pendente[] = [];
    for (const p of lote) {
      if (p.op === 'del') {
        const gid = p.tabela === 'config' ? String(p.chave) : p.gid;
        if (!gid) { sobra.push(p); continue; }
        ops.push({ tabela: p.tabela, gid, op: 'del', ...(p.lixeira !== undefined ? { lixeira: p.lixeira } : {}) }); de.push(p);
        continue;
      }
      const r = (await db.table(p.tabela).get(p.chave)) as Reg | undefined;
      if (!r) { sobra.push(p); continue; }
      const gid = p.tabela === 'config' ? String(r.chave) : (r.gid as string);
      const { reg } = await traduzir(p.tabela, r, 'nuvem', tr);
      ops.push({ tabela: p.tabela, gid, op: 'put', dados: reg }); de.push(p);
    }
    if (sobra.length) await removerSeIgual(sobra);
    if (!ops.length) continue;
    const res = await t.enviar(f.id, ops);
    const ok: Pendente[] = [];
    await db.transaction('rw', db.pendentes, async () => {
      for (let i = 0; i < de.length; i++) {
        const r = res[i];
        const atual = await db.pendentes.get([de[i].tabela, de[i].chave]);
        if (!atual || atual.em !== de[i].em) continue; // mudou enquanto enviava: vai de novo
        if (r?.ok) ok.push(atual);
        else {
          await db.pendentes.put({ ...atual, erro: r?.erro ?? 'Não foi enviado.' });
          rel.erros.push({ tabela: de[i].tabela, erro: r?.erro ?? 'Não foi enviado.' });
        }
      }
      await db.pendentes.bulkDelete(ok.map((p) => [p.tabela, p.chave] as [string, number | string]));
    });
    rel.enviados += ok.length;
  }
}

async function removerSeIgual(lista: Pendente[]) {
  await db.transaction('rw', db.pendentes, async () => {
    for (const p of lista) {
      const a = await db.pendentes.get([p.tabela, p.chave]);
      if (a && a.em === p.em) await db.pendentes.delete([p.tabela, p.chave]);
    }
  });
}

// ---------- recebimento ----------

// A API manda a data como texto (ISO); o Postgres de teste, como Date.
const emMs = (s?: string | Date | null) => {
  const t = s instanceof Date ? s.getTime() : s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : undefined;
};

/** Mesmo conteúdo? (campo vazio e campo que não existe são a mesma coisa) */
function igual(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a == null || b == null || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Reg, y = b as Reg;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => igual(x[k], y[k]));
}

interface ModoAplicar {
  /** A nuvem já mandou tudo: o que ainda está esperando outro registro entra assim mesmo (ver Tradutor). */
  acabou?: boolean;
  /** Relendo o que já tinha descido (conferir): não mexe no que mudou aqui, nem no que o servidor recusou. */
  conferindo?: boolean;
}

async function aplicar(linhas: LinhaRemota[], rel: RelatorioSinc, { acabou = false, conferindo = false }: ModoAplicar = {}) {
  await semAnotar(TABS_SINC, async () => {
    // O que este app não entendeu (erro) é tentado uma vez por sincronização, não de novo no fim dela.
    const espera = (await db.sincEspera.toArray()).filter((e) => !(acabou && e.erro)).map((e) => e.linha as LinhaRemota);
    const fila = [...espera, ...linhas].filter((l) => (TABELAS as readonly string[]).includes(l.tabela))
      .sort((a, b) => ordem(a.tabela) - ordem(b.tabela) || Number(a.versao) - Number(b.versao));
    const reservas = new Map((await db.sincEstado.where('chave').startsWith(RESERVA).toArray()).map((r) => [r.chave.slice(RESERVA.length), r.valor as number]));
    const tr = new Tradutor(reservas, acabou);
    for (const l of fila) {
      const tab = db.table(l.tabela);
      const cfg = l.tabela === 'config';
      const local = cfg ? ((await tab.get(l.gid)) as Reg | undefined) : ((await tab.where('gid').equals(l.gid).first()) as Reg | undefined);
      const chave = cfg ? l.gid : (local?.id as number | undefined);
      const lx = cfg ? undefined : await db.lixeira.get([l.tabela, l.gid]);
      // Apagado aqui e ainda não subiu: o "del" está na fila com o id que ele tinha neste celular.
      const pend = chave != null ? await db.pendentes.get([l.tabela, chave])
        : lx?.idLocal != null ? await db.pendentes.get([l.tabela, lx.idLocal]).then((p) => (p?.op === 'del' && p.gid === l.gid ? p : undefined)) : undefined;
      if (pend && !pend.erro) { await db.sincEspera.delete([l.tabela, l.gid]); continue; } // a mudança daqui ainda vai subir
      if (pend && conferindo) continue; // recusada: a pessoa ainda vai corrigir
      const reserva = cfg ? undefined : reservas.get(`${l.tabela}:${l.gid}`);
      if (l.excluido || !l.dados) {
        if (chave != null) await tab.delete(chave);
        // Na lixeira da fazenda: guarda aqui também, para qualquer celular da equipe poder restaurar.
        // (Apagado sem lixeira, por um servidor antigo: o que já estiver na lixeira deste celular fica.)
        if (!cfg && l.excluido && l.dados && l.lixeira && !SO_DO_SERVIDOR.has(l.tabela)) {
          const por = l.apagado_por ?? lx?.por;
          await db.lixeira.put({
            tabela: l.tabela, gid: l.gid, pacote: l.lixeira, dados: l.dados, idLocal: (chave as number | undefined) ?? lx?.idLocal ?? reserva,
            em: emMs(l.apagado_em) ?? lx?.em ?? Date.now(), ...(por ? { por } : {}),
          });
        }
      } else {
        const { reg, faltou } = await traduzir(l.tabela, l.dados, 'local', tr);
        if (faltou) { await db.sincEspera.put({ tabela: l.tabela, gid: l.gid, linha: l }); continue; }
        if (conferindo && local && igual(local, cfg ? reg : { ...reg, id: chave, gid: l.gid })) { await db.sincEspera.delete([l.tabela, l.gid]); continue; }
        // Alguém restaurou da lixeira: volta com o id que tinha neste celular (ou o guardado para ele), se ainda estiver livre.
        let id = chave as number | undefined;
        const guardado = lx?.idLocal ?? reserva;
        if (id == null && guardado != null && !(await tab.get(guardado))) id = guardado;
        try {
          if (cfg) await tab.put(reg);
          else if (id != null) { await tab.put({ ...reg, id, gid: l.gid }); tr.lembrar(l.tabela, id, l.gid); }
          else tr.lembrar(l.tabela, (await tab.add({ ...reg, gid: l.gid })) as number, l.gid);
        } catch (e) {
          // Não coube nas regras deste app (ex.: feito num app mais novo): fica guardado e tenta de novo, em vez de se perder.
          const erro = (e as Error).message;
          rel.erros.push({ tabela: l.tabela, erro });
          await db.sincEspera.put({ tabela: l.tabela, gid: l.gid, linha: l, erro });
          continue;
        }
        if (lx) await db.lixeira.delete([l.tabela, l.gid]);
      }
      if (reserva != null) await db.sincEstado.delete(`${RESERVA}${l.tabela}:${l.gid}`);
      if (chave != null) await db.pendentes.delete([l.tabela, chave]);
      await db.sincEspera.delete([l.tabela, l.gid]);
      rel.recebidos++;
    }
  });
}

const maiorVersao = (desde: number, linhas: LinhaRemota[]) => linhas.reduce((m, l) => Math.max(m, Number(l.versao)), desde);

async function baixar(t: Transporte, f: FazendaNuvem, rel: RelatorioSinc) {
  await conferir(t, f, rel);
  for (let rodada = 0; rodada < 1000; rodada++) {
    const desde = (await lerEstado<number>('versao')) ?? 0;
    const linhas = await t.baixar(f.id, desde, LOTE_BAIXA);
    // Sem nada novo, tenta uma vez o que estava esperando.
    if (linhas.length || (rodada === 0 && (await db.sincEspera.count()))) await aplicar(linhas, rel);
    if (linhas.length) await gravarEstado('versao', maiorVersao(desde, linhas));
    if (linhas.length < LOTE_BAIXA) {
      // Baixou tudo. O que ainda espera aponta para algo que a nuvem não tem mais: entra assim mesmo.
      if (await db.sincEspera.count()) await aplicar([], rel, { acabou: true });
      return;
    }
  }
}

/** Mude o número para todos os celulares conferirem de novo, uma vez. */
const CONFERENCIA = 1;
/**
 * Conferência, uma vez por celular: relê da nuvem tudo o que ele já devia ter e acerta só o que estiver diferente.
 * Até a migração 20261222120000_fila_de_envio.sql, dois celulares enviando ao mesmo tempo podiam fazer um terceiro
 * pular uma mudança para sempre (o porquê está explicado lá). Aqui ele recupera o que pulou.
 * Se a internet cair no meio, continua de onde parou na próxima vez.
 */
async function conferir(t: Transporte, f: FazendaNuvem, rel: RelatorioSinc) {
  if ((await lerEstado<number>('conferencia')) === CONFERENCIA) return;
  const ate = (await lerEstado<number>('versao')) ?? 0;
  let desde = (await lerEstado<number>('conferindo')) ?? 0;
  while (desde < ate) {
    const linhas = await t.baixar(f.id, desde, LOTE_BAIXA);
    if (!linhas.length) break;
    await aplicar(linhas, rel, { conferindo: true });
    desde = maiorVersao(desde, linhas);
    await gravarEstado('conferindo', desde);
    if (linhas.length < LOTE_BAIXA) break;
  }
  await db.sincEstado.delete('conferindo');
  await gravarEstado('conferencia', CONFERENCIA);
}

let rodando: Promise<RelatorioSinc> | null = null;

/** Envia e depois baixa. Se já estiver rodando, espera a mesma rodada. */
export function sincronizar(t: Transporte): Promise<RelatorioSinc> {
  if (rodando) return rodando;
  rodando = (async () => {
    const f = await fazendaLigada();
    const rel: RelatorioSinc = { enviados: 0, recebidos: 0, erros: [] };
    if (!f) return rel;
    if (f.papel !== 'consultor') {
      // Recusado porque a assinatura estava parada: quando o celular vê que voltou a valer, tenta de novo sozinho.
      if (!assinaturaParada()) {
        const parados = (await db.pendentes.toArray()).filter((p) => p.erro?.startsWith(ASSINATURA_PARADA));
        if (parados.length) await db.pendentes.bulkPut(parados.map(({ erro: _e, ...p }) => p));
      }
      await enviar(t, f, rel);
      // Troca de piquete: se o lote que entrou foi enviado antes do que saiu, o servidor recusa ("Piquete ocupado").
      // Área do módulo: se o módulo diminuiu depois do piquete, o módulo sobe antes e é recusado ("Área do módulo").
      // Depois que o resto subiu, tenta de novo esses (até 2 vezes).
      for (let i = 0; i < 2; i++) {
        const presos = (await db.pendentes.toArray()).filter((p) => tentarDepois(p.erro));
        if (!presos.length || !rel.enviados) break;
        const antes = rel.enviados;
        await db.pendentes.bulkPut(presos.map(({ erro: _e, ...p }) => p));
        rel.erros = rel.erros.filter((e) => !tentarDepois(e.erro));
        await enviar(t, f, rel);
        if (rel.enviados === antes) break;
      }
    }
    await baixar(t, f, rel);
    await gravarEstado('ultima', Date.now());
    return rel;
  })().finally(() => { rodando = null; });
  return rodando;
}

/** Tenta de novo o que o servidor recusou (depois de a pessoa corrigir, ou numa nova versão do app). */
export async function tentarDeNovo() {
  await db.pendentes.toCollection().modify((p: Pendente) => { delete p.erro; });
}
