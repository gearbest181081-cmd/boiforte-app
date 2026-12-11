// Relatório em PDF do resumo do WhatsApp do Dono (para imprimir ou mandar pelo WhatsApp como arquivo).
// O conteúdo é o mesmo do texto da tela (src/resumoDia.ts): rebanho, trato (ou a semana) e os avisos.
// Conta pura, sem tela: funciona sem internet e é testado em resumoPdf.test.ts.
import { fmtData, somaDias } from './calc';
import type { Bloco } from './exportar';
import type { ResumoWhats } from './resumoDia';
import type { RelatorioSimulacao } from './simulacaoPdf';
import { nomeArquivo } from './relatorioPesagem';

const ddmm = (iso: string) => fmtData(iso).slice(0, 5);
/** O PDF só tem as letras comuns: tira os emojis (no papel virariam "?"). */
// eslint-disable-next-line no-misleading-character-class -- tira cada código sozinho (U+FE0F e U+200D que sobram dos emojis)
export const semEmoji = (s: string) => s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}️‍]/gu, '').replace(/\s{2,}/g, ' ').trim();
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function pdfResumo(r: ResumoWhats, fazenda: string | null | undefined, hoje: string): RelatorioSimulacao {
  const diario = r.tipo === 'diario';
  const blocos: Bloco[] = [
    { tipo: 'texto', titulo: 'Rebanho', texto: semEmoji(r.rebanho) },
    { titulo: diario ? 'Trato de hoje' : 'O que aconteceu na semana', cabecalho: [''], linhas: r.linhas.map((l) => [semEmoji(l)]), texto: true },
  ];
  if (!r.avisos.length) blocos.push({ tipo: 'texto', titulo: 'Nenhum aviso', texto: 'Tudo em dia.', nivel: 'bom' });
  else {
    const graves = r.avisos.filter((a) => a.nivel === 'ruim').length;
    const atencao = r.avisos.length - graves;
    blocos.push({
      tipo: 'texto', nivel: graves ? 'ruim' : 'atencao',
      titulo: `${plural(r.avisos.length, 'aviso', 'avisos')} para resolver`,
      texto: [graves ? plural(graves, 'problema', 'problemas') : '', atencao ? `${atencao} de atenção` : ''].filter(Boolean).join(' e ') + '. Os mais graves primeiro.',
    });
    // No PDF vão todos os avisos (no WhatsApp o texto corta em 8).
    for (const a of r.avisos) blocos.push({ tipo: 'texto', titulo: semEmoji(a.titulo), texto: semEmoji(a.texto), nivel: a.nivel });
  }
  blocos.push({ tipo: 'texto', texto: `Feito no app BoiForteApp em ${fmtData(hoje)}. É o mesmo resumo da tela WhatsApp do Dono.` });
  return {
    titulo: diario ? 'Resumo do dia' : `Resumo da semana: ${ddmm(somaDias(hoje, -7))} a ${ddmm(somaDias(hoje, -1))}`,
    nomeArquivo: nomeArquivo(diario ? 'resumo-do-dia' : 'resumo-da-semana', ...(fazenda ? [fazenda] : []), hoje),
    rotuloData: 'resumo de',
    blocos,
  };
}
