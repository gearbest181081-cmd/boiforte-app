import { useEffect, useRef, useState } from 'react';
import { ligarBalanca, temBluetooth } from '../balanca';
import { mensagemDeErro } from '../erros';

/** Liga numa balança Bluetooth. Cada peso parado entra sozinho na próxima linha. */
export function BotaoBalanca({ aoPesar, aoErro }: { aoPesar: (kg: number) => void; aoErro: (m: string) => void }) {
  const [ligada, setLigada] = useState<string | null>(null);
  const [ligando, setLigando] = useState(false);
  const desligar = useRef<() => void>();
  const pesar = useRef(aoPesar);
  pesar.current = aoPesar;
  // Desligar pelo botão (ou sair da tela) não é defeito: o aviso "A balança desligou" é só para quando ela cai sozinha.
  const porMim = useRef(false), naTela = useRef(true);
  useEffect(() => {
    naTela.current = true;
    return () => { naTela.current = false; porMim.current = true; desligar.current?.(); };
  }, []);
  if (!temBluetooth()) return null;
  const ligar = async () => {
    setLigando(true);
    try {
      porMim.current = false;
      const b = await ligarBalanca((kg) => pesar.current(kg), () => { setLigada(null); if (!porMim.current) aoErro('A balança desligou.'); });
      if (!naTela.current) return b.desligar(); // saiu da tela enquanto procurava
      desligar.current = b.desligar;
      setLigada(b.nome);
    } catch (e) {
      const x = e as Error;
      if (/cancel/i.test(x.message) || x.name === 'NotFoundError') return; // a pessoa fechou a lista
      aoErro(mensagemDeErro(e, 'Não consegui ligar na balança. Ligue o Bluetooth e tente de novo.'));
    } finally { setLigando(false); }
  };
  if (ligada) return (
    <div className="alerta bom" data-testid="balancaLigada"><span className="ic">⚖️</span><div><b>{ligada} ligada</b>Suba o animal e espere o peso parar.
      <button className="btn sec pequeno" style={{ marginTop: 8 }} onClick={() => { porMim.current = true; desligar.current?.(); setLigada(null); }}>Desligar balança</button></div></div>
  );
  return <button className="btn sec largo" disabled={ligando} onClick={ligar}>{ligando ? 'Procurando a balança…' : 'Ligar balança Bluetooth (teste)'}</button>;
}
