// Quadro "Veio da nota de venda", no formulário de venda do lote: o que o app leu da nota, o que a pessoa precisa
// conferir e as escolhas que a nota não deixa claras (quilo vivo ou de carcaça, nota com mais cabeças que o lote).
import type { DadosNota } from '../notaFiscal';
import type { KgDaNota, NotaUsada, VendaDaNota } from '../vendaNota';
import type { ViaNota } from './ImportarNota';
import { fmtData, fmtNum } from '../calc';
import { Opcoes } from './ui';
import { rs } from '../pages/Nutricao';

export interface NotaNaVenda {
  d: DadosNota; v: VendaDaNota; via: ViaNota;
  /** A nota já virou venda ou é a nota de compra de um lote. */
  usada: NotaUsada | null;
  /** A data da nota não serve para esta venda (antes da entrada do lote ou depois de hoje). */
  dataFora: string | null;
  /** A pessoa escolheu se o quilo da nota é vivo ou de carcaça. */
  kgComo?: KgDaNota;
  /** Parte da nota que é deste lote (1 = toda; menos quando a nota tem mais cabeças que o lote). */
  parte: number;
}

const DE_ONDE: Record<NonNullable<VendaDaNota['origemPeso']>, string> = { nota: 'da nota', lote: 'da pesagem do lote', rendimento: 'calculado pelo rendimento' };

export function ResumoNotaVenda({ nota, cabLote, aoUsarCabecasDoLote, aoTrocarKg, aoDigitarSemNota }: {
  nota: NotaNaVenda; cabLote: number; aoUsarCabecasDoLote: () => void; aoTrocarKg: (k: KgDaNota) => void; aoDigitarSemNota: () => void;
}) {
  const { d, v, usada, dataFora, parte } = nota;
  const vendido = !v.valor ? null
    : v.kg ? `${fmtNum(v.kg.total, 0)} kg ${v.kg.tipo === 'vivo' ? 'vivos' : 'de carcaça'} × ${rs(v.kg.precoKg)} = ${rs(v.valor)}${v.kg.tipo === 'carcaca' && v.arrobas ? ` (${fmtNum(v.arrobas, 2)} @)` : ''}`
      : v.arrobas ? `${fmtNum(v.arrobas, 2)} @ × ${rs(v.preco)} = ${rs(v.valor)}`
        : v.cabecas && v.preco ? `${v.cabecas} cab × ${rs(v.preco)} = ${rs(v.valor)}` : rs(v.valor);
  const linhas: [string, string | null][] = [
    ['Comprador', d.comprador ? `${d.comprador}${d.docComprador ? ` (${d.docComprador})` : ''}` : null],
    ['Destino', d.destino],
    ['Nota', d.numero ? `nº ${d.numero}${d.emissao ? ` de ${fmtData(d.emissao)}` : ''}` : null],
    ['Animais', d.descricao || null],
    ['Cabeças', d.cabecas ? String(d.cabecas) : null],
    ['Vendido', vendido],
    ['Peso vivo', v.peso ? `${fmtNum(v.peso, 1)} kg por cabeça${v.origemPeso ? ` (${DE_ONDE[v.origemPeso]})` : ''}` : null],
    ['Funrural e descontos', v.descontos > 0 ? `${rs(v.descontos)} (já no campo de descontos)` : null],
    ['Frete na nota', d.frete ? `${rs(d.frete)} (se foi você quem pagou, coloque no Frete)` : null],
    ['GTA', d.gta.length ? d.gta.join(', ') : null],
  ];
  const cabDemais = d.cabecas != null && d.cabecas > cabLote && parte === 1;
  return (
    <div className="cartao" data-testid="resumoNotaVenda">
      <h3>Veio da nota de venda</h3>
      {usada?.tipo === 'venda' && (
        <div className="alerta ruim" data-testid="notaVendaRepetida"><span className="ic">⚠️</span><div><b>Esta nota já foi lançada</b>
          Ela já está na venda{usada.data ? ` de ${fmtData(usada.data)}` : ''} do lote “{usada.lote}”. Confira para não lançar a venda duas vezes.</div></div>
      )}
      {usada?.tipo === 'compra' && (
        <div className="alerta ruim" data-testid="notaDeCompra"><span className="ic">⚠️</span><div><b>Esta é uma nota de compra</b>
          É a nota da compra do lote “{usada.lote}”. Para lançar a venda, anexe a nota fiscal da venda.</div></div>
      )}
      <table className="tab"><tbody>
        {linhas.filter(([, x]) => x).map(([k, x]) => <tr key={k}><td className="mudo">{k}</td><td>{x}</td></tr>)}
      </tbody></table>
      {v.kg && (
        <div className="campo" style={{ marginTop: 10 }} data-testid="notaKg">
          <span>A nota está em quilo. É peso vivo ou de carcaça?</span>
          <Opcoes valor={v.kg.tipo} aoMudar={aoTrocarKg} opcoes={[{ valor: 'vivo', rotulo: 'Kg vivo' }, { valor: 'carcaca', rotulo: 'Kg de carcaça' }]} />
          {!v.kg.escrito && !nota.kgComo && <small>A nota não escreve qual é. Pelo preço do quilo e pelo peso do lote, o app achou que é kg {v.kg.tipo === 'vivo' ? 'vivo' : 'de carcaça'}. Confira.</small>}
        </div>
      )}
      {cabDemais && (
        <div className="alerta atencao" style={{ marginTop: 8 }} data-testid="notaCabecasDemais"><span className="ic">🐂</span><div>
          <b>A nota tem {d.cabecas} cabeças e o lote tem {cabLote}</b>
          Se a nota junta animais de mais de um lote, lance aqui só os deste lote: as arrobas, o valor e os descontos ficam proporcionais.
          <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={aoUsarCabecasDoLote} data-testid="usarCabecasDoLote">Usar só as {cabLote} cabeças do lote</button>
        </div></div>
      )}
      {parte < 1 && <div className="dica" data-testid="notaParte">Lançando só as {cabLote} cabeças deste lote: as arrobas, o valor e os descontos da nota foram divididos pelas cabeças.</div>}
      {dataFora && <div className="alerta atencao" style={{ marginTop: 8 }} data-testid="notaDataFora"><span className="ic">📅</span><div><b>Confira a data</b>{dataFora}</div></div>}
      {d.faltando.length > 0 && <div className="alerta atencao" style={{ marginTop: 8 }} data-testid="notaFaltando"><span className="ic">✍️</span><div><b>Não achei na nota</b>{d.faltando.join(', ')}. Preencha abaixo.</div></div>}
      {v.avisos.map((a) => <div key={a} className="dica">{a}</div>)}
      <div className="dica" style={{ marginTop: 6 }}>Confira tudo abaixo antes de salvar. A comissão e o frete que você pagou não vêm na nota. Se o preço combinado foi outro, troque o preço.</div>
      <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={aoDigitarSemNota} data-testid="digitarSemNota">Digitar sem a nota</button>
    </div>
  );
}
