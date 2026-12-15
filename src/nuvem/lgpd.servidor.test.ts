// LGPD, termos e assinatura no servidor (20261214120000_lgpd_termos_assinatura.sql):
// aceite com versão e IP pego do cabeçalho, trava para entrar numa fazenda, teste grátis de 30 dias (uma vez por e-mail),
// pedidos do titular com protocolo, desistência que para a renovação, registro de acesso e "meus dados".
import { beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { VERSAO_LEGAL } from '../legal/documentos';

let s: Servidor;
const q = async <T,>(sql: string, p: unknown[] = []) => (await s.pg.query<T>(sql, p)).rows;
/** Roda como a pessoa, com os cabeçalhos que o Supabase põe em request.headers. */
async function comCabecalhos<T>(uid: string, h: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  await s.pg.query(`select set_config('request.headers', $1, false)`, [JSON.stringify(h)]);
  try { return await s.como(uid, fn); } finally { await s.pg.query(`select set_config('request.headers', '', false)`); }
}
const dias = (a: string | Date, b: string | Date) => (new Date(a).getTime() - new Date(b).getTime()) / 86400000;

beforeAll(async () => { s = await subirServidor(); }, 60_000);

describe('aceite dos termos', () => {
  it('a versão do app é a que está em vigor no servidor', async () => {
    const u = await s.novoUsuario('vigente@e', { semAceite: true });
    const r = await s.rpc<{ vigente: string; versao: string | null }>(u, 'meu_aceite', {});
    expect(r.vigente).toBe(VERSAO_LEGAL);
    expect(r.versao).toBeNull();
  });

  it('guarda versão, resumos dos textos, IP e aparelho vindos do servidor; começa o teste de 30 dias', async () => {
    const u = await s.novoUsuario('ana@e', { semAceite: true });
    await comCabecalhos(u, { 'x-forwarded-for': '6.6.6.6, 200.1.2.3', 'user-agent': 'Celular Teste' }, () =>
      s.pg.query(`select public.aceitar_termos($1, now() - interval '2 hours')`, [VERSAO_LEGAL]));
    const [a] = await q<{ versao: string; ip: string; aparelho: string; email: string; documentos: Record<string, string>; no_celular: number }>(
      `select versao, ip, aparelho, email, documentos, extract(epoch from now() - aceito_no_celular_em)::int no_celular from public.aceites where usuario_id = $1`, [u]);
    expect(a).toMatchObject({ versao: VERSAO_LEGAL, ip: '200.1.2.3', aparelho: 'Celular Teste', email: 'ana@e' });
    expect(Object.keys(a.documentos)).toContain('privacidade');
    expect(a.no_celular).toBeGreaterThan(7000);
    const ass = await s.rpc<{ situacao: string; teste_ate: string; agora: string; vale: boolean }>(u, 'minha_assinatura', {});
    expect(ass.situacao).toBe('teste');
    expect(ass.vale).toBe(true);
    expect(dias(ass.teste_ate, ass.agora)).toBeCloseTo(30, 1);
    expect((await s.rpc<{ versao: string }>(u, 'meu_aceite', {})).versao).toBe(VERSAO_LEGAL);
    // aceitar de novo não reinicia o teste
    await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    expect((await s.rpc<{ teste_ate: string }>(u, 'minha_assinatura', {})).teste_ate).toBe(ass.teste_ate);
  });

  it('o cf-connecting-ip vale mais que o x-forwarded-for', async () => {
    const u = await s.novoUsuario('cf@e', { semAceite: true });
    await comCabecalhos(u, { 'cf-connecting-ip': '189.9.9.9', 'x-forwarded-for': '1.1.1.1' }, () =>
      s.pg.query('select public.aceitar_termos($1)', [VERSAO_LEGAL]));
    expect((await q<{ ip: string }>('select ip from public.aceites where usuario_id = $1', [u]))[0].ip).toBe('189.9.9.9');
  });

  it('recusa versão que o servidor não conhece', async () => {
    const u = await s.novoUsuario('velha@e', { semAceite: true });
    await expect(s.rpc(u, 'aceitar_termos', { p_versao: '2020-01-01' })).rejects.toThrow(/Versão dos termos desconhecida/);
  });

  it('ninguém lê, muda ou apaga os aceites pela API', async () => {
    const u = await s.novoUsuario('api@e');
    await expect(s.como(u, () => s.pg.query('select * from public.aceites'))).rejects.toThrow(/permission denied/);
    await expect(s.como(u, () => s.pg.query('delete from public.aceites'))).rejects.toThrow(/permission denied/);
    await expect(s.como(u, () => s.pg.query("update public.assinaturas set situacao = 'cortesia'"))).rejects.toThrow(/permission denied/);
  });

  it('sem aceite não cria fazenda nem entra por convite; com aceite, entra', async () => {
    const sem = await s.novoUsuario('sem@e', { semAceite: true });
    await expect(s.rpc(sem, 'criar_fazenda', { p_nome: 'Sem Termos', meu_nome: 'Sem' })).rejects.toThrow(/aceite os Termos/);
    const dono = await s.novoUsuario('dono@e');
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Com Termos', meu_nome: 'Dono' });
    const cod = await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' });
    await expect(s.rpc(sem, 'aceitar_convite', { p_codigo: cod, meu_nome: 'Sem' })).rejects.toThrow(/aceite os Termos/);
    await s.rpc(sem, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    expect(await s.rpc<string>(sem, 'aceitar_convite', { p_codigo: cod, meu_nome: 'Sem' })).toBe(f);
  });

  it('o aceite fica guardado quando a conta é apagada, com a data do fim da conta', async () => {
    const u = await s.novoUsuario('apaga@e', { semAceite: true });
    await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    await s.rpc(u, 'fazer_solicitacao', { p_tipo: 'eliminacao', p_descricao: 'apaguem tudo' });
    await s.rpc(u, 'apagar_minha_conta', { confirmar: 'APAGAR' });
    const [a] = await q<{ apagada: boolean }>('select conta_apagada_em is not null apagada from public.aceites where usuario_id = $1', [u]);
    expect(a.apagada).toBe(true);
    expect((await q('select 1 from public.assinaturas where usuario_id = $1', [u])).length).toBe(0);
    const [p] = await q<{ apagada: boolean }>('select conta_apagada_em is not null apagada from public.solicitacoes where usuario_id = $1', [u]);
    expect(p.apagada).toBe(true);
    // a limpeza só leva o que passou de 5 anos
    await q(`update public.aceites set conta_apagada_em = now() - interval '5 years 1 day' where usuario_id = $1`, [u]);
    const r = (await q<{ r: Record<string, number> }>('select public.apagar_registros_vencidos() r'))[0].r;
    expect(r.aceites).toBe(1);
    expect(r.solicitacoes).toBe(0);
  });

  it('o teste grátis vale uma vez por e-mail (apagar e criar de novo não dá outro)', async () => {
    const u1 = await s.novoUsuario('repete@e', { semAceite: true });
    await s.rpc(u1, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    await s.rpc(u1, 'apagar_minha_conta', { confirmar: 'APAGAR' });
    const u2 = await s.novoUsuario('Repete@e', { semAceite: true });
    await s.rpc(u2, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    const a = await s.rpc<{ situacao: string; vale: boolean }>(u2, 'minha_assinatura', {});
    expect(a.situacao).toBe('teste');
    expect(a.vale).toBe(false);
  });
});

describe('assinatura', () => {
  it('quem é da equipe usa o plano da fazenda (coberta_por)', async () => {
    const dono = await s.novoUsuario('dono2@e', { semAceite: true });
    await s.rpc(dono, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Santa Fé', meu_nome: 'Dono' });
    const vaq = await s.novoUsuario('vaq2@e');
    await s.rpc(vaq, 'aceitar_convite', { p_codigo: await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' }), meu_nome: 'Vaq' });
    expect((await s.rpc<{ coberta_por: string }>(vaq, 'minha_assinatura', {})).coberta_por).toBe('Santa Fé');
    expect((await s.rpc<{ coberta_por: string | null }>(dono, 'minha_assinatura', {})).coberta_por).toBeNull();
  });

  it('só o servidor muda a assinatura; o cliente cancela e religa a renovação, com histórico', async () => {
    const u = await s.novoUsuario('paga@e', { semAceite: true });
    await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    await expect(s.rpc(u, 'definir_assinatura', { p_usuario: u, p_situacao: 'cortesia' })).rejects.toThrow(/permission denied/);
    await expect(s.rpc(u, 'mudar_renovacao', { p_ligar: false })).rejects.toThrow(/não tem assinatura ativa/);
    await q(`select public.definir_assinatura($1, 'ativa', 'pro', 0, 89.90, now() + interval '20 days', true, now() - interval '10 days')`, [u]);
    const r = await s.rpc<{ renovacao_automatica: boolean; plano: string }>(u, 'mudar_renovacao', { p_ligar: false });
    expect(r).toMatchObject({ renovacao_automatica: false, plano: 'pro' });
    expect((await s.rpc<{ renovacao_automatica: boolean }>(u, 'mudar_renovacao', { p_ligar: true })).renovacao_automatica).toBe(true);
    const h = await q<{ acao: string; quem: string }>('select acao, quem from public.historico_assinatura where usuario_id = $1 order by id', [u]);
    expect(h.map((x) => `${x.quem}:${x.acao}`)).toEqual(['servidor:teste_gratis', 'servidor:definir_assinatura', 'cliente:cancelou_renovacao', 'cliente:ligou_renovacao']);
  });

  it('desistência: dentro de 7 dias da primeira cobrança, para a renovação e dá protocolo', async () => {
    const u = await s.novoUsuario('desiste@e');
    await q(`select public.definir_assinatura($1, 'ativa', 'basico', 0, 39.90, now() + interval '27 days', true, now() - interval '3 days')`, [u]);
    const r = await s.rpc<{ protocolo: string; dentro_do_prazo: boolean }>(u, 'fazer_solicitacao', { p_tipo: 'arrependimento', p_descricao: 'Não era o que eu queria' });
    expect(r.protocolo).toMatch(/^BF-\d{6}-[A-Z2-9]{5}$/);
    expect(r.dentro_do_prazo).toBe(true);
    expect((await s.rpc<{ renovacao_automatica: boolean }>(u, 'minha_assinatura', {})).renovacao_automatica).toBe(false);
    // depois dos 7 dias, o pedido é registrado como fora do prazo
    const v = await s.novoUsuario('tarde@e');
    await q(`select public.definir_assinatura($1, 'ativa', 'basico', 0, 39.90, now() + interval '20 days', true, now() - interval '10 days')`, [v]);
    expect((await s.rpc<{ dentro_do_prazo: boolean }>(v, 'fazer_solicitacao', { p_tipo: 'arrependimento' })).dentro_do_prazo).toBe(false);
  });

  it('contrato de 12 ou 24 meses: fim calculado, custo de saída proporcional e zero nos 7 primeiros dias', async () => {
    const u = await s.novoUsuario('contrato@e');
    // Básico 24 meses a 39,90; sem contrato 59,90 (desconto de 20 por mês). Começou há 5 meses e meio: 6 parcelas cobradas.
    await q(`select public.definir_assinatura($1, 'ativa', 'basico', 0, 39.90, now() + interval '15 days', true, now() - interval '5 months 15 days',
               null, 24, 59.90, now() - interval '5 months 15 days')`, [u]);
    const a = await s.rpc<{ meses_contrato: number; contrato_inicio: string; contrato_ate: string; custo_saida: number; vai_cobrar: boolean }>(u, 'minha_assinatura', {});
    expect(a.meses_contrato).toBe(24);
    expect(dias(a.contrato_ate, a.contrato_inicio)).toBeGreaterThan(729);
    expect(dias(a.contrato_ate, a.contrato_inicio)).toBeLessThan(732);
    expect(Number(a.custo_saida)).toBe(90); // 20 × 6 × 18 ÷ 24
    // desligar a renovação no meio do contrato não para as parcelas: só não continua depois do fim
    const b = await s.rpc<{ vai_cobrar: boolean; custo_saida: number }>(u, 'mudar_renovacao', { p_ligar: false });
    expect(b.vai_cobrar).toBe(true);
    // pedir para sair agora: o custo calculado pelo servidor fica no pedido
    const p = await s.rpc<{ protocolo: string; valor: number }>(u, 'fazer_solicitacao', { p_tipo: 'cancelamento', p_descricao: 'Vou vender a fazenda' });
    expect(Number(p.valor)).toBe(90);
    const [m] = await s.rpc<{ tipo: string; valor: number }[]>(u, 'minhas_solicitacoes', {});
    expect(Number(m.valor)).toBe(90);
    // nos 7 primeiros dias do contrato, sair não custa nada (desistência)
    const v = await s.novoUsuario('contrato-novo@e');
    await q(`select public.definir_assinatura($1, 'ativa', 'pro', 0, 99.90, now() + interval '27 days', true, now() - interval '3 days',
               null, 12, 109.90, now() - interval '3 days')`, [v]);
    expect(Number((await s.rpc<{ custo_saida: number }>(v, 'minha_assinatura', {})).custo_saida)).toBe(0);
    // o maior custo é no meio do contrato: 12 meses, desconto 10, 6 parcelas → 10 × 6 × 6 ÷ 12 = 30
    await q(`update public.assinaturas set contrato_inicio = now() - interval '5 months 10 days' where usuario_id = $1`, [v]);
    expect(Number((await s.rpc<{ custo_saida: number }>(v, 'minha_assinatura', {})).custo_saida)).toBe(30);
    await expect(q(`select public.definir_assinatura($1, 'ativa', 'pro', 0, 99.90, null, true, null, null, 6, 109.90)`, [v])).rejects.toThrow(/12 ou 24/);
  });

  it('aviso do fim do contrato 30 dias antes; parcela do contrato avisa mesmo com a renovação desligada', async () => {
    const u = await s.novoUsuario('fimcontrato@e');
    await q(`select public.definir_assinatura($1, 'ativa', 'basico', 0, 49.90, now() + interval '20 days', false, now() - interval '11 months 10 days',
               null, 12, 59.90, now() - interval '11 months 10 days')`, [u]);
    const tipos = async () => (await q<{ tipo: string }>(`select tipo from public.avisos_para_enviar('email') where usuario_id = $1 order by tipo`, [u])).map((x) => x.tipo);
    expect(await tipos()).toEqual(['fim_contrato']);
    await q(`update public.assinaturas set pago_ate = now() + interval '5 days', contrato_ate = now() + interval '25 days' where usuario_id = $1`, [u]);
    expect(await tipos()).toEqual(['fim_contrato', 'renovacao']);
    const ref = (await q<{ d: string }>(`select to_char((contrato_ate at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') d from public.assinaturas where usuario_id = $1`, [u]))[0].d;
    await s.rpc(u, 'registrar_aviso_assinatura', { p_tipo: 'fim_contrato', p_referencia: ref });
    expect((await q(`select 1 from public.avisos_assinatura where usuario_id = $1 and tipo = 'fim_contrato'`, [u])).length).toBe(1);
  });

  it('o aviso do app fica registrado uma vez; a lista de e-mails a mandar respeita o que já foi enviado', async () => {
    const u = await s.novoUsuario('aviso@e', { semAceite: true });
    await s.rpc(u, 'aceitar_termos', { p_versao: VERSAO_LEGAL });
    await q(`update public.assinaturas set teste_ate = now() + interval '5 days' where usuario_id = $1`, [u]);
    const ref = (await q<{ d: string }>(`select to_char((teste_ate at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') d from public.assinaturas where usuario_id = $1`, [u]))[0].d;
    await s.rpc(u, 'registrar_aviso_assinatura', { p_tipo: 'fim_teste', p_referencia: ref });
    await s.rpc(u, 'registrar_aviso_assinatura', { p_tipo: 'fim_teste', p_referencia: ref });
    expect((await q('select 1 from public.avisos_assinatura where usuario_id = $1', [u])).length).toBe(1);
    await expect(s.rpc(u, 'registrar_aviso_assinatura', { p_tipo: 'qualquer', p_referencia: ref })).rejects.toThrow(/Aviso desconhecido/);
    const lista = () => q<{ usuario_id: string; tipo: string }>(`select usuario_id, tipo from public.avisos_para_enviar('email') where usuario_id = $1`, [u]);
    expect((await lista()).map((x) => x.tipo)).toEqual(['fim_teste']);
    await q(`select public.marcar_aviso_enviado($1, 'fim_teste', $2::date, 'email')`, [u, ref]);
    expect(await lista()).toEqual([]);
  });
});

describe('pedidos do titular (LGPD)', () => {
  it('cria o pedido com protocolo e prazo de 15 dias; a pessoa vê só os seus; o servidor responde', async () => {
    const u = await s.novoUsuario('titular@e');
    const outro = await s.novoUsuario('outro@e');
    const r = await s.rpc<{ protocolo: string; prazo: string }>(u, 'fazer_solicitacao', { p_tipo: 'acesso', p_descricao: 'Quero meus dados' });
    expect(dias(r.prazo, new Date())).toBeCloseTo(15, 0);
    await expect(s.rpc(u, 'fazer_solicitacao', { p_tipo: 'inventado' })).rejects.toThrow(/desconhecido/);
    await expect(s.rpc(u, 'fazer_solicitacao', { p_tipo: 'outro_lgpd', p_descricao: 'x'.repeat(2001) })).rejects.toThrow(/2.000/);
    expect((await s.rpc<unknown[]>(outro, 'minhas_solicitacoes', {}))).toEqual([]);
    await expect(s.rpc(u, 'responder_solicitacao', { p_protocolo: r.protocolo, p_situacao: 'respondida', p_resposta: 'x' })).rejects.toThrow(/permission denied/);
    await q(`select public.responder_solicitacao($1, 'respondida', 'Mandamos o arquivo.')`, [r.protocolo]);
    const [m] = await s.rpc<{ protocolo: string; situacao: string; resposta: string }[]>(u, 'minhas_solicitacoes', {});
    expect(m).toMatchObject({ protocolo: r.protocolo, situacao: 'respondida', resposta: 'Mandamos o arquivo.' });
  });

  it('meus_dados mostra conta, fazendas, assinatura, aceites, pedidos e acessos', async () => {
    const u = await s.novoUsuario('meus@e', { semAceite: true });
    await comCabecalhos(u, { 'x-forwarded-for': '177.7.7.7' }, async () => {
      await s.pg.query('select public.aceitar_termos($1)', [VERSAO_LEGAL]);
      await s.pg.query('select public.registrar_acesso()');
      await s.pg.query('select public.registrar_acesso()'); // mesmo IP na mesma hora: não repete
    });
    await s.rpc(u, 'criar_fazenda', { p_nome: 'Minha', meu_nome: 'Eu' });
    await s.rpc(u, 'fazer_solicitacao', { p_tipo: 'confirmacao' });
    const d = await s.rpc<Record<string, unknown>>(u, 'meus_dados', {});
    expect(d.conta).toMatchObject({ id: u, email: 'meus@e' });
    expect(d.fazendas).toEqual([expect.objectContaining({ fazenda: 'Minha', papel: 'dono' })]);
    expect(d.assinatura).toMatchObject({ situacao: 'teste' });
    expect(d.aceites).toEqual([expect.objectContaining({ versao: VERSAO_LEGAL, ip: '177.7.7.7' })]);
    expect(d.solicitacoes).toHaveLength(1);
    expect(d.acessos_ultimos_6_meses).toBe(1);
    expect(JSON.stringify(d)).not.toContain('outro@e');
  });

  it('registro de acesso guarda IP e hora e apaga o que passou de 6 meses', async () => {
    const u = await s.novoUsuario('acesso@e');
    await q(`insert into public.acessos (usuario_id, em, ip) values ($1, now() - interval '7 months', '1.2.3.4')`, [u]);
    await comCabecalhos(u, { 'x-forwarded-for': '9.8.7.6' }, () => s.pg.query('select public.registrar_acesso()'));
    const r = await q<{ ip: string }>('select ip from public.acessos where usuario_id = $1', [u]);
    expect(r.map((x) => x.ip)).toEqual(['9.8.7.6']);
  });

  it('quem não entrou não chama nada disso', async () => {
    await expect(s.rpc(null, 'meus_dados', {})).rejects.toThrow(/permission denied/);
    await expect(s.rpc(null, 'aceitar_termos', { p_versao: VERSAO_LEGAL })).rejects.toThrow(/permission denied/);
  });
});
