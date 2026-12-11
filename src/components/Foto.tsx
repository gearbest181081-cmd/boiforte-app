// Botão "ler pela foto": tira/escolhe a foto, diminui no próprio celular e manda para o servidor ler.
// A leitura acontece no servidor: precisa da nuvem ligada e de internet. Com "sempre", o botão aparece
// mesmo sem nuvem e explica o que falta.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { lerFoto, nuvemConfigurada } from '../nuvem/cliente';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { AvisoIA, useOnline } from './ui';
import type { TipoFoto } from '../../supabase/functions/_shared/foto';

/** Diminui a foto para no máximo 1600 px e devolve JPEG em base64 (sem o prefixo data:). */
export async function prepararFoto(arquivo: File, lado = 1600): Promise<string> {
  const bmp = await createImageBitmap(arquivo);
  const f = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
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
  const refGaleria = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [pedirGaleria, setPedirGaleria] = useState(false);
  const rotuloGaleria = galeria === true ? '🖼️ Escolher foto da galeria' : galeria || null;
  const ligada = nuvemConfigurada() && !!est?.fazenda;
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
    catch (e) { aoErro((e as Error).message); }
    finally {
      setLendo(false);
      if (ref.current) ref.current.value = '';
      if (refGaleria.current) refGaleria.current.value = '';
    }
  };
  // O clique no seletor tem de sair do toque do produtor: por isso abre direto daqui, sem esperar outra tela.
  const abrirGaleria = () => {
    if (galeriaLiberada()) { refGaleria.current?.click(); return; }
    setPedirGaleria(true);
  };
  const permitirGaleria = () => {
    liberarGaleria();
    setPedirGaleria(false);
    refGaleria.current?.click();
  };
  return (
    <>
      <input ref={ref} type="file" accept="image/*" capture={tipo === 'ficha' ? undefined : 'environment'} hidden onChange={(e) => escolheu(e.target.files?.[0])} />
      <button className={classe} disabled={lendo || !online} onClick={() => ref.current?.click()}>
        {lendo ? 'Lendo a foto…' : online ? rotulo : `${rotulo} (precisa de internet)`}
      </button>
      {rotuloGaleria && (
        <>
          {/* Sem "capture": no celular abre a galeria (ou deixa escolher entre galeria e câmera). */}
          <input ref={refGaleria} type="file" accept="image/*" hidden data-testid="fotoDaGaleria" onChange={(e) => escolheu(e.target.files?.[0])} />
          <button className={classe} style={{ marginTop: 8 }} disabled={lendo || !online} onClick={abrirGaleria}>
            {online ? rotuloGaleria : `${rotuloGaleria} (precisa de internet)`}
          </button>
          {pedirGaleria && (
            <div className="alerta atencao" role="dialog" aria-label="Permitir abrir as fotos" data-testid="pedirGaleria"><span className="ic">🖼️</span><div>
              <b>Posso abrir as fotos do seu celular?</b>
              Você escolhe uma foto da tabela. O BoiForteApp só usa a foto que você escolher, para ler os números. As outras fotos não saem do celular. Se o celular perguntar de novo, toque em Permitir.
              <div className="botoes" style={{ margin: '10px 0 0' }}>
                <button type="button" className="btn" onClick={permitirGaleria}>Permitir</button>
                <button type="button" className="btn sec" onClick={() => setPedirGaleria(false)}>Agora não</button>
              </div>
            </div></div>
          )}
        </>
      )}
      {!semAvisoIA && <AvisoIA />}
    </>
  );
}
