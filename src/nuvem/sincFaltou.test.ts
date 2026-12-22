// Nada pode ficar preso ou se perder na descida da nuvem: o que usa algo apagado, o que veio de um app mais novo
// e o que um celular pulou quando dois enviaram ao mesmo tempo (ver 20261222120000_fila_de_envio.sql).
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { BoiForteDB, criarLote, db, excluirFormula, excluirRegistro, registrarBatida, registrarFornecimento, usarBanco, type Lote } from '../db';
import { restaurar } from '../lixeira';
import { subirServidor, type Servidor } from './servidorTeste';
import { ligarFazenda, sincronizar, type FazendaNuvem, type LinhaRemota, type Transporte } from './sinc';

let s: Servidor;
let ana: string, gil: string;
let A: BoiForteDB, B: BoiForteDB;
let faz: FazendaNuvem;
const transporte = (uid: string, troca: (l: LinhaRemota[]) => LinhaRemota[] = (l) => l): Transporte => ({
  enviar: (f, ops) => s.rpc(uid, 'enviar_alteracoes', { f, ops }),
  baixar: async (f, desde, limite) => troca(await s.rpc(uid, 'baixar_alteracoes', { f, desde, limite })),
});
const semPreso = async () => expect(await db.sincEspera.toArray()).toEqual([]);

let gidFormula = '', gidLote = '', gidEstacao = '';

beforeAll(async () => {
  s = await subirServidor();
  ana = await s.novoUsuario('ana@x'); gil = await s.novoUsuario('gil@x');
  A = new BoiForteDB('faltouA'); B = new BoiForteDB('faltouB');
  usarBanco(A);
  const p = await db.propriedades.add({ nome: 'Fazenda', criadoEm: 1 });
  const milho = await db.ingredientes.add({ nome: 'Milho', ms: 88, pb: 9, ndt: 85, ca: 0, p: 0.3, preco: 1, criadoEm: 1 });
  const formula = { nome: 'Ração velha', tipo: 'tip' as const, unidade: 'kg' as const, modo: 'batida' as const, consumoPctPV: 0.01, itens: [{ ingredienteId: milho, qtd: 100 }], criadoEm: 1 };
  const velha = await db.formulas.add({ ...formula });
  const nova = await db.formulas.add({ ...formula, nome: 'Ração nova' });
  const lote = await criarLote({ propriedadeId: p, nome: 'Lote 1', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 10, dataEntrada: '2026-12-01', formulaId: velha } as Omit<Lote, 'id' | 'criadoEm'>, 300);
  await registrarBatida(velha, '2026-12-10', 500);
  await registrarFornecimento({ loteId: lote, data: '2026-12-11', kgFornecido: 100, kgPrevisto: 100, cabecas: 10, pesoRef: 300 });
  const vaca = await db.animais.add({ brinco: 'M1', categoria: 'matriz', sexo: 'femea', ativo: true, grupoId: await db.grupos.add({ propriedadeId: p, nome: 'Matrizes', tipo: 'matrizes', criadoEm: 1 }), criadoEm: 1 });
  const estacao = await db.estacoes.add({ nome: 'Estação 26', inicio: '2026-11-01', fim: '2027-01-31', metodo: 'monta', criadoEm: 1 });
  await db.reproducao.add({ matrizId: vaca, data: '2026-11-20', tipo: 'monta', estacaoId: estacao, criadoEm: 1 });
  await db.lotes.update(lote, { formulaId: nova });
  gidFormula = (await db.formulas.get(velha))!.gid!; gidLote = (await db.lotes.get(lote))!.gid!; gidEstacao = (await db.estacoes.get(estacao))!.gid!;

  const id = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Fazenda' });
  faz = { id, nome: 'Fazenda', papel: 'dono' };
  await ligarFazenda(faz, 'enviar');
  expect((await sincronizar(transporte(ana))).erros).toEqual([]);
  // a fórmula já não é a dieta de nenhum lote: dá para apagar. Os tratos e a batida feitos com ela continuam.
  await excluirFormula(velha);
  await excluirRegistro('estacoes', estacao);
  expect((await sincronizar(transporte(ana))).erros).toEqual([]);
  const cod = await s.rpc<string>(ana, 'criar_convite', { f: id, p_papel: 'gerente' });
  await s.rpc(gil, 'aceitar_convite', { p_codigo: cod });
}, 60_000);

const resumo = async (b: BoiForteDB) => {
  usarBanco(b);
  const trato = (await db.fornecimentos.toArray())[0];
  const saldo = (await db.movimentos.toArray()).reduce((t, m) => t + (m.formulaId ? (m.tipo === 'saida' ? -m.kg : m.kg) : 0), 0);
  return { tratos: await db.fornecimentos.count(), custo: trato?.custo, batidas: await db.batidas.count(), movimentos: await db.movimentos.count(), racao: saldo, reproducao: await db.reproducao.count() };
};

describe('o que usa algo apagado chega em todos os celulares', () => {
  it('celular novo recebe os tratos, a batida, o estoque e a cobertura, mesmo com a fórmula e a estação apagadas', async () => {
    usarBanco(B);
    await ligarFazenda({ ...faz, papel: 'gerente' }, 'baixar');
    const r = await sincronizar(transporte(gil));
    expect(r.erros).toEqual([]);
    await semPreso();
    expect(await resumo(B)).toEqual(await resumo(A));
    expect(await resumo(B)).toMatchObject({ tratos: 1, batidas: 1, racao: 400, reproducao: 1 });
    usarBanco(B);
    expect(await db.formulas.where('gid').equals(gidFormula).count()).toBe(0); // continua apagada
    expect((await db.lixeira.get(['formulas', gidFormula]))?.idLocal).toBe((await db.fornecimentos.toArray())[0].formulaId);
  }, 30_000);

  it('a fórmula restaurada volta ligada aos tratos dela, nos dois celulares', async () => {
    usarBanco(A);
    await restaurar((await db.lixeira.get(['formulas', gidFormula]))!.pacote, { papel: 'dono', ligado: true });
    expect((await sincronizar(transporte(ana))).erros).toEqual([]);
    for (const [b, uid] of [[A, ana], [B, gil]] as const) {
      usarBanco(b);
      await sincronizar(transporte(uid));
      const f = await db.formulas.where('gid').equals(gidFormula).first();
      expect(f?.nome).toBe('Ração velha');
      expect((await db.fornecimentos.toArray())[0].formulaId).toBe(f!.id);
      expect((await db.batidas.toArray())[0].formulaId).toBe(f!.id);
    }
    usarBanco(B);
    // nenhum registro novo pega o número guardado
    const { id, gid: _g, ...f } = (await db.formulas.toArray())[0];
    const outra = (await db.formulas.add({ ...f, nome: 'Outra' })) as number;
    expect(outra).toBeGreaterThan(id!);
    expect(await db.fornecimentos.where('formulaId').equals(outra).count()).toBe(0);
    await db.formulas.delete(outra);
    await sincronizar(transporte(gil));
  }, 30_000);

  it('apagado de vez, sem nada na lixeira (servidor antigo): quem usava também entra, e religa se um dia voltar', async () => {
    const velho = (l: LinhaRemota[]) => l.map((x) => (x.gid === gidEstacao ? { ...x, dados: null, lixeira: null } : x));
    const C = new BoiForteDB('faltouC');
    usarBanco(C);
    await ligarFazenda({ ...faz, papel: 'gerente' }, 'baixar');
    expect((await sincronizar(transporte(gil, velho))).erros).toEqual([]);
    await semPreso();
    const guardado = (await db.reproducao.toArray())[0].estacaoId;
    expect(guardado).toBeGreaterThan(0);
    expect(await db.estacoes.count()).toBe(0);
    usarBanco(A);
    await restaurar((await db.lixeira.get(['estacoes', gidEstacao]))!.pacote, { papel: 'dono', ligado: true });
    await sincronizar(transporte(ana));
    usarBanco(C);
    await sincronizar(transporte(gil));
    expect((await db.estacoes.toArray())[0].id).toBe(guardado);
    expect((await db.sincEstado.toArray()).filter((x) => x.chave.startsWith('ref:'))).toEqual([]);
  }, 30_000);
});

describe('nada se perde na descida', () => {
  it('registro que este app não entende (feito num app mais novo) fica guardado e entra quando der', async () => {
    usarBanco(A);
    const lote = (await db.lotes.where('gid').equals(gidLote).first())!;
    await db.lotes.update(lote.id!, { nome: 'Lote 1 mudado' });
    await sincronizar(transporte(ana));
    usarBanco(B);
    const r = await sincronizar(transporte(gil, (l) => l.map((x) => (x.gid === gidLote ? { ...x, dados: { ...x.dados, sexo: 'fase_nova' } } : x))));
    expect(r.erros.map((e) => e.tabela)).toEqual(['lotes']);
    expect((await db.lotes.where('gid').equals(gidLote).first())!.nome).toBe('Lote 1');
    const guardado = await db.sincEspera.get(['lotes', gidLote]);
    expect(guardado).toBeTruthy();
    // o app atualizou e agora entende
    await db.sincEspera.put({ ...guardado!, linha: { ...(guardado!.linha as LinhaRemota), dados: { ...(guardado!.linha as LinhaRemota).dados, sexo: 'macho' } } });
    await sincronizar(transporte(gil));
    expect((await db.lotes.where('gid').equals(gidLote).first())!.nome).toBe('Lote 1 mudado');
    await semPreso();
  }, 30_000);

  it('conferência: o celular que pulou mudanças recupera tudo uma vez, sem mexer no que ainda não subiu', async () => {
    usarBanco(A);
    const prop = (await db.propriedades.toArray())[0];
    await db.propriedades.update(prop.id!, { nome: 'Fazenda renomeada' });
    await db.lembretes.add({ titulo: 'Vacinar', mes: 5, dia: 1, antecedenciaDias: 7, criadoEm: 1 });
    await sincronizar(transporte(ana));

    usarBanco(B);
    // o que acontecia: este celular pulou aquelas duas mudanças (já conta como baixado, mas nunca chegou)
    const [{ v }] = (await s.pg.query<{ v: string }>('select max(versao) v from public.registros')).rows;
    await db.sincEstado.put({ chave: 'versao', valor: Number(v) });
    await sincronizar(transporte(gil));
    expect((await db.propriedades.toArray())[0].nome).toBe('Fazenda');
    expect(await db.lembretes.filter((x) => x.titulo === 'Vacinar').count()).toBe(0);

    // app novo: confere uma vez. Uma mudança que ainda não subiu e uma que o servidor recusou ficam como estão.
    await db.sincEstado.delete('conferencia');
    const lote = (await db.lotes.where('gid').equals(gidLote).first())!;
    await db.lotes.update(lote.id!, { nome: 'Nome recusado' });
    await db.pendentes.update(['lotes', lote.id!], { erro: 'Recusado' });
    let baixadas = 0;
    const conta = transporte(gil, (l) => { baixadas += l.length; return l; });
    await sincronizar(conta);
    expect((await db.propriedades.toArray())[0].nome).toBe('Fazenda renomeada');
    expect(await db.lembretes.filter((x) => x.titulo === 'Vacinar').count()).toBe(1);
    expect((await db.lotes.get(lote.id!))!.nome).toBe('Nome recusado');
    expect((await db.pendentes.get(['lotes', lote.id!]))?.erro).toBe('Recusado');
    expect(baixadas).toBeGreaterThan(10);
    baixadas = 0;
    await sincronizar(conta);
    expect(baixadas).toBe(0); // só uma vez
  }, 30_000);
});
