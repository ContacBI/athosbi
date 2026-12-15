import { state, mappingByClassification, planByCode } from "./store.js";
import { planNameCase } from "../lib/planCase.js";
import { institutoClassifier, institutoStructure, institutoSubtotals } from "../lib/dfcInstituto.js";

export function filteredJournal() {
  return state.journal.filter((entry) => {
    const date = String(entry.data || "").slice(0, 10);
    if (state.periodStart && date < state.periodStart) return false;
    if (state.periodEnd && date > state.periodEnd) return false;
    return true;
  });
}

// Balancete que vale pro período da tela: o do ano em que o período começa,
// quando a empresa tem um guardado pra esse ano (company.balancetesAno — ver
// applyBalanceteAno em lib/companies.js; ex.: o de 2025, pedido à Central);
// senão o principal (state.accounts). É dele que saem o saldo anterior e o
// saldo final do Balanço, as disponibilidades do DFC e a lista de contas.
// No grupo vale a mesma regra empresa por empresa (ver groupBalanceteEmUso):
// o consolidado tem que ser sempre a soma do que cada empresa mostra.
//
// Os saldos vêm já levados pro período da tela (ver balanceteNoPeriodo):
// o balancete da Domínio cobre um intervalo (ex.: 01/01 a 30/09), e com o
// período em abril o Balanço mostrava o saldo de 01/01 como "anterior" e o
// de 30/09 como final — não fechava em nenhum mês fora o último.
export function balanceteDoPeriodo() {
  const { accounts, metaFor } = balanceteEmUso();
  return balanceteNoPeriodo(accounts, metaFor);
}

// Grupo: cada conta é de uma empresa (account.companyId, ver groups.js) e
// anda pelo intervalo do balancete DELA.
function balanceteEmUso() {
  if (state.activeGroupId) return groupBalanceteEmUso();
  const ano = String(state.periodStart || "").slice(0, 4);
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  const doAno = ano ? company?.balancetesAno?.[ano] : null;
  if (doAno?.accounts?.length) return { accounts: doAno.accounts, metaFor: () => doAno.meta || null };
  return { accounts: state.accounts, metaFor: () => company?.lastBalanceteMeta || null };
}

// Mesma escolha da empresa aberta sozinha, membro por membro: quem tem o
// balancete guardado do ano do período (balancetesAno) entra com ele, os
// outros com o principal (o que já está em state.accounts). Antes o grupo
// usava sempre o principal — o Balanço de 2025 do grupo não batia com o de
// 2025 de cada empresa. Mesma lista enquanto nada muda (balanceteNoPeriodo
// guarda o cálculo pela identidade da lista).
let groupBalanceteMemo = null;

function groupBalanceteEmUso() {
  const ano = String(state.periodStart || "").slice(0, 4);
  const memo = groupBalanceteMemo;
  if (memo && memo.accounts === state.accounts && memo.companies === state.companies && memo.groups === state.groups && memo.groupId === state.activeGroupId && memo.ano === ano) return memo.result;
  const group = (state.groups || []).find((item) => item.id === state.activeGroupId);
  const byId = new Map((state.companies || []).map((company) => [company.id, company]));
  const members = (group?.companyIds || []).map((id) => byId.get(id)).filter(Boolean);
  const doAno = new Map(members.filter((company) => ano && company.balancetesAno?.[ano]?.accounts?.length).map((company) => [company.id, company.balancetesAno[ano]]));
  const metaById = new Map((state.companies || []).map((company) => [company.id, doAno.has(company.id) ? doAno.get(company.id).meta || null : company.lastBalanceteMeta || null]));
  const accounts = doAno.size
    ? members.flatMap((company) =>
        doAno.has(company.id)
          ? doAno.get(company.id).accounts.map((account) => ({ ...account, classificacao: `${company.id}::${account.classificacao}`, companyId: company.id, companyName: company.name }))
          : (state.accounts || []).filter((account) => account.companyId === company.id)
      )
    : state.accounts;
  const result = { accounts, metaFor: (companyId) => metaById.get(companyId) || null };
  groupBalanceteMemo = { accounts: state.accounts, companies: state.companies, groups: state.groups, groupId: state.activeGroupId, ano, result };
  return result;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function balanceteCoverage(meta) {
  const inicio = String(meta?.inicio || "").slice(0, 10);
  const fim = String(meta?.fim || "").slice(0, 10);
  if (!ISO_DATE.test(inicio) || !ISO_DATE.test(fim)) return null;
  return { inicio, fim, start: state.periodStart || inicio, end: state.periodEnd || fim };
}

// Se o balancete em uso sabe que intervalo cobre (meta.inicio/meta.fim — o
// da Domínio sabe; o importado de planilha não, e fica como sempre foi: o
// Balanço é sempre o da data do balancete, qualquer que seja o período).
export function balanceteCobrePeriodo() {
  const { accounts, metaFor } = balanceteEmUso();
  const companyIds = new Set((accounts || []).map((account) => account.companyId));
  return companyIds.size > 0 && [...companyIds].every((companyId) => balanceteCoverage(metaFor(companyId)));
}

let periodBalanceteCache = null;

// O balancete com saldo anterior = saldo no INÍCIO do período da tela e
// saldo atual = saldo no FIM dele, débito/crédito = movimento do período.
// Cada ponta parte do saldo do balancete mais perto dela e anda pelos
// lançamentos do razão: o anterior soma o que entrou entre o início do
// balancete e o início do período; o final desconta o que entrou depois do
// fim do período até o fim do balancete (ou soma, se o período passar
// dele). Período igual ao do balancete → o próprio balancete, intacto.
// Contas sintéticas somam as analíticas da mesma empresa pelo começo da
// classificação (só dígitos — "1.1.1" cobre "1.1.10.200.7", como na Domínio).
function balanceteNoPeriodo(accounts, metaFor) {
  if (!accounts?.length) return accounts;
  const coverageById = new Map();
  const coverageOf = (companyId) => {
    if (!coverageById.has(companyId)) coverageById.set(companyId, balanceteCoverage(metaFor(companyId)));
    return coverageById.get(companyId);
  };
  const moves = (cov) => cov && (cov.start !== cov.inicio || cov.end !== cov.fim);
  new Set(accounts.map((account) => account.companyId)).forEach(coverageOf);
  if (![...coverageById.values()].some(moves)) return accounts;
  const key = JSON.stringify([state.periodStart, state.periodEnd, [...coverageById]]);
  const cache = periodBalanceteCache;
  if (cache && cache.accounts === accounts && cache.journal === state.journal && cache.key === key) return cache.result;

  const opening = new Map();
  const closing = new Map();
  const debit = new Map();
  const credit = new Map();
  const add = (map, account, value) => map.set(account, (map.get(account) || 0) + value);
  state.journal.forEach((entry) => {
    const cov = coverageOf(entry.companyId);
    const date = String(entry.data || "").slice(0, 10);
    if (!moves(cov) || !date) return;
    const { inicio, fim, start, end } = cov;
    const account = String(entry.classificacao || "");
    const value = entryValue(entry);
    if (date >= inicio && date < start) add(opening, account, value);
    else if (date >= start && date < inicio) add(opening, account, -value);
    if (date > end && date <= fim) add(closing, account, -value);
    else if (date > fim && date <= end) add(closing, account, value);
    if (date >= start && date <= end) {
      add(debit, account, Number(entry.debito || 0));
      add(credit, account, Number(entry.credito || 0));
    }
  });
  // "emp_1::1.1.10" (grupo) → ["emp_1", "1110"]; "1.1.10" → ["", "1110"].
  const split = (code) => {
    const text = String(code || "");
    const cut = text.lastIndexOf("::");
    return [cut < 0 ? "" : text.slice(0, cut), text.slice(cut < 0 ? 0 : cut + 2).replace(/\D/g, "")];
  };
  const parts = new Map([...new Set([...opening.keys(), ...closing.keys(), ...debit.keys()])].map((code) => [code, split(code)]));
  const sumFor = (map, account) => {
    if (account.tipo_sintetica !== "sim") return map.get(String(account.classificacao || "")) || 0;
    const [company, prefix] = split(account.classificacao);
    if (!prefix) return 0;
    let total = 0;
    map.forEach((value, code) => {
      const [entryCompany, digits] = parts.get(code);
      if (entryCompany === company && digits.startsWith(prefix)) total += value;
    });
    return total;
  };
  const cents = (value) => Math.round(value * 100) / 100;
  // Contas analíticas diferentes podem ter a MESMA classificação (ex.: fornecedores 2.1.10.100.010 na Domínio) e o razão só traz a classificação: o movimento é de todas
  // elas juntas e entra UMA vez (na primeira); repetir em cada uma inflava o saldo (Concent: passivo circulante 11.080 a maior).
  const jaTemMovimento = new Set();
  const result = accounts.map((account) => {
    if (!moves(coverageOf(account.companyId))) return account;
    if (account.tipo_sintetica !== "sim") {
      const chave = String(account.classificacao || "");
      if (jaTemMovimento.has(chave)) return { ...account, debito: 0, credito: 0 };
      jaTemMovimento.add(chave);
    }
    return {
      ...account,
      saldo_anterior: cents(Number(account.saldo_anterior || 0) + sumFor(opening, account)),
      saldo_atual: cents(Number(account.saldo_atual || 0) + sumFor(closing, account)),
      debito: cents(sumFor(debit, account)),
      credito: cents(sumFor(credit, account)),
    };
  });
  periodBalanceteCache = { accounts, journal: state.journal, key, result };
  return result;
}

export function reportMonths() {
  const periodMonths = monthsFromSelectedPeriod();
  if (periodMonths.length) return periodMonths;
  return Array.from(new Set(filteredJournal()
    .map((entry) => String(entry.data || "").slice(0, 7))
    .filter(Boolean)))
    .sort();
}

export function buildReport(type) {
  return buildReportTree(type).filter((row) => row.kind === "synthetic" && row.hasValue);
}

// Empresa "instituto" (company.dfcModelo): a DFC segue a estrutura e as contas da Domínio, trazidas pela Central
// (ver lib/dfcInstituto.js). null = DFC padrão (inclusive grupo de empresas e instituto cujo modelo ainda não chegou).
function institutoModel() {
  if (state.activeGroupId) return null;
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  return company?.dfcModelo === "instituto" && company.dfcInstituto?.estrutura?.length ? company.dfcInstituto : null;
}

// A tela da DFC usa pra travar na direta (o modelo do instituto só tem a direta) e avisar quando o modelo ainda não chegou.
export function dfcInstitutoStatus() {
  if (state.activeGroupId) return { instituto: false, pronto: false };
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  const instituto = company?.dfcModelo === "instituto";
  return { instituto, pronto: instituto && Boolean(company.dfcInstituto?.estrutura?.length) };
}

function applyInstitutoSubtotals(byCode, structure) {
  const { subtotals, variacao } = institutoSubtotals(structure);
  subtotals.forEach(({ code, sources }) => sumDfcRows(byCode, code, sources));
  sumDfcRows(byCode, "DFC.CASH.VARIACAO", variacao);
}

// Diagnóstico: lista os lançamentos de caixa que a DFC direta não conseguiu
// explicar e mandou pra "Sem contrapartida identificada" (mesma varredura do
// buildDfcDirect, mas devolvendo cada caso com o motivo provável). Usa o
// razão e o período que estão no estado agora.
export function diagnosticarSemContrapartida() {
  const entries = filteredJournal();
  const groupIndex = indexByKey(entries, dfcGroupKey);
  const dayIndex = indexByKey(entries, dfcDayKey);
  const casos = [];
  entries.filter(isCashEntry).forEach((entry) => {
    if (isOpeningBalanceEntry(entry)) return;
    const result = findCashPieces(entry, groupIndex, dayIndex);
    if (!result || Math.round(result.leftover * 100) === 0 || isImplantacaoSaldo(entry)) return;
    const mesmoDia = (dayIndex.get(dfcDayKey(entry)) || []).filter((item) => item !== entry && !isCashEntry(item));
    let motivo;
    if (result.pieces.length) motivo = "O histórico bate com uma conta, mas o valor dela não fecha com o do caixa (sobrou a diferença)";
    else if (!mesmoDia.length) motivo = "Não há nenhuma outra perna não-caixa lançada nesse dia";
    else motivo = `Há ${mesmoDia.length} lançamento(s) no dia, mas nenhuma combinação fecha o valor do caixa`;
    casos.push({
      data: String(entry.data || "").slice(0, 10),
      historico: entry.historico || "",
      conta: entry.descricao_conta || entry.classificacao || "",
      valorCaixa: entryValue(entry),
      sobra: result.leftover,
      motivo,
      parcial: result.pieces.length > 0,
      lote: entry.lote ?? entry.codi_lote ?? "",
    });
  });
  return casos;
}

export function buildDfcDirect() {
  const instituto = institutoModel();
  const structure = instituto ? institutoStructure(instituto) : dfcStructure();
  const institutoClasses = instituto ? institutoClassifier(instituto, structure) : null;
  const rows = structure.map((item) => ({
    kind: "synthetic",
    demonstrativo: "DFC",
    codigo_gerencial: item.code,
    categoria_gerencial: planNameCase(item.name),
    grupo_macro: item.group,
    nivel: item.level,
    natureza: item.nature,
    saldo: 0,
    saldo_inicial: 0,
    saldo_anterior_balancete: 0,
    movimento_periodo: 0,
    saldo_final: 0,
    contas: [],
    qtd_lancamentos: 0,
    monthValues: {},
    hasValue: item.nature !== "heading",
    hasSyntheticChildren: item.nature === "heading",
    isFormula: item.nature !== "analytic",
  }));
  const byCode = new Map(rows.map((row) => [row.codigo_gerencial, row]));
  const entries = filteredJournal();
  const groupIndex = indexByKey(entries, dfcGroupKey);
  const dayIndex = indexByKey(entries, dfcDayKey);
  const dfcConfig = prepareDfcConfig();
  const analyticsByRow = new Map();
  const cashEntries = entries.filter(isCashEntry);

  cashEntries.forEach((entry) => {
    if (isOpeningBalanceEntry(entry)) return;
    const result = findCashPieces(entry, groupIndex, dayIndex);
    if (!result) return; // transferência entre contas de caixa
    result.pieces.forEach(({ counterpart, entry: piece }) => {
      const targetCode = institutoClasses ? institutoClasses.classify(counterpart?.classificacao) : classifyDfcEntry(piece, counterpart, dfcConfig);
      addDfcValue(byCode.get(targetCode) || byCode.get(institutoClasses?.fallback || "DFC.OP.OUTROS"), piece, counterpart, analyticsByRow);
    });
    if (Math.round(result.leftover * 100) !== 0) {
      const leftoverPiece = { ...entry, debito: result.leftover < 0 ? 0 : result.leftover, credito: result.leftover < 0 ? -result.leftover : 0 };
      const targetCode = institutoClasses ? institutoClasses.classify(null) : classifyDfcEntry(leftoverPiece, null, dfcConfig);
      addDfcValue(byCode.get(targetCode) || byCode.get(institutoClasses?.fallback || "DFC.OP.OUTROS"), leftoverPiece, null, analyticsByRow);
    }
  });

  if (instituto) applyInstitutoSubtotals(byCode, structure);
  else applyDfcSubtotals(byCode);
  applyDfcAvailability(byCode);

  // Instituto: mostra a estrutura inteira da Domínio, inclusive linhas sem valor no período.
  if (instituto) return rows;
  return rows.filter((row) => row.natureza === "heading" || row.hasValue || row.qtd_lancamentos || row.codigo_gerencial.startsWith("DFC.CASH"));
}

// Per-ledger-account composition of one BP/DRE managerial code — the same
// "click a line, see the accounts, click an account, see the diário" flow
// DFC direta already had (via addDfcAnalytic), rebuilt here from
// buildReportTree's own row.contas instead of re-walking cash movements,
// since these DFC indireta lines are variações of balance-sheet/DRE codes,
// not cash entries. Grouped by ledger account (classificacao) the same way,
// with each account's own monthly breakdown computed from its journal
// entries so the table's month columns work exactly like DFC direta's.
function analyticBreakdown(tree, code) {
  const row = tree.find((item) => item.codigo_gerencial === code);
  if (!row || !row.contas?.length) return [];
  const entries = filteredJournal();
  const perAccount = row.contas.map((account) => {
    const accountEntries = entries.filter((entry) => entry.classificacao === account.classificacao);
    const monthValues = {};
    let saldo = 0;
    accountEntries.forEach((entry) => {
      // Mesma exclusão do zeramento (ver isResultClosingEntry) — este
      // detalhamento por conta alimenta o drill-down do DFC Indireto sob
      // linhas como "Resultado líquido do período"/"Depreciações" (fonte:
      // árvore DRE), então precisa da mesma trava pra não repetir o mesmo
      // estorno de encerramento visto no DRE/EBITDA.
      if (row.demonstrativo === "DRE" && isResultClosingEntry(entry)) return;
      const month = String(entry.data || "").slice(0, 7);
      const value = Number(entry.debito || 0) - Number(entry.credito || 0);
      monthValues[month] = (monthValues[month] || 0) + value;
      saldo += value;
    });
    return {
      classificacao: account.classificacao,
      companyId: account.companyId,
      codigo: account.codigo,
      nome_conta: account.nome_conta,
      categoria_gerencial: row.categoria_gerencial,
      codigo_gerencial: code,
      qtd_lancamentos: accountEntries.length,
      saldo,
      monthValues,
    };
  });

  // Mesma questão de sempre: em modo grupo cada empresa tem seu próprio
  // account (código namespaced), então a mesma conta de verdade em 3
  // empresas irmãs virava 3 entradas aqui. Junta por nome quando há mais
  // de uma empresa nesse conjunto — mesmo critério do mergeGroupRowsByName.
  const companyCount = new Set(perAccount.map((item) => item.companyId).filter(Boolean)).size;
  if (companyCount <= 1) return perAccount.map(({ companyId: _companyId, ...rest }) => rest);

  const merged = new Map();
  const order = [];
  perAccount.forEach((item) => {
    const key = comparableAccountName(item.nome_conta || item.classificacao);
    if (!merged.has(key)) {
      merged.set(key, { ...item, classificacao: [item.classificacao] });
      order.push(key);
      return;
    }
    const target = merged.get(key);
    target.classificacao.push(item.classificacao);
    target.qtd_lancamentos += item.qtd_lancamentos;
    target.saldo += item.saldo;
    Object.entries(item.monthValues).forEach(([month, value]) => {
      target.monthValues[month] = (target.monthValues[month] || 0) + value;
    });
  });
  return order.map((key) => { const { companyId: _companyId, ...rest } = merged.get(key); return rest; });
}

// DFC indireta: parte do resultado e reconcilia as variações das principais
// contas operacionais. Investimento, financiamento e disponibilidades usam a
// mesma apuração por movimentos de caixa da DFC direta para manter o caixa
// final conciliado entre as duas apresentações.
export function buildDfcIndirect() {
  const dre = buildReportTree("DRE");
  const bp = buildReportTree("BP");
  const direct = buildDfcDirect();
  const value = (rows, code) => rows.find((row) => row.codigo_gerencial === code)?.saldo || 0;
  const variation = (code) => {
    const row = bp.find((item) => item.codigo_gerencial === code);
    return row ? Number(row.saldo_final || 0) - Number(row.saldo_inicial || 0) : 0;
  };
  const rowMonths = (rows, code) => ({ ...(rows.find((row) => row.codigo_gerencial === code)?.monthValues || {}) });
  const scaledMonths = (values, factor = 1) => Object.fromEntries(Object.entries(values).map(([month, value]) => [month, Number(value || 0) * factor]));
  const sumMonths = (...values) => values.reduce((total, current) => {
    Object.entries(current || {}).forEach(([month, value]) => { total[month] = (total[month] || 0) + Number(value || 0); });
    return total;
  }, {});
  const rows = [];
  const add = (code, name, saldo, group, natureza = "analytic", monthValues = {}, contas = []) =>
    rows.push({
      codigo_gerencial: code,
      categoria_gerencial: planNameCase(name),
      saldo,
      grupo_macro: group,
      natureza,
      monthValues,
      contas,
      qtd_lancamentos: contas.reduce((sum, conta) => sum + (conta.qtd_lancamentos || 0), 0),
    });
  const resultMonths = rowMonths(dre, "DRE.18");
  const depreciationMonths = rowMonths(dre, "DRE.12");
  const clientMonths = scaledMonths(rowMonths(bp, "01.01.02"), -1);
  const inventoryMonths = scaledMonths(rowMonths(bp, "01.01.03"), -1);
  const supplierMonths = rowMonths(bp, "02.01.01");
  const obligationMonths = sumMonths(rowMonths(bp, "02.01.03"), rowMonths(bp, "02.01.04"));
  add("DFCI.OP.RESULTADO", "Resultado líquido do período", value(dre, "DRE.18"), "Operacional", "analytic", resultMonths, analyticBreakdown(dre, "DRE.18"));
  add("DFCI.OP.DEPRECIACAO", "Depreciações e amortizações", value(dre, "DRE.12"), "Operacional", "analytic", depreciationMonths, analyticBreakdown(dre, "DRE.12"));
  add("DFCI.OP.CLIENTES", "Variação em clientes e outros recebíveis", -variation("01.01.02"), "Operacional", "analytic", clientMonths, analyticBreakdown(bp, "01.01.02"));
  add("DFCI.OP.ESTOQUES", "Variação em estoques", -variation("01.01.03"), "Operacional", "analytic", inventoryMonths, analyticBreakdown(bp, "01.01.03"));
  add("DFCI.OP.FORNECEDORES", "Variação em fornecedores", variation("02.01.01"), "Operacional", "analytic", supplierMonths, analyticBreakdown(bp, "02.01.01"));
  add(
    "DFCI.OP.OBRIGACOES",
    "Variação em obrigações trabalhistas e tributárias",
    variation("02.01.03") + variation("02.01.04"),
    "Operacional",
    "analytic",
    obligationMonths,
    [...analyticBreakdown(bp, "02.01.03"), ...analyticBreakdown(bp, "02.01.04")]
  );
  const operating = rows.reduce((sum, row) => sum + row.saldo, 0);
  const operatingMonths = sumMonths(resultMonths, depreciationMonths, clientMonths, inventoryMonths, supplierMonths, obligationMonths);
  add("DFCI.OP.LIQUIDO", "CAIXA LÍQUIDO DAS ATIVIDADES OPERACIONAIS", operating, "Operacional", "subtotal", operatingMonths);
  const directValue = (code) => direct.find((row) => row.codigo_gerencial === code)?.saldo || 0;
  // O subtotal ("DFC.INV.CAIXA_LIQUIDO") em si nunca tem contas próprias —
  // é só a soma dos 4 itens abaixo dele (ver applyDfcSubtotals/sumDfcRows,
  // que soma valores mas não junta as listas de contas). O detalhe
  // analítico mora nesses itens, não no subtotal — por isso buscar
  // ".contas" direto no subtotal sempre voltava vazio.
  const directContasFrom = (codes) => codes.flatMap((code) => direct.find((row) => row.codigo_gerencial === code)?.contas || []);
  const investmentMonths = rowMonths(direct, "DFC.INV.CAIXA_LIQUIDO");
  const financingMonths = rowMonths(direct, "DFC.FIN.CAIXA_LIQUIDO");
  add(
    "DFCI.INV.LIQUIDO",
    "CAIXA LÍQUIDO DAS ATIVIDADES DE INVESTIMENTO",
    directValue("DFC.INV.CAIXA_LIQUIDO"),
    "Investimento",
    "subtotal",
    investmentMonths,
    directContasFrom(["DFC.INV.IMOBILIZADO", "DFC.INV.ACOES_COTAS", "DFC.INV.VENDA_ATIVOS", "DFC.INV.JUROS_EMPRESTIMOS"])
  );
  add(
    "DFCI.FIN.LIQUIDO",
    "CAIXA LÍQUIDO DAS ATIVIDADES DE FINANCIAMENTO",
    directValue("DFC.FIN.CAIXA_LIQUIDO"),
    "Financiamento",
    "subtotal",
    financingMonths,
    directContasFrom(["DFC.FIN.CAPITAL", "DFC.FIN.LUCROS_DIV_PAGOS", "DFC.FIN.EMPRESTIMOS_TOMADOS", "DFC.FIN.EMPRESTIMOS_PAGOS", "DFC.FIN.MUTUO_TOMADO", "DFC.FIN.MUTUO_CONCEDIDO"])
  );
  add("DFCI.CASH.VARIACAO", "AUMENTO/(REDUÇÃO) NAS DISPONIBILIDADES", operating + directValue("DFC.INV.CAIXA_LIQUIDO") + directValue("DFC.FIN.CAIXA_LIQUIDO"), "Disponibilidades", "subtotal", sumMonths(operatingMonths, investmentMonths, financingMonths));
  add("DFCI.CASH.INICIO", "DISPONIBILIDADES NO INÍCIO DO PERÍODO", directValue("DFC.CASH.INICIO"), "Disponibilidades", "subtotal", rowMonths(direct, "DFC.CASH.INICIO"));
  add("DFCI.CASH.FIM", "DISPONIBILIDADES NO FINAL DO PERÍODO", directValue("DFC.CASH.FIM"), "Disponibilidades", "subtotal", rowMonths(direct, "DFC.CASH.FIM"));
  return rows;
}

// `comZeramento`: só pro Balanço (applyBpPeriodResult) — o DRE com o
// lançamento de zeramento DENTRO dá o resultado que ainda não foi levado pro
// PL (ver isResultClosingEntry).
export function buildReportTree(type, { comZeramento = false } = {}) {
  const mapping = mappingByClassification();
  const plan = planByCode();
  const entries = filteredJournal();
  const entryCountByPlan = new Map();
  const monthByPlan = new Map();
  const periodMovementByAccount = movementByAccount(entries, type, comZeramento);
  const previousMovementByAccount = type === "DRE" ? movementByAccount(entriesBeforePeriodStart(), type, comZeramento) : new Map();
  const rows = new Map();

  state.plano
    .filter((row) => row.demonstrativo === type)
    .forEach((row) => {
      rows.set(row.codigo_gerencial, {
        kind: "synthetic",
        demonstrativo: row.demonstrativo,
        codigo_gerencial: row.codigo_gerencial,
        categoria_gerencial: row.nome,
        grupo_macro: row.grupo_macro,
        nivel: Number(row.nivel || levelFromCode(row.codigo_gerencial)),
        aceita_depara: row.aceita_depara,
        saldo: 0,
        debito: 0,
        credito: 0,
        saldo_inicial: 0,
        saldo_anterior_balancete: 0,
        movimento_periodo: 0,
        saldo_final: 0,
        contas: [],
        qtd_lancamentos: 0,
        monthValues: {},
        hasValue: false,
        hasSyntheticChildren: false,
      });
    });

  if (type === "BP") {
    // Numeric BP already contains circulante/nao circulante groups in the plan.
  }

  rows.forEach((row) => {
    const parent = parentCode(row.codigo_gerencial);
    if (parent && rows.has(parent)) rows.get(parent).hasSyntheticChildren = true;
  });

  // Period-scoped gross debit/credit per managerial code — kept separate from
  // row.debito/row.credito (which mirror the whole imported trial balance,
  // not the selected period) so a compact "Entradas/Saidas" view can be
  // period-aware without disturbing the non-operating exclusion snapshot
  // logic that already depends on the trial-balance totals.
  const periodDebitByPlan = new Map();
  const periodCreditByPlan = new Map();

  entries.forEach((entry) => {
    // Só ignora o zeramento dentro do DRE — o Balanço (BP) precisa dele pra
    // fechar o PL de verdade (ver isResultClosingEntry acima).
    if (type === "DRE" && !comZeramento && isResultClosingEntry(entry)) return;
    const mapped = mapping.get(entry.classificacao) || {};
    const codigoGerencial = entry.codigo_gerencial || mapped.codigo_gerencial || "";
    if (!codigoGerencial) return;
    const planRow = plan.get(codigoGerencial);
    if (planRow && planRow.demonstrativo !== type) return;
    const month = String(entry.data || "").slice(0, 7);
    const value = reportEntryValue(type, entry, planRow);
    ancestors(codigoGerencial).forEach((code) => {
      entryCountByPlan.set(code, (entryCountByPlan.get(code) || 0) + 1);
      const months = monthByPlan.get(code) || {};
      months[month] = (months[month] || 0) + value;
      monthByPlan.set(code, months);
      periodDebitByPlan.set(code, (periodDebitByPlan.get(code) || 0) + Number(entry.debito || 0));
      periodCreditByPlan.set(code, (periodCreditByPlan.get(code) || 0) + Number(entry.credito || 0));
    });
  });

  balanceteDoPeriodo()
    .filter((account) => account.tipo_sintetica === "nao")
    .forEach((account) => {
      const map = mapping.get(account.classificacao);
      if (!map || map.demonstrativo !== type) return;
      const accountValue = reportAccountValue(type, account, periodMovementByAccount, previousMovementByAccount);
      ancestors(map.codigo_gerencial).forEach((code) => {
        const row = rows.get(code);
        if (!row) return;
        row.saldo += accountValue.final;
        row.debito += account.debito;
        row.credito += account.credito;
        row.saldo_inicial += accountValue.initial;
        row.saldo_anterior_balancete += accountValue.previous;
        row.movimento_periodo += accountValue.movement;
        row.saldo_final += accountValue.final;
        row.contas.push(account);
        row.hasValue = true;
      });
    });

  rows.forEach((row, code) => {
    row.qtd_lancamentos = entryCountByPlan.get(code) || 0;
    row.monthValues = monthByPlan.get(code) || {};
    row.periodDebito = periodDebitByPlan.get(code) || 0;
    row.periodCredito = periodCreditByPlan.get(code) || 0;
  });

  if (type === "DRE") {
    applyNonOperatingExclusions(rows);
    applyDreFormulas(rows);
  }
  if (type === "BP") applyBpPeriodResult(rows);

  return Array.from(rows.values())
    .filter((row) => row.hasValue || row.qtd_lancamentos || row.nivel <= 2)
    .sort((a, b) => a.codigo_gerencial.localeCompare(b.codigo_gerencial, "pt-BR", { numeric: true }));
}

// "Resultado do exercício" no PL: o resultado do período que AINDA está nas
// contas de resultado. O que o zeramento (trimestral ou anual) já levou pra
// Lucros/Prejuízos acumulados está no saldo dessas contas de PL — somar o
// resultado inteiro do DRE de novo contava duas vezes (o Balanço da
// TERMOPLEX não fechava: em 2025 pelo resultado do ano, em 2026 pelo do 1º
// semestre). Por isso aqui o DRE é calculado COM o zeramento; o DRE da tela
// continua sem ele.
function applyBpPeriodResult(rows) {
  const targetCode = "03.02.01.05";
  const dreRows = buildReportTree("DRE", { comZeramento: true });
  const resultRow = dreRows.find((row) => row.codigo_gerencial === "DRE.18")
    || dreRows.find((row) => row.codigo_gerencial === "DRE.13");
  if (!resultRow) return;

  const monthValues = resultRow.monthValues || {};
  const periodResult = Object.keys(resultRow.monthValues || {}).length
    ? sumObjectValues(resultRow.monthValues)
    : Number(resultRow.saldo || 0);
  const bpValue = Number(periodResult || 0);
  const previousValue = dreResultBeforePeriodStart({ comZeramento: true });
  const totalValue = previousValue + bpValue;
  const target = ensureSyntheticRow(rows, targetCode, {
    demonstrativo: "BP",
    categoria_gerencial: "Resultado do exercicio",
    grupo_macro: "Patrimonio Liquido",
    nivel: 5,
  });

  target.categoria_gerencial = planNameCase("Resultado do exercicio");
  target.saldo = totalValue;
  target.saldo_final = totalValue;
  target.movimento_periodo = bpValue;
  target.saldo_inicial = previousValue;
  target.saldo_anterior_balancete = previousValue;
  target.monthValues = monthValues;
  target.hasValue = true;
  target.isFormula = true;
  target.contas = [];
  target.qtd_lancamentos = Number(resultRow.qtd_lancamentos || 0);

  ancestors(targetCode).filter((code) => code !== targetCode).forEach((code) => {
    const row = rows.get(code);
    if (!row) return;
    row.saldo += totalValue;
    row.saldo_final += totalValue;
    row.saldo_inicial += previousValue;
    row.saldo_anterior_balancete += previousValue;
    row.movimento_periodo += bpValue;
    row.monthValues = sumMonthObjects(row.monthValues || {}, monthValues);
    row.hasValue = true;
    row.isFormula = row.codigo_gerencial === "03" ? true : row.isFormula;
    row.qtd_lancamentos += Number(resultRow.qtd_lancamentos || 0);
  });
}

function dreResultBeforePeriodStart({ comZeramento = false } = {}) {
  const entries = entriesBeforePeriodStart();
  if (!entries.length) return 0;
  const mapping = mappingByClassification();
  const plan = planByCode();
  const values = new Map();

  entries.forEach((entry) => {
    if (!comZeramento && isResultClosingEntry(entry)) return;
    const codigoGerencial = entry.codigo_gerencial || mapping.get(entry.classificacao)?.codigo_gerencial || "";
    if (!codigoGerencial) return;
    const planRow = plan.get(codigoGerencial);
    if (planRow && planRow.demonstrativo !== "DRE") return;
    const value = reportEntryValue("DRE", entry, planRow);
    ancestors(codigoGerencial).forEach((code) => {
      values.set(code, (values.get(code) || 0) + value);
    });
  });

  applyDreFormulaValues(values);
  return values.get("DRE.18") || values.get("DRE.13") || 0;
}

function applyDreFormulaValues(values) {
  [
    ["DRE.03", ["DRE.01", "DRE.02"]],
    ["DRE.05", ["DRE.03", "DRE.04"]],
    ["DRE.11", ["DRE.05", "DRE.06", "DRE.07", "DRE.08", "DRE.09", "DRE.10"]],
    ["DRE.13", ["DRE.11", "DRE.12"]],
    ["DRE.16", ["DRE.13", "DRE.14", "DRE.15"]],
    ["DRE.18", ["DRE.16", "DRE.17"]],
  ].forEach(([target, sources]) => {
    values.set(target, sources.reduce((sum, code) => sum + Number(values.get(code) || 0), 0));
  });
}

function dfcStructure() {
  const custom = state.dfcStructure.map(normalizeDfcStructureRow).filter((row) => row.code && row.name);
  return custom.length ? custom : defaultDfcStructure();
}

function normalizeDfcStructureRow(row) {
  return {
    number: String(row.number || row.numero || row.id || "").trim(),
    code: row.code || row.codigo || row.codigo_gerencial || "",
    name: row.name || row.descricao || row.nome || row.categoria_gerencial || "",
    group: row.group || row.grupo || row.grupo_macro || "",
    level: Number(row.level || row.nivel || 1),
    nature: row.nature || row.natureza || "analytic",
  };
}

function defaultDfcStructure() {
  return [
    { code: "DFC.OP", name: "ATIVIDADES OPERACIONAIS", group: "Operacional", level: 1, nature: "heading" },
    { code: "DFC.OP.CLIENTES", name: "Valores recebidos de clientes", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.FORNECEDORES", name: "Valores pagos a fornecedores", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.EMPREGADOS", name: "Valores pagos a empregados", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.CAIXA_OPERACOES", name: "CAIXA GERADO PELAS OPERACOES", group: "Operacional", level: 2, nature: "subtotal" },
    { code: "DFC.OP.REC_FIN", name: "Receitas financeiras", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.DESP_FIN", name: "Despesas financeiras", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.TRIBUTOS", name: "Tributos pagos", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.CAIXA_ANTES_EXTRA", name: "FLUXO DE CAIXA ANTES DE ITENS EXTRAORDINARIOS", group: "Operacional", level: 2, nature: "subtotal" },
    { code: "DFC.OP.SEGUROS", name: "Recebimento por indenizacao de seguros", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.LUCROS_DIV_RECEBIDOS", name: "Recebimentos de lucros e dividendos", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.OUTROS", name: "Outros recebimentos/(pagamento) liquidos", group: "Operacional", level: 2, nature: "analytic" },
    { code: "DFC.OP.CAIXA_LIQUIDO", name: "CAIXA LIQUIDO PROVENIENTE DAS ATIVIDADES OPERACIONAIS", group: "Operacional", level: 2, nature: "subtotal" },
    { code: "DFC.INV", name: "ATIVIDADES DE INVESTIMENTO", group: "Investimento", level: 1, nature: "heading" },
    { code: "DFC.INV.IMOBILIZADO", name: "Compras de imobilizado", group: "Investimento", level: 2, nature: "analytic" },
    { code: "DFC.INV.ACOES_COTAS", name: "Aquisicao de acoes/cotas", group: "Investimento", level: 2, nature: "analytic" },
    { code: "DFC.INV.VENDA_ATIVOS", name: "Recebimentos por vendas de ativos permanentes", group: "Investimento", level: 2, nature: "analytic" },
    { code: "DFC.INV.JUROS_EMPRESTIMOS", name: "Juros recebidos de emprestimos", group: "Investimento", level: 2, nature: "analytic" },
    { code: "DFC.INV.CAIXA_LIQUIDO", name: "CAIXA LIQUIDO USADO NAS ATIVIDADES DE INVESTIMENTOS", group: "Investimento", level: 2, nature: "subtotal" },
    { code: "DFC.FIN", name: "ATIVIDADES DE FINANCIAMENTO", group: "Financiamento", level: 1, nature: "heading" },
    { code: "DFC.FIN.CAPITAL", name: "Integralizacao de capital", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.LUCROS_DIV_PAGOS", name: "Pagamentos de lucros e dividendos", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.EMPRESTIMOS_TOMADOS", name: "Emprestimos tomados", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.EMPRESTIMOS_PAGOS", name: "Pagamentos de emprestimos/Debentures", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.MUTUO_TOMADO", name: "Mutuos tomados de empresas do grupo (liquido)", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.MUTUO_CONCEDIDO", name: "Mutuos concedidos a empresas do grupo (liquido)", group: "Financiamento", level: 2, nature: "analytic" },
    { code: "DFC.FIN.CAIXA_LIQUIDO", name: "CAIXA LIQUIDO GERADO PELAS ATIVIDADES DE FINANCIAMENTOS", group: "Financiamento", level: 2, nature: "subtotal" },
    { code: "DFC.CASH.VARIACAO", name: "AUMENTO/REDUCAO NAS DISPONIBILIDADES", group: "Disponibilidades", level: 1, nature: "subtotal" },
    { code: "DFC.CASH.INICIO", name: "DISPONIBILIDADES - NO INICIO DO PERIODO", group: "Disponibilidades", level: 1, nature: "subtotal" },
    { code: "DFC.CASH.FIM", name: "DISPONIBILIDADES - NO FINAL DO PERIODO", group: "Disponibilidades", level: 1, nature: "subtotal" },
  ];
}
function isCashEntry(entry) {
  return isCashGerencialCode(gerencialCodeForEntry(entry));
}

// O código da conta como a pessoa conhece. No grupo a classificação vem com
// o id interno da empresa na frente ("emp_123::1.1.20.400.1") e, numa linha
// somada entre empresas, é uma lista delas — aqui sai só o código, sem
// repetir ("1.1.20.400.1"; códigos diferentes separados por vírgula).
export function codigoDeExibicao(classificacao) {
  const codigos = (Array.isArray(classificacao) ? classificacao : [classificacao]).map((codigo) => String(codigo ?? "").split("::").pop()).filter(Boolean);
  return [...new Set(codigos)].join(", ");
}

// Mesmo teste de isCashEntry, só que a partir do código gerencial direto —
// usado pela tela de Vínculo DFC (VinculoDfc.jsx), que não tem um
// lançamento em mãos, só a conta. Caixa e equivalentes nunca têm destino
// de DFC próprio: eles SÃO o caixa, quem entra na classificação é sempre a
// contrapartida deles (ver findCashPieces/classifyDfcEntry acima).
export function isCashGerencialCode(codigoGerencial) {
  const code = String(codigoGerencial || "");
  return code === "01.01.01" || code.startsWith("01.01.01.");
}

// "IMPLANTAÇÃO DE SALDO": lançamento que abre o saldo da empresa na Domínio. Não é
// falha de contrapartida: entra na DFC (a variação de caixa vem do balancete e
// precisa fechar) numa linha própria, "Implantação de saldo".
export function isImplantacaoSaldo(entry) {
  return normalize(entry?.historico).includes("implantacao de saldo");
}

function isOpeningBalanceEntry(entry) {
  return normalize(entry.historico).includes("saldo anterior");
}

// A contrapartida PRINCIPAL de um lançamento de caixa é achada por
// EMPRESA + DATA + HISTÓRICO idênticos (ex.: "PAGAMENTO EMPRESTIMO
// PRONAMPE 07/48" bate nos dois lados). entry.companyId identifica de
// qual empresa é o lançamento (ver groups.js) — sem isso, um pagamento de
// uma empresa podia casar com a contrapartida de OUTRA empresa do grupo
// só por coincidência de data e histórico, bem provável entre empresas
// irmãs com o mesmo tipo de empréstimo. Fora do modo grupo, companyId é
// undefined pra todo mundo, então isso não muda nada pra uma empresa só.
function dfcGroupKey(entry) {
  return JSON.stringify([entry.companyId || "", entry.data || "", normalize(entry.historico)]);
}

// Só empresa + data (sem histórico) — usada como fallback quando a
// contrapartida principal não fecha sozinha o valor do lançamento de
// caixa: é o sinal de um LANÇAMENTO COMPOSTO, uma baixa de caixa só
// cobrindo duas contas ao mesmo tempo (ex.: parcela do empréstimo +
// juros), cada uma com seu PRÓPRIO histórico (ex.: "JUROS S/ PAGAMENTO
// EMPRESTIMO PRONAMPE 07/48", diferente de "PAGAMENTO EMPRESTIMO
// PRONAMPE 07/48") — por isso não entram no casamento principal, exato
// por histórico.
function dfcDayKey(entry) {
  return JSON.stringify([entry.companyId || "", entry.data || ""]);
}

function indexByKey(entries, keyFn) {
  const index = new Map();
  entries.forEach((entry) => {
    const key = keyFn(entry);
    const list = index.get(key) || [];
    list.push(entry);
    index.set(key, list);
  });
  return index;
}

function entryValue(entry) {
  return Number(entry.debito || 0) - Number(entry.credito || 0);
}

// Uma "peça" pronta pra addDfcValue: mesma data/histórico/empresa do
// lançamento de caixa original, mas com o valor de UMA contrapartida
// específica, direto do jeito que está no diário DELA — sem calcular
// fração nem proporção nenhuma. Inverte débito/crédito porque o valor de
// quem contrapartida (ex.: um débito que reduz um passivo) precisa virar
// o equivalente "do lado do caixa" (uma saída) pra addDfcValue somar
// certo — é a mesma relação que já existia entre um cashEntry e seu
// counterpart no caso simples de sempre.
function cashPieceFor(cashEntry, counterpart) {
  return { ...cashEntry, debito: Number(counterpart.credito || 0), credito: Number(counterpart.debito || 0) };
}

// Empacota uma lista de contrapartidas já resolvidas (uma perna ou duas de
// um lançamento composto) no formato que findCashPieces devolve.
function closeCashPieces(cashEntry, counterparts) {
  return { pieces: counterparts.map((counterpart) => ({ counterpart, entry: cashPieceFor(cashEntry, counterpart) })), leftover: 0 };
}

// Retorna { pieces, leftover }:
//   - pieces: lista de { counterpart, entry } prontos pra addDfcValue —
//     um só no caso de sempre (contrapartida exata), dois quando é um
//     lançamento composto que fechou certinho (a soma das contrapartidas
//     bate com o valor do lançamento de caixa).
//   - leftover: quanto do valor do lançamento de caixa NÃO foi possível
//     explicar com nenhuma contrapartida — vai pra "Sem contrapartida
//     identificada" (nunca fica perdido/escondido).
// Retorna null quando a contrapartida é outra conta de caixa/equivalente
// (transferência entre disponibilidades — Caixa pra Aplicação, entre
// fundos etc.) — não é entrada nem saída de caixa de verdade, então o
// lançamento inteiro é ignorado, nunca sobra em "sem contrapartida".
//
// Tenta, em ordem (do mais certo pro mais arriscado — só avança pro
// próximo nível se o anterior não fechou o valor em centavos):
//  1. uma conta NÃO-caixa do MESMO histórico do caixa cujo valor sozinho já
//     fecha (testa TODAS as candidatas, não só a primeira — quando várias
//     contas dividem um histórico genérico no mesmo dia, ex. "RENDIMENTO DE
//     APLICACAO FINANCEIRA" batendo em 4 fundos diferentes, a primeira da
//     lista raramente é a que pertence a ESSE lançamento específico — e o
//     fato de haver OUTRAS contas de caixa também nesse histórico, os
//     outros 3 fundos, não pode ser confundido com transferência);
//  2. uma conta NÃO-caixa do mesmo histórico como perna principal + uma
//     segunda conta não-caixa no mesmo dia, com QUALQUER outro histórico,
//     cuja soma feche (o caso do empréstimo + juros: históricos
//     diferentes, mesmo dia);
//  3. quando NENHUMA perna do lançamento compartilha o histórico do caixa
//     — comum quando o extrato bancário importado usa uma descrição
//     própria (ex. "RECEBIMENTO - ... BAIXA POR COBRANCA ESCRITURAL - DOC
//     N 17792") que não bate com o histórico lançado nas contas
//     contrapartida (ex. "CLIENTES DIVERSOS" + "JUROS E MULTAS ATIVAS"), ou
//     é um "vários débitos para vários créditos" de verdade (ex.: um
//     pagamento de tributos saindo do Caixa e entrando em INSS + IRRF +
//     Salários, cada um com histórico próprio) — procura só por empresa +
//     dia, sem exigir histórico igual: uma conta não-caixa sozinha, um par,
//     ou uma trinca delas, cuja soma feche exatamente. Exigir o fechamento
//     exato em centavos é o que evita casar lançamentos que só coincidem
//     de estar no mesmo dia por acaso.
//  4. só se NADA acima fechou: confere se é uma TRANSFERÊNCIA entre contas
//     de caixa/equivalentes — outra conta de caixa aparece no mesmo
//     histórico, ou no mesmo dia com o valor batendo exato — e, se for,
//     ignora o lançamento inteiro (não é entrada/saída de caixa de
//     verdade). Só chega até aqui depois de garantir que NENHUMA conta
//     real explicava o valor, senão um histórico genérico compartilhado
//     por caixa E por uma conta de verdade (caso 1 acima) seria confundido
//     com transferência.
function findCashPieces(cashEntry, groupIndex, dayIndex) {
  const cashValue = entryValue(cashEntry);
  const target = Math.round(-cashValue * 100);
  const sameHistoricoAll = (groupIndex.get(dfcGroupKey(cashEntry)) || []).filter((entry) => entry !== cashEntry);
  const sameDayAll = (dayIndex.get(dfcDayKey(cashEntry)) || []).filter((entry) => entry !== cashEntry);
  const sameHistorico = sameHistoricoAll.filter((entry) => !isCashEntry(entry));
  const sameDay = sameDayAll.filter((entry) => !isCashEntry(entry));

  // LOTE DA DOMÍNIO (codi_lote): quando a linha traz o número do lote, as pernas do
  // lançamento composto estão juntas por definição (um lote fecha débito = crédito),
  // sem adivinhar por histórico ou valor. O que mexeu no caixa é a soma das pernas de
  // caixa do lote; as outras pernas explicam isso. A primeira perna de caixa leva as
  // contrapartidas e as demais ficam de fora (já estão no líquido). Líquido zero = só
  // transferência entre disponibilidades. Linha sem lote segue as regras abaixo.
  if (cashEntry.lote_dominio) {
    const doLote = (dayIndex.get(dfcDayKey(cashEntry)) || []).filter((entry) => entry.lote_dominio === cashEntry.lote_dominio);
    const pernasCaixa = doLote.filter(isCashEntry);
    const pernasOutras = doLote.filter((entry) => !isCashEntry(entry));
    if (pernasOutras.length) {
      const liquidoLote = pernasCaixa.reduce((soma, entry) => soma + Math.round(entryValue(entry) * 100), 0);
      if (liquidoLote === 0 || pernasCaixa[0] !== cashEntry) return null;
      return closeCashPieces(cashEntry, pernasOutras);
    }
    if (pernasCaixa.length > 1) return null;
  }

  const exactSingle = sameHistorico.find((entry) => Math.round(entryValue(entry) * 100) === target);
  if (exactSingle) return closeCashPieces(cashEntry, [exactSingle]);

  for (const primary of sameHistorico) {
    const remainder = target - Math.round(entryValue(primary) * 100);
    const extra = sameDay.find((entry) => entry !== primary && Math.round(entryValue(entry) * 100) === remainder);
    if (extra) return closeCashPieces(cashEntry, [primary, extra]);
  }

  // PAR DE CAIXA COM DIFERENÇA (lançamento composto com duas contas de caixa):
  // ex. C Caixa 5.000,00 / D Banco 4.174,71 / D Descontos concedidos 825,29
  // (a tarifa, com outro histórico), ou C Caixa 975,00 + C Juros 20,79 / D Banco
  // 992,29 + D Descontos 3,50. As duas pernas de caixa têm o mesmo histórico,
  // uma sai e a outra entra; o que de fato mexeu no caixa é só a diferença, e
  // ela é fechada por UMA ou MAIS contas que não são caixa do mesmo dia
  // (histórico qualquer). Cada saída é pareada com uma entrada (na ordem do
  // razão); os pares anteriores já consomem as contas que usaram, então
  // lotes repetidos no mesmo dia não disputam a mesma conta. A primeira perna
  // do par leva as contrapartidas; a outra é a transferência e fica de fora.
  const pernas = (groupIndex.get(dfcGroupKey(cashEntry)) || []).filter(isCashEntry);
  const saidas = pernas.filter((e) => entryValue(e) < 0);
  const entradas = pernas.filter((e) => entryValue(e) > 0);
  if (saidas.length && entradas.length) {
    const posicao = saidas.includes(cashEntry) ? saidas.indexOf(cashEntry) : entradas.indexOf(cashEntry);
    if (saidas[posicao] && entradas[posicao]) {
      let restantes = sameDay;
      let doPar = null;
      for (let i = 0; i <= posicao; i += 1) {
        if (!saidas[i] || !entradas[i]) break;
        const liquido = Math.round(entryValue(saidas[i]) * 100) + Math.round(entryValue(entradas[i]) * 100);
        if (liquido === 0) continue;
        const unica = restantes.find((e) => Math.round(entryValue(e) * 100) === -liquido);
        const achadas = unica ? [unica] : findClosingCombination({ debito: liquido > 0 ? liquido / 100 : 0, credito: liquido < 0 ? -liquido / 100 : 0 }, restantes);
        if (!achadas.length) {
          if (i === posicao) doPar = null;
          continue;
        }
        restantes = restantes.filter((e) => !achadas.includes(e));
        if (i === posicao) doPar = achadas;
      }
      if (doPar) return cashEntry === saidas[posicao] ? closeCashPieces(cashEntry, doPar) : null;
    }
  }

  // Transferência por HISTÓRICO IDÊNTICO (mesma empresa+data+texto, ver
  // dfcGroupKey) E VALOR EXATO batendo — sinal forte o bastante pra vencer
  // o fallback mais fraco logo abaixo (daySingle: mesmo dia, QUALQUER
  // valor batendo, sem olhar o histórico), mas só quando os DOIS lados
  // realmente se cancelam (não basta só existir alguma outra conta de
  // caixa no mesmo grupo — um histórico genérico reaproveitado em várias
  // transações reais e não relacionadas no mesmo dia é comum demais nesse
  // diário pra usar só "existe uma conta de caixa no grupo" como sinal).
  // Entra em jogo AQUI, depois de exactSingle/par+trinca: uma conta de
  // verdade com o mesmo histórico já teria fechado o lançamento ali, e não
  // pode perder pra essa checagem. Achado com um caso real: um PIX entre
  // contas próprias (mesmo histórico nos dois lados, valores exatamente
  // opostos) coincidiu, no mesmo dia, com um pagamento de R$10.000 pro
  // sócio que também batia o valor — o daySingle casava errado com o
  // pagamento do sócio antes de qualquer checagem de transferência rodar,
  // contando a transferência como se fosse uma saída de caixa de verdade
  // (inflava a saída do período em R$10.000 sem nenhum lançamento real por
  // trás).
  if (sameHistoricoAll.some((entry) => isCashEntry(entry) && Math.round(entryValue(entry) * 100) === target)) return null;

  const daySingle = sameDay.find((entry) => Math.round(entryValue(entry) * 100) === target);
  if (daySingle) return closeCashPieces(cashEntry, [daySingle]);

  // Um "vários débitos para vários créditos" real pode ter 3+ contas do
  // outro lado (ex.: um pagamento de tributos com Caixa de um lado e
  // INSS + IRRF + Salários do outro, cada um com histórico próprio) — o
  // single acima sozinho não fecha nesses casos. findClosingCombination é
  // a mesma busca por combinação (subset-sum, até 8 lançamentos) usada no
  // Diário da conta — reaproveitada aqui em vez de duplicar uma versão mais
  // fraca só de par/trinca com teto fixo de candidatos, que ficava sem
  // achar combinações genuínas em dias muito movimentados.
  const combination = findClosingCombination(cashEntry, sameDay);
  if (combination.length) return closeCashPieces(cashEntry, combination);

  // Transferência por histórico idêntico já foi tratada bem no início desta
  // função (sinal forte, checado antes de qualquer fallback). Isso aqui é
  // só o fallback mais fraco: mesma DATA (sem histórico batendo) e mesmo
  // valor de outra conta de caixa — só entra em jogo depois de já ter
  // tentado achar uma contrapartida de verdade acima.
  const transferByDay = sameDayAll.some((entry) => isCashEntry(entry) && Math.round(entryValue(entry) * 100) === target);
  if (transferByDay) return null;

  // LOTE COM PERNAS DE CAIXA DE HISTÓRICOS DIFERENTES: ex. D Banco 8.996,50 ("RECEBIMENTO
  // DE COBRANÇA…") contra C Caixa 4.500 + C Caixa 4.500 (um histórico por venda) e
  // tarifas à parte; ou D Caixa 199.830,53 contra C Banco 23.273,77 + C Descontos
  // 176.556,76. Nenhum passo acima casa porque o histórico das pernas de caixa não
  // é o mesmo. Aqui procura, entre TODAS as outras linhas do dia (caixa e não-caixa),
  // o menor conjunto que fecha este lançamento em centavos. Se há pernas de caixa no
  // conjunto, o que mexeu no caixa é só a diferença entre elas: a primeira perna de
  // caixa do conjunto (na ordem do razão) leva as contas que não são caixa; as
  // demais são transferência e ficam de fora.
  if (sameDayAll.length) {
    const combinacao = findClosingCombination(cashEntry, sameDayAll);
    if (combinacao.length && combinacao.some(isCashEntry)) {
      const doDia = dayIndex.get(dfcDayKey(cashEntry)) || [];
      const pernasDoConjunto = [cashEntry, ...combinacao].filter(isCashEntry);
      const primeira = pernasDoConjunto.reduce((a, b) => (doDia.indexOf(b) < doDia.indexOf(a) ? b : a));
      if (primeira !== cashEntry) return null;
      const naoCaixa = combinacao.filter((e) => !isCashEntry(e));
      return naoCaixa.length ? closeCashPieces(cashEntry, naoCaixa) : null;
    }
  }

  // Não achou como fechar de jeito nenhum e não é transferência. Se existe
  // ao menos uma conta do MESMO histórico do caixa, usa ela do jeito que é
  // (valor dela mesma, não uma fração) e deixa o restante visível em "Sem
  // contrapartida identificada". Sem NENHUMA candidata de histórico igual,
  // não força uma conta qualquer do mesmo dia só porque ela existe —
  // melhor um leftover limpo (sem contrapartida nenhuma anotada) do que um
  // par inventado.
  const fallback = sameHistorico[0];
  if (!fallback) return { pieces: [], leftover: cashValue };
  return {
    pieces: [{ counterpart: fallback, entry: cashPieceFor(cashEntry, fallback) }],
    leftover: cashValue - -entryValue(fallback),
  };
}

function prepareDfcConfig() {
  const structureByNumber = new Map(dfcStructure()
    .filter((item) => item.number && item.code)
    .map((item) => [String(item.number), item.code]));
  return {
    links: state.dfcLinks.map((row) => normalizeDfcLink(row, structureByNumber)).filter((link) => link.codigo && link.destino),
    rules: state.dfcRules.map(normalizeDfcRule).filter((rule) => rule.tipo && rule.valor && rule.destino),
    // Vínculo por empresa (tela "Vínculo DFC") — sempre checado ANTES do
    // vínculo global (CSV): é uma escolha explícita do usuário pra ESSA
    // empresa, deve vencer o padrão que vale pra todo mundo.
    overrides: normalizeDfcOverrides(state.dfcOverrides),
    // No grupo, cada lançamento usa o Vínculo DFC da empresa DELE — o mesmo
    // que vale quando a empresa é aberta sozinha. Antes o grupo ignorava os
    // vínculos das empresas (ex.: "Honorários advocatícios" ia pra
    // Fornecedores na empresa e pra Clientes no grupo).
    overridesByCompany: state.activeGroupId ? groupDfcOverrides() : null,
  };
}

function normalizeDfcOverrides(rows) {
  return (rows || []).map(normalizeDfcOverride).filter((item) => (item.codigo || item.conta) && item.destino);
}

function groupDfcOverrides() {
  const group = (state.groups || []).find((item) => item.id === state.activeGroupId);
  const ids = new Set(group?.companyIds || []);
  return new Map((state.companies || []).filter((company) => ids.has(company.id)).map((company) => [company.id, normalizeDfcOverrides(company.dfcOverrides)]));
}

function normalizeDfcOverride(row) {
  return { codigo: String(row.codigo_gerencial || row.codigo || "").trim(), conta: String(row.classificacao_conta || "").trim(), destino: String(row.destino || "").trim() };
}

function classifyDfcEntry(cashEntry, counterpart, dfcConfig) {
  const cashValue = Number(cashEntry.debito || 0) - Number(cashEntry.credito || 0);
  const code = gerencialCodeForEntry(counterpart);
  const text = normalize(`${counterpart?.descricao_conta || ""} ${counterpart?.categoria_gerencial || ""} ${counterpart?.grupo_macro || ""} ${counterpart?.historico || cashEntry.historico || ""}`);
  const overrides = dfcConfig.overridesByCompany ? dfcConfig.overridesByCompany.get((counterpart || cashEntry)?.companyId) || [] : dfcConfig.overrides;
  const linkTarget = dfcLinkTarget(code, cashValue, dfcConfig.links, overrides, true, String((counterpart || cashEntry)?.classificacao || "").split("::").pop());
  if (linkTarget) return linkTarget;
  const manualTarget = dfcRuleTarget(cashEntry, counterpart, code, text, dfcConfig.rules);
  if (manualTarget) {
    return directionalDfcTarget(manualTarget, cashValue);
  }

  if (text.includes("sinistro") || text.includes("indenizacao") || text.includes("indenizacao")) return "DFC.OP.SEGUROS";
  if (text.includes("dividendo") || text.includes("lucro recebido")) return cashValue >= 0 ? "DFC.OP.LUCROS_DIV_RECEBIDOS" : "DFC.FIN.LUCROS_DIV_PAGOS";
  return dfcCodeHeuristic(code, cashValue, text);
}

// Cadeia de heurísticas por PREFIXO do código gerencial (mais duas
// checagens de texto embutidas nela — juros de empréstimo e
// salário/folha/fgts/inss) usada como último recurso, quando não há
// vínculo (nem por empresa, nem o global) e nenhuma regra manual bateu.
// Extraída em função própria pra também servir resolveDfcDirectDestino
// (tela de Vínculo DFC), que só tem o código na mão — sem lançamento real,
// `text` chega vazio lá, então só a parte por código entra em ação.
function dfcCodeHeuristic(code, cashValue, text = "") {
  if (code.startsWith("03.01")) return "DFC.FIN.CAPITAL";
  if (code.startsWith("02.01.02") || code.startsWith("02.02.01")) return cashValue >= 0 ? "DFC.FIN.EMPRESTIMOS_TOMADOS" : "DFC.FIN.EMPRESTIMOS_PAGOS";
  if (code.startsWith("02.01.07") || code.startsWith("03.02.01.04") || code.startsWith("DRE.10.02.05")) return "DFC.FIN.LUCROS_DIV_PAGOS";
  if (code.startsWith("01.02.03") || code.startsWith("01.02.04")) return cashValue >= 0 ? "DFC.INV.VENDA_ATIVOS" : "DFC.INV.IMOBILIZADO";
  if (code.startsWith("01.02.02")) return cashValue >= 0 ? "DFC.INV.VENDA_ATIVOS" : "DFC.INV.ACOES_COTAS";
  if (code.startsWith("DRE.14.01")) return text.includes("emprest") ? "DFC.INV.JUROS_EMPRESTIMOS" : "DFC.OP.REC_FIN";
  if (code.startsWith("DRE.14.02")) return "DFC.OP.DESP_FIN";
  if (code.startsWith("DRE.02") || code.startsWith("DRE.08") || code.startsWith("DRE.17") || code.startsWith("02.01.03")) return "DFC.OP.TRIBUTOS";
  if (code.startsWith("02.01.04") || code.startsWith("DRE.04.03.07") || code.startsWith("DRE.07.01") || text.includes("salario") || text.includes("folha") || text.includes("fgts") || text.includes("inss")) return "DFC.OP.EMPREGADOS";
  if (code.startsWith("DRE.01") || code.startsWith("01.01.02.01")) return "DFC.OP.CLIENTES";
  if (code.startsWith("02.01.01") || code.startsWith("DRE.04") || code.startsWith("DRE.06") || code.startsWith("DRE.07")) return "DFC.OP.FORNECEDORES";
  return "DFC.OP.OUTROS";
}

function dfcLinkTarget(code, cashValue, links, overrides = [], direcional = true, conta = "") {
  const dirigir = (destino) => (direcional ? directionalDfcTarget(destino, cashValue) : destino);
  // vínculo por CONTA (só ela) vence o vínculo por código gerencial (todas as contas do mesmo código)
  const porConta = conta ? overrides.find((item) => item.conta && item.conta === conta) : null;
  if (porConta) return dirigir(porConta.destino);
  const overrideMatch = overrides
    .filter((item) => item.codigo && (code === item.codigo || code.startsWith(`${item.codigo}.`)))
    .sort((a, b) => b.codigo.length - a.codigo.length)[0];
  if (overrideMatch) return dirigir(overrideMatch.destino);
  const match = links
    .filter((link) => code === link.codigo || code.startsWith(`${link.codigo}.`))
    .sort((a, b) => b.codigo.length - a.codigo.length)[0];
  return dirigir(match?.destino || "");
}

// Opções válidas de destino da DFC direta (só as folhas "analíticas" da
// estrutura — cabeçalhos e subtotais não são destino de ninguém) — usadas
// pelo seletor da tela de Vínculo DFC.
export function dfcDirectTargetOptions() {
  return dfcStructure()
    .filter((item) => item.nature === "analytic")
    .map((item) => ({ code: item.code, name: item.name, group: item.group }));
}

// "Pra onde essa conta vai hoje" na DFC direta — mesma cadeia de resolução
// usada de verdade no cálculo (vínculo desta empresa > vínculo global >
// heurística por código), sem precisar de um lançamento real: usa
// o destino BASE da conta, sem o desvio por direção: o que está salvo no
// vínculo aparece como foi escolhido (ex.: imobilizado = Compras de
// imobilizado). A direção de verdade é decidida por lançamento no cálculo
// (venda cai sozinha em Recebimentos por vendas de ativos).
export function resolveDfcDirectDestino(codigoGerencial, classificacao = "") {
  const code = String(codigoGerencial || "");
  if (!code) return "";
  const dfcConfig = prepareDfcConfig();
  const linkTarget = dfcLinkTarget(code, 1, dfcConfig.links, dfcConfig.overrides, false, String(classificacao || ""));
  if (linkTarget) return linkTarget;
  // investimento (01.02.*): a heurística muda de lado pelo sinal; aqui vale o lado da compra
  return dfcCodeHeuristic(code, code.startsWith("01.02") ? -1 : 1, "");
}

function normalizeDfcLink(row, structureByNumber = new Map()) {
  const number = String(row.dfc_numero || row.numero_dfc || row.numero || "").trim();
  return {
    codigo: String(row.codigo_gerencial || row.codigo || "").trim(),
    destino: String(row.destino_dfc || row.destino || row.codigo_dfc || structureByNumber.get(number) || "").trim(),
  };
}

function directionalDfcTarget(target, cashValue) {
  if (target === "DFC.FIN.EMPRESTIMOS_TOMADOS" && cashValue < 0) return "DFC.FIN.EMPRESTIMOS_PAGOS";
  if (target === "DFC.INV.IMOBILIZADO" && cashValue >= 0) return "DFC.INV.VENDA_ATIVOS";
  if (target === "DFC.INV.ACOES_COTAS" && cashValue >= 0) return "DFC.INV.VENDA_ATIVOS";
  return target;
}

function dfcRuleTarget(cashEntry, counterpart, code, text, rules) {
  const classification = String(counterpart?.classificacao || "");
  const cashClassification = String(cashEntry?.classificacao || "");
  const accountName = normalize(counterpart?.descricao_conta || counterpart?.nome_conta || "");
  const cashText = normalize(`${cashEntry?.descricao_conta || ""} ${cashEntry?.historico || ""}`);
  const rule = rules.find((item) => {
    if (item.tipo === "codigo_gerencial" || item.tipo === "codigo") return code === item.valor || code.startsWith(`${item.valor}.`);
    if (item.tipo === "classificacao") return classification === item.valor || classification.startsWith(`${item.valor}.`);
    if (item.tipo === "classificacao_caixa") return cashClassification === item.valor || cashClassification.startsWith(`${item.valor}.`);
    if (item.tipo === "nome_conta") return accountName.includes(normalize(item.valor));
    if (item.tipo === "texto") return text.includes(normalize(item.valor)) || cashText.includes(normalize(item.valor));
    return false;
  });
  return rule?.destino || "";
}

function normalizeDfcRule(row) {
  return {
    tipo: normalize(row.tipo || row.tipo_regra || "codigo_gerencial"),
    valor: String(row.valor || row.origem || row.classificacao || row.codigo_gerencial || row.codigo || "").trim(),
    destino: String(row.destino || row.codigo_dfc || row.dfc || "").trim(),
  };
}

function addDfcValue(row, cashEntry, counterpart, analyticsByRow) {
  if (!row) return;
  const value = Number(cashEntry.debito || 0) - Number(cashEntry.credito || 0);
  const month = String(cashEntry.data || "").slice(0, 7);
  row.saldo += value;
  row.movimento_periodo += value;
  row.saldo_final += value;
  row.monthValues[month] = (row.monthValues[month] || 0) + value;
  row.qtd_lancamentos += 1;
  row.hasValue = true;
  addDfcAnalytic(row, cashEntry, counterpart, value, month, analyticsByRow);
}

function addDfcAnalytic(row, cashEntry, counterpart, value, month, analyticsByRow) {
  // Em modo grupo cada empresa tem sua contrapartida com um código
  // namespaced próprio (ver groups.js) mesmo quando é a MESMA conta de
  // verdade (ex.: "CLIENTES DIVERSOS" repetida em 3 empresas irmãs) — sem
  // isso, virava uma linha analítica separada por empresa na DFC. Junta
  // pelo nome nesse caso, igual já fazemos pro Balanço/DRE
  // (mergeGroupRowsByName). classificacao vira um array dos códigos reais
  // por trás — entriesForAccount já sabe lidar com array (ver ali).
  const isGroupAccount = Boolean(counterpart?.companyId);
  // Precisa ser exatamente a mesma prioridade de campo usada no nome_conta
  // exibido logo abaixo (descricao_conta primeiro) — usar categoria_gerencial
  // aqui por engano juntou contas DIFERENTES que só compartilhavam uma
  // categoria mais ampla (ex.: todo mundo virando "RECEITAS ANHANGUERA" e
  // sumindo "CLIENTES DIVERSOS").
  const nameKey = comparableAccountName(counterpart?.descricao_conta || counterpart?.categoria_gerencial || "");
  const semCp = !counterpart ? (isImplantacaoSaldo(cashEntry) ? "implantacao-de-saldo" : "sem-contrapartida") : "";
  const key = isGroupAccount && nameKey ? `grupo::${nameKey}` : counterpart?.classificacao || counterpart?.codigo_gerencial || semCp;
  const rowAnalytics = analyticsByRow.get(row.codigo_gerencial) || new Map();
  analyticsByRow.set(row.codigo_gerencial, rowAnalytics);
  let analytic = rowAnalytics.get(key);
  if (!analytic) {
    analytic = {
      kind: "analytic",
      demonstrativo: "DFC",
      classificacao: isGroupAccount ? [] : counterpart?.classificacao || key,
      codigo: counterpart?.codigo_gerencial || "",
      codigo_gerencial: row.codigo_gerencial,
      nome_conta: counterpart?.descricao_conta || counterpart?.categoria_gerencial || (semCp === "implantacao-de-saldo" ? "Implantação de saldo" : "Sem contrapartida identificada"),
      categoria_gerencial: counterpart?.categoria_gerencial || "",
      grupo_macro: row.grupo_macro,
      nivel: Number(row.nivel || 1) + 1,
      qtd_lancamentos: 0,
      monthValues: {},
      valor_gerencial: 0,
      saldo: 0,
      saldo_final: 0,
      movimento_periodo: 0,
      saldo_anterior_balancete: 0,
      dfcEntries: [],
    };
    row.contas.push(analytic);
    rowAnalytics.set(key, analytic);
  }
  if (isGroupAccount && counterpart?.classificacao && Array.isArray(analytic.classificacao) && !analytic.classificacao.includes(counterpart.classificacao)) {
    analytic.classificacao.push(counterpart.classificacao);
  }
  analytic.valor_gerencial += value;
  analytic.saldo += value;
  analytic.saldo_final += value;
  analytic.movimento_periodo += value;
  analytic.monthValues[month] = (analytic.monthValues[month] || 0) + value;
  analytic.qtd_lancamentos += 1;
  analytic.dfcEntries.push(...[cashEntry, counterpart].filter(Boolean));
}

function applyDfcSubtotals(byCode) {
  sumDfcRows(byCode, "DFC.OP.CAIXA_OPERACOES", ["DFC.OP.CLIENTES", "DFC.OP.FORNECEDORES", "DFC.OP.EMPREGADOS"]);
  sumDfcRows(byCode, "DFC.OP.CAIXA_ANTES_EXTRA", ["DFC.OP.CAIXA_OPERACOES", "DFC.OP.REC_FIN", "DFC.OP.DESP_FIN", "DFC.OP.TRIBUTOS"]);
  sumDfcRows(byCode, "DFC.OP.CAIXA_LIQUIDO", ["DFC.OP.CAIXA_ANTES_EXTRA", "DFC.OP.SEGUROS", "DFC.OP.LUCROS_DIV_RECEBIDOS", "DFC.OP.OUTROS"]);
  sumDfcRows(byCode, "DFC.INV.CAIXA_LIQUIDO", ["DFC.INV.IMOBILIZADO", "DFC.INV.ACOES_COTAS", "DFC.INV.VENDA_ATIVOS", "DFC.INV.JUROS_EMPRESTIMOS"]);
  sumDfcRows(byCode, "DFC.FIN.CAIXA_LIQUIDO", ["DFC.FIN.CAPITAL", "DFC.FIN.LUCROS_DIV_PAGOS", "DFC.FIN.EMPRESTIMOS_TOMADOS", "DFC.FIN.EMPRESTIMOS_PAGOS", "DFC.FIN.MUTUO_TOMADO", "DFC.FIN.MUTUO_CONCEDIDO"]);
  sumDfcRows(byCode, "DFC.CASH.VARIACAO", ["DFC.OP.CAIXA_LIQUIDO", "DFC.INV.CAIXA_LIQUIDO", "DFC.FIN.CAIXA_LIQUIDO"]);
}

function sumDfcRows(byCode, targetCode, sourceCodes) {
  const target = byCode.get(targetCode);
  if (!target) return;
  sourceCodes.map((code) => byCode.get(code)).filter(Boolean).forEach((source) => {
    target.saldo += source.saldo;
    target.movimento_periodo += source.movimento_periodo;
    target.saldo_final += source.saldo_final;
    target.qtd_lancamentos += source.qtd_lancamentos;
    target.monthValues = sumMonthObjects(target.monthValues || {}, source.monthValues || {});
    if (source.hasValue) target.hasValue = true;
  });
}

function applyDfcAvailability(byCode) {
  const initial = cashBalanceAtStart();
  const variationRow = byCode.get("DFC.CASH.VARIACAO");
  const ending = cashBalanceAtEnd();
  const variation = ending - initial;
  if (variationRow) {
    variationRow.saldo = variation;
    variationRow.movimento_periodo = variation;
    variationRow.saldo_final = variation;
  }
  const months = reportMonths();
  const startMonthValues = {};
  const endMonthValues = {};
  let running = initial;
  months.forEach((month) => {
    startMonthValues[month] = running;
    running += Number(variationRow?.monthValues?.[month] || 0);
    endMonthValues[month] = running;
  });
  setDfcFixedValue(byCode.get("DFC.CASH.INICIO"), initial, startMonthValues, cashEquivalentAnalyticRows("saldo_anterior", "DFC.CASH.INICIO"));
  setDfcFixedValue(byCode.get("DFC.CASH.FIM"), ending, endMonthValues, cashEquivalentAnalyticRows("saldo_atual", "DFC.CASH.FIM"));
}

function setDfcFixedValue(row, value, monthValues = {}, contas = []) {
  if (!row) return;
  row.saldo = value;
  row.movimento_periodo = value;
  row.saldo_final = value;
  row.monthValues = monthValues;
  row.contas = contas;
  row.qtd_lancamentos = contas.length;
  row.hasValue = true;
}

function cashBalanceAtStart() {
  return cashEquivalentAccounts().reduce((sum, account) => sum + Number(account.saldo_anterior || 0), 0);
}

function cashBalanceAtEnd() {
  return cashEquivalentAccounts().reduce((sum, account) => sum + Number(account.saldo_atual || 0), 0);
}

function cashEquivalentAccounts() {
  return balanceteDoPeriodo()
    .filter((account) => account.tipo_sintetica === "nao")
    .filter((account) => isCashEntry({ ...account, descricao_conta: account.nome_conta, historico: "" }));
}

// Composição, conta a conta, de "DISPONIBILIDADES - NO INÍCIO/FINAL DO
// PERÍODO" — antes vinha com monthValues sempre {} (todo mês em branco) e
// qtd_lancamentos sempre 0, então clicar numa conta de caixa aqui não dava
// nenhuma pista pra comparar mês a mês com o razão de verdade. Recalcula o
// saldo de CADA conta mês a mês (saldo_anterior do período + movimento
// acumulado dos lançamentos DELA até aquele mês) do mesmo jeito que
// applyDfcAvailability já faz pro total — "início" mostra o saldo ANTES do
// movimento do mês, "final" mostra DEPOIS.
function cashEquivalentAnalyticRows(balanceField, parentCode) {
  const isStart = balanceField === "saldo_anterior";
  const months = reportMonths();
  const journal = filteredJournal();
  return cashEquivalentAccounts().map((account) => {
    const value = Number(account[balanceField] || 0);
    const accountEntries = journal.filter((entry) => entry.classificacao === account.classificacao);
    const monthValues = {};
    let running = Number(account.saldo_anterior || 0);
    months.forEach((month) => {
      const beforeMonth = running;
      const monthMovement = accountEntries
        .filter((entry) => String(entry.data || "").slice(0, 7) === month)
        .reduce((sum, entry) => sum + entryValue(entry), 0);
      running += monthMovement;
      monthValues[month] = isStart ? beforeMonth : running;
    });
    return {
      kind: "analytic",
      demonstrativo: "DFC",
      classificacao: account.classificacao,
      codigo: account.codigo || "",
      codigo_gerencial: parentCode,
      nome_conta: account.nome_conta || account.descricao_conta || account.classificacao,
      categoria_gerencial: planNameCase("Caixa e equivalentes"),
      grupo_macro: "Disponibilidades",
      nivel: 2,
      qtd_lancamentos: accountEntries.length,
      monthValues,
      valor_gerencial: value,
      saldo: value,
      saldo_final: value,
      movimento_periodo: value,
      saldo_anterior_balancete: isStart ? value : 0,
      dfcEntries: accountEntries,
    };
  });
}

function gerencialCodeForEntry(entry) {
  const ownCode = String(entry?.codigo_gerencial || "");
  if (ownCode) return ownCode;
  const map = mappingByClassification().get(entry?.classificacao);
  return String(map?.codigo_gerencial || "");
}

function ensureSyntheticRow(rows, code, values) {
  if (rows.has(code)) return rows.get(code);
  const row = {
    kind: "synthetic",
    demonstrativo: values.demonstrativo,
    codigo_gerencial: code,
    categoria_gerencial: planNameCase(values.categoria_gerencial),
    grupo_macro: values.grupo_macro,
    nivel: Number(values.nivel || levelFromCode(code)),
    aceita_depara: "nao",
    saldo: 0,
    debito: 0,
    credito: 0,
    saldo_inicial: 0,
    saldo_anterior_balancete: 0,
    movimento_periodo: 0,
    saldo_final: 0,
    contas: [],
    qtd_lancamentos: 0,
    monthValues: {},
    hasValue: false,
    hasSyntheticChildren: false,
  };
  rows.set(code, row);
  const parent = rows.get(parentCode(code));
  if (parent) parent.hasSyntheticChildren = true;
  return row;
}

function ensureBalanceGroups(rows) {
  [
    ["01.01", "Ativo Circulante", "Ativo Circulante"],
    ["01.02", "Ativo Nao Circulante", "Ativo Nao Circulante"],
    ["02.01", "Passivo Circulante", "Passivo Circulante"],
    ["02.02", "Passivo Nao Circulante", "Passivo Nao Circulante"],
  ].forEach(([code, name, group]) => {
    ensureSyntheticRow(rows, code, {
      demonstrativo: "BP",
      categoria_gerencial: name,
      grupo_macro: group,
      nivel: 3,
    });
  });
}

function adjustBalanceGroupLevels(rows) {
  rows.forEach((row) => {
    if (balanceGroupCode(row.codigo_gerencial)) row.nivel = Number(row.nivel || 1) + 1;
  });
}

function applyDreFormulas(rows) {
  const formulas = [
    ["DRE.03", ["DRE.01", "DRE.02"]],
    ["DRE.05", ["DRE.03", "DRE.04"]],
    ["DRE.11", ["DRE.05", "DRE.06", "DRE.07", "DRE.08", "DRE.09", "DRE.10"]],
    ["DRE.13", ["DRE.11", "DRE.12"]],
    ["DRE.16", ["DRE.13", "DRE.14", "DRE.15"]],
    ["DRE.18", ["DRE.16", "DRE.17"]],
  ];

  formulas.forEach(([targetCode, sourceCodes]) => {
    const target = rows.get(targetCode);
    if (!target) return;
    const sources = sourceCodes.map((code) => rows.get(code)).filter(Boolean);
    target.saldo = sumValues(sources, "saldo");
    target.debito = sumValues(sources, "debito");
    target.credito = sumValues(sources, "credito");
    target.saldo_inicial = sumValues(sources, "saldo_inicial");
    target.saldo_anterior_balancete = sumValues(sources, "saldo_anterior_balancete");
    target.movimento_periodo = sumValues(sources, "movimento_periodo");
    target.saldo_final = sumValues(sources, "saldo_final");
    target.qtd_lancamentos = sumValues(sources, "qtd_lancamentos");
    target.monthValues = sumMonthValues(sources);
    target.periodDebito = sumValues(sources, "periodDebito");
    target.periodCredito = sumValues(sources, "periodCredito");
    target.hasValue = true;
    target.isFormula = true;
  });
}

function applyNonOperatingExclusions(rows) {
  if (!state.hideNonOperatingResults || !Array.isArray(state.excludedNonOperatingCodes) || !state.excludedNonOperatingCodes.length) return;
  const excluded = topLevelExcludedNonOperatingCodes();
  excluded.forEach((code) => {
    const source = rows.get(code);
    if (!source) return;
    const snapshot = rowMetricSnapshot(source);
    ancestors(code).filter((ancestor) => ancestor !== code).forEach((ancestorCode) => {
      const row = rows.get(ancestorCode);
      if (!row) return;
      subtractRowSnapshot(row, snapshot);
    });
    rows.forEach((row) => {
      if (row.codigo_gerencial === code || isDescendantCode(row.codigo_gerencial, code)) {
        zeroExcludedRow(row);
      }
    });
  });
}

function topLevelExcludedNonOperatingCodes() {
  const codes = [...new Set((state.excludedNonOperatingCodes || [])
    .map((code) => String(code || "").trim())
    .filter((code) => code.startsWith("DRE.15")))]
    .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  return codes.filter((code) => !codes.some((candidate) => candidate !== code && isDescendantCode(code, candidate)));
}

function rowMetricSnapshot(row) {
  return {
    saldo: Number(row.saldo || 0),
    debito: Number(row.debito || 0),
    credito: Number(row.credito || 0),
    saldo_inicial: Number(row.saldo_inicial || 0),
    saldo_anterior_balancete: Number(row.saldo_anterior_balancete || 0),
    movimento_periodo: Number(row.movimento_periodo || 0),
    saldo_final: Number(row.saldo_final || 0),
    qtd_lancamentos: Number(row.qtd_lancamentos || 0),
    monthValues: { ...(row.monthValues || {}) },
  };
}

function subtractRowSnapshot(row, snapshot) {
  row.saldo -= snapshot.saldo;
  row.debito -= snapshot.debito;
  row.credito -= snapshot.credito;
  row.saldo_inicial -= snapshot.saldo_inicial;
  row.saldo_anterior_balancete -= snapshot.saldo_anterior_balancete;
  row.movimento_periodo -= snapshot.movimento_periodo;
  row.saldo_final -= snapshot.saldo_final;
  row.qtd_lancamentos = Math.max(0, Number(row.qtd_lancamentos || 0) - snapshot.qtd_lancamentos);
  Object.entries(snapshot.monthValues).forEach(([month, value]) => {
    row.monthValues[month] = Number(row.monthValues?.[month] || 0) - Number(value || 0);
  });
}

function zeroExcludedRow(row) {
  row.saldo = 0;
  row.debito = 0;
  row.credito = 0;
  row.saldo_inicial = 0;
  row.saldo_anterior_balancete = 0;
  row.movimento_periodo = 0;
  row.saldo_final = 0;
  row.qtd_lancamentos = 0;
  row.monthValues = {};
  row.contas = [];
  row.hasValue = false;
  row.isExcludedNonOperating = true;
}

function sumValues(rows, key) {
  return rows.reduce((total, row) => total + Number(row[key] || 0), 0);
}

function sumMonthValues(rows) {
  const result = {};
  rows.forEach((row) => {
    Object.entries(row.monthValues || {}).forEach(([month, value]) => {
      result[month] = (result[month] || 0) + Number(value || 0);
    });
  });
  return result;
}

function sumMonthObjects(left, right) {
  const result = { ...left };
  Object.entries(right).forEach(([month, value]) => {
    result[month] = (result[month] || 0) + Number(value || 0);
  });
  return result;
}

function sumObjectValues(values) {
  return Object.values(values).reduce((sum, value) => sum + Number(value || 0), 0);
}

function reportAccountValue(type, account, periodMovementByAccount, previousMovementByAccount = new Map()) {
  if (type === "DRE") {
    const previous = previousMovementByAccount.get(account.classificacao) || 0;
    const movement = periodMovementByAccount.get(account.classificacao) || 0;
    return {
      initial: previous,
      previous,
      movement,
      final: previous + movement,
    };
  }
  if (type !== "BP") {
    return {
      initial: 0,
      previous: Number(account.saldo_anterior || 0),
      movement: 0,
      final: reportValue(type, account.saldo_atual),
    };
  }
  const planRow = accountPlanRow(account);
  const initial = openingBalance(account, planRow);
  const movement = periodMovementByAccount.get(account.classificacao) || 0;
  // The trial balance is the authoritative source for a balance-sheet closing
  // balance. Rebuilding it from journals can double count opening movements or
  // diverge when the journal extract is not a complete roll-forward.
  const final = bpBalanceValue(account.saldo_atual, planRow);
  return { initial, previous: initial, movement, final };
}

function openingBalance(account, planRow = accountPlanRow(account)) {
  // saldo_anterior already comes from the imported trial balance and must not
  // receive the journal again, especially when classifications are reused.
  return bpBalanceValue(account.saldo_anterior, planRow);
}

function accountPlanRow(account) {
  const mapping = mappingByClassification();
  const plan = planByCode();
  return plan.get(mapping.get(account.classificacao)?.codigo_gerencial || "") || null;
}

function bpBalanceValue(value, planRow) {
  const numeric = Number(value || 0);
  return isPassiveOrEquityPlan(planRow) ? -numeric : numeric;
}

function movementByAccount(entries, type, comZeramento = false) {
  const mapping = mappingByClassification();
  const plan = planByCode();
  const result = new Map();
  entries.forEach((entry) => {
    // Mesma exclusão do zeramento aplicada em buildReportTree — sem ela, o
    // saldo/movimento "do período" de uma conta de Receita/Despesa dava
    // exatamente ZERO sempre que o período selecionado ia até a data do
    // fechamento (o lançamento de zeramento, por definição, zera o
    // movimento da conta no período): "Receita bruta" e "Resultado líquido
    // do período" apareciam como "-" mesmo com o ano inteiro selecionado.
    if (type === "DRE" && !comZeramento && isResultClosingEntry(entry)) return;
    const codigoGerencial = entry.codigo_gerencial || mapping.get(entry.classificacao)?.codigo_gerencial || "";
    const planRow = plan.get(codigoGerencial);
    if (planRow && planRow.demonstrativo !== type) return;
    const value = reportEntryValue(type, entry, planRow);
    result.set(entry.classificacao, (result.get(entry.classificacao) || 0) + value);
  });
  return result;
}

export function visibleReportRows(type) {
  const tree = buildReportTree(type);
  const byParent = new Map();
  tree.forEach((row) => {
    const parent = parentCode(row.codigo_gerencial) || "";
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(row);
  });

  const output = [];
  const roots = byParent.get("") || [];
  roots.forEach((row) => appendVisibleRow(row, byParent, output));
  return applySearch(removeDuplicateDreSubtotal(applyNonOperatingVisibility(dedupeRows(output), type), type), state.search);
}

function entriesBeforePeriodStart() {
  if (!state.periodStart) return [];
  const year = String(state.periodStart || "").slice(0, 4);
  return state.journal.filter((entry) => {
    const date = String(entry.data || "").slice(0, 10);
    if (!date || date >= state.periodStart) return false;
    return !year || date.startsWith(year);
  });
}

function applyNonOperatingVisibility(rows, type) {
  if (type !== "DRE" || !state.hideNonOperatingResults) return rows;
  return rows.filter((row) => !row.isExcludedNonOperating);
}

function removeDuplicateDreSubtotal(rows, type) {
  if (type !== "DRE") return rows;
  const beforeTax = rows.find((row) => row.codigo_gerencial === "DRE.16");
  const net = rows.find((row) => row.codigo_gerencial === "DRE.18");
  if (!beforeTax || !net) return rows;
  const sameTotal = nearZero(Number(beforeTax.saldo || 0) - Number(net.saldo || 0));
  const sameMonths = sameMonthValues(beforeTax.monthValues || {}, net.monthValues || {});
  return sameTotal && sameMonths ? rows.filter((row) => row.codigo_gerencial !== "DRE.16") : rows;
}

function sameMonthValues(left, right) {
  const months = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...months].every((month) => nearZero(Number(left[month] || 0) - Number(right[month] || 0)));
}

function isDescendantCode(code, parent) {
  return String(code || "").startsWith(`${parent}.`);
}

function nearZero(value) {
  return Math.abs(Number(value || 0)) < 0.005;
}

function appendVisibleRow(row, byParent, output) {
  output.push(row);
  const autoOpen = Number(row.nivel || 0) < 2;
  if (!autoOpen && !state.expandedLines.has(row.codigo_gerencial)) return;

  const children = byParent.get(row.codigo_gerencial) || [];
  if (children.length) {
    children.forEach((child) => {
      output.push(child);
      if (state.expandedLines.has(child.codigo_gerencial)) appendVisibleChildren(child, byParent, output);
    });
    return;
  }

  output.push(...analyticRowsForLine(row));
}

function appendVisibleChildren(row, byParent, output) {
  const children = byParent.get(row.codigo_gerencial) || [];
  if (children.length) {
    children.forEach((child) => {
      output.push(child);
      if (state.expandedLines.has(child.codigo_gerencial)) appendVisibleChildren(child, byParent, output);
    });
    return;
  }

  output.push(...analyticRowsForLine(row));
}

// Group mode (see groups.js buildGroupDataset) namespaces every account's
// classificacao with its company id so two companies that happen to reuse
// the same code for unrelated accounts never collide. The side effect: the
// exact same real-world account (e.g. "CLIENTES DIVERSOS") repeated across
// sibling companies produced one separate row per company instead of one
// summed row. This merges those back together by account name — the one
// thing that's still genuinely comparable across companies — for any line
// where more than one company's accounts were involved. classificacao on
// the merged row becomes an array of every source code (see
// entriesForAccount above), so "ver o diário" on a merged row still shows
// every company's lançamentos for that account.
function mergeGroupRowsByName(rows) {
  const merged = new Map();
  const order = [];
  rows.forEach((row) => {
    const key = comparableAccountName(row.nome_conta || row.descricao || row.classificacao);
    if (!merged.has(key)) {
      merged.set(key, { ...row, classificacao: [row.classificacao], monthValues: { ...row.monthValues } });
      order.push(key);
      return;
    }
    const target = merged.get(key);
    target.classificacao.push(row.classificacao);
    target.qtd_lancamentos += row.qtd_lancamentos;
    target.saldo_inicial += row.saldo_inicial;
    target.saldo_anterior_balancete += row.saldo_anterior_balancete;
    target.movimento_periodo += row.movimento_periodo;
    target.saldo_final += row.saldo_final;
    target.valor_gerencial += row.valor_gerencial;
    target.periodDebito += row.periodDebito;
    target.periodCredito += row.periodCredito;
    Object.entries(row.monthValues || {}).forEach(([month, value]) => {
      target.monthValues[month] = (target.monthValues[month] || 0) + value;
    });
  });
  return order.map((key) => merged.get(key));
}

export function analyticRowsForLine(line) {
  if (!line) return [];
  const mapping = mappingByClassification();
  const entries = filteredJournal();
  const type = line.demonstrativo;
  const periodMovementByAccount = movementByAccount(entries, type);
  const previousMovementByAccount = type === "DRE" ? movementByAccount(entriesBeforePeriodStart(), type) : new Map();
  const analyticAccounts = balanceteDoPeriodo().filter((account) => account.tipo_sintetica === "nao");
  const classFrequency = analyticAccounts.reduce((counts, account) => {
    const key = String(account.classificacao || "");
    counts.set(key, (counts.get(key) || 0) + 1);
    return counts;
  }, new Map());
  const rows = analyticAccounts
    .filter((account) => mapping.get(account.classificacao)?.codigo_gerencial === line.codigo_gerencial)
    .map((account) => {
      const sameClassEntries = entries.filter((entry) => entry.classificacao === account.classificacao);
      const accountEntries = (classFrequency.get(String(account.classificacao || "")) || 0) > 1
        ? sameClassEntries.filter((entry) => journalEntryMatchesAccount(entry, account))
        : sameClassEntries;
      const accountValue = reportAccountValue(type, account, periodMovementByAccount, previousMovementByAccount);
      const monthValues = {};
      let analyticMovement = 0;
      let periodDebito = 0;
      let periodCredito = 0;
      accountEntries.forEach((entry) => {
        // Mesma exclusão do zeramento de buildReportTree/movementByAccount —
        // esse loop monta o monthValues/movimento da conta ANALÍTICA direto
        // do razão, por fora daquelas duas funções, então precisa da mesma
        // trava. Sem isso a sintética (que já usa movementByAccount) batia
        // certo mas a conta analítica por baixo dela continuava mostrando o
        // saldo total zerado pelo lançamento de encerramento.
        if (type === "DRE" && isResultClosingEntry(entry)) return;
        const month = String(entry.data || "").slice(0, 7);
        const planRow = mapping.get(entry.classificacao) ? planByCode().get(mapping.get(entry.classificacao).codigo_gerencial) : null;
        const entryValue = reportEntryValue(type, entry, planRow);
        monthValues[month] = (monthValues[month] || 0) + entryValue;
        analyticMovement += entryValue;
        periodDebito += Number(entry.debito || 0);
        periodCredito += Number(entry.credito || 0);
      });
      return {
        ...account,
        kind: "analytic",
        nivel: line.nivel + 1,
        qtd_lancamentos: accountEntries.length,
        monthValues,
        saldo_inicial: accountValue.initial,
        saldo_anterior_balancete: accountValue.previous,
        movimento_periodo: analyticMovement,
        saldo_final: accountValue.final,
        valor_gerencial: accountValue.final,
        periodDebito,
        periodCredito,
      };
    });

  const companyCount = new Set(rows.map((row) => row.companyId).filter(Boolean)).size;
  const mergedRows = companyCount > 1 ? mergeGroupRowsByName(rows) : rows;

  return mergedRows.sort((a, b) => {
    if (type === "BP") {
      const byName = analyticAlphabeticalKey(a).localeCompare(analyticAlphabeticalKey(b), "pt-BR", { sensitivity: "base", numeric: true });
      if (byName) return byName;
    }
    const codeA = Array.isArray(a.classificacao) ? a.classificacao[0] : a.classificacao;
    const codeB = Array.isArray(b.classificacao) ? b.classificacao[0] : b.classificacao;
    return String(codeA || "").localeCompare(String(codeB || ""), "pt-BR", { numeric: true });
  });
}

function journalEntryMatchesAccount(entry, account) {
  const entryName = comparableAccountName(entry.descricao_conta || entry.nome_conta || "");
  const accountName = comparableAccountName(account.nome_conta || account.descricao || "");
  if (!entryName || !accountName) return false;
  return entryName === accountName
    || (entryName.length >= 8 && accountName.includes(entryName))
    || (accountName.length >= 8 && entryName.includes(accountName));
}

export function comparableAccountName(value) {
  return normalize(value).replace(/[^a-z0-9]+/g, " ").trim();
}

function analyticAlphabeticalKey(account) {
  return String(account.nome_conta || account.descricao || "")
    .trim()
    .replace(/^(?:\d[\d.\-/]*\s+)+/, "")
    .trim();
}

export function kpis() {
  const dre = buildReport("DRE");
  const bp = buildReportTree("BP");
  const rowValue = (rows, code) => rows.find((row) => row.codigo_gerencial === code)?.saldo || 0;
  const rowPeriodValue = (rows, code) => {
    const row = rows.find((item) => item.codigo_gerencial === code);
    if (!row) return 0;
    return Object.keys(row.monthValues || {}).length ? sumObjectValues(row.monthValues) : Number(row.saldo || 0);
  };
  const receita = rowPeriodValue(dre, "DRE.03");
  const resultado = rowPeriodValue(dre, "DRE.18") || rowPeriodValue(dre, "DRE.13");
  const analyticAccounts = balanceteDoPeriodo().filter((account) => account.tipo_sintetica === "nao");
  const totalAtivoBalancete = analyticAccounts
    .filter((account) => String(account.classificacao || "").startsWith("1"))
    .reduce((sum, account) => sum + Number(account.saldo_atual || 0), 0);
  const totalPassivoPlBalancete = analyticAccounts
    .filter((account) => String(account.classificacao || "").startsWith("2"))
    .reduce((sum, account) => sum + Number(account.saldo_atual || 0), 0);
  const totalAtivo = rowValue(bp, "01") || totalAtivoBalancete;
  const totalPassivoPl = (rowValue(bp, "02") + rowValue(bp, "03")) || totalPassivoPlBalancete;
  const diferencaBalanco = Math.sign(totalAtivo) === Math.sign(totalPassivoPl)
    ? totalAtivo - totalPassivoPl
    : totalAtivo + totalPassivoPl;
  return {
    receita,
    resultado,
    totalAtivo,
    totalPassivoPl,
    diferencaBalanco,
    entries: filteredJournal().length,
    mapped: state.mappings.length,
  };
}

// `classificacao` is normally one account's code, but a row merged across
// companies in group mode (see mergeGroupRowsByName below) carries an array
// of every underlying company's code instead — accept both so the ledger
// drill-down keeps working the same either way.
export function entriesForAccount(classificacao) {
  const codes = Array.isArray(classificacao) ? new Set(classificacao) : null;
  return filteredJournal().filter((entry) => (codes ? codes.has(entry.classificacao) : entry.classificacao === classificacao));
}

function netValue(entry) {
  return Number(entry.debito || 0) - Number(entry.credito || 0);
}

// Um lançamento composto de verdade não bate 1-pra-1, e o desequilíbrio
// pode estar nos dois lados: vários débitos batendo contra vários créditos
// juntos (não só "um contra vários"). Matematicamente isso não muda nada
// pra quem está sendo inspecionado: se o grupo inteiro soma zero, "o resto
// do grupo" (todo mundo menos essa linha) sempre soma exatamente o oposto
// dela — então basta achar, entre as OUTRAS contas do dia, uma combinação
// (de qualquer tamanho, mistura de débito/crédito) cuja soma feche o valor
// desta linha. Não é busca combinatória ingênua (explorar todo subconjunto
// de até 20 contas seria inviável) — é subset-sum por largura: cresce uma
// conta de cada vez, e como processa nessa ordem, a primeira combinação
// que fechar é garantidamente a menor possível (a explicação mais simples
// sempre vence sobre uma mais complicada do mesmo valor).
// O pedido original era permitir até 20 lançamentos numa combinação. No
// razão real testado (8214 lançamentos da Concent) o maior fechamento
// genuíno encontrado precisou de só 5 — esse é o teto aqui. findCashPieces
// (DFC direta/indireta) chama isto pra CADA lançamento de caixa do período
// inteiro, não só pro que está aberto numa tela — e caixa concentra
// justamente nos dias mais movimentados (fechamento de folha/impostos),
// então o custo por chamada aqui pesa muito mais que no Diário da conta.
// Se algum dia aparecer um lançamento composto de verdade com mais de 5
// pernas e ele cair como "contrapartida não encontrada"/"sem contrapartida
// identificada", é só subir esse número de novo (com um olho no tempo de
// carregamento da DFC).
const MAX_COMBINATION_SIZE = 5;
// Teto de estados (somas parciais distintas) carregados de um nível pro
// próximo — sem isso, um dia grande sem nenhum fechamento possível faria a
// busca crescer sem controle até o nível 5. Num dia bem movimentado (100+
// lançamentos — comum em fechamento de folha/impostos, exatamente o caso
// que mais interessa aqui) já no nível 1 dá pra passar desse teto: cortar
// pela ORDEM DE INSERÇÃO (como era antes) descarta estados de forma
// arbitrária, podendo jogar fora um caminho de 3 lançamentos genuíno só
// porque ele não coube nos primeiros gerados. Por isso o corte final de
// cada nível não é por ordem — é por PROXIMIDADE: sobrevive quem está mais
// perto da soma que falta fechar, que é justamente quem tem mais chance de
// fechar em poucos passos a mais. 1200 foi calibrado contra o razão real
// da Concent rodando findCashPieces pra TODOS os ~1750 lançamentos de
// caixa do arquivo (o carregamento inteiro da DFC, não uma conta só): o
// teto anterior (4000) levava ~11s nesse cenário; 1200 fica em ~1,2s sem
// perder nenhum dos casos reais já conferidos (inclusive o de 3 pernas —
// tributos batendo com INSS + IRRF + Salários).
const MAX_FRONTIER_STATES = 1200;
// Teto solto por baixo de MAX_FRONTIER_STATES só pra não gerar o produto
// cruzado inteiro (estados × candidatos) num dia gigante antes de ordenar —
// isso sozinho já ficava lento demais. Bem mais folgado que o teto final
// (o corte por proximidade continua sendo o que decide quem sobrevive de
// verdade), só evita gerar dezenas de milhares de combinações à toa.
const MAX_RAW_STATES_PER_LEVEL = MAX_FRONTIER_STATES * 2;

function toCents(value) {
  return Math.round(Number(value || 0) * 100);
}

function findClosingCombination(target, candidates) {
  const targetNet = netValue(target);
  if (Math.abs(targetNet) < 0.005) return [];
  const neededCents = -toCents(targetNet);

  const values = candidates.map((candidate) => toCents(netValue(candidate))).map((cents, index) => ({ cents, index })).filter((item) => item.cents !== 0);

  // frontier: lista de estados { sum, usedIndices } — soma parcial (em
  // centavos) alcançada usando só contas ainda não usadas nesse caminho.
  // Cresce nível por nível (uma conta a mais por vez). Fica ordenada por
  // proximidade da soma que falta fechar (ver corte no fim do loop), então
  // processar nessa ordem já visita primeiro quem tem mais chance de
  // fechar — o corte de geração abaixo raramente precisa entrar em ação
  // antes de já ter capturado o caminho certo.
  let frontier = [{ sum: 0, usedIndices: [] }];
  for (let size = 0; size < MAX_COMBINATION_SIZE; size += 1) {
    const next = new Map();
    outer: for (const { sum, usedIndices } of frontier) {
      const usedSet = usedIndices.length ? new Set(usedIndices) : null;
      for (const { cents, index } of values) {
        if (usedSet && usedSet.has(index)) continue;
        const newSum = sum + cents;
        if (newSum === neededCents) {
          return [...usedIndices, index].map((i) => candidates[i]);
        }
        if (!next.has(newSum)) next.set(newSum, [...usedIndices, index]);
        if (next.size >= MAX_RAW_STATES_PER_LEVEL) break outer;
      }
    }
    if (next.size === 0) break; // nada novo alcançável — não adianta continuar
    let nextStates = Array.from(next, ([sum, usedIndices]) => ({ sum, usedIndices }));
    if (nextStates.length > MAX_FRONTIER_STATES) {
      nextStates.sort((a, b) => Math.abs(a.sum - neededCents) - Math.abs(b.sum - neededCents));
      nextStates = nextStates.slice(0, MAX_FRONTIER_STATES);
    }
    frontier = nextStates;
  }
  return [];
}

// Agrupa o razão inteiro (não o período filtrado — a contrapartida de um
// lançamento pode ter caído num mês diferente só por um problema de data)
// por empresa+dia, uma vez só — quem chama (LedgerModal.jsx) reaproveita
// esse mapa pra cada linha em vez de cada uma varrer o razão inteiro de
// novo, o que ficaria pesado numa conta com milhares de lançamentos.
export function journalByCompanyAndDate() {
  const map = new Map();
  state.journal.forEach((entry) => {
    const key = `${entry.companyId || ""}|${entry.data || ""}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(entry);
  });
  return map;
}

// Conta(s) de contrapartida de um lançamento — normalmente uma só, mas
// pode ser mais de uma num lançamento composto (ver findClosingCombination
// acima). `dayEntries` vem de journalByCompanyAndDate() (já inclui o
// próprio `entry`, é filtrado aqui).
export function counterpartsForEntry(entry, dayEntries) {
  if (!entry?.data) return [];
  const candidates = (dayEntries || []).filter((item) => item !== entry);
  return findClosingCombination(entry, candidates);
}

export function entriesForDfcAnalytic(parentCode, classificacao) {
  const parent = buildDfcDirect().find((row) => row.codigo_gerencial === parentCode);
  const analytic = parent?.contas?.find((row) => row.classificacao === classificacao);
  return analytic?.dfcEntries || [];
}

export function missingMappingAccounts() {
  const mapping = mappingByClassification();
  return balanceteDoPeriodo()
    .filter((account) => account.tipo_sintetica === "nao")
    .filter((account) => !mapping.has(account.classificacao));
}

export function applySearch(rows, query) {
  const normalized = normalize(query);
  if (!normalized) return rows;
  return rows.filter((row) => normalize(`${row.codigo_gerencial} ${row.categoria_gerencial} ${row.grupo_macro} ${row.nome_conta || ""}`).includes(normalized));
}

function dedupeRows(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row.kind === "analytic"
      ? `analytic:${row.classificacao || ""}:${row.codigo || ""}:${normalize(row.nome_conta || row.descricao || "")}`
      : `${row.kind}:${row.codigo_gerencial || row.classificacao}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Chamada uma vez por lançamento em buildReportTree — o resultado só
// depende do código (poucas centenas distintos), então guarda em cache em
// vez de refazer split/join pra cada um. Quem chama só itera o array
// devolvido (forEach/filter), nunca muta.
const ancestorsCache = new Map();

function ancestors(code) {
  const key = String(code || "");
  let cached = ancestorsCache.get(key);
  if (!cached) {
    cached = computeAncestors(key);
    ancestorsCache.set(key, cached);
  }
  return cached;
}

function computeAncestors(code) {
  const balanceGroup = balanceGroupCode(code);
  const parts = String(code || "").split(".");
  const result = parts.map((_, index) => parts.slice(0, index + 1).join("."));
  const rootAlias = balanceRootAlias(parts[0]);
  const withRoot = rootAlias ? [rootAlias, ...result.filter((item) => item !== parts[0])] : result;
  if (!balanceGroup) return withRoot;
  const sideCode = parts.slice(0, 2).join(".");
  return withRoot.flatMap((item) => item === sideCode ? [item, balanceGroup] : [item]);
}

function parentCode(code) {
  const balanceGroup = balanceGroupCode(code);
  if (balanceGroup) {
    const parts = String(code || "").split(".");
    if (parts.length === 3) return balanceGroup;
  }
  const parts = String(code || "").split(".");
  if (parts.length <= 1) return "";
  if (parts.length === 2) return balanceRootAlias(parts[0]) || parts[0];
  return parts.slice(0, -1).join(".");
}

function balanceRootAlias(firstPart) {
  // The current BP plan already uses 01, 02 and 03 as its root codes.
  // Converting them to the legacy 1, 2 and 3 codes detaches the whole tree.
  return "";
}

function balanceGroupCode(code) {
  const normalized = String(code || "");
  const match = normalized.match(/^$/);
  if (!match) return "";
  const side = match[1];
  const groupNumber = Number(match[2]);
  if (side === "A") return groupNumber <= 6 ? "01.01" : "01.02";
  if (side === "P") return groupNumber <= 6 ? "02.01" : "02.02";
  return "";
}

function levelFromCode(code) {
  return String(code || "").split(".").length;
}

function monthsFromSelectedPeriod() {
  if (!state.periodStart || !state.periodEnd) return [];
  const start = monthStart(state.periodStart);
  const end = monthStart(state.periodEnd);
  if (!start || !end || start > end) return [];
  const months = [];
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function monthStart(value) {
  const [year, month] = String(value || "").slice(0, 7).split("-").map(Number);
  if (!year || !month) return null;
  return new Date(year, month - 1, 1);
}

function reportValue(type, value) {
  if (type === "DRE") return -value;
  return value;
}

function reportEntryValue(type, entry, planRow = null) {
  const raw = Number(entry.debito || 0) - Number(entry.credito || 0);
  if (type === "BP" && isPassiveOrEquityPlan(planRow)) return -raw;
  return reportValue(type, raw);
}

function isPassiveOrEquityPlan(planRow) {
  const code = String(planRow?.codigo_gerencial || "");
  return code === "02" || code.startsWith("02.") || code === "03" || code.startsWith("03.");
}

// Texto s\u00f3 ASCII (a maioria dos hist\u00f3ricos) n\u00e3o tem acento nenhum pra
// tirar \u2014 NFD + replace seria no-op, ent\u00e3o pula direto pro toLowerCase.
// Roda v\u00e1rias vezes por lan\u00e7amento (DFC, zeramento), por isso o atalho.
// eslint-disable-next-line no-control-regex
const NON_ASCII = /[^\x00-\x7f]/;

// Hist\u00f3ricos se repetem muito (o lan\u00e7amento de caixa e a contrapartida
// dividem o mesmo texto, e o mesmo hist\u00f3rico volta m\u00eas a m\u00eas) \u2014 cache com
// teto, zerado quando enche, s\u00f3 pra n\u00e3o crescer sem limite.
const normalizeCache = new Map();
const NORMALIZE_CACHE_LIMIT = 50000;

function normalize(value) {
  const text = String(value || "");
  if (!NON_ASCII.test(text)) return text.toLowerCase();
  let cached = normalizeCache.get(text);
  if (cached === undefined) {
    if (normalizeCache.size >= NORMALIZE_CACHE_LIMIT) normalizeCache.clear();
    cached = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    normalizeCache.set(text, cached);
  }
  return cached;
}

// Lan\u00e7amento de zeramento/encerramento das contas de resultado \u2014 comum em
// raz\u00f5es antigos importados de outro contador/sistema (Dom\u00ednio), feito na
// m\u00e3o trimestral ou anualmente conforme a empresa. \u00c9 uma transfer\u00eancia
// cont\u00e1bil real (zera Receitas/Despesas contra uma conta de PL), ent\u00e3o
// precisa continuar valendo pro Balan\u00e7o \u2014 mas contado dentro do DRE ele
// aparece como um estorno gigante bem no m\u00eas do fechamento (ex.: EBITDA de
// dezembro caindo pra v\u00e1rios milh\u00f5es negativos), o que n\u00e3o \u00e9 o resultado
// real daquele m\u00eas. O hist\u00f3rico desse lan\u00e7amento \u00e9 gerado
// automaticamente pelo Dom\u00ednio, ent\u00e3o d\u00e1 pra reconhecer com seguran\u00e7a sem
// depender de data. Dois textos conhecidos: "Referente a apura\u00e7\u00e3o do
// resultado do exerc\u00edcio em \u2026" (c\u00f3digo de hist\u00f3rico 47, nos di\u00e1rios
// exportados) e "Apura\u00e7\u00e3o de resultado em 31.03.2026." (zeramento
// trimestral da TERMOPLEX e da 229, vindo direto do banco \u2014 conferido: s\u00f3
// contas de resultado contra Lucros/Preju\u00edzos). "Apura\u00e7\u00e3o de estoque
// final/inicial" (CMV) N\u00c3O \u00e9 zeramento e n\u00e3o casa aqui.
// "Apuração de resultado do período" (sem "em <data>") é o zeramento MENSAL que a SESCAP
// (empresa 70) tem na Domínio; sem reconhecer, a DRE do mês fecha em zero (receita e despesa se anulam).
const RESULT_CLOSING_HISTORICO = /^(referente a )?apuracao d[eo] resultado (((do|de) (exercicio|periodo|mes|trimestre|ano))( em\b|$)|em\b)/;

export function isResultClosingEntry(entry) {
  return RESULT_CLOSING_HISTORICO.test(normalize(entry?.historico));
}



