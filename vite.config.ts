import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Gera o service worker com a lista de todos os arquivos do build,
// para que o app inteiro fique guardado no celular já na primeira visita.
function serviceWorker(): Plugin {
  return {
    name: 'boiforte-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const pub = [
        'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
        'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png',
        'logo-verde.webp', 'marca-verde.webp',
      ];
      const version = Date.now().toString(36);
      const template = readFileSync(new URL('./src/sw-template.js', import.meta.url), 'utf8');
      const source = template
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(['./', ...files, ...pub].map((f) => (f === './' ? f : './' + f))));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/**
 * Trava a regra de segurança da página (CSP) no endereço do NOSSO servidor: no index.html fica "https://*.supabase.co"
 * (vale para o `npm run dev`) e no site publicado só o endereço deste projeto. Assim, mesmo que um código estranho
 * entrasse na página, não conseguiria mandar dados para o projeto de outra pessoa no mesmo provedor.
 */
export function travarServidor(html: string, urlNuvem: string | undefined): string {
  const origem = urlNuvem?.trim() ? new URL(urlNuvem.trim()).origin : '';
  const novo = html.replace(/connect-src 'self' https:\/\/\*\.supabase\.co;/, `connect-src 'self'${origem ? ' ' + origem : ''};`);
  if (novo === html) throw new Error('A regra connect-src do index.html mudou: confira travarServidor em vite.config.ts.');
  return novo;
}
function politicaDeConexao(modo: string): Plugin {
  return { name: 'boiforte-csp', apply: 'build', transformIndexHtml: (html) => travarServidor(html, loadEnv(modo, process.cwd()).VITE_SUPABASE_URL) };
}

/** Aviso de direitos autorais no topo de cada arquivo de código publicado (ver LICENSE). */
const AVISO = '/*! BoiForteApp © 2026 - todos os direitos reservados. Proibido copiar, modificar ou reutilizar este código (Lei 9.609/1998). Ver LICENSE. */';

export default defineConfig(({ command, mode }) => ({
  base: './',
  // O app fica em /app/ e a página de vendas (pasta site/) na raiz: scripts/montarSite.mjs copia o site para dist/.
  // Tudo no app é relativo ('./'), então ele não muda nada por estar numa pasta.
  plugins: [react(), serviceWorker(), politicaDeConexao(mode)],
  // No site publicado não sai nada no console do navegador (nem do app, nem das bibliotecas): quem inspeciona
  // a página não vê mensagem de erro com dado da fazenda ou do servidor. scripts/conferirVazamento.mjs confere.
  ...(command === 'build' ? { esbuild: { drop: ['console', 'debugger'] as ('console' | 'debugger')[] } } : {}),
  build: {
    outDir: 'dist/app',
    // sem "source map": o site publica só o código final, sem o código original junto
    sourcemap: false,
    rollupOptions: { output: { banner: AVISO } },
  },
  test: { environment: 'node' },
} as any));
