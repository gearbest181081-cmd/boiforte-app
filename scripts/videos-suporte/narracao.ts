// Voz da narração dos vídeos de ajuda: Microsoft Edge TTS (edge-tts), voz pt-BR-AntonioNeural (src/suporteVoz.ts).
// Cada fala vira um MP3, guardado em node_modules/.cache/voz-videos-suporte pelo texto: só pede de novo ao serviço da
// Microsoft quando a fala muda. Precisa do edge-tts (pip install edge-tts) e de internet (speech.platform.bing.com).
// Quem usa: scripts/videos-suporte/gravar.ts. Nada disto vai para o app.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VideoAjuda } from '../../supabase/functions/_shared/ajuda.ts';
import { falaDaAbertura, FALA_FINAL, VOZ_DOS_VIDEOS } from '../../src/suporteVoz.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(RAIZ, 'node_modules', '.cache', 'voz-videos-suporte');
/** O programa do edge-tts. Outro lugar: EDGE_TTS=/caminho/do/edge-tts node scripts/videos-suporte/gravar.ts */
const EDGE_TTS = process.env.EDGE_TTS || 'edge-tts';

/** Uma fala pronta: o MP3 e quanto tempo a voz leva para falar. */
export interface Fala { texto: string; arquivo: string; ms: number }

/** As falas de um vídeo: abertura (com o título), cada passo (pelo id) e o final. */
export interface VozDoVideo { abertura: Fala; passos: Record<string, Fala>; final: Fala }

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function duracaoMs(arquivo: string): number {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo], { encoding: 'utf8' });
  const seg = Number((r.stdout || '').trim());
  return r.status === 0 && seg > 0 ? Math.round(seg * 1000) : 0;
}

/** O MP3 da fala: do cache, ou pedido agora ao edge-tts (tenta de novo se o serviço falhar, o que às vezes acontece). */
export async function narrar(texto: string): Promise<Fala> {
  mkdirSync(CACHE, { recursive: true });
  const nome = createHash('sha1').update(`${VOZ_DOS_VIDEOS}\n${texto}`).digest('hex').slice(0, 16);
  const arquivo = join(CACHE, `${nome}.mp3`);
  if (existsSync(arquivo)) {
    const ms = duracaoMs(arquivo);
    if (ms > 0) return { texto, arquivo, ms };
  }
  // o edge-tts não usa sozinho o proxy do sistema
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const parcial = join(CACHE, `${nome}.parcial.mp3`);
  let erro = '';
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    const r = spawnSync(EDGE_TTS, ['--voice', VOZ_DOS_VIDEOS, '--text', texto, '--write-media', parcial, ...(proxy ? ['--proxy', proxy] : [])],
      { encoding: 'utf8', timeout: 90_000 });
    if ((r.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      throw new Error(`não achei o programa "${EDGE_TTS}" da voz. Instale com: pip install edge-tts`);
    }
    const ms = r.status === 0 && existsSync(parcial) && statSync(parcial).size > 1000 ? duracaoMs(parcial) : 0;
    if (ms > 300) {
      renameSync(parcial, arquivo);
      return { texto, arquivo, ms };
    }
    erro = (r.stderr || r.error?.message || '').trim().split('\n').pop() || `saída ${r.status}`;
    rmSync(parcial, { force: true });
    await espera(2500 * tentativa);
  }
  throw new Error(`o edge-tts não gerou a voz de "${texto}": ${erro}`);
}

/** Todas as falas de um vídeo, prontas antes de começar a gravar (a duração de cada uma decide o tempo do passo). */
export async function vozDoVideo(video: VideoAjuda): Promise<VozDoVideo> {
  const passos: Record<string, Fala> = {};
  for (const p of video.passos) passos[p.id] = await narrar(p.fala);
  return { abertura: await narrar(falaDaAbertura(video)), passos, final: await narrar(FALA_FINAL) };
}
