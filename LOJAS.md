# BoiForteApp na Play Store e na App Store

Passo a passo completo (contas, ficha da loja, prazos): Claude Doc "Publicar o BoiForteApp na Play Store e na App Store".
Aqui fica só o que o código precisa.

## Como funciona

- **Android (Play Store):** TWA. O app da loja abre `https://boiforteapp.com.br/app/?loja=play` em tela cheia.
  Mudou o site, mudou o app da loja. Pasta `android/`, montagem em `.github/workflows/android.yml`.
- **iPhone (App Store):** Capacitor. O app (`dist/app`) vai dentro do aplicativo e abre sem internet.
  Mudou o app, precisa mandar versão nova. Pasta `ios/`, `capacitor.config.json`, montagem em `.github/workflows/ios.yml`.
- **Dentro dos apps de loja** (`src/loja.ts`): sem preços, sem botões de assinar e sem "instalar no celular"
  (regras de pagamento do Google e da Apple). No iPhone, só entrada com e-mail e senha (Google/Apple abririam outra página).

## Segredos no GitHub (Settings › Secrets and variables › Actions › New repository secret)

| Nome | O que colocar |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Todo o texto do arquivo `lojas/android/boiforte-upload.keystore.base64.txt` (arquivos do projeto) |
| `ANDROID_KEYSTORE_PASSWORD` | O texto de `lojas/android/senha-da-chave.txt` |
| `APPLE_TEAM_ID` | Team ID da conta Apple Developer (developer.apple.com › Account › Membership details) |
| `ASC_KEY_ID` | Key ID da chave da API (App Store Connect › Usuários e acesso › Integrações), função **Admin** |
| `ASC_ISSUER_ID` | Issuer ID, na mesma página |
| `ASC_KEY_P8` | Todo o texto do arquivo `AuthKey_XXXX.p8` baixado (abre no Bloco de Notas) |

Guarde também a chave do Android fora do computador (Google Drive). Sem ela, só o suporte do Google troca a chave.

## Gerar os apps

- Android: GitHub › Actions › **App Android (Play Store)** › Run workflow. Baixe o `.aab` em *Artifacts* e envie no Play Console.
- iPhone: GitHub › Actions › **App iPhone (App Store)** › Run workflow. Vai sozinho para o TestFlight (10 a 30 min).
  Antes da primeira vez, crie o app no App Store Connect com o ID do pacote `br.com.boiforte.app`.

## Depois da primeira publicação no Google

FEITO em 23/12/2026: a digital da chave do Google (`F6:63:FF:...:E5:2A`) e a do envio (`55:D0:13:...:7B:02`)
estão em `android/assetlinks.json` e `site/.well-known/assetlinks.json`. Sem elas, o app abre com a barra de endereço em cima.
Onde achar de novo: Play Console › Protegido com o Google Play › Proteção da Google Play Store ›
Gerencie a Assinatura de Apps do Google Play › Chave clássica › SHA-256.

## Supabase

Acrescente `capacitor://localhost` no segredo `APP_ORIGIN` das funções (lista separada por vírgula),
senão satélite, leitura de foto, Consultor e WhatsApp não respondem no app do iPhone.

## Versão nova

Suba `version` no `package.json`. O número de cada montagem é o número da execução no GitHub (sobe sozinho).
