// Menu › Termos e políticas: a lista dos documentos e a leitura de cada um (#/legal/<id>).
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DOCUMENTOS, VERSAO_LEGAL, VIGENCIA, acharDoc } from '../legal/documentos';
import { aceiteLocal } from '../legal/aceite';
import { useSessao } from '../nuvem/sessao';
import { Documento } from '../components/Documento';
import { Topo } from '../components/ui';
import { EMPRESA } from '../legal/empresa';

export function Legal() {
  const { conta } = useSessao();
  const meu = conta ? aceiteLocal(conta.id) : null;
  return (
    <>
      <Topo titulo="Termos e políticas" />
      <main>
        <p className="mudo">Os combinados entre você e o BoiForteApp, em vigor desde {VIGENCIA} (versão {VERSAO_LEGAL}).</p>
        {DOCUMENTOS.map((d) => (
          <Link key={d.id} to={`/legal/${d.id}`} className="cartao item-doc" data-testid={`abrir-${d.id}`}>
            <span className="ic" aria-hidden="true">{d.icone}</span>
            <span><b>{d.titulo}</b><span className="mudo">{d.resumo}</span></span>
            <span className="alerta-seta" aria-hidden="true">›</span>
          </Link>
        ))}
        {meu && (
          <p className="mudo" data-testid="meuAceite">
            Você aceitou a versão {meu.versao} em {new Date(meu.em).toLocaleString('pt-BR')}{meu.enviado ? '.' : ' (vai para o servidor quando pegar internet).'}
          </p>
        )}
        <Link to="/privacidade" className="btn sec largo">Meus dados e privacidade</Link>
        <p className="mudo" style={{ marginTop: 16, fontSize: 15 }}>
          {EMPRESA.razaoSocial}, {EMPRESA.documento}, {EMPRESA.endereco}. Contato: <a href={`mailto:${EMPRESA.email}`}>{EMPRESA.email}</a>.
        </p>
      </main>
    </>
  );
}

export function LegalDoc() {
  const { id } = useParams();
  const nav = useNavigate();
  const doc = acharDoc(id);
  if (!doc) return <Legal />;
  return (
    <>
      <Topo titulo={doc.titulo} paraOnde="/legal" />
      <main key={doc.id}>
        <Documento doc={doc} abrirDoc={(x) => nav(`/legal/${x}`)} />
      </main>
    </>
  );
}
