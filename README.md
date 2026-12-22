# BoiForteApp

> **© 2026 BoiForteApp. Todos os direitos reservados.** Este código é proprietário: poder vê-lo não dá
> licença para copiar, modificar, publicar ou reutilizar, no todo ou em parte (Lei 9.609/1998). Ver [LICENSE](LICENSE).

Aplicativo de gestão de **cria, recria e engorda** (a pasto, TIP e confinamento) feito para o produtor usar no celular, **mesmo sem internet**.

## Etapa 1 (esta versão)

- Cadastro de fazenda, módulos (retiros) e piquetes, com lotação em cab/ha.
- Lotes por fase (cria, recria, engorda a pasto, TIP, confinamento), controlados **pelo lote** (peso médio) ou **por cabeça** (brinco).
- Pesagens: peso médio, um a um (o app tira a média) ou por brinco.
- GMD por período e desde a entrada, GMD individual por animal, arrobas de carcaça.
- Curva de crescimento com meta de GMD e projeção da data em que o lote chega ao peso alvo.
- Avisos: GMD 10% abaixo da meta, perda de peso, muitos dias sem pesar, peso alvo perto ou atingido.
- Entrada por voz em português ("trezentos e vinte e meio", "brinco doze peso trezentos e dezoito").
- Funciona offline (service worker) e guarda tudo no aparelho (IndexedDB), com cópia de segurança em arquivo.

## Etapa 2

- Biblioteca de ingredientes (MS, PB, NDT, Ca, P, preço) com valores de partida.
- Formulação em kg ou %: PB, NDT, Ca, P, Ca:P e custo/kg, na matéria natural e na seca.
- Alertas por tipo (sal mineral, proteinado, proteico energético, RIP, TIP, creep, confinamento) com o risco explicado, incluindo limite de ureia.
- Consumo por % do peso vivo, diária por cabeça e custo da @ produzida comparado com o preço da @.
- Calculadora de batida; misturas batidas vão para o estoque.
- Trato do dia por lote, ajustado pelo peso estimado, com checkbox para o vaqueiro.
- Estoque de insumos e misturas: compras com preço médio, baixa automática no trato e na batida, contagem e aviso de reposição.
- Custo de nutrição por lote.

## Etapa 3

- Compra do lote com a fórmula da planilha (preço × cabeças × (1 + comissão) + frete + NF/GTA).
- Venda por @ ou por cabeça (comissão e frete descontados) e baixa por morte; o lote encerra sozinho quando zera.
- Despesas e receitas por lote ou gerais da fazenda; as gerais e os custos fixos mensais são **rateados por cabeça-dia**.
- DRE por lote (com custo de oportunidade, valor do gado no pasto, custo da @ produzida e custo por cabeça), DRE da fazenda por mês, ano ou safra e fluxo de caixa mensal.
- Sanidade: aplicações e agendamentos por lote, próxima dose automática, **carência para abate** e calendário anual (declaração do rebanho, brucelose) editável.
- Simulação: mudar o GMD, segurar o lote com a @ travada, simulador de compra (igual à aba SIMULADOR da planilha) e comparar produtos
  (fórmulas da biblioteca ou dois rótulos pela foto/digitados), mostrando o mais adequado ao tipo e o melhor custo-benefício.
- Relatórios de desempenho, resultado e ranking em **PDF e Excel**, com envio pelo WhatsApp.
- Avisos inteligentes: custo da @ subindo 5% no mês, @ produzida mais cara que a vendida, carência antes da data prevista de saída, doses atrasadas e prazos do calendário.

## Etapa 4

- **Nuvem e equipe**: entrar com e-mail e senha (primeiro acesso por link de confirmação no e-mail), criar a fazenda na nuvem ou entrar por convite. O celular continua funcionando sem sinal e sincroniza sozinho quando pega internet.
- **Papéis**: dono, gerente, vaqueiro (pesa, trata e vacina, sem ver dinheiro) e consultor (só olha). Tudo conferido no servidor.
- **Funcionários**: nome, função e salário (com 13º, férias e encargos). A folha entra sozinha no custo da fazenda e no custo da @ produzida, rateada entre os lotes pelas cabeças. O dono chama o funcionário para o app pela própria ficha dele. O vaqueiro não vê salários.
- **Cálculos de dinheiro refeitos no servidor**: se um celular mandar valor errado, volta corrigido.
- **Leitura por foto**: rótulo do núcleo/suplemento (preenche MS, PB, NDT, Ca, P e ureia) e visor da balança.
- **Balança Bluetooth** (experimental): o peso parado entra sozinho na próxima linha da pesagem.
- **Android**: arquivos e guia para publicar na Play Store em [android/LEIAME.md](android/LEIAME.md).

## Cria (separada da Recria/Engorda)

- Trabalha com **grupo de manejo** em vez de lote; um piquete recebe um lote ou grupo de cada vez.
- **Matriz** lançada uma a uma; **touro** um a um ou por lote (quantidade). Brinco, chip, SISBOV, raça, nascimento, foto, mãe e pai (rastreabilidade do nascimento à venda: na desmama o bezerro continua o mesmo registro).
- **Estação de monta** (monta, IA, IATF, IA com repasse), cobertura em várias vacas de uma vez, **diagnóstico de gestação**, **parto** (cria o bezerro com mãe e pai) e aborto.
- **Bezerros**: projeção da desmama (data e peso, com ou sem creep feed), pesagens e curva do nascimento à desmama, P205.
- **Desmama**: pacote congelado e numerado no ano (versão 1, 2…) que vira lote de **Recria ou RIP** com o peso médio ponderado; fêmeas podem ficar como novilhas de reposição. Dá para desfazer enquanto o lote não teve outro lançamento.
- **Histórico da vaca**: crias, % machos e fêmeas, intervalo entre partos, idade ao primeiro parto, parto na época certa.
- **Período de permanência** no lugar do peso alvo, com aviso perto do fim e quando passa.
- **IPM** (kg de bezerro desmamado ajustado a 205 dias por ano de vaca) com ranking e possíveis descartes com o motivo.
- **Custo do bezerro desmamado** por cabeça, kg e @ (30 kg vivo): despesas lançadas nos grupos + parte da Cria nos custos gerais e na folha (a Cria entra no rateio por cabeça junto com os lotes).
- **Decisões**: descarte, compra de touros (1 para 25), novilhas a reter, diagnóstico pendente, bezerros na idade de desmamar, partos próximos.
- **Simulador**: vender na desmama ou recriar, reter novilhas ou vender, projeção do rebanho em 5 anos (desfrute e retenção).
- Sanidade por grupo ou por animal; leitura do brinco pela foto.
- Contas em `src/cria.ts`, gravações em `src/criaDb.ts`, telas em `src/pages/Cria*.tsx`. Migração `20261124160000_cria.sql`.

## Pasto (módulos e piquetes)

- O **módulo** é o conjunto de piquetes (rotacionado ou contínuo, com dias de ocupação, de descanso e capacidade de suporte em UA/ha); o **piquete** é a variável de decisão.
- **Área do módulo** (ha, obrigatória no cadastro): a soma das áreas dos piquetes não pode passar dela. O app mostra quanto ainda cabe, avisa na hora ao digitar e o servidor confere de novo. A lotação (UA/ha) do módulo usa essa área; módulo antigo, sem área, mostra o aviso "Falta a área do módulo" e usa a soma dos piquetes.
- **Um lote ou grupo por piquete**: o app só oferece piquetes vazios e o servidor recusa o segundo ocupante.
- **Mudar de piquete**: altura do capim, nota (com voz), fotos e áudio na saída e na entrada. O histórico fica na ficha do piquete.
- **Indicadores**: UA/ha do piquete e do módulo, pressão de pastejo e oferta de forragem na entrada (massa estimada pela altura), dias ocupado e de descanso, ocupação ideal para fechar o descanso, próximo piquete sugerido e aviso de lotação alta (também usado pela Cria).
- **Satélite (NDVI do Sentinel-2)** por piquete, com aviso quando o verde cai em relação ao próprio piquete ou aos vizinhos depois do descanso. O contorno do piquete é gravado andando em volta com o GPS ou importando um KML.

## Trazer dados (planilha, CSV ou foto da ficha)

- **Menu → Trazer dados** (dono e gerente; também aparece no Início enquanto não há lotes): traz o controle que o produtor já tem.
- **Planilha do Excel (.xlsx) ou CSV** lida no próprio celular, sem internet (`src/lerPlanilha.ts`): acha a linha dos nomes das colunas mesmo com título em cima, aceita vírgula decimal, R$, datas do Excel e "10/01" sem ano, CSV com ; ou , e acentos do Excel no Windows. Arquivo .xls antigo ou .ods: o app explica como salvar em .xlsx.
- **Foto da ficha de papel**: a função `ler-foto` (tipo `ficha`) transcreve a tabela; data ou lote escritos no alto viram coluna. Dá para ler várias folhas seguidas. Conta como uma leitura por foto do plano Pro.
- O app **adivinha o que é** (lista de lotes, animais e pesos por brinco, inclusive uma coluna de peso por dia, pesagens dos lotes, vacas/touros/bezerros da Cria, despesas e receitas) e **o que é cada coluna**; a pessoa confere e troca.
- **Conferência linha a linha** antes de gravar: o que entra e o que fica de fora com o motivo (brinco repetido, lote que já existe, peso fora do normal, data no futuro, pesagem já lançada, linha de total). Nada se repete se trouxer a mesma planilha de novo.
- Grava tudo de uma vez e o **Desfazer** manda tudo para a Lixeira. **Planilha modelo** para quem começa do zero.
- Contas em `src/trazerDados.ts` (testes em `trazerDados.test.ts`), tela em `src/pages/TrazerDados.tsx`. Sem migração: o que entra passa pelas mesmas regras do servidor na sincronização.

## Menu e atalhos (achar cada função)

- **Menu** (último botão de baixo, antes chamado "Mais"): todas as funções separadas por assunto, com busca escrevendo ou falando ("vacina", "vender boi", "salário", "diesel"). Cada papel só vê o que pode usar.
- **Início**: seis atalhos grandes com o que mais se faz no dia a dia, conforme o papel (o vaqueiro vê pesar, vacina, mudar de piquete, anotar, trato e pasto; o dono e o gerente veem venda e lote novo no lugar do trato e do pasto).
- **Escolher o lote**: vacina ou remédio, venda ou morte, compra de gado, acrescentar animais, relatório de pesagem e mudança de fase abrem a lista de lotes e vão direto para o formulário certo do lote tocado.
- **Tela do lote**: logo abaixo de "Nova pesagem", os botões de vacina, venda ou morte e mudar de piquete.
- **Avisos com seta (›)** levam para onde se resolve: pesar o lote, aba Saúde ou Dinheiro do lote, ficha do piquete, Estoque ou Sanidade.
- **Fazenda**: o dono e o gerente mudam o nome, o município e a área da fazenda pelo botão "Editar".

## Acrescentar animais a um lote

- Na ficha do lote, em *Outras opções do lote*, o botão **+ Acrescentar animais** (ou *Menu › Acrescentar animais ao lote*): data, cabeças, peso médio dos novos, de onde vieram e a compra deles (dá para ler a nota fiscal). Só o dono e o gerente lançam.
- O lote soma as cabeças na hora; trato, rateio e diária contam os novos do dia da entrada em diante. No lote pelo peso médio, o app grava a pesagem do lote juntado e **tira do GMD o peso que os novos trouxeram**.
- Cartão **Antes e depois de acrescentar animais** (Resumo, Dinheiro e PDF): gastos, diária, custo da @ e GMD de cada período, e quanto cada grupo (os do começo e os de cada entrada) já custou por cabeça, com a compra. Os novos não pagam o que foi gasto antes de chegarem.
- A compra dos novos fica separada da compra do começo do lote. Lançou errado: *Animais acrescentados › Desfazer*.
- Contas em `src/entradas.ts` e `custosAntesDepois` (`src/financeiro.ts`). Migração `20261211120000_entrada_animais.sql`.

## Passaporte do boi (exportação para a União Europeia)

- *Menu › Passaporte do boi*, ou o botão no animal da Cria e na aba Animais do lote. Um documento por animal com a **história**
  (nascimento ou compra, GTA de entrada, lotes e fases por onde passou, desmama, vacinas e remédios, pesos) e a **conferência
  para o abate da União Europeia**: código SISBOV, 90 dias na BND, 40 dias na mesma fazenda, 90 dias em área habilitada,
  fazenda ERAS com vistoria em dia (180 dias; 60 no confinamento), GTA de entrada, carência, EUDR (localização e sem
  desmatamento depois de 31/12/2020) e CAR. Diz se o animal está apto, ou a data em que fica apto quando só falta prazo.
- Sai em **PDF** e em resumo no **WhatsApp**. Escolhendo o lote, sai a **lista para a União Europeia** do lote inteiro (quem está apto e o que falta).
- A identificação (SISBOV, data da BND, chip, raça, nascimento, data de chegada) se muda na própria tela. Fazenda ERAS,
  certificadora e vistoria ficam em *Documentos da fazenda*. Prazos em `src/passaporte.ts` (`UE_DIAS_*`): confira com a certificadora.
- Servidor: migração `20261201120000_passaporte.sql` (só acrescenta os campos novos às regras de validação).

## Lixeira (nada some de verdade)

- **Tudo o que se apaga vai para a Lixeira** (*Menu › Lixeira*): lote, pesagem, venda, trato, batida, vacina, lançamento, custo fixo,
  lembrete, funcionário, fórmula, ingrediente, anotação, entrada em piquete, piquete, módulo e fazenda. O que sai junto vai no mesmo
  pacote (o lote com as pesagens, os tratos e as vacinas dele) e volta junto, com o mesmo registro de antes.
- **Desfazer na hora:** depois de apagar, o aviso mostra o botão **Desfazer** por 10 segundos.
- **Restaurar depois:** na Lixeira, um toque em **Restaurar**. Se precisar de outra coisa que também está na lixeira (a pesagem
  precisa do lote), o app avisa e traz as duas. Se o lugar foi ocupado (outro lote entrou no piquete), volta sem o piquete e explica.
  O piquete que não cabe mais na área do módulo (outro piquete usou a área) não volta: o motivo fica embaixo do item.
- **Apagar todos os dados** e **Restaurar cópia** (arquivo) guardam antes uma **cópia inteira** do celular na Lixeira (as 3 últimas).
- **Com a nuvem**, o servidor não apaga: só marca como apagado e guarda os dados. A lixeira é a mesma em todos os celulares da
  equipe, com quem apagou e quando; restaurar passa pelas mesmas regras de gravar (o vaqueiro não restaura lote, o consultor só olha).
  O que foi apagado antes da Lixeira existir volta para ela com os dados da auditoria (migração `20261125020000_lixeira.sql`).
- Continuam apagando de verdade só **Apagar minha conta** e **apagar a fazenda da nuvem** (LGPD, confirmados por escrito) e trocar
  de conta no mesmo celular (os dados da outra pessoa saem do aparelho).

## Suporte e ajuda

- *Menu › Suporte e ajuda* (cartão no topo do Menu) e o botão **?** no topo de toda tela, que abre o vídeo já no passo
  daquela tela. Na tela de entrada, **Precisa de ajuda para entrar?** mostra o contato.
- **11 vídeos passo a passo** (`public/suporte/<id>.mp4`): começar, lote, pesagem, trato, ração, vacina, venda, pasto, dinheiro,
  Cria e Lixeira. Ao lado do vídeo, a lista de passos com o minuto de cada um: tocar num passo leva àquele ponto.
  A narração vem gravada dentro do vídeo, com a voz pt-BR-AntonioNeural do Microsoft Edge TTS (edge-tts); o botão
  **Narração** liga e desliga o som. Sem internet, tocar num passo faz o celular ler o passo escrito.
- **Qual é a sua dúvida?** Escrevendo ou falando ("pesei o lote todo junto na balança"), o app mostra a resposta e o botão
  **Ver no vídeo**, que abre no segundo certo. Sem internet o vídeo não abre, mas o passo a passo escrito continua.
- **Fale com a gente:** WhatsApp, ligar e e-mail (`CONTATO_SUPORTE` em `src/suporte.ts`), já com a dúvida e a tela na mensagem.
  **Perguntar à IA** abre o Consultor com a dúvida escrita; a IA recebe o manual do app e pode indicar o passo do vídeo
  (linha `VIDEO: pesar.umaum`, conferida no servidor e no app), que vira o botão "Ver no vídeo" na resposta.
- Textos dos vídeos e das dúvidas: `supabase/functions/_shared/ajuda.ts` (o app e a IA usam os mesmos).
  **Mudou uma tela que aparece num vídeo? Grave esse vídeo de novo:** veja [scripts/videos-suporte/LEIAME.md](scripts/videos-suporte/LEIAME.md).

## Painel do administrador

- Botão *Painel do administrador* no quadro da conta (botão redondo do topo, junto de Assinatura e Meus dados; não fica no Menu), que só aparece para a conta marcada como administradora no servidor
  (`select public.definir_administrador('seu-email');`, veja [CONFIGURAR.md](CONFIGURAR.md), seção 10).
- Resumo no alto (contas, pagando no Básico e no Pro, receita do mês, em teste, fazendas e pedidos em aberto), filtros por
  situação (pagando, em teste, teste acabou, atrasadas, cortesia, encerradas, equipe, sem aceite) e busca por e-mail, nome
  ou fazenda, escrevendo ou falando.
- Cada conta mostra o plano, o valor, até quando está pago, o contrato, as fazendas (papel, plano, pessoas e fotos do mês) e
  os avisos: fazenda no Pro sem pagar, plano ou vagas diferentes do que a conta paga, gente pausada, e-mail sem confirmar.
- **Mudar plano**: pagando (Básico ou Pro, mês a mês ou contrato de 12/24 meses, pessoas a mais, valor da tabela já
  preenchido, pago até), teste grátis (dar mais dias), cortesia ou encerrar; leva o plano para as fazendas em que a
  conta é dona. Contas e regras em `src/admin.ts`; servidor em `supabase/migrations/20261220120000_painel_administrador.sql`.
- **Baixar planilha** (Excel) com as contas e as fazendas da lista que está na tela.

## Assinatura e cobrança (Asaas)

- **Teste grátis de 30 dias** (plano Básico): na primeira entrada pelo navegador, a pessoa escolhe o plano que vale depois do
  teste (o **Básico de 24 meses** já vem marcado) e cadastra a forma de pagamento. Nada é cobrado nos 30 dias; o app e o e-mail
  avisam 7 dias antes do fim (a prova do aviso fica guardada) e dá para mudar ou cancelar sem custo até lá.
  Convidado da equipe de uma fazenda não paga: toca em "Tenho um código de convite".
- **Formas:** Pix Automático e boleto com 5% de desconto; cartão de crédito sem desconto. Boleto nos contratos de 12 e 24 meses:
  o contrato inteiro num boleto só (mês a mês: um boleto por mês). Preços e contas em `supabase/functions/_shared/cobranca.ts`.
- **Menu › Minha assinatura:** cobrança em aberto (Pix copia e cola e QR Code, linha do boleto), trocar o cartão, mudar plano ou
  forma, parar no fim do contrato, cancelar, desistir em 7 dias com devolução e a lista das cobranças.
- **IA só com o Pro pago.** No teste e no Básico, tocar numa função de IA oferece mudar para o Pro (`src/components/OfertaPro.tsx`).
- **Renovação automática; sem pagamento, 10 dias de folga** e depois a fazenda fica só para ver e baixar (faixa vermelha no topo;
  o servidor recusa lançar; nada é apagado). Volta sozinha quando o pagamento é confirmado.
- **Apps da Play Store e da App Store:** sem preço, sem forma de pagamento e sem nada que mande pagar no site (regras das lojas).
- Servidor: função `pagamento` (app, aviso da Asaas e tarefa diária) e migração `20261220150000_cobranca_asaas.sql`.
  Ligar: [CONFIGURAR.md](CONFIGURAR.md), seção 11. Segurança: [SEGURANCA.md](SEGURANCA.md), "Cobrança da assinatura".

Para ligar a nuvem, siga [CONFIGURAR.md](CONFIGURAR.md). Segurança em [SEGURANCA.md](SEGURANCA.md). Termos, privacidade, aceite e assinatura em [PRIVACIDADE.md](PRIVACIDADE.md) (textos em `src/legal/`, páginas públicas em `public/`).

## Para desenvolver

```bash
npm install
npm run dev        # abre em http://localhost:5173
npm test           # testes dos cálculos, da voz, do banco local e do servidor (Postgres em memória)
npm run build
node e2e/run.cjs   # teste de ponta a ponta num celular simulado (precisa do Playwright)
node e2e/site.cjs  # teste da página de vendas e da ligação com o app em /app/
```

A cada envio para `main`, o GitHub Actions roda os testes e publica no GitHub Pages:

- **raiz do site**: a página de vendas (pasta `site/`, HTML puro, sem cookies e sem script de fora), com `robots.txt`,
  `sitemap.xml`, imagem de compartilhamento e as políticas. `scripts/montarSite.mjs` copia a pasta para o `dist/`,
  troca `%SITE%` pelo domínio (constante `SITE`), põe o hash dos scripts na CSP, monta o sitemap e confere os links.
  Número do WhatsApp do atendimento: constante `WHATSAPP` no mesmo arquivo (vazio = botão escondido).
- **/app/**: o app (o `vite build` grava em `dist/app`). Quem instalou o app quando ele abria na raiz continua abrindo
  o app: a página de vendas manda o app instalado, os links antigos (`#/...`) e a volta da entrada (e-mail, Google,
  Apple) para `/app/`, e `site/sw.js` substitui o service worker antigo da raiz para isso funcionar também sem internet.

## Organização

- `src/calc.ts`: GMD, projeção, arrobas (mesmas fórmulas da planilha de recria/TIP).
- `src/alertas.ts`: avisos do rebanho.
- `src/voz.ts`: reconhecimento de voz e leitura de números, datas, textos e escolhas faladas.
- `src/nutricao.ts` e `src/estoque.ts`: formulação, faixas de referência, estoque.
- `src/validar.ts`: validação de tudo que é gravado.
- `src/financeiro.ts`, `src/sanidade.ts`, `src/simulacao.ts`: dinheiro, saúde do rebanho e Simulação.
- `src/faixas.ts`: faixa adequada de cada nutriente por tipo de fórmula (com as fontes); `src/comparar.ts`: comparação de produtos.
- `src/relatorios.ts` e `src/exportar.ts`: tabelas dos relatórios, Excel e PDF gerados no próprio celular.
- `src/db.ts`: banco local (Dexie/IndexedDB), regras de estoque/trato e cópia de segurança.
- `src/lixeira.ts`: lista, restaura e confere a Lixeira; `src/components/Apagar.tsx`: o "Desfazer" depois de apagar.
- `src/nuvem/`: sincronização, login e equipe (`sinc.ts`, `cliente.ts`) e os testes do servidor.
- `src/balanca.ts`: balança Bluetooth.
- `src/pasto.ts` e `src/pastoGeo.ts`: contas do pasto, ocupação dos piquetes, leitura do NDVI e contorno do piquete; `supabase/functions/ndvi`: busca do satélite.
- `supabase/`: banco (migrações com todas as regras) e funções do servidor (leitura por foto).
- `src/pages/`: telas.
- `src/suporte.ts`: Suporte e ajuda (dúvidas, ponto do vídeo de cada tela, contato); `scripts/videos-suporte`: gravador dos vídeos.
- `src/menu.ts`: todas as funções do Menu (título, ícone, palavras da busca e quem pode ver) e os atalhos do Início; `src/navegacao.ts`: para onde o Voltar e cada aviso levam, aba no endereço e tela nova abrindo do alto.

### Regras para telas novas

- **Todo campo de escrever tem microfone.** Use os componentes de `src/components/ui.tsx` em vez de `<input>`, `<select>` ou `<textarea>` soltos:
  `CampoTexto` (texto; `multilinha` para observações; `formato="email" | "codigo" | "digitos"`), `CampoNumero`, `CampoData`, `CampoEscolha`
  e, quando não houver rótulo visível, `Entrada`, `EntradaData` e `Escolha`. Só caixa de marcar, arquivo e senha (`CampoSenha`: falar a senha em voz alta deixa os outros ouvirem) ficam sem microfone.
  Nas 3 primeiras vezes que a pessoa toca num microfone, aparece a explicação de como falar.
- **Toda tela tem Voltar.** O `Topo` já mostra o botão "Voltar" (só o Início fica sem). Se a tela abrir um formulário dentro dela, ponha também um botão "Cancelar".
- **Toda função tem caminho fácil.** Tela ou ação nova entra em `src/menu.ts` (título, ícone, palavras que a pessoa falaria e quem pode ver); o teste `src/menu.test.ts` falha se uma tela principal do `App.tsx` ficar fora do Menu. Aviso que tem onde resolver leva `para` (o endereço da tela). As abas ficam no endereço (`/lotes/12?aba=saude`, `/financeiro?aba=fixos`, `/simular?aba=comparar`) para um botão abrir direto nelas.
- O teste de ponta a ponta (passo 20) confere as duas regras em todas as telas da lista `telas`: acrescente lá as telas novas.
- **Apagar sempre pela Lixeira.** Numa tela, nunca chame `db.<tabela>.delete()`: use uma função `excluir...`/`desfazer...` de
  `src/db.ts` (ou `excluirRegistro(tabela, id)`), que passa por `naLixeira`, e mostre o Desfazer com `useApagar()`
  (`src/components/Apagar.tsx`). Tudo o que for apagado dentro da mesma `naLixeira` vira um pacote só. Quando é o próprio app
  trocando um registro por outro (não a pessoa apagando), use `trocaDoApp`: não vai para a lixeira. Um teste em
  `src/lixeira.test.ts` recusa `delete()` direto nas telas. Tabela nova: confira em `src/lixeira.ts` o título (`tituloDe`) e se
  alguma referência pode ficar vazia ao restaurar (`PODE_FICAR_SEM`).
