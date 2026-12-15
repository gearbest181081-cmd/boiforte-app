import { defineConfig, type Plugin } from 'vite';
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

/** Aviso de direitos autorais no topo de cada arquivo de código publicado (ver LICENSE). */
const AVISO = '/*! BoiForteApp © 2026 - todos os direitos reservados. Proibido copiar, modificar ou reutilizar este código (Lei 9.609/1998). Ver LICENSE. */';

export default defineConfig({
  base: './',
  // O app fica em /app/ e a página de vendas (pasta site/) na raiz: scripts/montarSite.mjs copia o site para dist/.
  // Tudo no app é relativo ('./'), então ele não muda nada por estar numa pasta.
  plugins: [react(), serviceWorker()],
  build: {
    outDir: 'dist/app',
    // sem "source map": o site publica só o código final, sem o código original junto
    sourcemap: false,
    rollupOptions: { output: { banner: AVISO } },
  },
  test: { environment: 'node' },
} as any);
