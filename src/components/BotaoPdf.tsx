// Botão "Gerar PDF" do fim de cada simulação: monta o relatório e abre o compartilhar do celular
// (WhatsApp, e-mail, imprimir). Onde o celular não deixa compartilhar, salva em Downloads. Funciona sem internet.
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { hojeISO } from '../calc';
import { compartilharArquivo, gerarPdf } from '../exportar';
import { subtituloSimulacao, type RelatorioSimulacao } from '../simulacaoPdf';
import { useAviso } from './ui';
import { mensagemDeErro } from '../erros';

/** Monta o PDF e manda para o compartilhar (ou baixa). Devolve como foi. */
export async function enviarPdfSimulacao(rel: RelatorioSimulacao, fazenda: string | null | undefined, hoje = hojeISO()) {
  const bytes = gerarPdf(rel.titulo, subtituloSimulacao(fazenda, hoje, rel.rotuloData), rel.blocos);
  return compartilharArquivo(bytes, `${rel.nomeArquivo}.pdf`, 'application/pdf', rel.titulo);
}

/**
 * gerar: monta o relatório com os números que estão na tela (só é chamado no toque, não a cada letra digitada).
 * pronto: false enquanto falta número para a conta; o botão fica apagado e diz o que fazer.
 */
export function BotaoPdf({ gerar, pronto = true, nome = 'gerarPdf', sobre = 'desta simulação', compacto, rotulo = 'Gerar PDF', fazenda: fazendaFixa, faltando }: {
  gerar: (hoje: string) => RelatorioSimulacao | null; pronto?: boolean; nome?: string; sobre?: string;
  /** Só o botão, sem o cartão e a explicação (para listas, um em cada item). */
  compacto?: boolean;
  /** Texto do botão (sem o 📄). */
  rotulo?: string;
  /** Nome da fazenda no alto do PDF. Sem isso, vai o da fazenda quando só tem uma. */
  fazenda?: string | null;
  /** O que dizer embaixo do botão enquanto não está pronto. */
  faltando?: string;
}) {
  const aviso = useAviso();
  const [ocupado, setOcupado] = useState(false);
  // O nome da fazenda vai no alto do PDF quando só tem uma (com várias, a simulação não é de uma só).
  const fazendas = useLiveQuery(() => db.propriedades.toArray());
  const fazenda = fazendaFixa !== undefined ? fazendaFixa : fazendas?.length === 1 ? fazendas[0].nome : null;
  const fazer = async () => {
    const rel = pronto ? gerar(hojeISO()) : null;
    if (!rel) return aviso(faltando ?? 'Preencha os números da simulação primeiro.', true);
    setOcupado(true);
    try {
      const r = await enviarPdfSimulacao(rel, fazenda);
      if (r === 'baixado') aviso('PDF salvo em Downloads. Abra para imprimir, ou mande no WhatsApp pelo clipe 📎.');
    } catch (e) { aviso('Não consegui gerar o PDF: ' + mensagemDeErro(e), true); }
    finally { setOcupado(false); }
  };
  if (compacto) return (
    <button className="btn sec largo pequeno" style={{ marginTop: 10 }} data-testid={nome} onClick={fazer} disabled={ocupado || !pronto} aria-label={`${rotulo} ${sobre}`}>📄 {rotulo}</button>
  );
  return (
    <div className="cartao botao-pdf" data-testid={nome}>
      <button className="btn largo" onClick={fazer} disabled={ocupado || !pronto} aria-label={`${rotulo} ${sobre}`}>📄 {rotulo}</button>
      <p className="mudo" style={{ margin: '8px 0 0', fontSize: 15 }}>
        {pronto ? `Relatório ${sobre} para imprimir ou mandar pelo WhatsApp.` : faltando ?? 'Preencha os números acima para gerar o PDF.'}
      </p>
    </div>
  );
}
