# Privacidade e termos do BoiForteApp

Os textos que valem para os clientes ficam em `src/legal/` e aparecem em três lugares, sempre iguais:

| Texto | No app | Página pública |
| --- | --- | --- |
| Política de Privacidade | Menu › Termos e políticas | [privacidade.html](public/privacidade.html) |
| Termos de Uso | Menu › Termos e políticas | [termos.html](public/termos.html) |
| Termos de Serviço (assinatura e teste grátis) | Menu › Termos e políticas | [termos-de-servico.html](public/termos-de-servico.html) |
| Política de Reembolso e Cancelamento | Menu › Termos e políticas | [reembolso.html](public/reembolso.html) |
| Aviso de Cookies | aviso na primeira abertura | [cookies.html](public/cookies.html) |
| Como apagar sua conta | Menu › Meus dados e privacidade | [excluir-conta.html](public/excluir-conta.html) |

No site: `https://boiforteapp.com.br/privacidade.html` etc. (o endereço que vai na Google Play e na App Store).

## Como mudar um texto

1. Edite o `.md` em `src/legal/`. Nome, CPF/CNPJ, endereço e e-mail ficam em `src/legal/empresa.ts`.
2. Mudou algo que o cliente precisa aceitar de novo? Troque `VERSAO_LEGAL` e `VIGENCIA` em `src/legal/documentos.ts`.
   Na próxima abertura, cada pessoa vê "Atualizamos os termos" e aceita de novo.
3. Rode `npm run gerar-legais`: refaz as páginas públicas e o bloco da versão na migração (com o resumo SHA-256 de cada texto).
   Versão nova = **migração nova** com o bloco da versão (copie o bloco `INICIO VERSAO LEGAL` da última migração).
4. Mudança de preço ou de regra da assinatura: avisar os assinantes com 30 dias (Termos de Serviço, item 6).

## Onde fica a prova do aceite

No servidor (Supabase), tabela `aceites`: conta, e-mail, versão, data e hora (do servidor e do celular), IP e aparelho.
Fica guardada por 5 anos depois que a conta é apagada (defesa em processo, LGPD art. 16 e 7º VI). Ninguém pelo app
consegue mudar ou apagar. A pessoa vê os próprios aceites em *Menu › Meus dados e privacidade*.

Sem o aceite da versão atual, o app não abre e o servidor não deixa a conta entrar numa fazenda.

## Pedidos dos titulares (LGPD art. 18)

O cliente faz o pedido em *Menu › Meus dados e privacidade* (ou por e-mail) e recebe um protocolo. Os pedidos ficam
na tabela `solicitacoes`, com prazo de 15 dias. Como responder: ver [CONFIGURAR.md](CONFIGURAR.md), seção 7.
