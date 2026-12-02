// WhatsApp do Dono no servidor: quem pode cadastrar, o código de confirmação, quem está na hora e os registros
// que a função "whatsapp" lê. Tenta furar como um app adulterado faria.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';
import { montarResumo, type DadosResumo } from '../resumoDia';

const uuid = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Meu = { telefone: string; diario: boolean; semanal: boolean; alertas: boolean; hora: number; dia_semana: number; confirmado: boolean; ultimo_erro: string | null } | null;
type DaVez = { fazenda_id: string; usuario_id: string; telefone: string; fazenda: string; diario: boolean; semanal: boolean; alertas: boolean; alertas_hoje: number };

describe('WhatsApp do Dono no servidor', () => {
  let s: Servidor;
  let ana: string, gil: string, vito: string, beto: string;
  let fa: string, fb: string;
  const salvar = (u: string, f: string, tel: string, extra: Record<string, unknown> = {}) =>
    s.rpc<Meu>(u, 'salvar_whatsapp', { f, p_telefone: tel, p_diario: true, p_semanal: true, p_alertas: true, p_hora: 6, p_dia_semana: 1, ...extra });
  /** Como a função do servidor (service_role). */
  async function servico<T>(sql: string, args: unknown[] = []): Promise<T[]> {
    await s.pg.exec('set role service_role');
    try { return (await s.pg.query<T>(sql, args)).rows; } finally { await s.pg.exec('reset role'); }
  }
  const codigo = (f: string, u: string, c: string) => servico(`select public.whatsapp_guardar_codigo($1, $2, $3)`, [f, u, c]);
  const daVez = (hoje: string, hora: number, dia: number) => servico<DaVez>(`select * from public.whatsapp_da_vez($1, $2, $3)`, [hoje, hora, dia]);

  beforeAll(async () => {
    s = await subirServidor();
    [ana, gil, vito, beto] = await Promise.all(['ana', 'gil', 'vito', 'beto'].map((n) => s.novoUsuario(n + '@x')));
    fa = await s.rpc<string>(ana, 'criar_fazenda', { p_nome: 'Boa Vista', meu_nome: 'Ana' });
    fb = await s.rpc<string>(beto, 'criar_fazenda', { p_nome: 'Santa Rita', meu_nome: 'Beto' });
    await s.pg.query(`select public.definir_plano($1, 'pro', 4)`, [fa]);
    await s.rpc(gil, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'gerente' }), meu_nome: 'Gil' });
    await s.rpc(vito, 'aceitar_convite', { p_codigo: await s.rpc<string>(ana, 'criar_convite', { f: fa, p_papel: 'vaqueiro' }), meu_nome: 'Vito' });
  }, 30000);

  it('ninguém lê nem grava a tabela direto', async () => {
    await expect(s.como(ana, () => s.pg.query('select * from public.whatsapp'))).rejects.toThrow(/permission denied/);
    await expect(s.como(ana, () => s.pg.query(`insert into public.whatsapp (fazenda_id, usuario_id, telefone) values ($1, $2, '5562999998888')`, [fa, ana]))).rejects.toThrow(/permission denied/);
  });

  it('dono e gerente cadastram; vaqueiro e quem é de fora, não', async () => {
    const m = await salvar(ana, fa, '(62) 99999-8888');
    expect(m).toMatchObject({ telefone: '5562999998888', diario: true, hora: 6, confirmado: false });
    expect(await salvar(gil, fa, '62 3333-4444', { p_semanal: false, p_hora: 7 })).toMatchObject({ telefone: '556233334444', semanal: false, hora: 7 });
    await expect(salvar(vito, fa, '62999997777')).rejects.toThrow(/Só o dono ou o gerente/);
    await expect(salvar(beto, fa, '62999997777')).rejects.toThrow(/Só o dono ou o gerente/);
    await expect(salvar(ana, fa, '9999-8888')).rejects.toThrow(/Confira o número/);
    await expect(salvar(ana, fa, '62999998888', { p_hora: 23 })).rejects.toThrow(/entre 5h e 21h/);
    // cada um vê só o seu
    expect((await s.rpc<Meu>(gil, 'meu_whatsapp', { f: fa }))!.telefone).toBe('556233334444');
    expect(await s.rpc<Meu>(beto, 'meu_whatsapp', { f: fa })).toBeNull();
  });

  it('não pega o código pela API e confirma só com o código certo', async () => {
    // pedir o código só devolve o número (quem manda o código é a função, como service_role)
    expect(await s.rpc<string>(ana, 'pedir_codigo_whatsapp', { f: fa })).toBe('5562999998888');
    await expect(s.rpc(ana, 'whatsapp_guardar_codigo', { f: fa, u: ana, p_codigo: '123456' })).rejects.toThrow(/permission denied/);
    await codigo(fa, ana, '482913');
    expect(await s.rpc(ana, 'confirmar_whatsapp', { f: fa, p_codigo: '000000' })).toMatchObject({ ok: false, erro: /errado/ });
    // o código da Ana não serve para o Gil
    await codigo(fa, gil, '111111');
    expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '482913' })).toMatchObject({ ok: false });
    expect(await s.rpc(ana, 'confirmar_whatsapp', { f: fa, p_codigo: '482-913' })).toMatchObject({ ok: true, confirmado: true });
    // código usado não serve de novo
    expect(await s.rpc(ana, 'confirmar_whatsapp', { f: fa, p_codigo: '482913' })).toMatchObject({ ok: false, erro: /vencido/ });
  });

  it('5 erros matam o código; trocar o número pede confirmação de novo', async () => {
    await codigo(fa, gil, '222222');
    for (let i = 0; i < 4; i++) expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '999999' })).toMatchObject({ ok: false, erro: /Confira/ });
    expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '999999' })).toMatchObject({ ok: false, erro: /5 vezes/ });
    expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '222222' })).toMatchObject({ ok: false, erro: /vencido/ });
    await codigo(fa, gil, '333333');
    expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '333333' })).toMatchObject({ ok: true });
    expect(await salvar(gil, fa, '62 3333-4444', { p_semanal: false, p_hora: 7, p_alertas: false })).toMatchObject({ confirmado: true }); // mesmo número
    expect(await salvar(gil, fa, '62 98888-7777', { p_semanal: false, p_hora: 7, p_alertas: false })).toMatchObject({ confirmado: false });
    await codigo(fa, gil, '444444');
    expect(await s.rpc(gil, 'confirmar_whatsapp', { f: fa, p_codigo: '444444' })).toMatchObject({ ok: true });
  });

  it('limita os pedidos de código', async () => {
    await s.pg.query(`delete from public.limites where tipo like 'whatsapp%'`);
    for (let i = 0; i < 3; i++) await s.rpc(gil, 'pedir_codigo_whatsapp', { f: fa });
    await expect(s.rpc(gil, 'pedir_codigo_whatsapp', { f: fa })).rejects.toThrow(/Muitas tentativas/);
  });

  it('quem está na hora: resumo do dia, da semana e avisos', async () => {
    // terça 01/12, 6h: a Ana (6h) recebe o do dia; o Gil (7h, sem semanal, sem avisos) ainda não
    let v = await daVez('2026-12-01', 6, 2);
    expect(v.map((x) => [x.usuario_id, x.diario, x.semanal, x.alertas])).toEqual([[ana, true, false, false]]);
    expect(v[0]).toMatchObject({ fazenda: 'Boa Vista', telefone: '5562999998888' });
    await servico(`select public.whatsapp_marcar($1, $2, 'diario', '2026-12-01')`, [fa, ana]);
    v = await daVez('2026-12-01', 7, 2);
    expect(v.find((x) => x.usuario_id === ana)).toMatchObject({ diario: false, alertas: true });
    expect(v.find((x) => x.usuario_id === gil)).toMatchObject({ diario: true });
    // segunda: o da semana; até 3 horas depois ainda manda; depois, não
    expect((await daVez('2026-12-07', 9, 1)).find((x) => x.usuario_id === ana)).toMatchObject({ semanal: true, diario: true });
    expect((await daVez('2026-12-07', 10, 1)).find((x) => x.usuario_id === ana)).toMatchObject({ semanal: false, diario: false });
    // avisos: no máximo 3 por dia, com 2 horas entre eles
    await servico(`select public.whatsapp_marcar($1, $2, 'alerta', '2026-12-01', '{"lote # perdeu peso":"2026-12-01"}')`, [fa, ana]);
    expect((await daVez('2026-12-01', 9, 2)).find((x) => x.usuario_id === ana)).toBeUndefined();
    await s.pg.query(`update public.whatsapp set ultimo_alerta = now() - interval '3 hours', alertas_hoje = 3 where usuario_id = $1`, [ana]);
    expect((await daVez('2026-12-01', 12, 2)).find((x) => x.usuario_id === ana)).toBeUndefined();
    expect((await daVez('2026-12-02', 12, 3)).find((x) => x.usuario_id === ana)).toMatchObject({ alertas: true, alertas_hoje: 0 });
    // de noite, não
    expect((await daVez('2026-12-02', 21, 3)).find((x) => x.usuario_id === ana)).toBeUndefined();
  });

  it('vaqueiro, pausado ou fora da fazenda para de receber', async () => {
    await s.rpc(ana, 'mudar_papel', { f: fa, usuario: gil, p_papel: 'vaqueiro' });
    expect((await daVez('2026-12-03', 7, 4)).some((x) => x.usuario_id === gil)).toBe(false);
    await s.rpc(ana, 'mudar_papel', { f: fa, usuario: gil, p_papel: 'gerente' });
    expect((await daVez('2026-12-03', 7, 4)).some((x) => x.usuario_id === gil)).toBe(true);
    await s.rpc(ana, 'remover_membro', { f: fa, usuario: gil });
    expect((await s.pg.query(`select 1 from public.whatsapp where usuario_id = $1`, [gil])).rows).toHaveLength(0);
  });

  it('parar de receber', async () => {
    await salvar(beto, fb, '11 98888-1111');
    await s.rpc(beto, 'parar_whatsapp', { f: fb });
    expect(await s.rpc(beto, 'meu_whatsapp', { f: fb })).toBeNull();
  });

  it('teste só com número confirmado', async () => {
    await salvar(beto, fb, '11 98888-1111');
    await expect(s.rpc(beto, 'pedir_teste_whatsapp', { f: fb })).rejects.toThrow(/Confirme o número/);
    expect(await s.rpc(ana, 'pedir_teste_whatsapp', { f: fa })).toEqual({ telefone: '5562999998888', fazenda: 'Boa Vista' });
  });

  it('a função lê os registros da fazenda (sem os apagados) e o resumo sai igual ao do app', async () => {
    const ops = [
      { tabela: 'propriedades', gid: uuid(1), op: 'put', dados: { nome: 'Boa Vista', criadoEm: 0 } },
      { tabela: 'lotes', gid: uuid(2), op: 'put', dados: { propriedadeId: uuid(1), nome: 'Bois', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 40, dataEntrada: '2026-09-01', gmdMeta: 1, criadoEm: 0 } },
      { tabela: 'pesagens', gid: uuid(3), op: 'put', dados: { loteId: uuid(2), data: '2026-09-01', tipo: 'media', pesoMedio: 400, qtdPesada: 40, criadoEm: 0 } },
      { tabela: 'pesagens', gid: uuid(4), op: 'put', dados: { loteId: uuid(2), data: '2026-11-01', tipo: 'media', pesoMedio: 390, qtdPesada: 40, criadoEm: 0 } },
      { tabela: 'lotes', gid: uuid(5), op: 'put', dados: { propriedadeId: uuid(1), nome: 'Apagado', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 99, dataEntrada: '2026-09-01', criadoEm: 0 } },
    ];
    const r = await s.rpc<{ ok: boolean }[]>(ana, 'enviar_alteracoes', { f: fa, ops });
    expect(r.every((x) => x.ok)).toBe(true);
    await s.rpc(ana, 'enviar_alteracoes', { f: fa, ops: [{ tabela: 'lotes', gid: uuid(5), op: 'del' }] });
    await expect(s.rpc(ana, 'whatsapp_registros', { f: fa })).rejects.toThrow(/permission denied/);
    const [{ whatsapp_registros: reg }] = await servico<{ whatsapp_registros: Record<string, Record<string, unknown>[]> }>(`select public.whatsapp_registros($1)`, [fa]);
    expect(reg.lotes.map((l) => l.nome)).toEqual(['Bois']);
    expect(reg.lotes[0].id).toBe(uuid(2));
    expect(reg.pesagens.every((p) => p.loteId === uuid(2))).toBe(true);
    expect(reg.propriedades).toBeUndefined();
    const vazio = { lotes: [], pesagens: [], formulas: [], ingredientes: [], fornecimentos: [], movimentos: [], sanidade: [], lembretes: [], anotacoes: [], animais: [], grupos: [], vendas: [], reproducao: [], pesosCria: [], desmamas: [], estacoes: [] };
    const d = { ...vazio, ...reg, fazenda: 'Boa Vista', hoje: '2026-12-01' } as unknown as DadosResumo;
    const res = montarResumo(d);
    expect(res.rebanho).toBe('40 cabeças em 1 lote, peso médio 390 kg.');
    expect(res.avisos.map((a) => a.titulo)).toContain('Bois perdeu peso');
  });
});
