// Aceite dos termos neste celular. Quem guarda a prova (versão, data, IP, aparelho) é o servidor;
// aqui fica só a lembrança de que esta conta já aceitou a versão atual, para o app abrir sem internet,
// e o aceite feito sem sinal, que sobe quando a internet voltar.
import { useEffect, useState } from 'react';
import { VERSAO_LEGAL } from './documentos';
import { aceitarTermosNoServidor, faltaNoServidor, meuAceite, registrarAcesso, type Conta } from '../nuvem/cliente';

const CHAVE = 'boiforte-termos-aceitos';
const CHAVE_ACESSO = 'boiforte-acesso-registrado';

export interface AceiteLocal { usuario: string; versao: string; em: string; enviado: boolean }

function ler(): AceiteLocal[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.usuario === 'string' && typeof x.versao === 'string') : [];
  } catch { return []; }
}
function gravar(l: AceiteLocal[]) { try { localStorage.setItem(CHAVE, JSON.stringify(l.slice(-20))); } catch { /* sem armazenamento */ } }

/** O aceite desta conta guardado no celular (qualquer versão; a mais nova). */
export function aceiteLocal(usuario: string): AceiteLocal | null {
  return ler().filter((x) => x.usuario === usuario).pop() ?? null;
}
export const aceitouVersaoAtual = (usuario: string) => aceiteLocal(usuario)?.versao === VERSAO_LEGAL;

export function guardarAceite(usuario: string, enviado: boolean, em = new Date().toISOString()) {
  gravar([...ler().filter((x) => x.usuario !== usuario), { usuario, versao: VERSAO_LEGAL, em, enviado }]);
}

/**
 * Manda ao servidor o aceite que ficou guardado sem sinal. Devolve true se o servidor já tem.
 * Sem internet ou sem a função no servidor (migração ainda não rodada), continua guardado e tenta depois.
 */
export async function enviarAceitePendente(usuario: string): Promise<boolean> {
  const a = aceiteLocal(usuario);
  if (!a || a.versao !== VERSAO_LEGAL) return false;
  if (a.enviado) return true;
  try {
    await aceitarTermosNoServidor(a.versao, a.em);
    guardarAceite(usuario, true, a.em);
    return true;
  } catch { return false; }
}

/** Aceite tocado agora: tenta mandar na hora; sem sinal, guarda para mandar depois (e deixa usar o app). */
export async function aceitarAgora(usuario: string): Promise<'enviado' | 'guardado'> {
  const em = new Date().toISOString();
  guardarAceite(usuario, false, em);
  try {
    await aceitarTermosNoServidor(VERSAO_LEGAL, em);
    guardarAceite(usuario, true, em);
    return 'enviado';
  } catch (e) {
    if (!faltaNoServidor(e) && !/Sem internet|Failed to fetch|network/i.test((e as Error)?.message ?? '')) {
      // O servidor recusou (ex.: versão que ele não conhece). Fica guardado para tentar de novo depois.
      // eslint-disable-next-line no-console
      console.warn('aceite', (e as Error)?.message);
    }
    return 'guardado';
  }
}

/** Registro de acesso (Marco Civil): no máximo um pedido a cada 6 horas por celular; falha não atrapalha. */
export async function registrarAcessoDeVezEmQuando(agora = Date.now()) {
  try {
    const ult = Number(localStorage.getItem(CHAVE_ACESSO) ?? 0);
    if (agora - ult < 6 * 3600_000) return;
    await registrarAcesso();
    localStorage.setItem(CHAVE_ACESSO, String(agora));
  } catch { /* sem internet ou sem a função: tenta na próxima */ }
}

export type EstadoAceite = 'ok' | 'pedir' | 'verificando';

/**
 * A conta já aceitou a versão atual? Primeiro olha o celular (abre sem internet); se não, pergunta ao servidor
 * (aceitou em outro celular?) por até 3 segundos e, sem resposta, mostra a tela de aceite.
 */
export function useAceite(conta: Conta | null): { estado: EstadoAceite; aceitou: () => void } {
  const id = conta?.id ?? null;
  const [estado, setEstado] = useState<EstadoAceite>(() => (!id || aceitouVersaoAtual(id) ? 'ok' : 'verificando'));
  useEffect(() => {
    if (!id) { setEstado('ok'); return; }
    let fim = false;
    const tentarPendente = () => { enviarAceitePendente(id).catch(() => {}); registrarAcessoDeVezEmQuando().catch(() => {}); };
    if (aceitouVersaoAtual(id)) {
      setEstado('ok');
      tentarPendente();
      window.addEventListener('online', tentarPendente);
      return () => { window.removeEventListener('online', tentarPendente); };
    }
    setEstado('verificando');
    const t = setTimeout(() => { if (!fim) setEstado((e) => (e === 'verificando' ? 'pedir' : e)); }, 3000);
    meuAceite().then((r) => {
      if (fim) return;
      if (r?.versao === VERSAO_LEGAL) { guardarAceite(id, true, r.aceito_em ?? undefined); setEstado('ok'); registrarAcessoDeVezEmQuando().catch(() => {}); }
      else setEstado('pedir');
    }).catch(() => { if (!fim) setEstado('pedir'); });
    return () => { fim = true; clearTimeout(t); };
  }, [id]);
  return { estado, aceitou: () => setEstado('ok') };
}
