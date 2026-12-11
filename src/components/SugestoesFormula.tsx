// Cartões da Nova fórmula: o que o app sugere (percentuais e trocas mais baratas) e a escala de fornecimento.
import { useMemo, useState } from 'react';
import { pontosDoLote } from '../db';
import { fmtNum, hojeISO, pesoEstimado } from '../calc';
import { useLotesInfo } from '../hooks';
import { FASES_FORMULA, type FaseFormula, type IngredienteNut, type ItemFormula, type TipoFormula } from '../nutricao';
import { emPercentual, escalaFornecimento, sugerirPercentuais, sugerirTrocas, type ItemPct, type SugestaoPercentual, type SugestaoTroca } from '../sugestoesFormula';
import { faseDaFormulaParaLote } from '../fases';
import { CampoEscolha, CampoNumero } from './ui';

const br = (x: number, c = 1) => x.toLocaleString('pt-BR', { maximumFractionDigits: c });
const rs = (v: number, c = 2) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c, maximumFractionDigits: c });

export function SugestoesFormula({ itens, ingredientes, tipo, fase, consumoPctPV, unidade, veDinheiro, aoAplicar }: {
  itens: ItemFormula[]; ingredientes: IngredienteNut[]; tipo: TipoFormula; fase: FaseFormula | null; consumoPctPV: number;
  unidade: 'pct' | 'kg'; veDinheiro: boolean; aoAplicar: (novos: ItemFormula[]) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [antes, setAntes] = useState<ItemFormula[] | null>(null);
  const validos = itens.filter((i) => i.qtd > 0);
  const chave = JSON.stringify([validos, tipo, fase, consumoPctPV, ingredientes.map((g) => [g.id, g.preco, g.pb, g.ndt])]);
  const res = useMemo(() => {
    if (!aberto || !fase || validos.length === 0) return null;
    const pct = emPercentual(validos);
    return { ajuste: sugerirPercentuais(pct, ingredientes, tipo, fase, consumoPctPV), trocas: sugerirTrocas(pct, ingredientes, tipo, fase, consumoPctPV) };
  }, [aberto, chave]); // eslint-disable-line react-hooks/exhaustive-deps

  if (tipo === 'outro' || validos.length === 0) return null;
  const nomeDe = (id: number) => ingredientes.find((g) => g.id === id)?.nome ?? '?';
  const totalKg = validos.reduce((s, i) => s + i.qtd, 0);
  const qtd = (pct: number) => (unidade === 'kg' ? Math.round((pct / 100) * totalKg * 10) / 10 : Math.round(pct * 100) / 100);
  const fmtQtd = (pct: number) => (unidade === 'kg' ? `${br(qtd(pct))} kg` : `${br(pct, 2)}%`);
  const aplicar = (itensPct: ItemPct[]) => {
    setAntes(validos);
    aoAplicar(itensPct.map((i) => ({ ingredienteId: i.ingredienteId, qtd: qtd(i.pct) })));
  };

  const Detalhe = ({ s }: { s: SugestaoPercentual }) => (
    <>
      <ul style={{ margin: '6px 0', paddingLeft: 20 }}>
        {s.mudancas.map((m) => (
          <li key={m.ingredienteId}>{nomeDe(m.ingredienteId)}: {m.de > 0 ? fmtQtd(m.de) : 'não tem'} → <b>{m.para > 0 ? fmtQtd(m.para) : 'tirar'}</b></li>
        ))}
      </ul>
      <div className="mudo">PB {br(s.pb[0])}% → <b>{br(s.pb[1])}%</b> · NDT {br(s.ndt[0])}% → <b>{br(s.ndt[1])}%</b></div>
      {s.corrige.length > 0 && <div style={{ color: 'var(--ok)', fontWeight: 600 }}>✅ Põe na faixa: {s.corrige.join(', ')}</div>}
      {veDinheiro && s.custoDepois < s.custoAntes && (
        <div>Custo {rs(s.custoAntes, 3)} → <b>{rs(s.custoDepois, 3)}/kg</b>: economia de <b>{rs((s.custoAntes - s.custoDepois) * 1000, 0)} por tonelada</b></div>
      )}
    </>
  );

  return (
    <div className="cartao" data-testid="sugestoes">
      <b style={{ fontSize: 18 }}>💡 O app sugere</b>
      {!fase && <p className="mudo" style={{ margin: '6px 0 0' }}>Escolha a fase do gado lá em cima para ver as sugestões.</p>}
      {fase && !aberto && (
        <>
          <p className="mudo" style={{ margin: '6px 0 10px' }}>O app procura um jeito mais barato de chegar na faixa da {FASES_FORMULA[fase].curto}: mudando os percentuais ou trocando ingrediente. Núcleo, sal mineral e ureia não são mexidos.</p>
          <button className="btn sec largo" onClick={() => setAberto(true)} data-testid="verSugestoes">Ver sugestões</button>
        </>
      )}
      {antes && (
        <div className="dica" style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Sugestão aplicada. Confira o resultado acima.</span>
          <button className="btn sec pequeno" onClick={() => { aoAplicar(antes); setAntes(null); }}>Desfazer</button>
        </div>
      )}
      {res && (
        <>
          {!res.ajuste && res.trocas.length === 0 && (
            <p style={{ margin: '8px 0 0' }} data-testid="semSugestao">✅ Com estes ingredientes e preços, a fórmula já está no menor custo dentro da faixa da {FASES_FORMULA[fase!].curto}. Atualize os preços dos ingredientes para o app comparar de novo.</p>
          )}
          {res.ajuste && (
            <div style={{ borderTop: '1px solid var(--borda)', marginTop: 10, paddingTop: 10 }} data-testid="sugAjuste">
              <b>Ajustar os percentuais</b>
              <Detalhe s={res.ajuste} />
              <button className="btn pequeno" style={{ marginTop: 8 }} onClick={() => aplicar(res.ajuste!.itens)}>Usar esta sugestão</button>
            </div>
          )}
          {res.trocas.map((t: SugestaoTroca) => (
            <div key={t.entra} style={{ borderTop: '1px solid var(--borda)', marginTop: 10, paddingTop: 10 }} data-testid="sugTroca">
              <b>🔁 Trocar {nomeDe(t.sai)} por {nomeDe(t.entra)}</b>
              <Detalhe s={t} />
              {t.avisos.map((a, i) => <div key={i} className="mudo">⚠️ {a}</div>)}
              <button className="btn pequeno" style={{ marginTop: 8 }} onClick={() => aplicar(t.itens)}>Usar esta troca</button>
            </div>
          ))}
          <p className="mudo" style={{ fontSize: 14, marginTop: 10 }}>A sugestão mantém PB e NDT com folga dentro da faixa da fase e não deixa a ureia, a fibra e a relação Ca:P saírem do limite. Mude devagar (adaptação) e confirme com o seu nutricionista.</p>
        </>
      )}
    </div>
  );
}

export function EscalaDaFormula({ tipo, fase, consumoPctPV, ureiaPct, custoKg, veDinheiro, peso, gmd, cabecas, setCabecas, dias, setDias, aoEscolherLote }: {
  tipo: TipoFormula; fase: FaseFormula | null; consumoPctPV: number; ureiaPct: number; custoKg: number; veDinheiro: boolean;
  peso: number; gmd: number; cabecas: string; setCabecas: (v: string) => void; dias: string; setDias: (v: string) => void;
  aoEscolherLote: (peso: number, cabecas: number) => void;
}) {
  const lotes = useLotesInfo();
  const [loteId, setLoteId] = useState(0);
  const cab = Math.max(0, Math.round(Number(cabecas.replace(',', '.')) || 0));
  const nDias = Math.round(Number(dias.replace(',', '.')) || 0);
  if (!(consumoPctPV > 0) || !(peso > 0) || !(nDias > 0)) {
    return (
      <>
        <h2>Escala de fornecimento</h2>
        <div className="grade">
          <CampoNumero rotulo="Cabeças" valor={cabecas} aoMudar={setCabecas} unidade="cab" />
          <CampoNumero rotulo="Dias" valor={dias} aoMudar={setDias} unidade="dias" />
        </div>
        <p className="mudo">Informe o consumo, o peso do animal e os dias para montar a escala.</p>
      </>
    );
  }
  const e = escalaFornecimento({ tipo, consumoPctPV, ureiaPct, pesoInicial: peso, gmd, dias: nDias, cabecas: cab, custoKg });
  const daFase = (l: { lote: { fase: Parameters<typeof faseDaFormulaParaLote>[0] } }) => !!fase && faseDaFormulaParaLote(l.lote.fase) === fase;
  const opcoes = (lotes ?? []).slice().sort((a, b) => Number(daFase(b)) - Number(daFase(a)));
  const escolher = (id: number) => {
    setLoteId(id);
    const l = opcoes.find((x) => x.lote.id === id);
    if (!l) return;
    const p = pesoEstimado(pontosDoLote(l.pesagens, l.lote), hojeISO(), l.lote.gmdMeta);
    aoEscolherLote(p ?? peso, l.lote.qtdCabecas);
  };
  return (
    <>
      <h2>Escala de fornecimento</h2>
      {opcoes.length > 0 && (
        <CampoEscolha rotulo="Usar o peso e as cabeças de um lote" nome="escalaLote" valor={loteId} aoMudar={(v) => escolher(Number(v))}>
          <option value={0}>Nenhum (digito abaixo)</option>
          {opcoes.map((l) => <option key={l.lote.id} value={l.lote.id}>{l.lote.nome} · {l.lote.qtdCabecas} cab</option>)}
        </CampoEscolha>
      )}
      <div className="grade">
        <CampoNumero rotulo="Cabeças" valor={cabecas} aoMudar={setCabecas} unidade="cab" />
        <CampoNumero rotulo="Dias" valor={dias} aoMudar={setDias} unidade="dias" />
      </div>
      <p className="mudo" style={{ fontSize: 15 }}>
        {e.diasAdaptacao > 0
          ? <>Começa com <b>{e.diasAdaptacao} dias de adaptação</b>, aumentando aos poucos, para o gado acostumar{ureiaPct > 0 ? ' com a ureia' : consumoPctPV >= 0.01 ? ' com o grão (evita acidose)' : ''}. </>
          : 'Este tipo não precisa de adaptação. '}
        Depois a quantidade sobe junto com o peso (GMD de {br(gmd, 2)} kg/dia).
      </p>
      <div className="cartao rolagem" data-testid="escalaFormula">
        <table className="tab">
          <thead><tr><th>Dias</th><th className="n">Peso</th><th className="n">kg/cab/dia</th>{cab > 0 && <th className="n">kg lote</th>}{veDinheiro && <th className="n">R$/cab</th>}</tr></thead>
          <tbody>
            {e.linhas.map((l) => (
              <tr key={l.de}>
                <td>{l.de}–{l.ate}{l.fracao < 1 && <><br /><small className="mudo">{l.rotulo}</small></>}</td>
                <td className="n">{br(l.peso, 0)}</td>
                <td className="n">{fmtNum(l.kgCab, l.kgCab < 1 ? 3 : 2)}</td>
                {cab > 0 && <td className="n">{br(l.kgLote, 1)}</td>}
                {veDinheiro && <td className="n">{rs(l.custoCab)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ margin: '10px 0 0' }}>
          No período: <b>{br(e.totalKgCab, 0)} kg por cabeça</b>
          {cab > 0 && <>; <b>{e.totalKgLote >= 1000 ? `${br(e.totalKgLote / 1000, 1)} toneladas` : `${br(e.totalKgLote, 0)} kg`}</b> para {cab} cabeças</>}
          {veDinheiro && <> · custo {rs(cab > 0 ? e.custoTotalLote : e.custoTotalCab, 0)}{cab > 0 ? '' : ' por cabeça'}</>}.
        </p>
      </div>
    </>
  );
}
