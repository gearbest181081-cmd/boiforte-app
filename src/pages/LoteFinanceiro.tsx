import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { cabecasDoComeco, db, desfazerSaida, registrarCompraLote, registrarSaida, type Lancamento, type Lote } from '../db';
import { analisarLotes, custosAntesDepoisDoLote, custosDasFasesDoLote, useTudo, type AnaliseLote, type Tudo } from '../hooks';
import { CartaoCustoFases } from '../components/CustoFases';
import { CartaoAntesDepois } from '../components/Entradas';
import { calcularVenda, NOMES_CATEGORIA, precoMinimoVenda, type PrecoMinimo } from '../financeiro';
import { fmtData, fmtNum, fmtPct, hojeISO } from '../calc';
import { CampoData, CampoNumero, CampoTexto, Indicador, num, numReais, Opcoes, paraCampo, useAviso } from '../components/ui';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { rs } from './Nutricao';

/** Aba Dinheiro do lote. abrir: já mostra o formulário (quando a pessoa veio de "Vender" ou "Lançar compra" no Menu). */
export function LoteFinanceiro({ lote, abrir }: { lote: Lote; abrir?: 'compra' | 'saida' }) {
  const apagarComDesfazer = useApagar();
  const t = useTudo();
  const [form, setForm] = useState<'compra' | 'saida' | null>(abrir === 'saida' && lote.encerrado ? null : abrir ?? null);
  const analise = useMemo(() => (t ? analisarLotes(t).find((a) => a.info.lote.id === lote.id) : undefined), [t, lote.id]);
  const vendas = useLiveQuery(() => db.vendas.where('loteId').equals(lote.id!).toArray(), [lote.id]);
  const compra = useLiveQuery(() => db.lancamentos.where('[origem+refId]').equals(['compra_lote', lote.id!]).first(), [lote.id]);
  const custoFases = useMemo(() => (t && lote.fases?.length ? custosDasFasesDoLote(t, lote.id!) : null), [t, lote.id, lote.fases]);
  const antesDepois = useMemo(() => (t && lote.entradas?.length ? custosAntesDepoisDoLote(t, lote.id!) : null), [t, lote.id, lote.entradas]);
  if (!analise || !t) return null;
  const d = analise.dre;
  const minimo = precoMinimoVenda(d, t.rendimento, t.comissaoVenda);
  const mostraMinimo = !lote.encerrado && minimo.cabecas > 0;
  const linhas = Object.entries(d.custos).sort((a, b) => b[1] - a[1]);

  return (
    <>
      {!compra && <div className="alerta atencao"><span className="ic">💲</span><div><b>Falta lançar a compra do lote</b>Sem ela o resultado e a margem ficam errados.</div></div>}
      <div className="botoes">
        <button className="btn" onClick={() => setForm(form === 'compra' ? null : 'compra')}>{compra ? 'Refazer compra' : 'Lançar compra'}</button>
        {!lote.encerrado && <button className="btn sec" onClick={() => setForm(form === 'saida' ? null : 'saida')}>Venda ou morte</button>}
        {/* também no lote encerrado: lançar os gastos de uma recria, TIP ou confinamento antigo */}
        <Link to={`/financeiro?aba=lancamentos&acao=novo&lote=${lote.id}`} className="btn sec" data-testid="lancarGastoDinheiro">🧾 Lançar gasto</Link>
      </div>
      {form === 'compra' && <FormCompra key={compra?.id ?? 'nova'} lote={lote} compra={compra} cabecas={cabecasDoComeco(lote, vendas ?? [])} aoTerminar={() => setForm(null)} />}
      {form === 'saida' && <FormSaida lote={lote} precoArroba={t.precoArroba} rendimento={t.rendimento} comissao={t.comissaoVenda} pesoSugerido={analise.info.resumo.pesoAtual} minimoCab={mostraMinimo ? minimo.porCabeca : null} aoTerminar={() => setForm(null)} />}

      {mostraMinimo && <CartaoPrecoMinimo m={minimo} precoArroba={t.precoArroba} comissao={t.comissaoVenda} temCompra={!!compra} />}

      <h2>Resultado do lote {lote.encerrado ? '' : '(até hoje)'}</h2>
      <div className="grade">
        <div className="indicador"><div className="rotulo">Resultado</div><div className="valor" data-testid="resultadoLote" style={{ color: d.resultado < 0 ? 'var(--alerta)' : 'var(--ok)' }}>{rs(d.resultado, 0)}</div><div className="mudo" style={{ fontSize: 13 }}>margem {fmtPct(d.margemCusto)} sobre o custo</div></div>
        <div className="indicador"><div className="rotulo">Custo da @ produzida</div><div className="valor">{rs(d.custoArrobaProduzida)}</div><div className="mudo" style={{ fontSize: 13 }}>{fmtNum(d.arrobasProduzidas, 1)} @ produzidas · @ a {rs(t.precoArroba, 0)}</div></div>
        <div className="indicador"><div className="rotulo">Custo por cabeça</div><div className="valor">{rs(d.custoCabeca, 0)}</div><div className="mudo" style={{ fontSize: 13 }}>{d.cabecasEntrada} cab · {d.dias} dias</div></div>
        <div className="indicador"><div className="rotulo">Diária por cabeça</div><div className="valor">{rs(d.cabecaDias > 0 ? (d.custoTotal - (d.custos.compra_animais ?? 0)) / d.cabecaDias : null)}</div><div className="mudo" style={{ fontSize: 13 }}>tudo menos a compra</div></div>
      </div>

      {custoFases && <CartaoCustoFases c={custoFases} precoArroba={t.precoArroba} rendimento={t.rendimento} saida={lote.encerrado ? lote.dataSaida : null} />}
      {antesDepois && <CartaoAntesDepois c={antesDepois} precoArroba={t.precoArroba} rendimento={t.rendimento} saida={lote.encerrado ? lote.dataSaida : null} />}

      <h2>DRE do lote</h2>
      <div className="cartao rolagem">
        <table className="tab">
          <tbody>
            <tr><td>Vendas (líquido)</td><td className="n">{rs(d.receitas)}</td></tr>
            {d.valorRebanho > 0 && <tr><td>Valor do gado no pasto<div className="mudo" style={{ fontSize: 13 }}>{d.cabecasAtuais} cab × {fmtNum(d.pesoAtual, 0)} kg estimados × @ {rs(t.precoArroba, 0)}</div></td><td className="n">{rs(d.valorRebanho)}</td></tr>}
            {linhas.map(([k, v]) => <tr key={k}><td>− {NOMES_CATEGORIA[k] ?? k}{k === 'nutricao' && <PartesNutricao d={d} />}</td><td className="n">{rs(v)}</td></tr>)}
            <tr><td>− Custo de oportunidade<div className="mudo" style={{ fontSize: 13 }}>{fmtNum(t.oportunidadeMes * 100, 2)}% ao mês sobre o capital médio</div></td><td className="n">{rs(d.oportunidade)}</td></tr>
            <tr><td><b>Resultado</b></td><td className="n"><b style={{ color: d.resultado < 0 ? 'var(--alerta)' : 'var(--ok)' }}>{rs(d.resultado)}</b></td></tr>
          </tbody>
        </table>
        <p className="mudo" style={{ marginTop: 8 }}>“Custos fixos rateados” inclui o que foi lançado como geral da fazenda, dividido por cabeça-dia (a nutrição lançada como geral entra na Nutrição).</p>
      </div>

      {vendas && vendas.length > 0 && (
        <>
          <h2>Saídas</h2>
          <div className="cartao rolagem">
            <table className="tab">
              <thead><tr><th>Data</th><th className="n">Cab.</th><th className="n">Peso</th><th className="n">Líquido</th><th /></tr></thead>
              <tbody>
                {vendas.map((v) => (
                  <tr key={v.id}>
                    <td>{fmtData(v.data)}<div className="mudo" style={{ fontSize: 13 }}>{v.tipo === 'morte' ? 'Morte' : `Venda${v.comprador ? ' · ' + v.comprador : ''}`}</div></td>
                    <td className="n">{v.cabecas}</td><td className="n">{v.pesoMedio ? fmtNum(v.pesoMedio, 0) : '—'}</td><td className="n">{rs(v.valorLiquido, 0)}</td>
                    <td><button className="remover" aria-label="Desfazer saída" onClick={async () => { if (window.confirm(`Desfazer esta saída? As cabeças voltam para o lote. ${VAI_PARA_LIXEIRA}`)) await apagarComDesfazer(() => desfazerSaida(v.id!), 'Saída desfeita. As cabeças voltaram para o lote.'); }}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/**
 * cabecas: as do começo do lote (os animais acrescentados depois têm a compra deles, na ficha do lote).
 * compra: a já lançada ("Refazer compra"): os campos vêm com os valores dela e o aviso explica que ela será trocada.
 */
function FormCompra({ lote, compra, cabecas, aoTerminar }: { lote: Lote; compra?: Lancamento; cabecas: number; aoTerminar: () => void }) {
  const aviso = useAviso();
  const [preco, setPreco] = useState(paraCampo(compra?.compraPreco, ''));
  const [com, setCom] = useState(paraCampo(compra?.compraComissao != null ? compra.compraComissao * 100 : undefined, '2'));
  const [frete, setFrete] = useState(paraCampo(compra?.compraFrete, '0'));
  const [nf, setNf] = useState(paraCampo(compra?.compraNf, '0'));
  const [data, setData] = useState(compra?.data ?? lote.dataEntrada);
  const p = numReais(preco) ?? 0, c = (num(com) ?? 0) / 100, f = numReais(frete) ?? 0, n = numReais(nf) ?? 0;
  const salvar = async () => {
    try { await registrarCompraLote(lote.id!, { data, precoCab: p, comissaoPct: c, frete: f, nfGta: n }); aviso('Compra lançada.'); aoTerminar(); }
    catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <div className="cartao">
      <h3>{compra ? 'Refazer a compra do lote' : 'Compra do lote'}</h3>
      {compra && (
        <div className="alerta atencao" data-testid="avisoRefazerCompra"><span className="ic">ℹ️</span><div>
          <b>Corrigir a compra já lançada</b>
          Os campos já vêm com a compra atual ({rs(compra.valor, 0)}). Mude o que estiver errado e toque em Salvar.
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li>A compra antiga é <b style={{ display: 'inline', fontSize: 'inherit' }}>trocada</b> pela nova. Não fica lançada duas vezes.</li>
            <li>Vale para as {cabecas} cabeças do começo do lote.{lote.entradas?.length ? ' Os animais acrescentados depois têm a compra deles separada.' : ''}</li>
            <li>O custo por cabeça, o resultado, a margem e o preço mínimo de venda passam a usar os valores novos.</li>
          </ul>
        </div></div>
      )}
      <CampoNumero rotulo="Preço por cabeça" valor={preco} aoMudar={setPreco} unidade="R$" nome="compraPreco" />
      <CampoNumero rotulo="Comissão" valor={com} aoMudar={setCom} unidade="%" nome="compraComissao" />
      <CampoNumero rotulo="Frete do lote" valor={frete} aoMudar={setFrete} unidade="R$" nome="compraFrete" />
      <CampoNumero rotulo="NF + GTA" valor={nf} aoMudar={setNf} unidade="R$" nome="compraNf" />
      <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="compraData" />
      {lote.entradas?.length && !compra ? <p className="mudo" style={{ marginTop: 0 }}>Só as {cabecas} cabeças do começo do lote. A compra dos animais acrescentados depois fica em “Animais acrescentados”, no Resumo.</p> : null}
      {p > 0 && <p><b>Total: {rs(cabecas * p * (1 + c) + f + n)}</b> <span className="mudo">({rs((cabecas * p * (1 + c) + f + n) / Math.max(1, cabecas))} por cabeça)</span></p>}
      <div className="botoes"><button className="btn" onClick={salvar}>Salvar compra</button><button className="btn sec" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

function FormSaida({ lote, precoArroba, rendimento, comissao, pesoSugerido, minimoCab, aoTerminar }: { lote: Lote; precoArroba: number; rendimento: number; comissao: number; pesoSugerido: number | null; minimoCab: number | null; aoTerminar: () => void }) {
  const aviso = useAviso();
  const [tipo, setTipo] = useState<'venda' | 'morte'>('venda');
  const [modo, setModo] = useState<'arroba' | 'cabeca'>('arroba');
  const [cab, setCab] = useState(String(lote.qtdCabecas));
  const [peso, setPeso] = useState(pesoSugerido ? String(Math.round(pesoSugerido)) : '');
  const [preco, setPreco] = useState(String(precoArroba).replace('.', ','));
  const [rend, setRend] = useState(String(+(rendimento * 100).toFixed(2)).replace('.', ','));
  const [com, setCom] = useState(String(+(comissao * 100).toFixed(2)).replace('.', ','));
  const [frete, setFrete] = useState('0');
  const [comprador, setComprador] = useState('');
  const [data, setData] = useState(hojeISO());
  const dados = { cabecas: Math.round(num(cab) ?? 0), pesoMedio: num(peso) ?? 0, rendimento: (num(rend) ?? 50) / 100, modo, preco: numReais(preco) ?? 0, comissaoPct: (num(com) ?? 0) / 100, frete: numReais(frete) ?? 0 };
  const v = tipo === 'venda' ? calcularVenda(dados) : null;
  const salvar = async () => {
    try {
      await registrarSaida(lote.id!, tipo === 'venda' ? { data, tipo, ...dados, comprador: comprador.trim() || undefined } : { data, tipo, cabecas: dados.cabecas, pesoMedio: dados.pesoMedio || undefined });
      aviso(tipo === 'venda' ? 'Venda lançada.' : 'Baixa por morte lançada.');
      aoTerminar();
    } catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <div className="cartao">
      <Opcoes valor={tipo} aoMudar={setTipo} opcoes={[{ valor: 'venda', rotulo: 'Venda' }, { valor: 'morte', rotulo: 'Morte' }]} />
      <div style={{ height: 12 }} />
      <CampoNumero rotulo="Cabeças" valor={cab} aoMudar={setCab} unidade="cab" nome="saidaCab" dica={`O lote tem ${lote.qtdCabecas}.`} />
      <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="saidaData" />
      <CampoNumero rotulo="Peso médio de saída" valor={peso} aoMudar={setPeso} unidade="kg" pesoVivo nome="saidaPeso" />
      {tipo === 'venda' && (
        <>
          <div className="campo"><Opcoes valor={modo} aoMudar={(m) => { setModo(m); setPreco(m === 'arroba' ? String(precoArroba).replace('.', ',') : ''); }} opcoes={[{ valor: 'arroba', rotulo: 'Por arroba' }, { valor: 'cabeca', rotulo: 'Por cabeça' }]} /></div>
          <CampoNumero rotulo={modo === 'arroba' ? 'Preço da @' : 'Preço por cabeça'} valor={preco} aoMudar={setPreco} unidade="R$" nome="saidaPreco" />
          {modo === 'arroba' && <CampoNumero rotulo="Rendimento de carcaça" valor={rend} aoMudar={setRend} unidade="%" nome="saidaRend" />}
          <CampoNumero rotulo="Comissão" valor={com} aoMudar={setCom} unidade="%" nome="saidaComissao" />
          <CampoNumero rotulo="Frete" valor={frete} aoMudar={setFrete} unidade="R$" nome="saidaFrete" />
          <CampoTexto rotulo="Comprador (opcional)" valor={comprador} aoMudar={setComprador} nome="saidaComprador" />
          {v && v.bruto > 0 && <p><b>Líquido: {rs(v.liquido)}</b> <span className="mudo">({rs(v.liquidoCab)} por cabeça{modo === 'arroba' ? `, ${fmtNum(v.arrobasCab, 2)} @/cab` : ''})</span></p>}
          {v && v.bruto > 0 && minimoCab != null && minimoCab > 0 && dados.cabecas > 0 && (
            v.brutoCab + 0.005 < minimoCab ? (
              <div className="alerta ruim" data-testid="vendaAbaixoMinimo"><span className="ic">⚠️</span><div><b>Abaixo do preço mínimo</b>
                O mínimo é {rs(minimoCab)} por cabeça{modo === 'arroba' && v.arrobasCab > 0 ? ` (${rs(minimoCab / v.arrobasCab)} a @ com ${fmtNum(dados.pesoMedio, 0)} kg)` : ''}.
                Vendendo assim, faltam {rs((minimoCab - v.brutoCab) * (1 - dados.comissaoPct) * dados.cabecas, 0)} para cobrir o que o lote gastou.</div></div>
            ) : (
              <div className="alerta bom" data-testid="vendaAcimaMinimo"><span className="ic">✅</span><div><b>Acima do preço mínimo</b>
                Sobram {rs((v.brutoCab - minimoCab) * (1 - dados.comissaoPct) * dados.cabecas, 0)} além do que o lote gastou{dados.frete ? ' (antes do frete)' : ''}.</div></div>
            )
          )}
        </>
      )}
      <div className="botoes"><button className="btn" onClick={salvar}>Salvar</button><button className="btn sec" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

/**
 * Preço mínimo de venda do lote: abaixo dele, vender hoje dá prejuízo.
 * Mostrado na aba Dinheiro; o Resumo do lote mostra a versão curta (IndicadorPrecoMinimo).
 */
function CartaoPrecoMinimo({ m, precoArroba, comissao, temCompra }: { m: PrecoMinimo; precoArroba: number; comissao: number; temCompra: boolean }) {
  // Diferença no bolso (líquido, depois da comissão) entre vender pela @ de hoje e pelo mínimo
  const mercadoCab = m.arrobasCab != null ? m.arrobasCab * precoArroba : null;
  const sobraCab = mercadoCab != null && m.porCabeca != null ? (mercadoCab - m.porCabeca) * (1 - comissao) : null;
  return (
    <>
      <h2>Preço mínimo de venda</h2>
      <div className="cartao" data-testid="precoMinimo">
        {m.jaSePagou ? (
          <div className="alerta bom" style={{ marginBottom: 0 }}><span className="ic">✅</span><div><b>O lote já se pagou</b>As vendas já cobriram tudo o que ele gastou. O que entrar agora é lucro.</div></div>
        ) : (
          <>
            <div className="grade">
              <div className="indicador"><div className="rotulo">Por arroba</div><div className="valor" data-testid="precoMinimoArroba">{m.porArroba != null ? rs(m.porArroba) : '—'}</div>
                <div className="mudo" style={{ fontSize: 13 }}>{m.arrobasCab != null ? `${fmtNum(m.arrobasCab, 1)} @/cab (${fmtNum(m.pesoAtual, 0)} kg)` : 'pese o lote para saber'}</div></div>
              <div className="indicador"><div className="rotulo">Por cabeça</div><div className="valor" data-testid="precoMinimoCabeca">{rs(m.porCabeca, 0)}</div>
                <div className="mudo" style={{ fontSize: 13 }}>{m.cabecas} cab no lote</div></div>
            </div>
            <p style={{ marginTop: 4 }}>Vendendo hoje abaixo disso, o lote dá prejuízo.</p>
            {sobraCab != null && (
              <div className={`alerta ${sobraCab >= 0 ? 'bom' : 'ruim'}`} style={{ marginBottom: 8 }}>
                <span className="ic">{sobraCab >= 0 ? '✅' : '⚠️'}</span>
                <div><b>Com a @ a {rs(precoArroba, 0)} hoje</b>
                  {sobraCab >= 0 ? `Sobram ${rs(sobraCab, 0)} por cabeça (${rs(sobraCab * m.cabecas, 0)} no lote).` : `Faltam ${rs(-sobraCab, 0)} por cabeça (${rs(-sobraCab * m.cabecas, 0)} no lote) para empatar.`}</div>
              </div>
            )}
            {!temCompra && <div className="alerta atencao" style={{ marginBottom: 8 }}><span className="ic">💲</span><div><b>Falta a compra</b>Sem o valor da compra, o preço mínimo fica baixo demais.</div></div>}
            <p className="mudo" style={{ fontSize: 14 }}>
              Conta tudo o que o lote gastou até hoje (compra, trato, vacinas, mão de obra, custos da fazenda e o custo de oportunidade){m.aCobrir > 0 ? `, menos o que já foi vendido: ${rs(m.aCobrir, 0)} para voltar` : ''}.
              {comissao > 0 ? ` Já inclui a comissão de ${fmtNum(comissao * 100, 1)}%.` : ''} O frete da venda não entra.
              {m.porArrobaSemOportunidade != null && m.porArroba != null && m.porArrobaSemOportunidade < m.porArroba - 0.005 ? ` Sem o custo de oportunidade, o mínimo cai para ${rs(m.porArrobaSemOportunidade)} a @.` : ''}
            </p>
          </>
        )}
      </div>
    </>
  );
}

/** Preço mínimo do lote, calculado com todos os gastos (para o Resumo do lote e a lista de animais). */
/** Análise (DRE com rateio) de um lote, para o Resumo: uma conta só serve o preço mínimo e o "quanto está saindo". */
export function useAnaliseDoLote(loteId: number): { a: AnaliseLote; t: Tudo } | null | undefined {
  const t = useTudo();
  return useMemo(() => {
    if (!t) return undefined;
    const a = analisarLotes(t).find((x) => x.info.lote.id === loteId);
    return a ? { a, t } : null;
  }, [t, loteId]);
}

/** Preço mínimo de venda a partir da análise do lote (null: encerrado ou sem cabeças). */
export function precoMinimoDe(an: { a: AnaliseLote; t: Tudo } | null | undefined): { m: PrecoMinimo; rendimento: number } | null | undefined {
  if (an === undefined) return undefined;
  if (!an || an.a.info.lote.encerrado) return null;
  const m = precoMinimoVenda(an.a.dre, an.t.rendimento, an.t.comissaoVenda);
  return m.cabecas > 0 ? { m, rendimento: an.t.rendimento } : null;
}

/** Versão curta para o Resumo do lote. */
export function IndicadorPrecoMinimo({ minimo }: { minimo: { m: PrecoMinimo } | null | undefined }) {
  if (!minimo) return null;
  const { m } = minimo;
  if (m.jaSePagou) return <Indicador rotulo="Preço mínimo de venda" valor="Já se pagou" sub="as vendas cobriram os gastos" />;
  return (
    <Indicador rotulo="Preço mínimo de venda" valor={<span data-testid="resumoPrecoMinimo">{m.porArroba != null ? `${rs(m.porArroba)}/@` : rs(m.porCabeca, 0)}</span>}
      sub={m.porArroba != null ? `${rs(m.porCabeca, 0)} por cabeça` : 'por cabeça (pese o lote para ver por @)'} />
  );
}

/** De onde veio a nutrição do lote: tratos marcados, lançada à mão no lote e a parte da lançada como geral da fazenda. */
function PartesNutricao({ d }: { d: AnaliseLote['dre'] }) {
  const { tratos, lancada, rateada } = d.nutricaoPartes;
  const partes = [
    tratos > 0.005 ? `tratos ${rs(tratos)}` : '',
    lancada > 0.005 ? `lançada no lote ${rs(lancada)}` : '',
    rateada > 0.005 ? `geral da fazenda ${rs(rateada)}` : '',
  ].filter(Boolean);
  if (!(lancada > 0.005 || rateada > 0.005)) return null; // só tratos: a linha já diz tudo
  return <div className="mudo" style={{ fontSize: 13 }} data-testid="partesNutricao">{partes.join(' + ')}</div>;
}
