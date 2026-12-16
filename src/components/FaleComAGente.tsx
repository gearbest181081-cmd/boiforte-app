// Contato com o suporte do BoiForteApp: WhatsApp, telefone, e-mail e a IA do app (Consultor).
// A mensagem já vai escrita com a dúvida da pessoa; nada da fazenda vai junto. Usado na tela Suporte e na tela de entrada.
import { Link } from 'react-router-dom';
import { CONTATO_SUPORTE, linkEmail, linkTelefone, linkWhatsApp, mensagemSuporte, telefoneTexto } from '../suporte';
import { useAviso } from './ui';
import '../suporte.css';

export function FaleComAGente({ duvida = '', tela = '', comIA = true }: { duvida?: string; tela?: string; comIA?: boolean }) {
  const aviso = useAviso();
  const texto = mensagemSuporte(duvida, tela);
  const whats = linkWhatsApp(CONTATO_SUPORTE.whatsapp, texto);
  const tel = linkTelefone(CONTATO_SUPORTE.telefone);
  const email = linkEmail(CONTATO_SUPORTE.email, 'Dúvida no BoiForteApp', texto);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(CONTATO_SUPORTE.email); aviso('E-mail copiado. Cole no seu aplicativo de e-mail.'); }
    catch { aviso(`Anote o e-mail: ${CONTATO_SUPORTE.email}`); }
  };
  return (
    <div className="cartao fale-conosco" data-testid="faleComAGente">
      <h3>Fale com a gente</h3>
      <p className="mudo" style={{ marginTop: 0 }}>Uma pessoa do suporte do BoiForteApp responde{duvida.trim() ? '. Sua dúvida já vai escrita na mensagem.' : '.'}</p>
      {whats && <a className="btn largo whats" href={whats} target="_blank" rel="noopener noreferrer" data-testid="suporteWhatsApp">💬 Chamar no WhatsApp</a>}
      {tel && <a className="btn sec largo" href={tel} data-testid="suporteLigar">📞 Ligar: {telefoneTexto(CONTATO_SUPORTE.telefone)}</a>}
      <a className="btn sec largo" href={email} data-testid="suporteEmail">✉️ Mandar e-mail</a>
      <p className="fale-email">
        <span>{CONTATO_SUPORTE.email}</span>
        <button type="button" className="btn sec pequeno" onClick={copiar}>Copiar</button>
      </p>
      {comIA && (
        <Link className="btn sec largo" to={`/consultor${duvida.trim() ? `?p=${encodeURIComponent(duvida.trim().slice(0, 300))}` : ''}`} data-testid="suporteIA">
          🤖 Perguntar à IA do app (Consultor)
        </Link>
      )}
      {comIA && <small className="mudo">A IA responde na hora e ensina o caminho no app. Precisa de internet (plano Pro).</small>}
      <p className="mudo fale-cuidado">Nunca mande senha, código de entrada ou dados de cartão por mensagem. O suporte nunca pede isso.</p>
    </div>
  );
}
