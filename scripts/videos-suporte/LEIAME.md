# Vídeos passo a passo do Suporte

Os vídeos de *Menu › Suporte e ajuda* são gravados do próprio app, num celular simulado (360 × 780), com a fazenda de exemplo.
O gravador mostra a legenda de cada passo e um dedo tocando nos botões. A narração vem gravada dentro do vídeo, com a voz
**pt-BR-AntonioNeural** do Microsoft Edge TTS ([edge-tts](https://github.com/rany2/edge-tts)): a abertura (título do vídeo),
a `fala` de cada passo e o final. O app só liga e desliga o som (botão "Narração"). Sem internet o vídeo não abre e o
celular lê o passo escrito que a pessoa tocar.

## Gravar

```bash
node scripts/videos-suporte/gravar.ts            # todos (uns 25 minutos)
node scripts/videos-suporte/gravar.ts pesar lote # só esses
```

Precisa do Node 22 (roda o `.ts` direto), do Playwright com o Chromium, do `ffmpeg` e do edge-tts com internet:

```bash
pip install edge-tts            # ou: pipx install edge-tts
EDGE_TTS=/caminho/do/edge-tts node scripts/videos-suporte/gravar.ts   # se o edge-tts não estiver no PATH
```

O edge-tts fala com `speech.platform.bing.com` (se houver proxy, o gravador passa o `HTTPS_PROXY` para ele).
Cada fala vira um MP3 guardado em `node_modules/.cache/voz-videos-suporte`: gravar de novo só pede ao serviço a fala que mudou.

O script primeiro gera a voz de todas as falas (a duração de cada uma decide quanto tempo o passo fica na tela), monta o
app sem nuvem, abre num celular simulado, segue o roteiro e salva:

- `public/suporte/<id>.mp4` (H.264, 720 × 1560, com a voz em AAC mono) e `public/suporte/<id>.jpg` (capa);
- `src/suporteTempos.ts`: o segundo em que começa cada passo (o app usa para "Ver no vídeo" e para a lista de passos),
  a voz e a assinatura do que ela fala.

## Onde mexer

- **O que cada passo diz** (título, fala, dúvidas que levam até ele): `supabase/functions/_shared/ajuda.ts`. A `fala` é
  lida pela voz exatamente como está escrita: escreva como se fala ("mais Animal", não "+ Animal").
- **Voz, abertura e final da narração**: `src/suporteVoz.ts`. A voz é gerada em `narracao.ts`.
- **O que o dedo faz em cada passo**: `roteiros.ts`. Cada `g.passo('id')` tem que existir no vídeo em `ajuda.ts`, na mesma ordem.
- **Legenda, dedo, abertura e final**: `gravador.ts`. Cada passo dura no mínimo o tempo da voz falar, mais um respiro.

## Quando gravar de novo

- Mudou uma tela que aparece num vídeo (botão com outro nome, lugar diferente): grave esse vídeo.
- Mudou a `fala` ou acrescentou passo: grave esse vídeo (a voz e os segundos mudam).
- O teste `src/suporte.test.ts` falha se faltar vídeo, capa, som ou o segundo de algum passo, e também se uma fala (ou a
  voz) mudou e o vídeo não foi gravado de novo.

Se um passo der erro, o gravador salva o print da tela em `/tmp/erro-video-<id>.png`. O gravador também para se a tela
ficar mais larga que o celular (algo saindo para o lado).
