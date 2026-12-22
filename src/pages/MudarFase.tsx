// Tela "Mudar de fase": o lote termina uma fase (ex.: RIP) e passa para a próxima (ex.: TIP).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, FASES, pontosDoLote, type Fase } from '../db';
import { diasEntre, fmtData, fmtKg, hojeISO, pesoEstimado, resumo, somaDias } from '../calc';
import { custosDasFasesDoLote, useTudo } from '../hooks';
import { ResumoCustoFase } from '../components/CustoFases';
import { TIPOS } from '../nutricao';
import { CampoData, CampoEscolha, CampoNumero, num, Opcoes, Topo, useAviso } from '../components/ui';
import { DIETA_DA_FASE, faseDaFormulaParaLote, GMD_SUGERIDO, mudarFase, nomeCurtoFase, PESO_ALVO_SUGERIDO, PROXIMA_FASE, trechosDeFase, usaPesoAlvo } from '../fases';
import { usePapel, useVeDinheiro } from '../nuvem/useNuvem';
import { idDaRota } from '../navegacao';
import { mensagemDeErro } from '../erros';

const virgula = (n: number) => String(n).replace('.', ',');

export function MudarFase() {
  const { id } = useParams();
  const loteId = idDaRota(id);
  const nav = useNavigate();
  const aviso = useAviso();
  const papel = usePapel();
  const veDinheiro = useVeDinheiro();
  const tudo = useTudo();
  const dados = useLiveQuery(async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) return null;
    const pesagens = await db.pesagens.where('loteId').equals(loteId).toArray();
    const formulas = await db.formulas.toArray();
    return { lote, pontos: pontosDoLote(pesagens, lote), formulas };
  }, [loteId]);

  const [f, setF] = useState({ para: 'tip' as Fase, data: hojeISO(), peso: '', formulaId: 0, pesoAlvo: '', gmdMeta: '' });
  const [pronto, setPronto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof f) => (v: any) => setF((x) => ({ ...x, [k]: v }));

  const dietaSugerida = (para: Fase, atual: number) => {
    const tipo = DIETA_DA_FASE[para];
    const achada = tipo ? dados?.formulas.find((x) => x.tipo === tipo) : undefined;
    return achada?.id ?? (tipo ? 0 : atual);
  };
  const escolherFase = (para: Fase) => setF((x) => ({
    ...x, para, formulaId: dietaSugerida(para, dados?.lote?.formulaId ?? 0),
    pesoAlvo: usaPesoAlvo(para) ? String(PESO_ALVO_SUGERIDO[para]) : '', gmdMeta: virgula(GMD_SUGERIDO[para]),
  }));

  // Primeira vez: sugere a próxima fase (RIP → TIP), a dieta que combina e as metas da fase.
  useEffect(() => {
    if (pronto || !dados?.lote) return;
    escolherFase(PROXIMA_FASE[dados.lote.fase]);
    setPronto(true);
  }, [dados, pronto]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quanto a fase que está acabando custou: os gastos até a véspera da mudança (do dia da mudança em diante já é da fase nova)
  const custoFaseQueAcaba = useMemo(() => {
    if (!veDinheiro || !tudo || !dados?.lote || !/^\d{4}-\d{2}-\d{2}$/.test(f.data)) return null;
    const ate = somaDias(f.data > hojeISO() ? hojeISO() : f.data, -1);
    const l = dados.lote;
    const inicio = l.fases?.length ? l.fases[l.fases.length - 1].data : l.dataEntrada;
    if (ate < inicio) return null;
    // GMD da fase com o peso do dia da mudança (o digitado ou o estimado), igual ao que fica no histórico
    const tr = trechosDeFase(l, dados.pontos);
    const pesoIni = tr[tr.length - 1]?.pesoInicio ?? null;
    const fimFase = f.data > hojeISO() ? hojeISO() : f.data;
    const pesoFim = (num(f.peso) ?? 0) > 0 ? num(f.peso)! : pesoEstimado(dados.pontos, fimFase, l.gmdMeta);
    const dias = diasEntre(inicio, fimFase);
    const salto = dados.pontos.reduce((s, x) => s + (x.data > inicio && x.data <= fimFase ? x.salto ?? 0 : 0), 0); // animais acrescentados não são ganho
    const gmd = pesoIni != null && pesoFim != null && dias > 0 ? (pesoFim - pesoIni - salto) / dias : null;
    const c = custosDasFasesDoLote(tudo, loteId, ate, gmd);
    return c?.fases[c.fases.length - 1] ?? null;
  }, [veDinheiro, tudo, dados, f.data, f.peso, loteId]);

  const ordenadas = useMemo(() => {
    const tipo = DIETA_DA_FASE[f.para];
    const fase = faseDaFormulaParaLote(f.para); // primeiro as da fase nova, depois as do tipo que combina
    return [...(dados?.formulas ?? [])].sort((a, b) => Number(b.fase === fase) - Number(a.fase === fase) || Number(b.tipo === tipo) - Number(a.tipo === tipo) || a.nome.localeCompare(b.nome));
  }, [dados, f.para]);

  if (dados === undefined) return <Topo titulo="Mudar de fase" voltar />;
  if (dados === null) return (<><Topo titulo="Mudar de fase" voltar /><main><p>Lote não encontrado.</p></main></>);
  const { lote, pontos, formulas } = dados;

  if (papel === 'vaqueiro' || papel === 'consultor') {
    return (<><Topo titulo="Mudar de fase" voltar /><main><p>Só o dono ou o gerente da fazenda pode mudar a fase do lote.</p></main></>);
  }
  if (lote.encerrado) {
    return (<><Topo titulo="Mudar de fase" voltar /><main><p>Este lote está encerrado. Reabra o lote para mudar a fase.</p></main></>);
  }

  const r = resumo(pontos);
  const inicioFase = lote.fases?.length ? lote.fases[lote.fases.length - 1].data : lote.dataEntrada;
  const diasNaFase = diasEntre(inicioFase, hojeISO());
  const estimado = pesoEstimado(pontos, f.data, lote.gmdMeta);
  const dietaAtual = formulas.find((x) => x.id === lote.formulaId);
  const dietaNova = formulas.find((x) => x.id === f.formulaId);
  const tipoSugerido = DIETA_DA_FASE[f.para];
  const temDietaDaFase = !!tipoSugerido && formulas.some((x) => x.tipo === tipoSugerido);
  const nomePara = nomeCurtoFase(f.para);

  const salvar = async () => {
    if (salvando) return;
    const peso = num(f.peso);
    if (f.peso.trim() && !(peso && peso > 0)) return aviso('O peso médio não ficou certo. Fale ou digite de novo, em kg.', true);
    setSalvando(true);
    try {
      await mudarFase(loteId, { data: f.data, para: f.para, formulaId: f.formulaId || null, pesoAlvo: usaPesoAlvo(f.para) ? num(f.pesoAlvo) : null, gmdMeta: num(f.gmdMeta), pesoMedio: lote.controle === 'lote' ? peso : null });
      aviso(`Pronto! O lote agora está em ${nomePara}.`);
      nav(`/lotes/${loteId}`, { replace: true });
    } catch (e) {
      aviso(mensagemDeErro(e), true);
      setSalvando(false);
    }
  };

  return (
    <>
      <Topo titulo="Mudar de fase" voltar />
      <main>
        <div className="cartao">
          <b>{lote.nome}</b>
          <p style={{ margin: '6px 0 0' }}>
            Está em <b>{nomeCurtoFase(lote.fase)}</b> desde {fmtData(inicioFase)} ({diasNaFase} dias).
            {r.pesoAtual != null && <> Último peso médio: <b>{fmtKg(r.pesoAtual)}</b> em {fmtData(r.dataUltima)}.</>}
            {dietaAtual && <> Dieta: {dietaAtual.nome}.</>}
          </p>
        </div>

        <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Passar para qual fase?</span>
          <Opcoes valor={f.para} aoMudar={escolherFase}
            opcoes={(Object.keys(FASES) as Fase[]).filter((k) => k !== lote.fase).map((k) => ({ valor: k, rotulo: nomeCurtoFase(k) }))} />
        </div>

        <CampoData rotulo="Data da mudança" valor={f.data} aoMudar={set('data')} nome="dataMudanca" dica="Dia em que o lote começou a nova fase." />

        {lote.controle === 'lote' ? (
          <CampoNumero rotulo="Peso médio no dia (opcional)" valor={f.peso} aoMudar={set('peso')} unidade="kg" nome="pesoMudanca"
            dica={`Se pesou o lote, informe: vira uma pesagem. Em branco, o app usa a estimativa${estimado ? ` (${fmtKg(estimado)})` : ''}.`} />
        ) : (
          <div className="dica">Lote controlado por cabeça: se for pesar na troca, faça a <Link to={`/pesar/${loteId}`}>pesagem por brinco</Link> antes. O app usa o último peso para marcar o fim da fase.</div>
        )}

        <CampoEscolha rotulo={`Dieta da ${nomePara}`} nome="formulaNova" valor={f.formulaId} aoMudar={(v) => set('formulaId')(Number(v))}
          dica={tipoSugerido && !temDietaDaFase
            ? <>Você ainda não tem fórmula de {TIPOS[tipoSugerido].nome.split(' (')[0]}. <Link to={`/nutricao/formula/nova?tipo=${tipoSugerido}&fase=${faseDaFormulaParaLote(f.para)}`}>Criar fórmula</Link> e depois volte aqui.</>
            : 'O trato do dia passa a usar esta dieta a partir da mudança.'}>
          <option value={0}>Nenhuma (só pasto e sal)</option>
          {ordenadas.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.tipo === tipoSugerido ? ' ★' : ''}</option>)}
        </CampoEscolha>

        {usaPesoAlvo(f.para) && (
          <CampoNumero rotulo="Novo peso alvo" valor={f.pesoAlvo} aoMudar={set('pesoAlvo')} unidade="kg" pesoVivo nome="pesoAlvoNovo" dica={`Sugestão para ${nomePara}. Pode mudar.`} />
        )}
        <CampoNumero rotulo="Novo GMD esperado" valor={f.gmdMeta} aoMudar={set('gmdMeta')} unidade="kg/dia" nome="gmdMetaNovo" dica="O app avisa quando o lote ficar 10% abaixo." />

        <div className="cartao">
          <b>O que vai acontecer</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li>O lote passa de <b>{nomeCurtoFase(lote.fase)}</b> para <b>{nomePara}</b> em {fmtData(f.data)}.</li>
            <li>Dieta: {dietaAtual?.nome ?? 'nenhuma'} → <b>{dietaNova?.nome ?? 'nenhuma'}</b>.</li>
            <li>Pesagens, trato, custos e vendas continuam no mesmo lote.</li>
            <li>A {nomeCurtoFase(lote.fase)} fica guardada no histórico, com o ganho de peso{veDinheiro ? ' e os gastos' : ''} de cada fase.</li>
          </ul>
        </div>

        {custoFaseQueAcaba && tudo && <ResumoCustoFase f={custoFaseQueAcaba} fim={f.data > hojeISO() ? hojeISO() : f.data} precoArroba={tudo.precoArroba} />}

        <button className="btn largo" onClick={salvar} disabled={salvando}>Passar lote para {nomePara}</button>
      </main>
    </>
  );
}
