// A função "ndvi" é publicada pelo editor do painel como UM arquivo (_shared/ndvi.ts + ndvi/index.ts juntos).
// Este teste junta os dois do mesmo jeito e confere que o resultado compila (ex.: o mesmo nome declarado nos dois derruba a função).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';

describe('função ndvi em um arquivo só', () => {
  it('junta e compila sem nome repetido', async () => {
    const shared = readFileSync('supabase/functions/_shared/ndvi.ts', 'utf8').split('\n').filter((l) => !l.startsWith('import')).join('\n');
    const index = readFileSync('supabase/functions/ndvi/index.ts', 'utf8').split('\n').filter((l) => !l.includes('_shared/ndvi.ts')).join('\n');
    await expect(transform(shared + '\n' + index, { loader: 'ts', format: 'esm' })).resolves.toBeTruthy();
  });
});
