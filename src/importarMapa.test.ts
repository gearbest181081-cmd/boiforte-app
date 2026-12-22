import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { importarPlano, lerMapa, limparNome, mesmoNome, montarPlano, type AreaMapa } from './importarMapa';
import { BoiForteDB, db, usarBanco } from './db';
import { areaHa } from './pastoGeo';

// Retângulo de "norte x leste" metros a partir de um canto (lat, lon), perto de -15° (Goiás).
const M_LAT = 1 / 110_574, M_LON = 1 / (111_320 * Math.cos((-15 * Math.PI) / 180));
function ret(lat: number, lon: number, norteM: number, lesteM: number): string {
  const p = [[lat, lon], [lat, lon + lesteM * M_LON], [lat + norteM * M_LAT, lon + lesteM * M_LON], [lat + norteM * M_LAT, lon], [lat, lon]];
  return p.map(([a, o]) => `${o.toFixed(7)},${a.toFixed(7)},0`).join(' ');
}
const lugar = (nome: string, coords: string) =>
  `<Placemark><name>${nome}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const linha = (nome: string) => `<Placemark><name>${nome}</name><LineString><coordinates>-50,-15,0 -50.01,-15.01,0</coordinates></LineString></Placemark>`;

const L0 = -15, O0 = -50;
// Módulo de 400 x 500 m (20 ha) com 4 piquetes de 200 x 240 m (4,8 ha cada = 19,2 ha) e 0,8 ha de corredor.
const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>FAZENDA.kmz</name><Folder>
${lugar('RESERVA AMBIENTAL 17ha', ret(L0 - 0.01, O0, 300, 300))}
${lugar('MÓDULO ROTÁCIONADO_2 ( 20 ha )', ret(L0, O0, 400, 500))}
${lugar('PIQUETE_1 ROTACIONADO_2 ( 4,8ha )', ret(L0 + 0.0001, O0 + 0.0001, 195, 235))}
${lugar('PIQUETE_2 ROTACIONADO_2 ( 4,8ha )', ret(L0 + 0.0001, O0 + 0.0026, 195, 235))}
${lugar('PIQUETE_3 ROTACIONADO_2', ret(L0 + 0.0019, O0 + 0.0001, 195, 235))}
${lugar('PIQUETE_3 ROTACIONADO_2', ret(L0 + 0.0019, O0 + 0.0026, 195, 235))}
${lugar('PRAÇA DE ALIMENTAÇÃO_2 180MT', ret(L0 - 0.002, O0, 40, 40))}
${linha('RAIO PRAÇA 400MT')}
</Folder></Document></kml>`;

describe('ler o mapa do Google Earth', () => {
  it('nome com código de letra inválido não derruba a leitura', () => {
    const [m] = lerMapa(strToU8(`<kml><Document>${lugar('Pasto &#99999999; &#67;&amp;D', ret(L0, O0, 100, 100))}</Document></kml>`));
    expect(m.original).toBe('Pasto &#99999999; C&D');
  });
  it('limpa o nome: tira a área escrita, "_" e a extensão', () => {
    expect(limparNome('PIQUETE_1 ROTACIONADO_2 ( 5,76ha )')).toBe('PIQUETE 1 ROTACIONADO 2');
    expect(limparNome('MÓDULO ROTÁCIONADO_1 ( 11,4 ha )')).toBe('MÓDULO ROTÁCIONADO 1');
    expect(limparNome('PRAÇA DE ALIMENTAÇÃO_2 180MT')).toBe('PRAÇA DE ALIMENTAÇÃO 2');
    expect(limparNome('Reserva 17ha')).toBe('Reserva');
    expect(mesmoNome('Piquete 1 Rotacionado 2', 'PIQUETE_1 ROTACIONADO_2 ( 5,76ha )')).toBe(true);
  });

  it('lê todas as áreas do KML (linhas ficam de fora) e sugere módulo e piquete pelo nome e pelo desenho', () => {
    const a = lerMapa(strToU8(KML));
    expect(a.map((x) => x.nome)).toEqual([
      'RESERVA AMBIENTAL', 'MÓDULO ROTÁCIONADO 2', 'PIQUETE 1 ROTACIONADO 2', 'PIQUETE 2 ROTACIONADO 2',
      'PIQUETE 3 ROTACIONADO 2', 'PIQUETE 3 ROTACIONADO 2', 'PRAÇA DE ALIMENTAÇÃO 2',
    ]);
    expect(a.map((x) => x.tipo)).toEqual(['fora', 'modulo', 'piquete', 'piquete', 'piquete', 'piquete', 'fora']);
    expect(a.filter((x) => x.tipo === 'piquete').every((x) => x.modulo === 'n:1')).toBe(true);
    expect(a[1].areaHa).toBeCloseTo(20, 0);
    expect(a[2].areaHa).toBeCloseTo(4.58, 1);
  });

  it('lê o KMZ (zip com o doc.kml dentro)', () => {
    const kmz = zipSync({ 'doc.kml': strToU8(KML), 'files/foto.png': new Uint8Array([1, 2, 3]) });
    expect(lerMapa(kmz)).toHaveLength(7);
  });

  it('lê GeoJSON com o nome nas propriedades', () => {
    const anel = ret(L0, O0, 100, 100).split(' ').map((t) => t.split(',').slice(0, 2).map(Number));
    const g = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Piquete A' }, geometry: { type: 'Polygon', coordinates: [anel] } }] };
    const a = lerMapa(strToU8(JSON.stringify(g)));
    expect(a).toMatchObject([{ nome: 'Piquete A', tipo: 'piquete' }]);
    expect(a[0].areaHa).toBeCloseTo(1, 1);
  });

  it('arquivo sem área desenhada ou de outro tipo dá mensagem clara', () => {
    expect(() => lerMapa(strToU8(`<kml>${linha('x')}</kml>`))).toThrow(/nenhuma área/);
    expect(() => lerMapa(strToU8('olá'))).toThrow(/kml/);
    expect(() => lerMapa(new Uint8Array([0x50, 0x4b, 1, 2]))).toThrow(/KMZ/);
  });
});

describe('conferir antes de criar', () => {
  const vazio = { modulos: [], piquetes: [] };
  const comNomes = (a: AreaMapa[]) => a.map((x) => (x.chave === 5 ? { ...x, nome: 'PIQUETE 4 ROTACIONADO 2' } : x));

  it('dois piquetes com o mesmo nome no módulo não passam', () => {
    const p = montarPlano(lerMapa(strToU8(KML)), vazio);
    expect(p.problemas).toEqual(['O módulo "MÓDULO ROTÁCIONADO 2" ficaria com dois piquetes chamados "PIQUETE 3 ROTACIONADO 2". Mude o nome de um deles.']);
    expect(montarPlano(comNomes(lerMapa(strToU8(KML))), vazio).problemas).toEqual([]);
  });

  it('piquete sem módulo não passa', () => {
    const a = comNomes(lerMapa(strToU8(KML))).map((x) => (x.chave === 2 ? { ...x, modulo: undefined } : x));
    expect(montarPlano(a, vazio).problemas).toEqual(['Escolha o módulo do piquete "PIQUETE 1 ROTACIONADO 2".']);
  });

  it('piquetes passando até 2% do desenho do módulo: o módulo cresce; mais que isso não passa', () => {
    const a = comNomes(lerMapa(strToU8(KML)));
    const soma = a.filter((x) => x.tipo === 'piquete').reduce((s, x) => s + x.areaHa, 0);
    const pouco = montarPlano(a.map((x) => (x.chave === 1 ? { ...x, areaHa: Math.round(soma * 0.99 * 100) / 100 } : x)), vazio);
    expect(pouco.problemas).toEqual([]);
    expect(pouco.modulos[0].areaHa).toBeGreaterThanOrEqual(soma - 1e-9);
    expect(pouco.avisos[0]).toMatch(/um pouco mais que o desenho/);
    const muito = montarPlano(a.map((x) => (x.chave === 1 ? { ...x, areaHa: 10 } : x)), vazio);
    expect(muito.problemas[0]).toMatch(/somam .* mas o módulo tem 10 ha/);
  });

  it('piquete indo para módulo já cadastrado respeita a área que sobra nele', () => {
    const a = comNomes(lerMapa(strToU8(KML))).map((x) => (x.tipo === 'modulo' ? { ...x, tipo: 'fora' as const } : x.tipo === 'piquete' ? { ...x, modulo: 'e:7' } : x));
    const modulos = [{ id: 7, propriedadeId: 1, nome: 'Velho', areaHa: 12, criadoEm: 0 }];
    const p = montarPlano(a, { modulos, piquetes: [{ id: 1, moduloId: 7, nome: 'P0', areaHa: 2, criadoEm: 0 }] });
    expect(p.problemas[0]).toMatch(/O módulo "Velho" tem 12 ha .* Aumente a área do módulo/);
  });
});

describe('criar do mapa', () => {
  let pid: number;
  beforeEach(async () => {
    usarBanco(new BoiForteDB('mapa-' + Math.random()));
    pid = await db.propriedades.add({ nome: 'F', criadoEm: 0 });
  });

  it('cria módulo e piquetes com nome, área e contorno', async () => {
    const a = lerMapa(strToU8(KML)).map((x) => (x.chave === 5 ? { ...x, nome: 'PIQUETE 4 ROTACIONADO 2' } : x));
    const r = await importarPlano(pid, montarPlano(a, { modulos: [], piquetes: [] }));
    expect(r).toEqual({ modulos: 1, piquetes: 4 });
    const [m] = await db.modulos.toArray();
    expect(m).toMatchObject({ propriedadeId: pid, nome: 'MÓDULO ROTÁCIONADO 2' });
    const pqs = await db.piquetes.where('moduloId').equals(m.id!).toArray();
    expect(pqs.map((p) => p.nome)).toEqual(['PIQUETE 1 ROTACIONADO 2', 'PIQUETE 2 ROTACIONADO 2', 'PIQUETE 3 ROTACIONADO 2', 'PIQUETE 4 ROTACIONADO 2']);
    expect(pqs.every((p) => (p.contorno?.length ?? 0) === 4 && Math.abs(areaHa(p.contorno!) - p.areaHa!) < 0.01)).toBe(true);
  });

  it('com problema não cria nada', async () => {
    await expect(importarPlano(pid, montarPlano(lerMapa(strToU8(KML)), { modulos: [], piquetes: [] }))).rejects.toThrow(/dois piquetes/);
    expect(await db.modulos.count()).toBe(0);
  });

  it('se um piquete não couber no módulo já cadastrado, nada é criado (nem o módulo novo)', async () => {
    const velho = await db.modulos.add({ propriedadeId: pid, nome: 'Velho', areaHa: 1, criadoEm: 0 });
    const a = lerMapa(strToU8(KML)).map((x) => (x.chave === 5 ? { ...x, nome: 'P4' } : x.chave === 2 ? { ...x, modulo: `e:${velho}` } : x));
    // A prévia achava que o módulo tinha 100 ha (mudou depois): ao criar, a conta é feita de novo com o que está gravado.
    const plano = montarPlano(a, { modulos: [{ id: velho, propriedadeId: pid, nome: 'Velho', areaHa: 100, criadoEm: 0 }], piquetes: [] });
    expect(plano.problemas).toEqual([]);
    await expect(importarPlano(pid, plano)).rejects.toThrow();
    expect(await db.modulos.count()).toBe(1);
    expect(await db.piquetes.count()).toBe(0);
  });
});
