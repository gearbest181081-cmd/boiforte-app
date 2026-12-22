import { describe, it, expect } from 'vitest';
import {
  avisosDoDia, avisosSerios, chaveAviso, hojeBrasilia, limparVariavel, montarResumo, mostrarTelefone, telefoneWhatsApp, textoWhatsApp,
  tratoDoDia, variaveisAlerta, variaveisResumo, type DadosResumo,
} from './resumoDia';
import { montarEscala } from './hooks';
import type { Formula, Ingrediente, Lote, Pesagem } from './db';

const HOJE = '2026-12-01'; // terça

function dados(extra: Partial<DadosResumo> = {}): DadosResumo {
  const ingredientes: Ingrediente[] = [
    { id: 1, nome: 'Milho', ms: 88, pb: 9, ndt: 85, ca: 0.03, p: 0.3, preco: 1.2, criadoEm: 0 },
    { id: 2, nome: 'Núcleo', ms: 95, pb: 40, ndt: 50, ca: 10, p: 4, preco: 4, criadoEm: 0 },
  ];
  const formulas: Formula[] = [{ id: 10, nome: 'TIP', tipo: 'tip', unidade: 'pct', modo: 'direto', consumoPctPV: 0.01, itens: [{ ingredienteId: 1, qtd: 80 }, { ingredienteId: 2, qtd: 20 }], criadoEm: 0 }];
  const lotes: Lote[] = [
    { id: 1, propriedadeId: 1, nome: 'Lote B', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 50, dataEntrada: '2026-09-01', pesoAlvo: 540, gmdMeta: 1, formulaId: 10, criadoEm: 0 },
    { id: 2, propriedadeId: 1, nome: 'Lote A', fase: 'rip', sexo: 'femea', controle: 'lote', qtdCabecas: 30, dataEntrada: '2026-09-01', gmdMeta: 0.6, criadoEm: 0 },
    { id: 3, propriedadeId: 1, nome: 'Velho', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 10, dataEntrada: '2026-01-01', encerrado: true, formulaId: 10, criadoEm: 0 },
  ];
  const pesagens: Pesagem[] = [
    { id: 1, loteId: 1, data: '2026-09-01', tipo: 'media', pesoMedio: 400, qtdPesada: 50, criadoEm: 0 },
    { id: 2, loteId: 1, data: '2026-11-26', tipo: 'media', pesoMedio: 470, qtdPesada: 50, criadoEm: 0 },
    { id: 3, loteId: 2, data: '2026-09-01', tipo: 'media', pesoMedio: 250, qtdPesada: 30, criadoEm: 0 },
    { id: 4, loteId: 2, data: '2026-10-01', tipo: 'media', pesoMedio: 245, qtdPesada: 30, criadoEm: 0 },
  ];
  return {
    fazenda: 'Chácara Moriá', hoje: HOJE, lotes, pesagens, formulas, ingredientes,
    fornecimentos: [{ id: 1, loteId: 1, formulaId: 10, data: '2026-11-28', cabecas: 50, pesoRef: 470, kgPrevisto: 235, kgFornecido: 240, custo: 400, criadoEm: 0 }],
    movimentos: [
      { id: 1, ingredienteId: 1, data: '2026-11-20', tipo: 'entrada', kg: 1000, origem: 'compra', criadoEm: 0 },
      { id: 2, ingredienteId: 2, data: '2026-11-20', tipo: 'entrada', kg: 5000, origem: 'compra', criadoEm: 0 },
    ],
    sanidade: [{ id: 1, loteId: 2, data: '2026-11-25', feito: false, tipo: 'vacina', produto: 'Aftosa', criadoEm: 0 }],
    lembretes: [], anotacoes: [
      { id: 1, texto: 'Cerca do piquete 4 caída', urgente: true, data: '2026-11-30', criadoEm: 0 },
      { id: 2, texto: 'Bebedouro vazando', data: '2026-11-29', feita: true, feitaEm: '2026-11-30', criadoEm: 0 },
    ],
    animais: [], grupos: [], vendas: [{ id: 1, loteId: 3, data: '2026-11-27', tipo: 'venda', cabecas: 10, valorBruto: 50000, valorLiquido: 48000, criadoEm: 0 }],
    reproducao: [], pesosCria: [], desmamas: [], estacoes: [],
    ...extra,
  };
}

describe('resumo do dia para o WhatsApp', () => {
  it('trato bate com a escala do Trato do dia', () => {
    const d = dados();
    const meu = tratoDoDia(d, HOJE);
    const escala = montarEscala(d.lotes, d.pesagens, d.formulas, d.ingredientes, [], HOJE).filter((l) => l.formula);
    expect(meu.map((l) => l.lote.nome)).toEqual(escala.map((l) => l.lote.nome));
    meu.forEach((l, i) => {
      expect(l.kgTotal).toBeCloseTo(escala[i].kgTotal, 6);
      expect(l.custo).toBeCloseTo(escala[i].custoPrevisto, 6);
    });
  });

  it('bate também no confinamento (matéria seca), com animais acrescentados, venda e mudança de fase', () => {
    const base = dados();
    const formulas: Formula[] = [...base.formulas, { ...base.formulas[0], id: 11, nome: 'Confinamento', tipo: 'confinamento', consumoPctPV: 0.022 }];
    const lotes: Lote[] = base.lotes.map((l) => l.id === 1 ? {
      ...l, formulaId: 11, fase: 'confinamento', fases: [{ data: HOJE, de: 'tip', para: 'confinamento', dieta: 'TIP' }],
      entradas: [{ data: '2026-11-20', cabecas: 10, cabecasAntes: 42, pesoMedio: 300, pesoLote: 465, criadoEm: 1 }],
    } : l);
    const vendas = [...base.vendas, { ...base.vendas[0], id: 2, loteId: 1, cabecas: 2, data: HOJE }];
    const d = { ...base, formulas, lotes, vendas };
    for (const dia of [HOJE, '2026-11-30', '2026-11-10']) {
      const meu = tratoDoDia(d, dia);
      const escala = montarEscala(d.lotes, d.pesagens, d.formulas, d.ingredientes, [], dia, d.vendas).filter((l) => l.formula);
      expect(meu.map((l) => [l.lote.nome, l.formula.nome])).toEqual(escala.map((l) => [l.lote.nome, l.formula!.nome]));
      expect(meu.map((l) => l.kgTotal)).toEqual(escala.map((l) => l.kgTotal));
      expect(meu[0].kgTotal).toBeGreaterThan(0);
    }
    expect(tratoDoDia(d, HOJE)[0].formula.nome).toBe('Confinamento');
    expect(tratoDoDia(d, '2026-11-30')[0].formula.nome).toBe('TIP');
    // 2,2% do peso em matéria seca vira mais que 2,2% no cocho
    const l = tratoDoDia(d, HOJE)[0];
    expect(l.kgCab).toBeGreaterThan(470 * 0.022 * 1.05);
  });

  it('monta o resumo do dia com rebanho, trato e avisos', () => {
    const r = montarResumo(dados(), 'diario');
    expect(r.titulo).toBe('Resumo do dia - Chácara Moriá - terça, 01/12');
    expect(r.rebanho).toBe('80 cabeças em 2 lotes, peso médio 386 kg.');
    expect(r.linhas[0]).toMatch(/^Hoje: \d+ kg para 1 lote \(R\$/);
    expect(r.linhas[1]).toMatch(/^Lote B: \d+ kg de TIP$/);
    const titulos = r.avisos.map((a) => a.titulo);
    expect(titulos).toContain('Lote A perdeu peso');
    expect(titulos).toContain('Vacina atrasado: Lote A');
    expect(titulos).toContain('Tarefa urgente: Cerca do piquete 4 caída');
    expect(titulos).toContain('Estoque: Milho'); // 1.000 kg para ~190 kg/dia de milho
    expect(titulos.some((t) => t.startsWith('Trato de ontem sem marcar: 1 de 1'))).toBe(true);
    expect(r.avisos.every((a) => a.nivel !== 'bom')).toBe(true);
    // os graves primeiro
    const niveis = r.avisos.map((a) => a.nivel);
    expect(niveis.lastIndexOf('ruim')).toBeLessThan(Math.max(niveis.indexOf('atencao'), niveis.length));
  });

  it('sem dinheiro (vaqueiro) não mostra R$', () => {
    const r = montarResumo(dados(), 'diario', { dinheiro: false });
    expect(textoWhatsApp(r)).not.toContain('R$');
  });

  it('resumo da semana conta pesagens, ração, vendas e tarefas', () => {
    const r = montarResumo(dados(), 'semanal');
    expect(r.titulo).toBe('Resumo da semana - Chácara Moriá - 24/11 a 30/11');
    const t = r.linhas.join('\n');
    expect(t).toContain('Pesagem Lote B: 470 kg');
    expect(t).toContain('Ração dada na semana: 240 kg');
    expect(t).toContain('Vendidos: 10 cabeças');
    expect(t).toContain('Tarefas: 1 resolvida, 1 a fazer (1 urgente)');
  });

  it('fazenda vazia não quebra', () => {
    const d = dados({ lotes: [], pesagens: [], fornecimentos: [], movimentos: [], sanidade: [], anotacoes: [], vendas: [] });
    const r = montarResumo(d);
    expect(r.rebanho).toBe('Nenhum lote ativo.');
    expect(r.avisos).toEqual([]);
    expect(textoWhatsApp(r)).toContain('Nenhum aviso');
    expect(montarResumo(d, 'semanal').linhas).toEqual(['Nenhuma pesagem na semana.']);
  });

  it('funciona com os ids de texto da nuvem (gids)', () => {
    const d = dados();
    const g = (n: unknown) => `gid-${n}`;
    const nuvem: DadosResumo = {
      ...d,
      lotes: d.lotes.map((l) => ({ ...l, id: g(l.id), formulaId: l.formulaId ? g(l.formulaId) : null })) as never,
      pesagens: d.pesagens.map((p) => ({ ...p, id: g(p.id), loteId: g(p.loteId) })) as never,
      formulas: d.formulas.map((f) => ({ ...f, id: g(f.id), itens: f.itens.map((i) => ({ ...i, ingredienteId: g(i.ingredienteId) })) })) as never,
      ingredientes: d.ingredientes.map((i) => ({ ...i, id: g(i.id) })) as never,
      fornecimentos: d.fornecimentos.map((f) => ({ ...f, loteId: g(f.loteId), formulaId: g(f.formulaId) })) as never,
      movimentos: d.movimentos.map((m) => ({ ...m, ingredienteId: g(m.ingredienteId) })) as never,
      sanidade: d.sanidade.map((s) => ({ ...s, loteId: g(s.loteId) })) as never,
      vendas: d.vendas.map((v) => ({ ...v, loteId: g(v.loteId) })) as never,
    };
    const a = montarResumo(d), b = montarResumo(nuvem);
    expect(b.linhas).toEqual(a.linhas);
    expect(b.avisos.map((x) => x.titulo)).toEqual(a.avisos.map((x) => x.titulo));
  });

  it('não cobra o trato de ontem de quem não marca o trato no app', () => {
    const t = (d: DadosResumo) => avisosDoDia(d).some((a) => a.titulo.startsWith('Trato de ontem'));
    expect(t(dados())).toBe(true);
    expect(t(dados({ fornecimentos: [] }))).toBe(false);
    expect(t(dados({ fornecimentos: [{ id: 9, loteId: 1, formulaId: 10, data: '2026-11-30', cabecas: 50, pesoRef: 470, kgPrevisto: 235, kgFornecido: 240, custo: 400, criadoEm: 0 }] }))).toBe(false);
  });

  it('avisos sérios são só os vermelhos', () => {
    const s = avisosSerios(dados());
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((a) => a.nivel === 'ruim')).toBe(true);
    expect(avisosDoDia(dados()).length).toBeGreaterThan(s.length);
  });

  it('chave do aviso ignora números', () => {
    expect(chaveAviso({ titulo: 'Lote 3 está 12% abaixo do GMD projetado' })).toBe(chaveAviso({ titulo: 'Lote 3 está 15% abaixo do GMD projetado' }));
    expect(chaveAviso({ titulo: 'Estoque: Milho' })).not.toBe(chaveAviso({ titulo: 'Estoque: Núcleo' }));
  });
});

describe('textos do WhatsApp', () => {
  it('link: várias linhas, com negrito', () => {
    const t = textoWhatsApp(montarResumo(dados()));
    expect(t.startsWith('🐂 *Resumo do dia - Chácara Moriá')).toBe(true);
    expect(t).toContain('\n*Trato:*\n• Hoje:');
    expect(t).toContain('🔴 Lote A perdeu peso.');
  });

  it('variáveis do modelo da Meta: sem quebra de linha, sem 5 espaços, dentro do tamanho', () => {
    const muitos = dados({ anotacoes: Array.from({ length: 20 }, (_, i) => ({ id: i, texto: `Problema ${i}\n\tcom     espaço`, urgente: true, data: HOJE, criadoEm: 0 })) });
    for (const tipo of ['diario', 'semanal'] as const) {
      const v = variaveisResumo(montarResumo(muitos, tipo));
      expect(v).toHaveLength(4);
      for (const x of v) {
        expect(x).not.toMatch(/[\n\r\t]| {5,}/);
        expect(x.length).toBeGreaterThan(0);
      }
      expect(v.join('').length).toBeLessThan(1000);
    }
    const [faz, txt] = variaveisAlerta('Moriá', avisosSerios(muitos));
    expect(faz).toBe('Moriá');
    expect(txt).not.toMatch(/[\n\r\t]| {5,}/);
    expect(txt).toContain('… e mais');
    expect(limparVariavel('   ', 10)).toBe('-');
  });

  it('telefone do Brasil', () => {
    expect(telefoneWhatsApp('(62) 99999-8888')).toBe('5562999998888');
    expect(telefoneWhatsApp('+55 62 3333-4444')).toBe('556233334444');
    expect(telefoneWhatsApp('062 99999 8888')).toBe('5562999998888');
    expect(telefoneWhatsApp('99999-8888')).toBeNull();
    expect(telefoneWhatsApp('5501999998888')).toBeNull();
    expect(mostrarTelefone('5562999998888')).toBe('(62) 99999-8888');
  });

  it('dia de Brasília', () => {
    expect(hojeBrasilia(new Date('2026-12-02T02:30:00Z'))).toBe('2026-12-01');
    expect(hojeBrasilia(new Date('2026-12-02T03:30:00Z'))).toBe('2026-12-02');
  });
});
