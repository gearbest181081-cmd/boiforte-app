# Como ligar a nuvem do BoiForteApp

Sem estes passos o app funciona normalmente, só que sem nuvem (cada celular sozinho).
Leva uns 30 minutos. Você só faz uma vez.

## 1. Criar o projeto no Supabase

1. Crie uma conta em https://supabase.com e um projeto novo.
   - Região: **South America (São Paulo)**.
   - Guarde a senha do banco em lugar seguro.
2. Em *Project Settings › API*, copie:
   - **Project URL** (algo como `https://abcd.supabase.co`)
   - **anon public key** (pode ficar no app; as regras do servidor protegem tudo)
   - **service_role key** (SECRETA: nunca coloque no app nem no GitHub)

## 2. Criar o banco (regras de segurança)

No *SQL Editor* do Supabase, rode **na ordem** o conteúdo de cada arquivo de `supabase/migrations/`:
`20261119000001_boiforte.sql`, `20261119000002_esquemas.sql`, `20261119000003_foto_cotacoes.sql`.

(Ou, com o Supabase CLI: `supabase link` e `supabase db push`.)

### Anotações e tarefas (fotos no Storage)

A migração `20261123170000_anotacoes.sql` cria o balde **privado** `anotacoes` no Storage, as regras de quem vê,
envia e apaga as fotos, e o carimbo de quem anotou/resolveu. Rode-a no *SQL Editor* depois das anteriores (ela já traz as regras
de validação atualizadas, com a tabela `anotacoes`). Para conferir:

```sql
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'anotacoes';  -- public = false
select policyname, cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'bf_anotacoes%';
```

As fotos são diminuídas no celular (lado maior 1280 px, uns 100 a 300 KB). Limite de 5.000 fotos por fazenda
(cerca de 1 GB no pior caso); para mudar, troque o número numa migração nova.

### Plano de cada fazenda (Básico / Pro)

Fazenda nova começa no **Básico**. Os dois planos incluem quem assina + 1 pessoa; cada pessoa a mais é paga (`usuarios_extras`). As fazendas que já existiam quando a migração
`20261123140000_planos_usuarios.sql` rodou viraram **Pro** com vaga para todos que já estavam nelas.
Enquanto não há cobrança automática, mude o plano no *SQL Editor*:

```sql
-- ver as fazendas
select id, nome, plano, usuarios_extras from public.fazendas order by nome;
-- Pro com 2 pessoas extras (4 no total). Básico sem extra: 'basico', 0
select public.definir_plano('<id da fazenda>', 'pro', 2);
```

A leitura por foto é só do Pro: 150 por mês por fazenda (volta no dia 1º, horário de Brasília).
Para vender um pacote extra, aumente a cota do mês daquela fazenda:

```sql
select public.definir_cota_foto('<id da fazenda>', 250); -- 150 do plano + 100 do pacote
```

Existe também um teto de 300 leituras por dia no sistema todo (proteção de custo). Com muitas fazendas
no Pro, aumente esse número numa migração nova.

Se o plano diminuir, quem passar do limite fica pausado (ninguém é apagado) até o dono tirar alguém
ou o plano aumentar.

## 3. Entrada com e-mail e senha

Como funciona no app: no **primeiro acesso** a pessoa digita o e-mail, recebe um link de confirmação, toca nele
e cadastra a senha. Nas próximas vezes entra com **e-mail e senha**. Se esquecer, toca em "Esqueci minha senha",
recebe outro link e cadastra uma senha nova. Quem já usava o app pelo link do e-mail cria a senha na próxima vez que abrir com internet.

Rode a migração `20261124120000_login_senha.sql` no *SQL Editor* (depois das anteriores). Ela libera contas com senha
**só depois que o e-mail é confirmado**, apaga a senha que alguém tenha posto antes da confirmação (assim ninguém
"reserva" a conta de outro com uma senha) e cria a função `tenho_senha`. Ela também apaga senhas antigas (até hoje o
app nunca cadastrou senha, então nada de bom se perde).

No painel do Supabase, em *Authentication*:
- *Sign In / Providers › Email*: ligado, **"Confirm email" LIGADO**, "Secure email change" ligado,
  validade do link/código (*Email OTP Expiration*) 3600 s, 6 dígitos.
  Não desligue o "Confirm email": sem ele, qualquer pessoa cria pela API uma conta com senha usando o e-mail de outra.
- *Sign In / Providers › Email › Password*: **mínimo 8** caracteres e exigência **"Letters and digits"** (letras e números).
  Se o plano do Supabase tiver, ligue também *"Prevent use of leaked passwords"*.
- *Rate Limits*: deixe os limites de login (sign-ins/sign-ups e verificações) em 30 a cada 5 minutos por IP.
  Isso trava quem tenta adivinhar senhas.
- *Emails › Templates* (só dá para editar com SMTP próprio, ver abaixo):
  - *Confirm signup* e *Magic Link*: assunto "Confirme seu e-mail no BoiForteApp", corpo de `supabase/templates/confirmar.html`.
  - *Reset Password*: assunto "Criar senha nova no BoiForteApp", corpo de `supabase/templates/nova-senha.html`.
  Sem SMTP próprio, os e-mails chegam com o texto padrão do Supabase (em inglês), mas o link funciona igual.
- *URL Configuration*: *Site URL* = endereço do site (ex.: `https://SEU-USUARIO.github.io/boiforte-app/`) e em
  *Redirect URLs* o mesmo endereço com `**` no fim (isso cobre o app, que abre em `/app/`).
  Com o domínio próprio: *Site URL* `https://boiforteapp.com.br/` e *Redirect URLs* `https://boiforteapp.com.br/**`.
- **SMTP próprio** (*Project Settings › Auth › SMTP*, ex.: Resend com o domínio do BoiForteApp): sem ele o Supabase só
  manda e-mail para quem é da equipe da conta do Supabase e poucos por hora. Para clientes e funcionários receberem o
  link de primeiro acesso, o SMTP próprio é obrigatório.

## 3b. Entrar com Google e Apple

Na tela de entrada, **Continuar com o Google** e **Continuar com a Apple** ficam em cima; e-mail e senha ficam embaixo, num botão.
O botão só aparece depois que o provedor é ligado no Supabase (o app pergunta ao servidor). Enquanto nenhum estiver ligado, a tela mostra
o e-mail e a senha como antes. Não precisa de migração: o Google/Apple confirmam o e-mail, e a regra da `20261124120000_login_senha.sql`
continua valendo (se alguém tinha posto senha numa conta com o seu e-mail antes da confirmação, essa senha é apagada quando você entra pelo Google).
Quem entra pelo Google/Apple não precisa criar senha.

Endereço de volta (vai nos dois): `https://uwrrrwzqdptfyxfeazwt.supabase.co/auth/v1/callback`

### Google (grátis)
1. Entre em https://console.cloud.google.com com a sua conta Google e crie um projeto "BoiForteApp".
2. *APIs e serviços › Tela de consentimento OAuth* (ou *Google Auth Platform*): tipo **Externo**, nome **BoiForteApp**, seu e-mail de suporte.
   Escopos: só `email`, `profile` e `openid` (não pedem verificação do Google). Depois toque em **Publicar app** (sai de "Teste"; senão só entram os e-mails de teste).
3. *Credenciais › Criar credenciais › ID do cliente OAuth*: tipo **Aplicativo da Web**.
   - Origens JavaScript autorizadas: `https://gearbest181081-cmd.github.io`
   - URIs de redirecionamento autorizados: o endereço de volta acima.
   Copie o **ID do cliente** e a **Chave secreta do cliente**.
4. No Supabase: *Authentication › Sign In / Providers › Google*: ligue, cole o ID e a chave, salve.

### Apple (precisa da conta Apple Developer, US$ 99 por ano; a mesma que será usada para pôr o app na App Store)
1. Em https://developer.apple.com/account › *Certificates, Identifiers & Profiles*:
   - *Identifiers* › **App ID** novo com "Sign in with Apple" ligado.
   - *Identifiers* › **Services ID** novo (ex.: `app.boiforte.entrar`), ligue "Sign in with Apple", em *Configure* escolha o App ID acima,
     *Domains* `uwrrrwzqdptfyxfeazwt.supabase.co` e *Return URLs* o endereço de volta acima.
   - *Keys* › chave nova com "Sign in with Apple"; baixe o arquivo `.p8` (só baixa uma vez) e anote o **Key ID** e o **Team ID**.
2. No Supabase: *Authentication › Sign In / Providers › Apple*: ligue; em *Client IDs* ponha o Services ID; gere o *Secret Key* com o
   arquivo `.p8`, o Key ID e o Team ID (o próprio painel do Supabase explica e tem a ferramenta). Salve.
3. Esse *Secret Key* da Apple **vence a cada 6 meses**: ponha um lembrete para gerar de novo, senão o botão da Apple para de funcionar.

Se a Apple não for ligada agora, o app mostra só o botão do Google. Depois que o domínio próprio do BoiForteApp existir, a tela do Google vai
mostrar o nome do domínio no lugar de `uwrrrwzqdptfyxfeazwt.supabase.co`.

## 4. Função do servidor (leitura por foto)

Com o Supabase CLI (https://supabase.com/docs/guides/cli):

```
supabase functions deploy ler-foto
supabase secrets set APP_ORIGIN=https://SEU-USUARIO.github.io
supabase secrets set ANTHROPIC_API_KEY=sua-chave-da-anthropic
```

- `APP_ORIGIN` é só o começo do endereço do app (sem `/boiforte-app/`). Outros sites não conseguem usar a função pelo navegador; a proteção principal é o login e a cota no banco.
- A chave da Anthropic é criada em https://console.anthropic.com. Cada pessoa pode ler até 30 fotos por dia.
- Sempre que a pasta `supabase/functions` mudar (ex.: a foto da balança com o lote todo), rode de novo `supabase functions deploy ler-foto` (e `supabase functions deploy ndvi --no-verify-jwt`). Não precisa de migração.

### BoiForteApp Consultor (pergunta por voz)

Usa a **mesma chave da Anthropic** da leitura por foto (não precisa de conta nova). Rode no *SQL Editor* a migração
`20261201120000_consultor.sql` e publique a função:

```
supabase functions deploy consultor
```

Sem o CLI: no painel, *Edge Functions › Deploy a new function › Via Editor*, nome `consultor`, e cole o arquivo único
`consultor-funcao.ts` (é `_shared/consultor.ts` + `consultor/index.ts` juntos, sem a linha do import). Os segredos
`APP_ORIGIN` e `ANTHROPIC_API_KEY` já existem.

- A fala vira texto no próprio celular e a resposta é lida pela voz do celular: isso é de graça. Só o texto vai para a IA.
- Modelo pequeno (Claude Haiku 5.5, esforço baixo): menos de R$ 0,01 por pergunta.
- Só no plano **Pro**. Limites no banco: 20 perguntas por pessoa por dia, 600 por fazenda por mês e 3.000 por dia no sistema todo
  (para mudar, troque os números numa migração nova).

### NDVI do satélite (pasto)

O NDVI de cada piquete vem do Sentinel-2 pelo **Copernicus Data Space Ecosystem** (da União Europeia, gratuito).

1. Crie uma conta grátis em https://dataspace.copernicus.eu (botão "Register").
2. Entre no painel do Sentinel Hub em https://shapps.dataspace.copernicus.eu/dashboard → **User settings** → **OAuth clients** → **Create**.
   Dê um nome (ex.: BoiForteApp), sem data de validade, e copie o **Client ID** e o **Client secret** (o secret aparece uma vez só).
3. Publique a função e guarde os segredos:

```
supabase functions deploy ndvi --no-verify-jwt
supabase secrets set CDSE_CLIENT_ID=o-client-id CDSE_CLIENT_SECRET=o-client-secret
```

4. Agende a busca diária: no Supabase, **Integrations → Cron → Create job**, tipo "Supabase Edge Function", função `ndvi`,
   método POST, todo dia às 6h (`0 9 * * *`, em UTC), com o cabeçalho `x-cron-secret` igual ao `CRON_SECRET` que já está nos segredos.

- A conta gratuita dá **10.000 pedidos por mês**. Cada piquete com contorno gasta 1 pedido quando é atualizado, e a função só atualiza
  quem não tem leitura dos últimos 5 dias, até 250 piquetes por rodada (mude com `supabase secrets set NDVI_MAX_PIQUETES=...`).
  Na prática, dá para uns 1.500 piquetes atualizados a cada 5 dias. Passando disso, é preciso um plano pago do Copernicus/Sentinel Hub.
- Confira os termos de uso do Copernicus para uso comercial do app (os dados Sentinel são livres, inclusive para uso comercial).
- O dono e o gerente também podem tocar em "Atualizar o satélite agora" na tela Pasto (até 2 vezes por hora).

### WhatsApp do Dono (resumo e avisos no WhatsApp)

Sem nada disto, o app já tem o botão **Mandar para o dono**: abre o WhatsApp com o resumo escrito e a pessoa toca em enviar.
Para o resumo chegar **sozinho** (sem ninguém abrir o app), o servidor precisa da API oficial do WhatsApp (WhatsApp Cloud API, da Meta):

1. Rode a migração `20261201120000_whatsapp.sql` no *SQL Editor*.
2. Em https://developers.facebook.com crie um app do tipo **Empresa** e adicione o produto **WhatsApp**. É preciso uma conta do
   Facebook e um **Meta Business** (gratuito) e um número de celular que **não** esteja no WhatsApp comum (pode ser um chip novo).
   Para testar, a Meta dá um número de teste grátis que manda para até 5 números cadastrados.
3. Em *WhatsApp › Gerenciador › Modelos de mensagem*, crie 3 modelos, idioma **Português (BR)**:
   - `boiforte_resumo`, categoria **Utilidade**, corpo:
     ```
     🐂 *{{1}}*

     *Rebanho:* {{2}}

     *Trato e manejo:* {{3}}

     *Avisos:* {{4}}

     Para mudar ou parar estes resumos, abra o BoiForteApp em Menu > WhatsApp do Dono.
     ```
   - `boiforte_alerta`, categoria **Utilidade**, corpo:
     ```
     ⚠️ *Aviso do BoiForteApp* - {{1}}

     {{2}}

     Abra o app BoiForteApp para ver e resolver.
     ```
   - `boiforte_codigo`, categoria **Autenticação**, com o botão **Copiar código** (o texto é o padrão da Meta).
   Espere a Meta aprovar (costuma levar minutos ou poucas horas).
4. Crie um **usuário do sistema** com token permanente (*Configurações do negócio › Usuários do sistema*, permissão
   `whatsapp_business_messaging`) e copie o **ID do número de telefone** (tela *Primeiros passos* do WhatsApp no app da Meta).
5. Publique a função e guarde os segredos:
   ```
   supabase functions deploy whatsapp
   supabase secrets set WHATSAPP_TOKEN=o-token WHATSAPP_PHONE_ID=o-id-do-numero
   ```
   Pelo editor do painel: *Edge Functions › Deploy a new function › Via Editor*, nome `whatsapp`, cole o arquivo único
   (gerado com `node scripts/funcaoUnica.mjs whatsapp`). Deixe **Verify JWT** ligado.
6. Agende de hora em hora: *Integrations › Cron › Create job*, tipo "Supabase Edge Function", função `whatsapp`, método POST,
   `0 * * * *`, cabeçalho `x-cron-secret` igual ao `CRON_SECRET` (o mesmo do NDVI).

Custo: a Meta cobra cada mensagem de modelo (Utilidade custa poucos centavos de real por mensagem no Brasil; veja a tabela
atual em https://developers.facebook.com/docs/whatsapp/pricing). Um resumo por dia por pessoa dá ~30 mensagens por mês.
Limites do app: até 5 números por fazenda, avisos na hora só das 7h às 20h, no máximo 3 por dia.
Se o texto do modelo mudar, mude também `variaveisResumo`/`variaveisAlerta` em `src/resumoDia.ts` (mesmo número de variáveis)
e rode `npm run gerar-funcoes`.

## 5. Ligar o app à nuvem (GitHub)

O endereço e a chave pública ficam no arquivo `.env.production` do repositório (já preenchido com o projeto da BoiForteApp).
Se trocar de projeto, edite esse arquivo. **Nunca** coloque nele a chave secreta.

E em *Settings › Pages › Source*, escolha **GitHub Actions** (se ainda não fez).

Pronto: o próximo envio para `main` publica o app já com a nuvem.

## 6. Conferir

1. Abra o app, *Menu › Nuvem e equipe*, entre com seu e-mail e o código.
2. *Criar fazenda na nuvem*: os dados do celular sobem e você vira o dono.
3. *Convidar* gera um código de 10 letras. No outro celular, entre e use o código.

### Mapa de satélite nítido do piquete (Esri)

A tela do piquete mostra o contorno sobre a foto de satélite da Esri (World Imagery). Sem chave, o app usa o endereço
público da Esri, que serve para testes. Antes de abrir o app ao público, crie uma conta gratuita no
**ArcGIS Location Platform** (https://location.arcgis.com), gere uma **chave de API** só com o serviço de basemaps,
restrita ao endereço do app (referrer), e coloque no `.env.production`:

```
VITE_ARCGIS_KEY=a-chave-publica-da-esri
```

A chave é pública (vai no app); a proteção é a restrição de endereço no painel da Esri.

## 7. Domínio próprio (boiforteapp.com.br) e Google

A página de vendas fica na raiz do site e o app em `/app/`. O endereço oficial está na constante `SITE` de
`scripts/montarSite.mjs` (canônico, sitemap, robots e dados estruturados usam ele).

1. **GitHub** (*Settings › Pages › Add a domain*, na conta, não no repositório): verifique `boiforteapp.com.br`.
   O GitHub mostra um registro TXT (`_github-pages-challenge-gearbest181081-cmd`) para criar no DNS. Isso impede que
   outra conta use o domínio.
2. **Registro.br** (*Domínios › boiforteapp.com.br › Configurar endereçamento › Modo avançado*, se ainda não estiver):
   *Nova entrada* para cada linha e *Salvar alterações*:
   - `A` (nome vazio): `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `AAAA` (nome vazio): `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - `CNAME` `www` → `gearbest181081-cmd.github.io`
   - `TXT` do passo 1 e o `TXT` do Google Search Console (passo 5).
3. **Repositório** (*Settings › Pages › Custom domain*): `boiforteapp.com.br`, *Save*, espere a verificação do DNS
   e marque **Enforce HTTPS** (pode levar até 24 h). O endereço antigo `github.io/boiforte-app/` passa a redirecionar.
   Antes de trocar: abra o app nos celulares com internet e confira que tudo subiu para a nuvem; no endereço novo a
   pessoa entra de novo e os dados descem da nuvem (o que ficou só no celular, no endereço antigo, não vai junto).
4. **Supabase e Google** (para a entrada continuar funcionando no endereço novo):
   - *Authentication › URL Configuration*: ver o item da seção 3.
   - `supabase secrets set APP_ORIGIN=https://boiforteapp.com.br`.
   - Google Cloud (entrar com Google): em *Origens JavaScript autorizadas* acrescente `https://boiforteapp.com.br`.
5. **Google Search Console** (https://search.google.com/search-console): *Adicionar propriedade › Domínio*,
   `boiforteapp.com.br`, copie o TXT e crie no Registro.br (passo 2). Depois de verificado: *Sitemaps* →
   `https://boiforteapp.com.br/sitemap.xml` e *Inspeção de URL* → `https://boiforteapp.com.br/` → *Solicitar indexação*.
   **Bing** (https://www.bing.com/webmasters): *Importar do Google Search Console* (o Bing também alimenta outros buscadores).

## 8. Termos, LGPD e assinaturas

Migração `20261214120000_lgpd_termos_assinatura.sql` (cópia em `migracoes/16-lgpd-termos-assinatura.sql`). Ela cria:
`versoes_legais`, `aceites` (prova do aceite), `assinaturas` (teste grátis e plano de cada pessoa que paga),
`historico_assinatura`, `avisos_assinatura` (prova de que avisamos antes de cobrar), `solicitacoes` (pedidos LGPD
e de cancelamento, com protocolo) e `acessos` (registro de acesso que o Marco Civil manda guardar por 6 meses).
Ninguém pelo app escreve direto nessas tabelas: só pelas funções, que conferem tudo.

- **Contas que já existem** ficam como `cortesia` (sem cobrança). Conta nova ganha 30 dias de teste no primeiro aceite
  (um teste por e-mail, mesmo se apagar e criar a conta de novo).
- **Ver as assinaturas:** `select a.*, u.email from assinaturas a join auth.users u on u.id = a.usuario_id order by a.teste_ate;`
- **Dar 30 dias de teste a uma conta cortesia** (exemplo):
  `select definir_assinatura((select id from auth.users where email = 'cliente@exemplo.com'), 'teste');`
- **Cobrança automática:** pela Asaas, seção 11. Os comandos abaixo ficam para acerto à mão (cortesia, pagamento por fora).
- **Quando o cliente pagar por fora da Asaas**, mês a mês:
  `select definir_assinatura(<id>, 'ativa', 'pro', 0, 109.90, now() + interval '1 month', true, now());`
  (plano, pessoas a mais, valor por mês, pago até, renovação ligada, data da primeira cobrança — conta os 7 dias de desistência).
- **Contrato de 12 ou 24 meses:** os mesmos campos e mais `p_meses_contrato` e `p_valor_sem_contrato` (o preço mês a mês do mesmo plano,
  base do custo para sair antes):
  `select definir_assinatura(<id>, 'ativa', 'basico', 0, 39.90, now() + interval '1 month', true, now(), p_meses_contrato => 24, p_valor_sem_contrato => 59.90);`
  O servidor calcula o fim do contrato e o custo de saída (Termos de Serviço, item 3); o cliente vê os dois em *Minha assinatura*.
  Pedido de saída aparece em `solicitacoes` com tipo `cancelamento` e o custo na coluna `valor`.
- **Pedidos LGPD e de cancelamento:** `select * from solicitacoes where situacao in ('aberta','em_andamento') order by prazo;`
  Responder: `select responder_solicitacao('BF-261214-AB12C', 'respondida', 'Texto da resposta');` — o cliente vê a resposta
  em *Menu › Meus dados e privacidade*. Prazos: pedidos LGPD 15 dias; desistência e cobrança errada 7 dias; cancelamento 2 dias.
  Desistência em 7 dias: o servidor já desliga a renovação; o estorno do valor é feito por você no meio de pagamento.
- **Avisos por e-mail antes de cobrar:** a tarefa diária da função `pagamento` (seção 11) manda sozinha quando o Resend
  estiver configurado, e guarda a prova (canal `email`). Para ver quem está na fila: `select * from avisos_para_enviar('email');`
  (7 dias antes do fim do teste ou de uma cobrança, 30 dias antes do fim do contrato). O aviso no Início do app também fica
  registrado (canal `app`). Ver tudo de uma pessoa: `select * from avisos_assinatura where usuario_id = '<id>' order by em;`
- **Limpeza** (uma vez por mês, no SQL Editor): `select apagar_registros_vencidos();` — apaga acessos com mais de 6 meses
  e aceites/pedidos de contas apagadas há mais de 5 anos.
- **Mudou os termos?** Ver [PRIVACIDADE.md](PRIVACIDADE.md): versão nova = migração nova, e todos aceitam de novo.

## 9. Ligar a Inteligência Artificial (passo final)

A IA está pronta no app e no banco; falta só a chave e publicar as duas funções. Faça nesta ordem:

1. **Chave da Anthropic** (https://console.anthropic.com): crie a chave em *API Keys* e, em *Limits*, ponha um teto de gasto
   por mês (ex.: US$ 50) para nunca ter susto. Coloque crédito em *Billing*.
2. **Segredos no Supabase** (*Edge Functions › Secrets*):
   - `ANTHROPIC_API_KEY` = a chave do passo 1.
   - `APP_ORIGIN` = os endereços de onde o app abre, sem barra no fim, separados por vírgula:
     `https://boiforteapp.com.br,https://SEU-USUARIO.github.io`. Se estiver errado, o celular mostra "(sem conexão)" ao ler foto.
     Vírgula só funciona com as funções publicadas depois de 2026-12-16 (as quatro: ler-foto, consultor, ndvi e whatsapp).
3. **Conferir o banco** no *SQL Editor* (as duas linhas devem aparecer; se faltar `pode_usar_consultor`, rode `9-consultor.sql`):
   `select proname from pg_proc where proname in ('pode_usar_foto', 'pode_usar_consultor');`
4. **Publicar as funções** (*Edge Functions › Deploy a new function › Via Editor*, ou abra a que já existe e cole por cima),
   colando o arquivo único gerado por `node scripts/funcaoUnica.mjs <nome>`:
   - `ler-foto` (rótulo, balança, balança do lote, brinco, ficha escrita à mão, nota fiscal em imagem);
   - `consultor` (pergunta por voz).
5. **Plano Pro na fazenda de teste**: `select id, nome, plano from fazendas order by nome;` e, se precisar,
   `select definir_plano('<id da fazenda>', 'pro');`. IA é só do Pro: Básico e teste grátis não usam (o banco recusa).
6. **Testar cada tela com IA** (todas mostram "Resultado gerado por Inteligência Artificial!"; o teste `src/avisoIA.test.ts` confere):
   - Nutrição › Novo ingrediente e Comparar produtos: foto da tabela nutricional;
   - Pesagem (Um a um e Lote todo): foto da balança;
   - Cria (animal, parto e bezerro): ler o brinco pela foto;
   - Trazer dados: foto da ficha escrita à mão;
   - Novo Lote › Importar Nova Compra: nota fiscal escaneada ou em foto;
   - Menu › BoiForteApp Consultor.

Modelo da leitura por foto: padrão **Claude Haiku 5.5** (o mais barato, ~40 vezes mais barato que o Opus). Se a leitura
ficar ruim, crie o segredo `LER_FOTO_MODELO` = `claude-opus-5-5` (não precisa publicar de novo); para voltar ao Haiku, apague o segredo.
Quando o primeiro modelo não consegue (erro, recusa, resposta cortada ou "não legível"), a função tenta uma vez o
**Opus** (reserva); só essas fotos difíceis custam o preço do Opus. Segredo `LER_FOTO_RESERVA` troca a reserva (`nenhum` desliga).
Nos *Logs* da função aparece qual modelo falhou e por quê. O Consultor sempre usa o Haiku.

Limites que protegem o custo (no banco): foto 30 por pessoa/dia, 150 por fazenda/mês, 300 por dia no sistema;
Consultor 20 por pessoa/dia, 600 por fazenda/mês, 3.000 por dia no sistema.
Quem assina pela Asaas (seção 11): o plano das fazendas acompanha a assinatura sozinho, e a IA só vale com o Pro pago.
Cortesia e contas antigas: o plano da fazenda (`definir_plano`) e a assinatura do dono (`definir_assinatura`) são separados;
ao ativar ou encerrar um Pro, mude os dois (o Painel do administrador, seção 10, muda os dois de uma vez).

## 10. Painel do administrador (ver todas as contas e mudar o plano pelo app)

1. No *SQL Editor*, rode a migração `20261220120000_painel_administrador.sql` (cópia em `migracoes/17-painel-administrador.sql`),
   depois da `16-lgpd-termos-assinatura.sql`.
2. Marque a sua conta como administradora (o e-mail com que você entra no app; a conta precisa ter entrado uma vez):
   `select public.definir_administrador('seu-email@exemplo.com');`
   Para tirar: `select public.definir_administrador('seu-email@exemplo.com', false);`
   Ver quem é: `select u.email, a.desde from administradores a join auth.users u on u.id = a.usuario_id;`
3. Feche e abra o app: aparece o botão **Painel do administrador** no quadro da conta (botão redondo do topo,
   junto de Assinatura e Meus dados). Ele não fica no Menu. Se não aparecer, confira se a conta ficou administradora (o "Ver quem é" acima)
   e se o e-mail dela está confirmado. Abrir o endereço `#/admin` direto mostra o motivo que o servidor deu.

No painel: todas as contas com o plano, filtros, busca, planilha e o botão **Mudar plano**, que faz o mesmo que
`definir_assinatura` (pagando, teste, cortesia ou encerrada) e, marcado, leva o plano e as vagas para as fazendas em que a conta
é dona (`definir_plano`). Teste e encerrada deixam as fazendas no Básico sem pessoas a mais. Quem passa do limite fica pausado.
Cada abertura e cada mudança ficam registradas: `select * from registro_admin order by em desc limit 50;`
Conta que paga pela Asaas (cartão, Pix ou boleto, com a cobrança automática ligada): o plano e as datas seguem os pagamentos
de lá, então o **Mudar plano** só dá cortesia ou encerra, e isso para a cobrança (a tarefa diária cancela na Asaas no dia
seguinte; se a Asaas cobrar antes, o pagamento fica registrado para você devolver e a cortesia continua). Depois disso, as
outras mudanças voltam a valer.

## 11. Cobrança pela Asaas (Pix Automático, boleto e cartão)

O app já tem tudo: no começo do teste grátis a pessoa escolhe o plano (o Básico de 24 meses vem marcado) e cadastra o cartão,
o Pix ou o boleto; nada é cobrado nos 30 dias; avisamos 7 dias antes; *Minha assinatura* mostra a cobrança, o Pix copia e cola,
o boleto, troca o cartão, cancela, desiste em 7 dias com devolução; a IA só vale com o Pro pago; sem pagamento, 10 dias depois
a fazenda fica só para ver e baixar. Quem libera é sempre o servidor, pelo que a Asaas confirmou. Faça nesta ordem:

1. **Conta na Asaas** (https://www.asaas.com): crie a conta, mande os documentos e espere a aprovação. O dinheiro das
   assinaturas cai nessa conta, separado do resto.
2. **Chave Pix** na conta da Asaas (a aleatória serve). Sem chave Pix não há Pix nem Pix Automático. Com a conta aprovada e
   a chave cadastrada, a Asaas oferece o **Pix Automático** sozinha: no primeiro Pix, o app do banco do cliente pergunta se ele
   autoriza as próximas cobranças.
3. **Chave de API** de produção: *Menu do usuário › Integrações › Chaves de API › Gerar chave*. Ela aparece uma vez só: copie e
   cole direto no Supabase (passo 4). Não mande para ninguém, nem no chat. **Não use a chave do sandbox** (a de teste, com
   `_hmlg_`) neste Supabase: o que os clientes cadastrarem com ela não existe na produção, e cada um teria de cadastrar de novo.
4. **Segredos no Supabase** (*Edge Functions › Secrets*):
   - `ASAAS_API_KEY` = a chave do passo 3.
   - `ASAAS_WEBHOOK_TOKEN` = um texto longo e aleatório, sem espaço (32 a 255 letras e números). Pode usar o botão
     *Gerar token* da Asaas (passo 7) e colar o mesmo aqui.
   - `CRON_SECRET` e `APP_ORIGIN`: já existem (os mesmos do NDVI e da IA). No `APP_ORIGIN`, acrescente `capacitor://localhost`
     quando o app do iPhone sair.
   - `RESEND_API_KEY` + `AVISO_REMETENTE` (ex.: `BoiForteApp <avisos@boiforteapp.com.br>`): os e-mails de aviso (fim do
     teste, 7 dias antes de cada cobrança, fim do contrato). Os termos prometem esse aviso por e-mail: sem o Resend, ele
     aparece só no app (com a prova guardada) e o cliente recebe só os e-mails da própria Asaas.
   - Opcional: `ASAAS_AVISOS` (abaixo).
5. **Publicar a função** `pagamento`: *Edge Functions › Deploy a new function › Via Editor*, nome `pagamento`, cole o arquivo
   único (`node scripts/funcaoUnica.mjs pagamento`). **Desligue Verify JWT**: a própria função confere quem chamou (o app com o
   login da pessoa, a Asaas com o token, o Cron com o `CRON_SECRET`).
6. **Banco:** rode `18-cobranca-asaas.sql` (`supabase/migrations/20261220150000_cobranca_asaas.sql`), depois da
   `17-painel-administrador.sql` (seção 10). Pode rodar mais de uma vez, e antes de publicar o app novo: o app que está no ar
   continua igual, só que o servidor já segue as regras novas (no teste grátis a IA fica de fora; conta cortesia continua como está).
7. **Webhook na Asaas:** *Menu do usuário › Integrações › Webhooks › Criar Webhook*:
   - URL: `https://uwrrrwzqdptfyxfeazwt.supabase.co/functions/v1/pagamento`
   - E-mail: o seu (a Asaas avisa se o webhook parar). Versão da API: v3. Token: o mesmo `ASAAS_WEBHOOK_TOKEN`.
     Tipo de envio: não sequencial. Ligado: sim.
   - Eventos: todos os de **Cobranças**, **Assinaturas** e **Pix Automático**.
8. **Tarefa diária:** *Integrations › Cron › Create job*, `0 12 * * *` (9h de Brasília), chamando a função `pagamento` por POST
   com o cabeçalho `x-cron-secret` igual ao `CRON_SECRET`. Use o tipo **SQL Snippet** (copie o job do `ndvi` e troque o fim do
   endereço para `/pagamento`, com `timeout_milliseconds` de 150000): o tipo "Supabase Edge Function" só aceita até 5000 ms, e a
   tarefa pode levar até 2 minutos. Ela confere as cobranças que ficaram sem
   aviso, tenta de novo o cartão recusado (até 2 vezes), passa o contrato que terminou para o mês a mês, cancela na Asaas o que
   foi cancelado no app e manda os e-mails de aviso. O resultado aparece nos *Logs* da função.
9. **Publicar o app novo** (mesclar o PR da cobrança). Só a partir daí o app pede, no começo do teste grátis, o plano e a forma
   de pagamento, e todos aceitam a versão nova dos termos ao abrir. Se o app novo for ao ar antes da migração 18, ele não pede a
   forma de pagamento a ninguém até a migração rodar.
10. **Testar com você mesmo:** crie uma conta com outro e-mail, escolha o plano e cadastre o seu cartão (nada é cobrado no
    teste grátis). Na Asaas (*Assinaturas*) a assinatura aparece com a primeira cobrança no fim do teste. Cancele em
    *Minha assinatura* e confira que ela sai da Asaas. Se algo der erro, os *Logs* da função dizem o motivo.

**Avisos da própria Asaas (e-mail e SMS):** a Asaas também pode mandar ao cliente e-mail e SMS com o boleto ou o Pix, mas cobra
por isso (na tabela de 2026: R$ 0,99 por cobrança paga, e R$ 0,55 por ligação do robô de voz quando atrasa). Sem o segredo
`ASAAS_AVISOS`, a função deixa os avisos da Asaas ligados só enquanto o BoiForteApp não manda os próprios e-mails (Resend);
com o Resend configurado, desliga, para o cliente não receber tudo duas vezes. Para decidir você: `ASAAS_AVISOS` = `sim` ou
`nao` (vale para os clientes cadastrados depois). O robô de voz pode ser desligado no painel da Asaas, em notificações.

**No dia a dia:**
- Cobranças: `select * from cobrancas order by vencimento desc limit 50;` e o histórico de cada pessoa em *Minha assinatura*.
- **Saída de contrato pago inteiro no boleto:** o pedido aparece em `solicitacoes` (tipo `cancelamento`, custo na coluna `valor`).
  Devolva pela Asaas os meses inteiros que faltam menos o custo de saída, ajuste o "pago até" para o fim do mês em andamento
  (painel do administrador ou `definir_assinatura`) e responda a solicitação.
- **Desistência em 7 dias:** a função pede a devolução na hora (cartão: estorno; Pix: devolve na conta; boleto: o cliente recebe
  um link para informar a conta). Se a Asaas recusar, a solicitação fica aberta: devolva à mão e responda.
- **Estorno pedido por fora:** faça na Asaas (a cobrança › *Estornar*). O webhook corta o período daquela cobrança sozinho.
- **Apps da Play Store e da App Store:** lá dentro não aparece preço, forma de pagamento nem nada que mande pagar no site (regra
  das lojas). Quem entra pelo app da loja usa o que já assinou.
- **Cartão:** o número vai do celular para a função e dela direto para a Asaas, que devolve um código (token). O número não é
  gravado em lugar nenhum (nem no banco, nem nos logs); ficam só os 4 últimos números e a bandeira.
