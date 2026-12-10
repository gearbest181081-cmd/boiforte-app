import { describe, it, expect } from 'vitest';
import { LeitorBalanca, lerLinhaBalanca } from './balanca';

describe('balança bluetooth', () => {
  it('entende os formatos mais comuns', () => {
    expect(lerLinhaBalanca('ST,GS,+  352.5kg')).toBe(352.5);
    expect(lerLinhaBalanca('W:0352')).toBe(352);
    expect(lerLinhaBalanca('  418,0 kg')).toBe(418);
    expect(lerLinhaBalanca('US,GS,-   12.0kg')).toBeNull();
    expect(lerLinhaBalanca('OL')).toBeNull();
  });
  it('avisa só quando o peso para, e um por animal', () => {
    const pesos: number[] = [];
    const l = new LeitorBalanca((kg) => pesos.push(kg));
    l.receber('0\r\n120\r\n300\r\n35'); // pedaço cortado no meio
    l.receber('1\r\n351\r\n351\r\n351\r\n351\r\n');
    l.receber('0\r\n2\r\n380\r\n380\r\n380\r\n');
    expect(pesos).toEqual([351, 380]);
  });
});

describe('ligar na balança (Web Bluetooth)', () => {
  type Ouvinte = (e: Event) => void;
  function balancaFalsa(servicos: Record<string, boolean>) {
    const ouvintes: Record<string, Ouvinte> = {};
    const carac = {
      value: undefined as DataView | undefined,
      startNotifications: async () => undefined,
      addEventListener: (t: string, f: Ouvinte) => { ouvintes[t] = f; },
    };
    let desligou = 0;
    const gatt = {
      getPrimaryService: async (s: string | number) => {
        if (!servicos[String(s)]) throw new Error('sem serviço');
        return { getCharacteristic: async () => carac };
      },
      disconnect: () => { desligou++; },
    };
    let caiu: (() => void) | null = null;
    const disp = { name: 'Indicador X', gatt: { connect: async () => gatt }, addEventListener: (_t: string, f: () => void) => { caiu = f; } };
    Object.defineProperty(globalThis.navigator, 'bluetooth', { value: { requestDevice: async () => disp }, configurable: true });
    const mandar = (txt: string) => { carac.value = new DataView(new TextEncoder().encode(txt).buffer); ouvintes.characteristicvaluechanged({ target: carac } as unknown as Event); };
    return { mandar, desligadas: () => desligou, cair: () => caiu?.() };
  }

  it('acha o serviço serial (HM-10), avisa o peso estável e desliga', async () => {
    const { ligarBalanca, SERVICOS } = await import('./balanca');
    const b = balancaFalsa({ [String(SERVICOS.hm10.servico)]: true });
    const pesos: number[] = []; let quedas = 0;
    const lig = await ligarBalanca((kg) => pesos.push(kg), () => quedas++);
    expect(lig.nome).toBe('Indicador X');
    b.mandar('ST,GS,+ 412.0kg\r\nST,GS,+ 412.0kg\r\nST,GS,+ 412.0kg\r\n');
    expect(pesos).toEqual([412]);
    b.cair();
    expect(quedas).toBe(1);
    lig.desligar();
    expect(b.desligadas()).toBe(1);
  });

  it('balança que não manda o peso num formato conhecido: desliga e explica', async () => {
    const { ligarBalanca } = await import('./balanca');
    const b = balancaFalsa({});
    await expect(ligarBalanca(() => {}, () => {})).rejects.toThrow('não mandou o peso de um jeito que o app entende');
    expect(b.desligadas()).toBe(1);
  });
});
