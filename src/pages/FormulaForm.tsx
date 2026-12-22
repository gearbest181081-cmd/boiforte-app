import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, excluirFormula, garantirIngredientesPadrao, lerConfig, salvarFormulaComPrecos } from '../db';
import { batida, calcularFormula, custoArrobaNutricao, desempenhoEsperado, EB_REFERENCIA_CONFINAMENTO, eTerminacao, faseProvavel, FASES_FORMULA, kgCabDia, LISTA_FASES_FORMULA, maoDeObraKg, perfilDe, rendimentoGanhoPadrao, temNucleoOuSalMineral, TIPOS, TIPOS_DA_FASE, type FaseFormula, type TipoFormula } from '../nutricao';
import { DIAS_ESCALA, referenciaDaFase } from '../sugestoesFormula';
import { EscalaDaFormula, SugestoesFormula } from '../components/SugestoesFormula';
import { fmtNum } from '../calc';
import { AvisoNutricao, BotaoGravar, CampoEscolha, CampoNumero, CampoTexto, Entrada, Escolha, num, numReais, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { rs } from './Nutricao';
import { avaliarNutrientes } from '../faixas';
import { GradeNutrientes } from '../components/Nutrientes';
import { usePapel, useVeDinheiro } from '../nuvem/useNuvem';
import { BotaoPdf } from '../components/BotaoPdf';
import { alertasDaFormula, relatorioFormula } from '../formulaPdf';
import { idDaRota } from '../navegacao';
import { mensagemDeErro } from '../erros';

type Linha = { ingredienteId: number; qtd: string };
const br = (x: number, c = 2) => x.toLocaleString('pt-BR', { maximumFractionDigits: c });
/**
 * Número para pôr de volta num campo: sem o ponto de milhar. Com ele, 1400 kg virava "1.400" e, ao salvar, 1,4 kg
 * (o campo lê o ponto sem vírgula como decimal). O br() fica só para mostrar na tela.
 */
const campo = (x: number, c = 2) => x.toLocaleString('pt-BR', { maximumFractionDigits: c, useGrouping: false });

export function FormulaForm() {
  const apagarComDesfazer = useApagar();
  const { id } = useParams();
  const editando = id != null && id !== 'nova';
  const veDinheiro = useVeDinheiro();
  const papel = usePapel();
  const podeMudar = papel !== undefined && papel !== 'vaqueiro' && papel !== 'consultor'; // sugestões mudam a fórmula: dono e gerente
  const mudaPreco = podeMudar && veDinheiro; // mudar o preço do insumo aqui: quem cuida do dinheiro
  const nav = useNavigate();
  const aviso = useAviso();
  useEffect(() => { garantirIngredientesPadrao().catch(() => {}); }, []);
  const ingredientes = useLiveQuery(() => db.ingredientes.toArray());
  const config = useLiveQuery(() => lerConfig());
  const [nome, setNome] = useState('');
  const [busca] = useSearchParams();
  const tipoInicial = (!editando && busca.get('tipo') && busca.get('tipo')! in TIPOS ? busca.get('tipo') : 'rip') as TipoFormula; // ?tipo=tip ao vir de "Mudar de fase"
  const faseBusca = busca.get('fase');
  // Fase do gado: vem do endereço (?fase=tip ao vir de "Mudar de fase") ou o produtor escolhe. Nova fórmula sem endereço começa sem fase.
  const faseInicial: FaseFormula | '' = !editando && faseBusca && faseBusca in FASES_FORMULA ? faseBusca as FaseFormula : !editando && busca.get('tipo') ? faseProvavel(tipoInicial) ?? '' : '';
  const [fase, setFase] = useState<FaseFormula | ''>(faseInicial);
  const [tipo, setTipo] = useState<TipoFormula>(tipoInicial);
  const [unidade, setUnidade] = useState<'pct' | 'kg'>('kg');
  const [modo, setModo] = useState<'direto' | 'batida'>('batida');
  const [consumo, setConsumo] = useState(campo(TIPOS[tipoInicial].consumoPctPV * 100, 3));
  const [linhas, setLinhas] = useState<Linha[]>([{ ingredienteId: 0, qtd: '' }]);
  const [obs, setObs] = useState('');
  const ref0 = referenciaDaFase(faseInicial || null, tipoInicial);
  const [pesoRef, setPesoRef] = useState(campo(ref0.peso, 0));
  const [gmdRef, setGmdRef] = useState(campo(ref0.gmd));
  const [cabecas, setCabecas] = useState('');
  const [diasEscala, setDiasEscala] = useState(String(faseInicial ? DIAS_ESCALA[faseInicial] : 120));
  const [kgBatida, setKgBatida] = useState('1000');
  // Preço do kg de cada insumo, mudado aqui mesmo (vazio = o do cadastro). Ao salvar, vira o preço do insumo.
  const [precos, setPrecos] = useState<Record<number, string>>({});
  // Mão de obra para bater a ração, em R$ por tonelada (vazio = a própria fazenda bate).
  const [maoTon, setMaoTon] = useState('');
  // Rendimento do ganho (%), só na TIP e no confinamento. Enquanto a pessoa não mexe, segue o padrão do tipo.
  const [rg, setRg] = useState(campo(rendimentoGanhoPadrao(tipoInicial) * 100, 1));
  const [rgMexido, setRgMexido] = useState(false);

  const [sumiu, setSumiu] = useState(false);
  useEffect(() => {
    if (!editando) return;
    db.formulas.get(idDaRota(id)).then((f) => {
      setSumiu(!f);
      if (!f) return;
      setNome(f.nome); setTipo(f.tipo); setUnidade(f.unidade); setModo(f.modo); setObs(f.obs ?? '');
      const fs = f.fase ?? faseProvavel(f.tipo) ?? ''; // fórmula antiga: sugere a fase pelo tipo
      setFase(fs);
      const ref = referenciaDaFase(fs || null, f.tipo);
      setPesoRef(campo(ref.peso, 0)); setGmdRef(campo(ref.gmd));
      if (fs) setDiasEscala(String(DIAS_ESCALA[fs]));
      setConsumo(campo(f.consumoPctPV * 100, 3));
      setMaoTon(f.maoDeObraTon ? campo(f.maoDeObraTon) : '');
      setRg(campo((f.rendimentoGanho ?? rendimentoGanhoPadrao(f.tipo)) * 100, 1)); setRgMexido(f.rendimentoGanho != null);
      setLinhas(f.itens.map((i) => ({ ingredienteId: i.ingredienteId, qtd: campo(i.qtd, 4) })));
    });
  }, [editando, id]);

  const itens = linhas.map((l) => ({ ingredienteId: l.ingredienteId, qtd: num(l.qtd) ?? 0 })).filter((i) => i.ingredienteId > 0);
  // Ingredientes com o preço digitado nesta tela: a conta do R$/kg já usa o preço novo.
  const ings = useMemo(() => (ingredientes ?? []).map((g) => {
    const p = precos[g.id!] != null ? num(precos[g.id!]) : null;
    return p != null && p >= 0 ? { ...g, preco: p } : g;
  }), [ingredientes, precos]);
  const r = useMemo(() => calcularFormula(itens, ings), [JSON.stringify(itens), ings]); // eslint-disable-line react-hooks/exhaustive-deps
  const maoKg = maoDeObraKg(numReais(maoTon));
  const custoKg = r.custoKg + maoKg; // insumos + mão de obra de bater
  const precoMudou = (id: number) => { const g = ingredientes?.find((x) => x.id === id); const p = g ? ings.find((x) => x.id === id)!.preco : null; return g != null && p != null && Math.abs(p - g.preco) > 1e-9; };
  const mudados = [...new Set(itens.map((i) => i.ingredienteId))].filter(precoMudou);
  const faseOk = fase || null;
  const perfil = perfilDe(tipo, faseOk);
  const consumoFrac = (num(consumo) ?? 0) / 100;
  const alertas = alertasDaFormula(tipo, r, consumoFrac, faseOk, ings); // pior primeiro; com risco da fase, não fica "tudo certo"
  const nutrientes = avaliarNutrientes(tipo, r, consumoFrac, faseOk);
  const kgDia = kgCabDia(num(pesoRef) ?? 0, consumoFrac);
  const diaria = kgDia * custoKg;
  const custoArroba = custoArrobaNutricao(diaria, num(gmdRef), config?.rendimento);
  const somaPct = unidade === 'pct' ? itens.reduce((s, i) => s + i.qtd, 0) : null;
  const terminacao = eTerminacao(tipo, faseOk);
  const rgFrac = (num(rg) ?? 0) / 100;
  const desempenho = terminacao ? desempenhoEsperado({ gmd: num(gmdRef), rendimentoGanho: rgFrac, kgDia, base: perfil.base, msPct: r.mn.ms }) : null;
  const custoArrobaRg = desempenho ? diaria / (desempenho.ganhoCarcacaKg / 15) : null;
  const ajustaRg = (t: TipoFormula) => { if (!rgMexido) setRg(campo(rendimentoGanhoPadrao(t) * 100, 1)); };

  const trocarTipo = (t: TipoFormula) => {
    setTipo(t); setConsumo(campo(TIPOS[t].consumoPctPV * 100, 3)); ajustaRg(t);
    const ref = referenciaDaFase(faseOk, t); setPesoRef(campo(ref.peso, 0)); setGmdRef(campo(ref.gmd));
  };
  const trocarFase = (f: FaseFormula) => {
    setFase(f);
    const t = TIPOS_DA_FASE[f].includes(tipo) ? tipo : TIPOS_DA_FASE[f][0];
    if (t !== tipo) { setTipo(t); setConsumo(campo(TIPOS[t].consumoPctPV * 100, 3)); ajustaRg(t); }
    const ref = referenciaDaFase(f, t); setPesoRef(campo(ref.peso, 0)); setGmdRef(campo(ref.gmd));
    setDiasEscala(String(DIAS_ESCALA[f]));
  };
  const tiposDaTela = fase ? TIPOS_DA_FASE[fase] : (Object.keys(TIPOS) as TipoFormula[]);
  const setLinha = (i: number, k: keyof Linha, v: string | number) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const salvar = async () => {
    if (!nome.trim()) return aviso('Dê um nome à fórmula. Ex.: "RIP recria fêmeas".', true);
    if (!fase) return aviso('Escolha a fase do gado: Cria, RIP ou TIP.', true);
    if (!itens.some((i) => i.qtd > 0)) return aviso('Coloque ao menos um ingrediente com quantidade.', true);
    if (somaPct != null && Math.abs(somaPct - 100) > 0.05) return aviso(`A soma das porcentagens deu ${br(somaPct)}%. Precisa fechar 100%.`, true);
    if (!(consumoFrac > 0)) return aviso('Informe o consumo em % do peso vivo.', true);
    const ids = itens.map((i) => i.ingredienteId);
    if (new Set(ids).size !== ids.length) return aviso('Tem ingrediente repetido. Junte numa linha só.', true);
    const mo = numReais(maoTon);
    if (maoTon.trim() && (mo == null || mo < 0 || mo > 100_000)) return aviso('Confira a mão de obra: valor em reais por tonelada batida.', true);
    if (terminacao && rgMexido && !(rgFrac >= 0.3 && rgFrac <= 0.9)) return aviso('Confira o rendimento do ganho: fica entre 30% e 90% (comum 55% a 65%).', true);
    for (const i of mudados) { const p = num(precos[i]); if (p == null || p < 0 || p > 100_000) return aviso(`Confira o preço de ${ingredientes?.find((g) => g.id === i)?.nome ?? 'um insumo'}.`, true); }
    const dados = { nome: nome.trim(), tipo, fase, unidade, modo, consumoPctPV: consumoFrac, itens: itens.filter((i) => i.qtd > 0), obs: obs.trim() || undefined, maoDeObraTon: mo && mo > 0 ? mo : undefined,
      rendimentoGanho: terminacao && rgMexido ? Math.round(rgFrac * 1000) / 1000 : undefined };
    try {
      await salvarFormulaComPrecos(editando ? Number(id) : null, dados, mudados.map((i) => ({ ingredienteId: i, preco: num(precos[i])! })));
      aviso(mudados.length ? `Fórmula salva. Preço de ${mudados.length} insumo${mudados.length === 1 ? '' : 's'} atualizado: vale também para as outras fórmulas com ${mudados.length === 1 ? 'ele' : 'eles'}.` : 'Fórmula salva na biblioteca.');
      nav('/nutricao', { replace: true });
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const duplicar = async () => {
    if (!nome.trim() || !(consumoFrac > 0) || !itens.some((i) => i.qtd > 0)) return aviso('Complete a fórmula (nome, ingredientes e consumo) antes de duplicar.', true);
    const mo = numReais(maoTon);
    try {
      const novo = await db.formulas.add({ nome: `${nome} (cópia)`.slice(0, 80), tipo, fase: fase || undefined, unidade, modo, consumoPctPV: consumoFrac, itens: itens.filter((i) => i.qtd > 0), obs: obs || undefined, maoDeObraTon: mo && mo > 0 && mo <= 100_000 ? mo : undefined,
        rendimentoGanho: terminacao && rgMexido && rgFrac >= 0.3 && rgFrac <= 0.9 ? Math.round(rgFrac * 1000) / 1000 : undefined, criadoEm: Date.now() });
      aviso('Cópia criada.');
      nav(`/nutricao/formula/${novo}`, { replace: true });
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const apagar = async () => {
    if (!window.confirm(`Apagar a fórmula "${nome}"? ${VAI_PARA_LIXEIRA}`)) return;
    if (await apagarComDesfazer(() => excluirFormula(Number(id)), `Fórmula "${nome}" apagada.`)) nav('/nutricao', { replace: true });
  };

  const ingsOrdenados = (ingredientes ?? []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  /** O relatório da fórmula como está na tela (com o que ainda não foi salvo). Sem preço para quem não vê dinheiro. */
  const relatorio = (hoje: string) => relatorioFormula({
    nome, tipo, fase: faseOk, unidade, consumoPctPV: consumoFrac, itens, ingredientes: ings, maoDeObraTon: numReais(maoTon), rendimentoGanho: terminacao ? rgFrac : null,
    pesoRef: num(pesoRef), gmdRef: num(gmdRef), kgBatida: num(kgBatida) ?? 0, obs, config: config ?? null, veDinheiro,
  }, hoje);

  if (sumiu) return (<><Topo titulo="Fórmula" voltar /><main><p>Fórmula não encontrada. Se foi apagada, veja na <Link to="/lixeira">Lixeira</Link>.</p></main></>);
  return (
    <>
      <Topo titulo={editando ? nome || 'Fórmula' : 'Nova fórmula'} voltar />
      <main>
        <AvisoNutricao />
        <CampoTexto rotulo="Nome da fórmula" valor={nome} aoMudar={setNome} nome="formulaNome" />
        <div className="campo" data-testid="faseFormula"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Fase do gado</span>
          <Opcoes tres valor={fase as FaseFormula} aoMudar={trocarFase} opcoes={LISTA_FASES_FORMULA.map((f) => ({ valor: f, rotulo: FASES_FORMULA[f].curto, dica: FASES_FORMULA[f].descricao }))} />
          <small className="mudo">{fase ? 'Os níveis de garantia, as sugestões e a escala seguem esta fase.' : 'Escolha para o app usar os níveis de garantia certos da fase.'}</small>
        </div>
        <CampoEscolha rotulo="Tipo" nome="tipo" valor={tipo} aoMudar={(v) => trocarTipo(v as TipoFormula)} dica={perfil.descricao}>
          {tiposDaTela.map((t) => <option key={t} value={t}>{TIPOS[t].nome}</option>)}
          {!tiposDaTela.includes(tipo) && <option value={tipo}>{TIPOS[tipo].nome}</option>}
        </CampoEscolha>
        <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Montar em</span>
          <Opcoes valor={unidade} aoMudar={setUnidade} opcoes={[{ valor: 'kg', rotulo: 'kg', dica: 'ex.: 575 kg de milho' }, { valor: 'pct', rotulo: '%', dica: 'precisa fechar 100%' }]} />
        </div>

        <div className="cartao">
          <div className="linha-lote" style={{ marginBottom: 8 }}><b>Ingredientes</b>{somaPct != null && <span className={Math.abs(somaPct - 100) > 0.05 ? 'etiqueta ruim' : 'etiqueta'}>{br(somaPct)}%</span>}</div>
          {linhas.map((l, i) => {
            const inc = r.inclusao.find((x) => x.ingredienteId === l.ingredienteId);
            return (
              <div key={i} className="linha-ingrediente">
                <Escolha aria-label={`Ingrediente ${i + 1}`} rotuloVoz={`ingrediente ${i + 1}`} valor={l.ingredienteId} aoMudar={(v) => setLinha(i, 'ingredienteId', Number(v))} style={{ fontSize: 16 }}>
                  <option value={0}>Escolha…</option>
                  {ingsOrdenados.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
                </Escolha>
                <button className="remover" aria-label="Remover ingrediente" onClick={() => setLinhas((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [{ ingredienteId: 0, qtd: '' }]))}>×</button>
                {mudaPreco && l.ingredienteId > 0 ? (
                  <div style={{ gridColumn: '1 / -1', display: 'grid', gap: 6 }}>
                    <Entrada voz="numero" aria-label={`Quantidade ${i + 1}`} rotuloVoz={`quantidade ${i + 1}`} valor={l.qtd} placeholder={unidade === 'kg' ? 'kg' : '%'} unidade={unidade === 'kg' ? 'kg' : '%'} aoMudar={(v) => setLinha(i, 'qtd', v)} />
                    <Entrada voz="numero" aria-label={`Preço do kg ${i + 1}`} rotuloVoz={`preço do kg ${i + 1}`} unidade="R$/kg" placeholder="R$/kg"
                      valor={precos[l.ingredienteId] ?? campo(ingredientes?.find((g) => g.id === l.ingredienteId)?.preco ?? 0, 4)}
                      aoMudar={(v) => setPrecos((p) => ({ ...p, [l.ingredienteId]: v }))} />
                  </div>
                ) : (
                  <Entrada voz="numero" aria-label={`Quantidade ${i + 1}`} rotuloVoz={`quantidade ${i + 1}`} valor={l.qtd} placeholder={unidade === 'kg' ? 'kg' : '%'} unidade={unidade === 'kg' ? 'kg' : '%'} aoMudar={(v) => setLinha(i, 'qtd', v)} />
                )}
                {(unidade === 'kg' && inc) || (mudaPreco && precoMudou(l.ingredienteId)) ? (
                  <small className="mudo">{unidade === 'kg' && inc ? `${br(inc.pct, 1)}% da mistura` : ''}{unidade === 'kg' && inc && mudaPreco && precoMudou(l.ingredienteId) ? ' · ' : ''}
                    {mudaPreco && precoMudou(l.ingredienteId) ? <b style={{ color: 'var(--aviso)' }}>preço novo (era {rs(ingredientes?.find((g) => g.id === l.ingredienteId)?.preco, 2)}/kg)</b> : null}</small>
                ) : null}
              </div>
            );
          })}
          <button className="btn sec pequeno" onClick={() => setLinhas((ls) => [...ls, { ingredienteId: 0, qtd: '' }])}>+ Ingrediente</button>
          {/* Núcleo e sal mineral não vêm prontos (cada fabricante tem o seu): enquanto não houver nenhum, diz onde cadastrar.
              Sem link de propósito: sair daqui perde a fórmula que ainda não foi salva. */}
          {podeMudar && ingredientes && !temNucleoOuSalMineral(ingredientes) && (
            <p className="mudo" style={{ fontSize: 14 }} data-testid="dicaNucleoFormula">Não achou o seu <b>núcleo ou sal mineral</b>? Eles não vêm prontos, porque cada fabricante tem o seu.
              Salve a fórmula, cadastre o seu em <b>Ingredientes › + Novo ingrediente</b> e depois abra a fórmula de novo para pôr ele.</p>
          )}
          {mudaPreco && <p className="mudo" style={{ fontSize: 14, marginBottom: 0 }}>Do lado da quantidade vai o <b>preço do kg</b> de cada insumo. Pagou diferente? Mude ali: o custo da ração já refaz a conta e, ao salvar, o preço novo fica no insumo (vale para as outras fórmulas também).</p>}
        </div>

        <h2>Resultado</h2>
        <p className="mudo" style={{ fontSize: 15 }}>
          Embaixo de cada número está a <b>faixa adequada</b> para {perfil.nome.split(' (')[0]}{fase ? <> na fase <b>{FASES_FORMULA[fase].curto}</b></> : ''}{perfil.base === 'mn' && tipo !== 'outro' ? ` com consumo de ${br(consumoFrac * 100, 3)}% do peso vivo` : ''}.
          {perfil.base === 'mn' && tipo !== 'outro' ? ' Mudou o consumo, a faixa dos minerais muda junto.' : ''}
        </p>
        <GradeNutrientes avaliacao={nutrientes} extra={veDinheiro && (
          <div className="indicador"><div className="rotulo">Custo</div><div className="valor" data-testid="custoKg">{rs(custoKg, 3)}<small>/kg</small></div>
            {maoKg > 0 && <div className="mudo" style={{ fontSize: 13 }} data-testid="custoDetalhe">insumos {rs(r.custoKg, 3)} + mão de obra {rs(maoKg, 3)}</div>}</div>
        )} />
        <p className="mudo" style={{ marginTop: 8 }}>
          {perfil.base === 'ms' ? `Na matéria seca. Na matéria natural: PB ${fmtNum(r.mn.pb)}%, NDT ${fmtNum(r.mn.ndt)}%. MS da dieta ${fmtNum(r.mn.ms)}%.` : `Na matéria natural. Na matéria seca: PB ${fmtNum(r.ms.pb)}%, NDT ${fmtNum(r.ms.ndt)}%.`}
          {r.ureiaPct > 0 ? ` Ureia: ${fmtNum(r.ureiaPct)}%.` : ''}
        </p>
        <div style={{ marginTop: 10 }}>
          {alertas.map((a, i) => (
            <div key={i} className={`alerta ${a.nivel}`}>
              <span className="ic">{a.nivel === 'ruim' ? '⚠️' : a.nivel === 'atencao' ? '🔔' : '✅'}</span>
              <div><b>{a.texto}</b>{a.risco}</div>
            </div>
          ))}
          <p className="mudo" style={{ fontSize: 14 }}>
            Faixas de referência: PB, NDT e Ca:P de mercado; Ca, P, cobre e manganês pela exigência do NASEM 2016 e do BR-CORTE, descontando o que o pasto costuma dar (Embrapa);
            fibra pelos rótulos comuns. Confirme com o seu nutricionista.
          </p>
        </div>

        {podeMudar && (
          <SugestoesFormula itens={itens} ingredientes={ings} tipo={tipo} fase={faseOk} consumoPctPV={consumoFrac}
            unidade={unidade} veDinheiro={veDinheiro} aoAplicar={(novas) => setLinhas(novas.map((n) => ({ ingredienteId: n.ingredienteId, qtd: campo(n.qtd, unidade === 'kg' ? 1 : 2) })))} />
        )}

        <h2>Consumo e custo</h2>
        <CampoNumero rotulo="Consumo" valor={consumo} aoMudar={setConsumo} unidade="% PV" nome="consumo" dica="Em % do peso vivo por dia. Ex.: 0,1 para proteinado, 0,3 para proteico energético." />
        <div className="cartao">
          <div className="grade">
            <CampoNumero rotulo={fase === 'cria' && tipo !== 'creep' ? 'Peso da vaca' : 'Peso do animal'} valor={pesoRef} aoMudar={setPesoRef} unidade="kg" pesoVivo />
            <CampoNumero rotulo="GMD esperado" valor={gmdRef} aoMudar={setGmdRef} unidade="kg/d" />
          </div>
          <div className="grade">
            <div><div className="mudo">Consumo por cabeça</div><b>{fmtNum(kgDia, 3)} kg/dia</b></div>
            {veDinheiro && <>
            <div><div className="mudo">Diária por cabeça</div><b data-testid="diaria">{rs(diaria)}</b></div>
            <div><div className="mudo">Custo da @ produzida (só nutrição)</div><b data-testid="custoArroba">{rs(custoArroba)}</b>
              {terminacao && <div className="mudo" style={{ fontSize: 13 }}>pelo rendimento de {fmtNum((config?.rendimento ?? 0.5) * 100, 1)}% das Configurações</div>}</div>
            <div><div className="mudo">Preço da @ ({rs(config?.precoArroba, 0)})</div>
              <b style={{ color: custoArroba != null && config && custoArroba > config.precoArroba ? 'var(--alerta)' : 'var(--ok)' }}>
                {custoArroba == null || !config ? '—' : custoArroba > config.precoArroba ? 'Nutrição custa mais que a @' : `Sobra ${rs(config.precoArroba - custoArroba)} por @`}
              </b>
            </div>
            </>}
          </div>
        </div>

        {terminacao && (
          <div className="cartao" data-testid="desempenho">
            <h3 style={{ marginTop: 0 }}>Rendimento de ganho e eficiência biológica</h3>
            <div className="grade">
              <CampoNumero rotulo="Rendimento do ganho" valor={rg} aoMudar={(v) => { setRg(v); setRgMexido(true); }} unidade="%" nome="rendimentoGanho"
                dica={`Quanto do peso ganho vira carcaça. Comum ${tipo === 'confinamento' ? '58% a 65% no confinamento' : '54% a 60% na TIP'}.`} />
              <div><div className="mudo">Ganho de peso esperado</div><b>{fmtNum(num(gmdRef), 3)} kg/dia</b><div className="mudo" style={{ fontSize: 13 }}>o GMD de cima</div></div>
            </div>
            {desempenho ? (
              <div className="grade" style={{ marginTop: 8 }}>
                <div><div className="mudo">Ganho de carcaça</div><b data-testid="ganhoCarcaca">{fmtNum(desempenho.ganhoCarcacaKg, 3)} kg/dia</b></div>
                <div><div className="mudo">@ produzidas por cabeça</div><b data-testid="arrobasMes">{fmtNum(desempenho.arrobasMes, 2)} @ por mês</b></div>
                <div><div className="mudo">Eficiência biológica</div><b data-testid="eficienciaBiologica">{fmtNum(desempenho.eficienciaBiologica, 0)} kg de MS por @</b>
                  <div className="mudo" style={{ fontSize: 13 }}>= {fmtNum(desempenho.kgProdutoPorArroba, 0)} kg da {tipo === 'confinamento' ? 'dieta' : 'ração'} por @{tipo === 'confinamento' ? ` · comum ${EB_REFERENCIA_CONFINAMENTO.min} a ${EB_REFERENCIA_CONFINAMENTO.max}` : ''}</div></div>
                {veDinheiro && <div><div className="mudo">Custo da @ pelo rendimento do ganho</div><b data-testid="custoArrobaRg">{rs(custoArrobaRg)}</b><div className="mudo" style={{ fontSize: 13 }}>só nutrição</div></div>}
              </div>
            ) : <p className="mudo" style={{ marginBottom: 0 }}>Ponha os ingredientes, o peso e o GMD esperado para ver a conta.</p>}
            <p className="mudo" style={{ fontSize: 14, marginBottom: 0 }}>
              Eficiência biológica é quanto de comida (matéria seca) o animal precisa para fazer 1 @ de carcaça: <b>quanto menor, melhor</b>.
              {tipo === 'confinamento' ? '' : ' Na TIP conta só o que vai no cocho; o capim não entra.'}
            </p>
          </div>
        )}

        <EscalaDaFormula tipo={tipo} fase={faseOk} consumoPctPV={consumoFrac} ureiaPct={r.ureiaPct} custoKg={custoKg} veDinheiro={veDinheiro}
          peso={num(pesoRef) ?? 0} gmd={num(gmdRef) ?? 0} cabecas={cabecas} setCabecas={setCabecas} dias={diasEscala} setDias={setDiasEscala}
          aoEscolherLote={(peso, cab) => { setPesoRef(campo(peso, 0)); setCabecas(String(cab)); }} />

        <h2>Batida</h2>
        <div className="campo">
          <Opcoes valor={modo} aoMudar={setModo} opcoes={[
            { valor: 'batida', rotulo: 'Bato antes', dica: 'mistura vai para o estoque' },
            { valor: 'direto', rotulo: 'Mistura no trato', dica: 'desconta os ingredientes' },
          ]} />
        </div>
        {veDinheiro && (
          <CampoNumero rotulo="Mão de obra para bater (opcional)" valor={maoTon} aoMudar={setMaoTon} unidade="R$/t" nome="maoDeObraTon"
            dica="Paga alguém para bater a ração? Ponha quanto paga por tonelada (1.000 kg). Entra no custo do kg. Se é o pessoal da fazenda, deixe em branco." />
        )}
        <CampoNumero rotulo="Calcular uma batida de" valor={kgBatida} aoMudar={setKgBatida} unidade="kg" />
        {r.totalKg > 0 && (
          <div className="cartao rolagem">
            <table className="tab">
              <thead><tr><th>Ingrediente</th><th className="n">kg</th>{veDinheiro && <th className="n">R$</th>}</tr></thead>
              <tbody>
                {batida(r, num(kgBatida) ?? 0).map((b) => {
                  const g = ings.find((x) => x.id === b.ingredienteId);
                  return <tr key={b.ingredienteId}><td>{g?.nome ?? '?'}</td><td className="n">{br(b.kg, 1)}</td>{veDinheiro && <td className="n">{rs(b.kg * (g?.preco ?? 0))}</td>}</tr>;
                })}
                {veDinheiro && maoKg > 0 && <tr><td>Mão de obra para bater</td><td className="n" /><td className="n">{rs((num(kgBatida) ?? 0) * maoKg)}</td></tr>}
                <tr><td><b>Total</b></td><td className="n"><b>{br(num(kgBatida) ?? 0, 1)}</b></td>{veDinheiro && <td className="n"><b>{rs((num(kgBatida) ?? 0) * custoKg)}</b></td>}</tr>
              </tbody>
            </table>
          </div>
        )}

        <CampoTexto rotulo="Observações" valor={obs} aoMudar={setObs} nome="formulaObs" multilinha />
        <BotaoPdf pronto={r.totalKg > 0 && itens.some((i) => i.qtd > 0)} gerar={relatorio} sobre="desta fórmula" />
        <BotaoGravar className="btn largo" aoGravar={salvar}>Salvar fórmula</BotaoGravar>
        {editando && (
          <div className="botoes">
            <BotaoGravar className="btn sec pequeno" aoGravar={duplicar}>Duplicar</BotaoGravar>
            <button className="btn perigo pequeno" onClick={apagar}>Apagar</button>
          </div>
        )}
      </main>
    </>
  );
}
