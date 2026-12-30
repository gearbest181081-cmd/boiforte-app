import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, desfazerFornecimento, desfazerFornecimentos, registrarFornecimento, registrarFornecimentos, type DadosFornecimento } from '../db';
import { abertosDoLote, DIAS_BUSCA_ABERTOS, fornecimentoDaConta, useDiasEmAberto, useEscala, type DiaEmAberto, type LinhaEscala } from '../hooks';
import { fmtData, fmtNum, hojeISO, somaDias } from '../calc';
import { AvisoNutricao, CampoEscolha, CampoNumero, EntradaData, num, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar } from '../components/Apagar';
import { rs } from './Nutricao';
import { useVeDinheiro } from '../nuvem/useNuvem';
import { mensagemDeErro } from '../erros';
import { FiltroFazenda, useFazendaAtiva } from '../components/FiltroFazenda';

/** Lote escolhido no filtro, nome e por que ele não aparece no dia (se for o caso). */
type Filtro = { id: number; nome: string; foraDoDia: string | null } | null;

export function Trato() {
  const [data, setData] = useState(hojeISO());
  const escala = useEscala(data);
  const [busca, setBusca] = useSearchParams();
  // Filtro por lote (pedido do Luiz, 2026-12-08). Fica no endereço (/trato?lote=ID): o Voltar e o link do lote mantêm a escolha.
  const loteId = Number(busca.get('lote')) || null;
  // a consulta devolve o id junto: enquanto não volta, useLiveQuery ainda traz o resultado do lote anterior
  const busca1 = useLiveQuery(async () => ({ id: loteId, lote: loteId ? (await db.lotes.get(loteId)) ?? null : null }), [loteId]);
  const loteEscolhido = busca1 && busca1.id === loteId ? busca1.lote : undefined;
  const escolherLote = (id: number | null) => setBusca((b) => {
    const n = new URLSearchParams(b);
    if (id) n.set('lote', String(id)); else n.delete('lote');
    return n;
  }, { replace: true });
  // lote apagado (ou id que não existe): volta para todos
  useEffect(() => { if (loteId && loteEscolhido === null) escolherLote(null); }, [loteId, loteEscolhido]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtro: Filtro = loteId && loteEscolhido ? {
    id: loteId, nome: loteEscolhido.nome,
    foraDoDia: !escala || escala.some((l) => l.lote.id === loteId) ? null
      : loteEscolhido.encerrado ? `O ${loteEscolhido.nome} está encerrado, não tem mais trato.`
      : `O ${loteEscolhido.nome} só entrou em ${fmtData(loteEscolhido.dataEntrada)}. Em ${fmtData(data)} ele ainda não tinha trato.`,
  } : null;
  // um lote escolhido vale mais que a fazenda (o link do lote abre o trato dele, seja de qual fazenda for)
  const { ativa } = useFazendaAtiva();
  const fazenda = loteId ? null : ativa;
  const naFazenda = (l: LinhaEscala) => !ativa || l.lote.propriedadeId === ativa;
  const doFiltro = (l: LinhaEscala) => (filtro ? l.lote.id === filtro.id : !fazenda || naFazenda(l));

  const comDieta = escala?.filter((l) => l.formula && doFiltro(l)) ?? [];
  const semDieta = escala?.filter((l) => !l.formula && doFiltro(l)) ?? [];
  const feitos = comDieta.filter((l) => l.fornecimento).length;
  const marcarTodos = useMarcarTodos();
  // em aberto no dia e com a conta do app: dá para marcar todos de uma vez
  const prontos = comDieta.filter((l) => !l.fornecimento && !l.conta.falta && l.pesoRef);
  const verNoEndereco = busca.get('ver');
  const [verAbertos, setVerAbertos] = useState(verNoEndereco === 'abertos');
  useEffect(() => { if (verNoEndereco === 'abertos') setVerAbertos(true); }, [verNoEndereco]); // veio do Menu › Tratos em aberto
  const kgs = useKgDigitado();

  // Total por mistura (o que o vaqueiro precisa levar). Lote já marcado conta o que foi fornecido de verdade.
  const porMistura = new Map<string, number>();
  comDieta.forEach((l) => porMistura.set(l.formula!.nome, (porMistura.get(l.formula!.nome) ?? 0) + (l.fornecimento ? l.fornecimento.kgFornecido : num(kgs.texto(data, l)) ?? 0)));

  // Lista do seletor: os lotes do dia; o escolhido entra mesmo se não estiver no dia (ainda não tinha entrado / encerrado).
  const opcoesLote = (escala ?? []).filter(naFazenda).map((l) => ({ id: l.lote.id!, nome: l.lote.nome + (l.formula ? '' : ' (sem dieta)') }));
  if (filtro && !opcoesLote.some((o) => o.id === filtro.id)) opcoesLote.push({ id: filtro.id, nome: filtro.nome });
  const mostraSeletor = opcoesLote.length > 1 || !!filtro;

  return (
    <>
      <Topo titulo="Trato do dia" />
      <main>
        <AvisoNutricao />
        <div style={{ display: 'grid', gridTemplateColumns: '48px minmax(0, 1fr) 48px', gap: 8, marginBottom: 14 }}>
          <button className="btn sec pequeno" aria-label="Dia anterior" onClick={() => setData((d) => somaDias(d, -1))}>‹</button>
          <EntradaData valor={data} aoMudar={(v) => v && setData(v)} aria-label="Data do trato" rotuloVoz="data do trato" />
          <button className="btn sec pequeno" aria-label="Próximo dia" onClick={() => setData((d) => somaDias(d, 1))}>›</button>
        </div>

        <FiltroFazenda aoTrocar={() => escolherLote(null)} />
        {mostraSeletor && (
          <div className="cartao" data-testid="filtroLote" style={filtro ? { borderColor: 'var(--verde)', borderWidth: 2 } : undefined}>
            <CampoEscolha rotulo="Ver o trato de qual lote?" nome="loteTrato" valor={filtro ? String(filtro.id) : ''} aoMudar={(v) => escolherLote(Number(v) || null)}
              dica={filtro ? undefined : 'Escolha um lote para ver só o trato dele.'}>
              <option value="">Todos os lotes</option>
              {opcoesLote.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </CampoEscolha>
            {filtro && (
              <>
                <p style={{ margin: '0 0 10px' }} data-testid="avisoFiltroLote">Mostrando só o <b>{filtro.nome}</b>. Os outros lotes estão escondidos.</p>
                <button className="btn sec largo" onClick={() => escolherLote(null)} data-testid="verTodosLotes">Mostrar todos os lotes</button>
              </>
            )}
          </div>
        )}
        {filtro?.foraDoDia && <div className="dica">{filtro.foraDoDia}</div>}

        {comDieta.length > 0 && (
          <div className="cartao">
            <div className="linha-lote"><b>{data === hojeISO() ? 'Hoje' : fmtData(data)}</b><span className={`etiqueta ${feitos === comDieta.length ? '' : 'atencao'}`}>{filtro && comDieta.length === 1 ? (feitos ? 'Feito' : 'Falta dar') : `${feitos} de ${comDieta.length} feitos`}</span></div>
            {[...porMistura].map(([nome, kg]) => <div key={nome} className="linha-lote" data-testid="totalMistura"><span>{nome}</span><b>{fmtNum(kg, 0)} kg</b></div>)}
            {feitos > 0 && <p className="mudo" style={{ margin: '4px 0 0' }}>Lotes já marcados contam o que foi fornecido.</p>}
            {prontos.length > 1 && (
              <button className="btn sec largo" style={{ marginTop: 10 }} data-testid="marcarTodosDia"
                onClick={async () => {
                  const r = kgs.paraGravar(prontos.map((l) => ({ data, l })));
                  if (await marcarTodos(r, `os ${prontos.length} lotes ${data === hojeISO() ? 'de hoje' : `de ${fmtData(data)}`}`, 'que está no cartão de cada lote')) kgs.limpar(prontos.map((l) => ({ data, l })));
                }}>
                ☑ Marcar todos deste dia ({prontos.length} lotes)
              </button>
            )}
          </div>
        )}

        <TratosEmAberto aberto={verAbertos} setAberto={setVerAbertos} irPara={(d) => { setData(d); window.scrollTo({ top: 0 }); }} kgs={kgs} filtro={filtro} fazenda={fazenda} />

        {comDieta.map((l) => <CartaoTrato key={`${l.lote.id}-${data}`} linha={l} data={data} kgs={kgs} />)}

        {escala && comDieta.length === 0 && !filtro && (
          <div className="dica">Nenhum lote com dieta definida{ativa ? ' nesta fazenda' : ''}. Crie a fórmula em <Link to="/nutricao">Nutrição</Link> e escolha a dieta em cada lote (Editar lote).</div>
        )}
        {semDieta.length > 0 && (
          <>
            <h2>Sem dieta definida</h2>
            {semDieta.map((l) => (
              <Link key={l.lote.id} to={`/lotes/${l.lote.id}/editar`} className="cartao linha-lote"><span>{l.lote.nome}</span><span className="mudo">definir dieta ›</span></Link>
            ))}
          </>
        )}
      </main>
    </>
  );
}

/** Texto do campo de kg com a conta do app (ex.: "1234,5"). */
const textoKg = (kg: number) => (kg ? fmtNum(kg, 1).replace(/\./g, '') : '');

type ParaGravar = { lista: DadosFornecimento[]; erro: string | null };

/**
 * O que a pessoa digitou em "Quanto foi no cocho", por dia e lote. Fica na tela inteira: o cartão do lote, o
 * "Marcar todos deste dia" e os "Tratos em aberto" usam o mesmo valor. Sem nada digitado, vale a conta do app.
 * Pedido do Luiz (2026-12-04): o que baixa no estoque e entra no custo é sempre o confirmado, nunca o previsto.
 */
function useKgDigitado() {
  const [digitado, setDigitado] = useState<Map<string, string>>(() => new Map());
  const chave = (data: string, l: LinhaEscala) => `${data}|${l.lote.id}`;
  const texto = (data: string, l: LinhaEscala) => digitado.get(chave(data, l)) ?? textoKg(l.kgTotal);
  const mudar = (data: string, l: LinhaEscala, v: string) => setDigitado((m) => new Map(m).set(chave(data, l), v));
  const limpar = (itens: { data: string; l: LinhaEscala }[]) => setDigitado((m) => { const n = new Map(m); for (const x of itens) n.delete(chave(x.data, x.l)); return n; });
  const paraGravar = (itens: { data: string; l: LinhaEscala }[]): ParaGravar => {
    const lista: DadosFornecimento[] = [];
    for (const { data, l } of itens) {
      const kg = num(texto(data, l));
      if (kg == null || kg < 0) return { lista: [], erro: `Informe quantos kg foram fornecidos ao ${l.lote.nome} em ${fmtData(data)}.` };
      lista.push(fornecimentoDaConta(l, data, kg));
    }
    return { lista, erro: null };
  };
  return { texto, mudar, limpar, paraGravar };
}
type KgDigitado = ReturnType<typeof useKgDigitado>;

/**
 * Marca vários tratos de uma vez, cada um com o kg confirmado na tela. Pergunta antes e o aviso tem "Desfazer".
 * Devolve true se marcou.
 */
function useMarcarTodos() {
  const aviso = useAviso();
  return async ({ lista, erro }: ParaGravar, oQue: string, deOnde: string): Promise<boolean> => {
    if (erro) { aviso(erro, true); return false; }
    if (!lista.length) { aviso('Nenhum trato escolhido.', true); return false; }
    const kg = lista.reduce((s, x) => s + x.kgFornecido, 0);
    if (!window.confirm(`Marcar ${oQue} como fornecido? São ${lista.length} trato${lista.length === 1 ? '' : 's'}, ${fmtNum(kg, 0)} kg no total, cada um com a quantidade ${deOnde}. O estoque baixa.`)) return false;
    try {
      const r = await registrarFornecimentos(lista);
      const n = r.marcados.length;
      aviso(`${n} trato${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'} como fornecido${n === 1 ? '' : 's'}.${r.pulados ? ` ${r.pulados} já estava${r.pulados === 1 ? '' : 'm'} marcado${r.pulados === 1 ? '' : 's'}.` : ''}`, false, n ? {
        rotulo: 'Desfazer',
        fazer: async () => {
          try { await desfazerFornecimentos(r.marcados); aviso('Pronto, os tratos voltaram a ficar em aberto. O estoque voltou.'); }
          catch (e) { aviso(mensagemDeErro(e), true); }
        },
      } : undefined);
      return true;
    } catch (e) { aviso(mensagemDeErro(e), true); return false; }
  };
}

/** Busca os dias com trato em aberto e marca todos (ou os escolhidos) de uma vez. */
function TratosEmAberto({ aberto, setAberto, irPara, kgs, filtro, fazenda }: { aberto: boolean; setAberto: (v: boolean) => void; irPara: (data: string) => void; kgs: KgDigitado; filtro: Filtro; fazenda: number | null }) {
  const [dias, setDias] = useState<string>('15');
  const todos = useDiasEmAberto(Number(dias), hojeISO(), fazenda);
  // com um lote escolhido no filtro, só os dias e o kg desse lote; "Marcar" só marca os dele
  const lista = todos && abertosDoLote(todos, filtro?.id ?? null);
  const veDinheiro = useVeDinheiro();
  const marcarTodos = useMarcarTodos();
  const [ocupado, setOcupado] = useState(false);
  // o que NÃO vai ser marcado (dia|lote). Começa com tudo escolhido.
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [abertoDia, setAbertoDia] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (aberto) ref.current?.scrollIntoView({ block: 'start' }); }, [aberto]);
  const chave = (d: string, l: LinhaEscala) => `${d}|${l.lote.id}`;
  const escolhidos = (lista ?? []).flatMap((d) => d.abertos.filter((l) => !fora.has(chave(d.data, l))).map((l) => ({ data: d.data, l })));
  const total = (lista ?? []).reduce((s, d) => s + d.abertos.length + d.semConta.length, 0);
  const trocar = (ks: string[], marcar: boolean) => setFora((f) => { const n = new Set(f); for (const k of ks) { if (marcar) n.delete(k); else n.add(k); } return n; });
  // trocou o lote do filtro: começa de novo com tudo escolhido
  useEffect(() => { setFora(new Set()); setAbertoDia(null); }, [filtro?.id, fazenda]);
  const doLote = filtro ? ` do ${filtro.nome}` : '';

  const marcar = async () => {
    setOcupado(true);
    try {
      if (await marcarTodos(kgs.paraGravar(escolhidos), `os tratos em aberto${doLote} escolhidos (${new Set(escolhidos.map((x) => x.data)).size} dias)`, filtro ? 'que está na lista' : 'que está na lista (abra "ver lotes" para conferir ou mudar)')) {
        setFora(new Set());
        kgs.limpar(escolhidos);
      }
    }
    finally { setOcupado(false); }
  };

  return (
    <div className="cartao" ref={ref} data-testid="tratosEmAberto">
      <button className="btn sec largo" onClick={() => setAberto(!aberto)} aria-expanded={aberto}>
        📋 Tratos em aberto{doLote}{lista && lista.length ? ` (${lista.length} dia${lista.length === 1 ? '' : 's'})` : ''} {aberto ? '▲' : '▼'}
      </button>
      {aberto && (
        <>
          {filtro
            ? <p className="mudo" style={{ marginTop: 10 }}>Dias em que o {filtro.nome} ficou sem o trato marcado. Confira os kg de cada dia (já vem a conta do app; mude se deu outra quantidade), tire o dia que não foi dado e marque todos de uma vez.</p>
            : <p className="mudo" style={{ marginTop: 10 }}>Dias em que algum lote com dieta ficou sem o trato marcado. Toque em "ver lotes" para conferir os kg de cada lote (já vem a conta do app; mude se deu outra quantidade), tire o que não foi dado e marque todos de uma vez.</p>}
          <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Procurar nos últimos</span>
            <Opcoes tres valor={dias} aoMudar={(v) => { setDias(v); setFora(new Set()); }} opcoes={DIAS_BUSCA_ABERTOS.map((n) => ({ valor: String(n), rotulo: `${n} dias` }))} />
          </div>
          {lista && lista.length === 0 && <div className="alerta bom"><span className="ic">✅</span><div><b>Nenhum trato em aberto</b>Todos os tratos{doLote} dos últimos {dias} dias estão marcados.</div></div>}
          {lista?.map((d) => (
            <DiaAberto key={d.data} d={d} veDinheiro={veDinheiro} chave={chave} fora={fora} trocar={trocar} kgs={kgs} umLote={!!filtro}
              aberto={abertoDia === d.data} abrir={() => setAbertoDia(abertoDia === d.data ? null : d.data)} irPara={() => irPara(d.data)} />
          ))}
          {lista && lista.length > 0 && (
            <>
              {total > escolhidos.length && <p className="mudo">{total - escolhidos.length} {filtro ? `dia${total - escolhidos.length === 1 ? '' : 's'}` : `trato${total - escolhidos.length === 1 ? '' : 's'}`} fora da marcação (desmarcado ou sem a conta do app).</p>}
              <button className="btn largo" onClick={marcar} disabled={ocupado || !escolhidos.length} data-testid="marcarTodosAbertos">
                ☑ Marcar {escolhidos.length} trato{escolhidos.length === 1 ? '' : 's'} como fornecido{escolhidos.length === 1 ? '' : 's'}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function DiaAberto({ d, veDinheiro, chave, fora, trocar, aberto, abrir, irPara, kgs, umLote }: {
  d: DiaEmAberto; veDinheiro: boolean; chave: (d: string, l: LinhaEscala) => string; fora: Set<string>; trocar: (ks: string[], marcar: boolean) => void;
  aberto: boolean; abrir: () => void; irPara: () => void; kgs: KgDigitado;
  /** filtro de um lote só: o kg do dia já aparece direto, sem "ver lotes" e sem o quadradinho repetido do lote */
  umLote?: boolean;
}) {
  const ks = d.abertos.map((l) => chave(d.data, l));
  const dentro = ks.filter((k) => !fora.has(k)).length;
  const escolhidos = d.abertos.filter((l) => !fora.has(chave(d.data, l)));
  const kgDe = (l: LinhaEscala) => num(kgs.texto(d.data, l)) ?? 0;
  const kg = escolhidos.reduce((s, l) => s + kgDe(l), 0);
  // custo pelo kg confirmado (o R$/kg é o da conta do app)
  const custo = escolhidos.reduce((s, l) => s + (l.kgTotal > 0 ? (l.custoPrevisto / l.kgTotal) * kgDe(l) : 0), 0);
  const emAberto = d.abertos.length + d.semConta.length;
  return (
    <div className="linha-insumo" data-testid="diaAberto">
      <div className="linha-lote">
        <label className="marcar">
          <input type="checkbox" checked={ks.length > 0 && dentro === ks.length} disabled={!ks.length} aria-label={`Marcar o dia ${fmtData(d.data)}`}
            ref={(el) => { if (el) el.indeterminate = dentro > 0 && dentro < ks.length; }} onChange={(e) => trocar(ks, e.target.checked)} />
          <b>{d.data === hojeISO() ? 'Hoje' : fmtData(d.data)}</b>
        </label>
        <span className="etiqueta atencao">{d.comDieta === 1 ? 'em aberto' : `${emAberto} de ${d.comDieta} em aberto`}</span>
      </div>
      <p className="mudo" style={{ margin: '0 0 4px 34px' }} data-testid="kgDiaAberto">{fmtNum(kg, 0)} kg{veDinheiro && d.custo > 0 ? ` · ${rs(custo)}` : ''}
        {!umLote && <>{' · '}<button className="link" onClick={abrir}>{aberto ? 'esconder lotes' : 'ver lotes'}</button></>}
        {' · '}<button className="link" onClick={irPara}>abrir o dia</button></p>
      {umLote && (
        <div style={{ marginLeft: 34 }}>
          {d.abertos.map((l) => <CampoKgAberto key={l.lote.id} d={d} l={l} kgs={kgs} dentro={!fora.has(chave(d.data, l))} />)}
          {d.semConta.map((l) => <SemConta key={l.lote.id} l={l} />)}
        </div>
      )}
      {aberto && !umLote && (
        <div style={{ marginLeft: 34 }}>
          {d.abertos.map((l) => {
            const dentroLote = !fora.has(chave(d.data, l));
            return (
              <div key={l.lote.id} data-testid="loteAberto">
                <label className="marcar" style={{ fontSize: 16 }}>
                  <input type="checkbox" checked={dentroLote} onChange={(e) => trocar([chave(d.data, l)], e.target.checked)} aria-label={`${l.lote.nome} em ${fmtData(d.data)}`} />
                  <span>{l.lote.nome} · {l.formula!.nome}</span>
                </label>
                <CampoKgAberto d={d} l={l} kgs={kgs} dentro={dentroLote} />
              </div>
            );
          })}
          {d.semConta.map((l) => <SemConta key={l.lote.id} l={l} />)}
        </div>
      )}
    </div>
  );
}

/** Campo "Quanto foi no cocho" de um lote num dia em aberto (só aparece se o lote vai ser marcado). */
function CampoKgAberto({ d, l, kgs, dentro }: { d: DiaEmAberto; l: LinhaEscala; kgs: KgDigitado; dentro: boolean }) {
  if (!dentro) return null;
  const kgL = num(kgs.texto(d.data, l));
  const mudou = kgL != null && Math.abs(kgL - l.kgTotal) > 0.5;
  return (
    <CampoNumero rotulo="Quanto foi no cocho (lote todo)" unidade="kg" valor={kgs.texto(d.data, l)} aoMudar={(v) => kgs.mudar(d.data, l, v)}
      rotuloAcessivel={`kg para ${l.lote.nome} em ${fmtData(d.data)}`}
      dica={mudou ? `A conta do app dava ${fmtNum(l.kgTotal, 1)} kg. Vai gravar o que está no campo.` : 'Já vem com a conta do app. Mude só se deu outra quantidade.'} />
  );
}

function SemConta({ l }: { l: LinhaEscala }) {
  return <p className="mudo" style={{ margin: '4px 0' }}>⚠️ {l.lote.nome}: {l.conta.falta ?? 'sem a conta do trato.'} <Link to={`/lotes/${l.lote.id}`}>ver lote</Link></p>;
}

/**
 * Cartão do trato de um lote. O campo já vem com a conta do app (e acompanha se a conta mudar, enquanto a pessoa
 * não digitar nada). O que fica no campo é o que vai ser gravado: baixa no estoque e entra no custo.
 */
function CartaoTrato({ linha: l, data, kgs }: { linha: LinhaEscala; data: string; kgs: KgDigitado }) {
  const aviso = useAviso();
  const apagarComDesfazer = useApagar();
  const kg = kgs.texto(data, l);
  const [ocupado, setOcupado] = useState(false);
  const feito = !!l.fornecimento;
  const veDinheiro = useVeDinheiro();
  const c = l.conta;
  const kgCampo = num(kg);
  // custo do dia pelo kg que está no campo (o R$/kg é o da conta do app)
  const custoDoCampo = l.kgTotal > 0 ? (l.custoPrevisto / l.kgTotal) * (kgCampo ?? 0) : l.custoPrevisto;
  const mudou = kgCampo != null && Math.abs(kgCampo - l.kgTotal) > 0.5;

  const marcar = async () => {
    setOcupado(true);
    try {
      if (feito) {
        await apagarComDesfazer(() => desfazerFornecimento(l.fornecimento!.id!), `Trato do ${l.lote.nome} desmarcado. O estoque voltou.`);
      } else {
        const kgReal = num(kg);
        if (kgReal == null || kgReal < 0) { aviso('Informe quantos kg foram fornecidos.', true); return; }
        if (!l.pesoRef) { aviso('Pese o lote antes, para o app saber quanto dar.', true); return; }
        await registrarFornecimento(fornecimentoDaConta(l, data, kgReal));
        kgs.limpar([{ data, l }]);
        aviso(`Trato do ${l.lote.nome} marcado: ${fmtNum(kgReal, 1)} kg.`);
      }
    } catch (e) { aviso(mensagemDeErro(e), true); }
    finally { setOcupado(false); }
  };

  return (
    <div className="cartao" style={feito ? { borderColor: 'var(--ok)', background: 'var(--ok-claro)' } : undefined} data-testid="cartaoTrato">
      <div className="linha-lote"><h3>{l.lote.nome}</h3><span className="num">{l.lote.qtdCabecas} cab</span></div>
      <p className="mudo">{l.formula!.nome}</p>

      {feito ? (
        <div className="trato-total" data-testid="totalTrato">
          <div className="mudo">Fornecido ao lote {data === hojeISO() ? 'hoje' : 'no dia'}</div>
          <b>{fmtNum(l.fornecimento!.kgFornecido, 1)} kg</b>
          <div className="mudo">
            {l.fornecimento!.cabecas > 0 ? `${fmtNum(l.fornecimento!.kgFornecido / l.fornecimento!.cabecas, 2)} kg por cabeça` : ''}
            {Math.abs(l.fornecimento!.kgFornecido - l.fornecimento!.kgPrevisto) > 0.5 ? ` · a conta do app dava ${fmtNum(l.fornecimento!.kgPrevisto, 1)} kg` : ''}
          </div>
        </div>
      ) : c.falta ? (
        <div className="alerta atencao"><span className="ic">⚠️</span><div><b>Sem a conta do trato</b>{c.falta}{' '}
          {!c.peso ? <Link to={`/pesar/${l.lote.id}`}>Pesar agora</Link> : <Link to={`/lotes/${l.lote.id}/editar`}>Editar lote</Link>}</div></div>
      ) : (
        <>
          <div className="trato-total" data-testid="totalTrato">
            <div className="mudo">Ração para o lote {data === hojeISO() ? 'hoje' : 'no dia'}</div>
            <b>{fmtNum(l.kgTotal, 1)} kg</b>
            <div className="mudo">{fmtNum(l.kgCab, 2)} kg por cabeça</div>
          </div>
          <ContaDoTrato linha={l} />
        </>
      )}
      {feito && !c.falta && <ContaDoTrato linha={l} />}
      {veDinheiro && (feito || !c.falta) && <p className="mudo">Custo do dia: <b>{rs(feito ? l.fornecimento!.custo : custoDoCampo)}</b></p>}
      {!feito && (
        <CampoNumero rotulo="Quanto foi no cocho (lote todo)" unidade="kg" valor={kg} aoMudar={(v) => kgs.mudar(data, l, v)} rotuloAcessivel={`kg para ${l.lote.nome}`}
          dica={c.falta ? undefined : mudou ? `A conta do app dava ${fmtNum(l.kgTotal, 1)} kg. Vai gravar o que está no campo.` : 'Já vem com a conta do app. Mude só se deu outra quantidade.'} />
      )}
      <button className={`btn largo ${feito ? 'sec' : ''}`} onClick={marcar} disabled={ocupado} role="checkbox" aria-checked={feito} aria-label={`Trato ${l.lote.nome}`}>
        <span style={{ fontSize: 24 }}>{feito ? '☑' : '☐'}</span> {feito ? 'Fornecido (tocar para desfazer)' : 'Marcar como fornecido'}
      </button>
    </div>
  );
}

/** Mostra de onde veio o número: peso de hoje × consumo × cabeças. */
function ContaDoTrato({ linha: l }: { linha: LinhaEscala }) {
  const c = l.conta;
  const p = c.peso!;
  const pct = `${fmtNum(c.consumoPctPV * 100, 3)}%`;
  // % PV informado no lote (cartão Nutrição do lote); vazio, o da fórmula.
  const deOnde = c.origemConsumo === 'lote'
    ? `informado neste lote${c.consumoFormulaPctPV ? ` (a fórmula tem ${fmtNum(c.consumoFormulaPctPV * 100, 3)}%)` : ''}`
    : 'da fórmula';
  const gmdTxt = p.origemGmd === 'meta' ? 'GMD meta' : p.origemGmd === 'total' ? 'GMD médio' : 'GMD da última pesagem';
  return (
    <details className="conta-trato">
      <summary>Como o app chegou nesse número</summary>
      <ol>
        <li>
          <b>Peso de cada animal: {fmtNum(p.peso, 0)} kg</b>
          <div className="mudo">{p.origem === 'pesagem'
            ? `Pesado em ${fmtData(p.ultimaPesagem.data)}.`
            : p.gmd > 0
              ? `Pesagem de ${fmtData(p.ultimaPesagem.data)}: ${fmtNum(p.ultimaPesagem.peso, 0)} kg + ${fmtNum(p.gmd, 3)} kg/dia (${gmdTxt}) × ${p.dias} dia${p.dias === 1 ? '' : 's'}.`
              : `Pesagem de ${fmtData(p.ultimaPesagem.data)}, há ${p.dias} dias. Sem GMD para estimar: pese de novo ou ponha a meta no lote.`}</div>
        </li>
        {c.base === 'ms' ? (
          <li>
            <b>Consumo: {pct} do peso na matéria seca = {fmtNum(c.kgCabMs, 2)} kg</b>
            <div className="mudo">Consumo {deOnde}. A mistura tem {fmtNum(c.msMistura, 1)}% de matéria seca, então no cocho vão {fmtNum(c.kgCabMs, 2)} ÷ {fmtNum(c.msMistura! / 100, 2)} = <b>{fmtNum(c.kgCab, 2)} kg</b> por cabeça.</div>
          </li>
        ) : (
          <li>
            <b>Consumo: {pct} do peso = {fmtNum(c.kgCab, 2)} kg por cabeça</b>
            <div className="mudo">{fmtNum(p.peso, 0)} kg × {pct}, consumo {deOnde}.</div>
          </li>
        )}
        <li>
          <b>Lote: {fmtNum(c.kgCab, 2)} kg × {c.cabecas} cabeças = {fmtNum(c.kgTotal, 1)} kg</b>
        </li>
      </ol>
    </details>
  );
}
