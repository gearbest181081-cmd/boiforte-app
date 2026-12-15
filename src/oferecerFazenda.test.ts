import { describe, expect, it } from 'vitest';
import { fazendasParaOferecer } from './components/OferecerFazenda';

const f = (nome: string, bloqueado = false) => ({ fazenda_id: nome, nome, papel: 'dono' as const, bloqueado });

describe('oferecer a fazenda da nuvem depois de entrar', () => {
  it('celular vazio e conta com fazenda: oferece', () => {
    expect(fazendasParaOferecer([f('Moriá')], false, false).map((x) => x.nome)).toEqual(['Moriá']);
  });
  it('celular com dados: não oferece (nada daqui é trocado)', () => {
    expect(fazendasParaOferecer([f('Moriá')], true, false)).toEqual([]);
  });
  it('conta nova sem fazenda: não pergunta nada', () => {
    expect(fazendasParaOferecer([], false, false)).toEqual([]);
  });
  it('já disse "Agora não": não pergunta de novo', () => {
    expect(fazendasParaOferecer([f('Moriá')], false, true)).toEqual([]);
  });
  it('fazenda pausada fica de fora', () => {
    expect(fazendasParaOferecer([f('A', true), f('B')], false, false).map((x) => x.nome)).toEqual(['B']);
  });
});
