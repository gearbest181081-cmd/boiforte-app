// Mapa de satélite nítido (Esri World Imagery) com o contorno do piquete desenhado em cima.
// Sem biblioteca de mapa: calcula quais "ladrilhos" (tiles) de 256 px cobrem o piquete na projeção da web (Web Mercator).
// Com VITE_ARCGIS_KEY no build, usa o serviço com chave da conta gratuita da Esri (uso comercial permitido);
// sem a chave, usa o endereço público (bom para testes).
import type { Ponto } from './pastoGeo';

const CHAVE = (import.meta.env.VITE_ARCGIS_KEY as string | undefined)?.trim();
export const ATRIBUICAO = 'Imagem: Esri, Maxar, Earthstar Geographics';

export function urlLadrilho(z: number, x: number, y: number): string {
  return CHAVE
    ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${encodeURIComponent(CHAVE)}`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

/** Longitude/latitude → pixel do "mundo" no zoom z (256 px por ladrilho). */
export function paraPixel(p: Ponto, z: number): { x: number; y: number } {
  const n = 256 * 2 ** z;
  const lat = Math.max(-85, Math.min(85, p.lat)) * (Math.PI / 180);
  return { x: ((p.lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n };
}

export interface Enquadre {
  z: number;
  caixa: { x: number; y: number; w: number; h: number }; // em pixels do mundo, com margem
  ladrilhos: { x: number; y: number; url: string }[];
  contorno: string; // caminho SVG do piquete
  retangulo: (sul: number, oeste: number, norte: number, leste: number) => { x: number; y: number; w: number; h: number };
}

/** Escolhe o zoom para o piquete caber em ~largura px (com margem) e lista os ladrilhos. Máximo zoom 18 (~0,6 m por pixel). */
export function enquadrar(contorno: Ponto[], largura = 420): Enquadre | null {
  if (!contorno || contorno.length < 3) return null;
  let z = 18;
  for (; z > 3; z--) {
    const px = contorno.map((p) => paraPixel(p, z));
    const w = Math.max(...px.map((q) => q.x)) - Math.min(...px.map((q) => q.x));
    const h = Math.max(...px.map((q) => q.y)) - Math.min(...px.map((q) => q.y));
    if (Math.max(w, h) * 1.25 <= largura) break;
  }
  const px = contorno.map((p) => paraPixel(p, z));
  const x0 = Math.min(...px.map((q) => q.x)), x1 = Math.max(...px.map((q) => q.x));
  const y0 = Math.min(...px.map((q) => q.y)), y1 = Math.max(...px.map((q) => q.y));
  const m = Math.max(24, Math.max(x1 - x0, y1 - y0) * 0.12);
  const caixa = { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
  const ladrilhos: Enquadre['ladrilhos'] = [];
  for (let tx = Math.floor(caixa.x / 256); tx <= Math.floor((caixa.x + caixa.w) / 256); tx++) {
    for (let ty = Math.floor(caixa.y / 256); ty <= Math.floor((caixa.y + caixa.h) / 256); ty++) ladrilhos.push({ x: tx, y: ty, url: urlLadrilho(z, tx, ty) });
  }
  const caminho = px.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ') + ' Z';
  const retangulo = (sul: number, oeste: number, norte: number, leste: number) => {
    const a = paraPixel({ lat: norte, lon: oeste }, z), b = paraPixel({ lat: sul, lon: leste }, z);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  };
  return { z, caixa, ladrilhos, contorno: caminho, retangulo };
}

export interface EnquadreVarios {
  z: number;
  caixa: { x: number; y: number; w: number; h: number };
  ladrilhos: { x: number; y: number; url: string }[];
  /** Caminho SVG de cada contorno, na mesma ordem. */
  caminhos: string[];
  /** Ponto (lat/lon) → pixel do mundo no zoom do enquadre (para pôr nomes e marcas). */
  pixel: (p: Ponto) => { x: number; y: number };
}

/**
 * Enquadra vários piquetes juntos (o módulo inteiro) para caber em ~largura px.
 * Mesmo jeito do enquadrar, mas olhando todos os pontos; no máximo 36 ladrilhos (o zoom baixa se precisar).
 */
export function enquadrarVarios(contornos: Ponto[][], largura = 640): EnquadreVarios | null {
  const validos = contornos.filter((c) => c && c.length >= 3);
  if (!validos.length) return null;
  const todos = validos.flat();
  let z = 18;
  let caixa = { x: 0, y: 0, w: 0, h: 0 };
  for (; z > 3; z--) {
    const px = todos.map((p) => paraPixel(p, z));
    const x0 = Math.min(...px.map((q) => q.x)), x1 = Math.max(...px.map((q) => q.x));
    const y0 = Math.min(...px.map((q) => q.y)), y1 = Math.max(...px.map((q) => q.y));
    const m = Math.max(16, Math.max(x1 - x0, y1 - y0) * 0.06);
    caixa = { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
    const nLadrilhos = (Math.floor((caixa.x + caixa.w) / 256) - Math.floor(caixa.x / 256) + 1) * (Math.floor((caixa.y + caixa.h) / 256) - Math.floor(caixa.y / 256) + 1);
    if (Math.max(caixa.w, caixa.h) <= largura && nLadrilhos <= 36) break;
  }
  const ladrilhos: EnquadreVarios['ladrilhos'] = [];
  for (let tx = Math.floor(caixa.x / 256); tx <= Math.floor((caixa.x + caixa.w) / 256); tx++) {
    for (let ty = Math.floor(caixa.y / 256); ty <= Math.floor((caixa.y + caixa.h) / 256); ty++) ladrilhos.push({ x: tx, y: ty, url: urlLadrilho(z, tx, ty) });
  }
  const pixel = (p: Ponto) => paraPixel(p, z);
  const caminhos = contornos.map((c) => (c && c.length >= 3
    ? c.map((p, i) => { const q = pixel(p); return `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ') + ' Z'
    : ''));
  return { z, caixa, ladrilhos, caminhos, pixel };
}

/** Ponto de dentro do polígono para pôr o nome (centro da área; se cair fora, o ponto médio do contorno). */
export function centroDoContorno(c: Ponto[]): Ponto {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < c.length; i++) {
    const p = c[i], q = c[(i + 1) % c.length];
    const f = p.lon * q.lat - q.lon * p.lat;
    a += f; x += (p.lon + q.lon) * f; y += (p.lat + q.lat) * f;
  }
  if (Math.abs(a) < 1e-14) return { lat: c.reduce((s, p) => s + p.lat, 0) / c.length, lon: c.reduce((s, p) => s + p.lon, 0) / c.length };
  return { lon: x / (3 * a), lat: y / (3 * a) };
}
