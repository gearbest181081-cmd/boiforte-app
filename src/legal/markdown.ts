// Leitor de um Markdown bem pequeno, só o que os textos legais usam: títulos (#, ##, ###), parágrafos,
// listas (- e 1.), destaque (>), tabela simples (| a | b |), **negrito** e [link](endereço).
// Sai uma lista de blocos que vira tela (components/Documento.tsx) ou página HTML pública (paraHtml).
// Nada de HTML cru: todo texto é escapado, e link só pode ser https, mailto ou outro documento (doc:id).

export type Trecho = { t: 'texto'; v: string } | { t: 'negrito'; v: string } | { t: 'link'; v: string; href: string };
export type Bloco =
  | { t: 'titulo'; nivel: 1 | 2 | 3; texto: Trecho[]; id: string }
  | { t: 'paragrafo'; texto: Trecho[] }
  | { t: 'lista'; numerada: boolean; itens: Trecho[][] }
  | { t: 'destaque'; texto: Trecho[] }
  | { t: 'tabela'; cabeca: Trecho[][]; linhas: Trecho[][][] };

/** Link aceito: https, mailto ou doc:<id> (outro documento legal). O resto vira texto comum. */
export function linkSeguro(href: string): string | null {
  const h = href.trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(h) || /^mailto:[^\s"'<>]+$/i.test(h) || /^doc:[a-z0-9-]+$/.test(h)) return h;
  return null;
}

export function lerTrechos(s: string): Trecho[] {
  const out: Trecho[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let i = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > i) out.push({ t: 'texto', v: s.slice(i, m.index) });
    if (m[1] != null) out.push({ t: 'negrito', v: m[1] });
    else {
      const href = linkSeguro(m[3]);
      out.push(href ? { t: 'link', v: m[2], href } : { t: 'texto', v: m[2] });
    }
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push({ t: 'texto', v: s.slice(i) });
  return out;
}

export const textoDeTrechos = (t: Trecho[]) => t.map((x) => x.v).join('');

/** Âncora do título (sem acento, minúsculas, hífens): "5. Por quanto tempo" -> "5-por-quanto-tempo". */
export function ancora(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const celulas = (linha: string) => linha.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => lerTrechos(c.trim()));

export function lerMarkdown(md: string): Bloco[] {
  const linhas = md.replace(/\r\n?/g, '\n').split('\n');
  const blocos: Bloco[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    const tit = /^(#{1,3})\s+(.*)$/.exec(l);
    if (tit) {
      blocos.push({ t: 'titulo', nivel: tit[1].length as 1 | 2 | 3, texto: lerTrechos(tit[2].trim()), id: ancora(tit[2]) });
      i++; continue;
    }
    if (/^>\s?/.test(l)) {
      const partes: string[] = [];
      while (i < linhas.length && /^>\s?/.test(linhas[i])) partes.push(linhas[i++].replace(/^>\s?/, ''));
      blocos.push({ t: 'destaque', texto: lerTrechos(partes.join(' ').trim()) });
      continue;
    }
    if (/^\|/.test(l.trim())) {
      const tab: string[] = [];
      while (i < linhas.length && /^\|/.test(linhas[i].trim())) tab.push(linhas[i++]);
      const [cab, , ...resto] = tab; // a 2ª linha é o separador |---|
      blocos.push({ t: 'tabela', cabeca: celulas(cab), linhas: resto.map(celulas) });
      continue;
    }
    const item = /^(-|\d+\.)\s+/;
    if (item.test(l)) {
      const numerada = /^\d+\./.test(l);
      const itens: Trecho[][] = [];
      while (i < linhas.length && item.test(linhas[i])) {
        let txt = linhas[i++].replace(item, '');
        while (i < linhas.length && /^\s{2,}\S/.test(linhas[i])) txt += ' ' + linhas[i++].trim(); // continuação do item
        itens.push(lerTrechos(txt.trim()));
      }
      blocos.push({ t: 'lista', numerada, itens });
      continue;
    }
    const par: string[] = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,3}\s|>|\||-\s|\d+\.\s)/.test(linhas[i])) par.push(linhas[i++].trim());
    blocos.push({ t: 'paragrafo', texto: lerTrechos(par.join(' ')) });
  }
  return blocos;
}

/** Texto corrido, para ler em voz alta ou procurar. */
export function textoCorrido(blocos: Bloco[]): string {
  return blocos.map((b) => {
    if (b.t === 'lista') return b.itens.map(textoDeTrechos).join('. ');
    if (b.t === 'tabela') return b.linhas.map((l) => l.map(textoDeTrechos).join(': ')).join('. ');
    return textoDeTrechos(b.texto);
  }).join('\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HTML dos trechos; doc:<id> vira o endereço da página pública daquele documento. */
export function trechosHtml(t: Trecho[], paginaDoDoc: (id: string) => string): string {
  return t.map((x) => {
    if (x.t === 'negrito') return `<strong>${esc(x.v)}</strong>`;
    if (x.t === 'link') {
      const href = x.href.startsWith('doc:') ? paginaDoDoc(x.href.slice(4)) : x.href;
      return `<a href="${esc(href)}"${/^https:/.test(href) ? ' rel="noopener noreferrer"' : ''}>${esc(x.v)}</a>`;
    }
    return esc(x.v);
  }).join('');
}

export function paraHtml(blocos: Bloco[], paginaDoDoc: (id: string) => string): string {
  const h = (t: Trecho[]) => trechosHtml(t, paginaDoDoc);
  return blocos.map((b) => {
    switch (b.t) {
      case 'titulo': return `<h${b.nivel} id="${b.id}">${h(b.texto)}</h${b.nivel}>`;
      case 'paragrafo': return `<p>${h(b.texto)}</p>`;
      case 'destaque': return `<div class="destaque">${h(b.texto)}</div>`;
      case 'lista': {
        const tag = b.numerada ? 'ol' : 'ul';
        return `<${tag}>${b.itens.map((i) => `<li>${h(i)}</li>`).join('')}</${tag}>`;
      }
      case 'tabela':
        return `<div class="tabela"><table><thead><tr>${b.cabeca.map((c) => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${
          b.linhas.map((l) => `<tr>${l.map((c) => `<td>${h(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
  }).join('\n');
}
