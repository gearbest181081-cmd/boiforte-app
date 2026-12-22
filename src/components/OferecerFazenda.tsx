import { useEffect, useState } from 'react';
import { MODO_EXEMPLO } from '../db';
import { minhasFazendas, nuvemConfigurada, type MinhaFazenda } from '../nuvem/cliente';
import { PAPEIS } from '../nuvem/esquema';
import { useSessao } from '../nuvem/sessao';
import { ligarFazenda, temDadosLocais } from '../nuvem/sinc';
import { sincronizarAgora, useEstadoNuvem } from '../nuvem/useNuvem';
import { useAviso } from './ui';
import { mensagemDeErro } from '../erros';

/**
 * Depois de entrar, num celular (ou navegador) vazio e sem fazenda ligada: se a conta já tem fazenda na nuvem,
 * pergunta se quer baixar. Sem isso a pessoa via o app vazio e achava que tinha perdido tudo
 * (ex.: o link de "esqueci a senha" abre no navegador, que no iPhone guarda os dados separado do app instalado).
 * Só aparece com o celular VAZIO: nada daqui é apagado ou trocado. Com dados no celular, continua pelo Menu › Nuvem.
 * No exemplo (banco separado, src/exemplo.ts) não pergunta: a fazenda não pode descer para dentro do exemplo.
 */
export const CHAVE_OFERTA = 'boiforte-oferta-fazenda';

/** Fazendas a oferecer: as que não estão pausadas. Vazio = não pergunta nada. */
export function fazendasParaOferecer(lista: MinhaFazenda[], temDados: boolean, jaRecusou: boolean): MinhaFazenda[] {
  if (temDados || jaRecusou) return [];
  return lista.filter((f) => !f.bloqueado);
}

function recusou(id: string): boolean {
  try { return (JSON.parse(localStorage.getItem(CHAVE_OFERTA) ?? '[]') as string[]).includes(id); } catch { return false; }
}
function guardarRecusa(id: string) {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_OFERTA) ?? '[]') as string[];
    localStorage.setItem(CHAVE_OFERTA, JSON.stringify([...new Set([...l, id])]));
  } catch { /* sem armazenamento */ }
}

export function OferecerFazenda() {
  const { conta } = useSessao();
  const est = useEstadoNuvem();
  const aviso = useAviso();
  const [lista, setLista] = useState<MinhaFazenda[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const semFazenda = !!est && !est.fazenda;
  const id = conta?.id ?? null;

  useEffect(() => {
    setLista([]);
    if (MODO_EXEMPLO || !nuvemConfigurada() || !id || !semFazenda || recusou(id)) return;
    let fim = false;
    (async () => {
      const temDados = await temDadosLocais();
      if (temDados || fim) return;
      const l = await minhasFazendas(); // sem internet: falha e não pergunta nada
      if (!fim) setLista(fazendasParaOferecer(l ?? [], await temDadosLocais(), recusou(id)));
    })().catch(() => {});
    return () => { fim = true; };
  }, [id, semFazenda]);

  if (MODO_EXEMPLO || !lista.length || !id || !semFazenda) return null;

  const baixar = async (f: MinhaFazenda) => {
    setOcupado(true);
    try {
      // Confere de novo: se a pessoa lançou algo enquanto a pergunta estava na tela, não troca nada.
      if (await temDadosLocais()) { setLista([]); aviso('Este celular já tem dados. Para baixar a fazenda, vá em Menu › Nuvem e equipe.', true); return; }
      await ligarFazenda({ id: f.fazenda_id, nome: f.nome, papel: f.papel }, 'baixar');
      setLista([]);
      await sincronizarAgora();
      aviso(`Pronto: dados da fazenda ${f.nome} baixados.`);
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const agoraNao = () => { guardarRecusa(id); setLista([]); };

  const uma = lista.length === 1;
  return (
    <div className="folha-fundo">
      <div className="folha" role="dialog" aria-modal="true" aria-labelledby="oferta-fazenda-titulo" data-testid="oferecerFazenda">
        <h2 id="oferta-fazenda-titulo">☁️ {uma ? 'Sua fazenda está na nuvem' : 'Suas fazendas estão na nuvem'}</h2>
        <p>
          {uma
            ? <>A fazenda <b>{lista[0].nome}</b> está guardada na nuvem. Quer trazer os dados dela para este celular?</>
            : <>Esta conta tem {lista.length} fazendas guardadas na nuvem. Qual você quer usar neste celular?</>}
        </p>
        {lista.map((f) => (
          <button key={f.fazenda_id} type="button" className="btn largo" style={{ marginTop: 10 }} disabled={ocupado} onClick={() => baixar(f)}>
            {ocupado ? 'Baixando…' : uma ? 'Baixar minha fazenda' : `Baixar ${f.nome}`}
            {!uma && <small style={{ display: 'block', fontWeight: 400 }}>{PAPEIS[f.papel].nome}</small>}
          </button>
        ))}
        <button type="button" className="btn sec largo" style={{ marginTop: 10 }} disabled={ocupado} onClick={agoraNao}>Agora não</button>
        <p className="mudo" style={{ fontSize: 14, marginTop: 10, textAlign: 'center' }}>
          Depois, se quiser, é só ir em Menu › Nuvem e equipe › Usar neste celular.
        </p>
      </div>
    </div>
  );
}
