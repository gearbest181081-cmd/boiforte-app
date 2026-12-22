import { describe, expect, it } from 'vitest';
import { documentoPassaporte, listaUe, montarPassaporte, situacaoUe, type DadosPassaporte } from './passaporte';
import { gerarPdf } from './exportar';
import type { Desmama, EventoSanitario, Gta, Lote, Propriedade } from './db';
import type { AnimalId } from './rastreabilidade';

const HOJE = '2026-12-01';
const quadrado = [{ lat: -20, lon: -54 }, { lat: -20, lon: -53.99 }, { lat: -20.01, lon: -53.99 }, { lat: -20.01, lon: -54 }];
const prop: Propriedade = {
  id: 1, nome: 'Boa Vista', municipio: 'Camapuã', uf: 'MS', criadoEm: 0, car: 'MS-5002803-0123456789ABCDEF0123456789ABCDEF', carSituacao: 'ativo',
  contorno: quadrado, semDesmate: true, eras: true, erasVistoria: '2026-10-01', certificadora: 'Certifica',
};
const lote: Lote = { id: 10, propriedadeId: 1, nome: 'Garrotes', fase: 'tip', sexo: 'macho', controle: 'individual', qtdCabecas: 2, dataEntrada: '2026-10-12', criadoEm: 0 };
const gtaEntrada: Gta = { id: 5, propriedadeId: 1, loteId: 10, sentido: 'entrada', numero: '123456', serie: 'A', uf: 'MS', emissao: '2026-10-11', machos: 2, femeas: 0, outroNome: 'Faz. Esperança', outroMunicipio: 'Coxim', outroUf: 'MS', criadoEm: 0 };
const boi: AnimalId = { id: 100, loteId: 10, brinco: '77', sexo: 'macho', raca: 'Nelore', ativo: true, criadoEm: 0, sisbov: '105500012345678', sisbovData: '2026-08-01', nascimento: '2024-09-01' };
const vac = (x: Partial<EventoSanitario>): EventoSanitario => ({ data: '2026-10-20', feito: true, tipo: 'antibiotico', produto: 'Oxitetraciclina', carenciaDias: 28, criadoEm: 0, ...x });

const base = (x: Partial<DadosPassaporte> = {}): DadosPassaporte => ({
  animal: boi, animais: [boi], props: [prop], lotes: [lote], grupos: [], gtas: [gtaEntrada], pesagens: [], pesosCria: [], sanidade: [], desmamas: [], reproducao: [], hoje: HOJE, ...x,
});
const item = (p: ReturnType<typeof montarPassaporte>, chave: string) => p.itens.find((i) => i.chave === chave)!;

describe('passaporte do boi', () => {
  it('boi comprado, com tudo em dia: apto, com a GTA de entrada e os avisos de prazo', () => {
    const p = montarPassaporte(base({ sanidade: [vac({ loteId: 10, data: '2026-10-20' })] }));
    expect(p.nascidoAqui).toBe(false);
    expect(p.chegada).toBe('2026-10-12');
    expect(p.diasNaFazenda).toBe(50);
    expect(p.diasNaBnd).toBe(122);
    expect(p.gtaEntrada?.numero).toBe('123456');
    expect(item(p, 'estabelecimento').nivel).toBe('bom'); // 50 ≥ 40
    expect(item(p, 'area').nivel).toBe('atencao'); // 50 < 90: confere a origem
    expect(item(p, 'origem').nivel).toBe('atencao');
    expect(item(p, 'carencia').nivel).toBe('bom'); // 20/10 + 28 = 17/11
    expect(p.apto).toBe(true);
    expect(situacaoUe(p).texto).toBe('Apto para a UE');
  });

  it('pendências só de prazo: diz a data em que fica apto', () => {
    const p = montarPassaporte(base({ animal: { ...boi, sisbovData: '2026-11-01' }, sanidade: [vac({ loteId: 10, data: '2026-11-25', carenciaDias: 30 })] }));
    expect(item(p, 'bnd')).toMatchObject({ nivel: 'ruim', ate: '2027-01-30' });
    expect(item(p, 'carencia')).toMatchObject({ nivel: 'ruim', ate: '2026-12-25' });
    expect(p.apto).toBe(false);
    expect(p.aptoEm).toBe('2027-01-30');
    expect(situacaoUe(p).texto).toBe('Apto em 30/01/2027');
  });

  it('sem SISBOV, sem ERAS e sem GTA: pendente e sem data para ficar apto', () => {
    const p = montarPassaporte(base({ animal: { ...boi, sisbov: undefined, sisbovData: undefined }, props: [{ ...prop, eras: false }], gtas: [] }));
    expect(item(p, 'sisbov').nivel).toBe('ruim');
    expect(p.itens.some((i) => i.chave === 'bnd')).toBe(false);
    expect(item(p, 'eras').nivel).toBe('ruim');
    expect(item(p, 'gta').nivel).toBe('ruim');
    expect(p.aptoEm).toBeNull();
    expect(situacaoUe(p)).toMatchObject({ nivel: 'ruim', texto: '3 pendências' });
  });

  it('vistoria do ERAS vencida e confinamento com prazo menor', () => {
    expect(item(montarPassaporte(base({ props: [{ ...prop, erasVistoria: '2026-05-01' }] })), 'eras').nivel).toBe('ruim'); // 180 dias: venceu em 28/10
    expect(item(montarPassaporte(base({ lotes: [{ ...lote, fase: 'confinamento' }] })), 'eras').nivel).toBe('ruim'); // 01/10 + 60 dias = 30/11: venceu
    expect(item(montarPassaporte(base()), 'eras').nivel).toBe('bom'); // pasto: 180 dias
  });

  it('bezerro nascido na fazenda: vacinas do grupo até a desmama e do lote depois dela', () => {
    const bez: AnimalId = { id: 200, loteId: 10, grupoId: null, brinco: 'B1', sexo: 'macho', ativo: true, criadoEm: 0, maeId: 300, nascimento: '2026-01-10', categoria: 'bezerro' };
    const mae: AnimalId = { id: 300, brinco: 'V9', sexo: 'femea', ativo: true, criadoEm: 0, grupoId: 3, categoria: 'matriz' };
    const desmama: Desmama = { id: 1, data: '2026-09-01', ano: 2026, versao: 1, grupoId: 3, loteId: 10, fase: 'rip', cabecas: 1, kgTotal: 200, pesoMedio: 200,
      itens: [{ animalId: 200, peso: 200, sexo: 'macho', idadeDias: 234, destino: 'lote', grupoId: 3 }], criadoEm: 0 };
    const san = [
      vac({ grupoId: 3, data: '2026-03-01', produto: 'Aftosa', tipo: 'vacina', carenciaDias: 0 }), // no grupo, antes da desmama: conta
      vac({ grupoId: 3, data: '2026-10-01', produto: 'Depois', tipo: 'vacina', carenciaDias: 0 }), // no grupo, depois que saiu: não conta
      vac({ loteId: 10, data: '2026-08-01', produto: 'Antes do lote', carenciaDias: 0 }), // no lote antes de ele chegar: não conta
      vac({ loteId: 10, data: '2026-09-10', produto: 'Ivermectina', tipo: 'vermifugo', carenciaDias: 35 }), // no lote depois: conta
      vac({ animalId: 200, data: '2026-02-01', produto: 'Umbigo', carenciaDias: 0 }),
      vac({ animalId: 999, data: '2026-02-01', produto: 'Outro animal', carenciaDias: 0 }),
    ];
    const p = montarPassaporte(base({ animal: bez, animais: [bez, mae], gtas: [], desmamas: [desmama], sanidade: san, grupos: [{ id: 3, propriedadeId: 1, nome: 'Paridas', tipo: 'paridas', criadoEm: 0 }] }));
    expect(p.nascidoAqui).toBe(true);
    expect(p.chegada).toBe('2026-01-10');
    expect(p.mae?.brinco).toBe('V9');
    expect(p.aplicacoes.map((x) => x.e.produto)).toEqual(['Umbigo', 'Aftosa', 'Ivermectina']);
    expect(item(p, 'gta').nivel).toBe('bom');
    expect(item(p, 'origem').nivel).toBe('bom');
    expect(p.passagens.map((x) => x.onde)).toEqual(['Grupo Paridas (Cria)', 'Lote Garrotes']);
    expect(p.passagens[1].de).toBe('2026-09-01');
    expect(p.fatos.map((f) => f.data)).toEqual(['2026-01-10', '2026-09-01']);
  });

  it('bezerro comprado e desmamado aqui não vira "nasceu na fazenda"; a novilha de reposição continua', () => {
    const desmama: Desmama = { id: 1, data: '2026-10-12', loteId: 10, itens: [{ animalId: 100, peso: 180, grupoId: 3 }], criadoEm: 0 } as unknown as Desmama;
    const bez = { ...boi, nascimento: '2026-02-01', entrada: '2026-06-01' };
    const comprado = montarPassaporte(base({ animal: bez, desmamas: [desmama] }));
    expect([comprado.nascidoAqui, comprado.chegada, comprado.passagens[0].de]).toEqual([false, '2026-06-01', '2026-06-01']);
    expect(montarPassaporte(base({ animal: { ...bez, entrada: '2026-10-12' }, desmamas: [desmama] })).nascidoAqui).toBe(true); // reposição: entrada = desmama
    expect(montarPassaporte(base({ animal: { ...bez, entrada: undefined }, desmamas: [desmama] })).nascidoAqui).toBe(true);
    expect(montarPassaporte(base({ animal: { ...bez, maeId: 7 }, desmamas: [desmama] })).nascidoAqui).toBe(true);
  });

  it('quem já saiu: a conferência é a do dia da saída', () => {
    const sanidade = [vac({ loteId: 10, data: '2026-11-01' }), vac({ loteId: 10, data: '2026-11-20', produto: 'Depois' })];
    const p = montarPassaporte(base({ animal: { ...boi, ativo: false, saida: '2026-11-15' }, sanidade }));
    expect([p.saiu, p.saida, p.diasNaFazenda]).toEqual([true, '2026-11-15', 34]);
    expect(p.aplicacoes.map((x) => x.e.produto)).toEqual(['Oxitetraciclina']); // o remédio dado ao lote depois não é dele
    expect(p.carencia?.data).toBe('2026-11-29'); // no dia da saída ainda estava em carência
    // lote encerrado: os animais dele saíram com o lote
    const e = montarPassaporte(base({ lotes: [{ ...lote, encerrado: true, dataSaida: '2026-11-10' }] }));
    expect([e.saiu, e.saida, e.diasNaFazenda]).toEqual([true, '2026-11-10', 29]);
  });

  it('pesos do animal na Cria e nas pesagens por brinco do lote', () => {
    const p = montarPassaporte(base({
      animal: { ...boi, pesoNascer: 32, nascimento: '2024-09-01' },
      pesosCria: [{ animalId: 100, data: '2025-04-01', peso: 210, criadoEm: 0 }],
      pesagens: [
        { id: 1, loteId: 10, data: '2026-10-12', tipo: 'individual', pesoMedio: 400, qtdPesada: 2, pesos: [{ animalId: 100, peso: 390 }, { animalId: 101, peso: 410 }], criadoEm: 0 },
        { id: 2, loteId: 99, data: '2026-11-12', tipo: 'individual', pesoMedio: 400, qtdPesada: 1, pesos: [{ animalId: 100, peso: 999 }], criadoEm: 0 },
      ],
    }));
    expect(p.pesos).toEqual([{ data: '2024-09-01', peso: 32 }, { data: '2025-04-01', peso: 210 }, { data: '2026-10-12', peso: 390 }]);
  });

  it('PDF do passaporte, resumo do WhatsApp e lista do lote', () => {
    const p = montarPassaporte(base({ sanidade: [vac({ loteId: 10 })] }));
    const doc = documentoPassaporte(p, HOJE);
    expect(doc.nomeArquivo).toBe('passaporte-77');
    expect(doc.resumo).toContain('SISBOV 105 50 001234567 8');
    expect(doc.resumo).toContain('GTA MS A-123456');
    const pdf = gerarPdf(doc.titulo, doc.subtitulo, doc.blocos);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    const p2 = montarPassaporte(base({ animal: { ...boi, id: 101, brinco: '5', sisbov: undefined } }));
    const lista = listaUe('Garrotes', [p, p2], prop, HOJE);
    expect(lista.nomeArquivo).toBe('lista-ue-garrotes');
    const tab = lista.blocos.find((b) => !b.tipo && 'cabecalho' in b && b.titulo === 'Animais') as { linhas: unknown[][] };
    expect(tab.linhas.map((l) => l[0])).toEqual(['5', '77']);
    expect(gerarPdf(lista.titulo, lista.subtitulo, lista.blocos).length).toBeGreaterThan(500);
  });
});
