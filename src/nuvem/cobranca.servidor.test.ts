// Cobrança pela Asaas no servidor (20261220150000_cobranca_asaas.sql): o servidor só libera pelo que a Asaas confirmou.
// Teste grátis = Básico (IA só com o Pro pago), folga de 10 dias com cobrança em aberto, estorno corta na hora,
// fazenda sem assinatura valendo fica só para ver, boleto à vista libera o contrato inteiro, diferença ao subir de plano,
// cancelamento pelo caminho antigo marca para a tarefa diária cancelar na Asaas.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { VERSAO_LEGAL } from '../legal/documentos';

const MIGRACAO = fileURLToPath(new URL('../../supabase/migrations/20261220150000_cobranca_asaas.sql', import.meta.url));

let s: Servidor;
const q = async <T,>(sql: string, p: unknown[] = []) => (await s.pg.query<T>(sql, p)).rows;
/** Chama uma função só do servidor (como a função "pagamento" com a chave de serviço). */
async function servico<T = unknown>(nome: string, ...args: unknown[]): Promise<T> {
  const vals = args.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  const r = await s.pg.query<Record<string, T>>(`select public.${nome}(${vals.map((_, i) => `$${i + 1}`).join(', ')}) r`, vals);
  return r.rows[0].r;
}
const uuid = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hojeBr = async () => (await q<{ d: string }>(`select to_char(bf_privado.hoje(), 'YYYY-MM-DD') d`))[0].d;
type Assinatura = Record<string, unknown> & { situacao: string; vale: boolean; plano: string | null; pago_ate: string | null };
const minha = (u: string) => s.rpc<Assinatura>(u, 'minha_assinatura', {});

/** Conta nova com teste grátis começado (aceite pelo app). */
async function contaEmTeste(email: string) {
  const u = await s.novoUsuario(email, { semAceite: true });
  await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
  await servico('pagamento_cliente', u, `cus_${email.replace(/\W/g, '')}`);
  return u;
}
/** Como a função grava a contratação depois de criar na Asaas. */
async function configurar(u: string, id: string, extra: Record<string, unknown> = {}) {
  return servico<{ cancelar: { id: string; tipo: string }[] }>('pagamento_configurado', u, {
    id, tipo: 'assinatura', plano: 'basico', prazo: 'm24', extras: 0, forma: 'cartao', valor: 39.9, valor_mes: 39.9, valor_sem_contrato: 59.9,
    vencimento: await hojeBr(), contrato: 'novo', ...extra,
  });
}
/** Cobrança como a Asaas devolve (já traduzida pela função). */
async function cobranca(u: string, id: string, contratacao: string, situacao: string, extra: Record<string, unknown> = {}) {
  const [{ cliente }] = await q<{ cliente: string }>('select asaas_cliente cliente from public.assinaturas where usuario_id = $1', [u]);
  return servico<{ creditou: boolean; mandar_valor: { id: string; valor: number } | null; ignorada?: string }>('pagamento_cobranca', {
    id, assinatura: contratacao.startsWith('sub_') ? contratacao : null, cliente, valor: 39.9, forma: 'cartao', vencimento: await hojeBr(), situacao,
    pago_em: situacao === 'PENDING' || situacao === 'OVERDUE' ? null : new Date().toISOString(), link: 'https://www.asaas.com/i/abc', ...extra,
  });
}
const enviar = (u: string, f: string, n: number) =>
  s.rpc<{ ok: boolean; erro?: string }[]>(u, 'enviar_alteracoes', { f, ops: [{ tabela: 'propriedades', gid: uuid(n), op: 'put', dados: { nome: 'Sede ' + n, criadoEm: 0 } }] });

beforeAll(async () => { s = await subirServidor(); }, 60_000);

describe('teste grátis com a forma de pagamento cadastrada', () => {
  it('teste = Básico: a IA pede o Pro, mesmo com o Pro escolhido para depois do teste', async () => {
    const u = await contaEmTeste('teste@e');
    const f = await s.rpc<string>(u, 'criar_fazenda', { p_nome: 'Fazenda Teste' });
    const r = await configurar(u, 'sub_teste1', { plano: 'pro', valor: 89.9, valor_mes: 89.9, valor_sem_contrato: 109.9 });
    expect(r.cancelar).toEqual([]);
    const a = await minha(u);
    expect(a).toMatchObject({ situacao: 'teste', vale: true, pela_asaas: true, plano_escolhido: 'pro', prazo_escolhido: 'm24', forma_pagamento: 'cartao', plano_agora: 'basico' });
    expect(a).not.toHaveProperty('asaas_cliente');
    expect(a).not.toHaveProperty('asaas_contratacao');
    expect((a.contratacao as Record<string, unknown>).plano).toBe('pro');
    await expect(s.rpc(u, 'pode_usar_foto', { f })).rejects.toThrow(/plano Pro/);
    await expect(s.rpc(u, 'pode_usar_consultor', { f })).rejects.toThrow(/plano Pro/);
    expect((await s.rpc<{ plano: string }[]>(u, 'plano_da_fazenda', { f }))[0].plano).toBe('basico');
    expect((await enviar(u, f, 1))[0].ok).toBe(true);
  });

  it('fim do teste: com forma de pagamento tem 10 dias de folga; sem, para na hora (só ver e baixar)', async () => {
    const com = await contaEmTeste('com@e');
    const sem = await contaEmTeste('sem@e');
    const fc = await s.rpc<string>(com, 'criar_fazenda', { p_nome: 'Com' });
    const fs = await s.rpc<string>(sem, 'criar_fazenda', { p_nome: 'Sem' });
    await configurar(com, 'sub_com1');
    await q(`update public.assinaturas set teste_ate = now() - interval '2 days' where usuario_id in ($1, $2)`, [com, sem]);
    expect((await minha(com)).vale).toBe(true);
    expect((await minha(sem)).vale).toBe(false);
    expect((await enviar(com, fc, 2))[0].ok).toBe(true);
    const r = await enviar(sem, fs, 3);
    expect(r[0]).toMatchObject({ ok: false, erro: expect.stringMatching(/^A assinatura desta fazenda está parada/) });
    await expect(s.rpc(sem, 'criar_fazenda', { p_nome: 'Outra' })).rejects.toThrow(/assinatura está parada/);
    // a fazenda continua lá para ver e baixar
    expect((await s.rpc<unknown[]>(sem, 'baixar_alteracoes', { f: fs, desde: 0 })).length).toBeGreaterThanOrEqual(0);
    await q(`update public.assinaturas set teste_ate = now() - interval '11 days' where usuario_id = $1`, [com]);
    expect((await minha(com)).vale).toBe(false);
    expect((await enviar(com, fc, 4))[0].ok).toBe(false);
  });
});

describe('pagamento confirmado pela Asaas', () => {
  it('libera o período pelo vencimento, começa o contrato e leva o Pro para as fazendas', async () => {
    const u = await contaEmTeste('pago@e');
    const f = await s.rpc<string>(u, 'criar_fazenda', { p_nome: 'Paga' });
    await configurar(u, 'sub_pago1', { plano: 'pro', valor: 89.9, valor_mes: 89.9, valor_sem_contrato: 109.9 });
    expect((await cobranca(u, 'pay_pago1', 'sub_pago1', 'PENDING')).creditou).toBe(false);
    expect((await minha(u)).cobranca_aberta).toMatchObject({ id: 'pay_pago1', situacao: 'PENDING', link: 'https://www.asaas.com/i/abc' });
    const r = await cobranca(u, 'pay_pago1', 'sub_pago1', 'CONFIRMED', { valor: 89.9 });
    expect(r.creditou).toBe(true);
    const hoje = await hojeBr();
    const [x] = await q<{ pago: string; ini: string; ate: string; meses: number; renova: boolean; prox: string; primeira: boolean }>(
      `select to_char(pago_ate at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') pago, to_char(contrato_inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') ini,
              to_char(contrato_ate at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') ate, meses_contrato meses, renovacao_automatica renova,
              to_char(proxima_cobranca, 'YYYY-MM-DD') prox, primeira_cobranca_em is not null primeira
       from public.assinaturas where usuario_id = $1`, [u]);
    const mais = (m: number) => { const [a, b, d] = hoje.split('-').map(Number); const t = new Date(Date.UTC(a, b - 1 + m, 1)); const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ult)).padStart(2, '0')}`; };
    expect(x).toEqual({ pago: `${mais(1)} 00:00`, ini: hoje, ate: mais(24), meses: 24, renova: true, prox: mais(1), primeira: true });
    const a = await minha(u);
    expect(a).toMatchObject({ situacao: 'ativa', plano: 'pro', vale: true, plano_agora: 'pro', cobranca_aberta: null, valor_mensal: 89.9 });
    expect((await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f]))[0].plano).toBe('pro');
    expect(await s.rpc<number>(u, 'pode_usar_foto', { f })).toBeGreaterThan(0);
    // o mesmo aviso de novo não libera duas vezes
    expect((await cobranca(u, 'pay_pago1', 'sub_pago1', 'RECEIVED', { valor: 89.9 })).creditou).toBe(false);
    expect((await s.rpc<{ situacao: string }[]>(u, 'minhas_cobrancas', {}))[0]).toMatchObject({ situacao: 'RECEIVED', tipo: 'assinatura', plano: 'pro' });
    // fazenda nova de quem paga o Pro já nasce Pro
    const f2 = await s.rpc<string>(u, 'criar_fazenda', { p_nome: 'Paga 2' });
    expect((await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f2]))[0].plano).toBe('pro');
  });

  it('cobrança de outro cliente da Asaas ou de contratação desconhecida não libera', async () => {
    const u = await contaEmTeste('outro@e');
    await configurar(u, 'sub_outro1');
    expect((await cobranca(u, 'pay_outro1', 'sub_outro1', 'CONFIRMED', { cliente: 'cus_intruso' })).ignorada).toBe('cliente diferente');
    expect((await cobranca(u, 'pay_outro2', 'sub_naoexiste', 'CONFIRMED')).ignorada).toBe('contratação desconhecida');
    expect((await minha(u)).situacao).toBe('teste');
  });

  it('renovação em aberto: 10 dias de folga, a IA do Pro só 3; estorno corta na hora', async () => {
    const u = await contaEmTeste('folga@e');
    const f = await s.rpc<string>(u, 'criar_fazenda', { p_nome: 'Folga' });
    await configurar(u, 'sub_folga1', { plano: 'pro', prazo: 'mensal', valor: 109.9, valor_mes: 109.9, valor_sem_contrato: null, contrato: 'nenhum' });
    await cobranca(u, 'pay_folga1', 'sub_folga1', 'CONFIRMED', { valor: 109.9 });
    await q(`update public.assinaturas set pago_ate = now() - interval '2 days' where usuario_id = $1`, [u]);
    expect(await minha(u)).toMatchObject({ vale: true, plano_agora: 'pro' });
    await q(`update public.assinaturas set pago_ate = now() - interval '4 days' where usuario_id = $1`, [u]);
    expect(await minha(u)).toMatchObject({ vale: true, plano_agora: 'basico' });
    await expect(s.rpc(u, 'pode_usar_foto', { f })).rejects.toThrow(/plano Pro/);
    expect((await enviar(u, f, 5))[0].ok).toBe(true);
    await q(`update public.assinaturas set pago_ate = now() - interval '11 days' where usuario_id = $1`, [u]);
    expect((await minha(u)).vale).toBe(false);
    await expect(s.rpc(u, 'pode_usar_foto', { f })).rejects.toThrow(/assinatura desta fazenda está parada/);
    // paga a cobrança atrasada: volta
    await q(`update public.assinaturas set pago_ate = now() + interval '20 days' where usuario_id = $1`, [u]);
    expect((await minha(u)).vale).toBe(true);
    // estorno do pagamento: corta na hora, sem folga
    await cobranca(u, 'pay_folga1', 'sub_folga1', 'REFUNDED', { valor: 109.9 });
    const a = await minha(u);
    expect(a.vale).toBe(false);
    expect((await enviar(u, f, 6))[0].ok).toBe(false);
  });

  it('códigos como os que a Asaas de verdade devolve ("_" e "-" depois do prefixo) passam; código estranho não', async () => {
    // Do sandbox da Asaas (2026-12-21): cliente cus_000005219613, assinatura sub_m1i3shtwldo9pwc1, cobrança pay_0_vjtrdu1m0tl1f0.
    const u = await s.novoUsuario('codigos@e', { semAceite: true });
    await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    await servico('pagamento_cliente', u, 'cus_000005219613');
    await configurar(u, 'sub_m1i3shtwldo9pwc1');
    expect((await cobranca(u, 'pay_0_vjtrdu1m0tl1f0', 'sub_m1i3shtwldo9pwc1', 'CONFIRMED')).creditou).toBe(true);
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', vale: true });
    // boleto à vista: o código da cobrança é o da contratação
    const v = await contaEmTeste('codigos-avista@e');
    await configurar(v, 'pay_0_ab-CD_12', { tipo: 'avista', prazo: 'm12', forma: 'boleto', valor: 568.92, valor_mes: 47.41, valor_sem_contrato: 56.91 });
    expect((await cobranca(v, 'pay_0_ab-CD_12', 'pay_0_ab-CD_12', 'RECEIVED', { valor: 568.92, forma: 'boleto' })).creditou).toBe(true);
    for (const ruim of ['pay_a/b', 'pay_a b', "pay_a'b", 'pay_a.b', 'pay_' + 'x'.repeat(61), 'xyz_123']) {
      await expect(cobranca(u, ruim, 'sub_m1i3shtwldo9pwc1', 'PENDING'), ruim).rejects.toThrow(/cobrancas_id_check/);
    }
    await expect(configurar(v, 'sub_a/b')).rejects.toThrow(/check/);
    await expect(servico('pagamento_cliente', v, 'cus_a b')).rejects.toThrow(/assinaturas_cobranca_check/);
  });

  it('boleto à vista: um pagamento libera o contrato inteiro', async () => {
    const u = await contaEmTeste('avista@e');
    await configurar(u, 'pay_avista1', { tipo: 'avista', prazo: 'm12', forma: 'boleto', valor: 568.92, valor_mes: 47.41, valor_sem_contrato: 56.91 });
    await cobranca(u, 'pay_avista1', 'pay_avista1', 'RECEIVED', { valor: 568.92, forma: 'boleto' });
    const [x] = await q<{ meses: number; igual: boolean; mesesPagos: number; renova: boolean }>(
      `select meses_contrato meses, pago_ate = contrato_ate igual, renovacao_automatica renova,
              (extract(year from age(pago_ate, contrato_inicio)) * 12 + extract(month from age(pago_ate, contrato_inicio)))::int "mesesPagos"
       from public.assinaturas where usuario_id = $1`, [u]);
    expect(x).toEqual({ meses: 12, igual: true, mesesPagos: 12, renova: true });
  });
});

describe('mudanças de plano', () => {
  it('diferença paga: o Pro vale na hora e o valor novo vai para a assinatura na Asaas', async () => {
    const u = await contaEmTeste('sobe@e');
    const f = await s.rpc<string>(u, 'criar_fazenda', { p_nome: 'Sobe' });
    await configurar(u, 'sub_sobe1');
    await cobranca(u, 'pay_sobe1', 'sub_sobe1', 'CONFIRMED');
    expect((await minha(u)).plano).toBe('basico');
    await servico('pagamento_diferenca', u, { id: 'pay_dif1', plano: 'pro', extras: 0, forma: 'cartao', valor: 50, valor_mes: 89.9, valor_sem_contrato: 109.9, vencimento: await hojeBr() });
    expect((await minha(u)).plano).toBe('basico'); // ainda não pagou a diferença
    const r = await cobranca(u, 'pay_dif1', 'pay_dif1', 'CONFIRMED', { valor: 50 });
    expect(r).toMatchObject({ creditou: true, mandar_valor: { id: 'sub_sobe1', valor: 89.9 } });
    expect(await minha(u)).toMatchObject({ plano: 'pro', plano_agora: 'pro', valor_mensal: 89.9 });
    expect((await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f]))[0].plano).toBe('pro');
    const t = await servico<{ valores: { id: string; valor: number }[] }>('pagamento_tarefas');
    expect(t.valores).toContainEqual({ id: 'sub_sobe1', valor: 89.9 });
    await servico('pagamento_valor_enviado', 'sub_sobe1', 89.9);
    expect((await servico<{ valores: unknown[] }>('pagamento_tarefas')).valores).not.toContainEqual({ id: 'sub_sobe1', valor: 89.9 });
    // estorno da diferença volta ao Básico
    const e = await cobranca(u, 'pay_dif1', 'pay_dif1', 'REFUNDED', { valor: 50 });
    expect(e.mandar_valor).toEqual({ id: 'sub_sobe1', valor: 39.9 });
    expect((await minha(u)).plano).toBe('basico');
  });

  it('trocar a forma de pagamento encerra a contratação antiga e pede para cancelar na Asaas', async () => {
    const u = await contaEmTeste('troca@e');
    await configurar(u, 'sub_troca1');
    const r = await configurar(u, 'sub_troca2', { forma: 'pix', valor: 37.91, valor_mes: 37.91, valor_sem_contrato: 56.91 });
    expect(r.cancelar).toEqual([{ id: 'sub_troca1', tipo: 'assinatura' }]);
    const t = await servico<{ cancelar: { id: string }[] }>('pagamento_tarefas');
    expect(t.cancelar.map((x) => x.id)).toContain('sub_troca1');
    await servico('pagamento_cancelada_na_asaas', 'sub_troca1');
    expect((await servico<{ cancelar: { id: string }[] }>('pagamento_tarefas')).cancelar.map((x) => x.id)).not.toContain('sub_troca1');
    await servico('pagamento_pix', 'sub_troca2', 'ACTIVE');
    expect((await minha(u)).pix_automatico).toBe('ACTIVE');
  });
});

describe('cancelar e desistir', () => {
  it('pelo caminho antigo (fazer_solicitacao): para a renovação aqui e a tarefa diária cancela na Asaas', async () => {
    const u = await contaEmTeste('antigo@e');
    await configurar(u, 'sub_antigo1', { prazo: 'mensal', valor: 59.9, valor_mes: 59.9, valor_sem_contrato: null, contrato: 'nenhum' });
    await cobranca(u, 'pay_antigo1', 'sub_antigo1', 'CONFIRMED', { valor: 59.9 });
    await expect(s.rpc(u, 'mudar_renovacao', { p_ligar: false })).rejects.toThrow(/Minha assinatura/);
    await s.rpc(u, 'fazer_solicitacao', { p_tipo: 'cancelamento', p_descricao: '' });
    expect(await minha(u)).toMatchObject({ renovacao_automatica: false, pela_asaas: false, vale: true });
    const t = await servico<{ cancelar: { id: string; paga: boolean }[] }>('pagamento_tarefas');
    expect(t.cancelar).toContainEqual({ id: 'sub_antigo1', tipo: 'assinatura', paga: true });
    // depois do período pago, sem renovação: para sem folga
    await q(`update public.assinaturas set pago_ate = now() - interval '1 hour' where usuario_id = $1`, [u]);
    expect((await minha(u)).vale).toBe(false);
  });

  it('pela função: cancelamento com protocolo; desistência encerra na hora', async () => {
    const u = await contaEmTeste('cancela@e');
    await configurar(u, 'sub_cancela1', { prazo: 'mensal', valor: 59.9, valor_mes: 59.9, valor_sem_contrato: null, contrato: 'nenhum' });
    await cobranca(u, 'pay_cancela1', 'sub_cancela1', 'CONFIRMED', { valor: 59.9 });
    const c = await servico<{ protocolo: string }>('pagamento_cancelado', u, { tipo: 'cancelamento' });
    expect(c.protocolo).toMatch(/^BF-\d{6}-[A-Z2-9]{5}$/);
    const [p] = await q<{ situacao: string; resposta: string }>('select situacao, resposta from public.solicitacoes where protocolo = $1', [c.protocolo]);
    expect(p.situacao).toBe('respondida');
    expect(p.resposta).toMatch(/Renovação cancelada na hora/);
    expect(await minha(u)).toMatchObject({ renovacao_automatica: false, vale: true });

    const d = await contaEmTeste('desiste@e');
    await configurar(d, 'sub_desiste1');
    await cobranca(d, 'pay_desiste1', 'sub_desiste1', 'CONFIRMED');
    const conta = await servico<{ reembolsaveis: { id: string }[] }>('pagamento_conta', d);
    expect(conta.reembolsaveis.map((x) => x.id)).toEqual(['pay_desiste1']);
    const r = await servico<{ protocolo: string; total: number; pendente: boolean }>('pagamento_desistencia', d, { reembolsos: [{ id: 'pay_desiste1', valor: 39.9, forma: 'cartao', como: 'estornado' }] });
    expect(r).toMatchObject({ total: 39.9, pendente: false });
    expect(await minha(d)).toMatchObject({ situacao: 'encerrada', vale: false });
  });

  it('conta apagada: a contratação fica para cancelar na Asaas e as cobranças ficam guardadas', async () => {
    const u = await contaEmTeste('apaga@e');
    await configurar(u, 'sub_apaga1');
    await cobranca(u, 'pay_apaga1', 'sub_apaga1', 'CONFIRMED');
    await s.rpc(u, 'apagar_minha_conta', { confirmar: 'APAGAR' });
    const [c] = await q<{ apagada: boolean; encerrada: boolean }>('select conta_apagada_em is not null apagada, encerrada_em is not null encerrada from public.contratacoes where id = $1', ['sub_apaga1']);
    expect(c).toEqual({ apagada: true, encerrada: true });
    expect((await q('select 1 from public.cobrancas where id = $1 and conta_apagada_em is not null', ['pay_apaga1'])).length).toBe(1);
    expect((await q('select 1 from public.cartoes_asaas where usuario_id = $1', [u])).length).toBe(0);
    expect((await servico<{ cancelar: { id: string }[] }>('pagamento_tarefas')).cancelar.map((x) => x.id)).toContain('sub_apaga1');
  });
});

describe('mudança à mão (Painel do administrador ou SQL Editor)', () => {
  it('conta que paga pela Asaas: só cortesia ou encerrar, que param a cobrança; pagamento atrasado não desfaz a cortesia', async () => {
    const u = await contaEmTeste('amao@e');
    await configurar(u, 'sub_amao1', { prazo: 'mensal', valor: 59.9, valor_mes: 59.9, valor_sem_contrato: null, contrato: 'nenhum' });
    await cobranca(u, 'pay_amao1', 'sub_amao1', 'CONFIRMED', { valor: 59.9 });
    const pagoAte = new Date(Date.now() + 40 * 86400000).toISOString();
    // pagando à mão ou de volta ao teste: recusado (o plano e as datas seguem os pagamentos da Asaas)
    await expect(servico('definir_assinatura', u, 'ativa', 'pro', 0, 109.9, pagoAte)).rejects.toThrow(/paga pela Asaas/);
    await expect(servico('definir_assinatura', u, 'teste', null, 0, null, null, false, null, pagoAte)).rejects.toThrow(/paga pela Asaas/);
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'basico', pela_asaas: true });
    // cortesia: para a cobrança automática e a tarefa diária cancela na Asaas
    await servico('definir_assinatura', u, 'cortesia', 'pro');
    expect(await minha(u)).toMatchObject({ situacao: 'cortesia', plano: 'pro', pela_asaas: false, renovacao_automatica: false });
    const t = await servico<{ cancelar: { id: string }[] }>('pagamento_tarefas');
    expect(t.cancelar.map((x) => x.id)).toContain('sub_amao1');
    // a Asaas cobra antes de a tarefa cancelar: o pagamento fica registrado e a cortesia continua
    await cobranca(u, 'pay_amao2', 'sub_amao1', 'CONFIRMED', { valor: 59.9 });
    expect(await minha(u)).toMatchObject({ situacao: 'cortesia', plano: 'pro' });
    expect((await q<{ creditada: boolean }>(`select creditada from public.cobrancas where id = 'pay_amao2'`))[0].creditada).toBe(true);
    // sem a cobrança automática, a mudança à mão volta a valer
    await servico('definir_assinatura', u, 'ativa', 'basico', 0, 59.9, pagoAte);
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', plano: 'basico' });
  });
  it('encerrar pelo painel do administrador também para a cobrança automática', async () => {
    const u = await contaEmTeste('amao2@e');
    await configurar(u, 'sub_amao3');
    await servico('definir_assinatura', u, 'encerrada');
    expect(await minha(u)).toMatchObject({ situacao: 'encerrada', pela_asaas: false });
    expect((await servico<{ cancelar: { id: string }[] }>('pagamento_tarefas')).cancelar.map((x) => x.id)).toContain('sub_amao3');
  });
});

describe('parar no fim do contrato e trava por fazenda', () => {
  it('contrato pela Asaas: desligar a renovação mantém as parcelas e, depois da última paga, para sem custo', async () => {
    const u = await contaEmTeste('fimcontrato@e');
    await configurar(u, 'sub_fim1', { prazo: 'm12', valor: 49.9, valor_mes: 49.9 });
    await cobranca(u, 'pay_fim1', 'sub_fim1', 'CONFIRMED', { valor: 49.9 });
    // mês a mês pela Asaas não muda por aqui (vai pela função), mas o contrato pode parar no fim
    const a = await s.rpc<Assinatura>(u, 'mudar_renovacao', { p_ligar: false });
    expect(a).toMatchObject({ renovacao_automatica: false, vai_cobrar: true, pela_asaas: true });
    let t = await servico<{ parar_fim: unknown[]; fim_contrato: unknown[] }>('pagamento_tarefas');
    expect(t.parar_fim).not.toContainEqual(expect.objectContaining({ id: 'sub_fim1' }));
    // ligar de novo enquanto o contrato anda
    expect((await s.rpc<Assinatura>(u, 'mudar_renovacao', { p_ligar: true })).renovacao_automatica).toBe(true);
    await s.rpc(u, 'mudar_renovacao', { p_ligar: false });
    // última parcela paga: o período vai até o fim do contrato
    await q(`update public.assinaturas set pago_ate = contrato_ate where usuario_id = $1`, [u]);
    t = await servico('pagamento_tarefas');
    expect(t.parar_fim).toContainEqual({ id: 'sub_fim1', tipo: 'assinatura' });
    expect(t.fim_contrato).not.toContainEqual(expect.objectContaining({ id: 'sub_fim1' }));
    await servico('pagamento_parar_no_fim', 'sub_fim1');
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', pela_asaas: false, vale: true, vai_cobrar: false });
    t = await servico('pagamento_tarefas');
    expect(t.parar_fim).not.toContainEqual(expect.objectContaining({ id: 'sub_fim1' }));
    expect((t as unknown as { cancelar: { id: string }[] }).cancelar).toContainEqual(expect.objectContaining({ id: 'sub_fim1' }));
    // depois de cancelado, ligar de novo pede para escolher o plano
    await expect(s.rpc(u, 'mudar_renovacao', { p_ligar: true })).rejects.toThrow(/escolha o plano de novo/);
  });

  it('mês a mês pela Asaas: mudar_renovacao manda usar a tela (que cancela na Asaas)', async () => {
    const u = await contaEmTeste('mesames@e');
    await configurar(u, 'sub_mes1', { prazo: 'mensal', valor: 59.9, valor_mes: 59.9, valor_sem_contrato: null, contrato: 'nenhum' });
    await cobranca(u, 'pay_mes1', 'sub_mes1', 'CONFIRMED', { valor: 59.9 });
    await expect(s.rpc(u, 'mudar_renovacao', { p_ligar: false })).rejects.toThrow(/Atualize o app/);
  });

  it('o app recebe a lista das fazendas paradas e se já tem cadastro de quem paga', async () => {
    const dono = await contaEmTeste('donoparado@e');
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Parada' });
    const vaq = await s.novoUsuario('vaqparado@e');
    const cod = await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' });
    await s.rpc(vaq, 'aceitar_convite', { p_codigo: cod, meu_nome: 'Zé' });
    expect(await minha(dono)).toMatchObject({ fazendas_paradas: [], tem_cadastro: true });
    expect((await minha(vaq)).fazendas_paradas).toEqual([]);
    await q(`update public.assinaturas set teste_ate = now() - interval '1 day' where usuario_id = $1`, [dono]);
    expect((await minha(dono)).fazendas_paradas).toEqual([f]);
    expect((await minha(vaq)).fazendas_paradas).toEqual([f]);
  });

  it('o aviso do fim do teste por e-mail não vai para quem é da equipe de uma fazenda liberada', async () => {
    const dono = await contaEmTeste('donoaviso@e');
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Aviso' });
    await configurar(dono, 'sub_aviso1');
    const vaq = await s.novoUsuario('vaqaviso@e', { semAceite: true });
    await s.rpc(vaq, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    const cod = await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' });
    await s.rpc(vaq, 'aceitar_convite', { p_codigo: cod, meu_nome: 'Zé' });
    await q(`update public.assinaturas set teste_ate = now() + interval '5 days' where usuario_id in ($1, $2)`, [dono, vaq]);
    const avisos = await servico<{ usuario: string; tipo: string }[]>('pagamento_avisos');
    expect(avisos).toContainEqual(expect.objectContaining({ usuario: dono, tipo: 'fim_teste' }));
    expect(avisos).not.toContainEqual(expect.objectContaining({ usuario: vaq }));
  });
});

describe('avisos da Asaas e permissões', () => {
  it('cada aviso é tratado uma vez só', async () => {
    expect(await servico<boolean>('pagamento_evento_novo', 'evt_1', 'PAYMENT_CONFIRMED', 'payment', 'pay_x')).toBe(true);
    expect(await servico<boolean>('pagamento_evento_novo', 'evt_1', 'PAYMENT_CONFIRMED', 'payment', 'pay_x')).toBe(true); // ainda não tratado
    await servico('pagamento_evento_feito', 'evt_1', null);
    expect(await servico<boolean>('pagamento_evento_novo', 'evt_1', 'PAYMENT_CONFIRMED', 'payment', 'pay_x')).toBe(false);
    await servico('pagamento_evento_novo', 'evt_2', 'PAYMENT_CONFIRMED', 'payment', 'pay_y');
    await servico('pagamento_evento_feito', 'evt_2', 'Asaas fora do ar');
    await q(`update public.eventos_asaas set recebido_em = now() - interval '10 minutes' where id = 'evt_2'`);
    expect((await servico<{ eventos: { id: string }[] }>('pagamento_tarefas')).eventos.map((e) => e.id)).toContain('evt_2');
  });

  it('o app não chama as funções de pagamento nem lê as tabelas da Asaas', async () => {
    const u = await contaEmTeste('intruso@e');
    for (const [nome, args] of [['pagamento_conta', { p_usuario: u }], ['pagamento_cobranca', { p: {} }], ['pagamento_tarefas', {}],
      ['pagamento_configurado', { p_usuario: u, p: {} }], ['pagamento_cartao', { p_usuario: u, p_token: 'x', p_final: '1111', p_bandeira: 'Visa' }]] as const) {
      await expect(s.rpc(u, nome, args)).rejects.toThrow(/permission denied/);
    }
    for (const t of ['contratacoes', 'cobrancas', 'eventos_asaas', 'cartoes_asaas']) {
      await expect(s.como(u, () => s.pg.query(`select * from public.${t}`))).rejects.toThrow(/permission denied/);
    }
  });

  it('a migração pode rodar de novo e refaz a regra dos códigos onde uma versão antiga dela já rodou', async () => {
    // a versão anterior deste arquivo só aceitava letras e números depois do prefixo ("not valid": os testes de cima já gravaram outros)
    await s.pg.exec(`alter table public.cobrancas drop constraint cobrancas_id_check;
      alter table public.cobrancas add constraint cobrancas_id_check check (id ~ '^pay_[A-Za-z0-9]{1,40}$') not valid;`);
    const u = await contaEmTeste('de-novo@e');
    await configurar(u, 'sub_de_novo-1');
    await expect(cobranca(u, 'pay_0_de-novo', 'sub_de_novo-1', 'PENDING')).rejects.toThrow(/cobrancas_id_check/);
    await s.pg.exec(readFileSync(MIGRACAO, 'utf8'));
    expect((await cobranca(u, 'pay_0_de-novo', 'sub_de_novo-1', 'CONFIRMED')).creditou).toBe(true);
    expect(await minha(u)).toMatchObject({ situacao: 'ativa', vale: true });
    // e o app continua sem acesso
    await expect(s.rpc(u, 'pagamento_conta', { p_usuario: u })).rejects.toThrow(/permission denied/);
    await expect(s.como(u, () => s.pg.query('select * from public.cobrancas'))).rejects.toThrow(/permission denied/);
  });
});
