import { useState } from 'react';
import { Link } from 'react-router-dom';
import { desfazerFornecimento, registrarFornecimento } from '../db';
import { useEscala, type LinhaEscala } from '../hooks';
import { fmtData, fmtNum, hojeISO, somaDias } from '../calc';
import { AvisoNutricao, CampoNumero, EntradaData, num, Topo, useAviso } from '../components/ui';
import { useApagar } from '../components/Apagar';
import { rs } from './Nutricao';
import { useVeDinheiro } from '../nuvem/useNuvem';

export function Trato() {
  const [data, setData] = useState(hojeISO());
  const escala = useEscala(data);
  const comDieta = escala?.filter((l) => l.formula) ?? [];
  const semDieta = escala?.filter((l) => !l.formula) ?? [];
  const feitos = comDieta.filter((l) => l.fornecimento).length;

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
          </div>
        )}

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
