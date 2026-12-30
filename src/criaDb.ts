// Cria: gravações no banco do celular (grupos, animais, reprodução, pesagens e desmama).
import { db, fecharOcupacao, naLixeira, piqueteAoReabrir, trocaDoApp, type Animal, type Desmama, type EventoReprodutivo, type Grupo } from './db';
import { ErroValidacao } from './validar';
import { diasEntre, fmtData, hojeISO } from './calc';
import { ativoCria, cabecasGrupo, MAX_VARIOS, proximaVersao, resumoPacote, uaGrupo, type ItemDesmama, type LotacaoCria } from './cria';
import { estaNoLote } from './cabecas';
import { entrarNoPiquete, KG_UA, lerOcupacoes, lotacaoAlta, ocupantesAtuais, sairDoPiquete } from './pasto';
import type { Fase } from './db';

// Sem estas conferências, gravar num registro que já não existe (outra pessoa apagou) diria "salvo" sem salvar nada.
const SUMIU_GRUPO = 'Este grupo não existe mais. Outra pessoa pode ter apagado. Veja na lixeira.';
const SUMIU_ANIMAL = 'Este animal não existe mais. Outra pessoa pode ter apagado. Veja na lixeira.';

/** Piquete livre: não pode ter lote ativo nem outro grupo de manejo ativo. */
export async function piqueteOcupado(piqueteId: number, menosGrupo?: number): Promise<string | null> {
  const lote = await db.lotes.where('piqueteId').equals(piqueteId).filter((l) => !l.encerrado).first();
  if (lote) return `o lote ${lote.nome}`;
  const g = await db.grupos.where('piqueteId').equals(piqueteId).filter((x) => !x.encerrado && x.id !== menosGrupo).first();
  return g ? `o grupo ${g.nome}` : null;
}

/** Tabelas de quem entra e sai de piquete (as mesmas do Pasto) + as do rebanho, para contar as cabeças do grupo. */
const tabelasPiquete = () => [db.grupos, db.lotes, db.piquetes, db.ocupacoes, db.fotosAnotacao, db.animais, db.pesosCria];

/**
 * Cadastra ou altera um grupo. Escolher (ou trocar) o piquete aqui também registra a entrada e a saída no Pasto, para
 * contar os dias de ocupação e de descanso, igual a "Mudar o gado de piquete".
 */
export async function salvarGrupo(d: Omit<Grupo, 'id' | 'criadoEm'>, id?: number, hoje = hojeISO()): Promise<number> {
  if (d.piqueteId) {
    const ocupado = await piqueteOcupado(d.piqueteId, id);
    if (ocupado) throw new ErroValidacao(`Esse piquete já está com ${ocupado}. Um piquete recebe um lote ou grupo de cada vez.`);
  }
  return db.transaction('rw', tabelasPiquete(), async () => {
    const antes = id ? await db.grupos.get(id) : undefined;
    if (id && !antes) throw new ErroValidacao(SUMIU_GRUPO);
    const { piqueteId = null, ...resto } = d;
    const gid = id ?? (await db.grupos.add({ ...resto, piqueteId: null, criadoEm: Date.now() }));
    if (id) await db.grupos.update(id, resto);
    if (d.encerrado) { if ((antes?.piqueteId ?? null) !== piqueteId) await db.grupos.update(gid, { piqueteId }); return gid; }
    if ((antes?.piqueteId ?? null) === piqueteId) return gid;
    if (piqueteId) {
      const animais = await db.animais.where('grupoId').equals(gid).toArray();
      const cab = cabecasGrupo(gid, animais);
      await entrarNoPiquete({ tipo: 'grupo', ocupanteId: gid, piqueteId, data: hoje, cabecas: cab, pesoMedio: cab ? (uaGrupo(gid, animais, await db.pesosCria.toArray()) * KG_UA) / cab : null });
    } else await sairDoPiquete('grupo', gid, { data: hoje });
    return gid;
  });
}

/** Encerra o grupo de manejo: sai do piquete (que começa a descansar). */
export async function encerrarGrupo(id: number, hoje = hojeISO()): Promise<void> {
  await db.transaction('rw', db.grupos, db.ocupacoes, async () => {
    if (!(await db.grupos.get(id))) throw new ErroValidacao(SUMIU_GRUPO);
    await db.grupos.update(id, { encerrado: true });
    await fecharOcupacao('grupo', id, hoje);
  });
}

/** Reabre o grupo. false: o piquete dele já tem outro gado, e ele ficou sem piquete. */
export async function reabrirGrupo(id: number): Promise<boolean> {
  return db.transaction('rw', db.grupos, db.lotes, db.ocupacoes, async () => {
    const g = await db.grupos.get(id);
    if (!g) throw new ErroValidacao(SUMIU_GRUPO);
    const onde = await piqueteAoReabrir('grupo', g);
    await db.grupos.update(id, { encerrado: false, ...onde });
    return !('piqueteId' in onde);
  });
}

export async function excluirGrupo(id: number) {
  const n = await db.animais.where('grupoId').equals(id).filter((a) => ativoCria(a)).count();
  if (n) throw new ErroValidacao(`O grupo ainda tem ${n} animal(is). Mude-os de grupo antes de apagar.`);
  return naLixeira(async () => {
    await db.ocupacoes.where('[tipo+ocupanteId]').equals(['grupo', id]).delete();
    await db.grupos.delete(id);
  });
}

/** Brinco (ou chip) já usado por outro animal que está na fazenda (os de lote vendido ou encerrado já foram embora)? */
async function brincoRepetido(a: Pick<Animal, 'brinco' | 'chip'>, id?: number): Promise<string | null> {
  const aqui = async (x: Animal) => x.id !== id && estaNoLote(x, x.loteId ? await db.lotes.get(x.loteId) : null);
  for (const x of await db.animais.where('brinco').equals(a.brinco.trim()).toArray()) {
    if (await aqui(x)) return `O brinco ${a.brinco} já é de outro animal${x.loteId ? ` (no lote ${(await db.lotes.get(x.loteId))?.nome ?? ''})` : ''}.`;
  }
  if (a.chip) {
    for (const x of await db.animais.filter((y) => y.chip === a.chip).toArray()) if (await aqui(x)) return `O chip ${a.chip} já é do animal ${x.brinco}.`;
  }
  return null;
}

/** Cadastra ou altera um animal da Cria. Touro pode ir por lote (qtd > 1, sem brinco de cada um). */
export async function salvarAnimalCria(d: Omit<Animal, 'id' | 'criadoEm'>, id?: number): Promise<number> {
  const antes = id ? await db.animais.get(id) : undefined;
  if (id && !antes) throw new ErroValidacao(SUMIU_ANIMAL);
  // Já desmamado: está num LOTE. Corrigir a ficha (mãe, chip, foto) não tira o animal do lote nem o devolve à Cria.
  const noLote = antes?.loteId ?? null;
  if (!noLote && !d.grupoId) throw new ErroValidacao('Escolha o grupo de manejo.');
  if (!d.brinco?.trim()) throw new ErroValidacao(d.qtd && d.qtd > 1 ? 'Dê um nome ao lote de touros (ex.: "Touros Nelore").' : 'Informe o brinco ou a identificação.');
  if ((d.qtd ?? 1) > 1 && d.categoria !== 'touro') throw new ErroValidacao('Só touro pode ser lançado por lote. Matriz e bezerro são lançados um a um.');
  if (d.sisbov && !/^\d{15}$/.test(d.sisbov)) throw new ErroValidacao('O código SISBOV tem 15 números.');
  if (d.nascimento && d.nascimento > hojeISO()) throw new ErroValidacao('A data de nascimento não pode ser no futuro.');
  if (d.maeId && d.maeId === id) throw new ErroValidacao('O animal não pode ser mãe dele mesmo.');
  // Quem já saiu da fazenda pode ter o brinco de outro que está aqui hoje: só confere quem está.
  if ((d.qtd ?? 1) === 1 && !d.saida) { const r = await brincoRepetido(d, id); if (r) throw new ErroValidacao(r); }
  if (d.maeId) {
    const m = await db.animais.get(d.maeId);
    if (!m || m.sexo === 'macho') throw new ErroValidacao('A mãe escolhida não é uma fêmea cadastrada.');
    if (d.nascimento && m.nascimento && diasEntre(m.nascimento, d.nascimento) < 540) throw new ErroValidacao('A mãe era nova demais nessa data. Confira a mãe e o nascimento.');
  }
  if (d.paiId) {
    const p = await db.animais.get(d.paiId);
    if (!p || p.sexo === 'femea') throw new ErroValidacao('O pai escolhido não é um touro cadastrado.');
  }
  const dados = { ...d, brinco: d.brinco.trim(), loteId: noLote, ...(noLote ? { grupoId: null, categoria: antes!.categoria, qtd: antes!.qtd } : {}) };
  if (id) { await db.animais.update(id, dados); return id; }
  return db.animais.add({ ...dados, criadoEm: Date.now() } as Animal);
}

/**
 * Cadastra vários animais iguais de uma vez, cada um com a sua ficha (para prenhez, parto, peso e saída continuarem um a um).
 * Ou entram todos, ou nenhum.
 */
export async function salvarVariosCria(brincos: string[], base: Omit<Animal, 'id' | 'criadoEm' | 'brinco'>): Promise<number[]> {
  const lista = brincos.map((b) => b.trim());
  if (!lista.length) throw new ErroValidacao('Informe os brincos ou quantos animais são.');
  if (lista.length > MAX_VARIOS) throw new ErroValidacao(`São ${lista.length} animais. Cadastre até ${MAX_VARIOS} de cada vez.`);
  const longo = lista.find((b) => b.length > 30);
  if (longo) throw new ErroValidacao(`O brinco ${longo} é grande demais (até 30 letras e números).`);
  const mostrar = (l: string[]) => l.slice(0, 5).join(', ') + (l.length > 5 ? ` e mais ${l.length - 5}` : '');
  const naLista = [...new Set(lista.filter((b, i) => lista.indexOf(b) !== i))];
  if (naLista.length) throw new ErroValidacao(`Brinco repetido na lista: ${mostrar(naLista)}.`);
  return db.transaction('rw', db.animais, db.lotes, async () => {
    const usados: string[] = [];
    for (const brinco of lista) if (await brincoRepetido({ brinco })) usados.push(brinco);
    if (usados.length) throw new ErroValidacao(`${usados.length === 1 ? 'Este brinco já é' : 'Estes brincos já são'} de outro animal: ${mostrar(usados)}. Nenhum animal foi cadastrado.`);
    const ids: number[] = [];
    for (const brinco of lista) ids.push(await salvarAnimalCria({ ...base, brinco }));
    return ids;
  });
}

/** Desfaz o cadastro de vários (vão para a lixeira). */
export async function desfazerVarios(ids: number[]) {
  return naLixeira(async () => { await db.animais.bulkDelete(ids); });
}

const MAX_OBS_ANIMAL = 300;
/** A observação da saída vai para a ficha junto com a que o animal já tinha (antes, ela apagava a antiga). */
function juntarObs(antes: string | undefined, nova: string): string {
  const a = antes?.trim() ?? '', n = nova.trim();
  if (!a) return n;
  const cabe = MAX_OBS_ANIMAL - a.length - 3;
  if (n.length > cabe) throw new ErroValidacao(cabe >= 10 ? `A ficha deste animal já tem uma observação. Nesta cabem mais ${cabe} letras.` : 'A observação da ficha deste animal já está cheia. Encurte ela em Editar ou deixe esta em branco.');
  return `${a} · ${n}`;
}

/** Tira o animal do rebanho (venda, descarte, morte). Fica no histórico, com a observação que já tinha. */
export async function darSaida(id: number, data: string, motivo: NonNullable<Animal['motivoSaida']>, obs?: string) {
  await db.transaction('rw', db.animais, async () => {
    const a = await db.animais.get(id);
    if (!a) throw new ErroValidacao(SUMIU_ANIMAL);
    if (a.loteId) throw new ErroValidacao('Este animal está num lote. Dê a saída pelo lote, em Venda ou morte, para as cabeças do lote também baixarem.');
    if (data > hojeISO()) throw new ErroValidacao('A data da saída não pode ser no futuro.');
    const desde = a.entrada ?? a.nascimento;
    if (desde && data < desde) throw new ErroValidacao(`A saída não pode ser antes de ${a.entrada ? 'ele entrar no rebanho' : 'ele nascer'} (${fmtData(desde)}).`);
    await db.animais.update(id, { saida: data, motivoSaida: motivo, ativo: false, ...(obs?.trim() ? { obs: juntarObs(a.obs, obs) } : {}) });
  });
}

/** Desfaz a saída lançada errada: o animal volta para o grupo dele. */
export async function voltarSaida(id: number) {
  await db.transaction('rw', db.animais, db.lotes, db.grupos, async () => {
    const a = await db.animais.get(id);
    if (!a) throw new ErroValidacao(SUMIU_ANIMAL);
    if (a.loteId) throw new ErroValidacao('Este animal saiu junto com um lote. Desfaça a venda no lote.');
    if ((a.qtd ?? 1) === 1) { const r = await brincoRepetido(a, id); if (r) throw new ErroValidacao(r); }
    if (!a.grupoId || !(await db.grupos.get(a.grupoId))) throw new ErroValidacao('O grupo deste animal não existe mais. Toque em Editar e escolha outro grupo antes.');
    await db.animais.where('id').equals(id).modify((x) => { x.ativo = true; x.saida = null; delete x.motivoSaida; });
  });
}

/** Regras de qualquer evento da vaca, lançado um a um ou para várias de uma vez. */
function conferirEvento(m: Animal | undefined, e: Omit<EventoReprodutivo, 'id' | 'criadoEm'>) {
  if (!m || m.sexo === 'macho') throw new ErroValidacao('Escolha a vaca ou novilha.');
  if (e.data > hojeISO() && e.tipo !== 'monta') throw new ErroValidacao('A data não pode ser no futuro.');
  if (m.nascimento && e.data < m.nascimento) throw new ErroValidacao(`A data é antes de a vaca ${m.brinco} nascer (${fmtData(m.nascimento)}).`);
  if (e.tipo === 'diagnostico' && !e.resultado) throw new ErroValidacao('Diga se a vaca está prenhe ou vazia.');
}

export async function salvarEvento(e: Omit<EventoReprodutivo, 'id' | 'criadoEm'>, id?: number): Promise<number> {
  conferirEvento(await db.animais.get(e.matrizId), e);
  if (id) { await db.reproducao.update(id, e); return id; }
  return db.reproducao.add({ ...e, criadoEm: Date.now() });
}

/** Lança a mesma cobertura (monta ou IA) para várias vacas de uma vez. */
export async function coberturaEmMassa(matrizes: number[], base: Omit<EventoReprodutivo, 'id' | 'criadoEm' | 'matrizId'>) {
  if (!matrizes.length) throw new ErroValidacao('Marque as vacas.');
  await db.transaction('rw', db.reproducao, db.animais, async () => {
    for (const matrizId of new Set(matrizes)) {
      conferirEvento(await db.animais.get(matrizId), { ...base, matrizId });
      await db.reproducao.add({ ...base, matrizId, criadoEm: Date.now() });
    }
  });
}

/**
 * Parto: cadastra o bezerro já com a mãe (e o pai, se souber) e registra o parto na ficha da vaca.
 * Natimorto: registra o parto sem criar bezerro.
 */
export async function registrarParto(p: {
  matrizId: number; data: string; partoTipo: 'normal' | 'assistido' | 'natimorto'; obs?: string;
  bezerro?: { brinco: string; sexo: 'macho' | 'femea'; pesoNascer?: number | null; raca?: string; chip?: string; paiId?: number | null; paiTexto?: string; grupoId?: number | null; creep?: boolean; foto?: string };
}): Promise<{ eventoId: number; bezerroId?: number }> {
  const m = await db.animais.get(p.matrizId);
  if (!m) throw new ErroValidacao('Vaca não encontrada.');
  if (p.data > hojeISO()) throw new ErroValidacao('A data do parto não pode ser no futuro.');
  conferirEvento(m, { matrizId: p.matrizId, data: p.data, tipo: 'parto' });
  return db.transaction('rw', db.animais, db.reproducao, db.lotes, async () => {
    let bezerroId: number | undefined;
    if (p.partoTipo !== 'natimorto') {
      if (!p.bezerro) throw new ErroValidacao('Preencha os dados do bezerro.');
      bezerroId = await salvarAnimalCria({
        ...p.bezerro, grupoId: p.bezerro.grupoId ?? m.grupoId, categoria: 'bezerro', nascimento: p.data, maeId: p.matrizId, ativo: true, raca: p.bezerro.raca || m.raca,
      });
    }
    const eventoId = await db.reproducao.add({ matrizId: p.matrizId, data: p.data, tipo: 'parto', partoTipo: p.partoTipo, bezerroId: bezerroId ?? null, obs: p.obs, criadoEm: Date.now() });
    // a novilha que pariu vira matriz
    if (m.categoria === 'novilha') await db.animais.update(p.matrizId, { categoria: 'matriz', entrada: m.entrada ?? p.data });
    return { eventoId, bezerroId };
  });
}

/** Pesagem da Cria: vários animais de uma vez (balança, foto ou voz). */
export async function pesarCria(data: string, itens: { animalId: number; peso: number }[], obs?: string) {
  const validos = itens.filter((i) => i.peso > 0);
  if (!validos.length) throw new ErroValidacao('Nenhum peso lançado.');
  if (data > hojeISO()) throw new ErroValidacao('A data da pesagem não pode ser no futuro.');
  await db.transaction('rw', db.pesosCria, db.animais, async () => {
    const existem = new Set((await db.animais.bulkGet(validos.map((i) => i.animalId))).map((a) => a?.id));
    for (const i of validos) {
      if (!existem.has(i.animalId)) continue; // apagado por outra pessoa enquanto pesava
      const ja = await db.pesosCria.where('animalId').equals(i.animalId).filter((p) => p.data === data).first();
      if (ja) await db.pesosCria.update(ja.id!, { peso: i.peso, obs });
      else await db.pesosCria.add({ animalId: i.animalId, data, peso: i.peso, obs, criadoEm: Date.now() });
    }
  });
}

export interface PedidoDesmama {
  data: string; grupoId?: number | null; propriedadeId: number;
  itens: ItemDesmama[];
  separarSexos: boolean; // um lote de machos e outro de fêmeas
  nomeLote: string; grupoReposicaoId?: number | null; // para onde vão as fêmeas retidas como novilhas
  piqueteId?: number | null; obs?: string;
}

/**
 * Desmama: congela o pacote (pesos, sexo e idade de cada bezerro, com número de versão no ano) e cria o lote
 * de Recria ou RIP com o peso médio ponderado. Cada bezerro continua o mesmo animal (mesmo brinco, mãe e pai),
 * só sai do grupo da Cria e entra no lote, com a pesagem da desmama como a primeira pesagem do lote.
 * Fêmeas marcadas como "reposição" ficam na Cria como novilhas.
 */
export async function desmamar(p: PedidoDesmama): Promise<{ desmamaId: number; lotes: number[] }> {
  if (!p.itens.length) throw new ErroValidacao('Marque os bezerros e informe o peso de cada um.');
  if (p.itens.some((i) => !(i.peso >= 20 && i.peso <= 600))) throw new ErroValidacao('Tem bezerro sem peso ou com peso fora do normal (20 a 600 kg).');
  if (p.data > hojeISO()) throw new ErroValidacao('A data da desmama não pode ser no futuro.');
  const reposicao = p.itens.filter((i) => i.destino === 'reposicao');
  if (reposicao.some((i) => i.sexo !== 'femea')) throw new ErroValidacao('Só fêmea fica como novilha de reposição.');
  if (reposicao.length && !p.grupoReposicaoId) throw new ErroValidacao('Escolha o grupo das novilhas de reposição.');
  if (p.piqueteId) { const o = await piqueteOcupado(p.piqueteId); if (o) throw new ErroValidacao(`Esse piquete já está com ${o}.`); }
  const paraLote = p.itens.filter((i) => i.destino === 'lote');
  return db.transaction('rw', [...tabelasPiquete(), db.pesagens, db.desmamas], async () => {
    const animais = await db.animais.bulkGet(p.itens.map((i) => i.animalId));
    if (animais.some((a) => !a || !ativoCria(a))) throw new ErroValidacao('Um dos bezerros já saiu da Cria. Atualize a tela.');
    const grupos: { fase: Fase; nome: string; sexo: 'macho' | 'femea' | 'misto'; itens: ItemDesmama[] }[] = [];
    if (p.separarSexos) {
      const m = paraLote.filter((i) => i.sexo === 'macho'), f = paraLote.filter((i) => i.sexo === 'femea');
      if (m.length) grupos.push({ fase: 'rip', nome: `${p.nomeLote} machos`, sexo: 'macho', itens: m });
      if (f.length) grupos.push({ fase: 'rip', nome: `${p.nomeLote} fêmeas`, sexo: 'femea', itens: f });
    } else if (paraLote.length) {
      const sexos = new Set(paraLote.map((i) => i.sexo));
      grupos.push({ fase: 'rip', nome: p.nomeLote, sexo: sexos.size === 1 ? [...sexos][0] : 'misto', itens: paraLote });
    }
    const loteIds: number[] = [];
    for (const g of grupos) {
      const r = resumoPacote(g.itens);
      const loteId = await db.lotes.add({
        propriedadeId: p.propriedadeId, piqueteId: null, nome: g.nome, fase: g.fase, sexo: g.sexo, controle: 'individual',
        qtdCabecas: g.itens.length, dataEntrada: p.data, obs: `Desmama de ${g.itens.length} bezerros, peso médio ponderado ${r.pesoMedio.toFixed(1).replace('.', ',')} kg.`, criadoEm: Date.now(),
      });
      for (const i of g.itens) await db.animais.update(i.animalId, { loteId, grupoId: null });
      await db.pesagens.add({ loteId, data: p.data, tipo: 'individual', pesoMedio: Math.round(r.pesoMedio * 10) / 10, qtdPesada: g.itens.length, pesos: g.itens.map((i) => ({ animalId: i.animalId, peso: i.peso })), obs: 'Desmama', criadoEm: Date.now() });
      // O piquete escolhido é do primeiro lote (um piquete recebe um lote por vez), com a entrada registrada no Pasto.
      if (p.piqueteId && !loteIds.length) await entrarNoPiquete({ tipo: 'lote', ocupanteId: loteId, piqueteId: p.piqueteId, data: p.data, cabecas: g.itens.length, pesoMedio: Math.round(r.pesoMedio * 10) / 10 });
      loteIds.push(loteId);
    }
    for (const i of reposicao) await db.animais.update(i.animalId, { grupoId: p.grupoReposicaoId!, categoria: 'novilha', entrada: p.data });
    // peso da desmama também fica na curva do bezerro (nascimento → desmama)
    for (const i of p.itens) {
      const ja = await db.pesosCria.where('animalId').equals(i.animalId).filter((x) => x.data === p.data).first();
      if (!ja) await db.pesosCria.add({ animalId: i.animalId, data: p.data, peso: i.peso, obs: 'Desmama', criadoEm: Date.now() });
    }
    const ano = Number(p.data.slice(0, 4));
    const itens = p.itens.map((i) => ({ ...i, grupoId: animais.find((a) => a!.id === i.animalId)?.grupoId ?? null }));
    const r = resumoPacote(p.itens, (id) => animais.find((a) => a!.id === id)?.pesoNascer ?? undefined);
    const desmamaId = await db.desmamas.add({
      data: p.data, ano, versao: proximaVersao(await db.desmamas.toArray(), ano), grupoId: p.grupoId ?? null,
      loteId: loteIds[0] ?? null, loteFemeasId: loteIds[1] ?? null, fase: 'rip', itens,
      cabecas: r.cabecas, kgTotal: Math.round(r.kgTotal * 10) / 10, pesoMedio: Math.round(r.pesoMedio * 10) / 10,
      p205Medio: r.p205Medio == null ? null : Math.round(r.p205Medio * 10) / 10, obs: p.obs, criadoEm: Date.now(),
    } as Desmama);
    return { desmamaId, lotes: loteIds };
  });
}

/** O que já foi lançado no lote da desmama (ou nas novilhas que ficaram) e se perderia ao desfazer. */
async function lancadoDepoisDaDesmama(d: Desmama, lotes: number[]): Promise<string | null> {
  for (const l of lotes) {
    const lote = await db.lotes.get(l);
    if (!lote) continue;
    const conta = async (tabela: 'pesagens' | 'fornecimentos' | 'vendas' | 'sanidade' | 'lancamentos' | 'gtas') => db.table(tabela).where('loteId').equals(l).count();
    if ((await conta('pesagens')) > 1) return `outra pesagem no lote ${lote.nome}`;
    if (await conta('fornecimentos')) return `trato no lote ${lote.nome}`;
    if (await conta('vendas')) return `venda ou morte no lote ${lote.nome}`;
    if (await conta('sanidade')) return `vacina ou remédio no lote ${lote.nome}`;
    if (await conta('lancamentos')) return `despesa ou receita no lote ${lote.nome}`;
    if (await conta('gtas')) return `GTA do lote ${lote.nome}`;
    if (lote.entradas?.length) return `animais acrescentados no lote ${lote.nome}`;
    if ((await db.ocupacoes.where('[tipo+ocupanteId]').equals(['lote', l]).count()) > 1) return `mudança de piquete do lote ${lote.nome}`;
    if ((await db.animais.where('loteId').equals(l).count()) > d.itens.filter((i) => i.destino === 'lote').length) return `animal novo no lote ${lote.nome}`;
  }
  const rep = d.itens.filter((i) => i.destino === 'reposicao').map((i) => i.animalId);
  const novilhas = (await db.animais.bulkGet(rep)).filter((a): a is Animal => !!a);
  const saiu = novilhas.find((a) => a.saida || a.loteId);
  if (saiu) return `saída da novilha ${saiu.brinco}`;
  const ev = rep.length ? await db.reproducao.where('matrizId').anyOf(rep).first() : undefined;
  return ev ? `reprodução da novilha ${novilhas.find((a) => a.id === ev.matrizId)?.brinco ?? ''}` : null;
}

/**
 * Desfaz uma desmama (lançada errada): os bezerros voltam para o grupo de origem e o lote criado é apagado.
 * Só enquanto nada mais foi lançado nesse lote (pesagem, trato, vacina, despesa, venda, GTA, mudança de piquete...).
 */
export async function desfazerDesmama(id: number) {
  const d = await db.desmamas.get(id);
  if (!d) throw new ErroValidacao('Desmama não encontrada.');
  const lotes = [d.loteId, d.loteFemeasId].filter((x): x is number => !!x);
  const tem = await lancadoDepoisDaDesmama(d, lotes);
  if (tem) throw new ErroValidacao(`Depois da desmama já teve ${tem}. Não dá mais para desfazer sem perder isso.`);
  const grupos = new Set((await db.grupos.toArray()).map((g) => g.id));
  const volta = (it: ItemDesmama) => [it.grupoId, d.grupoId].find((g) => g != null && grupos.has(g)) ?? null;
  const vivos = new Set((await db.animais.bulkGet(d.itens.map((i) => i.animalId))).map((a) => a?.id));
  if (d.itens.some((i) => vivos.has(i.animalId) && !volta(i))) throw new ErroValidacao('O grupo de onde saíram os bezerros foi apagado. Volte o grupo pela lixeira antes de desfazer a desmama.');
  // Desfazer a desmama é o app voltando atrás no que ele mesmo criou (o lote da desmama): não vai para a lixeira.
  await trocaDoApp([db.animais, db.lotes, db.pesagens, db.desmamas, db.pesosCria, db.ocupacoes], async () => {
    for (const it of d.itens) {
      await db.animais.update(it.animalId, { loteId: null, grupoId: volta(it), categoria: 'bezerro' });
      await db.pesosCria.where('animalId').equals(it.animalId).filter((x) => x.data === d.data && x.obs === 'Desmama').delete();
    }
    for (const l of lotes) {
      await db.ocupacoes.where('[tipo+ocupanteId]').equals(['lote', l]).delete();
      await db.pesagens.where('loteId').equals(l).delete();
      await db.lotes.delete(l);
    }
    await db.desmamas.delete(id);
  });
}

/**
 * Lotação dos módulos de pasto onde há grupo da Cria (usa lotacaoAlta do Pasto).
 * O peso do grupo vem dos animais da Cria (última pesagem ou peso de referência), não só do que foi anotado na entrada do piquete.
 */
export async function lotacaoDaCria(hoje = hojeISO(), fazenda: number | null = null): Promise<LotacaoCria[]> {
  const [modulos, piquetes, ocupacoes, ocupantes, grupos] = await Promise.all([
    db.modulos.toArray(), db.piquetes.toArray(), lerOcupacoes(hoje), ocupantesAtuais(hoje), db.grupos.toArray(),
  ]);
  const out: LotacaoCria[] = [];
  for (const m of modulos) {
    if (fazenda && m.propriedadeId !== fazenda) continue;
    const meus = piquetes.filter((p) => p.moduloId === m.id);
    const ids = new Set(meus.map((p) => p.id));
    const daCria = grupos.filter((g) => !g.encerrado && g.piqueteId != null && ids.has(g.piqueteId));
    if (!daCria.length) continue;
    const l = lotacaoAlta(m, meus, ocupantes, ocupacoes.filter((o) => ids.has(o.piqueteId)));
    if (l.nivel === 'alta' || l.nivel === 'atencao') out.push({ modulo: m.nome, grupos: daCria.map((g) => g.nome), nivel: l.nivel, motivo: l.motivo });
  }
  return out;
}
