// Botão "ler pela foto": tira/escolhe a foto, diminui no próprio celular e manda para o servidor ler.
// A leitura acontece no servidor: precisa da nuvem ligada e de internet. Com "sempre", o botão aparece
// mesmo sem nuvem e explica o que falta.
import { useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { lerFoto, nuvemConfigurada } from '../nuvem/cliente';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { AvisoIA, useOnline } from './ui';
import { esquecerPlanoDasFazendas, faltaPro, OfertaPro, usePlanoDaFazenda } from './OfertaPro';
import type { TipoFoto } from '../../supabase/functions/_shared/foto';

/** Diminui a foto para no máximo 1600 px e devolve JPEG em base64 (sem o prefixo data:). */
export async function prepararFoto(arquivo: File, lado = 1600): Promise<string> {
  const img = await abrirImagem(arquivo);
  const f = Math.min(1, lado / Math.max(img.largura, img.altura));
  const c = document.createElement('canvas');
  c.width = Math.round(img.largura * f); c.height = Math.round(img.altura * f);
  c.getContext('2d')!.drawImage(img.fonte, 0, 0, c.width, c.height);
  img.fechar();
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/**
 * Abre a foto escolhida. Algumas fotos da galeria (HEIC do iPhone, por exemplo) o createImageBitmap não abre,
 * mas o navegador mostra num <img>: então tenta o segundo jeito antes de desistir.
 */
async function abrirImagem(arquivo: File): Promise<{ fonte: CanvasImageSource; largura: number; altura: number; fechar: () => void }> {
  try {
    const bmp = await createImageBitmap(arquivo);
    return { fonte: bmp, largura: bmp.width, altura: bmp.height, fechar: () => bmp.close?.() };
  } catch {
    const url = URL.createObjectURL(arquivo);
    try {
      const el = new Image();
      el.src = url;
      await el.decode();
      return { fonte: el, largura: el.naturalWidth, altura: el.naturalHeight, fechar: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error('Não consegui abrir esta foto. Tire uma foto nova pela câmera ou escolha outra.');
    }
  }
}

// Licença do produtor para abrir as fotos do celular: pedida uma vez, na primeira vez que ele toca em "galeria".
// O navegador não tem um pedido de permissão próprio para a galeria (quem escolhe a foto é o seletor do sistema),
// por isso o próprio app explica e pergunta antes. Fica guardado neste celular.
const CHAVE_GALERIA = 'boiforte-galeria-ok';
export function galeriaLiberada(): boolean {
  try { return localStorage.getItem(CHAVE_GALERIA) === '1'; } catch { return false; }
}
function liberarGaleria() { try { localStorage.setItem(CHAVE_GALERIA, '1'); } catch { /* sem armazenamento: pergunta de novo da próxima vez */ } }

export function BotaoFoto<T>({ tipo, rotulo, aoLer, aoErro, sempre, lado = 1600, classe = 'btn sec largo', semAvisoIA, galeria }: {
  tipo: TipoFoto; rotulo: string; aoLer: (r: T) => void; aoErro: (m: string) => void; sempre?: boolean;
  /** Tamanho máximo da foto (px). A ficha escrita à mão precisa de mais detalhe. */
  lado?: number; classe?: string; semAvisoIA?: boolean;
  /** Mostra também o botão de escolher uma foto já tirada, da galeria do celular (texto do botão, ou true para o padrão). */
  galeria?: string | boolean;
}) {
  const nav = useNavigate();
  const [explicar, setExplicar] = useState(false);
  const est = useEstadoNuvem();
  const online = useOnline();
  const ref = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [oferta, setOferta] = useState(false);
  const plano = usePlanoDaFazenda(est?.fazenda?.id);
  const rotuloGaleria = galeria === true ? '🖼️ Escolher foto da galeria' : galeria || null;
  const ligada = nuvemConfigurada() && !!est?.fazenda;
  // No teste grátis e no Básico, oferece o Pro antes de abrir a câmera (a IA é do Pro pago; quem confere é o servidor).
  const podeIA = () => {
    if (plano && plano !== 'pro') { setOferta(true); return false; }
    return true;
  };
  const oQue = tipo === 'rotulo' ? 'os valores do rótulo' : tipo === 'brinco' ? 'o número do brinco' : tipo === 'ficha' ? 'os dados ou use uma planilha' : 'o peso que aparece na balança';
  if (!ligada) {
    if (!sempre || est === undefined) return null;
    return (
      <>
        <button className={classe} onClick={() => setExplicar(true)}>{rotulo}</button>
        {rotuloGaleria && <button className={classe} style={{ marginTop: 8 }} onClick={() => setExplicar(true)}>{rotuloGaleria}</button>}
        {explicar && (
          <div className="alerta atencao" data-testid="fotoPrecisaNuvem"><span className="ic">☁️</span><div>
            <b>A leitura por foto usa a internet</b>
            {nuvemConfigurada() ? `Ligue este celular a uma fazenda na nuvem (plano Pro) para usar. Enquanto isso, digite ${oQue}.` : `Ela ainda não está ligada nesta versão do app. Por enquanto, digite ${oQue}.`}
            {nuvemConfigurada() && <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={() => nav('/nuvem')}>Ligar a nuvem</button>}
          </div></div>
        )}
      </>
    );
  }
  const escolheu = async (a?: File) => {
    if (!a) return;
    setLendo(true);
    try { aoLer(await lerFoto<T>(est!.fazenda!.id, tipo, await prepararFoto(a, lado), 'image/jpeg')); }
    catch (e) {
      const m = (e as Error).message;
      if (faltaPro(m)) { esquecerPlanoDasFazendas(); setOferta(true); } else aoErro(m);
    }
    finally {
      setLendo(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <>
      <input ref={ref} type="file" accept="image/*" capture={tipo === 'ficha' ? undefined : 'environment'} hidden onChange={(e) => escolheu(e.target.files?.[0])} />
      <button className={classe} disabled={lendo || !online} onClick={() => { if (podeIA()) ref.current?.click(); }}>
        {lendo ? 'Lendo a foto…' : online ? rotulo : `${rotulo} (precisa de internet)`}
      </button>
      {rotuloGaleria && (
        <BotaoGaleria rotulo={online ? rotuloGaleria : `${rotuloGaleria} (precisa de internet)`} classe={classe} estilo={{ marginTop: 8 }}
          desligado={lendo || !online} aoEscolher={escolheu} antes={podeIA}
          explicacao="Você escolhe uma foto da tabela. O BoiForteApp só usa a foto que você escolher, para ler os números. As outras fotos não saem do celular." />
      )}
      {oferta && <OfertaPro oQue="foto" aoFechar={() => setOferta(false)} />}
      {!semAvisoIA && <AvisoIA />}
    </>
  );
}

/** Botão "Escolher foto da galeria": abre as fotos já tiradas do celular. Na primeira vez, o app explica e pede licença
 *  (fica guardado neste celular, chave boiforte-galeria-ok). Usado na leitura por foto e nos cadastros com foto. */
export function BotaoGaleria({ rotulo = '🖼️ Escolher foto da galeria', classe = 'btn sec', estilo, desligado, aoEscolher, explicacao, testid = 'fotoDaGaleria', antes }: {
  rotulo?: string; classe?: string; estilo?: CSSProperties; desligado?: boolean;
  aoEscolher: (arquivo?: File) => void | Promise<void>;
  /** Conferência antes de abrir a galeria (false = não abre). */
  antes?: () => boolean;
  /** O que o app faz com a foto escolhida (aparece no pedido de licença). */
  explicacao: string; testid?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [pedir, setPedir] = useState(false);
  // O clique no seletor tem de sair do toque do produtor: por isso abre direto daqui, sem esperar outra tela.
  const abrir = () => {
    if (antes && !antes()) return;
    if (galeriaLiberada()) { ref.current?.click(); return; }
    setPedir(true);
  };
  const permitir = () => { liberarGaleria(); setPedir(false); ref.current?.click(); };
  const escolheu = async (a?: File) => {
    try { await aoEscolher(a); } finally { if (ref.current) ref.current.value = ''; }
  };
  return (
    <>
      {/* Sem "capture": no celular abre a galeria (ou deixa escolher entre galeria e câmera). */}
      <input ref={ref} type="file" accept="image/*" hidden data-testid={testid} onChange={(e) => escolheu(e.target.files?.[0])} />
      <button type="button" className={classe} style={estilo} disabled={desligado} onClick={abrir}>{rotulo}</button>
      {pedir && (
        <div className="alerta atencao" role="dialog" aria-label="Permitir abrir as fotos" data-testid="pedirGaleria" style={{ flexBasis: '100%' }}><span className="ic">🖼️</span><div>
          <b>Posso abrir as fotos do seu celular?</b>
          {explicacao} Se o celular perguntar de novo, toque em Permitir.
          <div className="botoes" style={{ margin: '10px 0 0' }}>
            <button type="button" className="btn" onClick={permitir}>Permitir</button>
            <button type="button" className="btn sec" onClick={() => setPedir(false)}>Agora não</button>
          </div>
        </div></div>
      )}
    </>
  );
}
