import { describe, expect, it } from 'vitest';
import { num, numeroComMilhar, numReais } from './components/ui';

// Decisão do Luiz (2026-12-10): só nos campos de R$, ponto seguido de 3 números é milhar.
// Peso, GMD, % e preço por kg continuam lendo o ponto sem vírgula como decimal.
describe('numReais (campos de dinheiro)', () => {
  it('ponto com grupos de 3 números é milhar', () => {
    expect(numReais('3.000')).toBe(3000);
    expect(numReais('30.000')).toBe(30000);
    expect(numReais('250.000')).toBe(250000);
    expect(numReais('1.500.000')).toBe(1500000);
    expect(numReais(' 3.000 ')).toBe(3000);
  });

  it('com vírgula, igual a num(): vírgula é decimal e ponto é milhar', () => {
    expect(numReais('3.000,50')).toBe(3000.5);
    expect(numReais('3,5')).toBe(3.5);
    expect(numReais('1.234.567,89')).toBe(1234567.89);
  });

  it('ponto que não forma milhar continua decimal', () => {
    expect(numReais('3.5')).toBe(3.5);
    expect(numReais('3.50')).toBe(3.5);
    expect(numReais('0.850')).toBe(0.85); // começa com zero: nunca é milhar
    expect(numReais('1500.000')).toBe(1500); // grupo de 4 antes do ponto: não é milhar
    expect(numReais('3.0005')).toBe(3.0005);
  });

  it('vazio e texto inválido continuam vazios', () => {
    expect(numReais('')).toBeNull();
    expect(numReais('   ')).toBeNull();
    expect(numReais('abc')).toBeNull();
    expect(numReais('3.000.00')).toBeNull();
  });

  it('num() de peso/GMD não mudou: "1.250" ainda é 1,25', () => {
    expect(num('1.250')).toBe(1.25);
    expect(num('3.000')).toBe(3);
    expect(num('0,600')).toBe(0.6);
  });

  it('num() com dois pontos ou mais: só pode ser milhar', () => {
    expect(num('1.500.000')).toBe(1500000);
    expect(num('12.345.678')).toBe(12345678);
    expect(num('1.50.000')).toBeNull(); // grupos errados: não adivinha
  });
});

describe('numeroComMilhar (o campo pergunta "era mil e duzentos?")', () => {
  it('só o que tem cara de milhar', () => {
    expect(numeroComMilhar('1.200')).toBe(1200);
    expect(numeroComMilhar(' 12.500 ')).toBe(12500);
    expect(numeroComMilhar('1.500.000')).toBe(1500000);
  });
  it('decimal, vazio e texto não são milhar', () => {
    for (const v of ['1200', '1,200', '0.850', '1.25', '1200.500', '', 'abc', '1.2000']) expect(numeroComMilhar(v), v).toBeNull();
  });
});
