import { describe, it, expect } from 'vitest';
import { centroDoContorno, enquadrar, enquadrarVarios, paraPixel, urlLadrilho } from './mapaSatelite';

// Piquete de ~200 m x 200 m perto de Uberaba (MG)
const piquete = [
  { lat: -19.7500, lon: -47.9300 }, { lat: -19.7500, lon: -47.9281 },
  { lat: -19.7518, lon: -47.9281 }, { lat: -19.7518, lon: -47.9300 },
];

describe('mapa de satélite (sem biblioteca de mapa)', () => {
  it('converte lat/lon em pixel do mundo (Web Mercator)', () => {
    expect(paraPixel({ lat: 0, lon: -180 }, 0)).toEqual({ x: 0, y: 128 });
    const meio = paraPixel({ lat: 0, lon: 0 }, 1);
    expect(meio.x).toBeCloseTo(256); expect(meio.y).toBeCloseTo(256);
    // latitude além de 85° fica presa (o Mercator vai ao infinito nos polos)
    expect(paraPixel({ lat: 89, lon: 0 }, 0).y).toBeCloseTo(paraPixel({ lat: 85, lon: 0 }, 0).y);
    // ao sul do equador o pixel desce
    expect(paraPixel({ lat: -20, lon: 0 }, 2).y).toBeGreaterThan(paraPixel({ lat: 0, lon: 0 }, 2).y);
  });

  it('enquadra o piquete no zoom mais perto que cabe e lista os ladrilhos que cobrem a caixa', () => {
    const e = enquadrar(piquete, 420)!;
    expect(e.z).toBeLessThanOrEqual(18);
    expect(Math.max(e.caixa.w, e.caixa.h)).toBeLessThanOrEqual(420 * 1.25);
    const xs = e.ladrilhos.map((l) => l.x), ys = e.ladrilhos.map((l) => l.y);
    expect(Math.min(...xs) * 256).toBeLessThanOrEqual(e.caixa.x);
    expect((Math.max(...xs) + 1) * 256).toBeGreaterThanOrEqual(e.caixa.x + e.caixa.w);
    expect(Math.min(...ys) * 256).toBeLessThanOrEqual(e.caixa.y);
    expect((Math.max(...ys) + 1) * 256).toBeGreaterThanOrEqual(e.caixa.y + e.caixa.h);
    expect(e.contorno.startsWith('M')).toBe(true);
    expect(e.contorno.endsWith(' Z')).toBe(true);
    expect(e.ladrilhos[0].url).toBe(urlLadrilho(e.z, e.ladrilhos[0].x, e.ladrilhos[0].y));
    const r = e.retangulo(-19.7518, -47.9300, -19.7500, -47.9281);
    expect(r.w).toBeGreaterThan(0); expect(r.h).toBeGreaterThan(0);
  });

  it('sem contorno (menos de 3 pontos) não desenha nada', () => {
    expect(enquadrar([], 420)).toBeNull();
    expect(enquadrar(piquete.slice(0, 2), 420)).toBeNull();
    expect(enquadrarVarios([[], piquete.slice(0, 2)])).toBeNull();
  });

  it('o módulo inteiro cabe na largura e usa no máximo 36 ladrilhos', () => {
    const longe = piquete.map((p) => ({ lat: p.lat - 0.05, lon: p.lon + 0.08 })); // outro piquete a ~10 km
    const e = enquadrarVarios([piquete, longe, []], 640)!;
    expect(e.ladrilhos.length).toBeLessThanOrEqual(36);
    expect(Math.max(e.caixa.w, e.caixa.h)).toBeLessThanOrEqual(640);
    expect(e.caminhos).toHaveLength(3);
    expect(e.caminhos[2]).toBe(''); // contorno vazio fica sem caminho, na mesma posição
    const p = e.pixel(piquete[0]);
    expect(p.x).toBeGreaterThanOrEqual(e.caixa.x); expect(p.x).toBeLessThanOrEqual(e.caixa.x + e.caixa.w);
  });

  it('centro do contorno para pôr o nome', () => {
    const c = centroDoContorno(piquete);
    expect(c.lat).toBeCloseTo(-19.7509, 4);
    expect(c.lon).toBeCloseTo(-47.92905, 4);
    // contorno sem área (pontos em linha): usa a média dos pontos
    const linha = [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { lat: 2, lon: 2 }];
    expect(centroDoContorno(linha)).toEqual({ lat: 1, lon: 1 });
  });

  it('sem chave da Esri no build, usa o endereço público', () => {
    expect(urlLadrilho(15, 11, 22)).toBe('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/22/11');
  });
});
