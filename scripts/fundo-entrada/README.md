# Fundo da tela de entrada

Arte desenhada em código (pastagem manejada com gado Nelore, fim de tarde), sem foto de terceiros: não tem direito autoral de ninguém.

Para gerar de novo `src/assets/fundo-entrada.webp`:

```
node scripts/fundo-entrada/gerar.cjs /tmp/fundo.svg
node scripts/fundo-entrada/render.cjs /tmp/fundo.svg /tmp/fundo.png 1200 2000
convert /tmp/fundo.png -resize 1080x1800 -quality 70 src/assets/fundo-entrada.webp
```

`boi.cjs` desenha um boi Nelore (em pé ou pastando); `gerar.cjs` monta o céu, os morros, os piquetes, a cerca e o rebanho.
Mantenha o arquivo final leve (hoje uns 60 KB): ele fica guardado no celular junto com o app.
