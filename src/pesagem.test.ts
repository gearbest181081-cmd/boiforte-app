import { describe, expect, it } from 'vitest';
import { juntarBrincos } from './pesagem';

const l = (brinco: string, peso = '') => ({ brinco, peso });

describe('lista da pesagem por brinco', () => {
  it('começa com os brincos do lote, na ordem dos números', () => {
    expect(juntarBrincos([l('')], ['10', '9', '2'])).toEqual([l('2'), l('9'), l('10')]);
    expect(juntarBrincos([], [])).toEqual([l('')]);
  });
  it('um brinco que chega da nuvem no meio da pesagem não apaga os pesos digitados', () => {
    const digitado = [l('2', '310'), l('9'), l('10', '298,5'), l('77', '305'), l('')];
    expect(juntarBrincos(digitado, ['10', '9', '2', '11'])).toEqual([l('2', '310'), l('9'), l('10', '298,5'), l('77', '305'), l('11')]);
  });
  it('brinco sem peso que saiu do lote sai da lista; com peso, fica para a pessoa decidir', () => {
    expect(juntarBrincos([l('2', '310'), l('9'), l('10', '300')], ['2'])).toEqual([l('2', '310'), l('10', '300')]);
  });
});
