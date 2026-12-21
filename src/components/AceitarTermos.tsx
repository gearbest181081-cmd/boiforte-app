// Tela de aceite dos termos, logo depois de entrar (e de novo quando os termos mudam).
// A caixa vem desmarcada; sem marcar, o botão não funciona. O registro com data, IP e aparelho é feito no servidor.
import { useState } from 'react';
import { aceitarAgora, aceiteLocal } from '../legal/aceite';
import { ACEITOS, VERSAO_LEGAL, acharDoc, type IdDoc } from '../legal/documentos';
import { sair, type Conta } from '../nuvem/cliente';
import { emAppDeLoja } from '../loja';
import { BotaoOuvir, DocSobreposto } from './Documento';
import { useAviso } from './ui';

const TESTE_GRATIS = '30 dias grátis: nada é cobrado no teste. No começo você já deixa escolhidos o plano e a forma de pagamento; avisamos 7 dias antes do fim e, até lá, dá para mudar ou cancelar sem custo.';
/** No app da Play Store / App Store, o resumo não fala de forma de pagamento (regra das lojas). */
const TESTE_GRATIS_LOJA = '30 dias grátis: nada é cobrado no teste.';

const RESUMO = [
  'Os dados da sua fazenda são seus: você baixa ou apaga quando quiser.',
  'Não vendemos seus dados, não mostramos propaganda e não usamos rastreadores.',
  TESTE_GRATIS,
  'Se assinar: desiste em até 7 dias depois da primeira cobrança e recebe tudo de volta.',
  'Mês a mês: cancela quando quiser, sem multa. Contrato de 12 ou 24 meses: preço menor e, se sair antes do fim, paga só uma parte do desconto (no máximo R$ 30 ou R$ 120).',
  'Avisamos 7 dias antes de cada cobrança e 30 dias antes do fim do contrato.',
  'As contas do app são estimativas: confira com o veterinário, o zootecnista ou o contador antes de decidir.',
];

export function AceitarTermos({ conta, aoAceitar }: { conta: Conta; aoAceitar: () => void }) {
  const aviso = useAviso();
  const [marcado, setMarcado] = useState(false);
  const [lendo, setLendo] = useState<IdDoc | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const antes = aceiteLocal(conta.id);
  const resumo = emAppDeLoja() ? RESUMO.map((r) => (r === TESTE_GRATIS ? TESTE_GRATIS_LOJA : r)) : RESUMO;
  const mudou = !!antes && antes.versao !== VERSAO_LEGAL;
  const aceitar = async () => {
    if (!marcado) { aviso('Marque a caixa “Li e aceito” para continuar.', true); return; }
    setOcupado(true);
    try {
      const r = await aceitarAgora(conta.id);
      aviso(r === 'enviado' ? 'Pronto! Aceite registrado.' : 'Pronto! O aceite fica guardado e vai para o servidor quando pegar internet.');
      aoAceitar();
    } finally { setOcupado(false); }
  };
  const naoAceito = async () => {
    if (!window.confirm('Sem aceitar os termos não dá para usar o BoiForteApp. Sair da conta?')) return;
    await sair().catch(() => {});
  };
  return (
    <>
      <header className="topo"><h1>BoiForteApp</h1></header>
      <main className="entrada" data-testid="aceitarTermos">
        <div className="vazio" style={{ paddingBottom: 4 }}>
          <div className="grande">📜</div>
          <h2>{mudou ? 'Atualizamos os termos' : 'Antes de começar'}</h2>
          <p className="mudo">{mudou
            ? 'Os termos e a política de privacidade mudaram. Leia o resumo e aceite para continuar.'
            : 'Leia o resumo e aceite os termos para usar o BoiForteApp.'}</p>
        </div>
        <div className="cartao">
          <h3>Em poucas palavras</h3>
          <ul className="resumo-termos">{resumo.map((r) => <li key={r}>{r}</li>)}</ul>
          <BotaoOuvir texto={resumo.join(' ')} rotulo="Ouvir o resumo" />
        </div>
        <div className="cartao">
          <h3>Leia os textos completos</h3>
          <ul className="links-docs">
            {ACEITOS.map((id) => {
              const d = acharDoc(id)!;
              return <li key={id}><a href={`#/legal/${id}`} onClick={(e) => { e.preventDefault(); setLendo(id); }}>{d.icone} {d.titulo}</a></li>;
            })}
          </ul>
        </div>
        <label className="marcar aceite-caixa" data-testid="caixaAceite">
          <input type="checkbox" checked={marcado} onChange={(e) => setMarcado(e.target.checked)} />
          <span>Tenho 18 anos ou mais. <b>Li e aceito</b> os Termos de Uso e os Termos de Serviço (com a Política de Reembolso), e li a Política de Privacidade e o Aviso de Cookies.</span>
        </label>
        <button className="btn largo" disabled={!marcado || ocupado} onClick={aceitar}>Aceitar e continuar</button>
        <button className="btn sec largo" style={{ marginTop: 12 }} disabled={ocupado} onClick={naoAceito}>Não aceito (sair)</button>
        <p className="mudo" style={{ marginTop: 14, fontSize: 14 }}>
          Versão {VERSAO_LEGAL}. Guardamos o registro do seu aceite (data, hora, endereço IP e aparelho) para provar o que foi combinado.
          Dúvidas: boiforteapp@gmail.com.
        </p>
      </main>
      {lendo && <DocSobreposto id={lendo} aoFechar={() => setLendo(null)} />}
    </>
  );
}
