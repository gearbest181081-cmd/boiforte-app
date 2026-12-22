// GERADO por `npm run gerar-funcoes` a partir de src/resumoDia.ts (e das contas que ele usa).
// Não edite à mão: mude src/resumoDia.ts e rode o comando de novo. O teste whatsappFuncao.test.ts confere.
// src/calc.ts
var DIA_MS = 864e5;
var saltoDe = (b) => b.salto && Number.isFinite(b.salto) ? b.salto : 0;
function diaNum(data) {
  const [a, m, d] = data.split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, d) / DIA_MS);
}
function diasEntre(inicio, fim) {
  return diaNum(fim) - diaNum(inicio);
}
function somaDias(data, dias) {
  const d = new Date((diaNum(data) + Math.round(dias)) * DIA_MS);
  return d.toISOString().slice(0, 10);
}
function gmd(a, b) {
  const dias = diasEntre(a.data, b.data);
  if (dias <= 0) return null;
  return (b.peso - a.peso - saltoDe(b)) / dias;
}
function ordenar(pontos) {
  return [...pontos].sort((x, y) => diaNum(x.data) - diaNum(y.data));
}
function periodos(pontos) {
  const p = ordenar(pontos);
  const out = [];
  for (let i = 1; i < p.length; i++) {
    out.push({
      de: p[i - 1],
      ate: p[i],
      dias: diasEntre(p[i - 1].data, p[i].data),
      ganho: p[i].peso - p[i - 1].peso - saltoDe(p[i]),
      gmd: gmd(p[i - 1], p[i])
    });
  }
  return out;
}
function resumo(pontos) {
  const p = ordenar(pontos);
  if (p.length === 0) {
    return { pesoInicial: null, pesoAtual: null, dataUltima: null, gmdTotal: null, gmdUltimo: null, ganhoTotal: null, diasAcompanhados: 0 };
  }
  const prim = p[0];
  const ult = p[p.length - 1];
  const per = periodos(p);
  const saltos = p.slice(1).reduce((s, x) => s + saltoDe(x), 0);
  const ganhoTotal = ult.peso - prim.peso - saltos;
  const diasTotal = diasEntre(prim.data, ult.data);
  return {
    pesoInicial: prim.peso,
    pesoAtual: ult.peso,
    dataUltima: ult.data,
    gmdTotal: p.length > 1 && diasTotal > 0 ? ganhoTotal / diasTotal : null,
    gmdUltimo: per.length ? per[per.length - 1].gmd : null,
    ganhoTotal,
    diasAcompanhados: diasEntre(prim.data, ult.data)
  };
}
function projetar(pontos, pesoAlvo2, gmdMeta) {
  const r = resumo(pontos);
  if (r.pesoAtual == null || r.dataUltima == null || !(pesoAlvo2 > 0)) return null;
  let gmdUsado = 0;
  let origemGmd = "meta";
  if (r.gmdUltimo != null && r.gmdUltimo > 0) {
    gmdUsado = r.gmdUltimo;
    origemGmd = "ultimo";
  } else if (r.gmdTotal != null && r.gmdTotal > 0) {
    gmdUsado = r.gmdTotal;
    origemGmd = "total";
  } else if (gmdMeta != null && gmdMeta > 0) {
    gmdUsado = gmdMeta;
    origemGmd = "meta";
  }
  if (r.pesoAtual >= pesoAlvo2) {
    return { gmdUsado, origemGmd, diasFaltando: 0, dataPrevista: r.dataUltima, jaAtingiu: true };
  }
  if (!gmdUsado) return null;
  const diasFaltando = Math.ceil((pesoAlvo2 - r.pesoAtual) / gmdUsado);
  return { gmdUsado, origemGmd, diasFaltando, dataPrevista: somaDias(r.dataUltima, diasFaltando), jaAtingiu: false };
}
function desvioMeta(gmdReal, gmdMeta) {
  if (gmdReal == null || gmdMeta == null || gmdMeta <= 0) return null;
  return (gmdReal - gmdMeta) / gmdMeta;
}
var nf = (min, max) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: min, maximumFractionDigits: max });
var fmtGmd = (v) => v == null || !Number.isFinite(v) ? "\u2014" : `${nf(3, 3).format(v)} kg/dia`;
var fmtNum = (v, casas = 1) => v == null || !Number.isFinite(v) ? "\u2014" : nf(0, casas).format(v);
var fmtPct = (v) => v == null || !Number.isFinite(v) ? "\u2014" : `${v > 0 ? "+" : ""}${nf(0, 0).format(v * 100)}%`;
function fmtData(iso) {
  if (!iso) return "\u2014";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

// src/alertas.ts
var DIAS_SEM_PESAR = 35;
function alertasDoLote(lote, pontos, hoje) {
  if (lote.encerrado) return [];
  const out = [];
  const r = resumo(pontos);
  const pesar = lote.id != null ? `/pesar/${lote.id}` : void 0;
  const ver = lote.id != null ? `/lotes/${lote.id}` : void 0;
  if (r.pesoAtual == null) {
    out.push({ nivel: "atencao", titulo: `${lote.nome}: sem pesagem`, texto: "Fa\xE7a a primeira pesagem para o app calcular o GMD e a proje\xE7\xE3o.", para: pesar });
    return out;
  }
  const gmdRef = r.gmdUltimo ?? r.gmdTotal;
  if (gmdRef != null && gmdRef < 0) {
    out.push({ nivel: "ruim", titulo: `${lote.nome} perdeu peso`, texto: `O lote perdeu peso na \xFAltima pesagem (${fmtGmd(gmdRef)}). Confira pasto, \xE1gua, cocho e sanidade.`, para: ver });
  } else {
    const d = desvioMeta(gmdRef, lote.gmdMeta);
    if (d != null && d <= -0.1) {
      out.push({
        nivel: "ruim",
        titulo: `${lote.nome} est\xE1 ${fmtPct(-d).replace("+", "")} abaixo do GMD projetado`,
        texto: `Ganho atual de ${fmtGmd(gmdRef)} contra meta de ${fmtGmd(lote.gmdMeta)}. Verifique se o pasto est\xE1 bem manejado, a \xE1gua limpa e o suplemento sendo consumido.`,
        para: ver
      });
    } else if (d != null && d >= 0.1) {
      out.push({ nivel: "bom", titulo: `${lote.nome} acima da meta`, texto: `Ganho de ${fmtGmd(gmdRef)}, ${fmtPct(d)} acima da meta. Bom trabalho!`, para: ver });
    }
  }
  const semPesar = diasEntre(r.dataUltima, hoje);
  if (semPesar >= DIAS_SEM_PESAR) {
    out.push({ nivel: "atencao", titulo: `${lote.nome}: ${semPesar} dias sem pesar`, texto: `\xDAltima pesagem em ${fmtData(r.dataUltima)}. Pese de novo para acompanhar o ganho.`, para: pesar });
  }
  if (lote.pesoAlvo) {
    const p = projetar(pontos, lote.pesoAlvo, lote.gmdMeta);
    if (p?.jaAtingiu) {
      out.push({ nivel: "bom", titulo: `${lote.nome} atingiu o peso alvo`, texto: `Peso m\xE9dio de ${Math.round(r.pesoAtual)} kg. Hora de planejar a venda ou a pr\xF3xima fase.`, para: ver });
    } else if (p && diasEntre(hoje, p.dataPrevista) <= 30) {
      out.push({ nivel: "atencao", titulo: `${lote.nome} perto do peso alvo`, texto: `Previs\xE3o de chegar a ${lote.pesoAlvo} kg em ${fmtData(p.dataPrevista)}. Comece a negociar a sa\xEDda.`, para: ver });
    }
  }
  return out;
}
var ORDEM = { ruim: 0, atencao: 1, bom: 2 };
function ordenarAlertas(a) {
  return [...a].sort((x, y) => ORDEM[x.nivel] - ORDEM[y.nivel]);
}

// src/nutricao.ts
var EXTRAS = ["fb", "cobre", "manganes", "sodio", "monensina"];
var ADITIVOS = ["monensina"];
var TIPOS = {
  sal_mineral: { nome: "Sal mineral", descricao: "Mistura mineral, consumo ~0,05% PV", consumoPctPV: 5e-4, base: "mn", caP: { min: 1, max: 3 } },
  proteinado: { nome: "Proteinado", descricao: "Proteico-mineral, consumo ~0,1% PV", consumoPctPV: 1e-3, base: "mn", pb: { min: 30, max: 50 }, ndt: { min: 35, max: 65 }, caP: { min: 1.2, max: 4 }, ureiaMax: 15 },
  proteico_energetico: { nome: "Proteico energ\xE9tico", descricao: "Consumo ~0,3% a 0,5% PV", consumoPctPV: 3e-3, base: "mn", pb: { min: 18, max: 32 }, ndt: { min: 55, max: 75 }, caP: { min: 1.2, max: 4 }, ureiaMax: 8 },
  rip: { nome: "RIP (recria intensiva a pasto)", descricao: "Ra\xE7\xE3o de recria, consumo ~0,5% a 1% PV", consumoPctPV: 7e-3, base: "mn", pb: { min: 16, max: 24 }, ndt: { min: 65, max: 80 }, caP: { min: 1.2, max: 3 }, ureiaMax: 3 },
  tip: { nome: "TIP (termina\xE7\xE3o intensiva a pasto)", descricao: "Consumo ~1,5% a 2% PV", consumoPctPV: 0.015, base: "mn", pb: { min: 13, max: 18 }, ndt: { min: 70, max: 82 }, caP: { min: 1.2, max: 3 }, ureiaMax: 1.5 },
  creep: { nome: "Creep feeding", descricao: "Bezerro ao p\xE9 da vaca, consumo ~0,5% a 1% PV", consumoPctPV: 7e-3, base: "mn", pb: { min: 18, max: 24 }, ndt: { min: 70, max: 82 }, caP: { min: 1.2, max: 3 }, ureiaMax: 0 },
  confinamento: { nome: "Confinamento (dieta total)", descricao: "Volumoso + concentrado, consumo ~2,2% a 2,5% PV na MS", consumoPctPV: 0.023, base: "ms", pb: { min: 12, max: 15 }, ndt: { min: 68, max: 80 }, caP: { min: 1.5, max: 3 }, ureiaMax: 1.2 },
  outro: { nome: "Outro", descricao: "Sem faixa de refer\xEAncia", consumoPctPV: 3e-3, base: "mn" }
};
var FASES_FORMULA = {
  cria: { nome: "Cria", curto: "Cria", descricao: "Vacas, bezerros ao p\xE9 e creep" },
  rip: { nome: "RIP (recria)", curto: "RIP", descricao: "Recria: da desmama at\xE9 ~13@" },
  tip: { nome: "TIP (termina\xE7\xE3o)", curto: "TIP", descricao: "Termina\xE7\xE3o: engorda para o abate" }
};
var LISTA_FASES_FORMULA = Object.keys(FASES_FORMULA);
var PADRAO_POR_NOME = () => new Map(INGREDIENTES_PADRAO.map((i) => [i.nome, i]));
var padraoPorNome = null;
function valorExtra(ing, k) {
  const v = ing[k];
  if (v != null && Number.isFinite(v)) return v;
  padraoPorNome ??= PADRAO_POR_NOME();
  const padrao = padraoPorNome.get(ing.nome)?.[k];
  return padrao ?? (ADITIVOS.includes(k) ? 0 : void 0);
}
function calcularFormula(itens, ingredientes) {
  const mapa = new Map(ingredientes.map((i) => [i.id, i]));
  const validos = itens.filter((i) => i.qtd > 0);
  const total = validos.reduce((s, i) => s + i.qtd, 0);
  const mn = { ms: 0, pb: 0, ndt: 0, ca: 0, p: 0 };
  let custoKg = 0, ureiaPct = 0;
  const faltando = [];
  const ex = Object.fromEntries(EXTRAS.map((k) => [k, { mn: 0, ms: 0, informado: false, semDado: 0 }]));
  const inclusao = validos.map((it) => {
    const ing = mapa.get(it.ingredienteId);
    const frac = total > 0 ? it.qtd / total : 0;
    if (!ing) {
      faltando.push(it.ingredienteId);
      return { ingredienteId: it.ingredienteId, pct: frac * 100, kgPorTon: frac * 1e3, custo: 0 };
    }
    mn.ms += frac * ing.ms;
    mn.pb += frac * ing.pb;
    mn.ndt += frac * ing.ndt;
    mn.ca += frac * ing.ca;
    mn.p += frac * ing.p;
    custoKg += frac * ing.preco;
    ureiaPct += frac * (ing.ureia ? 100 : ing.ureiaTeor ?? 0);
    for (const k of EXTRAS) {
      const v = valorExtra(ing, k);
      if (v == null) ex[k].semDado++;
      else {
        ex[k].mn += frac * v;
        ex[k].informado = true;
      }
    }
    return { ingredienteId: it.ingredienteId, pct: frac * 100, kgPorTon: frac * 1e3, custo: frac * ing.preco };
  });
  const f = mn.ms > 0 ? 100 / mn.ms : 0;
  for (const k of EXTRAS) ex[k].ms = ex[k].mn * f;
  return {
    totalKg: total,
    inclusao,
    mn,
    ms: { pb: mn.pb * f, ndt: mn.ndt * f, ca: mn.ca * f, p: mn.p * f },
    caP: mn.p > 0 ? mn.ca / mn.p : null,
    custoKg,
    ureiaPct,
    ingredientesFaltando: faltando,
    extras: ex
  };
}
function maoDeObraKg(maoDeObraTon) {
  return maoDeObraTon != null && Number.isFinite(maoDeObraTon) && maoDeObraTon > 0 ? maoDeObraTon / 1e3 : 0;
}
function custoKgDaFormula(f, r) {
  if (f.modo === "batida" && f.custoEstoque != null) return f.custoEstoque;
  return (r?.custoKg ?? 0) + maoDeObraKg(f.maoDeObraTon);
}
var INGREDIENTES_PADRAO = [
  { nome: "Milho gr\xE3o mo\xEDdo", ms: 88, pb: 8, ndt: 78, ca: 0.03, p: 0.25, preco: 1.2, fb: 2.2, cobre: 3, manganes: 7, sodio: 0.02, monensina: 0 },
  { nome: "Farelo de soja", ms: 89, pb: 45, ndt: 73, ca: 0.3, p: 0.58, preco: 2.67, fb: 6, cobre: 15, manganes: 35, sodio: 0.03, monensina: 0 },
  { nome: "Sorgo gr\xE3o mo\xEDdo", ms: 88, pb: 9, ndt: 72, ca: 0.03, p: 0.29, preco: 1, fb: 2.5, cobre: 5, manganes: 15, sodio: 0.02, monensina: 0 },
  { nome: "Farelo de algod\xE3o 38%", ms: 90, pb: 38, ndt: 62, ca: 0.2, p: 1, preco: 1.9, fb: 12, cobre: 17, manganes: 20, sodio: 0.05, monensina: 0 },
  { nome: "Caro\xE7o de algod\xE3o", ms: 91, pb: 21, ndt: 76, ca: 0.14, p: 0.55, preco: 1.3, fb: 22, cobre: 8, manganes: 13, sodio: 0.03, monensina: 0 },
  { nome: "DDG de milho", ms: 90, pb: 30, ndt: 77, ca: 0.05, p: 0.8, preco: 1.6, fb: 7.5, cobre: 6, manganes: 18, sodio: 0.15, monensina: 0 },
  { nome: "Polpa c\xEDtrica", ms: 88, pb: 6, ndt: 70, ca: 1.6, p: 0.1, preco: 1.1, fb: 12, cobre: 6, manganes: 7, sodio: 0.08, monensina: 0 },
  { nome: "Silagem de milho", ms: 32, pb: 2.4, ndt: 21, ca: 0.08, p: 0.07, preco: 0.25, fb: 7, cobre: 1.5, manganes: 9, sodio: 5e-3, monensina: 0 },
  { nome: "Ureia pecu\xE1ria", ms: 98, pb: 281, ndt: 0, ca: 0, p: 0, preco: 4.5, ureia: true, fb: 0, cobre: 0, manganes: 0, sodio: 0, monensina: 0 },
  { nome: "Calc\xE1rio calc\xEDtico", ms: 100, pb: 0, ndt: 0, ca: 37, p: 0, preco: 0.4, fb: 0, cobre: 0, manganes: 0, sodio: 0.05, monensina: 0 },
  { nome: "Sal comum (cloreto de s\xF3dio)", ms: 100, pb: 0, ndt: 0, ca: 0, p: 0, preco: 1, fb: 0, cobre: 0, manganes: 0, sodio: 39, monensina: 0 }
];

// src/pontos.ts
function pontosDoLote(pesagens, lote) {
  const ord = [...pesagens].sort((a, b) => a.data.localeCompare(b.data) || (a.criadoEm ?? 0) - (b.criadoEm ?? 0));
  const pts = ord.map((p) => ({ data: p.data, peso: p.pesoMedio }));
  for (const e of lote?.entradas ?? []) {
    const s = saltoDaEntrada(e, lote.controle);
    if (!s) continue;
    const i = ord.findIndex((p) => p.data > e.data || p.data === e.data && (p.criadoEm ?? 0) >= e.criadoEm);
    if (i >= 0) pts[i].salto = (pts[i].salto ?? 0) + s;
  }
  return ordenar(pts);
}
function saltoDaEntrada(e, controle) {
  if (controle === "individual") return 0;
  if (!(e.pesoMedio && e.pesoMedio > 0 && e.pesoLote && e.pesoLote > 0 && e.cabecasAntes > 0 && e.cabecas > 0)) return 0;
  return e.cabecas * (e.pesoMedio - e.pesoLote) / (e.cabecasAntes + e.cabecas);
}

// src/trato.ts
function cabecasDoTrato(lote, data, saidas = []) {
  const entraram = (lote.entradas ?? []).filter((e) => e.data > data).reduce((t, e) => t + e.cabecas, 0);
  const sairam = saidas.filter((v) => v.loteId === lote.id && v.data > data).reduce((t, v) => t + v.cabecas, 0);
  return Math.max(0, lote.qtdCabecas - entraram + sairam);
}
function dietaNoDia(lote, data, formulas) {
  const depois = [...lote.fases ?? []].sort((a, b) => a.data.localeCompare(b.data)).find((m) => m.data > data);
  if (!depois) return { formula: formulas.find((f) => f.id === lote.formulaId) ?? null, consumoLote: lote.consumoPctPV ?? null };
  return { formula: depois.dieta && formulas.find((f) => f.nome.slice(0, 80) === depois.dieta) || null, consumoLote: null };
}
function pesoDoDia(pontos, data, gmdMeta) {
  const ate = pontos.filter((p) => p.data <= data);
  const r = resumo(ate);
  if (r.pesoAtual == null || r.dataUltima == null) return null;
  const ultimaPesagem = { data: r.dataUltima, peso: r.pesoAtual };
  const dias = diasEntre(r.dataUltima, data);
  const [gmd2, origemGmd] = r.gmdUltimo != null && r.gmdUltimo > 0 ? [r.gmdUltimo, "ultimo"] : r.gmdTotal != null && r.gmdTotal > 0 ? [r.gmdTotal, "total"] : gmdMeta && gmdMeta > 0 ? [gmdMeta, "meta"] : [0, "nenhum"];
  if (dias <= 0) return { peso: r.pesoAtual, origem: "pesagem", ultimaPesagem, dias: 0, gmd: gmd2, origemGmd };
  return { peso: r.pesoAtual + gmd2 * dias, origem: "estimado", ultimaPesagem, dias, gmd: gmd2, origemGmd };
}
function contaTrato(opcoes) {
  const peso = pesoDoDia(opcoes.pontos, opcoes.data, opcoes.gmdMeta);
  const doLote = opcoes.consumoLote != null && opcoes.consumoLote > 0;
  const consumoPctPV = doLote ? opcoes.consumoLote : opcoes.consumoFormula ?? 0;
  const base = opcoes.tipo && TIPOS[opcoes.tipo]?.base || "mn";
  const msMistura = base === "ms" && opcoes.resultado && opcoes.resultado.mn.ms > 0 ? opcoes.resultado.mn.ms : null;
  const cabecas2 = Math.max(0, opcoes.cabecas || 0);
  const consumoFormulaPctPV = opcoes.consumoFormula != null && opcoes.consumoFormula > 0 ? opcoes.consumoFormula : null;
  const base0 = { peso, consumoPctPV, origemConsumo: doLote ? "lote" : "formula", consumoFormulaPctPV, base, msMistura, kgCabMs: null, kgCab: 0, cabecas: cabecas2, kgTotal: 0 };
  let falta = null;
  if (!peso) falta = "Pese o lote para o app saber quanto dar.";
  else if (!(consumoPctPV > 0)) falta = "Falta o consumo em % do peso vivo (na f\xF3rmula ou no cart\xE3o Nutri\xE7\xE3o do lote).";
  else if (base === "ms" && !msMistura) falta = "A f\xF3rmula n\xE3o tem a mat\xE9ria seca dos ingredientes: confira em Nutri\xE7\xE3o.";
  else if (cabecas2 === 0) falta = "O lote est\xE1 sem cabe\xE7as.";
  if (falta || !peso) return { ...base0, falta };
  const kgBase = peso.peso * consumoPctPV;
  const kgCab = base === "ms" ? kgBase / (msMistura / 100) : kgBase;
  return { ...base0, kgCabMs: base === "ms" ? kgBase : null, kgCab, kgTotal: kgCab * cabecas2, falta: null };
}

// src/estoque.ts
function saldo(movs) {
  return movs.reduce((s, m) => s + (m.tipo === "entrada" ? m.kg : m.tipo === "saida" ? -m.kg : m.kg), 0);
}
function consumoMedioDia(movs, hoje, janela = 14) {
  const ini = somaDias(hoje, -janela + 1);
  const saidas = movs.filter((m) => m.tipo === "saida" && m.data >= ini && m.data <= hoje);
  if (!saidas.length) return 0;
  const primeiro = saidas.reduce((a, m) => m.data < a ? m.data : a, hoje);
  const dias = Math.max(1, Math.min(janela, diasEntre(primeiro, hoje) + 1));
  return saidas.reduce((s, m) => s + m.kg, 0) / dias;
}
function situacao(movs, hoje, diasAlerta = 7, consumoPlanejado = 0) {
  const s = saldo(movs);
  const historico = consumoMedioDia(movs, hoje);
  const consumoDia = historico > 0 ? historico : consumoPlanejado;
  if (s <= 1e-4 && consumoDia > 0) return { saldoKg: s, consumoDia, diasRestantes: 0, acabaEm: hoje, nivel: "ruim", texto: "Acabou. Compre ou bata mais." };
  if (s <= 1e-4) return { saldoKg: s, consumoDia, diasRestantes: null, acabaEm: null, nivel: "parado", texto: "Sem estoque." };
  if (consumoDia <= 0) return { saldoKg: s, consumoDia, diasRestantes: null, acabaEm: null, nivel: "parado", texto: "Sem consumo registrado." };
  const dias = s / consumoDia;
  const acabaEm = somaDias(hoje, Math.floor(dias));
  if (dias <= diasAlerta / 2) return { saldoKg: s, consumoDia, diasRestantes: dias, acabaEm, nivel: "ruim", texto: `Acaba em ${Math.floor(dias)} dia(s).` };
  if (dias <= diasAlerta) return { saldoKg: s, consumoDia, diasRestantes: dias, acabaEm, nivel: "atencao", texto: `Acaba em ${Math.floor(dias)} dias. Hora de repor.` };
  return { saldoKg: s, consumoDia, diasRestantes: dias, acabaEm, nivel: "bom", texto: `D\xE1 para ${Math.floor(dias)} dias.` };
}

// src/sanidade.ts
var TIPOS_SANIDADE = {
  vacina: "Vacina",
  vermifugo: "Verm\xEDfugo",
  carrapaticida: "Carrapaticida / mosca",
  antibiotico: "Antibi\xF3tico / medicamento",
  vitamina: "Vitamina / mineral injet\xE1vel",
  exame: "Exame / teste",
  outro: "Outro"
};
function proximaData(l, hoje) {
  const ano = Number(hoje.slice(0, 4));
  const fmt = (a) => {
    const ultimo = new Date(Date.UTC(a, l.mes, 0)).getUTCDate();
    return `${a}-${String(l.mes).padStart(2, "0")}-${String(Math.min(l.dia, ultimo)).padStart(2, "0")}`;
  };
  const esteAno = fmt(ano);
  return esteAno >= hoje ? esteAno : fmt(ano + 1);
}
function pendenciasSanidade(eventos, lembretes, hoje, janela = 7) {
  const out = [];
  for (const e of eventos) {
    if (e.feito) continue;
    const d = diasEntre(hoje, e.data);
    if (d < 0) out.push({ nivel: "ruim", titulo: `${TIPOS_SANIDADE[e.tipo]} atrasado${e.nomeLote ? `: ${e.nomeLote}` : ""}`, texto: `${e.produto} estava marcado para ${e.data.split("-").reverse().join("/")} (${-d} dia(s) de atraso).`, data: e.data, loteId: e.loteId });
    else if (d <= janela) out.push({ nivel: "atencao", titulo: `${TIPOS_SANIDADE[e.tipo]}${e.nomeLote ? `: ${e.nomeLote}` : ""} ${d === 0 ? "hoje" : `em ${d} dia(s)`}`, texto: `${e.produto} em ${e.data.split("-").reverse().join("/")}.`, data: e.data, loteId: e.loteId });
  }
  for (const l of lembretes) {
    const p = proximaData(l, hoje);
    const d = diasEntre(hoje, p);
    if (d <= l.antecedenciaDias) out.push({ nivel: d <= 3 ? "ruim" : "atencao", titulo: l.titulo, texto: `Prazo em ${p.split("-").reverse().join("/")}${d === 0 ? " (hoje)" : ` (faltam ${d} dias)`}.`, data: p });
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}
function eventosSanidadeAtivos(eventos, lotes, grupos, animais = []) {
  const lote = new Map(lotes.map((l) => [l.id, l]));
  const grupo = new Map(grupos.map((g) => [g.id, g]));
  const animal = new Map(animais.map((a) => [a.id, a]));
  const out = [];
  for (const e of eventos) {
    if (e.loteId) {
      const l = lote.get(e.loteId);
      if (l && !l.encerrado) out.push({ ...e, nomeLote: l.nome });
      continue;
    }
    const a = e.animalId ? animal.get(e.animalId) : void 0;
    const g = grupo.get(e.grupoId ?? a?.grupoId ?? -1);
    if (g?.encerrado) continue;
    if (a && (a.ativo === false || a.saida || a.loteId && lote.get(a.loteId)?.encerrado)) continue;
    if (a) out.push({ ...e, nomeLote: `animal ${a.brinco}` });
    else if (g) out.push({ ...e, nomeLote: g.nome });
  }
  return out;
}

// src/cria.ts
var GESTACAO_DIAS = 290;
var IDADE_DESMAMA_DIAS = 210;
var PESO_NASCER_PADRAO = 32;
var VACAS_POR_TOURO = 25;
var IEP_LONGO_DIAS = 450;
var MESMO_PARTO_DIAS = 30;
var CATEGORIAS_CRIA = { matriz: "Matriz", novilha: "Novilha", touro: "Touro", bezerro: "Bezerro(a)" };
var METODOS_MONTA = {
  monta: "Monta natural (touro)",
  ia: "Insemina\xE7\xE3o (IA)",
  iatf: "IATF (insemina\xE7\xE3o em tempo fixo)",
  ia_repasse: "IA/IATF com repasse de touro"
};
var ehCria = (a) => a.grupoId != null && !a.loteId;
var ativoCria = (a) => ehCria(a) && a.ativo && !a.saida;
var cabecas = (a) => Math.max(1, a.qtd ?? 1);
function idadeDias(a, hoje) {
  return a.nascimento ? Math.max(0, diasEntre(a.nascimento, hoje)) : null;
}
function rotuloAnimal(a) {
  if ((a.qtd ?? 1) > 1) return `${a.nome || a.brinco} (${a.qtd} cab)`;
  return a.nome ? `${a.brinco} \xB7 ${a.nome}` : a.brinco;
}
function p205(peso, idadeDias2, pesoNascer = PESO_NASCER_PADRAO) {
  if (idadeDias2 < 120 || idadeDias2 > 330) return null;
  return Math.round(((peso - pesoNascer) / idadeDias2 * 205 + pesoNascer) * 10) / 10;
}
function partoNaEpoca(data, estacoes) {
  if (!estacoes.length) return null;
  return estacoes.some((e) => data >= somaDias(e.inicio, GESTACAO_DIAS - 20) && data <= somaDias(e.fim, GESTACAO_DIAS + 20));
}
function historicoMatriz(m, eventos, animais, desmamas, estacoes, hoje) {
  const ev = eventos.filter((e) => e.matrizId === m.id).sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  const porId = new Map(animais.map((a) => [a.id, a]));
  const pesoDesm = /* @__PURE__ */ new Map();
  for (const d of desmamas) for (const it of d.itens) pesoDesm.set(it.animalId, { peso: it.peso, idade: it.idadeDias });
  const crias = [];
  const partos = ev.filter((e) => e.tipo === "parto");
  for (const p of partos) {
    const b = p.bezerroId ? porId.get(p.bezerroId) : void 0;
    const d = p.bezerroId ? pesoDesm.get(p.bezerroId) : void 0;
    crias.push({
      bezerroId: p.bezerroId,
      data: p.data,
      sexo: b?.sexo === "macho" || b?.sexo === "femea" ? b.sexo : void 0,
      natimorto: p.partoTipo === "natimorto",
      pesoDesmama: d?.peso,
      p205: d ? p205(d.peso, d.idade, b?.pesoNascer ?? void 0) : null,
      foraEpoca: (() => {
        const n = partoNaEpoca(p.data, estacoes);
        return n == null ? null : !n;
      })()
    });
  }
  for (const b of animais) {
    if (b.maeId !== m.id || !b.nascimento || partos.some((p) => p.bezerroId === b.id)) continue;
    const d = pesoDesm.get(b.id);
    const n = partoNaEpoca(b.nascimento, estacoes);
    crias.push({ bezerroId: b.id, data: b.nascimento, sexo: b.sexo === "macho" || b.sexo === "femea" ? b.sexo : void 0, natimorto: false, pesoDesmama: d?.peso, p205: d ? p205(d.peso, d.idade, b.pesoNascer ?? void 0) : null, foraEpoca: n == null ? null : !n });
  }
  crias.sort((a, b) => a.data < b.data ? -1 : 1);
  const machos = crias.filter((c) => c.sexo === "macho").length, femeas = crias.filter((c) => c.sexo === "femea").length;
  const ieps = [];
  let parto = crias[0]?.data;
  for (const c of crias.slice(1)) {
    const dias = diasEntre(parto, c.data);
    if (dias <= MESMO_PARTO_DIAS) continue;
    ieps.push(dias);
    parto = c.data;
  }
  const diagnosticos = ev.filter((e) => e.tipo === "diagnostico" && e.resultado).map((e) => ({ data: e.data, resultado: e.resultado }));
  const ultimoParto = crias.length ? crias[crias.length - 1].data : null;
  const ultimoAborto = ev.filter((e) => e.tipo === "aborto").pop()?.data ?? null;
  const ultDiag = diagnosticos[diagnosticos.length - 1];
  const perdeu = !!ultimoAborto && (!ultimoParto || ultimoAborto > ultimoParto) && (!ultDiag || ultimoAborto >= ultDiag.data);
  const prenhe = perdeu ? false : ultDiag && (!ultimoParto || ultDiag.data > ultimoParto) ? ultDiag.resultado === "prenhe" : null;
  let partoPrevisto = null;
  if (prenhe) {
    const d = ev.filter((e) => e.tipo === "diagnostico" && e.data === ultDiag.data).pop();
    const cob = ev.filter((e) => (e.tipo === "monta" || e.tipo === "ia") && e.data <= ultDiag.data && (!ultimoParto || e.data > ultimoParto) && (!ultimoAborto || e.data > ultimoAborto)).pop();
    if (d?.diasGestacao) partoPrevisto = somaDias(d.data, GESTACAO_DIAS - d.diasGestacao);
    else if (cob) partoPrevisto = somaDias(cob.data, GESTACAO_DIAS);
  }
  const estAtual = estacoes.find((e) => e.inicio <= hoje && hoje <= somaDias(e.fim, 60));
  const cobertaNaEstacao = !!estAtual && ev.some((e) => (e.tipo === "monta" || e.tipo === "ia") && e.data >= estAtual.inicio && e.data <= estAtual.fim);
  return {
    crias,
    nCrias: crias.filter((c) => !c.natimorto).length,
    machos,
    femeas,
    pctMachos: machos + femeas ? machos / (machos + femeas) : null,
    pctFemeas: machos + femeas ? femeas / (machos + femeas) : null,
    ieps,
    iepMedio: ieps.length ? ieps.reduce((a, b) => a + b, 0) / ieps.length : null,
    idadePrimeiroParto: m.nascimento && crias.length ? diasEntre(m.nascimento, crias[0].data) : null,
    ultimoParto,
    abortos: ev.filter((e) => e.tipo === "aborto").length,
    natimortos: crias.filter((c) => c.natimorto).length,
    diagnosticos,
    prenhe,
    partoPrevisto,
    cobertaNaEstacao,
    partosForaEpoca: crias.filter((c) => c.foraEpoca === true).length
  };
}
function saidaPrevista(a) {
  if (!a.permanenciaMeses) return null;
  const base = a.entrada ?? a.nascimento;
  if (!base) return null;
  return somaMeses(base, a.permanenciaMeses);
}
function somaMeses(data, meses) {
  const [a, m, d] = data.split("-").map(Number);
  const total = a * 12 + (m - 1) + Math.round(meses);
  const ano = Math.floor(total / 12), mes = total % 12;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
function alertaPermanencia(a, hoje) {
  const s = saidaPrevista(a);
  if (!s || !ativoCria(a)) return null;
  const d = diasEntre(hoje, s);
  const nome = `${CATEGORIAS_CRIA[a.categoria ?? "matriz"]} ${rotuloAnimal(a)}`;
  if (d < 0) return { nivel: "ruim", titulo: `${nome}: passou do tempo de perman\xEAncia`, texto: `A sa\xEDda estava prevista para ${fmtData(s)}. Decida se vende, descarta ou estende o prazo.` };
  if (d <= 90) return { nivel: "atencao", titulo: `${nome}: sai em ${d} dias`, texto: `Fim do per\xEDodo de perman\xEAncia em ${fmtData(s)}. J\xE1 planeje a reposi\xE7\xE3o.` };
  return null;
}
function calcularIpm(matrizes, eventos, animais, desmamas, estacoes, hoje) {
  const linhas = matrizes.map((m) => {
    const hist = historicoMatriz(m, eventos, animais, desmamas, estacoes, hoje);
    const kg2 = hist.crias.reduce((s, c) => s + (c.p205 ?? c.pesoDesmama ?? 0), 0);
    const inicio = hist.crias[0]?.data ?? m.entrada ?? null;
    const anos = inicio ? Math.max(1, diasEntre(inicio, hoje) / 365) : 1;
    const temDesmama = hist.crias.some((c) => c.pesoDesmama);
    return { matriz: m, hist, kgDesmamados: kg2, anos, ipm: temDesmama || hist.crias.length ? Math.round(kg2 / anos * 10) / 10 : null, relativo: null, motivos: [], pontos: 0 };
  });
  const comIpm = linhas.filter((l) => l.ipm != null && l.hist.crias.some((c) => c.pesoDesmama));
  const media = comIpm.length ? comIpm.reduce((s, l) => s + l.ipm, 0) / comIpm.length : null;
  for (const l of linhas) {
    if (media && l.ipm != null) l.relativo = Math.round(l.ipm / media * 100);
    const { motivos, pontos } = motivosDescarte(l, hoje);
    l.motivos = motivos;
    l.pontos = pontos;
  }
  return linhas.sort((a, b) => (b.ipm ?? -1) - (a.ipm ?? -1));
}
function motivosDescarte(l, hoje) {
  const { matriz: m, hist: h } = l;
  const out = [];
  const diag = h.diagnosticos;
  const ult = diag[diag.length - 1];
  if (ult?.resultado === "vazia" && (!h.ultimoParto || ult.data > h.ultimoParto)) {
    const duas = diag.length >= 2 && diag[diag.length - 2].resultado === "vazia" && (!h.ultimoParto || diag[diag.length - 2].data > h.ultimoParto);
    out.push(duas ? ["Vazia em dois diagn\xF3sticos seguidos", 5] : [`Vazia no diagn\xF3stico de ${fmtData(ult.data)}`, 3]);
  }
  if (h.iepMedio != null && h.iepMedio > IEP_LONGO_DIAS) out.push([`Intervalo entre partos longo (${Math.round(h.iepMedio / 30.44)} meses)`, 2]);
  const desde = h.ultimoParto ?? m.entrada ?? null;
  if (desde && diasEntre(desde, hoje) > 730 && !h.prenhe) out.push([h.ultimoParto ? `Sem parir h\xE1 ${Math.round(diasEntre(desde, hoje) / 30.44)} meses` : "Nunca pariu desde que entrou", 4]);
  const recente = somaDias(hoje, -730);
  if (h.abortos) out.push([`Aborto registrado${h.abortos > 1 ? ` (${h.abortos})` : ""}`, h.abortos > 1 ? 3 : 1]);
  if (h.crias.some((c) => c.natimorto && c.data >= recente)) out.push(["Bezerro nasceu morto nos \xFAltimos 2 anos", 1]);
  if (l.relativo != null && l.relativo < 80 && h.nCrias >= 2) out.push([`Desmama bezerros leves (IPM ${l.relativo}% da m\xE9dia)`, 2]);
  if (h.partosForaEpoca >= 2) out.push([`Pariu fora da esta\xE7\xE3o ${h.partosForaEpoca} vezes`, 1]);
  const idade = idadeDias(m, hoje);
  if (idade != null && idade > 12 * 365) out.push([`Idade avan\xE7ada (${Math.floor(idade / 365)} anos)`, 2]);
  const s = saidaPrevista(m);
  if (s && s < hoje) out.push(["Passou do tempo de perman\xEAncia", 2]);
  if (m.descarte) out.push([m.motivoDescarte ? `Marcada para descarte: ${m.motivoDescarte}` : "Marcada para descarte", 5]);
  return { motivos: out.map((x) => x[0]), pontos: out.reduce((s2, x) => s2 + x[1], 0) };
}
function sugestoesDescarte(linhas) {
  return linhas.filter((l) => l.pontos >= 2).sort((a, b) => b.pontos - a.pontos || (a.ipm ?? 0) - (b.ipm ?? 0));
}
function tourosAtivos(animais) {
  return animais.filter((a) => a.categoria === "touro" && ativoCria(a)).reduce((s, a) => s + cabecas(a), 0);
}
function tourosNecessarios(vacas, metodo) {
  if (metodo === "ia" || metodo === "iatf") return 0;
  const expostas = metodo === "ia_repasse" ? vacas * 0.5 : vacas;
  return Math.ceil(expostas / VACAS_POR_TOURO);
}
function decisoesCria(d) {
  const out = [];
  const ativos = d.animais.filter(ativoCria);
  const matrizes = ativos.filter((a) => a.categoria === "matriz");
  const novilhas = ativos.filter((a) => a.categoria === "novilha");
  const linhas = calcularIpm(matrizes, d.eventos, d.animais, d.desmamas, d.estacoes, d.hoje);
  const descarte = sugestoesDescarte(linhas);
  if (descarte.length) {
    out.push({
      nivel: "atencao",
      titulo: `Descartar ${descarte.length} vaca${descarte.length > 1 ? "s" : ""}`,
      texto: descarte.slice(0, 5).map((l) => `${rotuloAnimal(l.matriz)}: ${l.motivos[0]}`).join("; ") + (descarte.length > 5 ? "\u2026" : "."),
      ids: descarte.map((l) => l.matriz.id)
    });
  }
  const est = estacaoAtualOuProxima(d.estacoes, d.hoje);
  const precisa = tourosNecessarios(matrizes.length + novilhas.length, est?.metodo ?? "monta");
  const temTouros = tourosAtivos(ativos);
  const vencidos = ativos.filter((a) => a.categoria === "touro" && saidaPrevista(a) && saidaPrevista(a) < d.hoje).reduce((s, a) => s + cabecas(a), 0);
  if (precisa > temTouros - vencidos && matrizes.length) {
    const falta = precisa - (temTouros - vencidos);
    out.push({ nivel: "ruim", titulo: `Comprar ${falta} touro${falta > 1 ? "s" : ""}`, texto: `Para ${matrizes.length + novilhas.length} vacas e novilhas ${est ? `na ${est.nome} (${METODOS_MONTA[est.metodo].toLowerCase()})` : "em monta natural"} s\xE3o precisos ${precisa} touros (1 para ${VACAS_POR_TOURO}). Voc\xEA tem ${temTouros}${vencidos ? `, ${vencidos} j\xE1 passaram do tempo de perman\xEAncia` : ""}.` });
  } else if (matrizes.length && temTouros) {
    out.push({ nivel: "bom", titulo: "Touros suficientes", texto: `${temTouros} touro(s) para ${matrizes.length + novilhas.length} f\xEAmea(s)${est ? ` na ${est.nome}` : ""}.` });
  }
  if (matrizes.length >= 5) {
    const saem = Math.max(descarte.length, Math.round(matrizes.length * 0.15)) + Math.round(matrizes.length * 0.02);
    const reter = Math.ceil(saem / 0.8);
    out.push({
      nivel: novilhas.length >= reter ? "bom" : "atencao",
      titulo: `Reter ${reter} novilha${reter > 1 ? "s" : ""} por ano`,
      texto: `Para manter ${matrizes.length} matrizes repondo ~${saem} que saem por ano (descarte e morte), com 80% das novilhas emprenhando. Voc\xEA tem ${novilhas.length} novilha(s) de reposi\xE7\xE3o.`
    });
  }
  for (const e of d.estacoes) {
    const desde = diasEntre(e.fim, d.hoje);
    if (desde < 45 || desde > 200) continue;
    const sem = matrizes.concat(novilhas).filter((m) => {
      const dela = d.eventos.filter((x) => x.matrizId === m.id && x.data >= e.inicio).sort((a, b) => a.data < b.data ? -1 : 1);
      const cob = dela.filter((x) => (x.tipo === "monta" || x.tipo === "ia") && x.data <= e.fim).pop();
      const ult = dela.filter((x) => x.tipo === "diagnostico" || x.tipo === "parto" || x.tipo === "aborto").pop();
      return !!cob && !(ult && (ult.data > cob.data || ult.tipo === "diagnostico" && ult.resultado === "prenhe"));
    });
    if (sem.length) out.push({ nivel: "atencao", titulo: `Fazer diagn\xF3stico de gesta\xE7\xE3o em ${sem.length} vaca(s)`, texto: `A ${e.nome} terminou em ${fmtData(e.fim)}. Toque para lan\xE7ar o resultado.`, ids: sem.map((m) => m.id) });
  }
  const idade = d.idadeDesmama ?? IDADE_DESMAMA_DIAS;
  const prontos = ativos.filter((a) => a.categoria === "bezerro" && (idadeDias(a, d.hoje) ?? 0) >= idade - 15);
  if (prontos.length) out.push({ nivel: "atencao", titulo: `${prontos.length} bezerro(s) na idade de desmamar`, texto: `J\xE1 t\xEAm ${Math.round(idade / 30.44)} meses ou mais. Pese e fa\xE7a o pacote da desmama.`, ids: prontos.map((a) => a.id) });
  const partos = linhas.concat(calcularIpm(novilhas, d.eventos, d.animais, d.desmamas, d.estacoes, d.hoje)).filter((l) => l.hist.partoPrevisto && diasEntre(d.hoje, l.hist.partoPrevisto) <= 30 && diasEntre(d.hoje, l.hist.partoPrevisto) >= -15);
  for (const l of d.lotacao ?? []) {
    out.push({
      nivel: l.nivel === "alta" ? "ruim" : "atencao",
      titulo: l.nivel === "alta" ? `Lota\xE7\xE3o alta no ${l.modulo}` : `Lota\xE7\xE3o perto do limite no ${l.modulo}`,
      texto: `${l.motivo} Grupo(s): ${l.grupos.join(", ")}.${l.nivel === "alta" ? " Venda as vacas de descarte, desmame os bezerros mais velhos ou mude um grupo de m\xF3dulo." : ""}`
    });
  }
  if (partos.length) out.push({ nivel: "atencao", titulo: `${partos.length} parto(s) previsto(s) em 30 dias`, texto: partos.slice(0, 6).map((l) => `${rotuloAnimal(l.matriz)} (${fmtData(l.hist.partoPrevisto)})`).join(", ") + ". Deixe essas vacas no piquete maternidade.", ids: partos.map((l) => l.matriz.id) });
  return out;
}
function estacaoAtualOuProxima(estacoes, hoje) {
  const ord = [...estacoes].sort((a, b) => a.inicio < b.inicio ? -1 : 1);
  return ord.find((e) => e.inicio <= hoje && hoje <= e.fim) ?? ord.find((e) => e.inicio > hoje) ?? ord[ord.length - 1];
}
function alertasCria(d) {
  const out = [];
  for (const a of d.animais) {
    const x = alertaPermanencia(a, d.hoje);
    if (x) out.push(x);
  }
  for (const x of decisoesCria(d)) if (x.nivel !== "bom") out.push({ nivel: x.nivel, titulo: `Cria: ${x.titulo}`, texto: x.texto });
  return out;
}

// src/resumoDia.ts
var DIAS_SEMANA = ["domingo", "segunda", "ter\xE7a", "quarta", "quinta", "sexta", "s\xE1bado"];
var diaSemana = (iso) => DIAS_SEMANA[(/* @__PURE__ */ new Date(iso + "T12:00:00Z")).getUTCDay()];
var ddmm = (iso) => fmtData(iso).slice(0, 5);
var moeda = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
var kg = (v) => `${fmtNum(v, 0)} kg`;
var plural = (n, um, varios) => `${fmtNum(n, 0)} ${n === 1 ? um : varios}`;
var porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
var pontosDe = (pesagens, lote) => pontosDoLote(pesagens.filter((p) => p.loteId === lote.id), lote);
var pesoAlvo = (l) => l.fase !== "cria" && l.pesoAlvo ? l.pesoAlvo : null;
function tratoDoDia(d, data) {
  const out = [];
  for (const lote of [...d.lotes].sort(porNome)) {
    if (lote.encerrado || lote.dataEntrada > data) continue;
    const { formula, consumoLote } = dietaNoDia(lote, data, d.formulas);
    if (!formula) continue;
    const resultado = calcularFormula(formula.itens, d.ingredientes);
    const { kgCab, kgTotal } = contaTrato({
      pontos: pontosDe(d.pesagens, lote),
      data,
      gmdMeta: lote.gmdMeta,
      cabecas: cabecasDoTrato(lote, data, d.vendas),
      consumoLote,
      consumoFormula: formula.consumoPctPV,
      tipo: formula.tipo,
      resultado
    });
    out.push({ lote, formula, kgCab, kgTotal, custo: kgTotal * custoKgDaFormula(formula, resultado) });
  }
  return out;
}
function avisosEstoque(d, trato) {
  const planIng = /* @__PURE__ */ new Map();
  const planMist = /* @__PURE__ */ new Map();
  for (const l of trato) {
    if (l.formula.modo === "batida") {
      planMist.set(l.formula.id, (planMist.get(l.formula.id) ?? 0) + l.kgTotal);
      continue;
    }
    for (const i of calcularFormula(l.formula.itens, d.ingredientes).inclusao) planIng.set(i.ingredienteId, (planIng.get(i.ingredienteId) ?? 0) + l.kgTotal * i.pct / 100);
  }
  const out = [];
  const aviso = (nome, s, mistura) => {
    if (s.nivel !== "ruim" && s.nivel !== "atencao") return;
    out.push({ nivel: s.nivel, titulo: `Estoque: ${nome}`, texto: `${s.texto} Saldo de ${kg(Math.max(0, s.saldoKg))}.${mistura ? " Hora de bater nova ra\xE7\xE3o." : ""}`, para: "/estoque" });
  };
  for (const f of d.formulas.filter((x) => x.modo === "batida")) {
    aviso(f.nome, situacao(d.movimentos.filter((m) => m.formulaId === f.id), d.hoje, f.diasAlerta ?? 7, planMist.get(f.id) ?? 0), true);
  }
  for (const g of d.ingredientes) {
    const movs = d.movimentos.filter((m) => m.ingredienteId === g.id);
    const plan = planIng.get(g.id) ?? 0;
    if (!movs.length && !plan) continue;
    aviso(g.nome, situacao(movs, d.hoje, g.diasAlerta ?? 7, plan), false);
  }
  return out;
}
function avisosDoDia(d, trato = tratoDoDia(d, d.hoje)) {
  const out = [];
  for (const l of d.lotes) {
    if (l.encerrado) continue;
    out.push(...alertasDoLote({ ...l, pesoAlvo: pesoAlvo(l) }, pontosDe(d.pesagens, l), d.hoje));
  }
  out.push(...avisosEstoque(d, trato));
  for (const p of pendenciasSanidade(eventosSanidadeAtivos(d.sanidade, d.lotes, d.grupos, d.animais), d.lembretes, d.hoje)) {
    out.push({ nivel: p.nivel, titulo: p.titulo, texto: p.texto, para: "/sanidade" });
  }
  if (d.animais.some(ativoCria)) {
    out.push(...alertasCria({ animais: d.animais, eventos: d.reproducao, pesos: d.pesosCria, desmamas: d.desmamas, estacoes: d.estacoes, hoje: d.hoje }));
  }
  for (const a of d.anotacoes) {
    if (a.feita || !a.urgente) continue;
    out.push({ nivel: "ruim", titulo: `Tarefa urgente: ${curto(a.texto, 60)}`, texto: `Anotada em ${fmtData(a.data)}${a.autor ? ` por ${a.autor}` : ""}.`, para: "/anotacoes" });
  }
  const ontem = somaDias(d.hoje, -1);
  const marca = d.fornecimentos.some((f) => f.data >= somaDias(d.hoje, -30) && f.data <= d.hoje);
  const tratoOntem = marca ? tratoDoDia(d, ontem).filter((l) => l.kgTotal > 0) : [];
  const dadosOntem = new Set(d.fornecimentos.filter((f) => f.data === ontem).map((f) => f.loteId));
  const faltou = tratoOntem.filter((l) => !dadosOntem.has(l.lote.id));
  if (faltou.length) {
    out.push({
      nivel: "atencao",
      titulo: `Trato de ontem sem marcar: ${faltou.length} de ${plural(tratoOntem.length, "lote", "lotes")}`,
      texto: `${nomes(faltou.map((l) => l.lote.nome))}. Confira se o trato foi dado e marque no app.`,
      para: "/trato"
    });
  }
  return ordenarAlertas(out.filter((a) => a.nivel !== "bom"));
}
function avisosSerios(d) {
  return avisosDoDia(d).filter((a) => a.nivel === "ruim");
}
function chaveAviso(a) {
  return a.titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\d+([.,]\d+)?/g, "#").replace(/[^a-z#]+/g, " ").trim().slice(0, 80);
}
function linhaRebanho(d) {
  const ativos = d.lotes.filter((l) => !l.encerrado);
  const cab = ativos.reduce((s, l) => s + (l.qtdCabecas || 0), 0);
  let somaPeso = 0, cabPeso = 0;
  for (const l of ativos) {
    const r = resumo(pontosDe(d.pesagens, l));
    if (r.pesoAtual != null) {
      somaPeso += r.pesoAtual * l.qtdCabecas;
      cabPeso += l.qtdCabecas;
    }
  }
  const partes = [];
  if (ativos.length) partes.push(`${plural(cab, "cabe\xE7a", "cabe\xE7as")} em ${plural(ativos.length, "lote", "lotes")}${cabPeso ? `, peso m\xE9dio ${kg(somaPeso / cabPeso)}` : ""}`);
  const cria = d.animais.filter(ativoCria);
  if (cria.length) {
    const n = (c) => cria.filter((a) => a.categoria === c).reduce((s, a) => s + cabecas(a), 0);
    const total = cria.reduce((s, a) => s + cabecas(a), 0);
    partes.push(`Cria: ${plural(total, "cabe\xE7a", "cabe\xE7as")} (${plural(n("matriz"), "matriz", "matrizes")}, ${plural(n("bezerro"), "bezerro", "bezerros")})`);
  }
  return partes.length ? partes.join(". ") + "." : "Nenhum lote ativo.";
}
function linhasTrato(d, o) {
  const t = tratoDoDia(d, d.hoje).filter((l) => l.kgTotal > 0);
  if (!t.length) return ["Nenhum lote com ra\xE7\xE3o ou suplemento no cocho hoje."];
  const total = t.reduce((s, l) => s + l.kgTotal, 0);
  const custo = t.reduce((s, l) => s + l.custo, 0);
  const out = [`Hoje: ${kg(total)} para ${plural(t.length, "lote", "lotes")}${o.dinheiro && custo > 0 ? ` (${moeda(custo)})` : ""}`];
  for (const l of t.slice(0, 8)) out.push(`${l.lote.nome}: ${kg(l.kgTotal)} de ${l.formula.nome}`);
  if (t.length > 8) out.push(`e mais ${t.length - 8} lotes`);
  return out;
}
function linhasSemana(d, o) {
  const de = somaDias(d.hoje, -7), ate = somaDias(d.hoje, -1);
  const na = (data) => !!data && data >= de && data <= ate;
  const out = [];
  const lotes = new Map(d.lotes.map((l) => [l.id, l]));
  const pesados = [...new Set(d.pesagens.filter((p) => na(p.data)).map((p) => p.loteId))].map((id) => lotes.get(id)).filter((l) => !!l).sort(porNome);
  for (const l of pesados.slice(0, 6)) {
    const pts = pontosDe(d.pesagens.filter((p2) => p2.data <= ate), l);
    const r = resumo(pts);
    const alvo = pesoAlvo(l);
    const p = alvo ? projetar(pts, alvo, l.gmdMeta) : null;
    out.push(`Pesagem ${l.nome}: ${kg(r.pesoAtual ?? 0)}, ganho de ${fmtGmd(r.gmdUltimo ?? r.gmdTotal)}${p && !p.jaAtingiu ? `, chega a ${alvo} kg em ${fmtData(p.dataPrevista)}` : p?.jaAtingiu ? ", j\xE1 no peso alvo" : ""}`);
  }
  if (!pesados.length) out.push("Nenhuma pesagem na semana.");
  const forn = d.fornecimentos.filter((f) => na(f.data));
  if (forn.length) {
    const kgSemana = forn.reduce((s, f) => s + f.kgFornecido, 0);
    const custo = forn.reduce((s, f) => s + f.custo, 0);
    out.push(`Ra\xE7\xE3o dada na semana: ${kg(kgSemana)}${o.dinheiro && custo > 0 ? ` (${moeda(custo)})` : ""}`);
  }
  const vendas = d.vendas.filter((v) => na(v.data));
  const vendidos = vendas.filter((v) => v.tipo === "venda");
  const mortes = vendas.filter((v) => v.tipo === "morte").reduce((s, v) => s + v.cabecas, 0);
  if (vendidos.length) {
    const cab = vendidos.reduce((s, v) => s + v.cabecas, 0);
    const valor = vendidos.reduce((s, v) => s + v.valorLiquido, 0);
    out.push(`Vendidos: ${plural(cab, "cabe\xE7a", "cabe\xE7as")}${o.dinheiro && valor > 0 ? ` (${moeda(valor)} l\xEDquido)` : ""}`);
  }
  if (mortes) out.push(`Mortes: ${plural(mortes, "cabe\xE7a", "cabe\xE7as")}`);
  const partos = d.reproducao.filter((e) => e.tipo === "parto" && na(e.data) && e.partoTipo !== "natimorto").length;
  if (partos) out.push(`Nasceram ${plural(partos, "bezerro", "bezerros")}`);
  const vacinas = d.sanidade.filter((e) => e.feito && na(e.data)).length;
  if (vacinas) out.push(`Vacinas e rem\xE9dios aplicados: ${vacinas}`);
  const abertas = d.anotacoes.filter((a) => !a.feita);
  const feitas = d.anotacoes.filter((a) => a.feita && na(a.feitaEm)).length;
  if (abertas.length || feitas) out.push(`Tarefas: ${feitas} resolvida${feitas === 1 ? "" : "s"}, ${abertas.length} a fazer${abertas.some((a) => a.urgente) ? ` (${abertas.filter((a) => a.urgente).length} urgente)` : ""}`);
  return out;
}
function montarResumo(d, tipo = "diario", o = {}) {
  const opc = { dinheiro: o.dinheiro ?? true };
  const titulo = tipo === "diario" ? `Resumo do dia - ${d.fazenda} - ${diaSemana(d.hoje)}, ${ddmm(d.hoje)}` : `Resumo da semana - ${d.fazenda} - ${ddmm(somaDias(d.hoje, -7))} a ${ddmm(somaDias(d.hoje, -1))}`;
  return {
    tipo,
    titulo,
    rebanho: linhaRebanho(d),
    linhas: tipo === "diario" ? linhasTrato(d, opc) : linhasSemana(d, opc),
    avisos: avisosDoDia(d)
  };
}
function curto(t, max) {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "\u2026";
}
function nomes(l, max = 4) {
  return l.length <= max ? l.join(", ") : `${l.slice(0, max).join(", ")} e mais ${l.length - max}`;
}
var icone = (a) => a.nivel === "ruim" ? "\u{1F534}" : "\u{1F7E1}";
function textoWhatsApp(r, maxAvisos = 8) {
  const l = [`\u{1F402} *${r.titulo}*`, "", `*Rebanho:* ${r.rebanho}`, ""];
  l.push(r.tipo === "diario" ? "*Trato:*" : "*Na semana:*");
  for (const x of r.linhas) l.push(`\u2022 ${x}`);
  l.push("");
  if (!r.avisos.length) l.push("\u2705 *Nenhum aviso.* Tudo em dia.");
  else {
    l.push(`*Avisos (${r.avisos.length}):*`);
    for (const a of r.avisos.slice(0, maxAvisos)) l.push(`${icone(a)} ${a.titulo}. ${a.texto}`);
    if (r.avisos.length > maxAvisos) l.push(`\u2026 e mais ${r.avisos.length - maxAvisos} no app.`);
  }
  l.push("", "_Mandado pelo app BoiForteApp_");
  return l.join("\n");
}
function limparVariavel(t, max) {
  return curto(t.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " "), max) || "-";
}
function variaveisResumo(r, maxAvisos = 5) {
  const avisos = r.avisos.length ? r.avisos.slice(0, maxAvisos).map((a, i) => `${i + 1}) ${icone(a)} ${a.titulo}`).join("  ") + (r.avisos.length > maxAvisos ? `  \u2026 e mais ${r.avisos.length - maxAvisos} no app` : "") : "\u2705 Nenhum aviso. Tudo em dia.";
  return [limparVariavel(r.titulo, 120), limparVariavel(r.rebanho, 200), limparVariavel(r.linhas.join("; "), 300), limparVariavel(avisos, 380)];
}
function variaveisAlerta(fazenda, avisos, max = 3) {
  const t = avisos.slice(0, max).map((a, i) => `${avisos.length > 1 ? `${i + 1}) ` : ""}${a.titulo}. ${a.texto}`).join("  ") + (avisos.length > max ? `  \u2026 e mais ${avisos.length - max} no app` : "");
  return [limparVariavel(fazenda, 80), limparVariavel(t, 600)];
}
function hojeBrasilia(agora = /* @__PURE__ */ new Date()) {
  return new Date(agora.getTime() - 3 * 36e5).toISOString().slice(0, 10);
}
function telefoneWhatsApp(t) {
  let n = (t ?? "").replace(/\D/g, "");
  if (n.startsWith("0")) n = n.replace(/^0+/, "");
  if (n.length === 10 || n.length === 11) n = "55" + n;
  return /^55[1-9][0-9]\d{8,9}$/.test(n) ? n : null;
}
function mostrarTelefone(n) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
}
export {
  avisosDoDia,
  avisosSerios,
  chaveAviso,
  hojeBrasilia,
  limparVariavel,
  montarResumo,
  mostrarTelefone,
  telefoneWhatsApp,
  textoWhatsApp,
  tratoDoDia,
  variaveisAlerta,
  variaveisResumo
};
