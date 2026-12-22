// Abrir e diminuir fotos no próprio celular (leitura por foto, anotações, pasto e animais da Cria).

/**
 * Abre a foto escolhida. Algumas fotos (HEIC do iPhone, foto muito grande) o createImageBitmap não abre, mas o
 * navegador mostra num <img>: então tenta o segundo jeito antes de desistir.
 */
async function abrirImagem(arquivo: Blob): Promise<{ fonte: CanvasImageSource; largura: number; altura: number; fechar: () => void }> {
  try {
    const bmp = await createImageBitmap(arquivo);
    return { fonte: bmp, largura: bmp.width, altura: bmp.height, fechar: () => bmp.close?.() };
  } catch {
    const url = URL.createObjectURL(arquivo);
    try {
      const el = new Image();
      el.src = url;
      await el.decode();
      return { fonte: el, largura: el.naturalWidth, altura: el.naturalHeight, fechar: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error('Não consegui abrir esta foto. Tire uma foto nova pela câmera ou escolha outra.');
    }
  }
}

/** Foto num canvas, com o lado maior de no máximo `lado` px. Fundo branco: print com fundo transparente viraria preto. */
export async function fotoReduzida(arquivo: Blob, lado: number): Promise<HTMLCanvasElement> {
  const img = await abrirImagem(arquivo);
  try {
    const f = Math.min(1, lado / Math.max(img.largura, img.altura, 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.largura * f)); c.height = Math.max(1, Math.round(img.altura * f));
    const g = c.getContext('2d');
    if (!g) throw new Error('O celular está sem memória para abrir esta foto. Feche outros apps e tente de novo.');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img.fonte, 0, 0, c.width, c.height);
    return c;
  } finally { img.fechar(); }
}
