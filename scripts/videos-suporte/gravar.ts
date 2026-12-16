// Grava os vídeos de ajuda do menu Suporte usando o app de verdade (fazenda de exemplo), num celular simulado.
// Cada vídeo sai em public/suporte/<id>.mp4 (com a capa <id>.jpg) e o segundo em que cada passo começa vai para
// src/suporteTempos.ts, que a tela Suporte usa para abrir o vídeo no ponto certo.
//
//   node scripts/videos-suporte/gravar.ts            -> grava todos
//   node scripts/videos-suporte/gravar.ts pesar lote -> grava só esses
//
// Precisa: dependências instaladas (npm ci), Playwright com o Chromium e o ffmpeg. Veja o LEIAME.md desta pasta.
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { VIDEOS_AJUDA } from '../../supabase/functions/_shared/ajuda.ts';
import { Gravador } from './gravador.ts';
import { ROTEIROS } from './roteiros.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright');

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SAIDA = join(RAIZ, 'public', 'suporte');
const ARQ_TEMPOS = join(RAIZ, 'src', 'suporteTempos.ts');
const PORTA = 4191;
const URL_APP = `http://localhost:${PORTA}/`;
const LARGURA = 360, ALTURA = 780, ESCALA = 2;

type Tempos = Record<string, { duracao: number; passos: Record<string, number> }>;

function lerTempos(): Tempos {
  if (!existsSync(ARQ_TEMPOS)) return {};
  const m = /=\s*(\{[\s\S]*\});\s*$/.exec(readFileSync(ARQ_TEMPOS, 'utf8'));
  return m ? JSON.parse(m[1]) : {};
}

function gravarTempos(t: Tempos) {
  const ordem = Object.fromEntries(VIDEOS_AJUDA.filter((v) => t[v.id]).map((v) => [v.id, t[v.id]]));
  writeFileSync(ARQ_TEMPOS, '// GERADO por scripts/videos-suporte/gravar.ts: segundo em que cada passo começa em public/suporte/<video>.mp4.\n'
    + '// Não edite à mão: grave o vídeo de novo.\n'
    + 'export const TEMPOS_VIDEOS: Record<string, { duracao: number; passos: Record<string, number> }> = '
    + JSON.stringify(ordem, null, 2) + ';\n');
}

/** Junta as fotos da tela (cada uma com o seu tempo) num MP4 leve, que abre em qualquer celular. */
function montarVideo(pasta: string, quadros: { t: number }[], fimSeg: number, destino: string) {
  const linhas: string[] = [];
  quadros.forEach((q, i) => {
    const prox = i + 1 < quadros.length ? quadros[i + 1].t : fimSeg;
    linhas.push(`file 'q${String(i).padStart(5, '0')}.jpg'`, `duration ${Math.max(0.001, prox - q.t).toFixed(4)}`);
  });
  linhas.push(`file 'q${String(quadros.length - 1).padStart(5, '0')}.jpg'`);
  writeFileSync(join(pasta, 'lista.txt'), linhas.join('\n') + '\n');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(pasta, 'lista.txt'),
    '-vf', `fps=30,scale=${LARGURA * ESCALA}:-2:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', '-profile:v', 'main', '-movflags', '+faststart', '-an', destino], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou ao montar ' + destino);
}

function capa(video: string, seg: number, destino: string) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(seg), '-i', video, '-frames:v', '1', '-vf', `scale=${LARGURA}:-2`, '-q:v', '6', destino], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou na capa ' + destino);
}

async function gravarUm(browser: import('playwright').Browser, id: string): Promise<Tempos[string]> {
  const video = VIDEOS_AJUDA.find((v) => v.id === id);
  const roteiro = ROTEIROS[id];
  if (!video || !roteiro) throw new Error(`vídeo "${id}" sem passos em ajuda.ts ou sem roteiro em roteiros.ts`);
  const ctx = await browser.newContext({
    viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: ESCALA, isMobile: true, hasTouch: true,
    locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'light', bypassCSP: true,
  });
  const page: Page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  // A explicação do microfone já foi vista (não aparece no meio do vídeo).
  await page.addInitScript(() => { try { localStorage.setItem('boiforte-mic-usos', '9'); } catch { /* sem armazenamento */ } });
  await page.goto(URL_APP);
  await roteiro.preparar(page, URL_APP);

  const g = new Gravador(page, video);
  await g.preparar();
  const cdp = await ctx.newCDPSession(page);
  const pasta = mkdtempSync(join(tmpdir(), `video-${id}-`));
  const quadros: { t: number }[] = [];
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
    writeFileSync(join(pasta, `q${String(quadros.length).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
    quadros.push({ t: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: LARGURA * ESCALA, maxHeight: ALTURA * ESCALA, everyNthFrame: 1 });
  g.comecou(0);
  try {
    await g.capa();
    await roteiro.gravar(g, page);
    await g.fim();
  } catch (e) {
    const foto = join(tmpdir(), `erro-video-${id}.png`);
    await page.screenshot({ path: foto }).catch(() => {});
    await ctx.close();
    throw new Error(`${(e as Error).message.split('\n')[0]} (tela em ${foto})`);
  }
  const fim = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await new Promise((ok) => setTimeout(ok, 300));
  await ctx.close();
  if (erros.length) throw new Error(`erro na tela durante o vídeo ${id}: ${erros.join(' | ')}`);
  if (quadros.length < 10) throw new Error(`vídeo ${id}: poucos quadros (${quadros.length})`);
  const t0 = quadros[0].t;
  if (Math.abs(t0 - fim) > 600) throw new Error('relógio dos quadros diferente do relógio do gravador');

  mkdirSync(SAIDA, { recursive: true });
  const mp4 = join(SAIDA, `${id}.mp4`);
  montarVideo(pasta, quadros, fim, mp4);
  capa(mp4, 2, join(SAIDA, `${id}.jpg`));
  rmSync(pasta, { recursive: true, force: true });
  const duracao = Math.round((fim - t0) * 10) / 10;
  const passos = Object.fromEntries(g.marcas.map((m) => [m.id, Math.max(0, Math.round((m.seg - t0) * 10) / 10)]));
  const faltando = video.passos.filter((p) => passos[p.id] == null).map((p) => p.id);
  if (faltando.length) throw new Error(`vídeo ${id}: o roteiro não gravou os passos ${faltando.join(', ')}`);
  console.log(`  ${id}.mp4: ${duracao}s, ${(statSync(mp4).size / 1024 / 1024).toFixed(2)} MB, ${quadros.length} quadros`);
  return { duracao, passos };
}

const pedidos = process.argv.slice(2);
const ids = pedidos.length ? pedidos : VIDEOS_AJUDA.map((v) => v.id);

// O app sem a nuvem (como no celular antes de entrar numa fazenda): nada de tela de entrada no vídeo.
const dist = mkdtempSync(join(tmpdir(), 'dist-videos-'));
console.log('Montando o app para gravar…');
const b = spawnSync(join(RAIZ, 'node_modules', '.bin', 'vite'), ['build', '--outDir', dist, '--emptyOutDir'], {
  cwd: RAIZ, stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
});
if (b.status !== 0) process.exit(1);
const srv = spawn(join(RAIZ, 'node_modules', '.bin', 'vite'), ['preview', '--outDir', dist, '--port', String(PORTA), '--strictPort'], { cwd: RAIZ, stdio: 'pipe' });
await new Promise<void>((ok, falha) => {
  srv.stdout!.on('data', (d) => String(d).includes('Local') && ok());
  srv.on('exit', (c) => falha(new Error('servidor não abriu, código ' + c)));
});
// LANG/--lang: datas no jeito brasileiro (14/12/2026) nos campos de data
const browser = await chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR:pt', LC_ALL: 'pt_BR.UTF-8' } });
const tempos = lerTempos();
let ok = true;
try {
  for (const id of ids) {
    console.log(`Gravando ${id}…`);
    try {
      tempos[id] = await gravarUm(browser, id);
      gravarTempos(tempos);
    } catch (e) {
      ok = false;
      console.error(`  ERRO em ${id}: ${(e as Error).message}`);
    }
  }
} finally {
  await browser.close();
  srv.kill();
  rmSync(dist, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
