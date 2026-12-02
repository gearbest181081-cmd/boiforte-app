// Boi Nelore de perfil (olhando para a esquerda). Caixa 220 x 150, cascos em y=146.
// Duas posições: em pé (cabeça erguida) e pastando (cabeça no chão).
const PERNAS_LONGE = {
  pe: 'M98 100 L100 143 L108 144 L108 102 Z M156 100 C160 112 162 120 160 143 L168 144 C170 124 170 110 166 98 Z',
  pasta: 'M98 100 L100 143 L108 144 L108 102 Z M156 100 C160 112 162 120 160 143 L168 144 C170 124 170 110 166 98 Z',
};
// corpo inteiro: lombo, cupim, pescoço, cabeça, barbela, perna da frente, barriga, perna de trás, garupa
const CORPO = {
  pe: 'M60 46 C58 36 62 22 72 16 C80 12 90 16 96 26 C100 32 106 35 116 35 L168 34 C178 34 186 36 192 42 ' +
    'C196 52 196 70 192 84 C190 92 188 98 186 104 C188 112 192 120 190 144 L182 145 C182 128 178 118 174 110 ' +
    'C170 106 166 104 160 104 C140 106 116 106 94 104 L92 145 L83 145 C82 130 80 116 76 104 ' +
    'C70 102 64 100 60 96 C54 92 48 86 46 82 C40 84 32 90 24 96 C18 100 12 98 10 92 C8 86 10 80 14 72 ' +
    'C18 60 24 46 32 38 C36 34 40 33 44 35 C50 37 56 42 60 46 Z',
  pasta: 'M64 44 C62 34 66 20 76 15 C84 11 94 15 100 25 C104 31 110 35 120 35 L168 34 C178 34 186 36 192 42 ' +
    'C196 52 196 70 192 84 C190 92 188 98 186 104 C188 112 192 120 190 144 L182 145 C182 128 178 118 174 110 ' +
    'C170 106 166 104 160 104 C140 106 116 106 94 104 L92 145 L83 145 C82 130 80 116 76 104 ' +
    'C70 100 62 96 56 92 C50 98 44 108 40 118 C38 126 36 134 32 140 C30 144 22 146 18 144 C14 142 13 138 15 133 ' +
    'C20 118 26 100 32 86 C38 72 46 60 54 52 C57 49 60 46 64 44 Z',
};
const BARBELA = {
  pe: 'M46 82 C46 92 54 104 66 104 C70 104 74 104 76 104 C70 102 64 100 60 96 C54 92 48 86 46 82 Z',
  pasta: 'M56 92 C58 100 64 106 72 106 L76 104 C70 100 62 96 56 92 Z',
};
const CUPIM = { // sombra mais escura no cupim e no pescoço (marca do Nelore)
  pe: 'M60 46 C58 36 62 22 72 16 C80 12 90 16 96 26 C100 32 104 36 108 40 C96 48 82 56 72 66 C66 60 62 52 60 46 Z',
  pasta: 'M64 44 C62 34 66 20 76 15 C84 11 94 15 100 25 C104 31 108 35 112 40 C100 50 86 60 76 70 C70 60 66 52 64 44 Z',
};
const FOCINHO = { pe: 'M10 92 C8 86 10 80 13 75 C18 80 22 88 24 96 C18 100 12 98 10 92 Z', pasta: 'M15 133 C17 128 22 128 26 130 C27 136 24 142 22 145 C18 146 13 142 15 133 Z' };
const ORELHA = { pe: 'M37 41 C44 38 54 40 60 47 C52 49 44 47 37 45 Z', pasta: 'M52 64 C58 62 64 64 66 70 C60 72 54 70 50 68 Z' };
const CHIFRE = { pe: 'M33 37 C31 31 32 27 35 24 C37 28 38 32 38 36 Z', pasta: '' };
const OLHO = { pe: [27, 56], pasta: [36, 110] };
const CAUDA = 'M192 44 C198 60 198 90 196 118 L195 128 L192 128 C193 108 194 80 189 52 Z';
const VASSOURA = 'M192 124 C190 132 191 140 194 142 C197 140 199 132 197 124 Z';
const CASCOS = 'M82 141 L93 141 L93 146 L82 146 Z M181 141 L191 141 L190 146 L181 146 Z M99 140 L108 140 L108 145 L100 145 Z M160 140 L168 140 L168 145 L160 145 Z';

module.exports = function boi({ x, y, s, flip, pasta, tom, escuro }) {
  const p = pasta ? 'pasta' : 'pe';
  const sx = flip ? -s : s;
  const tx = flip ? x + 200 * s : x;
  const r = (n) => Math.round(n * 100) / 100;
  const [ox, oy] = OLHO[p];
  return `<g transform="translate(${r(tx)} ${r(y)}) scale(${r(sx)} ${r(s)})">` +
    `<ellipse cx="${pasta ? 110 : 116}" cy="146" rx="${pasta ? 98 : 92}" ry="7" fill="#123a0e" opacity=".35"/>` +
    `<path d="${PERNAS_LONGE[p]}" fill="${tom.longe}"/>` +
    `<path d="${CAUDA}" fill="${tom.longe}"/><path d="${VASSOURA}" fill="#2b2622"/>` +
    `<path d="${CORPO[p]}" fill="url(#pelo${tom.id})"/>` +
    `<path d="${CUPIM[p]}" fill="url(#${escuro ? 'cupimEscuro' : 'cupimClaro'})"/>` +
    `<path d="${BARBELA[p]}" fill="${tom.barbela}" opacity=".9"/>` +
    `<path d="M94 104 C116 106 140 106 160 104 C166 104 170 106 174 110 C150 112 120 112 96 110 Z" fill="#000" opacity=".1"/>` +
    `<path d="${FOCINHO[p]}" fill="#3a3430"/>` +
    `<path d="${ORELHA[p]}" fill="${tom.barbela}"/>` +
    (CHIFRE[p] ? `<path d="${CHIFRE[p]}" fill="#4b3f35"/>` : '') +
    `<circle cx="${ox}" cy="${oy}" r="2.4" fill="#1d1a18"/>` +
    `<path d="${CASCOS}" fill="#2b2622"/>` +
    `</g>`;
};
