// Vídeo de ajuda com a lista de passos: tocar num passo leva ao ponto certo do vídeo. A voz que explica cada passo
// (pt-BR-AntonioNeural, src/suporteVoz.ts) já vem gravada no próprio vídeo; o botão da narração liga e desliga o som.
// Sem internet o vídeo não abre, mas o passo a passo escrito continua aqui embaixo e o celular lê o passo tocado.
import { useEffect, useRef, useState } from 'react';
import { leituraDisponivel, lerEmVozAlta, pararLeitura } from '../consultor';
import { passoNoTempo, tempoTexto, type VideoPronto } from '../suporte';
import '../suporte.css';

// Chave nova: quem desligou a voz antiga do celular ouve a narração nova pelo menos uma vez.
const CHAVE_SOM = 'boiforte-ajuda-som';

function somGuardado(): boolean {
  try { return localStorage.getItem(CHAVE_SOM) !== 'nao'; } catch { return true; }
}

function guardarSom(ligado: boolean) {
  try { localStorage.setItem(CHAVE_SOM, ligado ? 'sim' : 'nao'); } catch { /* sem armazenamento */ }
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
  const [som, setSom] = useState(somGuardado);
  const temVoz = leituraDisponivel();

  useEffect(() => () => pararLeitura(), []);
  // O som do vídeo segue o botão da narração (o "muted" do React não troca o som de um vídeo já aberto).
  useEffect(() => { if (ref.current) ref.current.muted = !som; }, [som]);

  // Abre no passo pedido (e toca, se a pessoa pediu).
  useEffect(() => {
    const seg = (inicio && video.passos.find((p) => p.id === inicio)?.seg) || 0;
    // o passo pedido já fica marcado na lista, mesmo antes do vídeo carregar (ou se ele não abrir sem internet)
    setAtual(passoNoTempo(video, seg));
    const v = ref.current;
    if (!v) return;
    const ir = () => { try { v.currentTime = seg; } catch { /* ainda sem o vídeo */ } };
    if (v.readyState >= 1) ir();
    else v.addEventListener('loadedmetadata', ir, { once: true });
    // play() ainda dentro do toque da pessoa: o iPhone só deixa o vídeo tocar com som assim
    if (tocar) v.play().catch(() => {});
    return () => v.removeEventListener('loadedmetadata', ir);
  }, [video, inicio, tocar]);

  const irPara = (i: number) => {
    setAtual(i);
    const v = ref.current;
    if (v) {
      v.currentTime = video.passos[i].seg;
      v.play().catch(() => {});
    } else if (som) lerEmVozAlta(video.passos[i].fala); // sem o vídeo (sem internet): o celular lê o passo escrito
  };

  const assistir = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      if (v.ended) v.currentTime = 0;
      v.play().catch(() => {});
    } else v.pause();
  };

  const trocarSom = () => {
    const novo = !som;
    setSom(novo);
    guardarSom(novo);
    if (ref.current) ref.current.muted = !novo;
    if (!novo) pararLeitura();
  };

  return (
    <div className="cartao video-ajuda" data-testid="videoAjuda" data-video={video.id}>
      <div className="video-ajuda-cab">
        <span className="video-ajuda-ic" aria-hidden="true">{video.icone}</span>
        <h3>{video.titulo}</h3>
        {aoFechar && <button type="button" className="fechar" aria-label="Fechar o vídeo" onClick={() => { pararLeitura(); aoFechar(); }}>×</button>}
      </div>
      {!erro ? (
        <video ref={ref} src={video.arquivo} poster={video.capa} controls playsInline preload="metadata" muted={!som}
          onTimeUpdate={() => setAtual(passoNoTempo(video, ref.current!.currentTime))}
          onPlay={() => setTocando(true)}
          onPause={() => setTocando(false)}
          onEnded={() => setTocando(false)}
          // o som também muda pelo botão do próprio vídeo: o botão da narração acompanha
          onVolumeChange={() => {
            const ligado = !ref.current!.muted;
            if (ligado !== som) { setSom(ligado); guardarSom(ligado); }
          }}
          onError={() => { setTocando(false); setErro(true); }}
          aria-label={`Vídeo: ${video.titulo}`} />
      ) : (
        <div className="alerta atencao" role="status" data-testid="videoSemInternet"><span className="ic" aria-hidden="true">📶</span><div>
          <b>O vídeo não abriu</b>Ele precisa de internet. O passo a passo escrito está aqui embaixo.
        </div></div>
      )}
      {(!erro || temVoz) && (
        <div className="botoes">
          {!erro && <button type="button" className="btn" onClick={assistir} data-testid="assistirVideo">{tocando ? '⏸ Pausar' : '▶ Assistir'}</button>}
          <button type="button" className="btn sec" onClick={trocarSom} aria-pressed={som} data-testid="narracao">
            {som ? '🔊 Narração ligada' : '🔇 Narração desligada'}
          </button>
        </div>
      )}
      <p className="mudo" style={{ margin: '4px 0 8px' }}>{!erro ? 'Toque num passo para ir direto a ele:' : som && temVoz ? 'Toque num passo para o celular ler em voz alta:' : 'O passo a passo:'}</p>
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
