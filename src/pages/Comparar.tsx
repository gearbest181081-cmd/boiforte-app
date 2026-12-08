// Simulação › Comparar produtos: fórmulas da biblioteca, ingredientes cadastrados (compra: milho × DDG, dois núcleos)
// ou dois produtos pela foto do rótulo (ou digitados).
// Nada aqui é salvo.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { db, garantirIngredientesPadrao, lerConfig } from '../db';
import { calcularFormula, FASES_FORMULA, TIPOS, type TipoFormula } from '../nutricao';
import { compararIngredientes, compararProdutos, consumoPctDoG, consumoSugeridoG, GMD_REFERENCIA, NOME_CHAVE_COMPRA, NUTRIENTE_CHAVE, produtoAvulso, type ChaveCompra, type ProdutoComp, type ResultadoComp, type ResultadoIng } from '../comparar';
import { fmtValor, nivelStatus } from '../faixas';
import { fmtNum } from '../calc';
import { AvisoNutricao, CampoEscolha, CampoNumero, CampoTexto, num, Opcoes, useAviso } from '../components/ui';
import { BotaoFoto } from '../components/Foto';
import { CATEGORIAS } from './IngredienteForm';
import { rs } from './Nutricao';
import { BotaoPdf } from '../components/BotaoPdf';
import { conclusoesComparar, conclusoesIngredientes, pdfComparar, pdfCompararIngredientes } from '../simulacaoPdf';
import type { LeituraRotulo } from '../../supabase/functions/_shared/foto';

const br = (x: number | null | undefined, c = 3) => (x == null || !Number.isFinite(x) ? '' : String(+x.toFixed(c)).replace('.', ','));
const TIPOS_LISTA = (Object.keys(TIPOS) as TipoFormula[]);

export function SimComparar() {
  // ?modo=ingredientes: a aba Ingredientes da Nutrição abre direto aqui
  const [params] = useSearchParams();
  const [modo, setModo] = useState<'biblioteca' | 'ingredientes' | 'foto'>(() => (params.get('modo') === 'ingredientes' ? 'ingredientes' : 'biblioteca'));
  const modoUrl = params.get('modo');
  useEffect(() => { if (modoUrl === 'ingredientes') setModo('ingredientes'); }, [modoUrl]);
  const [peso, setPeso] = useState('300');
  const [cab, setCab] = useState('1');
  const pesoKg = num(peso) ?? 0;
  const cabecas = Math.max(1, Math.round(num(cab) ?? 1));
  const config = useLiveQuery(() => lerConfig());
  const rendimento = config?.rendimento ?? 0.5;
  return (
    <>
      <div className="cartao">
        <h3>Qual produto vale mais a pena?</h3>
        <p className="mudo">Compare fórmulas ou ingredientes que você já cadastrou, ou dois produtos pela foto da tabela nutricional.</p>
        <AvisoNutricao />
        <Opcoes valor={modo} aoMudar={setModo} tres opcoes={[
          { valor: 'biblioteca', rotulo: 'Minhas fórmulas', dica: 'da Nutrição' },
          { valor: 'ingredientes', rotulo: 'Ingredientes', dica: 'milho, DDG, núcleo…' },
          { valor: 'foto', rotulo: 'Dois rótulos', dica: 'foto ou digitando' },
        ]} />
        {modo !== 'ingredientes' && (
          <div className="grade" style={{ marginTop: 12 }}>
            <CampoNumero rotulo="Peso do animal" valor={peso} aoMudar={setPeso} unidade="kg" pesoVivo nome="cmpPeso" />
            <CampoNumero rotulo="Cabeças" valor={cab} aoMudar={setCab} nome="cmpCab" />
          </div>
        )}
      </div>
      {modo === 'biblioteca' ? <DaBiblioteca pesoKg={pesoKg} cabecas={cabecas} rendimento={rendimento} />
        : modo === 'ingredientes' ? <DeIngredientes />
        : <PorRotulo pesoKg={pesoKg} cabecas={cabecas} rendimento={rendimento} />}
    </>
  );
}

function DaBiblioteca({ pesoKg, cabecas, rendimento }: { pesoKg: number; cabecas: number; rendimento: number }) {
  useEffect(() => { garantirIngredientesPadrao().catch(() => {}); }, []);
  const formulas = useLiveQuery(() => db.formulas.toArray());
  const ingredientes = useLiveQuery(() => db.ingredientes.toArray());
  const [sel, setSel] = useState<number[]>([]);
  const [gmds, setGmds] = useState<Record<number, string>>({});
  const [consumos, setConsumos] = useState<Record<number, string>>({});
  if (!formulas || !ingredientes) return null;
  if (formulas.length < 2) return <div className="dica">Cadastre pelo menos duas fórmulas em Nutrição para comparar. Ou use “Dois rótulos”.</div>;
  const lista = formulas.slice().sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const alternar = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));
  const escolhidas = sel.map((id) => formulas.find((f) => f.id === id)).filter((f) => !!f).map((f) => ({ f: f!, r: calcularFormula(f!.itens, ingredientes) }));
  const produtos: ProdutoComp[] = escolhidas.map(({ f, r }) => ({ nome: f.nome, tipo: f.tipo, fase: f.fase, consumoPctPV: f.consumoPctPV, r,
    gDia: num(consumos[f.id!] ?? ''), gmd: num(gmds[f.id!] ?? '') ?? GMD_REFERENCIA[f.tipo] }));
  return (
    <>
      <div className="cartao">
        <b>Escolha de 2 a 4 fórmulas</b>
        <p className="mudo" style={{ fontSize: 14 }}>O ideal é comparar do mesmo tipo (ex.: dois proteinados).</p>
        {lista.map((f) => (
          <label key={f.id} className="campo" style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
            <input type="checkbox" name="cmpFormula" checked={sel.includes(f.id!)} onChange={() => alternar(f.id!)} style={{ width: 28, minHeight: 28 }} />
            <span style={{ margin: 0 }}>{f.nome} <span className="etiqueta">{TIPOS[f.tipo].nome.split(' (')[0]}</span>{f.fase && <> <span className="etiqueta">{FASES_FORMULA[f.fase].curto}</span></>}</span>
          </label>
        ))}
      </div>
      {escolhidas.length > 0 && (
        <div className="cartao" data-testid="consumoFormulas">
          <b>Quanto cada cabeça come e quanto ganha</b>
          <p className="mudo" style={{ fontSize: 14 }}>Cada dieta e cada fase tem um consumo. Digite o que o seu gado come de cada uma, em gramas por cabeça por dia. Vazio = o consumo da fórmula. Nada é salvo.</p>
          {escolhidas.map(({ f, r }) => {
            const sugG = consumoSugeridoG(f.tipo, f.consumoPctPV, pesoKg, r.mn.ms);
            const g = num(consumos[f.id!] ?? '');
            const pct = g != null && g > 0 ? consumoPctDoG(f.tipo, g, pesoKg, r.mn.ms) : null;
            const ms = TIPOS[f.tipo].base === 'ms';
            return (
              <div key={f.id} data-testid={`consumoF${f.id}`} style={{ borderTop: '1px solid var(--borda)', paddingTop: 8, marginTop: 8 }}>
                <b>{f.nome}</b> <span className="etiqueta">{TIPOS[f.tipo].nome.split(' (')[0]}</span>{f.fase && <> <span className="etiqueta">{FASES_FORMULA[f.fase].curto}</span></>}
                <p className="mudo" style={{ fontSize: 14, margin: '4px 0 6px' }}>{TIPOS[f.tipo].descricao}.</p>
                <div className="grade">
                  <CampoNumero rotulo="Consumo" rotuloAcessivel={`Consumo de ${f.nome}`} valor={consumos[f.id!] ?? ''} aoMudar={(v) => setConsumos((c) => ({ ...c, [f.id!]: v }))}
                    unidade="g/cab/dia" nome={`cmpConsumoF${f.id}`}
                    dica={g != null && g > 0
                      ? (pct != null ? `= ${br(pct * 100, 3)}% do peso vivo${ms ? ' na matéria seca' : ''}` : 'Informe o peso do animal lá em cima')
                      : pesoKg > 0 ? `Vazio = ${fmtNum(sugG, 0)} g (${br(f.consumoPctPV * 100, 3)}% do peso${ms ? ' na matéria seca' : ''}, da fórmula)` : 'Vazio = o consumo da fórmula'} />
                  <CampoNumero rotulo="Ganho de peso (GMD)" rotuloAcessivel={`GMD com ${f.nome}`} valor={gmds[f.id!] ?? ''} aoMudar={(v) => setGmds((x) => ({ ...x, [f.id!]: v }))}
                    unidade="kg/d" nome={`cmpGmdF${f.id}`} dica={gmds[f.id!] ? 'Serve para o custo da @ produzida' : `Vazio = ${br(GMD_REFERENCIA[f.tipo])} kg/dia`} />
                </div>
                {ms && <p className="mudo" style={{ fontSize: 13, margin: 0 }}>Consumo como vai no cocho (com a umidade da mistura).</p>}
              </div>
            );
          })}
        </div>
      )}
      {produtos.length >= 2 ? <Resultado res={compararProdutos(produtos, pesoKg, cabecas, rendimento)} cabecas={cabecas} pesoKg={pesoKg} rendimento={rendimento} />
        : <><p className="mudo">Marque pelo menos duas fórmulas.</p><BotaoPdf pronto={false} gerar={() => null} /></>}
    </>
  );
}

// ---------- Ingredientes cadastrados (compra) ----------

const NOME_CATEGORIA: Record<string, string> = Object.fromEntries(CATEGORIAS.map((c) => [c.valor, c.rotulo.split(' (')[0]]));
const ORDEM_CAT = CATEGORIAS.map((c) => c.valor as string);

function DeIngredientes() {
  useEffect(() => { garantirIngredientesPadrao().catch(() => {}); }, []);
  const ingredientes = useLiveQuery(() => db.ingredientes.toArray());
  const [sel, setSel] = useState<number[]>([]);
  const [precos, setPrecos] = useState<Record<number, string>>({});
  const [porTon, setPorTon] = useState<Record<number, string>>({});
  if (!ingredientes) return null;
  if (ingredientes.length < 2) return <div className="dica">Cadastre pelo menos dois ingredientes em Nutrição › Ingredientes para comparar.</div>;
  const cat = (c?: string) => c ?? 'ingrediente';
  const lista = ingredientes.slice().sort((a, b) => ORDEM_CAT.indexOf(cat(a.categoria)) - ORDEM_CAT.indexOf(cat(b.categoria)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const alternar = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));
  const escolhidos = sel.map((id) => ingredientes.find((i) => i.id === id)).filter((i) => !!i).map((i) => i!);
  const temNucleo = escolhidos.some((i) => i.categoria === 'nucleo');
  const res = escolhidos.length >= 2 ? compararIngredientes(escolhidos.map((i) => ({
    nome: i.nome,
    ing: { ...i, preco: num(precos[i.id!] ?? '') ?? i.preco },
    kgPorTon: i.categoria === 'nucleo' ? num(porTon[i.id!] ?? '') : null,
  }))) : null;
  return (
    <>
      <div className="cartao">
        <b>Escolha de 2 a 4 ingredientes</b>
        <p className="mudo" style={{ fontSize: 14 }}>Ex.: dois núcleos, ou milho moído e DDG. A conta mostra quanto custa cada kg de proteína e de energia.</p>
        {lista.map((i) => (
          <label key={i.id} className="campo" style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
            <input type="checkbox" name="cmpIngrediente" checked={sel.includes(i.id!)} onChange={() => alternar(i.id!)} style={{ width: 28, minHeight: 28 }} />
            <span style={{ margin: 0 }}>{i.nome} <span className="etiqueta">{NOME_CATEGORIA[cat(i.categoria)] ?? 'Ingrediente'}</span></span>
          </label>
        ))}
      </div>
      {escolhidos.length > 0 && (
        <div className="cartao" data-testid="precosIngredientes">
          <b>Preço de compra</b>
          <p className="mudo" style={{ fontSize: 14 }}>Tem uma cotação nova? Digite aqui. Vazio = o preço do cadastro. Nada é salvo.</p>
          <div className="grade">
            {escolhidos.map((i) => (
              <CampoNumero key={i.id} rotulo={`Preço de ${i.nome}`} valor={precos[i.id!] ?? ''} aoMudar={(v) => setPrecos((p) => ({ ...p, [i.id!]: v }))}
                unidade="R$/kg" nome={`cmpPrecoI${i.id}`} dica={precos[i.id!] ? 'Saca de 60 kg: preço da saca ÷ 60' : `Vazio = ${rs(i.preco)}/kg`} />
            ))}
          </div>
          {temNucleo && <>
            <b style={{ display: 'block', marginTop: 10 }}>Quanto de núcleo vai na mistura</b>
            <p className="mudo" style={{ fontSize: 14 }}>Está no rótulo (ex.: 40 kg por tonelada). Serve para ver qual núcleo sai mais barato na ração.</p>
            <div className="grade">
              {escolhidos.filter((i) => i.categoria === 'nucleo').map((i) => (
                <CampoNumero key={i.id} rotulo={`${i.nome} por tonelada`} valor={porTon[i.id!] ?? ''} aoMudar={(v) => setPorTon((p) => ({ ...p, [i.id!]: v }))}
                  unidade="kg/t" nome={`cmpTonI${i.id}`} dica={i.consumo ? `Rótulo: ${i.consumo}` : undefined} />
              ))}
            </div>
          </>}
        </div>
      )}
      {res ? <ResultadoIngredientes res={res} />
        : <><p className="mudo">Marque pelo menos dois ingredientes.</p><BotaoPdf pronto={false} gerar={() => null} /></>}
    </>
  );
}

const ICONE_ING: Record<string, string> = { barato_pb: '💪', barato_ndt: '⚡', barato_p: '🦴', cadaUm: '🔔', menorPorTon: '💰', semConta: '🔔' };
const pctBr = (v: number) => `${fmtNum(v, 2)}%`;

function ResultadoIngredientes({ res }: { res: ResultadoIng }) {
  const { linhas } = res;
  const destaque = (k: ChaveCompra, i: number) => (res.maisBarato[k] === i ? ' ✅' : '');
  const mostraTon = linhas.some((l) => l.custoTonRacao != null);
  return (
    <>
      <h2>Resultado</h2>
      {conclusoesIngredientes(res).map((c) => (
        <div key={c.id} className={`alerta ${c.nivel}`} data-testid={c.id}>
          <span className="ic">{ICONE_ING[c.id ?? ''] ?? ICONE[c.nivel]}</span>
          <div><b>{c.titulo}</b>{c.texto}</div>
        </div>
      ))}
      <div className="cartao rolagem">
        <table className="tab comparar" data-testid="tabelaIngredientes">
          <thead><tr><th></th>{linhas.map((l, i) => <th key={i} className="n">{l.nome}</th>)}</tr></thead>
          <tbody>
            <tr><td><b>Preço por kg</b></td>{linhas.map((l, i) => <td key={i} className="n"><b>{rs(l.preco)}</b></td>)}</tr>
            <tr><td>Preço por tonelada</td>{linhas.map((l, i) => <td key={i} className="n">{rs(l.precoTon, 0)}</td>)}</tr>
            <tr><td>Proteína (PB)</td>{linhas.map((l, i) => <td key={i} className="n">{pctBr(l.pb)}{l.temUreia ? ' *' : ''}</td>)}</tr>
            <tr><td>Energia (NDT)</td>{linhas.map((l, i) => <td key={i} className="n">{pctBr(l.ndt)}</td>)}</tr>
            <tr><td>Cálcio</td>{linhas.map((l, i) => <td key={i} className="n">{pctBr(l.ca)}</td>)}</tr>
            <tr><td>Fósforo</td>{linhas.map((l, i) => <td key={i} className="n">{pctBr(l.p)}</td>)}</tr>
            <tr><td>Matéria seca</td>{linhas.map((l, i) => <td key={i} className="n">{pctBr(l.ms)}</td>)}</tr>
            {(['pb', 'ndt', 'p'] as ChaveCompra[]).filter((k) => linhas.some((l) => l.rsKg[k] != null)).map((k) => (
              <tr key={k} data-testid={`rsKg_${k}`}><td><b>R$ por kg de {NOME_CHAVE_COMPRA[k]}</b></td>{linhas.map((l, i) => <td key={i} className="n"><b>{rs(l.rsKg[k])}</b>{destaque(k, i)}</td>)}</tr>
            ))}
            <tr><td>R$ por kg de matéria seca</td>{linhas.map((l, i) => <td key={i} className="n">{rs(l.precoKgMs)}</td>)}</tr>
            {mostraTon && <>
              <tr><td>Vai por tonelada de ração</td>{linhas.map((l, i) => <td key={i} className="n">{l.kgPorTon == null ? '—' : `${fmtNum(l.kgPorTon, 1)} kg`}</td>)}</tr>
              <tr><td><b>Gasto por tonelada de ração</b></td>{linhas.map((l, i) => <td key={i} className="n"><b>{rs(l.custoTonRacao)}</b>{res.menorPorTon === i ? ' ✅' : ''}</td>)}</tr>
            </>}
          </tbody>
        </table>
      </div>
      <p className="mudo" style={{ fontSize: 14 }}>✅ mais barato. R$ por kg do nutriente = preço por kg ÷ teor (ex.: R$ 1,60 ÷ 30% de PB = R$ 5,33 por kg de proteína). Teores como no rótulo (matéria natural).{linhas.some((l) => l.temUreia) ? ' * parte da proteína vem de ureia.' : ''} Confirme com o seu nutricionista.</p>
      <BotaoPdf gerar={(h) => pdfCompararIngredientes(res, h)} />
    </>
  );
}

type Campos = Record<'nome' | 'preco' | 'consumo' | 'gmd' | 'ms' | 'pb' | 'ndt' | 'ca' | 'p' | 'fb' | 'cobre' | 'manganes' | 'sodio' | 'monensina' | 'ureiaTeor', string>;
interface Rotulo { v: Campos; tipo: TipoFormula; consumoRotulo: string | null; lido: boolean }
const novo = (): Rotulo => ({ v: { nome: '', preco: '', consumo: '', gmd: '', ms: '90', pb: '', ndt: '', ca: '', p: '', fb: '', cobre: '', manganes: '', sodio: '', monensina: '', ureiaTeor: '' }, tipo: 'proteinado', consumoRotulo: null, lido: false });

function PorRotulo({ pesoKg, cabecas, rendimento }: { pesoKg: number; cabecas: number; rendimento: number }) {
  const [prods, setProds] = useState<Rotulo[]>([novo(), novo()]);
  const muda = (i: number, p: Partial<Rotulo>) => setProds((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const produtos: ProdutoComp[] = [];
  const faltando: string[] = [];
  prods.forEach((x, i) => {
    const nome = x.v.nome.trim() || `Produto ${i + 1}`;
    const preco = num(x.v.preco), consumo = (num(x.v.consumo) ?? TIPOS[x.tipo].consumoPctPV * 100) / 100;
    if (!(preco! > 0)) faltando.push(`o preço do ${nome}`);
    const n = (k: keyof Campos) => num(x.v[k]) ?? undefined;
    produtos.push(produtoAvulso(nome, x.tipo, consumo, {
      ms: n('ms') ?? 90, pb: n('pb') ?? 0, ndt: n('ndt') ?? 0, ca: n('ca') ?? 0, p: n('p') ?? 0,
      fb: n('fb'), cobre: n('cobre'), manganes: n('manganes'), sodio: n('sodio'), monensina: n('monensina'), ureiaTeor: n('ureiaTeor'), preco: preco ?? 0,
    }, (['pb', 'ndt', 'ca', 'p'] as const).filter((k) => n(k) == null), n('gmd') ?? GMD_REFERENCIA[x.tipo]));
  });
  return (
    <>
      {prods.map((x, i) => <CartaoRotulo key={i} i={i} x={x} pesoKg={pesoKg} muda={(p) => muda(i, p)} />)}
      {faltando.length ? <><p className="mudo">Falta {faltando.join(' e ')}.</p><BotaoPdf pronto={false} gerar={() => null} /></>
        : <Resultado res={compararProdutos(produtos, pesoKg, cabecas, rendimento)} cabecas={cabecas} pesoKg={pesoKg} rendimento={rendimento} />}
    </>
  );
}

function CartaoRotulo({ i, x, pesoKg, muda }: { i: number; x: Rotulo; pesoKg: number; muda: (p: Partial<Rotulo>) => void }) {
  const aviso = useAviso();
  const set = (k: keyof Campos) => (val: string) => muda({ v: { ...x.v, [k]: val } });
  const leu = (r: LeituraRotulo) => {
    if (!r.legivel) return aviso('Não deu para ler a tabela. Tente uma foto mais perto, reta e com luz.', true);
    const v = { ...x.v };
    if (r.nome) v.nome = r.nome;
    for (const k of ['ms', 'pb', 'ndt', 'ca', 'p', 'fb', 'cobre', 'manganes', 'sodio', 'monensina', 'ureiaTeor'] as const) if (r[k] != null) v[k] = br(r[k]);
    if (r.consumoPctPV != null) v.consumo = br(r.consumoPctPV * 100);
    const pronto = CATEGORIAS.find((c) => c.valor === r.categoria)?.pronto;
    muda({ v, tipo: pronto ?? x.tipo, consumoRotulo: r.consumo, lido: true });
  };
  const consumoFrac = (num(x.v.consumo) ?? TIPOS[x.tipo].consumoPctPV * 100) / 100;
  return (
    <div className="cartao" data-testid={`rotulo${i + 1}`}>
      <h3>Produto {i + 1}</h3>
      <BotaoFoto<LeituraRotulo> tipo="rotulo" rotulo="📷 Foto da tabela nutricional" galeria sempre aoLer={leu} aoErro={(m) => aviso(m, true)} />
      {x.lido && <div className="alerta atencao" style={{ marginTop: 8 }}><span className="ic">📷</span><div><b>Lido da foto.</b>Confira os números com o rótulo.{x.consumoRotulo ? ` Consumo no rótulo: ${x.consumoRotulo}.` : ''}</div></div>}
      <CampoTexto rotulo="Nome" valor={x.v.nome} aoMudar={set('nome')} nome={`cmpNome${i}`} />
      <CampoEscolha rotulo="Tipo" nome={`cmpTipo${i}`} valor={x.tipo} aoMudar={(t) => muda({ tipo: t as TipoFormula })}>
        {TIPOS_LISTA.map((t) => <option key={t} value={t}>{TIPOS[t].nome}</option>)}
      </CampoEscolha>
      <div className="grade">
        <CampoNumero rotulo="Preço por kg" valor={x.v.preco} aoMudar={set('preco')} unidade="R$" nome={`cmpPreco${i}`} dica="Preço do saco ÷ kg do saco" />
        <CampoNumero rotulo="Consumo" valor={x.v.consumo} aoMudar={set('consumo')} unidade="% PV" nome={`cmpConsumo${i}`}
          dica={`${x.v.consumo ? '' : `Vazio = ${br(TIPOS[x.tipo].consumoPctPV * 100)}%. `}${fmtNum(pesoKg * consumoFrac * 1000, 0)} g/cab/dia`} />
      </div>
      <CampoNumero rotulo="Ganho de peso esperado (GMD)" valor={x.v.gmd} aoMudar={set('gmd')} unidade="kg/d" nome={`cmpGmd${i}`}
        dica={`${x.v.gmd ? '' : `Vazio = ${br(GMD_REFERENCIA[x.tipo])} kg/dia. `}Serve para o custo da @ produzida`} />
      <details open={!x.lido}>
        <summary style={{ fontWeight: 600, margin: '6px 0 10px', cursor: 'pointer' }}>Níveis de garantia (do rótulo)</summary>
        <div className="grade">
          <CampoNumero rotulo="Proteína (PB)" valor={x.v.pb} aoMudar={set('pb')} unidade="%" nome={`cmpPb${i}`} />
          <CampoNumero rotulo="NDT" valor={x.v.ndt} aoMudar={set('ndt')} unidade="%" nome={`cmpNdt${i}`} />
          <CampoNumero rotulo="Cálcio" valor={x.v.ca} aoMudar={set('ca')} unidade="%" nome={`cmpCa${i}`} />
          <CampoNumero rotulo="Fósforo" valor={x.v.p} aoMudar={set('p')} unidade="%" nome={`cmpP${i}`} />
          <CampoNumero rotulo="Fibra bruta" valor={x.v.fb} aoMudar={set('fb')} unidade="%" nome={`cmpFb${i}`} />
          <CampoNumero rotulo="Ureia contida" valor={x.v.ureiaTeor} aoMudar={set('ureiaTeor')} unidade="%" nome={`cmpUreia${i}`} />
          <CampoNumero rotulo="Cobre" valor={x.v.cobre} aoMudar={set('cobre')} unidade="mg/kg" nome={`cmpCu${i}`} />
          <CampoNumero rotulo="Manganês" valor={x.v.manganes} aoMudar={set('manganes')} unidade="mg/kg" nome={`cmpMn${i}`} />
          <CampoNumero rotulo="Sódio" valor={x.v.sodio} aoMudar={set('sodio')} unidade="%" nome={`cmpNa${i}`} dica="g/kg ÷ 10" />
          <CampoNumero rotulo="Monensina" valor={x.v.monensina} aoMudar={set('monensina')} unidade="mg/kg" nome={`cmpMon${i}`} />
        </div>
        <CampoNumero rotulo="Matéria seca" valor={x.v.ms} aoMudar={set('ms')} unidade="%" nome={`cmpMs${i}`} dica="100 menos a umidade do rótulo" />
      </details>
    </div>
  );
}

const ICONE: Record<string, string> = { bom: '✅', atencao: '🔔', ruim: '⚠️' };
const ICONE_CONCLUSAO: Record<string, string> = { tiposDiferentes: '🔔', melhorTipo: '🏆', melhorCusto: '💰', menorArroba: '🥇', criticos: '⚠️' };

function Resultado({ res, cabecas, pesoKg, rendimento }: { res: ResultadoComp; cabecas: number; pesoKg: number; rendimento: number }) {
  const { linhas, melhorTipo, melhorCusto, menorArroba } = res;
  const chaveNome = NUTRIENTE_CHAVE[linhas[0].tipo].nome;
  return (
    <>
      <h2>Resultado</h2>
      {conclusoesComparar(res).map((c) => (
        <div key={c.id} className={`alerta ${c.nivel}`} data-testid={c.id === 'melhorTipo' || c.id === 'melhorCusto' || c.id === 'menorArroba' ? c.id : undefined}>
          <span className="ic">{ICONE_CONCLUSAO[c.id ?? ''] ?? ICONE[c.nivel]}</span>
          <div><b>{c.titulo}</b>{c.texto}</div>
        </div>
      ))}
      <div className="cartao rolagem">
        <table className="tab comparar" data-testid="tabelaComparar">
          <thead><tr><th></th>{linhas.map((l, i) => <th key={i} className="n">{l.nome}{i === melhorTipo ? ' 🏆' : ''}{i === melhorCusto ? ' 💰' : ''}{i === menorArroba ? ' 🥇' : ''}</th>)}</tr></thead>
          <tbody>
            <tr><td>Tipo</td>{linhas.map((l, i) => <td key={i} className="n">{TIPOS[l.tipo].nome.split(' (')[0]}</td>)}</tr>
            <tr><td>Preço</td>{linhas.map((l, i) => <td key={i} className="n">{rs(l.custoKg)}/kg</td>)}</tr>
            <tr data-testid="linhaConsumo"><td>Consumo</td>{linhas.map((l, i) => <td key={i} className="n">{fmtNum(l.gDia, 0)} g/cab/dia{l.consumoInformado ? ' ✍️' : ''}</td>)}</tr>
            <tr><td><b>Gasto por cabeça/dia</b></td>{linhas.map((l, i) => <td key={i} className="n"><b>{rs(l.custoDia)}</b></td>)}</tr>
            <tr><td>Gasto em 30 dias{cabecas > 1 ? ` (${cabecas} cab)` : ''}</td>{linhas.map((l, i) => <td key={i} className="n">{rs(l.custoMes, 0)}</td>)}</tr>
            <tr><td>GMD esperado</td>{linhas.map((l, i) => <td key={i} className="n">{l.gmd == null ? '—' : `${fmtNum(l.gmd, 3)} kg/dia`}</td>)}</tr>
            <tr data-testid="linhaCustoArroba"><td><b>Custo da @ produzida</b></td>{linhas.map((l, i) => <td key={i} className="n"><b>{rs(l.custoArroba)}</b></td>)}</tr>
            <tr><td>R$ por kg de {res.mesmoTipo ? chaveNome : 'nutriente principal'}</td>{linhas.map((l, i) => <td key={i} className="n">{rs(l.chave.custoKg)}</td>)}</tr>
            {linhas[0].avaliacao.map((a0, k) => (
              <tr key={a0.chave}>
                <td>{a0.curto}</td>
                {linhas.map((l, i) => {
                  const a = l.avaliacao[k];
                  const nivel = nivelStatus(a.status, a.critico);
                  return <td key={i} className="n">{a.valor == null ? '—' : fmtValor(a.valor, a.unidade)}{nivel && <> {ICONE[nivel]}</>}</td>;
                })}
              </tr>
            ))}
            <tr><td>Itens fora da faixa</td>{linhas.map((l, i) => <td key={i} className="n">{l.criticos + l.atencao}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="mudo" style={{ fontSize: 14 }}>✅ dentro da faixa · 🔔 um pouco fora · ⚠️ crítico.{linhas.some((l) => l.consumoInformado) ? ' ✍️ consumo que você digitou.' : ''} As faixas dos minerais dependem do consumo de cada produto. Confirme com o seu nutricionista.</p>
      <p className="mudo" style={{ fontSize: 14 }}>Custo da @ produzida = gasto do produto por cabeça por dia ÷ @ ganhas por dia (GMD × {fmtNum(rendimento * 100, 1)}% de rendimento das Configurações ÷ 15). Conta só o produto, sem o pasto e os outros gastos.</p>
      <BotaoPdf gerar={(h) => pdfComparar(res, { pesoKg, cabecas, rendimento }, h)} />
    </>
  );
}
