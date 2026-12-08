import { useMemo } from 'react';
import { useAbaNoEndereco } from '../navegacao';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, excluirLote, excluirRegistro, FASES, lerConfig, pontosDoAnimal, pontosDoLote, SEXOS } from '../db';
import { custosDasFasesDoLote, montarInfo } from '../hooks';
import { CartaoCustoFases } from '../components/CustoFases';
import { arrobas, diasEntre, diasParaUmaArroba, fmtData, fmtGmd, fmtKg, fmtNum, fmtPct, desvioMeta, hojeISO, periodos, resumo } from '../calc';
import { precoMinimoArrobaAnimal, quantoSaiPorCabeca, type DreLote } from '../financeiro';
import { calcularFormula, custoArrobaNutricao, custoKgDaFormula } from '../nutricao';
import { contaTrato } from '../trato';
import { rs } from './Nutricao';
import { GraficoCrescimento } from '../components/Grafico';
import { Indicador, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { IndicadorPrecoMinimo, LoteFinanceiro, precoMinimoDe, useAnaliseDoLote } from './LoteFinanceiro';
import { LoteSanidade } from './Sanidade';
import { nomeCurtoFase, pesoAlvoDoLote, PROXIMA_FASE, trechosDeFase, usaPesoAlvo } from '../fases';
import { usePapel, useVeDinheiro } from '../nuvem/useNuvem';

type Aba = 'resumo' | 'pesagens' | 'animais' | 'dinheiro' | 'saude';

export function LoteDetalhe() {
  const { id } = useParams();
  const loteId = Number(id);
  const nav = useNavigate();
  const aviso = useAviso();
  const apagarComDesfazer = useApagar();
  const papel = usePapel();
  const veDinheiro = useVeDinheiro();
  const analise = useAnaliseDoLote(loteId);
  const precoMinimo = precoMinimoDe(analise);
  // Lote que já mudou de fase (RIP → TIP): os gastos de cada fase separados
  const custoFases = useMemo(() => {
    if (!veDinheiro || !analise || !analise.a.info.lote.fases?.length) return null;
    return custosDasFasesDoLote(analise.t, loteId);
  }, [veDinheiro, analise, loteId]);
  // A aba fica no endereço (?aba=saude): o Menu e os avisos abrem direto nela e o Voltar de outra tela volta para ela.
  // ?acao=venda | compra já abre o formulário na aba Dinheiro.
  const { aba: abaPedida, acao, trocar: setAba } = useAbaNoEndereco('resumo');
  const dados = useLiveQuery(async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) return null;
    const pesagens = await db.pesagens.where('loteId').equals(loteId).toArray();
    const animais = await db.animais.where('loteId').equals(loteId).toArray();
    const prop = await db.propriedades.get(lote.propriedadeId);
    let local = '';
    if (lote.piqueteId) {
      const pq = await db.piquetes.get(lote.piqueteId);
      const md = pq ? await db.modulos.get(pq.moduloId) : undefined;
      if (pq) local = `${md ? md.nome + ' › ' : ''}${pq.nome}`;
    }
    const fornecimentos = await db.fornecimentos.where('loteId').equals(loteId).toArray();
    const formula = lote.formulaId ? await db.formulas.get(lote.formulaId) : undefined;
    const ingredientes = formula ? await db.ingredientes.bulkGet(formula.itens.map((i) => i.ingredienteId)) : [];
    const config = await lerConfig();
    return { info: montarInfo(lote, pesagens), animais, prop, local, fornecimentos, formula, ingredientes: ingredientes.filter((x) => !!x) as any[], config };
  }, [loteId]);

  if (dados === undefined) return <Topo titulo="Lote" voltar />;
  if (dados === null) return (<><Topo titulo="Lote" voltar /><main><p>Lote não encontrado.</p></main></>);

  const { info, animais, prop, local, fornecimentos, formula, ingredientes, config } = dados;
  const { lote, resumo: r, projecao: p, alertas, pesagens } = info;
  const pontos = pontosDoLote(pesagens);
  const per = periodos(pontos).reverse();
  const gmdRef = r.gmdUltimo ?? r.gmdTotal;
  const desvio = desvioMeta(gmdRef, lote.gmdMeta);
  const podeMudarFase = !lote.encerrado && papel !== 'vaqueiro' && papel !== 'consultor';
  const podeLancar = !lote.encerrado && papel !== 'consultor';
  const abas: Aba[] = ['resumo', 'pesagens', ...(lote.controle === 'individual' ? ['animais' as const] : []), ...(papel !== 'vaqueiro' ? ['dinheiro' as const] : []), 'saude'];
  const aba: Aba = abas.includes(abaPedida as Aba) ? (abaPedida as Aba) : 'resumo';
  // RIP (ou recria) pronta para a TIP: o botão aparece em destaque quando o lote chega perto do peso alvo.
  const pertoDoAlvo = lote.fase === 'rip' && !!lote.pesoAlvo && r.pesoAtual != null && r.pesoAtual >= lote.pesoAlvo * 0.95;

  const apagarPesagem = async (pid: number) => {
    if (!window.confirm(`Apagar esta pesagem? ${VAI_PARA_LIXEIRA}`)) return;
    await apagarComDesfazer(() => excluirRegistro('pesagens', pid), 'Pesagem apagada.');
  };
  const encerrar = async () => {
    await db.lotes.update(loteId, { encerrado: !lote.encerrado });
    aviso(lote.encerrado ? 'Lote reaberto.' : 'Lote encerrado. Ele continua no histórico.');
  };
  const apagar = async () => {
    if (!window.confirm(`Apagar o lote "${lote.nome}" com as pesagens, tratos, vacinas e vendas dele? ${VAI_PARA_LIXEIRA}`)) return;
    if (await apagarComDesfazer(() => excluirLote(loteId), `Lote "${lote.nome}" apagado.`)) nav('/lotes', { replace: true });
  };

  return (
    <>
      <Topo titulo={lote.nome} voltar />
      <main>
        <p className="mudo">
          {FASES[lote.fase]} · {SEXOS[lote.sexo]} · {lote.qtdCabecas} cab · entrada {fmtData(lote.dataEntrada)}
          {prop ? ` · ${prop.nome}` : ''}{local ? ` · ${local}` : ''}
        </p>

        <Link to={`/pesar/${lote.id}`} className="btn largo" style={{ marginBottom: 14 }}>Nova pesagem</Link>
        {podeLancar && (
          <div className="acoes-lote">
            <Link to={`/lotes/${lote.id}?aba=saude`} replace className="btn sec pequeno" data-testid="acaoVacina"><span className="ic" aria-hidden="true">💉</span>Vacina ou remédio</Link>
            {podeMudarFase && <Link to={`/lotes/${lote.id}?aba=dinheiro&acao=venda`} replace className="btn sec pequeno" data-testid="acaoVenda"><span className="ic" aria-hidden="true">💰</span>Venda ou morte</Link>}
            <Link to={`/pasto/mover?de=lote:${lote.id}`} className="btn sec pequeno" data-testid="acaoMover"><span className="ic" aria-hidden="true">🐂</span>Mudar de piquete</Link>
          </div>
        )}

        <Opcoes tres={lote.controle === 'individual'} valor={aba} aoMudar={setAba} opcoes={[
          { valor: 'resumo', rotulo: 'Resumo' },
          { valor: 'pesagens', rotulo: `Pesagens (${pesagens.length})` },
          ...(lote.controle === 'individual' ? [{ valor: 'animais' as const, rotulo: `Animais (${animais.length})` }] : []),
          ...(papel !== 'vaqueiro' ? [{ valor: 'dinheiro' as const, rotulo: 'Dinheiro' }] : []),
          { valor: 'saude', rotulo: 'Saúde' },
        ]} />
        <div style={{ height: 14 }} />

        {aba === 'resumo' && (
          <>
            {alertas.map((a, i) => (
              <div key={i} className={`alerta ${a.nivel}`}>
                <span className="ic">{a.nivel === 'ruim' ? '⚠️' : a.nivel === 'atencao' ? '🔔' : '✅'}</span>
                <div><b>{a.titulo}</b>{a.texto}</div>
              </div>
            ))}
            <div className="grade">
              <Indicador rotulo="Peso atual (médio)" valor={fmtKg(r.pesoAtual)} sub={r.dataUltima ? `em ${fmtData(r.dataUltima)}` : undefined} />
              <Indicador rotulo="GMD último período" valor={fmtGmd(r.gmdUltimo)} sub={desvio != null ? `${fmtPct(desvio)} da meta` : undefined} />
              <Indicador rotulo="GMD desde a entrada" valor={fmtGmd(r.gmdTotal)} sub={r.diasAcompanhados ? `${r.diasAcompanhados} dias` : undefined} />
              <Indicador rotulo="Ganho total" valor={fmtKg(r.ganhoTotal)} sub="por cabeça" />
              <Indicador rotulo="Arrobas por cabeça" valor={r.pesoAtual ? `${fmtNum(arrobas(r.pesoAtual), 1)} @` : '—'} sub="carcaça, rendimento 50%" />
              <IndicadorDiasArroba gmdUltimo={r.gmdUltimo} gmdTotal={r.gmdTotal} gmdMeta={lote.gmdMeta} rendimento={config.rendimento} />
              {usaPesoAlvo(lote.fase) ? (
                <Indicador rotulo={`Previsão ${lote.pesoAlvo ?? '—'} kg`} valor={p == null ? '—' : p.jaAtingiu ? 'Atingiu' : fmtData(p.dataPrevista)}
                  sub={p && !p.jaAtingiu ? `faltam ${p.diasFaltando} dias (GMD ${p.origemGmd === 'meta' ? 'da meta' : p.origemGmd === 'ultimo' ? 'do último período' : 'médio'})` : undefined} />
              ) : (
                // Cria não tem peso alvo: no lugar da previsão, há quantos dias o lote está na fazenda
                <Indicador rotulo="Dias no lote" valor={String(Math.max(0, diasEntre(lote.dataEntrada, lote.encerrado && lote.dataSaida ? lote.dataSaida : hojeISO())))}
                  sub={`desde ${fmtData(lote.dataEntrada)}`} />
              )}
              {veDinheiro && <IndicadorPrecoMinimo minimo={precoMinimo} />}
            </div>
            {podeMudarFase && pertoDoAlvo && (
              <div className="alerta atencao">
                <span className="ic">🔔</span>
                <div><b>Hora de passar para a {nomeCurtoFase(PROXIMA_FASE[lote.fase])}?</b>O lote está com {fmtKg(r.pesoAtual)}, perto do peso alvo de {fmtKg(lote.pesoAlvo)}.
                  <div style={{ marginTop: 8 }}><Link to={`/lotes/${lote.id}/fase`} className="btn pequeno">Passar para {nomeCurtoFase(PROXIMA_FASE[lote.fase])}</Link></div></div>
              </div>
            )}
            <CartaoNutricao lote={lote} pontos={pontos} gmdRef={gmdRef} fornecimentos={fornecimentos} formula={formula} ingredientes={ingredientes} config={config} dre={analise?.a.dre} />
            <h2>Curva de crescimento</h2>
            <div className="cartao">
              <GraficoCrescimento pontos={pontos} gmdMeta={lote.gmdMeta} pesoAlvo={pesoAlvoDoLote(lote)} projecao={p} />
            </div>
            {pesagens.length > 0 && <Link to={`/lotes/${lote.id}/relatorio`} className="btn sec largo" style={{ marginBottom: 14 }}>Relatório de pesagem (PDF, Excel, WhatsApp)</Link>}
            {(lote.fases?.length ?? 0) > 0 && <CartaoFases lote={lote} pontos={pontos} />}
            {veDinheiro && custoFases && <CartaoCustoFases c={custoFases} precoArroba={analise!.t.precoArroba} rendimento={analise!.t.rendimento} saida={lote.encerrado ? lote.dataSaida : null} />}
            {lote.obs && <div className="cartao"><b>Observações</b><p>{lote.obs}</p></div>}
            <h2>Outras opções do lote</h2>
            <div className="botoes" style={{ marginTop: 0 }}>
              {podeMudarFase && <Link to={`/lotes/${lote.id}/fase`} className="btn sec pequeno">{lote.fase === 'rip' ? 'Passar para TIP' : 'Mudar de fase'}</Link>}
              <Link to={`/lotes/${lote.id}/editar`} className="btn sec pequeno">Editar lote</Link>
              <button className="btn sec pequeno" onClick={encerrar}>{lote.encerrado ? 'Reabrir lote' : 'Encerrar lote'}</button>
              <button className="btn perigo pequeno" onClick={apagar}>Apagar</button>
            </div>
          </>
        )}

        {aba === 'pesagens' && pesagens.length > 0 && (
          <Link to={`/lotes/${lote.id}/relatorio`} className="btn sec largo" style={{ marginBottom: 12 }}>Relatório de pesagem (PDF, Excel, WhatsApp)</Link>
        )}
        {aba === 'pesagens' && (
          <div className="cartao rolagem">
            {pesagens.length === 0 ? <p className="mudo">Nenhuma pesagem.</p> : (
              <table className="tab">
                <thead><tr><th>Data</th><th className="n">Peso médio</th><th className="n">GMD</th><th className="n">Cab.</th><th></th></tr></thead>
                <tbody>
                  {[...pesagens].sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm - a.criadoEm).map((pe) => {
                    const periodo = per.find((x) => x.ate.data === pe.data);
                    return (
                      <tr key={pe.id}>
                        <td>{fmtData(pe.data)}{pe.obs ? <div className="mudo" style={{ fontSize: 13 }}>{pe.obs}</div> : null}{pe.tipo === 'individual' ? <div className="mudo" style={{ fontSize: 13 }}>individual</div> : null}</td>
                        <td className="n">{fmtKg(pe.pesoMedio)}</td>
                        <td className="n">{periodo ? fmtGmd(periodo.gmd).replace(' kg/dia', '') : '—'}</td>
                        <td className="n">{pe.qtdPesada}</td>
                        <td><button className="remover" aria-label="Apagar pesagem" onClick={() => apagarPesagem(pe.id!)}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="mudo" style={{ marginTop: 10 }}>GMD em kg/dia, calculado entre cada pesagem e a anterior.</p>
          </div>
        )}

        {aba === 'dinheiro' && <LoteFinanceiro key={acao ?? ''} lote={lote} abrir={acao === 'venda' ? 'saida' : acao === 'compra' ? 'compra' : undefined} />}
        {aba === 'saude' && <LoteSanidade lote={lote} />}
        {aba === 'animais' && <>
          <Link to={`/passaporte?lote=${loteId}`} className="btn sec largo" style={{ marginBottom: 12 }} data-testid="passaportesDoLote">🛂 Passaporte dos animais (União Europeia)</Link>
          <ListaAnimais loteId={loteId} animais={animais} pesagens={pesagens} gmdMeta={lote.gmdMeta} minimo={veDinheiro ? precoMinimo : null} />
        </>}
      </main>
    </>
  );
}

function CartaoFases({ lote, pontos }: { lote: Parameters<typeof trechosDeFase>[0]; pontos: Parameters<typeof trechosDeFase>[1] }) {
  const trechos = trechosDeFase(lote, pontos);
  return (
    <>
      <h2>Fases do lote</h2>
      <div className="cartao rolagem">
        <table className="tab">
          <thead><tr><th>Fase</th><th className="n">Dias</th><th className="n">Peso</th><th className="n">Ganho</th><th className="n">GMD</th></tr></thead>
          <tbody>
            {trechos.map((t, i) => (
              <tr key={i}>
                <td><b>{nomeCurtoFase(t.fase)}</b>
                  <div className="mudo" style={{ fontSize: 13 }}>{fmtData(t.inicio)} a {t.fim ? fmtData(t.fim) : 'hoje'}{t.dieta ? ` · ${t.dieta}` : ''}</div></td>
                <td className="n">{t.dias}</td>
                <td className="n">{t.pesoInicio != null ? fmtNum(t.pesoInicio, 0) : '—'} → {t.pesoFim != null ? fmtNum(t.pesoFim, 0) : '—'}</td>
                <td className="n">{t.ganho != null ? fmtNum(t.ganho, 0) : '—'}</td>
                <td className="n">{t.gmd != null ? fmtGmd(t.gmd).replace(' kg/dia', '') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mudo" style={{ marginTop: 10 }}>Peso médio em kg no começo e no fim de cada fase. GMD em kg/dia. A fase atual vai até a última pesagem.</p>
      </div>
    </>
  );
}

function ListaAnimais({ loteId, animais, pesagens, gmdMeta, minimo }: { loteId: number; animais: { id?: number; brinco: string }[]; pesagens: any[]; gmdMeta?: number | null; minimo?: ReturnType<typeof precoMinimoDe> }) {
  const comMinimo = !!minimo && !minimo.m.jaSePagou && minimo.m.porCabeca != null;
  const linhas = animais.map((a) => ({ a, r: resumo(pontosDoAnimal(pesagens, a.id!)) }))
    .sort((x, y) => (y.r.gmdTotal ?? -99) - (x.r.gmdTotal ?? -99));
  if (!linhas.length) return <p className="mudo">Nenhum animal pesado ainda.</p>;
  return (
    <div className="cartao rolagem">
      <table className="tab">
        <thead><tr><th>Brinco</th><th className="n">Peso</th><th className="n">GMD</th><th className="n">Ganho</th>{comMinimo && <th className="n">Mín. @</th>}</tr></thead>
        <tbody>
          {linhas.map(({ a, r }) => {
            const d = desvioMeta(r.gmdTotal, gmdMeta);
            return (
              <tr key={a.id}>
                <td>{r.pesoAtual != null ? <Link to={`/lotes/${loteId}/relatorio?animal=${a.id}`}><b>{a.brinco}</b></Link> : <b>{a.brinco}</b>}</td>
                <td className="n">{fmtKg(r.pesoAtual, 0)}</td>
                <td className="n" style={{ color: d != null && d <= -0.1 ? 'var(--alerta)' : undefined }}>{r.gmdTotal == null ? '—' : fmtGmd(r.gmdTotal).replace(' kg/dia', '')}</td>
                <td className="n">{fmtKg(r.ganhoTotal, 0)}</td>
                {comMinimo && <td className="n">{rs(precoMinimoArrobaAnimal(minimo!.m, r.pesoAtual, minimo!.rendimento), 0)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mudo" style={{ marginTop: 10 }}>Ordenado do maior para o menor GMD. Em vermelho, animais 10% ou mais abaixo da meta. Toque no brinco para ver a curva e mandar o relatório do animal.{comMinimo ? ` “Mín. @” é o preço mínimo da arroba para vender o animal sem prejuízo, pelo peso dele (${rs(minimo!.m.porCabeca, 0)} por cabeça).` : ''}</p>
    </div>
  );
}

/** Diária da nutrição por cabeça: média dos tratos marcados; sem trato, a prevista pela fórmula. */
function diariaDaNutricao(fornecimentos: { custo: number; cabecas: number }[], kgCab: number, custoKg: number, temFormula: boolean) {
  const custoTotal = fornecimentos.reduce((s, f) => s + f.custo, 0);
  const cabDias = fornecimentos.reduce((s, f) => s + f.cabecas, 0);
  const real = cabDias ? custoTotal / cabDias : null;
  return { diaria: real ?? (temFormula ? kgCab * custoKg : null), real: real != null };
}

function CartaoNutricao({ lote, pontos, gmdRef, fornecimentos, formula, ingredientes, config, dre }: any & { dre?: DreLote }) {
  const veDinheiro = useVeDinheiro();
  const papel = usePapel();
  // Lote encerrado também: assim dá para lançar os gastos de uma recria ou engorda antiga (pedido do Luiz).
  const podeLancarGasto = papel !== undefined && papel !== 'vaqueiro' && papel !== 'consultor';
  const custoTotal = fornecimentos.reduce((s: number, f: any) => s + f.custo, 0);
  const kgTotal = fornecimentos.reduce((s: number, f: any) => s + f.kgFornecido, 0);
  const r = formula ? calcularFormula(formula.itens, ingredientes) : null;
  const conta = contaTrato({ pontos, data: hojeISO(), gmdMeta: lote.gmdMeta, cabecas: lote.qtdCabecas, consumoLote: lote.consumoPctPV, consumoFormula: formula?.consumoPctPV, tipo: formula?.tipo, resultado: r });
  const consumo = conta.consumoPctPV;
  const kgCab = conta.kgCab;
  const custoKg = formula ? custoKgDaFormula(formula, r) : 0;
  const pelosTratos = diariaDaNutricao(fornecimentos, kgCab, custoKg, !!formula);
  // Nutrição lançada à mão (categoria Nutrição: lote antigo, sal dado direto...) e a parte da lançada como geral da fazenda
  const nutLancada = dre ? dre.nutricaoPartes.lancada + dre.nutricaoPartes.rateada : 0;
  const comLancada = nutLancada > 0.005 && !!dre && dre.cabecaDias > 0;
  // Com nutrição lançada, a diária é tudo o que o lote gastou com nutrição ÷ cabeças por dia desde a entrada.
  const diaria = comLancada ? (dre.custos.nutricao ?? 0) / dre.cabecaDias : pelosTratos.diaria;
  const diariaReal = pelosTratos.real;
  // GMD do último período; sem duas pesagens ainda, a meta do lote.
  const gmd = gmdRef ?? (lote.gmdMeta || null);
  const custoArroba = diaria != null ? custoArrobaNutricao(diaria, gmd, config.rendimento) : null;
  const quanto = veDinheiro && dre ? quantoSaiPorCabeca({ dre, diariaNutricao: diaria, gmd, rendimento: config.rendimento }) : null;
  const temOutros = !!quanto && quanto.diaria.geral > quanto.diaria.nutricao + 1e-9;
  return (
    <>
      <h2>Nutrição</h2>
      {!formula && !fornecimentos.length ? (
        <div className="cartao">
          <p className="mudo" style={{ margin: 0 }}>Sem dieta definida. <Link to={`/lotes/${lote.id}/editar`}>Definir dieta</Link></p>
          {veDinheiro && nutLancada > 0.005 && <p style={{ margin: '8px 0 0' }} data-testid="nutricaoLancada">Nutrição lançada: <b>{rs(nutLancada)}</b></p>}
        </div>
      ) : (
      <div className="cartao">
        <p>{formula ? <><b>{formula.nome}</b> · {fmtNum(consumo * 100, 2)}% PV · {fmtNum(kgCab, 2)} kg/cab/dia hoje{conta.kgTotal > 0 ? <> · <b>{fmtNum(conta.kgTotal, 0)} kg</b> para o lote</> : null}</> : 'Dieta removida'}</p>
        {veDinheiro ? <div className="grade">
          <div><div className="mudo">Gasto com trato</div><b>{rs(custoTotal)}</b><div className="mudo" style={{ fontSize: 13 }}>{fmtNum(kgTotal, 0)} kg fornecidos</div></div>
          <div><div className="mudo">Por cabeça</div><b>{rs(lote.qtdCabecas ? custoTotal / lote.qtdCabecas : null)}</b></div>
          {nutLancada > 0.005 && <div><div className="mudo">Nutrição lançada</div><b data-testid="nutricaoLancada">{rs(nutLancada)}</b><div className="mudo" style={{ fontSize: 13 }}>fora do trato</div></div>}
        </div> : <p className="mudo">{fmtNum(kgTotal, 0)} kg fornecidos</p>}
        {formula && !lote.encerrado && <Link to={`/trato?lote=${lote.id}`} className="btn sec pequeno" style={{ marginTop: 10 }} data-testid="tratoDoLote">🪣 Ver o trato deste lote</Link>}
        {veDinheiro && custoArroba != null && custoArroba > config.precoArroba && (
          <div className="alerta ruim" style={{ marginTop: 10 }}><span className="ic">⚠️</span><div><b>Nutrição mais cara que a arroba</b>Cada @ produzida custa {rs(custoArroba)} só de trato, acima do preço de {rs(config.precoArroba, 0)}. Reveja a fórmula ou o GMD.</div></div>
        )}
      </div>
      )}
      {quanto && (
        <>
          <h2>Quanto está saindo por cabeça</h2>
          <div className="cartao" data-testid="quantoSai">
            <table className="tab quanto-sai">
              <thead><tr><th /><th className="n">Só nutrição</th><th className="n">Geral</th></tr></thead>
              <tbody>
                <tr>
                  <td><b>Diária por cabeça</b><div className="mudo" style={{ fontSize: 13 }}>por dia</div></td>
                  <td className="n"><b data-testid="diariaNutricao">{rs(quanto.diaria.nutricao)}</b></td>
                  <td className="n"><b data-testid="diariaGeral">{rs(quanto.diaria.geral)}</b></td>
                </tr>
                <tr>
                  <td><b>Custo da @ produzida</b><div className="mudo" style={{ fontSize: 13 }}>@ a {rs(config.precoArroba, 0)}</div></td>
                  <td className="n"><b data-testid="arrobaNutricao" style={{ color: corArroba(quanto.arroba.nutricao, config.precoArroba) }}>{rs(quanto.arroba.nutricao)}</b></td>
                  <td className="n"><b data-testid="arrobaGeral" style={{ color: corArroba(quanto.arroba.geral, config.precoArroba) }}>{rs(quanto.arroba.geral)}</b></td>
                </tr>
                <tr>
                  <td><b>Gasto até hoje por cabeça</b><div className="mudo" style={{ fontSize: 13 }}>em {quanto.ateHoje.dias} dia{quanto.ateHoje.dias === 1 ? '' : 's'} no lote</div></td>
                  <td className="n"><b data-testid="gastoCabNutricao">{rs(quanto.ateHoje.nutricaoCab)}</b></td>
                  <td className="n"><b data-testid="gastoCabGeral">{rs(quanto.ateHoje.geralCab)}</b></td>
                </tr>
                <tr>
                  <td><b>Gasto até hoje do lote</b><div className="mudo" style={{ fontSize: 13 }}>todas as cabeças</div></td>
                  <td className="n"><b data-testid="gastoLoteNutricao">{rs(quanto.ateHoje.nutricao, 0)}</b></td>
                  <td className="n"><b data-testid="gastoLoteGeral">{rs(quanto.ateHoje.geral, 0)}</b></td>
                </tr>
              </tbody>
            </table>
            <div className="quanto-partes">
              <div className="mudo">O geral por cabeça por dia:</div>
              <div><span>Nutrição</span><b>{rs(quanto.diaria.nutricao)}</b></div>
              <div><span>Mão de obra</span><b data-testid="diariaMaoDeObra">{rs(quanto.diaria.maoDeObra)}</b></div>
              <div><span>Demais gastos</span><b data-testid="diariaDemais">{rs(quanto.diaria.demais)}</b></div>
            </div>
            {quanto.ateHoje.geralCab != null && (
              <div className="total-cabeca" data-testid="totalCabeca">
                <div className="rotulo">Total que cada cabeça já custou até hoje</div>
                <div className="valor" data-testid="gastoCabComCompra">{rs((quanto.ateHoje.compraCab ?? 0) + quanto.ateHoje.geralCab, 0)}</div>
                {quanto.ateHoje.compraCab != null
                  ? <div className="mudo">compra {rs(quanto.ateHoje.compraCab, 0)} + gastos {rs(quanto.ateHoje.geralCab, 0)}</div>
                  : <div className="mudo"><b style={{ color: 'var(--aviso)' }}>Sem a compra do gado:</b> lance a compra do lote para ela entrar no total.</div>}
                {quanto.ateHoje.compraCab == null && podeLancarGasto && (
                  <Link to={`/lotes/${lote.id}?aba=dinheiro&acao=compra`} replace className="btn sec pequeno" style={{ marginTop: 8 }} data-testid="lancarCompraLote">💲 Lançar a compra do lote</Link>
                )}
              </div>
            )}
            <p className="mudo" style={{ fontSize: 14, marginTop: 12, marginBottom: 0 }}>
              {comLancada ? `Diária da nutrição: tudo o que o lote gastou com nutrição (${fornecimentos.length ? 'tratos marcados e ' : ''}nutrição lançada) dividido pelas cabeças de cada dia desde a entrada.`
                : diaria == null ? 'Sem dieta no lote: a nutrição fica zerada.' : diariaReal ? `Diária da nutrição pela média de ${fornecimentos.length} trato(s) marcado(s).` : 'Diária da nutrição prevista pela fórmula (marque os tratos para ver o real).'}
              {' '}O gasto até hoje é só o que já foi lançado (tratos marcados, nutrição lançada, mão de obra e demais gastos), dividido pelas cabeças que passaram pelo lote.
              {' '}Mão de obra: o que foi lançado no lote e os salários divididos por cabeça. Demais gastos: vacinas, remédios, pasto, frete e os gastos gerais da fazenda divididos por cabeça.
              {' '}A diária, a @ e o gasto geral não contam a compra do gado.
              {quanto.arroba.geral == null ? ' Para o custo da @, pese o lote duas vezes ou ponha a meta de GMD.' : ` A @ é pelo GMD ${gmdRef != null ? 'do último período' : 'da meta'} (${fmtGmd(gmd)}) e rendimento de ${fmtNum(config.rendimento * 100, 0)}%.`}
            </p>
            {!temOutros && <div className="alerta atencao" style={{ marginTop: 10, marginBottom: 0 }}><span className="ic">💲</span><div><b>Só tem nutrição até agora</b>Lance a mão de obra e os outros gastos deste lote para o geral ficar certo.</div></div>}
            {podeLancarGasto && <Link to={`/financeiro?aba=lancamentos&acao=novo&lote=${lote.id}`} className="btn sec pequeno" style={{ marginTop: 10 }} data-testid="lancarGastoLote">🧾 Lançar gasto deste lote</Link>}
          </div>
        </>
      )}
    </>
  );
}

/**
 * Dias para ganhar 1 @ (pedido do Luiz), no Resumo junto do peso e do GMD. Usa o mesmo GMD e o mesmo rendimento do
 * custo da @ produzida: o do último período (sem ele, desde a entrada; sem pesagens, a meta do lote).
 */
function IndicadorDiasArroba({ gmdUltimo, gmdTotal, gmdMeta, rendimento }: { gmdUltimo: number | null; gmdTotal: number | null; gmdMeta?: number | null; rendimento: number }) {
  const gmd = gmdUltimo ?? gmdTotal ?? (gmdMeta || null);
  const origem = gmdUltimo != null ? 'do último período' : gmdTotal != null ? 'desde a entrada' : 'da meta do lote';
  const dias = diasParaUmaArroba(gmd, rendimento);
  if (dias != null) {
    const d = Math.round(dias);
    return <Indicador rotulo="Dias para ganhar 1@" valor={<span data-testid="diasArroba">{d} dia{d === 1 ? '' : 's'}</span>}
      sub={`pelo GMD ${origem} (${fmtGmd(gmd)})${Math.abs(rendimento - 0.5) > 1e-9 ? `, rendimento ${fmtNum(rendimento * 100, 0)}%` : ''}`} />;
  }
  if (gmd != null && gmd <= 0) {
    return <Indicador rotulo="Dias para ganhar 1@" valor={<span data-testid="diasArroba" style={{ color: 'var(--alerta)' }}>Sem ganho</span>}
      sub={gmd < 0 ? 'o lote perdeu peso no último período' : 'o lote não ganhou peso no último período'} />;
  }
  return <Indicador rotulo="Dias para ganhar 1@" valor={<span data-testid="diasArroba">—</span>} sub="pese o lote duas vezes ou ponha a meta de GMD" />;
}

const corArroba = (v: number | null, preco: number) => (v != null && v > preco ? 'var(--alerta)' : undefined);
