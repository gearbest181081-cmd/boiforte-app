// Suporte e ajuda: a pessoa fala ou escreve a dúvida e o app mostra a resposta e o ponto certo do vídeo passo a passo.
// Também: todos os vídeos, as perguntas mais comuns, a IA do app (Consultor) e o contato por WhatsApp, telefone e e-mail.
// Aberta pelo botão "?" do topo de qualquer tela (?de=<tela>), já no vídeo daquela tela.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Entrada, Topo } from '../components/ui';
import { desbloquearVoz, VideoAjuda } from '../components/VideoAjuda';
import { FaleComAGente } from '../components/FaleComAGente';
import { leituraDisponivel, lerEmVozAlta, pararLeitura } from '../consultor';
import { podeVer, procurarNoMenu, itensVisiveis } from '../menu';
import { usePapel } from '../nuvem/useNuvem';
import { useSessao } from '../nuvem/sessao';
import {
  acharPasso, ajudaDaTela, DUVIDAS_AJUDA, DUVIDAS_COMUNS, duvidaPorId, duvidasDoVideo, itemDoMenu, procurarDuvidas, tempoTexto, videosProntos,
  type DuvidaAjuda,
} from '../suporte';
import '../suporte.css';

export function Suporte() {
  const [params, setParams] = useSearchParams();
  const papel = usePapel();
  const { conta } = useSessao();
  const [busca, setBusca] = useState('');
  const [todas, setTodas] = useState(false);
  const [tocar, setTocar] = useState(0);
  const idBusca = useId();
  const topo = useRef<HTMLDivElement>(null);
  const prontos = useMemo(() => videosProntos(), []);
  useEffect(() => () => pararLeitura(), []);

  const de = params.get('de') ?? '';
  const pedido = params.get('video') ? `${params.get('video')}.${params.get('passo') ?? ''}` : null;
  // vídeo pedido sem passo: abre no começo
  const aberto = pedido ? (acharPasso(pedido, prontos) ?? (() => {
    const v = prontos.find((x) => x.id === params.get('video'));
    return v ? { video: v, passo: v.passos[0] } : null;
  })()) : null;
  const codigoDaTela = de ? ajudaDaTela(de) : null;
  const daTela = !aberto && codigoDaTela ? acharPasso(codigoDaTela, prontos) : null;

  const abrirVideo = (codigo: string) => {
    const a = acharPasso(codigo, prontos);
    if (!a) return;
    desbloquearVoz();
    const novo = new URLSearchParams(params);
    novo.set('video', a.video.id); novo.set('passo', a.passo.id);
    setParams(novo);
    setTocar((n) => n + 1);
    setTimeout(() => topo.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 60);
  };
  const fecharVideo = () => {
    const novo = new URLSearchParams(params);
    novo.delete('video'); novo.delete('passo');
    setParams(novo, { replace: true });
  };

  const achadas = busca.trim() ? procurarDuvidas(busca).slice(0, 6) : null;
  const funcoes = busca.trim() && papel !== undefined ? procurarNoMenu(busca, itensVisiveis(papel, !!conta)).slice(0, 3) : [];
  const comuns = DUVIDAS_COMUNS.map(duvidaPorId).filter((d): d is DuvidaAjuda => !!d);
  const daTelaDuvidas = codigoDaTela ? duvidasDoVideo(codigoDaTela, 4) : [];

  const cartao = (d: DuvidaAjuda, aberta: boolean) => (
    <CartaoDuvida key={d.id} d={d} aberta={aberta} abrirVideo={abrirVideo} podeAbrir={(id) => {
      const item = itemDoMenu(id);
      return !!item && podeVer(item.acesso, papel) && item.acao !== 'perfil';
    }} tempo={(c) => { const a = acharPasso(c, prontos); return a ? tempoTexto(a.passo.seg) : null; }} />
  );

  return (
    <>
      <Topo titulo="Suporte e ajuda" />
      <main>
        <div ref={topo} style={{ scrollMarginTop: 84 }} />
        {aberto && <VideoAjuda key={aberto.video.id} video={aberto.video} inicio={aberto.passo.id} tocar={tocar} aoFechar={fecharVideo} />}

        {daTela && (
          <>
            <h2 style={{ marginTop: 4 }}>Ajuda desta tela</h2>
            <VideoAjuda key={daTela.video.id} video={daTela.video} inicio={daTela.passo.id} />
            {daTelaDuvidas.length > 0 && (
              <>
                <h3>Dúvidas sobre esta tela</h3>
                {daTelaDuvidas.map((d) => cartao(d, false))}
              </>
            )}
          </>
        )}

        <div className="cartao suporte-busca">
          <label htmlFor={idBusca}>Qual é a sua dúvida?</label>
          <Entrada id={idBusca} name="duvidaSuporte" type="search" enterKeyHint="search" valor={busca} aoMudar={setBusca} rotuloVoz="sua dúvida"
            placeholder="Ex.: como peso o gado" />
          <small>Escreva ou toque no microfone e fale. O app mostra a resposta e o ponto do vídeo que explica.</small>
        </div>

        {achadas && achadas.length > 0 && (
          <section aria-label="Respostas para a sua dúvida" data-testid="respostasSuporte">
            <h2>{achadas.length === 1 ? 'Achei esta resposta' : 'Achei estas respostas'}</h2>
            {achadas.map((d, i) => cartao(d, i < 2))}
            {funcoes.length > 0 && (
              <p className="mudo">Ir direto: {funcoes.map((f, i) => (
                <span key={f.id}>{i > 0 && ' · '}<Link to={f.para}>{f.icone} {f.titulo}</Link></span>
              ))}</p>
            )}
            <p className="mudo">Não era isso? Pergunte à IA ou fale com a gente aqui embaixo.</p>
          </section>
        )}
        {achadas && achadas.length === 0 && (
          <div className="dica" data-testid="suporteNadaAchado">
            Não achei uma resposta pronta para “{busca.trim()}”. Tente outras palavras, como <b>pesar</b>, <b>vacina</b> ou <b>vender</b>.
            Ou pergunte à IA do app, ou fale com a gente aqui embaixo.
          </div>
        )}
        {achadas && <FaleComAGente duvida={busca} tela={de.split('?')[0]} />}

        {prontos.length > 0 && (
          <>
            <h2>Vídeos passo a passo</h2>
            <div className="videos-lista">
              {prontos.map((v) => (
                <button type="button" key={v.id} className="video-item" data-testid={`video-${v.id}`} onClick={() => abrirVideo(`${v.id}.${v.passos[0].id}`)}>
                  <img src={v.capa} alt="" loading="lazy" width={72} height={156} />
                  <span className="video-txt"><b>{v.icone} {v.titulo}</b><small>{v.resumo}</small><small className="video-dur">▶ {tempoTexto(v.duracao)} · {v.passos.length} passos</small></span>
                </button>
              ))}
            </div>
          </>
        )}

        <h2>Perguntas mais comuns</h2>
        {(todas ? DUVIDAS_AJUDA : comuns).map((d) => cartao(d, false))}
        <button type="button" className="btn sec largo" onClick={() => setTodas(!todas)} data-testid="todasDuvidas">
          {todas ? 'Mostrar só as mais comuns' : `Ver todas as perguntas (${DUVIDAS_AJUDA.length})`}
        </button>

        {!achadas && <div style={{ marginTop: 16 }}><FaleComAGente tela={de.split('?')[0]} /></div>}
      </main>
    </>
  );
}

function CartaoDuvida({ d, aberta, abrirVideo, podeAbrir, tempo }: {
  d: DuvidaAjuda; aberta: boolean; abrirVideo: (codigo: string) => void; podeAbrir: (menuId: string) => boolean; tempo: (codigo: string) => string | null;
}) {
  const t = d.video ? tempo(d.video) : null;
  const item = d.menu && podeAbrir(d.menu) ? itemDoMenu(d.menu) : undefined;
  return (
    <details className="cartao duvida" open={aberta} data-testid={`duvida-${d.id}`}>
      <summary>{d.pergunta}</summary>
      <p>{d.resposta}</p>
      <div className="botoes">
        {d.video && t && <button type="button" className="btn" onClick={() => abrirVideo(d.video!)} data-testid={`verVideo-${d.id}`}>▶ Ver no vídeo ({t})</button>}
        {item && <Link className="btn sec" to={item.para}>Ir para {item.curto ?? item.titulo}</Link>}
        {leituraDisponivel() && <button type="button" className="btn sec pequeno" onClick={() => lerEmVozAlta(`${d.pergunta} ${d.resposta}`)}>🔊 Ouvir</button>}
      </div>
    </details>
  );
}
