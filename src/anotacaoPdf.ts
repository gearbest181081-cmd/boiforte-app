// PDF de uma anotação (Anotações e tarefas): o que precisa ser feito, situação, urgência, tipo, lugar,
// quem anotou e quando, e as fotos. Para mandar pelo WhatsApp ou imprimir e entregar para quem vai fazer.
// Conta pura, sem tela: funciona sem internet e é testado em anotacaoPdf.test.ts.
import type { Anotacao } from './db';
import { fmtData } from './calc';
import { CATEGORIAS } from './anotacoes';
import type { Bloco, Celula } from './exportar';
import type { RelatorioSimulacao } from './simulacaoPdf';
import { nomeArquivo } from './relatorioPesagem';
import { semEmoji } from './resumoPdf';

/** Situação da tarefa, em palavras (a mesma no alto do PDF e na tabela). */
export function situacaoAnotacao(a: Pick<Anotacao, 'feita' | 'feitaEm' | 'feitaPor'>): string {
  if (!a.feita) return 'A fazer';
  return `Feita${a.feitaEm ? ` em ${fmtData(a.feitaEm)}` : ''}${a.feitaPor ? ` por ${semEmoji(a.feitaPor)}` : ''}`;
}

/**
 * lugar: módulo e piquete como aparecem na tela ("" se não marcado).
 * fotos: os bytes JPEG de cada foto, na ordem da anotação; null = a foto não está neste celular.
 */
export function pdfAnotacao(a: Anotacao, lugar: string, fotos: (Uint8Array | null)[], hoje: string): RelatorioSimulacao {
  const cat = a.categoria ? CATEGORIAS[a.categoria] : null;
  const urgente = !!a.urgente && !a.feita;
  // tira os emojis linha a linha (o semEmoji sozinho juntaria as linhas que a pessoa separou)
  const texto = a.texto.split('\n').map(semEmoji).join('\n').trim() || a.texto.trim();
  const blocos: Bloco[] = [];
  blocos.push(a.feita
    ? { tipo: 'texto', nivel: 'bom', titulo: 'Feita', texto: `${situacaoAnotacao(a)}.` }
    : urgente
      ? { tipo: 'texto', nivel: 'ruim', titulo: 'URGENTE: a fazer', texto: 'Marcada como urgente. Ainda não foi feita.' }
      : { tipo: 'texto', nivel: 'atencao', titulo: 'A fazer', texto: 'Ainda não foi feita.' });
  blocos.push({ tipo: 'texto', titulo: 'O que precisa ser feito', texto, tam: 13, paragrafos: true });
  const linhas: Celula[][] = [
    ['Situação', situacaoAnotacao(a)],
    ['Urgência', a.urgente ? 'Urgente' : 'Pode esperar'],
    ['Tipo', cat ? cat.nome : 'Não marcado'],
    ['Onde', semEmoji(lugar) || 'Lugar não marcado'],
    ['Anotada em', fmtData(a.data)],
  ];
  if (a.autor) linhas.push(['Anotada por', semEmoji(a.autor)]);
  blocos.push({ titulo: 'Detalhes', cabecalho: ['', ''], linhas, larguras: [1, 3], texto: true });
  const tem = fotos.filter((f): f is Uint8Array => !!f);
  const faltam = fotos.length - tem.length;
  if (tem.length) blocos.push({ tipo: 'fotos', titulo: tem.length === 1 ? 'Foto' : `Fotos (${tem.length})`, fotos: tem });
  if (faltam) {
    blocos.push({
      tipo: 'texto', nivel: 'atencao',
      texto: `${faltam === 1 ? 'Uma foto não está' : `${faltam} fotos não estão`} neste celular e ${faltam === 1 ? 'ficou' : 'ficaram'} fora do PDF. Abra a anotação com internet e gere de novo.`,
    });
  }
  blocos.push({ tipo: 'texto', texto: `Feito no app BoiForteApp em ${fmtData(hoje)}.` });
  return {
    titulo: cat ? `Anotação: ${cat.nome}` : 'Anotação',
    nomeArquivo: nomeArquivo('anotacao', texto.replace(/\s+/g, ' ').slice(0, 40), hoje),
    rotuloData: 'feito em',
    blocos,
  };
}
