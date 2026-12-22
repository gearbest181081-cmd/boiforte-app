// Última conferência antes de publicar: o que qualquer pessoa vê ao inspecionar o site (F12) não pode ter chave secreta,
// e-mail de gente, registro no console nem o código original. O build para se achar algo (scripts/montarSite.mjs).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** E-mail que aparece de propósito: o do suporte. */
const EMAILS_PUBLICOS = new Set(['boiforteapp@gmail.com']);
/** Chaves e senhas que nunca podem ir para o site. A chave do Supabase que vai no app é a pública (sb_publishable_). */
const SEGREDOS = [
  [/sb_secret_[A-Za-z0-9_-]{8,}/g, 'chave secreta do Supabase'],
  [/sk-ant-[A-Za-z0-9_-]{8,}/g, 'chave da Anthropic'],
  [/\$aact_[A-Za-z0-9_]{8,}/g, 'chave da Asaas'],
  [/\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{12,}/g, 'chave do Resend'],
  [/\bEAA[A-Za-z0-9]{60,}/g, 'chave do WhatsApp (Meta)'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}/g, 'chave do GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/g, 'chave da AWS'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, 'chave privada'],
];

/** JWT de serviço (o Supabase antigo tinha a chave secreta neste formato: "role":"service_role"). */
function jwtDeServico(texto) {
  return [...texto.matchAll(/\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)].some((m) => {
    try { return JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role !== 'anon'; } catch { return false; }
  });
}

/** O que este arquivo publicado mostra e não devia (lista vazia = tudo certo). Nunca devolve a chave inteira. */
export function vazamentos(nome, texto) {
  const achados = [];
  for (const [re, oque] of SEGREDOS) for (const m of texto.matchAll(re)) achados.push(`${oque} (${m[0].slice(0, 10)}…)`);
  if (jwtDeServico(texto)) achados.push('chave secreta do Supabase (formato antigo)');
  if (/sourceMappingURL=/.test(texto)) achados.push('ligação com o código original (sourceMappingURL)');
  for (const m of texto.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|br|net|org|app|io|gov|me)\b/g)) {
    if (!EMAILS_PUBLICOS.has(m[0].toLowerCase()) && !/@(?:exemplo|example)\./i.test(m[0])) achados.push(`e-mail ${m[0]}`);
  }
  // Leitor de PDF pronto (pdf.worker.min) vem de fora e já compactado: não passa pela limpeza do build.
  if (/\.m?js$/.test(nome) && !/pdf\.worker/.test(nome) && /\bconsole\.(?:log|warn|error|info|debug|table|trace)\(/.test(texto)) achados.push('registro no console do navegador');
  return achados;
}

/** Confere todos os arquivos de texto da pasta publicada. */
export function conferirPasta(pasta) {
  const problemas = [];
  const olhar = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) olhar(p);
      else if (/\.map$/.test(n)) problemas.push(`${relative(pasta, p)}: código original (.map) publicado`);
      else if (/\.(html|m?js|css|json|webmanifest|xml|txt|svg)$/.test(n)) for (const a of vazamentos(n, readFileSync(p, 'utf8'))) problemas.push(`${relative(pasta, p)}: ${a}`);
    }
  };
  olhar(pasta);
  return problemas;
}
