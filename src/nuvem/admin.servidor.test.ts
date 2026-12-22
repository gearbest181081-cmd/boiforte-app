// Painel do administrador no servidor (20261220120000_painel_administrador.sql): só quem está na tabela
// administradores (posto pelo SQL Editor) lista as contas e muda assinaturas; tudo fica registrado.
import { beforeAll, describe, expect, it } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

let s: Servidor;
const q = async <T,>(sql: string, p: unknown[] = []) => (await s.pg.query<T>(sql, p)).rows;

interface FazendaAdmin { id: string; nome: string; papel: string; pausado: boolean; plano: string; usuarios_extras: number; limite: number; pessoas: number; dono: string; fotos_mes: number; cota_foto: number }
interface ContaAdmin {
  id: string; email: string; nome: string | null; email_confirmado: boolean; admin: boolean; termos: string | null;
  assinatura: Record<string, unknown> | null; coberta_por: string | null; fazendas: FazendaAdmin[]; pedidos_abertos: number;
}
const contas = async (uid: string) => (await s.rpc<{ agora: string; contas: ContaAdmin[] }>(uid, 'admin_contas', {})).contas;
const daConta = (l: ContaAdmin[], email: string) => l.find((c) => c.email === email)!;

let adm: string;
beforeAll(async () => {
  s = await subirServidor();
  adm = await s.novoUsuario('chefe@boiforteapp.com.br');
  await q(`select public.definir_administrador('Chefe@BoiForteApp.com.br ')`);
}, 60_000);

describe('quem é administrador', () => {
  it('só o servidor liga e desliga; a pessoa só pergunta sobre si', async () => {
    const outro = await s.novoUsuario('outro@e');
    expect(await s.rpc<boolean>(adm, 'sou_administrador', {})).toBe(true);
    expect(await s.rpc<boolean>(outro, 'sou_administrador', {})).toBe(false);
    await expect(s.rpc(outro, 'definir_administrador', { p_email: 'outro@e' })).rejects.toThrow(/permission denied/);
    await expect(s.como(outro, () => s.pg.query('insert into public.administradores (usuario_id) values ($1)', [outro]))).rejects.toThrow(/permission denied/);
    await expect(s.como(outro, () => s.pg.query('select * from public.registro_admin'))).rejects.toThrow(/permission denied/);
    await expect(s.rpc(null, 'sou_administrador', {})).rejects.toThrow(/permission denied/);
    await expect(q(`select public.definir_administrador('ninguem@e')`)).rejects.toThrow(/Conta não encontrada/);
  });

  it('e-mail não confirmado não vale como administrador', async () => {
    const u = await s.novoUsuario('semconfirmar@e');
    await q(`select public.definir_administrador('semconfirmar@e')`);
    await q('update auth.users set email_confirmed_at = null where id = $1', [u]);
    expect(await s.rpc<boolean>(u, 'sou_administrador', {})).toBe(false);
    await expect(s.rpc(u, 'admin_contas', {})).rejects.toThrow(/Confirme seu e-mail/);
  });

  it('desligar tira o acesso na hora', async () => {
    const u = await s.novoUsuario('temporario@e');
    await q(`select public.definir_administrador('temporario@e')`);
    expect(await s.rpc<boolean>(u, 'sou_administrador', {})).toBe(true);
    await q(`select public.definir_administrador('temporario@e', false)`);
    expect(await s.rpc<boolean>(u, 'sou_administrador', {})).toBe(false);
    await expect(s.rpc(u, 'admin_contas', {})).rejects.toThrow(/só do administrador/);
  });
});

describe('lista de contas', () => {
  it('quem não é administrador não vê a lista, nem sem entrar', async () => {
    const u = await s.novoUsuario('curioso@e');
    await expect(s.rpc(u, 'admin_contas', {})).rejects.toThrow(/só do administrador/);
    await expect(s.rpc(null, 'admin_contas', {})).rejects.toThrow(/permission denied/);
  });

  it('mostra todas as contas com a assinatura, as fazendas e o plano de cada fazenda', async () => {
    const dono = await s.novoUsuario('dono@fazenda.com');
    await s.rpc(dono, 'aceitar_termos', { p_versao: (await q<{ v: string }>('select bf_privado.versao_vigente() v'))[0].v });
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Santa Rita', meu_nome: 'Seu Zé' });
    const vaq = await s.novoUsuario('vaqueiro@fazenda.com');
    await s.rpc(vaq, 'aceitar_convite', { p_codigo: await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' }), meu_nome: 'Tião' });
    const novo = await s.novoUsuario('google@e', { semAceite: true });
    await q(`update auth.users set raw_user_meta_data = '{"full_name":"Maria do Google"}', raw_app_meta_data = '{"providers":["google"]}' where id = $1`, [novo]);
    await s.rpc(dono, 'fazer_solicitacao', { p_tipo: 'acesso', p_descricao: '' });

    const l = await contas(adm);
    const cDono = daConta(l, 'dono@fazenda.com');
    expect(cDono.nome).toBe('Seu Zé');
    expect(cDono.assinatura).toMatchObject({ situacao: 'teste', vale: true });
    expect(cDono.termos).toBeTruthy();
    expect(cDono.pedidos_abertos).toBe(1);
    expect(cDono.fazendas).toEqual([expect.objectContaining({ id: f, nome: 'Santa Rita', papel: 'dono', plano: 'basico', pessoas: 2, limite: 2, pausado: false, dono: 'dono@fazenda.com', cota_foto: 0 })]);
    const cVaq = daConta(l, 'vaqueiro@fazenda.com');
    expect(cVaq.coberta_por).toBe('Santa Rita'); // o teste do dono está valendo: o vaqueiro usa o plano da fazenda
    expect(cVaq.fazendas[0]).toMatchObject({ papel: 'vaqueiro', dono: 'dono@fazenda.com' });
    const cNovo = daConta(l, 'google@e');
    expect(cNovo).toMatchObject({ nome: 'Maria do Google', assinatura: null, termos: null, fazendas: [], email_confirmado: true });
    expect(daConta(l, 'chefe@boiforteapp.com.br').admin).toBe(true);
    // a mais nova primeiro
    expect(l.findIndex((c) => c.email === 'google@e')).toBeLessThan(l.findIndex((c) => c.email === 'dono@fazenda.com'));
    // não sai IP, senha nem dado do rebanho
    const texto = JSON.stringify(l);
    expect(texto).not.toMatch(/encrypted_password|"ip"|aparelho/);
  });

  it('cada vez que a lista é aberta fica registrado (quem e quando)', async () => {
    const antes = (await q<{ n: number }>(`select count(*)::int n from public.registro_admin where admin_id = $1 and acao = 'ver_contas'`, [adm]))[0].n;
    await contas(adm);
    const depois = (await q<{ n: number }>(`select count(*)::int n from public.registro_admin where admin_id = $1 and acao = 'ver_contas'`, [adm]))[0].n;
    expect(depois).toBe(antes + 1);
  });
});

describe('mudar a assinatura pelo painel', () => {
  async function donoComEquipe(email: string, pessoas: number) {
    const dono = await s.novoUsuario(email);
    const f = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: `Fazenda de ${email}`, meu_nome: 'Dono' });
    if (pessoas > 2) await q(`select public.definir_plano($1, 'basico', $2)`, [f, pessoas - 2]);
    for (let i = 1; i < pessoas; i++) {
      const m = await s.novoUsuario(`${i}.${email}`);
      await s.rpc(m, 'aceitar_convite', { p_codigo: await s.rpc<string>(dono, 'criar_convite', { f, p_papel: 'vaqueiro' }), meu_nome: `P${i}` });
    }
    return { dono, f };
  }
  const ativarPro = (u: string, extra: Record<string, unknown> = {}) => s.rpc<{ assinatura: Record<string, unknown>; fazendas_mudadas: number }>(adm, 'admin_mudar_assinatura', {
    p_usuario: u, p_situacao: 'ativa', p_plano: 'pro', p_extras: 1, p_valor: 99.9 + 14.9, p_pago_ate: new Date(Date.now() + 31 * 86400000).toISOString(),
    p_renovacao: true, p_meses_contrato: 12, p_valor_sem_contrato: 109.9 + 14.9, ...extra,
  });

  it('quem não é administrador não muda nada', async () => {
    const { dono } = await donoComEquipe('esperto@e', 1);
    await expect(s.rpc(dono, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'cortesia', p_plano: 'pro' })).rejects.toThrow(/só do administrador/);
    await expect(s.rpc(dono, 'definir_assinatura', { p_usuario: dono, p_situacao: 'cortesia' })).rejects.toThrow(/permission denied/);
  });

  it('pagando no Pro: muda a assinatura, leva o plano e as vagas para a fazenda e guarda quem fez', async () => {
    const { dono, f } = await donoComEquipe('cliente@e', 1);
    const r = await ativarPro(dono);
    expect(r.fazendas_mudadas).toBe(1);
    expect(r.assinatura).toMatchObject({ situacao: 'ativa', plano: 'pro', pessoas_extras: 1, meses_contrato: 12, renovacao_automatica: true });
    expect(Number(r.assinatura.valor_mensal)).toBeCloseTo(114.8);
    expect(r.assinatura.primeira_cobranca_em).toBeTruthy();
    expect(r.assinatura.contrato_inicio).toBeTruthy();
    const [fz] = await q<{ plano: string; usuarios_extras: number }>('select plano, usuarios_extras from public.fazendas where id = $1', [f]);
    expect(fz).toEqual({ plano: 'pro', usuarios_extras: 1 });
    // o cliente vê na tela dele
    expect(await s.rpc<{ situacao: string; vale: boolean }>(dono, 'minha_assinatura', {})).toMatchObject({ situacao: 'ativa', plano: 'pro', vale: true });
    // registro do painel e histórico da conta do cliente
    const [reg] = await q<{ admin_id: string; antes: { situacao: string } | null; depois: { situacao: string; fazendas_mudadas: number } }>(
      `select admin_id, antes, depois from public.registro_admin where alvo = $1 and acao = 'mudar_assinatura'`, [dono]);
    expect(reg.admin_id).toBe(adm);
    expect(reg.depois).toMatchObject({ situacao: 'ativa', fazendas_mudadas: 1 });
    expect((await q('select 1 from public.historico_assinatura where usuario_id = $1 and acao = $2', [dono, 'definir_assinatura'])).length).toBe(1);
    expect((await q(`select 1 from public.auditoria where fazenda_id = $1 and acao = 'definir_plano'`, [f])).length).toBe(1);
  });

  it('mexer em quem já paga não reinicia a primeira cobrança nem o contrato', async () => {
    const { dono } = await donoComEquipe('fiel@e', 1);
    const a1 = (await ativarPro(dono)).assinatura;
    await q(`update public.assinaturas set primeira_cobranca_em = now() - interval '40 days', contrato_inicio = now() - interval '40 days' where usuario_id = $1`, [dono]);
    const a2 = (await ativarPro(dono, { p_extras: 2, p_valor: 99.9 + 2 * 14.9, p_valor_sem_contrato: 109.9 + 2 * 14.9 })).assinatura;
    expect(a2.pessoas_extras).toBe(2);
    expect(Date.now() - Date.parse(String(a2.primeira_cobranca_em))).toBeGreaterThan(39 * 86400000);
    expect(Date.now() - Date.parse(String(a2.contrato_inicio))).toBeGreaterThan(39 * 86400000);
    expect(a2.contrato_ate).not.toBe(a1.contrato_ate); // o fim acompanha o começo guardado (40 dias atrás + 12 meses)
    // contrato diferente (24 meses) começa de novo hoje
    const a3 = (await ativarPro(dono, { p_meses_contrato: 24, p_valor: 89.9 + 14.9 })).assinatura;
    expect(Date.now() - Date.parse(String(a3.contrato_inicio))).toBeLessThan(60_000);
  });

  it('encerrada: a fazenda volta ao Básico e quem passa das 2 vagas fica pausado (ninguém é apagado)', async () => {
    const { dono, f } = await donoComEquipe('parou@e', 3);
    await ativarPro(dono);
    await s.rpc(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'encerrada', p_plano: 'pro' });
    const [fz] = await q<{ plano: string; usuarios_extras: number }>('select plano, usuarios_extras from public.fazendas where id = $1', [f]);
    expect(fz).toEqual({ plano: 'basico', usuarios_extras: 0 });
    const m = await q<{ bloqueado: boolean }>('select bloqueado from public.membros where fazenda_id = $1 order by entrou_em', [f]);
    expect(m.map((x) => x.bloqueado)).toEqual([false, false, true]);
    const a = await s.rpc<{ situacao: string; vale: boolean; renovacao_automatica: boolean }>(dono, 'minha_assinatura', {});
    expect(a).toMatchObject({ situacao: 'encerrada', vale: false, renovacao_automatica: false });
  });

  it('cortesia Pro e cortesia Básico: sem cobrança, a fazenda acompanha o plano (com e sem IA)', async () => {
    const { dono, f } = await donoComEquipe('presente@e', 1);
    const plano = async () => (await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f]))[0].plano;
    const r = await s.rpc<{ assinatura: Record<string, unknown>; fazendas_mudadas: number }>(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'cortesia', p_plano: 'pro' });
    expect(r.fazendas_mudadas).toBe(1);
    expect(r.assinatura).toMatchObject({ situacao: 'cortesia', plano: 'pro', valor_mensal: null, pago_ate: null, renovacao_automatica: false });
    expect(await plano()).toBe('pro');
    expect(await s.rpc(dono, 'minha_assinatura', {})).toMatchObject({ situacao: 'cortesia', plano: 'pro', vale: true, vai_cobrar: false });
    await s.rpc(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'cortesia', p_plano: 'basico' });
    expect(await plano()).toBe('basico');
    expect(await s.rpc(dono, 'minha_assinatura', {})).toMatchObject({ situacao: 'cortesia', plano: 'basico', vale: true, vai_cobrar: false });
    // cortesia precisa dizer o plano
    await expect(s.rpc(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'cortesia' })).rejects.toThrow(/plano/i);
  });

  it('sem "aplicar nas fazendas", só a assinatura muda', async () => {
    const { dono, f } = await donoComEquipe('soassinatura@e', 1);
    const r = await s.rpc<{ fazendas_mudadas: number }>(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'cortesia', p_plano: 'pro', p_aplicar_fazendas: false });
    expect(r.fazendas_mudadas).toBe(0);
    expect((await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f]))[0].plano).toBe('basico');
    expect((await s.rpc<{ situacao: string; plano: string }>(dono, 'minha_assinatura', {}))).toMatchObject({ situacao: 'cortesia', plano: 'pro' });
  });

  it('teste grátis: o administrador pode estender o prazo; a fazenda fica no Básico (o teste não tem IA)', async () => {
    const { dono, f } = await donoComEquipe('maisprazo@e', 1);
    await q(`select public.definir_plano($1, 'pro', 0)`, [f]);
    const ate = new Date(Date.now() + 45 * 86400000).toISOString();
    const r = await s.rpc<{ assinatura: { situacao: string; teste_ate: string; plano: string | null } }>(adm, 'admin_mudar_assinatura', { p_usuario: dono, p_situacao: 'teste', p_teste_ate: ate });
    expect(r.assinatura.situacao).toBe('teste');
    expect(Math.abs(Date.parse(r.assinatura.teste_ate) - Date.parse(ate))).toBeLessThan(1000);
    expect((await q<{ plano: string }>('select plano from public.fazendas where id = $1', [f]))[0].plano).toBe('basico');
  });

  it('confere os campos e explica o que falta', async () => {
    const { dono } = await donoComEquipe('conferir@e', 1);
    const pago = new Date(Date.now() + 30 * 86400000).toISOString();
    const mudar = (a: Record<string, unknown>) => s.rpc(adm, 'admin_mudar_assinatura', { p_usuario: dono, ...a });
    await expect(mudar({ p_situacao: 'vip' })).rejects.toThrow(/Situação desconhecida/);
    await expect(mudar({ p_situacao: 'ativa', p_valor: 59.9, p_pago_ate: pago })).rejects.toThrow(/Escolha o plano/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'ouro', p_valor: 59.9, p_pago_ate: pago })).rejects.toThrow(/Plano desconhecido/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'basico', p_pago_ate: pago })).rejects.toThrow(/valor por mês/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'basico', p_valor: 59.9 })).rejects.toThrow(/até quando está pago/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'basico', p_valor: 59.9, p_pago_ate: '2020-01-01T00:00:00Z' })).rejects.toThrow(/fora do normal/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'basico', p_valor: 49.9, p_pago_ate: pago, p_meses_contrato: 12 })).rejects.toThrow(/preço mês a mês/);
    await expect(mudar({ p_situacao: 'ativa', p_plano: 'basico', p_valor: 49.9, p_pago_ate: pago, p_meses_contrato: 6, p_valor_sem_contrato: 59.9 })).rejects.toThrow(/12 ou 24/);
    await expect(mudar({ p_situacao: 'cortesia', p_plano: 'pro', p_meses_contrato: 12 })).rejects.toThrow(/Contrato só em assinatura paga/);
    await expect(mudar({ p_situacao: 'cortesia', p_plano: 'pro', p_extras: 49 })).rejects.toThrow(/de 0 a 48/);
    await expect(mudar({ p_situacao: 'teste', p_teste_ate: new Date(Date.now() + 400 * 86400000).toISOString() })).rejects.toThrow(/Fim do teste fora do normal/);
    await expect(s.rpc(adm, 'admin_mudar_assinatura', { p_usuario: '00000000-0000-4000-8000-999999999999', p_situacao: 'cortesia', p_plano: 'pro' })).rejects.toThrow(/Conta não encontrada/);
    // nada mudou com os pedidos recusados
    expect((await q('select 1 from public.registro_admin where alvo = $1', [dono])).length).toBe(0);
  });
});
