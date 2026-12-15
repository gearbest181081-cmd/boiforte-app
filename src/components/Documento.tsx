// Mostra um texto legal (Termos, Privacidade...) na tela, a partir dos blocos de src/legal/markdown.ts.
// Também o leitor que abre por cima de tudo (na tela de entrada, no aceite e no aviso de cookies, onde as rotas
// do app ainda não estão abertas).
import { useEffect, useState, type ReactNode } from 'react';
import { blocosDoDoc, acharDoc, VERSAO_LEGAL, type DocLegal, type IdDoc } from '../legal/documentos';
import { textoCorrido, type Bloco, type Trecho } from '../legal/markdown';
import { leituraDisponivel, lerEmVozAlta, pararLeitura } from '../consultor';
import { Icone } from './ui';

function Trechos({ t, abrirDoc }: { t: Trecho[]; abrirDoc: (id: IdDoc) => void }) {
  return (
    <>
      {t.map((x, i) => {
        if (x.t === 'negrito') return <strong key={i}>{x.v}</strong>;
        if (x.t === 'link') {
          if (x.href.startsWith('doc:')) {
            const id = x.href.slice(4) as IdDoc;
            return <a key={i} href={`#/legal/${id}`} onClick={(e) => { e.preventDefault(); abrirDoc(id); }}>{x.v}</a>;
          }
          return <a key={i} href={x.href} target={x.href.startsWith('https:') ? '_blank' : undefined} rel="noopener noreferrer">{x.v}</a>;
        }
        return <span key={i}>{x.v}</span>;
      })}
    </>
  );
}

function BlocoDoc({ b, abrirDoc }: { b: Bloco; abrirDoc: (id: IdDoc) => void }) {
  const T = (t: Trecho[]) => <Trechos t={t} abrirDoc={abrirDoc} />;
  switch (b.t) {
    case 'titulo': {
      const H = (`h${b.nivel}` as 'h1' | 'h2' | 'h3');
      return <H id={b.id}>{T(b.texto)}</H>;
    }
    case 'paragrafo': return <p>{T(b.texto)}</p>;
    case 'destaque': return <div className="doc-destaque">{T(b.texto)}</div>;
    case 'lista': {
      const L = b.numerada ? 'ol' : 'ul';
      return <L>{b.itens.map((it, i) => <li key={i}>{T(it)}</li>)}</L>;
    }
    case 'tabela':
      return (
        <div className="doc-tabela">
          <table>
            <thead><tr>{b.cabeca.map((c, i) => <th key={i}>{T(c)}</th>)}</tr></thead>
            <tbody>{b.linhas.map((l, i) => <tr key={i}>{l.map((c, j) => <td key={j}>{T(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
  }
}

/** Botão que lê o texto em voz alta (voz do próprio celular, sem internet). */
export function BotaoOuvir({ texto, rotulo = 'Ouvir' }: { texto: string; rotulo?: string }) {
  const [lendo, setLendo] = useState(false);
  useEffect(() => () => pararLeitura(), []);
  if (!leituraDisponivel()) return null;
  return (
    <button type="button" className="btn sec pequeno" aria-pressed={lendo}
      onClick={() => { if (lendo) { pararLeitura(); setLendo(false); } else if (lerEmVozAlta(texto, () => setLendo(false))) setLendo(true); }}>
      {lendo ? '⏹ Parar a leitura' : `🔊 ${rotulo}`}
    </button>
  );
}

export function Documento({ doc, abrirDoc }: { doc: DocLegal; abrirDoc: (id: IdDoc) => void }) {
  const blocos = blocosDoDoc(doc);
  return (
    <article className="doc" data-testid={`doc-${doc.id}`}>
      <div className="doc-ouvir"><BotaoOuvir texto={textoCorrido(blocos)} rotulo="Ouvir o texto" /></div>
      {blocos.map((b, i) => <BlocoDoc key={i} b={b} abrirDoc={abrirDoc} />)}
      <p className="mudo doc-rodape">Versão {VERSAO_LEGAL}.</p>
    </article>
  );
}

/** Leitor por cima de tudo, com Voltar. Os links para outros documentos abrem ali mesmo. */
export function DocSobreposto({ id, aoFechar }: { id: IdDoc; aoFechar: () => void }) {
  const [pilha, setPilha] = useState<IdDoc[]>([id]);
  const doc = acharDoc(pilha[pilha.length - 1]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);
  if (!doc) return null;
  const voltar = () => (pilha.length > 1 ? setPilha((p) => p.slice(0, -1)) : aoFechar());
  return (
    <div className="doc-sobreposto" role="dialog" aria-modal="true" aria-label={doc.titulo}>
      <header className="topo">
        <button type="button" className="voltar" onClick={voltar}><Icone nome="voltar" /><span>Voltar</span></button>
        <h1>{doc.titulo}</h1>
      </header>
      <main key={doc.id}>
        <Documento doc={doc} abrirDoc={(x) => setPilha((p) => [...p, x])} />
        <button type="button" className="btn largo" onClick={aoFechar}>Fechar</button>
      </main>
    </div>
  );
}

/** Lista de links que abrem os documentos por cima (sem sair da tela). */
export function LinksDocs({ ids, children, emLinha }: { ids: IdDoc[]; children?: ReactNode; emLinha?: boolean }) {
  const [aberto, setAberto] = useState<IdDoc | null>(null);
  return (
    <>
      {children}
      <ul className={emLinha ? 'links-docs em-linha' : 'links-docs'}>
        {ids.map((id) => {
          const d = acharDoc(id)!;
          return <li key={id}><a href={`#/legal/${id}`} onClick={(e) => { e.preventDefault(); setAberto(id); }}>{emLinha ? '' : `${d.icone} `}{d.titulo}</a></li>;
        })}
      </ul>
      {aberto && <DocSobreposto id={aberto} aoFechar={() => setAberto(null)} />}
    </>
  );
}
