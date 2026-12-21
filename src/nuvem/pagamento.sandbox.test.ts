// Cobrança no SANDBOX da Asaas (dinheiro e cartões de mentira) com a função "pagamento" de verdade e o banco de teste
// (todas as migrações). Confere o que a Asaas de mentira dos outros testes não pega: os nomes dos campos, as respostas
// e os erros da API real.
//
// Só roda quando pedido (no CI fica de fora):
//   ASAAS_SANDBOX_TESTE=1 NODE_USE_ENV_PROXY=1 npx vitest run src/nuvem/pagamento.sandbox.test.ts
// A chave do sandbox não fica no código, no chat nem no Supabase: ela é um "segredo de rede" do ambiente do Claude para o
// endereço api-sandbox.asaas.com, e o proxy põe o cabeçalho access_token em cada chamada. Sem ela, a Asaas responde 401
// e o teste para no primeiro passo.
// O que o teste cria (clientes, assinaturas, cobranças) fica no sandbox, para conferir no painel de lá.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { VERSAO_LEGAL } from '../legal/documentos';
import { acaoDoApp, ASAAS_SANDBOX, avisoDaAsaas, clienteAsaas, tarefaDiaria, type Buscar, type Dependencias } from '../../supabase/functions/_shared/pagamento';

type J = Record<string, any>;
const LIGADO = process.env.ASAAS_SANDBOX_TESTE === '1';
const CHAVE_PELO_PROXY = 'chave-pelo-proxy'; // o proxy troca pelo segredo de rede
const AGENTE = 'BoiForteApp/teste-sandbox';
// Cartões de teste da Asaas (docs.asaas.com, "Testando pagamento com cartão de crédito")
const CARTAO_OK = { numero: '4539 6560 4839 2220', validade: '12/30', cvv: '123', nome: 'TESTE SANDBOX' };
const CARTAO_RECUSADO = { numero: '4916 5613 5824 0741', validade: '12/30', cvv: '123', nome: 'TESTE SANDBOX' };
// Dados de mentira (CPF de teste válido; e-mail em domínio que nunca recebe; avisos da Asaas desligados)
const DADOS = { nome: 'Teste Sandbox BoiForte', documento: '529.982.247-25', celular: '(63) 99999-0001', cep: '77001-000', numero: '120' };

let s: Servidor;
let d: Dependencias;
let hoje = '';
const chamadas: string[] = [];
const relato: [string, string][] = [];
const q = async <T = J,>(sql: string, p: unknown[] = []) => (await s.pg.query<T>(sql, p)).rows;
const minha = (u: string) => s.rpc<J>(u, 'minha_assinatura', {});
const marca = Date.now().toString(36);
const email = (nome: string) => `sandbox-${nome}-${marca}@example.com`;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

const viaInternet: Buscar = async (url, init) => {
  const r = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: init.signal });
  chamadas.push(`${init.method} ${url.slice(ASAAS_SANDBOX.length).split('?')[0]} → ${r.status}`);
  return { ok: r.ok, status: r.status, text: () => r.text() };
};
/** Chamada direta à API do sandbox (o que a função não faz: chave Pix, confirmar pagamento em dinheiro). */
async function asaas(metodo: string, caminho: string, corpo?: unknown): Promise<J> {
  const r = await viaInternet(ASAAS_SANDBOX + caminho, {
    method: metodo,
    headers: { access_token: CHAVE_PELO_PROXY, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': AGENTE },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${metodo} ${caminho}: ${r.status} ${t.slice(0, 400)}`);
  return t ? JSON.parse(t) : {};
}
async function contaEmTeste(nome: string) {
  const u = await s.novoUsuario(email(nome), { semAceite: true });
  await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
  return u;
}
const fimDoTeste = async (u: string) =>
  (await q<{ d: string }>(`select to_char((teste_ate at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') d from public.assinaturas where usuario_id = $1`, [u]))[0].d;
const contratacao = async (u: string) => (await q<{ id: string | null }>('select asaas_contratacao id from public.assinaturas where usuario_id = $1', [u]))[0].id;
/** Aviso da Asaas como o webhook mandaria (a função busca na Asaas o estado atual); devolve o erro gravado, se houve. */
async function avisar(evento: string, pagamento: string) {
  const id = `evt_sandbox_${marca}_${Math.random().toString(36).slice(2, 8)}`;
  const r = await avisoDaAsaas(d, { id, event: evento, payment: { id: pagamento } });
  expect(r.status).toBe(200);
  return (await q<{ erro: string | null }>('select erro from public.eventos_asaas where id = $1', [id]))[0]?.erro ?? null;
}
/** A Asaas processa o cartão em segundo plano: espera a cobrança sair de "pendente" (até ~40 s). */
async function esperarCobranca(id: string, ok: (status: string) => boolean) {
  let p: J = {};
  for (let i = 0; i < 20; i++) {
    p = await asaas('GET', `/payments/${id}`);
    if (ok(String(p.status))) return p;
    await esperar(2000);
  }
  return p;
}

describe.skipIf(!LIGADO)('sandbox da Asaas (API de verdade, dinheiro de mentira)', () => {
  beforeAll(async () => {
    s = await subirServidor();
    hoje = (await q<{ d: string }>(`select to_char(bf_privado.hoje(), 'YYYY-MM-DD') d`))[0].d;
    d = {
      asaas: clienteAsaas({ chave: CHAVE_PELO_PROXY, base: ASAAS_SANDBOX, agente: AGENTE, buscar: viaInternet }),
      rpc: async (nome, args) => {
        const chaves = Object.keys(args);
        const vals = chaves.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
        const r = await s.pg.query<{ r: unknown }>(`select public.${nome}(${chaves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, vals);
        return r.rows[0].r as J;
      },
      ip: '200.150.10.20',
      avisosDaAsaas: false, // nada de e-mail ou SMS da Asaas para os dados de mentira
      avisar: async () => {},
      log: (...x) => relato.push(['log', x.map(String).join(' ')]),
    };
  }, 60_000);

  afterAll(() => {
    console.log('\n===== Sandbox da Asaas =====');
    for (const [o, t] of relato) console.log(`- ${o}: ${t}`);
    console.log('Chamadas:\n  ' + chamadas.join('\n  '));
  });

  it('a chave chega pelo ambiente e a conta de teste tem chave Pix', async () => {
    await asaas('GET', '/customers?limit=1');
    const chaves = await asaas('GET', '/pix/addressKeys?status=ACTIVE');
    if (!chaves?.data?.length) {
      const nova = await asaas('POST', '/pix/addressKeys', { type: 'EVP' });
      relato.push(['Chave Pix', `criada (${nova.status ?? 'sem status'})`]);
    } else {
      relato.push(['Chave Pix', 'já existia']);
    }
  }, 60_000);

  it('teste grátis com cartão: cadastra, nada cobrado agora, 1ª cobrança no fim do teste; cancelar tira da Asaas', async () => {
    const u = await contaEmTeste('teste');
    const r = await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO_OK });
    relato.push(['Teste grátis com cartão', r.mensagem]);
    expect(await minha(u)).toMatchObject({ situacao: 'teste', pela_asaas: true, forma_pagamento: 'cartao', cartao_final: '2220' });
    const id = await contratacao(u);
    const sub = await asaas('GET', `/subscriptions/${id}`);
    expect(sub).toMatchObject({ billingType: 'CREDIT_CARD', value: 39.9, nextDueDate: await fimDoTeste(u), cycle: 'MONTHLY', status: 'ACTIVE' });
    const c = await acaoDoApp(d, u, { acao: 'cancelar' });
    relato.push(['Cancelar no teste', c.mensagem]);
    let depois: J;
    try { depois = await asaas('GET', `/subscriptions/${id}`); } catch { depois = { deleted: true }; }
    expect(depois.deleted === true || depois.status === 'INACTIVE').toBe(true);
    expect(await minha(u)).toMatchObject({ situacao: 'teste', pela_asaas: false });
  }, 120_000);

  it('Pix agora (Pro mês a mês): 5% de desconto e copia e cola; pago, libera o Pro', async () => {
    const u = await contaEmTeste('pix');
    const r = await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'pro', prazo: 'mensal', extras: 0, forma: 'pix' }, dados: DADOS });
    relato.push(['Pix agora', r.mensagem]);
    expect(r.pagar).toMatchObject({ forma: 'pix', valor: 104.41 });
    expect(String(r.pagar?.pix?.copia_e_cola)).toContain('br.gov.bcb.pix');
    expect(String(r.pagar?.pix?.imagem ?? '').length).toBeGreaterThan(100);
    await asaas('POST', `/payments/${r.pagar!.id}/receiveInCash`, { paymentDate: hoje, value: 104.41, notifyCustomer: false });
    expect(await avisar('PAYMENT_RECEIVED_IN_CASH', r.pagar!.id)).toBeNull();
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'pro', plano_agora: 'pro', vale: true });
    const a = await minha(u);
    relato.push(['Pix Automático', String(a.pix_automatico ?? 'sem autorização (no sandbox o Pix pago em dinheiro não autoriza)')]);
  }, 120_000);

  it('boleto do contrato de 12 meses: um boleto só (R$ 568,92); pago, libera os 12 meses', async () => {
    const u = await contaEmTeste('boleto');
    const r = await acaoDoApp(d, u, { acao: 'assinar', escolha: { plano: 'basico', prazo: 'm12', extras: 0, forma: 'boleto' }, dados: DADOS });
    relato.push(['Boleto à vista', r.mensagem]);
    expect(r.pagar).toMatchObject({ forma: 'boleto', valor: 568.92 });
    expect(String(r.pagar?.linha ?? '')).toMatch(/\d{20,}/);
    expect(String(r.pagar?.link_boleto ?? '')).toMatch(/^https:\/\//);
    await asaas('POST', `/payments/${r.pagar!.id}/receiveInCash`, { paymentDate: hoje, value: 568.92, notifyCustomer: false });
    expect(await avisar('PAYMENT_RECEIVED_IN_CASH', r.pagar!.id)).toBeNull();
    const a = await minha(u);
    expect(a).toMatchObject({ situacao: 'ativa', meses_contrato: 12, valor_mensal: 47.41 });
    expect(Date.parse(a.pago_ate)).toBe(Date.parse(a.contrato_ate));
  }, 120_000);

  it('cartão agora (Básico mês a mês): aprovado; desistir em 7 dias devolve', async () => {
    const u = await contaEmTeste('cartao');
    const r = await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO_OK });
    relato.push(['Cartão agora', r.mensagem]);
    const [{ id: pagamento }] = await q<{ id: string }>('select id from public.cobrancas where usuario_id = $1 order by criada_em desc limit 1', [u]);
    const p = await esperarCobranca(pagamento, (st) => st !== 'PENDING' && st !== 'AWAITING_RISK_ANALYSIS');
    relato.push(['Cartão agora, situação na Asaas', String(p.status)]);
    if ((await minha(u)).situacao !== 'ativa') expect(await avisar('PAYMENT_CONFIRMED', pagamento)).toBeNull();
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'basico' });
    const des = await acaoDoApp(d, u, { acao: 'desistir' });
    relato.push(['Desistir em 7 dias', des.mensagem]);
    const devolvida = await esperarCobranca(pagamento, (st) => /REFUND/.test(st));
    relato.push(['Devolução na Asaas', String(devolvida.status)]);
    expect(String(devolvida.status)).toMatch(/REFUND/);
    expect(await minha(u)).toMatchObject({ situacao: 'encerrada', vale: false });
  }, 180_000);

  it('cartão recusado (cobrança agora): não libera e diz o motivo', async () => {
    const u = await contaEmTeste('recusado');
    const msg = await acaoDoApp(d, u, { acao: 'assinar', usarJa: true, escolha: { plano: 'basico', prazo: 'mensal', extras: 0, forma: 'cartao' }, dados: DADOS, cartao: CARTAO_RECUSADO })
      .then((r) => r.mensagem, (e: Error) => 'erro: ' + e.message);
    relato.push(['Cartão recusado', msg]);
    await esperar(5000);
    const [ult] = await q<{ id: string }>('select id from public.cobrancas where usuario_id = $1 order by criada_em desc limit 1', [u]);
    if (ult) await avisar('PAYMENT_UPDATED', ult.id);
    const a = await minha(u);
    relato.push(['Cartão recusado, no app', `situação ${a.situacao}; ${a.erro_pagamento ?? 'sem aviso de erro'}`]);
    expect(a.situacao).not.toBe('ativa');
  }, 120_000);

  it('tarefa diária roda no sandbox sem erro', async () => {
    const rel = await tarefaDiaria(d, Date.now);
    relato.push(['Tarefa diária', JSON.stringify(rel)]);
    expect(rel.erros).toEqual([]);
  }, 180_000);
});
