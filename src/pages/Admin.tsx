// Painel do administrador (botão no quadro da conta, só para o administrador do app): todas as contas, o plano de cada uma,
// o que merece atenção e o botão para mudar a assinatura. Quem decide quem vê, o que vem e o que muda é o servidor
// (admin_contas e admin_mudar_assinatura conferem a sessão em cada pedido e guardam o registro de cada acesso).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  GRUPOS, avisosDaConta, diaBr, filtrarContas, formInicial, mudancaDoForm, nomeGrupo, planilhaDasContas, resumoDaMudanca,
  resumoDasContas, situacaoDaConta, valorDoPlano, type Filtro, type FormPlano,
} from '../admin';
import { PRAZOS, PRECO_PESSOA_A_MAIS, noPagamento, nomePlano, reais } from '../assinatura';
import { CampoData, CampoNumero, Entrada, Indicador, Opcoes, Topo, numReais, paraCampo, useAviso, useOnline } from '../components/ui';
import { compartilharArquivo, gerarXlsx } from '../exportar';
import { adminMudarAssinatura, contasDoAdmin, faltaNoServidor, nuvemConfigurada, type ContaAdmin } from '../nuvem/cliente';
import { useSessao } from '../nuvem/sessao';
import { mensagemDeErro } from '../erros';

const POR_PAGINA = 50;
const PAPEL: Record<string, string> = { dono: 'dono', gerente: 'gerente', vaqueiro: 'vaqueiro', consultor: 'consultor' };
const ENTRADA: Record<string, string> = { email: 'e-mail', google: 'Google', apple: 'Apple' };

export function PainelAdmin() {
  const { conta } = useSessao();
  const online = useOnline();
  const aviso = useAviso();
  const comNuvem = nuvemConfigurada() && !!conta;
  const [dados, setDados] = useState<{ agora: string; contas: ContaAdmin[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busca, setBusca] = useState('');
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try { setDados(await contasDoAdmin()); } catch (e) {
      setErro(faltaNoServidor(e) ? 'O painel ainda não está no servidor: rode a migração 17-painel-administrador.sql no SQL Editor do Supabase.' : mensagemDeErro(e));
    } finally { setCarregando(false); }
  }, []);
  useEffect(() => { if (comNuvem && online) void carregar(); }, [comNuvem, online, carregar]);

  const agora = dados ? Date.parse(dados.agora) : Date.now();
  const contas = useMemo(() => dados?.contas ?? [], [dados]);
  const resumo = useMemo(() => resumoDasContas(contas, agora), [contas, agora]);
  const achadas = useMemo(() => filtrarContas(contas, filtro, busca, agora), [contas, filtro, busca, agora]);
  useEffect(() => setMostrar(POR_PAGINA), [filtro, busca]);

  const baixarPlanilha = async () => {
    const bytes = gerarXlsx(planilhaDasContas(achadas, agora));
    const r = await compartilharArquivo(bytes, `contas-boiforteapp-${new Date(agora).toISOString().slice(0, 10)}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Contas do BoiForteApp');
    if (r === 'baixado') aviso('Planilha salva em Downloads.');
  };

  const opcoesFiltro = [
    { valor: 'todas' as Filtro, rotulo: `Todas (${resumo.total})` },
    ...GRUPOS.filter((g) => resumo.porGrupo[g.id] > 0 || filtro === g.id).map((g) => ({ valor: g.id as Filtro, rotulo: `${g.nome} (${resumo.porGrupo[g.id]})` })),
  ];

  return (
    <>
      <Topo titulo="Painel do administrador" />
      <main>
        {!nuvemConfigurada() ? <p className="mudo">Esta versão do app não está ligada a um servidor.</p>
          : !conta ? <p className="mudo">Entre com a sua conta para ver o painel.</p>
            : !online && !dados ? <div className="alerta atencao"><span className="ic">📶</span><div><b>Sem internet</b>O painel mostra as contas do servidor: abra quando pegar sinal.</div></div>
              : null}
        {erro && (
          <div className="alerta ruim" data-testid="erroAdmin">
            <span className="ic">🔒</span>
            <div><b>Não deu para abrir o painel</b>{erro}</div>
          </div>
        )}
        {carregando && !dados && <p className="mudo" data-testid="carregandoAdmin">Buscando as contas…</p>}

        {dados && (
          <>
            <div className="grade" data-testid="resumoAdmin">
              <Indicador rotulo="Contas" valor={resumo.total} sub={resumo.novas30 ? `${resumo.novas30} nos últimos 30 dias` : undefined} />
              <Indicador rotulo="Pagando" valor={resumo.porGrupo.pagando} sub={`Básico ${resumo.pagandoBasico} · Pro ${resumo.pagandoPro}`} />
              <Indicador rotulo="Receita por mês" valor={reais(resumo.receitaMes)} sub="das assinaturas em dia" />
              <Indicador rotulo="Em teste grátis" valor={resumo.porGrupo.teste} sub={resumo.testeAcabaEm7 ? `${resumo.testeAcabaEm7} acaba(m) em 7 dias` : undefined} />
              <Indicador rotulo="Fazendas na nuvem" valor={resumo.fazendas} sub={`Pro ${resumo.fazendasPro} · Básico ${resumo.fazendas - resumo.fazendasPro}`} />
              <Indicador rotulo="Pedidos em aberto" valor={resumo.pedidosAbertos} sub="dados (LGPD) e assinatura" />
            </div>

            <div className="campo" style={{ marginTop: 14 }}>
              <label htmlFor="buscaAdmin">Procurar</label>
              <Entrada id="buscaAdmin" name="buscaAdmin" type="search" valor={busca} aoMudar={setBusca} rotuloVoz="procurar conta" placeholder="E-mail, nome ou fazenda" />
            </div>
            <div className="abas-rolagem" data-testid="filtrosAdmin">
              <Opcoes valor={filtro} aoMudar={setFiltro} opcoes={opcoesFiltro} />
            </div>
            {filtro !== 'todas' && <p className="mudo" style={{ marginTop: 6 }}>{GRUPOS.find((g) => g.id === filtro)?.explica}</p>}

            <div className="botoes" style={{ marginTop: 10 }}>
              <button type="button" className="btn sec" disabled={carregando || !online} onClick={() => void carregar()}>{carregando ? 'Atualizando…' : '🔄 Atualizar'}</button>
              <button type="button" className="btn sec" disabled={!achadas.length} onClick={() => void baixarPlanilha()}>📊 Baixar planilha</button>
            </div>

            <h2 data-testid="quantasContas">{achadas.length === 1 ? '1 conta' : `${achadas.length} contas`}{filtro !== 'todas' ? ` · ${nomeGrupo(filtro)}` : ''}</h2>
            {!achadas.length && <p className="vazio">Nenhuma conta {busca.trim() ? `com “${busca.trim()}”` : 'neste grupo'}.</p>}
            {achadas.slice(0, mostrar).map((c) => (
              <CartaoConta key={c.id} c={c} agora={agora} aberta={aberta === c.id} abrir={() => setAberta(aberta === c.id ? null : c.id)}
                salvo={() => { setAberta(null); void carregar(); }} />
            ))}
            {achadas.length > mostrar && (
              <button type="button" className="btn sec largo" onClick={() => setMostrar(mostrar + POR_PAGINA)}>Mostrar mais {Math.min(POR_PAGINA, achadas.length - mostrar)}</button>
            )}
            <p className="mudo" style={{ marginTop: 16 }}>
              Cada vez que este painel abre ou muda uma assinatura, o servidor registra quem fez e quando (LGPD). O cliente vê o plano novo
              em <Link to="/assinatura">Minha assinatura</Link>.
            </p>
          </>
        )}
      </main>
    </>
  );
}

function CartaoConta({ c, agora, aberta, abrir, salvo }: { c: ContaAdmin; agora: number; aberta: boolean; abrir: () => void; salvo: () => void }) {
  const s = situacaoDaConta(c, agora);
  const avisos = avisosDaConta(c, agora);
  const nivel = s.nivel === 'neutro' ? '' : s.nivel;
  const entrada = c.entrada_por.map((p) => ENTRADA[p] ?? p).join(' e ') || 'e-mail';
  return (
    <div className="cartao conta-admin" data-testid={`conta-${c.email}`}>
      <div className="conta-admin-etiquetas">
        <span className={`etiqueta ${nivel}`}>{nomeGrupo(s.grupo)}</span>
        {c.admin && <span className="etiqueta">Administrador</span>}
      </div>
      <h3>{c.nome || c.email}</h3>
      {c.nome && <p className="mudo conta-admin-email">{c.email}</p>}
      <p className="conta-admin-plano"><b>{s.titulo}</b>{s.detalhe && <span className="mudo">{s.detalhe}</span>}</p>
      {c.assinatura?.asaas_contratacao && c.assinatura.forma_pagamento && (
        <p className="mudo pequeno-texto" data-testid="cobrancaAsaasConta">
          Cobrança automática pela Asaas, {noPagamento(c.assinatura.forma_pagamento, c.assinatura)}. Aqui, só cortesia ou encerrar (isso para a cobrança).
        </p>
      )}
      {!!c.fazendas.length && (
        <ul className="lista-dados conta-admin-fazendas">
          {c.fazendas.map((f) => (
            <li key={f.id}>
              <b>{f.nome}</b> · {PAPEL[f.papel] ?? f.papel}{f.papel !== 'dono' && f.dono ? ` (dono: ${f.dono})` : ''} · plano {nomePlano(f.plano)}
              {' · '}{f.pessoas} de {f.limite} pessoa{f.limite > 1 ? 's' : ''}
              {f.plano === 'pro' ? ` · ${f.fotos_mes} de ${f.cota_foto} fotos no mês` : ''}
              {f.pausado ? ' · pausado' : ''}
            </li>
          ))}
        </ul>
      )}
      {!!avisos.length && (
        <ul className="conta-admin-avisos" data-testid="avisosConta">
          {avisos.map((a) => <li key={a}>⚠️ {a}</li>)}
        </ul>
      )}
      <p className="mudo conta-admin-datas">
        Conta criada em {diaBr(c.criada_em)}{c.ultima_entrada ? ` · último acesso em ${diaBr(c.ultima_entrada)}` : ''} · entra com {entrada}
        {' · '}{c.termos ? `aceitou os termos (versão ${c.termos})` : 'não aceitou os termos'}
      </p>
      <button type="button" className={`btn ${aberta ? 'sec' : ''} largo`} onClick={abrir} aria-expanded={aberta}>{aberta ? 'Fechar' : 'Mudar plano'}</button>
      {aberta && <FormMudarPlano c={c} agora={agora} salvo={salvo} />}
    </div>
  );
}

const SITUACOES: { valor: FormPlano['situacao']; rotulo: string; dica: string }[] = [
  { valor: 'ativa', rotulo: 'Pagando', dica: 'pagou' },
  { valor: 'teste', rotulo: 'Teste grátis', dica: 'sem IA' },
  { valor: 'cortesia', rotulo: 'Cortesia', dica: 'sem cobrar' },
  { valor: 'encerrada', rotulo: 'Encerrar', dica: 'parou' },
];

function FormMudarPlano({ c, agora, salvo }: { c: ContaAdmin; agora: number; salvo: () => void }) {
  const aviso = useAviso();
  const online = useOnline();
  const [f, setF] = useState<FormPlano>(() => formInicial(c, agora));
  const [extras, setExtras] = useState(() => String(formInicial(c, agora).extras));
  const [valor, setValor] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const muda = <K extends keyof FormPlano>(k: K, v: FormPlano[K]) => setF((x) => ({ ...x, [k]: v }));
  const nExtras = Math.round(Number(extras.replace(',', '.')) || 0);
  const form: FormPlano = { ...f, extras: nExtras };
  const tabela = valorDoPlano(f.plano, f.prazo, nExtras);
  const valorDigitado = valor.trim() ? numReais(valor) : null;
  const m = mudancaDoForm(c.id, form, valorDigitado);
  const fazendasDono = c.fazendas.filter((x) => x.papel === 'dono');
  const ativa = f.situacao === 'ativa';
  const comPlano = ativa || f.situacao === 'cortesia';

  const problema = (() => {
    if (comPlano && (!/^\d{1,2}$/.test(extras.trim() || '0') || nExtras > 48)) return 'Pessoas a mais: de 0 a 48.';
    if (ativa && valor.trim() && (valorDigitado == null || valorDigitado < 0)) return 'Confira o valor por mês.';
    if (ativa && !f.pagoAte) return 'Diga até quando está pago.';
    if (f.situacao === 'teste' && !f.testeAte) return 'Diga até quando vai o teste.';
    return null;
  })();

  const salvar = async () => {
    if (problema) return aviso(problema, true);
    if (!window.confirm(`Confirmar?\n\n${resumoDaMudanca(m, c.email, fazendasDono)}`)) return;
    setOcupado(true);
    try {
      const r = await adminMudarAssinatura(m);
      aviso(`Pronto: assinatura de ${c.email} mudou${r.fazendas_mudadas ? ` (e ${r.fazendas_mudadas === 1 ? 'a fazenda' : `as ${r.fazendas_mudadas} fazendas`} também)` : ''}.`);
      salvo();
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };

  return (
    <div className="conta-admin-form" data-testid="formPlano">
      <h4>Situação</h4>
      <Opcoes valor={f.situacao} aoMudar={(v) => muda('situacao', v)} opcoes={SITUACOES} />
      {comPlano && (
        <>
          <h4>Plano</h4>
          <Opcoes valor={f.plano} aoMudar={(v) => muda('plano', v)} opcoes={[{ valor: 'basico', rotulo: 'Básico', dica: 'sem IA' }, { valor: 'pro', rotulo: 'Pro', dica: 'com IA' }]} />
        </>
      )}
      {ativa && (
        <>
          <h4>Prazo</h4>
          <Opcoes valor={f.prazo} aoMudar={(v) => muda('prazo', v)} tres
            opcoes={PRAZOS.map((z) => ({ valor: z.id, rotulo: z.meses ? `Contrato ${z.nome}` : 'Mês a mês', dica: reais(valorDoPlano(f.plano, z.id, nExtras)) }))} />
        </>
      )}
      {comPlano && (
        <CampoNumero rotulo="Pessoas a mais na equipe" valor={extras} aoMudar={setExtras} nome="extrasAdmin"
          dica={`O plano já inclui 2 pessoas (quem assina + 1). Cada pessoa a mais: ${reais(PRECO_PESSOA_A_MAIS)} por mês.`} />
      )}
      {ativa && (
        <>
          <CampoNumero rotulo="Valor por mês" unidade="R$" valor={valor} aoMudar={setValor} nome="valorAdmin"
            dica={`Vazio = preço da tabela: ${reais(tabela)}. Escreva outro valor só se combinou diferente.`} />
          <CampoData rotulo="Pago até" valor={f.pagoAte} aoMudar={(v) => muda('pagoAte', v)} nome="pagoAteAdmin"
            dica="O dia inteiro vale. É a data da próxima cobrança; avisamos o cliente 7 dias antes." />
          <label className="marcar">
            <input type="checkbox" checked={f.renovacao} onChange={(e) => muda('renovacao', e.target.checked)} />
            {f.prazo === 'mensal' ? 'Renova sozinha todo mês' : 'Continua mês a mês depois do contrato'}
          </label>
        </>
      )}
      {f.situacao === 'teste' && (
        <CampoData rotulo="Teste grátis até" valor={f.testeAte} aoMudar={(v) => muda('testeAte', v)} nome="testeAteAdmin" dica="Para dar mais dias de teste, escolha uma data mais longe." />
      )}
      {!!fazendasDono.length && (
        <label className="marcar" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={f.aplicarFazendas} onChange={(e) => muda('aplicarFazendas', e.target.checked)} />
          <span>Levar para {fazendasDono.length === 1 ? 'a fazenda' : `as ${fazendasDono.length} fazendas`} em que é dono ({fazendasDono.map((x) => x.nome).join(', ')}): plano e vagas da equipe</span>
        </label>
      )}
      <div className={`dica ${problema ? 'ruim' : ''}`} data-testid="resumoMudanca">{problema ?? resumoDaMudanca(m, c.email, fazendasDono)}</div>
      <button type="button" className="btn largo" disabled={ocupado || !online || !!problema} onClick={() => void salvar()}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
      {ativa && valorDigitado != null && Math.abs(valorDigitado - tabela) > 0.004 && (
        <p className="mudo" style={{ marginTop: 6 }}>Valor diferente da tabela ({reais(tabela)}). Tabela: <button type="button" className="link-simples" onClick={() => setValor(paraCampo(tabela, ''))}>usar {reais(tabela)}</button></p>
      )}
    </div>
  );
}
