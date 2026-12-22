// Voz dos vídeos de ajuda (Suporte e ajuda): com que voz e o que a narração fala em cada vídeo.
// A voz vem gravada dentro do próprio MP4, pelo gravador (scripts/videos-suporte), com o Microsoft Edge TTS (edge-tts).
// O teste src/suporte.test.ts usa a assinatura daqui para avisar quando uma fala mudou e o vídeo ainda não foi gravado de novo.
// Sem dependências: o gravador roda este arquivo direto no Node.
import type { VideoAjuda } from '../supabase/functions/_shared/ajuda';

/** Voz da narração (Microsoft Edge TTS, edge-tts). */
export const VOZ_DOS_VIDEOS = 'pt-BR-AntonioNeural';

/** O que a voz fala na tela final de todo vídeo. */
export const FALA_FINAL = 'Pronto! Ficou com dúvida? No Menu, toque em Suporte e ajuda.';

/** Abertura do vídeo, com o título na tela. */
export function falaDaAbertura(v: VideoAjuda): string {
  return `${v.titulo}. Passo a passo.`;
}

/** Tudo o que a voz fala no vídeo, em ordem: a abertura, cada passo e o final. */
export function falasDoVideo(v: VideoAjuda): string[] {
  return [falaDaAbertura(v), ...v.passos.map((p) => p.fala), FALA_FINAL];
}

/**
 * Assinatura curta da voz e de tudo o que ela fala no vídeo (FNV-1a, 8 letras). O gravador guarda a assinatura em
 * src/suporteTempos.ts; mudou uma fala (ou a voz) sem gravar o vídeo de novo, a assinatura não bate mais.
 */
export function assinaturaDaVoz(v: VideoAjuda, voz = VOZ_DOS_VIDEOS): string {
  let h = 0x811c9dc5;
  for (const letra of [voz, ...falasDoVideo(v)].join('\n')) {
    h ^= letra.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
