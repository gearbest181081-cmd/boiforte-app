// Aviso de cookies na primeira vez que o app abre (também na tela de entrada).
// O app só usa armazenamento estritamente necessário, então o aviso informa e não pede escolha (ver src/legal/cookies.md).
import { useState } from 'react';
import { VERSAO_LEGAL } from '../legal/documentos';
import { DocSobreposto } from './Documento';

const CHAVE = 'boiforte-aviso-cookies';

function jaViu(): boolean { try { return localStorage.getItem(CHAVE) === VERSAO_LEGAL; } catch { return true; } }

export function AvisoCookies() {
  const [mostrar, setMostrar] = useState(() => !jaViu());
  const [lendo, setLendo] = useState(false);
  if (!mostrar) return null;
  const entendi = () => { try { localStorage.setItem(CHAVE, VERSAO_LEGAL); } catch { /* sem armazenamento */ } setMostrar(false); };
  return (
    <>
      <div className="aviso-cookies" role="region" aria-label="Aviso de cookies" data-testid="avisoCookies">
        <p><span aria-hidden="true">🍪 </span>O BoiForteApp guarda no seu celular só o necessário para funcionar (sua entrada, seus dados e o uso sem internet). <b>Não usamos cookies de propaganda nem rastreadores.</b></p>
        <div className="botoes">
          <button className="btn pequeno" onClick={entendi}>Entendi</button>
          <button className="btn sec pequeno" onClick={() => setLendo(true)}>Saiba mais</button>
        </div>
      </div>
      {lendo && <DocSobreposto id="cookies" aoFechar={() => setLendo(false)} />}
    </>
  );
}
