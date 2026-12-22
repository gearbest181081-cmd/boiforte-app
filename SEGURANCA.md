# Segurança do BoiForteApp

Regra do projeto: **o servidor nunca confia no aplicativo**. Tudo que o celular mandar pode ter sido
alterado, então toda regra de acesso, validação e cálculo que importa é feita (de novo) no servidor.

## No celular

Sem a nuvem ligada, os dados ficam só no celular do produtor (IndexedDB) e não saem dele, a não ser
pela cópia de segurança que o próprio produtor gera. Com a nuvem, veja a seção do servidor abaixo.

O que já está protegido:

| Risco | Proteção |
| --- | --- |
| Dado inválido gravado por qualquer tela ou por código | Validação dentro do banco (`src/validar.ts`, ganchos do Dexie): tipos, limites, datas reais, listas, campos obrigatórios. Campos desconhecidos são descartados. |
| Arquivo de cópia adulterado ou corrompido | Limite de tamanho (50 MB) e de linhas, conferência de formato e versão, cada linha passa pela mesma validação, e a restauração é uma transação única: se uma linha falhar, nada é alterado. |
| Texto malicioso (XSS) | A interface usa React, que escapa todo texto. Não há `innerHTML` nem `eval`. Caracteres de controle são removidos na gravação. |
| Código de terceiros | Nenhum script externo é carregado. O app é servido como arquivos estáticos e o service worker só guarda arquivos do próprio site. |
| Estoque e custo inconsistentes | Compra, batida, trato e seus estornos são transações atômicas: ou grava tudo, ou nada. |
| Fórmula maliciosa no Excel exportado | Todo texto vai como texto puro (`inlineStr`), que o Excel não executa; números vão como número. |
| PDF/Excel com dados de terceiros | Os arquivos são gerados no próprio celular, sem enviar nada para servidor; o resumo do WhatsApp só sai se o produtor tocar no botão. |
| Dinheiro e sanidade inconsistentes | Compra, venda/baixa (com volta das cabeças ao desfazer) e aplicação com custo são transações atômicas; valores e datas passam pela validação do banco. |
| Perda de dados | Pedido de armazenamento persistente ao navegador e cópia de segurança em arquivo. |
| Arquivo disfarçado (programa com nome de .pdf, .xml, planilha ou mapa) | O app decide o que o arquivo é pelos primeiros bytes (`src/tipoArquivo.ts`), não pelo nome nem pelo tipo que o celular informa. Programa e página da internet disfarçados são recusados em toda tela que recebe arquivo. |
| PDF malicioso na nota fiscal anexada | Conferido em duas etapas (`src/pdfSeguro.ts`). **Antes de abrir**, pelos bytes: tamanho (até 15 MB), tipo real, arquivo completo, nada grudado depois do fim do PDF, e recusa JavaScript, ações que rodam sozinhas ao abrir (`/OpenAction` que não seja ir para uma página, `/AA`), abrir programa (`/Launch`), arquivo escondido dentro (`/EmbeddedFile`, anexos, programa do Windows), formulário XFA, vídeo/som/Flash, envio de dados (`/SubmitForm`, `/ImportData`), abrir outro arquivo (`/GoToR`, `/GoToE`), inclusive disfarçados com `#xx` no nome ou dentro de objetos compactados (`/ObjStm`, abertos com teto contra "bomba" de 64 MB); compactação incomum nesses objetos é tratada como disfarce. **Depois de aberto**, pelo próprio leitor (pdf.js): anexos, JavaScript do documento, das páginas e das anotações, ação automática, XFA, portfólio, anotação de arquivo ou mídia, e no máximo 60 páginas. O leitor abre sem JavaScript, sem XFA, sem `eval` e sem carregar as fontes do PDF no navegador. O PDF não sai do celular. Testes com PDFs perigosos de mentira em `src/pdfSeguro.test.ts`. |
| XML malicioso na nota | Só XML de texto até 2 MB; recusa `DOCTYPE`/`ENTITY` (que "explodem" o arquivo), script e folha de estilo. A nota é lida por busca de texto, sem interpretador de XML. |
| Foto ou áudio estranho vindo da nuvem | Antes de guardar no celular, o app confere pelos bytes que é JPEG ou um dos áudios que ele mesmo grava; o resto é descartado. Toda foto escolhida pela pessoa é redesenhada pelo app (`src/imagem.ts`; o que estiver escondido nela, inclusive o lugar onde foi tirada, fica para trás). |
| Mensagem técnica na tela | Nenhum erro do navegador, do banco do celular ou de biblioteca aparece cru: tudo passa por `mensagemDeErro` (`src/erros.ts`), que mostra só textos simples em português. Teste em `src/avisosDeErro.test.ts`. |
| Dados de uma conta na mão de outra | Trocou de conta no mesmo celular, apagou todos os dados ou apagou a conta: além do banco, somem a conversa do Consultor, o WhatsApp do dono, o nome, a assinatura guardada e as fotos do satélite (`src/nuvem/rastros.ts`). Toda chave nova do `localStorage` tem que ser classificada ali; o teste `src/nuvem/rastros.test.ts` falha se esquecer. |
| Microfone ligado sem querer | Ao sair da tela a gravação para e o microfone é desligado. |

### Tela de entrada (login)

Com o app ligado ao servidor, ele só abre depois de entrar com e-mail e senha (no primeiro acesso, pelo link de confirmação do e-mail, e então a pessoa cadastra a senha). A sessão fica guardada no aparelho,
então o app abre direto (inclusive sem internet) até a pessoa tocar em "Sair da conta" ou o servidor recusar a sessão.
A tela de entrada protege a **tela**, não os dados: quem protege os dados da nuvem continua sendo o servidor, que confere
a sessão em cada chamada. Os dados guardados no próprio celular não são criptografados.
Se outra conta entrar no mesmo celular, o app não mostra os dados de quem usava antes: pede para apagá-los do celular
ou voltar para a outra conta.

O que o papel não deixa fazer (vaqueiro, consultor) também é recusado no próprio celular, com aviso na hora, e os botões
somem da tela. Isso é só para não perder o que a pessoa digitou: quem decide continua sendo o servidor.

### Dependências

As versões são fixas (sem `^`). Desde 23/11/2026 o app usa `react-router-dom` 7.18.6 e `npm audit --omit=dev` não aponta nada.

## Servidor (Etapa 4: nuvem, sincronização e equipe)

O servidor é um Postgres no Supabase. **O app não grava em nenhuma tabela**: toda gravação passa por funções
do banco (`supabase/migrations/`) que conferem login, fazenda, papel e cada campo, e refazem as contas.
Os testes `src/nuvem/servidor.test.ts` sobem essas mesmas migrações e tentam furar as regras como um app adulterado faria.

| Risco | Proteção no servidor |
| --- | --- |
| Ver ou mexer na fazenda de outra pessoa | Row Level Security em todas as tabelas; o usuário vem sempre da sessão (`auth.uid()`), nunca do app. Referências a registros de outra fazenda são recusadas. |
| App adulterado gravando direto | Permissões de tabela retiradas de `anon` e `authenticated`; só funções específicas podem ser chamadas, e as auxiliares não. |
| Papel burlado (vaqueiro, consultor) | Conferido em cada registro enviado: vaqueiro só grava pesagem, trato, sanidade, animais, movimentos e a contagem de cabeças; consultor só lê. O vaqueiro não recebe as tabelas de dinheiro e, nas tabelas do trato, recebe os preços e custos zerados (preço de ingrediente, custo de estoque, de batida, de trato e o valor das compras) e não recebe o preço da @ nem outras configurações de dinheiro. O custo do trato que ele marca é calculado no servidor; o lançamento de vacina dele vira sempre despesa de sanidade com o valor da aplicação. A tabela de registros não pode ser lida direto pela API, só por `baixar_alteracoes`, que aplica esse filtro. |
| Salário dos funcionários | A tabela de funcionários não vai para o vaqueiro (nem lida direto, nem por `baixar_alteracoes`) e ele não grava nela; consultor só lê. Dono e gerente cadastram, mas só o dono liga um funcionário a uma conta do app, e só a quem já é da equipe (uma conta por funcionário). Ninguém além do dono mexe no próprio cadastro, então ninguém aumenta o próprio salário. Toda gravação fica na auditoria (só o dono lê), com o salário de antes e de depois. Travas em `supabase/migrations/20261123160000_funcionarios.sql`. |
| Dado inválido | As regras de `src/validar.ts` são geradas em SQL (`npm run gerar-sql`, conferido em teste) e validadas no banco: tipo, faixa, data, texto, listas; campos desconhecidos descartados. |
| Dois celulares enviando ao mesmo tempo | Um envio por vez em cada fazenda (trava só da transação, `20261222120000_fila_de_envio.sql`): sem isso, um terceiro celular podia pular para sempre a mudança de quem estava com internet lenta. Teste em `src/nuvem/filaDeEnvio.servidor.test.ts`. |
| Valor de dinheiro adulterado | Venda (bruto e líquido), compra do lote e custo da batida são recalculados no servidor; o app recebe o valor corrigido. |
| Excesso de uso / força bruta | Limites contados no banco: envio 120/min (até 500 itens e 4 MB), fazendas 5/dia, convites 30/dia, tentar código de convite 10/hora, foto 30/dia; até 2 milhões de registros por fazenda. Códigos de convite de 10 caracteres, válidos por 7 dias e de uso único. |
| Fazenda sem dono / exclusão acidental | O último dono não pode sair nem ser rebaixado; apagar a fazenda exige o nome exato. |
| Apagou sem querer (Lixeira) | `enviar_alteracoes` não apaga dados: marca como apagado e guarda o registro, com o pacote do que foi apagado junto (`registros.lixeira`, `20261125020000_lixeira.sql`). Restaurar é gravar de novo o mesmo registro, pelas mesmas regras de sempre (papel, campos, referências que existem e não estão apagadas, contas refeitas, gatilhos do pasto, da área do módulo e dos funcionários) e fica na auditoria como "restaurar". O vaqueiro não restaura lote e, restaurando um trato ou movimento de estoque, fica o custo/valor que o servidor já tinha. `baixar_alteracoes` manda a lixeira a todos da fazenda com o nome de quem apagou, pelo mesmo filtro de antes (o vaqueiro não recebe dinheiro nem as tabelas de dinheiro). Testes em `src/nuvem/lixeira.servidor.test.ts` e `src/nuvem/lixeira.sinc.test.ts`. |
| Rastro | Auditoria de alterações de dinheiro e de exclusões (quem, quando, o quê). |
| Login | E-mail e senha (Supabase Auth). Primeiro acesso e "esqueci a senha" por link (ou código de 6 números) no e-mail, com "Confirm email" ligado. Senha mínima de 8 com letras e números, conferida pelo servidor; tentativas limitadas por IP no Supabase. No banco: conta sem e-mail confirmado não vê nem grava nada, e a senha posta antes da confirmação é apagada quando o dono do e-mail confirma (ninguém "reserva" a conta de outro com uma senha). Trocar senha pelo perfil manda link ao e-mail (celular destravado na mão de outro não troca a senha). Sessão com renovação automática. |
| Posse da fazenda | Fica só na tabela de membros. Apagar a conta de quem criou a fazenda não apaga a fazenda dos outros. |
| Plano e número de pessoas | O plano fica na fazenda e só o servidor muda (`definir_plano`, chave de serviço); o app não tem permissão de alterar a tabela. Básico e Pro: quem assina + 1 pessoa; cada pessoa a mais é paga (até 50 no total). Uma trava no banco (gatilho em `membros`) recusa quem passar do limite, por qualquer caminho, trancando a linha da fazenda antes de contar (dois convites aceitos ao mesmo tempo não passam juntos). Convites em aberto ocupam vaga. Se o plano diminuir, ninguém é apagado: quem passou do limite fica pausado (não baixa, não envia, não usa foto); donos têm prioridade, depois quem entrou antes. |
| Convite vazado | O dono vê os convites ainda não usados e pode cancelar cada um. |
| Leitura por foto | Função no servidor: exige login e ser da fazenda (sem estar pausado), só no plano Pro, confere tipo e tamanho da imagem, e pelos primeiros bytes que é mesmo JPEG, PNG ou WebP do tipo informado (PDF, programa ou página disfarçados de foto são recusados antes de chegar à IA); cotas no banco: 150 por mês por fazenda (contador atômico, recusa não gasta), 30 por pessoa por dia e teto de 300 por dia no sistema todo; chave da IA só no servidor. O CORS só deixa o endereço do app usar a função pelo navegador; não é a proteção principal. A resposta é limpa por faixas plausíveis (peso de um animal até 2.000 kg; peso do lote todo até 200 t, quantidade inteira, e a média só vale se bater com total ÷ quantidade) e o app mostra para a pessoa conferir antes de salvar. A foto não é guardada. |
| BoiForteApp Consultor | Função `consultor` no servidor: exige login e ser da fazenda (sem estar pausado), só no plano Pro; limites no banco (`pode_usar_consultor`): 20 perguntas por pessoa por dia, 600 por fazenda por mês e 3.000 por dia no sistema todo (contadores atômicos, recusa não gasta). Pergunta até 600 letras, resumo da fazenda até 6.000, no máximo 4 trocas anteriores; caracteres de controle tirados. O resumo vai marcado como dados (`<dados_da_fazenda>`, sem dar para fechar a marcação) e as instruções dizem que é informação, não ordem. O vaqueiro não manda preço nem custo no resumo. A resposta volta sem HTML/markdown e com tamanho limitado. Chave da IA só no servidor. Testes em `src/consultor.test.ts` e `src/nuvem/consultor.servidor.test.ts`. |
| Anotações e tarefas (com foto) | O vaqueiro vê e grava anotações, mas só apaga as que ele mesmo fez. Quem anotou e quem resolveu são carimbados no servidor (gatilho em `registros`, nome da pessoa na equipe); o que o app mandar nesses campos é ignorado. Os ids das fotos são conferidos no formato. As fotos ficam no Storage, balde **privado** `anotacoes`, pasta por fazenda (`<fazenda>/<foto>.jpg`), com RLS: só quem é da fazenda (sem estar pausado) vê; dono, gerente e vaqueiro enviam; só JPEG até 1 MB; nome conferido; 300 fotos por pessoa por dia e 5.000 por fazenda; ninguém troca uma foto já enviada; apagar só dono, gerente ou quem enviou. As funções dessas regras ficam no schema `bf_privado` (fora da API). Testes em `src/nuvem/anotacoes.servidor.test.ts`. |
| Pasto: um lote por piquete | Gatilhos em `registros` (`20261124150000_pasto.sql`): lote ou grupo de manejo ativo não entra em piquete que já tem outro, ocupações do mesmo piquete (e do mesmo lote/grupo) não se cruzam no tempo, saída não pode ser antes da entrada; tranca o piquete durante a conferência (dois celulares ao mesmo tempo não passam juntos). O vaqueiro grava entradas e saídas e muda só o piquete e as cabeças do lote; só dono e gerente apagam um registro. Fotos e áudios do pasto usam o mesmo balde privado `anotacoes` (JPEG e áudio webm/ogg/m4a, até 1 MB). Testes em `src/nuvem/pasto.servidor.test.ts`. |
| Pasto: área do módulo | Gatilho em `registros` (`20261124204700_area_modulo.sql`): a soma das áreas dos piquetes de um módulo não passa da área do módulo (folga de 10 m² para arredondamento). Confere piquete novo, que cresceu, que mudou de módulo ou que voltou da lixeira; a área do módulo não fica menor que a soma dos piquetes nem volta a ficar em branco. Diminuir piquete, renomear ou mudar o contorno sempre passa (o gatilho olha a linha que já existe também no `insert ... on conflict`). Uma trava por fazenda durante a conferência (dois celulares ao mesmo tempo não passam juntos, sem risco de um esperar o outro em ordem trocada). Módulo antigo sem área: sem limite até alguém informar. Testes em `src/nuvem/areaModulo.servidor.test.ts`. |
| NDVI do satélite | Só o servidor grava (o gatilho recusa qualquer gravação vinda do app). A função `ndvi` roda agendada (cabeçalho secreto comparado em tempo constante) ou a pedido do dono/gerente (login conferido, papel e limite de 2 por hora no banco). As chaves do Copernicus ficam só nos segredos do servidor. O contorno é conferido (até 500 pontos, latitude/longitude válidas) e cada leitura passa por faixas (-1 a 1) antes e dentro do banco. A **foto do satélite** do piquete (`ndvi` com `foto`) é pedida por quem é da fazenda: o banco (`pedir_foto_satelite`) confere a pessoa e o piquete, limita a 40 fotos por hora e devolve o contorno guardado na nuvem, então a função nunca usa contorno vindo do celular; a resposta só passa se for PNG de até 3 MB. |
| WhatsApp do Dono | Tabela `whatsapp` sem acesso pela API (nem leitura): tudo por funções (`20261201120000_whatsapp.sql`). Só dono e gerente não pausados cadastram e recebem; saiu da equipe, o número sai junto; virou vaqueiro/consultor, para de receber. O número só recebe depois de confirmado com um código de 6 números mandado pelo próprio WhatsApp (sorteio seguro na função, só o hash sha256 fica no banco, vale 10 minutos e 5 tentativas; pedidos de código: 3 por hora e 8 por dia). O resumo é montado no servidor com os registros do banco (nunca com texto vindo do celular). Avisos na hora: das 7h às 20h, até 3 por dia, 2 horas entre eles, o mesmo aviso só depois de 7 dias; até 5 números por fazenda; teste: 3 por dia. Token da Meta só nos segredos do servidor; rodada agendada com cabeçalho secreto comparado em tempo constante. Testes em `src/nuvem/whatsapp.servidor.test.ts`. |
| Painel do administrador | Quem é administrador fica na tabela `administradores`, que só o servidor muda (`definir_administrador`, SQL Editor ou chave de serviço); o app não lê nem grava nela. Toda função do painel (`admin_contas`, `admin_mudar_assinatura`) confere pela sessão, com e-mail confirmado, se quem chama é administrador; o app só pergunta (`sou_administrador`, que responde só sobre a própria conta) para mostrar o botão no Menu e no quadro da conta. A lista traz só o necessário para cobrar e atender (e-mail, nome, datas, assinatura, termos aceitos e, de cada fazenda, nome, papel, plano, equipe e fotos do mês): nada do rebanho, do dinheiro da fazenda nem IP. Mudar a assinatura confere cada campo (situação, plano, 0 a 48 pessoas a mais, valor, datas dentro do normal, contrato só pago e com o preço mês a mês) e usa `definir_assinatura` e `definir_plano`, com o histórico de sempre. Cada abertura da lista e cada mudança ficam em `registro_admin` (quem, quando, conta mexida, antes e depois), sem acesso pela API; limites de 120 listas e 60 mudanças por hora. Testes em `src/nuvem/admin.servidor.test.ts`. |
| Cotações | Gravadas só pela função agendada (cabeçalho secreto comparado em tempo constante, chave de serviço); números fora da faixa plausível são descartados no banco. O app só lê. |
| Página adulterada / scripts de fora | Content-Security-Policy: só scripts do próprio site; conexões só com o próprio site e com o endereço do projeto no Supabase (antes valia qualquer endereço `*.supabase.co`). |
| LGPD | Exportação pela cópia de segurança; "Apagar minha conta" apaga conta e fazendas só da pessoa (de verdade, fora da Lixeira), e apagar a fazenda da nuvem também. Ver `PRIVACIDADE.md`. |

## E-mail de primeiro acesso e convite da equipe

- O e-mail de confirmar e criar a senha (e o de senha nova) sai do Supabase Auth com os modelos de `supabase/templates`.
  Ele **não tem anexo** (o Supabase nem manda anexo nesses e-mails), só o link de confirmação gerado pelo próprio Supabase e o
  código de 6 números. O link só volta para endereços cadastrados em *Authentication › URL Configuration* (Site URL e Redirect URLs);
  qualquer outro endereço pedido pelo app é trocado pelo Site URL. O texto do e-mail diz que ele não tem anexo e que o app nunca pede senha.
  `src/nuvem/emails.test.ts` trava os modelos: um único link (`{{ .ConfirmationURL }}`), nenhum script, formulário, imagem ou endereço
  escrito à mão, e nenhum campo que venha de outra pessoa.
- O código do convite da equipe é sorteado no servidor (10 letras e números, 7 dias, uso único, 10 tentativas por hora) e vai pelo
  WhatsApp do dono, em texto, só com o passo a passo. Nome de fazenda com cara de link não entra na mensagem.
- Para os e-mails não serem imitados por golpistas, o domínio próprio precisa de SPF, DKIM e DMARC (ver CONFIGURAR.md, SMTP próprio).

## Cobrança da assinatura (Asaas)

- **Quem libera é o servidor**, pelo que a Asaas confirmou: o período pago, o Pro (e a IA) e a trava de "só ver e baixar" saem
  do banco (`assinatura_vale`, `plano_efetivo`, `fazenda_liberada`), nunca do que o app diz. O app só trava antes, no celular,
  para a pessoa não perder o que lançou sem internet (`src/bloqueio.ts`); o servidor recusa de novo (gatilho em `registros`).
- **Tabelas da cobrança** (`contratacoes`, `cobrancas`, `cartoes_asaas`, `eventos_asaas`) sem acesso pela API, nem leitura: só a
  função `pagamento` (chave de serviço) grava. O app lê o resumo da própria assinatura por `minha_assinatura` e `minhas_cobrancas`.
- **Cartão:** o número, a validade e o código de segurança vão do celular para a função (HTTPS) e dela para a Asaas, que devolve um
  token que só funciona com a nossa chave. Nada disso é gravado nem escrito nos logs; ficam só o token, os 4 últimos números e a
  bandeira. Campos do cartão sem microfone e com `autocomplete` do próprio celular. Limites: 5 cartões por hora e 10 por dia por
  pessoa, 300 por hora no sistema (contra teste de cartão roubado). O IP vai para a Asaas para a análise contra fraude.
- **Aviso da Asaas (webhook):** só entra com o token no cabeçalho `asaas-access-token`, comparado em tempo constante. O aviso
  não é usado como verdade: a função busca na Asaas o estado atual da cobrança ou da assinatura (aviso repetido, fora de ordem ou
  falso não muda nada) e cada aviso é tratado uma vez só (`eventos_asaas`).
- **Pedidos do app:** só com login e e-mail confirmado, da origem do app (`APP_ORIGIN`), até 6 KB. Valores e preços são
  calculados no servidor (`_shared/cobranca.ts`); o app nunca manda preço. Estorno e contestação cortam o período na hora.
- **Apps de loja:** dentro do app da Play Store e da App Store não aparece preço, forma de pagamento nem convite para pagar
  fora (`src/loja.ts`, `avisoParaLoja`, `situacaoParaLoja`).

## Cópia e violação

- **O que roda no celular sempre pode ser lido.** Todo aplicativo web (e todo app de loja) entrega o código da tela ao aparelho.
  Por isso nada que importa fica só na tela: login, papéis, limites de plano, cobrança, validação e contas de dinheiro são conferidos
  no servidor (seções acima). Copiar a tela não dá acesso aos dados de ninguém nem ao servidor.
- **Código publicado sem o original:** o site publica só o código final, compactado, sem "source map" (o CI falha se aparecer um `.map`),
  com aviso de direitos autorais no topo de cada arquivo.
- **O que aparece ao inspecionar o site (F12):** o código da tela compactado, o endereço do projeto no Supabase e a chave **pública** dele
  (feita para ficar no app; sozinha não lê nem grava nada, `anon` não executa nenhuma função), o e-mail e o WhatsApp do suporte e o nome e
  endereço do responsável (exigidos pelo Decreto 7.962/2013). Nenhum registro no console: o build tira `console.*` e `debugger`.
  `scripts/conferirVazamento.mjs` olha todos os arquivos prontos antes de publicar e **para a publicação** se achar chave secreta, e-mail de
  gente, registro no console ou o código original. Testes em `src/vazamento.test.ts`.
- **Publicação:** no GitHub Actions, só a etapa que publica tem permissão de publicar; a etapa que instala pacotes e roda testes só lê.
- **Licença:** `LICENSE` (todos os direitos reservados, Lei 9.609/1998) e `package.json` com `"license": "UNLICENSED"`.
- **Repositório:** enquanto o repositório no GitHub for público, qualquer pessoa pode ver e baixar o código-fonte e o histórico (a licença
  proíbe usar, mas não impede de ver). Deixar o repositório privado fecha isso daqui para a frente; o GitHub Pages em repositório privado
  exige um plano pago do GitHub (ou outra hospedagem que publique de repositório privado). Nenhuma chave secreta está no repositório nem
  no histórico (conferido em 14/12/2026 e, commit por commit, em 22/12/2026): a chave do Supabase que vai no app é a pública, e o GitHub está com a busca de segredos ligada.

### Pendências conhecidas

- O app ainda é servido no GitHub Pages, cujo endereço (`gearbest181081-cmd.github.io`) é dividido com qualquer outro site Pages da mesma conta: não publique outros sites Pages nesta conta. Com o domínio próprio, servir com cabeçalhos HTTP (CSP com `frame-ancestors 'none'`).
- A versão de sincronização é uma sequência única para todas as fazendas: revela só o volume total de gravações, nenhum conteúdo.
- Os limites de login por e-mail são os do Supabase Auth; para muitos usuários, configure um SMTP próprio (ver `CONFIGURAR.md`).
- O limite do plano conta **pessoas (contas)**, não aparelhos: a mesma conta pode entrar em mais de um celular. O servidor não tem como identificar um aparelho com segurança (quem informa é o próprio celular).
- Quem fica pausado ou é tirado da equipe continua com os dados que já estavam no celular (o app funciona sem internet); só deixa de sincronizar.
- Fotos de anotações: o banco não consegue apagar arquivos do Storage. O app apaga as fotos da fazenda antes de "Apagar minha conta"; se a fazenda for apagada por outro caminho, as fotos ficam órfãs (sem ninguém com acesso) até uma limpeza pela chave de serviço. Foto de anotação apagada por quem não tem permissão de apagar o arquivo (ex.: vaqueiro tirando a foto de outra pessoa) também fica órfã.
- A balança Bluetooth é experimental: o peso entra na tela e a pessoa confere antes de salvar.
- A Lixeira não se esvazia sozinha: o que foi apagado ocupa espaço no servidor até a conta ou a fazenda ser apagada (pedido do Luiz: não apagar nada do banco). No celular, ficam as 3 últimas cópias inteiras.
