import { describe, it, expect } from 'vitest';
import { lerNumeroFalado, lerPesagemFalada, melhorNumero } from './voz';

describe('números falados', () => {
  const casos: [string, number][] = [
    ['320', 320],
    ['320,5', 320.5],
    ['320.5', 320.5],
    ['1.250', 1250],
    ['1.250,75', 1250.75],
    ['trezentos e vinte', 320],
    ['Trezentos e vinte quilos', 320],
    ['trezentos e vinte e meio', 320.5],
    ['trezentos e vinte vírgula cinco', 320.5],
    ['zero vírgula setecentos e cinquenta', 0.75],
    ['zero vírgula sete cinco', 0.75],
    ['cem', 100],
    ['cento e oito dias', 108],
    ['mil duzentos e cinquenta', 1250],
    ['dois mil', 2000],
    ['quarenta cabeças', 40],
    ['280 kg', 280],
    ['cinquenta e dois por cento', 52],
    ['52%', 52],
    ['um milhão', 1_000_000],
    ['1 milhão e 200 mil', 1_200_000],
    ['2,5 milhões', 2_500_000],
    ['1,5 mil', 1500],
    ['um vírgula cinco mil', 1500],
    ['150 mil', 150_000],
    ['zero vírgula zero setenta e cinco', 0.075],
    ['0,05 por cento', 0.05],
    ['três dois zero', 320],
    ['3 2 0 kg', 320],
    ['cinco meia', 56],
    ['duas e meia', 2.5],
    ['meio quilo', 0.5],
    ['1.250 quilos e meio', 1250.5],
    ['trezentos e quarenta e cinco mil seiscentos e vinte', 345_620],
  ];
  for (const [texto, esperado] of casos) {
    it(`"${texto}" = ${esperado}`, () => expect(lerNumeroFalado(texto)).toBeCloseTo(esperado, 6));
  }
  it('números soltos não são somados: melhor não entender do que gravar errado', () => {
    for (const t of ['vinte trezentos', '12 318', 'cinco vinte', 'dez onze', '1 250']) expect(lerNumeroFalado(t)).toBeNull();
  });
  it('texto sem número', () => {
    expect(lerNumeroFalado('bom dia')).toBeNull();
    expect(lerNumeroFalado('')).toBeNull();
  });
  it('escolhe a alternativa que vira número', () => {
    expect(melhorNumero('trezentos e vinte|320')).toBe(320);
    expect(melhorNumero('olá|trezentos')).toBe(300);
  });
});

describe('pesagem falada', () => {
  it('brinco e peso por extenso', () => {
    expect(lerPesagemFalada('brinco doze peso trezentos e dezoito')).toEqual({ brinco: '12', peso: 318 });
  });
  it('brinco e peso com dígitos', () => {
    expect(lerPesagemFalada('Brinco 45 peso 320,5 quilos')).toEqual({ brinco: '45', peso: 320.5 });
  });
  it('só os dois números', () => {
    expect(lerPesagemFalada('12 318')).toEqual({ brinco: '12', peso: 318 });
  });
  it('brinco com letras', () => {
    expect(lerPesagemFalada('brinco AB peso 300')).toEqual({ brinco: 'AB', peso: 300 });
    // brinco dito algarismo por algarismo é juntado (antes 1 2 3 virava 6) e os zeros da frente ficam
    expect(lerPesagemFalada('brinco 1 2 3 peso 300')).toEqual({ brinco: '123', peso: 300 });
    expect(lerPesagemFalada('brinco zero zero sete peso 300')).toEqual({ brinco: '007', peso: 300 });
    expect(lerPesagemFalada('brinco 007 peso 300')).toEqual({ brinco: '007', peso: 300 });
    expect(lerPesagemFalada('brinco cinco meia peso 300')).toEqual({ brinco: '56', peso: 300 });
    expect(lerPesagemFalada('brinco trezentos e vinte peso 300')).toEqual({ brinco: '320', peso: 300 });
  });
  it('frase sem sentido', () => {
    expect(lerPesagemFalada('o boi fugiu')).toBeNull();
  });
});
