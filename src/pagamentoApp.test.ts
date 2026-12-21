// Cobrança pela Asaas no app: o resumo antes de confirmar, os avisos, a tela do começo do teste, as máscaras dos campos
// e a trava de só ver e baixar (src/bloqueio.ts). Quem decide de verdade é o servidor; aqui confere o que a TELA mostra.
import { describe, expect, it } from 'vitest';
import {
  avisoDaAssinatura, escolhaInicial, formaEmPalavras, mascaraCartao, mascaraCelular, mascaraCep, mascaraDocumento, mascaraValidade,
  planoDepoisDoTeste, precisaCadastrarPagamento, previaDaEscolha, reais, situacaoDaCobranca,
} from './assinatura';
import { assinaturaValeAgora, estaParada } from './bloqueio';
import { conferirCartao, conferirDados } from './components/Pagamento';
import { faltaPro } from './components/OfertaPro';
import type { AssinaturaServidor, ContratacaoServidor } from './nuvem/cliente';

const DIA = 86400000;
// 21/12/2026 10:00 em Brasília (13:00 UTC)
const AGORA = Date.parse('2026-12-21T13:00:00Z');
const daqui = (dias: number) => new Date(AGORA + dias * DIA).toISOString();
const base = { agora: new Date(AGORA).toISOString() };
const contratacao = (x: Partial<ContratacaoServidor> = {}): ContratacaoServidor => ({
  tipo: 'assinatura', plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao', valor: 39.9, valor_mes: 39.9, valor_sem_contrato: 59.9,
  primeiro_vencimento: '2027-01-20', contrato_inicio: null, contrato_ate: null, ...x,
});
const teste = (x: Partial<AssinaturaServidor> = {}): AssinaturaServidor => ({ ...base, situacao: 'teste', teste_ate: daqui(30), pagamento_configurado_em: null, ...x });

describe('começo do teste grátis', () => {
  it('pede a forma de pagamento só para quem está no teste, sem cadastro e sem ser da equipe de outra fazenda', () => {
    expect(precisaCadastrarPagamento(teste(), AGORA)).toBe(true);
    expect(precisaCadastrarPagamento(teste({ pagamento_configurado_em: daqui(-1) }), AGORA)).toBe(false);
    expect(precisaCadastrarPagamento(teste({ coberta_por: 'Fazenda Boa Vista' }), AGORA)).toBe(false);
    expect(precisaCadastrarPagamento(teste({ teste_ate: daqui(-1) }), AGORA)).toBe(false);
    expect(precisaCadastrarPagamento({ ...base, situacao: 'cortesia' }, AGORA)).toBe(false);
    expect(precisaCadastrarPagamento(null, AGORA)).toBe(false);
  });
  it('servidor ainda sem a cobrança (migração 18 não rodou, sem o campo): não pede nada', () => {
    const semCampo: AssinaturaServidor = { ...base, situacao: 'teste', teste_ate: daqui(30) };
    expect(precisaCadastrarPagamento(semCampo, AGORA)).toBe(false);
  });
  it('já vem marcado o Básico de 24 meses no cartão; depois, o que ficou escolhido', () => {
    expect(escolhaInicial(teste())).toEqual({ plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' });
    expect(escolhaInicial(null, { plano: 'pro' })).toEqual({ plano: 'pro', prazo: 'm24', extras: 0, forma: 'cartao' });
    expect(escolhaInicial(teste({ plano_escolhido: 'pro', prazo_escolhido: 'm12', forma_pagamento: 'pix' }))).toEqual({ plano: 'pro', prazo: 'm12', extras: 0, forma: 'pix' });
    expect(escolhaInicial(teste({ contratacao: contratacao({ forma: 'boleto', prazo: 'mensal' }) }), { plano: 'pro' }))
      .toEqual({ plano: 'pro', prazo: 'mensal', extras: 0, forma: 'boleto' });
  });
  it('o resumo diz que hoje é R$ 0,00 e quando vem a primeira cobrança', () => {
    const p = previaDaEscolha(teste(), escolhaInicial(teste()), AGORA);
    expect(p.pode).toBe(true);
    expect(p.hoje).toBe(0);
    expect(p.primeira).toBe('2027-01-20');
    expect(p.linhas[0]).toBe('Hoje: R$ 0,00. Nada é cobrado no teste grátis. Primeira cobrança em 20/01/2027: R$ 39,90.');
    expect(p.linhas.join(' ')).toContain('Avisamos 7 dias antes da primeira cobrança');
    expect(p.linhas.join(' ')).toContain('Contrato de 24 meses');
  });
  it('boleto no contrato: um boleto só com os meses todos, com 5% de desconto', () => {
    const p = previaDaEscolha(teste(), { plano: 'basico', prazo: 'm24', extras: 0, forma: 'boleto' }, AGORA);
    expect(p.linhas[0]).toContain(reais(909.84));
    expect(p.linhas.join(' ')).toContain('Um boleto só de R$ 909,84 com os 24 meses (R$ 37,91 por mês).');
    expect(p.linhas.join(' ')).toContain('5% do boleto');
  });
  it('começar o Pro já no teste cobra hoje', () => {
    const p = previaDaEscolha(teste(), { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'pix' }, AGORA, true);
    expect(p.hoje).toBe(104.41);
    expect(p.linhas[0]).toBe('Hoje: R$ 104,41 no Pix.');
  });
  it('mesma escolha já cadastrada: nada muda (só dá para confirmar com cartão novo)', () => {
    const a = teste({ pagamento_configurado_em: daqui(-2), pela_asaas: true, cartao_final: '1111', contratacao: contratacao() });
    expect(previaDaEscolha(a, escolhaInicial(a), AGORA).pode).toBe(false);
    const troca = previaDaEscolha(a, escolhaInicial(a), AGORA, false, true);
    expect(troca.pode).toBe(true);
    expect(troca.linhas[0]).toContain('Só troca o cartão');
  });
});

describe('mudar de plano com a assinatura ativa', () => {
  const ativa = (x: Partial<AssinaturaServidor> = {}): AssinaturaServidor => ({
    ...base, situacao: 'ativa', plano: 'basico', valor_mensal: 59.9, pago_ate: daqui(15), renovacao_automatica: true, pela_asaas: true,
    contratacao: contratacao({ prazo: 'mensal', valor: 59.9, valor_mes: 59.9, valor_sem_contrato: null }), ...x,
  });
  it('subir para o Pro cobra só a diferença dos dias que faltam', () => {
    const p = previaDaEscolha(ativa(), { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'cartao' }, AGORA);
    expect(p.acao).toBe('diferenca');
    expect(p.hoje).toBe(25);
    expect(p.linhas[0]).toBe('Hoje: R$ 25,00, a diferença dos 15 dias que faltam do período já pago.');
  });
  it('descer para o Básico vale na próxima cobrança, sem cobrar hoje', () => {
    const p = previaDaEscolha(ativa({ plano: 'pro', contratacao: contratacao({ plano: 'pro', prazo: 'mensal', valor_mes: 109.9 }) }),
      { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, AGORA);
    expect(p.acao).toBe('mudar_valor');
    expect(p.hoje).toBe(0);
  });
  it('no meio do contrato, o servidor recusa trocar o prazo, e a tela diz por quê', () => {
    const a = ativa({ meses_contrato: 24, contrato_inicio: daqui(-100), contrato_ate: daqui(630), contratacao: contratacao() });
    const p = previaDaEscolha(a, { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, AGORA);
    expect(p.pode).toBe(false);
    expect(p.motivo).toContain('Dá para mudar o prazo nos 30 dias antes do fim');
  });
});

describe('avisos com a cobrança pela Asaas', () => {
  const configurado = (dias: number) => teste({ teste_ate: daqui(dias), pagamento_configurado_em: daqui(-20), pela_asaas: true, cartao_final: '4242', cartao_bandeira: 'Visa',
    contratacao: contratacao() });
  it('7 dias antes do fim do teste diz o plano que começa, o valor e a forma', () => {
    const a = avisoDaAssinatura(configurado(7), AGORA)!;
    expect(a.tipo).toBe('fim_teste');
    expect(a.texto).toBe('Nesse dia começa o plano Básico de 24 meses: R$ 39,90 por mês, no cartão Visa final 4242. Para mudar o plano ou cancelar sem custo, toque aqui antes dessa data.');
    expect(planoDepoisDoTeste(configurado(7))).toContain('no cartão Visa final 4242');
  });
  it('depois do fim, enquanto o primeiro pagamento não entra, avisa a folga de 10 dias', () => {
    const a = avisoDaAssinatura(configurado(-3), AGORA)!;
    expect(a.titulo).toBe('O primeiro pagamento ainda não entrou');
    expect(a.texto).toContain('Pague em até 10 dias');
  });
  it('forma de pagamento em palavras', () => {
    expect(formaEmPalavras(configurado(10))).toBe('Cartão Visa final 4242');
    expect(formaEmPalavras(teste({ contratacao: contratacao({ forma: 'pix' }), pix_automatico: 'ACTIVE' }))).toContain('autorizado no seu banco');
    expect(formaEmPalavras(teste({ contratacao: contratacao({ forma: 'boleto', tipo: 'avista' }) }))).toContain('contrato inteiro num boleto só');
  });
  it('situação de cada cobrança em português', () => {
    expect(situacaoDaCobranca({ situacao: 'RECEIVED', vencimento: '2026-12-01' }, AGORA)).toEqual({ texto: 'Paga', nivel: 'bom' });
    expect(situacaoDaCobranca({ situacao: 'OVERDUE', vencimento: '2026-12-10' }, AGORA).texto).toBe('Vencida');
    expect(situacaoDaCobranca({ situacao: 'PENDING', vencimento: '2026-12-21' }, AGORA).texto).toBe('Vence hoje');
    expect(situacaoDaCobranca({ situacao: 'PENDING', vencimento: '2027-01-20' }, AGORA).texto).toBe('Vence em 20/01/2027');
    expect(situacaoDaCobranca({ situacao: 'REFUNDED', vencimento: '2026-12-01' }, AGORA).texto).toBe('Devolvida');
  });
});

describe('campos do pagamento', () => {
  it('máscaras', () => {
    expect(mascaraCartao('4111111111111111')).toBe('4111 1111 1111 1111');
    expect(mascaraValidade('1229')).toBe('12/29');
    expect(mascaraValidade('122029')).toBe('12/2029');
    expect(mascaraDocumento('52998224725')).toBe('529.982.247-25');
    expect(mascaraDocumento('11222333000181')).toBe('11.222.333/0001-81');
    expect(mascaraCelular('63984484457')).toBe('(63) 98448-4457');
    expect(mascaraCep('77001000')).toBe('77001-000');
  });
  it('confere os dados antes de mandar (mesma conferência da função)', () => {
    const ok = { nome: 'Luiz da Silva', documento: '529.982.247-25', celular: '(63) 98448-4457', cep: '77001-000', numero: '12' };
    expect(conferirDados(ok, true)).toEqual({ ok: { nome: 'Luiz da Silva', documento: '52998224725', celular: '63984484457', cep: '77001000', numero: '12' } });
    expect(conferirDados({ ...ok, nome: 'Luiz' }, false)).toEqual({ erro: 'Escreva o nome completo de quem paga.' });
    expect(conferirDados({ ...ok, documento: '111.111.111-11' }, false)).toHaveProperty('erro');
    expect(conferirDados({ ...ok, cep: '', numero: '' }, true)).toEqual({ erro: 'Para o cartão, preencha o CEP e o número do endereço do dono do cartão.' });
    expect(conferirDados({ ...ok, cep: '', numero: '' }, false)).toHaveProperty('ok');
    const c = { numero: '4111 1111 1111 1111', validade: '12/29', cvv: '123', nome: 'LUIZ DA SILVA' };
    expect(conferirCartao(c, '2026-12-21')).toEqual({ ok: { numero: '4111111111111111', validade: '12/29', cvv: '123', nome: 'LUIZ DA SILVA' } });
    expect(conferirCartao({ ...c, numero: '4111 1111 1111 1112' }, '2026-12-21')).toEqual({ erro: 'Confira o número do cartão.' });
    expect(conferirCartao({ ...c, validade: '11/26' }, '2026-12-21')).toHaveProperty('erro');
  });
  it('reconhece a recusa do servidor por falta do Pro (para oferecer o Pro)', () => {
    expect(faltaPro('A leitura por foto é do plano Pro. Digite os valores ou peça ao dono para mudar de plano.')).toBe(true);
    expect(faltaPro('O BoiForteApp Consultor é do plano Pro. Peça ao dono da fazenda para mudar de plano.')).toBe(true);
    expect(faltaPro('A assinatura desta fazenda está parada. O Consultor volta quando ela for regularizada.')).toBe(true);
    expect(faltaPro('Sem internet agora.')).toBe(false);
  });
});

describe('trava de só ver e baixar', () => {
  const ativa = (x: Partial<AssinaturaServidor> = {}): AssinaturaServidor => ({ ...base, situacao: 'ativa', plano: 'basico', pago_ate: daqui(5), vale: true, vai_cobrar: true, ...x });
  it('mesma regra do servidor: folga de 10 dias só com cobrança a caminho', () => {
    expect(assinaturaValeAgora(ativa({ pago_ate: daqui(-9) }), AGORA)).toBe(true);
    expect(assinaturaValeAgora(ativa({ pago_ate: daqui(-11) }), AGORA)).toBe(false);
    expect(assinaturaValeAgora(ativa({ pago_ate: daqui(-1), vai_cobrar: false }), AGORA)).toBe(false);
    expect(assinaturaValeAgora(teste({ teste_ate: daqui(-1) }), AGORA)).toBe(false);
    expect(assinaturaValeAgora(teste({ teste_ate: daqui(-5), pela_asaas: true }), AGORA)).toBe(true);
    expect(assinaturaValeAgora({ ...base, situacao: 'cortesia' }, AGORA)).toBe(true);
    expect(assinaturaValeAgora({ ...base, situacao: 'encerrada' }, AGORA)).toBe(false);
  });
  it('dono: trava pelo servidor ou pelo relógio; equipe: pelo que o servidor disse da fazenda', () => {
    const dono = { id: 'f1', papel: 'dono' };
    const equipe = { id: 'f1', papel: 'vaqueiro' };
    expect(estaParada(ativa(), dono, AGORA)).toBe(false);
    expect(estaParada(ativa({ fazendas_paradas: ['f1'] }), dono, AGORA)).toBe(true);
    expect(estaParada(ativa({ pago_ate: daqui(-20) }), dono, AGORA)).toBe(true); // o período acabou sem internet
    expect(estaParada(ativa({ pago_ate: daqui(-20), vale: false }), dono, AGORA)).toBe(false); // outro dono paga a fazenda
    expect(estaParada(teste({ teste_ate: daqui(-20), fazendas_paradas: [] }), equipe, AGORA)).toBe(false);
    expect(estaParada(teste({ fazendas_paradas: ['f1'] }), equipe, AGORA)).toBe(true);
  });
  it('sem fazenda na nuvem vale a assinatura da própria pessoa (ou a da fazenda que a cobre)', () => {
    expect(estaParada(teste({ teste_ate: daqui(-1) }), null, AGORA)).toBe(true);
    expect(estaParada(teste({ teste_ate: daqui(-1), coberta_por: 'Fazenda X' }), null, AGORA)).toBe(false);
    expect(estaParada(null, null, AGORA)).toBe(false);
    expect(estaParada({ ...base }, null, AGORA)).toBe(false);
  });
});
