// Animais acrescentados ao lote (lote.entradas + compra com origem entrada_lote): o servidor guarda a lista,
// refaz o valor da compra e não deixa o vaqueiro lançar entrada.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

const uuid = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Res = { tabela: string; gid: string; ok: boolean; erro?: string; dados?: Record<string, unknown> }[];
type Linha = { tabela: string; gid: string; dados: Record<string, unknown> | null; excluido: boolean };

describe('entrada de animais no servidor', () => {
  let s: Servidor;
  let ana: string, vito: string;
  let fa: string;
  const enviar = (u: string, f: string, ops: unknown[]) => s.rpc<Res>(u, 'enviar_alteracoes', { f, ops });
  const baixar = (u: string, f: string) => s.rpc<Linha[]>(u, 'baixar_alteracoes', { f, desde: 0 });
  const entrada = { data: '2026-11-11', cabecas: 10, cabecasAntes: 30, pesoMedio: 280, pesoLote: 371, pesoLoteEstimado: true, origem: 'Leilão', criadoEm: 1765400000000 };
  const lote = (extra: Record<string, unknown> = {}) => ({
    tabela: 'lotes', gid: uuid(2), op: 'put',
    dados: { propriedadeId: uuid(1), nome: 'Machos', fase: 'rip', sexo: 'macho', controle: 'lote', qtdCabecas: 30, dataEntrada: '2026-09-01', criadoEm: 0, ...extra },
  });

  beforeAll(async () => {
    s = await subirServidor();
    [ana, vito] = await Promise.all(['ana', 'vito'].map((n) => s.novoUsuario(n + '@e')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    await s.rpc(vito, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'vaqueiro' }), meu_nome: 'Vito' });
    const r = await enviar(ana, fa, [{ tabela: 'propriedades', gid: uuid(1), op: 'put', dados: { nome: 'Fazenda', criadoEm: 0 } }, lote()]);
    expect(r.map((x) => x.erro ?? 'ok')).toEqual(['ok', 'ok']);
  }, 30000);

  it('guarda a lista de entradas do lote', async () => {
    const r = await enviar(ana, fa, [lote({ qtdCabecas: 40, entradas: [entrada] })]);
    expect(r[0].erro ?? 'ok').toBe('ok');
    const l = (await baixar(ana, fa)).find((x) => x.gid === uuid(2))!;
    expect(l.dados!.qtdCabecas).toBe(40);
    expect(l.dados!.entradas).toEqual([entrada]);
  });

  it('recusa entrada com cabeças inválidas', async () => {
    const r = await enviar(ana, fa, [lote({ qtdCabecas: 40, entradas: [{ ...entrada, cabecas: 0 }] })]);
    expect(r[0].ok).toBe(false);
  });

  it('refaz o valor da compra dos animais acrescentados (não confia no celular)', async () => {
    const r = await enviar(ana, fa, [{
      tabela: 'lancamentos', gid: uuid(10), op: 'put',
      dados: {
        data: '2026-11-11', tipo: 'despesa', categoria: 'compra_animais', valor: 1, loteId: uuid(2), origem: 'entrada_lote', refId: uuid(2),
        compraQtd: 10, compraPreco: 2500, compraComissao: 0.02, compraFrete: 600, compraNf: 100, criadoEm: entrada.criadoEm,
      },
    }]);
    expect(r[0].erro ?? 'ok').toBe('ok');
    const l = (await baixar(ana, fa)).find((x) => x.gid === uuid(10))!;
    expect(Number(l.dados!.valor)).toBe(10 * 2500 * 1.02 + 700);
    expect(l.dados!.refId).toBe(uuid(2));
  });

  it('o vaqueiro não lança entrada de animais (só muda cabeças e piquete do lote)', async () => {
    const r = await enviar(vito, fa, [lote({ qtdCabecas: 45, entradas: [entrada, { ...entrada, cabecas: 5, criadoEm: entrada.criadoEm + 1 }] })]);
    expect(r[0].ok).toBe(false);
    expect((await baixar(ana, fa)).find((x) => x.gid === uuid(2))!.dados!.entradas).toEqual([entrada]);
    // ele recebe o lote com as entradas (o GMD dele também tira o peso que os novos trouxeram)
    expect((await baixar(vito, fa)).find((x) => x.gid === uuid(2))!.dados!.entradas).toEqual([entrada]);
  });
});
