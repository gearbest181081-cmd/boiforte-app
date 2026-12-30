// O que o app guarda FORA do banco do celular e que é da pessoa ou da fazenda, não do aparelho:
// conversa com o Consultor (tem números da fazenda), WhatsApp do dono, nome, assinatura, fotos do satélite.
// Trocou de conta neste celular, apagou todos os dados ou apagou a conta: isto some junto com o banco.
// (Chave nova do localStorage com dado da pessoa ou da fazenda? Ponha aqui. O teste rastros.test.ts confere.)

/** Dados da fazenda. */
export const RASTROS_DA_FAZENDA = ['boiforte-consultor', 'boiforte-whats-dono', 'boiforte-fazenda-ativa'] as const;
/** Dados de quem estava na conta. */
export const RASTROS_DA_CONTA = [
  ...RASTROS_DA_FAZENDA, 'boiforte-consultor-dados', 'boiforte-meu-nome', 'boiforte-ultimo-email', 'boiforte-assinatura',
  'boiforte-avisos-assinatura', 'boiforte-admin', 'boiforte-acesso-registrado',
] as const;
/** Ficam no aparelho: preferências de tela, ou respostas já guardadas por conta (id sem outros dados). */
export const FICAM_NO_APARELHO = [
  'boiforte-sessao', 'boiforte-conta-do-celular', 'boiforte-cadastrar-senha', 'boiforte-tem-senha', 'boiforte-termos-aceitos', 'boiforte-provedores',
  'boiforte-oferta-fazenda', 'boiforte-pergunta-exemplo', 'boiforte-modo-exemplo', 'boiforte-saiu-do-exemplo', 'boiforte-loja', 'boiforte-mic-usos',
  'boiforte-galeria-ok', 'boiforte-aviso-instalar', 'boiforte-aviso-loja', 'boiforte-aviso-cookies', 'boiforte-ajuda-som', 'boiforte-abrir-perfil',
  'boiforte-convidado', // sessionStorage: "sou da equipe" na porta do pagamento (só o id da conta, até fechar o app)
] as const;
/** Fotos do satélite dos piquetes (Cache do navegador). */
export const CACHE_SATELITE = 'boiforte-satelite';

export async function limparRastros(quais: readonly string[] = RASTROS_DA_CONTA): Promise<void> {
  for (const k of quais) try { localStorage.removeItem(k); } catch { /* sem armazenamento */ }
  try { if (typeof caches !== 'undefined') await caches.delete(CACHE_SATELITE); } catch { /* sem cache */ }
}
