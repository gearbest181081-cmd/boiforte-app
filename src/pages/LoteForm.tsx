import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { criarLote, db, FASES, registrarCompraLote, type Controle, type Fase, type Lote, type Sexo } from '../db';
import { nomeSugerido, resumoParaObs, type DadosNota } from '../notaFiscal';
import { ImportarNota, type ViaNota } from '../components/ImportarNota';
import { rs } from './Nutricao';
import { fmtData, fmtNum, hojeISO } from '../calc';
import { TIPOS } from '../nutricao';
import { GMD_SUGERIDO, PESO_ALVO_SUGERIDO, usaPesoAlvo } from '../fases';
import { atualizarLote, entrarNoPiquete, quemEstaNoPiquete } from '../pasto';
import { BotaoGravar, CampoData, CampoEscolha, CampoNumero, CampoTexto, num, numReais, Opcoes, Topo, useAviso } from '../components/ui';
import { idDaRota } from '../navegacao';
import { useFazendaAtiva } from '../components/FiltroFazenda';
import { mensagemDeErro } from '../erros';

export { GMD_SUGERIDO, PESO_ALVO_SUGERIDO };

interface CamposLote {
  nome: string; propriedadeId: number; piqueteId: number; fase: Fase; sexo: Sexo; controle: Controle; qtd: string; data: string;
  pesoEntrada: string; pesoAlvo: string; gmdMeta: string; obs: string; formulaId: number; consumo: string;
}
/** O que está na tela, do jeito que vai para o banco. */
const paraLote = (f: CamposLote) => ({
  nome: f.nome.trim(), propriedadeId: f.propriedadeId, fase: f.fase, sexo: f.sexo, controle: f.controle,
  qtdCabecas: Math.round(num(f.qtd) ?? 0), dataEntrada: f.data, pesoAlvo: usaPesoAlvo(f.fase) ? num(f.pesoAlvo) : null, gmdMeta: num(f.gmdMeta), obs: f.obs.trim() || undefined,
  formulaId: f.formulaId || null, consumoPctPV: num(f.consumo) ? num(f.consumo)! / 100 : null,
});

export function LoteForm() {
  const { id } = useParams();
  const editando = id != null;
  // lote como estava quando a tela abriu (undefined: lendo; null: não existe)
  const [inicio, setInicio] = useState<CamposLote | null | undefined>(undefined);
  const nav = useNavigate();
  const aviso = useAviso();
  const props = useLiveQuery(() => db.propriedades.toArray());
  const { paraNovo } = useFazendaAtiva();
  const formulas = useLiveQuery(() => db.formulas.toArray());
  const [f, setF] = useState<CamposLote>({
    nome: '', propriedadeId: 0, piqueteId: 0, fase: 'rip' as Fase, sexo: 'macho' as Sexo, controle: 'lote' as Controle,
    qtd: '', data: hojeISO(), pesoEntrada: '', pesoAlvo: String(PESO_ALVO_SUGERIDO.rip), gmdMeta: String(GMD_SUGERIDO.rip).replace('.', ','), obs: '', formulaId: 0, consumo: '',
  });
  const set = (k: keyof typeof f) => (v: any) => setF((x) => ({ ...x, [k]: v }));
  // compra que veio da nota fiscal (só no lote novo)
  const [nota, setNota] = useState<{ d: DadosNota; via: ViaNota; repetida: string | null } | null>(null);
  const [compra, setCompra] = useState({ preco: '', frete: '0', com: '0', nfGta: '0' });
  const setC = (k: keyof typeof compra) => (v: string) => setCompra((x) => ({ ...x, [k]: v }));

  const aplicarNota = async (d: DadosNota, via: ViaNota) => {
    const br = (v: number | null) => (v == null ? '' : String(v).replace('.', ','));
    setF((x) => {
      const fase: Fase = d.recria && x.fase !== 'rip' ? 'rip' : x.fase; // nota de bezerro/garrote: lote de recria (RIP)
      const obsNota = resumoParaObs(d);
      return {
        ...x, fase,
        gmdMeta: fase !== x.fase ? String(GMD_SUGERIDO[fase]).replace('.', ',') : x.gmdMeta,
        pesoAlvo: fase !== x.fase ? (usaPesoAlvo(fase) ? String(PESO_ALVO_SUGERIDO[fase]) : '') : x.pesoAlvo,
        nome: x.nome.trim() ? x.nome : nomeSugerido(d),
        sexo: d.sexo ?? x.sexo,
        controle: 'lote',
        qtd: d.cabecas ? String(d.cabecas) : x.qtd,
        data: d.data ?? x.data,
        pesoEntrada: d.pesoMedio ? br(d.pesoMedio) : x.pesoEntrada,
        // tira o resumo de uma nota lida antes e põe o da nota nova
        obs: [x.obs.replace(/Compra pela NF [^\n]*/g, '').trim(), obsNota].filter(Boolean).join('\n'),
      };
    });
    setCompra((c) => ({ ...c, preco: d.precoCab ? br(d.precoCab) : '', frete: d.frete ? br(d.frete) : '0' }));
    // a mesma nota já virou lote? (procura a chave, ou o número + vendedor, nas observações dos lotes)
    const lotes = await db.lotes.toArray();
    const marca = d.chave ?? (d.numero && d.fornecedor ? `Compra pela NF ${d.numero}` : null);
    const igual = marca ? lotes.find((l) => l.obs?.includes(marca) && (d.chave || (d.fornecedor && l.obs.includes(d.fornecedor)))) : undefined;
    setNota({ d, via, repetida: igual ? igual.nome : null });
    aviso('Nota lida. Confira os campos antes de salvar.');
  };

  useEffect(() => {
    if (!editando) return;
    db.lotes.get(idDaRota(id)).then((l) => {
      if (!l) return setInicio(null);
      const campos: CamposLote = {
        nome: l.nome, propriedadeId: l.propriedadeId, piqueteId: l.piqueteId ?? 0, fase: l.fase, sexo: l.sexo, controle: l.controle,
        qtd: String(l.qtdCabecas), data: l.dataEntrada, pesoEntrada: '', pesoAlvo: l.pesoAlvo ? String(l.pesoAlvo).replace('.', ',') : '',
        gmdMeta: l.gmdMeta ? String(l.gmdMeta).replace('.', ',') : '', obs: l.obs ?? '',
        formulaId: l.formulaId ?? 0, consumo: l.consumoPctPV ? String(+(l.consumoPctPV * 100).toFixed(4)).replace('.', ',') : '',
      };
      setF(campos);
      setInicio(campos);
    });
  }, [editando, id]);

  useEffect(() => {
    // com várias fazendas e nenhuma escolhida, a pessoa escolhe: antes ia sozinho para a primeira
    if (!editando && paraNovo && !f.propriedadeId) setF((x) => ({ ...x, propriedadeId: paraNovo }));
  }, [editando, paraNovo, f.propriedadeId]);

  const piquetes = useLiveQuery(async () => {
    if (!f.propriedadeId) return [];
    const mods = await db.modulos.where('propriedadeId').equals(f.propriedadeId).toArray();
    const out: { id: number; nome: string; ocupado: boolean }[] = [];
    for (const m of mods) {
      const ps = await db.piquetes.where('moduloId').equals(m.id!).toArray();
      for (const p of ps) {
        const quem = await quemEstaNoPiquete(p.id!);
        out.push({ id: p.id!, nome: `${m.nome} › ${p.nome}${quem ? ` (ocupado: ${quem.nome})` : ''}`, ocupado: !!quem });
      }
    }
    return out;
  }, [f.propriedadeId]);

  // Na Cria não tem peso alvo (a venda segue outros critérios): o campo some e o lote fica sem.
  const trocarFase = (fase: Fase) => setF((x) => ({ ...x, fase, gmdMeta: String(GMD_SUGERIDO[fase]).replace('.', ','), pesoAlvo: usaPesoAlvo(fase) ? String(PESO_ALVO_SUGERIDO[fase]) : '' }));

  if (editando && inicio === undefined) return <Topo titulo="Editar lote" voltar />;
  if (editando && inicio === null) return (<><Topo titulo="Editar lote" voltar /><main><p>Lote não encontrado. Se foi apagado, veja na <Link to="/lixeira">Lixeira</Link>.</p></main></>);
  if (props && props.length === 0) {
    return (
      <>
        <Topo titulo="Novo lote" voltar />
        <main>
          <p>Antes de criar um lote, cadastre a sua fazenda.</p>
          <button className="btn largo" onClick={() => nav('/fazenda')}>Cadastrar fazenda</button>
        </main>
      </>
    );
  }

  const salvar = async () => {
    const qtd = num(f.qtd) ?? 0;
    if (!f.nome.trim()) return aviso('Dê um nome para o lote. Ex.: "Lote 1 - Machos".', true);
    if (f.controle === 'lote' && !(qtd > 0)) return aviso('Informe quantas cabeças tem o lote.', true);
    if (!f.propriedadeId) return aviso('Escolha a fazenda.', true);
    const dados = paraLote(f);
    try {
      if (editando) {
        const antes = paraLote(inicio!);
        const mud = Object.fromEntries(Object.entries(dados).filter(([k, v]) => v !== antes[k as keyof typeof antes])) as Partial<Lote>;
        const semPiquete = await atualizarLote(idDaRota(id), mud);
        aviso(semPiquete ? 'Lote atualizado. Ele saiu do piquete da outra fazenda: escolha o novo em “Mudar de piquete”.' : 'Lote atualizado.');
        nav(`/lotes/${id}`, { replace: true });
        return;
      }
      const peso = f.controle === 'lote' ? num(f.pesoEntrada) : null;
      const novo = await criarLote({ ...dados, piqueteId: null }, peso);
      const problemas: string[] = [];
      // o piquete entra pela ocupação (um lote por piquete, com o histórico de entrada e saída)
      if (f.piqueteId) {
        try {
          await entrarNoPiquete({ tipo: 'lote', ocupanteId: novo, piqueteId: f.piqueteId, data: f.data, cabecas: Math.round(qtd), pesoMedio: peso });
        } catch (e) { problemas.push(`ficou sem piquete: ${mensagemDeErro(e)}`); }
      }
      // compra do gado: lança no dinheiro do lote (preço por cabeça + comissão + frete + NF/GTA)
      const preco = numReais(compra.preco);
      const temCompra = f.controle === 'lote' && preco != null && preco > 0; // da nota lida ou digitada campo a campo
      if (temCompra) {
        try {
          await registrarCompraLote(novo, { data: f.data, precoCab: preco, comissaoPct: (num(compra.com) ?? 0) / 100, frete: numReais(compra.frete) ?? 0, nfGta: numReais(compra.nfGta) ?? 0 });
        } catch (e) { problemas.push(`a compra não entrou: ${mensagemDeErro(e)} Lance em Dinheiro do lote.`); }
      }
      if (problemas.length) aviso(`Lote salvo, mas ${problemas.join(' E ')}`, true);
      else aviso(temCompra ? 'Lote e compra salvos no celular.' : 'Lote salvo no celular.');
      nav(f.controle === 'individual' ? `/pesar/${novo}` : `/lotes/${novo}`, { replace: true });
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };

  return (
    <>
      <Topo titulo={editando ? 'Editar lote' : 'Novo lote'} voltar />
      <main>
        {!editando && <ImportarNota aoLer={aplicarNota} />}
        {nota && <ResumoNota d={nota.d} repetida={nota.repetida} />}

        <CampoTexto rotulo="Nome do lote" valor={f.nome} aoMudar={set('nome')} nome="nome" dica='Ex.: "Macho 1º lote" ou "Novilhas TIP"' />

        {props && props.length > 1 && (
          <CampoEscolha rotulo="Fazenda" nome="fazenda" valor={f.propriedadeId} aoMudar={(v) => setF((x) => ({ ...x, propriedadeId: Number(v), piqueteId: 0 }))}>
            {!f.propriedadeId && <option value={0}>Escolha a fazenda…</option>}
            {props.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </CampoEscolha>
        )}

        <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Fase</span>
          {/* Cria tem módulo próprio (grupos de manejo); lote antigo de cria continua aparecendo para editar */}
          <Opcoes valor={f.fase} aoMudar={trocarFase} opcoes={(Object.keys(FASES) as Fase[]).filter((k) => k !== 'cria' || f.fase === 'cria').map((k) => ({ valor: k, rotulo: FASES[k].split(' (')[0] }))} />
          {!editando && <div className="dica" style={{ marginTop: 8 }}>Vacas, touros e bezerros ficam no menu <Link to="/cria">Cria</Link>, em grupos de manejo.</div>}
          {editando && <div className="dica" style={{ marginTop: 8 }}>Para passar o lote de RIP para TIP guardando o histórico, use o botão <b>Passar para TIP</b> na tela do lote.</div>}
        </div>

        <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Sexo</span>
          <Opcoes tres valor={f.sexo} aoMudar={set('sexo')} opcoes={[{ valor: 'macho', rotulo: 'Macho' }, { valor: 'femea', rotulo: 'Fêmea' }, { valor: 'misto', rotulo: 'Misto' }]} />
        </div>

        <div className="campo"><span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>Como você quer controlar?</span>
          <Opcoes valor={f.controle} aoMudar={set('controle')} opcoes={[
            { valor: 'lote', rotulo: 'Pelo lote', dica: 'peso médio do grupo' },
            { valor: 'individual', rotulo: 'Por cabeça', dica: 'peso de cada brinco' },
          ]} />
        </div>

        {f.controle === 'lote' && <CampoNumero rotulo="Quantidade de cabeças" valor={f.qtd} aoMudar={set('qtd')} unidade="cab" nome="qtd" />}

        <CampoData rotulo="Data de entrada" valor={f.data} aoMudar={set('data')} nome="dataEntrada" />

        {!editando && f.controle === 'lote' && (
          <CampoNumero rotulo="Peso médio na entrada" valor={f.pesoEntrada} aoMudar={set('pesoEntrada')} unidade="kg" pesoVivo nome="pesoEntrada" dica="Vira a primeira pesagem do lote. Pode deixar em branco e pesar depois." />
        )}
        {!editando && f.controle === 'individual' && (
          <div className="dica">Depois de salvar, o app abre a pesagem para você lançar o brinco e o peso de cada animal.</div>
        )}

        {usaPesoAlvo(f.fase) && (
          <CampoNumero rotulo="Peso alvo (saída)" valor={f.pesoAlvo} aoMudar={set('pesoAlvo')} unidade="kg" pesoVivo nome="pesoAlvo" dica="Peso que você quer atingir para vender ou mudar de fase." />
        )}
        <CampoNumero rotulo="GMD esperado" valor={f.gmdMeta} aoMudar={set('gmdMeta')} unidade="kg/dia" nome="gmdMeta" dica="Sugestão pela fase. O app avisa quando o lote ficar 10% abaixo." />

        {!editando && piquetes && piquetes.length > 0 && (
          <CampoEscolha rotulo="Piquete (opcional)" nome="piquete" valor={f.piqueteId} aoMudar={(v) => set('piqueteId')(Number(v))}
            dica="Um piquete recebe um lote ou grupo por vez.">
            <option value={0}>Nenhum</option>
            {piquetes.map((p) => <option key={p.id} value={p.id} disabled={p.ocupado}>{p.nome}</option>)}
          </CampoEscolha>
        )}
        {editando && <div className="dica">Para mudar o lote de piquete, use o botão "Mudar de piquete" na tela do lote.</div>}

        <CampoEscolha rotulo="Dieta / suplemento" nome="formula" valor={f.formulaId} aoMudar={(v) => set('formulaId')(Number(v))}
          dica={formulas?.length === 0 ? 'Crie fórmulas em Menu › Fórmulas de ração.' : 'Usada no trato do dia e no custo do lote.'}>
          <option value={0}>Nenhuma (só pasto e sal)</option>
          {formulas?.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
        </CampoEscolha>
        {f.formulaId ? (
          <CampoNumero rotulo="% PV fornecido neste lote" valor={f.consumo} aoMudar={set('consumo')} unidade="% PV" nome="consumoLote"
            dica={`Deixe em branco para usar o da fórmula (${String(+((formulas?.find((x) => x.id === f.formulaId)?.consumoPctPV ?? 0) * 100).toFixed(3)).replace('.', ',')}% PV). ${TIPOS[formulas?.find((x) => x.id === f.formulaId)?.tipo ?? 'outro'].descricao}`} />
        ) : null}

        {!editando && f.controle === 'lote' && (
          <div className="cartao" data-testid="compraNota">
            <h3>{nota ? 'Compra (da nota)' : 'Compra do gado'}</h3>
            <CampoNumero rotulo="Preço por cabeça" valor={compra.preco} aoMudar={setC('preco')} unidade="R$" nome="notaPreco"
              dica={nota ? 'Valor dos animais na nota dividido pelas cabeças.' : 'Quanto pagou em cada animal. Se não souber agora, deixe em branco e lance depois no Dinheiro do lote.'} />
            <CampoNumero rotulo="Frete do lote" valor={compra.frete} aoMudar={setC('frete')} unidade="R$" nome="notaFrete" />
            <CampoNumero rotulo="Comissão" valor={compra.com} aoMudar={setC('com')} unidade="%" nome="notaComissao" dica="Se pagou comissão ao corretor, coloque aqui." />
            <CampoNumero rotulo="NF + GTA" valor={compra.nfGta} aoMudar={setC('nfGta')} unidade="R$" nome="notaNfGta" dica="Custo da emissão da nota e da GTA, se teve." />
            {(() => {
              const q = num(f.qtd) ?? 0, p = numReais(compra.preco) ?? 0;
              const t = q * p * (1 + (num(compra.com) ?? 0) / 100) + (numReais(compra.frete) ?? 0) + (numReais(compra.nfGta) ?? 0);
              return p > 0 && q > 0 ? <p style={{ margin: 0 }}><b>Total da compra: {rs(t)}</b> <span className="mudo">({rs(t / q)} por cabeça)</span></p> : null;
            })()}
            <div className="dica" style={{ marginTop: 6 }}>Ao salvar, a compra entra no Dinheiro do lote.</div>
          </div>
        )}
        {!editando && f.controle === 'individual' && (
          <div className="dica">Compra do gado: no controle por cabeça, depois de pesar os animais, lance a compra na tela do lote, em Dinheiro.</div>
        )}

        <CampoTexto rotulo="Observações" valor={f.obs} aoMudar={set('obs')} nome="loteObs" multilinha />

        <BotaoGravar className="btn largo" aoGravar={salvar}>Salvar lote</BotaoGravar>
      </main>
    </>
  );
}

/** O que foi lido da nota, para a pessoa conferir. */
export function ResumoNota({ d, repetida }: { d: DadosNota; repetida: string | null }) {
  const linhas: [string, string | null][] = [
    ['Vendedor', d.fornecedor ? `${d.fornecedor}${d.docFornecedor ? ` (${d.docFornecedor})` : ''}` : null],
    ['Origem', d.origem],
    ['Nota', d.numero ? `nº ${d.numero}${d.emissao ? ` de ${fmtData(d.emissao)}` : ''}` : null],
    ['Animais', d.descricao || null],
    ['Cabeças', d.cabecas ? String(d.cabecas) : null],
    ['Peso médio', d.pesoMedio ? `${fmtNum(d.pesoMedio, 1)} kg${d.pesoTotal ? ` (total ${fmtNum(d.pesoTotal, 0)} kg)` : ''}` : null],
    ['Valor dos animais', d.valorAnimais ? rs(d.valorAnimais) : null],
    ['Frete', d.frete ? rs(d.frete) : null],
    ['GTA', d.gta.length ? d.gta.join(', ') : null],
  ];
  return (
    <div className="cartao" data-testid="resumoNota">
      <h3>Veio da nota</h3>
      {repetida && <div className="alerta ruim" data-testid="notaRepetida"><span className="ic">⚠️</span><div><b>Esta nota já foi usada</b>Ela já está no lote "{repetida}". Confira para não lançar a compra duas vezes.</div></div>}
      <table className="tab"><tbody>
        {linhas.filter(([, v]) => v).map(([k, v]) => <tr key={k}><td className="mudo">{k}</td><td>{v}</td></tr>)}
      </tbody></table>
      {d.faltando.length > 0 && <div className="alerta atencao" style={{ marginTop: 8 }} data-testid="notaFaltando"><span className="ic">✍️</span><div><b>Não achei na nota</b>{d.faltando.join(', ')}. Preencha abaixo.</div></div>}
      {d.avisos.map((a) => <div key={a} className="dica">{a}</div>)}
      <div className="dica" style={{ marginTop: 6 }}>Confira tudo abaixo antes de salvar.</div>
    </div>
  );
}
