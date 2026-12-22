// WhatsApp do Dono: o resumo do dia (ou da semana) e os avisos importantes no WhatsApp.
// Dois jeitos:
//   1. Mandar agora (sem conta nenhuma): abre o WhatsApp com o resumo já escrito. Serve para o gerente ou o vaqueiro
//      mandar para o dono, ou o dono mandar para um grupo.
//   2. Receber sozinho: o servidor manda todo dia no horário escolhido, mesmo sem ninguém abrir o app
//      (precisa da nuvem e do WhatsApp ligado no servidor; ver CONFIGURAR.md).
// O texto é o mesmo nos dois (src/resumoDia.ts). O botão "Gerar relatório em PDF" faz o mesmo resumo em PDF (src/resumoPdf.ts),
// para imprimir ou mandar como arquivo; funciona sem internet. Quem decide quem pode receber é o servidor.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { hojeISO } from '../calc';
import { montarResumo, mostrarTelefone, telefoneWhatsApp, textoWhatsApp, type DadosResumo, type TipoResumo } from '../resumoDia';
import { CampoEscolha, CampoTexto, Opcoes, Topo, useAviso, useOnline } from '../components/ui';
import { linkWhatsApp } from '../exportar';
import { BotaoPdf } from '../components/BotaoPdf';
import { pdfResumo } from '../resumoPdf';
import { usePapel, useEstadoNuvem } from '../nuvem/useNuvem';
import {
  confirmarWhatsApp, mandarCodigoWhatsApp, meuWhatsApp, nuvemConfigurada, pararWhatsApp, salvarWhatsApp, testarWhatsApp, whatsAppLigado,
  type MeuWhatsApp,
} from '../nuvem/cliente';
import { mensagemDeErro } from '../erros';

const CHAVE_NUMERO = 'boiforte-whats-dono';
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const HORAS = Array.from({ length: 17 }, (_, i) => i + 5); // 5h a 21h

function lerNumero(): string { try { return localStorage.getItem(CHAVE_NUMERO) ?? ''; } catch { return ''; } }
function guardarNumero(n: string) { try { localStorage.setItem(CHAVE_NUMERO, n); } catch { /* sem armazenamento */ } }

async function carregarDados(): Promise<Omit<DadosResumo, 'fazenda' | 'hoje'> & { nome: string }> {
  const [props, lotes, pesagens, formulas, ingredientes, fornecimentos, movimentos, sanidade, lembretes, anotacoes, animais, grupos, vendas,
    reproducao, pesosCria, desmamas, estacoes] = await Promise.all([
    db.propriedades.toArray(), db.lotes.toArray(), db.pesagens.toArray(), db.formulas.toArray(), db.ingredientes.toArray(), db.fornecimentos.toArray(),
    db.movimentos.toArray(), db.sanidade.toArray(), db.lembretes.toArray(), db.anotacoes.toArray(), db.animais.toArray(), db.grupos.toArray(),
    db.vendas.toArray(), db.reproducao.toArray(), db.pesosCria.toArray(), db.desmamas.toArray(), db.estacoes.toArray(),
  ]);
  return {
    nome: props[0]?.nome ?? 'Fazenda',
    lotes, pesagens, formulas, ingredientes, fornecimentos, movimentos, sanidade, lembretes, anotacoes, animais, grupos, vendas, reproducao, pesosCria, desmamas, estacoes,
  };
}

/** Mostra o texto como no WhatsApp: *negrito* e _itálico_. */
function TextoWhats({ texto }: { texto: string }) {
  return (
    <div className="cartao" style={{ whiteSpace: 'pre-wrap', background: '#e7ffdb', color: '#1b1b1b', fontSize: 15, lineHeight: 1.45 }} data-testid="previaWhats">
      {texto.split('\n').map((linha, i) => (
        <div key={i}>{linha.split(/(\*[^*]+\*|_[^_]+_)/g).map((p, j) =>
          p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <b key={j}>{p.slice(1, -1)}</b>
            : p.startsWith('_') && p.endsWith('_') && p.length > 2 ? <i key={j}>{p.slice(1, -1)}</i> : p)}{linha === '' ? ' ' : ''}</div>
      ))}
    </div>
  );
}

export function WhatsApp() {
  const papel = usePapel();
  const dados = useLiveQuery(carregarDados);
  const [tipo, setTipo] = useState<TipoResumo>('diario');
  const [numero, setNumero] = useState(lerNumero);
  const veDinheiro = papel !== 'vaqueiro';
  const nomeNuvem = useEstadoNuvem()?.fazenda?.nome;
  const fazenda = nomeNuvem || dados?.nome || null;
  const resumoFeito = useMemo(() => {
    if (!dados) return null;
    const { nome, ...resto } = dados;
    return montarResumo({ ...resto, fazenda: nomeNuvem || nome, hoje: hojeISO() }, tipo, { dinheiro: veDinheiro });
  }, [dados, tipo, veDinheiro, nomeNuvem]);
  const texto = resumoFeito ? textoWhatsApp(resumoFeito) : '';
  const tel = telefoneWhatsApp(numero);

  return (
    <>
      <Topo titulo="WhatsApp do Dono" />
      <main>
        <p className="mudo">O resumo da fazenda e os avisos importantes no WhatsApp: rebanho, trato, vacinas, estoque e tarefas.</p>
        <Opcoes valor={tipo} aoMudar={setTipo} opcoes={[{ valor: 'diario', rotulo: 'Resumo do dia' }, { valor: 'semanal', rotulo: 'Resumo da semana' }]} />
        {dados ? <TextoWhats texto={texto} /> : <p className="mudo">Montando o resumo…</p>}
        <BotaoPdf nome="pdfResumo" rotulo="Gerar relatório em PDF" sobre={tipo === 'diario' ? 'do resumo do dia' : 'do resumo da semana'}
          fazenda={fazenda} pronto={!!resumoFeito} faltando="Espere o resumo ficar pronto."
          gerar={(hoje) => (resumoFeito ? pdfResumo(resumoFeito, fazenda, hoje) : null)} />

        <h2>Mandar agora</h2>
        <p className="mudo">Abre o WhatsApp com o resumo já escrito. É só tocar em enviar. Não precisa de conta nenhuma.</p>
        <CampoTexto rotulo="WhatsApp do dono (com DDD)" valor={numero} nome="whatsDono" formato="digitos" inputMode="tel" placeholder="(62) 99999-8888"
          aoMudar={(v) => { const n = v.replace(/[^\d()+\s-]/g, '').slice(0, 20); setNumero(n); guardarNumero(n); }}
          dica={numero && !tel ? 'Confira o número: DDD e número.' : 'Fica guardado neste celular.'} />
        <div className="botoes">
          <a className="btn" aria-disabled={!tel} style={tel ? undefined : { opacity: 0.45 }} data-testid="mandarDono" target="_blank" rel="noopener noreferrer"
            href={tel ? `https://wa.me/${tel}?text=${encodeURIComponent(texto)}` : undefined}
            onClick={(e) => { if (!tel) e.preventDefault(); }}>Mandar para o dono</a>
          <a className="btn sec" target="_blank" rel="noopener noreferrer" href={linkWhatsApp(texto)} data-testid="mandarContato">Escolher contato ou grupo</a>
        </div>

        <h2>Receber sozinho todo dia</h2>
        <ReceberSozinho papel={papel} />
      </main>
    </>
  );
}

/** Envio automático pelo servidor: número, horário, o que receber e a confirmação pelo código. */
function ReceberSozinho({ papel }: { papel: string | null | undefined }) {
  const est = useEstadoNuvem();
  const online = useOnline();
  const aviso = useAviso();
  const fazenda = est?.fazenda?.id;
  const [meu, setMeu] = useState<MeuWhatsApp | null | undefined>(undefined);
  const [ligado, setLigado] = useState<boolean | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [f, setF] = useState({ telefone: '', diario: true, semanal: true, alertas: true, hora: 6, diaSemana: 1 });
  const [codigo, setCodigo] = useState('');
  const [codigoMandado, setCodigoMandado] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(() => {
    if (!fazenda || !online) return;
    meuWhatsApp(fazenda).then((m) => {
      setMeu(m); setFalhou(false);
      if (m) setF({ telefone: mostrarTelefone(m.telefone), diario: m.diario, semanal: m.semanal, alertas: m.alertas, hora: m.hora, diaSemana: m.dia_semana });
      else setF((x) => ({ ...x, telefone: x.telefone || lerNumero() }));
    }).catch(() => setFalhou(true));
    whatsAppLigado().then(setLigado);
  }, [fazenda, online]);
  useEffect(carregar, [carregar]);

  if (!nuvemConfigurada() || !est?.fazenda) {
    return <div className="dica">Para receber sozinho, mesmo sem abrir o app, ligue a fazenda na nuvem em <Link to="/nuvem">Menu › Nuvem e equipe</Link>. Enquanto isso, use o botão “Mandar para o dono”.</div>;
  }
  if (papel !== 'dono' && papel !== 'gerente') {
    return <div className="dica">Só o dono e o gerente recebem o resumo sozinhos. Você pode mandar o resumo para o dono pelo botão acima.</div>;
  }
  if (!online) return <div className="dica">Precisa de internet para mudar o envio automático.</div>;
  if (falhou) return <div className="dica">Não deu para falar com a nuvem agora. Tente mais tarde. <button className="btn sec pequeno" onClick={carregar}>Tentar de novo</button></div>;
  if (meu === undefined) return <p className="mudo">Carregando…</p>;

  const fazer = async (fn: () => Promise<void>) => {
    setOcupado(true);
    try { await fn(); } catch (e) { aviso(mensagemDeErro(e), true); } finally { setOcupado(false); }
  };
  const salvar = () => fazer(async () => {
    if (!telefoneWhatsApp(f.telefone)) throw new Error('Confira o número do WhatsApp: DDD e número.');
    const m = await salvarWhatsApp(fazenda!, f);
    setMeu(m);
    if (m.confirmado) aviso('Pronto, escolha salva.');
    else if (ligado) { await mandarCodigoWhatsApp(fazenda!); setCodigoMandado(true); aviso('Mandamos um código no seu WhatsApp. Digite ele aqui embaixo.'); }
    else aviso('Escolha salva. Falta confirmar o número quando o envio automático for ligado.');
  });
  const pedirCodigo = () => fazer(async () => { await mandarCodigoWhatsApp(fazenda!); setCodigoMandado(true); aviso('Código mandado no seu WhatsApp.'); });
  const confirmar = () => fazer(async () => {
    const m = await confirmarWhatsApp(fazenda!, codigo);
    setMeu(m); setCodigo(''); setCodigoMandado(false);
    aviso('Número confirmado! O resumo vai chegar no horário escolhido.');
  });
  const testar = () => fazer(async () => { await testarWhatsApp(fazenda!); aviso('Resumo mandado. Olhe o seu WhatsApp.'); });
  const parar = () => {
    if (!window.confirm('Parar de receber o resumo e os avisos no WhatsApp?')) return;
    fazer(async () => { await pararWhatsApp(fazenda!); setMeu(null); setCodigoMandado(false); aviso('Pronto, você não recebe mais.'); });
  };
  const mudou = !meu || telefoneWhatsApp(f.telefone) !== meu.telefone || f.diario !== meu.diario || f.semanal !== meu.semanal
    || f.alertas !== meu.alertas || f.hora !== meu.hora || f.diaSemana !== meu.dia_semana;

  return (
    <div data-testid="receberSozinho">
      {ligado === false && (
        <div className="dica" data-testid="whatsDesligado">O envio automático ainda está sendo ligado no servidor do BoiForteApp. Você já pode deixar tudo escolhido;
          enquanto isso, use o botão “Mandar para o dono”.</div>
      )}
      {meu?.confirmado && <div className="alerta bom"><span className="ic">✅</span><div><b>Recebendo no {mostrarTelefone(meu.telefone)}</b>
        {meu.ultimo_diario ? `Último resumo em ${meu.ultimo_diario.split('-').reverse().join('/')}.` : 'O primeiro resumo chega no próximo horário.'}</div></div>}
      {meu?.ultimo_erro && <div className="alerta ruim"><span className="ic">⚠️</span><div><b>O último envio falhou</b>{meu.ultimo_erro}</div></div>}

      <CampoTexto rotulo="Seu WhatsApp (com DDD)" valor={f.telefone} nome="whatsMeu" formato="digitos" inputMode="tel" placeholder="(62) 99999-8888"
        aoMudar={(v) => setF((x) => ({ ...x, telefone: v.replace(/[^\d()+\s-]/g, '').slice(0, 20) }))} />
      <label className="marcar"><input type="checkbox" checked={f.diario} onChange={(e) => setF((x) => ({ ...x, diario: e.target.checked }))} /> Resumo do dia</label>
      <label className="marcar"><input type="checkbox" checked={f.semanal} onChange={(e) => setF((x) => ({ ...x, semanal: e.target.checked }))} /> Resumo da semana</label>
      <label className="marcar"><input type="checkbox" checked={f.alertas} onChange={(e) => setF((x) => ({ ...x, alertas: e.target.checked }))} /> Avisos graves na hora (até 3 por dia, das 7h às 20h)</label>
      <div className="grade">
        <CampoEscolha rotulo="Horário" nome="whatsHora" valor={String(f.hora)} aoMudar={(v) => setF((x) => ({ ...x, hora: Number(v) }))}>
          {HORAS.map((h) => <option key={h} value={h}>{h}h</option>)}
        </CampoEscolha>
        <CampoEscolha rotulo="Resumo da semana na" nome="whatsDia" valor={String(f.diaSemana)} aoMudar={(v) => setF((x) => ({ ...x, diaSemana: Number(v) }))}>
          {DIAS.map((d, i) => <option key={i} value={i}>{d}</option>)}
        </CampoEscolha>
      </div>
      <p className="mudo">No dia da semana escolhido chega só o resumo da semana (ele já traz os avisos).</p>
      {mudou && <button className="btn largo" onClick={salvar} disabled={ocupado} data-testid="salvarWhats">{meu ? 'Salvar mudança' : 'Quero receber'}</button>}

      {meu && !meu.confirmado && !mudou && (
        <div className="cartao" data-testid="confirmarWhats">
          <h3>Confirmar o número</h3>
          <p className="mudo" style={{ marginTop: 0 }}>Para ninguém receber os dados da fazenda por engano, mandamos um código de 6 números para {mostrarTelefone(meu.telefone)}.</p>
          {ligado && (
            <>
              <CampoTexto rotulo="Código que chegou no WhatsApp" valor={codigo} nome="whatsCodigo" formato="codigo" inputMode="numeric" maxLength={7}
                aoMudar={(v) => setCodigo(v.replace(/\D/g, '').slice(0, 6))} aoEnter={confirmar} />
              <div className="botoes">
                <button className="btn" onClick={confirmar} disabled={ocupado || codigo.length !== 6}>Confirmar</button>
                <button className="btn sec" onClick={pedirCodigo} disabled={ocupado}>{codigoMandado || meu.codigo_pendente ? 'Mandar outro código' : 'Mandar o código'}</button>
              </div>
            </>
          )}
        </div>
      )}
      {meu && (
        <div className="botoes">
          {meu.confirmado && ligado && <button className="btn sec" onClick={testar} disabled={ocupado}>Mandar um teste agora</button>}
          <button className="btn perigo pequeno" onClick={parar} disabled={ocupado}>Parar de receber</button>
        </div>
      )}
    </div>
  );
}
