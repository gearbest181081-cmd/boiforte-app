// Função "pagamento" de ponta a ponta: o núcleo (_shared/pagamento.ts) com uma Asaas de mentira e o banco de teste
// (todas as migrações). Confere o teste grátis com cartão, o boleto à vista do contrato inteiro, o Pix, o aviso da
// Asaas (repetido, falso), subir para o Pro, cancelar, desistir, a tarefa diária e que o número do cartão não fica.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { VERSAO_LEGAL } from '../legal/documentos';
import { acaoDoApp, ASAAS_SANDBOX, avisoDaAsaas, clienteAsaas, tarefaDiaria, type Buscar, type Dependencias } from '../../supabase/functions/_shared/pagamento';
import { somarDias } from '../../supabase/functions/_shared/cobranca';
// @ts-expect-error script em JS puro
import { arquivoUnico } from '../../scripts/funcaoUnica.mjs';
import { transform } from 'esbuild';

type J = Record<string, any>;

let contador = 0; // os códigos da Asaas não se repetem entre os testes (o banco é o mesmo)
/** Asaas de mentira: guarda clientes, assinaturas e cobranças em memória, como a API v3 responde. */
function asaasDeMentira(hoje: () => string) {
  const clientes = new Map<string, J>(), assinaturas = new Map<string, J>(), cobrancas = new Map<string, J>(), tokens = new Map<string, J>();
  const chamadas: { metodo: string; caminho: string; corpo?: J }[] = [];
  const novo = (p: string) => `${p}_${String(++contador).padStart(6, '0')}`;
  const cartaoRecusado = (token?: string) => !!token && tokens.get(token)?.recusa;
  function novaCobranca(d: J): J {
    const id = novo('pay');
    const cartao = d.billingType === 'CREDIT_CARD';
    const paga = cartao && d.dueDate <= hoje() && !cartaoRecusado(d.creditCardToken);
    const c = { object: 'payment', id, customer: d.customer, subscription: d.subscription ?? null, value: d.value, netValue: d.value, billingType: d.billingType,
      dueDate: d.dueDate, status: paga ? 'CONFIRMED' : 'PENDING', confirmedDate: paga ? hoje() : null, deleted: false, description: d.description,
      invoiceUrl: `https://sandbox.asaas.com/i/${id}`, bankSlipUrl: d.billingType === 'BOLETO' ? `https://sandbox.asaas.com/b/pdf/${id}` : null,
      externalReference: d.externalReference ?? null, creditCardToken: d.creditCardToken };
    cobrancas.set(id, c);
    return c;
  }
  const buscar: Buscar = async (url, init) => {
    const caminho = url.slice(ASAAS_SANDBOX.length);
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    chamadas.push({ metodo: init.method, caminho, corpo });
    const ok = (j: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(j) });
    const erro = (status: number, description: string) => ({ ok: false, status, text: async () => JSON.stringify({ errors: [{ code: 'invalid', description }] }) });
    if (init.headers.access_token !== '$aact_hmlg_teste' || !init.headers['User-Agent']) return erro(401, '');
    const [, a, b, c] = caminho.split('?')[0].split('/');
    const m = init.method;
    if (a === 'customers') {
      if (m === 'POST') { const x = { id: novo('cus'), ...corpo }; clientes.set(x.id, x); return ok(x); }
      const x = clientes.get(b); if (!x) return erro(404, '');
      if (m === 'PUT') Object.assign(x, corpo);
      return ok(x);
    }
    if (a === 'creditCard') {
      if (!clientes.has(corpo.customer)) return erro(400, 'Cliente inexistente.');
      if (corpo.creditCard.number === '4000000000000010') return erro(400, 'Cartão de crédito inválido.');
      const t = 'tok_' + novo('k');
      tokens.set(t, { cliente: corpo.customer, recusa: corpo.creditCard.number === '5105105105105100' });
      return ok({ creditCardNumber: corpo.creditCard.number.slice(-4), creditCardBrand: 'VISA', creditCardToken: t });
    }
    if (a === 'subscriptions') {
      if (m === 'POST' && !b) {
        if (corpo.billingType === 'CREDIT_CARD' && (!corpo.creditCardToken || tokens.get(corpo.creditCardToken)?.cliente !== corpo.customer)) return erro(400, 'Cartão inválido.');
        if (corpo.billingType === 'CREDIT_CARD' && cartaoRecusado(corpo.creditCardToken) && corpo.nextDueDate > hoje()) return erro(400, 'Transação não autorizada.');
        const s = { object: 'subscription', id: novo('sub'), status: 'ACTIVE', deleted: false, ...corpo };
        assinaturas.set(s.id, s);
        novaCobranca({ ...corpo, subscription: s.id, dueDate: corpo.nextDueDate });
        return ok(s);
      }
      const s = assinaturas.get(b); if (!s) return erro(404, '');
      if (m === 'GET' && c === 'payments') return ok({ data: [...cobrancas.values()].filter((x) => x.subscription === b && !x.deleted) });
      if (m === 'GET') return ok(s);
      if (m === 'PUT') {
        Object.assign(s, corpo);
        if (corpo.updatePendingPayments) for (const x of cobrancas.values()) if (x.subscription === b && x.status === 'PENDING') x.value = corpo.value ?? x.value;
        return ok(s);
      }
      if (m === 'DELETE') {
        s.deleted = true; s.status = 'INACTIVE';
        for (const x of cobrancas.values()) if (x.subscription === b && ['PENDING', 'OVERDUE'].includes(x.status)) x.deleted = true;
        return ok({ deleted: true, id: b });
      }
      if (m === 'POST' && c === 'updateCreditCard') {
        // como a Asaas de verdade respondeu no sandbox: só com o token, nada muda; com o cartão, troca
        if (corpo.creditCard?.number && corpo.creditCardHolderInfo?.postalCode && corpo.remoteIp) {
          s.creditCardToken = `tok_troca_${corpo.creditCard.number.slice(-4)}`;
          s.creditCard = { creditCardNumber: corpo.creditCard.number.slice(-4), creditCardBrand: 'VISA' };
        }
        return ok(s);
      }
    }
    if (a === 'payments') {
      if (m === 'POST' && !b) return ok(novaCobranca(corpo));
      const x = cobrancas.get(b); if (!x) return erro(404, '');
      if (m === 'GET' && !c) return ok(x);
      if (m === 'DELETE') { if (x.status !== 'PENDING' && x.status !== 'OVERDUE') return erro(400, 'Só cobranças em aberto.'); x.deleted = true; return ok({ deleted: true }); }
      if (c === 'payWithCreditCard') { if (cartaoRecusado(corpo.creditCardToken)) return erro(400, 'Transação não autorizada.'); x.status = 'CONFIRMED'; x.confirmedDate = hoje(); return ok(x); }
      if (c === 'refund') { x.status = 'REFUNDED'; return ok(x); }
      if (c === 'bankSlip') return ok({ requestUrl: `https://sandbox.asaas.com/refund/${b}` });
      if (c === 'pixQrCode') return ok({ payload: '00020126580014br.gov.bcb.pix' + b, encodedImage: 'iVBORw0KGgo=' });
      if (c === 'identificationField') return ok({ identificationField: '34191.79001 01043.510047 91020.150008 1 ' + b });
    }
    return erro(404, '');
  };
  /** A Asaas confirma o pagamento e manda o aviso. */
  const pagar = (id: string, status = 'RECEIVED') => { const x = cobrancas.get(id)!; x.status = status; x.paymentDate = hoje(); return x; };
  return { buscar, clientes, assinaturas, cobrancas, tokens, chamadas, pagar };
}

let s: Servidor;
let hoje = '';
let fake: ReturnType<typeof asaasDeMentira>;
let d: Dependencias;
let argsRpc: string[] = [];
let emails: { para: string; assunto: string; texto: string }[] = [];
const q = async <T,>(sql: string, p: unknown[] = []) => (await s.pg.query<T>(sql, p)).rows;

beforeAll(async () => {
  s = await subirServidor();
  hoje = (await q<{ d: string }>(`select to_char(bf_privado.hoje(), 'YYYY-MM-DD') d`))[0].d;
}, 60_000);
beforeEach(() => {
  fake = asaasDeMentira(() => hoje);
  argsRpc = [];
  emails = [];
  d = {
    asaas: clienteAsaas({ chave: '$aact_hmlg_teste', base: ASAAS_SANDBOX, agente: 'BoiForteApp/teste', buscar: fake.buscar }),
    rpc: async (nome, args) => {
      argsRpc.push(JSON.stringify(args));
      const chaves = Object.keys(args);
      const vals = chaves.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
      const r = await s.pg.query<{ r: unknown }>(`select public.${nome}(${chaves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, vals);
      return r.rows[0].r;
    },
    ip: '200.150.10.20',
    avisar: async (para, assunto, texto) => { emails.push({ para, assunto, texto }); },
  };
});

async function contaEmTeste(email: string) {
  const u = await s.novoUsuario(email, { semAceite: true });
  await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
  return u;
}
const DADOS = { nome: 'Luiz Pecuarista', documento: '529.982.247-25', celular: '(63) 98448-4457', cep: '77001-000', numero: '120' };
const CARTAO = { numero: '4111 1111 1111 1111', validade: '12/30', cvv: '123', nome: 'LUIZ PECUARISTA' };
const minha = (u: string) => s.rpc<J>(u, 'minha_assinatura', {});
const fimDoTeste = async (u: string) => (await q<{ d: string }>(`select to_char((teste_ate at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') d from public.assinaturas where usuario_id = $1`, [u]))[0].d;
const aviso = (evento: string, payment: J) => avisoDaAsaas(d, { id: 'evt_' + Math.random().toString(36).slice(2), event: evento, dateCreated: hoje, payment });

describe('teste grátis com cartão cadastrado (Básico de 24 meses já marcado)', () => {
  it('cadastra o cartão, não cobra nada agora e marca a primeira cobrança para o fim do teste', async () => {
    const u = await contaEmTeste('gate@e');
    const r = await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO });
    const fim = await fimDoTeste(u);
    expect(r.mensagem).toMatch(/Cartão final 1111 cadastrado\. Nada é cobrado agora: a primeira cobrança é em \d\d\/\d\d\/\d{4}, de R\$ 39,90 \(plano Básico de 24 meses\)/);
    const [sub] = fake.assinaturas.values();
    expect(sub).toMatchObject({ billingType: 'CREDIT_CARD', value: 39.9, nextDueDate: fim, cycle: 'MONTHLY', remoteIp: '200.150.10.20' });
    expect(sub.creditCardToken).toMatch(/^tok_/);
    expect(JSON.stringify(sub)).not.toContain('4111111111111111');
    const cli = [...fake.clientes.values()][0];
    expect(cli).toMatchObject({ name: 'Luiz Pecuarista', cpfCnpj: '52998224725', mobilePhone: '63984484457', postalCode: '77001000', email: 'gate@e', externalReference: u });
    // o número do cartão nunca vai para o banco
    expect(argsRpc.join('\n')).not.toContain('4111');
    expect(await minha(u)).toMatchObject({ situacao: 'teste', vale: true, pela_asaas: true, forma_pagamento: 'cartao', cartao_final: '1111',
      plano_escolhido: 'basico', prazo_escolhido: 'm24', cobranca_aberta: { valor: 39.9, situacao: 'PENDING', vencimento: fim } });
  });

  it('no fim do teste a Asaas cobra o cartão e avisa: a assinatura começa (aviso repetido não conta duas vezes)', async () => {
    const u = await contaEmTeste('fimteste@e');
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'pro', prazo: 'm12', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO });
    expect((await minha(u)).plano_agora).toBe('basico'); // IA só depois de pago
    const [p] = fake.cobrancas.values();
    const ev = { id: 'evt_fixo_1', event: 'PAYMENT_CONFIRMED', payment: { ...fake.pagar(p.id, 'CONFIRMED') } };
    expect((await avisoDaAsaas(d, ev)).status).toBe(200);
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'pro', plano_agora: 'pro', meses_contrato: 12, vale: true });
    expect((await avisoDaAsaas(d, ev)).corpo).toEqual({ ok: true, repetido: true });
  });

  it('aviso falso (cobrança que não existe na Asaas) não libera nada e fica registrado com erro', async () => {
    const u = await contaEmTeste('falso@e');
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO });
    const [p] = fake.cobrancas.values();
    const r = await avisoDaAsaas(d, { id: 'evt_falso', event: 'PAYMENT_RECEIVED', payment: { ...p, id: 'pay_inventado', status: 'RECEIVED' } });
    expect(r.status).toBe(200);
    expect((await minha(u)).situacao).toBe('teste');
    expect((await q<{ erro: string }>(`select erro from public.eventos_asaas where id = 'evt_falso'`))[0].erro).toMatch(/não encontrou/);
  });

  it('confere os dados antes de chamar a Asaas', async () => {
    const u = await contaEmTeste('dados@e');
    await expect(acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: { ...DADOS, documento: '111.111.111-11' }, cartao: CARTAO }))
      .rejects.toThrow(/CPF ou CNPJ/);
    await expect(acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: { ...CARTAO, numero: '4111 1111 1111 1112' } }))
      .rejects.toThrow(/número do cartão/);
    await expect(acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'ouro' as never, prazo: 'm24', extras: 0, forma: 'cartao' } })).rejects.toThrow(/Escolha o plano/);
    expect(fake.chamadas.filter((c) => c.caminho.startsWith('/creditCard') || c.caminho.startsWith('/subscriptions'))).toEqual([]);
  });

  it('limite de tentativas de cartão por pessoa', async () => {
    const u = await contaEmTeste('limite@e');
    const tentar = () => acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: { ...CARTAO, numero: '4000 0000 0000 0010' } });
    for (let i = 0; i < 5; i++) await expect(tentar()).rejects.toThrow(/Cartão de crédito inválido/);
    await expect(tentar()).rejects.toThrow(/Muitas tentativas/);
  });
});

describe('Pix e boleto', () => {
  it('boleto no contrato de 12 meses: o contrato inteiro num boleto só, vencendo no fim do teste', async () => {
    const u = await contaEmTeste('boleto@e');
    const r = await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm12', extras: 0, forma: 'boleto' }, dados: { ...DADOS, cep: '', numero: '' } });
    const [p] = fake.cobrancas.values();
    expect(fake.assinaturas.size).toBe(0);
    expect(p).toMatchObject({ billingType: 'BOLETO', value: 568.92, dueDate: await fimDoTeste(u) });
    expect(r.mensagem).toMatch(/Boleto de R\$ 568,92 \(contrato inteiro de 12 meses\)/);
    expect(r.pagar).toMatchObject({ forma: 'boleto', linha: expect.stringContaining('34191'), link_boleto: expect.stringMatching(/^https:/) });
    await aviso('PAYMENT_RECEIVED', fake.pagar(p.id));
    const a = await minha(u);
    expect(a).toMatchObject({ situacao: 'ativa', meses_contrato: 12, valor_mensal: 47.41 });
    expect(Date.parse(a.pago_ate)).toBe(Date.parse(a.contrato_ate));
  });

  it('Pix Automático, usar já: cobra hoje com 5% de desconto e mostra o copia e cola', async () => {
    const u = await contaEmTeste('pix@e');
    const r = await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'pix' }, dados: DADOS });
    const [sub] = fake.assinaturas.values();
    expect(sub).toMatchObject({ billingType: 'PIX', value: 104.41, nextDueDate: hoje });
    // a oferta do Pix Automático é a padrão da Asaas; mandar o campo faria a Asaas recusar se a conta ainda não pode
    expect(sub.pixAutomaticAuthorizationMode).toBeUndefined();
    expect(sub.discount).toBeUndefined();
    expect(sub).not.toHaveProperty('discount'); // a Asaas não deixa desconto com Pix Automático: vai no valor
    expect(r.pagar).toMatchObject({ forma: 'pix', valor: 104.41, pix: { copia_e_cola: expect.stringContaining('br.gov.bcb.pix') } });
  });
});

describe('mudar, cancelar e desistir', () => {
  async function assinanteMesAMes(email: string, forma: 'cartao' | 'pix' = 'cartao') {
    const u = await contaEmTeste(email);
    await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma }, dados: DADOS, ...(forma === 'cartao' ? { cartao: CARTAO } : {}) });
    return u;
  }

  it('cartão com cobrança hoje sai aprovado na hora e a assinatura começa', async () => {
    const u = await assinanteMesAMes('hoje@e');
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'basico', vale: true });
  });

  it('subir para o Pro no mês a mês: cobra a diferença no cartão e a assinatura na Asaas passa ao valor do Pro', async () => {
    const u = await assinanteMesAMes('sobe@e');
    const r = await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'cartao' } });
    expect(r.mensagem).toMatch(/plano Pro já vale/);
    const dif = [...fake.cobrancas.values()].find((x) => !x.subscription)!;
    expect(dif.value).toBeGreaterThan(45); // ~30 dias de R$ 50
    expect(await minha(u)).toMatchObject({ plano: 'pro', plano_agora: 'pro' });
    const [sub] = fake.assinaturas.values();
    expect(sub.value).toBe(109.9);
    expect(fake.chamadas.some((c) => c.metodo === 'PUT' && c.caminho === `/subscriptions/${sub.id}` && c.corpo?.value === 109.9)).toBe(true);
  });

  it('trocar de cartão para Pix: assinatura nova a partir da próxima cobrança e a antiga sai da Asaas', async () => {
    const u = await assinanteMesAMes('troca@e');
    const [velha] = fake.assinaturas.values();
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'pix' } });
    const nova = [...fake.assinaturas.values()].find((x) => x.id !== velha.id)!;
    const a = await minha(u);
    expect(nova).toMatchObject({ billingType: 'PIX', value: 56.91, nextDueDate: String(a.proxima_cobranca) });
    expect(velha.deleted).toBe(true);
    expect(a).toMatchObject({ forma_pagamento: 'pix', vale: true });
  });

  it('cancelar a renovação: some da Asaas na hora, com protocolo; usa até o fim do mês pago', async () => {
    const u = await assinanteMesAMes('cancela@e');
    const r = await acaoDoApp(d, u, { acao: 'cancelar' });
    expect(r.protocolo).toMatch(/^BF-/);
    expect(r.mensagem).toMatch(/Renovação cancelada .*Você usa o app até/);
    expect([...fake.assinaturas.values()][0].deleted).toBe(true);
    expect(await minha(u)).toMatchObject({ renovacao_automatica: false, pela_asaas: false, vale: true });
  });

  it('desistir em 7 dias: devolve o cartão na hora e encerra', async () => {
    const u = await assinanteMesAMes('desiste@e');
    const r = await acaoDoApp(d, u, { acao: 'desistir' });
    expect(r.mensagem).toMatch(/Devolução de R\$ 59,90 pedida na hora/);
    expect([...fake.cobrancas.values()][0].status).toBe('REFUNDED');
    expect(await minha(u)).toMatchObject({ situacao: 'encerrada', vale: false });
  });

  it('cartão recusado na cobrança: tenta de novo com o cartão novo', async () => {
    const u = await contaEmTeste('recusa@e');
    await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: { ...CARTAO, numero: '5105 1051 0510 5100' } });
    const [p] = fake.cobrancas.values();
    expect(p.status).toBe('PENDING');
    p.status = 'OVERDUE';
    await aviso('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', p);
    expect((await minha(u)).erro_pagamento).toMatch(/cartão não aceitou/);
    const r = await acaoDoApp(d, u, { acao: 'trocar_cartao', cartao: CARTAO });
    expect(r.mensagem).toMatch(/foi aprovada/);
    expect([...fake.assinaturas.values()].at(-1)?.creditCard).toMatchObject({ creditCardNumber: '1111' });
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', erro_pagamento: null, cartao_final: '1111' });
  });
});

describe('tarefa diária', () => {
  it('manda o e-mail do fim do teste (7 dias antes) e guarda a prova; cancela na Asaas o que ficou para trás', async () => {
    const u = await contaEmTeste('aviso@e');
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO });
    await q(`update public.assinaturas set teste_ate = now() + interval '6 days' where usuario_id = $1`, [u]);
    // pedido pelo caminho antigo: a tarefa cancela na Asaas
    await s.rpc(u, 'fazer_solicitacao', { p_tipo: 'cancelamento', p_descricao: '' });
    const [sub] = fake.assinaturas.values();
    expect(sub.deleted).toBe(false);
    const rel = await tarefaDiaria(d, Date.now);
    expect(rel.erros).toEqual([]);
    expect(sub.deleted).toBe(true);
    const meu = emails.find((e) => e.para === 'aviso@e')!;
    expect(meu.assunto).toMatch(/Seu teste grátis do BoiForteApp termina em/);
    expect((await q('select 1 from public.avisos_assinatura where usuario_id = $1 and tipo = $2 and canal = $3', [u, 'fim_teste', 'email'])).length).toBe(1);
    // no dia seguinte não manda de novo
    emails = [];
    await tarefaDiaria(d, Date.now);
    expect(emails.find((e) => e.para === 'aviso@e')).toBeUndefined();
  });

  it('no Pix e no boleto, o e-mail leva o link da cobrança; a Asaas só manda os avisos dela se ligados', async () => {
    const u = await contaEmTeste('avisopix@e');
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'pix' }, dados: DADOS });
    expect([...fake.clientes.values()].find((c) => c.externalReference === u)?.notificationDisabled).toBe(true);
    await q(`update public.assinaturas set teste_ate = now() + interval '6 days' where usuario_id = $1`, [u]);
    await tarefaDiaria(d, Date.now);
    const meu = emails.find((e) => e.para === 'avisopix@e')!;
    const [p] = [...fake.cobrancas.values()].filter((x) => x.customer === [...fake.clientes.values()].find((c) => c.externalReference === u)?.id);
    expect(meu.texto).toContain(`Para pagar pelo Pix: ${p.invoiceUrl}`);
    expect(meu.texto).toMatch(/no pix automático/);
    // com os avisos da Asaas ligados (segredo ASAAS_AVISOS=sim), o cliente novo vai com eles
    const u2 = await contaEmTeste('avisoasaas@e');
    await acaoDoApp({ ...d, avisosDaAsaas: true }, u2, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'boleto' }, dados: DADOS });
    expect([...fake.clientes.values()].find((c) => c.externalReference === u2)?.notificationDisabled).toBe(false);
  });

  it('confere na Asaas a cobrança que ficou sem aviso e libera', async () => {
    const u = await contaEmTeste('semaviso@e');
    await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'pix' }, dados: DADOS });
    const [p] = fake.cobrancas.values();
    p.dueDate = hoje;
    await q(`update public.cobrancas set vencimento = bf_privado.hoje(), atualizado_em = now() - interval '13 hours' where id = $1`, [p.id]);
    fake.pagar(p.id);
    await tarefaDiaria(d, Date.now);
    expect((await minha(u)).situacao).toBe('ativa');
    expect(somarDias(hoje, 0)).toBe(hoje);
  });
});

describe('contrato que para no fim', () => {
  it('renovação desligada no contrato: as parcelas seguem e, paga a última, a tarefa diária cancela na Asaas sem custo', async () => {
    const u = await contaEmTeste('parafim@e');
    await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'basico', prazo: 'm12', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO });
    expect((await minha(u)).situacao).toBe('ativa');
    await s.rpc(u, 'mudar_renovacao', { p_ligar: false });
    const [sub] = fake.assinaturas.values();
    await tarefaDiaria(d, Date.now);
    expect(sub.deleted).toBe(false); // ainda faltam parcelas
    await q(`update public.assinaturas set pago_ate = contrato_ate where usuario_id = $1`, [u]);
    const rel = await tarefaDiaria(d, Date.now);
    expect(rel).toMatchObject({ paradas: 1, erros: [] });
    expect(sub.deleted).toBe(true);
    expect(fake.chamadas.filter((c) => c.metodo === 'POST' && c.caminho === '/payments')).toEqual([]); // nenhuma cobrança de saída
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', vale: true, pela_asaas: false, renovacao_automatica: false });
  });
});

describe('função "pagamento" em um arquivo só (para colar no painel do Supabase)', () => {
  it('junta cobranca.ts + pagamento.ts + index.ts e compila sem nome repetido', async () => {
    const codigo: string = arquivoUnico('pagamento');
    expect(codigo).not.toMatch(/from '\.\.?\/_shared|from '\.\/cobranca/);
    expect(codigo.indexOf('export function decidir')).toBeLessThan(codigo.indexOf('export async function acaoDoApp'));
    await expect(transform(codigo, { loader: 'ts', format: 'esm' })).resolves.toBeTruthy();
  });
});
