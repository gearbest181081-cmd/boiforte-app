import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, excluirRegistro } from '../db';
import { dinheiroDaFazenda, useTudo } from '../hooks';
import { CATEGORIAS_DESPESA, CATEGORIAS_RECEITA, drePeriodo, fluxoCaixa, mesNome, NOMES_CATEGORIA, type Categoria } from '../financeiro';
import { fmtData, hojeISO, somaDias } from '../calc';
import { FASES, type CustoFixo, type Lancamento, type Lote, type Propriedade } from '../db';
import { faseNaData, nomeCurtoFase, periodosDoLote } from '../fases';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, CampoTexto, numReais, Opcoes, Topo, useAviso } from '../components/ui';
import { rs } from './Nutricao';
import { usePodeCadastrar, usePodeLancar } from '../nuvem/useNuvem';
import { useAbaNoEndereco } from '../navegacao';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { mensagemDeErro } from '../erros';
import { FiltroFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

export type Periodo = 'mes' | 'ano' | 'safra' | 'tudo';
export function periodoDatas(p: Periodo, hoje = hojeISO()): [string, string] {
  const a = Number(hoje.slice(0, 4)), m = Number(hoje.slice(5, 7));
  if (p === 'mes') return [hoje.slice(0, 8) + '01', hoje];
  if (p === 'ano') return [`${a}-01-01`, hoje];
  if (p === 'safra') return m >= 7 ? [`${a}-07-01`, hoje] : [`${a - 1}-07-01`, hoje];
  return ['1990-01-01', hoje];
}

type AbaFin = 'resumo' | 'lancamentos' | 'fixos';

export function Financeiro() {
  // a aba fica no endereço: o Menu abre direto em Lançamentos (?aba=lancamentos&acao=novo) ou em Custos fixos
  const { aba: pedida, acao, trocar: setAba } = useAbaNoEndereco('resumo');
  const aba: AbaFin = pedida === 'lancamentos' || pedida === 'fixos' ? pedida : 'resumo';
  const abrirNovo = acao === 'novo';
  const podeLancar = usePodeLancar(); // o vaqueiro nem chega aqui
  return (
    <>
      <Topo titulo="Dinheiro" voltar />
      <main>
        <FiltroFazenda />
        <Opcoes tres valor={aba} aoMudar={setAba} opcoes={[{ valor: 'resumo', rotulo: 'Resumo' }, { valor: 'lancamentos', rotulo: 'Lançamentos' }, { valor: 'fixos', rotulo: 'Custos fixos' }]} />
        <div style={{ height: 14 }} />
        {aba === 'resumo' && podeLancar && (
          <button type="button" className="btn largo" style={{ marginBottom: 14 }} data-testid="finLancar"
            onClick={() => setAba('lancamentos', 'novo')}>+ Lançar despesa ou receita</button>
        )}
        {aba === 'resumo' && <Resumo />}
        {aba === 'lancamentos' && <Lancamentos key={abrirNovo && podeLancar ? 'novo' : ''} abrir={abrirNovo && podeLancar} podeLancar={podeLancar} />}
        {aba === 'fixos' && <Fixos />}
      </main>
    </>
  );
}

function Resumo() {
  const t = useTudo();
  const { ativa, varias, nome } = useFazendaAtiva();
  const [p, setP] = useState<Periodo>('ano');
  const [de, ate] = periodoDatas(p);
  const calc = useMemo(() => {
    if (!t) return null;
    const ini = p === 'tudo' ? [...t.lotes.map((l) => l.dataEntrada), ...t.lancamentos.map((l) => l.data)].sort()[0] ?? ate : de;
    const f = dinheiroDaFazenda(t, ativa, ate);
    return { dre: drePeriodo(ini, ate, f.lancamentos, f.vendas, f.fornecimentos, f.fixos, f.folha), fluxo: fluxoCaixa(ini, ate, f.lancamentos, f.vendas, f.racao, f.fixos, f.folha) };
  }, [t, p, de, ate, ativa]);
  if (!calc) return null;
  const { dre, fluxo } = calc;
  const max = Math.max(1, ...fluxo.map((m) => Math.max(m.entradas, m.saidas)));
  return (
    <>
      <Opcoes valor={p} aoMudar={setP} opcoes={[{ valor: 'mes', rotulo: 'Este mês' }, { valor: 'ano', rotulo: 'Este ano' }, { valor: 'safra', rotulo: 'Safra (jul–jun)' }, { valor: 'tudo', rotulo: 'Tudo' }]} />
      {ativa && <div className="dica" data-testid="dicaFazenda">Só o dinheiro da <b>{nome(ativa)}</b>. Gasto geral de todas as fazendas entra pela parte dela, conforme as cabeças de cada mês. A ração entra pelo que foi dado no trato, porque o estoque é um só.</div>}
      <h2>DRE do período{ativa ? '' : varias ? ' (todas as fazendas)' : ''}</h2>
      <div className="cartao rolagem">
        <table className="tab">
          <tbody>
            <tr><th colSpan={2}>Receitas</th></tr>
            {Object.entries(dre.receitas).map(([k, v]) => <tr key={k}><td>{NOMES_CATEGORIA[k] ?? k}</td><td className="n">{rs(v)}</td></tr>)}
            <tr><td><b>Total de receitas</b></td><td className="n"><b>{rs(dre.totalReceitas)}</b></td></tr>
            <tr><th colSpan={2}>Despesas</th></tr>
            {Object.entries(dre.despesas).sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td>{NOMES_CATEGORIA[k] ?? k}</td><td className="n">{rs(v)}</td></tr>)}
            <tr><td><b>Total de despesas</b></td><td className="n"><b>{rs(dre.totalDespesas)}</b></td></tr>
            <tr><td><b>Resultado</b></td><td className="n"><b style={{ color: dre.resultado < 0 ? 'var(--alerta)' : 'var(--ok)' }} data-testid="resultadoPeriodo">{rs(dre.resultado)}</b></td></tr>
          </tbody>
        </table>
        <p className="mudo" style={{ marginTop: 8 }}>Nutrição conta pelo que foi fornecido; a compra de animais entra quando é lançada. Gado ainda no pasto não entra aqui (veja o resultado de cada lote).</p>
      </div>

      <h2>Fluxo de caixa</h2>
      <div className="cartao rolagem">
        {fluxo.length === 0 ? <p className="mudo">Sem movimento.</p> : (
          <table className="tab">
            <thead><tr><th>Mês</th><th className="n">Entrou</th><th className="n">Saiu</th><th className="n">Saldo</th><th className="n">Acumulado</th></tr></thead>
            <tbody>
              {fluxo.map((m) => (
                <tr key={m.mes}>
                  <td>{mesNome(m.mes)}
                    <div style={{ display: 'flex', gap: 2, marginTop: 4 }} aria-hidden="true">
                      <span style={{ height: 6, width: `${(m.entradas / max) * 60}px`, background: 'var(--ok)', borderRadius: 3 }} />
                      <span style={{ height: 6, width: `${(m.saidas / max) * 60}px`, background: 'var(--alerta)', borderRadius: 3 }} />
                    </div>
                  </td>
                  <td className="n">{rs(m.entradas, 0)}</td><td className="n">{rs(m.saidas, 0)}</td>
                  <td className="n" style={{ color: m.saldo < 0 ? 'var(--alerta)' : undefined }}>{rs(m.saldo, 0)}</td>
                  <td className="n" style={{ color: m.acumulado < 0 ? 'var(--alerta)' : undefined }}>{rs(m.acumulado, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mudo" style={{ marginTop: 8 }}>Dinheiro que entrou e saiu: vendas, lançamentos, {ativa ? 'ração dada no trato' : 'compras de insumos'} e custos fixos do mês.</p>
      </div>
    </>
  );
}

function Lancamentos({ abrir, podeLancar }: { abrir: boolean; podeLancar: boolean }) {
  const aviso = useAviso();
  const apagar = useApagar();
  const [quantos, setQuantos] = useState(200);
  const { ativa, varias, fazendas, nome: nomeFazenda } = useFazendaAtiva();
  const lotes = useLiveQuery(() => db.lotes.toArray());
  const grupos = useLiveQuery(() => db.grupos.toArray());
  // Com uma fazenda escolhida: os lançamentos dela e os de todas as fazendas (que ela divide).
  const pagina = useLiveQuery(async () => {
    if (!ativa) return { lista: await db.lancamentos.orderBy('data').reverse().limit(quantos).toArray(), total: await db.lancamentos.count() };
    const dela = new Set((await db.lotes.toArray()).filter((l) => l.propriedadeId === ativa).map((l) => l.id));
    const grupoDela = new Set((await db.grupos.toArray()).filter((g) => g.propriedadeId === ativa).map((g) => g.id));
    const todos = await db.lancamentos.orderBy('data').reverse()
      .filter((l) => (l.loteId ? dela.has(l.loteId) : l.grupoId ? grupoDela.has(l.grupoId) : !l.propriedadeId || l.propriedadeId === ativa)).toArray();
    return { lista: todos.slice(0, quantos), total: todos.length };
  }, [quantos, ativa]);
  const lancs = pagina?.lista, totalLancs = pagina?.total;
  const [novo, setNovo] = useState(abrir);
  const [tipo, setTipo] = useState<'despesa' | 'receita'>('despesa');
  const [busca] = useSearchParams();
  // ?cat=nutricao: já abre na categoria (ex.: botão de nutrição do lote)
  const catPedida = busca.get('cat');
  const [categoria, setCategoria] = useState<Categoria>(catPedida && catPedida in CATEGORIAS_DESPESA && catPedida !== 'compra_animais' ? (catPedida as Categoria) : 'outros');
  const [valor, setValor] = useState('');
  const [data, setData] = useState(hojeISO());
  const [desc, setDesc] = useState('');
  // ?lote=12: veio do Resumo do lote ("Lançar gasto deste lote"), já escolhe o lote
  const [loteId, setLoteId] = useState(/^\d+$/.test(busca.get('lote') ?? '') ? busca.get('lote')! : '0'); // "12" = lote 12; "g5" = grupo de manejo 5 da Cria
  const naFazenda = (id?: number | null) => (varias && id ? ` · ${nomeFazenda(id)}` : '');
  const deQuem = (l: Lancamento) => {
    const g = l.grupoId ? grupos?.find((x) => x.id === l.grupoId) : undefined, lt = l.loteId ? lotes?.find((x) => x.id === l.loteId) : undefined;
    if (l.grupoId) return `Cria: ${g?.nome ?? '?'}${naFazenda(g?.propriedadeId)}`;
    if (l.loteId) return `${lt?.nome ?? '?'}${naFazenda(lt?.propriedadeId)}`;
    if (l.propriedadeId) return `Geral da ${nomeFazenda(l.propriedadeId) || 'fazenda'}: rateado entre os lotes e a Cria dela`;
    return varias ? 'Todas as fazendas: rateado entre os lotes e a Cria' : 'Rateado entre os lotes e a Cria';
  };
  // Geral de qual fazenda: '' = ainda não escolheu, 'todas' ou o id. Começa na fazenda escolhida no alto.
  const [geralDe, setGeralDe] = useState('');
  const geral = geralDe || (ativa ? String(ativa) : '');
  const daLista = (x: { id?: number; propriedadeId: number }) => !ativa || x.propriedadeId === ativa || String(x.id) === loteId;
  const cats = tipo === 'despesa' ? CATEGORIAS_DESPESA : CATEGORIAS_RECEITA;
  const loteNum = /^\d+$/.test(loteId) && loteId !== '0' ? Number(loteId) : null;
  const loteEscolhido = loteNum != null ? lotes?.find((l) => l.id === loteNum) : undefined;
  const nutricao = tipo === 'despesa' && categoria === 'nutricao';
  // tratos já marcados no lote: a ração do trato já entra no custo sozinha (avisar para não contar em dobro)
  const tratosDoLote = useLiveQuery(() => (loteNum != null ? db.fornecimentos.where('loteId').equals(loteNum).toArray() : []), [loteNum]);
  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(data);
  // Lote encerrado (gastos antigos): a data de hoje cai depois da saída; começa na saída do lote.
  useEffect(() => {
    if (loteEscolhido?.encerrado && loteEscolhido.dataSaida && data === hojeISO() && loteEscolhido.dataSaida < data) setData(loteEscolhido.dataSaida);
  }, [loteEscolhido?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const naFase = loteEscolhido && dataOk ? faseNaData(loteEscolhido, data) : null;
  const tratosNaFase = nutricao && naFase ? (tratosDoLote ?? []).filter((f) => f.data >= (naFase.indice === 0 ? '0000-01-01' : naFase.periodo.inicio) && (!naFase.periodo.fim || f.data <= naFase.periodo.fim)) : [];
  const salvar = async () => {
    const v = numReais(valor);
    if (!v || v <= 0) return aviso('Informe o valor.', true);
    if (!dataOk) return aviso('Informe a data.', true);
    if (varias && loteId === '0' && !geral) return aviso('Escolha de qual fazenda é.', true);
    if (tratosNaFase.length && !window.confirm(`Este lote já tem ${tratosNaFase.length} trato(s) marcado(s) nessa fase, e a ração do trato já entra no custo. Lançar mesmo assim? Só lance o que ficou fora do trato, senão conta em dobro.`)) return;
    try {
      await db.lancamentos.add({ data, tipo, categoria, valor: v, descricao: desc.trim() || undefined, loteId: loteId.startsWith('g') ? null : Number(loteId) || null, grupoId: loteId.startsWith('g') ? Number(loteId.slice(1)) : null, propriedadeId: varias && loteId === '0' ? Number(geral) || null : null, origem: 'manual', criadoEm: Date.now() });
      aviso('Lançamento salvo.');
      setValor(''); setDesc(''); setNovo(false);
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <>
      {novo ? (
        <div className="cartao">
          <Opcoes valor={tipo} aoMudar={(t) => { setTipo(t); setCategoria(t === 'despesa' ? 'outros' : 'outras_receitas'); }} opcoes={[{ valor: 'despesa', rotulo: 'Despesa' }, { valor: 'receita', rotulo: 'Receita' }]} />
          <div style={{ height: 12 }} />
          <CampoEscolha rotulo="Categoria" nome="categoria" valor={categoria} aoMudar={(v) => setCategoria(v as Categoria)}
            dica={nutricao
              ? <>Para ração, sal ou suplemento que <b>não passou pelo Estoque e pelo Trato</b>: os gastos de um lote antigo (RIP, TIP ou confinamento que já passou) ou sal comprado e dado direto. O que você compra <Link to="/estoque">no Estoque</Link> e marca no Trato já entra no custo sozinho: não lance de novo.</>
              : <>Gado se lança no lote: <Link to="/lotes?escolher=venda">venda ou morte</Link> e <Link to="/lotes?escolher=compra">compra</Link>. Ração, sal e remédio: <Link to="/estoque">no Estoque</Link> (ou Nutrição, para gastos antigos).</>}>
            {Object.entries(cats).filter(([k]) => k !== 'compra_animais' && k !== 'venda_animais').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </CampoEscolha>
          <CampoNumero rotulo="Valor" valor={valor} aoMudar={setValor} unidade="R$" nome="lancValor" />
          <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="lancData" />
          <CampoTexto rotulo="Descrição" valor={desc} aoMudar={setDesc} nome="lancDesc" />
          <CampoEscolha rotulo="De qual lote ou grupo da Cria?" nome="lancLote" valor={loteId} aoMudar={setLoteId}>
            <option value="0">Geral da fazenda (ratear por cabeça)</option>
            {lotes?.filter((l) => !l.encerrado && daLista(l)).map((l) => <option key={l.id} value={String(l.id)}>{l.nome}{ativa ? '' : naFazenda(l.propriedadeId)}</option>)}
            {grupos?.filter((g) => !g.encerrado && (!ativa || g.propriedadeId === ativa)).map((g) => <option key={'g' + g.id} value={'g' + g.id}>Cria: {g.nome}{ativa ? '' : naFazenda(g.propriedadeId)}</option>)}
            {/* lote encerrado também: para lançar os gastos de uma recria ou engorda antiga */}
            {!!lotes?.some((l) => l.encerrado && daLista(l)) && (
              <optgroup label="Lotes encerrados (gastos antigos)">
                {lotes.filter((l) => l.encerrado && daLista(l)).map((l) => <option key={l.id} value={String(l.id)}>{l.nome} (encerrado){ativa ? '' : naFazenda(l.propriedadeId)}</option>)}
              </optgroup>
            )}
          </CampoEscolha>
          {varias && loteId === '0' && <GeralDe valor={geral} aoMudar={setGeralDe} fazendas={fazendas!} nome="lancFazenda" />}
          {tipo === 'despesa' && loteEscolhido && dataOk && <FaseDoGasto lote={loteEscolhido} data={data} aoMudarData={setData} />}
          {nutricao && loteId === '0' && <p className="mudo" style={{ marginTop: -6 }} data-testid="nutricaoGeral">Nutrição {varias && geral === 'todas' ? 'de todas as fazendas' : 'da fazenda toda'}: vai ser dividida entre os lotes e a Cria pelas cabeças de cada mês e entra como nutrição de cada um.</p>}
          {tratosNaFase.length > 0 && (
            <div className="alerta atencao" data-testid="avisoDobro"><span className="ic">⚠️</span><div><b>Cuidado para não contar em dobro</b>
              Este lote já tem {tratosNaFase.length} trato{tratosNaFase.length === 1 ? '' : 's'} marcado{tratosNaFase.length === 1 ? '' : 's'} nessa fase ({rs(tratosNaFase.reduce((s, f) => s + f.custo, 0))}, de {fmtData(tratosNaFase.reduce((m, f) => (f.data < m ? f.data : m), tratosNaFase[0].data))} a {fmtData(tratosNaFase.reduce((m, f) => (f.data > m ? f.data : m), tratosNaFase[0].data))}). A ração do trato já entra no custo. Lance aqui só o que ficou fora do trato, como sal ou suplemento dado direto.</div></div>
          )}
          <div className="botoes"><BotaoGravar aoGravar={salvar}>Salvar lançamento</BotaoGravar><button className="btn sec" onClick={() => setNovo(false)}>Cancelar</button></div>
        </div>
      ) : podeLancar && <button className="btn largo" onClick={() => setNovo(true)} style={{ marginBottom: 14 }}>+ Novo lançamento</button>}
      <div className="cartao rolagem">
        {lancs?.length === 0 ? <p className="mudo">Nenhum lançamento.</p> : (
          <table className="tab">
            <thead><tr><th>Data</th><th>Descrição</th><th className="n">Valor</th><th /></tr></thead>
            <tbody>
              {lancs?.map((l) => (
                <tr key={l.id}>
                  <td>{fmtData(l.data)}</td>
                  <td>{NOMES_CATEGORIA[l.categoria]}{l.descricao ? ` · ${l.descricao}` : ''}<div className="mudo" style={{ fontSize: 13 }}>{deQuem(l)}</div>
                    {varias && podeLancar && !l.loteId && !l.grupoId && (
                      <TrocaFazenda valor={l.propriedadeId} fazendas={fazendas!} rotulo={`Fazenda do lançamento ${l.descricao || NOMES_CATEGORIA[l.categoria]}`} aoMudar={(id) => db.lancamentos.update(l.id!, { propriedadeId: id }).then(() => aviso('Fazenda do lançamento trocada. As contas já mudaram.')).catch((e) => aviso(mensagemDeErro(e), true))} />
                    )}</td>
                  <td className="n" style={{ color: l.tipo === 'receita' ? 'var(--ok)' : undefined }}>{l.tipo === 'receita' ? '+' : '−'}{rs(l.valor)}</td>
                  <td>{podeLancar && (l.origem === 'manual' || !l.origem) ? <button className="remover" aria-label="Apagar lançamento" onClick={async () => { if (window.confirm(`Apagar este lançamento? ${VAI_PARA_LIXEIRA}`)) await apagar(() => excluirRegistro('lancamentos', l.id!), 'Lançamento apagado.'); }}>×</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lancs && totalLancs != null && totalLancs > lancs.length && lancs.length >= quantos && (
          <button className="btn sec largo" style={{ marginTop: 10 }} onClick={() => setQuantos((n) => n + 200)}>Mostrar mais antigos ({totalLancs - lancs.length})</button>
        )}
      </div>
    </>
  );
}

/**
 * Em qual fase do lote o gasto entra (pela data, a mesma regra do custo de cada fase). Lote que passou por mais de uma
 * fase: escolher a fase já põe uma data dentro dela, para lançar os gastos de uma RIP ou TIP antiga sem errar a data.
 */
function FaseDoGasto({ lote, data, aoMudarData }: { lote: Lote; data: string; aoMudarData: (d: string) => void }) {
  const per = periodosDoLote(lote);
  const { indice, periodo } = faseNaData(lote, data);
  const hoje = hojeISO();
  const ate = (p: typeof periodo) => (p.fim ? `a ${fmtData(p.fim)}` : 'até hoje');
  // fase passada: põe o primeiro dia dela; a fase atual: hoje
  const nome = (p: typeof periodo) => nomeCurtoFase(p.fase);
  const escolher = (v: string) => {
    const p = per[Number(v)];
    if (!p || faseNaData(lote, data).indice === Number(v)) return;
    aoMudarData(p.fim ? p.inicio : hoje < p.inicio ? p.inicio : hoje);
  };
  return (
    <>
      {per.length > 1 && (
        <CampoEscolha rotulo="Gasto de qual fase do lote?" nome="lancFase" valor={String(indice)} aoMudar={escolher}>
          {per.map((p, i) => <option key={i} value={String(i)}>{nome(p)}: {fmtData(p.inicio)} {ate(p)}</option>)}
        </CampoEscolha>
      )}
      <p className="mudo" style={{ marginTop: -6 }} data-testid="faseDoGasto">
        Entra na fase <b>{FASES[periodo.fase] ?? nome(periodo)}</b> do lote ({fmtData(periodo.inicio)} {ate(periodo)}).
        {data < lote.dataEntrada && <> A data é antes da entrada do lote ({fmtData(lote.dataEntrada)}): conta na primeira fase.</>}
        {lote.encerrado && lote.dataSaida && data > lote.dataSaida && <> <b style={{ color: 'var(--aviso)' }}>A data é depois da saída do lote ({fmtData(lote.dataSaida)}).</b> Confira a data do gasto.</>}
        {per.length === 1 && data < somaDias(hoje, -30) && <> Lote antigo que passou pela RIP e depois pela TIP? Marque a mudança no lote (Mudar de fase, com a data de quando mudou) para o custo de cada fase sair separado.</>}
      </p>
    </>
  );
}

/** Um gasto geral é de uma fazenda só (divide entre o gado dela) ou de todas. */
export function GeralDe({ valor, aoMudar, fazendas, nome, dica }: { valor: string; aoMudar: (v: string) => void; fazendas: Propriedade[]; nome: string; dica?: string }) {
  return (
    <CampoEscolha rotulo="De qual fazenda?" nome={nome} valor={valor} aoMudar={aoMudar} dica={dica ?? 'De uma fazenda: divide só entre o gado dela. De todas: divide entre o gado de todas.'}>
      {!valor && <option value="">Escolha a fazenda…</option>}
      {fazendas.map((f) => <option key={f.id} value={String(f.id)}>{f.nome}</option>)}
      <option value="todas">Todas as fazendas (dividir entre elas)</option>
    </CampoEscolha>
  );
}

/** Troca a fazenda de um custo que já existe (os antigos são de todas as fazendas até a pessoa escolher). */
function TrocaFazenda({ valor, fazendas, rotulo, aoMudar }: { valor?: number | null; fazendas: Propriedade[]; rotulo: string; aoMudar: (id: number | null) => void }) {
  return (
    <select aria-label={rotulo} value={valor ?? ''} onChange={(e) => aoMudar(Number(e.target.value) || null)} style={{ marginTop: 6 }}>
      <option value="">Todas as fazendas</option>
      {fazendas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
    </select>
  );
}

function Fixos() {
  const aviso = useAviso();
  const apagar = useApagar();
  const { ativa, varias, fazendas, nome: nomeFazenda } = useFazendaAtiva();
  const fixos = useLiveQuery(() => db.custosFixos.toArray())?.filter((f) => !ativa || !f.propriedadeId || f.propriedadeId === ativa);
  const [geralDe, setGeralDe] = useState('');
  const geral = geralDe || (ativa ? String(ativa) : '');
  const podeCadastrar = usePodeCadastrar();
  const [nome, setNome] = useState('');
  const [valor, setValor] = useState('');
  const [desde, setDesde] = useState(hojeISO().slice(0, 8) + '01');
  const salvar = async () => {
    const v = numReais(valor);
    if (!nome.trim()) return aviso('Dê um nome. Ex.: "Arrendamento do pasto".', true);
    if (!v || v <= 0) return aviso('Informe o valor por mês.', true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return aviso('Informe desde quando paga.', true);
    if (varias && !geral) return aviso('Escolha de qual fazenda é.', true);
    try {
      await db.custosFixos.add({ nome: nome.trim(), valorMensal: v, desde, propriedadeId: varias ? Number(geral) || null : null, criadoEm: Date.now() });
      setNome(''); setValor('');
      aviso('Custo fixo salvo. Ele é rateado todo dia entre os lotes, por cabeça.');
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const encerrar = async (f: CustoFixo) => {
    const hoje = hojeISO();
    if (!window.confirm(`Encerrar "${f.nome}"? Ele para de entrar nas contas depois de hoje. O que já contou até aqui fica.`)) return;
    try { await db.custosFixos.update(f.id!, { ate: f.desde > hoje ? f.desde : hoje }); aviso(`"${f.nome}" encerrado.`); }
    catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const total = (fixos ?? []).filter((f) => !f.ate || f.ate >= hojeISO()).reduce((t, f) => t + f.valorMensal, 0);
  return (
    <>
      <div className="dica">Custos que existem todo mês, como arrendamento ou energia. O app divide pelo número de cabeças de cada lote, dia a dia, como a planilha fazia com o vaqueiro. Salários: cadastre em <Link to="/funcionarios">Funcionários</Link> (não lance aqui de novo).</div>
      {fixos?.map((f) => (
        <div key={f.id} className="cartao linha-lote">
          <div><b>{f.nome}</b><div className="mudo">desde {fmtData(f.desde)}{f.ate ? ` até ${fmtData(f.ate)}` : ''}</div>
            {varias && (podeCadastrar
              ? <TrocaFazenda valor={f.propriedadeId} fazendas={fazendas!} rotulo={`Fazenda do custo ${f.nome}`} aoMudar={(id) => db.custosFixos.update(f.id!, { propriedadeId: id }).then(() => aviso('Fazenda do custo trocada. As contas já mudaram.')).catch((e) => aviso(mensagemDeErro(e), true))} />
              : <div className="mudo">{f.propriedadeId ? nomeFazenda(f.propriedadeId) : 'Todas as fazendas'}</div>)}</div>
          <div style={{ textAlign: 'right' }}><b>{rs(f.valorMensal)}/mês</b><br />
            {!podeCadastrar ? null : !f.ate ? <button className="btn sec pequeno" style={{ marginTop: 6 }} onClick={() => encerrar(f)}>Encerrar</button>
              : <button className="remover" aria-label="Apagar custo fixo" onClick={() => apagar(() => excluirRegistro('custosFixos', f.id!), `Custo fixo "${f.nome}" apagado.`)}>×</button>}
          </div>
        </div>
      ))}
      {total > 0 && <p><b>Total ativo: {rs(total)}/mês</b>{ativa && fixos?.some((f) => !f.propriedadeId) && <span className="mudo"> (com os de todas as fazendas inteiros)</span>}</p>}
      {podeCadastrar && <div className="cartao">
        <h3>Novo custo fixo</h3>
        <CampoTexto rotulo="Nome" valor={nome} aoMudar={setNome} nome="fixoNome" />
        <CampoNumero rotulo="Valor por mês" valor={valor} aoMudar={setValor} unidade="R$" nome="fixoValor" />
        <CampoData rotulo="Desde" valor={desde} aoMudar={setDesde} nome="fixoDesde" />
        {varias && <GeralDe valor={geral} aoMudar={setGeralDe} fazendas={fazendas!} nome="fixoFazenda" />}
        <BotaoGravar className="btn largo" aoGravar={salvar}>Salvar custo fixo</BotaoGravar>
      </div>}
    </>
  );
}
