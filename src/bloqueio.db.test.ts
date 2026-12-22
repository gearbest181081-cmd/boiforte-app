// Trava de "só ver e baixar" no banco do celular: com a assinatura parada, o que a pessoa lança é recusado na hora
// (com a mesma frase do servidor); o que vem da nuvem continua entrando. Quando volta a valer, o que o servidor
// tinha recusado por causa da assinatura sobe sozinho na próxima sincronização.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { BoiForteDB, db, semAnotar, usarBanco } from './db';
import { ASSINATURA_PARADA, definirParada, MSG_PARADA } from './bloqueio';
import { sincronizar, type Transporte } from './nuvem/sinc';
import { mensagemDeErro } from './components/ui';

let n = 0;
const novoBanco = () => { const b = new BoiForteDB(`trava-${++n}`); usarBanco(b); return b; };
afterEach(() => definirParada(false));

describe('trava de só ver e baixar', () => {
  it('recusa o que a pessoa lança e deixa entrar o que vem da nuvem', async () => {
    novoBanco();
    definirParada(true);
    await expect(db.propriedades.add({ nome: 'Sede', criadoEm: 0 } as never)).rejects.toThrow(MSG_PARADA);
    // dentro de uma transação de várias tabelas também, e o aviso de erro mostra a frase como está
    const erro = await db.transaction('rw', db.propriedades, db.lotes, async () => { await db.propriedades.add({ nome: 'X', criadoEm: 0 } as never); }).catch((e) => e);
    expect(mensagemDeErro(erro)).toBe(MSG_PARADA);
    expect(await db.propriedades.count()).toBe(0);
    await semAnotar(['propriedades'], () => db.propriedades.add({ nome: 'Da nuvem', criadoEm: 0 } as never));
    expect(await db.propriedades.count()).toBe(1);
    expect(await db.pendentes.count()).toBe(0);
    definirParada(false);
    await db.propriedades.add({ nome: 'Depois de pagar', criadoEm: 0 } as never);
    expect(await db.pendentes.count()).toBe(1);
  });

  it('o que o servidor recusou com a assinatura parada sobe sozinho quando volta a valer', async () => {
    novoBanco();
    await db.sincEstado.put({ chave: 'fazenda', valor: { id: 'f1', nome: 'Fazenda', papel: 'dono' } });
    await db.propriedades.add({ nome: 'Lançada sem internet', criadoEm: 0 } as never);
    const [p] = await db.pendentes.toArray();
    await db.pendentes.put({ ...p, erro: `${ASSINATURA_PARADA}: dá para ver e baixar os dados, mas não lançar nada novo até o dono regularizar.` });
    const enviados: string[] = [];
    const t: Transporte = {
      enviar: async (_f, ops) => { enviados.push(...ops.map((o) => o.tabela)); return ops.map((o) => ({ tabela: o.tabela, gid: o.gid, ok: true, versao: 1 })); },
      baixar: async () => [],
    };
    definirParada(true);
    await sincronizar(t);
    expect(enviados).toEqual([]); // ainda parada: nem tenta
    definirParada(false);
    await sincronizar(t);
    expect(enviados).toEqual(['propriedades']);
    expect(await db.pendentes.count()).toBe(0);
  });
});
