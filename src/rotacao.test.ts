import { describe, it, expect } from 'vitest';
import { diasParaRecuperar, emSeca, planoRotacao, verdeVoltou, type EntradaRotacao } from './rotacao';
import { analisarNdvi, estadoPiquete, resumirModulo, type EstadoPiquete } from './pasto';
import { somaDias } from './calc';
import type { Modulo, Ndvi, Ocupacao, Piquete } from './db';

const HOJE = '2026-12-01';
const d = (n: number) => somaDias(HOJE, n);
const pq = (id: number, nome = `Piquete ${id}`): Piquete => ({ id, moduloId: 1, nome, areaHa: 10, criadoEm: 0 });
const oc = (piqueteId: number, entrada: number, saida: number | null, ocupanteId = 1): Ocupacao =>
  ({ piqueteId, tipo: 'lote', ocupanteId, entrada: d(entrada), saida: saida == null ? null : d(saida), cabecas: 30, criadoEm: 0 });
const nd = (piqueteId: number, dia: number, ndvi: number): Ndvi => ({ piqueteId, data: d(dia), ndvi });

/** Monta a entrada do plano do jeito que o resumirModulo monta. */
function montar(modulo: Partial<Modulo>, piquetes: Piquete[], ocupacoes: Ocupacao[], leituras: Ndvi[], ocupantes: Record<number, string> = {}): EntradaRotacao {
  const m = { id: 1, propriedadeId: 1, nome: 'Retiro', sistema: 'rotacionado' as const, criadoEm: 0, ...modulo };
  const estados: EstadoPiquete[] = piquetes.map((p) => {
    const e = estadoPiquete(p, ocupacoes, m, HOJE);
    if (ocupantes[p.id!]) e.ocupante = { piqueteId: p.id, cabecas: 30, pesoMedio: 300, tipo: 'lote', id: 7, nome: ocupantes[p.id!] };
    return e;
  });
  const series = new Map(piquetes.map((p) => [p.id!, leituras.filter((n) => n.piqueteId === p.id)]));
  const analises = new Map(estados.map((e) => [e.piquete.id!, analisarNdvi(e.piquete.nome, series.get(e.piquete.id!)!, piquetes.filter((x) => x.id !== e.piquete.id).map((x) => series.get(x.id!)!), e)]));
  return { modulo: m, estados, analises, series, ocupacoes, ideal: null, hoje: HOJE };
}

describe('rotação pelo satélite', () => {
  it('verde voltou: bom pela faixa ou perto do auge do próprio piquete', () => {
    expect(verdeVoltou(0.62, null)).toBe(true);
    expect(verdeVoltou(0.5, null)).toBe(false);
    expect(verdeVoltou(0.5, 0.54)).toBe(true); // capim que nunca passa de 0,54 (ex.: cerrado na seca)
    expect(verdeVoltou(0.4, 0.42)).toBe(false); // abaixo de 0,45 não conta como recuperado
  });

  it('aprende quantos dias o verde leva para voltar depois da saída', () => {
    const serie = [nd(1, -80, 0.7), nd(1, -70, 0.45), nd(1, -60, 0.55), nd(1, -45, 0.68), nd(1, -30, 0.7), nd(1, -20, 0.5), nd(1, -5, 0.69)];
    // 1ª volta: entrou -75 (verde 0,7), saiu -70, voltou a 0,665+ em -45 → 25 dias
    // 2ª volta: entrou -25 (verde 0,7), saiu -20, voltou em -5 → 15 dias
    const ocs = [{ entrada: d(-75), saida: d(-70) }, { entrada: d(-25), saida: d(-20) }];
    expect(diasParaRecuperar(serie, ocs)).toBe(20);
    expect(diasParaRecuperar(serie, [{ entrada: d(-25), saida: null }])).toBeNull();
    expect(diasParaRecuperar([], ocs)).toBeNull();
  });

  it('com gado: sai pelos dias planejados ou quando o satélite vê o capim acabar', () => {
    const pqs = [pq(1), pq(2), pq(3)];
    // piquete 1 com gado há 3 de 5 dias e o verde caiu de 0,70 para 0,48 (31%)
    const e = montar({ diasOcupacao: 5, diasDescanso: 30 }, pqs, [oc(1, -3, null), oc(2, -40, -35), oc(3, -10, -6)],
      [nd(1, -6, 0.7), nd(1, -1, 0.48), nd(2, -2, 0.71), nd(3, -2, 0.55)], { 1: 'Machos' });
    const p = planoRotacao(e)!;
    const s1 = p.porPiquete.get(1)!;
    expect(s1.acao).toBe('sair_agora');
    expect(s1.quedaVerde).toBeCloseTo(0.314, 2);
    expect(s1.texto).toMatch(/caiu 31% desde a entrada/);
    // piquete 2 descansou 35 dias e o verde voltou: é o próximo. O 3 descansou só 6 dias.
    expect(p.fila.map((s) => [s.nome, s.acao])).toEqual([['Piquete 2', 'entrar'], ['Piquete 3', 'descansar']]);
    expect(p.frase).toBe('Tire o lote Machos do Piquete 1 agora. Leve para o Piquete 2.');
    expect(p.porPiquete.get(3)!.faltam).toBe(24);
    // escala: entra hoje no 2 e fica 5 dias; o 3 só fica pronto em 24 dias
    expect(p.escala).toEqual([
      { piqueteId: 2, nome: 'Piquete 2', entrada: HOJE, saida: d(5) },
      { piqueteId: 3, nome: 'Piquete 3', entrada: d(24), saida: d(29) },
    ]);
  });

  it('com gado e capim ainda bom: pode ficar até os dias planejados', () => {
    const e = montar({ diasOcupacao: 7, diasDescanso: 30 }, [pq(1), pq(2)], [oc(1, -2, null), oc(2, -40, -33)], [nd(1, -4, 0.7), nd(1, -1, 0.66)], { 1: 'Machos' });
    const p = planoRotacao(e)!;
    expect(p.porPiquete.get(1)).toMatchObject({ acao: 'ficar', faltam: 5 });
    expect(p.frase).toBe('Próxima mudança: Piquete 2, daqui a 5 dias.');
    const e2 = montar({ diasOcupacao: 7, diasDescanso: 30 }, [pq(1), pq(2)], [oc(1, -8, null), oc(2, -40, -33)], [], { 1: 'Machos' });
    expect(planoRotacao(e2)!.porPiquete.get(1)!.texto).toBe('8 dias com gado: passou dos 7 dias planejados.');
  });

  it('descansado mas o verde não voltou: pede cuidado e vai para o fim da fila', () => {
    const pqs = [pq(1), pq(2), pq(3)];
    const e = montar({ diasDescanso: 30 }, pqs, [oc(1, -45, -40), oc(2, -50, -38), oc(3, -36, -32)],
      [nd(1, -90, 0.72), nd(1, -70, 0.7), nd(1, -60, 0.71), nd(1, -3, 0.5), nd(2, -3, 0.66), nd(3, -3, 0.3), nd(3, -80, 0.6)]);
    const p = planoRotacao(e)!;
    expect(p.porPiquete.get(1)!.acao).toBe('cuidado'); // descansou 40 dias, mas 0,50 está longe do 0,71 de costume
    expect(p.porPiquete.get(1)!.texto).toMatch(/verde ainda não voltou/);
    expect(p.porPiquete.get(3)!.acao).toBe('cuidado'); // 0,30: muito fraco
    expect(p.porPiquete.get(3)!.texto).toMatch(/Não ponha gado/);
    expect(p.fila[0]).toMatchObject({ nome: 'Piquete 2', acao: 'entrar', ordem: 1 });
    expect(p.porPiquete.get(1)!.ordem).toBeUndefined(); // quem pede cuidado não ganha número na fila
    expect(p.frase).toBe('O Piquete 2 está pronto para receber o gado.');
  });

  it('verde que já voltou antes do descanso cumprido: quase pronto', () => {
    const e = montar({ diasDescanso: 30 }, [pq(1), pq(2)], [oc(1, -30, -26), oc(2, -20, -12)], [nd(1, -2, 0.7), nd(2, -2, 0.5)]);
    const p = planoRotacao(e)!;
    expect(p.porPiquete.get(1)).toMatchObject({ acao: 'quase', faltam: 4 });
    expect(p.porPiquete.get(2)).toMatchObject({ acao: 'descansar', faltam: 18 });
    expect(p.fila.map((s) => s.nome)).toEqual(['Piquete 1', 'Piquete 2']);
  });

  it('leitura de antes da saída não conta para o piquete vazio', () => {
    const e = montar({ diasDescanso: 30 }, [pq(1)], [oc(1, -40, -35)], [nd(1, -38, 0.3)]);
    const s = planoRotacao(e)!.porPiquete.get(1)!;
    expect(s.ndvi).toBeNull();
    expect(s.acao).toBe('entrar');
    expect(s.texto).toMatch(/Sem leitura do satélite depois da saída/);
  });

  it('prontos: o mais verde primeiro; verde parecido, o que descansou mais', () => {
    const pqs = [pq(1), pq(2), pq(3)];
    const ocs = [oc(1, -50, -45), oc(2, -40, -35), oc(3, -60, -50)];
    const p = planoRotacao(montar({ diasDescanso: 30 }, pqs, ocs, [nd(1, -2, 0.62), nd(2, -2, 0.8), nd(3, -2, 0.64)]))!;
    expect(p.fila.map((s) => s.nome)).toEqual(['Piquete 2', 'Piquete 3', 'Piquete 1']);
  });

  it('sem descanso planejado usa o que o satélite aprendeu; sem nada, 30 dias', () => {
    const serie = [nd(1, -100, 0.7), nd(1, -88, 0.45), nd(1, -70, 0.69), nd(1, -2, 0.7)];
    const ocs = [oc(1, -95, -88), oc(1, -10, -5)];
    const p = planoRotacao(montar({}, [pq(1)], ocs, serie))!;
    expect(p.descanso).toBe(18);
    expect(p.origemDescanso).toBe('satelite');
    expect(planoRotacao(montar({}, [pq(1)], [], []))!).toMatchObject({ descanso: 30, origemDescanso: 'padrao' });
  });

  it('seca: todos caindo juntos aumenta o descanso', () => {
    const pqs = [pq(1), pq(2), pq(3)];
    const cai = (id: number) => [nd(id, -30, 0.62), nd(id, -20, 0.55), nd(id, -10, 0.5), nd(id, -2, 0.44)];
    const e = montar({ diasDescanso: 30 }, pqs, [], [...cai(1), ...cai(2), ...cai(3)]);
    expect(emSeca([...e.analises.values()])).toBe(true);
    const p = planoRotacao(e)!;
    expect(p.seca).toBe(true);
    expect(p.descanso).toBe(45);
    expect(p.frase).toMatch(/seca/);
  });

  it('pastejo contínuo não tem rotação', () => {
    expect(planoRotacao(montar({ sistema: 'continuo' }, [pq(1)], [], []))).toBeNull();
  });

  it('sem piquete pronto: diz para segurar e qual é o mais perto', () => {
    const e = montar({ diasOcupacao: 3, diasDescanso: 30 }, [pq(1), pq(2)], [oc(1, -4, null), oc(2, -15, -10)], [], { 1: 'Machos' });
    expect(planoRotacao(e)!.frase).toBe('Tire o lote Machos do Piquete 1 agora. Nenhum piquete está pronto: o mais perto é o Piquete 2 (faltam 20 dias). Segure com suplemento ou alivie a lotação.');
  });

  it('no resumo do pasto: aviso para mudar o gado leva ao mapa, e o próximo piquete segue a fila', () => {
    const m: Modulo = { id: 1, propriedadeId: 1, nome: 'Retiro', sistema: 'rotacionado', diasOcupacao: 5, diasDescanso: 30, criadoEm: 0 };
    const pqs = [pq(1), pq(2), pq(3)];
    const ocs = [oc(1, -3, null), oc(2, -40, -35), oc(3, -60, -50)];
    // o 3 descansou mais, mas o verde dele não voltou; o 2 está verde
    const leituras = [nd(1, -6, 0.7), nd(1, -1, 0.48), nd(2, -2, 0.71), nd(3, -90, 0.75), nd(3, -80, 0.74), nd(3, -70, 0.76), nd(3, -2, 0.5)];
    const r = resumirModulo(m, pqs, ocs, leituras, [{ piqueteId: 1, cabecas: 30, pesoMedio: 300, tipo: 'lote', id: 7, nome: 'Machos' }], HOJE);
    expect(r.proximo?.piquete.nome).toBe('Piquete 2');
    const a = r.alertas.find((x) => x.titulo === 'Piquete 1: hora de mudar o gado')!;
    expect(a.para).toBe('/pasto/mapa?modulo=1');
    expect(a.texto).toBe('O verde do capim caiu 31% desde a entrada, pelo satélite. O próximo piquete sugerido é o Piquete 2.');
  });
});
