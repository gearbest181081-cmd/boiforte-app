// Cria: cadastrar vários animais de uma vez no grupo de manejo. Cada um ganha a sua ficha, para lançar prenhez, parto, peso e saída.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { CategoriaCria } from '../db';
import { brincosEmSequencia, CATEGORIA_DO_GRUPO, CATEGORIAS_CRIA, lerListaBrincos, MAX_VARIOS, nomesSemBrinco, PERMANENCIA_PADRAO } from '../cria';
import { desfazerVarios, salvarVariosCria } from '../criaDb';
import { hojeISO } from '../calc';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, CampoTexto, num, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar } from '../components/Apagar';
import { useCriaDaFazenda } from './CriaForms';
import { useCria } from './Cria';
import { FiltroFazenda } from '../components/FiltroFazenda';
import { usePapel } from '../nuvem/useNuvem';
import { mensagemDeErro } from '../erros';

type Modo = 'sequencia' | 'lista' | 'sem';
const NOMES: Record<CategoriaCria, [string, string]> = { matriz: ['matriz', 'matrizes'], novilha: ['novilha', 'novilhas'], touro: ['touro', 'touros'], bezerro: ['bezerro', 'bezerros'] };

export function VariosCria() {
  const [q] = useSearchParams();
  const nav = useNavigate();
  const aviso = useAviso();
  const apagar = useApagar();
  const papel = usePapel();
  const d = useCria();
  const doGrupo = !!q.get('grupo');
  const { d: daFazenda, nomeGrupo } = useCriaDaFazenda(doGrupo);
  const [grupoId, setGrupoId] = useState(q.get('grupo') ?? '');
  const [escolhida, setEscolhida] = useState<CategoriaCria | null>(null);
  const [modo, setModo] = useState<Modo>('sequencia');
  const [qtd, setQtd] = useState('');
  const [primeiro, setPrimeiro] = useState('');
  const [lista, setLista] = useState('');
  const [sexo, setSexo] = useState<'macho' | 'femea'>('macho');
  const [raca, setRaca] = useState('');
  const [nascimento, setNascimento] = useState('');
  const [entrada, setEntrada] = useState(hojeISO());
  const [permDigitada, setPermDigitada] = useState<string | null>(null);
  if (!d || !daFazenda) return <Topo titulo="Vários animais" />;
  if (papel === 'consultor') return (<><Topo titulo="Vários animais" /><main><p>Seu acesso é só para consulta.</p></main></>);
  const grupos = daFazenda.grupos.filter((g) => !g.encerrado);
  const grupo = grupos.find((g) => g.id === Number(grupoId));
  const categoria = escolhida ?? (grupo ? CATEGORIA_DO_GRUPO[grupo.tipo] : 'matriz');
  const permanencia = permDigitada ?? String(PERMANENCIA_PADRAO[categoria] ?? '');
  const bezerro = categoria === 'bezerro';
  const quantos = Math.round(num(qtd) ?? 0);
  // Acima do máximo não monta a lista (um zero a mais travaria o celular): o aviso explica.
  const demais = modo !== 'lista' && quantos > MAX_VARIOS;
  const sequencia = demais ? [] : brincosEmSequencia(primeiro, quantos);
  const brincos = demais ? [] : modo === 'lista' ? lerListaBrincos(lista) : modo === 'sem' ? nomesSemBrinco(categoria, quantos, d.animais) : sequencia ?? [];
  const n = brincos.length;
  const nome = (k: number) => (bezerro && sexo === 'femea' ? ['bezerra', 'bezerras'] : NOMES[categoria])[k === 1 ? 0 : 1];
  const salvar = async () => {
    if (!grupo) return aviso('Escolha o grupo de manejo.', true);
    if (demais) return aviso(`Cadastre até ${MAX_VARIOS} animais de cada vez.`, true);
    if (modo !== 'lista' && quantos < 1) return aviso('Informe quantos animais são.', true);
    if (modo === 'sequencia' && !sequencia) return aviso('Informe o primeiro brinco, com número. Ex.: 101.', true);
    if (!n) return aviso('Escreva os brincos.', true);
    try {
      const ids = await salvarVariosCria(brincos, {
        grupoId: grupo.id!, categoria, sexo: categoria === 'touro' ? 'macho' : bezerro ? sexo : 'femea', raca: raca.trim() || undefined, nascimento: nascimento || null,
        entrada: bezerro ? null : entrada || null, permanenciaMeses: bezerro ? null : Math.round(num(permanencia) ?? 0) || null, ativo: true,
      });
      nav(`/cria/grupo/${grupo.id}`, { replace: true });
      aviso(`${ids.length} ${nome(ids.length)} no grupo ${grupo.nome}.`, false, {
        rotulo: 'Desfazer', fazer: async () => { await apagar(() => desfazerVarios(ids), 'Cadastro desfeito.'); },
      });
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <>
      <Topo titulo="Vários animais de uma vez" />
      <main>
        <div className="cartao">
          {!doGrupo && <FiltroFazenda aoTrocar={() => setGrupoId('')} />}
          {grupos.length === 0 && <div className="alerta atencao"><span className="ic">🔔</span><div><b>Crie um grupo de manejo antes</b><Link to="/cria/grupo/novo">Criar grupo</Link></div></div>}
          <CampoEscolha rotulo="Grupo de manejo" nome="variosGrupo" valor={grupo ? grupoId : ''} aoMudar={setGrupoId}>
            <option value="">Escolha…</option>
            {grupos.map((g) => <option key={g.id} value={g.id}>{nomeGrupo(g)}</option>)}
          </CampoEscolha>
          <CampoEscolha rotulo="São" nome="variosCategoria" valor={categoria} aoMudar={(v) => { setEscolhida(v as CategoriaCria); setPermDigitada(null); }}>
            {Object.entries(CATEGORIAS_CRIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </CampoEscolha>
          {bezerro && (
            <>
              <Opcoes valor={sexo} aoMudar={setSexo} opcoes={[{ valor: 'macho', rotulo: 'Machos' }, { valor: 'femea', rotulo: 'Fêmeas' }]} />
              <p className="mudo">Tem dos dois? Cadastre os machos e depois as fêmeas.</p>
            </>
          )}
          <h3>Brincos</h3>
          <Opcoes tres valor={modo} aoMudar={setModo} opcoes={[{ valor: 'sequencia', rotulo: 'Em sequência' }, { valor: 'lista', rotulo: 'Fora de ordem' }, { valor: 'sem', rotulo: 'Sem brinco' }]} />
          <div style={{ height: 10 }} />
          {modo === 'lista' ? (
            <CampoTexto rotulo="Escreva ou fale os brincos" valor={lista} aoMudar={setLista} nome="variosLista" multilinha dica="Separe com espaço, vírgula ou um em cada linha. Ex.: 101, 115, 130" />
          ) : (
            <CampoNumero rotulo="Quantos animais" valor={qtd} aoMudar={setQtd} unidade="cab" nome="variosQtd" />
          )}
          {modo === 'sequencia' && <CampoTexto rotulo="Primeiro brinco" valor={primeiro} aoMudar={setPrimeiro} nome="variosPrimeiro" formato="codigo" dica="Ex.: 101. O app numera os outros: 102, 103, 104…" />}
          {demais && <div className="alerta atencao" role="status"><span className="ic">🔔</span><div>Cadastre até {MAX_VARIOS} animais de cada vez.</div></div>}
          {n > 0 && (
            <div className="dica" role="status" data-testid="variosPrevia">
              <b>{n} {nome(n)}</b>: {n === 1 ? brincos[0] : modo === 'lista' ? `${brincos.slice(0, 6).join(', ')}${n > 6 ? '…' : ''}` : `${brincos[0]} até ${brincos[n - 1]}`}.
              {modo === 'sem' ? ' É um nome provisório: quando brincar o animal, abra a ficha dele e troque.' : ''}
            </div>
          )}
          <h3>Igual para todos</h3>
          <div className="grade">
            <CampoTexto rotulo="Raça" valor={raca} aoMudar={setRaca} nome="variosRaca" />
            <CampoData rotulo="Nascimento" valor={nascimento} aoMudar={setNascimento} nome="variosNascimento" dica="Pode ser aproximado ou ficar em branco." />
          </div>
          {!bezerro && (
            <div className="grade">
              <CampoData rotulo="Entrou no rebanho" valor={entrada} aoMudar={setEntrada} nome="variosEntrada" />
              <CampoNumero rotulo="Permanência" valor={permanencia} aoMudar={setPermDigitada} unidade="meses" nome="variosPermanencia" dica="Tempo que fica no rebanho." />
            </div>
          )}
          <p className="mudo">Cada animal ganha a sua ficha. Mãe, chip e foto você completa depois, em cada um.</p>
          <div className="botoes">
            <BotaoGravar aoGravar={salvar}>{n ? `Cadastrar ${n} ${nome(n)}` : 'Cadastrar'}</BotaoGravar>
            <button type="button" className="btn sec" onClick={() => nav(-1)}>Cancelar</button>
          </div>
        </div>
      </main>
    </>
  );
}
