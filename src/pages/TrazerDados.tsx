// Tela "Trazer dados": traz para o app o controle que o produtor já tem (planilha do Excel, CSV ou foto da ficha de papel).
// Nada é gravado antes de a pessoa conferir linha a linha; depois de gravar, dá para desfazer (vai para a Lixeira).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, FASES, MODO_EXEMPLO, SEXOS, type Fase, type Sexo } from '../db';
import { hojeISO } from '../calc';
import { lerPlanilha, textoCel, type Aba, type Cel } from '../lerPlanilha';
import {
  abaDaFicha, abasModelo, acharCabecalho, adivinharTipo, carregarExistentes, desfazerImportacao, fraseResumo, gravarPlano,
  letraColuna, mapearColunas, montarPrevia, OBS_FICHA, ORDEM_TIPOS, PESO_DIA, separarLinhas, TIPOS,
  type FichaLida, type Importacao, type Mapa, type Opcoes, type TipoDado,
} from '../trazerDados';
import { compartilharArquivo, gerarXlsx } from '../exportar';
import { BotaoFoto } from '../components/Foto';
import { useApagar } from '../components/Apagar';
import { AvisoIA, CampoData, CampoEscolha, CampoTexto, Topo, useAviso } from '../components/ui';
import { usePapel } from '../nuvem/useNuvem';
import { mensagemDeErro } from '../erros';
import { useFazendaAtiva } from '../components/FiltroFazenda';

interface Fonte { nome: string; abas: Aba[]; deFoto?: boolean; observacao?: string | null }
const MOSTRAR = 40;
const fmtD = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function TrazerDados() {
  const aviso = useAviso();
  const apagar = useApagar();
  const papel = usePapel();
  const arquivo = useRef<HTMLInputElement>(null);
  const hoje = hojeISO();
  const props = useLiveQuery(() => db.propriedades.toArray());
  const lotes = useLiveQuery(() => db.lotes.filter((l) => !l.encerrado).toArray());
  const grupos = useLiveQuery(() => db.grupos.filter((g) => !g.encerrado).toArray());
  const existentes = useLiveQuery(carregarExistentes);

  const [fonte, setFonte] = useState<Fonte | null>(null);
  const [abaI, setAbaI] = useState(0);
  const [cabEscolhido, setCabEscolhido] = useState<number | null | undefined>(undefined); // undefined = o app acha
  const [tipo, setTipo] = useState<TipoDado>('lotes');
  const [mapa, setMapa] = useState<Mapa>([]);
  const [todas, setTodas] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [feito, setFeito] = useState<Importacao | null>(null);
  const [op, setOp] = useState<Omit<Opcoes, 'hoje' | 'propriedadeId'>>({
    dataPadrao: hoje, loteDestino: null, nomeLoteNovo: '', faseNova: 'rip', sexoNovo: 'macho', grupoDestino: null, nomeGrupoNovo: '',
  });
  const [propId, setPropId] = useState(0);
  const { paraNovo } = useFazendaAtiva();
  // com várias fazendas e nenhuma escolhida, a pessoa escolhe para qual vão os dados
  useEffect(() => { if (paraNovo && !propId) setPropId(paraNovo); }, [paraNovo, propId]);
  const set = <K extends keyof typeof op>(k: K) => (v: (typeof op)[K]) => setOp((x) => ({ ...x, [k]: v }));

  const linhasAba: Cel[][] = fonte?.abas[abaI]?.linhas ?? [];
  const cabAchado = useMemo(() => (fonte ? acharCabecalho(linhasAba, hoje) : null), [fonte, abaI]); // eslint-disable-line react-hooks/exhaustive-deps
  const cab = cabEscolhido === undefined ? cabAchado : cabEscolhido;
  const leitura = useMemo(() => (fonte ? separarLinhas(linhasAba, hoje, cab) : null), [fonte, abaI, cab]); // eslint-disable-line react-hooks/exhaustive-deps
  const linhaCab = cab != null ? linhasAba[cab] : undefined;

  // Arquivo, aba ou cabeçalho novo: o app adivinha o que é e o que é cada coluna.
  useEffect(() => {
    if (!leitura) return;
    const g = adivinharTipo(leitura, hoje, linhaCab);
    setTipo(g.tipo); setMapa(g.mapa); setTodas(false);
  }, [leitura]); // eslint-disable-line react-hooks/exhaustive-deps

  const trocarTipo = (t: TipoDado) => {
    setTipo(t);
    if (leitura) setMapa(mapearColunas(t, leitura, hoje, linhaCab).mapa);
  };
  const mudarColuna = (i: number, campo: string) => setMapa((m) => {
    const novo = m.map((x, j) => (j !== i && campo && x === campo ? null : x)); // cada campo numa coluna só
    novo[i] = campo || null;
    return novo;
  });

  const previa = useMemo(() => {
    if (!leitura || !existentes || !propId) return null;
    return montarPrevia(tipo, leitura, mapa, existentes, { ...op, hoje, propriedadeId: propId });
  }, [leitura, existentes, tipo, mapa, op, propId]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = async (f: File | undefined) => {
    if (arquivo.current) arquivo.current.value = '';
    if (!f) return;
    try {
      const abas = lerPlanilha(new Uint8Array(await f.arrayBuffer()), f.name).filter((a) => a.linhas.some((l) => l.length));
      if (!abas.length) throw new Error('A planilha está vazia.');
      // Abre na aba que mais parece ter dados de gado.
      let melhor = 0, nota = -Infinity;
      abas.forEach((a, i) => {
        const c = acharCabecalho(a.linhas, hoje);
        const n = (c != null ? 10 : 0) + (a.linhas.length > 1 ? 1 : 0); // empate: fica a primeira aba
        if (n > nota) { nota = n; melhor = i; }
      });
      setFonte({ nome: f.name, abas }); setAbaI(melhor); setCabEscolhido(undefined); setFeito(null);
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const lerFicha = (r: FichaLida & { legivel: boolean; observacao: string | null }) => {
    if (!r.legivel) return aviso('Não consegui ler essa ficha. Tire outra foto, de cima, com boa luz e a folha inteira aparecendo.', true);
    const antes = fonte?.deFoto ? fonte.abas[0] : undefined;
    const aba = abaDaFicha(r, antes);
    setFonte({ nome: antes ? fonte!.nome : 'Foto da ficha', abas: [aba], deFoto: true, observacao: r.observacao });
    setAbaI(0); setCabEscolhido(antes ? 0 : undefined); setFeito(null);
    aviso(antes ? `Mais ${r.linhas.length} linha(s) da ficha.` : `Li ${r.linhas.length} linha(s) da ficha. Confira tudo antes de trazer.`);
  };
  const baixarModelo = async () => {
    const bytes = gerarXlsx(abasModelo(hoje).map((a) => ({ ...a, linhas: a.linhas.map((l) => l.map((c) => (c === '' ? null : c))) })));
    const como = await compartilharArquivo(bytes, 'boiforteapp-planilha-modelo.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Planilha modelo do BoiForteApp');
    if (como === 'baixado') aviso('Planilha modelo salva em Downloads.');
  };
  const trazer = async () => {
    if (!previa || gravando) return;
    setGravando(true);
    try {
      const r = await gravarPlano(previa.plano, propId, fonte?.deFoto ? OBS_FICHA : undefined);
      setFeito(r);
      window.scrollTo(0, 0);
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setGravando(false); }
  };
  const desfazer = async () => {
    if (!feito) return;
    const ok = await apagar(() => desfazerImportacao(feito), 'Importação desfeita.');
    if (ok) recomecar();
  };
  const recomecar = () => { setFonte(null); setFeito(null); setCabEscolhido(undefined); };

  if (papel === 'vaqueiro' || papel === 'consultor') {
    return (<><Topo titulo="Trazer dados" /><main><p>Só o dono ou o gerente da fazenda pode trazer planilhas e fichas para o app.</p></main></>);
  }
  if (!props) return <Topo titulo="Trazer dados" />;
  if (!props.length) {
    return (
      <><Topo titulo="Trazer dados" /><main>
        <p>Primeiro cadastre a fazenda. Depois volte aqui para trazer seus lotes, animais e pesagens.</p>
        <Link to="/fazenda" className="btn largo">Cadastrar minha fazenda</Link>
      </main></>
    );
  }

  // ---------- Pronto ----------
  if (feito) {
    const r = feito.resumo;
    return (
      <><Topo titulo="Trazer dados" /><main>
        <div className="alerta bom" data-testid="trazidoPronto"><span className="ic">✅</span><div>
          <b>Pronto! Entrou no app: {fraseResumo(r)}.</b>
          Confira na tela de cada lote. Se algo não ficou certo, toque em Desfazer: tudo o que entrou vai para a Lixeira.
        </div></div>
        <div className="botoes">
          {(r.lotes > 0 || tipo === 'animais' || tipo === 'pesagensLote') && <Link to="/lotes" className="btn">Ver os lotes</Link>}
          {tipo === 'cria' && <Link to="/cria" className="btn">Ver a Cria</Link>}
          {tipo === 'financeiro' && <Link to="/financeiro?aba=lancamentos" className="btn">Ver o dinheiro</Link>}
          <button type="button" className="btn sec" onClick={recomecar}>Trazer outro arquivo</button>
          <button type="button" className="btn sec" data-testid="desfazerTrazer" onClick={desfazer}>↩️ Desfazer</button>
        </div>
      </main></>
    );
  }

  // ---------- Começo ----------
  if (!fonte || !leitura) {
    return (
      <><Topo titulo="Trazer dados" /><main>
        {MODO_EXEMPLO && (
          <div className="alerta atencao" data-testid="trazerNoExemplo"><span className="ic">🧪</span><div>
            <b>Você está no exemplo.</b>O que trouxer aqui entra no exemplo e é apagado quando você sair dele. Para trazer os seus dados de verdade, saia do exemplo antes.
          </div></div>
        )}
        <p className="mudo">
          Já tem o controle da fazenda numa planilha ou num caderno? Traga para o app do jeito que está.
          O app lê, mostra o que entendeu linha por linha e <b>só grava depois que você conferir</b>.
        </p>
        <div className="cartao">
          <b>📊 Planilha do Excel ou CSV</b>
          <p className="mudo">Arquivo .xlsx ou .csv (do Excel, Google Planilhas ou de outro sistema). Pode ter título em cima: o app acha os nomes das colunas.</p>
          <button type="button" className="btn largo" data-testid="escolherPlanilha" onClick={() => arquivo.current?.click()}>📂 Escolher a planilha</button>
          <input ref={arquivo} type="file" hidden data-testid="arquivoPlanilha"
            accept=".xlsx,.xlsm,.csv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain"
            onChange={(e) => abrir(e.target.files?.[0])} />
        </div>
        <div className="cartao">
          <b>📷 Foto da ficha de papel</b>
          <p className="mudo">Tire a foto de cima, com a folha inteira aparecendo e boa luz. Serve ficha de pesagem, lista de animais, de lotes, nascimentos ou despesas. Ficha com mais de uma folha: leia uma de cada vez.</p>
          <BotaoFoto<FichaLida & { legivel: boolean; observacao: string | null }> tipo="ficha" rotulo="📷 Tirar foto da ficha" sempre lado={2400} classe="btn largo"
            aoLer={lerFicha} aoErro={(m) => aviso(m, true)} />
        </div>
        <h2>O que dá para trazer</h2>
        {ORDEM_TIPOS.map((t) => (
          <div key={t} className="alerta bom"><span className="ic">{TIPOS[t].icone}</span><div><b>{TIPOS[t].titulo}</b>{TIPOS[t].explica}</div></div>
        ))}
        <div className="dica">
          Não tem planilha ainda? Baixe a <b>planilha modelo</b>, preencha no computador ou no celular e traga de volta.
          <div><button type="button" className="btn sec" style={{ marginTop: 10 }} onClick={baixarModelo}>⬇️ Baixar a planilha modelo</button></div>
        </div>
      </main></>
    );
  }

  // ---------- Conferir ----------
  const campos = TIPOS[tipo].campos;
  const usa = (k: string) => mapa.includes(k);
  const precisaLote = (tipo === 'animais' || tipo === 'pesagensLote') && !usa('lote');
  const lotesNovos = previa?.plano.lotes ?? [];
  const criaLotes = tipo !== 'financeiro' && tipo !== 'cria' && (lotesNovos.length > 0 || op.loteDestino === 'novo');
  const precisaData = (tipo === 'animais' && usa('peso') && !usa('data')) || (tipo === 'lotes' && !usa('dataEntrada'));
  const precisaGrupo = tipo === 'cria' && !usa('grupo');
  const erradas = previa?.linhas.filter((l) => !l.ok) ?? [];
  const certas = previa?.linhas.filter((l) => l.ok) ?? [];
  const r = previa?.resumo;
  const nada = !r || fraseResumo(r) === 'nada';
  const exemplos = (i: number) => leitura.linhas.map((l) => textoCel(l.cels[i] ?? null)).filter(Boolean).slice(0, 3).join(' · ');

  return (
    <><Topo titulo="Trazer dados" /><main>
      <div className="cartao" data-testid="trazerArquivo">
        <div className="linha-lote"><b>{fonte.deFoto ? '📷' : '📊'} {fonte.nome}</b><span className="mudo">{leitura.linhas.length} linha(s)</span></div>
        {fonte.abas.length > 1 && (
          <CampoEscolha rotulo="Aba da planilha" valor={abaI} aoMudar={(v) => { setAbaI(Number(v)); setCabEscolhido(undefined); }}>
            {fonte.abas.map((a, i) => <option key={i} value={i}>{a.nome}</option>)}
          </CampoEscolha>
        )}
        <CampoEscolha rotulo="Linha com os nomes das colunas" valor={cab ?? -1} aoMudar={(v) => setCabEscolhido(Number(v) < 0 ? null : Number(v))}>
          <option value={-1}>A planilha não tem nomes de coluna</option>
          {linhasAba.slice(0, 15).map((l, i) => l.some((c) => c != null)
            ? <option key={i} value={i}>Linha {i + 1}: {l.map((c) => textoCel(c)).filter(Boolean).join(' · ').slice(0, 60)}</option> : null)}
        </CampoEscolha>
        {fonte.deFoto && (
          <>
            <AvisoIA />
            {fonte.observacao && <div className="alerta atencao"><span className="ic">🤖</span><div>{fonte.observacao}</div></div>}
            <BotaoFoto<FichaLida & { legivel: boolean; observacao: string | null }> tipo="ficha" rotulo="📷 Ler mais uma folha da ficha" lado={2400} semAvisoIA
              aoLer={lerFicha} aoErro={(m) => aviso(m, true)} />
          </>
        )}
        <button type="button" className="link-simples" onClick={recomecar}>Trocar o arquivo</button>
      </div>

      <div className="cartao">
        <CampoEscolha rotulo="O que tem aqui?" valor={tipo} aoMudar={(v) => trocarTipo(v as TipoDado)} nome="tipoDado">
          {ORDEM_TIPOS.map((t) => <option key={t} value={t}>{TIPOS[t].icone} {TIPOS[t].titulo}</option>)}
        </CampoEscolha>
        <p className="mudo">{TIPOS[tipo].explica}</p>
        {props.length > 1 && (
          <CampoEscolha rotulo="Fazenda" valor={propId} aoMudar={(v) => setPropId(Number(v))}>
            {!propId && <option value={0}>Escolha a fazenda…</option>}
            {props.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </CampoEscolha>
        )}
      </div>

      <div className="cartao" data-testid="trazerColunas">
        <b>O que é cada coluna</b>
        <p className="mudo">O app já escolheu pelo nome e pelo que está escrito. Confira e troque se precisar.</p>
        {leitura.colunas.map((nome, i) => {
          const dia = mapa[i]?.startsWith(PESO_DIA) ? mapa[i]!.slice(PESO_DIA.length) : null;
          return (
            <CampoEscolha key={i} rotulo={`${letraColuna(i)}: ${nome}`} valor={mapa[i] ?? ''} aoMudar={(v) => mudarColuna(i, v)}
              dica={exemplos(i) ? `Ex.: ${exemplos(i)}` : 'Coluna vazia'}>
              <option value="">— Não usar —</option>
              {campos.map((c) => <option key={c.chave} value={c.chave}>{c.rotulo}{c.obrigatorio ? ' *' : ''}</option>)}
              {dia && <option value={mapa[i]!}>Peso do dia {fmtD(dia)}</option>}
            </CampoEscolha>
          );
        })}
        {previa && previa.faltam.length > 0 && (
          <div className="alerta ruim" role="status" data-testid="faltaColuna"><span className="ic">⚠️</span><div>
            <b>Falta escolher a coluna de: {previa.faltam.join(', ')}</b>
            Sem ela não dá para trazer. Escolha acima qual coluna é, ou troque "O que tem aqui?".
          </div></div>
        )}
      </div>

      {(precisaLote || criaLotes || precisaData || precisaGrupo) && (
        <div className="cartao">
          <b>Complete o que a planilha não diz</b>
          {precisaLote && (
            <>
              <CampoEscolha rotulo="Esses animais são de qual lote?" valor={op.loteDestino ?? ''} nome="loteDestino"
                aoMudar={(v) => set('loteDestino')(v === 'novo' ? 'novo' : v ? Number(v) : null)}>
                <option value="">Escolha o lote</option>
                {(lotes ?? []).map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
                <option value="novo">➕ Criar um lote novo</option>
              </CampoEscolha>
              {op.loteDestino === 'novo' && <CampoTexto rotulo="Nome do lote novo" valor={op.nomeLoteNovo} aoMudar={set('nomeLoteNovo')} maxLength={80} />}
            </>
          )}
          {criaLotes && (
            <>
              {lotesNovos.length > 0 && <p className="mudo">Lotes novos: {lotesNovos.map((l) => l.nome).join(', ')}.</p>}
              {!(tipo === 'lotes' && usa('fase')) && (
                <CampoEscolha rotulo="Fase dos lotes novos" valor={op.faseNova} aoMudar={(v) => set('faseNova')(v as Fase)}>
                  {Object.entries(FASES).filter(([k]) => k !== 'cria').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </CampoEscolha>
              )}
              {!usa('sexo') && (
                <CampoEscolha rotulo="Sexo dos lotes novos" valor={op.sexoNovo} aoMudar={(v) => set('sexoNovo')(v as Sexo)}>
                  {Object.entries(SEXOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </CampoEscolha>
              )}
            </>
          )}
          {precisaData && <CampoData rotulo={tipo === 'lotes' ? 'Data de entrada dos lotes' : 'Data da pesagem'} valor={op.dataPadrao} aoMudar={set('dataPadrao')} />}
          {precisaGrupo && (
            <>
              <CampoEscolha rotulo="Em qual grupo de manejo ficam?" valor={op.grupoDestino ?? ''} nome="grupoDestino"
                aoMudar={(v) => set('grupoDestino')(v === 'novo' ? 'novo' : v ? Number(v) : null)}>
                <option value="">Escolha o grupo</option>
                {(grupos ?? []).map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
                <option value="novo">➕ Criar um grupo novo</option>
              </CampoEscolha>
              {op.grupoDestino === 'novo' && <CampoTexto rotulo="Nome do grupo novo" valor={op.nomeGrupoNovo} aoMudar={set('nomeGrupoNovo')} maxLength={80} />}
            </>
          )}
        </div>
      )}

      {previa && !previa.faltam.length && (
        <div className="cartao" data-testid="trazerPrevia">
          <b>Confira antes de trazer</b>
          <p style={{ fontSize: 18, margin: '8px 0' }} data-testid="trazerResumo">
            {nada ? 'Nenhuma linha pronta para entrar.' : <>Vai entrar: <b>{fraseResumo(r!)}</b>.</>}
          </p>
          {previa.avisos.slice(0, 8).map((a) => <div key={a} className="alerta atencao" role="status"><span className="ic">🔔</span><div>{a}</div></div>)}
          {previa.avisos.length > 8 && <p className="mudo">E mais {previa.avisos.length - 8} aviso(s) parecido(s).</p>}
          {erradas.length > 0 && (
            <>
              <h3>Ficam de fora ({erradas.length})</h3>
              <p className="mudo">Corrija na planilha e traga de novo, ou lance depois no app. O que já entrou não se repete.</p>
              {erradas.slice(0, todas ? erradas.length : MOSTRAR).map((l) => (
                <div key={l.n} className="alerta ruim" data-testid="linhaFora"><span className="ic">✗</span><div><b>Linha {l.n}: {l.motivo}</b>{l.texto}</div></div>
              ))}
            </>
          )}
          {certas.length > 0 && (
            <>
              <h3>Entram ({certas.length})</h3>
              {certas.slice(0, todas ? certas.length : MOSTRAR).map((l) => (
                <div key={l.n} className="mudo" data-testid="linhaEntra" style={{ padding: '6px 0', borderBottom: '1px solid var(--borda)' }}>✓ Linha {l.n}: {l.texto}</div>
              ))}
            </>
          )}
          {!todas && (erradas.length > MOSTRAR || certas.length > MOSTRAR) && (
            <button type="button" className="btn sec largo" style={{ marginTop: 10 }} onClick={() => setTodas(true)}>Ver todas as linhas</button>
          )}
        </div>
      )}

      <div className="botoes">
        <button type="button" className="btn largo" data-testid="trazerConfirmar" disabled={nada || gravando || !!previa?.faltam.length} onClick={trazer}>
          {gravando ? 'Trazendo…' : nada ? 'Nada para trazer ainda' : `✅ Trazer ${certas.length} linha(s) para o app`}
        </button>
        <button type="button" className="btn sec largo" onClick={recomecar}>Cancelar</button>
      </div>
    </main></>
  );
}
