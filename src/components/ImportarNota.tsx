// Botão "Importar Nova Compra" do Novo Lote: a pessoa anexa o PDF (ou o XML) da nota fiscal de compra e o app
// preenche o lote. PDF com texto e XML são lidos no próprio celular (sem internet e sem custo). Nota escaneada,
// foto da nota ou PDF que o app não entendeu vão para a IA (ler-foto, tipo "nota"): só com a nuvem ligada,
// internet e plano Pro; o servidor confere login, fazenda, plano e cota.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { interpretarNota, lerDanfe, lerXmlNota, notaDaIA, pdfSemTexto, type DadosNota } from '../notaFiscal';
import { lerFoto, nuvemConfigurada } from '../nuvem/cliente';
import { useEstadoNuvem } from '../nuvem/useNuvem';
import { prepararFoto } from './Foto';
import { AvisoIA, useOnline } from './ui';
import type { LeituraNota } from '../../supabase/functions/_shared/foto';

export type ViaNota = 'pdf' | 'xml' | 'ia';
const MAX_XML = 2 * 1024 * 1024;

export function ImportarNota({ aoLer }: { aoLer: (d: DadosNota, via: ViaNota) => void }) {
  const nav = useNavigate();
  const est = useEstadoNuvem();
  const online = useOnline();
  const ref = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // imagem guardada para mandar à IA quando o celular não conseguiu ler sozinho
  const [paraIA, setParaIA] = useState<{ imagem: string; motivo: string } | null>(null);
  const [usouIA, setUsouIA] = useState(false);
  const ligada = nuvemConfigurada() && !!est?.fazenda;

  const lerComIA = async (imagem: string) => {
    setLendo('Lendo a nota com a IA…'); setErro(null);
    try {
      const r = await lerFoto<LeituraNota>(est!.fazenda!.id, 'nota', imagem, 'image/jpeg');
      if (!r.legivel) throw new Error('Não consegui ler esta nota. Tente uma foto mais nítida, de frente e com boa luz.');
      setParaIA(null); setUsouIA(true);
      aoLer(interpretarNota(notaDaIA(r)), 'ia');
    } catch (e) { setErro((e as Error).message); }
    finally { setLendo(null); }
  };

  const escolheu = async (a?: File) => {
    if (!a) return;
    setErro(null); setParaIA(null); setUsouIA(false);
    const nome = a.name.toLowerCase();
    try {
      if (nome.endsWith('.xml') || /xml/.test(a.type)) {
        if (a.size > MAX_XML) throw new Error('Este XML é grande demais para uma nota.');
        aoLer(interpretarNota(lerXmlNota(await a.text())), 'xml');
      } else if (nome.endsWith('.pdf') || a.type === 'application/pdf') {
        setLendo('Lendo a nota…');
        const { abrirPdf } = await import('../lerPdf');
        const pdf = await abrirPdf(await a.arrayBuffer());
        if (pdfSemTexto(pdf.trechos)) {
          const imagem = await pdf.imagemPagina1();
          setLendo(null);
          if (ligada && online) return void (await lerComIA(imagem));
          setParaIA({ imagem, motivo: 'Este PDF é uma nota escaneada (é uma imagem, sem texto).' });
          return;
        }
        const d = interpretarNota(lerDanfe(pdf.trechos));
        aoLer(d, 'pdf');
        // não achou o principal: oferece a leitura pela IA
        if (!d.cabecas || !d.precoCab) setParaIA({ imagem: await pdf.imagemPagina1(), motivo: `Não achei na nota: ${d.faltando.join(', ')}.` });
      } else if (a.type.startsWith('image/')) {
        const imagem = await prepararFoto(a, 2000);
        if (ligada && online) return void (await lerComIA(imagem));
        setParaIA({ imagem, motivo: 'Foto da nota precisa da leitura pela IA.' });
      } else {
        throw new Error('Escolha o PDF da nota fiscal (ou o XML que veio junto no e-mail).');
      }
    } catch (e) { setErro((e as Error).message); }
    finally { setLendo(null); if (ref.current) ref.current.value = ''; }
  };

  return (
    <div className="cartao" data-testid="importarNota">
      <input ref={ref} type="file" accept="application/pdf,.pdf,text/xml,application/xml,.xml,image/*" hidden data-testid="arquivoNota"
        onChange={(e) => escolheu(e.target.files?.[0])} />
      <button className="btn largo" disabled={!!lendo} onClick={() => ref.current?.click()}>
        {lendo ?? '📄 Importar Nova Compra'}
      </button>
      <div className="dica" style={{ marginTop: 8 }}>Anexe o PDF da nota fiscal de compra dos animais. O app preenche o lote para você conferir.</div>
      {erro && <div className="alerta ruim" style={{ marginTop: 10 }} data-testid="erroNota"><span className="ic">⚠️</span><div><b>Não deu para ler</b>{erro}</div></div>}
      {paraIA && (
        <div className="alerta atencao" style={{ marginTop: 10 }} data-testid="notaPrecisaIA"><span className="ic">🤖</span><div>
          <b>{paraIA.motivo}</b>
          {ligada
            ? <>A Inteligência Artificial do plano Pro pode ler a nota (precisa de internet).
              <button className="btn sec pequeno" style={{ marginTop: 8 }} disabled={!online || !!lendo} onClick={() => lerComIA(paraIA.imagem)}>
                {online ? 'Ler a nota com a IA' : 'Ler com a IA (precisa de internet)'}
              </button></>
            : <>Para ler nota em imagem, o app usa a Inteligência Artificial do plano Pro, com a nuvem ligada. Enquanto isso, digite os dados abaixo.
              {nuvemConfigurada() && <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={() => nav('/nuvem')}>Ligar a nuvem</button>}</>}
        </div></div>
      )}
      {usouIA && <AvisoIA />}
    </div>
  );
}
