// Vídeo de ajuda com a lista de passos: tocar num passo leva ao ponto certo do vídeo. Com a narração ligada, o
// próprio celular lê cada passo em voz alta (de graça) e o vídeo espera a fala terminar antes de passar para o próximo.
// Sem internet o vídeo não abre, mas o passo a passo escrito continua aqui embaixo.
import { useEffect, useRef, useState } from 'react';
import { leituraDisponivel, lerEmVozAlta, pararLeitura } from '../consultor';
import { fimDoPasso, passoNoTempo, tempoTexto, type VideoPronto } from '../suporte';
import '../suporte.css';

const CHAVE_NARRAR = 'boiforte-ajuda-narrar';

function narrarGuardado(): boolean {
  try { return localStorage.getItem(CHAVE_NARRAR) !== 'nao'; } catch { return true; }
}

/**
 * No iPhone, o celular só fala depois de um toque da pessoa. Chamar dentro do toque (antes de abrir o vídeo)
 * deixa a voz liberada para os passos seguintes.
 */
export function desbloquearVoz() {
  if (!leituraDisponivel()) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch { /* sem voz: segue sem narração */ }
}

export function VideoAjuda({ video, inicio, tocar = 0, aoFechar }: {
  video: VideoPronto;
  /** Passo em que o vídeo abre. */
  inicio?: string;
  /** Muda a cada pedido para já começar a tocar (ex.: a pessoa tocou em "Ver no vídeo"). */
  tocar?: number;
  aoFechar?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [atual, setAtual] = useState(-1);
  const [tocando, setTocando] = useState(false);
  const [erro, setErro] = useState(false);
  const temVoz = leituraDisponivel();
  const [narrar, setNarrar] = useState(() => temVoz && narrarGuardado());
  // Estado da fala fora do React (muda a cada quarto de segundo e não precisa redesenhar a tela).
  const fala = useRef({ falando: false, falado: -2, pausadoPelaFala: false, retomando: false, narrar, atual: -1 });
  fala.current.narrar = narrar;

  useEffect(() => () => pararLeitura(), []);

  const falar = (i: number) => {
    const f = fala.current;
    if (!f.narrar || (f.falando && f.falado === i)) return;
    f.falado = i; f.falando = true;
    const texto = i < 0 ? `${video.titulo}. Passo a passo.` : video.passos[i].fala;
    const ok = lerEmVozAlta(texto, () => {
      if (f.falado !== i) return; // fala antiga cortada por outra
      f.falando = false;
      if (f.pausadoPelaFala) {
        f.pausadoPelaFala = false; f.retomando = true;
        ref.current?.play().catch(() => { f.retomando = false; });
      }
    });
    if (!ok) f.falando = false;
  };

  const calar = () => {
    const f = fala.current;
    f.falando = false; f.falado = -2; f.pausadoPelaFala = false;
    pararLeitura();
  };

  // Abre no passo pedido (e toca, se a pessoa pediu).
  useEffect(() => {
    const seg = (inicio && video.passos.find((p) => p.id === inicio)?.seg) || 0;
    // o passo pedido já fica marcado na lista, mesmo antes do vídeo carregar (ou se ele não abrir sem internet)
    const i = passoNoTempo(video, seg);
    fala.current.atual = i; setAtual(i);
    const v = ref.current;
    if (!v) return;
    const ir = () => {
      try { v.currentTime = seg; } catch { /* ainda sem o vídeo */ }
      if (tocar) {
        v.play().catch(() => {});
        falar(i);
      }
    };
    if (v.readyState >= 1) ir();
    else v.addEventListener('loadedmetadata', ir, { once: true });
    return () => v.removeEventListener('loadedmetadata', ir);
    // falar só lê refs; não precisa refazer quando ela muda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, inicio, tocar]);

  const aoTempo = () => {
    const v = ref.current!;
    const f = fala.current;
    const i = passoNoTempo(video, v.currentTime);
    if (i !== f.atual) {
      f.atual = i; setAtual(i);
      if (!v.paused) falar(i);
    }
    // segura o vídeo no fim do passo enquanto o celular ainda está lendo
    if (f.narrar && f.falando && f.falado === i && !v.paused && v.currentTime >= fimDoPasso(video, i) - 0.4 && i < video.passos.length - 1) {
      f.pausadoPelaFala = true;
      v.pause();
    }
  };

  const irPara = (i: number) => {
    const v = ref.current;
    desbloquearVoz();
    calar();
    fala.current.atual = i; setAtual(i);
    // sem o vídeo (sem internet), o passo fica marcado e o celular lê o passo escrito
    if (v) {
      v.currentTime = video.passos[i].seg;
      v.play().catch(() => {});
    }
    falar(i);
  };

  const assistir = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      desbloquearVoz();
      if (v.ended) v.currentTime = 0;
      v.play().catch(() => {});
      falar(passoNoTempo(video, v.currentTime));
    } else v.pause();
  };

  const trocarNarrar = () => {
    const novo = !narrar;
    setNarrar(novo);
    fala.current.narrar = novo;
    try { localStorage.setItem(CHAVE_NARRAR, novo ? 'sim' : 'nao'); } catch { /* sem armazenamento */ }
    if (!novo) calar();
    else if (ref.current && !ref.current.paused) { desbloquearVoz(); falar(passoNoTempo(video, ref.current.currentTime)); }
  };

  return (
    <div className="cartao video-ajuda" data-testid="videoAjuda" data-video={video.id}>
      <div className="video-ajuda-cab">
        <span className="video-ajuda-ic" aria-hidden="true">{video.icone}</span>
        <h3>{video.titulo}</h3>
        {aoFechar && <button type="button" className="fechar" aria-label="Fechar o vídeo" onClick={() => { calar(); aoFechar(); }}>×</button>}
      </div>
      {!erro ? (
        <video ref={ref} src={video.arquivo} poster={video.capa} controls playsInline preload="metadata"
          onTimeUpdate={aoTempo}
          onPlay={() => {
            setTocando(true);
            const f = fala.current;
            if (f.retomando) { f.retomando = false; return; }
            falar(passoNoTempo(video, ref.current!.currentTime));
          }}
          onPause={() => { setTocando(false); if (!fala.current.pausadoPelaFala && !ref.current!.ended) calar(); }}
          onSeeking={() => { if (!fala.current.falando || fala.current.falado !== passoNoTempo(video, ref.current!.currentTime)) pararLeitura(); }}
          onSeeked={() => { const v = ref.current!; if (!v.paused) falar(passoNoTempo(video, v.currentTime)); }}
          onEnded={() => setTocando(false)}
          onError={() => { calar(); setErro(true); }}
          aria-label={`Vídeo: ${video.titulo}`} />
      ) : (
        <div className="alerta atencao" role="status" data-testid="videoSemInternet"><span className="ic" aria-hidden="true">📶</span><div>
          <b>O vídeo não abriu</b>Ele precisa de internet. O passo a passo escrito está aqui embaixo.
        </div></div>
      )}
      {(!erro || temVoz) && (
        <div className="botoes">
          {!erro && <button type="button" className="btn" onClick={assistir} data-testid="assistirVideo">{tocando ? '⏸ Pausar' : '▶ Assistir'}</button>}
          {temVoz && (
            <button type="button" className="btn sec" onClick={trocarNarrar} aria-pressed={narrar} data-testid="narracao">
              {narrar ? '🔊 Narração ligada' : '🔇 Narração desligada'}
            </button>
          )}
        </div>
      )}
      <p className="mudo" style={{ margin: '4px 0 8px' }}>{!erro ? 'Toque num passo para ir direto a ele:' : narrar ? 'Toque num passo para o celular ler em voz alta:' : 'O passo a passo:'}</p>
      <ol className="passos-video">
        {video.passos.map((p, i) => (
          <li key={p.id}>
            <button type="button" className={i === atual ? 'atual' : ''} aria-current={i === atual ? 'step' : undefined} onClick={() => irPara(i)}
              data-testid={`passo-${p.id}`}>
              <span className="tempo">{tempoTexto(p.seg)}</span>
              <span className="txt"><b>{i + 1}. {p.titulo}</b><small>{p.fala}</small></span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
