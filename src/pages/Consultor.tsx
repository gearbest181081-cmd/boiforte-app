// BoiForteApp Consultor: a pessoa fala (ou escreve) a dúvida e o app responde em texto e em voz alta.
// O celular transforma a fala em texto e lê a resposta (de graça); o servidor (função "consultor") responde
// com IA, só no plano Pro e com limite de perguntas por dia. Com "usar os dados da fazenda", vai junto um resumo
// dos lotes, do trato e do estoque para a resposta fazer a conta com os números reais.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BotaoMic, CampoTexto, Topo, useOnline } from '../components/ui';
import { carregarTudo } from '../hooks';
import { nuvemConfigurada, perguntarConsultor, planoDaFazenda } from '../nuvem/cliente';
import { useEstadoNuvem, useVeDinheiro } from '../nuvem/useNuvem';
import {
  conversaParaEnviar, leituraDisponivel, lerEmVozAlta, MAX_PERGUNTA, montarDadosFazenda, pararLeitura, perguntaFalada, PERGUNTAS_EXEMPLO,
} from '../consultor';
import type { TrocaConsultor } from '../../supabase/functions/_shared/consultor';
import { acharPasso } from '../suporte';
import { mensagemDeErro } from '../erros';

/** Troca guardada no celular: com o ponto do vídeo de ajuda que a IA indicou (se indicou). */
type Troca = TrocaConsultor & { video?: string | null };

const CHAVE_CONVERSA = 'boiforte-consultor';
const CHAVE_DADOS = 'boiforte-consultor-dados';
const GUARDAR = 10;

function lerGuardado<T>(chave: string, padrao: T): T {
  try { const v = localStorage.getItem(chave); return v ? (JSON.parse(v) as T) : padrao; } catch { return padrao; }
}
function guardar(chave: string, v: unknown) {
  try { localStorage.setItem(chave, JSON.stringify(v)); } catch { /* sem armazenamento: só não lembra */ }
}

export function Consultor() {
  const nav = useNavigate();
  const est = useEstadoNuvem();
  const online = useOnline();
  const veDinheiro = useVeDinheiro();
  const fazenda = est?.fazenda?.id;
  const ligada = nuvemConfigurada() && !!fazenda;
  const [params] = useSearchParams();
  // Vindo do Suporte ("Perguntar à IA"), a dúvida já vem escrita; a pessoa confere e toca em Perguntar.
  const [pergunta, setPergunta] = useState(() => (params.get('p') ?? '').slice(0, MAX_PERGUNTA));
  const [conversa, setConversa] = useState<Troca[]>(() => lerGuardado<Troca[]>(CHAVE_CONVERSA, []).filter((t) => t && typeof t.pergunta === 'string' && typeof t.resposta === 'string'));
  const [usarDados, setUsarDados] = useState(() => lerGuardado<boolean>(CHAVE_DADOS, true) !== false);
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState('');
  const [restam, setRestam] = useState<number | null>(null);
  const [lendo, setLendo] = useState<number | null>(null);
  const [semPro, setSemPro] = useState(false);
  const resposta = useRef<HTMLDivElement>(null);

  // Mostra logo se a fazenda não é Pro (quem barra de verdade é o servidor).
  useEffect(() => {
    if (!ligada || !online) return;
    let vivo = true;
    planoDaFazenda(fazenda!).then((p) => { if (vivo && p) setSemPro(p.plano !== 'pro'); }).catch(() => {});
    return () => { vivo = false; };
  }, [ligada, online, fazenda]);
  useEffect(() => () => pararLeitura(), []);

  const ouvirResposta = (i: number, texto: string) => {
    if (lendo === i) { pararLeitura(); setLendo(null); return; }
    setLendo(i);
    if (!lerEmVozAlta(texto, () => setLendo((x) => (x === i ? null : x)))) setLendo(null);
  };

  const enviar = async (texto: string) => {
    const p = texto.trim();
    if (p.length < 3 || pensando) return;
    if (!ligada || !online) return;
    setErro(''); setPensando(true); pararLeitura(); setLendo(null);
    try {
      const dados = usarDados ? montarDadosFazenda(await carregarTudo(), veDinheiro) : '';
      const r = await perguntarConsultor(fazenda!, p, dados, conversaParaEnviar(conversa));
      const nova: Troca[] = [...conversa, { pergunta: p, resposta: r.resposta, video: r.video }].slice(-GUARDAR);
      setConversa(nova); guardar(CHAVE_CONVERSA, nova);
      setRestam(r.restam);
      setPergunta('');
      const i = nova.length - 1;
      setLendo(i);
      if (!lerEmVozAlta(r.resposta, () => setLendo((x) => (x === i ? null : x)))) setLendo(null);
      setTimeout(() => resposta.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setPensando(false);
    }
  };

  const ouviu = (alternativas: string) => {
    const p = perguntaFalada(alternativas);
    if (!p) return;
    setPergunta(p);
    void enviar(p);
  };

  const apagarConversa = () => {
    if (!window.confirm('Apagar as perguntas e respostas guardadas neste celular?')) return;
    pararLeitura(); setLendo(null); setConversa([]); guardar(CHAVE_CONVERSA, []);
  };

  const pode = ligada && online && !semPro;
  const doMaisNovo = conversa.map((t, i) => ({ ...t, i })).reverse();

  return (
    <>
      <Topo titulo="BoiForteApp Consultor" />
      <main>
        <div className="dica">
          Faça sua pergunta sobre o gado, o pasto, a ração ou o app. <b>Toque no botão verde e fale</b>, ou escreva. A resposta aparece aqui e o celular lê em voz alta.
        </div>

        {!ligada && est !== undefined && (
          <div className="alerta atencao" data-testid="consultorPrecisaNuvem"><span className="ic" aria-hidden="true">☁️</span><div>
            <b>O Consultor usa a internet</b>
            {nuvemConfigurada() ? 'Ligue este celular a uma fazenda na nuvem (plano Pro) para perguntar.' : 'Ele ainda não está ligado nesta versão do app.'}
            {nuvemConfigurada() && <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={() => nav('/nuvem')}>Ligar a nuvem</button>}
          </div></div>
        )}
        {ligada && !online && (
          <div className="alerta atencao" role="status"><span className="ic" aria-hidden="true">📶</span><div>
            <b>Sem internet agora</b>O Consultor precisa de internet para responder. O resto do app continua funcionando.
          </div></div>
        )}
        {ligada && semPro && (
          <div className="alerta atencao" data-testid="consultorSemPro"><span className="ic" aria-hidden="true">⭐</span><div>
            <b>O Consultor é do plano Pro</b>Peça ao dono da fazenda para mudar de plano em Nuvem e equipe.
          </div></div>
        )}

        <div className="cartao consultor-pergunta">
          {pode && <BotaoMic tipo="texto" rotulo="Falar a pergunta" grande={pensando ? 'Pensando na resposta…' : 'Toque e faça sua pergunta'} aoOuvir={ouviu} />}
          <CampoTexto rotulo="Ou escreva a pergunta" valor={pergunta} aoMudar={(v) => setPergunta(v.slice(0, MAX_PERGUNTA))} nome="perguntaConsultor" multilinha
            placeholder="Ex.: Quanto de ração dou por dia para o lote 1?" />
          <button className="btn largo" disabled={!pode || pensando || pergunta.trim().length < 3} onClick={() => enviar(pergunta)} data-testid="perguntar">
            {pensando ? 'Pensando na resposta…' : 'Perguntar'}
          </button>
          <label className="marcar" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={usarDados} onChange={(e) => { setUsarDados(e.target.checked); guardar(CHAVE_DADOS, e.target.checked); }} />
            <span>Usar os dados da minha fazenda nas contas (lotes, pesos, trato e estoque)</span>
          </label>
          {restam != null && <p className="mudo" style={{ fontSize: 14, margin: '8px 0 0' }}>Você ainda pode fazer {restam} {restam === 1 ? 'pergunta' : 'perguntas'} hoje.</p>}
        </div>

        {erro && (
          <div className="alerta ruim" role="alert" data-testid="erroConsultor"><span className="ic" aria-hidden="true">⚠️</span><div>{erro}</div></div>
        )}

        {!conversa.length && pode && (
          <div className="cartao">
            <b>Não sabe por onde começar? Toque numa pergunta:</b>
            {PERGUNTAS_EXEMPLO.map((q) => (
              <button key={q} className="btn sec largo" style={{ marginTop: 10, textAlign: 'left', justifyContent: 'flex-start' }} disabled={pensando} onClick={() => { setPergunta(q); void enviar(q); }}>
                {q}
              </button>
            ))}
          </div>
        )}

        <div ref={resposta} />
        {doMaisNovo.map((t) => (
          <div key={t.i} className="cartao" data-testid="respostaConsultor">
            <p className="mudo" style={{ margin: '0 0 6px' }}>Você perguntou: <b style={{ display: 'inline' }}>{t.pergunta}</b></p>
            <div style={{ whiteSpace: 'pre-line', fontSize: 18, lineHeight: 1.45 }}>{t.resposta}</div>
            <BotaoVideoDaResposta codigo={t.video} />
            {leituraDisponivel() && (
              <button className="btn sec pequeno" style={{ marginTop: 10 }} onClick={() => ouvirResposta(t.i, t.resposta)}>
                {lendo === t.i ? '⏹ Parar de ler' : '🔊 Ouvir a resposta'}
              </button>
            )}
          </div>
        ))}
        {conversa.length > 0 && (
          <>
            <div className="informativo" role="note">
              <span className="ic" aria-hidden="true">🤖</span>
              <div><b>Resposta gerada por Inteligência Artificial!</b>É uma orientação. Remédio, dose e decisões grandes: confirme com seu veterinário ou técnico.</div>
            </div>
            <button className="btn sec largo" style={{ marginTop: 12 }} onClick={apagarConversa}>Apagar a conversa</button>
          </>
        )}
      </main>
    </>
  );
}

/** A IA indicou um ponto do vídeo de ajuda: botão que abre o vídeo ali (só se o vídeo existe neste app). */
function BotaoVideoDaResposta({ codigo }: { codigo?: string | null }) {
  const a = acharPasso(codigo);
  if (!a) return null;
  return (
    <Link className="btn largo" style={{ marginTop: 10 }} to={`/suporte?video=${a.video.id}&passo=${a.passo.id}`} data-testid="videoDaResposta">
      ▶ Ver no vídeo: {a.passo.titulo}
    </Link>
  );
}
