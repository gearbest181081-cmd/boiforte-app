import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './menu.css';
import { nuvemConfigurada, sb } from './nuvem/cliente';
import { escutarInstalar } from './instalar';
import { lojaDoApp, marcarLoja } from './loja';

// Aberto pelo app da Play Store (?loja=play): guarda antes que o endereço seja trocado.
marcarLoja();

// O Android avisa uma vez só que dá para instalar: escuta antes de abrir as telas.
escutarInstalar();

// Chegou pelo link do e-mail de entrada: a biblioteca da nuvem lê a sessão do endereço e o app abre no início.
if (nuvemConfigurada() && /access_token=|error_description=/.test(location.hash)) {
  sb().then((c) => c.auth.getSession()).finally(() => { location.replace(location.pathname + '#/'); });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Guarda o app no celular para abrir sem internet.
// No app do iPhone os arquivos já vão dentro do aplicativo: não precisa (e o iPhone não deixa) service worker.
if ('serviceWorker' in navigator && import.meta.env.PROD && lojaDoApp() !== 'appstore') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
// Pede ao navegador para não apagar os dados quando o celular ficar sem espaço.
navigator.storage?.persist?.().catch(() => {});
