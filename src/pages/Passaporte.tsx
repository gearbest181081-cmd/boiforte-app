// Passaporte do boi: a história de cada animal (nascimento ou compra, GTA, por onde passou, vacinas, pesos) e a
// conferência para o abate com destino à União Europeia. Sai em PDF e no WhatsApp. Também a lista UE do lote inteiro.
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Sexo } from '../db';
import { fmtData, fmtNum, hojeISO } from '../calc';
import { documentoPassaporte, fmtSisbov, listaUe, montarPassaporte, situacaoUe, UE_DIAS_BND, type DadosPassaporte, type ItemUe, type Passaporte as P } from '../passaporte';
import { numeroGta, outroLadoGta, sisbovValido, type AnimalId } from '../rastreabilidade';
import { TIPOS_SANIDADE } from '../sanidade';
import { compartilharArquivo, gerarPdf, linkWhatsApp } from '../exportar';
import { BotaoGravar, CampoData, CampoEscolha, CampoTexto, Indicador, Topo, useAviso } from '../components/ui';
import { idadeDias, idadeTexto } from '../cria';
import { usePapel } from '../nuvem/useNuvem';
import { ErroValidacao } from '../validar';
import { mensagemDeErro } from '../erros';
import { idDaRota } from '../navegacao';
import { estaNoLote } from '../cabecas';

const ICONE = { bom: '✅', atencao: '⚠️', ruim: '⛔' } as const;
const MAX_LISTA = 150;

/** Tudo o que o passaporte usa, lido de uma vez (funciona sem internet). */
function useDados(): Omit<DadosPassaporte, 'animal'> | undefined {
  return useLiveQuery(async () => {
    const [animais, props, lotes, grupos, gtas, pesagens, pesosCria, sanidade, desmamas, reproducao] = await Promise.all([
      db.animais.toArray(), db.propriedades.toArray(), db.lotes.toArray(), db.grupos.toArray(), db.gtas.toArray(), db.pesagens.toArray(),
      db.pesosCria.toArray(), db.sanidade.toArray(), db.desmamas.toArray(), db.reproducao.toArray(),
    ]);
    return { animais: animais as AnimalId[], props, lotes, grupos, gtas, pesagens, pesosCria, sanidade, desmamas, reproducao, hoje: hojeISO() };
  });
}

async function baixarPdf(titulo: string, subtitulo: string, blocos: Parameters<typeof gerarPdf>[2], arquivo: string, aviso: (m: string, e?: boolean) => void) {
  const r = await compartilharArquivo(gerarPdf(titulo, subtitulo, blocos), `${arquivo}.pdf`, 'application/pdf', titulo);
  if (r === 'baixado') aviso('Arquivo salvo em Downloads. Para mandar no WhatsApp, anexe pelo clipe 📎.');
}

// ---------- Lista ----------

export function Passaportes() {
  const dados = useDados();
  const aviso = useAviso();
  const [busca, setBusca] = useSearchParams();
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const onde = busca.get('lote') ? `l${busca.get('lote')}` : busca.get('grupo') ? `g${busca.get('grupo')}` : '';
  const verSaidos = busca.get('saidos') === '1';

  // as contas de cada animal são feitas uma vez; digitar na busca só filtra (com muitos animais a tela travava)
  const todas = useMemo(() => {
    if (!dados) return [];
    const lotes = new Map(dados.lotes.map((l) => [l.id, l]));
    return dados.animais
      .filter((a) => (a.qtd ?? 1) === 1)
      .filter((a) => verSaidos || estaNoLote(a, a.loteId != null ? lotes.get(a.loteId) : null))
      .filter((a) => !onde || (onde[0] === 'l' ? a.loteId === Number(onde.slice(1)) : a.grupoId === Number(onde.slice(1))))
      .map((a) => montarPassaporte({ ...dados, animal: a }, { comPesos: false }))
      .sort((x, y) => x.animal.brinco.localeCompare(y.animal.brinco, 'pt-BR', { numeric: true }));
  }, [dados, onde, verSaidos]);
  const linhas = useMemo(() => {
    const t = texto.trim().toLowerCase().replace(/\s/g, '');
    const tem = (v?: string) => !!v && v.toLowerCase().replace(/\s/g, '').includes(t);
    return t ? todas.filter(({ animal: a }) => tem(a.brinco) || tem(a.sisbov) || tem(a.chip) || tem(a.nome)) : todas;
  }, [todas, texto]);

  if (!dados) return <Topo titulo="Passaporte do boi" />;
  const mudarOnde = (v: string) => {
    const b = new URLSearchParams(busca); b.delete('lote'); b.delete('grupo');
    if (v) b.set(v[0] === 'l' ? 'lote' : 'grupo', v.slice(1));
    setBusca(b, { replace: true });
  };
  const lotes = dados.lotes.filter((l) => !l.encerrado || `l${l.id}` === onde);
  const grupos = dados.grupos.filter((g) => !g.encerrado || `g${g.id}` === onde);
  const nomeOnde = onde[0] === 'l' ? dados.lotes.find((l) => `l${l.id}` === onde)?.nome : onde[0] === 'g' ? dados.grupos.find((g) => `g${g.id}` === onde)?.nome : undefined;
  const aptos = linhas.filter((p) => p.apto).length;

  const pdfLista = async () => {
    if (!nomeOnde || !linhas.length) return;
    setOcupado(true);
    try {
      const prop = linhas.find((p) => p.prop)?.prop ?? null;
      const l = listaUe(nomeOnde, linhas, prop, hojeISO());
      await baixarPdf(l.titulo, l.subtitulo, l.blocos, l.nomeArquivo, aviso);
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };

  return (
    <>
      <Topo titulo="Passaporte do boi" />
      <main>
        <div className="alerta"><span className="ic">🛂</span><div><b>A história de cada animal num documento só</b>Nascimento ou compra, GTA, por onde passou, vacinas, remédios e pesos, com a conferência do que o frigorífico pede para vender à União Europeia.</div></div>
        <CampoTexto rotulo="Procurar animal" valor={texto} aoMudar={setTexto} nome="buscaPassaporte" formato="codigo" placeholder="Brinco, SISBOV ou chip" />
        <CampoEscolha rotulo="Lote ou grupo" valor={onde} aoMudar={mudarOnde} nome="ondePassaporte">
          <option value="">Todos os animais</option>
          {lotes.length > 0 && <optgroup label="Lotes">{lotes.map((l) => <option key={l.id} value={`l${l.id}`}>{l.nome}</option>)}</optgroup>}
          {grupos.length > 0 && <optgroup label="Cria">{grupos.map((g) => <option key={g.id} value={`g${g.id}`}>{g.nome}</option>)}</optgroup>}
        </CampoEscolha>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '4px 0 12px' }}>
          <input type="checkbox" checked={verSaidos} style={{ width: 24, minHeight: 24 }}
            onChange={(e) => { const b = new URLSearchParams(busca); if (e.target.checked) b.set('saidos', '1'); else b.delete('saidos'); setBusca(b, { replace: true }); }} />
          <span>Mostrar também os que já saíram</span>
        </label>

        {nomeOnde && linhas.length > 0 && (
          <div className="cartao">
            <b>{nomeOnde}: {aptos} de {linhas.length} aptos para a União Europeia</b>
            <p className="mudo" style={{ margin: '4px 0 8px' }}>A lista mostra, animal por animal, quem pode ir para o abate da UE e o que falta. Mande para o frigorífico.</p>
            <button className="btn largo" onClick={pdfLista} disabled={ocupado} data-testid="pdfListaUe">PDF da lista para a União Europeia</button>
          </div>
        )}

        {!dados.animais.length && (
          <div className="cartao">
            <p style={{ marginTop: 0 }}>Nenhum animal com brinco cadastrado ainda.</p>
            <p className="mudo">O passaporte é por animal. Os animais entram pela <Link to="/cria">Cria</Link> (nascimento) ou pela pesagem por brinco de um lote com controle individual.</p>
          </div>
        )}
        {dados.animais.length > 0 && !linhas.length && <p className="mudo">Nenhum animal encontrado.</p>}
        {linhas.slice(0, MAX_LISTA).map((p) => {
          const s = situacaoUe(p);
          return (
            <Link key={p.animal.id} to={`/passaporte/${p.animal.id}`} className="cartao" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }} data-testid={`passaporte-${p.animal.brinco}`}>
              <div className="linha-lote"><b>🐂 {p.animal.brinco}{p.animal.nome ? ` · ${p.animal.nome}` : ''}</b><span className={`etiqueta ${s.nivel}`}>{s.texto}</span></div>
              <p className="mudo" style={{ margin: 0 }}>
                {p.animal.sisbov ? `SISBOV ${fmtSisbov(p.animal.sisbov)}` : 'Sem SISBOV'}
                {p.lote ? ` · lote ${p.lote.nome}` : p.grupo ? ` · grupo ${p.grupo.nome}` : ''}
                {p.saiu ? ` · saiu${p.saida ? ` ${fmtData(p.saida)}` : ''}` : ''}
              </p>
            </Link>
          );
        })}
        {linhas.length > MAX_LISTA && <p className="mudo">Mostrando {MAX_LISTA} de {linhas.length}. Procure pelo brinco ou escolha o lote.</p>}
      </main>
    </>
  );
}

// ---------- Passaporte de um animal ----------

export function PassaporteAnimal() {
  const { id } = useParams();
  const dados = useDados();
  const aviso = useAviso();
  const [ocupado, setOcupado] = useState(false);
  const animal = dados?.animais.find((a) => a.id === idDaRota(id));
  const p = useMemo(() => (dados && animal ? montarPassaporte({ ...dados, animal }) : null), [dados, animal]);
  if (!dados) return <Topo titulo="Passaporte do boi" />;
  if (!animal || !p) return (<><Topo titulo="Passaporte do boi" /><main><p>Animal não encontrado.</p><Link to="/passaporte" className="btn sec largo">Ver os animais</Link></main></>);
  const s = situacaoUe(p);
  const hoje = hojeISO();
  const idade = idadeDias(animal, p.saida ?? hoje);
  const ultimo = p.pesos[p.pesos.length - 1];

  const pdf = async () => {
    setOcupado(true);
    try { const d = documentoPassaporte(p, hoje); await baixarPdf(d.titulo, d.subtitulo, d.blocos, d.nomeArquivo, aviso); }
    catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const whats = () => window.open(linkWhatsApp(documentoPassaporte(p, hoje).resumo), '_blank', 'noopener');

  return (
    <>
      <Topo titulo={`Passaporte · ${animal.brinco}`} />
      <main>
        <div className={`alerta ${s.nivel}`} data-testid="situacaoUe">
          <span className="ic">🛂</span>
          <div>
            <b>{p.saiu ? `Saiu do rebanho${p.saida ? ` em ${fmtData(p.saida)}` : ''}` : s.nivel === 'bom' ? 'Apto para o abate da União Europeia' : s.nivel === 'atencao' ? `Fica apto em ${fmtData(p.aptoEm)}` : `Ainda não apto: ${s.texto}`}</b>
            {p.saiu ? 'Abaixo, a conferência do dia da saída.' : s.nivel === 'bom' ? 'Pela conferência do app. O frigorífico e a certificadora fazem a conferência oficial.' : s.nivel === 'atencao' ? 'Só falta completar os prazos marcados abaixo.' : 'Resolva os itens com ⛔ abaixo. Toque no item para ir aonde se resolve.'}
          </div>
        </div>
        <div className="botoes">
          <button className="btn" onClick={pdf} disabled={ocupado} data-testid="pdfPassaporte">📄 PDF do passaporte</button>
          <button className="btn sec" onClick={whats}>Resumo no WhatsApp</button>
        </div>

        <div className="grade">
          <Indicador rotulo="SISBOV" valor={animal.sisbov ? fmtSisbov(animal.sisbov) : '—'} sub={p.diasNaBnd != null ? `${p.diasNaBnd} dias na BND` : undefined} />
          <Indicador rotulo="Na fazenda" valor={p.diasNaFazenda != null ? `${p.diasNaFazenda} dias` : '—'} sub={p.nascidoAqui ? 'nasceu aqui' : p.chegada ? `desde ${fmtData(p.chegada)}` : undefined} />
          <Indicador rotulo="Idade" valor={idade != null ? idadeTexto(idade) : '—'} sub={[animal.sexo === 'macho' ? 'Macho' : animal.sexo === 'femea' ? 'Fêmea' : '', animal.raca].filter(Boolean).join(' · ') || undefined} />
          <Indicador rotulo="Último peso" valor={ultimo ? `${fmtNum(ultimo.peso, 0)} kg` : '—'} sub={ultimo ? fmtData(ultimo.data) : undefined} />
        </div>

        <h2>Conferência para a União Europeia</h2>
        <div className="cartao" style={{ padding: 0 }}>
          {p.itens.map((i) => <LinhaUe key={i.chave} i={i} p={p} />)}
        </div>

        <Identificacao a={animal} />

        <h2>Origem e GTA</h2>
        <div className="cartao">
          <p style={{ marginTop: 0 }}>{p.nascidoAqui ? <>Nasceu na fazenda{p.prop && !/^faz/i.test(p.prop.nome) ? ` ${p.prop.nome}` : ''}{animal.nascimento ? ` em ${fmtData(animal.nascimento)}` : ''}.</> : <>Comprado{p.chegada ? `, chegou em ${fmtData(p.chegada)}` : ''}.</>}
            {p.mae && <> Mãe: <Link to={`/passaporte/${p.mae.id}`}>{p.mae.brinco}</Link>.</>}{p.pai ? <> Pai: {p.pai.brinco}.</> : animal.paiTexto ? <> Pai: {animal.paiTexto}.</> : null}</p>
          {p.gtas.length === 0 && <p className="mudo" style={{ margin: 0 }}>Nenhuma GTA ligada a este animal.</p>}
          {p.gtas.map((g) => (
            <Link key={g.id} to={`/rastreabilidade/gta/${g.id}`} style={{ display: 'block', padding: '6px 0', color: 'inherit' }}>
              <b>GTA {numeroGta(g)}</b> · {g.sentido === 'entrada' ? 'entrada' : 'saída'} · {fmtData(g.emissao)}{g.outroNome ? ` · ${g.sentido === 'entrada' ? 'de' : 'para'} ${outroLadoGta(g)}` : ''}
            </Link>
          ))}
        </div>

        {p.passagens.length > 0 && <>
          <h2>Por onde passou</h2>
          <div className="cartao">
            {p.passagens.map((x, k) => <p key={k} style={{ margin: '4px 0' }}><b>{x.onde}</b>{x.fase ? ` · ${x.fase}` : ''}<br /><span className="mudo">{x.de ? fmtData(x.de) : '?'} até {x.ate ? fmtData(x.ate) : 'hoje'}</span></p>)}
          </div>
        </>}

        <h2>Vacinas e remédios</h2>
        <div className="cartao">
          {p.aplicacoes.length === 0 && <p className="mudo" style={{ margin: 0 }}>Nada lançado. Lance em <Link to="/sanidade">Sanidade</Link>.</p>}
          {[...p.aplicacoes].reverse().map(({ e, liberaEm }) => (
            <p key={e.id ?? `${e.data}${e.produto}`} style={{ margin: '4px 0' }}>
              <b>{fmtData(e.data)}</b> · {e.produto} <span className="mudo">({TIPOS_SANIDADE[e.tipo]}{e.carenciaDias ? `, carência até ${fmtData(liberaEm)}` : ''})</span>
            </p>
          ))}
        </div>

        {p.fatos.length > 0 && <>
          <h2>Linha do tempo</h2>
          <div className="cartao">{p.fatos.map((f, k) => <p key={k} style={{ margin: '4px 0' }}><b>{fmtData(f.data)}</b> · {f.texto}</p>)}</div>
        </>}

        {p.pesos.length > 0 && <>
          <h2>Pesagens</h2>
          <div className="cartao">{[...p.pesos].reverse().slice(0, 12).map((x) => <p key={x.data} style={{ margin: '4px 0' }}><b>{fmtData(x.data)}</b> · {fmtNum(x.peso, 0)} kg</p>)}</div>
        </>}

        <div className="botoes" style={{ marginTop: 12 }}>
          {animal.grupoId != null && <Link to={`/cria/animal/${animal.id}`} className="btn sec">Ficha na Cria</Link>}
          {p.lote && <Link to={`/lotes/${p.lote.id}`} className="btn sec">Ver o lote {p.lote.nome}</Link>}
          <Link to={p.lote ? `/passaporte?lote=${p.lote.id}` : '/passaporte'} className="btn sec">Outros animais</Link>
        </div>
        <p className="mudo" style={{ fontSize: 13 }}>Prazos de referência da União Europeia: {UE_DIAS_BND} dias na BND, 40 dias na mesma fazenda e 90 dias em área habilitada antes do abate; fazenda aprovada no SISBOV (ERAS) com vistoria em dia; área sem desmatamento depois de 31/12/2020. Confira as regras em vigor com a sua certificadora.</p>
      </main>
    </>
  );
}

function LinhaUe({ i, p }: { i: ItemUe; p: P }) {
  const propId = p.prop?.id;
  const destino = i.onde === 'documentos' ? (propId ? `/fazenda/${propId}/documentos` : '/fazenda')
    : i.onde === 'gta' ? (p.gtaEntrada ? `/rastreabilidade/gta/${p.gtaEntrada.id}` : `/rastreabilidade/gta/nova${propId ? `?fazenda=${propId}` : ''}`)
      : i.onde === 'sanidade' ? (p.lote ? `/lotes/${p.lote.id}?aba=saude` : p.animal.grupoId != null ? `/cria/animal/${p.animal.id}` : '/sanidade')
        : '#identificacao';
  const conteudo = (
    <>
      <span aria-hidden style={{ fontSize: 20 }}>{ICONE[i.nivel]}</span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b style={{ display: 'block' }}>{i.titulo}</b><span className="mudo">{i.texto}</span></span>
    </>
  );
  const estilo = { display: 'flex', gap: 10, padding: '12px 14px', borderBottom: '1px solid var(--borda)', textDecoration: 'none', color: 'inherit' } as const;
  // Já em dia e sem nada a ver: não precisa levar a lugar nenhum.
  if (i.nivel === 'bom' && !(i.onde === 'gta' && p.gtaEntrada)) return <div style={estilo} data-testid={`ue-${i.chave}`} data-nivel={i.nivel}>{conteudo}</div>;
  if (destino === '#identificacao') return <a href="#identificacao" onClick={(e) => { e.preventDefault(); document.getElementById('identificacao')?.scrollIntoView({ behavior: 'smooth' }); }} style={estilo} data-testid={`ue-${i.chave}`} data-nivel={i.nivel}>{conteudo}</a>;
  return <Link to={destino} style={estilo} data-testid={`ue-${i.chave}`} data-nivel={i.nivel}>{conteudo}</Link>;
}

/** Código SISBOV, data na BND, chip e o básico do animal. Serve para animal da Cria e de lote. */
function Identificacao({ a }: { a: AnimalId }) {
  const aviso = useAviso();
  const papel = usePapel();
  const pode = papel !== 'consultor';
  const [abrir, setAbrir] = useState(false);
  const inicial = () => ({ sisbov: a.sisbov ?? '', sisbovData: a.sisbovData ?? '', chip: a.chip ?? '', raca: a.raca ?? '', nascimento: a.nascimento ?? '', sexo: (a.sexo ?? '') as Sexo | '', entrada: a.entrada ?? '' });
  const [f, setF] = useState(inicial);
  const m = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const salvar = async () => {
    try {
      const hoje = hojeISO();
      const sisbov = f.sisbov.replace(/\D/g, '');
      if (sisbov && !sisbovValido(sisbov)) throw new ErroValidacao('O código SISBOV tem 15 números.');
      if (f.sisbovData && !sisbov) throw new ErroValidacao('Informe o código SISBOV junto com a data da BND.');
      for (const [d, nome] of [[f.sisbovData, 'da BND'], [f.nascimento, 'de nascimento'], [f.entrada, 'de entrada']] as const) if (d && d > hoje) throw new ErroValidacao(`A data ${nome} não pode ser no futuro.`);
      if (f.sisbovData && f.nascimento && f.sisbovData < f.nascimento) throw new ErroValidacao('O animal não pode entrar na BND antes de nascer.');
      const chip = f.chip.trim();
      if (sisbov) {
        const outro = await db.animais.filter((x) => x.id !== a.id && x.ativo && !x.saida && x.sisbov === sisbov).first();
        if (outro) throw new ErroValidacao(`O SISBOV ${fmtSisbov(sisbov)} já é do animal ${outro.brinco}.`);
      }
      if (chip) {
        const outro = await db.animais.filter((x) => x.id !== a.id && x.ativo && !x.saida && x.chip === chip).first();
        if (outro) throw new ErroValidacao(`O chip ${chip} já é do animal ${outro.brinco}.`);
      }
      await db.animais.update(a.id!, {
        sisbov: sisbov || undefined, sisbovData: f.sisbovData || null, chip: chip || undefined, raca: f.raca.trim() || undefined,
        nascimento: f.nascimento || null, sexo: (f.sexo || undefined) as Sexo | undefined, entrada: f.entrada || null,
      });
      aviso('Identificação salva.');
      setAbrir(false);
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };

  return (
    <>
      <h2 id="identificacao">Identificação</h2>
      <div className="cartao" data-testid="identificacao">
        {!abrir ? <>
          <p style={{ margin: '2px 0' }}>Brinco <b>{a.brinco}</b>{a.chip ? <> · chip <b>{a.chip}</b></> : null}</p>
          <p style={{ margin: '2px 0' }}>SISBOV {a.sisbov ? <b>{fmtSisbov(a.sisbov)}</b> : <span className="mudo">não informado</span>}{a.sisbovData ? <> · na BND desde <b>{fmtData(a.sisbovData)}</b></> : null}</p>
          <p className="mudo" style={{ margin: '2px 0' }}>{[a.sexo === 'macho' ? 'Macho' : a.sexo === 'femea' ? 'Fêmea' : '', a.raca, a.nascimento ? `nasceu ${fmtData(a.nascimento)}` : '', a.entrada ? `entrou ${fmtData(a.entrada)}` : ''].filter(Boolean).join(' · ') || 'Sem sexo, raça e nascimento.'}</p>
          {pode && <button className="btn sec largo" style={{ marginTop: 8 }} onClick={() => { setF(inicial()); setAbrir(true); }}>Mudar identificação</button>}
        </> : <>
          <CampoTexto rotulo="Código SISBOV (15 números)" valor={f.sisbov} aoMudar={m('sisbov')} nome="sisbov" formato="digitos" maxLength={20} dica="Está no brinco oficial e no comunicado da certificadora." />
          <CampoData rotulo="Entrou na BND em" valor={f.sisbovData} aoMudar={m('sisbovData')} nome="sisbovData" dica={`A União Europeia pede ${UE_DIAS_BND} dias na BND antes do abate.`} />
          <CampoTexto rotulo="Chip (RFID)" valor={f.chip} aoMudar={m('chip')} nome="chip" formato="codigo" maxLength={30} />
          <div className="grade">
            <CampoEscolha rotulo="Sexo" valor={f.sexo} aoMudar={m('sexo')} nome="sexoPassaporte">
              <option value="">—</option><option value="macho">Macho</option><option value="femea">Fêmea</option>
            </CampoEscolha>
            <CampoTexto rotulo="Raça" valor={f.raca} aoMudar={m('raca')} nome="racaPassaporte" maxLength={40} />
          </div>
          <div className="grade">
            <CampoData rotulo="Nascimento" valor={f.nascimento} aoMudar={m('nascimento')} nome="nascimentoPassaporte" />
            <CampoData rotulo="Chegou na fazenda" valor={f.entrada} aoMudar={m('entrada')} nome="entradaPassaporte" dica="Só para animal comprado." />
          </div>
          <div className="botoes">
            <BotaoGravar aoGravar={salvar}>Salvar</BotaoGravar>
            <button className="btn sec" onClick={() => setAbrir(false)}>Cancelar</button>
          </div>
        </>}
      </div>
    </>
  );
}
