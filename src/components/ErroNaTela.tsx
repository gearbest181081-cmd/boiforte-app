// Rede de segurança: se uma tela der erro ao desenhar, mostra um aviso com saída em vez de deixar o app em branco.
// Sem isto, qualquer erro numa tela apagava o app inteiro (também a barra de baixo) e a pessoa ficava sem saída.
import { Component, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Topo } from './ui';

class Protecao extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state: { erro: Error | null } = { erro: null };
  // Nada vai para o console no site publicado (vite.config.ts); com o app no computador (npm run dev) o React mostra o erro.
  static getDerivedStateFromError(erro: Error) { return { erro }; }
  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <>
        <Topo titulo="Algo deu errado" />
        <main data-testid="erroNaTela">
          <div className="cartao">
            <p>Esta tela não abriu por causa de um erro. Os seus dados continuam guardados no celular.</p>
            <p className="mudo">Volte ao início e tente de novo. Se continuar, avise o suporte dizendo qual tela abriu.</p>
            <Link to="/" className="btn largo" replace>Voltar ao início</Link>
          </div>
        </main>
      </>
    );
  }
}

/** Uma proteção por endereço: ao trocar de tela, a proteção recomeça e a tela nova abre normalmente. */
export function ErroNaTela({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Protecao key={pathname}>{children}</Protecao>;
}
