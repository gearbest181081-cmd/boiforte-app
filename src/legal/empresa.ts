// Quem oferece o BoiForteApp. Estes dados aparecem nos Termos, na Política de Privacidade e nas páginas públicas.
// A lei do comércio eletrônico (Decreto nº 7.962/2013, art. 2º) obriga mostrar nome empresarial e CNPJ (ou nome e CPF)
// e endereço. Campo vazio aparece como "[a preencher: ...]".
// ATENÇÃO: mudar qualquer campo muda o texto aceito; suba VERSAO_LEGAL em documentos.ts e gere a migração
// da versão nova (npm run gerar-legais), senão o teste de versão falha.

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

/**
 * Fornecedores que recebem dados (a Política de Privacidade, item 4, diz que a lista fica em Menu › Meus dados).
 * Fica fora do texto aceito para poder trocar de fornecedor sem pedir novo aceite: ao trocar, atualize aqui.
 */
export const FORNECEDORES: { nome: string; para: string; onde: string }[] = [
  { nome: 'Supabase', para: 'Banco de dados, login, fotos na nuvem e envio dos e-mails de entrada', onde: 'Servidores em São Paulo (empresa dos EUA)' },
  { nome: 'Anthropic', para: 'Inteligência artificial da leitura por foto e do Consultor (plano Pro, só quando você usa)', onde: 'EUA' },
  { nome: 'Meta (WhatsApp)', para: 'Resumo e avisos no WhatsApp, só se você ligar', onde: 'EUA' },
  { nome: 'Google e Apple', para: 'Entrar com Google ou Apple e reconhecimento de voz do celular', onde: 'EUA' },
  { nome: 'Esri', para: 'Mapa de satélite', onde: 'EUA' },
  { nome: 'Copernicus (União Europeia)', para: 'Imagens de satélite do pasto (recebe só o contorno dos piquetes)', onde: 'União Europeia' },
  { nome: 'GitHub', para: 'Hospedagem do app e do site', onde: 'EUA' },
  { nome: 'Asaas', para: 'Cobrança da assinatura (Pix Automático, boleto e cartão de crédito); instituição de pagamento autorizada pelo Banco Central', onde: 'Brasil' },
  { nome: 'Resend', para: 'E-mails de aviso da assinatura (fim do teste, antes de cada cobrança e fim do contrato)', onde: 'EUA' },
];
