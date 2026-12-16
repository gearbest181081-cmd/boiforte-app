# BoiForteApp na Play Store (Android)

Veja `LOJAS.md` na raiz do repositório. Resumo: o app da loja abre `https://boiforteapp.com.br/app/?loja=play`
em tela cheia (Trusted Web Activity); o `.aab` é montado pelo GitHub em *Actions › App Android (Play Store)*.

- `twa-manifest.json`: configuração do Bubblewrap (versão e número são postos pela montagem).
- `assetlinks.json`: digitais das chaves que podem abrir o site sem barra de endereço. Cópia publicada em
  `site/.well-known/assetlinks.json` (raiz do site). Falta acrescentar a digital do Google depois do primeiro envio.
- A balança Bluetooth funciona dentro do app da loja (usa o Chrome do celular).
