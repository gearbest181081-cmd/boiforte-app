import { describe, expect, it } from 'vitest';
import termosServico from './legal/termos-de-servico.md?raw';
import reembolso from './legal/reembolso.md?raw';
import {
  avisoDaAssinatura, dataBrasil, diasAte, DIAS_DESISTIR, DIAS_TESTE, PLANOS, podeDesistir, PRECO_PESSOA_A_MAIS, reais, situacaoEmPalavras,
} from './assinatura';
import type { AssinaturaServidor } from './nuvem/cliente';

const DIA = 86400000;
// 14/12/2026 10:00 em Brasília (13:00 UTC)
const AGORA = Date.parse('2026-12-14T13:00:00Z');
const daqui = (dias: number) => new Date(AGORA + dias * DIA).toISOString();
const base = { agora: new Date(AGORA).toISOString() };

describe('datas no horário de Brasília', () => {
  it('23h de Brasília ainda é o mesmo dia (UTC já virou)', () => {
    expect(dataBrasil('2026-12-15T02:30:00Z')).toBe('2026-12-14');
    expect(diasAte('2026-12-15T02:30:00Z', AGORA)).toBe(0);
    expect(diasAte('2026-12-15T13:00:00Z', AGORA)).toBe(1);
    expect(diasAte('2026-12-10T13:00:00Z', AGORA)).toBe(-4);
  });
});

describe('aviso do teste grátis', () => {
  it('não avisa com mais de 7 dias pela frente', () => {
    expect(avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(20) }, AGORA)).toBeNull();
    expect(avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(8) }, AGORA)).toBeNull();
  });
  it('avisa a partir de 7 dias antes, dizendo que nada é cobrado sozinho', () => {
    const a = avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(7) }, AGORA)!;
    expect(a.tipo).toBe('fim_teste');
    expect(a.titulo).toContain('em 7 dias');
    expect(a.texto).toContain('Nada é cobrado sozinho');
    expect(avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(1) }, AGORA)!.titulo).toContain('amanhã');
  });
  it('depois do fim diz que acabou e que os dados ficam', () => {
    const a = avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(-2) }, AGORA)!;
    expect(a.tipo).toBe('teste_acabou');
    expect(a.texto).toContain('dados continuam guardados');
  });
  it('quem é da equipe de outra fazenda não recebe aviso de teste', () => {
    expect(avisoDaAssinatura({ ...base, situacao: 'teste', teste_ate: daqui(2), coberta_por: 'Fazenda Boa Vista' }, AGORA)).toBeNull();
  });
  it('cortesia e encerrada não têm aviso', () => {
    expect(avisoDaAssinatura({ ...base, situacao: 'cortesia' }, AGORA)).toBeNull();
    expect(avisoDaAssinatura({ ...base, situacao: 'encerrada' }, AGORA)).toBeNull();
    expect(avisoDaAssinatura(null, AGORA)).toBeNull();
  });
});

describe('aviso da renovação', () => {
  const ativa = (dias: number, renovar = true): AssinaturaServidor => ({
    ...base, situacao: 'ativa', plano: 'pro', valor_mensal: 89.9, pago_ate: daqui(dias), renovacao_automatica: renovar,
  });
  it('avisa 7 dias antes com o valor e como cancelar', () => {
    expect(avisoDaAssinatura(ativa(8), AGORA)).toBeNull();
    const a = avisoDaAssinatura(ativa(7), AGORA)!;
    expect(a.tipo).toBe('renovacao');
    expect(a.texto).toContain(reais(89.9));
    expect(a.texto).toContain('Pro');
    expect(a.texto).toContain('cancele, sem multa');
  });
  it('com a renovação desligada avisa que termina e que nada será cobrado', () => {
    const a = avisoDaAssinatura(ativa(3, false), AGORA)!;
    expect(a.tipo).toBe('fim_assinatura');
    expect(a.texto).toContain('nada será cobrado');
  });
  it('a referência é o dia da renovação (um aviso por período)', () => {
    expect(avisoDaAssinatura(ativa(5), AGORA)!.referencia).toBe(dataBrasil(daqui(5)));
  });
});

describe('desistir em 7 dias', () => {
  it('vale até 7 dias depois da primeira cobrança', () => {
    const a = (dias: number): AssinaturaServidor => ({ ...base, situacao: 'ativa', primeira_cobranca_em: daqui(-dias) });
    expect(podeDesistir(a(0), AGORA)).toBe(true);
    expect(podeDesistir(a(DIAS_DESISTIR), AGORA)).toBe(true);
    expect(podeDesistir(a(DIAS_DESISTIR + 1), AGORA)).toBe(false);
    expect(podeDesistir({ ...base, situacao: 'teste', teste_ate: daqui(10) }, AGORA)).toBe(false);
  });
});

describe('situação em palavras', () => {
  it('teste mostra os dias que faltam e que não há cobrança', () => {
    const s = situacaoEmPalavras({ ...base, situacao: 'teste', teste_ate: daqui(20) }, AGORA);
    expect(s.titulo).toBe('Teste grátis: faltam 20 dias');
    expect(s.texto).toContain('Sem cartão e sem cobrança automática');
    expect(s.nivel).toBe('bom');
  });
  it('equipe vê que quem paga é o dono', () => {
    expect(situacaoEmPalavras({ ...base, coberta_por: 'Fazenda X' }, AGORA).titulo).toContain('Fazenda X');
  });
  it('ativa com renovação diz a data da próxima cobrança e o aviso de 7 dias', () => {
    const s = situacaoEmPalavras({ ...base, situacao: 'ativa', plano: 'basico', valor_mensal: 39.9, pago_ate: daqui(20), renovacao_automatica: true }, AGORA);
    expect(s.titulo).toBe('Plano Básico');
    expect(s.texto).toContain('avisamos 7 dias antes');
  });
});

describe('preços e prazos batem com os Termos de Serviço e a Política de Reembolso', () => {
  it('cada plano, a pessoa a mais e o teste aparecem no texto', () => {
    for (const p of PLANOS) expect(termosServico).toContain(reais(p.preco));
    expect(termosServico).toContain(reais(PRECO_PESSOA_A_MAIS));
    expect(termosServico).toContain(`${DIAS_TESTE} dias`);
    expect(reembolso).toContain(`${DIAS_DESISTIR} dias`);
  });
});
