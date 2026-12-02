// Gera a arte de fundo da tela de entrada: pastagem bem manejada com gado Nelore, fim de tarde.
// Uso: node gerar.cjs saida.svg
const fs = require('fs');
const boi = require('./boi.cjs');
const W = 1200, H = 2000, HZ = 600; // HZ = linha do morro do meio
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const f = (n) => Math.round(n * 10) / 10;

const TONS = [
  { id: 0, a: '#fbf8f1', b: '#d4ccbd', longe: '#bdb4a4', barbela: '#ddd5c6' },
  { id: 1, a: '#f1ede4', b: '#c4bcac', longe: '#aea594', barbela: '#d2cab9' },
  { id: 2, a: '#ffffff', b: '#ddd6c8', longe: '#c6beaf', barbela: '#e6dfd2' },
];

let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
  <linearGradient id="ceu" x1="0" y1="0" x2="0" y2="${HZ}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#2f6fae"/><stop offset=".45" stop-color="#86b4d8"/>
    <stop offset=".8" stop-color="#f1dcaa"/><stop offset="1" stop-color="#f8c77d"/>
  </linearGradient>
  <radialGradient id="sol" cx="860" cy="${HZ - 70}" r="560" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#fff8e0"/><stop offset=".1" stop-color="#ffe9ad" stop-opacity=".95"/>
    <stop offset=".4" stop-color="#ffd27a" stop-opacity=".3"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="serra1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a3b5a3"/><stop offset="1" stop-color="#c3caa8"/></linearGradient>
  <linearGradient id="serra2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7f9e72"/><stop offset="1" stop-color="#9ab37d"/></linearGradient>
  <linearGradient id="morro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#86b058"/><stop offset="1" stop-color="#5e8f3a"/></linearGradient>
  <linearGradient id="pasto" x1="0" y1="${HZ}" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#93c055"/><stop offset=".3" stop-color="#6ea43c"/><stop offset=".7" stop-color="#3f7b25"/><stop offset="1" stop-color="#255717"/>
  </linearGradient>
  <linearGradient id="luz" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#ffe2a0" stop-opacity=".35"/><stop offset=".6" stop-color="#ffe2a0" stop-opacity="0"/></linearGradient>
  ${TONS.map((t) => `<linearGradient id="pelo${t.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient>`).join('')}
  <linearGradient id="cupimClaro" x1="0" y1="0" x2=".55" y2=".85"><stop offset="0" stop-color="#8f8a82" stop-opacity=".6"/><stop offset="1" stop-color="#8f8a82" stop-opacity="0"/></linearGradient>
  <linearGradient id="cupimEscuro" x1="0" y1="0" x2=".55" y2=".85"><stop offset="0" stop-color="#4f4a45" stop-opacity=".85"/><stop offset="1" stop-color="#4f4a45" stop-opacity="0"/></linearGradient>
  <filter id="nuvem" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="16"/></filter>
  <filter id="nevoa"><feGaussianBlur stdDeviation="2.5"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#ceu)"/>
<rect width="${W}" height="${HZ + 200}" fill="url(#sol)"/>
`;
const nuvem = (cx, cy, w, op) => `<g filter="url(#nuvem)" opacity="${op}">` +
  [[0, 0, 1], [-.32, .12, .7], [.3, .1, .75], [.12, -.15, .6]].map(([dx, dy, k]) => `<ellipse cx="${f(cx + dx * w)}" cy="${f(cy + dy * w * .3)}" rx="${f(w * .4 * k)}" ry="${f(w * .14 * k)}" fill="#fffaf0"/>`).join('') + '</g>';
svg += nuvem(230, 190, 420, .7) + nuvem(940, 110, 380, .55) + nuvem(650, 330, 300, .45) + nuvem(140, 430, 240, .35);

const suave = (pts) => {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C${f(mx)} ${f(y0)} ${f(mx)} ${f(y1)} ${f(x1)} ${f(y1)}`;
  }
  return d;
};
const ate = (pts) => suave(pts) + ` L${W} ${H} L0 ${H} Z`;
const Y = (d) => HZ + d;
svg += `<path d="${ate([[0, Y(-70)], [180, Y(-120)], [380, Y(-92)], [560, Y(-140)], [760, Y(-104)], [980, Y(-150)], [1200, Y(-112)]])}" fill="url(#serra1)" opacity=".85" filter="url(#nevoa)"/>`;
svg += `<path d="${ate([[0, Y(-30)], [220, Y(-66)], [430, Y(-42)], [650, Y(-78)], [880, Y(-46)], [1060, Y(-70)], [1200, Y(-52)]])}" fill="url(#serra2)"/>`;
let mata = '';
for (let x = -20; x < 1220; x += 12 + rnd() * 10) {
  const y = Y(-26) + Math.sin(x / 140) * 9 + rnd() * 4;
  mata += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(9 + rnd() * 11)}" fill="${rnd() < .5 ? '#4b7537' : '#5a8642'}"/>`;
}
svg += mata;
svg += `<path d="${ate([[0, Y(-4)], [260, Y(-20)], [520, Y(-8)], [800, Y(-28)], [1200, Y(-14)]])}" fill="url(#morro)"/>`;
// piquetes no morro: faixas de capim de alturas diferentes (pastejo rotacionado)
svg += `<path d="M0 ${Y(0)} L380 ${Y(-14)} L410 ${Y(26)} L0 ${Y(46)} Z" fill="#a2cb66" opacity=".55"/>`;
svg += `<path d="M560 ${Y(-16)} L900 ${Y(-22)} L925 ${Y(16)} L585 ${Y(22)} Z" fill="#b3d470" opacity=".5"/>`;
svg += `<path d="M900 ${Y(-22)} L1200 ${Y(-16)} L1200 ${Y(20)} L925 ${Y(16)} Z" fill="#6f9e40" opacity=".5"/>`;
svg += `<path d="M0 ${Y(40)} C300 ${Y(16)} 700 ${Y(22)} 1200 ${Y(12)} L1200 ${H} L0 ${H} Z" fill="url(#pasto)"/>`;
svg += `<rect y="${HZ - 100}" width="${W}" height="${H - HZ + 100}" fill="url(#luz)"/>`;

const arvore = (x, y, s) => {
  let g = `<g transform="translate(${x} ${y}) scale(${s})">`;
  g += `<ellipse cx="10" cy="4" rx="130" ry="14" fill="#1f4a14" opacity=".35"/>`;
  g += `<path d="M-8 0 C-6 -40 -10 -70 -24 -100 L-14 -102 C-4 -80 0 -60 2 -40 C6 -70 14 -96 30 -112 L38 -106 C22 -88 14 -60 10 0 Z" fill="#4a3826"/>`;
  const folhas = [[-60, -120, 46], [-20, -150, 54], [30, -140, 52], [70, -112, 40], [-90, -98, 32], [0, -110, 48], [40, -170, 36], [-50, -168, 34]];
  for (const [fx, fy, r] of folhas) g += `<circle cx="${fx}" cy="${fy}" r="${r}" fill="#2f5d24"/>`;
  for (const [fx, fy, r] of folhas) g += `<circle cx="${fx + 8}" cy="${fy - 10}" r="${r * .7}" fill="#3f7530" opacity=".9"/>`;
  for (const [fx, fy, r] of folhas.slice(0, 5)) g += `<circle cx="${fx + 16}" cy="${fy - 16}" r="${r * .35}" fill="#7aab4a" opacity=".7"/>`;
  return g + '</g>';
};
svg += arvore(160, Y(36), .6) + arvore(1070, Y(18), .38);

// capim (traços), mais denso e maior perto
let capim = '';
for (let i = 0; i < 1500; i++) {
  const y = Y(30) + Math.pow(rnd(), 0.75) * (H - HZ - 30);
  const x = rnd() * W;
  const k = (y - HZ) / (H - HZ);
  const h = 4 + k * 30, inc = (rnd() - .5) * 10 * k;
  const cor = rnd() < .5 ? '#3f7d24' : rnd() < .5 ? '#a6d062' : '#2c5d18';
  capim += `<path d="M${f(x)} ${f(y)} q${f(inc / 2)} ${f(-h / 2)} ${f(inc)} ${f(-h)}" stroke="${cor}" stroke-width="${f(1 + k * 2.4)}" stroke-linecap="round" fill="none" opacity="${f(.35 + k * .4)}"/>`;
}
svg += capim;

// cerca em perspectiva, da direita para o morro
let cerca = '';
const c0 = [1180, H], c1 = [660, Y(18)];
for (let i = 0; i < 16; i++) {
  const t = Math.pow(i / 15, 1.3);
  const x = c0[0] + (c1[0] - c0[0]) * t, y = c0[1] + (c1[1] - c0[1]) * t;
  const h = 170 * (1 - t) + 10;
  cerca += `<rect x="${f(x)}" y="${f(y - h)}" width="${f(12 * (1 - t) + 2)}" height="${f(h)}" fill="#5b4632"/>`;
}
for (const k of [.3, .55, .8]) cerca += `<path d="M${c0[0] + 6} ${f(c0[1] - 180 * k)} L${c1[0] + 1} ${f(c1[1] - 10 * k)}" stroke="#7d6a55" stroke-width="2" fill="none" opacity=".8"/>`;
svg += `<g opacity=".9">${cerca}</g>`;

// rebanho: muitos ao longe, menos e maiores perto, sem amontoar
const bois = [];
const ocupado = (x, y, s) => bois.some((b) => Math.abs(b.py - y) < 60 * Math.max(s, b.s) && Math.abs(b.cx - x) < 170 * Math.max(s, b.s));
let tent = 0;
while (bois.length < 58 && tent++ < 5000) {
  const y = Y(40) + Math.pow(rnd(), 1.25) * 600;
  const k = (y - HZ) / 700;
  const s = 0.16 + k * 0.9;
  const cx = rnd() * (W + 80) - 40;
  const fx = c1[0] + (c0[0] - c1[0]) * (y - c1[1]) / (c0[1] - c1[1]);
  if (Math.abs(cx - fx) < 118 * s + 6) continue; // ninguém em cima da cerca
  if (ocupado(cx, y, s)) continue;
  bois.push({ cx, x: cx - 100 * s, y: y - 146 * s, s, py: y, flip: rnd() < .45, pasta: rnd() < .55, tom: TONS[Math.floor(rnd() * 3)], escuro: rnd() < .25 });
}
bois.sort((a, b) => a.py - b.py);
svg += bois.map(boi).join('');
svg += '</svg>';
fs.writeFileSync(process.argv[2], svg);
console.log('ok', (svg.length / 1024).toFixed(0) + ' KB', bois.length, 'bois');
