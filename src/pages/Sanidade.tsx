import { useEffect, useState } from 'react';
import { FiltroFazenda, useFazendaAtiva } from '../components/FiltroFazenda';
import { sanidadeDaFazenda } from '../fazendas';
import { Link } from 'react-router-dom';
import { usePodeCadastrar, usePodeLancar } from '../nuvem/useNuvem';
import { useLiveQuery } from 'dexie-react-hooks';
import { concluirEventoSanitario, db, excluirEventoSanitario, excluirRegistro, garantirLembretesPadrao, lancarAplicacao, type EventoSanitario, type Lote } from '../db';
import { emCarencia, eventosSanidadeAtivos, pendenciasSanidade, proximaData, TIPOS_SANIDADE, type TipoSanidade } from '../sanidade';
import { fmtData, hojeISO } from '../calc';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, CampoTexto, num, numReais, Opcoes, Topo, useAviso } from '../components/ui';
import { rs } from './Nutricao';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { mensagemDeErro } from '../erros';

/** Aba "Saúde" dentro do lote. */
export function LoteSanidade({ lote }: { lote: Lote }) {
  return <SanidadeDe alvo={{ loteId: lote.id! }} qtd={lote.qtdCabecas} />;
}

/** Onde a aplicação foi feita: um lote (Recria/Engorda), um grupo de manejo ou um animal da Cria. */
export type AlvoSanidade = { loteId: number } | { grupoId: number } | { animalId: number };

/** Aplicações e agendamentos de um lote, grupo de manejo ou animal. */
export function SanidadeDe({ alvo, qtd }: { alvo: AlvoSanidade; qtd: number }) {
  const [campo, valor] = Object.entries(alvo)[0] as ['loteId' | 'grupoId' | 'animalId', number];
  const eventos = useLiveQuery(() => db.sanidade.filter((e) => e[campo] === valor).toArray(), [campo, valor]);
  const [novo, setNovo] = useState(false);
  const aviso = useAviso();
  const apagar = useApagar();
  const podeLancar = usePodeLancar(); // o consultor só olha
  if (!eventos) return null;
  const concluir = async (e: EventoSanitario) => {
    try { await concluirEventoSanitario(e.id!, hojeISO()); aviso(e.repetirDias ? 'Feito. A próxima dose já ficou agendada.' : 'Marcado como feito.'); }
    catch (err) { aviso(mensagemDeErro(err), true); }
  };
  const hoje = hojeISO();
  const car = emCarencia(eventos.map((e) => ({ ...e, loteId: -1 })), -1, hoje);
  const agendados = eventos.filter((e) => !e.feito).sort((a, b) => a.data.localeCompare(b.data));
  const feitos = eventos.filter((e) => e.feito).sort((a, b) => b.data.localeCompare(a.data));
  return (
    <>
      {car ? (
        <div className="alerta ruim"><span className="ic">⛔</span><div><b>Em carência até {fmtData(car.data)}</b>Por causa de {car.produto}. Não mande para o abate antes dessa data.</div></div>
      ) : <div className="alerta bom"><span className="ic">✅</span><div><b>Sem carência</b>Nenhum produto aplicado impede o abate hoje.</div></div>}
      {novo ? <FormEvento alvo={alvo} qtd={qtd} aoTerminar={() => setNovo(false)} /> : podeLancar && <button className="btn largo" style={{ marginBottom: 14 }} onClick={() => setNovo(true)}>+ Aplicação ou agendamento</button>}
      {agendados.length > 0 && <h2>Agendado</h2>}
      {agendados.map((e) => (
        <div key={e.id} className="cartao">
          <div className="linha-lote"><b>{e.produto}</b><span className={`etiqueta ${e.data < hoje ? 'ruim' : 'atencao'}`}>{e.data < hoje ? 'atrasado' : fmtData(e.data)}</span></div>
          <p className="mudo">{TIPOS_SANIDADE[e.tipo]}{e.dose ? ` · ${e.dose}` : ''}{e.repetirDias ? ` · repete a cada ${e.repetirDias} dias` : ''}</p>
          {podeLancar && <div className="botoes" style={{ margin: 0 }}>
            <BotaoGravar className="btn pequeno" aoGravar={() => concluir(e)}>Feito hoje</BotaoGravar>
            <button className="btn perigo pequeno" onClick={async () => { if (window.confirm(`Apagar este agendamento? ${VAI_PARA_LIXEIRA}`)) await apagar(() => excluirEventoSanitario(e.id!), 'Agendamento apagado.'); }}>Apagar</button>
          </div>}
        </div>
      ))}
      <h2>Histórico</h2>
      {feitos.length === 0 && <p className="mudo">Nenhuma aplicação registrada.</p>}
      {feitos.length > 0 && (
        <div className="cartao rolagem">
          <table className="tab">
            <thead><tr><th>Data</th><th>Produto</th><th className="n">Carência</th><th /></tr></thead>
            <tbody>
              {feitos.map((e) => (
                <tr key={e.id}>
                  <td>{fmtData(e.data)}</td>
                  <td>{e.produto}<div className="mudo" style={{ fontSize: 13 }}>{TIPOS_SANIDADE[e.tipo]}{e.custo ? ` · ${rs(e.custo)}` : ''}</div></td>
                  <td className="n">{e.carenciaDias ? `${e.carenciaDias} d` : '—'}</td>
                  <td>{podeLancar && <button className="remover" aria-label="Apagar aplicação" onClick={async () => { if (window.confirm(`Apagar esta aplicação (e a despesa dela)? ${VAI_PARA_LIXEIRA}`)) await apagar(() => excluirEventoSanitario(e.id!), 'Aplicação apagada.'); }}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function FormEvento({ alvo, qtd, aoTerminar }: { alvo: AlvoSanidade; qtd: number; aoTerminar: () => void }) {
  const aviso = useAviso();
  const [feito, setFeito] = useState<'feito' | 'agendar'>('feito');
  const [tipo, setTipo] = useState<TipoSanidade>('vacina');
  const [produto, setProduto] = useState('');
  const [dose, setDose] = useState('');
  const [data, setData] = useState(hojeISO());
  const [custo, setCusto] = useState('');
  const [carencia, setCarencia] = useState('');
  const [repetir, setRepetir] = useState('');
  const salvar = async () => {
    if (!produto.trim()) return aviso('Informe o produto.', true);
    try {
      const repetirDias = num(repetir) ? Math.round(num(repetir)!) : undefined;
      await lancarAplicacao({
        ...alvo, data, feito: feito === 'feito', tipo, produto: produto.trim(), dose: dose.trim() || undefined, qtdAnimais: qtd,
        custo: numReais(custo) ?? undefined, carenciaDias: num(carencia) != null ? Math.round(num(carencia)!) : undefined, repetirDias,
      });
      aviso(feito === 'feito' ? 'Aplicação registrada.' : 'Agendado.');
      aoTerminar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <div className="cartao">
      <Opcoes valor={feito} aoMudar={setFeito} opcoes={[{ valor: 'feito', rotulo: 'Já apliquei' }, { valor: 'agendar', rotulo: 'Agendar' }]} />
      <div style={{ height: 12 }} />
      <CampoEscolha rotulo="Tipo" nome="sanTipo" valor={tipo} aoMudar={(v) => setTipo(v as TipoSanidade)}>
        {Object.entries(TIPOS_SANIDADE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </CampoEscolha>
      <CampoTexto rotulo="Produto" valor={produto} aoMudar={setProduto} nome="sanProduto" />
      <CampoTexto rotulo="Dose (opcional)" valor={dose} aoMudar={setDose} nome="sanDose" />
      <CampoData rotulo={feito === 'feito' ? 'Data da aplicação' : 'Data marcada'} valor={data} aoMudar={setData} nome="sanData" />
      <CampoNumero rotulo="Custo total" valor={custo} aoMudar={setCusto} unidade="R$" nome="sanCusto" dica="Entra como despesa de sanidade do lote." />
      <CampoNumero rotulo="Carência para abate" valor={carencia} aoMudar={setCarencia} unidade="dias" nome="sanCarencia" dica="Está na bula. O app avisa até quando não pode abater." />
      <CampoNumero rotulo="Repetir a cada" valor={repetir} aoMudar={setRepetir} unidade="dias" nome="sanRepetir" dica="Ex.: reforço em 30 dias, vermífugo a cada 90. Deixe vazio se não repete." />
      <div className="botoes"><BotaoGravar aoGravar={salvar}>Salvar</BotaoGravar><button className="btn sec" onClick={aoTerminar}>Cancelar</button></div>
    </div>
  );
}

/** Tela geral de sanidade: agenda de todos os lotes e lembretes do calendário. */
export function Sanidade() {
  useEffect(() => { garantirLembretesPadrao().catch(() => {}); }, []);
  const dados = useLiveQuery(async () => ({ eventos: await db.sanidade.toArray(), lotes: await db.lotes.toArray(), lembretes: await db.lembretes.toArray(), grupos: await db.grupos.toArray(), animais: await db.animais.toArray() }));
  const { ativa } = useFazendaAtiva();
  const aviso = useAviso();
  const apagar = useApagar();
  const [titulo, setTitulo] = useState('');
  const [mes, setMes] = useState('5');
  const [dia, setDia] = useState('31');
  const podeLancar = usePodeLancar();
  const podeCadastrar = usePodeCadastrar(); // lembretes do calendário: dono e gerente
  if (!dados) return <Topo titulo="Sanidade" voltar />;
  const hoje = hojeISO();
  const pend = pendenciasSanidade(eventosSanidadeAtivos(sanidadeDaFazenda(dados.eventos, dados, ativa), dados.lotes, dados.grupos, dados.animais), [], hoje, 30);
  const carencias = dados.lotes.filter((l) => !l.encerrado && (!ativa || l.propriedadeId === ativa)).map((l) => ({ l, c: emCarencia(dados.eventos, l.id!, hoje) })).filter((x) => x.c);
  const addLembrete = async () => {
    if (!titulo.trim()) return aviso('Escreva o lembrete.', true);
    try { await db.lembretes.add({ titulo: titulo.trim(), mes: Number(mes), dia: Number(dia), antecedenciaDias: 15, criadoEm: Date.now() }); setTitulo(''); }
    catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <>
      <Topo titulo="Sanidade" voltar />
      <main>
        <FiltroFazenda />
        {podeLancar && <Link to="/lotes?escolher=saude" className="btn largo" data-testid="sanLancar">💉 Lançar vacina ou remédio</Link>}
        <h2>Próximos 30 dias</h2>
        {pend.length === 0 && <p className="mudo">Nada agendado. Para lançar ou agendar uma dose, toque em <b>Lançar vacina ou remédio</b> e escolha o lote.</p>}
        {pend.map((p, i) => {
          // a dose marcada leva para a aba Saúde do lote, onde tem o botão "Feito hoje"
          const corpo = <><span className="ic">{p.nivel === 'ruim' ? '⚠️' : '💉'}</span><div><b>{p.titulo}</b>{p.texto}</div></>;
          return p.loteId
            ? <Link key={i} to={`/lotes/${p.loteId}?aba=saude`} className={`alerta ${p.nivel}`} style={{ textDecoration: 'none' }}>{corpo}<span className="alerta-seta" aria-hidden="true">›</span></Link>
            : <div key={i} className={`alerta ${p.nivel}`}>{corpo}</div>;
        })}
        {carencias.length > 0 && <h2>Lotes em carência</h2>}
        {carencias.map(({ l, c }) => <Link key={l.id} to={`/lotes/${l.id}?aba=saude`} className="cartao linha-lote"><span>{l.nome}<div className="mudo">{c!.produto}</div></span><b>até {fmtData(c!.data)} ›</b></Link>)}

        <h2>Calendário do ano</h2>
        <div className="dica">Prazos de declaração do rebanho e campanhas mudam de estado para estado. Confira com a agência de defesa agropecuária e ajuste aqui.</div>
        {dados.lembretes.map((l) => (
          <div key={l.id} className="cartao linha-lote">
            <span>{l.titulo}<div className="mudo">próximo: {fmtData(proximaData(l, hoje))}{l.obs ? ` · ${l.obs}` : ''}</div></span>
            {podeCadastrar && <button className="remover" aria-label="Apagar lembrete" onClick={() => apagar(() => excluirRegistro('lembretes', l.id!), `Lembrete "${l.titulo}" apagado.`)}>×</button>}
          </div>
        ))}
        {podeCadastrar && <div className="cartao">
          <h3>Novo lembrete anual</h3>
          <CampoTexto rotulo="Lembrete" valor={titulo} aoMudar={setTitulo} nome="lembTitulo" />
          <div className="grade">
            <CampoNumero rotulo="Dia" valor={dia} aoMudar={(v) => setDia(v.replace(/\D/g, '').slice(0, 2))} nome="lembDia" />
            <CampoEscolha rotulo="Mês" valor={mes} aoMudar={setMes} nome="lembMes">
              {['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </CampoEscolha>
          </div>
          <BotaoGravar className="btn sec largo" aoGravar={addLembrete}>Adicionar lembrete</BotaoGravar>
        </div>}
      </main>
    </>
  );
}
