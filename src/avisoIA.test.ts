// Toda tela que usa Inteligência Artificial mostra o aviso "Resultado gerado por Inteligência Artificial!".
// Este teste olha o código das telas: se alguém criar uma tela nova com leitura por foto ou com o Consultor
// e esquecer o aviso, ele falha e diz qual arquivo.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname);

function telas(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return telas(p);
    return n.endsWith('.tsx') && !n.endsWith('.test.tsx') ? [p] : [];
  });
}

const arquivos = telas(SRC).map((p) => ({ nome: relative(SRC, p), cod: readFileSync(p, 'utf8') }));
const temAviso = (cod: string) => /<AvisoIA\b/.test(cod) || /gerad[ao] por Inteligência Artificial/.test(cod);

describe('aviso de Inteligência Artificial', () => {
  it('o aviso diz que o resultado foi gerado por Inteligência Artificial', () => {
    const ui = readFileSync(join(SRC, 'components', 'ui.tsx'), 'utf8');
    expect(ui).toMatch(/Resultado gerado por Inteligência Artificial!/);
  });

  it('o botão de ler pela foto mostra o aviso', () => {
    const foto = arquivos.find((a) => a.nome === join('components', 'Foto.tsx'))!;
    expect(foto.cod).toMatch(/\{!semAvisoIA && <AvisoIA \/>\}/);
  });

  it('quem tira o aviso do botão de foto mostra o aviso na mesma tela', () => {
    const semAviso = arquivos.filter((a) => /<BotaoFoto[^>]*\bsemAvisoIA\b/s.test(a.cod));
    for (const a of semAviso) expect(temAviso(a.cod), a.nome).toBe(true);
  });

  it('toda tela que chama a IA direto (foto da nota, Consultor) mostra o aviso', () => {
    const chamaIA = arquivos.filter((a) => /\b(lerFoto<|perguntarConsultor\()/.test(a.cod) && a.nome !== join('components', 'Foto.tsx'));
    expect(chamaIA.map((a) => a.nome).sort()).toEqual([join('components', 'ImportarNota.tsx'), join('pages', 'Consultor.tsx')]);
    for (const a of chamaIA) expect(temAviso(a.cod), a.nome).toBe(true);
  });
});
