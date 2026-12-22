// Regras da tela de pesagem que não dependem do navegador.
export interface LinhaPeso { brinco: string; peso: string }

/** Peso vivo por cabeça que o app aceita (kg): fora disso é erro de digitação, de voz ou de leitura. */
export const PESO_MIN = 20, PESO_MAX = 1500;

const chave = (b: string) => b.trim().toUpperCase();

/**
 * Linhas da pesagem por brinco com os brincos cadastrados do lote. O que já foi digitado fica: um brinco que chega da
 * nuvem no meio da pesagem (outro celular cadastrou) só entra na lista, sem apagar os pesos de quem está no curral.
 */
export function juntarBrincos(linhas: LinhaPeso[], brincos: string[]): LinhaPeso[] {
  const digitadas = linhas.filter((l) => l.brinco.trim() || l.peso.trim());
  const cadastrados = new Set(brincos.map(chave));
  const ja = new Set(digitadas.map((l) => chave(l.brinco)));
  // sem peso e fora do cadastro (saiu do lote ou foi renomeado): sai da lista
  const ficam = digitadas.filter((l) => l.peso.trim() || cadastrados.has(chave(l.brinco)));
  const novos = brincos.filter((b) => !ja.has(chave(b))).map((brinco) => ({ brinco, peso: '' }));
  const todas = [...ficam, ...novos];
  if (!ficam.some((l) => l.peso.trim())) todas.sort((a, b) => a.brinco.localeCompare(b.brinco, 'pt-BR', { numeric: true }));
  return todas.length ? todas : [{ brinco: '', peso: '' }];
}
