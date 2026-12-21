import { describe, expect, it } from 'vitest';
import termosServico from './legal/termos-de-servico.md?raw';
import reembolso from './legal/reembolso.md?raw';
import {
  avisoDaAssinatura, custoSaida, custoSaidaMaximo, dataBrasil, diasAte, DIAS_DESISTIR, DIAS_TESTE, emContrato, PLANOS, podeDesistir,
  PRAZOS, PRECO_PESSOA_A_MAIS, reais, situacaoEmPalavras,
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
    expect(s.texto).toContain('Nada é cobrado sozinho');
    expect(s.nivel).toBe('bom');
  });
  it('teste com a forma de pagamento cadastrada diz o plano que começa depois e que nada é cobrado antes', () => {
    const s = situacaoEmPalavras({ ...base, situacao: 'teste', teste_ate: daqui(20), pagamento_configurado_em: daqui(-10), pela_asaas: true,
      cartao_final: '1111', cartao_bandeira: 'Visa',
      contratacao: { tipo: 'assinatura', plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao', valor: 39.9, valor_mes: 39.9, valor_sem_contrato: 59.9,
        primeiro_vencimento: dataBrasil(daqui(20)), contrato_inicio: null, contrato_ate: null } }, AGORA);
    expect(s.texto).toContain('Básico de 24 meses: R$ 39,90 por mês, no cartão Visa final 1111');
    expect(s.texto).toContain('Nada é cobrado antes');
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

describe('contrato de 12 ou 24 meses', () => {
  const contrato = (inicioDias: number, meses: 12 | 24, pagoAteDias: number, renovar = true): AssinaturaServidor => ({
    ...base, situacao: 'ativa', plano: 'basico', valor_mensal: 39.9, valor_sem_contrato: 59.9, meses_contrato: meses,
    contrato_inicio: daqui(inicioDias), contrato_ate: daqui(inicioDias + (meses === 12 ? 365 : 730)), pago_ate: daqui(pagoAteDias), renovacao_automatica: renovar,
  });
  it('custo de saída: zero no começo e no fim, maior no meio, igual à conta do servidor', () => {
    expect(custoSaida(20, 0, 24)).toBe(0);
    expect(custoSaida(20, 6, 24)).toBe(90);
    expect(custoSaida(20, 12, 24)).toBe(120);
    expect(custoSaida(20, 24, 24)).toBe(0);
    expect(custoSaida(10, 6, 12)).toBe(30);
    expect(custoSaida(0, 6, 12)).toBe(0);
  });
  it('o máximo dito nos termos é o do meio do contrato, nos dois planos', () => {
    expect(custoSaidaMaximo(12)).toBe(30);
    expect(custoSaidaMaximo(24)).toBe(120);
    for (const p of PLANOS) {
      expect(custoSaida(p.precos.mensal - p.precos.m12, 6, 12)).toBe(custoSaidaMaximo(12));
      expect(custoSaida(p.precos.mensal - p.precos.m24, 12, 24)).toBe(custoSaidaMaximo(24));
    }
  });
  it('avisa 30 dias antes do fim do contrato, dizendo o preço mês a mês que passa a valer', () => {
    expect(avisoDaAssinatura(contrato(-690, 24, 20), AGORA)).toBeNull(); // faltam 40 dias para o fim e 20 para a parcela
    const a = avisoDaAssinatura(contrato(-710, 24, 20), AGORA)!;
    expect(a.tipo).toBe('fim_contrato');
    expect(a.titulo).toContain('contrato de 24 meses termina em 20 dias');
    expect(a.texto).toContain(reais(59.9));
    expect(avisoDaAssinatura(contrato(-710, 24, 20, false), AGORA)!.texto).toContain('nada mais será cobrado');
  });
  it('parcela no meio do contrato avisa 7 dias antes mesmo com a renovação desligada', () => {
    const a = avisoDaAssinatura(contrato(-100, 24, 5, false), AGORA)!;
    expect(a.tipo).toBe('renovacao');
    expect(a.titulo).toContain('Próxima parcela do contrato em 5 dias');
    expect(avisoDaAssinatura(contrato(-100, 24, 10), AGORA)).toBeNull();
  });
  it('desistência vale 7 dias depois do começo do contrato; a situação mostra até quando vai', () => {
    expect(podeDesistir(contrato(-3, 12, 27), AGORA)).toBe(true);
    expect(podeDesistir(contrato(-30, 12, 1), AGORA)).toBe(false);
    expect(emContrato(contrato(-30, 12, 1), AGORA)).toBe(true);
    expect(emContrato(contrato(-400, 12, 1), AGORA)).toBe(false);
    const s = situacaoEmPalavras(contrato(-100, 24, 20), AGORA);
    expect(s.titulo).toBe('Plano Básico, contrato de 24 meses');
    expect(s.texto).toContain('o contrato vai até');
  });
});

describe('preços e prazos batem com os Termos de Serviço e a Política de Reembolso', () => {
  it('cada plano em cada prazo, a pessoa a mais, o teste e o custo máximo de saída aparecem no texto', () => {
    for (const p of PLANOS) for (const z of PRAZOS) expect(termosServico).toContain(reais(p.precos[z.id]));
    for (const m of [12, 24] as const) {
      expect(termosServico).toContain(reais(custoSaidaMaximo(m)).replace(',00', ''));
      expect(reembolso).toContain(reais(custoSaidaMaximo(m)).replace(',00', ''));
    }
    expect(termosServico).toContain(reais(PRECO_PESSOA_A_MAIS));
    expect(termosServico).toContain(`${DIAS_TESTE} dias`);
    expect(reembolso).toContain(`${DIAS_DESISTIR} dias`);
  });
});
