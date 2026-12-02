// node render.cjs entrada.svg saida.png [largura] [altura]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [, , ent, sai, w = '1200', h = '1800'] = process.argv;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  await p.setContent(`<body style="margin:0">${fs.readFileSync(ent, 'utf8')}</body>`);
  await p.screenshot({ path: sai });
  await b.close();
})();
