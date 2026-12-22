import { describe, expect, it } from 'vitest';
import {
  bandeiraDoCartao, cartaoValido, cepLimpo, cnpjValido, cpfValido, decidir, diasEntre, documentoLimpo, ESCOLHA_PADRAO, orcamento,
  PRECOS, somarMeses, telefoneLimpo, validadeCartao, valorMes, type ContratacaoAtual, type EstadoAssinatura,
} from '../supabase/functions/_shared/cobranca';
import { PLANOS, PRECO_PESSOA_A_MAIS } from './assinatura';

describe('preços e descontos', () => {
  it('são os mesmos da tela e dos termos', () => {
    for (const p of PLANOS) expect(PRECOS[p.id]).toEqual(p.precos);
    expect(PRECO_PESSOA_A_MAIS).toBe(14.9);
  });
  it('Pix e boleto têm 5% de desconto, cartão não; arredonda nos centavos', () => {
    expect(valorMes('basico', 'm24', 0, 'cartao')).toBe(39.9);
    expect(valorMes('basico', 'm24', 0, 'pix')).toBe(37.91);
    expect(valorMes('basico', 'm24', 0, 'boleto')).toBe(37.91);
    expect(valorMes('pro', 'mensal', 0, 'pix')).toBe(104.41);
    expect(valorMes('pro', 'm12', 2, 'cartao')).toBe(129.7);
    expect(valorMes('pro', 'm12', 2, 'pix')).toBe(123.22); // 129,70 × 0,95 = 123,215
  });
  it('boleto no contrato = o contrato inteiro num boleto só; mês a mês = um por mês', () => {
    const o = orcamento({ plano: 'basico', prazo: 'm24', extras: 0, forma: 'boleto' });
    expect(o).toMatchObject({ avista: true, valorMes: 37.91, valorCobranca: 909.84, mesesPorCobranca: 24, valorSemContratoMes: 56.91 });
    expect(o.economiaForma).toBe(47.76); // 24 × 1,99
    expect(o.economiaContrato).toBe(456); // 24 × (56,91 − 37,91)
    expect(orcamento({ plano: 'pro', prazo: 'm12', extras: 0, forma: 'boleto' }).valorCobranca).toBe(1138.92); // 12 × 94,91
    const mensal = orcamento({ plano: 'basico', prazo: 'mensal', extras: 0, forma: 'boleto' });
    expect(mensal).toMatchObject({ avista: false, valorCobranca: 56.91, mesesPorCobranca: 1, economiaContrato: 0 });
    expect(orcamento(ESCOLHA_PADRAO)).toMatchObject({ avista: false, valorMes: 39.9, valorCobranca: 39.9 });
  });
});

describe('dados da pessoa e do cartão', () => {
  it('CPF e CNPJ (também o alfanumérico)', () => {
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('529.982.247-24')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11.222.333/0001-80')).toBe(false);
    expect(cnpjValido('12.ABC.345/01DE-35')).toBe(true); // exemplo da Receita Federal
    expect(documentoLimpo('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(documentoLimpo('529.982.247-25')).toBe('52998224725');
    expect(documentoLimpo('123')).toBeNull();
  });
  it('celular, CEP', () => {
    expect(telefoneLimpo('(63) 98448-4457')).toBe('63984484457');
    expect(telefoneLimpo('+55 63 98448-4457')).toBe('63984484457');
    expect(telefoneLimpo('63 3215-1234')).toBe('6332151234');
    expect(telefoneLimpo('63 88448-4457')).toBeNull();
    expect(cepLimpo('77.001-000')).toBe('77001000');
    expect(cepLimpo('7700')).toBeNull();
  });
  it('cartão: Luhn, validade e bandeira', () => {
    expect(cartaoValido('4111 1111 1111 1111')).toBe(true);
    expect(cartaoValido('4111 1111 1111 1112')).toBe(false);
    expect(cartaoValido('5555 5555 5555 4444')).toBe(true);
    expect(validadeCartao('12/26', '2026-12-20')).toEqual({ mes: '12', ano: '2026' });
    expect(validadeCartao('11/26', '2026-12-20')).toBeNull();
    expect(validadeCartao('3/2030', '2026-12-20')).toEqual({ mes: '03', ano: '2030' });
    expect(validadeCartao('13/30', '2026-12-20')).toBeNull();
    expect(bandeiraDoCartao('4111111111111111')).toBe('Visa');
    expect(bandeiraDoCartao('5555555555554444')).toBe('Mastercard');
    expect(bandeiraDoCartao('6362970000457013')).toBe('Elo');
  });
});

describe('datas', () => {
  it('soma meses como o Postgres (31/01 + 1 mês = 28/02)', () => {
    expect(somarMeses('2027-01-31', 1)).toBe('2027-02-28');
    expect(somarMeses('2026-12-20', 24)).toBe('2028-12-20');
    expect(somarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(diasEntre('2026-12-20', '2027-01-19')).toBe(30);
  });
});

const T = (d: string) => `${d}T15:00:00Z`; // meio-dia em Brasília
const HOJE = '2026-12-20';
const AGORA = Date.parse(T(HOJE));
function estado(p: Partial<EstadoAssinatura>): EstadoAssinatura {
  return { situacao: 'teste', plano: null, pessoas_extras: 0, valor_mensal: null, teste_ate: T('2027-01-19'), pago_ate: null,
    meses_contrato: 0, contrato_inicio: null, contrato_ate: null, contratacao: null, ...p };
}
const contr = (p: Partial<ContratacaoAtual>): ContratacaoAtual => ({ id: 'sub_1', tipo: 'assinatura', plano: 'basico', prazo: 'mensal',
  extras: 0, forma: 'cartao', valor_mes: 59.9, contrato_inicio: null, contrato_ate: null, ...p });

describe('o que fazer quando a pessoa escolhe ou muda (Termos de Serviço, item 3)', () => {
  it('no teste: a primeira cobrança é no fim do teste; "usar já" cobra hoje', () => {
    expect(decidir(estado({}), ESCOLHA_PADRAO, HOJE, AGORA)).toEqual({ acao: 'nova', vencimento: '2027-01-19', contrato: 'novo' });
    expect(decidir(estado({}), { ...ESCOLHA_PADRAO, plano: 'pro' }, HOJE, AGORA, true)).toEqual({ acao: 'nova', vencimento: HOJE, contrato: 'novo' });
    expect(decidir(estado({}), { ...ESCOLHA_PADRAO, prazo: 'mensal' }, HOJE, AGORA)).toMatchObject({ contrato: 'nenhum' });
    // mesma escolha de novo: nada muda
    const c = contr({ prazo: 'm24', valor_mes: 39.9 });
    expect(decidir(estado({ contratacao: c }), ESCOLHA_PADRAO, HOJE, AGORA)).toEqual({ acao: 'nada' });
    // teste acabou sem pagar: cobra hoje
    expect(decidir(estado({ teste_ate: T('2026-12-01') }), ESCOLHA_PADRAO, HOJE, AGORA)).toMatchObject({ vencimento: HOJE });
  });
  it('mês a mês: subir para o Pro cobra só a diferença dos dias que faltam', () => {
    const e = estado({ situacao: 'ativa', plano: 'basico', pago_ate: T('2027-01-05'), contratacao: contr({}) });
    const d = decidir(e, { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'cartao' }, HOJE, AGORA);
    expect(d).toEqual({ acao: 'diferenca', valor: 26.67, dias: 16, liberarJa: false }); // 50 × 16 ÷ 30
    // faltando 1 dia: diferença menor que R$ 5 libera já
    const e2 = { ...e, pago_ate: T('2026-12-21') };
    expect(decidir(e2, { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toMatchObject({ acao: 'diferenca', liberarJa: true });
    // descer para o Básico: a partir da próxima cobrança
    const ep = estado({ situacao: 'ativa', plano: 'pro', pago_ate: T('2027-01-05'), contratacao: contr({ plano: 'pro', valor_mes: 109.9 }) });
    expect(decidir(ep, { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toEqual({ acao: 'mudar_valor' });
    // outra forma ou entrar num contrato: na próxima cobrança
    expect(decidir(e, { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'pix' }, HOJE, AGORA)).toEqual({ acao: 'nova', vencimento: '2027-01-05', contrato: 'nenhum' });
    expect(decidir(e, { plano: 'basico', prazo: 'm12', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toEqual({ acao: 'nova', vencimento: '2027-01-05', contrato: 'novo' });
  });
  it('no contrato: sobe a qualquer hora; desce, muda o prazo ou renova só na reta final', () => {
    const c = contr({ prazo: 'm24', valor_mes: 39.9, contrato_inicio: T('2026-06-10'), contrato_ate: T('2028-06-10') });
    const e = estado({ situacao: 'ativa', plano: 'basico', pago_ate: T('2027-01-10'), meses_contrato: 24,
      contrato_inicio: T('2026-06-10'), contrato_ate: T('2028-06-10'), contratacao: c });
    expect(decidir(e, { plano: 'pro', prazo: 'm24', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toEqual({ acao: 'diferenca', valor: 35, dias: 21, liberarJa: false });
    expect(decidir(e, { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toMatchObject({ acao: 'recusar' });
    expect(decidir(e, { plano: 'basico', prazo: 'm24', extras: 0, forma: 'pix' }, HOJE, AGORA)).toEqual({ acao: 'nova', vencimento: '2027-01-10', contrato: 'herdar' });
    const ep = { ...e, plano: 'pro' as const, contratacao: { ...c, plano: 'pro' as const, valor_mes: 89.9 } };
    expect(decidir(ep, { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toMatchObject({ acao: 'recusar' });
    // reta final (até 30 dias do fim), parcelas em dia: a escolha vale a partir do fim do contrato
    const fim = { ...e, pago_ate: T('2028-06-10') };
    const hojeFim = '2028-05-20', agoraFim = Date.parse(T(hojeFim));
    expect(decidir(fim, { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, hojeFim, agoraFim)).toEqual({ acao: 'nova', vencimento: '2028-06-10', contrato: 'nenhum' });
    expect(decidir(fim, { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, hojeFim, agoraFim)).toEqual({ acao: 'nova', vencimento: '2028-06-10', contrato: 'novo' });
  });
  it('boleto à vista: o contrato já está pago; só sobe de plano (diferença) antes da reta final', () => {
    const c = contr({ tipo: 'avista', prazo: 'm12', forma: 'boleto', valor_mes: 47.41, contrato_inicio: T('2026-12-01'), contrato_ate: T('2027-12-01') });
    const e = estado({ situacao: 'ativa', plano: 'basico', pago_ate: T('2027-12-01'), meses_contrato: 12,
      contrato_inicio: T('2026-12-01'), contrato_ate: T('2027-12-01'), contratacao: c });
    const d = decidir(e, { plano: 'pro', prazo: 'm12', extras: 0, forma: 'boleto' }, HOJE, AGORA);
    expect(d).toMatchObject({ acao: 'diferenca', dias: 346 }); // (94,91 − 47,41) × 346 ÷ 30
    expect((d as { valor: number }).valor).toBe(547.83);
    expect(decidir(e, { plano: 'basico', prazo: 'm12', extras: 0, forma: 'cartao' }, HOJE, AGORA)).toMatchObject({ acao: 'recusar' });
  });
});
