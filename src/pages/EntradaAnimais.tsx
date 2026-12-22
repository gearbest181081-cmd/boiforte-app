// Tela "Acrescentar animais": mais animais entram num lote que já existe (pedido do Luiz, 2026-12-11).
// As contas ficam em src/entradas.ts; aqui é só o formulário, a prévia do peso juntado e a compra.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { fmtData, fmtKg, fmtNum, hojeISO } from '../calc';
import { acrescentarAnimais, cabecasNaData, pesoDoLoteNaData, pesoJuntado, valorCompraEntrada } from '../entradas';
import { resumoParaObs, type DadosNota } from '../notaFiscal';
import { ImportarNota, type ViaNota } from '../components/ImportarNota';
import { CampoData, CampoNumero, CampoTexto, num, numReais, Topo, useAviso } from '../components/ui';
import { ResumoNota } from './LoteForm';
import { rs } from './Nutricao';
import { idDaRota } from '../navegacao';
import { usePapel, useVeDinheiro } from '../nuvem/useNuvem';
import { mensagemDeErro } from '../erros';

const br = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));

export function EntradaAnimais() {
  const { id } = useParams();
  const loteId = idDaRota(id);
  const nav = useNavigate();
  const aviso = useAviso();
  const papel = usePapel();
  const veDinheiro = useVeDinheiro();
  const dados = useLiveQuery(async () => {
    const lote = await db.lotes.get(loteId);
    if (!lote) return null;
    const [pesagens, vendas] = await Promise.all([db.pesagens.where('loteId').equals(loteId).toArray(), db.vendas.where('loteId').equals(loteId).toArray()]);
    return { lote, pesagens, vendas };
  }, [loteId]);

  const [f, setF] = useState({ cab: '', data: hojeISO(), peso: '', pesoLote: '', origem: '', obs: '' });
  const [compra, setCompra] = useState({ preco: '', com: '0', frete: '0', nfGta: '0' });
  const [nota, setNota] = useState<{ d: DadosNota; repetida: string | null } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const setC = (k: keyof typeof compra) => (v: string) => setCompra((x) => ({ ...x, [k]: v }));

  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(f.data);
  const doDia = useMemo(() => (dados && dataOk ? pesoDoLoteNaData(dados.lote, dados.pesagens, f.data) : null), [dados, f.data, dataOk]);
  const antes = dados && dataOk ? cabecasNaData(dados.lote, dados.vendas, f.data) : 0;

  if (dados === undefined) return <Topo titulo="Acrescentar animais" voltar />;
  if (dados === null) return (<><Topo titulo="Acrescentar animais" voltar /><main><p>Lote não encontrado.</p></main></>);
  const { lote } = dados;
  if (papel === 'vaqueiro' || papel === 'consultor') {
    return (<><Topo titulo="Acrescentar animais" voltar /><main><p>Só o dono ou o gerente da fazenda acrescenta animais ao lote.</p></main></>);
  }
  if (lote.encerrado) {
    return (<><Topo titulo="Acrescentar animais" voltar /><main><p>Este lote está encerrado. Reabra o lote para acrescentar animais.</p></main></>);
  }

  const porLote = lote.controle === 'lote';
  const cab = Math.round(num(f.cab) ?? 0);
  const peso = num(f.peso);
  const pesoLoteDig = num(f.pesoLote);
  const pesoLote = pesoLoteDig && pesoLoteDig > 0 ? pesoLoteDig : doDia?.peso ?? null;
  const juntado = cab > 0 ? pesoJuntado(antes, pesoLote, cab, peso) : null;
  const preco = numReais(compra.preco) ?? 0;
  const c = { precoCab: preco, comissaoPct: (num(compra.com) ?? 0) / 100, frete: numReais(compra.frete) ?? 0, nfGta: numReais(compra.nfGta) ?? 0 };
  const totalCompra = preco > 0 && cab > 0 ? valorCompraEntrada(cab, c) : null;

  const aplicarNota = async (d: DadosNota, _via: ViaNota) => {
    setF((x) => ({
      ...x, cab: d.cabecas ? String(d.cabecas) : x.cab, data: d.data && d.data <= hojeISO() && d.data >= lote.dataEntrada ? d.data : x.data,
      peso: d.pesoMedio ? br(d.pesoMedio) : x.peso,
      origem: x.origem.trim() ? x.origem : [d.fornecedor, d.origem].filter(Boolean).join(' · ').slice(0, 80),
      obs: [x.obs.replace(/Compra pela NF [^\n]*/g, '').trim(), resumoParaObs(d)].filter(Boolean).join('\n').slice(0, 300),
    }));
    setCompra((x) => ({ ...x, preco: d.precoCab ? br(d.precoCab) : x.preco, frete: d.frete ? br(d.frete) : x.frete }));
    // a mesma nota já entrou em algum lote? (procura a chave ou o número nas observações dos lotes e das entradas)
    const marca = d.chave ?? (d.numero && d.fornecedor ? `Compra pela NF ${d.numero}` : null);
    const lotes = marca ? await db.lotes.toArray() : [];
    const igual = marca ? lotes.find((l) => [l.obs, ...(l.entradas ?? []).map((e) => e.obs)].some((o) => o?.includes(marca))) : undefined;
    setNota({ d, repetida: igual ? igual.nome : null });
    aviso('Nota lida. Confira os campos antes de salvar.');
  };

  const salvar = async () => {
    if (salvando) return;
    if (!(cab >= 1)) return aviso('Informe quantas cabeças entraram.', true);
    if (f.peso.trim() && !(peso && peso > 0)) return aviso('O peso médio dos animais novos não ficou certo. Fale ou digite de novo, em kg.', true);
    if (f.pesoLote.trim() && !(pesoLoteDig && pesoLoteDig > 0)) return aviso('O peso médio do lote não ficou certo. Fale ou digite de novo, em kg.', true);
    if (compra.preco.trim() && !(preco > 0)) return aviso('O preço por cabeça não ficou certo.', true);
    setSalvando(true);
    try {
      const r = await acrescentarAnimais(loteId, {
        data: f.data, cabecas: cab, pesoMedio: peso && peso > 0 ? peso : null, pesoLote: porLote && pesoLoteDig && pesoLoteDig > 0 ? pesoLoteDig : null,
        origem: f.origem, obs: f.obs, compra: preco > 0 ? c : null,
      });
      aviso(`Pronto! ${cab} ${cab === 1 ? 'animal entrou' : 'animais entraram'} no lote${r.pesoJuntado != null ? ` (peso médio agora ${fmtKg(r.pesoJuntado)})` : ''}.`);
      nav(lote.controle === 'individual' ? `/pesar/${loteId}` : `/lotes/${loteId}`, { replace: true });
    } catch (e) {
      aviso(mensagemDeErro(e), true);
      setSalvando(false);
    }
  };

  return (
    <>
      <Topo titulo="Acrescentar animais" voltar />
      <main>
        <div className="cartao" data-testid="entradaLote">
          <b>{lote.nome}</b>
          <p style={{ margin: '6px 0 0' }}>
            Tem <b>{lote.qtdCabecas} cabeça{lote.qtdCabecas === 1 ? '' : 's'}</b> hoje{dataOk && antes !== lote.qtdCabecas ? ` (${antes} em ${fmtData(f.data)})` : ''}.
            {porLote && doDia?.peso != null && <> Peso médio {doDia.pesado ? 'pesado' : 'estimado'} em {fmtData(f.data)}: <b>{fmtKg(doDia.peso)}</b>.</>}
          </p>
        </div>

        <ImportarNota aoLer={aplicarNota} />
        {nota && <ResumoNota d={nota.d} repetida={nota.repetida} />}

        <CampoNumero rotulo="Quantas cabeças entraram" valor={f.cab} aoMudar={set('cab')} unidade="cab" nome="entradaCab" />
        <CampoData rotulo="Data da entrada" valor={f.data} aoMudar={set('data')} nome="entradaData" dica="Dia em que os animais chegaram no lote. Daí em diante eles entram nos gastos e no trato." />
        <CampoNumero rotulo="Peso médio dos animais que entraram" valor={f.peso} aoMudar={set('peso')} unidade="kg" pesoVivo nome="entradaPeso"
          dica={porLote ? 'Com ele, o app junta o peso do lote e o GMD não conta o peso que os novos já trouxeram.' : 'Opcional. Depois pese os animais novos pelo brinco.'} />
        {porLote && antes > 0 && (
          <CampoNumero rotulo="Peso médio do lote nesse dia (opcional)" valor={f.pesoLote} aoMudar={set('pesoLote')} unidade="kg" pesoVivo nome="entradaPesoLote"
            dica={doDia?.peso != null
              ? `Os animais que já estavam. Em branco, o app usa ${doDia.pesado ? 'a pesagem do dia' : 'a estimativa'} (${fmtKg(doDia.peso)}).`
              : 'Os animais que já estavam. O lote ainda não foi pesado: sem este peso, o app não junta os pesos (pese o lote todo depois).'} />
        )}

        {porLote && cab > 0 && peso && peso > 0 ? (
          <div className="cartao" data-testid="entradaJuntado">
            <b>Lote depois de juntar</b>
            {juntado != null ? (
              <p style={{ margin: '6px 0 0' }}>{antes + cab} cabeças · peso médio <b data-testid="entradaPesoJuntado">{fmtKg(juntado)}</b>
                <span className="mudo"> ({antes} × {fmtNum(pesoLote, 1)} kg + {cab} × {fmtNum(peso, 1)} kg)</span></p>
            ) : <p className="mudo" style={{ margin: '6px 0 0' }}>Sem o peso do lote, o app não sabe o peso médio depois de juntar.</p>}
            {juntado != null && antes > 0 && <p className="mudo" style={{ margin: '6px 0 0', fontSize: 14 }}>Vira uma pesagem do lote em {fmtData(f.data)}. A diferença de peso que veio dos animais novos não conta como ganho no GMD.</p>}
          </div>
        ) : null}

        {veDinheiro && (
          <div className="cartao" data-testid="entradaCompra">
            <h3>Compra dos animais (opcional)</h3>
            <CampoNumero rotulo="Preço por cabeça" valor={compra.preco} aoMudar={setC('preco')} unidade="R$" nome="entradaPreco"
              dica="Quanto pagou em cada animal novo. Fica separado da compra do começo do lote. Se não souber agora, lance depois na ficha do lote." />
            <CampoNumero rotulo="Comissão" valor={compra.com} aoMudar={setC('com')} unidade="%" nome="entradaComissao" />
            <CampoNumero rotulo="Frete" valor={compra.frete} aoMudar={setC('frete')} unidade="R$" nome="entradaFrete" />
            <CampoNumero rotulo="NF + GTA" valor={compra.nfGta} aoMudar={setC('nfGta')} unidade="R$" nome="entradaNf" />
            {totalCompra != null && <p style={{ margin: 0 }}><b data-testid="entradaTotalCompra">Total da compra: {rs(totalCompra)}</b> <span className="mudo">({rs(totalCompra / cab)} por cabeça)</span></p>}
          </div>
        )}

        <CampoTexto rotulo="De onde vieram (opcional)" valor={f.origem} aoMudar={set('origem')} nome="entradaOrigem" maxLength={80} dica="Fazenda, vendedor ou leilão." />
        <CampoTexto rotulo="Observações" valor={f.obs} aoMudar={set('obs')} nome="entradaObs" multilinha maxLength={300} />

        <div className="cartao">
          <b>O que vai acontecer</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li>O lote passa de <b>{lote.qtdCabecas}</b> para <b>{lote.qtdCabecas + Math.max(0, cab)}</b> cabeças.</li>
            <li>Trato, rateio dos gastos e diária contam os novos {dataOk ? `a partir de ${fmtData(f.data)}` : 'a partir da data da entrada'}.</li>
            {veDinheiro && <li>Na ficha do lote, os gastos ficam separados em <b>antes e depois</b> da entrada, e você vê quanto custou cada cabeça dos animais antigos e dos novos.</li>}
            {veDinheiro && totalCompra != null && <li>A compra de {rs(totalCompra)} entra no Dinheiro do lote.</li>}
            {!porLote && <li>Depois de salvar, o app abre a pesagem para você pôr o brinco e o peso dos animais novos.</li>}
          </ul>
          <p className="mudo" style={{ fontSize: 14, margin: '8px 0 0' }}>Lançou errado? Na ficha do lote, em “Animais acrescentados”, dá para desfazer.</p>
        </div>

        <button className="btn largo" onClick={salvar} disabled={salvando} data-testid="salvarEntrada">
          {cab > 0 ? `Acrescentar ${cab} ${cab === 1 ? 'animal' : 'animais'} ao lote` : 'Acrescentar ao lote'}
        </button>
        <Link to={`/lotes/${loteId}`} replace className="btn sec largo" style={{ marginTop: 10 }}>Cancelar</Link>
      </main>
    </>
  );
}
