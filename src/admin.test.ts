import { describe, expect, it } from 'vitest';
import {
  avisosDaConta, filtrarContas, fimDoDia, formInicial, grupoDaConta, maisUmMes, mudancaDoForm, planilhaDasContas, resumoDaMudanca,
  resumoDasContas, situacaoDaConta, valorDoPlano,
} from './admin';
import type { ContaAdmin, FazendaAdmin } from './nuvem/cliente';

const AGORA = Date.parse('2026-12-20T15:00:00Z'); // 12h em Brasília
const dias = (n: number) => new Date(AGORA + n * 86400000).toISOString();
let n = 0;
function conta(p: Partial<ContaAdmin>): ContaAdmin {
  n++;
  return {
    id: `id-${n}`, email: `conta${n}@e.com`, nome: null, criada_em: dias(-60), ultima_entrada: dias(-1), email_confirmado: true, entrada_por: ['email'],
    admin: false, termos: '2026-12-15', termos_em: dias(-60), assinatura: null, coberta_por: null, fazendas: [], pedidos_abertos: 0, ...p,
  };
}
function fazenda(p: Partial<FazendaAdmin>): FazendaAdmin {
  return { id: 'f1', nome: 'Santa Rita', papel: 'dono', pausado: false, plano: 'basico', usuarios_extras: 0, limite: 2, pessoas: 1, dono: 'dono@e.com', fotos_mes: 0, cota_foto: 0, registros: 10, ...p };
}

const pagandoPro = conta({
  email: 'pro@e.com', nome: 'José Antônio',
  assinatura: { situacao: 'ativa', plano: 'pro', pessoas_extras: 1, valor_mensal: 114.8, pago_ate: dias(20), renovacao_automatica: true, meses_contrato: 12, contrato_inicio: dias(-10), contrato_ate: dias(355) },
  fazendas: [fazenda({ id: 'f-pro', nome: 'Fazenda Boa Vista', plano: 'pro', usuarios_extras: 1, limite: 3, pessoas: 3, cota_foto: 150, fotos_mes: 12 })],
});
const pagandoBasico = conta({ assinatura: { situacao: 'ativa', plano: 'basico', pessoas_extras: 0, valor_mensal: 59.9, pago_ate: dias(3), renovacao_automatica: false, meses_contrato: 0 } });
const atrasada = conta({ assinatura: { situacao: 'ativa', plano: 'basico', pessoas_extras: 0, valor_mensal: 59.9, pago_ate: dias(-3), renovacao_automatica: true } });
const emTeste = conta({ criada_em: dias(-25), assinatura: { situacao: 'teste', teste_ate: dias(5) }, fazendas: [fazenda({ id: 'f-teste', nome: 'Chácara Moriá', plano: 'pro' })] });
const testeAcabou = conta({ assinatura: { situacao: 'teste', teste_ate: dias(-2) } });
const cortesia = conta({ assinatura: { situacao: 'cortesia' }, fazendas: [fazenda({ id: 'f-cortesia', usuarios_extras: 3, limite: 5, pessoas: 5 })] });
const encerrada = conta({ assinatura: { situacao: 'encerrada', plano: 'pro' } });
const vaqueiro = conta({ assinatura: { situacao: 'teste', teste_ate: dias(10) }, coberta_por: 'Fazenda Boa Vista', fazendas: [fazenda({ id: 'f-pro', nome: 'Fazenda Boa Vista', papel: 'vaqueiro', plano: 'pro', limite: 3, pessoas: 3 })] });
const semAceite = conta({ criada_em: dias(-2), termos: null, email_confirmado: false });
const TODAS = [pagandoPro, pagandoBasico, atrasada, emTeste, testeAcabou, cortesia, encerrada, vaqueiro, semAceite];

describe('grupo e situação de cada conta', () => {
  it('cada conta cai no grupo certo', () => {
    expect(TODAS.map((c) => grupoDaConta(c, AGORA))).toEqual(['pagando', 'pagando', 'atrasada', 'teste', 'teste_acabou', 'cortesia', 'encerrada', 'equipe', 'sem_assinatura']);
  });

  it('pagando: plano, pessoas a mais, valor, vencimento, contrato e renovação', () => {
    const s = situacaoDaConta(pagandoPro, AGORA);
    expect(s).toMatchObject({ nivel: 'bom', titulo: 'Pro + 1 pessoa · R$ 114,80/mês' });
    expect(s.detalhe).toContain('Pago até 09/01/2027');
    expect(s.detalhe).toContain('contrato de 12 meses');
    expect(s.detalhe).toContain('renova sozinha');
    expect(situacaoDaConta(pagandoBasico, AGORA).detalhe).toContain('não renova');
  });

  it('teste: dias que faltam (atenção na última semana), acabou, atrasada, equipe e sem aceite', () => {
    expect(situacaoDaConta(emTeste, AGORA)).toMatchObject({ nivel: 'atencao', titulo: 'Teste grátis: faltam 5 dias', detalhe: 'Vai até 25/12/2026' });
    expect(situacaoDaConta(testeAcabou, AGORA)).toMatchObject({ nivel: 'ruim', titulo: 'Teste grátis acabou' });
    expect(situacaoDaConta(atrasada, AGORA)).toMatchObject({ nivel: 'ruim', titulo: 'Básico · pagamento atrasado' });
    expect(situacaoDaConta(atrasada, AGORA).detalhe).toContain('há 3 dias');
    expect(situacaoDaConta(vaqueiro, AGORA).titulo).toBe('Equipe da fazenda Fazenda Boa Vista');
    expect(situacaoDaConta(semAceite, AGORA).titulo).toBe('Ainda não aceitou os termos');
    expect(situacaoDaConta(encerrada, AGORA)).toMatchObject({ nivel: 'ruim', detalhe: 'Era Pro' });
  });
});

describe('avisos de cada conta', () => {
  it('fazenda no Pro (com IA) sem pagar', () => {
    expect(avisosDaConta(emTeste, AGORA)).toContain('A fazenda Chácara Moriá está no Pro (com IA) sem assinatura paga.');
  });

  it('plano e vagas da fazenda diferentes do que a conta paga', () => {
    const c = conta({ ...pagandoBasico, fazendas: [fazenda({ plano: 'pro', usuarios_extras: 2, limite: 4, pessoas: 2 })] });
    const a = avisosDaConta(c, AGORA);
    expect(a).toContain('A fazenda Santa Rita está no Pro, mas a assinatura é Básico.');
    expect(a).toContain('A fazenda Santa Rita tem 2 vaga(s) a mais; a assinatura paga 0.');
    expect(avisosDaConta(pagandoPro, AGORA)).toEqual([]);
  });

  it('cortesia antiga (sem plano) não acusa diferença; gente pausada, e-mail sem confirmar e pedidos aparecem', () => {
    expect(avisosDaConta(cortesia, AGORA)).toEqual([]);
    const cheia = conta({ ...cortesia, fazendas: [fazenda({ limite: 2, pessoas: 4 })], pedidos_abertos: 2 });
    expect(avisosDaConta(cheia, AGORA)).toEqual(['Fazenda Santa Rita: 2 pessoa(s) pausada(s) por falta de vaga.', '2 pedido(s) de dados ou de assinatura em aberto.']);
    expect(avisosDaConta(semAceite, AGORA)).toEqual(['E-mail ainda não confirmado.']);
    expect(avisosDaConta(conta({ fazendas: [fazenda({ papel: 'vaqueiro', pausado: true })] }), AGORA)).toEqual(['Está pausado na fazenda Santa Rita (equipe passou do limite do plano).']);
  });
});

describe('resumo, filtro e busca', () => {
  it('resumo do topo: quantas em cada grupo, receita do mês e fazendas sem repetir', () => {
    const r = resumoDasContas(TODAS, AGORA);
    expect(r.total).toBe(9);
    expect(r.porGrupo).toEqual({ pagando: 2, atrasada: 1, teste: 1, teste_acabou: 1, cortesia: 1, encerrada: 1, equipe: 1, sem_assinatura: 1 });
    expect([r.pagandoPro, r.pagandoBasico]).toEqual([1, 1]);
    expect(r.receitaMes).toBe(174.7); // a atrasada não entra
    expect(r.testeAcabaEm7).toBe(1);
    expect(r.novas30).toBe(2);
    expect([r.fazendas, r.fazendasPro]).toEqual([3, 2]); // Boa Vista aparece no dono e no vaqueiro: conta uma vez
  });

  it('filtra pelo grupo e procura no e-mail, no nome e na fazenda, sem ligar para acento', () => {
    expect(filtrarContas(TODAS, 'pagando', '', AGORA)).toEqual([pagandoPro, pagandoBasico]);
    expect(filtrarContas(TODAS, 'todas', 'moria', AGORA)).toEqual([emTeste]);
    expect(filtrarContas(TODAS, 'todas', 'jose antonio', AGORA)).toEqual([pagandoPro]);
    expect(filtrarContas(TODAS, 'todas', 'boa vista', AGORA)).toEqual([pagandoPro, vaqueiro]);
    expect(filtrarContas(TODAS, 'equipe', 'boa vista', AGORA)).toEqual([vaqueiro]);
    expect(filtrarContas(TODAS, 'todas', 'pro@e', AGORA)).toEqual([pagandoPro]);
    expect(filtrarContas(TODAS, 'todas', 'ninguém', AGORA)).toEqual([]);
  });
});

describe('mudar o plano', () => {
  it('preço da tabela por plano, prazo e pessoas a mais', () => {
    expect(valorDoPlano('basico', 'mensal', 0)).toBe(59.9);
    expect(valorDoPlano('pro', 'm12', 1)).toBe(114.8);
    expect(valorDoPlano('pro', 'm24', 2)).toBe(119.7);
  });

  it('um mês depois respeita o fim do mês', () => {
    expect(maisUmMes(AGORA)).toBe('2027-01-20');
    expect(maisUmMes(Date.parse('2027-01-31T15:00:00Z'))).toBe('2027-02-28');
  });

  it('o formulário vem com o que a conta tem hoje', () => {
    expect(formInicial(pagandoPro, AGORA)).toMatchObject({ situacao: 'ativa', plano: 'pro', prazo: 'm12', extras: 1, pagoAte: '2027-01-09', renovacao: true, aplicarFazendas: true });
    // em teste: pago até daqui a um mês, teste até a data que já tem, plano da fazenda
    expect(formInicial(emTeste, AGORA)).toMatchObject({ situacao: 'teste', plano: 'pro', prazo: 'mensal', pagoAte: '2027-01-20', testeAte: '2026-12-25', renovacao: true });
    // sem assinatura: o mais comum é passar a pagar
    expect(formInicial(semAceite, AGORA)).toMatchObject({ situacao: 'ativa', plano: 'basico', extras: 0 });
  });

  it('pagando com contrato: valor da tabela, preço mês a mês para o custo de saída e o dia inteiro do vencimento', () => {
    const m = mudancaDoForm('u1', { situacao: 'ativa', plano: 'pro', prazo: 'm12', extras: 1, pagoAte: '2027-01-20', testeAte: '2027-01-01', renovacao: true, aplicarFazendas: true }, null);
    expect(m).toEqual({ usuario: 'u1', situacao: 'ativa', plano: 'pro', extras: 1, valor: 114.8, pagoAte: '2027-01-20T23:59:59-03:00', renovacao: true, testeAte: null, meses: 12, valorSemContrato: 124.8, aplicarFazendas: true });
    expect(mudancaDoForm('u1', { situacao: 'ativa', plano: 'basico', prazo: 'mensal', extras: 0, pagoAte: '2027-01-20', testeAte: '', renovacao: false, aplicarFazendas: false }, 50).valor).toBe(50);
  });

  it('teste, cortesia e encerrada levam só o que importa', () => {
    const base = { plano: 'pro' as const, prazo: 'm24' as const, extras: 2, pagoAte: '2027-01-20', testeAte: '2027-01-10', renovacao: true, aplicarFazendas: true };
    expect(mudancaDoForm('u', { ...base, situacao: 'teste' }, 99)).toMatchObject({ plano: null, extras: 0, valor: null, pagoAte: null, renovacao: false, testeAte: fimDoDia('2027-01-10'), meses: 0, valorSemContrato: null });
    expect(mudancaDoForm('u', { ...base, situacao: 'cortesia' }, 99)).toMatchObject({ plano: 'pro', extras: 2, valor: null, pagoAte: null, meses: 0 });
    expect(mudancaDoForm('u', { ...base, situacao: 'encerrada' }, 99)).toMatchObject({ plano: 'pro', extras: 0, valor: null, meses: 0 });
  });

  it('a frase de conferência diz o que muda na assinatura, nas fazendas e quem fica pausado', () => {
    const m = mudancaDoForm('u', { situacao: 'ativa', plano: 'pro', prazo: 'mensal', extras: 0, pagoAte: '2027-01-20', testeAte: '', renovacao: true, aplicarFazendas: true }, null);
    expect(resumoDaMudanca(m, 'ze@e.com', [fazenda({ nome: 'Santa Rita', pessoas: 2 })]))
      .toBe('ze@e.com: pagando o Pro, R$ 109,90 por mês, mês a mês, pago até 20/01/2027, renova sozinha. A fazenda Santa Rita fica no Pro.');
    const e = mudancaDoForm('u', { situacao: 'encerrada', plano: 'pro', prazo: 'mensal', extras: 1, pagoAte: '', testeAte: '', renovacao: false, aplicarFazendas: true }, null);
    const duas = [fazenda({ nome: 'Boa Vista', pessoas: 3 }), fazenda({ nome: 'Ipê', pessoas: 5 })];
    expect(resumoDaMudanca(e, 'ze@e.com', duas))
      .toBe('ze@e.com: assinatura encerrada. As fazendas Boa Vista e Ipê ficam no Básico, sem pessoas a mais. 4 pessoas da equipe passam do limite e ficam pausadas até liberar vaga.');
    expect(resumoDaMudanca({ ...e, aplicarFazendas: false }, 'ze@e.com', duas)).toBe('ze@e.com: assinatura encerrada.');
    const c = mudancaDoForm('u', { situacao: 'cortesia', plano: 'basico', prazo: 'mensal', extras: 1, pagoAte: '', testeAte: '', renovacao: false, aplicarFazendas: true }, null);
    expect(resumoDaMudanca(c, 'ze@e.com', [fazenda({ nome: 'Ipê', pessoas: 4 })])).toContain('1 pessoa da equipe passa do limite e fica pausada');
  });
});

describe('planilha', () => {
  it('aba das contas e aba das fazendas (sem repetir), com datas de verdade no Excel', () => {
    const [contas, fazendas] = planilhaDasContas([pagandoPro, vaqueiro, emTeste], AGORA);
    expect(contas.linhas).toHaveLength(3);
    const linhaPro = contas.linhas[0];
    expect(linhaPro.slice(0, 7)).toEqual(['pro@e.com', 'José Antônio', 'Pagando', 'Pro', 'contrato de 12 meses', 1, 114.8]);
    expect(linhaPro[7]).toEqual({ data: '2027-01-09' });
    expect(contas.linhas[2][8]).toEqual({ data: '2026-12-25' }); // teste até
    expect(fazendas.linhas.map((l) => l[0])).toEqual(['Chácara Moriá', 'Fazenda Boa Vista']);
    expect(contas.cabecalho).toHaveLength(linhaPro.length);
    expect(fazendas.cabecalho).toHaveLength(fazendas.linhas[0].length);
  });
});
