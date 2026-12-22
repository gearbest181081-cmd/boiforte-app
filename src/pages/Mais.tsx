import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportarBackup, lerArquivoBackup, lerConfig, lerConfigFin, MODO_EXEMPLO } from '../db';
import { ComoInstalar } from '../components/Instalar';
import { MenuFuncoes, useRolarAoAbrir } from '../components/MenuFuncoes';
import { BotaoExemplo, BotaoSairDoExemplo } from '../components/Exemplo';
import { useParada } from '../components/AvisoAssinatura';
import { apagarTodosOsDados, trocarPeloArquivo } from '../lixeira';
import { desligarFazenda, fazendaLigada, mudancasSemEnviar } from '../nuvem/sinc';
import { useEstadoNuvem, usePapel } from '../nuvem/useNuvem';
import { useSouAdmin } from '../nuvem/useAdmin';
import { BotaoGravar, CampoNumero, mostrarDicaMicDeNovo, num, numReais, Topo, useAviso } from '../components/ui';
import { limparRastros, RASTROS_DA_FAZENDA } from '../nuvem/rastros';
import { ERRO_SEM_ESPACO, semEspaco } from '../erros';

export function Mais() {
  const parada = useParada(); // assinatura parada: sem o cartão do exemplo
  const aviso = useAviso();
  const nav = useNavigate();
  const arquivo = useRef<HTMLInputElement>(null);
  const [espaco, setEspaco] = useState<string>('');
  const nuvem = useEstadoNuvem();
  const papel = usePapel();
  const veDinheiro = papel !== 'vaqueiro';
  const admin = useSouAdmin();
  useRolarAoAbrir();

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => {
      if (e.usage != null) setEspaco(`${(e.usage / 1024 / 1024).toFixed(1).replace('.', ',')} MB usados`);
    }).catch(() => {});
  }, []);

  const baixar = async () => {
    const bk = await exportarBackup();
    const nome = `boiforteapp-copia-${bk.geradoEm.slice(0, 10)}.json`;
    const blob = new Blob([JSON.stringify(bk)], { type: 'application/json' });
    const file = new File([blob], nome, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Cópia do BoiForteApp' }); return; } catch { /* cancelou: baixa */ }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    aviso('Cópia salva em Downloads.');
  };

  const restaurar = async (f: File) => {
    try {
      if (await fazendaLigada()) return aviso('Este celular está ligado à nuvem. Desligue em Nuvem e equipe antes de restaurar uma cópia.', true);
      const bk = lerArquivoBackup(await f.text());
      if (!window.confirm('Isto vai TROCAR tudo o que está no celular pelos dados da cópia. O que está agora não se perde: fica guardado na Lixeira. Continuar?')) return;
      await trocarPeloArquivo(bk);
      aviso('Cópia restaurada. O que estava antes ficou na Lixeira.');
      nav('/');
    } catch (e) {
      aviso((e as Error).name === 'ErroValidacao' ? (e as Error).message : semEspaco(e) ? ERRO_SEM_ESPACO : 'Não consegui ler este arquivo.', true);
    }
  };

  const apagarTudo = async () => {
    const ligada = await fazendaLigada();
    const copia = 'Fica uma cópia de tudo na Lixeira (aqui no Menu), para voltar se foi sem querer.';
    const falta = await mudancasSemEnviar();
    const semNuvem = falta ? ` ATENÇÃO: ${falta === 1 ? '1 mudança ainda não foi' : `${falta} mudanças ainda não foram`} para a nuvem (só ficam nessa cópia).` : '';
    if (!window.confirm(ligada ? `Apagar os dados SÓ deste celular? Na nuvem continuam guardados, e o celular é desligado da fazenda.${semNuvem} ${copia}` : `Apagar TODOS os dados do BoiForteApp deste celular? ${copia}`)) return;
    await desligarFazenda();
    await apagarTodosOsDados();
    await limparRastros(RASTROS_DA_FAZENDA);
    aviso('Dados apagados. A cópia está na Lixeira.');
    nav('/');
  };

  return (
    <>
      <Topo titulo="Menu" />
      <main>
        <Link to="/nuvem" className={`alerta ${nuvem?.fazenda ? (nuvem.pendentes || nuvem.erros.length ? 'atencao' : 'bom') : 'atencao'}`} style={{ textDecoration: 'none' }}>
          <span className="ic">☁️</span>
          <div><b>Nuvem e equipe</b>{nuvem?.fazenda ? (nuvem.pendentes ? `${nuvem.pendentes} alteração(ões) para enviar.` : nuvem.erros.length ? 'Há registros recusados. Toque para ver.' : `Ligado à ${nuvem.fazenda.nome}.`) : 'Guarde os dados fora do celular e trabalhe com a equipe.'}</div>
        </Link>
        <Link to="/suporte" className="alerta bom" style={{ textDecoration: 'none' }} data-testid="cartaoSuporte">
          <span className="ic">🛟</span>
          <div><b>Suporte e ajuda</b>Vídeos passo a passo, tire sua dúvida ou fale com a gente pelo WhatsApp ou e-mail.</div>
        </Link>
        {admin && (
          <Link to="/admin" className="alerta bom" style={{ textDecoration: 'none' }} data-testid="cartaoAdmin">
            <span className="ic">🛡️</span>
            <div><b>Painel do administrador</b>Todas as contas do app, o plano de cada uma e mudar a assinatura.</div>
          </Link>
        )}
        <MenuFuncoes />

        <h2>Ajustes</h2>
        {veDinheiro && <Mercado />}
        {veDinheiro && <ConfigFinanceira />}
        <div className="cartao" id="aj-instalar">
          <h3>Instalar no celular</h3>
          <ComoInstalar />
        </div>

        <div className="cartao" id="aj-copia">
          <h3>Cópia de segurança</h3>
          {MODO_EXEMPLO ? (
            // a cópia é dos dados de verdade: no exemplo ela sairia com os dados do exemplo (e restaurar iria para dentro dele)
            <p className="mudo" data-testid="copiaNoExemplo">Você está no exemplo. A cópia de segurança é dos seus dados de verdade: saia do exemplo para fazer ou restaurar a cópia.</p>
          ) : (
            <>
              <p className="mudo">{nuvem?.fazenda
                ? 'Os dados também ficam guardados na nuvem. Se quiser, faça uma cópia em arquivo e guarde no seu WhatsApp ou e-mail.'
                : 'Os dados ficam só neste celular. Faça uma cópia toda semana e mande para o seu WhatsApp ou e-mail.'} {espaco}</p>
              <div className="botoes">
                <button className="btn" onClick={baixar}>Fazer cópia</button>
                <button className="btn sec" onClick={() => arquivo.current?.click()}>Restaurar cópia</button>
              </div>
              <input ref={arquivo} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) restaurar(f); e.target.value = ''; }} />
            </>
          )}
        </div>

        {(MODO_EXEMPLO || !parada) && <div className="cartao" id="aj-exemplo">
          <h3>Conhecer o app</h3>
          {MODO_EXEMPLO ? (
            <>
              <p className="mudo">Você está no exemplo. Quando quiser, saia: o exemplo é apagado e os seus dados voltam do jeito que estavam.</p>
              <BotaoSairDoExemplo />
            </>
          ) : (
            <>
              {/* a 1ª frase aparece no vídeo de ajuda "lixeira": mudou, regrave o vídeo */}
              <p className="mudo">Carrega uma fazenda de exemplo com dois lotes (um pelo peso médio e outro por brinco), para você ver os gráficos e avisos. Ela fica separada da sua: o que mexer lá não muda os seus dados nem vai para a nuvem.</p>
              <BotaoExemplo />
            </>
          )}
        </div>}

        <details className="cartao" id="aj-voz">
          <summary>Como escrever falando</summary>
          <p style={{ marginTop: 10 }}>Todo campo de escrever tem um microfone verde ao lado. Toque nele, espere ficar vermelho e fale. Exemplos:</p>
          <ul style={{ paddingLeft: 20, marginTop: 0 }}>
            <li>Números: “trezentos e vinte e meio”.</li>
            <li>Datas: “hoje”, “ontem”, “15 de março”.</li>
            <li>Listas: fale o nome da opção, como “milho”.</li>
            <li>Pesagem por brinco: “brinco doze peso trezentos e dezoito”.</li>
          </ul>
          <p className="mudo">Em muitos celulares a voz precisa de internet. Sem sinal, digite: o app salva do mesmo jeito.</p>
          <button className="btn sec largo" onClick={() => { mostrarDicaMicDeNovo(); aviso('Pronto. A explicação aparece de novo nas próximas 3 vezes que você tocar no microfone.'); }}>Ver a explicação do microfone de novo</button>
        </details>

        <div className="cartao" id="aj-sobre">
          <h3>Sobre</h3>
          <p className="mudo">BoiForteApp versão 0.4. Rebanho e pesagens, nutrição e estoque, financeiro, sanidade, relatórios, simulações, nuvem com equipe, leitura por foto e balança Bluetooth.</p>
          {/* no exemplo, quem apaga é o "Sair do exemplo" (e os dados de verdade nem estão abertos) */}
          {!MODO_EXEMPLO && <button className="btn perigo pequeno" onClick={apagarTudo}>Apagar todos os dados</button>}
        </div>
      </main>
    </>
  );
}

function Mercado() {
  const aviso = useAviso();
  const cfg = useLiveQuery(() => lerConfig());
  const [arroba, setArroba] = useState<string | null>(null);
  const [rend, setRend] = useState<string | null>(null);
  if (!cfg) return null;
  const vA = arroba ?? String(cfg.precoArroba).replace('.', ',');
  const vR = rend ?? String(+(cfg.rendimento * 100).toFixed(2)).replace('.', ',');
  const salvar = async () => {
    const a = numReais(vA), r = num(vR);
    if (!a || a <= 0) return aviso('Informe o preço da arroba.', true);
    if (!r || r < 40 || r > 65) return aviso('Rendimento de carcaça costuma ficar entre 48% e 56%.', true);
    await db.config.bulkPut([{ chave: 'precoArroba', valor: a }, { chave: 'rendimento', valor: r / 100 }]);
    setArroba(null); setRend(null);
    aviso('Valores de mercado salvos.');
  };
  return (
    <div className="cartao" id="aj-mercado">
      <h3>Preço da arroba</h3>
      <p className="mudo">Usados no custo da @ produzida. Atualize com o preço da sua região.</p>
      <div className="grade">
        <CampoNumero rotulo="Preço da @" valor={vA} aoMudar={setArroba} unidade="R$" nome="precoArroba" />
        <CampoNumero rotulo="Rendimento de carcaça" valor={vR} aoMudar={setRend} unidade="%" nome="rendimento" />
      </div>
      <BotaoGravar className="btn sec pequeno" aoGravar={salvar}>Salvar</BotaoGravar>
    </div>
  );
}

function ConfigFinanceira() {
  const aviso = useAviso();
  const cfg = useLiveQuery(() => lerConfigFin());
  const [op, setOp] = useState<string | null>(null);
  const [com, setCom] = useState<string | null>(null);
  if (!cfg) return null;
  const vO = op ?? String(+(cfg.oportunidadeMes * 100).toFixed(3)).replace('.', ',');
  const vC = com ?? String(+(cfg.comissaoVenda * 100).toFixed(3)).replace('.', ',');
  const salvar = async () => {
    const o = num(vO), c = num(vC);
    if (o == null || o < 0 || o > 10) return aviso('Os juros ficam entre 0% e 10% ao mês.', true);
    if (c == null || c < 0 || c > 20) return aviso('A comissão fica entre 0% e 20%.', true);
    await db.config.bulkPut([{ chave: 'oportunidadeMes', valor: o / 100 }, { chave: 'comissaoVenda', valor: c / 100 }]);
    setOp(null); setCom(null);
    aviso('Valores salvos.');
  };
  return (
    <div className="cartao" id="aj-juros">
      <h3>Juros e comissão</h3>
      <p className="mudo">Os juros são quanto o dinheiro renderia aplicado no banco (é o custo do dinheiro e entra no resultado dos lotes). A comissão é a de sempre nas vendas.</p>
      <div className="grade">
        <CampoNumero rotulo="Juros do dinheiro" valor={vO} aoMudar={setOp} unidade="% ao mês" nome="oportunidadeMes" />
        <CampoNumero rotulo="Comissão de venda" valor={vC} aoMudar={setCom} unidade="%" nome="comissaoVenda" />
      </div>
      <BotaoGravar className="btn sec pequeno" aoGravar={salvar}>Salvar</BotaoGravar>
    </div>
  );
}
