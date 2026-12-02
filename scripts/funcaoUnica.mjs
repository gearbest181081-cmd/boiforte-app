// Gera o código compartilhado das funções do servidor e o "arquivo único" de cada função,
// para colar no editor do painel do Supabase (que publica um arquivo só).
//
//   npm run gerar-funcoes                       -> regrava supabase/functions/_shared/resumo.js (a partir de src/resumoDia.ts)
//   node scripts/funcaoUnica.mjs whatsapp > x.ts -> imprime o arquivo único da função "whatsapp"
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const FUNCOES = join(RAIZ, 'supabase', 'functions');
export const ARQ_RESUMO = join(FUNCOES, '_shared', 'resumo.js');

/** Código de src/resumoDia.ts empacotado (sem dependências), como fica em _shared/resumo.js. */
export async function gerarResumo() {
  const r = await build({
    entryPoints: [join(RAIZ, 'src', 'resumoDia.ts')], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
    write: false, legalComments: 'none', absWorkingDir: RAIZ,
  });
  return '// GERADO por `npm run gerar-funcoes` a partir de src/resumoDia.ts (e das contas que ele usa).\n'
    + '// Não edite à mão: mude src/resumoDia.ts e rode o comando de novo. O teste whatsappFuncao.test.ts confere.\n'
    + r.outputFiles[0].text;
}

/**
 * Junta index.ts da função com os arquivos de _shared que ela importa.
 * `import * as X from '../_shared/a.js'` vira um bloco fechado (os nomes de dentro não se misturam com os do index);
 * `import { ... } from '../_shared/a.ts'` cola o arquivo (sem os imports dele), como já era feito com o ndvi.
 */
export function arquivoUnico(nome) {
  const index = readFileSync(join(FUNCOES, nome, 'index.ts'), 'utf8');
  const topo = ['// @ts-nocheck', `// Função "${nome}" em um arquivo só, para colar no editor do painel do Supabase. Gerado por scripts/funcaoUnica.mjs.`];
  const partes = [];
  const corpo = [];
  for (const linha of index.split('\n')) {
    const ns = /^import \* as (\w+) from '\.\.\/_shared\/([\w.-]+)';$/.exec(linha);
    const nomeado = /^import \{[^}]*\} from '\.\.\/_shared\/([\w.-]+)';$/.exec(linha);
    if (ns) {
      const cod = readFileSync(join(FUNCOES, '_shared', ns[2]), 'utf8');
      const m = /\nexport \{([^}]*)\};\s*$/.exec(cod);
      if (!m) throw new Error(`_shared/${ns[2]} sem "export { ... }" no fim`);
      partes.push(`const ${ns[1]} = (() => {\n${cod.slice(0, m.index)}\nreturn {${m[1]}};\n})();`);
    } else if (nomeado) {
      partes.push(readFileSync(join(FUNCOES, '_shared', nomeado[1]), 'utf8').split('\n').filter((l) => !l.startsWith('import')).join('\n'));
    } else corpo.push(linha);
  }
  // os imports de fora (npm:...) vão para o topo
  const imports = corpo.filter((l) => l.startsWith('import '));
  return [...topo, imports.join('\n'), ...partes, corpo.filter((l) => !l.startsWith('import ')).join('\n')].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const nome = process.argv[2];
  if (!nome || nome === '--resumo') writeFileSync(ARQ_RESUMO, await gerarResumo());
  else process.stdout.write(arquivoUnico(nome));
}
