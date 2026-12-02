// A função "whatsapp" usa uma cópia empacotada de src/resumoDia.ts (_shared/resumo.js). Este teste confere que a cópia
// está em dia, que dá o mesmo resultado do app e que o "arquivo único" (para o editor do painel) compila.
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
// @ts-expect-error script em JS puro
import { ARQ_RESUMO, arquivoUnico, gerarResumo } from '../../scripts/funcaoUnica.mjs';
import * as App from '../resumoDia';

describe('função whatsapp', () => {
  it('_shared/resumo.js está igual ao gerado de src/resumoDia.ts (rode `npm run gerar-funcoes`)', async () => {
    const novo = await gerarResumo();
    if (process.env.ATUALIZAR_FUNCOES) writeFileSync(ARQ_RESUMO, novo);
    expect(readFileSync(ARQ_RESUMO, 'utf8')).toBe(novo);
  });

  it('a cópia do servidor dá o mesmo resumo do app', async () => {
    const Srv = await import(pathToFileURL(ARQ_RESUMO).href);
    const d: App.DadosResumo = {
      fazenda: 'Moriá', hoje: '2026-12-01', formulas: [], ingredientes: [], fornecimentos: [], movimentos: [], lembretes: [], animais: [], grupos: [],
      vendas: [], reproducao: [], pesosCria: [], desmamas: [], estacoes: [], anotacoes: [{ id: 1, texto: 'Cerca', urgente: true, data: '2026-11-30', criadoEm: 0 }],
      lotes: [{ id: 'a', propriedadeId: 1, nome: 'Bois', fase: 'tip', sexo: 'macho', controle: 'lote', qtdCabecas: 20, dataEntrada: '2026-09-01', criadoEm: 0 }] as never,
      pesagens: [{ id: 'p', loteId: 'a', data: '2026-09-01', tipo: 'media', pesoMedio: 300, qtdPesada: 20, criadoEm: 0 }] as never,
      sanidade: [],
    };
    for (const t of ['diario', 'semanal'] as const) {
      expect(Srv.variaveisResumo(Srv.montarResumo(d, t))).toEqual(App.variaveisResumo(App.montarResumo(d, t)));
    }
    expect(Srv.avisosSerios(d).map(Srv.chaveAviso)).toEqual(App.avisosSerios(d).map(App.chaveAviso));
  });

  it('arquivo único junta e compila sem nome repetido', async () => {
    const txt = arquivoUnico('whatsapp');
    expect(txt).not.toMatch(/from '\.\.\/_shared/);
    expect(txt.startsWith('// @ts-nocheck\n')).toBe(true);
    expect(txt).toMatch(/^import \{ createClient \} from 'npm:@supabase\/supabase-js/m);
    await expect(transform(txt, { loader: 'ts', format: 'esm' })).resolves.toBeTruthy();
  });
});
