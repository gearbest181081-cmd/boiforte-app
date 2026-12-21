// Ferramentas do gravador dos vídeos de ajuda: põe por cima do app de verdade a legenda do passo e um dedo que
// mostra onde tocar, marca em que segundo cada passo começa (para a tela Suporte levar ao ponto certo) e em que
// segundo entra a voz de cada fala (o gravar.ts junta a voz no vídeo no fim).
// Quem usa: scripts/videos-suporte/gravar.ts. Nada disto vai para o app.
import type { Locator, Page } from 'playwright';
import type { VideoAjuda } from '../../supabase/functions/_shared/ajuda.ts';
import type { VozDoVideo } from './narracao.ts';

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** A voz começa um instante depois da legenda aparecer. */
const VOZ_DEPOIS_DA_LEGENDA = 200;
/** Respiro depois de cada fala, antes do próximo passo. */
const PAUSA_DEPOIS_DA_FALA = 750;
/** Voz da abertura e do final: entra quando a tela já apareceu. */
const VOZ_DEPOIS_DA_CAPA = 400;

/** Tempo mínimo de cada passo: a voz fala tudo com calma (e dá para ler a legenda). */
export function tempoDoPasso(msDaFala: number): number {
  return Math.max(2600, VOZ_DEPOIS_DA_LEGENDA + msDaFala + PAUSA_DEPOIS_DA_FALA);
}

/** Desenha (uma vez por página) a camada do vídeo: legenda, dedo, capa e fim. */
async function camada(page: Page) {
  await page.evaluate(() => {
    if (document.getElementById('gv-camada')) return;
    const css = document.createElement('style');
    css.textContent = `
      #gv-camada { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; font-family: Inter, system-ui, sans-serif; }
      #gv-legenda { position: absolute; left: 10px; right: 10px; padding: 12px 14px 13px; border-radius: 16px;
        background: rgba(20, 48, 29, .94); color: #fff; font-size: 19px; line-height: 1.32; font-weight: 600;
        box-shadow: 0 6px 22px rgba(0,0,0,.35); transition: top .35s ease, bottom .35s ease, opacity .3s; opacity: 0; }
      #gv-legenda.ver { opacity: 1; }
      #gv-legenda small { display: inline-block; margin-bottom: 4px; padding: 2px 9px; border-radius: 99px; background: #f2c14e; color: #1d1d1d; font-size: 13px; font-weight: 800; }
      #gv-legenda.baixo { bottom: 84px; top: auto; }
      #gv-legenda.cima { top: 78px; bottom: auto; }
      #gv-dedo { position: absolute; left: 0; top: 0; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%;
        background: rgba(242, 193, 78, .45); border: 4px solid #f2c14e; box-shadow: 0 0 0 3px rgba(255,255,255,.9), 0 4px 14px rgba(0,0,0,.35);
        transition: transform .7s cubic-bezier(.45,.05,.3,1), opacity .3s; opacity: 0; }
      #gv-dedo.ver { opacity: 1; }
      #gv-dedo .mao { position: absolute; left: 22px; top: 26px; font-size: 38px; line-height: 1; filter: drop-shadow(0 2px 3px rgba(0,0,0,.4)); }
      #gv-dedo.toque::after { content: ''; position: absolute; inset: -6px; border-radius: 50%; border: 4px solid #f2c14e; animation: gv-onda .55s ease-out; }
      #gv-dedo.pulsa { animation: gv-pulsa .8s ease-in-out 2; }
      @keyframes gv-onda { from { transform: scale(.6); opacity: 1; } to { transform: scale(2.1); opacity: 0; } }
      @keyframes gv-pulsa { 50% { box-shadow: 0 0 0 12px rgba(242,193,78,.45), 0 4px 14px rgba(0,0,0,.35); } }
      #gv-capa { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
        background: linear-gradient(160deg, #1f6b3a, #14301d); color: #fff; text-align: center; padding: 30px; opacity: 0; transition: opacity .45s; }
      #gv-capa.ver { opacity: 1; }
      #gv-capa img { width: 290px; height: auto; margin-bottom: 6px; }
      #gv-capa .ic { font-size: 64px; line-height: 1; }
      #gv-capa h1 { margin: 0; font-size: 30px; line-height: 1.15; }
      #gv-capa p { margin: 0; font-size: 18px; opacity: .92; }
      #gv-capa .selo { margin-top: 6px; padding: 5px 14px; border-radius: 99px; background: #f2c14e; color: #1d1d1d; font-weight: 800; font-size: 15px; }
    `;
    document.head.appendChild(css);
    const c = document.createElement('div');
    c.id = 'gv-camada';
    c.innerHTML = '<div id="gv-capa"></div><div id="gv-legenda" class="baixo"></div><div id="gv-dedo"><span class="mao">👆</span></div>';
    document.body.appendChild(c);
  });
}

export interface MarcaPasso { id: string; seg: number }
/** Uma fala no vídeo: o MP3 e o segundo em que a voz começa. */
export interface FalaNoVideo { arquivo: string; seg: number; ms: number }

export class Gravador {
  marcas: MarcaPasso[] = [];
  falas: FalaNoVideo[] = [];
  private inicio = 0;
  private passoDesde = 0;
  /** Quanto o passo atual dura no mínimo (0 = nenhum passo aberto). */
  private msDoPasso = 0;
  private n = 0;
  readonly page: Page;
  readonly video: VideoAjuda;
  readonly voz: VozDoVideo;
  constructor(page: Page, video: VideoAjuda, voz: VozDoVideo) { this.page = page; this.video = video; this.voz = voz; }

  /** A voz entra daqui a `depoisMs` (segundo contado como as marcas dos passos). */
  private falar(f: { arquivo: string; ms: number }, depoisMs: number) {
    this.falas.push({ arquivo: f.arquivo, ms: f.ms, seg: Date.now() / 1000 - this.inicio + depoisMs / 1000 });
  }

  /** Chamado quando a gravação começa (segundo zero do vídeo). */
  comecou(agoraSeg: number) { this.inicio = agoraSeg; }

  async preparar() { await camada(this.page); }

  /** Tela de abertura com o título do vídeo. */
  async capa() {
    await camada(this.page);
    await this.page.evaluate(({ titulo, icone, resumo }) => {
      const c = document.getElementById('gv-capa')!;
      c.innerHTML = `<img src="./logo-verde.webp" alt=""><div class="ic">${icone}</div><h1>${titulo}</h1><p>${resumo}</p><span class="selo">Passo a passo</span>`;
      c.classList.add('ver');
    }, { titulo: this.video.titulo, icone: this.video.icone, resumo: this.video.resumo });
    this.falar(this.voz.abertura, VOZ_DEPOIS_DA_CAPA);
    await espera(Math.max(3200, VOZ_DEPOIS_DA_CAPA + this.voz.abertura.ms + 500));
    await this.page.evaluate(() => document.getElementById('gv-capa')!.classList.remove('ver'));
    await espera(600);
  }

  /** Tela final. */
  async fim() {
    await this.fimDoPasso();
    await this.page.evaluate(() => {
      document.getElementById('gv-legenda')!.classList.remove('ver');
      document.getElementById('gv-dedo')!.classList.remove('ver');
      const c = document.getElementById('gv-capa')!;
      c.innerHTML = '<div class="ic">✅</div><h1>Pronto!</h1><p>Ficou com dúvida? No Menu, toque em <b>Suporte e ajuda</b>.</p><p style="font-size:16px">Fale com a gente pelo WhatsApp ou pelo e-mail <b>boiforteapp@gmail.com</b></p>';
      c.classList.add('ver');
    });
    this.falar(this.voz.final, VOZ_DEPOIS_DA_CAPA);
    await espera(Math.max(3500, VOZ_DEPOIS_DA_CAPA + this.voz.final.ms + 1200));
  }

  /** Começa um passo: marca o segundo no vídeo e mostra a legenda. */
  async passo(id: string) {
    await this.fimDoPasso();
    const p = this.video.passos.find((x) => x.id === id);
    if (!p) throw new Error(`passo ${this.video.id}.${id} não existe em ajuda.ts`);
    if (this.marcas.some((m) => m.id === id)) throw new Error(`passo ${this.video.id}.${id} repetido`);
    const voz = this.voz.passos[id];
    if (!voz) throw new Error(`passo ${this.video.id}.${id} sem a voz`);
    this.n++;
    await camada(this.page);
    // tela mais larga que o celular (rola de lado) é defeito do app: para a gravação para corrigir
    const largura = await this.page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    if (largura[0] > largura[1] + 1) throw new Error(`a tela está mais larga que o celular (${largura[0]} > ${largura[1]} px) no passo ${id}`);
    const total = this.video.passos.length;
    await this.page.evaluate(({ fala, n, total }) => {
      const l = document.getElementById('gv-legenda')!;
      l.classList.remove('ver');
      l.innerHTML = `<small>Passo ${n} de ${total}</small><br>${fala}`;
      requestAnimationFrame(() => l.classList.add('ver'));
    }, { fala: p.fala, n: this.n, total });
    this.marcas.push({ id, seg: Math.max(0, Date.now() / 1000 - this.inicio - 0.15) });
    this.falar(voz, VOZ_DEPOIS_DA_LEGENDA);
    this.passoDesde = Date.now();
    this.msDoPasso = tempoDoPasso(voz.ms);
    await espera(1100);
  }

  /** Segura o passo até a voz terminar de falar (e dar tempo de ler a legenda). */
  async fimDoPasso() {
    if (!this.msDoPasso) return;
    const falta = this.msDoPasso - (Date.now() - this.passoDesde);
    if (falta > 0) await espera(falta);
    this.msDoPasso = 0;
  }

  private async legendaLonge(y: number) {
    const alto = this.page.viewportSize()!.height;
    await this.page.evaluate((cima) => {
      const l = document.getElementById('gv-legenda')!;
      l.classList.toggle('cima', cima); l.classList.toggle('baixo', !cima);
    }, y > alto * 0.5);
  }

  /** Rola a tela devagar até o elemento ficar no meio. */
  async rolarAte(loc: Locator) {
    await loc.waitFor({ state: 'visible', timeout: 15000 });
    await loc.evaluate((e) => e.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await espera(750);
  }

  /** Leva o dedo até o elemento (sem tocar). */
  async apontar(loc: Locator, rolar = true) {
    if (rolar) await this.rolarAte(loc);
    // espera a tela parar de rolar (o dedo vai para onde o botão ficou, não para onde ele estava passando)
    let b = await loc.boundingBox();
    for (let i = 0; i < 15; i++) {
      await espera(120);
      const de = await loc.boundingBox();
      if (b && de && Math.abs(de.y - b.y) < 1 && Math.abs(de.x - b.x) < 1) break;
      b = de;
    }
    if (!b) throw new Error('elemento sem lugar na tela');
    const x = b.x + Math.min(b.width / 2, 150), y = b.y + b.height / 2;
    await this.legendaLonge(y);
    await this.page.evaluate(({ x, y }) => {
      const d = document.getElementById('gv-dedo')!;
      d.classList.remove('pulsa', 'toque');
      d.style.transform = `translate(${x}px, ${y}px)`;
      d.classList.add('ver');
    }, { x, y });
    await espera(800);
  }

  private async onda() {
    await this.page.evaluate(() => {
      const d = document.getElementById('gv-dedo')!;
      d.classList.remove('toque'); void d.offsetWidth; d.classList.add('toque');
    });
    await espera(320);
  }

  /** Mostra o elemento (dedo pulsando), sem tocar. */
  async mostrar(loc: Locator, ms = 1600) {
    await this.apontar(loc);
    await this.page.evaluate(() => {
      const d = document.getElementById('gv-dedo')!;
      d.classList.remove('pulsa'); void d.offsetWidth; d.classList.add('pulsa');
    });
    await espera(ms);
  }

  /** Toca no elemento: dedo vai até ele, faz a onda e clica. */
  async tocar(loc: Locator, depois = 1000) {
    await this.apontar(loc);
    await this.onda();
    await loc.click();
    await espera(depois);
  }

  /** Toca no campo e escreve devagar, como a pessoa faria. */
  async escrever(loc: Locator, texto: string) {
    await this.apontar(loc);
    await this.onda();
    await loc.click();
    await loc.fill('');
    await loc.pressSequentially(texto, { delay: 95 });
    await espera(450);
  }

  /** Escolhe numa lista (select), pelo texto da opção ou pelo valor. */
  async escolher(loc: Locator, opcao: string) {
    await this.apontar(loc);
    await this.onda();
    await loc.selectOption(opcao);
    await espera(700);
  }

  async esperar(ms: number) { await espera(ms); }

  /** Esconde o dedo (ex.: a tela vai trocar). */
  async soltar() {
    await this.page.evaluate(() => document.getElementById('gv-dedo')?.classList.remove('ver'));
  }
}
