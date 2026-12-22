// Botão "Importar Nova Compra" do Novo Lote: a pessoa anexa o PDF (ou o XML) da nota fiscal de compra e o app
// preenche o lote. O mesmo botão, com para="venda", vira "Importar Nota de Venda" na venda do lote (vendaNota.ts).
// PDF com texto e XML são lidos no próprio celular (sem internet e sem custo). Nota escaneada,
// foto da nota ou PDF que o app não entendeu vão para a IA (ler-foto, tipo "nota"): só com a nuvem ligada,
// internet e plano Pro; o servidor confere login, fazenda, plano e cota.
// Segurança: o app decide o que o arquivo é pelos bytes (tipoReal), não pelo nome; o PDF passa pela
// conferência de pdfSeguro.ts e o XML pela de conferirXmlNota antes de serem lidos.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { interpretarNota, lerDanfe, lerXmlNota, notaDaIA, pdfSemTexto, type DadosNota } from '../notaFiscal';
import { lerFoto, nuvemConfigurada } from '../nuvem/cliente';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { prepararFoto } from './Foto';
import { AvisoIA, useOnline } from './ui';
import { esquecerPlanoDasFazendas, faltaPro, OfertaPro, usePlanoDaFazenda } from './OfertaPro';
import { ArquivoBloqueado, BYTES_ASSINATURA, conferirXmlNota, EH_IMAGEM, tipoReal } from '../tipoArquivo';
import { MAX_PDF } from '../pdfSeguro';
import type { LeituraNota } from '../../supabase/functions/_shared/foto';
import { mensagemDeErro } from '../erros';

export type ViaNota = 'pdf' | 'xml' | 'ia';
/** Foto da nota: o app redesenha a imagem (o que estiver escondido nela fica para trás); isto só evita travar. */
const MAX_FOTO = 30 * 1024 * 1024;

const TEXTOS = {
  compra: { botao: '📄 Importar Nova Compra', dica: 'Anexe o PDF da nota fiscal de compra dos animais. O app preenche o lote para você conferir.', quem: 'a quem vendeu' },
  venda: { botao: '📄 Importar Nota de Venda', dica: 'Anexe o PDF, o XML ou a foto da nota fiscal de venda dos animais. O app preenche a venda para você conferir.', quem: 'a quem emitiu a nota' },
};

export function ImportarNota({ aoLer, para = 'compra' }: { aoLer: (d: DadosNota, via: ViaNota) => void; para?: 'compra' | 'venda' }) {
  const txt = TEXTOS[para];
  const nav = useNavigate();
  const est = useEstadoNuvem();
  const online = useOnline();
  const ref = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [erro, setErro] = useState<{ msg: string; bloqueado: boolean } | null>(null);
  // imagem guardada para mandar à IA quando o celular não conseguiu ler sozinho
  const [paraIA, setParaIA] = useState<{ imagem: string; motivo: string } | null>(null);
  const [usouIA, setUsouIA] = useState(false);
  const [oferta, setOferta] = useState(false);
  const ligada = nuvemConfigurada() && !!est?.fazenda;
  const plano = usePlanoDaFazenda(est?.fazenda?.id);

  const lerComIA = async (imagem: string, motivo = 'Esta nota precisa da leitura pela IA.') => {
    // No teste grátis e no Básico: oferece o Pro em vez de mandar para a IA (quem confere é o servidor).
    if (plano && plano !== 'pro') { setParaIA({ imagem, motivo }); setOferta(true); return; }
    setLendo('Lendo a nota com a IA…'); setErro(null);
    try {
      const r = await lerFoto<LeituraNota>(est!.fazenda!.id, 'nota', imagem, 'image/jpeg');
      if (!r.legivel) throw new Error('Não consegui ler esta nota. Tente uma foto mais nítida, de frente e com boa luz.');
      setParaIA(null); setUsouIA(true); setOferta(false);
      aoLer(interpretarNota(notaDaIA(r)), 'ia');
    } catch (e) {
      const m = mensagemDeErro(e);
      if (faltaPro(m)) { esquecerPlanoDasFazendas(); setParaIA({ imagem, motivo }); setOferta(true); }
      else setErro({ msg: m, bloqueado: false });
    }
    finally { setLendo(null); }
  };

  const escolheu = async (a?: File) => {
    if (!a) return;
    setErro(null); setParaIA(null); setUsouIA(false);
    const nome = a.name.toLowerCase();
    const pareceXml = nome.endsWith('.xml') || /xml/.test(a.type);
    const parecePdf = nome.endsWith('.pdf') || a.type === 'application/pdf';
    try {
      // o que o arquivo É de verdade (pelos bytes), e não o que o nome diz
      if (a.size > Math.max(MAX_PDF, MAX_FOTO)) throw new ArquivoBloqueado('Este arquivo é grande demais para uma nota fiscal.', 'grande', false);
      const tipo = tipoReal(new Uint8Array(await a.slice(0, BYTES_ASSINATURA).arrayBuffer()));
      if (tipo === 'xml') {
        aoLer(interpretarNota(lerXmlNota(conferirXmlNota(new Uint8Array(await a.arrayBuffer())))), 'xml');
      } else if (tipo === 'pdf') {
        setLendo('Conferindo e lendo a nota…');
        const { abrirPdf } = await import('../lerPdf');
        const pdf = await abrirPdf(await a.arrayBuffer());
        if (pdfSemTexto(pdf.trechos)) {
          const imagem = await pdf.imagemPagina1();
          setLendo(null);
          if (ligada && online) return void (await lerComIA(imagem, 'Este PDF é uma nota escaneada (é uma imagem, sem texto).'));
          setParaIA({ imagem, motivo: 'Este PDF é uma nota escaneada (é uma imagem, sem texto).' });
          return;
        }
        const d = interpretarNota(lerDanfe(pdf.trechos));
        aoLer(d, 'pdf');
        // não achou o principal: oferece a leitura pela IA
        if (!d.cabecas || !d.precoCab) setParaIA({ imagem: await pdf.imagemPagina1(), motivo: `Não achei na nota: ${d.faltando.join(', ')}.` });
      } else if (EH_IMAGEM.has(tipo)) {
        const imagem = await prepararFoto(a, 2000); // redesenhada no celular: vai só a imagem
        if (ligada && online) return void (await lerComIA(imagem, 'Foto da nota precisa da leitura pela IA.'));
        setParaIA({ imagem, motivo: 'Foto da nota precisa da leitura pela IA.' });
      } else if (parecePdf) {
        throw new ArquivoBloqueado('Este arquivo não é um PDF de verdade: só o nome diz que é. Por segurança, o app não abriu.', 'nao_e_pdf');
      } else if (pareceXml) {
        throw new ArquivoBloqueado('Este arquivo não é um XML de nota fiscal de verdade. Por segurança, o app não abriu.', 'nao_e_xml');
      } else if (tipo === 'executavel' || tipo === 'html') {
        throw new ArquivoBloqueado('Este arquivo é um programa ou página, não uma nota fiscal. Por segurança, o app não abriu.', tipo);
      } else {
        throw new Error('Escolha o PDF da nota fiscal (ou o XML que veio junto no e-mail).');
      }
    } catch (e) { setErro({ msg: mensagemDeErro(e), bloqueado: e instanceof ArquivoBloqueado && e.perigo }); }
    finally { setLendo(null); if (ref.current) ref.current.value = ''; }
  };

  return (
    <div className="cartao" data-testid="importarNota">
      <input ref={ref} type="file" accept="application/pdf,.pdf,text/xml,application/xml,.xml,image/*" hidden data-testid="arquivoNota"
        onChange={(e) => escolheu(e.target.files?.[0])} />
      <button className="btn largo" disabled={!!lendo} onClick={() => ref.current?.click()}>
        {lendo ?? txt.botao}
      </button>
      <div className="dica" style={{ marginTop: 8 }}>{txt.dica}</div>
      {erro && (erro.bloqueado
        ? <div className="alerta ruim" style={{ marginTop: 10 }} data-testid="notaBloqueada"><span className="ic">🛡️</span><div><b>Arquivo bloqueado por segurança</b>{erro.msg} Se a nota é verdadeira, peça o PDF de novo {txt.quem} ou digite os dados abaixo.</div></div>
        : <div className="alerta ruim" style={{ marginTop: 10 }} data-testid="erroNota"><span className="ic">⚠️</span><div><b>Não deu para ler</b>{erro.msg}</div></div>)}
      {paraIA && (
        <div className="alerta atencao" style={{ marginTop: 10 }} data-testid="notaPrecisaIA"><span className="ic">🤖</span><div>
          <b>{paraIA.motivo}</b>
          {ligada
            ? <>A Inteligência Artificial do plano Pro pode ler a nota (precisa de internet).
              <button className="btn sec pequeno" style={{ marginTop: 8 }} disabled={!online || !!lendo} onClick={() => lerComIA(paraIA.imagem, paraIA.motivo)}>
                {online ? 'Ler a nota com a IA' : 'Ler com a IA (precisa de internet)'}
              </button></>
            : <>Para ler nota em imagem, o app usa a Inteligência Artificial do plano Pro, com a nuvem ligada. Enquanto isso, digite os dados abaixo.
              {nuvemConfigurada() && <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={() => nav('/nuvem')}>Ligar a nuvem</button>}</>}
        </div></div>
      )}
      {oferta && <OfertaPro oQue="nota" aoFechar={() => setOferta(false)} />}
      {usouIA && <AvisoIA />}
    </div>
  );
}
