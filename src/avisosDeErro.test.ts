// Erro que nenhuma tela tratou vira aviso para a pessoa (antes sumia e nada aparecia na tela), sempre em português simples.
import { describe, it, expect } from 'vitest';
import { ERRO_SEM_ESPACO, ERRO_SEM_INTERNET, mensagemDeErro } from './erros';
import { erro, ErroServidor, faltaNoServidor } from './nuvem/cliente';
import { ErroGeo } from './geo';
import { ErroMapa } from './importarMapa';
import { ArquivoBloqueado } from './tipoArquivo';
import { ErroValidacao } from './validar';

describe('mensagem do erro não tratado', () => {
  it('erro do app (validação ou Error com texto) aparece como está', () => {
    expect(mensagemDeErro(new ErroValidacao('Custo fixo: "valorMensal" fora do limite (0 a 100000000).'))).toBe('Custo fixo: "valorMensal" fora do limite (0 a 100000000).');
    expect(mensagemDeErro(new Error('Informe ao menos um animal com peso.'))).toBe('Informe ao menos um animal com peso.');
  });
  it('erro técnico (navegador, biblioteca, defeito) vira um texto simples', () => {
    const dexie = Object.assign(new Error('Failed to execute \'get\' on \'IDBObjectStore\''), { name: 'DataError' });
    expect(mensagemDeErro(dexie)).toBe('Não deu certo. Tente de novo.');
    expect(mensagemDeErro(new TypeError('x is undefined'))).toBe('Não deu certo. Tente de novo.');
    for (const v of [undefined, null, 'texto solto', 42, {}, new Error('')]) expect(mensagemDeErro(v)).toBe('Não deu certo. Tente de novo.');
  });
  it('erro das partes do app que têm tipo próprio (mapa, coordenada, arquivo recusado) aparece como está', () => {
    expect(mensagemDeErro(new ErroGeo('Coordenada fora do Brasil.'))).toBe('Coordenada fora do Brasil.');
    expect(mensagemDeErro(new ErroMapa('Este mapa não tem áreas.'))).toBe('Este mapa não tem áreas.');
    expect(mensagemDeErro(new ArquivoBloqueado('Este arquivo é um programa.', 'programa'))).toBe('Este arquivo é um programa.');
  });
  it('celular sem espaço: diz o que fazer (o Dexie embrulha o erro do navegador)', () => {
    const cheio = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
    expect(mensagemDeErro(cheio)).toBe(ERRO_SEM_ESPACO);
    expect(mensagemDeErro(Object.assign(new Error('Transaction aborted'), { name: 'AbortError', inner: cheio }))).toBe(ERRO_SEM_ESPACO);
  });
  it('sem internet no meio de uma busca', () => {
    expect(mensagemDeErro(new TypeError('Failed to fetch'))).toBe(ERRO_SEM_INTERNET);
    expect(mensagemDeErro(new TypeError('Load failed'))).toBe(ERRO_SEM_INTERNET);
    expect(mensagemDeErro(new TypeError('Failed to fetch dynamically imported module: https://x/assets/pdf-abc.js'))).not.toMatch(/fetch|module|https/);
  });
});

describe('erro que vem do servidor', () => {
  it('mensagem escrita por nós no banco (raise exception) aparece como está', () => {
    expect(erro({ code: 'P0001', message: 'Só o dono pode mudar o papel.' }).message).toBe('Só o dono pode mudar o papel.');
    // mesmo que tenha uma palavra que parece técnica
    expect(erro({ code: 'P0001', message: 'Muitas buscas no satélite. Tente mais tarde.' }).message).toContain('satélite');
  });
  it('erro técnico do banco não aparece para a pessoa: só o código, para o suporte', () => {
    const e = erro({ code: '23505', message: 'duplicate key value violates unique constraint "membros_pkey"' });
    expect(e.message).toBe('Não deu certo no servidor (código 23505). Tente de novo daqui a pouco.');
    expect((e as ErroServidor).tecnico).toContain('membros_pkey'); // só para o app decidir; não vai para a tela
    expect(mensagemDeErro(e)).toBe(e.message);
    expect(erro({ message: 'permission denied for table convites' }).message).not.toContain('convites');
  });
  it('função que ainda não existe no servidor: o app reconhece e a pessoa lê um texto simples', () => {
    const e = erro({ code: 'PGRST202', message: 'Could not find the function public.admin_contas without parameters in the schema cache' });
    expect(faltaNoServidor(e)).toBe(true);
    expect(e.message).not.toMatch(/function|schema|public/);
    expect(faltaNoServidor(erro({ code: 'P0001', message: 'Só o administrador vê o painel.' }))).toBe(false);
  });
  it('entrada: senha errada, e-mail que não recebe, sem sinal', () => {
    expect(erro({ message: 'Invalid login credentials' }).message).toContain('E-mail ou senha errados');
    expect(erro({ message: 'Error sending magic link email' }).message).toContain('Não consegui mandar o e-mail');
    expect(erro({ message: 'TypeError: Failed to fetch' }).message).toBe(ERRO_SEM_INTERNET);
    expect(erro({ code: '57014', message: 'canceling statement due to statement timeout' }).message).toContain('demorou');
  });
});
