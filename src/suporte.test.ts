// Suporte e ajuda: vídeos, dúvidas, ajuda de cada tela, contato e o "VIDEO:" da IA.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { codigosDosPassos, manualParaIA, VIDEOS_AJUDA } from '../supabase/functions/_shared/ajuda';
import { ITENS_MENU } from './menu';
import {
  acharPasso, ajudaDaTela, CONTATO_SUPORTE, DUVIDAS_AJUDA, DUVIDAS_COMUNS, duvidaPorId, duvidasDoVideo, fimDoPasso,
  linkEmail, linkTelefone, linkWhatsApp, mensagemSuporte, passoNoTempo, procurarDuvidas, separarVideoDaResposta,
  telefoneTexto, tempoTexto, videosProntos,
} from './suporte';
import { TEMPOS_VIDEOS } from './suporteTempos';
import { assinaturaDaVoz, falasDoVideo, FALA_FINAL, VOZ_DOS_VIDEOS } from './suporteVoz';

/** O MP4 tem trilha de som? (caixa "hdlr" com o tipo "soun": 'hdlr', 4 bytes de versão, 4 de pre_defined, 'soun') */
function temTrilhaDeSom(mp4: Buffer): boolean {
  for (let i = mp4.indexOf('hdlr'); i >= 0; i = mp4.indexOf('hdlr', i + 4)) {
    if (mp4.toString('latin1', i + 12, i + 16) === 'soun') return true;
  }
  return false;
}

const codigos = new Set(codigosDosPassos());
const idsMenu = new Set(ITENS_MENU.map((i) => i.id));

describe('vídeos e dúvidas combinam entre si', () => {
  it('ids de vídeo e de passo são minúsculos sem acento (vão no endereço e no "VIDEO:" da IA)', () => {
    for (const v of VIDEOS_AJUDA) {
      expect(v.id).toMatch(/^[a-z]+$/);
      for (const p of v.passos) expect(p.id).toMatch(/^[a-z]+$/);
      expect(new Set(v.passos.map((p) => p.id)).size).toBe(v.passos.length);
    }
    expect(new Set(VIDEOS_AJUDA.map((v) => v.id)).size).toBe(VIDEOS_AJUDA.length);
  });

  it('toda dúvida aponta para um passo de vídeo e um item do Menu que existem', () => {
    expect(new Set(DUVIDAS_AJUDA.map((d) => d.id)).size).toBe(DUVIDAS_AJUDA.length);
    for (const d of DUVIDAS_AJUDA) {
      if (d.video) expect(codigos.has(d.video), `${d.id} → ${d.video}`).toBe(true);
      if (d.menu) expect(idsMenu.has(d.menu), `${d.id} → menu ${d.menu}`).toBe(true);
      expect(d.resposta.length, d.id).toBeGreaterThan(20);
    }
    for (const id of DUVIDAS_COMUNS) expect(duvidaPorId(id), id).toBeTruthy();
  });

  it('a fala de cada passo é curta (a voz do vídeo fala enquanto a tela mostra o passo)', () => {
    for (const v of VIDEOS_AJUDA) for (const p of v.passos) {
      expect(p.fala.split(/\s+/).length, `${v.id}.${p.id}`).toBeLessThanOrEqual(32);
    }
  });

  it('todo vídeo foi gravado: tem os segundos de cada passo, o arquivo e a capa', () => {
    const prontos = videosProntos();
    expect(prontos.map((v) => v.id)).toEqual(VIDEOS_AJUDA.map((v) => v.id));
    for (const v of prontos) {
      const mp4 = new URL(`../public/suporte/${v.id}.mp4`, import.meta.url);
      const jpg = new URL(`../public/suporte/${v.id}.jpg`, import.meta.url);
      expect(existsSync(mp4), `${v.id}.mp4`).toBe(true);
      expect(existsSync(jpg), `${v.id}.jpg`).toBe(true);
      // pesado demais gasta o pacote de dados de quem está no campo
      expect(statSync(mp4).size, `${v.id}.mp4`).toBeLessThan(6 * 1024 * 1024);
      // passos em ordem, dentro do vídeo, e com tempo para a pessoa ver cada um
      v.passos.forEach((p, i) => {
        expect(p.seg).toBeGreaterThan(0);
        expect(fimDoPasso(v, i) - p.seg, `${v.id}.${p.id}`).toBeGreaterThan(2);
      });
      expect(v.passos[v.passos.length - 1].seg).toBeLessThan(v.duracao);
      // a ordem do vídeo é a ordem do roteiro
      expect(v.passos.map((p) => p.id)).toEqual(VIDEOS_AJUDA.find((x) => x.id === v.id)!.passos.map((p) => p.id));
    }
  });

  it('todo vídeo tem a narração com a voz pt-BR-AntonioNeural, falando o texto de hoje', () => {
    expect(VOZ_DOS_VIDEOS).toBe('pt-BR-AntonioNeural');
    for (const v of VIDEOS_AJUDA) {
      const t = TEMPOS_VIDEOS[v.id];
      expect(t.voz, v.id).toBe(VOZ_DOS_VIDEOS);
      // mudou uma fala (ou a voz) em ajuda.ts? Grave o vídeo de novo: node scripts/videos-suporte/gravar.ts <id>
      expect(t.falas, `${v.id}: a voz gravada não fala o texto de hoje, grave o vídeo de novo`).toBe(assinaturaDaVoz(v));
      const mp4 = readFileSync(new URL(`../public/suporte/${v.id}.mp4`, import.meta.url));
      expect(temTrilhaDeSom(mp4), `${v.id}.mp4 com som`).toBe(true);
    }
  });

  it('a voz fala a abertura, cada passo e o final; mudar uma fala muda a assinatura', () => {
    const v = VIDEOS_AJUDA.find((x) => x.id === 'pesar')!;
    const falas = falasDoVideo(v);
    expect(falas[0]).toBe('Pesar o gado. Passo a passo.');
    expect(falas.slice(1, -1)).toEqual(v.passos.map((p) => p.fala));
    expect(falas[falas.length - 1]).toBe(FALA_FINAL);
    const mudado = { ...v, passos: v.passos.map((p, i) => (i === 2 ? { ...p, fala: p.fala + ' De novo.' } : p)) };
    expect(assinaturaDaVoz(mudado)).not.toBe(assinaturaDaVoz(v));
    expect(assinaturaDaVoz(v, 'pt-BR-FranciscaNeural')).not.toBe(assinaturaDaVoz(v));
    expect(assinaturaDaVoz(v)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('vídeo sem gravação (ou faltando um passo) não aparece', () => {
    const v = VIDEOS_AJUDA[0];
    const meio = { [v.id]: { duracao: 30, passos: { [v.passos[0].id]: 3 } } };
    expect(videosProntos(meio)).toEqual([]);
    expect(videosProntos({})).toEqual([]);
    expect(Object.keys(TEMPOS_VIDEOS).sort()).toEqual(VIDEOS_AJUDA.map((x) => x.id).sort());
  });
});

describe('levar ao ponto certo do vídeo', () => {
  it('acharPasso pelo código', () => {
    const r = acharPasso('pesar.todo');
    expect(r?.video.id).toBe('pesar');
    expect(r?.passo.id).toBe('todo');
    expect(r?.passo.seg).toBe(TEMPOS_VIDEOS.pesar.passos.todo);
    for (const errado of ['pesar.nada', 'nada.todo', 'pesar', '', null, undefined, 'PESAR.TODO', 'pesar.todo; drop']) {
      expect(acharPasso(errado), String(errado)).toBeNull();
    }
  });

  it('passoNoTempo e fimDoPasso', () => {
    const v = videosProntos().find((x) => x.id === 'pesar')!;
    expect(passoNoTempo(v, 0)).toBe(-1); // abertura
    v.passos.forEach((p, i) => {
      expect(passoNoTempo(v, p.seg)).toBe(i);
      expect(passoNoTempo(v, fimDoPasso(v, i) - 0.2)).toBe(i);
    });
    expect(fimDoPasso(v, v.passos.length - 1)).toBe(v.duracao);
  });

  it('tempoTexto', () => {
    expect(tempoTexto(0)).toBe('0:00');
    expect(tempoTexto(5.9)).toBe('0:05');
    expect(tempoTexto(65)).toBe('1:05');
    expect(tempoTexto(-3)).toBe('0:00');
  });
});

describe('procurar a dúvida (escrita ou falada)', () => {
  const primeira = (t: string) => procurarDuvidas(t)[0]?.id;
  it('acha a dúvida certa do jeito que o pecuarista fala', () => {
    expect(primeira('pesei o lote todo junto na balança')).toBe('loteTodo');
    expect(primeira('como pesar o gado')).toBe('pesar');
    expect(primeira('quanto de ração ponho no cocho')).toBe('quantoTrato');
    expect(primeira('apaguei sem querer')).toBe('apagouSemQuerer');
    expect(primeira('vacina')).toBe('vacina');
    expect(primeira('troquei de celular')).toBe('trocarCelular');
    expect(primeira('morreu um boi')).toBe('morte');
    expect(primeira('vender o gado')).toBe('vender');
    expect(primeira('lançar a venda pela nota fiscal')).toBe('vendaNota');
    expect(primeira('nota do frigorífico')).toBe('vendaNota');
  });
  it('sem acento e com maiúscula também acha', () => {
    expect(primeira('BALANCA LOTE TODO')).toBe('loteTodo');
    expect(primeira('racao no cocho')).toBe('quantoTrato');
  });
  it('texto vazio ou sem sentido não acha nada', () => {
    expect(procurarDuvidas('')).toEqual([]);
    expect(procurarDuvidas('   ')).toEqual([]);
    expect(procurarDuvidas('xyzqwk')).toEqual([]);
  });
});

describe('ajuda de cada tela (botão "?")', () => {
  it('cada tela abre o passo que a explica', () => {
    const casos: Record<string, string | null> = {
      '/': 'comecar.inicio',
      '/mais': 'comecar.menu',
      '/mais?ver=voz': 'comecar.menu',
      '/lotes': 'lote.abrir',
      '/lotes?escolher=saude': 'vacina.lote',
      '/lotes?escolher=venda': 'venda.abrir',
      '/lotes?escolher=compra': 'lote.compra',
      '/lotes?escolher=fase': null,
      '/lotes/novo': 'lote.nome',
      '/lotes/12/editar': 'lote.nome',
      '/lotes/12': 'lote.salvar',
      '/lotes/12?aba=saude': 'vacina.nova',
      '/lotes/12?aba=dinheiro&acao=venda': 'venda.minimo',
      '/lotes/12?aba=pesagens': 'pesar.salvar',
      '/lotes/12/relatorio': 'pesar.relatorio',
      '/pesar': 'pesar.lote',
      '/trato': 'trato.quanto',
      '/trato?ver=abertos': 'trato.abertos',
      '/estoque': 'trato.estoque',
      '/nutricao': 'racao.nova',
      '/nutricao/formula/3': 'racao.ingredientes',
      '/nutricao/ingrediente/novo': 'racao.rotulo',
      '/sanidade': 'vacina.sanidade',
      '/fazenda': 'pasto.fazenda',
      '/pasto': 'pasto.pasto',
      '/pasto/mover': 'pasto.escolher',
      '/financeiro': 'dinheiro.resultado',
      '/financeiro?aba=lancamentos&acao=novo': 'dinheiro.lancar',
      '/financeiro?aba=fixos': 'dinheiro.fixos',
      '/relatorios': 'dinheiro.relatorios',
      '/whatsapp': 'dinheiro.whatsapp',
      '/cria': 'cria.abrir',
      '/cria/evento/parto': 'cria.parto',
      '/lixeira': 'lixeira.lixeira',
      '/nuvem': 'lixeira.nuvem',
      '/consultor': null,
      '/qualquer-coisa': null,
    };
    for (const [tela, esperado] of Object.entries(casos)) {
      const r = ajudaDaTela(tela);
      expect(r, tela).toBe(esperado);
      if (r) expect(acharPasso(r), `${tela} → ${r} (gravado)`).not.toBeNull();
    }
  });

  it('dúvidas da mesma tela: primeiro as do passo, depois as do mesmo vídeo', () => {
    const d = duvidasDoVideo('pesar.todo');
    expect(d[0].id).toBe('loteTodo');
    expect(d.every((x) => x.video?.startsWith('pesar.'))).toBe(true);
    expect(d.length).toBeLessThanOrEqual(5);
    expect(duvidasDoVideo('nada')).toEqual([]);
  });
});

describe('falar com a gente', () => {
  it('contato do suporte', () => {
    expect(CONTATO_SUPORTE.email).toBe('boiforteapp@gmail.com');
    expect(linkWhatsApp(CONTATO_SUPORTE.whatsapp, 'oi')).toBe('https://wa.me/5563984484457?text=oi');
    expect(linkTelefone(CONTATO_SUPORTE.telefone)).toBe('tel:+5563984484457');
    expect(telefoneTexto(CONTATO_SUPORTE.telefone)).toBe('(63) 98448-4457');
    expect(telefoneTexto('556332150000')).toBe('(63) 3215-0000');
  });
  it('número incompleto (sem 55 e DDD) não vira botão', () => {
    expect(linkWhatsApp('', 'oi')).toBeNull();
    expect(linkWhatsApp('98448-4457', 'oi')).toBeNull();
    expect(linkTelefone('984484457')).toBeNull();
  });
  it('mensagem pronta leva só a dúvida, a versão e a tela (nada da fazenda), com tamanho limitado', () => {
    const m = mensagemSuporte('Não consigo pesar', '/pesar');
    expect(m).toContain('Minha dúvida: Não consigo pesar');
    expect(m).toContain('tela /pesar');
    expect(mensagemSuporte('x'.repeat(2000)).length).toBeLessThan(700);
    const link = linkWhatsApp('5563984484457', m)!;
    expect(decodeURIComponent(link.split('text=')[1])).toBe(m);
    const mail = linkEmail('boiforteapp@gmail.com', 'Ajuda & dúvida', 'a=b\nc');
    expect(mail).toBe('mailto:boiforteapp@gmail.com?subject=Ajuda%20%26%20d%C3%BAvida&body=a%3Db%0Ac');
  });
});

describe('IA do Consultor indica o vídeo', () => {
  it('o manual da IA tem as dúvidas, os códigos dos passos e o jeito de responder', () => {
    const m = manualParaIA();
    expect(m).toContain('VIDEO: codigo');
    for (const c of codigos) expect(m).toContain(c);
    for (const d of DUVIDAS_AJUDA) expect(m).toContain(d.pergunta);
    expect(m.length).toBeLessThan(30_000); // vai em toda pergunta: precisa ser curto (custo)
  });

  it('tira a linha "VIDEO:" do fim e só aceita código que existe', () => {
    expect(separarVideoDaResposta('Toque em Pesar.\nVIDEO: pesar.todo')).toEqual({ texto: 'Toque em Pesar.', video: 'pesar.todo' });
    expect(separarVideoDaResposta('Toque em Pesar.\n\nVídeo: [pesar.umaum].')).toEqual({ texto: 'Toque em Pesar.', video: 'pesar.umaum' });
    expect(separarVideoDaResposta('Toque em Pesar.\nvideo: PESAR.TODO')).toEqual({ texto: 'Toque em Pesar.', video: 'pesar.todo' });
    // código inventado: some a linha, fica sem vídeo
    expect(separarVideoDaResposta('Oi.\nVIDEO: pesar.voar')).toEqual({ texto: 'Oi.', video: null });
    expect(separarVideoDaResposta('Oi.\nVIDEO: javascript:alert(1)')).toEqual({ texto: 'Oi.\nVIDEO: javascript:alert(1)', video: null });
    // sem a linha, nada muda
    expect(separarVideoDaResposta('O vídeo de pesagem ajuda.')).toEqual({ texto: 'O vídeo de pesagem ajuda.', video: null });
  });
});
