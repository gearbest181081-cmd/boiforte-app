// Páginas públicas dos termos e políticas (site e ficha da loja de aplicativos) e o trecho SQL da versão.
// Quem grava os arquivos é o teste legal.test.ts (npm run gerar-legais): assim a página pública e o servidor
// nunca ficam diferentes do texto que o app mostra.
import { DOCUMENTOS, VERSAO_LEGAL, VIGENCIA, blocosDoDoc, textoFinal, type DocLegal } from './documentos';
import { paraHtml } from './markdown';
import { EMPRESA } from './empresa';

/** Pasta (a partir da raiz do repositório) onde as páginas públicas são gravadas. */
export const SAIDA = 'public';

const paginaDoDoc = (id: string) => DOCUMENTOS.find((d) => d.id === id)?.pagina ?? './';

const ESTILO = `
:root{color-scheme:light dark;--verde:#1f5130;--fundo:#f6f7f2;--texto:#1d2420;--mudo:#5b665f;--linha:#d9ded6;--cartao:#fff}
@media (prefers-color-scheme:dark){:root{--fundo:#121614;--texto:#e7ece8;--mudo:#a4b0a8;--linha:#2c3530;--cartao:#1b211d;--verde:#7cc492}}
*{box-sizing:border-box}body{margin:0;font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--fundo);color:var(--texto)}
header{background:#1f5130;color:#fff;padding:14px 20px}header a{color:#fff;text-decoration:none;font-weight:700;font-size:20px}
main{max-width:820px;margin:0 auto;padding:20px}h1{font-size:28px;line-height:1.25;margin:8px 0 4px}h2{font-size:21px;margin:28px 0 6px}
h3{font-size:18px}a{color:var(--verde)}.destaque{background:var(--cartao);border-left:5px solid var(--verde);padding:12px 16px;border-radius:8px;margin:16px 0}
.tabela{overflow-x:auto}table{border-collapse:collapse;width:100%;background:var(--cartao);font-size:15px}th,td{border:1px solid var(--linha);padding:8px;text-align:left;vertical-align:top}
nav.docs{display:flex;flex-wrap:wrap;gap:8px 16px;margin:28px 0 8px;padding-top:16px;border-top:1px solid var(--linha);font-size:15px}
footer{color:var(--mudo);font-size:14px;margin:12px 0 40px}`;

function pagina(d: DocLegal): string {
  const blocos = blocosDoDoc(d);
  const titulo = d.titulo === 'Como apagar sua conta' ? 'Como apagar sua conta do BoiForteApp' : `${d.titulo} | BoiForteApp`;
  const desc = d.resumo;
  const outros = DOCUMENTOS.map((x) => (x.id === d.id ? `<strong>${x.titulo}</strong>` : `<a href="${x.pagina}">${x.titulo}</a>`)).join('\n');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${titulo}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${EMPRESA.site}/${d.pagina}">
<style>${ESTILO}</style>
</head>
<body>
<header><a href="${EMPRESA.site}/">BoiForteApp</a></header>
<main>
${paraHtml(blocos, paginaDoDoc)}
<nav class="docs" aria-label="Termos e políticas">
${outros}
</nav>
<footer>Versão ${VERSAO_LEGAL}, em vigor desde ${VIGENCIA}. Gerado a partir do texto do aplicativo. Contato: <a href="mailto:${EMPRESA.email}">${EMPRESA.email}</a></footer>
</main>
</body>
</html>
`;
}

export function paginasPublicas(): { arquivo: string; html: string }[] {
  return DOCUMENTOS.map((d) => ({ arquivo: d.pagina, html: pagina(d) }));
}

/** Resumo sha256 de cada texto, para o servidor guardar junto com a versão. */
export async function resumosDosTextos(): Promise<Record<string, string>> {
  const { createHash } = await import('node:crypto');
  const r: Record<string, string> = {};
  for (const d of DOCUMENTOS) r[d.id] = createHash('sha256').update(textoFinal(d), 'utf8').digest('hex');
  return r;
}

/** Trecho SQL que registra a versão atual no servidor (vai entre as marcas INICIO/FIM VERSAO LEGAL da migração). */
export async function sqlDaVersao(): Promise<string> {
  const docs = JSON.stringify(await resumosDosTextos());
  const [dia, mes, ano] = VIGENCIA.split('/');
  return `insert into public.versoes_legais (versao, vigente_desde, documentos) values\n  ('${VERSAO_LEGAL}', '${ano}-${mes}-${dia} 00:00:00-03', '${docs}'::jsonb)\non conflict (versao) do nothing;`;
}
