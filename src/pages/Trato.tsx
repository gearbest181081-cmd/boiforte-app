import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { desfazerFornecimento, desfazerFornecimentos, registrarFornecimento, registrarFornecimentos } from '../db';
import { DIAS_BUSCA_ABERTOS, fornecimentoDaConta, useDiasEmAberto, useEscala, type DiaEmAberto, type LinhaEscala } from '../hooks';
import { fmtData, fmtNum, hojeISO, somaDias } from '../calc';
import { AvisoNutricao, CampoNumero, EntradaData, num, Opcoes, Topo, useAviso } from '../components/ui';
import { useApagar } from '../components/Apagar';
import { rs } from './Nutricao';
import { useVeDinheiro } from '../nuvem/useNuvem';

export function Trato() {
  const [data, setData] = useState(hojeISO());
  const escala = useEscala(data);
  const comDieta = escala?.filter((l) => l.formula) ?? [];
  const semDieta = escala?.filter((l) => !l.formula) ?? [];
  const feitos = comDieta.filter((l) => l.fornecimento).length;
  const marcarTodos = useMarcarTodos();
  // em aberto no dia e com a conta do app: dá para marcar todos de uma vez
  const prontos = comDieta.filter((l) => !l.fornecimento && !l.conta.falta && l.pesoRef);
  const [busca] = useSearchParams();
  const [verAbertos, setVerAbertos] = useState(busca.get('ver') === 'abertos');
  useEffect(() => { if (busca.get('ver') === 'abertos') setVerAbertos(true); }, [busca]); // veio do Menu › Tratos em aberto

  // Total por mistura (o que o vaqueiro precisa levar)
  const porMistura = new Map<string, number>();
  comDieta.forEach((l) => porMistura.set(l.formula!.nome, (porMistura.get(l.formula!.nome) ?? 0) + l.kgTotal));

  return (
    <>
      <Topo titulo="Trato do dia" />
      <main>
        <AvisoNutricao />
        <div style={{ display: 'grid', gridTemplateColumns: '48px 1fr 48px', gap: 8, marginBottom: 14 }}>
          <button className="btn sec pequeno" aria-label="Dia anterior" onClick={() => setData((d) => somaDias(d, -1))}>‹</button>
          <EntradaData valor={data} aoMudar={(v) => v && setData(v)} aria-label="Data do trato" rotuloVoz="data do trato" />
          <button className="btn sec pequeno" aria-label="Próximo dia" onClick={() => setData((d) => somaDias(d, 1))}>›</button>
        </div>

        {comDieta.length > 0 && (
          <div className="cartao">
            <div className="linha-lote"><b>{data === hojeISO() ? 'Hoje' : fmtData(data)}</b><span className={`etiqueta ${feitos === comDieta.length ? '' : 'atencao'}`}>{feitos} de {comDieta.length} feitos</span></div>
            {[...porMistura].map(([nome, kg]) => <div key={nome} className="linha-lote"><span>{nome}</span><b>{fmtNum(kg, 0)} kg</b></div>)}
            {prontos.length > 1 && (
              <button className="btn sec largo" style={{ marginTop: 10 }} data-testid="marcarTodosDia"
                onClick={() => marcarTodos(prontos.map((l) => fornecimentoDaConta(l, data)), `os ${prontos.length} lotes ${data === hojeISO() ? 'de hoje' : `de ${fmtData(data)}`}`)}>
                ☑ Marcar todos deste dia ({prontos.length} lotes)
              </button>
            )}
          </div>
        )}

        <TratosEmAberto aberto={verAbertos} setAberto={setVerAbertos} irPara={(d) => { setData(d); window.scrollTo({ top: 0 }); }} />

        {comDieta.map((l) => <CartaoTrato key={`${l.lote.id}-${data}`} linha={l} data={data} />)}

        {escala && comDieta.length === 0 && (
          <div className="dica">Nenhum lote com dieta definida. Crie a fórmula em <Link to="/nutricao">Nutrição</Link> e escolha a dieta em cada lote (Editar lote).</div>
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

/**
 * Marca vários tratos de uma vez, com a quantidade da conta do app. Pergunta antes e o aviso tem "Desfazer".
 * Devolve true se marcou.
 */
function useMarcarTodos() {
  const aviso = useAviso();
  return async (lista: ReturnType<typeof fornecimentoDaConta>[], oQue: string): Promise<boolean> => {
    if (!lista.length) { aviso('Nenhum trato escolhido.', true); return false; }
    const kg = lista.reduce((s, x) => s + x.kgFornecido, 0);
    if (!window.confirm(`Marcar ${oQue} como fornecido? São ${lista.length} trato${lista.length === 1 ? '' : 's'}, ${fmtNum(kg, 0)} kg no total, cada um com a quantidade da conta do app. O estoque baixa.`)) return false;
    try {
      const r = await registrarFornecimentos(lista);
      const n = r.marcados.length;
      aviso(`${n} trato${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'} como fornecido${n === 1 ? '' : 's'}.${r.pulados ? ` ${r.pulados} já estava${r.pulados === 1 ? '' : 'm'} marcado${r.pulados === 1 ? '' : 's'}.` : ''}`, false, n ? {
        rotulo: 'Desfazer',
        fazer: async () => {
          try { await desfazerFornecimentos(r.marcados); aviso('Pronto, os tratos voltaram a ficar em aberto. O estoque voltou.'); }
          catch (e) { aviso((e as Error).message, true); }
        },
      } : undefined);
      return true;
    } catch (e) { aviso((e as Error).message, true); return false; }
  };
}

/** Busca os dias com trato em aberto e marca todos (ou os escolhidos) de uma vez. */
function TratosEmAberto({ aberto, setAberto, irPara }: { aberto: boolean; setAberto: (v: boolean) => void; irPara: (data: string) => void }) {
  const [dias, setDias] = useState<string>('15');
  const lista = useDiasEmAberto(Number(dias));
  const veDinheiro = useVeDinheiro();
  const marcarTodos = useMarcarTodos();
  const [ocupado, setOcupado] = useState(false);
  // o que NÃO vai ser marcado (dia|lote). Começa com tudo escolhido.
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [abertoDia, setAbertoDia] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (aberto) ref.current?.scrollIntoView({ block: 'start' }); }, [aberto]);
  const chave = (d: string, l: LinhaEscala) => `${d}|${l.lote.id}`;
  const escolhidos = (lista ?? []).flatMap((d) => d.abertos.filter((l) => !fora.has(chave(d.data, l))).map((l) => fornecimentoDaConta(l, d.data)));
  const total = (lista ?? []).reduce((s, d) => s + d.abertos.length + d.semConta.length, 0);
  const trocar = (ks: string[], marcar: boolean) => setFora((f) => { const n = new Set(f); for (const k of ks) { if (marcar) n.delete(k); else n.add(k); } return n; });

  const marcar = async () => {
    setOcupado(true);
    try { if (await marcarTodos(escolhidos, `os tratos em aberto escolhidos (${new Set(escolhidos.map((x) => x.data)).size} dias)`)) setFora(new Set()); }
    finally { setOcupado(false); }
  };

  return (
    <div className="cartao" ref={ref} data-testid="tratosEmAberto">
      <button className="btn sec largo" onClick={() => setAberto(!aberto)} aria-expanded={aberto}>
        📋 Tratos em aberto{lista && lista.length ? ` (${lista.length} dia${lista.length === 1 ? '' : 's'})` : ''} {aberto ? '▲' : '▼'}
      </button>
      {aberto && (
        <>
          <p className="mudo" style={{ marginTop: 10 }}>Dias em que algum lote com dieta ficou sem o trato marcado. Confira, tire o que não foi dado e marque todos de uma vez.</p>
          <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Procurar nos últimos</span>
            <Opcoes tres valor={dias} aoMudar={(v) => { setDias(v); setFora(new Set()); }} opcoes={DIAS_BUSCA_ABERTOS.map((n) => ({ valor: String(n), rotulo: `${n} dias` }))} />
          </div>
          {lista && lista.length === 0 && <div className="alerta bom"><span className="ic">✅</span><div><b>Nenhum trato em aberto</b>Todos os tratos dos últimos {dias} dias estão marcados.</div></div>}
          {lista?.map((d) => (
            <DiaAberto key={d.data} d={d} veDinheiro={veDinheiro} chave={chave} fora={fora} trocar={trocar}
              aberto={abertoDia === d.data} abrir={() => setAbertoDia(abertoDia === d.data ? null : d.data)} irPara={() => irPara(d.data)} />
          ))}
          {lista && lista.length > 0 && (
            <>
              {total > escolhidos.length && <p className="mudo">{total - escolhidos.length} trato{total - escolhidos.length === 1 ? '' : 's'} fora da marcação (desmarcado ou sem a conta do app).</p>}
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

function DiaAberto({ d, veDinheiro, chave, fora, trocar, aberto, abrir, irPara }: {
  d: DiaEmAberto; veDinheiro: boolean; chave: (d: string, l: LinhaEscala) => string; fora: Set<string>; trocar: (ks: string[], marcar: boolean) => void;
  aberto: boolean; abrir: () => void; irPara: () => void;
}) {
  const ks = d.abertos.map((l) => chave(d.data, l));
  const dentro = ks.filter((k) => !fora.has(k)).length;
  const kg = d.abertos.filter((l) => !fora.has(chave(d.data, l))).reduce((s, l) => s + l.kgTotal, 0);
  const emAberto = d.abertos.length + d.semConta.length;
  return (
    <div className="linha-insumo" data-testid="diaAberto">
      <div className="linha-lote">
        <label className="marcar">
          <input type="checkbox" checked={ks.length > 0 && dentro === ks.length} disabled={!ks.length} aria-label={`Marcar o dia ${fmtData(d.data)}`}
            ref={(el) => { if (el) el.indeterminate = dentro > 0 && dentro < ks.length; }} onChange={(e) => trocar(ks, e.target.checked)} />
          <b>{d.data === hojeISO() ? 'Hoje' : fmtData(d.data)}</b>
        </label>
        <span className="etiqueta atencao">{emAberto} de {d.comDieta} em aberto</span>
      </div>
      <p className="mudo" style={{ margin: '0 0 4px 34px' }}>{fmtNum(kg, 0)} kg{veDinheiro && d.custo > 0 ? ` · ${rs(d.abertos.filter((l) => !fora.has(chave(d.data, l))).reduce((s, l) => s + l.custoPrevisto, 0))}` : ''}
        {' · '}<button className="link" onClick={abrir}>{aberto ? 'esconder lotes' : 'ver lotes'}</button>
        {' · '}<button className="link" onClick={irPara}>abrir o dia</button></p>
      {aberto && (
        <div style={{ marginLeft: 34 }}>
          {d.abertos.map((l) => (
            <label key={l.lote.id} className="marcar" style={{ fontSize: 16 }}>
              <input type="checkbox" checked={!fora.has(chave(d.data, l))} onChange={(e) => trocar([chave(d.data, l)], e.target.checked)} aria-label={`${l.lote.nome} em ${fmtData(d.data)}`} />
              <span>{l.lote.nome} · {l.formula!.nome} · <b>{fmtNum(l.kgTotal, 1)} kg</b></span>
            </label>
          ))}
          {d.semConta.map((l) => (
            <p key={l.lote.id} className="mudo" style={{ margin: '4px 0' }}>⚠️ {l.lote.nome}: {l.conta.falta ?? 'sem a conta do trato.'} <Link to={`/lotes/${l.lote.id}`}>ver lote</Link></p>
          ))}
        </div>
      )}
    </div>
  );
}

function CartaoTrato({ linha: l, data }: { linha: LinhaEscala; data: string }) {
  // Quando a conta muda (nova pesagem, outra fórmula, mudou o número de cabeças), o campo acompanha.
  return <CartaoTratoConta key={Math.round(l.kgTotal * 10)} linha={l} data={data} />;
}

function CartaoTratoConta({ linha: l, data }: { linha: LinhaEscala; data: string }) {
  const aviso = useAviso();
  const apagarComDesfazer = useApagar();
  const [kg, setKg] = useState(l.kgTotal ? fmtNum(l.kgTotal, 1).replace(/\./g, '') : '');
  const [ocupado, setOcupado] = useState(false);
  const feito = !!l.fornecimento;
  const veDinheiro = useVeDinheiro();
  const c = l.conta;

  const marcar = async () => {
    setOcupado(true);
    try {
      if (feito) {
        await apagarComDesfazer(() => desfazerFornecimento(l.fornecimento!.id!), `Trato do ${l.lote.nome} desmarcado. O estoque voltou.`);
      } else {
        const kgReal = num(kg);
        if (kgReal == null || kgReal < 0) { aviso('Informe quantos kg foram fornecidos.', true); return; }
        if (!l.pesoRef) { aviso('Pese o lote antes, para o app saber quanto dar.', true); return; }
        await registrarFornecimento({ loteId: l.lote.id!, data, kgFornecido: kgReal, kgPrevisto: Math.round(l.kgTotal * 100) / 100, cabecas: l.lote.qtdCabecas, pesoRef: Math.round(l.pesoRef * 10) / 10 });
        aviso(`Trato do ${l.lote.nome} marcado.`);
      }
    } catch (e) { aviso((e as Error).message, true); }
    finally { setOcupado(false); }
  };

  return (
    <div className="cartao" style={feito ? { borderColor: 'var(--ok)', background: 'var(--ok-claro)' } : undefined} data-testid="cartaoTrato">
      <div className="linha-lote"><h3>{l.lote.nome}</h3><span className="num">{l.lote.qtdCabecas} cab</span></div>
      <p className="mudo">{l.formula!.nome}</p>

      {c.falta ? (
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
      {veDinheiro && !c.falta && <p className="mudo">Custo do dia: <b>{rs(feito ? l.fornecimento!.custo : l.custoPrevisto)}</b></p>}
      {feito ? (
        <p><b>Fornecido: {fmtNum(l.fornecimento!.kgFornecido, 1)} kg</b>{Math.abs(l.fornecimento!.kgFornecido - l.fornecimento!.kgPrevisto) > 0.5 ? <span className="mudo"> (previsto {fmtNum(l.fornecimento!.kgPrevisto, 1)} kg)</span> : null}</p>
      ) : (
        <CampoNumero rotulo="Quanto foi no cocho (lote todo)" unidade="kg" valor={kg} aoMudar={setKg} rotuloAcessivel={`kg para ${l.lote.nome}`}
          dica={c.falta ? undefined : 'Já vem com a conta do app. Mude só se deu outra quantidade.'} />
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
  const deOnde = c.origemConsumo === 'lote' ? 'do lote' : 'da fórmula';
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
