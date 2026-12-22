// Erro em palavras simples para a pessoa. Os erros do próprio app (e os do servidor, já traduzidos em
// nuvem/cliente.ts) aparecem como estão; erro técnico (navegador, banco do celular, biblioteca) vira um texto simples.

export const ERRO_PADRAO = 'Não deu certo. Tente de novo.';
export const ERRO_SEM_ESPACO = 'O celular está sem espaço para guardar. Apague fotos ou vídeos que não usa e tente de novo.';
export const ERRO_SEM_INTERNET = 'Sem internet agora. Tente quando pegar sinal.';

/** Erros que o app cria com texto em português para a pessoa. */
const DO_APP = new Set(['Error', 'ErroValidacao', 'ErroGeo', 'ErroMapa', 'ErroFoto', 'ArquivoBloqueado', 'PdfBloqueado']);

/** O celular ficou sem espaço (o Dexie embrulha o erro do navegador em `inner`). */
export function semEspaco(e: unknown): boolean {
  for (let x = e as { name?: unknown; message?: unknown; inner?: unknown } | null | undefined, i = 0; x && typeof x === 'object' && i < 4; x = x.inner as typeof x, i++) {
    if (x.name === 'QuotaExceededError' || /QuotaExceeded/i.test(String(x.message ?? ''))) return true;
  }
  return false;
}

/** Texto para a pessoa a partir de um erro qualquer. */
export function mensagemDeErro(e: unknown, padrao = ERRO_PADRAO): string {
  if (semEspaco(e)) return ERRO_SEM_ESPACO;
  const x = e as { name?: unknown; message?: unknown } | null | undefined;
  const m = x && typeof x === 'object' && typeof x.message === 'string' ? x.message.trim() : '';
  if (!m) return padrao;
  if (/Failed to fetch|NetworkError|Load failed|network error/i.test(m)) return ERRO_SEM_INTERNET;
  // Pedaço do app que não chegou (sem internet no meio do caminho ou versão nova publicada com o app aberto).
  if (/dynamically imported module|Importing a module script failed|module script/i.test(m)) return 'Não consegui abrir esta parte do app. Confira a internet, feche o app e abra de novo.';
  return DO_APP.has(String(x!.name)) ? m : padrao;
}
