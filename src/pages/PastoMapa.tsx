// Pasto no mapa: todos os piquetes do módulo em cima da foto de satélite nítida, pintados pelo verde do capim
// (NDVI) ou pela sugestão de rotação, com o que fazer agora (quem sai, para onde vai, quem está pronto).
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { fmtData, fmtNum } from '../calc';
import { resumoPasto, type ResumoModulo } from '../pasto';
import type { Acao, SugestaoPiquete } from '../rotacao';
import { ATRIBUICAO, centroDoContorno, enquadrarVarios } from '../mapaSatelite';
import { Opcoes, Topo, useAviso, useOnline } from '../components/ui';
import { atualizarNdvi, nuvemConfigurada } from '../nuvem/cliente';
import { sincronizarAgora, useEstadoNuvem, usePapel } from '../nuvem/useNuvem';
import { mensagemSatelite } from './Pasto';
import { mensagemDeErro } from '../erros';
import { FiltroFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

type Cor = 'verde' | 'rotacao';

// Faixas do verde (mesmas do gráfico): fraco < 0,35 ≤ médio < 0,6 ≤ bom.
const VERDE = [
  { de: 0.6, nome: 'Bom', cor: '#22a447' },
  { de: 0.35, nome: 'Médio', cor: '#e0a526' },
  { de: -1, nome: 'Fraco', cor: '#d93a3a' },
];
const SEM_LEITURA = '#9ca3af';
const corVerde = (v: number | null) => (v == null ? SEM_LEITURA : VERDE.find((f) => v >= f.de)!.cor);

/** Cor, nome curto e etiqueta de cada ação da rotação. */
export const ACAO: Record<Acao, { nome: string; cor: string; classe: string; icone: string }> = {
  sair_agora: { nome: 'Tirar o gado', cor: '#d93a3a', classe: 'ruim', icone: '🐂' },
  sair_logo: { nome: 'Sair logo', cor: '#e0a526', classe: 'atencao', icone: '🐂' },
  ficar: { nome: 'Com gado', cor: '#2b6cb0', classe: '', icone: '🐂' },
  entrar: { nome: 'Pronto para entrar', cor: '#22a447', classe: 'bom', icone: '✅' },
  quase: { nome: 'Quase pronto', cor: '#84c25a', classe: 'bom', icone: '🌱' },
  descansar: { nome: 'Descansando', cor: '#9ca3af', classe: '', icone: '⏳' },
  cuidado: { nome: 'Precisa de cuidado', cor: '#8b5a2b', classe: 'atencao', icone: '⚠️' },
};

/** Segunda linha do piquete no mapa da rotação: a ordem para entrar ou o que fazer. */
function rotuloRotacao(s: SugestaoPiquete): string {
  if (s.acao === 'sair_agora') return 'Tirar já';
  if (s.acao === 'sair_logo') return `Sair em ${s.faltam}d`;
  if (s.acao === 'ficar') return s.faltam != null ? `Fica ${s.faltam}d` : 'Com gado';
  if (s.acao === 'cuidado') return '⚠️ Cuidado';
  return s.ordem ? `${s.ordem}º${s.acao === 'descansar' && s.faltam ? ` · ${s.faltam}d` : ''}` : '';
}

export function PastoMapa() {
  const [busca, setBusca] = useSearchParams();
  const pedido = Number(busca.get('modulo'));
  const { ativa } = useFazendaAtiva();
  const todos = useLiveQuery(() => resumoPasto(), []);
  // o módulo pedido no endereço (veio do botão dele) aparece mesmo se for de outra fazenda
  const fazenda = todos?.find((r) => r.modulo.id === pedido)?.modulo.propriedadeId ?? ativa;
  const resumo = todos?.filter((r) => !ativa || r.modulo.propriedadeId === fazenda);
  const [cor, setCor] = useState<Cor>('verde');
  const [sel, setSel] = useState<number | null>(null);

  if (!resumo) return <Topo titulo="Pasto no mapa" />;
  const comMapa = resumo.filter((r) => r.estados.some((e) => (e.piquete.contorno?.length ?? 0) >= 3));
  const r = resumo.find((x) => x.modulo.id === pedido) ?? comMapa[0] ?? resumo[0];
  const escolher = (id: number) => { setSel(null); setBusca({ modulo: String(id) }, { replace: true }); };

  return (
    <>
      <Topo titulo="Pasto no mapa" />
      <main>
        <FiltroFazenda aoTrocar={() => { setSel(null); setBusca({}, { replace: true }); }} />
        {!r && <div className="dica">Cadastre os módulos e os piquetes em <Link to="/fazenda">Fazenda</Link> ou importe o mapa do Google Earth por lá.</div>}
        {resumo.length > 1 && (
          <div className="botoes" role="radiogroup" aria-label="Módulo">
            {resumo.map((m) => (
              <button key={m.modulo.id} type="button" role="radio" aria-checked={m === r} className={`btn ${m === r ? '' : 'sec'}`} onClick={() => escolher(m.modulo.id!)}>{m.modulo.nome}</button>
            ))}
          </div>
        )}
        {r && <MapaModulo key={r.modulo.id} r={r} cor={cor} setCor={setCor} sel={sel} setSel={setSel} />}
      </main>
    </>
  );
}

function MapaModulo({ r, cor, setCor, sel, setSel }: { r: ResumoModulo; cor: Cor; setCor: (c: Cor) => void; sel: number | null; setSel: (id: number | null) => void }) {
  const online = useOnline();
  const rot = r.rotacao;
  const comContorno = r.estados.filter((e) => (e.piquete.contorno?.length ?? 0) >= 3);
  const semContorno = r.estados.filter((e) => (e.piquete.contorno?.length ?? 0) < 3);
  const chave = comContorno.map((e) => `${e.piquete.id}:${e.piquete.contorno!.length}`).join(',');
  const enq = useMemo(() => enquadrarVarios(comContorno.map((e) => e.piquete.contorno!)), [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const corDe = (id: number) => {
    const s = rot?.porPiquete.get(id);
    if (cor === 'rotacao') return s ? ACAO[s.acao].cor : SEM_LEITURA;
    return corVerde(s?.ndvi ?? r.ndvi.get(id)?.atual?.ndvi ?? null);
  };
  const ndviDe = (id: number) => rot?.porPiquete.get(id)?.ndvi ?? r.ndvi.get(id)?.atual?.ndvi ?? null;
  const proximo = rot?.fila[0];
  const escolhido = sel != null ? r.estados.find((e) => e.piquete.id === sel) : undefined;

  return (
    <>
      {rot?.frase && (
        <div className="alerta atencao" data-testid="fraseRotacao">
          <span className="ic">🔄</span>
          <div><b>O que fazer agora</b>{rot.frase}</div>
        </div>
      )}
      {r.modulo.sistema === 'continuo' && <div className="dica">Este módulo está como pastejo contínuo: o mapa mostra o verde, mas não há rotação para sugerir. Mude para rotacionado em Fazenda.</div>}

      <Opcoes<Cor> valor={cor} aoMudar={setCor} opcoes={[{ valor: 'verde', rotulo: '🌱 Verde do capim' }, { valor: 'rotacao', rotulo: '🔄 Rotação' }]} />

      {enq ? (
        <div className="cartao" style={{ padding: 0, overflow: 'hidden', background: '#222' }}>
          <svg viewBox={`${enq.caixa.x} ${enq.caixa.y} ${enq.caixa.w} ${enq.caixa.h}`} style={{ width: '100%', display: 'block' }} role="img"
            aria-label={`Mapa do ${r.modulo.nome} com os piquetes`} data-testid="mapaPasto">
            {online && enq.ladrilhos.map((t) => <image key={t.url} href={t.url} x={t.x * 256} y={t.y * 256} width={256} height={256} />)}
            {comContorno.map((e) => {
              const id = e.piquete.id!;
              const i = r.estados.indexOf(e);
              const d = enq.caminhos[comContorno.indexOf(e)];
              const ehProx = proximo?.piqueteId === id;
              return (
                <g key={id} data-testid="piqueteMapa" data-piquete={e.piquete.nome} onClick={() => setSel(sel === id ? null : id)} style={{ cursor: 'pointer' }}>
                  <path d={d} fill={corDe(id)} fillOpacity={sel === id ? 0.7 : 0.5} stroke="#fff" strokeWidth={enq.caixa.w / 200} strokeLinejoin="round" />
                  {(ehProx || sel === id) && <path d={d} fill="none" stroke="#ffd400" strokeWidth={enq.caixa.w / 110} strokeLinejoin="round" />}
                  <title>{`${i + 1}. ${e.piquete.nome}`}</title>
                </g>
              );
            })}
            {comContorno.map((e) => {
              const id = e.piquete.id!;
              const c = enq.pixel(centroDoContorno(e.piquete.contorno!));
              const fs = Math.max(enq.caixa.w / 34, 9);
              const s = rot?.porPiquete.get(id);
              const nd = ndviDe(id);
              const linha2 = cor === 'verde' ? (nd != null ? fmtNum(nd, 2) : 'sem leitura') : s ? rotuloRotacao(s) : '';
              return (
                <g key={'t' + id} pointerEvents="none" fontWeight={800} textAnchor="middle" fill="#fff" stroke="#000" strokeWidth={fs / 6} paintOrder="stroke" strokeLinejoin="round">
                  <text x={c.x} y={c.y - fs * 0.15} fontSize={fs}>{e.situacao === 'ocupado' ? '🐂 ' : ''}{e.piquete.nome}</text>
                  <text x={c.x} y={c.y + fs * 1.05} fontSize={fs * 0.95}>{linha2}</text>
                </g>
              );
            })}
          </svg>
          <div style={{ padding: '8px 12px', background: 'var(--cartao)' }}>
            <Legenda cor={cor} />
            <p className="mudo" style={{ fontSize: '0.75em', margin: '4px 0 0' }}>{online ? ATRIBUICAO : 'Sem internet: o mapa de fundo aparece quando voltar o sinal.'} · Toque num piquete para ver o que fazer.</p>
          </div>
        </div>
      ) : (
        <div className="dica">Nenhum piquete deste módulo tem contorno ainda. Importe o mapa do Google Earth em <Link to="/fazenda">Fazenda</Link> ou grave o contorno de cada piquete andando em volta com o GPS.</div>
      )}

      {escolhido && <CartaoPiquete r={r} id={escolhido.piquete.id!} />}

      {rot && rot.comGado.length > 0 && (
        <>
          <h2>Com gado</h2>
          {rot.comGado.map((s) => <LinhaSugestao key={s.piqueteId} s={s} r={r} />)}
        </>
      )}
      {rot && rot.fila.length > 0 && (
        <>
          <h2>Ordem para entrar</h2>
          {rot.fila.map((s) => <LinhaSugestao key={s.piqueteId} s={s} r={r} />)}
        </>
      )}
      {rot && rot.escala.length > 1 && (
        <div className="cartao" data-testid="escalaRotacao">
          <h3>Escala sugerida</h3>
          {rot.escala.map((p) => (
            <div key={p.piqueteId} className="linha-lote" style={{ padding: '6px 0', borderBottom: '1px solid var(--borda)' }}>
              <b>{p.nome}</b><span>{fmtData(p.entrada).slice(0, 5)} a {fmtData(p.saida).slice(0, 5)}</span>
            </div>
          ))}
          <p className="mudo" style={{ marginBottom: 0 }}>{rot.ocupacao} dias em cada piquete. A escala muda sozinha quando o satélite manda leitura nova ou você muda o gado.</p>
        </div>
      )}
      {rot && (
        <p className="mudo">
          Descanso usado: <b>{rot.descanso} dias</b> {rot.seca ? '(aumentado por causa da seca) ' : ''}
          {rot.origemDescanso === 'planejado' ? '(o planejado no módulo).' : rot.origemDescanso === 'satelite' ? '(o tempo que o verde costuma levar para voltar nos seus piquetes, pelo satélite).' : '(padrão: grave o descanso planejado do módulo em Fazenda).'}
          {' '}Um piquete só fica "pronto" quando cumpriu o descanso e o verde do satélite voltou.
        </p>
      )}
      {semContorno.length > 0 && <p className="mudo">Sem contorno (fora do mapa): {semContorno.map((e) => e.piquete.nome).join(', ')}.</p>}
      <BotaoSatelite />
      <Link to="/pasto" className="btn sec largo">🌱 Voltar para o Pasto</Link>
    </>
  );
}

function Legenda({ cor }: { cor: Cor }) {
  const itens = cor === 'verde'
    ? [...VERDE.map((f) => ({ cor: f.cor, nome: f.nome })), { cor: SEM_LEITURA, nome: 'Sem leitura' }]
    : (['sair_agora', 'ficar', 'entrar', 'quase', 'descansar', 'cuidado'] as Acao[]).map((a) => ({ cor: ACAO[a].cor, nome: ACAO[a].nome }));
  return (
    <p className="mudo" style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }} data-testid="legendaMapa">
      {itens.map((i) => <span key={i.nome}><b style={{ color: i.cor }}>■</b> {i.nome}</span>)}
      <span><b style={{ color: '#ffd400' }}>▢</b> Próximo</span>
    </p>
  );
}

function LinhaSugestao({ s, r }: { s: SugestaoPiquete; r: ResumoModulo }) {
  const a = ACAO[s.acao];
  return (
    <div className="cartao" data-testid="sugestaoPiquete" style={{ borderLeft: `6px solid ${a.cor}` }}>
      <div className="linha-lote">
        <b>{s.ordem ? `${s.ordem}º · ` : ''}{s.nome}</b>
        <span className={`etiqueta ${a.classe}`}>{a.nome}</span>
      </div>
      <p style={{ margin: '6px 0' }}>{s.texto}</p>
      <Acoes s={s} r={r} />
    </div>
  );
}

function CartaoPiquete({ r, id }: { r: ResumoModulo; id: number }) {
  const e = r.estados.find((x) => x.piquete.id === id)!;
  const s = r.rotacao?.porPiquete.get(id);
  const nd = s?.ndvi ?? r.ndvi.get(id)?.atual?.ndvi ?? null;
  const quando = s?.ndviData ?? r.ndvi.get(id)?.atual?.data;
  return (
    <div className="cartao" data-testid="piqueteEscolhido" style={{ borderLeft: `6px solid ${s ? ACAO[s.acao].cor : SEM_LEITURA}` }}>
      <div className="linha-lote">
        <h3 style={{ margin: 0 }}>{e.piquete.nome}</h3>
        {s && <span className={`etiqueta ${ACAO[s.acao].classe}`}>{ACAO[s.acao].nome}</span>}
      </div>
      <p className="mudo" style={{ margin: '4px 0' }}>
        {e.ocupante ? `${e.ocupante.nome ?? 'Com gado'} · ` : ''}{e.piquete.areaHa ? `${fmtNum(e.piquete.areaHa, 2)} ha · ` : ''}
        {nd != null ? `verde ${fmtNum(nd, 2)}${quando ? ` em ${fmtData(quando)}` : ''}` : 'sem leitura do satélite'}
      </p>
      {s && <p style={{ margin: '6px 0' }}>{s.texto}</p>}
      {s?.diasParaVoltar != null && <p className="mudo" style={{ margin: '6px 0' }}>Nas outras vezes, o verde deste piquete levou uns {s.diasParaVoltar} dias para voltar.</p>}
      {s ? <Acoes s={s} r={r} /> : <Link className="btn sec" to={`/pasto/piquete/${id}`}>Abrir o piquete</Link>}
    </div>
  );
}

/** Botões do piquete: abrir e, para quem lança, mudar o gado já com origem e destino preenchidos. */
function Acoes({ s, r }: { s: SugestaoPiquete; r: ResumoModulo }) {
  const papel = usePapel();
  const podeMover = papel !== 'consultor';
  const e = r.estados.find((x) => x.piquete.id === s.piqueteId);
  const destino = r.rotacao?.fila[0];
  let mover: string | null = null;
  if (podeMover && e?.ocupante?.id != null && e.ocupante.tipo && s.acao !== 'ficar') {
    mover = `/pasto/mover?de=${e.ocupante.tipo}:${e.ocupante.id}${destino ? `&para=${destino.piqueteId}` : ''}`;
  } else if (podeMover && (s.acao === 'entrar' || s.acao === 'quase')) {
    const sair = r.rotacao?.comGado.find((x) => x.acao !== 'ficar');
    const quem = sair && r.estados.find((x) => x.piquete.id === sair.piqueteId)?.ocupante;
    mover = quem?.id != null && quem.tipo ? `/pasto/mover?de=${quem.tipo}:${quem.id}&para=${s.piqueteId}` : `/pasto/mover?para=${s.piqueteId}`;
  }
  return (
    <div className="botoes">
      {mover && <Link className="btn pequeno" to={mover} data-testid="moverSugerido">🐂 Mudar o gado</Link>}
      <Link className="btn sec pequeno" to={`/pasto/piquete/${s.piqueteId}`}>Abrir o piquete</Link>
    </div>
  );
}

/** Dono e gerente podem pedir leitura nova do satélite daqui mesmo. */
function BotaoSatelite() {
  const papel = usePapel();
  const est = useEstadoNuvem();
  const online = useOnline();
  const aviso = useAviso();
  const [buscando, setBuscando] = useState(false);
  const semContorno = useLiveQuery(() => db.piquetes.filter((p) => !p.contorno || p.contorno.length < 3).count(), []);
  if (!est?.fazenda || !(papel === 'dono' || papel === 'gerente') || !nuvemConfigurada()) return null;
  const satelite = async () => {
    setBuscando(true);
    try {
      const res = await atualizarNdvi(est.fazenda!.id);
      aviso(mensagemSatelite(res).replace('O gráfico aparece logo abaixo, em Satélite (NDVI).', 'O mapa já mostra o verde novo.'), !res.piquetes && !!res.falhas);
      if (res.leituras) sincronizarAgora().catch(() => {});
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setBuscando(false); }
  };
  return (
    <button className="btn sec largo" disabled={buscando || !online} onClick={satelite} title={semContorno ? `${semContorno} piquete(s) sem contorno` : undefined}>
      {buscando ? 'Consultando o satélite…' : '🛰️ Atualizar o satélite agora'}
    </button>
  );
}
