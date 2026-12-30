import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, pontosDoLote, registrarPesagemIndividual, type Animal, type Pesagem as PesagemT } from '../db';
import { fmtGmd, fmtKg, gmd, hojeISO, media, resumo } from '../calc';
import { AVISO_PESO_EM_KG, explicarArroba, lerPesagemFalada, melhorPeso, PESAGEM_ARROBA_SEM_NUMERO } from '../voz';
import { BotaoMic, CampoData, CampoEscolha, CampoNumero, CampoTexto, num, Opcoes, Topo, useAviso } from '../components/ui';
import { BotaoBalanca } from '../components/Balanca';
import { BotaoFoto } from '../components/Foto';
import { BotaoRelatorioBalanca } from '../components/RelatorioBalanca';
import type { RelatorioLido } from '../relatorioBalanca';
import type { LeituraBalanca, LeituraBalancaLote } from '../../supabase/functions/_shared/foto';
import { estaNoLote } from '../cabecas';
import { juntarBrincos, PESO_MAX, PESO_MIN, type LinhaPeso } from '../pesagem';
import { mensagemDeErro } from '../erros';
import { FiltroFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

type Linha = LinhaPeso;

export function Pesagem() {
  const { loteId } = useParams();
  const nav = useNavigate();
  const aviso = useAviso();
  const lotes = useLiveQuery(() => db.lotes.filter((l) => !l.encerrado).toArray());
  const [sel, setSel] = useState<number>(loteId ? Number(loteId) : 0);
  const lote = lotes?.find((l) => l.id === sel);
  const { ativa, varias, nome: nomeFazenda } = useFazendaAtiva();
  // o lote escolhido aparece mesmo se for de outra fazenda (veio pelo botão Pesar dele)
  const naLista = lotes?.filter((l) => !ativa || l.propriedadeId === ativa || l.id === sel);
  const pesagens = useLiveQuery(() => (sel ? db.pesagens.where('loteId').equals(sel).toArray() : Promise.resolve([] as PesagemT[])), [sel]);
  const animais = useLiveQuery(() => (sel ? db.animais.where('loteId').equals(sel).toArray() : Promise.resolve([] as Animal[])), [sel]);

  const [data, setData] = useState(hojeISO());
  // media: já tem o peso médio; total: o lote (ou um grupo) subiu todo na balança e o app divide; um_a_um: cada animal.
  const [modo, setModo] = useState<'media' | 'total' | 'um_a_um'>('media');
  const [pesoMedio, setPesoMedio] = useState('');
  const [pesoTotal, setPesoTotal] = useState('');
  const [qtd, setQtd] = useState('');
  const [linhas, setLinhas] = useState<Linha[]>([{ brinco: '', peso: '' }]);
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);
  const loteDasLinhas = useRef<number>(); // de qual lote é a lista na tela

  useEffect(() => { if (loteId) setSel(Number(loteId)); }, [loteId]);
  useEffect(() => {
    if (!lote) return;
    setModo(lote.controle === 'individual' ? 'um_a_um' : 'media');
    setQtd(String(lote.qtdCabecas || ''));
  }, [lote?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lote por cabeça: já traz os brincos cadastrados para só preencher o peso.
  useEffect(() => {
    if (lote?.controle === 'individual' && animais && animais.length) {
      const brincos = animais.filter((a) => a.loteId === lote.id && estaNoLote(a)).map((a) => a.brinco);
      const mesmoLote = loteDasLinhas.current === lote.id;
      loteDasLinhas.current = lote.id;
      setLinhas((ls) => juntarBrincos(mesmoLote ? ls : [], brincos));
    } else if (lote && loteDasLinhas.current !== lote.id) {
      loteDasLinhas.current = lote.id;
      setLinhas([{ brinco: '', peso: '' }]);
    }
  }, [lote?.id, animais]); // eslint-disable-line react-hooks/exhaustive-deps

  const anterior = useMemo(() => (pesagens ? resumo(pontosDoLote(pesagens, lote)) : null), [pesagens, lote]);
  const pesosValidos = linhas.map((l) => num(l.peso)).filter((x): x is number => x != null && x > 0);
  const qtdNum = num(qtd);
  const mediaAtual = modo === 'media' ? num(pesoMedio)
    : modo === 'total' ? (num(pesoTotal) && qtdNum && qtdNum > 0 ? num(pesoTotal)! / qtdNum : null)
    : media(pesosValidos);
  const gmdPrevia = anterior?.pesoAtual != null && anterior.dataUltima && mediaAtual
    ? gmd({ data: anterior.dataUltima, peso: anterior.pesoAtual }, { data, peso: mediaAtual }) : null;

  const individual = lote?.controle === 'individual';
  // Lote contado (não por brinco): não deixa pesar mais animais do que o lote tem. No lote por cabeça é a
  // pesagem que cadastra os brincos, então lá não há teto.
  const limite = !individual && lote && lote.qtdCabecas > 0 ? lote.qtdCabecas : null;
  const avisoLimite = () => aviso(`Este lote tem ${limite} cabeças. Não dá para pesar mais animais do que isso.`, true);
  // A voz, a balança e a foto chamam colocarPeso de fora do React: lê a lista sempre atual por aqui.
  const linhasRef = useRef(linhas);
  linhasRef.current = linhas;

  const setLinha = (i: number, k: keyof Linha, v: string) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const novaLinha = () => {
    if (limite != null && linhasRef.current.length >= limite) { avisoLimite(); return; }
    const ls = linhasRef.current;
    const novas = [...ls, { brinco: individual ? '' : String(ls.length + 1), peso: '' }];
    linhasRef.current = novas;
    setLinhas(novas);
  };

  /** Põe um peso na lista: no brinco dito, ou na primeira linha sem peso. */
  const colocarPeso = (brinco: string | null, kg: number, arrobas?: number) => {
    const peso = String(kg).replace('.', ',');
    const ls = linhasRef.current;
    const i = brinco ? ls.findIndex((l) => l.brinco.trim().toUpperCase() === brinco.toUpperCase()) : -1;
    const vazia = i >= 0 ? -1 : ls.findIndex((l) => (brinco ? !l.brinco && !l.peso : !l.peso));
    let novas: Linha[];
    if (i >= 0) novas = ls.map((l, j) => (j === i ? { ...l, peso } : l));
    else if (vazia >= 0) novas = ls.map((l, j) => (j === vazia ? { brinco: brinco ?? l.brinco, peso } : l));
    else if (limite != null && ls.length >= limite) {
      aviso(`Este lote tem ${limite} cabeças e todas já foram pesadas. O peso ${fmtKg(kg)} não entrou. Para trocar um peso, apague a linha (×) e lance de novo.`, true);
      return;
    } else novas = [...ls, { brinco: brinco ?? (individual ? '' : String(ls.length + 1)), peso }];
    linhasRef.current = novas;
    setLinhas(novas);
    const conta = arrobas != null ? ` (${explicarArroba(arrobas, kg)}). Confira.` : '';
    aviso(brinco ? `Brinco ${brinco}: ${fmtKg(kg)}${conta}` : `Peso lido: ${fmtKg(kg)}${conta}`);
  };
  /** Foto do visor com o lote todo: preenche o total (o app divide) ou a média, se a balança já mostrar. */
  const leuLote = (r: LeituraBalancaLote) => {
    if (!r.legivel) { aviso('Não deu para ler o peso. Chegue mais perto do visor e tente de novo.', true); return; }
    if (r.quantidade) setQtd(String(r.quantidade));
    const cab = r.quantidade ?? qtdNum;
    if (r.pesoTotal != null && (r.pesoMedio == null || modo === 'total')) {
      setModo('total');
      setPesoTotal(String(r.pesoTotal).replace('.', ','));
      aviso(cab ? `Peso do lote: ${fmtKg(r.pesoTotal, 0)} ÷ ${cab} cab = ${fmtKg(r.pesoTotal / cab)} por cabeça. Confira.` : `Peso do lote: ${fmtKg(r.pesoTotal, 0)}. Informe as cabeças pesadas.`);
    } else if (r.pesoMedio != null) {
      setModo('media');
      setPesoMedio(String(r.pesoMedio).replace('.', ','));
      aviso(`Peso médio lido: ${fmtKg(r.pesoMedio)}. Confira.`);
    }
  };
  /**
   * Arquivo de pesagem da balança: põe o peso de cada animal na lista ("Um a um", ou por brinco no lote
   * por cabeça) e o app tira a média. Também usa a data da pesagem, quando o relatório traz.
   */
  const leuRelatorio = (r: RelatorioLido) => {
    const fmtData = (d: string) => d.split('-').reverse().join('/');
    let notaData = '';
    if (r.data && r.data !== data && r.data <= hojeISO() && (!lote?.dataEntrada || r.data >= lote.dataEntrada)) {
      setData(r.data);
      notaData = ` Data da pesagem: ${fmtData(r.data)}.`;
    }
    const peso = (kg: number) => String(kg).replace('.', ',');
    let novas: Linha[];
    let semBrinco = 0;
    if (individual) {
      // Brincos já cadastrados ficam na ordem; o peso entra no brinco certo. Brinco novo vai para o fim.
      novas = linhasRef.current.filter((l) => l.brinco.trim() || l.peso).map((l) => ({ ...l }));
      for (const p of r.pesos) {
        const i = p.brinco ? novas.findIndex((l) => l.brinco.trim().toUpperCase() === p.brinco!.toUpperCase()) : -1;
        if (i >= 0) novas[i].peso = peso(p.peso);
        else { if (!p.brinco) semBrinco++; novas.push({ brinco: p.brinco ?? '', peso: peso(p.peso) }); }
      }
    } else {
      setModo('um_a_um');
      novas = r.pesos.map((p, i) => ({ brinco: p.brinco ?? String(i + 1), peso: peso(p.peso) }));
    }
    if (!novas.length) novas = [{ brinco: '', peso: '' }];
    linhasRef.current = novas;
    setLinhas(novas);
    const m = media(r.pesos.map((p) => p.peso))!;
    const fora = r.ignoradas ? ` ${r.ignoradas} linha(s) com peso fora de ${fmtKg(20, 0)} a ${fmtKg(1500, 0)} ficaram de fora.` : '';
    const sobra = limite != null && r.pesos.length > limite ? ` O lote tem ${limite} cabeças: apague os que sobram (×).` : '';
    const falta = semBrinco ? ` ${semBrinco} peso(s) vieram sem brinco: preencha.` : '';
    aviso(`Relatório lido: ${r.pesos.length} pesos, média ${fmtKg(m)}.${notaData}${fora}${sobra}${falta} Confira antes de salvar.`, !!(sobra || falta));
  };
  const ouviuPesagem = (texto: string) => {
    let falouArroba = false;
    for (const t of texto.split('|')) {
      const r = lerPesagemFalada(t);
      if (r === PESAGEM_ARROBA_SEM_NUMERO) { falouArroba = true; continue; }
      if (r) { colocarPeso(r.brinco, r.peso, r.arrobas); return; }
    }
    // Só o peso ("trezentos e dezoito" ou "18 arrobas"): vai para a primeira linha sem peso.
    const p = melhorPeso(texto);
    if (p && 'kg' in p && p.kg > 0) { colocarPeso(null, p.kg, p.arrobas); return; }
    if (falouArroba || (p && 'erro' in p)) { aviso(AVISO_PESO_EM_KG, true); return; }
    aviso(`Não entendi. Fale assim: "brinco 12 peso 318".`, true);
  };

  const salvar = async () => {
    if (!lote) return aviso('Escolha o lote.', true);
    if (lote.dataEntrada && data < lote.dataEntrada) return aviso('A data da pesagem é antes da entrada do lote.', true);
    if (data > hojeISO()) return aviso('A data da pesagem ainda não chegou. Confira a data.', true);
    const fora = modo === 'um_a_um' || individual ? linhas.find((l) => { const p = num(l.peso); return p != null && p > 0 && (p < PESO_MIN || p > PESO_MAX); }) : undefined;
    if (fora) return aviso(`Confira o peso ${fora.peso} kg${fora.brinco.trim() ? ` (${individual ? 'brinco' : 'nº'} ${fora.brinco.trim()})` : ''}: por cabeça vai de ${PESO_MIN} a ${PESO_MAX} kg.`, true);
    setSalvando(true);
    let pesagemId: number;
    try {
      if (individual) {
        const itens = linhas.map((l) => ({ brinco: l.brinco, peso: num(l.peso) ?? 0 }));
        if (itens.some((i) => i.peso > 0 && !i.brinco.trim())) { aviso('Tem peso sem brinco. Preencha o brinco.', true); return; }
        pesagemId = await registrarPesagemIndividual(lote.id!, data, itens, obs.trim() || undefined);
      } else if (modo === 'media') {
        const p = num(pesoMedio);
        const q = num(qtd);
        if (!p || p <= 0) { aviso('Informe o peso médio.', true); return; }
        if (p > PESO_MAX) { aviso('Peso muito alto. Confira o valor (em kg por cabeça).', true); return; }
        if (p < PESO_MIN) { aviso('Peso muito baixo. Confira o valor (em kg por cabeça).', true); return; }
        if (q && limite != null && q > limite) { aviso(`Este lote tem ${limite} cabeças. Confira as cabeças pesadas.`, true); return; }
        pesagemId = await db.pesagens.add({ loteId: lote.id!, data, tipo: 'media', pesoMedio: p, qtdPesada: Math.round(q || lote.qtdCabecas), obs: obs.trim() || undefined, criadoEm: Date.now() });
      } else if (modo === 'total') {
        const t = num(pesoTotal);
        const q = qtdNum;
        if (!t || t <= 0) { aviso('Informe o peso total que a balança mostrou.', true); return; }
        if (!q || q <= 0 || !Number.isInteger(q)) { aviso('Informe quantas cabeças subiram na balança.', true); return; }
        if (limite != null && q > limite) { aviso(`Este lote tem ${limite} cabeças. Confira quantas subiram na balança.`, true); return; }
        const p = t / q;
        if (p < PESO_MIN || p > PESO_MAX) { aviso(`Deu ${fmtKg(p)} por cabeça. Confira o peso total e o número de cabeças.`, true); return; }
        const nota = `peso total ${fmtKg(t, 0)} ÷ ${q} cab`;
        pesagemId = await db.pesagens.add({ loteId: lote.id!, data, tipo: 'media', pesoMedio: p, qtdPesada: q, obs: (obs.trim() ? `${obs.trim()} · ${nota}` : nota).slice(0, 300), criadoEm: Date.now() });
      } else {
        if (!pesosValidos.length) { aviso('Lance ao menos um peso.', true); return; }
        if (limite != null && pesosValidos.length > limite) { aviso(`Este lote tem ${limite} cabeças, mas tem ${pesosValidos.length} pesos lançados. Apague os que sobram (×).`, true); return; }
        pesagemId = await db.pesagens.add({ loteId: lote.id!, data, tipo: 'media', pesoMedio: media(pesosValidos)!, qtdPesada: pesosValidos.length, obs: ((obs.trim() ? obs.trim() + ' · ' : '') + `média de ${pesosValidos.length} animais`).slice(0, 300), criadoEm: Date.now() });
      }
      aviso('Pesagem salva no celular.');
      // Logo depois de salvar, abre o relatório da pesagem para mandar no WhatsApp.
      nav(`/lotes/${lote.id}/relatorio?nova=${pesagemId}`, { replace: true });
    } catch (e) {
      aviso(mensagemDeErro(e), true);
    } finally {
      setSalvando(false);
    }
  };

  if (lotes && lotes.length === 0) {
    return (<><Topo titulo="Pesar" /><main><p>Nenhum lote ativo. Crie um lote primeiro.</p><button className="btn largo" onClick={() => nav('/lotes/novo')}>Novo lote</button></main></>);
  }

  return (
    <>
      <Topo titulo="Pesagem" />
      <main>
        {!loteId && <FiltroFazenda aoTrocar={() => setSel(0)} />}
        <CampoEscolha rotulo="Lote" nome="lote" valor={sel} aoMudar={(v) => setSel(Number(v))}>
          <option value={0}>Escolha o lote…</option>
          {naLista?.map((l) => <option key={l.id} value={l.id}>{l.nome} ({l.qtdCabecas} cab){varias && l.propriedadeId !== ativa ? ` · ${nomeFazenda(l.propriedadeId)}` : ''}</option>)}
        </CampoEscolha>

        {lote && (
          <>
            {anterior?.pesoAtual != null && (
              <div className="dica">Última pesagem: <b>{fmtKg(anterior.pesoAtual)}</b> em {anterior.dataUltima!.split('-').reverse().join('/')}</div>
            )}
            <CampoData rotulo="Data da pesagem" valor={data} aoMudar={setData} nome="pesagemData" />

            {!individual && (
              <div className="campo">
                <Opcoes tres valor={modo} aoMudar={setModo} opcoes={[
                  { valor: 'media', rotulo: 'Peso médio', dica: 'já tenho a média' },
                  { valor: 'total', rotulo: 'Lote todo', dica: 'o app divide' },
                  { valor: 'um_a_um', rotulo: 'Um a um', dica: 'o app tira a média' },
                ]} />
              </div>
            )}

            {(modo === 'media' || modo === 'total') && !individual ? (
              <>
                {modo === 'media'
                  ? <CampoNumero rotulo="Peso médio por cabeça" valor={pesoMedio} aoMudar={setPesoMedio} unidade="kg" pesoVivo nome="pesoMedio" />
                  : <CampoNumero rotulo="Peso total na balança" valor={pesoTotal} aoMudar={setPesoTotal} unidade="kg" pesoVivo="total" nome="pesoTotal" dica="O peso de todos os animais que subiram juntos." />}
                <CampoNumero rotulo="Cabeças pesadas" valor={qtd} aoMudar={setQtd} unidade="cab" nome="qtdPesada" />
                {modo === 'total' && mediaAtual ? (
                  <div className="dica" data-testid="contaMedia">{fmtKg(num(pesoTotal), 0)} ÷ {qtdNum} cab = <b>{fmtKg(mediaAtual)} por cabeça</b></div>
                ) : null}
                <div style={{ marginBottom: 14 }}>
                  <BotaoFoto<LeituraBalancaLote> tipo="balanca_lote" sempre rotulo="📷 Ler o peso pela foto da balança" aoErro={(m) => aviso(m, true)} aoLer={leuLote} />
                </div>
                <div style={{ marginBottom: 14 }}>
                  <BotaoRelatorioBalanca aoLer={leuRelatorio} aoErro={(m) => aviso(m, true)} />
                </div>
              </>
            ) : (
              <div className="cartao">
                <div className="linha-lote" style={{ marginBottom: 10 }}>
                  <b>{individual ? 'Brinco e peso' : 'Pesos (kg)'}</b>
                  <span className="mudo" data-testid="contaPesados">{limite != null ? `${pesosValidos.length} de ${limite} pesados` : `${pesosValidos.length} pesados`}</span>
                </div>
                <BotaoMic tipo="pesagem" rotulo="Falar brinco e peso" grande={individual ? 'Falar brinco e peso' : 'Falar o peso'} aoOuvir={ouviuPesagem} />
                <p className="mudo" style={{ fontSize: 14, margin: '6px 0 12px' }}>{individual ? 'Fale “brinco 12 peso 318”.' : 'Fale “trezentos e dezoito” ou “brinco 12 peso 318”.'} O peso vai para a primeira linha vazia.</p>
                <div className="lista-pesos">
                  <div className="item mudo" style={{ fontSize: 14 }}><span>{individual ? 'Brinco' : 'Nº'}</span><span>Peso (kg)</span><span /></div>
                  {linhas.map((l, i) => (
                    <div className="item" key={i}>
                      <input aria-label={`Brinco ${i + 1}`} value={l.brinco} onChange={(e) => setLinha(i, 'brinco', e.target.value)} placeholder={individual ? 'brinco' : String(i + 1)} />
                      <input aria-label={`Peso ${i + 1}`} inputMode="decimal" value={l.peso} onChange={(e) => setLinha(i, 'peso', e.target.value.replace(/[^\d.,]/g, ''))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && i === linhas.length - 1) novaLinha(); }} placeholder="kg" />
                      <button className="remover" aria-label="Remover" onClick={() => setLinhas((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [{ brinco: '', peso: '' }]))}>×</button>
                    </div>
                  ))}
                </div>
                <div className="botoes" style={{ marginBottom: 0 }}>
                  <button className="btn sec pequeno" onClick={novaLinha}
                    style={limite != null && linhas.length >= limite ? { opacity: 0.5 } : undefined}>+ Animal</button>
                </div>
                {limite != null && linhas.length >= limite && (
                  <div className="dica" data-testid="loteCompleto" style={{ marginTop: 8 }}>Todas as {limite} cabeças do lote já estão na lista.</div>
                )}
                <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                  <BotaoBalanca aoPesar={(kg) => colocarPeso(null, kg)} aoErro={(m) => aviso(m, true)} />
                  <BotaoFoto<LeituraBalanca> tipo="balanca" sempre rotulo="📷 Ler o peso pela foto da balança" aoErro={(m) => aviso(m, true)}
                    aoLer={(r) => (!r.legivel || !r.peso ? aviso('Não deu para ler o peso. Chegue mais perto do visor e tente de novo.', true)
                      : r.peso > 1500 ? aviso(`A foto mostrou ${fmtKg(r.peso, 0)}: parece o peso de mais de um animal. Use "Lote todo" ou confira.`, true)
                      : colocarPeso(r.brinco, r.peso))} />
                  <BotaoRelatorioBalanca aoLer={leuRelatorio} aoErro={(m) => aviso(m, true)} />
                </div>
              </div>
            )}

            <CampoTexto rotulo="Observação (opcional)" valor={obs} aoMudar={setObs} nome="pesagemObs" placeholder="Ex.: chuva, troca de pasto" />

            {mediaAtual ? (
              <div className="cartao">
                <div className="grade">
                  <div><div className="mudo">Peso médio</div><b style={{ fontSize: 22 }}>{fmtKg(mediaAtual)}</b></div>
                  <div><div className="mudo">GMD desde a última</div><b style={{ fontSize: 22, color: gmdPrevia != null && gmdPrevia < 0 ? 'var(--alerta)' : undefined }}>{fmtGmd(gmdPrevia)}</b></div>
                </div>
              </div>
            ) : null}

            <button className="btn largo" onClick={salvar} disabled={salvando}>Salvar pesagem</button>
          </>
        )}
      </main>
    </>
  );
}
