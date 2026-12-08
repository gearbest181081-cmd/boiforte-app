// Quanto custou cada fase do lote (RIP, TIP...): pedido do Luiz para o produtor ver os gastos separados.
import type { ReactNode } from 'react';
import type { CustoFase, CustosDasFases } from '../financeiro';
import { diasEntre, fmtData, fmtGmd } from '../calc';
import { nomeCurtoFase } from '../fases';
import type { Fase } from '../db';
import { rs } from '../pages/Nutricao';

const nome = (f: string) => (f ? nomeCurtoFase(f as Fase) : 'Lote');
const periodo = (f: CustoFase, saida?: string | null) => `${fmtData(f.inicio)} a ${f.fim ? fmtData(f.fim) : saida ? fmtData(saida) : 'hoje'}`;
const cor = (v: number | null, preco: number) => (v != null && v > preco ? 'var(--alerta)' : undefined);

/** Cartão do Resumo e da aba Dinheiro do lote: uma coluna por fase. */
/** saida: lote encerrado (a última fase vai até a saída, não até hoje). */
export function CartaoCustoFases({ c, precoArroba, rendimento, saida }: { c: CustosDasFases; precoArroba: number; rendimento: number; saida?: string | null }) {
  const fs = c.fases;
  if (!fs.length) return null;
  const temMeta = fs.some((f) => f.gmdDaMeta);
  const linha = (rotulo: ReactNode, v: (f: CustoFase) => ReactNode, teste?: string) => (
    <tr>
      <td>{rotulo}</td>
      {fs.map((f, i) => <td key={i} className="n" data-testid={teste ? `${teste}-${f.fase}` : undefined}>{v(f)}</td>)}
    </tr>
  );
  return (
    <>
      <h2>Quanto custou cada fase</h2>
      <div className="cartao" data-testid="custoFases">
        <div className="grade">
          {fs.map((f, i) => (
            <div key={i} className="indicador">
              <div className="rotulo">{nome(f.fase)} {f.fim || saida ? 'custou' : 'até hoje'}</div>
              <div className="valor" data-testid={`custoFase-${f.fase}`}>{rs(f.geral, 0)}</div>
              <div className="mudo" style={{ fontSize: 13 }}>{rs(f.porCabeca.geral, 0)} por cabeça · {f.dias} dia{f.dias === 1 ? '' : 's'}<br />{periodo(f, saida)}</div>
            </div>
          ))}
        </div>
        <div className="rolagem">
          <table className="tab quanto-sai custo-fases">
            <thead><tr><th />{fs.map((f, i) => <th key={i} className="n">{nome(f.fase)}</th>)}</tr></thead>
            <tbody>
              {linha('Nutrição', (f) => rs(f.nutricao, 0), 'faseNutricao')}
              {linha('Mão de obra', (f) => rs(f.maoDeObra, 0), 'faseMaoDeObra')}
              {linha('Demais gastos', (f) => rs(f.demais, 0), 'faseDemais')}
              {linha(<b>Total da fase</b>, (f) => <b>{rs(f.geral, 0)}</b>, 'faseTotal')}
              {linha(<>Por cabeça<div className="mudo" style={{ fontSize: 13 }}>total ÷ cabeças</div></>, (f) => rs(f.porCabeca.geral, 0), 'faseCab')}
              {linha(<>Diária por cabeça<div className="mudo" style={{ fontSize: 13 }}>só nutrição</div></>, (f) => rs(f.diaria.nutricao), 'faseDiariaNutricao')}
              {linha(<>Diária por cabeça<div className="mudo" style={{ fontSize: 13 }}>geral</div></>, (f) => <b>{rs(f.diaria.geral)}</b>, 'faseDiariaGeral')}
              {linha(<>Custo da @ produzida<div className="mudo" style={{ fontSize: 13 }}>só nutrição</div></>, (f) => <span style={{ color: cor(f.arroba.nutricao, precoArroba) }}>{rs(f.arroba.nutricao)}</span>, 'faseArrobaNutricao')}
              {linha(<>Custo da @ produzida<div className="mudo" style={{ fontSize: 13 }}>geral</div></>, (f) => <b style={{ color: cor(f.arroba.geral, precoArroba) }}>{rs(f.arroba.geral)}</b>, 'faseArrobaGeral')}
              {linha('GMD', (f) => (f.gmd != null ? `${fmtGmd(f.gmd).replace(' kg/dia', '')}${f.gmdDaMeta ? '*' : ''}` : '—'))}
            </tbody>
          </table>
        </div>
        <div className="total-cabeca" data-testid="custoFasesCompra">
          <div className="rotulo">Compra do gado</div>
          {c.compra > 0 ? (
            <>
              <div className="valor">{rs(c.compra, 0)}</div>
              <div className="mudo">{rs(c.compraCab, 0)} por cabeça. Fica fora das fases. {nome(fs[0].fase)} com a compra: <b>{rs(c.compra + fs[0].geral, 0)}</b>.</div>
            </>
          ) : <div className="mudo">Ainda não lançada. Lance a compra do lote para ver o custo completo.</div>}
          <div className="mudo" style={{ marginTop: 6 }}>Somando as fases: <b data-testid="custoFasesSoma">{rs(c.total.geral, 0)}</b>{c.compra > 0 ? <> · com a compra: <b>{rs(c.total.geral + c.compra, 0)}</b></> : null}</div>
        </div>
        <p className="mudo" style={{ fontSize: 14, marginTop: 12, marginBottom: 0 }}>
          Cada gasto entra na fase em que foi lançado: até a véspera da mudança é da fase anterior; do dia da mudança em diante, da fase nova.
          {' '}Mão de obra: o que foi lançado no lote e os salários divididos por cabeça. Demais gastos: vacinas, remédios, pasto, frete e os gastos gerais da fazenda divididos por cabeça.
          {' '}Nutrição: os tratos marcados e a nutrição lançada à mão (ração, sal, suplemento fora do trato). A diária da nutrição é a média dos tratos marcados na fase; com nutrição lançada, tudo o que a fase gastou com nutrição dividido pelas cabeças de cada dia. O custo da @ usa o GMD de cada fase e rendimento de {Math.round(rendimento * 100)}%{temMeta ? ' (* fase atual ainda sem duas pesagens: usa a meta de GMD)' : ''}.
          {' '}Não entram a compra do gado nem o custo de oportunidade.
        </p>
      </div>
    </>
  );
}

/** Versão curta para a tela de mudar de fase: quanto a fase que está acabando custou. */
export function ResumoCustoFase({ f, fim, precoArroba }: { f: CustoFase; /** dia da mudança */ fim: string; precoArroba: number }) {
  const dias = Math.max(0, diasEntre(f.inicio, fim));
  return (
    <div className="cartao" data-testid="custoFaseAtual">
      <b>Quanto a {nome(f.fase)} custou</b>
      <div className="mudo" style={{ fontSize: 14 }}>{periodo({ ...f, fim })} · {dias} dia{dias === 1 ? '' : 's'} · sem a compra do gado</div>
      <div className="grade" style={{ marginTop: 8 }}>
        <div className="indicador"><div className="rotulo">Total da fase</div><div className="valor" data-testid="custoFaseAtualTotal">{rs(f.geral, 0)}</div><div className="mudo" style={{ fontSize: 13 }}>{rs(f.porCabeca.geral, 0)} por cabeça</div></div>
        <div className="indicador"><div className="rotulo">Diária por cabeça</div><div className="valor">{rs(f.diaria.geral)}</div><div className="mudo" style={{ fontSize: 13 }}>só nutrição {rs(f.diaria.nutricao)}</div></div>
        <div className="indicador"><div className="rotulo">Custo da @</div><div className="valor" data-testid="custoFaseAtualArroba" style={{ color: cor(f.arroba.geral, precoArroba) }}>{rs(f.arroba.geral)}</div><div className="mudo" style={{ fontSize: 13 }}>só nutrição {rs(f.arroba.nutricao)}</div></div>
      </div>
      <div className="quanto-partes">
        <div><span>Nutrição</span><b>{rs(f.nutricao, 0)}</b></div>
        <div><span>Mão de obra</span><b>{rs(f.maoDeObra, 0)}</b></div>
        <div><span>Demais gastos</span><b>{rs(f.demais, 0)}</b></div>
      </div>
      <p className="mudo" style={{ fontSize: 14, marginBottom: 0 }}>Depois da mudança, a ficha do lote mostra a {nome(f.fase)} e a fase nova com os gastos separados.</p>
    </div>
  );
}
