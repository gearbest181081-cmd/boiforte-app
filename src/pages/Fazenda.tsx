import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { db, excluirModulo, excluirPropriedade, type Modulo, type Piquete, type Propriedade } from '../db';
import { useApagar, VAI_PARA_LIXEIRA } from '../components/Apagar';
import { atualizarModulo, dicaAreaPiquete, FOLGA_AREA_HA, lotacaoModulo, novoModulo, novoPiquete, ocupantesAtuais, usoDaArea } from '../pasto';
import { fmtNum } from '../calc';
import { BotaoGravar, CampoNumero, CampoTexto, num, Opcoes, Topo, useAviso } from '../components/ui';
import { AreaDoModulo, PassouDaArea } from '../components/AreaModulo';
import { ImportarMapa } from '../components/ImportarMapa';

// Mudar os dados da fazenda: só dono e gerente (sem nuvem, quem usa o celular)
import { usePapel } from '../nuvem/useNuvem';
import { mensagemDeErro } from '../erros';

const UFS: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO',
  maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE',
  piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC',
  'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
};
/** "Mato Grosso do Sul" (falado ou escrito) vira "MS"; o resto fica com até 2 letras. */
export function sigla(v: string): string {
  const s = v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  return UFS[s] ?? v.replace(/\s/g, '').slice(0, 2).toUpperCase();
}

export function Fazenda() {
  const props = useLiveQuery(() => db.propriedades.toArray());
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const papel = usePapel();
  const podeMudar = papel !== undefined && papel !== 'vaqueiro' && papel !== 'consultor';
  return (
    <>
      <Topo titulo="Fazenda" voltar />
      <main>
        {props?.length === 0 && !novo && (
          <div className="dica">Comece cadastrando sua fazenda. Depois, se quiser, separe em módulos e piquetes.</div>
        )}
        {props?.map((p) => (editando === p.id
          ? <FormPropriedade key={p.id} p={p} aoSalvar={() => setEditando(null)} aoCancelar={() => setEditando(null)} />
          : <CartaoPropriedade key={p.id} p={p} editar={podeMudar ? () => setEditando(p.id!) : undefined} />))}
        {novo || props?.length === 0 ? <FormPropriedade aoSalvar={() => setNovo(false)} aoCancelar={props?.length ? () => setNovo(false) : undefined} /> : podeMudar && (
          <button className="btn sec largo" onClick={() => setNovo(true)}>+ Outra fazenda</button>
        )}
      </main>
    </>
  );
}

/** Cadastro da fazenda. Com p, muda o nome, o município e a área de uma fazenda já cadastrada. */
function FormPropriedade({ p, aoSalvar, aoCancelar }: { p?: Propriedade; aoSalvar: () => void; aoCancelar?: () => void }) {
  const aviso = useAviso();
  const [nome, setNome] = useState(p?.nome ?? '');
  const [municipio, setMunicipio] = useState(p?.municipio ?? '');
  const [uf, setUf] = useState(p?.uf ?? '');
  const [area, setArea] = useState(p?.areaHa != null ? String(p.areaHa).replace('.', ',') : '');
  const salvar = async () => {
    if (!nome.trim()) return aviso('Informe o nome da fazenda.', true);
    const dados = { nome: nome.trim(), municipio: municipio.trim() || undefined, uf: uf.trim().toUpperCase() || undefined, areaHa: num(area) ?? undefined };
    try {
      if (p) await db.propriedades.update(p.id!, dados);
      else await db.propriedades.add({ ...dados, criadoEm: Date.now() });
    } catch (e) { return aviso(mensagemDeErro(e), true); }
    aviso(p ? 'Dados da fazenda salvos.' : 'Fazenda cadastrada.');
    aoSalvar();
  };
  return (
    <div className="cartao" data-testid={p ? 'editarFazendaForm' : undefined}>
      <h3>{p ? 'Dados da fazenda' : 'Nova fazenda'}</h3>
      <CampoTexto rotulo="Nome da fazenda" valor={nome} aoMudar={setNome} nome="fazendaNome" />
      <div className="grade">
        <CampoTexto rotulo="Município" valor={municipio} aoMudar={setMunicipio} nome="fazendaMunicipio" />
        <CampoTexto rotulo="UF" valor={uf} aoMudar={(v) => setUf(sigla(v))} nome="fazendaUf" dica="Ex.: MS, MT, GO" />
      </div>
      <CampoNumero rotulo="Área total" valor={area} aoMudar={setArea} unidade="ha" />
      <div className="botoes">
        <BotaoGravar aoGravar={salvar}>Salvar fazenda</BotaoGravar>
        {aoCancelar && <button className="btn sec" onClick={aoCancelar}>Cancelar</button>}
      </div>
    </div>
  );
}

function CartaoPropriedade({ p, editar }: { p: Propriedade; editar?: () => void }) {
  const apagarComDesfazer = useApagar();
  const modulos = useLiveQuery(() => db.modulos.where('propriedadeId').equals(p.id!).toArray(), [p.id]);
  const nLotes = useLiveQuery(() => db.lotes.where('propriedadeId').equals(p.id!).count(), [p.id]);
  const [novoMod, setNovoMod] = useState(false);
  const [mapa, setMapa] = useState(false);
  const podeMudar = !!editar;
  const apagar = async () => {
    if (!window.confirm(`Apagar a fazenda "${p.nome}" com todos os lotes, pesagens, módulos e piquetes, e os gastos, custos fixos e funcionários que são só dela? ${VAI_PARA_LIXEIRA}`)) return;
    await apagarComDesfazer(() => excluirPropriedade(p.id!), `Fazenda "${p.nome}" apagada.`);
  };
  return (
    <div className="cartao">
      <div className="linha-lote"><h3>{p.nome} <span className="mudo" style={{ fontWeight: 400 }}>· {nLotes ?? 0} lotes</span></h3>{editar && <button type="button" className="btn sec pequeno" onClick={editar} data-testid="editarFazenda">✏️ Editar</button>}</div>
      <p className="mudo">{[p.municipio, p.uf].filter(Boolean).join(' / ')}{p.areaHa ? ` · ${p.areaHa} ha` : ''}</p>
      <Link to={`/fazenda/${p.id}/documentos`} className="btn sec largo" style={{ marginBottom: 8 }}>
        {p.lat != null || (p.contorno?.length ?? 0) >= 3 ? '📍 ' : ''}Documentos e localização (CAR, ITR, GPS)
      </Link>
      {modulos?.map((m) => <BlocoModulo key={m.id} m={m} podeMudar={podeMudar} />)}
      {podeMudar && <hr />}
      {mapa ? <ImportarMapa propriedadeId={p.id!} fechar={() => setMapa(false)} />
        : novoMod
          ? <FormModulo propriedadeId={p.id!} fechar={() => setNovoMod(false)} />
          : podeMudar && (
            <div className="botoes">
              <button className="btn sec pequeno" onClick={() => setNovoMod(true)}>+ Módulo</button>
              <button className="btn sec pequeno" data-testid="abrirImportarMapa" onClick={() => setMapa(true)}>🗺️ Importar mapa do Google Earth</button>
            </div>
          )}
      {podeMudar && <div className="botoes"><button className="btn perigo pequeno" onClick={apagar}>Apagar fazenda</button></div>}
    </div>
  );
}

function BlocoModulo({ m, podeMudar }: { m: Modulo; podeMudar: boolean }) {
  const aviso = useAviso();
  const apagarComDesfazer = useApagar();
  const piquetes = useLiveQuery(() => db.piquetes.where('moduloId').equals(m.id!).toArray(), [m.id]);
  const ocupantes = useLiveQuery(() => ocupantesAtuais(), [piquetes]);
  const [nome, setNome] = useState('');
  const [area, setArea] = useState('');
  const [capim, setCapim] = useState('');
  const [aberto, setAberto] = useState(false);
  // Vindo do Pasto por "Informar a área" (/fazenda?modulo=ID): já abre o manejo deste módulo.
  const [busca] = useSearchParams();
  const pedido = podeMudar && Number(busca.get('modulo')) === m.id;
  const [ajustes, setAjustes] = useState(pedido);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { if (pedido) caixa.current?.scrollIntoView({ block: 'start' }); }, [pedido]);
  const uso = usoDaArea(m, piquetes ?? []);
  const add = async () => {
    if (!nome.trim()) return aviso('Dê um nome ao piquete.', true);
    try {
      await novoPiquete({ moduloId: m.id!, nome: nome.trim(), areaHa: num(area) ?? undefined, capim: capim.trim() || undefined });
      setNome(''); setArea(''); setCapim(''); setAberto(false);
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const apagarMod = async () => {
    if (!window.confirm(`Apagar o módulo "${m.nome}" e seus piquetes (com o histórico de entradas, saídas e satélite)? ${VAI_PARA_LIXEIRA}`)) return;
    await apagarComDesfazer(() => excluirModulo(m.id!), `Módulo "${m.nome}" apagado.`);
  };
  const lot = lotacaoModulo(piquetes ?? [], ocupantes ?? [], m.areaHa);
  return (
    <div ref={caixa} style={{ borderLeft: '4px solid var(--verde-claro)', paddingLeft: 12, margin: '12px 0' }} data-testid="blocoModulo">
      <div className="linha-lote"><b>{m.nome}</b>{podeMudar && <button className="remover" aria-label="Apagar módulo" onClick={apagarMod}>×</button>}</div>
      <p className="mudo" style={{ margin: '2px 0 6px' }}>
        {m.sistema === 'continuo' ? 'Contínuo' : 'Rotacionado'}
        {m.diasOcupacao ? ` · ${m.diasOcupacao} dias ocupado` : ''}{m.diasDescanso ? ` · ${m.diasDescanso} de descanso` : ''}
        {lot.uaHa != null ? ` · ${fmtNum(lot.uaHa, 2)} UA/ha` : ''}{m.capacidadeUA ? ` (aguenta ${fmtNum(m.capacidadeUA, 2)})` : ''}
      </p>
      {piquetes && <AreaDoModulo uso={uso} informar={ajustes || !podeMudar ? undefined : () => { setAberto(false); setAjustes(true); }} />}
      {piquetes?.length === 0 && <p className="mudo">Sem piquetes.</p>}
      {piquetes?.map((p) => {
        const quem = ocupantes?.find((o) => o.piqueteId === p.id);
        return (
          <Link key={p.id} to={`/pasto/piquete/${p.id}`} className="linha-lote" style={{ padding: '6px 0', borderBottom: '1px solid var(--borda)', textDecoration: 'none', color: 'inherit' }}>
            <span>{p.nome}<span className="mudo">{p.capim ? ` · ${p.capim}` : ''}{p.areaHa ? ` · ${fmtNum(p.areaHa, 2)} ha` : ''}</span></span>
            <span className="mudo">{quem ? `${quem.nome} · ${quem.cabecas} cab` : 'vazio'}</span>
          </Link>
        );
      })}
      {ajustes ? <AjustesModulo m={m} piquetes={piquetes ?? []} fechar={() => setAjustes(false)} /> : aberto ? (
        <div style={{ marginTop: 10 }}>
          <CampoTexto rotulo="Nome do piquete" valor={nome} aoMudar={setNome} />
          <div className="grade">
            <CampoNumero rotulo="Área" valor={area} aoMudar={setArea} unidade="ha" nome="piqueteArea" dica={dicaAreaPiquete(uso)} />
            <CampoTexto rotulo="Capim" valor={capim} aoMudar={setCapim} />
          </div>
          <PassouDaArea uso={uso} area={num(area)} />
          <div className="botoes"><BotaoGravar className="btn pequeno" aoGravar={add}>Salvar piquete</BotaoGravar><button className="btn sec pequeno" onClick={() => setAberto(false)}>Cancelar</button></div>
        </div>
      ) : podeMudar && (
        <div className="botoes" style={{ marginTop: 8 }}>
          <button className="btn sec pequeno" onClick={() => setAberto(true)}>+ Piquete</button>
          <button className="btn sec pequeno" onClick={() => setAjustes(true)} data-testid="editarModulo">✏️ Editar módulo</button>
        </div>
      )}
    </div>
  );
}

/** Novo módulo: nome e área. A área limita a soma das áreas dos piquetes. */
function FormModulo({ propriedadeId, fechar }: { propriedadeId: number; fechar: () => void }) {
  const aviso = useAviso();
  const [nome, setNome] = useState('');
  const [area, setArea] = useState('');
  const salvar = async () => {
    if (!nome.trim()) return aviso('Dê um nome ao módulo. Ex.: "Retiro de cima".', true);
    const a = num(area);
    if (a == null) return aviso('Informe a área do módulo em hectares.', true);
    try {
      await novoModulo({ propriedadeId, nome, areaHa: a });
      aviso('Módulo salvo. Agora cadastre os piquetes dele.');
      fechar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <div data-testid="novoModulo">
      <p style={{ margin: '4px 0 8px' }}><b>Novo módulo</b></p>
      <CampoTexto rotulo="Nome do módulo" valor={nome} aoMudar={setNome} nome="moduloNome" placeholder="Ex.: Retiro de cima" />
      <CampoNumero rotulo="Área do módulo" valor={area} aoMudar={setArea} unidade="ha" nome="moduloArea"
        dica="A área total do módulo. A soma das áreas dos piquetes não vai poder passar disso." />
      <div className="botoes"><BotaoGravar className="btn pequeno" aoGravar={salvar}>Salvar módulo</BotaoGravar><button className="btn sec pequeno" onClick={fechar}>Cancelar</button></div>
    </div>
  );
}

/** Editar o módulo: nome, área, rotacionado ou contínuo, dias de ocupação e descanso, capacidade de suporte. */
function AjustesModulo({ m, piquetes, fechar }: { m: Modulo; piquetes: Piquete[]; fechar: () => void }) {
  const aviso = useAviso();
  const t = (v?: number) => (v == null ? '' : String(v).replace('.', ','));
  const [nome, setNome] = useState(m.nome);
  const [area, setArea] = useState(t(m.areaHa));
  const [sistema, setSistema] = useState<'rotacionado' | 'continuo'>(m.sistema ?? 'rotacionado');
  const [ocup, setOcup] = useState(t(m.diasOcupacao));
  const [desc, setDesc] = useState(t(m.diasDescanso));
  const [cap, setCap] = useState(t(m.capacidadeUA));
  const usada = usoDaArea(null, piquetes).usada;
  const a = num(area);
  const salvar = async () => {
    if (!nome.trim()) return aviso('Dê um nome ao módulo.', true);
    if (a == null) return aviso('Informe a área do módulo em hectares.', true);
    try {
      const o = num(ocup), d = num(desc);
      await atualizarModulo(m.id!, {
        nome: nome.trim(), areaHa: a, sistema, diasOcupacao: o ? Math.round(o) : undefined, diasDescanso: d != null ? Math.round(d) : undefined, capacidadeUA: num(cap) ?? undefined,
      });
      aviso('Módulo salvo.');
      fechar();
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  return (
    <div style={{ marginTop: 10 }} data-testid="formEditarModulo">
      <p style={{ margin: '4px 0 8px' }}><b>Editar módulo</b></p>
      <CampoTexto rotulo="Nome do módulo" valor={nome} aoMudar={setNome} nome="modNome" />
      <CampoNumero rotulo="Área do módulo" valor={area} aoMudar={setArea} unidade="ha" nome="modArea"
        dica={usada > 0 ? `Os piquetes somam ${fmtNum(usada, 2)} ha: a área do módulo não pode ser menor que isso.` : 'A soma das áreas dos piquetes não vai poder passar disso.'} />
      {a != null && a > 0 && usada > a + FOLGA_AREA_HA && (m.areaHa == null || a < m.areaHa ? (
        <div className="alerta ruim" role="status" data-testid="moduloMenorQuePiquetes">
          <span className="ic">⚠️</span>
          <div><b>Menor que os piquetes</b>Os piquetes já somam {fmtNum(usada, 2)} ha. Aumente a área do módulo ou diminua a dos piquetes antes.</div>
        </div>
      ) : (
        // os piquetes já passavam da área (ex.: dois celulares sem internet): manter ou aumentar a área pode
        <div className="alerta atencao" role="status" data-testid="moduloMenorQuePiquetes">
          <span className="ic">🔔</span>
          <div><b>Os piquetes ainda passam da área</b>Eles somam {fmtNum(usada, 2)} ha. Pode salvar, mas depois diminua a área de algum piquete ou aumente mais a do módulo.</div>
        </div>
      ))}
      <Opcoes valor={sistema} aoMudar={setSistema} opcoes={[{ valor: 'rotacionado', rotulo: 'Rotacionado', dica: 'o gado roda nos piquetes' }, { valor: 'continuo', rotulo: 'Contínuo', dica: 'fica no mesmo pasto' }]} />
      {sistema === 'rotacionado' && (
        <div className="grade">
          <CampoNumero rotulo="Dias ocupado" valor={ocup} aoMudar={setOcup} unidade="dias" nome="modOcup" dica="Quanto tempo o gado fica em cada piquete." />
          <CampoNumero rotulo="Dias de descanso" valor={desc} aoMudar={setDesc} unidade="dias" nome="modDesc" dica="Ex.: 28 a 35 nas águas." />
        </div>
      )}
      <CampoNumero rotulo="Capacidade de suporte" valor={cap} aoMudar={setCap} unidade="UA/ha" nome="modCap"
        dica="Quantas UA (450 kg) por hectare este pasto aguenta. O app avisa quando a lotação passar disso." />
      <div className="botoes"><BotaoGravar className="btn pequeno" aoGravar={salvar}>Salvar</BotaoGravar><button className="btn sec pequeno" onClick={fechar}>Cancelar</button></div>
    </div>
  );
}
