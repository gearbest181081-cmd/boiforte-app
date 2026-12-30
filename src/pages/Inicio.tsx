import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Atalhos } from '../components/MenuFuncoes';
import { BotaoExemplo, BotaoSairDoExemplo } from '../components/Exemplo';
import { podeVer } from '../menu';
import { paraDoAviso } from '../navegacao';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, FASES, garantirLembretesPadrao, MODO_EXEMPLO } from '../db';
import { alertasInteligentes, useEscala, useEstoque, useLotesInfo, useTudo, type LoteInfo } from '../hooks';
import { ordenarAlertas } from '../alertas';
import { fmtData, fmtGmd, fmtKg, fmtNum, hojeISO } from '../calc';
import { pesoAlvoDoLote } from '../fases';
import { Indicador, Topo } from '../components/ui';
import { AvisoInstalar } from '../components/Instalar';
import { AvisoAssinatura } from '../components/AvisoAssinatura';
import { usePapel } from '../nuvem/useNuvem';
import { nuvemConfigurada } from '../nuvem/cliente';
import { contarAnotacoes } from '../anotacoes';
import { alertasCria, ativoCria, cabecas as cabecasAnimal } from '../cria';
import { useCria } from './Cria';
import { resumoPasto } from '../pasto';
import { criaDaFazenda } from '../fazendas';
import { FiltroFazenda, PorFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

export function Inicio() {
  const props = useLiveQuery(() => db.propriedades.toArray());
  const todosLotes = useLotesInfo();
  const { ativa, nome: nomeFazenda } = useFazendaAtiva();
  const escalaToda = useEscala(hojeISO());
  const estoque = useEstoque();
  const tudo = useTudo();
  const papel = usePapel();
  const tarefas = useLiveQuery(contarAnotacoes);
  const criaToda = useCria();
  const pastoTodo = useLiveQuery(() => resumoPasto(), []);
  const [todos, setTodos] = useState(false);
  useEffect(() => { if (props?.length) garantirLembretesPadrao().catch(() => {}); }, [props?.length]);
  if (!props || !todosLotes) return <Topo titulo="BoiForteApp" voltar={false} />;

  if (props.length === 0 && MODO_EXEMPLO) {
    // apagou a fazenda do exemplo inteira: abre de novo ou sai (cadastrar a fazenda de verdade aqui iria para o exemplo)
    return (
      <>
        <Topo titulo="BoiForteApp" voltar={false} />
        <main>
          <div className="vazio">
            <div className="grande" aria-hidden="true">🧪</div>
            <h2>O exemplo ficou vazio</h2>
            <p className="mudo">Abra o exemplo de novo, do começo, ou saia dele para cadastrar a sua fazenda.</p>
          </div>
          <BotaoExemplo className="btn largo">Abrir o exemplo de novo</BotaoExemplo>
          <div style={{ marginTop: 12 }}><BotaoSairDoExemplo className="btn sec largo" /></div>
        </main>
      </>
    );
  }

  if (props.length === 0) {
    return (
      <>
        <Topo titulo="BoiForteApp" voltar={false} />
        <main>
          <AvisoInstalar />
          <AvisoAssinatura />
          <div className="vazio">
            <img src="./apple-touch-icon.png" alt="" width={96} height={96} style={{ borderRadius: 22, display: 'block', margin: '0 auto 8px' }} />
            <h2>Bem-vindo ao BoiForteApp</h2>
            <p className="mudo">Tudo o que você lançar fica guardado no celular e funciona mesmo sem internet, no meio do pasto.</p>
          </div>
          <Link to="/fazenda" className="btn largo">Começar: cadastrar minha fazenda</Link>
          {nuvemConfigurada() && <Link to="/nuvem" className="btn sec largo" style={{ marginTop: 12 }}>Recebi um convite da equipe</Link>}
          <div style={{ marginTop: 12 }}>
            <BotaoExemplo>Só quero conhecer: abrir um exemplo</BotaoExemplo>
          </div>
        </main>
      </>
    );
  }

  // com uma fazenda escolhida, tudo aqui é só dela (o estoque é um só para todas)
  const infos = todosLotes.filter((i) => !ativa || i.lote.propriedadeId === ativa);
  const escala = escalaToda?.filter((l) => !ativa || l.lote.propriedadeId === ativa);
  const cria = criaToda && criaDaFazenda(criaToda, ativa);
  const pasto = pastoTodo?.filter((r) => !ativa || r.modulo.propriedadeId === ativa);
  const cabecas = infos.reduce((s, i) => s + (i.lote.qtdCabecas || 0), 0);
  const alertasEstoque = (estoque ?? []).filter((e) => e.situacao.nivel === 'ruim' || e.situacao.nivel === 'atencao')
    .map((e) => ({ nivel: e.situacao.nivel as 'ruim' | 'atencao', titulo: `Estoque: ${e.nome}`, texto: `${e.situacao.texto} Saldo de ${fmtNum(e.situacao.saldoKg, 0)} kg.${e.tipo === 'mistura' ? ' Hora de bater nova ração.' : ''}` }));
  const criaAtivos = cria ? cria.animais.filter(ativoCria) : [];
  const criaCab = criaAtivos.reduce((s, a) => s + cabecasAnimal(a), 0);
  const alertas = ordenarAlertas([...infos.flatMap((i) => i.alertas), ...alertasEstoque, ...(tudo ? alertasInteligentes(tudo, hojeISO(), ativa) : []), ...(pasto ?? []).flatMap((r) => r.alertas),
    ...(cria && criaAtivos.length ? alertasCria({ ...cria, hoje: hojeISO() }) : [])]);
  const tratos = (escala ?? []).filter((l) => l.formula);
  const tratosFeitos = tratos.filter((l) => l.fornecimento).length;
  const comPeso = infos.filter((i) => i.resumo.pesoAtual != null);
  const pesoMedio = comPeso.length
    ? comPeso.reduce((s, i) => s + i.resumo.pesoAtual! * i.lote.qtdCabecas, 0) / Math.max(1, comPeso.reduce((s, i) => s + i.lote.qtdCabecas, 0))
    : null;

  return (
    <>
      <Topo titulo={props.length === 1 ? props[0].nome : nomeFazenda(ativa) || 'BoiForteApp'} voltar={false} />
      <main>
        <FiltroFazenda />
        <div className="grade tres">
          <Indicador rotulo="Cabeças" valor={fmtNum(cabecas, 0)} />
          <Indicador rotulo="Lotes ativos" valor={infos.length} />
          <Indicador rotulo="Peso médio" valor={pesoMedio == null ? '—' : <>{fmtNum(pesoMedio, 0)}<small> kg</small></>} />
        </div>

        {papel === 'consultor' && <div className="dica">Você está como consultor: pode olhar tudo, mas o que mudar aqui não vai para a fazenda.</div>}

        <AvisoInstalar />
        <AvisoAssinatura />

        <Atalhos />

        {tratos.length > 0 && (
          <Link to="/trato" className={`alerta ${tratosFeitos === tratos.length ? 'bom' : 'atencao'}`} style={{ textDecoration: 'none' }}>
            <span className="ic">{tratosFeitos === tratos.length ? '✅' : '🪣'}</span>
            <div><b>Trato de hoje: {tratosFeitos} de {tratos.length} lotes</b>{tratosFeitos === tratos.length ? 'Tudo fornecido.' : 'Toque para marcar o que já foi dado.'}</div>
          </Link>
        )}

        <Link to="/cria" className="alerta bom" style={{ textDecoration: 'none' }} data-testid="cartaoCria">
          <span className="ic">🐄</span>
          <div><b>Cria{criaCab ? `: ${criaCab} cabeças` : ''}</b>{criaCab
            ? `${criaAtivos.filter((a) => a.categoria === 'matriz').length} matrizes, ${criaAtivos.filter((a) => a.categoria === 'bezerro').length} bezerros. Parto, monta, desmama e IPM.`
            : 'Vacas, touros e bezerros em grupos de manejo, separado dos lotes.'}</div>
        </Link>

        {tarefas && (
          <Link to="/anotacoes" className={`alerta ${tarefas.urgentes ? 'ruim' : tarefas.abertas ? 'atencao' : 'bom'}`} style={{ textDecoration: 'none' }} data-testid="cartaoAnotacoes">
            <span className="ic">📝</span>
            <div>
              <b>{tarefas.abertas ? `Tarefas a fazer: ${tarefas.abertas}${tarefas.urgentes ? ` (${tarefas.urgentes} urgente${tarefas.urgentes > 1 ? 's' : ''})` : ''}` : 'Anotações e tarefas'}</b>
              {tarefas.abertas ? 'Toque para ver o que precisa ser corrigido.' : 'Na ronda, anote aqui o que precisa corrigir, com foto.'}
            </div>
          </Link>
        )}

        {alertas.length > 0 && (
          <>
            <h2>Avisos</h2>
            {alertas.slice(0, todos ? alertas.length : 6).map((a, i) => {
              // o aviso leva para a tela onde se resolve (pesar o lote, a aba Saúde, o piquete, o estoque…)
              const para = paraDoAviso(a, pasto);
              const corpo = <><span className="ic">{a.nivel === 'ruim' ? '⚠️' : a.nivel === 'atencao' ? '🔔' : '✅'}</span><div><b>{a.titulo}</b>{a.texto}</div></>;
              return para
                ? <Link key={i} to={para} className={`alerta ${a.nivel}`} style={{ textDecoration: 'none' }} data-testid="avisoComLink">{corpo}<span className="alerta-seta" aria-hidden="true">›</span></Link>
                : <div key={i} className={`alerta ${a.nivel}`}>{corpo}</div>;
            })}
            {alertas.length > 6 && !todos && <button className="btn sec largo" onClick={() => setTodos(true)}>Ver todos os {alertas.length} avisos</button>}
          </>
        )}

        <h2>Lotes</h2>
        {infos.length === 0 && <p className="mudo">Nenhum lote ainda. Toque em “Novo lote”.</p>}
        {infos.length === 0 && !criaCab && podeVer('gerencia', papel) && (
          <Link to="/trazer" className="alerta bom" style={{ textDecoration: 'none' }} data-testid="cartaoTrazer">
            <span className="ic">📥</span>
            <div><b>Já tem o controle numa planilha ou caderno?</b>Traga a planilha do Excel ou a foto da ficha de papel. O app mostra tudo para conferir antes de gravar.</div>
          </Link>
        )}
        <PorFazenda itens={infos} fazendaDe={(i) => i.lote.propriedadeId} cabecas={(i) => i.lote.qtdCabecas || 0}>{(i) => <CartaoLote key={i.lote.id} info={i} />}</PorFazenda>
      </main>
    </>
  );
}

/** Cartão do lote. Em "escolher o lote" (vacina, venda…), para leva direto à ação em vez da tela do lote. */
export function CartaoLote({ info, para }: { info: LoteInfo; para?: string }) {
  const { lote, resumo: r, projecao: p, alertas } = info;
  const alvo = pesoAlvoDoLote(lote); // na Cria não tem
  const pior = alertas.find((a) => a.nivel === 'ruim') ?? alertas.find((a) => a.nivel === 'atencao');
  return (
    <Link to={para ?? `/lotes/${lote.id}`} className="cartao">
      <div className="linha-lote">
        <h3>{lote.nome}</h3>
        <span className="num">{lote.qtdCabecas} cab</span>
      </div>
      <div style={{ marginBottom: 8 }}>
        <span className="etiqueta">{(FASES[lote.fase] ?? lote.fase).split(' (')[0]}</span>
        {lote.encerrado && <span className="etiqueta atencao">Encerrado</span>}
        {pior && <span className={`etiqueta ${pior.nivel}`}>{pior.nivel === 'ruim' ? 'Atenção' : 'Aviso'}</span>}
      </div>
      <div className="grade">
        <div><div className="mudo">Peso atual</div><b>{fmtKg(r.pesoAtual)}</b></div>
        <div><div className="mudo">GMD</div><b>{fmtGmd(r.gmdUltimo ?? r.gmdTotal)}</b></div>
        {alvo ? (
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="mudo">Chega a {alvo} kg</div>
            <b>{p == null ? '—' : p.jaAtingiu ? 'Já atingiu' : `${fmtData(p.dataPrevista)} (${p.diasFaltando} dias)`}</b>
          </div>
        ) : null}
      </div>
    </Link>
  );
}
