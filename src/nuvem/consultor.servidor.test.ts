// Regras do banco para o BoiForteApp Consultor: só quem é da fazenda, só no plano Pro e com limites.
import { describe, it, expect, beforeAll } from 'vitest';
import { subirServidor, type Servidor } from './servidorTeste';

describe('Consultor no servidor', () => {
  let s: Servidor;
  let dono: string, basico: string, estranho: string;
  let fPro: string, fBasico: string;

  beforeAll(async () => {
    s = await subirServidor();
    dono = await s.novoUsuario('dono@x');
    basico = await s.novoUsuario('basico@x');
    estranho = await s.novoUsuario('estranho@x');
    fPro = await s.rpc<string>(dono, 'criar_fazenda', { p_nome: 'Pro', meu_nome: 'Dono' });
    fBasico = await s.rpc<string>(basico, 'criar_fazenda', { p_nome: 'Básica', meu_nome: 'Bia' });
    await s.pg.query(`select public.definir_plano($1, 'pro', 0)`, [fPro]);
  }, 30000);

  it('sem login, de fora da fazenda ou no Básico: não pode', async () => {
    await expect(s.rpc(null, 'pode_usar_consultor', { f: fPro })).rejects.toThrow();
    await expect(s.rpc(estranho, 'pode_usar_consultor', { f: fPro })).rejects.toThrow('Ligue o celular');
    await expect(s.rpc(basico, 'pode_usar_consultor', { f: fBasico })).rejects.toThrow('plano Pro');
    await expect(s.rpc(dono, 'bf_contar', { p_chave: dono, p_tipo: 'consultor_dia', p_janela: new Date().toISOString() })).rejects.toThrow();
  });

  it('20 perguntas por pessoa por dia', async () => {
    for (let i = 0; i < 20; i++) expect(await s.rpc(dono, 'pode_usar_consultor', { f: fPro })).toBe(19 - i);
    await expect(s.rpc(dono, 'pode_usar_consultor', { f: fPro })).rejects.toThrow('20 perguntas de hoje');
    // a recusa não conta: continua em 20
    const r = await s.pg.query<{ c: number }>(`select contagem as c from public.limites where usuario_id = $1 and tipo = 'consultor_dia'`, [dono]);
    expect(r.rows[0].c).toBe(20);
  });

  it('600 por fazenda no mês e teto geral do dia', async () => {
    await s.pg.query(`delete from public.limites where tipo = 'consultor_dia'`);
    await s.pg.query(`update public.limites set contagem = 600 where usuario_id = $1 and tipo = 'consultor_mes'`, [fPro]);
    await expect(s.rpc(dono, 'pode_usar_consultor', { f: fPro })).rejects.toThrow('600 perguntas deste mês');
    await s.pg.query(`update public.limites set contagem = 0 where usuario_id = $1 and tipo = 'consultor_mes'`, [fPro]);
    await s.pg.query(`update public.limites set contagem = 3000 where tipo = 'consultor_total'`);
    await expect(s.rpc(dono, 'pode_usar_consultor', { f: fPro })).rejects.toThrow('muito procurado');
  });
});
