// Ficha do lote: os animais acrescentados (com desfazer e a compra de cada entrada) e os gastos antes × depois.
import { Fragment, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type EntradaAnimais, type Lancamento, type Lote } from '../db';
import { fmtData, fmtGmd, fmtKg } from '../calc';
import { compraDaEntrada, desfazerEntrada, lancarCompraEntrada, nomeGrupo, nomePeriodo, NOTA_ANTES_DEPOIS, valorCompraEntrada } from '../entradas';
import type { AntesDepois, CustoFase } from '../financeiro';
import { BotaoGravar, CampoNumero, num, numReais, paraCampo, useAviso } from './ui';
import { rs } from '../pages/Nutricao';
import { mensagemDeErro } from '../erros';

const cor = (v: number | null, preco: number) => (v != null && v > preco ? 'var(--alerta)' : undefined);

/** Lista das entradas de animais do lote, com a compra de cada uma e o botão de desfazer. */
export function CartaoEntradas({ lote, veDinheiro, podeMexer }: { lote: Lote; veDinheiro: boolean; podeMexer: boolean }) {
  const aviso = useAviso();
  const compras = useLiveQuery(() => db.lancamentos.where('loteId').equals(lote.id!).filter((l) => l.origem === 'entrada_lote').toArray(), [lote.id]);
  const [abrir, setAbrir] = useState<number | null>(null);
  const ents = [...(lote.entradas ?? [])].sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm - a.criadoEm);
  if (!ents.length) return null;
  const soma = ents.reduce((t, e) => t + e.cabecas, 0);
  const desfazer = async (e: EntradaAnimais) => {
    if (!window.confirm(`Desfazer a entrada de ${e.cabecas} animais em ${fmtData(e.data)}? As cabeças saem do lote${veDinheiro ? ' e a compra e a pesagem dessa entrada são apagadas' : ' e a pesagem dessa entrada é apagada'}.`)) return;
    try { await desfazerEntrada(lote.id!, e.criadoEm); aviso(`Entrada desfeita: ${e.cabecas} cabeças saíram do lote.`); }
    catch (err) { aviso(mensagemDeErro(err), true); }
  };
  return (
    <>
      <h2>Animais acrescentados</h2>
      <div className="cartao rolagem" data-testid="entradasDoLote">
        <table className="tab">
          <thead><tr><th>Data</th><th className="n">Cab.</th><th className="n">Peso</th>{veDinheiro && <th className="n">Compra</th>}</tr></thead>
          <tbody>
            {ents.map((e) => {
              const compra = compras ? compraDaEntrada(compras, lote.id!, e) : undefined;
              return (
                <Fragment key={e.criadoEm}>
                  <tr className={podeMexer ? 'sem-linha' : undefined}>
                    <td>{fmtData(e.data)}
                      <div className="mudo" style={{ fontSize: 13 }}>{e.cabecasAntes} → {e.cabecasAntes + e.cabecas} cab{e.origem ? ` · ${e.origem}` : ''}</div>
                      {e.obs ? <div className="mudo" style={{ fontSize: 13 }}>{e.obs}</div> : null}
                    </td>
                    <td className="n"><b>+{e.cabecas}</b></td>
                    <td className="n" style={{ whiteSpace: 'nowrap' }}>{e.pesoMedio ? fmtKg(e.pesoMedio, 0) : '—'}</td>
                    {veDinheiro && <td className="n" style={{ whiteSpace: 'nowrap' }}>{compra ? rs(compra.valor, 0) : <span className="mudo">falta</span>}</td>}
                  </tr>
                  {podeMexer && (
                    <tr>
                      <td colSpan={veDinheiro ? 4 : 3} style={{ paddingTop: 0 }}>
                        <div className="botoes">
                          {veDinheiro && <button className="btn sec pequeno" onClick={() => setAbrir(abrir === e.criadoEm ? null : e.criadoEm)} data-testid="compraEntrada">{compra ? 'Refazer compra' : 'Lançar compra'}</button>}
                          <button className="btn sec pequeno" onClick={() => desfazer(e)} data-testid="desfazerEntrada">Desfazer</button>
                        </div>
                        {abrir === e.criadoEm && <FormCompraEntrada lote={lote} e={e} compra={compra} aoTerminar={() => setAbrir(null)} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <p className="mudo" style={{ marginTop: 10, marginBottom: 0 }}>
          {soma} cabeça{soma === 1 ? '' : 's'} acrescentada{soma === 1 ? '' : 's'} depois do começo do lote. Peso: peso médio dos animais que entraram.
          {lote.controle === 'lote' ? ' O peso que eles trouxeram não conta como ganho no GMD.' : ''}
        </p>
      </div>
    </>
  );
}

/** compra: a já lançada ("Refazer compra"): os campos vêm com os valores dela e o aviso explica que ela será trocada. */
function FormCompraEntrada({ lote, e, compra, aoTerminar }: { lote: Lote; e: EntradaAnimais; compra?: Lancamento; aoTerminar: () => void }) {
  const aviso = useAviso();
  const [preco, setPreco] = useState(paraCampo(compra?.compraPreco, ''));
  const [com, setCom] = useState(paraCampo(compra?.compraComissao != null ? compra.compraComissao * 100 : undefined, '0'));
  const [frete, setFrete] = useState(paraCampo(compra?.compraFrete, '0'));
  const [nf, setNf] = useState(paraCampo(compra?.compraNf, '0'));
  const c = { precoCab: numReais(preco) ?? 0, comissaoPct: (num(com) ?? 0) / 100, frete: numReais(frete) ?? 0, nfGta: numReais(nf) ?? 0 };
  const salvar = async () => {
    try { await lancarCompraEntrada(lote.id!, e.criadoEm, c); aviso('Compra lançada.'); aoTerminar(); }
    catch (err) { aviso(mensagemDeErro(err), true); }
  };
  return (
    <div className="cartao" style={{ marginTop: 8 }}>
      <b>{compra ? 'Refazer a compra' : 'Compra'} dos {e.cabecas} animais de {fmtData(e.data)}</b>
      {compra && (
        <p className="mudo" style={{ margin: '6px 0 0' }} data-testid="avisoRefazerCompraEntrada">
          Os campos já vêm com a compra atual ({rs(compra.valor, 0)}). Ao salvar, ela é trocada pela nova (não fica lançada duas vezes) e vale só para estes {e.cabecas} animais. O custo por cabeça e o resultado do lote passam a usar os valores novos.
        </p>
      )}
      <CampoNumero rotulo="Preço por cabeça" valor={preco} aoMudar={setPreco} unidade="R$" nome="entradaCompraPreco" />
      <CampoNumero rotulo="Comissão" valor={com} aoMudar={setCom} unidade="%" nome="entradaCompraComissao" />
      <CampoNumero rotulo="Frete" valor={frete} aoMudar={setFrete} unidade="R$" nome="entradaCompraFrete" />
      <CampoNumero rotulo="NF + GTA" valor={nf} aoMudar={setNf} unidade="R$" nome="entradaCompraNf" />
      {c.precoCab > 0 && <p style={{ margin: 0 }}><b>Total: {rs(valorCompraEntrada(e.cabecas, c))}</b></p>}
      <div className="botoes"><BotaoGravar className="btn pequeno" aoGravar={salvar}>Salvar compra</BotaoGravar><button className="btn sec pequeno" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

/** Gastos antes e depois de acrescentar animais, e quanto cada grupo já custou por cabeça. */
export function CartaoAntesDepois({ c, precoArroba, rendimento, saida }: { c: AntesDepois; precoArroba: number; rendimento: number; saida?: string | null }) {
  const fs = c.periodos;
  const temMeta = fs.some((f) => f.gmdDaMeta);
  const linha = (rotulo: ReactNode, v: (f: CustoFase) => ReactNode, teste?: string) => (
    <tr><td>{rotulo}</td>{fs.map((f, i) => <td key={i} className="n" data-testid={teste ? `${teste}-${i}` : undefined}>{v(f)}</td>)}</tr>
  );
  return (
    <>
      <h2>Antes e depois de acrescentar animais</h2>
      <div className="cartao" data-testid="antesDepois">
        <div className="grade">
          {c.grupos.map((g) => (
            <div key={g.id} className="indicador" data-testid={`grupo-${g.id === 'comeco' ? 'comeco' : 'novo'}`}>
              <div className="rotulo">{nomeGrupo(g)}</div>
              <div className="valor">{g.totalCab != null ? rs(g.totalCab, 0) : rs(g.gastoCab.geral, 0)}</div>
              <div className="mudo" style={{ fontSize: 13 }}>
                {g.totalCab != null ? <>por cabeça: compra {rs(g.compraCab, 0)} + gastos {rs(g.gastoCab.geral, 0)}</> : <>gastos por cabeça (<b style={{ color: 'var(--aviso)' }}>sem a compra</b>)</>}
                <br />só nutrição {rs(g.gastoCab.nutricao, 0)}{g.pesoMedio ? ` · entraram com ${fmtKg(g.pesoMedio, 0)}` : ''}
              </div>
            </div>
          ))}
        </div>
        <div className="rolagem">
          <table className="tab quanto-sai custo-fases">
            <thead><tr><th />{fs.map((f, i) => <th key={i} className="n">{nomePeriodo(f, i)}</th>)}</tr></thead>
            <tbody>
              {linha('Período', (f) => <span style={{ fontSize: 13 }}>{fmtData(f.inicio).slice(0, 5)} a {f.fim ? fmtData(f.fim).slice(0, 5) : saida ? fmtData(saida).slice(0, 5) : 'hoje'}</span>)}
              {linha('Cabeças (média)', (f) => Math.round(f.cabecas), 'adCab')}
              {linha('Nutrição', (f) => rs(f.nutricao, 0), 'adNutricao')}
              {linha('Mão de obra', (f) => rs(f.maoDeObra, 0))}
              {linha('Demais gastos', (f) => rs(f.demais, 0))}
              {linha(<b>Total do período</b>, (f) => <b>{rs(f.geral, 0)}</b>, 'adTotal')}
              {linha(<>Por cabeça<div className="mudo" style={{ fontSize: 13 }}>total ÷ cabeças</div></>, (f) => rs(f.porCabeca.geral, 0))}
              {linha(<>Diária por cabeça<div className="mudo" style={{ fontSize: 13 }}>só nutrição</div></>, (f) => rs(f.diaria.nutricao), 'adDiariaNutricao')}
              {linha(<>Diária por cabeça<div className="mudo" style={{ fontSize: 13 }}>geral</div></>, (f) => <b>{rs(f.diaria.geral)}</b>, 'adDiariaGeral')}
              {linha(<>Custo da @ produzida<div className="mudo" style={{ fontSize: 13 }}>só nutrição</div></>, (f) => <span style={{ color: cor(f.arroba.nutricao, precoArroba) }}>{rs(f.arroba.nutricao)}</span>)}
              {linha(<>Custo da @ produzida<div className="mudo" style={{ fontSize: 13 }}>geral</div></>, (f) => <b style={{ color: cor(f.arroba.geral, precoArroba) }}>{rs(f.arroba.geral)}</b>, 'adArrobaGeral')}
              {linha('GMD', (f) => (f.gmd != null ? `${fmtGmd(f.gmd).replace(' kg/dia', '')}${f.gmdDaMeta ? '*' : ''}` : '—'))}
            </tbody>
          </table>
        </div>
        <p className="mudo" style={{ fontSize: 14, marginTop: 12, marginBottom: 0 }}>{NOTA_ANTES_DEPOIS(rendimento, temMeta)}</p>
      </div>
    </>
  );
}
