// Telas do Pasto: os módulos com a lotação (UA/ha), a situação de cada piquete (ocupado, descansando, pronto),
// o NDVI do satélite e os avisos; a ficha do piquete; e "Mudar o gado de piquete" com foto e áudio do capim.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, excluirPiquetes, pontosDoLote, type Modulo, type Ndvi, type Ocupacao, type Piquete } from '../db';
import { diasEntre, fmtData, fmtNum, hojeISO, pesoEstimado } from '../calc';
import {
  alvosPiquete, analisarNdvi, atualizarPiquete, CAPINS, dicaAreaPiquete, excluirOcupacao, lerOcupacoes, mudarDePiquete, ocupantesAtuais, pressaoPastejo,
  resumoPasto, usoDaArea, type EstadoPiquete, type MidiaNova, type ResumoModulo, type TipoOcupante,
} from '../pasto';
import { ErroValidacao } from '../validar';
import { AreaDoModulo, PassouDaArea } from '../components/AreaModulo';
import { aceitarPonto, areaHa, limparContorno, type Ponto } from '../pastoGeo';
import { lerMapa, mesmoNome, type AreaMapa } from '../importarMapa';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, CampoTexto, Indicador, num, Topo, useAviso, useOnline } from '../components/ui';
import { CapturaMidias, VerMidias } from '../components/Midias';
import { ATRIBUICAO, enquadrar } from '../mapaSatelite';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { atualizarNdvi, fotoSatelite, nuvemConfigurada } from '../nuvem/cliente';
import { sincronizarAgora, useEstadoNuvem, usePapel } from '../nuvem/useNuvem';
import { idDaRota } from '../navegacao';
import { mensagemDeErro } from '../erros';
import { FiltroFazenda, PorFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

const SITUACAO: Record<EstadoPiquete['situacao'], { nome: string; classe: string }> = {
  ocupado: { nome: 'Com gado', classe: 'atencao' },
  descansando: { nome: 'Descansando', classe: '' },
  pronto: { nome: 'Pronto para entrar', classe: 'bom' },
  sem_uso: { nome: 'Sem registro', classe: '' },
};
const SETA = { subindo: '↗', estavel: '→', caindo: '↘' } as const;
const corLotacao = (n: string) => (n === 'alta' ? 'ruim' : n === 'atencao' ? 'atencao' : n === 'ok' ? 'bom' : '');

function Avisos({ lista }: { lista: { nivel: string; titulo: string; texto: string }[] }) {
  return (
    <>
      {lista.map((a, i) => (
        <div key={i} className={`alerta ${a.nivel}`}>
          <span className="ic">{a.nivel === 'ruim' ? '⚠️' : a.nivel === 'atencao' ? '🔔' : '✅'}</span>
          <div><b>{a.titulo}</b>{a.texto}</div>
        </div>
      ))}
    </>
  );
}

/** O que dizer depois de consultar o satélite. */
export function mensagemSatelite(r: { piquetes: number; leituras: number; falhas?: number; motivo?: string }): string {
  const s = (n: number) => (n === 1 ? '' : 's');
  if (!r.piquetes && r.falhas) return `O satélite não respondeu para ${r.falhas} piquete${s(r.falhas)}${r.motivo ? ` (${r.motivo})` : ''}. Tente de novo mais tarde.`;
  if (!r.piquetes) return 'Nenhum piquete com contorno na nuvem ainda. Espere o celular sincronizar e tente de novo.';
  if (!r.leituras) return `Satélite consultado (${r.piquetes} piquete${s(r.piquetes)}), mas não há imagem nova sem nuvem. O satélite passa a cada ~5 dias.`;
  return `Satélite consultado: ${r.leituras} leitura${s(r.leituras)} nova${s(r.leituras)}. O gráfico aparece logo abaixo, em Satélite (NDVI).`;
}

// ---------------------------------------------------------------- lista do pasto

export function Pasto() {
  const { ativa, varias } = useFazendaAtiva();
  const resumo = useLiveQuery(() => resumoPasto(), [])?.filter((r) => !ativa || r.modulo.propriedadeId === ativa);
  const papel = usePapel();
  const est = useEstadoNuvem();
  const online = useOnline();
  const aviso = useAviso();
  const [buscando, setBuscando] = useState(false);
  const podeSatelite = !!est?.fazenda && (papel === 'dono' || papel === 'gerente') && nuvemConfigurada();
  const podeCadastrar = papel !== undefined && papel !== 'vaqueiro' && papel !== 'consultor';
  const semContorno = resumo?.reduce((s, r) => s + r.estados.filter((e) => (e.piquete.contorno?.length ?? 0) < 3).length, 0);
  const secaoNdvi = useRef<HTMLHeadingElement>(null);

  const satelite = async () => {
    if (!est?.fazenda) return;
    setBuscando(true);
    try {
      const r = await atualizarNdvi(est.fazenda.id);
      aviso(mensagemSatelite(r), !r.piquetes && !!r.falhas);
      if (r.leituras) sincronizarAgora().catch(() => {});
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setBuscando(false); }
  };

  return (
    <>
      <Topo titulo="Pasto" />
      <main>
        <FiltroFazenda />
        {resumo?.length === 0 && (
          <div className="dica">Cadastre os módulos e os piquetes em <Link to="/fazenda">Fazenda</Link> (ou importe o mapa do Google Earth inteiro por lá). Depois, mude o gado de piquete por aqui.</div>
        )}
        {resumo && resumo.length > 0 && (
          <div className="botoes">
            {papel !== 'consultor' && <Link to="/pasto/mover" className="btn" data-testid="moverGado">🐂 Mudar o gado de piquete</Link>}
            <Link to="/pasto/mapa" className="btn sec" data-testid="verMapa">🗺️ Pasto no mapa</Link>
            <button type="button" className="btn sec" data-testid="verNdvi" onClick={() => secaoNdvi.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>🛰️ Ver NDVI</button>
          </div>
        )}
        <PorFazenda itens={resumo ?? []} fazendaDe={(r) => r.modulo.propriedadeId} cabecas={(r) => r.estados.reduce((s, e) => s + (e.ocupante?.cabecas ?? 0), 0)}>{(r) => <CartaoModulo key={r.modulo.id} r={r} />}</PorFazenda>
        {podeCadastrar && !!resumo?.length && <Link to="/fazenda" className="btn sec largo" data-testid="cadastrarPiquete">➕ Cadastrar módulo ou piquete</Link>}
        <h2 ref={secaoNdvi}>Satélite (NDVI)</h2>
        {podeSatelite && (
          <button className="btn sec largo" disabled={buscando || !online} onClick={satelite}>{buscando ? 'Consultando o satélite…' : '🛰️ Atualizar o satélite agora'}</button>
        )}
        {resumo?.map((r) => <NdviModulo key={r.modulo.id} r={r} fazenda={varias && !ativa} />)}
        {!!semContorno && <div className="dica">{semContorno} piquete(s) sem contorno. Abra o piquete e grave o contorno andando em volta com o GPS ou importe o arquivo (KML do Google Earth).</div>}
        <p className="mudo">
          O NDVI mede o verde do capim pela foto do satélite Sentinel-2 (a cada ~5 dias, sem nuvem): perto de 0,8 é capim fechado e verde; abaixo de 0,35
          (faixa vermelha) é pasto rapado ou solo aparecendo. O app compara cada piquete com ele mesmo e com os vizinhos e avisa quando o verde cai.
        </p>
      </main>
    </>
  );
}

// Mesmas faixas do gráfico (FAIXAS): fraco < 0,35 ≤ médio < 0,6 ≤ bom.
const nivelNdvi = (v: number) => (v < 0.35 ? { nome: 'Fraco', classe: 'ruim' } : v < 0.6 ? { nome: 'Médio', classe: 'atencao' } : { nome: 'Bom', classe: 'bom' });

/** NDVI de todos os piquetes do módulo, cada um com o gráfico, sem precisar abrir o piquete. */
function NdviModulo({ r, fazenda }: { r: ResumoModulo; fazenda: boolean }) {
  const { nome } = useFazendaAtiva();
  const series = useLiveQuery(() => db.ndvi.where('piqueteId').anyOf(r.estados.map((e) => e.piquete.id!)).toArray(), [r.estados.map((e) => e.piquete.id).join(',')]);
  const com = r.estados.filter((e) => r.ndvi.get(e.piquete.id!)?.atual);
  if (!com.length) return null;
  return (
    <div className="cartao" data-testid="ndviModulo">
      <h3>{r.modulo.nome}{fazenda && <span className="mudo"> · {nome(r.modulo.propriedadeId)}</span>}</h3>
      {com.map((e) => {
        const a = r.ndvi.get(e.piquete.id!)!;
        const n = nivelNdvi(a.atual!.ndvi);
        return (
          <div key={e.piquete.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--borda)' }}>
            <div className="linha-lote">
              <span><b>{e.piquete.nome}</b> <span className={`etiqueta ${n.classe}`}>{n.nome}</span></span>
              <span><b style={{ fontSize: '1.2em' }}>{fmtNum(a.atual!.ndvi, 2)}</b> {a.tendencia ? SETA[a.tendencia] : ''} <span className="mudo">{fmtData(a.atual!.data).slice(0, 5)}</span></span>
            </div>
            <PainelNdvi p={e.piquete} serie={(series ?? []).filter((x) => x.piqueteId === e.piquete.id)} />
            <Link to={`/pasto/piquete/${e.piquete.id}`} className="mudo">Abrir o piquete ›</Link>
          </div>
        );
      })}
    </div>
  );
}

function CartaoModulo({ r }: { r: ResumoModulo }) {
  const { modulo: m, lotacao: l } = r;
  const rot = m.sistema !== 'continuo';
  const nav = useNavigate();
  const papel = usePapel();
  const podeEditar = papel !== 'vaqueiro' && papel !== 'consultor';
  return (
    <div className="cartao" data-testid="moduloPasto">
      <div className="linha-lote"><h3>{m.nome}</h3><span className="mudo">{rot ? 'Rotacionado' : 'Contínuo'}</span></div>
      <div className="grade">
        <Indicador rotulo="Lotação" valor={<>{fmtNum(l.uaHa, 2)} <small>UA/ha</small></>} sub={l.capacidade ? `Aguenta ${fmtNum(l.capacidade, 2)} UA/ha` : 'Sem capacidade gravada'} />
        <Indicador rotulo="Piquetes" valor={r.estados.length} sub={`${r.estados.filter((e) => e.situacao === 'ocupado').length} com gado`} />
      </div>
      <AreaDoModulo uso={usoDaArea(m, r.estados.map((e) => e.piquete))} informar={podeEditar ? () => nav(`/fazenda?modulo=${m.id}`) : undefined} />
      {l.nivel !== 'sem_dados' && <p><span className={`etiqueta ${corLotacao(l.nivel)}`}>{l.nivel === 'alta' ? 'Lotação alta' : l.nivel === 'atencao' ? 'Perto do limite' : 'Lotação boa'}</span>{l.motivo}</p>}
      {rot && r.ideal && <p className="mudo">Com {r.estados.length} piquetes e {m.diasDescanso} dias de descanso, cada piquete deve ficar ocupado no máximo <b>{r.ideal} dias</b>.</p>}
      {rot && r.proximo && (
        <p>Próximo piquete: <b>{r.proximo.piquete.nome}</b>
          {r.proximo.diasDescanso != null ? ` (descansou ${r.proximo.diasDescanso} dias${r.proximo.situacao === 'descansando' && m.diasDescanso ? `; faltam ${m.diasDescanso - r.proximo.diasDescanso} para o descanso planejado` : ''})` : ''}
        </p>
      )}
      {rot && r.rotacao?.frase && <p data-testid="rotacaoModulo"><b>🔄 Rotação:</b> {r.rotacao.frase}</p>}
      {rot && <Link to={`/pasto/mapa?modulo=${m.id}`} className="btn sec pequeno" data-testid="mapaModulo">🗺️ Ver no mapa com a rotação</Link>}
      <Avisos lista={r.alertas} />
      {r.estados.map((e) => {
        const nd = r.ndvi.get(e.piquete.id!);
        // A rotação olha também o satélite: descansado com o verde fraco pede cuidado; verde de volta antes do prazo, quase pronto.
        const acao = r.rotacao?.porPiquete.get(e.piquete.id!)?.acao;
        const sit = acao === 'cuidado' ? { nome: 'Precisa de cuidado', classe: 'atencao' } : acao === 'quase' ? { nome: 'Quase pronto', classe: 'bom' } : SITUACAO[e.situacao];
        return (
          <Link key={e.piquete.id} to={`/pasto/piquete/${e.piquete.id}`} className="linha-lote" style={{ padding: '10px 0', borderBottom: '1px solid var(--borda)', textDecoration: 'none', color: 'inherit' }}>
            <span>
              <b>{e.piquete.nome}</b> <span className={`etiqueta ${sit.classe}`}>{sit.nome}</span>
              <br />
              <span className="mudo">
                {e.situacao === 'ocupado' && `${e.ocupante?.nome ?? ''}${e.diasOcupado != null ? ` · ${e.diasOcupado} dias` : ''}${e.uaHa != null ? ` · ${fmtNum(e.uaHa, 1)} UA/ha` : ''}`}
                {(e.situacao === 'descansando' || e.situacao === 'pronto') && `${e.diasDescanso} dias de descanso${m.diasDescanso ? ` de ${m.diasDescanso}` : ''}`}
                {e.piquete.areaHa ? ` · ${fmtNum(e.piquete.areaHa, 1)} ha` : ''}
              </span>
            </span>
            <span className="mudo" title="NDVI do satélite">{nd?.atual ? `🛰️ ${fmtNum(nd.atual.ndvi, 2)} ${nd.tendencia ? SETA[nd.tendencia] : ''}` : ''}</span>
          </Link>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- ficha do piquete

export function PiqueteDetalhe() {
  const { id } = useParams();
  const pid = idDaRota(id);
  const apagarComDesfazer = useApagar();
  const papel = usePapel();
  const podeEditar = papel !== 'vaqueiro' && papel !== 'consultor';
  const dados = useLiveQuery(async () => {
    const p = await db.piquetes.get(pid);
    if (!p) return null;
    const modulo = await db.modulos.get(p.moduloId);
    const irmaos = await db.piquetes.where('moduloId').equals(p.moduloId).toArray();
    const ocs = (await lerOcupacoes(hojeISO(), pid)).sort((a, b) => (a.entrada < b.entrada ? 1 : -1));
    const ndvi = await db.ndvi.where('piqueteId').anyOf(irmaos.map((x) => x.id!)).toArray();
    const lotes = await db.lotes.toArray();
    const grupos = db.tables.some((t) => t.name === 'grupos') ? ((await db.table('grupos').toArray()) as { id: number; nome: string }[]) : [];
    const ocupante = (await ocupantesAtuais()).find((o) => o.piqueteId === pid);
    return { p, modulo, irmaos, ocs, ndvi, lotes, grupos, ocupante };
  }, [pid]);
  const [editar, setEditar] = useState(false);

  if (dados === undefined) return <Topo titulo="Piquete" />;
  if (dados === null) return (<><Topo titulo="Piquete" /><main><p>Piquete não encontrado.</p></main></>);
  const { p, modulo, irmaos, ocs, ndvi, lotes, grupos, ocupante } = dados;
  const nomeDe = (o: Pick<Ocupacao, 'tipo' | 'ocupanteId'>) => (o.tipo === 'lote' ? lotes.find((l) => l.id === o.ocupanteId)?.nome : grupos.find((g) => g.id === o.ocupanteId)?.nome) ?? '—';
  const hoje = hojeISO();
  const aberta = ocs.find((o) => !o.saida);
  const ultimaSaida = ocs.find((o) => o.saida);
  const alvos = alvosPiquete(p);
  const serie = (pq: number) => ndvi.filter((n) => n.piqueteId === pq);
  const estado = { situacao: (ocupante ? 'ocupado' : 'descansando') as EstadoPiquete['situacao'], diasDescanso: ultimaSaida?.saida ? diasEntre(ultimaSaida.saida, hoje) : undefined };
  const an = analisarNdvi(p.nome, serie(pid), irmaos.filter((x) => x.id !== pid).map((x) => serie(x.id!)), estado);
  const dias = aberta ? diasEntre(aberta.entrada, hoje) : null;
  const pp = aberta && aberta.massaEntrada && p.areaHa && aberta.pesoMedio
    ? pressaoPastejo({ cabecas: aberta.cabecas, pesoMedio: aberta.pesoMedio, massaKgMsHa: aberta.massaEntrada, areaHa: p.areaHa, dias: modulo?.diasOcupacao ?? Math.max(1, dias ?? 1) })
    : null;

  const apagarOcupacao = async (o: Ocupacao) => {
    if (!window.confirm(`Apagar o registro de ${nomeDe(o)} de ${fmtData(o.entrada)}? Os animais não mudam de lugar. ${VAI_PARA_LIXEIRA}`)) return;
    await apagarComDesfazer(() => excluirOcupacao(o.id!), 'Registro apagado.');
  };

  return (
    <>
      <Topo titulo={p.nome} />
      <main>
        <p className="mudo">{modulo?.nome}{p.capim ? ` · ${p.capim}` : ''}{p.areaHa ? ` · ${fmtNum(p.areaHa, 2)} ha` : ' · sem área'}</p>
        <div className="grade">
          <Indicador rotulo="Agora" valor={ocupante ? ocupante.nome ?? 'Com gado' : 'Vazio'} sub={ocupante ? `${ocupante.cabecas} cab${dias != null ? ` · ${dias} dias` : ''}` : ultimaSaida?.saida ? `Descansando há ${diasEntre(ultimaSaida.saida, hoje)} dias` : undefined} />
          <Indicador rotulo="Lotação" valor={<>{ocupante && p.areaHa ? fmtNum(((ocupante.pesoMedio ?? 0) * ocupante.cabecas) / 450 / p.areaHa, 2) : '0'} <small>UA/ha</small></>} />
          <Indicador rotulo="Altura para entrar / sair" valor={<>{alvos.entrada ?? '—'} / {alvos.saida ?? '—'} <small>cm</small></>} sub={alvos.deReferencia ? 'Referência do capim' : undefined} />
          <Indicador rotulo="Satélite (NDVI)" valor={an.atual ? <>{fmtNum(an.atual.ndvi, 2)} {an.tendencia ? SETA[an.tendencia] : ''}</> : '—'} sub={an.atual ? fmtData(an.atual.data) : 'Sem leitura'} />
        </div>
        {pp && (
          <p>
            Na entrada: pressão de pastejo de <b>{fmtNum(pp.pressao, 2)} kg de animal por kg de capim</b>
            {pp.oferta != null && <> e oferta de <b>{fmtNum(pp.oferta, 1)} kg de capim por 100 kg de animal por dia</b> <span className={`etiqueta ${pp.nivel === 'sobra' ? 'atencao' : pp.nivel ?? ''}`}>{pp.nivel === 'ruim' ? 'Pouco capim' : pp.nivel === 'atencao' ? 'Apertado' : pp.nivel === 'sobra' ? 'Sobra capim: cabe mais animal' : 'Bom'}</span></>}
            <span className="mudo"> (estimativa pela altura do capim)</span>
          </p>
        )}
        <Avisos lista={an.alertas} />
        {papel !== 'consultor' && (
          <div className="botoes">
            {ocupante
              ? <Link className="btn" to={`/pasto/mover?de=${ocupante.tipo}:${ocupante.id}`}>Tirar ou mudar o gado</Link>
              : <Link className="btn" to={`/pasto/mover?para=${pid}`}>Colocar gado aqui</Link>}
          </div>
        )}

        <h2>Satélite</h2>
        <PainelNdvi p={p} serie={serie(pid)} />
        {podeEditar && <Contorno p={p} />}
        {!podeEditar && !p.contorno?.length && <p className="mudo">Sem contorno: peça ao dono ou ao gerente para gravar.</p>}

        <h2>Entradas e saídas</h2>
        {ocs.length === 0 && <p className="mudo">Nenhum registro ainda.</p>}
        {ocs.map((o) => (
          <div key={o.id} className="cartao">
            <div className="linha-lote"><b>{nomeDe(o)}</b><span className="mudo">{o.cabecas} cab{o.pesoMedio ? ` · ${fmtNum(o.pesoMedio, 0)} kg` : ''}</span></div>
            <p><b>Entrou</b> em {fmtData(o.entrada)}{o.alturaEntrada ? ` com capim de ${o.alturaEntrada} cm` : ''}{o.massaEntrada ? ` (~${fmtNum(o.massaEntrada, 0)} kg MS/ha)` : ''}.</p>
            {o.notaEntrada && <p className="mudo">{o.notaEntrada}</p>}
            <VerMidias midias={o.midiasEntrada} />
            {o.saida ? (
              <>
                <p><b>Saiu</b> em {fmtData(o.saida)} ({diasEntre(o.entrada, o.saida)} dias){o.alturaSaida ? ` com capim de ${o.alturaSaida} cm` : ''}.
                  {o.alturaSaida != null && alvos.saida != null && o.alturaSaida < alvos.saida * 0.8 && <span className="etiqueta ruim">Saiu rapado</span>}
                </p>
                {o.notaSaida && <p className="mudo">{o.notaSaida}</p>}
                <VerMidias midias={o.midiasSaida} />
              </>
            ) : <p><span className="etiqueta atencao">Ainda no piquete</span></p>}
            {podeEditar && <button className="btn perigo pequeno" onClick={() => apagarOcupacao(o)}>Apagar registro</button>}
          </div>
        ))}

        {podeEditar && (editar ? <EditarPiquete p={p} modulo={modulo} irmaos={irmaos} fechar={() => setEditar(false)} /> : <button className="btn sec largo" onClick={() => setEditar(true)}>Editar piquete</button>)}
      </main>
    </>
  );
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const FAIXAS = [
  { de: 0.6, ate: 1, nome: 'Bom', cor: 'var(--verde)', fundo: 'rgba(46, 125, 50, 0.16)' },
  { de: 0.35, ate: 0.6, nome: 'Médio', cor: '#b7791f', fundo: 'rgba(214, 158, 46, 0.16)' },
  { de: 0, ate: 0.35, nome: 'Fraco', cor: '#c53030', fundo: 'rgba(197, 48, 48, 0.14)' },
];
const faixaDe = (v: number) => FAIXAS.find((f) => v >= f.de) ?? FAIXAS[2];
const leiturasLimpas = (serie: Ndvi[]) => [...serie].filter((x) => (x.nuvemPct ?? 0) <= 40).sort((a, b) => (a.data < b.data ? -1 : 1));

/** Frase em palavras: como está o capim e para onde vai. */
export function resumoNdvi(serie: { data: string; ndvi: number; nuvemPct?: number }[]): string | null {
  const pts = [...serie].filter((x) => (x.nuvemPct ?? 0) <= 40).sort((a, b) => (a.data < b.data ? -1 : 1));
  const ult = pts[pts.length - 1];
  if (!ult) return null;
  const f = faixaDe(ult.ndvi).nome.toLowerCase();
  const antes = [...pts].reverse().find((x) => diasEntre(x.data, ult.data) >= 25);
  let rumo = '';
  if (antes) {
    const d = ult.ndvi - antes.ndvi;
    const dias = diasEntre(antes.data, ult.data);
    rumo = Math.abs(d) < 0.05 ? ` Está parecido com ${dias} dias atrás.`
      : d > 0 ? ` Está mais verde que ${dias} dias atrás (era ${fmtNum(antes.ndvi, 2)}).`
        : ` Está menos verde que ${dias} dias atrás (era ${fmtNum(antes.ndvi, 2)}).`;
  }
  return `Capim ${f} pelo satélite: ${fmtNum(ult.ndvi, 2)} em ${fmtData(ult.data)}.${rumo}`;
}

/** Gráfico do verde do capim: faixas Fraco/Médio/Bom em palavras e os meses embaixo. */
function GraficoNdvi({ serie }: { serie: Ndvi[] }) {
  const pts = leiturasLimpas(serie).slice(-40);
  if (pts.length < 2) return <p className="mudo">{pts.length ? `Uma leitura até agora: ${fmtNum(pts[0].ndvi, 2)} em ${fmtData(pts[0].data)}.` : 'Sem leituras do satélite ainda.'}</p>;
  const W = 340, H = 150, m = { e: 6, d: 46, t: 6, b: 20 };
  const x0 = Date.parse(pts[0].data), x1 = Date.parse(pts[pts.length - 1].data);
  const sx = (d: string | number) => m.e + (((typeof d === 'number' ? d : Date.parse(d)) - x0) / Math.max(1, x1 - x0)) * (W - m.e - m.d);
  const sy = (v: number) => H - m.b - Math.max(0, Math.min(1, v)) * (H - m.t - m.b);
  const linha = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.data).toFixed(1)},${sy(p.ndvi).toFixed(1)}`).join(' ');
  // começo de cada mês no período
  const meses: { x: number; nome: string }[] = [];
  const d = new Date(x0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  for (; d.getTime() <= x1; d.setUTCMonth(d.getUTCMonth() + 1)) meses.push({ x: sx(d.getTime()), nome: MESES[d.getUTCMonth()] });
  const passo = Math.ceil(meses.length / 6);
  return (
    <svg className="grafico" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Verde do capim pelo satélite ao longo do tempo">
      {FAIXAS.map((f) => (
        <g key={f.nome}>
          <rect x={m.e} y={sy(f.ate)} width={W - m.e - m.d} height={sy(f.de) - sy(f.ate)} fill={f.fundo} />
          <text x={W - m.d + 5} y={(sy(f.de) + sy(f.ate)) / 2 + 4} fontSize="12" fontWeight="700" fill={f.cor}>{f.nome}</text>
        </g>
      ))}
      {meses.filter((_, i) => i % passo === 0).map((mm) => (
        <g key={mm.x}>
          <line x1={mm.x} x2={mm.x} y1={m.t} y2={H - m.b} stroke="var(--borda)" strokeDasharray="2 3" />
          <text x={mm.x} y={H - 5} fontSize="11" textAnchor="middle" fill="var(--texto-2)">{mm.nome}</text>
        </g>
      ))}
      <path d={linha} fill="none" stroke="var(--texto)" strokeWidth={2.5} />
      {pts.map((p) => <circle key={p.data} cx={sx(p.data)} cy={sy(p.ndvi)} r={3.2} fill={faixaDe(p.ndvi).cor} stroke="var(--fundo)" strokeWidth={1} />)}
    </svg>
  );
}

/** Tudo do satélite de um piquete: frase, gráfico, foto e explicação. */
function PainelNdvi({ p, serie }: { p: Piquete; serie: Ndvi[] }) {
  const frase = resumoNdvi(serie);
  return (
    <>
      {frase && <p data-testid="resumoNdvi">{frase}</p>}
      <GraficoNdvi serie={serie} />
      <FotoSatelite p={p} serie={serie} />
    </>
  );
}

/**
 * Satélite do piquete, em três jeitos:
 * - Mapa: foto nítida de satélite (Esri) com o contorno do piquete em cima. Não gasta a cota do Copernicus.
 * - Mapa do verde: a mesma foto nítida com o verde do Sentinel-2 da data escolhida por cima (onde o capim está fraco).
 * - Foto do dia: a foto do Sentinel-2 daquele dia (10 m por quadradinho), para comparar.
 * As datas pulam as passagens com nuvem.
 */
function FotoSatelite({ p, serie }: { p: Piquete; serie: Ndvi[] }) {
  const est = useEstadoNuvem();
  const online = useOnline();
  const datas = leiturasLimpas(serie).filter((x) => (x.nuvemPct ?? 0) <= 5).map((x) => x.data).reverse();
  const [aberta, setAberta] = useState(false);
  const [tipo, setTipo] = useState<'mapa' | 'verde' | 'cor'>('mapa');
  const [i, setI] = useState(0);
  const [url, setUrl] = useState<string>();
  const [estado, setEstado] = useState<'carregando' | 'erro' | 'ok'>('carregando');
  const [erro, setErro] = useState('');
  const data = datas[Math.min(i, datas.length - 1)];
  const fazenda = est?.fazenda?.id;
  const enq = useMemo(() => (p.contorno ? enquadrar(p.contorno) : null), [p.contorno]);
  const sentinel = tipo === 'mapa' ? null : tipo;
  useEffect(() => {
    if (!aberta || !sentinel || !fazenda || !p.gid || !data) return;
    let fim = false, u: string | undefined;
    setEstado('carregando'); setUrl(undefined);
    fotoSatelite(fazenda, p.gid, data, sentinel)
      .then((b) => { if (fim) return; u = URL.createObjectURL(b); setUrl(u); setEstado('ok'); })
      .catch((e) => { if (!fim) { setErro(mensagemDeErro(e)); setEstado('erro'); } });
    return () => { fim = true; if (u) URL.revokeObjectURL(u); };
  }, [aberta, sentinel, fazenda, p.gid, data]);
  if (!enq) return null;
  const podeSentinel = !!datas.length && !!fazenda && !!p.gid && nuvemConfigurada();
  if (!aberta) return <button type="button" className="btn sec largo" data-testid="verFotoSatelite" disabled={!online} onClick={() => setAberta(true)}>🗺️ Ver o piquete no mapa de satélite</button>;
  // retângulo do piquete em lon/lat (a foto do Sentinel cobre exatamente isso)
  const lats = p.contorno!.map((q) => q.lat), lons = p.contorno!.map((q) => q.lon);
  const r = enq.retangulo(Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons));
  const { caixa } = enq;
  return (
    <div className="cartao" data-testid="fotoSatelite" style={{ marginTop: 8 }}>
      <div className="botoes" role="radiogroup" aria-label="Tipo de foto">
        <button type="button" role="radio" aria-checked={tipo === 'mapa'} className={`btn ${tipo === 'mapa' ? '' : 'sec'}`} onClick={() => setTipo('mapa')}>🗺️ Mapa</button>
        {podeSentinel && <button type="button" role="radio" aria-checked={tipo === 'verde'} className={`btn ${tipo === 'verde' ? '' : 'sec'}`} onClick={() => setTipo('verde')}>🌱 Verde</button>}
        {podeSentinel && <button type="button" role="radio" aria-checked={tipo === 'cor'} className={`btn ${tipo === 'cor' ? '' : 'sec'}`} onClick={() => setTipo('cor')}>🛰️ Foto do dia</button>}
      </div>
      <div style={{ margin: '10px 0', borderRadius: 8, overflow: 'hidden', background: '#222' }}>
        <svg viewBox={`${caixa.x} ${caixa.y} ${caixa.w} ${caixa.h}`} style={{ width: '100%', display: 'block' }} role="img"
          aria-label={`${p.nome} no mapa de satélite`}>
          {tipo !== 'cor' && enq.ladrilhos.map((t) => <image key={t.url} href={t.url} x={t.x * 256} y={t.y * 256} width={256} height={256} />)}
          {sentinel && estado === 'ok' && url && <image href={url} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="none" opacity={tipo === 'verde' ? 0.6 : 1} />}
          <path d={enq.contorno} fill="none" stroke="#fff" strokeWidth={caixa.w / 120} strokeLinejoin="round" />
          <path d={enq.contorno} fill="none" stroke="#ffd400" strokeWidth={caixa.w / 240} strokeLinejoin="round" />
        </svg>
      </div>
      {sentinel && estado === 'carregando' && <p className="mudo" style={{ margin: 0 }}>Buscando a foto do satélite…</p>}
      {sentinel && estado === 'erro' && <p className="mudo" style={{ margin: 0 }}>{erro}</p>}
      {tipo === 'mapa' && <p className="mudo" style={{ margin: 0 }}>Foto de satélite nítida da região, com o contorno do piquete em amarelo. Não é do dia de hoje: serve para se localizar.</p>}
      {tipo === 'verde' && (
        <p className="mudo" style={{ margin: 0 }}>
          Verde do capim em {fmtData(data)} por cima do mapa: <b style={{ color: '#c53030' }}>■</b> fraco · <b style={{ color: '#d69e2e' }}>■</b> médio · <b style={{ color: 'var(--verde)' }}>■</b> bom · <b style={{ color: '#999' }}>■</b> nuvem
        </p>
      )}
      {tipo === 'cor' && <p className="mudo" style={{ margin: 0 }}>Foto do satélite Sentinel-2 em {fmtData(data)}. Cada quadradinho tem 10 metros, então serve para comparar datas, não para ver detalhes.</p>}
      <p className="mudo" style={{ fontSize: '0.75em', margin: '4px 0 0' }}>{ATRIBUICAO}{sentinel ? ' · Copernicus Sentinel-2' : ''}</p>
      {sentinel && (
        <div className="linha-lote" style={{ marginTop: 8 }}>
          <button type="button" className="btn sec" disabled={i >= datas.length - 1} onClick={() => setI(i + 1)}>‹ Antes</button>
          <b>{fmtData(data)}</b>
          <button type="button" className="btn sec" disabled={i === 0} onClick={() => setI(i - 1)}>Depois ›</button>
        </div>
      )}
    </div>
  );
}

/** Contorno do piquete: andando em volta com o GPS ou importando o arquivo (KML/GeoJSON). */
function Contorno({ p }: { p: Piquete }) {
  const aviso = useAviso();
  const arquivo = useRef<HTMLInputElement>(null);
  const [trilha, setTrilha] = useState<Ponto[] | null>(null);
  const [precisao, setPrecisao] = useState<number | null>(null);
  const vigia = useRef<number | null>(null);
  useEffect(() => () => { if (vigia.current != null) navigator.geolocation?.clearWatch(vigia.current); }, []);

  const salvar = async (pts: Ponto[]) => {
    const c = limparContorno(pts);
    if (c.length < 3) return aviso('O contorno precisa de pelo menos 3 pontos.', true);
    const ha = areaHa(c);
    const mudarArea = !p.areaHa || window.confirm(`O contorno dá ${fmtNum(ha, 2)} ha. Trocar a área do piquete (${fmtNum(p.areaHa, 2)} ha) por esta?`);
    try {
      if (mudarArea) {
        try {
          await atualizarPiquete(p.id!, { contorno: c, areaHa: Math.round(ha * 100) / 100 });
        } catch (e) {
          if (!(e instanceof ErroValidacao)) throw e;
          // A área do contorno não cabe no módulo: guarda o contorno (o satélite precisa dele) e deixa a área como estava.
          await atualizarPiquete(p.id!, { contorno: c });
          return aviso(`Contorno salvo, mas a área do piquete não mudou: os ${fmtNum(ha, 2)} ha do contorno passam da área do módulo. ${e.message} Confira a área do módulo em Fazenda.`, true);
        }
      } else await atualizarPiquete(p.id!, { contorno: c });
      aviso(`Contorno salvo: ${c.length} pontos, ${fmtNum(ha, 2)} ha.`);
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const comecar = () => {
    if (!navigator.geolocation) return aviso('Este celular não tem GPS disponível para o app.', true);
    setTrilha([]);
    vigia.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPrecisao(pos.coords.accuracy);
        const pt = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setTrilha((t) => (t && aceitarPonto(t, pt, pos.coords.accuracy) ? [...t, pt] : t));
      },
      () => aviso('Não deu para ler o GPS. Libere a localização para o app.', true),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  };
  const terminar = async () => {
    if (vigia.current != null) navigator.geolocation.clearWatch(vigia.current);
    vigia.current = null;
    const t = trilha ?? [];
    setTrilha(null);
    await salvar(t);
  };
  const [escolher, setEscolher] = useState<AreaMapa[] | null>(null);
  const importar = async (f: File | undefined) => {
    if (arquivo.current) arquivo.current.value = '';
    if (!f) return;
    let areas: AreaMapa[];
    try { areas = lerMapa(new Uint8Array(await f.arrayBuffer())); } catch (e) { return aviso(mensagemDeErro(e), true); }
    // Arquivo com o mapa inteiro: usa a área com o mesmo nome do piquete ou pergunta qual é.
    const igual = areas.filter((a) => mesmoNome(a.nome, p.nome));
    if (areas.length === 1 || igual.length === 1) return salvar((igual[0] ?? areas[0]).contorno);
    setEscolher(areas);
  };

  return (
    <div className="cartao">
      <b>Contorno para o satélite</b>
      <p className="mudo">{p.contorno?.length ? `${p.contorno.length} pontos, ${fmtNum(areaHa(p.contorno), 2)} ha.` : 'Ainda sem contorno: o satélite não sabe onde fica este piquete.'}</p>
      {trilha ? (
        <>
          <div className="dica">Ande pela cerca em volta do piquete com o celular na mão. {trilha.length} pontos{precisao != null ? `, GPS com ${Math.round(precisao)} m de precisão` : ''}. Quando voltar ao começo, toque em "Terminar".</div>
          <div className="botoes">
            <button className="btn" onClick={terminar} disabled={trilha.length < 3}>Terminar</button>
            <button className="btn sec" onClick={() => { if (vigia.current != null) navigator.geolocation.clearWatch(vigia.current); vigia.current = null; setTrilha(null); }}>Cancelar</button>
          </div>
        </>
      ) : escolher ? (
        <>
          <div className="dica">Este arquivo tem {escolher.length} áreas. Qual delas é o piquete {p.nome}?</div>
          {escolher.map((a) => (
            <button key={a.chave} type="button" className="btn sec largo" data-testid="escolherArea" onClick={() => { setEscolher(null); salvar(a.contorno); }}>
              {a.nome} · {fmtNum(a.areaHa, 2)} ha
            </button>
          ))}
          <button type="button" className="btn sec" onClick={() => setEscolher(null)}>Voltar</button>
        </>
      ) : (
        <div className="botoes">
          <button className="btn sec" onClick={comecar}>📍 Andar em volta (GPS)</button>
          <button className="btn sec" onClick={() => arquivo.current?.click()}>📄 Importar KML ou KMZ</button>
        </div>
      )}
      <input ref={arquivo} type="file" accept=".kml,.kmz,.geojson,.json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json,application/json" hidden onChange={(e) => importar(e.target.files?.[0])} />
    </div>
  );
}

function EditarPiquete({ p, modulo, irmaos, fechar }: { p: Piquete; modulo?: Modulo; irmaos: Piquete[]; fechar: () => void }) {
  const aviso = useAviso();
  const nav = useNavigate();
  const apagarComDesfazer = useApagar();
  const ref = (v?: number) => (v == null ? '' : String(v).replace('.', ','));
  const [f, setF] = useState({ nome: p.nome, area: ref(p.areaHa), capim: p.capim ?? '', entrada: ref(p.alturaEntrada), saida: ref(p.alturaSaida), kg: ref(p.kgMsCm) });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const alvos = alvosPiquete({ capim: f.capim });
  const uso = usoDaArea(modulo, irmaos, p.id); // sem contar este piquete
  const salvar = async () => {
    if (!f.nome.trim()) return aviso('Dê um nome ao piquete.', true);
    try {
      await atualizarPiquete(p.id!, {
        nome: f.nome.trim(), areaHa: num(f.area) ?? undefined, capim: f.capim.trim() || undefined,
        alturaEntrada: num(f.entrada) ?? undefined, alturaSaida: num(f.saida) ?? undefined, kgMsCm: num(f.kg) ?? undefined,
      });
      aviso('Piquete salvo.');
      fechar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const apagar = async () => {
    if (!window.confirm(`Apagar o piquete "${p.nome}" com o histórico de entradas, saídas e satélite? ${VAI_PARA_LIXEIRA}`)) return;
    if (await apagarComDesfazer(() => excluirPiquetes([p.id!]), `Piquete "${p.nome}" apagado.`)) nav('/pasto', { replace: true });
  };
  return (
    <div className="cartao">
      <h3>Editar piquete</h3>
      <CampoTexto rotulo="Nome" valor={f.nome} aoMudar={set('nome')} nome="pqNome" />
      <div className="grade">
        <CampoNumero rotulo="Área" valor={f.area} aoMudar={set('area')} unidade="ha" nome="pqArea" dica={dicaAreaPiquete(uso)} />
        <CampoTexto rotulo="Capim" valor={f.capim} aoMudar={set('capim')} nome="pqCapim" dica={CAPINS.slice(0, 4).map((c) => c.nome.split(' ')[0]).join(', ') + '...'} />
      </div>
      {(num(f.area) ?? 0) > (p.areaHa ?? 0) && <PassouDaArea uso={uso} area={num(f.area)} />}
      <div className="grade">
        <CampoNumero rotulo="Altura para entrar" valor={f.entrada} aoMudar={set('entrada')} unidade="cm" nome="pqEntrada" dica={alvos.entrada ? `Referência: ${alvos.entrada} cm` : undefined} />
        <CampoNumero rotulo="Altura para sair" valor={f.saida} aoMudar={set('saida')} unidade="cm" nome="pqSaida" dica={alvos.saida ? `Referência: ${alvos.saida} cm` : undefined} />
      </div>
      <CampoNumero rotulo="Capim por cm de altura" valor={f.kg} aoMudar={set('kg')} unidade="kg MS/ha" nome="pqKg" dica={`Usado para estimar a massa de capim pela altura. Referência: ${alvos.kgMsCm}.`} />
      <div className="botoes">
        <BotaoGravar aoGravar={salvar}>Salvar</BotaoGravar>
        <button className="btn sec" onClick={fechar}>Cancelar</button>
        <button className="btn perigo pequeno" onClick={apagar}>Apagar piquete</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- mudar o gado de piquete

export function MoverGado() {
  const [busca] = useSearchParams();
  const nav = useNavigate();
  const aviso = useAviso();
  const dados = useLiveQuery(async () => {
    const [lotes, pes, piquetes, modulos, ocupantes] = await Promise.all([db.lotes.toArray(), db.pesagens.toArray(), db.piquetes.toArray(), db.modulos.toArray(), ocupantesAtuais()]);
    const grupos = db.tables.some((t) => t.name === 'grupos')
      ? ((await db.table('grupos').toArray()) as { id: number; nome: string; propriedadeId: number; encerrado?: boolean; piqueteId?: number | null }[]).filter((g) => !g.encerrado)
      : [];
    return { lotes: lotes.filter((l) => !l.encerrado), pes, piquetes, modulos, ocupantes, grupos };
  }, []);
  const [quem, setQuem] = useState(busca.get('de') ?? '');
  const [para, setPara] = useState(busca.get('para') ?? '');
  const [data, setData] = useState(hojeISO());
  const [cab, setCab] = useState('');
  const [peso, setPeso] = useState('');
  const [altE, setAltE] = useState('');
  const [notaE, setNotaE] = useState('');
  const [midE, setMidE] = useState<MidiaNova[]>([]);
  const [altS, setAltS] = useState('');
  const [notaS, setNotaS] = useState('');
  const [midS, setMidS] = useState<MidiaNova[]>([]);
  const [gravE, setGravE] = useState(false), [gravS, setGravS] = useState(false); // áudio gravando agora
  const [salvando, setSalvando] = useState(false);

  const [tipo, idStr] = quem.split(':') as [TipoOcupante | '', string];
  const oid = Number(idStr);
  const lote = tipo === 'lote' ? dados?.lotes.find((l) => l.id === oid) : undefined;
  const grupo = tipo === 'grupo' ? dados?.grupos.find((g) => g.id === oid) : undefined;
  const ondeEsta = lote?.piqueteId ?? grupo?.piqueteId ?? null;
  const pqAtual = dados?.piquetes.find((p) => p.id === ondeEsta);
  const pqDestino = dados?.piquetes.find((p) => String(p.id) === para);
  const nomePq = (p: Piquete) => `${dados?.modulos.find((m) => m.id === p.moduloId)?.nome ?? ''} › ${p.nome}`;
  const { ativa, varias, nome: nomeFazenda } = useFazendaAtiva();
  const fazendaPq = (p?: Piquete) => dados?.modulos.find((m) => m.id === p?.moduloId)?.propriedadeId;
  // Gado e piquete da mesma fazenda: a do lote/grupo escolhido; antes de escolher, a do piquete que abriu a tela ou a do filtro.
  const doGado = lote?.propriedadeId ?? grupo?.propriedadeId;
  const abriuCom = !!busca.get('de') || !!busca.get('para');
  const fazendaGado = busca.get('para') ? fazendaPq(dados?.piquetes.find((p) => String(p.id) === busca.get('para'))) ?? null : abriuCom ? null : ativa;
  const daFazenda = (x: { propriedadeId: number }) => !fazendaGado || x.propriedadeId === fazendaGado;
  const comFazenda = (x: { propriedadeId: number }) => (varias && !fazendaGado ? ` (${nomeFazenda(x.propriedadeId)})` : '');
  const livres = useMemo(() => {
    const dela = new Set(dados?.modulos.filter((m) => !(doGado ?? fazendaGado) || m.propriedadeId === (doGado ?? fazendaGado)).map((m) => m.id));
    return (dados?.piquetes ?? []).filter((p) => p.id === ondeEsta || (dela.has(p.moduloId) && !dados?.ocupantes.some((o) => o.piqueteId === p.id)));
  }, [dados, ondeEsta, doGado, fazendaGado]);

  // preenche cabeças e peso estimado de hoje ao escolher o lote
  useEffect(() => {
    if (lote && dados) {
      setCab(String(lote.qtdCabecas));
      const pe = pesoEstimado(pontosDoLote(dados.pes.filter((x) => x.loteId === lote.id), lote), data, lote.gmdMeta);
      setPeso(pe ? String(Math.round(pe)) : '');
    } else if (grupo && dados) {
      const o = dados.ocupantes.find((x) => x.tipo === 'grupo' && x.id === grupo.id);
      setCab(o?.cabecas ? String(o.cabecas) : '');
      setPeso(o?.pesoMedio ? String(Math.round(o.pesoMedio)) : '');
    }
  }, [quem, !dados]); // eslint-disable-line react-hooks/exhaustive-deps -- só ao escolher: o que a pessoa digitou não muda quando chegam dados da nuvem

  if (!dados) return <Topo titulo="Mudar de piquete" />;
  const destinoAlvos = pqDestino ? alvosPiquete(pqDestino) : null;
  const origemAlvos = pqAtual ? alvosPiquete(pqAtual) : null;

  const salvar = async () => {
    if (!tipo || !oid || !(lote || grupo)) return aviso('Escolha o lote ou o grupo.', true);
    if (!para && !pqAtual) return aviso('Escolha para qual piquete vão os animais.', true);
    if (para && !pqDestino) return aviso('Esse piquete não existe mais. Escolha outro.', true);
    if (data > hojeISO()) return aviso('A data não pode ser no futuro.', true);
    if (gravE || gravS) return aviso('O áudio ainda está gravando. Toque em Parar antes de salvar.', true);
    const n = num(cab);
    if (para && (n == null || n < 0)) return aviso('Informe quantas cabeças entraram.', true);
    setSalvando(true);
    try {
      await mudarDePiquete({ tipo, id: oid }, pqAtual ? { data, altura: num(altS), nota: notaS, midias: midS } : null,
        pqDestino ? { piqueteId: pqDestino.id!, data, cabecas: n!, pesoMedio: num(peso), altura: num(altE), nota: notaE, midias: midE } : null);
      aviso(para ? `Animais no ${pqDestino?.nome}.` : `Animais fora do ${pqAtual?.nome}.`);
      nav(para ? `/pasto/piquete/${para}` : '/pasto', { replace: true });
    } catch (e) {
      aviso(mensagemDeErro(e), true);
      setSalvando(false);
    }
  };

  return (
    <>
      <Topo titulo="Mudar de piquete" />
      <main>
        {!abriuCom && <FiltroFazenda aoTrocar={() => { setQuem(''); setPara(''); }} />}
        <CampoEscolha rotulo="Quais animais?" nome="moverQuem" valor={quem} aoMudar={(v) => { setQuem(v); if (varias && !busca.get('para')) setPara(''); }}>
          <option value="">Escolha</option>
          {dados.lotes.filter(daFazenda).map((l) => <option key={'l' + l.id} value={`lote:${l.id}`}>Lote {l.nome}{comFazenda(l)}</option>)}
          {dados.grupos.filter(daFazenda).map((g) => <option key={'g' + g.id} value={`grupo:${g.id}`}>Grupo {g.nome}{comFazenda(g)}</option>)}
        </CampoEscolha>
        <CampoData rotulo="Data" valor={data} aoMudar={setData} nome="moverData" />

        {pqAtual && (
          <div className="cartao">
            <h3>Saída do {pqAtual.nome}</h3>
            <CampoNumero rotulo="Altura do capim na saída" valor={altS} aoMudar={setAltS} unidade="cm" nome="alturaSaida"
              dica={origemAlvos?.saida ? `Ideal: sair com ${origemAlvos.saida} cm ou mais.` : 'Meça em alguns pontos e use a média.'} />
            {num(altS) != null && origemAlvos?.saida != null && num(altS)! < origemAlvos.saida * 0.8 && (
              <div className="alerta atencao"><span className="ic">🔔</span><div><b>Pasto rapado</b>Saindo abaixo de {origemAlvos.saida} cm o capim demora mais a rebrotar. Se acontecer sempre, a lotação está alta.</div></div>
            )}
            <CampoTexto rotulo="Como ficou o pasto?" valor={notaS} aoMudar={setNotaS} nome="notaSaida" multilinha maxLength={1000} placeholder="Ex.: bem rapado perto do cocho, muita sobra na baixada" />
            <CapturaMidias rotulo="Fotos e áudio da saída" aoMudar={setMidS} aoGravar={setGravS} />
          </div>
        )}

        <CampoEscolha rotulo={pqAtual ? 'Para onde vão?' : 'Para qual piquete?'} nome="moverPara" valor={para} aoMudar={setPara}
          dica="Só aparecem os piquetes vazios: um piquete recebe um lote ou grupo por vez.">
          <option value="">{pqAtual ? 'Só tirar do piquete (sem destino)' : 'Escolha'}</option>
          {livres.filter((p) => p.id !== ondeEsta).map((p) => <option key={p.id} value={p.id}>{nomePq(p)}</option>)}
        </CampoEscolha>

        {pqDestino && (
          <div className="cartao">
            <h3>Entrada no {pqDestino.nome}</h3>
            <div className="grade">
              <CampoNumero rotulo="Cabeças" valor={cab} aoMudar={setCab} nome="moverCab" />
              <CampoNumero rotulo="Peso médio" valor={peso} aoMudar={setPeso} unidade="kg" pesoVivo nome="moverPeso" dica={lote ? 'Estimado pelo GMD.' : undefined} />
            </div>
            <CampoNumero rotulo="Altura do capim na entrada" valor={altE} aoMudar={setAltE} unidade="cm" nome="alturaEntrada"
              dica={destinoAlvos?.entrada ? `Ideal: entrar com ${destinoAlvos.entrada} cm.` : 'Meça em alguns pontos e use a média.'} />
            <CampoTexto rotulo="Como está o pasto?" valor={notaE} aoMudar={setNotaE} nome="notaEntrada" multilinha maxLength={1000} placeholder="Ex.: capim bonito, com sementes, água boa" />
            <CapturaMidias rotulo="Fotos e áudio da entrada" aoMudar={setMidE} aoGravar={setGravE} />
          </div>
        )}

        <div className="botoes">
          <BotaoGravar className="btn largo" aoGravar={salvar} disabled={salvando} data-testid="salvarMover">{salvando ? 'Salvando…' : 'Salvar'}</BotaoGravar>
        </div>
      </main>
    </>
  );
}
