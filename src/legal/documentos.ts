// Termos, políticas e avisos do BoiForteApp. Os textos ficam em src/legal/*.md (fáceis de revisar com o advogado)
// e são mostrados no app (#/legal/<id>) e nas páginas públicas (public/<id>.html, geradas pelo teste legal.test.ts).
//
// VERSAO_LEGAL: qualquer mudança no texto aceito é uma versão nova. Quem já aceitou vê a tela de aceite de novo,
// e o servidor só registra aceite de versão que ele conhece (tabela versoes_legais, com o resumo sha256 de cada texto).
import { EMPRESA } from './empresa';
import { lerMarkdown, type Bloco } from './markdown';
import privacidade from './privacidade.md?raw';
import termosDeUso from './termos-de-uso.md?raw';
import termosDeServico from './termos-de-servico.md?raw';
import reembolso from './reembolso.md?raw';
import cookies from './cookies.md?raw';
import excluirConta from './excluir-conta.md?raw';

export const VERSAO_LEGAL = '2026-12-15';
/** Data em que a versão passa a valer, como aparece nos textos. */
export const VIGENCIA = '15/12/2026';

export type IdDoc = 'termos-de-uso' | 'termos-de-servico' | 'privacidade' | 'reembolso' | 'cookies' | 'excluir-conta';

export interface DocLegal {
  id: IdDoc;
  titulo: string;
  /** Uma linha para a lista de documentos. */
  resumo: string;
  icone: string;
  /** Página pública (site e loja de aplicativos). */
  pagina: string;
  md: string;
}

export const DOCUMENTOS: DocLegal[] = [
  { id: 'termos-de-uso', titulo: 'Termos de Uso', resumo: 'Regras para usar o app, o que ele faz e o que é proibido', icone: '📜', pagina: 'termos.html', md: termosDeUso },
  { id: 'termos-de-servico', titulo: 'Termos de Serviço', resumo: 'Planos, preços, teste grátis, renovação e cancelamento', icone: '🧾', pagina: 'termos-de-servico.html', md: termosDeServico },
  { id: 'privacidade', titulo: 'Política de Privacidade', resumo: 'Quais dados usamos, para quê, com quem e seus direitos (LGPD)', icone: '🔒', pagina: 'privacidade.html', md: privacidade },
  { id: 'reembolso', titulo: 'Reembolso e Cancelamento', resumo: 'Desistir em 7 dias, cancelar sem multa e estorno', icone: '💸', pagina: 'reembolso.html', md: reembolso },
  { id: 'cookies', titulo: 'Aviso de Cookies', resumo: 'O que o app guarda no celular (só o necessário)', icone: '🍪', pagina: 'cookies.html', md: cookies },
  { id: 'excluir-conta', titulo: 'Como apagar sua conta', resumo: 'Pelo app ou por e-mail, e o que é guardado por lei', icone: '🗑️', pagina: 'excluir-conta.html', md: excluirConta },
];

/** Os que a pessoa aceita (ou declara ter lido) na entrada. */
export const ACEITOS: IdDoc[] = ['termos-de-uso', 'termos-de-servico', 'privacidade', 'reembolso', 'cookies'];

export const acharDoc = (id: string | undefined) => DOCUMENTOS.find((d) => d.id === id) ?? null;

const falta = (o: string) => `[a preencher: ${o}]`;

/** Troca as marcas {{...}} pelos dados da empresa e da versão. */
export function preencher(md: string, e: typeof EMPRESA = EMPRESA): string {
  const valores: Record<string, string> = {
    VERSAO: VERSAO_LEGAL,
    VIGENCIA,
    RAZAO_SOCIAL: e.razaoSocial.trim() || falta('razão social'),
    DOCUMENTO: e.documento.trim() || falta('CPF ou CNPJ'),
    ENDERECO: e.endereco.trim() || falta('endereço'),
    EMAIL: e.email,
    SITE: e.site,
    ENCARREGADO: e.encarregado.trim()
      ? `${e.encarregado.trim()}, pelo e-mail ${e.email}`
      : `o contato do encarregado é o e-mail ${e.email}`,
  };
  return md.replace(/\{\{([A-Z_]+)\}\}/g, (m, k: string) => valores[k] ?? m);
}

/** Texto final do documento (com os dados da empresa), em Markdown. É este texto que tem o resumo sha256 no servidor. */
export const textoFinal = (d: DocLegal) => preencher(d.md);

const cache = new Map<IdDoc, Bloco[]>();
export function blocosDoDoc(d: DocLegal): Bloco[] {
  let b = cache.get(d.id);
  if (!b) { b = lerMarkdown(textoFinal(d)); cache.set(d.id, b); }
  return b;
}

/** Algum dado da empresa ainda falta? (os textos mostram "[a preencher]") */
export const faltaDadoDaEmpresa = () => !EMPRESA.razaoSocial.trim() || !EMPRESA.documento.trim() || !EMPRESA.endereco.trim();
