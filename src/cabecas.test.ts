// Cabeças do lote por brinco: a venda de parte do lote não pode "voltar" na pesagem seguinte, e o que cada papel grava.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { BoiForteDB, criarLote, db, desfazerSaida, excluirRegistro, registrarPesagemIndividual, registrarSaida, usarBanco } from './db';
import { cabecasComBrincosNovos, estaNoLote } from './cabecas';
import { restaurar } from './lixeira';
import { recusaDoPapel } from './nuvem/esquema';

let n = 0;
beforeEach(() => { usarBanco(new BoiForteDB('cabecas-' + n++)); });

/** Lote por brinco com um animal pesado para cada brinco. */
async function lotePorBrinco(brincos: string[], qtd = brincos.length) {
  const pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  const id = await criarLote({ propriedadeId: pid, nome: 'Garrotes', fase: 'rip', sexo: 'macho', controle: 'individual', qtdCabecas: qtd, dataEntrada: '2026-09-01' });
  await registrarPesagemIndividual(id, '2026-09-01', brincos.map((brinco) => ({ brinco, peso: 300 })));
  return id;
}
const cabecas = async (id: number) => (await db.lotes.get(id))!.qtdCabecas;
const animais = async (id: number) => (await db.animais.where('loteId').equals(id).toArray());
const brinco = async (id: number, b: string) => (await animais(id)).find((a) => a.brinco === b)!;
const papel = (p: string) => db.sincEstado.put({ chave: 'fazenda', valor: { id: 'x', nome: 'F', papel: p } });

describe('conta das cabeças', () => {
  const lote = (qtdCabecas: number, entradas?: { cabecasAntes: number; criadoEm: number }[]) =>
    ({ qtdCabecas, entradas: entradas?.map((e) => ({ data: '2026-10-01', cabecas: 1, ...e })) });
  it('lote sem brinco cadastrado: os brincos novos cabem nas cabeças que já havia', () => {
    expect(cabecasComBrincosNovos(lote(10), [], 4, 0)).toBe(10);
    expect(cabecasComBrincosNovos(lote(10), [1, 1, 1, 1], 6, 0)).toBe(10);
  });
  it('apareceu mais brinco do que cabeça: o lote cresce', () => {
    expect(cabecasComBrincosNovos(lote(3), [1, 1, 1], 2, 0)).toBe(5);
    expect(cabecasComBrincosNovos(lote(3), [], 5, 0)).toBe(5);
  });
  it('venda de parte do lote sem dizer os brincos: pesar os que ficaram não devolve as vendidas', () => {
    expect(cabecasComBrincosNovos(lote(6), Array(10).fill(1), 0, 4)).toBe(6);
    // no celular do vaqueiro as vendas não chegam (sairam = 0)
    expect(cabecasComBrincosNovos(lote(6), Array(10).fill(1), 0, 0)).toBe(6);
  });
  it('animais acrescentados depois da venda: o brinco deles entra nas cabeças que já foram somadas', () => {
    // 10 com brinco, 4 vendidos sem marcar, entraram 5 (cabeças já em 11): os 5 brincos novos não somam de novo
    expect(cabecasComBrincosNovos(lote(11, [{ cabecasAntes: 6, criadoEm: 50 }]), Array(10).fill(1), 5, 4)).toBe(11);
    // o mesmo no celular do vaqueiro
    expect(cabecasComBrincosNovos(lote(11, [{ cabecasAntes: 6, criadoEm: 50 }]), Array(10).fill(1), 5, 0)).toBe(11);
  });
  it('quem está no lote: não vendido, não morto, lote aberto', () => {
    expect(estaNoLote({ ativo: true })).toBe(true);
    expect(estaNoLote({ ativo: false })).toBe(false);
    expect(estaNoLote({ ativo: true, saida: '2026-10-01' })).toBe(false);
    expect(estaNoLote({ ativo: true }, { encerrado: true })).toBe(false);
    expect(estaNoLote({ ativo: true }, { encerrado: false })).toBe(true);
  });
});

describe('venda de parte do lote por brinco', () => {
  it('a pesagem seguinte não devolve ao lote as cabeças vendidas (dono)', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4', '5']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000 });
    expect(await cabecas(id)).toBe(3);
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '2', peso: 331 }, { brinco: '3', peso: 332 }]);
    expect(await cabecas(id)).toBe(3);
  });
  it('no celular do vaqueiro também (ele não recebe as vendas)', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4', '5']);
    const v = await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000 });
    await db.vendas.delete(v); // como no celular dele
    await papel('vaqueiro');
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '2', peso: 331 }]);
    expect(await cabecas(id)).toBe(3);
  });
  it('brinco novo de verdade (lote sem cabeça sobrando) aumenta o lote', async () => {
    const id = await lotePorBrinco(['1', '2', '3']);
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '9', peso: 300 }]);
    expect(await cabecas(id)).toBe(4);
  });
  it('depois da venda, brinco novo que apareceu também aumenta', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4', '5']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000 });
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '9', peso: 300 }]);
    expect(await cabecas(id)).toBe(4);
  });
  it('marcar os brincos que saíram: ficam com a data e o motivo, e os outros seguem no lote', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4', '5']);
    const saem = [(await brinco(id, '4')).id!, (await brinco(id, '5')).id!];
    await registrarSaida(id, { data: '2026-10-01', tipo: 'morte', cabecas: 2, brincos: saem });
    expect(await brinco(id, '4')).toMatchObject({ ativo: false, saida: '2026-10-01', motivoSaida: 'morte' });
    expect((await animais(id)).filter((a) => estaNoLote(a)).map((a) => a.brinco).sort()).toEqual(['1', '2', '3']);
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }]);
    expect(await cabecas(id)).toBe(3);
  });
  it('marcou mais brincos do que cabeças: avisa e não grava nada', async () => {
    const id = await lotePorBrinco(['1', '2', '3']);
    const ids = (await animais(id)).map((a) => a.id!);
    await expect(registrarSaida(id, { data: '2026-10-01', tipo: 'morte', cabecas: 1, brincos: ids.slice(0, 2) })).rejects.toThrow('Você marcou 2 brincos, mas a saída é de 1 cabeça.');
    expect(await cabecas(id)).toBe(3);
    expect(await db.vendas.count()).toBe(0);
  });
  it('marcou menos brincos do que cabeças: vale o número de cabeças, e a próxima pesagem não cresce', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4', '5']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 3, modo: 'cabeca', preco: 3000, brincos: [(await brinco(id, '5')).id!] });
    expect(await cabecas(id)).toBe(2);
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '2', peso: 330 }]);
    expect(await cabecas(id)).toBe(2);
  });
  it('saiu o lote todo: todos os brincos ficam como saídos', async () => {
    const id = await lotePorBrinco(['1', '2', '3']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 3, modo: 'cabeca', preco: 3000 });
    expect((await db.lotes.get(id))!).toMatchObject({ encerrado: true, qtdCabecas: 0, dataSaida: '2026-10-01' });
    expect((await animais(id)).every((a) => a.saida === '2026-10-01' && a.motivoSaida === 'venda' && !a.ativo)).toBe(true);
  });
  it('desfazer a venda devolve as cabeças e os brincos marcados nela, e só eles', async () => {
    const id = await lotePorBrinco(['1', '2', '3', '4']);
    await registrarSaida(id, { data: '2026-09-20', tipo: 'morte', cabecas: 1, brincos: [(await brinco(id, '1')).id!] });
    const v = await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000, brincos: [(await brinco(id, '2')).id!, (await brinco(id, '3')).id!] });
    await desfazerSaida(v);
    expect(await cabecas(id)).toBe(3);
    expect(await brinco(id, '2')).toMatchObject({ ativo: true, saida: null });
    expect((await brinco(id, '2')).motivoSaida).toBeUndefined();
    expect(await brinco(id, '1')).toMatchObject({ ativo: false, motivoSaida: 'morte' });
  });
  it('restaurar da lixeira a venda que zerou o lote marca os brincos de novo', async () => {
    const id = await lotePorBrinco(['1', '2']);
    const v = await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 2, modo: 'cabeca', preco: 3000 });
    const pacote = await desfazerSaida(v);
    expect((await animais(id)).every((a) => estaNoLote(a))).toBe(true);
    await restaurar(pacote!, { papel: 'dono', ligado: false });
    expect((await db.lotes.get(id))!).toMatchObject({ encerrado: true, qtdCabecas: 0 });
    expect((await animais(id)).some((a) => estaNoLote(a))).toBe(false);
  });
  it('animal marcado como vendido por engano que sobe na balança depois volta a contar como do lote', async () => {
    const id = await lotePorBrinco(['1', '2', '3']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 1, modo: 'cabeca', preco: 3000, brincos: [(await brinco(id, '3')).id!] });
    await registrarPesagemIndividual(id, '2026-10-15', [{ brinco: '1', peso: 330 }, { brinco: '3', peso: 330 }]);
    expect(await brinco(id, '3')).toMatchObject({ ativo: true, saida: null });
    expect(await cabecas(id)).toBe(2);
  });
  it('pesagem antiga (de antes da saída) lançada depois não muda a saída', async () => {
    const id = await lotePorBrinco(['1', '2', '3']);
    await registrarSaida(id, { data: '2026-10-01', tipo: 'venda', cabecas: 1, modo: 'cabeca', preco: 3000, brincos: [(await brinco(id, '3')).id!] });
    await registrarPesagemIndividual(id, '2026-09-15', [{ brinco: '3', peso: 315 }]);
    expect(await brinco(id, '3')).toMatchObject({ ativo: false, saida: '2026-10-01' });
    expect(await cabecas(id)).toBe(2);
  });
  it('brinco usado de novo no lote (o primeiro foi vendido): o peso vai para o que está no lote', async () => {
    const id = await lotePorBrinco(['1', '2']);
    const velho = (await brinco(id, '1')).id!;
    await db.animais.update(velho, { ativo: false, saida: '2026-10-01', motivoSaida: 'venda' });
    const novo = await db.animais.add({ loteId: id, brinco: '1', ativo: true, criadoEm: Date.now() });
    const p = await registrarPesagemIndividual(id, '2026-10-20', [{ brinco: '1', peso: 280 }]);
    expect((await db.pesagens.get(p))!.pesos).toEqual([{ animalId: novo, peso: 280 }]);
    expect(await db.animais.get(velho)).toMatchObject({ saida: '2026-10-01' });
  });
});

describe('o que cada papel grava neste celular', () => {
  it('regra por papel', () => {
    for (const p of ['dono', 'gerente', null, undefined]) expect(recusaDoPapel(p, 'lotes')).toBeNull();
    expect(recusaDoPapel('vaqueiro', 'pesagens')).toBeNull();
    expect(recusaDoPapel('vaqueiro', 'formulas')).toMatch('Peça ao dono ou ao gerente');
    expect(recusaDoPapel('consultor', 'pesagens')).toMatch('só para ver');
  });
  it('consultor não grava nem apaga nada: avisa na hora, e nada fica preso na fila da nuvem', async () => {
    const id = await lotePorBrinco(['1', '2']);
    await db.pendentes.clear();
    await papel('consultor');
    await expect(registrarPesagemIndividual(id, '2026-10-01', [{ brinco: '1', peso: 310 }])).rejects.toThrow('Seu acesso é só para ver');
    await expect(db.lotes.update(id, { nome: 'Outro' })).rejects.toThrow('Seu acesso é só para ver');
    await expect(excluirRegistro('pesagens', (await db.pesagens.toArray())[0].id!)).rejects.toThrow('Seu acesso é só para ver');
    expect(await db.pesagens.count()).toBe(1);
    expect(await db.pendentes.count()).toBe(0);
  });
  it('vaqueiro pesa e lança, mas não muda fórmula nem fazenda', async () => {
    const id = await lotePorBrinco(['1', '2']);
    await papel('vaqueiro');
    await registrarPesagemIndividual(id, '2026-10-01', [{ brinco: '1', peso: 310 }]);
    expect(await db.pesagens.count()).toBe(2);
    await expect(db.propriedades.toCollection().modify({ nome: 'Outra' })).rejects.toThrow('Seu acesso não muda isto');
    await expect(db.custosFixos.add({ nome: 'Luz', valorMensal: 100, desde: '2026-01-01', criadoEm: 0 })).rejects.toThrow('Seu acesso não muda isto');
  });
  it('depois de sair da fazenda da nuvem (ou como dono), grava normal', async () => {
    const id = await lotePorBrinco(['1']);
    await papel('dono');
    await db.lotes.update(id, { nome: 'Novo nome' });
    await db.sincEstado.delete('fazenda');
    await db.lotes.update(id, { nome: 'Outro nome' });
    expect((await db.lotes.get(id))!.nome).toBe('Outro nome');
  });
});
