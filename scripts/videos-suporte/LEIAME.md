# Vídeos passo a passo do Suporte

Os vídeos de *Menu › Suporte e ajuda* são gravados do próprio app, num celular simulado (360 × 780), com a fazenda de exemplo.
O gravador mostra a legenda de cada passo e um dedo tocando nos botões. Não tem som: quem fala é o celular da pessoa,
lendo a `fala` de cada passo.

## Gravar

```bash
node scripts/videos-suporte/gravar.ts            # todos (uns 25 minutos)
node scripts/videos-suporte/gravar.ts pesar lote # só esses
```

Precisa do Node 22 (roda o `.ts` direto), do Playwright com o Chromium e do `ffmpeg`.
O script monta o app sem nuvem, abre num celular simulado, segue o roteiro e salva:

- `public/suporte/<id>.mp4` (H.264, 720 × 1560, sem som) e `public/suporte/<id>.jpg` (capa);
- `src/suporteTempos.ts`: o segundo em que começa cada passo (o app usa para "Ver no vídeo" e para a lista de passos).

## Onde mexer

- **O que cada passo diz** (título, fala, dúvidas que levam até ele): `supabase/functions/_shared/ajuda.ts`.
- **O que o dedo faz em cada passo**: `roteiros.ts`. Cada `g.passo('id')` tem que existir no vídeo em `ajuda.ts`, na mesma ordem.
- **Legenda, dedo, abertura e final**: `gravador.ts`. O tempo de cada passo cresce com o tamanho da `fala`.

## Quando gravar de novo

- Mudou uma tela que aparece num vídeo (botão com outro nome, lugar diferente): grave esse vídeo.
- Mudou a `fala` ou acrescentou passo: grave esse vídeo (os segundos mudam).
- O teste `src/suporte.test.ts` falha se faltar vídeo, capa ou o segundo de algum passo.

Se um passo der erro, o gravador salva o print da tela em `/tmp/erro-video-<id>.png`. O gravador também para se a tela
ficar mais larga que o celular (algo saindo para o lado).
