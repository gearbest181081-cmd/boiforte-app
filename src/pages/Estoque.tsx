import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ajustarEstoque, comprarInsumo, db, desfazerBatida, entradaPelaFormula, garantirIngredientesPadrao, registrarBatida, saldoIngrediente, type Formula } from '../db';
import { useEstoque, type ItemEstoque } from '../hooks';
import { fmtData, fmtNum, hojeISO } from '../calc';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, Entrada, num, numReais, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { rs } from './Nutricao';
import { usePapel, useVeDinheiro } from '../nuvem/useNuvem';
import { podeVer } from '../menu';
import { calcularFormula } from '../nutricao';
import { mensagemDeErro } from '../erros';

export function Estoque() {
  const apagarComDesfazer = useApagar();
  const itens = useEstoque();
  const veDinheiro = useVeDinheiro();
  const lanca = podeVer('gerencia', usePapel());
  const [acao, setAcao] = useState<'formula' | 'compra' | 'batida' | null>(null);
  const batidas = useLiveQuery(async () => {
    const bs = await db.batidas.orderBy('data').reverse().limit(10).toArray();
    const fs = await db.formulas.bulkGet([...new Set(bs.map((b) => b.formulaId))]);
    return bs.map((b) => ({ ...b, nome: fs.find((f) => f?.id === b.formulaId)?.nome ?? '?' }));
  });
  const racoes = itens?.filter((i) => i.tipo === 'mistura') ?? [];
  const insumos = itens?.filter((i) => i.tipo === 'insumo') ?? [];
  const abrir = (a: typeof acao) => { if (a !== 'batida') garantirIngredientesPadrao().catch(() => {}); setAcao(acao === a ? null : a); };
  return (
    <>
      <Topo titulo="Estoque" voltar />
      <main>
        {lanca && (
          <>
            <button className="btn largo" onClick={() => abrir('formula')} data-testid="btnEntradaFormula">Entrada pela fórmula</button>
            <p className="mudo" style={{ margin: '6px 0 10px' }}>Fez ração? Diga quantos kg e quanto pagou em cada insumo. O app lança a compra, tira os insumos e põe a ração pronta no estoque com o preço do kg.</p>
            <div className="botoes">
              <button className="btn sec" onClick={() => abrir('compra')}>Compra de insumo</button>
              <button className="btn sec" onClick={() => abrir('batida')}>Bater com o que tenho</button>
            </div>
          </>
        )}
        {acao === 'formula' && <FormEntradaFormula aoTerminar={() => setAcao(null)} />}
        {acao === 'compra' && <FormCompra aoTerminar={() => setAcao(null)} />}
        {acao === 'batida' && <FormBatida aoTerminar={() => setAcao(null)} />}

        {itens?.length === 0 && <div className="dica">Lance aqui a ração que você fez (Entrada pela fórmula) ou as compras de insumos. Quando o trato for marcado, o estoque baixa sozinho e o app avisa quando estiver acabando.</div>}
        {racoes.length > 0 && <h2>Ração pronta</h2>}
        {racoes.map((i) => <CartaoEstoque key={`${i.tipo}-${i.id}`} item={i} />)}
        {insumos.length > 0 && <h2>Insumos</h2>}
        {insumos.map((i) => <CartaoEstoque key={`${i.tipo}-${i.id}`} item={i} />)}

        {batidas && batidas.length > 0 && (
          <>
            <h2>Últimas rações feitas</h2>
            <div className="cartao rolagem">
              <table className="tab">
                <thead><tr><th>Data</th><th>Ração</th><th className="n">kg</th>{veDinheiro && <th className="n">R$/kg</th>}<th /></tr></thead>
                <tbody>
                  {batidas.map((b) => (
                    <tr key={b.id}>
                      <td>{fmtData(b.data)}</td><td>{b.nome}{veDinheiro && b.maoDeObra ? <div className="mudo" style={{ fontSize: 13 }}>mão de obra {rs(b.maoDeObra)}</div> : null}</td><td className="n">{fmtNum(b.kg, 0)}</td>{veDinheiro && <td className="n">{fmtNum(b.custoTotal / b.kg, 3)}</td>}
                      <td>{lanca && <button className="remover" aria-label="Desfazer batida" onClick={async () => { if (window.confirm(`Desfazer esta ração? Os insumos voltam para o estoque (e a compra lançada junto sai). ${VAI_PARA_LIXEIRA}`)) await apagarComDesfazer(() => desfazerBatida(b.id!), 'Ração desfeita.'); }}>×</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </>
  );
}

/** Entrada pela fórmula: quantos kg de ração foram feitos e quanto custou cada insumo. */
function FormEntradaFormula({ aoTerminar }: { aoTerminar: () => void }) {
  const aviso = useAviso();
  const dados = useLiveQuery(async () => {
    const [formulas, ingredientes] = await Promise.all([db.formulas.toArray(), db.ingredientes.toArray()]);
    return { formulas: formulas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), ingredientes };
  });
  const [id, setId] = useState(0);
  const [data, setData] = useState(hojeISO());
  const [kg, setKg] = useState('1000');
  const [modoValor, setModoValor] = useState<'kg' | 'total'>('kg');
  // por insumo: comprou agora? e o preço digitado (vazio = o do cadastro)
  const [comprado, setComprado] = useState<Record<number, boolean>>({});
  const [precos, setPrecos] = useState<Record<number, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [mao, setMao] = useState<MaoDeObra>({ modo: 'total', valor: '' });
  const f: Formula | undefined = dados?.formulas.find((x) => x.id === id);
  const saldos = useLiveQuery(async () => {
    if (!f) return {};
    const out: Record<number, number> = {};
    for (const it of f.itens) out[it.ingredienteId] = await saldoIngrediente(it.ingredienteId);
    return out;
  }, [f?.id]);
  if (!dados) return null;
  if (dados.formulas.length === 0) {
    return <div className="cartao"><p>Nenhuma fórmula criada ainda. Crie a sua em <Link to="/nutricao">Fórmulas de ração</Link>.</p></div>;
  }
  const kgRacao = num(kg) ?? 0;
  const r = f ? calcularFormula(f.itens, dados.ingredientes) : null;
  const linhas = (r?.inclusao ?? []).map((i) => {
    const ing = dados.ingredientes.find((x) => x.id === i.ingredienteId);
    const kgI = (i.pct / 100) * kgRacao;
    const comprou = comprado[i.ingredienteId] ?? true;
    const digitado = (modoValor === 'total' ? numReais : num)(precos[i.ingredienteId] ?? '');
    const precoKg = !comprou ? ing?.preco ?? 0 : digitado == null ? ing?.preco ?? 0 : modoValor === 'kg' ? digitado : kgI > 0 ? digitado / kgI : 0;
    return { i, ing, kgI, comprou, precoKg, custo: kgI * precoKg, saldo: saldos?.[i.ingredienteId] ?? 0 };
  });
  const custoInsumos = linhas.reduce((s, l) => s + l.custo, 0);
  const maoDeObra = valorMaoDeObra(mao, kgRacao);
  const custoTotal = custoInsumos + maoDeObra;
  const salvar = async () => {
    if (!f) return aviso('Escolha a fórmula.', true);
    if (!(kgRacao > 0)) return aviso('Informe quantos kg de ração foram feitos.', true);
    setOcupado(true);
    try {
      const res = await entradaPelaFormula(f.id!, data, kgRacao, linhas.map((l) => ({ ingredienteId: l.i.ingredienteId, comprado: l.comprou, precoKg: l.precoKg })), maoDeObra);
      aviso(`Entraram ${fmtNum(kgRacao, 0)} kg de ${f.nome}. A ração ficou a ${rs(res.custoEstoque, 3)} o kg.${res.virouBatida ? ' O trato agora tira desta ração pronta.' : ''}`);
      aoTerminar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
    finally { setOcupado(false); }
  };
  return (
    <div className="cartao" data-testid="formEntradaFormula">
      <h3>Entrada pela fórmula</h3>
      <CampoEscolha rotulo="Fórmula" nome="entradaFormula" valor={id} aoMudar={(v) => { setId(Number(v)); setPrecos({}); setComprado({}); setMao(maoDaFormula(dados.formulas.find((x) => x.id === Number(v)))); }}>
        <option value={0}>Escolha…</option>
        {dados.formulas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
      </CampoEscolha>
      <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="entradaData" />
      <CampoNumero rotulo="Quantos kg de ração foram feitos" valor={kg} aoMudar={setKg} unidade="kg" nome="entradaKg" />
      {f && f.modo !== 'batida' && (
        <div className="dica">Esta fórmula ia direto no cocho. Depois desta entrada ela passa a ter estoque de ração pronta, e o trato tira daqui.</div>
      )}
      {f && kgRacao > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Insumos usados</h3>
          <div className="campo"><Opcoes valor={modoValor} aoMudar={setModoValor} opcoes={[{ valor: 'kg', rotulo: 'Preço do kg' }, { valor: 'total', rotulo: 'Valor total pago' }]} /></div>
          {linhas.map((l) => (
            <div key={l.i.ingredienteId} className="linha-insumo" data-testid="insumoEntrada">
              <div className="linha-lote"><b>{l.ing?.nome ?? '?'}</b><b>{fmtNum(l.kgI, 1)} kg</b></div>
              <label className="mudo" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0' }}>
                <input type="checkbox" checked={!l.comprou} onChange={(e) => setComprado((c) => ({ ...c, [l.i.ingredienteId]: !e.target.checked }))} style={{ width: 22, height: 22 }} />
                Já tinha no depósito (não comprei agora)
              </label>
              {l.comprou ? (
                <CampoNumero rotulo={modoValor === 'kg' ? 'Preço pago por kg' : 'Valor pago (total)'} unidade="R$" nome={`preco-${l.i.ingredienteId}`}
                  valor={precos[l.i.ingredienteId] ?? (modoValor === 'kg' && l.ing ? String(l.ing.preco).replace('.', ',') : '')}
                  aoMudar={(v) => setPrecos((p) => ({ ...p, [l.i.ingredienteId]: v }))} rotuloAcessivel={`Preço de ${l.ing?.nome ?? 'insumo'}`} />
              ) : (
                <p className="mudo" style={{ color: l.saldo + 1e-6 < l.kgI ? 'var(--alerta)' : undefined }}>
                  No depósito: {fmtNum(l.saldo, 1)} kg{l.saldo + 1e-6 < l.kgI ? ' — não dá. Lance a compra ou marque que comprou.' : ''} · {rs(l.precoKg, 3)}/kg
                </p>
              )}
            </div>
          ))}
          <CampoMaoDeObra m={mao} aoMudar={setMao} kgRacao={kgRacao} />
          <div className="trato-total">
            <div className="mudo">Custo da ração</div>
            <b>{rs(kgRacao > 0 ? custoTotal / kgRacao : null, 3)} / kg</b>
            <div className="mudo">{maoDeObra > 0 ? `Insumos ${rs(custoInsumos)} + mão de obra ${rs(maoDeObra)} = ` : ''}{rs(custoTotal)} por {fmtNum(kgRacao, 0)} kg</div>
          </div>
          <p className="mudo">Ao confirmar: entra a compra de cada insumo (com o preço que você pagou), os insumos saem para a ração e a ração pronta entra no estoque. A mão de obra entra no preço do kg e sai do caixa da fazenda.</p>
        </>
      )}
      <div className="botoes">
        <BotaoGravar aoGravar={salvar} disabled={ocupado || !f}>Confirmar entrada</BotaoGravar>
        <button className="btn sec" onClick={aoTerminar}>Cancelar</button>
      </div>
    </div>
  );
}

function CartaoEstoque({ item }: { item: ItemEstoque }) {
  const aviso = useAviso();
  const [contando, setContando] = useState(false);
  const [kg, setKg] = useState('');
  const s = item.situacao;
  const veDinheiro = useVeDinheiro();
  const salvarContagem = async () => {
    const v = num(kg);
    if (v == null || v < 0) return aviso('Informe quantos kg tem no depósito.', true);
    await ajustarEstoque(item.tipo === 'insumo' ? { ingredienteId: item.id } : { formulaId: item.id }, hojeISO(), v);
    aviso('Estoque ajustado pela contagem.');
    setContando(false); setKg('');
  };
  return (
    <div className="cartao">
      <div className="linha-lote">
        <h3>{item.nome}</h3>
        <b style={{ color: s.saldoKg < 0 ? 'var(--alerta)' : undefined }}>{fmtNum(s.saldoKg, 0)} kg</b>
      </div>
      <div style={{ marginBottom: 6 }}>
        <span className="etiqueta">{item.tipo === 'mistura' ? 'Ração pronta' : 'Insumo'}</span>
        <span className={`etiqueta ${s.nivel === 'ruim' ? 'ruim' : s.nivel === 'atencao' ? 'atencao' : ''}`}>{s.texto}</span>
      </div>
      <p className="mudo">
        {s.consumoDia > 0 ? `Consumo ${fmtNum(s.consumoDia, 1)} kg/dia` : 'Sem consumo'}
        {s.acabaEm && s.nivel !== 'ruim' ? ` · acaba por volta de ${fmtData(s.acabaEm)}` : ''}{veDinheiro && <> · {rs(item.precoKg, 3)}/kg · valor {rs(Math.max(0, s.saldoKg) * item.precoKg)}</>}
      </p>
      {s.saldoKg < 0 && <p style={{ color: 'var(--alerta)', fontSize: 15 }}>Saldo negativo: falta lançar uma compra ou batida.</p>}
      {contando ? (
        <>
          <Entrada voz="numero" placeholder="kg contados" valor={kg} aoMudar={setKg} aria-label={`Contagem de ${item.nome}`} rotuloVoz="kg contados" unidade="kg" />
          <div className="botoes">
            <BotaoGravar className="btn pequeno" aoGravar={salvarContagem}>Salvar contagem</BotaoGravar>
            <button className="btn sec pequeno" onClick={() => { setContando(false); setKg(''); }}>Cancelar</button>
          </div>
        </>
      ) : (
        <button className="btn sec pequeno" onClick={() => setContando(true)}>Contei o estoque</button>
      )}
      {item.tipo === 'mistura' && <Link to={`/nutricao/formula/${item.id}`} className="mudo" style={{ marginLeft: 12 }}>ver fórmula</Link>}
    </div>
  );
}

function FormCompra({ aoTerminar }: { aoTerminar: () => void }) {
  const aviso = useAviso();
  const ings = useLiveQuery(() => db.ingredientes.toArray());
  const [id, setId] = useState(0);
  const [data, setData] = useState(hojeISO());
  const [kg, setKg] = useState('');
  const [modoValor, setModoValor] = useState<'total' | 'kg'>('total');
  const [valor, setValor] = useState('');
  const veDinheiro = useVeDinheiro();
  const k = num(kg) ?? 0, v = (modoValor === 'total' ? numReais : num)(valor) ?? 0;
  const total = modoValor === 'total' ? v : v * k;
  const salvar = async () => {
    if (!id) return aviso('Escolha o insumo.', true);
    try {
      await comprarInsumo(id, data, k, total);
      aviso('Compra lançada no estoque.');
      aoTerminar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <div className="cartao">
      <h3>Entrada de insumo</h3>
      <CampoEscolha rotulo="Insumo" nome="insumo" valor={id} aoMudar={(v) => setId(Number(v))}
        dica={<>Não está na lista? Cadastre em <Link to="/nutricao/ingrediente/novo">Nutrição › Ingredientes</Link>.</>}>
        <option value={0}>Escolha…</option>
        {ings?.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
      </CampoEscolha>
      <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="compraData" />
      <CampoNumero rotulo="Quantidade" valor={kg} aoMudar={setKg} unidade="kg" nome="compraKg" dica="Ex.: 10 sacos de 30 kg = 300 kg" />
      {veDinheiro && <>
        <div className="campo"><Opcoes valor={modoValor} aoMudar={setModoValor} opcoes={[{ valor: 'total', rotulo: 'Valor total' }, { valor: 'kg', rotulo: 'Preço por kg' }]} /></div>
        <CampoNumero rotulo={modoValor === 'total' ? 'Valor pago (total)' : 'Preço por kg'} valor={valor} aoMudar={setValor} unidade="R$" nome="compraValor" />
        {k > 0 && total > 0 && <p className="mudo">{rs(total)} no total · {rs(total / k, 3)} por kg</p>}
      </>}
      <div className="botoes"><BotaoGravar aoGravar={salvar}>Lançar compra</BotaoGravar><button className="btn sec" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

function FormBatida({ aoTerminar }: { aoTerminar: () => void }) {
  const aviso = useAviso();
  const veDinheiro = useVeDinheiro();
  const formulas = useLiveQuery(() => db.formulas.filter((f) => f.modo === 'batida').toArray());
  // Bater com o que já tem no depósito (sem compra). Para lançar a compra junto, use "Entrada pela fórmula".
  const [id, setId] = useState(0);
  const [data, setData] = useState(hojeISO());
  const [kg, setKg] = useState('1000');
  const [mao, setMao] = useState<MaoDeObra>({ modo: 'total', valor: '' });
  const salvar = async () => {
    if (!id) return aviso('Escolha a mistura.', true);
    try {
      await registrarBatida(id, data, num(kg) ?? 0, valorMaoDeObra(mao, num(kg) ?? 0));
      aviso('Batida lançada: ingredientes saíram e a mistura entrou no estoque.');
      aoTerminar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  if (formulas && formulas.length === 0) {
    return <div className="cartao"><p>Nenhuma fórmula com ração pronta ainda. Use <b>Entrada pela fórmula</b>, ou marque “Bato antes” na fórmula em <Link to="/nutricao">Nutrição</Link>.</p></div>;
  }
  return (
    <div className="cartao">
      <h3>Bater com o que tenho no depósito</h3>
      <CampoEscolha rotulo="Mistura" nome="mistura" valor={id} aoMudar={(v) => { setId(Number(v)); setMao(maoDaFormula(formulas?.find((x) => x.id === Number(v)))); }}>
        <option value={0}>Escolha…</option>
        {formulas?.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
      </CampoEscolha>
      <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="batidaData" />
      <CampoNumero rotulo="Quantos kg foram batidos" valor={kg} aoMudar={setKg} unidade="kg" nome="batidaKg" />
      {veDinheiro && <CampoMaoDeObra m={mao} aoMudar={setMao} kgRacao={num(kg) ?? 0} />}
      <div className="botoes"><BotaoGravar aoGravar={salvar}>Lançar batida</BotaoGravar><button className="btn sec" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

/** Mão de obra paga para bater a ração: valor total ou por tonelada. Vazio = a própria fazenda bateu. */
type MaoDeObra = { modo: 'total' | 'ton'; valor: string };
/** A mão de obra já vem com o que está na fórmula (R$ por tonelada); dá para mudar se desta vez foi outro valor. */
function maoDaFormula(f?: Formula): MaoDeObra {
  return f?.maoDeObraTon ? { modo: 'ton', valor: String(f.maoDeObraTon).replace('.', ',') } : { modo: 'total', valor: '' };
}
function valorMaoDeObra(m: MaoDeObra, kgRacao: number): number {
  const v = numReais(m.valor) ?? 0;
  return m.modo === 'total' ? v : (v * kgRacao) / 1000;
}
function CampoMaoDeObra({ m, aoMudar, kgRacao }: { m: MaoDeObra; aoMudar: (m: MaoDeObra) => void; kgRacao: number }) {
  const total = valorMaoDeObra(m, kgRacao);
  return (
    <div data-testid="maoDeObra">
      <h3 style={{ marginTop: 14 }}>Mão de obra para bater</h3>
      <p className="mudo" style={{ marginTop: 0 }}>Pagou alguém para bater a ração? Ponha aqui que entra no preço do kg. Se foi o pessoal da fazenda, deixe em branco.</p>
      <div className="campo"><Opcoes valor={m.modo} aoMudar={(modo) => aoMudar({ ...m, modo })} opcoes={[{ valor: 'total', rotulo: 'Valor total' }, { valor: 'ton', rotulo: 'Por tonelada' }]} /></div>
      <CampoNumero rotulo={m.modo === 'total' ? 'Quanto pagou para bater' : 'Quanto paga por tonelada'} unidade="R$" nome="maoDeObra" valor={m.valor}
        aoMudar={(valor) => aoMudar({ ...m, valor })} rotuloAcessivel="Mão de obra para bater" />
      {m.modo === 'ton' && total > 0 && <p className="mudo">{rs(total)} por {fmtNum(kgRacao, 0)} kg</p>}
    </div>
  );
}
