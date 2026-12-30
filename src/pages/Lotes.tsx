import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLotesInfo } from '../hooks';
import { Opcoes, Topo } from '../components/ui';
import { FiltroFazenda, PorFazenda, useFazendaAtiva } from '../components/FiltroFazenda';
import { CartaoLote } from './Inicio';
import { ESCOLHER_LOTE, escolhaValida, podeVer } from '../menu';
import { usePapel } from '../nuvem/useNuvem';

export function Lotes() {
  const [filtro, setFiltro] = useState<'ativos' | 'encerrados'>('ativos');
  // ?escolher=saude|venda|compra|relatorio|fase: veio do Início ou do Menu e só falta dizer qual lote
  const [params] = useSearchParams();
  const escolha = escolhaValida(params.get('escolher'));
  const papel = usePapel();
  // quem não pode fazer a ação (ex.: vaqueiro em "venda") vê a lista normal
  const acao = escolha && (papel === undefined || podeVer(ESCOLHER_LOTE[escolha].acesso, papel)) ? ESCOLHER_LOTE[escolha] : null;
  const { ativa, nome } = useFazendaAtiva();
  const todos = useLotesInfo(!acao && filtro === 'encerrados')?.filter((i) => !ativa || i.lote.propriedadeId === ativa);
  const naFazenda = ativa ? ` na ${nome(ativa)}` : '';
  // "Encerrados" mostra só os encerrados; "Ativos" só os ativos (os dois nunca se misturam)
  const infos = !acao && filtro === 'encerrados' ? todos?.filter((i) => i.lote.encerrado) : todos;
  const podeCriar = papel !== undefined && podeVer('gerencia', papel); // vaqueiro e consultor não cadastram lote
  if (acao) {
    return (
      <>
        <Topo titulo={acao.titulo} />
        <main>
          <FiltroFazenda />
          <div className="dica" data-testid="escolherLote"><b>Escolha o lote.</b> {acao.texto}</div>
          {infos?.length === 0 && <p className="mudo">Nenhum lote ativo{naFazenda}.</p>}
          <PorFazenda itens={infos ?? []} fazendaDe={(i) => i.lote.propriedadeId} cabecas={(i) => i.lote.qtdCabecas || 0}>{(i) => <CartaoLote key={i.lote.id} info={i} para={acao.para(i.lote.id!)} />}</PorFazenda>
          {podeCriar && (escolha === 'compra' || infos?.length === 0) && <Link to="/lotes/novo" className="btn sec largo">+ Cadastrar lote novo</Link>}
        </main>
      </>
    );
  }
  return (
    <>
      <Topo titulo="Lotes" />
      <main>
        {podeCriar && <Link to="/lotes/novo" className="btn largo" style={{ marginBottom: 14 }}>+ Novo lote</Link>}
        <FiltroFazenda />
        <Opcoes valor={filtro} aoMudar={setFiltro} opcoes={[{ valor: 'ativos', rotulo: 'Ativos' }, { valor: 'encerrados', rotulo: 'Encerrados' }]} />
        <div style={{ height: 14 }} />
        {infos?.length === 0 && <p className="mudo">{filtro === 'encerrados' ? 'Nenhum lote encerrado' : 'Nenhum lote cadastrado'}{naFazenda}.</p>}
        <PorFazenda itens={infos ?? []} fazendaDe={(i) => i.lote.propriedadeId} cabecas={(i) => i.lote.qtdCabecas || 0}>{(i) => <CartaoLote key={i.lote.id} info={i} />}</PorFazenda>
      </main>
    </>
  );
}
