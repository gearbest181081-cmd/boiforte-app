// Quem oferece o BoiForteApp. Estes dados aparecem nos Termos, na Política de Privacidade e nas páginas públicas.
// A lei do comércio eletrônico (Decreto nº 7.962/2013, art. 2º) obriga mostrar nome empresarial e CNPJ (ou nome e CPF)
// e endereço. Campo vazio aparece como "[a preencher: ...]".
// ATENÇÃO: mudar qualquer campo muda o texto aceito; suba VERSAO_LEGAL em documentos.ts e gere a migração
// da versão nova (npm run versao-legal), senão o teste de versão falha.

export const EMPRESA = {
  /** Nome empresarial (razão social) ou, sem empresa, o nome completo da pessoa responsável. */
  razaoSocial: 'Dhyan Carlos Antônio da Silva',
  /** "CNPJ nº 00.000.000/0001-00" ou, pessoa física, "pessoa física, CPF nº 000.000.000-00". */
  documento: 'pessoa física',
  /** Endereço para correspondência. */
  endereco: 'Av. Maranhão, nº 2394, Centro, Gurupi (TO), CEP 77410-020',
  email: 'boiforteapp@gmail.com',
  site: 'https://boiforteapp.com.br',
  /** Encarregado de dados (LGPD, art. 41). Vazio = o contato é o e-mail acima. */
  encarregado: '',
};
