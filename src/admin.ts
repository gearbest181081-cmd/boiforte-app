// Painel do administrador: as contas do app em grupos, o resumo do topo, a busca, a situação de cada assinatura
// em palavras, os avisos (plano da fazenda diferente do que a conta paga), os valores sugeridos ao mudar o plano
// e a planilha. Quem decide quem é administrador, o que ele vê e o que muda é o servidor
// (20261220120000_painel_administrador.sql); aqui só se organiza o que ele mandou.
import { PLANOS, PRAZOS, PRECO_PESSOA_A_MAIS, dataBrasil, diasAte, nomePlano, reais, type Prazo } from './assinatura';
import { dataCel, type Tabela } from './exportar';
import type { ContaAdmin, FazendaAdmin, MudancaAssinatura } from './nuvem/cliente';

export type Grupo = 'pagando' | 'atrasada' | 'teste' | 'teste_acabou' | 'cortesia' | 'encerrada' | 'equipe' | 'sem_assinatura';
export type Filtro = 'todas' | Grupo;

/** Grupos na ordem dos botões de filtro (o nome cabe no botão). */
export const GRUPOS: { id: Grupo; nome: string; explica: string }[] = [
  { id: 'pagando', nome: 'Pagando', explica: 'Assinatura paga e em dia.' },
  { id: 'teste', nome: 'Em teste', explica: 'Teste grátis de 30 dias ainda valendo.' },
  { id: 'teste_acabou', nome: 'Teste acabou', explica: 'O teste grátis terminou e a conta não assinou.' },
  { id: 'atrasada', nome: 'Atrasadas', explica: 'Assinatura paga, mas o período pago já passou.' },
  { id: 'cortesia', nome: 'Cortesia', explica: 'Acesso liberado sem cobrança.' },
  { id: 'encerrada', nome: 'Encerradas', explica: 'Assinatura encerrada.' },
  { id: 'equipe', nome: 'Equipe', explica: 'Da equipe de uma fazenda: usa o plano do dono e não paga.' },
  { id: 'sem_assinatura', nome: 'Sem aceite', explica: 'Entrou, mas ainda não aceitou os termos (o teste começa no aceite).' },
];
export const nomeGrupo = (g: Filtro) => (g === 'todas' ? 'Todas' : GRUPOS.find((x) => x.id === g)!.nome);

const antesDe = (iso: string | null | undefined, agora: number) => !!iso && Date.parse(iso) <= agora;
/** dd/mm/aaaa no horário de Brasília. */
export const diaBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** Em que grupo a conta está agora. */
export function grupoDaConta(c: ContaAdmin, agora: number): Grupo {
  const a = c.assinatura;
  switch (a?.situacao) {
    case 'ativa': return a.pago_ate && antesDe(a.pago_ate, agora) ? 'atrasada' : 'pagando';
    case 'cortesia': return 'cortesia';
    case 'encerrada': return 'encerrada';
    case 'teste':
      if (c.coberta_por) return 'equipe';
      return a.teste_ate && antesDe(a.teste_ate, agora) ? 'teste_acabou' : 'teste';
    default: return c.coberta_por ? 'equipe' : 'sem_assinatura';
  }
}

export type Nivel = 'bom' | 'atencao' | 'ruim' | 'neutro';
export interface Situacao { grupo: Grupo; titulo: string; detalhe: string; nivel: Nivel }

const prazoDe = (meses: number | null | undefined) => (meses === 12 ? 'contrato de 12 meses' : meses === 24 ? 'contrato de 24 meses' : 'mês a mês');
const pessoasAMais = (n: number | null | undefined) => (n ? ` + ${n} pessoa${n > 1 ? 's' : ''}` : '');

/** A assinatura da conta em palavras, para o cartão da lista. */
export function situacaoDaConta(c: ContaAdmin, agora: number): Situacao {
  const grupo = grupoDaConta(c, agora);
  const a = c.assinatura;
  const plano = `${nomePlano(a?.plano)}${pessoasAMais(a?.pessoas_extras)}`;
  const valor = a?.valor_mensal != null ? ` · ${reais(Number(a.valor_mensal))}/mês` : '';
  switch (grupo) {
    case 'pagando': {
      const ate = a?.pago_ate ? `Pago até ${diaBr(a.pago_ate)}` : 'Sem data de vencimento';
      const contrato = a?.meses_contrato && a.contrato_ate ? ` · contrato até ${diaBr(a.contrato_ate)}` : '';
      return { grupo, nivel: 'bom', titulo: `${plano}${valor}`, detalhe: `${ate} · ${prazoDe(a?.meses_contrato)}${contrato} · ${a?.renovacao_automatica ? 'renova sozinha' : 'não renova'}` };
    }
    case 'atrasada': {
      const d = -diasAte(a!.pago_ate!, agora);
      return { grupo, nivel: 'ruim', titulo: `${plano} · pagamento atrasado`, detalhe: `Pago até ${diaBr(a!.pago_ate!)} (${d <= 0 ? 'hoje' : d === 1 ? 'há 1 dia' : `há ${d} dias`})${valor}` };
    }
    case 'teste': {
      if (!a?.teste_ate) return { grupo, nivel: 'bom', titulo: 'Teste grátis', detalhe: '' };
      const d = diasAte(a.teste_ate, agora);
      return { grupo, nivel: d <= 7 ? 'atencao' : 'bom', titulo: `Teste grátis: ${d <= 0 ? 'último dia' : d === 1 ? 'falta 1 dia' : `faltam ${d} dias`}`, detalhe: `Vai até ${diaBr(a.teste_ate)}` };
    }
    case 'teste_acabou': return { grupo, nivel: 'ruim', titulo: 'Teste grátis acabou', detalhe: `Acabou em ${diaBr(a!.teste_ate!)} e não assinou` };
    case 'cortesia': return { grupo, nivel: 'bom', titulo: `Cortesia${a?.plano ? ` · ${plano}` : ''}`, detalhe: 'Sem cobrança' };
    case 'encerrada': return { grupo, nivel: 'ruim', titulo: 'Assinatura encerrada', detalhe: a?.plano ? `Era ${plano}` : '' };
    case 'equipe': return { grupo, nivel: 'neutro', titulo: `Equipe da fazenda ${c.coberta_por}`, detalhe: 'Usa o plano do dono e não paga' };
    case 'sem_assinatura': return { grupo, nivel: 'neutro', titulo: 'Ainda não aceitou os termos', detalhe: 'O teste grátis começa quando aceitar' };
  }
}

/** O que merece atenção na conta: plano da fazenda diferente do pago, IA sem pagar, gente pausada, pedidos. */
export function avisosDaConta(c: ContaAdmin, agora: number): string[] {
  const g = grupoDaConta(c, agora);
  const a = c.assinatura;
  const l: string[] = [];
  const paga = g === 'pagando' || g === 'cortesia';
  for (const f of c.fazendas.filter((x) => x.papel === 'dono')) {
    if (paga && a?.plano && f.plano !== a.plano) l.push(`A fazenda ${f.nome} está no ${nomePlano(f.plano)}, mas a assinatura é ${nomePlano(a.plano)}.`);
    else if (!paga && f.plano === 'pro') l.push(`A fazenda ${f.nome} está no Pro (com IA) sem assinatura paga.`);
    if (g === 'pagando' && a && f.usuarios_extras !== (a.pessoas_extras ?? 0)) {
      l.push(`A fazenda ${f.nome} tem ${f.usuarios_extras} vaga(s) a mais; a assinatura paga ${a.pessoas_extras ?? 0}.`);
    }
  }
  for (const f of c.fazendas) {
    const pausados = f.pessoas - f.limite;
    if (f.papel === 'dono' && pausados > 0) l.push(`Fazenda ${f.nome}: ${pausados} pessoa(s) pausada(s) por falta de vaga.`);
    if (f.pausado) l.push(`Está pausado na fazenda ${f.nome} (equipe passou do limite do plano).`);
  }
  if (!c.email_confirmado) l.push('E-mail ainda não confirmado.');
  if (c.pedidos_abertos) l.push(`${c.pedidos_abertos} pedido(s) de dados ou de assinatura em aberto.`);
  return l;
}

export interface Resumo {
  total: number;
  porGrupo: Record<Grupo, number>;
  pagandoBasico: number; pagandoPro: number;
  /** soma do valor por mês das contas pagando em dia */
  receitaMes: number;
  testeAcabaEm7: number;
  novas30: number;
  fazendas: number; fazendasPro: number;
  pedidosAbertos: number;
}

export function resumoDasContas(contas: ContaAdmin[], agora: number): Resumo {
  const porGrupo = Object.fromEntries(GRUPOS.map((g) => [g.id, 0])) as Record<Grupo, number>;
  const r: Resumo = { total: contas.length, porGrupo, pagandoBasico: 0, pagandoPro: 0, receitaMes: 0, testeAcabaEm7: 0, novas30: 0, fazendas: 0, fazendasPro: 0, pedidosAbertos: 0 };
  const fazendas = new Map<string, string>();
  for (const c of contas) {
    const g = grupoDaConta(c, agora);
    porGrupo[g]++;
    if (g === 'pagando') {
      if (c.assinatura?.plano === 'pro') r.pagandoPro++; else r.pagandoBasico++;
      r.receitaMes += Number(c.assinatura?.valor_mensal ?? 0);
    }
    if (g === 'teste' && c.assinatura?.teste_ate && diasAte(c.assinatura.teste_ate, agora) <= 7) r.testeAcabaEm7++;
    if (agora - Date.parse(c.criada_em) <= 30 * 86400000) r.novas30++;
    r.pedidosAbertos += c.pedidos_abertos ?? 0;
    for (const f of c.fazendas) fazendas.set(f.id, f.plano);
  }
  r.receitaMes = Math.round(r.receitaMes * 100) / 100;
  r.fazendas = fazendas.size;
  r.fazendasPro = [...fazendas.values()].filter((p) => p === 'pro').length;
  return r;
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Contas do grupo escolhido que têm todas as palavras da busca no e-mail, no nome ou no nome de uma fazenda. */
export function filtrarContas(contas: ContaAdmin[], filtro: Filtro, busca: string, agora: number): ContaAdmin[] {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  return contas.filter((c) => {
    if (filtro !== 'todas' && grupoDaConta(c, agora) !== filtro) return false;
    if (!palavras.length) return true;
    const onde = semAcento([c.email, c.nome ?? '', ...c.fazendas.map((f) => f.nome)].join(' '));
    return palavras.every((p) => onde.includes(p));
  });
}

// ---------- mudar o plano ----------

export interface FormPlano {
  situacao: MudancaAssinatura['situacao'];
  plano: 'basico' | 'pro';
  prazo: Prazo;
  extras: number;
  /** AAAA-MM-DD */
  pagoAte: string;
  testeAte: string;
  renovacao: boolean;
  aplicarFazendas: boolean;
}

/** Soma dias a uma data AAAA-MM-DD (ou a hoje, no horário de Brasília). */
export function maisDias(dias: number, de?: string, agora = Date.now()): string {
  const base = de ?? dataBrasil(agora);
  const d = new Date(base + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
/** Um mês depois (mesmo dia do mês seguinte; 31/01 vira o último dia de fevereiro). */
export function maisUmMes(agora = Date.now()): string {
  const [a, m, d] = dataBrasil(agora).split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** O formulário já vem com o que a conta tem hoje (ou o mais comum: pagar mês a mês, por um mês). */
export function formInicial(c: ContaAdmin, agora: number): FormPlano {
  const a = c.assinatura;
  const fazendaDono = c.fazendas.find((f) => f.papel === 'dono');
  const futuro = (iso: string | null | undefined) => (iso && Date.parse(iso) > agora ? dataBrasil(iso) : null);
  const prazo = PRAZOS.find((p) => p.meses === (a?.meses_contrato ?? 0))?.id ?? 'mensal';
  return {
    situacao: a?.situacao ?? 'ativa',
    plano: a?.plano ?? fazendaDono?.plano ?? 'basico',
    prazo,
    extras: a?.pessoas_extras ?? fazendaDono?.usuarios_extras ?? 0,
    pagoAte: (a?.situacao === 'ativa' ? futuro(a.pago_ate) : null) ?? maisUmMes(agora),
    testeAte: futuro(a?.teste_ate) ?? maisDias(30, undefined, agora),
    renovacao: a?.situacao === 'ativa' ? !!a.renovacao_automatica : true,
    aplicarFazendas: true,
  };
}

const centavos = (v: number) => Math.round(v * 100) / 100;
/** Preço por mês do plano no prazo, com as pessoas a mais (o que os Termos de Serviço dizem). */
export const valorDoPlano = (plano: 'basico' | 'pro', prazo: Prazo, extras: number) =>
  centavos(PLANOS.find((p) => p.id === plano)!.precos[prazo] + Math.max(0, extras) * PRECO_PESSOA_A_MAIS);

/** Fim do dia AAAA-MM-DD no horário de Brasília (o dia inteiro vale). */
export const fimDoDia = (dia: string) => `${dia}T23:59:59-03:00`;

/** O pedido que vai para o servidor. `valor` vazio = o preço da tabela. */
export function mudancaDoForm(usuario: string, f: FormPlano, valor: number | null): MudancaAssinatura {
  const ativa = f.situacao === 'ativa';
  const meses = (PRAZOS.find((p) => p.id === f.prazo)?.meses ?? 0) as 0 | 12 | 24;
  return {
    usuario,
    situacao: f.situacao,
    plano: f.situacao === 'teste' ? null : f.plano,
    extras: ativa || f.situacao === 'cortesia' ? Math.max(0, Math.min(48, Math.round(f.extras))) : 0,
    valor: ativa ? valor ?? valorDoPlano(f.plano, f.prazo, f.extras) : null,
    pagoAte: ativa ? fimDoDia(f.pagoAte) : null,
    renovacao: ativa && f.renovacao,
    testeAte: f.situacao === 'teste' ? fimDoDia(f.testeAte) : null,
    meses: ativa ? meses : 0,
    valorSemContrato: ativa && meses ? valorDoPlano(f.plano, 'mensal', f.extras) : null,
    aplicarFazendas: f.aplicarFazendas,
  };
}

/** "a, b e c" */
const lista = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

/** O que vai acontecer, em poucas frases, para conferir antes de salvar. `fazendasDono`: as fazendas em que a conta é dona. */
export function resumoDaMudanca(m: MudancaAssinatura, email: string, fazendasDono: FazendaAdmin[]): string {
  const plano = `${nomePlano(m.plano)}${pessoasAMais(m.extras)}`;
  let t: string;
  switch (m.situacao) {
    case 'ativa': t = `${email}: pagando o ${plano}, ${reais(m.valor ?? 0)} por mês, ${prazoDe(m.meses)}, pago até ${diaBr(m.pagoAte!)}${m.renovacao ? ', renova sozinha' : ', sem renovar'}.`; break;
    case 'cortesia': t = `${email}: cortesia (sem cobrança) no ${plano}.`; break;
    case 'teste': t = `${email}: teste grátis até ${diaBr(m.testeAte!)}.`; break;
    case 'encerrada': t = `${email}: assinatura encerrada.`; break;
  }
  if (m.aplicarFazendas && fazendasDono.length) {
    const paga = m.situacao === 'ativa' || m.situacao === 'cortesia';
    const extras = paga ? m.extras : 0;
    const fz = paga ? `${nomePlano(m.plano)}${pessoasAMais(m.extras)}` : 'Básico, sem pessoas a mais';
    const nomes = lista(fazendasDono.map((f) => f.nome));
    t += ` ${fazendasDono.length === 1 ? `A fazenda ${nomes} fica` : `As fazendas ${nomes} ficam`} no ${fz}.`;
    // Quem passa do limite novo fica pausado (o servidor decide quem: os donos primeiro, depois quem entrou antes).
    const pausam = fazendasDono.reduce((n, f) => n + Math.max(0, f.pessoas - (2 + extras)), 0);
    if (pausam) t += ` ${pausam === 1 ? '1 pessoa da equipe passa do limite e fica pausada' : `${pausam} pessoas da equipe passam do limite e ficam pausadas`} até liberar vaga.`;
  }
  return t;
}

// ---------- planilha ----------

const dia = (iso: string | null | undefined) => (iso ? dataCel(dataBrasil(iso)) : null);

/** Planilha do Excel com uma aba das contas e outra das fazendas. */
export function planilhaDasContas(contas: ContaAdmin[], agora: number): Tabela[] {
  const linhas = contas.map((c) => {
    const a = c.assinatura;
    const s = situacaoDaConta(c, agora);
    return [
      c.email, c.nome ?? '', nomeGrupo(s.grupo), a?.plano ? nomePlano(a.plano) : '', a?.situacao === 'ativa' ? prazoDe(a.meses_contrato) : '',
      a?.pessoas_extras ?? 0, a?.situacao === 'ativa' && a.valor_mensal != null ? Number(a.valor_mensal) : null,
      a?.situacao === 'ativa' ? dia(a.pago_ate) : null, a?.situacao === 'teste' ? dia(a.teste_ate) : null,
      a?.situacao === 'ativa' ? (a.renovacao_automatica ? 'sim' : 'não') : '',
      c.fazendas.map((f) => `${f.nome} (${f.papel}, ${nomePlano(f.plano)})`).join('; '),
      dia(c.criada_em), dia(c.ultima_entrada), c.termos ?? 'não aceitou', c.pedidos_abertos || null,
    ];
  });
  const fazendas = new Map<string, ContaAdmin['fazendas'][number]>();
  for (const c of contas) for (const f of c.fazendas) if (!fazendas.has(f.id)) fazendas.set(f.id, f);
  return [
    {
      titulo: 'Contas',
      cabecalho: ['E-mail', 'Nome', 'Situação', 'Plano', 'Prazo', 'Pessoas a mais', 'Valor por mês (R$)', 'Pago até', 'Teste até', 'Renova sozinha', 'Fazendas', 'Conta criada', 'Último acesso', 'Termos aceitos', 'Pedidos em aberto'],
      linhas,
    },
    {
      titulo: 'Fazendas',
      cabecalho: ['Fazenda', 'Dono', 'Plano', 'Pessoas a mais', 'Pessoas na equipe', 'Vagas do plano', 'Fotos no mês', 'Cota de fotos', 'Registros'],
      linhas: [...fazendas.values()].sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR')).map((f) => [
        f.nome, f.dono ?? '', nomePlano(f.plano), f.usuarios_extras, f.pessoas, f.limite, f.fotos_mes, f.cota_foto || null, f.registros,
      ]),
    },
  ];
}
