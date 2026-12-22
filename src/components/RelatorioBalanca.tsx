import { useRef, useState } from 'react';
import { lerRelatorioBalanca, type RelatorioLido } from '../relatorioBalanca';
import { hojeISO } from '../calc';
import { mensagemDeErro } from '../erros';

/**
 * Botão para trazer o arquivo de pesagem que a balança gera (CSV, TXT, Excel ou PDF).
 * O arquivo é lido no celular mesmo: funciona sem internet e nada sai do aparelho.
 */
export function BotaoRelatorioBalanca({ aoLer, aoErro, classe = 'btn sec largo' }: {
  aoLer: (r: RelatorioLido) => void; aoErro: (m: string) => void; classe?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const aoLerAtual = useRef(aoLer); // o arquivo demora a abrir: usa a tela como está quando ele chega
  aoLerAtual.current = aoLer;
  const escolheu = async (a?: File) => {
    if (!a) return;
    setLendo(true);
    try { const r = await lerRelatorioBalanca(new Uint8Array(await a.arrayBuffer()), a.name, hojeISO()); aoLerAtual.current(r); }
    catch (e) { aoErro(mensagemDeErro(e)); }
    finally {
      setLendo(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <>
      <input ref={ref} type="file" hidden data-testid="arquivoBalanca"
        accept=".csv,.txt,.xlsx,.xlsm,.xls,.pdf,.prn,.dat,text/csv,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => escolheu(e.target.files?.[0])} />
      <button type="button" className={classe} disabled={lendo} data-testid="relatorioBalanca" onClick={() => ref.current?.click()}>
        {lendo ? 'Lendo o relatório…' : '📄 Baixar o relatório de peso da balança'}
      </button>
      <p className="mudo" style={{ fontSize: 14, margin: '6px 0 0' }}>Para balanças que geram o relatório da pesagem: escolha o arquivo (CSV, Excel, TXT ou PDF) e o app põe o peso de cada animal.</p>
    </>
  );
}
