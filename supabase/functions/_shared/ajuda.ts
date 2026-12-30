// Ajuda do BoiForteApp: os vídeos passo a passo (com o que cada passo mostra e fala) e as dúvidas mais comuns.
// Sem dependências: é usado pelo app (tela Suporte e ajuda), pelo gravador dos vídeos (scripts/videos-suporte) e pela
// função "consultor" (a IA aprende aqui a ensinar o app e indica o ponto certo do vídeo).
//
// REGRA: mudou uma tela que aparece num vídeo? Ajuste o passo aqui, o roteiro em scripts/videos-suporte/roteiros.ts
// e grave de novo (veja o LEIAME da pasta). O teste src/suporte.test.ts confere que toda dúvida aponta para um passo
// que existe e que todo passo tem o tempo dentro do vídeo gravado.

export interface PassoVideo {
  /** Curto, sem espaço (vai no endereço: ?video=pesar&passo=umaum). */
  id: string;
  /** Nome do passo na lista (o que a pessoa lê para achar o ponto do vídeo). */
  titulo: string;
  /**
   * O que aparece escrito no vídeo e a voz do vídeo fala (src/suporteVoz.ts). Frases curtas, palavras do campo,
   * escritas como se fala ("mais Animal", não "+ Animal"). Mudou a fala: grave o vídeo de novo.
   */
  fala: string;
}

export interface VideoAjuda {
  id: string;
  icone: string;
  titulo: string;
  /** Uma linha: o que a pessoa aprende. */
  resumo: string;
  passos: PassoVideo[];
}

export const VIDEOS_AJUDA: VideoAjuda[] = [
  {
    id: 'comecar', icone: '👋', titulo: 'Primeiros passos no app', resumo: 'Início, menu, procurar uma função, microfone e voltar',
    passos: [
      { id: 'inicio', titulo: 'A tela de Início', fala: 'Esta é a tela de Início. Aqui você vê quantas cabeças tem, os lotes e os avisos do dia.' },
      { id: 'atalhos', titulo: 'Botões grandes do Início', fala: 'Os botões grandes levam direto ao que você mais faz: pesar, vacinar, mudar de piquete e vender.' },
      { id: 'barra', titulo: 'Barra de baixo', fala: 'Embaixo ficam Início, Lotes, Pesar, Trato e Menu. Eles aparecem em todas as telas.' },
      { id: 'menu', titulo: 'Menu com todas as funções', fala: 'Toque em Menu para ver todas as funções do app, separadas por assunto.' },
      { id: 'buscar', titulo: 'Procurar uma função', fala: 'Não sabe onde fica? Escreva o que quer fazer, por exemplo vacina, e toque no que aparecer.' },
      { id: 'microfone', titulo: 'Escrever falando', fala: 'Todo campo tem um microfone verde. Toque nele e fale, em vez de digitar.' },
      { id: 'voltar', titulo: 'Voltar para a tela de antes', fala: 'Para voltar para a tela de antes, toque em Voltar, lá em cima.' },
      { id: 'ajuda', titulo: 'Ajuda em qualquer tela', fala: 'Ficou com dúvida? Toque no ponto de interrogação, lá em cima, e veja o vídeo daquela tela.' },
    ],
  },
  {
    id: 'lote', icone: '🐮', titulo: 'Cadastrar um lote novo', resumo: 'Nome, fase, cabeças, peso de entrada, piquete e a compra do gado',
    passos: [
      { id: 'abrir', titulo: 'Abrir o cadastro', fala: 'No Início, toque em Novo lote.' },
      { id: 'nome', titulo: 'Nome e fase', fala: 'Escreva o nome do lote e escolha a fase: Recria, RIP, TIP ou Confinamento.' },
      { id: 'sexo', titulo: 'Sexo e jeito de pesar', fala: 'Escolha macho ou fêmea. Pelo lote, você pesa a média. Por cabeça, pesa cada brinco.' },
      { id: 'cabecas', titulo: 'Cabeças, data e peso', fala: 'Escreva quantas cabeças entraram, a data de entrada e o peso médio.' },
      { id: 'meta', titulo: 'Peso alvo e meta de ganho', fala: 'O peso alvo e a meta de ganho por dia ajudam o app a prever a data de saída.' },
      { id: 'piquete', titulo: 'Piquete e ração', fala: 'Escolha o piquete onde o lote vai ficar e a ração ou suplemento que ele come.' },
      { id: 'salvar', titulo: 'Salvar o lote', fala: 'Toque em Salvar lote. Pronto: o lote aparece com o peso e a previsão de saída.' },
      { id: 'compra', titulo: 'Lançar a compra do gado', fala: 'Na aba Dinheiro do lote, toque em Lançar compra e escreva o preço, a comissão e o frete.' },
    ],
  },
  {
    id: 'pesar', icone: '⚖️', titulo: 'Pesar o gado', resumo: 'Peso médio, lote todo na balança, um a um, foto da balança e o relatório',
    passos: [
      { id: 'abrir', titulo: 'Abrir a pesagem', fala: 'Toque no botão redondo Pesar, no meio da barra de baixo.' },
      { id: 'lote', titulo: 'Escolher o lote', fala: 'Escolha o lote que vai ser pesado.' },
      { id: 'medio', titulo: 'Peso médio', fala: 'Já sabe a média? Escolha Peso médio e escreva o peso de cada cabeça.' },
      { id: 'todo', titulo: 'Lote todo na balança', fala: 'Pesou todo mundo junto? Escolha Lote todo e escreva o peso total e quantas cabeças subiram.' },
      { id: 'umaum', titulo: 'Um a um', fala: 'Para pesar um por um, escolha Um a um e toque em mais Animal para cada boi. O app faz a média.' },
      { id: 'foto', titulo: 'Peso pela foto da balança', fala: 'Tem foto do visor da balança? Toque em Ler o peso pela foto da balança.' },
      { id: 'salvar', titulo: 'Salvar e ver o ganho (GMD)', fala: 'Toque em Salvar pesagem. O app mostra o ganho por dia, o GMD, e a curva de peso.' },
      { id: 'relatorio', titulo: 'Mandar o relatório', fala: 'Daqui você manda o relatório em PDF, em Excel ou pelo WhatsApp.' },
    ],
  },
  {
    id: 'trato', icone: '🪣', titulo: 'Trato do dia e estoque', resumo: 'Quanto pôr no cocho, marcar o trato, comprar insumo e bater ração',
    passos: [
      { id: 'abrir', titulo: 'Abrir o trato', fala: 'Toque em Trato, na barra de baixo.' },
      { id: 'quanto', titulo: 'Quanto pôr no cocho', fala: 'Cada lote mostra quantos quilos pôr no cocho hoje, pelo peso e pelo número de cabeças.' },
      { id: 'conta', titulo: 'Ver a conta', fala: 'Toque em Como o app chegou nesse número para ver a conta passo a passo.' },
      { id: 'marcar', titulo: 'Marcar o trato dado', fala: 'Deu outra quantidade? Mude o número. Depois marque como fornecido. O estoque baixa sozinho.' },
      { id: 'abertos', titulo: 'Tratos em aberto', fala: 'Esqueceu de marcar algum dia? Abra Tratos em aberto e marque todos de uma vez.' },
      { id: 'estoque', titulo: 'Compra de insumo', fala: 'No Estoque, toque em Compra de insumo. Escolha o produto, os quilos e o valor pago.' },
      { id: 'batida', titulo: 'Bater ração', fala: 'Bateu ração? Toque em Bater com o que tenho e diga quantos quilos. Os insumos baixam sozinhos.' },
    ],
  },
  {
    id: 'racao', icone: '🌽', titulo: 'Montar uma ração ou suplemento', resumo: 'Nova fórmula, ingredientes, proteína, energia, custo e produto pela foto',
    passos: [
      { id: 'abrir', titulo: 'Abrir as fórmulas', fala: 'No Menu, toque em Fórmulas de ração.' },
      { id: 'nova', titulo: 'Nova fórmula', fala: 'Toque em mais Nova fórmula e escreva o nome.' },
      { id: 'tipo', titulo: 'Tipo da ração', fala: 'Escolha o tipo: sal mineral, proteinado, RIP, TIP ou confinamento.' },
      { id: 'ingredientes', titulo: 'Ingredientes e quantidades', fala: 'Ponha cada ingrediente e a quantidade de cada um.' },
      { id: 'resultado', titulo: 'Ver se a ração está boa', fala: 'O app mostra proteína, energia, minerais e o custo do quilo, e avisa quando tem risco.' },
      { id: 'salvar', titulo: 'Salvar e usar no lote', fala: 'Salve a fórmula. Depois, no lote, toque em Editar lote e escolha essa ração.' },
      { id: 'rotulo', titulo: 'Produto novo pela foto', fala: 'Produto novo? No Menu, em Cadastrar produto pela foto, tire foto do rótulo e o app preenche.' },
    ],
  },
  {
    id: 'vacina', icone: '💉', titulo: 'Vacina e remédio', resumo: 'Lançar a aplicação, carência, próxima dose e o calendário do ano',
    passos: [
      { id: 'abrir', titulo: 'Abrir', fala: 'No Início, toque em Vacina ou remédio.' },
      { id: 'lote', titulo: 'Escolher o lote', fala: 'Toque no lote que recebeu a vacina ou o remédio.' },
      { id: 'nova', titulo: 'Nova aplicação', fala: 'Toque em mais Aplicação ou agendamento.' },
      { id: 'preencher', titulo: 'Produto, custo e carência', fala: 'Escolha o tipo, escreva o produto, quanto custou e a carência em dias.' },
      { id: 'repetir', titulo: 'Próxima dose', fala: 'Para o app lembrar da próxima dose, escreva em quantos dias repetir.' },
      { id: 'salvar', titulo: 'Salvar e ver a carência', fala: 'Salve. O lote mostra até quando está em carência e a próxima dose agendada.' },
      { id: 'sanidade', titulo: 'Calendário de vacinas', fala: 'No Menu, em Sanidade, ficam as vacinas marcadas, a carência e os prazos do ano.' },
    ],
  },
  {
    id: 'venda', icone: '💰', titulo: 'Vender ou lançar morte', resumo: 'Preço mínimo, venda por arroba ou por cabeça, valor líquido e morte',
    passos: [
      { id: 'abrir', titulo: 'Abrir e escolher o lote', fala: 'No Início, toque em Venda ou morte e escolha o lote.' },
      { id: 'minimo', titulo: 'Preço mínimo de venda', fala: 'Veja o preço mínimo de venda. Abaixo dele, o lote dá prejuízo.' },
      { id: 'venda', titulo: 'Lançar a venda', fala: 'Toque em Venda ou morte. Escreva as cabeças, o peso médio e o preço da arroba.' },
      { id: 'liquido', titulo: 'Valor líquido', fala: 'O app mostra o valor líquido, já sem comissão e frete, e avisa se ficou abaixo do mínimo.' },
      { id: 'morte', titulo: 'Lançar morte', fala: 'Se o animal morreu, escolha Morte no lugar de Venda e escreva quantas cabeças.' },
      { id: 'salvar', titulo: 'Salvar', fala: 'Toque em Salvar. O lote fica com menos cabeças e o resultado aparece no Dinheiro do lote.' },
    ],
  },
  {
    id: 'pasto', icone: '🌱', titulo: 'Fazenda, piquetes e mudar o gado', resumo: 'Módulos e piquetes, mapa do Google Earth, mudar de piquete e lotação',
    passos: [
      { id: 'fazenda', titulo: 'Fazenda e módulos', fala: 'No Menu, em Fazenda, módulos e piquetes, você cadastra os retiros e os piquetes.' },
      { id: 'piquete', titulo: 'Novo piquete', fala: 'Toque em mais Piquete. Escreva o nome, a área em hectares e o capim.' },
      { id: 'mapa', titulo: 'Mapa do Google Earth', fala: 'Tem o mapa no Google Earth? Toque em Importar mapa do Google Earth e escolha o arquivo.' },
      { id: 'mover', titulo: 'Mudar o gado de piquete', fala: 'Para mudar o gado, toque em Mudar de piquete, no Início.' },
      { id: 'escolher', titulo: 'Lote e piquete novo', fala: 'Escolha o lote, a data e o piquete novo. Só aparecem os piquetes vazios.' },
      { id: 'pasto', titulo: 'Lotação e descanso', fala: 'Em Pasto e piquetes você vê a lotação e quantos dias cada piquete está descansando.' },
    ],
  },
  {
    id: 'dinheiro', icone: '💵', titulo: 'Dinheiro e relatórios', resumo: 'Resultado da fazenda, despesas, custos fixos, relatórios e resumo no WhatsApp',
    passos: [
      { id: 'abrir', titulo: 'Abrir o dinheiro', fala: 'No Menu, toque em Dinheiro da fazenda.' },
      { id: 'resultado', titulo: 'Resultado e lucro', fala: 'Aqui você vê o que entrou, o que saiu e se a fazenda está tendo lucro.' },
      { id: 'lancar', titulo: 'Lançar uma despesa', fala: 'Para lançar luz, diesel ou conserto, toque em mais Lançar despesa ou receita.' },
      { id: 'fixos', titulo: 'Custos fixos do mês', fala: 'O que se repete todo mês, como arrendamento, vai em Custos fixos. O app divide entre os lotes.' },
      { id: 'relatorios', titulo: 'Relatórios em PDF e Excel', fala: 'Em Relatórios você gera PDF ou Excel e manda pelo WhatsApp ou para o contador.' },
      { id: 'whatsapp', titulo: 'Resumo do dia para o dono', fala: 'No WhatsApp do Dono, o resumo do dia vai pronto para mandar.' },
    ],
  },
  {
    id: 'cria', icone: '🐄', titulo: 'Cria: vacas, partos e desmama', resumo: 'Grupo de manejo, cadastrar vaca, lançar parto e fazer a desmama',
    passos: [
      { id: 'abrir', titulo: 'Abrir a Cria', fala: 'No Início, toque em Cria. Lá ficam as vacas, os touros e os bezerros.' },
      { id: 'grupo', titulo: 'Grupo de manejo', fala: 'Primeiro crie um grupo de manejo, como Vacas do retiro, e escolha o piquete.' },
      { id: 'animal', titulo: 'Cadastrar a vaca', fala: 'Toque em mais Animal para lançar cada vaca, com o brinco e a raça.' },
      { id: 'parto', titulo: 'Lançar parto', fala: 'Nasceu bezerro? Toque em Lançar parto, escolha a mãe e o sexo do bezerro.' },
      { id: 'desmama', titulo: 'Desmama', fala: 'Na aba Desmama, os bezerros na idade viram um lote de recria.' },
      { id: 'decisoes', titulo: 'Melhores vacas e descarte', fala: 'Em IPM e Decisões o app mostra as melhores vacas e quais pensar em descartar.' },
    ],
  },
  {
    id: 'lixeira', icone: '🗑️', titulo: 'Apagou sem querer? Cópia e nuvem', resumo: 'Desfazer, Lixeira, cópia de segurança e nuvem',
    passos: [
      { id: 'desfazer', titulo: 'Desfazer na hora', fala: 'Apagou algo sem querer? Logo em seguida aparece o botão Desfazer, embaixo.' },
      { id: 'lixeira', titulo: 'Lixeira', fala: 'Passou o aviso? No Menu, toque em Lixeira e em Trazer de volta.' },
      { id: 'copia', titulo: 'Cópia de segurança', fala: 'No Menu, em Cópia de segurança, toque em Fazer cópia e guarde no seu WhatsApp ou e-mail.' },
      { id: 'nuvem', titulo: 'Nuvem e equipe', fala: 'Com a Nuvem e equipe ligada, tudo fica guardado fora do celular e a equipe usa junto.' },
    ],
  },
];

export interface DuvidaAjuda {
  id: string;
  pergunta: string;
  /** Resposta curta, em passos. */
  resposta: string;
  /** Ponto do vídeo que mostra isso ("pesar.umaum"). */
  video?: string;
  /** Item do Menu (src/menu.ts) para o botão "Fazer agora". */
  menu?: string;
  /** Outras palavras que a pessoa pode falar ou escrever (sem acento). */
  palavras: string;
}

export const DUVIDAS_AJUDA: DuvidaAjuda[] = [
  // ---------- Começar ----------
  { id: 'comecar', pergunta: 'Como começo a usar o app?', video: 'comecar.inicio', menu: 'fazenda',
    resposta: 'Cadastre a fazenda com os módulos e piquetes, depois cadastre os lotes. Para só conhecer, use o exemplo pronto no Menu.',
    palavras: 'comecar inicio primeiro primeira vez usar aprender como funciona tutorial' },
  { id: 'menu', pergunta: 'Onde ficam todas as funções?', video: 'comecar.menu',
    resposta: 'Toque em Menu, no canto de baixo à direita. As funções ficam separadas por assunto: dia a dia, gado e pasto, ração, dinheiro e dados.',
    palavras: 'menu funcoes onde fica achar encontrar lista tudo' },
  { id: 'procurar', pergunta: 'Não acho a função que eu quero. Como procuro?', video: 'comecar.buscar',
    resposta: 'No Menu, escreva ou fale o que quer fazer no campo de cima, como "vacina" ou "salário". O app mostra onde fica.',
    palavras: 'procurar buscar busca achar nao acho sumiu onde esta' },
  { id: 'microfone', pergunta: 'Como escrevo falando, sem digitar?', video: 'comecar.microfone', menu: 'voz',
    resposta: 'Toque no microfone verde ao lado do campo, espere ficar vermelho e fale. Números: "trezentos e vinte". Datas: "hoje", "ontem". Em muitos celulares a voz precisa de internet.',
    palavras: 'microfone voz falar audio ditar escrever digitar teclado' },
  { id: 'voltar', pergunta: 'Como volto para a tela de antes?', video: 'comecar.voltar',
    resposta: 'Toque em Voltar, no canto de cima à esquerda. Para ir ao começo, toque em Início, na barra de baixo.',
    palavras: 'voltar tela anterior sair perdido' },
  { id: 'ajudaTela', pergunta: 'Como vejo a ajuda da tela em que estou?', video: 'comecar.ajuda',
    resposta: 'Toque no ponto de interrogação (?) lá em cima. Abre o vídeo no ponto que explica aquela tela.',
    palavras: 'ajuda tela interrogacao duvida video explicar' },
  { id: 'instalar', pergunta: 'Como ponho o app na tela do celular?', menu: 'instalar',
    resposta: 'No Android, abra o app no Chrome e toque em Instalar. No iPhone, abra no Safari, toque em Compartilhar e em "Adicionar à Tela de Início". O passo a passo está no Menu, em Instalar no celular.',
    palavras: 'instalar baixar icone tela inicial atalho iphone android aplicativo' },
  { id: 'semInternet', pergunta: 'O app funciona sem internet?', menu: 'nuvem',
    resposta: 'Sim. Tudo o que você lança fica guardado no celular e funciona no meio do pasto. Com a nuvem ligada, os dados sobem sozinhos quando o celular pega sinal.',
    palavras: 'internet sinal offline sem rede pasto funciona' },
  { id: 'exemplo', pergunta: 'Dá para treinar antes, com um exemplo?', menu: 'exemplo',
    resposta: 'Sim. No Menu, em Ver um exemplo pronto, o app carrega uma fazenda de exemplo com lotes, pesagens e ração para você mexer à vontade.',
    palavras: 'exemplo treinar testar conhecer demonstracao' },

  // ---------- Lotes ----------
  { id: 'novoLote', pergunta: 'Como cadastro um lote novo?', video: 'lote.abrir', menu: 'novoLote',
    resposta: 'No Início, toque em Novo lote. Escreva o nome, a fase, as cabeças, a data e o peso de entrada, e toque em Salvar lote.',
    palavras: 'cadastrar lote novo criar gado chegou entrada' },
  { id: 'fase', pergunta: 'Qual fase escolho: Recria, RIP, TIP ou Confinamento?', video: 'lote.nome',
    resposta: 'Recria: gado a pasto crescendo. RIP: recria intensiva a pasto, com suplemento. TIP: terminação intensiva a pasto. Confinamento: gado no cocho. Depois dá para passar o lote de uma fase para outra.',
    palavras: 'fase recria rip tip confinamento terminacao engorda qual escolher diferenca' },
  { id: 'pelaMedia', pergunta: 'Peso o lote pela média ou por cabeça (brinco)?', video: 'lote.sexo',
    resposta: 'Pelo lote: você pesa a média do grupo. Por cabeça: cada animal tem brinco e o app mostra o ganho de cada um. Escolha no cadastro do lote.',
    palavras: 'brinco por cabeca individual media pelo lote controle' },
  { id: 'compraGado', pergunta: 'Como lanço a compra do gado?', video: 'lote.compra', menu: 'compraLote',
    resposta: 'Abra o lote, toque na aba Dinheiro e em Lançar compra. Escreva o preço por cabeça, a comissão, o frete e a GTA. Também dá para ler a nota fiscal em PDF no Novo lote.',
    palavras: 'compra comprei gado preco comissao frete nota fiscal gta' },
  { id: 'acrescentar', pergunta: 'Chegou mais gado. Como junto num lote que já existe?', menu: 'entradaAnimais',
    resposta: 'No Menu, toque em Acrescentar animais ao lote, escolha o lote e escreva as cabeças, o peso e a compra dos novos. O app separa os gastos de antes e de depois.',
    palavras: 'acrescentar juntar mais animais chegou reforco aumentar lote' },
  { id: 'mudarFase', pergunta: 'Como passo o lote da RIP para a TIP?', menu: 'fase',
    resposta: 'No Menu, procure "fase" e toque em Passar lote para outra fase. Escolha o lote e a fase nova. O app guarda quanto custou cada fase.',
    palavras: 'passar fase mudar rip tip confinamento terminacao' },

  // ---------- Pesagem ----------
  { id: 'pesar', pergunta: 'Como peso o gado?', video: 'pesar.abrir', menu: 'pesar',
    resposta: 'Toque em Pesar, no meio da barra de baixo. Escolha o lote, o jeito que pesou e escreva o peso. Toque em Salvar pesagem.',
    palavras: 'pesar pesagem peso balanca lancar peso' },
  { id: 'loteTodo', pergunta: 'Pesei o lote todo junto na balança. Como lanço?', video: 'pesar.todo', menu: 'pesar',
    resposta: 'Na pesagem, escolha Lote todo. Escreva o peso total da balança e quantas cabeças subiram. O app divide e acha o peso de cada uma.',
    palavras: 'lote todo junto balanca peso total dividir' },
  { id: 'umAUm', pergunta: 'Como peso um por um ou por brinco?', video: 'pesar.umaum', menu: 'pesar',
    resposta: 'Na pesagem, escolha Um a um e toque em + Animal para cada boi. No lote por cabeça, escreva o brinco e o peso de cada animal.',
    palavras: 'um a um cada boi brinco individual animal por animal' },
  { id: 'gmd', pergunta: 'O que é GMD?', video: 'pesar.salvar',
    resposta: 'GMD é o ganho médio diário: quantos quilos o boi ganhou por dia entre uma pesagem e outra. O app mostra o GMD depois de cada pesagem e avisa quando fica abaixo da meta.',
    palavras: 'gmd ganho medio diario ganho por dia engorda quanto ganhou' },
  { id: 'fotoBalanca', pergunta: 'Dá para ler o peso pela foto da balança?', video: 'pesar.foto', menu: 'pesar',
    resposta: 'Sim, no plano Pro com a nuvem ligada. Na pesagem, toque em Ler o peso pela foto da balança e tire a foto do visor.',
    palavras: 'foto balanca visor camera ler peso' },
  { id: 'relatorioPesagem', pergunta: 'Como mando o relatório da pesagem no WhatsApp?', video: 'pesar.relatorio', menu: 'relatorioPesagem',
    resposta: 'Logo depois de salvar a pesagem aparecem os botões de PDF, Excel e WhatsApp. Também fica no Menu, em Relatório de pesagem.',
    palavras: 'relatorio pesagem pdf excel whatsapp mandar enviar' },

  // ---------- Trato e estoque ----------
  { id: 'quantoTrato', pergunta: 'Quanto de ração ponho no cocho?', video: 'trato.quanto', menu: 'trato',
    resposta: 'Toque em Trato, na barra de baixo. Cada lote mostra os quilos de hoje, calculados pelo peso, pelo consumo da fórmula e pelas cabeças.',
    palavras: 'quanto racao cocho trato quilos kg dar por dia' },
  { id: 'marcarTrato', pergunta: 'Como marco que o trato foi dado?', video: 'trato.marcar', menu: 'trato',
    resposta: 'No Trato, confira os quilos (mude se deu outra quantidade) e marque como fornecido. O estoque baixa sozinho.',
    palavras: 'marcar trato dado fornecido feito tratei' },
  { id: 'tratoAberto', pergunta: 'Esqueci de marcar o trato. E agora?', video: 'trato.abertos', menu: 'tratoAberto',
    resposta: 'No Trato, abra Tratos em aberto. Aparecem os dias sem marcar e você marca todos de uma vez.',
    palavras: 'esqueci marcar trato atrasado aberto dias passados' },
  { id: 'compraInsumo', pergunta: 'Como lanço a compra de milho, sal ou ração?', video: 'trato.estoque', menu: 'estoque',
    resposta: 'No Menu, abra Estoque e toque em Compra de insumo. Escolha o produto, escreva os quilos e o valor pago.',
    palavras: 'compra insumo milho sal racao soja estoque comprei saco' },
  { id: 'batida', pergunta: 'Como lanço a ração que eu bati?', video: 'trato.batida', menu: 'estoque',
    resposta: 'No Estoque, toque em Bater com o que tenho, escolha a fórmula e escreva quantos quilos bateu. O app tira os insumos e põe a ração pronta no estoque.',
    palavras: 'bater batida misturar mistura racao pronta fabricar' },

  // ---------- Fórmulas ----------
  { id: 'formula', pergunta: 'Como monto uma ração ou suplemento?', video: 'racao.nova', menu: 'nutricao',
    resposta: 'No Menu, abra Fórmulas de ração e toque em + Nova fórmula. Escolha o tipo, ponha os ingredientes e as quantidades e salve.',
    palavras: 'formula racao dieta suplemento proteinado montar fazer mistura' },
  { id: 'formulaBoa', pergunta: 'Como sei se a ração está boa?', video: 'racao.resultado', menu: 'nutricao',
    resposta: 'Ao montar a fórmula, o app mostra proteína (PB), energia (NDT), minerais e o custo do quilo, compara com a faixa certa para o tipo e avisa os riscos, como excesso de ureia. Confirme com seu técnico.',
    palavras: 'racao boa proteina energia pb ndt ureia risco faixa' },
  { id: 'formulaNoLote', pergunta: 'Como ponho a ração no lote?', video: 'racao.salvar', menu: 'lotes',
    resposta: 'Abra o lote, toque em Editar lote e escolha a fórmula no campo da ração. A partir daí o Trato calcula os quilos desse lote.',
    palavras: 'racao no lote dieta escolher formula lote editar' },
  { id: 'rotulo', pergunta: 'Como cadastro um produto pela foto do rótulo?', video: 'racao.rotulo', menu: 'rotulo',
    resposta: 'No Menu, toque em Cadastrar produto pela foto e tire a foto da tabela do rótulo. O app preenche proteína, energia e minerais (plano Pro, com a nuvem).',
    palavras: 'foto rotulo produto ingrediente nucleo tabela cadastrar' },
  { id: 'comparar', pergunta: 'Qual suplemento vale mais a pena?', menu: 'comparar',
    resposta: 'No Menu, abra Comparar dois produtos. Ponha os produtos e o preço: o app mostra o custo da arroba produzida de cada um.',
    palavras: 'comparar suplemento produto melhor preco vale a pena' },

  // ---------- Saúde ----------
  { id: 'vacina', pergunta: 'Como lanço uma vacina ou remédio?', video: 'vacina.abrir', menu: 'vacina',
    resposta: 'No Início, toque em Vacina ou remédio, escolha o lote e toque em + Aplicação ou agendamento. Escreva o produto, o custo e a carência e salve.',
    palavras: 'vacina remedio vermifugo carrapato aplicar lancar injecao' },
  { id: 'proximaDose', pergunta: 'O app me lembra da próxima dose?', video: 'vacina.repetir', menu: 'sanidade',
    resposta: 'Sim. Ao lançar a vacina, escreva em quantos dias repetir. A próxima dose fica agendada e aparece nos avisos do Início.',
    palavras: 'proxima dose lembrar reforco agendar lembrete' },
  { id: 'carencia', pergunta: 'O que é carência e onde vejo?', video: 'vacina.salvar', menu: 'sanidade',
    resposta: 'Carência é o tempo que o animal não pode ir para o abate depois do remédio. O lote mostra até quando está em carência, e o app avisa se a saída prevista cai dentro dela.',
    palavras: 'carencia abate remedio prazo frigorifico' },

  // ---------- Venda ----------
  { id: 'vender', pergunta: 'Como lanço uma venda?', video: 'venda.venda', menu: 'venda',
    resposta: 'No Início, toque em Venda ou morte e escolha o lote. Escreva as cabeças, o peso médio e o preço da arroba (ou por cabeça) e salve.',
    palavras: 'vender venda vendi lancar frigorifico boi gordo gado bois vacas embarque' },
  { id: 'vendaNota', pergunta: 'Dá para lançar a venda pela nota fiscal?', video: 'venda.venda', menu: 'venda',
    resposta: 'Sim. Em Venda ou morte, escolha o lote e toque em Importar Nota de Venda. Anexe o PDF, o XML ou a foto da nota. O app preenche cabeças, preço, arrobas, comprador e Funrural para você conferir e salvar.',
    palavras: 'nota fiscal venda nf xml pdf foto frigorifico romaneio funrural senar comprador importar arroba' },
  { id: 'morte', pergunta: 'Como lanço um animal que morreu?', video: 'venda.morte', menu: 'venda',
    resposta: 'No Início, toque em Venda ou morte, escolha o lote, marque Morte e escreva quantas cabeças. O lote fica com menos cabeças.',
    palavras: 'morte morreu morreram baixa perda animal morto' },
  { id: 'precoMinimo', pergunta: 'Qual o preço mínimo para vender sem prejuízo?', video: 'venda.minimo', menu: 'lotes',
    resposta: 'Abra o lote. No Resumo e no Dinheiro aparece o Preço mínimo de venda, por arroba e por cabeça. Ele soma a compra, os gastos e a comissão.',
    palavras: 'preco minimo prejuizo lucro vender quanto pedir arroba' },

  // ---------- Pasto ----------
  { id: 'fazenda', pergunta: 'Como cadastro a fazenda, os módulos e os piquetes?', video: 'pasto.fazenda', menu: 'fazenda',
    resposta: 'No Menu, abra Fazenda, módulos e piquetes. Cadastre o módulo (retiro) com a área e depois cada piquete com a área e o capim.',
    palavras: 'fazenda modulo retiro piquete cadastrar area hectare' },
  { id: 'googleEarth', pergunta: 'Como trago o mapa do Google Earth?', video: 'pasto.mapa', menu: 'fazenda',
    resposta: 'Em Fazenda, módulos e piquetes, toque em Importar mapa do Google Earth e escolha o arquivo KML ou KMZ. Os piquetes entram com a área.',
    palavras: 'google earth mapa kml kmz importar desenho' },
  { id: 'moverGado', pergunta: 'Como mudo o gado de piquete?', video: 'pasto.mover', menu: 'mover',
    resposta: 'No Início, toque em Mudar de piquete. Escolha o lote, a data e o piquete novo (só aparecem os vazios) e salve.',
    palavras: 'mudar trocar piquete mover gado rodar pasto' },
  { id: 'satelite', pergunta: 'Como vejo o pasto pelo satélite?', menu: 'pastoMapa',
    resposta: 'No Menu, abra Pasto no mapa. Cada piquete aparece com o verde do capim visto pelo satélite e o app sugere qual piquete usar agora. Precisa da nuvem ligada.',
    palavras: 'satelite ndvi mapa verde capim pasto' },
  { id: 'lotacao', pergunta: 'Como vejo a lotação e o descanso dos piquetes?', video: 'pasto.pasto', menu: 'pasto',
    resposta: 'No Menu, abra Pasto e piquetes. Aparece a lotação (UA por hectare) e quantos dias cada piquete está descansando.',
    palavras: 'lotacao ua hectare descanso piquete capim' },

  // ---------- Dinheiro ----------
  { id: 'despesa', pergunta: 'Como lanço uma despesa, como luz ou diesel?', video: 'dinheiro.lancar', menu: 'lancar',
    resposta: 'No Menu, toque em Lançar despesa ou receita. Escreva o valor, a data e do que foi. Pode ligar a um lote ou deixar para a fazenda toda.',
    palavras: 'despesa gasto conta luz diesel combustivel conserto lancar pagar' },
  { id: 'lucro', pergunta: 'Onde vejo se estou tendo lucro?', video: 'dinheiro.resultado', menu: 'financeiro',
    resposta: 'No Menu, abra Dinheiro da fazenda. O Resumo mostra o que entrou, o que saiu e o resultado do mês, do ano ou da safra. Cada lote também tem o resultado na aba Dinheiro.',
    palavras: 'lucro prejuizo resultado dinheiro ganhei perdi caixa' },
  { id: 'fixos', pergunta: 'Onde lanço o arrendamento e outros gastos de todo mês?', video: 'dinheiro.fixos', menu: 'fixos',
    resposta: 'No Menu, abra Custos fixos do mês e cadastre o nome e o valor. O app divide esse custo entre os lotes pelas cabeças.',
    palavras: 'custo fixo arrendamento aluguel mensal todo mes' },
  { id: 'relatorios', pergunta: 'Como gero relatório em PDF ou Excel?', video: 'dinheiro.relatorios', menu: 'relatorios',
    resposta: 'No Menu, abra Relatórios. Escolha o relatório e toque em PDF ou Excel. Dá para mandar pelo WhatsApp ou imprimir.',
    palavras: 'relatorio pdf excel planilha imprimir contador' },
  { id: 'resumoDono', pergunta: 'Como mando o resumo do dia para o dono?', video: 'dinheiro.whatsapp', menu: 'whatsapp',
    resposta: 'No Menu, abra WhatsApp do Dono. O resumo do dia já vem pronto: toque em Mandar para o dono, ou gere o PDF.',
    palavras: 'resumo dono whatsapp dia mandar enviar relatorio' },

  // ---------- Cria ----------
  { id: 'criaVaca', pergunta: 'Como cadastro as vacas da cria?', video: 'cria.animal', menu: 'cria',
    resposta: 'No Menu, abra Cria. Crie um grupo de manejo (ex.: Vacas do retiro) e toque em + Animal para lançar uma vaca com o brinco. Para lançar muitas, abra o grupo e toque em + Vários animais de uma vez: diga quantas são e o primeiro brinco.',
    palavras: 'vaca matriz cadastrar cria touro novilha varios lote muitos de uma vez' },
  { id: 'parto', pergunta: 'Como lanço um parto?', video: 'cria.parto', menu: 'cria',
    resposta: 'Na Cria, toque em Lançar parto, escolha a vaca, o sexo e o brinco do bezerro, e salve. O bezerro fica ligado à mãe.',
    palavras: 'parto pariu nasceu bezerro bezerra nascimento' },
  { id: 'desmama', pergunta: 'Como faço a desmama?', video: 'cria.desmama', menu: 'cria',
    resposta: 'Na Cria, abra a aba Desmama, escolha os bezerros e a data. Eles viram um lote de recria com o peso médio.',
    palavras: 'desmama desmamar bezerro desmame' },

  // ---------- Dados e equipe ----------
  { id: 'apagouSemQuerer', pergunta: 'Apaguei uma coisa sem querer. Como recupero?', video: 'lixeira.lixeira', menu: 'lixeira',
    resposta: 'Logo depois de apagar, toque em Desfazer no aviso de baixo. Se passou, no Menu abra Lixeira e toque em Trazer de volta.',
    palavras: 'apaguei apagar sem querer recuperar voltar lixeira sumiu desfazer' },
  { id: 'copia', pergunta: 'Como faço cópia de segurança?', video: 'lixeira.copia', menu: 'copia',
    resposta: 'No Menu, em Cópia de segurança, toque em Fazer cópia e guarde o arquivo no seu WhatsApp ou e-mail. Com a nuvem ligada, os dados já ficam guardados fora do celular.',
    palavras: 'copia backup seguranca salvar guardar arquivo' },
  { id: 'trocarCelular', pergunta: 'Troquei de celular. Como passo os dados?', video: 'lixeira.nuvem', menu: 'nuvem',
    resposta: 'Com a nuvem: entre com o mesmo e-mail e senha no celular novo e os dados descem sozinhos. Sem a nuvem: faça a cópia no celular velho e, no novo, toque em Restaurar cópia.',
    palavras: 'trocar celular novo passar dados perdi celular quebrou' },
  { id: 'equipe', pergunta: 'Como chamo meu funcionário para usar o app?', menu: 'nuvem',
    resposta: 'Com a nuvem ligada, abra Nuvem e equipe (ou a ficha do funcionário em Funcionários) e gere o convite. Escolha o papel: gerente, vaqueiro (não vê dinheiro) ou consultor (só olha).',
    palavras: 'funcionario equipe convite chamar vaqueiro gerente acesso codigo' },
  { id: 'senha', pergunta: 'Como troco minha senha?', menu: 'conta',
    resposta: 'Toque na sua letra no canto de cima e em Trocar a senha. Vai um link para o seu e-mail; abra no celular e crie a senha nova.',
    palavras: 'senha trocar esqueci entrar login conta email' },
  { id: 'consultor', pergunta: 'O app tem inteligência artificial para tirar dúvida?', menu: 'consultor',
    resposta: 'Sim, o BoiForteApp Consultor (plano Pro, com internet). Fale a dúvida sobre o gado, o pasto, a ração ou o app, e ele responde e lê em voz alta.',
    palavras: 'ia inteligencia artificial consultor robo perguntar' },
];

/** "pesar.umaum" → { video: 'pesar', passo: 'umaum' }. */
export function separarCodigo(codigo: string): { video: string; passo: string } | null {
  const m = /^([a-z]+)\.([a-z]+)$/.exec(codigo);
  return m ? { video: m[1], passo: m[2] } : null;
}

/** Todos os códigos de passo que existem ("comecar.inicio", "pesar.umaum"…). */
export function codigosDosPassos(): string[] {
  return VIDEOS_AJUDA.flatMap((v) => v.passos.map((p) => `${v.id}.${p.id}`));
}

/** Manual curto do app para a IA ensinar a usar e indicar o vídeo certo. */
export function manualParaIA(): string {
  const videos = VIDEOS_AJUDA.map((v) => `- ${v.titulo}: ${v.passos.map((p) => `${v.id}.${p.id} (${p.titulo})`).join('; ')}`);
  const duvidas = DUVIDAS_AJUDA.map((d) => `- ${d.pergunta} ${d.resposta}${d.video ? ` [vídeo ${d.video}]` : ''}`);
  return [
    'Como usar o app BoiForteApp (use isto para ensinar o caminho na tela, com as palavras dos botões):',
    ...duvidas,
    '',
    'Vídeos passo a passo do app (código do passo e o que ele mostra):',
    ...videos,
    '',
    'Quando a pergunta for sobre como usar o app e um passo de vídeo acima mostrar isso, termine a resposta com uma linha só assim: VIDEO: codigo (ex.: VIDEO: pesar.umaum). Use só códigos da lista. No máximo um vídeo.',
    'Se a pessoa precisar falar com uma pessoa do suporte, diga para tocar em Suporte e ajuda, no Menu, e escolher WhatsApp ou e-mail.',
  ].join('\n');
}

/**
 * Tira a linha "VIDEO: codigo" do fim da resposta da IA. Só aceita código que existe (a IA pode inventar):
 * código desconhecido some e a resposta fica só com o texto.
 */
export function separarVideoDaResposta(resposta: string): { texto: string; video: string | null } {
  const validos = new Set(codigosDosPassos());
  let video: string | null = null;
  const linhas = resposta.split('\n').filter((ln) => {
    const m = /^\s*v[ií]deo\s*:\s*\[?([a-z]+\.[a-z]+)\]?\s*\.?\s*$/i.exec(ln);
    if (!m) return true;
    const c = m[1].toLowerCase();
    if (!video && validos.has(c)) video = c;
    return false;
  });
  return { texto: linhas.join('\n').trim(), video };
}
