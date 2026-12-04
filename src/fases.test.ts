import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import Dexie from 'dexie';
import { BoiForteDB, usarBanco, db, criarLote, type Lote, type Pesagem } from './db';
import { mudarFase, pesoAlvoDoLote, PESO_ALVO_SUGERIDO, trechosDeFase, usaPesoAlvo } from './fases';
import { carregarTudo, custosDasFasesDoLote, montarInfo } from './hooks';
import { validarRegistro } from './validar';

let n = 0;
beforeEach(async () => { usarBanco(new BoiForteDB('fases-' + n++)); });

async function loteRip() {
  const pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  const rip = await db.formulas.add({ nome: 'RIP fêmeas', tipo: 'rip', unidade: 'kg', modo: 'direto', consumoPctPV: 0.007, itens: [], criadoEm: 0 });
  const tip = await db.formulas.add({ nome: 'TIP 1,5%', tipo: 'tip', unidade: 'kg', modo: 'direto', consumoPctPV: 0.015, itens: [], criadoEm: 0 });
  const id = await criarLote({ propriedadeId: pid, nome: 'Fêmea 4º lote', fase: 'rip', sexo: 'femea', controle: 'lote', qtdCabecas: 40, dataEntrada: '2026-01-01', pesoAlvo: 390, gmdMeta: 0.8, formulaId: rip, consumoPctPV: 0.008 }, 300);
  await db.pesagens.add({ loteId: id, data: '2026-03-02', tipo: 'media', pesoMedio: 348, qtdPesada: 40, criadoEm: 0 });
  return { id, rip, tip };
}

describe('mudança de fase RIP → TIP', () => {
  it('troca fase, dieta e metas, grava a pesagem do dia e guarda o histórico', async () => {
    const { id, tip } = await loteRip();
    await mudarFase(id, { data: '2026-04-01', para: 'tip', formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95, pesoMedio: 372 });
    const l = (await db.lotes.get(id))!;
    expect(l.fase).toBe('tip');
    expect(l.formulaId).toBe(tip);
    expect(l.consumoPctPV).toBeNull();
    expect(l.pesoAlvo).toBe(540);
    expect(l.gmdMeta).toBe(0.95);
    expect(l.fases).toEqual([{ data: '2026-04-01', de: 'rip', para: 'tip', pesoMedio: 372, dieta: 'RIP fêmeas' }]);
    const p = await db.pesagens.where('loteId').equals(id).toArray();
    expect(p.find((x) => x.data === '2026-04-01')).toMatchObject({ pesoMedio: 372, qtdPesada: 40, obs: 'Entrada na TIP' });
  });

  it('sem peso no dia, usa a estimativa pela última pesagem', async () => {
    const { id, tip } = await loteRip();
    await mudarFase(id, { data: '2026-04-01', para: 'tip', formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95 });
    const l = (await db.lotes.get(id))!;
    // 300 → 348 em 60 dias = 0,8 kg/dia; mais 30 dias = 372
    expect(l.fases![0].pesoMedio).toBe(372);
    expect(await db.pesagens.where('loteId').equals(id).count()).toBe(2);
  });

  it('recusa data antes da entrada, no futuro, mesma fase e lote encerrado', async () => {
    const { id, tip } = await loteRip();
    const base = { para: 'tip' as const, formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95 };
    await expect(mudarFase(id, { ...base, data: '2025-12-31' })).rejects.toThrow(/antes da entrada/);
    await expect(mudarFase(id, { ...base, data: '2099-01-01' })).rejects.toThrow(/futuro/);
    await expect(mudarFase(id, { ...base, para: 'rip', data: '2026-04-01' })).rejects.toThrow(/já está/);
    await db.lotes.update(id, { encerrado: true });
    await expect(mudarFase(id, { ...base, data: '2026-04-01' })).rejects.toThrow(/encerrado/);
    expect((await db.lotes.get(id))!.fase).toBe('rip');
  });

  it('não aceita mudança antes da última mudança de fase', async () => {
    const { id, tip } = await loteRip();
    await mudarFase(id, { data: '2026-04-01', para: 'tip', formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95 });
    await expect(mudarFase(id, { data: '2026-03-01', para: 'confinamento', formulaId: null, pesoAlvo: 540, gmdMeta: 1.35 })).rejects.toThrow(/última mudança/);
  });
});

describe('trechos de fase', () => {
  it('separa ganho e GMD de cada fase', async () => {
    const { id, tip } = await loteRip();
    await mudarFase(id, { data: '2026-04-01', para: 'tip', formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95, pesoMedio: 372 });
    await db.pesagens.add({ loteId: id, data: '2026-05-01', tipo: 'media', pesoMedio: 402, qtdPesada: 40, criadoEm: 0 });
    const l = (await db.lotes.get(id))!;
    const pontos = (await db.pesagens.where('loteId').equals(id).toArray()).map((p) => ({ data: p.data, peso: p.pesoMedio }));
    const t = trechosDeFase(l, pontos, '2026-05-10');
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ fase: 'rip', inicio: '2026-01-01', fim: '2026-04-01', dias: 90, pesoInicio: 300, pesoFim: 372, ganho: 72, dieta: 'RIP fêmeas' });
    expect(t[0].gmd).toBeCloseTo(0.8);
    expect(t[1]).toMatchObject({ fase: 'tip', inicio: '2026-04-01', fim: null, dias: 39, pesoInicio: 372, pesoFim: 402, ganho: 30 });
    expect(t[1].gmd).toBeCloseTo(1);
  });

  it('lote sem mudança tem um trecho só', () => {
    const t = trechosDeFase({ propriedadeId: 1, nome: 'L', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 1, dataEntrada: '2026-01-01', criadoEm: 0 }, [], '2026-01-11');
    expect(t).toEqual([{ fase: 'rip', inicio: '2026-01-01', fim: null, dias: 10, pesoInicio: null, pesoFim: null, ganho: null, gmd: null, dieta: undefined }]);
  });
});

describe('validação do histórico', () => {
  it('aceita a fase RIP e o histórico, recusa fase inventada', () => {
    const base = { propriedadeId: 1, nome: 'L', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 1, dataEntrada: '2026-01-01' };
    const ok = validarRegistro('lotes', { ...base, fases: [{ data: '2026-02-01', de: 'rip', para: 'tip', pesoMedio: 380, dieta: 'RIP' }] }) as any;
    expect(ok.fases).toHaveLength(1);
    expect(() => validarRegistro('lotes', { ...base, fases: [{ data: '2026-02-01', de: 'rip', para: 'xyz' }] })).toThrow();
  });
});

describe('Cria sem peso alvo', () => {
  it('só a Cria fica sem peso alvo, e um peso guardado antes num lote de Cria não vale', () => {
    expect(usaPesoAlvo('cria')).toBe(false);
    for (const f of ['rip', 'tip', 'confinamento'] as const) expect(usaPesoAlvo(f)).toBe(true);
    expect('cria' in PESO_ALVO_SUGERIDO).toBe(false);
    expect(pesoAlvoDoLote({ fase: 'cria', pesoAlvo: 210 })).toBeNull();
    expect(pesoAlvoDoLote({ fase: 'rip', pesoAlvo: 360 })).toBe(360);
    expect(pesoAlvoDoLote({ fase: 'tip', pesoAlvo: null })).toBeNull();
  });

  it('passar o lote para a Cria tira o peso alvo; sair da Cria grava o novo', async () => {
    const { id } = await loteRip();
    await mudarFase(id, { data: '2026-04-01', para: 'cria', formulaId: null, pesoAlvo: 390, gmdMeta: 0.7 });
    expect((await db.lotes.get(id))!.pesoAlvo).toBeNull();
    await mudarFase(id, { data: '2026-05-01', para: 'tip', formulaId: null, pesoAlvo: 360, gmdMeta: 0.6 });
    expect((await db.lotes.get(id))!.pesoAlvo).toBe(360);
  });

  it('lote de Cria com peso alvo guardado: sem previsão de saída e sem aviso de peso alvo', () => {
    const lote: Lote = { id: 1, propriedadeId: 1, nome: 'Bezerros', fase: 'cria', sexo: 'misto', controle: 'lote', qtdCabecas: 20, dataEntrada: '2026-01-01', pesoAlvo: 210, gmdMeta: 0.7, criadoEm: 0 };
    const pes: Pesagem[] = [
      { id: 1, loteId: 1, data: '2026-01-01', tipo: 'media', pesoMedio: 150, qtdPesada: 20, criadoEm: 1 },
      { id: 2, loteId: 1, data: '2026-04-01', tipo: 'media', pesoMedio: 215, qtdPesada: 20, criadoEm: 2 },
    ];
    const cria = montarInfo(lote, pes, '2026-04-02');
    expect(cria.projecao).toBeNull();
    expect(cria.alertas.map((a) => a.titulo).join(' | ')).not.toMatch(/peso alvo/);
    // o mesmo lote na Recria continua com a previsão e o aviso
    const recria = montarInfo({ ...lote, fase: 'rip' }, pes, '2026-04-02');
    expect(recria.projecao?.jaAtingiu).toBe(true);
    expect(recria.alertas.some((a) => /atingiu o peso alvo/.test(a.titulo))).toBe(true);
  });
});

describe('fases que saíram: Recria e Engorda a pasto', () => {
  const base = { propriedadeId: 1, nome: 'L', sexo: 'macho', controle: 'lote', qtdCabecas: 10, dataEntrada: '2026-01-01', criadoEm: 0 };
  it('gravar um lote antigo (nuvem, cópia, planilha) já troca para RIP e TIP, com o histórico', () => {
    const l = validarRegistro('lotes', { ...base, fase: 'engorda_pasto', fases: [{ data: '2026-02-01', de: 'recria', para: 'engorda_pasto', pesoMedio: 300, dieta: 'Proteinado' }] });
    expect(l.fase).toBe('tip');
    expect(l.fases).toEqual([{ data: '2026-02-01', de: 'rip', para: 'tip', pesoMedio: 300, dieta: 'Proteinado' }]);
    expect(validarRegistro('lotes', { ...base, fase: 'recria' }).fase).toBe('rip');
    expect(validarRegistro('lotes', { ...base, fase: 'confinamento' }).fase).toBe('confinamento');
    expect(() => validarRegistro('lotes', { ...base, fase: 'xyz' })).toThrow();
  });

  it('o lote salvo pelo app nunca fica com a fase antiga', async () => {
    const id = await db.lotes.add({ ...base, fase: 'recria' } as unknown as Lote);
    expect((await db.lotes.get(id))!.fase).toBe('rip');
    await db.lotes.update(id, { fase: 'engorda_pasto' } as unknown as Partial<Lote>);
    expect((await db.lotes.get(id))!.fase).toBe('tip');
  });

  it('ao atualizar o app, os lotes e desmamas do celular passam para a fase equivalente, sem ir para a nuvem', async () => {
    const nome = 'fases-antigas-' + n++;
    // banco como estava na versão 11, gravado direto (sem as regras do app novo)
    const velho = new Dexie(nome);
    velho.version(11).stores({ lotes: '++id, propriedadeId, piqueteId, encerrado, formulaId, &gid', desmamas: '++id, &gid, data', pendentes: '[tabela+chave], tabela' });
    await velho.open();
    await velho.table('lotes').add({ ...base, gid: '11111111-1111-4111-8111-111111111111', fase: 'recria', pesoAlvo: 360, fases: [{ data: '2026-02-01', de: 'cria', para: 'recria' }] });
    await velho.table('lotes').add({ ...base, gid: '22222222-2222-4222-8222-222222222222', fase: 'engorda_pasto' });
    await velho.table('lotes').add({ ...base, gid: '33333333-3333-4333-8333-333333333333', fase: 'confinamento' });
    await velho.table('desmamas').add({ gid: '44444444-4444-4444-8444-444444444444', data: '2026-02-01', ano: 2026, versao: 1, fase: 'recria', itens: [], cabecas: 1, kgTotal: 200, pesoMedio: 200, criadoEm: 0 });
    velho.close();

    const novo = new BoiForteDB(nome);
    await novo.open();
    const lotes = await novo.lotes.orderBy('id').toArray();
    expect(lotes.map((l) => l.fase)).toEqual(['rip', 'tip', 'confinamento']);
    expect(lotes[0].fases).toEqual([{ data: '2026-02-01', de: 'cria', para: 'rip' }]);
    expect(lotes[0].pesoAlvo).toBe(360); // o resto do lote fica igual
    expect((await novo.desmamas.toArray())[0].fase).toBe('rip');
    expect(await novo.pendentes.count()).toBe(0);
    novo.close();
  });
});

describe('gastos separados da RIP e da TIP', () => {
  it('depois de passar para a TIP, a ficha separa os gastos e o GMD de cada fase', async () => {
    const { id, tip } = await loteRip();
    await db.lancamentos.add({ data: '2026-01-01', tipo: 'despesa', categoria: 'compra_animais', valor: 120000, loteId: id, criadoEm: 0 } as any);
    await db.lancamentos.add({ data: '2026-02-10', tipo: 'despesa', categoria: 'sanidade', valor: 800, loteId: id, criadoEm: 0 } as any);
    await db.lancamentos.add({ data: '2026-04-10', tipo: 'despesa', categoria: 'mao_obra', valor: 1200, loteId: id, criadoEm: 0 } as any);
    await db.fornecimentos.add({ loteId: id, formulaId: 1, data: '2026-03-01', cabecas: 40, pesoRef: 340, kgPrevisto: 100, kgFornecido: 100, custo: 400, criadoEm: 0 });
    await db.fornecimentos.add({ loteId: id, formulaId: tip, data: '2026-04-05', cabecas: 40, pesoRef: 375, kgPrevisto: 220, kgFornecido: 220, custo: 1600, criadoEm: 0 });
    await mudarFase(id, { data: '2026-04-01', para: 'tip', formulaId: tip, pesoAlvo: 540, gmdMeta: 0.95, pesoMedio: 372 });
    const c = custosDasFasesDoLote(await carregarTudo(), id, '2026-04-30')!;
    const [rip, t] = c.fases;
    expect(rip.fase).toBe('rip');
    expect(t.fase).toBe('tip');
    expect(rip.nutricao).toBe(400);
    expect(rip.demais).toBe(800);
    expect(t.nutricao).toBe(1600);
    expect(t.maoDeObra).toBe(1200);
    expect(c.compra).toBe(120000);
    // RIP: 300 → 372 kg em 90 dias; TIP ainda sem duas pesagens: usa a meta nova (0,95)
    expect(rip.gmd).toBeCloseTo(72 / 90, 6);
    expect(t.gmd).toBe(0.95);
    expect(t.gmdDaMeta).toBe(true);
  });
  it('lote que nunca mudou de fase: uma fase só, com tudo', async () => {
    const { id } = await loteRip();
    await db.fornecimentos.add({ loteId: id, formulaId: 1, data: '2026-03-01', cabecas: 40, pesoRef: 340, kgPrevisto: 100, kgFornecido: 100, custo: 400, criadoEm: 0 });
    const c = custosDasFasesDoLote(await carregarTudo(), id, '2026-04-30')!;
    expect(c.fases).toHaveLength(1);
    expect(c.fases[0].nutricao).toBe(400);
  });
});
