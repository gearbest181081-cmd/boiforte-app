import { useState } from 'react';
import { useInstalar } from '../instalar';

/** Desenho do botão Compartilhar do iPhone (quadrado com seta para cima). */
export function IconeCompartilhar({ tam = 26 }: { tam?: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="#0a84ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="botão Compartilhar" role="img" style={{ verticalAlign: 'middle' }}>
      <path d="M8 9H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-2" />
      <path d="M12 15V3" /><path d="M8 7l4-4 4 4" />
    </svg>
  );
}

/** Desenho do "Adicionar à Tela de Início" (quadrado com +). */
export function IconeAdicionar({ tam = 24 }: { tam?: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-label="Adicionar à Tela de Início" role="img" style={{ verticalAlign: 'middle' }}>
      <rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" />
    </svg>
  );
}

function PassosIphone() {
  return (
    <ol className="passos-instalar">
      <li>Toque no botão <b>Compartilhar</b> <IconeCompartilhar />, embaixo da tela.<br /><span className="mudo">No iPhone mais novo, toque antes nos três pontinhos <b>•••</b>.</span></li>
      <li>Desça a lista e toque em <b>Adicionar à Tela de Início</b> <IconeAdicionar />.<br /><span className="mudo">Se não aparecer, toque em <b>Ver mais</b>.</span></li>
      <li>Toque em <b>Adicionar</b>, no canto de cima.</li>
      <li>Pronto: feche o Safari e abra o BoiForteApp <b>sempre pelo ícone do boi</b>. Na primeira vez ele pode pedir para entrar de novo.</li>
    </ol>
  );
}

function AbrirNoSafari() {
  const [copiado, setCopiado] = useState(false);
  const endereco = location.href.split('#')[0];
  return (
    <>
      <p style={{ fontSize: 17, marginTop: 12 }}>No iPhone, o ícone só pode ser criado pelo <b>Safari</b> (a bússola azul 🧭).</p>
      <ol className="passos-instalar">
        <li>Toque em <b>Copiar endereço</b> aqui embaixo.</li>
        <li>Abra o <b>Safari</b>, toque na barra de endereço, segure e escolha <b>Colar e Ir</b>.</li>
        <li>Lá, o BoiForteApp mostra o passo a passo do ícone.</li>
      </ol>
      <button className="btn sec largo" onClick={async () => {
        try { await navigator.clipboard.writeText(endereco); setCopiado(true); } catch { window.prompt('Copie o endereço:', endereco); }
      }}>{copiado ? 'Endereço copiado ✓' : 'Copiar endereço'}</button>
    </>
  );
}

/** Botão grande para baixar da loja do celular (Google Play ou App Store). */
function BotaoLoja({ link, plataforma }: { link: string; plataforma: string }) {
  return (
    <a className="btn largo" style={{ marginTop: 12 }} href={link} target="_blank" rel="noopener noreferrer" data-testid="baixarDaLoja">
      {plataforma === 'iphone' ? 'Baixar na App Store' : 'Baixar no Google Play'}
    </a>
  );
}

/** Explicação completa, usada no Menu › Instalar no celular. */
export function ComoInstalar() {
  const i = useInstalar();
  if (i.emAppDeLoja) return <p className="mudo">Você já está no aplicativo do BoiForteApp.</p>;
  if (i.linkLoja) {
    return (
      <>
        <p className="mudo">Baixe o BoiForteApp da loja do seu celular. Depois, abra pelo ícone do boi e entre com o mesmo e-mail: seus dados vêm junto pela nuvem.</p>
        <BotaoLoja link={i.linkLoja} plataforma={i.plataforma} />
      </>
    );
  }
  if (i.instalado) return <p className="mudo">O BoiForteApp já está instalado neste celular. Abra pelo ícone na tela inicial.</p>;
  return (
    <>
      <p className="mudo">Coloca o BoiForteApp na tela inicial, como os outros aplicativos, e abre sem internet.</p>
      {i.podeInstalarNaHora ? (
        <button className="btn largo" onClick={() => { i.instalarAgora(); }}>Instalar BoiForteApp</button>
      ) : i.plataforma === 'iphone' ? (
        i.foraDoSafari ? <AbrirNoSafari /> : <PassosIphone />
      ) : (
        <p style={{ fontSize: 16 }}>No Android (Chrome): menu <b>⋮</b> → <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.<br />No iPhone (Safari): botão <b>Compartilhar</b> <IconeCompartilhar tam={20} /> → <b>Adicionar à Tela de Início</b>.</p>
      )}
    </>
  );
}

/** Cartão da tela inicial: só no celular, só fora do app instalado, e some quando a pessoa fecha. */
export function AvisoInstalar() {
  const i = useInstalar();
  // A loja do celular já tem o app: oferece baixar de lá (também para quem usa o ícone do site), menos dentro do próprio app.
  if (i.linkLoja && !i.emAppDeLoja) {
    if (i.fechadoLoja) return null;
    return (
      <div className="cartao aviso-instalar" data-testid="avisoInstalar">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <img src="./apple-touch-icon.png" alt="" width={52} height={52} style={{ borderRadius: 12, flex: 'none' }} />
          <div>
            <h3 style={{ margin: 0 }}>Baixe o aplicativo BoiForteApp</h3>
            <p className="mudo" style={{ margin: '2px 0 0' }}>Grátis na {i.plataforma === 'iphone' ? 'App Store' : 'Google Play'}. Entre com o mesmo e-mail: seus dados vêm junto.</p>
          </div>
        </div>
        <BotaoLoja link={i.linkLoja} plataforma={i.plataforma} />
        <div className="botoes" style={{ marginBottom: 0 }}>
          <button className="btn sec pequeno" onClick={() => i.fecharLoja(false)}>Agora não</button>
          <button className="btn sec pequeno" onClick={() => i.fecharLoja(true)}>Já baixei</button>
        </div>
      </div>
    );
  }
  if (i.instalado || i.fechado) return null;
  if (i.plataforma === 'android' && !i.podeInstalarNaHora) return null;
  if (i.plataforma === 'outro') return null;
  return (
    <div className="cartao aviso-instalar" data-testid="avisoInstalar">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <img src="./apple-touch-icon.png" alt="" width={52} height={52} style={{ borderRadius: 12, flex: 'none' }} />
        <div>
          <h3 style={{ margin: 0 }}>Pôr o BoiForteApp na tela do celular</h3>
          <p className="mudo" style={{ margin: '2px 0 0' }}>Fica com o ícone do boi e abre direto, mesmo sem internet.</p>
        </div>
      </div>
      {i.podeInstalarNaHora ? (
        <button className="btn largo" style={{ marginTop: 12 }} onClick={() => { i.instalarAgora(); }}>Instalar BoiForteApp</button>
      ) : i.foraDoSafari ? <AbrirNoSafari /> : <PassosIphone />}
      <div className="botoes" style={{ marginBottom: 0 }}>
        <button className="btn sec pequeno" onClick={() => i.fechar(false)}>Agora não</button>
        {i.plataforma === 'iphone' && <button className="btn sec pequeno" onClick={() => i.fechar(true)}>Já coloquei</button>}
      </div>
    </div>
  );
}
