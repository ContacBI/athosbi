// Testes automáticos do AthosBI com a empresa fictícia de
// tests/fixtures/empresaExemplo.mjs (nenhum dado de cliente). Rodam no Node,
// sem navegador: `npm test` (ou node --import ./tests/register.mjs
// tests/app.test.mjs). Cada teste confere um número do app contra a conta
// feita à mão a partir das operações da empresa-exemplo.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildEmpresaExemplo, COMPANY_ID, PERIOD } from "./fixtures/empresaExemplo.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (file) => import(pathToFileURL(path.join(ROOT, "src", file)).href);

const { state } = await src("data/store.js");
const { parseCsv } = await src("importers/csv.js");
const { DEFAULT_NATURE_RULES } = await src("lib/accountNature.js");
const csv = (file) => parseCsv(fs.readFileSync(path.join(ROOT, "public/data", file), "utf8"));

const plano = csv("plano_gerencial_padrao.csv");
const { company, journal, expected } = buildEmpresaExemplo(plano);

function setCompanyState(start = PERIOD.start, end = PERIOD.end) {
  Object.assign(state, {
    plano,
    planoGlobal: plano,
    companies: [company],
    groups: [],
    activeCompanyId: COMPANY_ID,
    activeGroupId: "",
    mappings: company.mappings,
    accounts: company.accounts,
    journal,
    dfcStructure: csv("estrutura_dfc_direta.csv"),
    dfcRules: csv("regras_dfc_direta.csv"),
    dfcLinks: csv("vinculo_gerencial_dfc.csv"),
    dfcOverrides: [],
    natureRules: DEFAULT_NATURE_RULES,
    hideNonOperatingResults: false,
    excludedNonOperatingCodes: [],
    periodStart: start,
    periodEnd: end,
    orcamentos: [],
  });
}
setCompanyState();

let failures = 0;
let total = 0;
const near = (a, b, tolerance = 0.02) => Math.abs(Number(a) - Number(b)) <= tolerance;
function check(label, ok, detail) {
  total += 1;
  console.log(`${ok ? "OK   " : "FALHA"} ${label}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}
function section(name) {
  console.log(`\n── ${name}`);
}

const { buildDashboardContext } = await src("lib/dashboardData.js");
const { kpis } = await src("data/calculations.js");
const row = (tree, code) => tree.find((item) => item.codigo_gerencial === code);
const value = (tree, code) => Number(row(tree, code)?.saldo || 0);

// ── DRE ──
section("DRE");
let ctx = buildDashboardContext();
check(`Receita bruta = vendas (${expected.vendas})`, near(value(ctx.dre, "DRE.01"), expected.vendas), value(ctx.dre, "DRE.01"));
check(`Receita líquida = vendas − PIS (${expected.receitaLiquida})`, near(value(ctx.dre, "DRE.03"), expected.receitaLiquida), value(ctx.dre, "DRE.03"));
check(`Lucro bruto (${expected.lucroBruto})`, near(value(ctx.dre, "DRE.05"), expected.lucroBruto), value(ctx.dre, "DRE.05"));
check(`Despesas administrativas (${expected.despesasAdm})`, near(value(ctx.dre, "DRE.07"), expected.despesasAdm), value(ctx.dre, "DRE.07"));
check(`Resultado financeiro (${expected.financeiro})`, near(value(ctx.dre, "DRE.14"), expected.financeiro), value(ctx.dre, "DRE.14"));
check(`Lucro líquido (${expected.lucro})`, near(value(ctx.dre, "DRE.18"), expected.lucro), value(ctx.dre, "DRE.18"));
const formulas = [
  ["DRE.03", ["DRE.01", "DRE.02"]],
  ["DRE.05", ["DRE.03", "DRE.04"]],
  ["DRE.11", ["DRE.05", "DRE.06", "DRE.07", "DRE.08", "DRE.10"]],
  ["DRE.13", ["DRE.11", "DRE.12"]],
  ["DRE.16", ["DRE.13", "DRE.14", "DRE.15"]],
  ["DRE.18", ["DRE.16", "DRE.17"]],
];
formulas.forEach(([target, parts]) => {
  const sum = parts.reduce((acc, code) => acc + value(ctx.dre, code), 0);
  check(`${target} = ${parts.join(" + ")}`, near(value(ctx.dre, target), sum), { target: value(ctx.dre, target), sum });
});
check(`EBITDA = lucro operacional + depreciação (${expected.depreciacao})`, near(ctx.ebitda, value(ctx.dre, "DRE.13") + expected.depreciacao), { ebitda: ctx.ebitda, dre12: value(ctx.dre, "DRE.13") });

// ── Balanço ──
section("Balanço");
check(`Ativo total (${expected.ativo})`, near(value(ctx.bp, "01"), expected.ativo), value(ctx.bp, "01"));
check(`Caixa e equivalentes no fim (${expected.caixa})`, near(value(ctx.bp, "01.01.01"), expected.caixa), value(ctx.bp, "01.01.01"));
const fecha = value(ctx.bp, "01") - value(ctx.bp, "02") - value(ctx.bp, "03");
check("Balanço fecha (ativo = passivo + PL, com o resultado do período)", near(fecha, 0), { ativo: value(ctx.bp, "01"), passivo: value(ctx.bp, "02"), pl: value(ctx.bp, "03") });
const indicators = kpis();
check(`Receita do resumo de indicadores (${expected.receitaLiquida})`, near(indicators.receita, expected.receitaLiquida), indicators.receita);

// ── Mês a mês e comparativo ──
section("Períodos");
const { rowsForPeriod, rowValue } = await src("lib/periodCompare.js");
const jan = rowsForPeriod("DRE", "2026-01-01", "2026-01-31");
const fev = rowsForPeriod("DRE", "2026-02-01", "2026-02-28");
const janVendas = rowValue(jan.find((item) => item.codigo_gerencial === "DRE.01"), "DRE");
const fevVendas = rowValue(fev.find((item) => item.codigo_gerencial === "DRE.01"), "DRE");
check("Vendas de janeiro = 100.000", near(janVendas, 100000), janVendas);
check("Vendas de fevereiro = 110.000 (+10%)", near(fevVendas, 110000), fevVendas);
check("rowsForPeriod devolve o período global intacto", state.periodStart === PERIOD.start && state.periodEnd === PERIOD.end, { start: state.periodStart, end: state.periodEnd });

// ── Ponte do lucro ao caixa ──
section("Ponte do lucro ao caixa");
const { buildCashBridge } = await src("lib/cashBridge.js");
const bridge = buildCashBridge(ctx);
check("A ponte fecha (sem diferença do balanço)", bridge?.fecha === true, bridge && { diferenca: bridge.diferenca });
check(`Começa no lucro (${expected.lucro})`, near(bridge.lucro, expected.lucro), bridge.lucro);
check(`Termina na variação do caixa (${expected.variacaoCaixa})`, near(bridge.variacao, expected.variacaoCaixa), bridge.variacao);
check(`Depreciação volta somando (${expected.depreciacao})`, near(bridge.depreciacao, expected.depreciacao), bridge.depreciacao);

// ── Do número ao lançamento ──
section("Do número ao lançamento");
const { WIDGET_CATALOG } = await src("lib/dashboardWidgets.js");
const { buildDrill } = await src("lib/drill.js");
const { ledgerData } = await src("lib/slideDemo.js");
let nodes = 0;
let badSums = 0;
let ledgers = 0;
let badLedgers = 0;
for (const definition of WIDGET_CATALOG.filter((item) => item.formula)) {
  const drill = buildDrill(definition, ctx);
  for (const column of ["total", ...drill.months]) {
    const walk = (node) => {
      const kids = node.children();
      if (kids.length) {
        nodes += 1;
        const sum = kids.reduce((acc, kid) => acc + kid.value(column), 0);
        if (!near(sum, node.value(column))) badSums += 1;
      }
      if (column === "total") {
        const request = node.kind === "account" ? node.ledger : node.lineLedger?.();
        if (request) {
          ledgers += 1;
          const data = ledgerData({ ...request, months: drill.months });
          const got = request.source === "BP" ? data.closing : data.total;
          if (!near(got, node.value("total") * node.sign)) badLedgers += 1;
        }
      }
      kids.forEach(walk);
    };
    drill.groups.forEach((group) => group.terms.forEach(walk));
  }
  if (definition.formula.kind === "sum") {
    check(`Card "${definition.label}": soma dos termos = valor do card`, near(drill.groupTotal(drill.groups[0], "total"), definition.value(ctx).value), { card: definition.value(ctx).value });
  }
}
check(`Cada nível soma o de cima (${nodes} linhas conferidas)`, badSums === 0, { badSums });
check(`O razão de cada conta/linha bate com o valor dela (${ledgers} razões)`, badLedgers === 0, { badLedgers });

// ── Prazos médios e ciclo financeiro ──
section("Prazos médios");
const { prazosDoCtx } = await src("lib/prazos.js");
const prazos = prazosDoCtx(ctx);
// Clientes 80.000 → 110.000 (média 95.000) sobre receita bruta 300.000 em 90 dias.
check("Prazo de recebimento = 95.000 ÷ 300.000 × 90 = 28,5 dias", near(prazos.pmr, 28.5, 0.01), prazos.pmr);
// Estoque 60.000 → 75.000 (média 67.500) sobre custo 135.000.
check("Prazo de estoque = 67.500 ÷ 135.000 × 90 = 45 dias", near(prazos.pme, 45, 0.01), prazos.pme);
// Fornecedores 50.000 → 56.000 (média 53.000) sobre compras 135.000.
check("Prazo de pagamento = 53.000 ÷ 135.000 × 90 ≈ 35,3 dias", near(prazos.pmp, 35.333, 0.01), prazos.pmp);
check("Ciclo financeiro = 28,5 + 45 − 35,3 ≈ 38,2 dias", near(prazos.ciclo, 38.167, 0.01), prazos.ciclo);
const { analyze } = await src("lib/assistant/analysis.js");
const facts = analyze(ctx, { period: PERIOD, label: "1º tri" }).facts;
check("Cards de prazo batem com o assistente de slides", near(facts.pmr, prazos.pmr, 0.001) && near(facts.pme, prazos.pme, 0.001) && near(facts.pmp, prazos.pmp, 0.001), { assistente: [facts.pmr, facts.pme, facts.pmp] });
const cardPrazo = WIDGET_CATALOG.find((item) => item.id === "prazo_recebimento");
check("Card mostra em dias", cardPrazo && (await src("lib/dashboardWidgets.js")).formatWidgetValue(cardPrazo.value(ctx).value, "days") === "29 dias", cardPrazo?.value(ctx));

// Aplicar indicadores personalizados não pode apagar os cards de prazo
// (eles não têm fórmula editável — bug corrigido junto com os cards).
const { restoreIndicatorOverrides } = await src("lib/indicators.js");
restoreIndicatorOverrides([]);
const prazoDepois = WIDGET_CATALOG.find((item) => item.id === "prazo_recebimento");
check("Indicadores personalizados não apagam os cards de prazo", Boolean(prazoDepois) && prazoDepois.value(ctx).format === "days", prazoDepois?.value(ctx));

// ── Orçamento ──
section("Orçamento");
const budget = await src("lib/budget.js");
const devGood = budget.deviation(-1000, -1003);
check("Diferença de centavos (0,3%) não conta como desvio", devGood.tone === "bom", devGood);
const devBad = budget.deviation(100000, 80000);
check("Receita 20% abaixo do orçado é 'ruim'", devBad.tone === "ruim" && near(devBad.pct, -20), devBad);
const orc = budget.newBudget(2026, "Principal");
const filled = budget.fillFromActuals(orc, ctx, { mode: "media", pct: 10, months: ["2026-04", "2026-05"] });
check("Preencher pela média + 10% gera valores", budget.hasAnyValue(filled), null);

// ── Assistente de apresentações ──
section("Assistente");
const { parseRequest } = await src("lib/assistant/parse.js");
const { buildCatalog } = await src("lib/assistant/context.js");
const catalog = buildCatalog(ctx);
const request = parseRequest("resultado de fevereiro para os sócios, destacando caixa, uns 8 slides, didático", catalog);
check("Entende o mês (fevereiro de 2026)", request.period?.start === "2026-02-01" && request.period?.end === "2026-02-28", request.period);
check("Entende o público (sócios)", request.audience?.id === "socios", request.audience);
check("Entende o tamanho (8 slides)", request.size?.target === 8, request.size);
check("Entende o jeito (didático)", (request.tones || []).includes("didatico"), request.tones);

// ── Saúde da carteira ──
section("Saúde da carteira");
const { companyHealth } = await src("lib/carteira.js");
const health = companyHealth(company, { today: new Date("2026-04-10T12:00:00") });
const balancoCheck = (health.checks || []).find((item) => item.id === "balanco");
check("Balanço da empresa-exemplo aparece como fechando", balancoCheck && balancoCheck.level !== "critico", balancoCheck);

// Conta sem De/Para: o app tem de perceber (e o balanço deixa de fechar).
const { missingMappingAccounts } = await src("data/calculations.js");
state.mappings = company.mappings.filter((item) => item.classificacao !== "1.1.3.01");
const missing = missingMappingAccounts();
check("Conta sem De/Para aparece como pendente", missing.some((item) => item.classificacao === "1.1.3.01"), missing.map((item) => item.classificacao));
state.mappings = company.mappings;

// ── Compartilhar por link e biblioteca ──
section("Compartilhar e biblioteca");
const { newShareToken, expiryFromChoice, shareStatus } = await src("lib/sharing.js");
const token = newShareToken();
check("Código do link: 24 caracteres sem ambíguos", /^[A-HJ-NP-Za-km-z2-9]{24}$/.test(token), token);
check("Dois links nunca repetem o código", newShareToken() !== token, null);
const sevenDays = (new Date(expiryFromChoice("7")) - new Date()) / 86400000;
check("Validade de 7 dias", sevenDays > 6 && sevenDays < 8.1, sevenDays);
check("Sem prazo = sem data", expiryFromChoice("never") === null, null);
check("Link revogado e vencido", shareStatus({ revoked_at: "2026-01-01" }) === "revogado" && shareStatus({ expires_at: "2000-01-01" }) === "expirado" && shareStatus({}) === "ativo", null);
const { favoriteOverrides } = await src("lib/officeLibrary.js");
const kept = favoriteOverrides({ period: { start: "2026-01-01", end: "2026-01-31" }, audience: "socios", size: 8 });
check("Pedido salvo não leva o período (e leva o resto)", !("period" in kept) && kept.audience === "socios" && kept.size === 8, kept);

// ── Sugestão de De/Para ──
section("Sugestão de De/Para");
const { suggestDepara, mappingFromSuggestion } = await src("lib/deparaSugestao.js");
const vinc = (classificacao, nome_conta, codigo_gerencial, codigo_conta = "") => ({ classificacao, nome_conta, codigo_gerencial, codigo_conta });
const conta = (classificacao, nome_conta, codigo = "") => ({ classificacao, nome_conta, codigo, tipo_sintetica: "nao" });
const sugerir = (accounts, extra = {}) => {
  const result = suggestDepara({ accounts, mappings: extra.mappings || [], otherCompanies: extra.others || [], plano, natureRules: DEFAULT_NATURE_RULES, ...extra.options });
  return (classificacao) => result.suggestions.find((item) => item.account.classificacao === classificacao);
};
const proprios = [vinc("1.1.2.01", "CLIENTE ALFA", "01.01.02.01.02", "501"), vinc("1.1.2.02", "CLIENTE BETA", "01.01.02.01.02", "502"), vinc("1.1.2.03", "CLIENTE DELTA", "01.01.02.01.02", "503")];
const irmas = sugerir([conta("1.1.2.04", "CLIENTE GAMA")], { mappings: proprios })("1.1.2.04");
check("Conta nova entre irmãs que vão todas pro mesmo lugar → alta", irmas.row?.codigo_gerencial === "01.01.02.01.02" && irmas.confidence === "alta", irmas.reason);
const renumerada = sugerir([conta("1.1.9.01", "BANCO EXEMPLO S/A", "777")], { mappings: [vinc("1.1.1.02", "BANCO EXEMPLO S/A", "01.01.01.02.01", "777")] })("1.1.9.01");
check("A mesma conta com outro número → mesma linha", renumerada.row?.codigo_gerencial === "01.01.01.02.01" && renumerada.confidence === "alta", renumerada.reason);
const destoa = sugerir([conta("1.1.2.05", "CLIENTE OMEGA", "900")], { mappings: [...proprios, vinc("1.1.2.99", "CLIENTE OMEGA", "01.01.01.02.01", "900")] })("1.1.2.05");
check("Vínculo antigo que destoa das irmãs perde para elas", destoa.row?.codigo_gerencial === "01.01.02.01.02", destoa.reason);
const outras = [
  { id: "a", name: "Empresa A", mappings: [vinc("9.5.1.01", "Energia Elétrica", "DRE.07.02.01.01")] },
  { id: "b", name: "Empresa B", mappings: [vinc("9.7.2.11", "ENERGIA ELETRICA", "DRE.07.02.01.01")] },
];
const carteira = sugerir([conta("9.3.4.01", "ENERGIA ELÉTRICA")], { others: outras })("9.3.4.01");
check("Mesmo nome em 2 empresas da carteira → alta", carteira.row?.codigo_gerencial === "DRE.07.02.01.01" && carteira.confidence === "alta" && /2 de 2/.test(carteira.reason), carteira.reason);
const naturezaErrada = sugerir([conta("9.3.5.01", "CONTA ESQUISITA XYZ")], { others: [{ id: "c", mappings: [vinc("9.1.1.01", "CONTA ESQUISITA XYZ", "01.01.01.01.01")] }] })("9.3.5.01");
check("Nunca sugere linha de natureza diferente (despesa → caixa)", naturezaErrada.row?.codigo_gerencial !== "01.01.01.01.01", naturezaErrada.row?.codigo_gerencial);
const outroPlano = [{ id: "d", planoPadraoId: "pp_outro", mappings: [vinc("9.5.1.01", "ENERGIA ELETRICA", "DRE.07.02.01.01")] }];
const semGlobal = sugerir([conta("9.3.4.01", "ENERGIA ELETRICA")], { others: outroPlano, options: { globalCodes: new Set() } })("9.3.4.01");
const comGlobal = sugerir([conta("9.3.4.01", "ENERGIA ELETRICA")], { others: outroPlano, options: { globalCodes: new Set(["DRE.07.02.01.01"]) } })("9.3.4.01");
check("Outro plano padrão só vale com linha do plano global", semGlobal.row?.codigo_gerencial !== "DRE.07.02.01.01" && comGlobal.row?.codigo_gerencial === "DRE.07.02.01.01", [semGlobal.row?.codigo_gerencial, comGlobal.row?.codigo_gerencial]);
const parecida = sugerir([conta("9.3.6.01", "ASSINATURA DE JORNAIS E REVISTAS")], { others: [{ id: "e", name: "Empresa E", mappings: [vinc("9.2.2.01", "ASSINATURA DE JORNAIS", "DRE.07.02.01.01")] }] })("9.3.6.01");
check("Nome parecido em outra empresa → média, com o motivo", parecida.row?.codigo_gerencial === "DRE.07.02.01.01" && parecida.confidence === "media" && /Empresa E/.test(parecida.reason), parecida.reason);
const nada = sugerir([conta("9.3.7.01", "QWERTY ZXCVB")])("9.3.7.01");
check("Sem pista nenhuma → sem sugestão (não inventa)", !nada.row && !nada.confidence, nada);
const gravado = mappingFromSuggestion(irmas);
check("Vínculo aceito fica marcado como sugerido", gravado.codigo_gerencial === "01.01.02.01.02" && gravado.observacao.startsWith("Sugerido (Alta)") && gravado.categoria_gerencial === irmas.row.nome, gravado);
const todas = suggestDepara({ accounts: company.accounts, mappings: company.mappings, plano });
check("Empresa toda vinculada → nada pendente", todas.pending.length === 0 && todas.suggestions.length === 0, todas.counts);

// ── Conferência dos lançamentos ──
section("Conferência dos lançamentos");
const { detectAnomalies } = await src("lib/anomalias.js");
const conferir = (entries, extra = {}) => detectAnomalies(entries, { start: PERIOD.start, end: PERIOD.end, natureRules: DEFAULT_NATURE_RULES, ...extra });
const limpo = conferir(journal);
check("Razão da empresa-exemplo: nada estranho", limpo.open === 0, limpo.items.map((item) => `${item.kind} ${item.conta}`));
const venda = journal.filter((entry) => entry.linha_origem === journal[0].linha_origem);
const repetido = conferir([...journal, ...venda.map((entry) => ({ ...entry, linha_origem: "9001" }))]);
const dup = repetido.items.find((item) => item.kind === "duplicado");
check("Lançamento repetido é apontado (com as duas cópias)", repetido.byKind.duplicado === 1 && dup?.entries.length === 4 && dup.value === venda[0].debito + venda[1].debito, dup?.reason);
const apuracao = [
  { data: "2026-03-31", debito: 5000, credito: 0, historico: "APURAÇÃO DE RESULTADO EM 31.03.2026", linha_origem: "9101", classificacao: "9.1.1.01", demonstrativo: "DRE" },
  { data: "2026-03-31", debito: 5000, credito: 0, historico: "APURAÇÃO DE RESULTADO EM 31.03.2026", linha_origem: "9102", classificacao: "9.1.1.01", demonstrativo: "DRE" },
];
check("Apuração do resultado não conta como repetido", conferir([...journal, ...apuracao]).byKind.duplicado === 0, null);
const material = (dia, valor, linha) => ({ data: `2026-0${1 + (dia % 3)}-${String(10 + dia).padStart(2, "0")}`, debito: valor, credito: 0, historico: `MATERIAL DE ESCRITORIO ${linha}`, linha_origem: linha, classificacao: "9.3.4.01", descricao_conta: "MATERIAL DE ESCRITORIO", demonstrativo: "DRE" });
const comMaterial = [...journal, ...Array.from({ length: 10 }, (_, i) => material(i, 90 + i * 5, `95${i}`)), material(11, 5000, "9599")];
const fora = conferir(comMaterial).items.find((item) => item.kind === "valor");
check("Valor fora do padrão da conta (R$ 5.000 onde o normal é ~R$ 110)", fora?.value === 5000 && fora.level === "alta", fora?.reason);
const estorno = { data: "2026-03-15", debito: 0, credito: 20000, historico: "ESTORNO ALUGUEL", linha_origem: "9701", classificacao: "9.3.2.01", descricao_conta: "ALUGUEL", demonstrativo: "DRE" };
const invertido = conferir([...journal, estorno]).items.find((item) => item.kind === "sinal");
check("Despesa credora no mês = sinal invertido", invertido?.month === "2026-03" && invertido.value === 12000, invertido?.reason);
const marcado = conferir([...journal, estorno], { dismissed: [invertido.id] });
check("“Está certo” tira o aviso da lista", marcado.open === 0 && marcado.dismissed === 1 && marcado.items[0].dismissed, marcado.open);
const { journalStatsFromEntries } = await src("lib/carteira.js");
const resumo = journalStatsFromEntries([...journal, ...venda.map((entry) => ({ ...entry, linha_origem: "9001" }))], company.mappings).anomalias;
check("Saúde da carteira recebe o resumo dos 2 últimos meses", resumo?.from === "2026-02" && resumo.to === "2026-03" && resumo.open === 0, resumo);

// ── Projeção do fechamento do ano ──
section("Projeção do ano");
const { projectYear, projectionSentence } = await src("lib/projecao.js");
const { contextForPeriod } = await src("lib/assistant/context.js");
setCompanyState();
const anoCtx = contextForPeriod("2026-01-01", "2026-12-31");
const abril = new Date("2026-04-15T12:00:00");
const proj = projectYear({ ano: 2026, ctx: anoCtx, method: "media", lookback: 0, today: abril });
check("Meses fechados jan–mar, faltam abr–dez", proj.closed.join() === "2026-01,2026-02,2026-03" && proj.remaining.length === 9, proj.closed);
check("Receita bruta realizada = vendas do trimestre (300 mil)", near(proj.receita.realizado, 300000), proj.receita.realizado);
check("Média: ano = realizado + 9 × média (4× o trimestre)", near(proj.receita.provavel, 1200000) && near(proj.resultado.provavel, 4 * proj.resultado.realizado), [proj.receita.provavel, proj.resultado.provavel]);
check("Faixa: desvio mensal (10 mil) × √9 = ± 30 mil", near(proj.receita.otimista - proj.receita.provavel, 30000) && near(proj.receita.provavel - proj.receita.pessimista, 30000), proj.receita.margin);
check("Sem 2025 no razão: sazonalidade indisponível (e cai na média)", !proj.available.sazonal && projectYear({ ano: 2026, ctx: anoCtx, method: "sazonal", today: abril }).method === "media", proj.available);
const caixaMar = proj.caixa;
check("Caixa: saldo de março + variação média × 9", caixaMar && near(caixaMar.provavel, caixaMar.atual + caixaMar.mediaMensal * 9), caixaMar);
const orcProj = { ...budget.newBudget(2026), valores: { "DRE.01": Object.fromEntries(budget.yearMonths(2026).map((m) => [m, 200000])) } };
const pelaMeta = projectYear({ ano: 2026, ctx: anoCtx, budgets: [orcProj], method: "orcamento", today: abril });
check("Orçamento: realizado + orçado dos meses que faltam", pelaMeta.method === "orcamento" && near(pelaMeta.receita.provavel, 300000 + 9 * 200000) && near(pelaMeta.receita.orcado, 2400000), pelaMeta.receita.provavel);
const frase = projectionSentence(proj, { empresa: "A Exemplo" });
check("Frase pronta para o assistente", /^Se o ritmo do ano continuar, A Exemplo deve fechar 2026 com receita bruta de R\$ 1,2 mi e (lucro|prejuízo) de/.test(frase) && /caixa deve terminar o ano/.test(frase), frase);
const janeiro = projectYear({ ano: 2026, ctx: anoCtx, budgets: [orcProj], method: "media", today: new Date("2026-01-10T12:00:00") });
check("Sem mês fechado: só o orçamento projeta o ano", !janeiro.available.media && janeiro.method === "orcamento" && near(janeiro.receita.provavel, 2400000), janeiro.method);

// ── Metas dos indicadores por empresa ──
section("Metas dos indicadores");
const { goalsOf, parseGoalInput, cleanGoals } = await src("lib/metas.js");
const padrao = goalsOf(company);
check("Sem metas: vale a régua padrão (margem 3%, liquidez 1, endividamento 2x, prazo 60 dias)", padrao.margemLiquida.value === 3 && padrao.liquidezCorrente.value === 1 && padrao.endividamento.value === 2 && padrao.pmr.value === 60 && !padrao.pmr.custom, padrao);
check("Lê o que a pessoa digita (\"1,2\", \"15%\", vazio)", parseGoalInput("1,2") === 1.2 && parseGoalInput("15%") === 15 && parseGoalInput(" ") === null && JSON.stringify(cleanGoals({ pmr: "45", margemLiquida: "" })) === '{"pmr":45}', null);
const comMeta = (metasIndicadores) => {
  state.companies = [{ ...company, metasIndicadores }];
  const result = analyze(buildDashboardContext(), { period: PERIOD, label: "1º tri" });
  state.companies = [company];
  return result;
};
setCompanyState();
const semMeta = analyze(buildDashboardContext(), { period: PERIOD, label: "1º tri" });
const liq = semMeta.facts.liquidezCorrente;
check(`Liquidez da empresa-exemplo (${liq?.toFixed(2)}) não dispara alerta pela régua padrão`, liq >= 1 && !semMeta.alerts.some((item) => item.id === "liquidez_baixa"), liq);
const exigente = comMeta({ liquidezCorrente: Math.ceil((liq + 0.5) * 10) / 10 });
const alertaMeta = exigente.alerts.find((item) => item.id === "liquidez_baixa");
check("Meta de liquidez acima do realizado → alerta pela meta da empresa", alertaMeta?.title === "Liquidez abaixo da meta" && /a meta da empresa é/.test(alertaMeta.text), alertaMeta);
const folgada = comMeta({ liquidezCorrente: Math.floor((liq - 0.2) * 10) / 10, margemLiquida: -50 });
check("Metas cumpridas → ponto positivo \"dentro das metas\"", folgada.positives.some((item) => item.id === "metas_ok") && !folgada.alerts.some((item) => item.id === "liquidez_baixa"), folgada.positives.map((item) => item.id));
state.companies = [{ ...company, metasIndicadores: { liquidezCorrente: Math.ceil((liq + 0.5) * 10) / 10 } }];
const radar = buildDashboardContext().radarIndicators.find((item) => item.indicator === "Liquidez corrente");
state.companies = [company];
check("Radar: a meta fica a 60% do raio (contorno tracejado)", Math.abs(radar.ref - 60) < 0.01 && radar.meta != null && radar.score < 60, radar);

// ── PowerPoint ──
section("PowerPoint");
const pptxLib = await src("lib/slidesPptx.js");
check("Cores do slide viram cor do PowerPoint (transparente fica de fora)", pptxLib.hexColor("rgb(255, 102, 0)") === "FF6600" && pptxLib.hexColor("rgba(0, 0, 0, 0)") === null && pptxLib.hexColor("#abc") === "AABBCC", null);
check("Fonte: primeira da lista, sem o \"Variable\"", pptxLib.firstFont('"Fraunces Variable", Georgia, serif') === "Fraunces" && pptxLib.firstFont("") === "Calibri", null);
const paras = pptxLib.paragraphs([{ runs: [{ text: "Receita " }, { text: "subiu", bold: true }] }, { runs: [] }, { runs: [{ text: "fim" }] }], { list: "bullet", uppercase: true }, { fontSize: 12 });
check("Texto: um parágrafo por linha, negrito e marcador mantidos", paras.length === 4 && paras[1].options.bold && paras[1].options.breakLine && paras[0].options.bullet === true && !paras[2].options.bullet && paras[3].text === "FIM" && !paras[3].options.breakLine, paras);

// ── Comentários nos números ──
section("Comentários nos números");
const coment = await src("lib/comentarios.js");
check("Assunto do slide pela linha (aluguel → despesas, salários → pessoal, bancos → caixa)", coment.topicForCode("DRE.07.02.01.01") === "despesas" && coment.topicForCode("DRE.07.01.01") === "pessoal" && coment.topicForCode("01.01.01.02.01") === "caixa" && coment.topicForCode("DRE.18") === "resultado", null);
const notas = [
  { id: "c1", code: "DRE.07.02.01.01", month: "2026-02", text: "Reajuste do aluguel em fevereiro", author: "a@b", createdAt: "2026-03-01T10:00:00Z" },
  { id: "c2", code: "DRE.01.01.01.02", month: "2025-12", text: "Fora do período", author: "a@b", createdAt: "2026-01-05T10:00:00Z" },
];
check("Comentário da linha de baixo aparece na de cima (aluguel → despesas administrativas)", coment.commentsFor(notas, "DRE.07", ["2026-01", "2026-02", "2026-03"]).length === 1 && coment.commentsFor(notas, "DRE.07.02", null).length === 1 && coment.commentsFor(notas, "DRE.01", ["2026-02"]).length === 0, null);
check("Card do B.I.: comentários pelas linhas da fórmula", coment.formulaComments({ numerator: [{ code: "DRE.07", sign: 1 }] }, ["2026-02"], notas).length === 1, null);
check("Comentário sem mês válido ou sem texto não grava", coment.addComment({ code: "DRE.07", month: "fev", text: "x" }) === null && coment.addComment({ code: "DRE.07", month: "2026-02", text: "  " }) === null, null);
setCompanyState();
state.companies = [{ ...company, comentarios: notas }];
const comAnalise = analyze(buildDashboardContext(), { period: PERIOD, label: "1º tri" });
state.companies = [company];
const despesasBullets = comAnalise.sections.despesas.bullets;
check("Assistente: o comentário vira observação no slide de despesas", /^Observação — aluguel predial, fevereiro\/2026: Reajuste do aluguel/i.test(despesasBullets[0]), despesasBullets[0]);
check("…e entra na visão geral (anotações); o de fora do período não", comAnalise.sections.visao.bullets.some((item) => /Reajuste do aluguel/.test(item)) && comAnalise.facts.comentarios.length === 1, comAnalise.facts.comentarios);

// ── Metas nos cards do B.I. ──
section("Metas nos cards");
const { cardGoal, goalsOf: goalsDe } = await src("lib/metas.js");
const metasEmpresa = goalsDe({ metasIndicadores: { liquidezCorrente: 1.2, pmr: 45 } });
const cardLiq = cardGoal("ratio_liquidez_corrente", 0.7, metasEmpresa);
const cardPmr = cardGoal("prazo_recebimento", 30, metasEmpresa);
check("Card de liquidez: fora da meta ≥ 1,2x", cardLiq?.label === "meta ≥ 1,2x" && cardLiq.ok === false, cardLiq);
check("Card de prazo: dentro da meta ≤ 45 dias", cardPmr?.label === "meta ≤ 45 dias" && cardPmr.ok === true, cardPmr);
check("Sem meta própria (só o padrão), o card não muda", cardGoal("ratio_margem_liquida", 2, metasEmpresa) === null && cardGoal("ratio_roe", 5, metasEmpresa) === null, null);

// ── Grupo = soma das empresas ──
// Duas cópias da empresa-exemplo num grupo; a segunda tem um Vínculo DFC
// próprio. Cada linha da DFC do grupo tem que ser a soma do que cada empresa
// mostra aberta sozinha (antes o grupo ignorava o vínculo da empresa).
section("Grupo = soma das empresas");
const { buildDfcDirect, buildReportTree: arvore, codigoDeExibicao, diagnosticarSemContrapartida } = await src("data/calculations.js");
setCompanyState();
{
  const semCp = diagnosticarSemContrapartida();
  const linhaSem = buildDfcDirect().flatMap((item) => item.contas || []).filter((conta) => conta.classificacao === "sem-contrapartida");
  const somaSem = linhaSem.reduce((t, conta) => t + Number(conta.saldo || 0), 0);
  const { isImplantacaoSaldo } = await src("data/calculations.js");
  check("Implantação de saldo é reconhecida (com ou sem acento)", isImplantacaoSaldo({ historico: "IMPLANTAÇÃO DE SALDO" }) && isImplantacaoSaldo({ historico: "implantacao de saldo - banco" }) && !isImplantacaoSaldo({ historico: "RECEBIMENTO VENDA" }), null);
  check("Diagnóstico sem contrapartida bate com a linha da DFC", near(semCp.reduce((t, c) => t + c.sobra, 0), somaSem), { semCp: semCp.length, somaSem });
  // Composto com duas contas de caixa: C Caixa 5.000 / D Banco 4.174,71 / D Descontos 825,29 (outro histórico)
  const journalOriginal = state.journal;
  const caixa = (hist, deb, cred, conta) => ({ data: PERIOD.start, historico: hist, classificacao: "X." + conta, codigo_gerencial: conta === "CX" ? "01.01.01.01" : "01.01.01.02", descricao_conta: conta, debito: deb, credito: cred });
  const lote = () => [
    caixa("RECEBIMENTO VENDA 1959", 0, 5000, "CX"),
    caixa("RECEBIMENTO VENDA 1959", 4174.71, 0, "BC"),
    { data: PERIOD.start, historico: "TARIFA DESCONTADA REF VENDA 1959", classificacao: "X.DC", codigo_gerencial: "DRE.04.03.07.01", descricao_conta: "DESCONTOS CONCEDIDOS", debito: 825.29, credito: 0 },
  ];
  state.journal = lote();
  const casoUm = diagnosticarSemContrapartida();
  const dfcUm = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = [...lote(), ...lote(), ...lote()];
  const casosTres = diagnosticarSemContrapartida();
  const dfcTres = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = journalOriginal;
  check("Composto Caixa/Banco + despesa do dia não vira 'sem contrapartida'", casoUm.length === 0, casoUm);
  check("...e a DFC conta só a diferença (−825,29)", near(dfcUm?.saldo, -825.29), dfcUm?.saldo);
  check("Três lotes iguais no mesmo dia: nenhum sobra e a DFC soma −2.475,87", casosTres.length === 0 && near(dfcTres?.saldo, -2475.87), { sobra: casosTres.length, saldo: dfcTres?.saldo });
  // Lote 10414: D Banco 992,29 + D Descontos 3,50 / C Caixa 975,00 + C Juros 20,79 (cada conta com seu histórico)
  state.journal = [
    caixa("RECEBIMENTO VENDA 2008", 0, 975, "CX"),
    caixa("RECEBIMENTO VENDA 2008", 992.29, 0, "BC"),
    { data: PERIOD.start, historico: "JUROS RECEBIDOS REF VENDA 2008", classificacao: "X.JR", codigo_gerencial: "DRE.14.01.01", descricao_conta: "JUROS E MULTAS ATIVAS", debito: 0, credito: 20.79 },
    { data: PERIOD.start, historico: "TARIFA DESCONTADA REF VENDA 2008", classificacao: "X.DC", codigo_gerencial: "DRE.04.03.07.01", descricao_conta: "DESCONTOS CONCEDIDOS", debito: 3.5, credito: 0 },
  ];
  const casosJuros = diagnosticarSemContrapartida();
  const dfcJuros = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = journalOriginal;
  check("Composto com duas contas na diferença (juros + tarifa) não vira 'sem contrapartida'", casosJuros.length === 0 && near(dfcJuros?.saldo, 17.29), { sobra: casosJuros.length, saldo: dfcJuros?.saldo });
  // Pernas de caixa com históricos diferentes: D Caixa 199.830,53 / C Sicoob 23.273,77 + C Descontos obtidos 176.556,76
  state.journal = [
    { data: PERIOD.start, historico: "31248187 DEB.TIT.COMPE EFETIVADO", classificacao: "X.CX", codigo_gerencial: "01.01.01.01", descricao_conta: "CAIXA", debito: 199830.53, credito: 0 },
    { data: PERIOD.start, historico: "DESCONTO", classificacao: "X.SC", codigo_gerencial: "01.01.01.02", descricao_conta: "BANCO SICOOB", debito: 0, credito: 23273.77 },
    { data: PERIOD.start, historico: "DESCONTO", classificacao: "X.DO", codigo_gerencial: "DRE.14.01.01", descricao_conta: "DESCONTOS OBTIDOS", debito: 0, credito: 176556.76 },
  ];
  const casosDesc = diagnosticarSemContrapartida();
  const dfcDesc = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = journalOriginal;
  check("Lote com pernas de caixa de históricos diferentes (desconto de títulos) não vira 'sem contrapartida'", casosDesc.length === 0 && near(dfcDesc?.saldo, 176556.76), { sobra: casosDesc.length, saldo: dfcDesc?.saldo });
  // Lote da Domínio: C Banco 10.633,51 (SISPAG SALARIOS) contra 11 débitos de pessoas, cada um com histórico próprio
  // (mais de 8 lançamentos, nenhuma combinação por valor é segura). Com lote_dominio a ligação é exata.
  const valoresLote = [651.5, 940.67, 1062.5, 1162.5, 984.17, 1062.5, 872.17, 1062.5, 1023.33, 749.17, 1062.5];
  const dif = valoresLote.reduce((a, b) => a + Math.round(b * 100), 0) / 100;
  const lt = (extra) => ({ data: PERIOD.start, classificacao: "X." + extra.d, codigo_gerencial: extra.c, descricao_conta: extra.d, historico: extra.h, debito: extra.deb || 0, credito: extra.cred || 0, lote_dominio: extra.lote });
  state.journal = [
    lt({ d: "BI", c: "01.01.01.02", h: "SISPAG SALARIOS", cred: dif, lote: "10001" }),
    ...valoresLote.map((v, n) => lt({ d: "P" + n, c: "DRE.04.03.07.01", h: "PAGAMENTO PESSOA " + n, deb: v, lote: "10001" })),
    // outro lote do mesmo dia, sem relação (não pode ser puxado)
    lt({ d: "FO", c: "DRE.04.03.07.01", h: "PAGAMENTO FORNECEDOR", deb: 500, lote: "10002" }),
    lt({ d: "BI", c: "01.01.01.02", h: "PIX FORNECEDOR", cred: 500, lote: "10002" }),
  ];
  const casosLote = diagnosticarSemContrapartida();
  const dfcLote = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = journalOriginal;
  check("Lote da Domínio liga um crédito no banco a 11 débitos de históricos diferentes (DFC −" + (dif + 500).toFixed(2) + ")", casosLote.length === 0 && near(dfcLote?.saldo, -(dif + 500)), { sobra: casosLote.length, saldo: dfcLote?.saldo });
  // Cobrança com 2 vendas: D Banco 8.996,50 / C Caixa 4.500 (venda A) + C Caixa 4.500 (venda B) + tarifas 1,76 e 1,74
  const dia = (extra) => ({ data: PERIOD.start, classificacao: "X." + extra.d, codigo_gerencial: extra.c, descricao_conta: extra.d, historico: extra.h, debito: extra.deb || 0, credito: extra.cred || 0 });
  state.journal = [
    dia({ d: "BC", c: "01.01.01.02", h: "RECEBIMENTO DE COBRANCA - VENDA 1727; VENDA 1762", deb: 8996.5 }),
    dia({ d: "CX", c: "01.01.01.01", h: "RECEBIMENTO VENDA 1727", cred: 4500 }),
    dia({ d: "CX", c: "01.01.01.01", h: "RECEBIMENTO VENDA 1762", cred: 4500 }),
    dia({ d: "T1", c: "DRE.04.03.07.01", h: "TARIFA DESCONTADA REF VENDA 1727", deb: 1.76 }),
    dia({ d: "T2", c: "DRE.04.03.07.01", h: "TARIFA DESCONTADA REF VENDA 1762", deb: 1.74 }),
  ];
  const casosCob = diagnosticarSemContrapartida();
  const dfcCob = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CAIXA_LIQUIDO");
  state.journal = journalOriginal;
  check("Cobrança de duas vendas num só lote (Banco x 2 Caixa + tarifas) fecha e a DFC conta só as tarifas (−3,50)", casosCob.length === 0 && near(dfcCob?.saldo, -3.5), { sobra: casosCob.length, saldo: dfcCob?.saldo });
}
const primeiraConta = buildDfcDirect().find((item) => item.codigo_gerencial === "DFC.OP.CLIENTES")?.contas?.[0];
const vinculo = { codigo_gerencial: primeiraConta?.codigo, destino: "DFC.OP.OUTROS" };
const empresaB = { ...company, id: "emp_teste_b", name: "Empresa B", dfcOverrides: [vinculo] };
const dfcPorLinha = (rows) => new Map(rows.map((item) => [item.codigo_gerencial, Number(item.saldo || 0)]));
const dfcA = dfcPorLinha(buildDfcDirect());
setCompanyState();
Object.assign(state, { companies: [company, empresaB], activeCompanyId: empresaB.id, dfcOverrides: empresaB.dfcOverrides });
const dfcB = dfcPorLinha(buildDfcDirect());
const ns = (empresa, codigo) => `${empresa.id}::${codigo}`;
const membro = (empresa) => ({
  accounts: empresa.accounts.map((conta) => ({ ...conta, classificacao: ns(empresa, conta.classificacao), companyId: empresa.id, companyName: empresa.name })),
  mappings: empresa.mappings.map((m) => ({ ...m, classificacao: ns(empresa, m.classificacao) })),
  journal: journal.map((entry) => ({ ...entry, classificacao: ns(empresa, entry.classificacao), companyId: empresa.id, companyName: empresa.name })),
});
const [mA, mB] = [membro(company), membro(empresaB)];
Object.assign(state, {
  groups: [{ id: "grp_teste", name: "Grupo teste", companyIds: [company.id, empresaB.id] }],
  activeGroupId: "grp_teste",
  activeCompanyId: "",
  accounts: [...mA.accounts, ...mB.accounts],
  mappings: [...mA.mappings, ...mB.mappings],
  journal: [...mA.journal, ...mB.journal],
  // Sobra de uma empresa aberta antes — o grupo não pode usar.
  dfcOverrides: [{ codigo_gerencial: primeiraConta?.codigo, destino: "DFC.FIN.CAPITAL" }],
});
const dfcGrupo = buildDfcDirect();
// Demonstrativos por empresa: a soma das colunas é o Total do grupo, linha a linha (DRE e Balanço, até a conta).
{
  const { visibleReportRows } = await src("data/calculations.js");
  const { valoresPorEmpresa } = await src("lib/porEmpresa.js");
  const { columnValue } = await src("lib/reportColumns.js");
  const abertas = state.expandedLines;
  state.expandedLines = new Set(state.plano.map((row) => row.codigo_gerencial));
  for (const tab of ["DRE", "BP"]) {
    const rows = visibleReportRows(tab);
    const colunas = valoresPorEmpresa(tab, rows, [{ ...company, journal }, { ...empresaB, journal }]);
    const erradas = rows
      .map((row, i) => ({ linha: row.codigo_gerencial || row.nome_conta, total: columnValue(row, tab === "BP" ? "ending" : "saldo", { tab }), soma: colunas[0][i] + colunas[1][i] }))
      .filter((item) => !near(item.total, item.soma));
    check(`${tab} por empresa: as colunas somam o Total em todas as linhas`, rows.some((row) => row.kind !== "synthetic") && erradas.length === 0, erradas.slice(0, 5));
    check(`${tab} por empresa: não deixa o estado do grupo trocado`, state.activeGroupId === "grp_teste");
  }
  // na busca a conta aparece sem a linha dela por cima: o valor por empresa continua certo
  const busca = state.search;
  state.search = "caixa";
  const achadas = visibleReportRows("BP");
  const porBusca = valoresPorEmpresa("BP", achadas, [{ ...company, journal }, { ...empresaB, journal }]);
  check("Por empresa com busca: contas somam o Total", achadas.some((row) => row.kind !== "synthetic") && achadas.every((row, i) => near(columnValue(row, "ending", { tab: "BP" }), porBusca[0][i] + porBusca[1][i])), achadas.length);
  state.search = busca;
  // o Excel/PDF do grupo (Gerar relatórios) sai pelo buildFullReportExport: tem que levar as mesmas colunas
  const { buildFullReportExport } = await src("lib/demonstrativoExport.js");
  const antes = { companies: state.companies, reportByCompany: state.reportByCompany, reportCompare: state.reportCompare };
  Object.assign(state, { companies: [{ ...company, journal }, { ...empresaB, journal }], reportByCompany: true, reportCompare: false });
  const arquivo = buildFullReportExport("DRE");
  check("Excel do grupo por empresa: uma coluna por empresa + Total", arquivo.columns.map((c) => c.key).join() === [company.id, empresaB.id, "total"].join() && arquivo.rows.every((row) => row.cells.total !== undefined), arquivo.columns);
  state.reportByCompany = false;
  check("Excel do grupo sem a opção: segue com o saldo do período", buildFullReportExport("DRE").columns.map((c) => c.key).join() === "saldo");
  Object.assign(state, antes);
  state.expandedLines = abertas;
}
// Razão das contas: DRE inteira, no grupo com a empresa em cada lançamento; consolidado = soma das empresas
{
  const { contasDoRazao, contasDoGrupo, montarRazao, arquivosDoRazao } = await src("lib/razao.js");
  const { blobDoRazaoExcel } = await src("lib/razaoExcel.js");
  const { contas, grupos } = contasDoRazao();
  const { emOrdem } = await src("lib/razao.js");
  const arvore = ["1.1.4", "1.1.10.1", "1.1.2", "1.1.1", "1.1.10.100.1"].map((codigo) => ({ codigo, nome: codigo })).sort(emOrdem).map((item) => item.codigo);
  check("Razão: a árvore segue a classificação (1.1.10.x dentro de 1.1.1)", arvore.join() === "1.1.1,1.1.10.1,1.1.10.100.1,1.1.2,1.1.4", arvore);
  const dre = new Set(contas.filter((conta) => conta.demonstrativo === "DRE").map((conta) => conta.chave));
  const consolidado = montarRazao(dre);
  const soma = (lista) => Math.round(lista.reduce((t, conta) => t + conta.debitos - conta.creditos, 0) * 100) / 100;
  const duas = [company, empresaB].map((e) => montarRazao(dre, { empresaId: e.id }));
  check("Razão: marcar a DRE traz as contas de resultado com lançamentos", consolidado.length > 3 && consolidado.every((conta) => conta.linhas.length && conta.codigo.startsWith("9")), consolidado.map((c) => c.codigo));
  check("Razão do grupo: cada lançamento diz a empresa e o consolidado é a soma das duas", consolidado.every((conta) => conta.linhas.every((linha) => linha.empresa)) && near(soma(consolidado), soma(duas[0]) + soma(duas[1])), { total: soma(consolidado), a: soma(duas[0]), b: soma(duas[1]) });
  const ativo = new Set(contasDoGrupo({ codigo: "1" }, contas).map((conta) => conta.chave));
  const caixa = montarRazao(ativo, { empresaId: company.id })[0];
  check("Razão: saldo corre a partir do saldo anterior", caixa.comSaldo && near(caixa.saldoFinal, caixa.saldoAnterior + caixa.debitos - caixa.creditos) && near(caixa.linhas.at(-1)?.saldo ?? caixa.saldoAnterior, caixa.saldoFinal), caixa);
  const arquivos = arquivosDoRazao(dre, { nome: "Grupo teste", empresas: [company, empresaB] });
  check("Razão do grupo: consolidado + um por empresa", arquivos.length === 3 && arquivos[0].grupo && !arquivos[1].grupo, arquivos.map((a) => a.nome));
  const blob = await blobDoRazaoExcel({ ...arquivos[0], periodo: "teste" });
  check("Razão em Excel é gerado", blob.size > 3000, blob.size);
  const { blobDoRazaoPdf } = await src("lib/razaoPdf.js");
  const pdf = await blobDoRazaoPdf({ ...arquivos[0], periodo: "teste" });
  check("Razão em PDF é gerado", pdf.size > 3000, pdf.size);
}
const divergentes = dfcGrupo
  .filter((item) => !near(item.saldo, (dfcA.get(item.codigo_gerencial) || 0) + (dfcB.get(item.codigo_gerencial) || 0)))
  .map((item) => ({ linha: item.codigo_gerencial, grupo: item.saldo, soma: (dfcA.get(item.codigo_gerencial) || 0) + (dfcB.get(item.codigo_gerencial) || 0) }));
check("O vínculo DFC da empresa B muda a DFC dela (teste válido)", Boolean(primeiraConta) && !near(dfcA.get("DFC.OP.OUTROS"), dfcB.get("DFC.OP.OUTROS")), { a: dfcA.get("DFC.OP.OUTROS"), b: dfcB.get("DFC.OP.OUTROS") });
check("DFC do grupo = soma das DFCs de cada empresa, linha a linha", divergentes.length === 0, divergentes.slice(0, 3));
const bpGrupo = arvore("BP");
check("Balanço do grupo = 2× o da empresa (ativo)", near(value(bpGrupo, "01"), 2 * expected.ativo), value(bpGrupo, "01"));
check("Código na tela sem o id da empresa", codigoDeExibicao([ns(company, "1.1.20.400.1"), ns(empresaB, "1.1.20.400.1")]) === "1.1.20.400.1" && codigoDeExibicao("1.1.10") === "1.1.10", codigoDeExibicao([ns(company, "1.1.20.400.1")]));
// A empresa B tem um balancete guardado do ano do período (balancetesAno,
// aqui com os saldos em dobro): aberta sozinha ela usa ele — o grupo também.
const ano = PERIOD.start.slice(0, 4);
const dobro = (conta) => ({ ...conta, saldo_anterior: 2 * conta.saldo_anterior, debito: 2 * conta.debito, credito: 2 * conta.credito, saldo_atual: 2 * conta.saldo_atual });
const empresaBAno = { ...empresaB, balancetesAno: { [ano]: { accounts: company.accounts.map(dobro), meta: company.lastBalanceteMeta } } };
const gruposTeste = state.groups;
setCompanyState();
Object.assign(state, { companies: [company, empresaBAno], activeCompanyId: empresaBAno.id });
const ativoB = value(arvore("BP"), "01");
Object.assign(state, {
  companies: [company, empresaBAno],
  groups: gruposTeste,
  activeGroupId: "grp_teste",
  activeCompanyId: "",
  accounts: [...mA.accounts, ...mB.accounts],
  mappings: [...mA.mappings, ...mB.mappings],
  journal: [...mA.journal, ...mB.journal],
});
const ativoGrupo = value(arvore("BP"), "01");
check("Balancete do ano: a empresa B usa o dela (ativo em dobro)", near(ativoB, 2 * expected.ativo), ativoB);
check("…e o grupo também: ativo do grupo = A + B", near(ativoGrupo, expected.ativo + ativoB), { grupo: ativoGrupo, soma: expected.ativo + ativoB });
// Aba do Painel com só o cartão "EBITDA": o "Consolidado + Individual" do
// grupo baixa o EBITDA consolidado e o de cada empresa.
const { buildTableWidgetExport } = await src("lib/dashboardExport.js");
const WIDGET_CATALOG_EXECUTIVA = (await src("lib/dashboardWidgets.js")).WIDGET_CATALOG.find((d) => d.type === "table" && d.table === "executiva").id;
const { buildPerCompanyReports } = await src("lib/groupExport.js");
const { moneyOrDash } = await src("lib/format.js");
const ebitdaDe = (relatorio) => relatorio?.rows.find((linha) => linha.codigo === "DEX.10")?.cells;
setCompanyState();
const ebitdaEmpresa = buildDashboardContext().ebitda;
Object.assign(state, {
  companies: [{ ...company, journal }, { ...empresaB, journal }],
  groups: gruposTeste,
  activeGroupId: "grp_teste",
  activeCompanyId: "",
  accounts: [...mA.accounts, ...mB.accounts],
  mappings: [...mA.mappings, ...mB.mappings],
  journal: [...mA.journal, ...mB.journal],
  reportCompare: false,
});
const ebitdaConsolidado = buildTableWidgetExport("executiva");
const ebitdaPorEmpresa = buildPerCompanyReports(gruposTeste[0], () => buildTableWidgetExport("executiva"));
const razaoDoGrupo = state.journal.length;
Object.assign(state, { reportCompare: true });
const ebitdaMensal = buildTableWidgetExport("executiva");
check(
  "Consolidado + Individual na aba EBITDA do Painel: grupo = 2× cada empresa, uma por empresa, mesmas colunas do cartão",
  ebitdaConsolidado?.reportName === "EBITDA" &&
    ebitdaDe(ebitdaConsolidado)?.saldo === moneyOrDash(2 * ebitdaEmpresa) &&
    ebitdaPorEmpresa.length === 2 &&
    ebitdaPorEmpresa.every(({ data }) => ebitdaDe(data)?.saldo === moneyOrDash(ebitdaEmpresa)) &&
    ebitdaPorEmpresa[1].data.companyName === "Empresa B" &&
    state.journal.length === razaoDoGrupo &&
    ebitdaMensal.columns.some((coluna) => /^\d{4}-\d{2}$/.test(coluna.key)),
  { consolidado: ebitdaDe(ebitdaConsolidado), empresa: moneyOrDash(ebitdaEmpresa), porEmpresa: ebitdaPorEmpresa.map(({ data }) => ebitdaDe(data)?.saldo), colunas: ebitdaMensal.columns.map((coluna) => coluna.key) }
);
// "Relatório atual (Excel)" da aba EBITDA: sai a demonstração com os meses (não uma coluna "Valor" só) e o arquivo abre no Excel — o <outlinePr>
// tem de vir antes do <pageSetUpPr>, senão ele diz que há um problema no conteúdo e abre em branco.
const { buildPainelSheets } = await src("lib/dashboardExport.js");
const { abaDeRelatorio, gerarXlsx, novaPasta } = await src("lib/excelVisual.js");
const { default: JSZipTeste } = await import("jszip");
setCompanyState();
state.reportCompare = true;
const planilhasDaAba = buildPainelSheets([{ id: WIDGET_CATALOG_EXECUTIVA }], buildDashboardContext(), { companyName: "Empresa A", reportName: "Painel · Ebitda" });
const pastaTeste = novaPasta();
await abaDeRelatorio(pastaTeste, { nomeDaAba: "EBITDA", titulo: "EBITDA", empresa: "Empresa A", colunas: planilhasDaAba[0]?.columns || [], linhas: planilhasDaAba[0]?.rows || [] });
const folhaXml = await (await JSZipTeste.loadAsync(await gerarXlsx(pastaTeste))).file("xl/worksheets/sheet1.xml").async("string");
check(
  "Excel da aba EBITDA do Painel: uma planilha com os meses do cartão, num arquivo que o Excel abre",
  planilhasDaAba.length === 1 &&
    planilhasDaAba[0].sheetName === "EBITDA" &&
    planilhasDaAba[0].columns.some((coluna) => /^\d{4}-\d{2}$/.test(coluna.key)) &&
    folhaXml.includes("<outlinePr") &&
    folhaXml.indexOf("<outlinePr") < folhaXml.indexOf("<pageSetUpPr"),
  { planilhas: planilhasDaAba.map((p) => [p.sheetName, p.columns.map((c) => c.key)]), sheetPr: folhaXml.match(/<sheetPr>.*?<\/sheetPr>/)?.[0] }
);
setCompanyState();
// O Excel do grupo: um arquivo do consolidado e um por empresa, cada um com os números dela.
const { arquivosExcelDoGrupo } = await src("lib/groupExport.js");
Object.assign(state, {
  companies: [{ ...company, journal }, { ...empresaB, journal }],
  groups: gruposTeste,
  activeGroupId: "grp_teste",
  activeCompanyId: "",
  accounts: [...mA.accounts, ...mB.accounts],
  mappings: [...mA.mappings, ...mB.mappings],
  journal: [...mA.journal, ...mB.journal],
  reportCompare: false,
});
const arquivosDoGrupo = arquivosExcelDoGrupo(gruposTeste[0], () => buildPainelSheets([{ id: WIDGET_CATALOG_EXECUTIVA }], buildDashboardContext(), { reportName: "Painel · Ebitda" }));
const ebitdaDoArquivo = (arquivo) => ebitdaDe(arquivo?.planilhas[0])?.saldo;
check(
  "Excel do grupo: consolidado + um arquivo por empresa, e o estado do grupo volta como estava",
  arquivosDoGrupo.length === 3 &&
    new Set(arquivosDoGrupo.map((arquivo) => arquivo.nome)).size === 3 &&
    ebitdaDoArquivo(arquivosDoGrupo[0]) === moneyOrDash(2 * ebitdaEmpresa) &&
    arquivosDoGrupo.slice(1).every((arquivo) => ebitdaDoArquivo(arquivo) === moneyOrDash(ebitdaEmpresa)) &&
    arquivosDoGrupo[2].planilhas[0].companyName === "Empresa B" &&
    state.journal.length === razaoDoGrupo,
  arquivosDoGrupo.map((arquivo) => [arquivo.nome, ebitdaDoArquivo(arquivo)])
);
setCompanyState();
// Cartão do painel por bimestre/trimestre: os blocos somam os meses e a margem é a do bloco inteiro, não a média dos meses.
const { colunasDoCartao, valorDoCartao, columnLabel } = await src("lib/reportColumns.js");
const { buildExecutiveDreRows } = await src("lib/executiveDre.js");
const noveMeses = Array.from({ length: 9 }, (_, i) => `2026-0${i + 1}`);
const porMes = (valor) => Object.fromEntries(noveMeses.map((mes, i) => [mes, valor(i)]));
const executivaTeste = buildExecutiveDreRows([
  { codigo_gerencial: "DRE.03", saldo: 0, monthValues: porMes((i) => (i === 0 ? 100 : 300)) },
  { codigo_gerencial: "DRE.13", saldo: 0, monthValues: porMes((i) => (i === 0 ? 50 : 30)) },
]);
const colunasTri = colunasDoCartao("DRE", true, { showReportTotalDRE: true, cardGranularity: "quarter" });
const opcoesTri = { tab: "DRE", months: noveMeses, granularity: "quarter" };
const linhaExec = (codigo) => executivaTeste.find((linha) => linha.codigo_gerencial === codigo);
check(
  "Cartão por trimestre: soma os meses do bloco e recalcula a margem do bloco",
  valorDoCartao(linhaExec("DEX.03"), "2026-Q1", opcoesTri) === 700 &&
    valorDoCartao(linhaExec("DEX.10"), "2026-Q1", opcoesTri) === 110 &&
    near(valorDoCartao(linhaExec("DEX.11"), "2026-Q1", opcoesTri), (110 / 700) * 100) &&
    valorDoCartao(linhaExec("DEX.03"), "2026-Q3", opcoesTri) === 900 &&
    columnLabel("2026-Q3") === "3T/26" &&
    colunasDoCartao("DRE", true, { showReportTotalDRE: true }).every((coluna) => !/-[QB]\d$/.test(coluna)),
  { colunasTri, margem: valorDoCartao(linhaExec("DEX.11"), "2026-Q1", opcoesTri) }
);

// ── Razão no formato compacto ──
// A parte gravada no banco ficou ~6x menor; ler de volta tem que dar
// exatamente os mesmos lançamentos que o JSON de antes daria.
section("Razão compacto");
const { codificarParte, decodificarParte } = await src("lib/razaoCompacto.js");
const ordenado = (valor) => JSON.stringify(valor, (chave, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const viaJson = (lista) => JSON.parse(JSON.stringify(lista));
const compacto = codificarParte(journal);
const devolta = decodificarParte(JSON.parse(JSON.stringify(compacto)));
check(`Razão da empresa-exemplo volta igual (${journal.length} lançamentos)`, ordenado(devolta) === ordenado(viaJson(journal)), devolta?.[0]);
check("…e ocupa bem menos", JSON.stringify(compacto).length < JSON.stringify(journal).length * 0.6, { compacto: JSON.stringify(compacto).length, antes: JSON.stringify(journal).length });
const estranhos = [
  { data: "2026-01-02", historico: "Ação ç ñ 😀", debito: 0, credito: -1.5, extra: null },
  { data: "2026-01-02", historico: "Ação ç ñ 😀", debito: 10, credito: 0 },
  { historico: "sem data", debito: 1e-7, credito: 3, valor: "texto", objeto: { a: [1, 2] }, indefinido: undefined },
  { data: "2026-01-03", historico: "", debito: 2, credito: 2, valor: 5 },
];
check("Campos faltando, null, número/texto misturados, objeto, unicode", ordenado(decodificarParte(viaJson(codificarParte(estranhos)))) === ordenado(viaJson(estranhos)), decodificarParte(viaJson(codificarParte(estranhos))));
check("Parte vazia e formato antigo (array) passam direto", decodificarParte(codificarParte([])).length === 0 && decodificarParte(estranhos) === estranhos, null);
check("Parte inválida → null (vira 'razão incompleto', nunca razão menor)", decodificarParte({ foo: 1 }) === null && decodificarParte(null) === null && decodificarParte({ ...codificarParte(estranhos), linhas: [[99]] }) === null, null);

// ── Cliente (só leitura) não vê "alteração não salva" ──
// Cliente troca período/abas e muda de tela — nada disso é gravado, e não é erro.
section("Cliente só leitura");
const { persistActiveCompany } = await src("lib/companies.js");
setCompanyState();
Object.assign(state, { isAdmin: false, isColaborador: false, userEmail: "cliente@exemplo.com", saveError: null, periodStart: "2026-02-01" });
let rejeitou = false;
await persistActiveCompany().catch(() => {
  rejeitou = true;
});
check("Empresa: cliente mexe no período e troca de tela → nada de erro", !rejeitou && state.saveError === null, state.saveError);
Object.assign(state, { activeGroupId: "grp_x", groups: [{ id: "grp_x", name: "Grupo X", companyIds: [COMPANY_ID] }], saveError: null });
rejeitou = false;
await persistActiveCompany().catch(() => {
  rejeitou = true;
});
check("Grupo: idem", !rejeitou && state.saveError === null, state.saveError);
Object.assign(state, { isAdmin: true, saveError: null });
setCompanyState();

// ── Módulos que o cliente vê (Parâmetros › Acessos) ──
section("Módulos por pessoa");
const { modulosLiberados, moduloDaRota, MODULOS_COMPLEMENTARES } = await src("lib/modulos.js");
check(
  "Equipe vê todos os módulos (a DRE Gerencial só nas empresas do Gestão Click; o Revisa Nota só na Micromedical)",
  MODULOS_COMPLEMENTARES.length >= 4 &&
    // a DRE Gerencial só vale pra empresa do Gestão Click (soCodigos): fora dela, a equipe vê as outras
    modulosLiberados({ isAdmin: true }).length === MODULOS_COMPLEMENTARES.filter((modulo) => !modulo.soCodigos && !modulo.soCnpjRaiz).length &&
    modulosLiberados({ isColaborador: true }).length === MODULOS_COMPLEMENTARES.filter((modulo) => !modulo.soCodigos && !modulo.soCnpjRaiz).length &&
    modulosLiberados({ isAdmin: true, activeCompanyId: "gc", companies: [{ id: "gc", codigo: "0120" }] }).includes("dre-gerencial") &&
    !modulosLiberados({ isAdmin: true, activeCompanyId: "x", companies: [{ id: "x", codigo: "999" }] }).includes("dre-gerencial"),
  modulosLiberados({ isAdmin: true })
);
check("Cliente sem ficha (ou ainda carregando) → só o B.I., sem menu", modulosLiberados({ modulosCliente: null }).length === 0 && modulosLiberados({ modulosCliente: [] }).length === 0, null);
check("Cliente vê só o que foi liberado (e ignora lixo)", JSON.stringify(modulosLiberados({ modulosCliente: ["carga-tributaria", "xyz"] })) === JSON.stringify(["carga-tributaria"]), modulosLiberados({ modulosCliente: ["carga-tributaria", "xyz"] }));
check("Rota → módulo (B.I. e outras telas = nenhum)", moduloDaRota("/empresa/orcamento") === "orcamento" && moduloDaRota("/empresa/analise-desempenho/x") === "analise-desempenho" && moduloDaRota("/empresa") === null && moduloDaRota("/empresa/dre") === null, null);

// ── Resumo no celular configurável (lib/resumoCelular.js) ──
section("Resumo do celular configurável");
const rc = await src("lib/resumoCelular.js");
const resumoPadrao = rc.configResumo(null);
check("Sem configuração = o resumo de sempre (e grava null)", JSON.stringify(resumoPadrao) === JSON.stringify(rc.PADRAO) && rc.paraGravar(resumoPadrao) === null, resumoPadrao);
const reordenado = rc.configResumo({ ordem: ["apresentacao", "resultado", "xyz"], numeros: ["margem", "nada", "receita"], maxAlertas: 99 });
check(
  "Ordem salva vale, bloco que faltava volta, lixo sai",
  reordenado.ordem.length === rc.BLOCOS.length && reordenado.ordem.indexOf("apresentacao") < reordenado.ordem.indexOf("resultado") && !reordenado.ordem.includes("xyz") && JSON.stringify(reordenado.numeros) === JSON.stringify(["margem", "receita"]) && reordenado.maxAlertas === 6,
  reordenado
);
check("Recado só aparece com texto; bloco escondido some", !rc.blocosVisiveis(resumoPadrao).includes("recado") && rc.blocosVisiveis(rc.configResumo({ recado: "Reunião dia 10", ocultos: ["caixa"] })).join() === rc.PADRAO.ordem.filter((id) => id !== "caixa").join(), null);
const analiseFake = {
  alerts: [
    { id: "sem_depara", severity: 2 },
    { id: "prejuizo", severity: 3 },
    { id: "cmp_lucro", severity: 2 },
    { id: "caixa_caiu", severity: 2 },
    { id: "receita_concentrada", severity: 1 },
  ],
  positives: [{ id: "caixa_subiu" }, { id: "liquidez" }, { id: "roe" }],
};
const doCliente = rc.alertasDoResumo(analiseFake, resumoPadrao, { equipe: false });
const daEquipe = rc.alertasDoResumo(analiseFake, resumoPadrao, { equipe: true });
check("Cliente não vê alerta de conferência (De/Para); equipe vê, marcado", !doCliente.alertas.some((a) => a.id === "sem_depara") && daEquipe.alertas.some((a) => a.id === "sem_depara" && a.soEquipe), { doCliente, daEquipe });
check("Mais grave primeiro, no máximo 3, 2 positivos", doCliente.alertas.length === 3 && doCliente.alertas[0].id === "prejuizo" && doCliente.positivos.length === 2, doCliente);
const escondendo = rc.alertasDoResumo(analiseFake, rc.configResumo({ alertasOcultos: ["comparativo", "prejuizo"], positivos: false, maxAlertas: 5 }), { equipe: false });
check("Tipos escondidos (cmp_* = comparativo) e sem positivos", escondendo.alertas.map((a) => a.id).join() === "caixa_caiu,receita_concentrada" && escondendo.positivos.length === 0, escondendo);
const idsDosAlertas = [...fs.readFileSync(path.join(ROOT, "src/lib/assistant/analysis.js"), "utf8").matchAll(/add\("([a-z_]+)", "[A-Za-z]+", \d/g)].map((m) => m[1]);
const semTipo = idsDosAlertas.filter((id) => !rc.ALERTAS.some((item) => item.id === rc.tipoDoAlerta(id)));
const lista = rc.analisesDoPeriodo(analiseFake, rc.configResumo({ alertasOcultos: ["caixa_caiu"] }));
check(
  "Painel lista TODAS as análises do período, com o motivo de cada uma que não aparece",
  lista.alertas.length === 5 && lista.alertas.find((a) => a.id === "caixa_caiu").marcado === false && lista.alertas.find((a) => a.id === "sem_depara").motivo === "só a equipe vê" && lista.positivos.find((p) => p.id === "roe").motivo.startsWith("não cabe") && lista.positivos.filter((p) => p.aparece).length === 2,
  lista
);
const idsPositivos = [...fs.readFileSync(path.join(ROOT, "src/lib/assistant/analysis.js"), "utf8").matchAll(/add\("([a-z_]+)", "[A-Za-z]+", [`"]/g)].map((m) => m[1]);
const positivoSemTipo = idsPositivos.filter((id) => !rc.POSITIVOS.some((item) => item.id === rc.tipoDoPositivo(id)));
check("Todo ponto positivo do assistente tem um tipo escolhível", idsPositivos.length > 15 && positivoSemTipo.length === 0, positivoSemTipo);
check("Todo alerta do assistente tem um tipo escolhível na configuração", idsDosAlertas.length > 20 && semTipo.length === 0, semTipo);
setCompanyState();
Object.assign(state, { isAdmin: true, resumoCelular: rc.paraGravar(rc.configResumo({ recado: "Oi", numeros: ["caixa"] })) });
await persistActiveCompany().catch(() => null);
const gravada = state.companies.find((item) => item.id === COMPANY_ID);
check("A configuração vai junto com a empresa ao gravar", gravada?.resumoCelular?.recado === "Oi" && JSON.stringify(gravada.resumoCelular.numeros) === '["caixa"]', gravada?.resumoCelular);
Object.assign(state, { resumoCelular: null });
setCompanyState();

// Replicar a configuração pra outras empresas: tudo vai, menos o recado
// (a não ser que peçam); a empresa ativa não é tocada.
const origem = rc.configResumo({ recado: "Recado da origem", alertasOcultos: ["prejuizo"], numeros: ["caixa", "margem"], maxAlertas: 5 });
const semRecado = rc.configParaReplicar(origem, { recado: "Recado do destino" });
const comRecado = rc.configParaReplicar(origem, { recado: "Recado do destino" }, { levarRecado: true });
check("Replicar leva análises/números e mantém o recado do destino (ou leva, se pedir)", semRecado.recado === "Recado do destino" && JSON.stringify(semRecado.alertasOcultos) === '["prejuizo"]' && semRecado.maxAlertas === 5 && comRecado.recado === "Recado da origem", { semRecado, comRecado });
const { applyResumoCelularToCompanies } = await src("lib/companies.js");
setCompanyState();
const outra = { ...company, id: "cmp_outra", name: "OUTRA", journalLoaded: false, resumoCelular: { recado: "Só dela" } };
Object.assign(state, { isAdmin: true, companies: [company, outra] });
const aplicadas = await applyResumoCelularToCompanies((atual) => rc.configParaReplicar(origem, atual), [COMPANY_ID, "cmp_outra"]).catch((error) => error);
const outraDepois = state.companies.find((item) => item.id === "cmp_outra");
check("Aplica só nas outras (a ativa fica de fora) e grava", aplicadas === 1 && outraDepois.resumoCelular.recado === "Só dela" && outraDepois.resumoCelular.maxAlertas === 5 && !state.companies.find((item) => item.id === COMPANY_ID).resumoCelular, { aplicadas, outraDepois: outraDepois.resumoCelular });
setCompanyState();

// ── Início (Landing.jsx): saudação, números do cartão do cliente, recentes ──
section("Início");
const inicio = await src("lib/inicio.js");
const rec = await src("lib/recentes.js");
check("Saudação pela hora e primeiro nome", inicio.saudacao(new Date(2026, 0, 1, 9)) === "Bom dia" && inicio.saudacao(new Date(2026, 0, 1, 15)) === "Boa tarde" && inicio.saudacao(new Date(2026, 0, 1, 21)) === "Boa noite" && inicio.primeiroNome("MARIA souza") === "Maria" && inicio.primeiroNome("") === "", null);
setCompanyState();
const antes = { id: state.activeCompanyId, journal: state.journal, periodStart: state.periodStart };
const nums = inicio.numerosDaEmpresa({ ...company, journal, journalLoaded: true });
check(
  "Cartão do cliente: lucro e receita do último mês e do ano (iguais ao B.I.)",
  nums && nums.mes === "2026-03" && Math.abs(nums.lucroAno - expected.lucro) < 0.01 && Math.abs(nums.receitaAno - expected.receitaLiquida) < 0.01 && Math.abs(nums.lucroMes) > 0,
  nums
);
check("Calcular o cartão não mexe na empresa aberta", state.activeCompanyId === antes.id && state.journal === antes.journal && state.periodStart === antes.periodStart, null);
check("Sem razão carregado → sem números (não inventa zero)", inicio.numerosDaEmpresa({ ...company, journalLoaded: false }) === null, null);
localStorage.removeItem("athosbi.recentes.v1");
rec.lembrarRecente({ tipo: "empresa", id: "a" });
rec.lembrarRecente({ tipo: "grupo", id: "g" });
rec.lembrarRecente({ tipo: "empresa", id: "a" });
check("Abertas por último: a mais recente primeiro, sem repetir", rec.recentes().map((item) => `${item.tipo}:${item.id}`).join() === "empresa:a,grupo:g", rec.recentes());

// ── Fechamento: o cliente só vê até o mês fechado (lib/fechamento.js) ──
section("Fechamento");
const fch = await src("lib/fechamento.js");
const { dataMonths: mesesComDados } = await src("lib/assistant/context.js");
const hojeTeste = new Date(2026, 9, 27); // 27/10/2026
check("Sem fechamento marcado = mês anterior ao atual (o mês corrente nunca aparece)", fch.mesFechadoDa({}, hojeTeste) === "2026-09" && fch.mesFechadoDa({ fechadoAte: "2026-08" }, hojeTeste) === "2026-08", null);
check(
  "Período cortado no mês fechado",
  JSON.stringify(fch.limitarPeriodo({ start: "2026-01-01", end: "2026-10-31" }, "2026-09")) === JSON.stringify({ start: "2026-01-01", end: "2026-09-30" }) &&
    JSON.stringify(fch.limitarPeriodo({ start: "2026-10-01", end: "2026-10-31" }, "2026-09")) === JSON.stringify({ start: "2026-09-01", end: "2026-09-30" }) &&
    JSON.stringify(fch.limitarPeriodo({ start: "2026-01-01", end: "2026-03-31" }, "2026-09")) === JSON.stringify({ start: "2026-01-01", end: "2026-03-31" }),
  null
);
check(
  "Período sem fim para no mês fechado; o padrão são os últimos 6 meses até ele",
  JSON.stringify(fch.limitarPeriodo({ start: "", end: "" }, "2026-10")) === JSON.stringify({ start: "", end: "2026-10-31" }) &&
    JSON.stringify(fch.limitarPeriodo({ start: "2026-02-01", end: "" }, "2026-10")) === JSON.stringify({ start: "2026-02-01", end: "2026-10-31" }) &&
    JSON.stringify(fch.periodoPadrao("2026-10")) === JSON.stringify({ start: "2026-06-01", end: "2026-10-31" }) &&
    JSON.stringify(fch.periodoPadrao("2026-03")) === JSON.stringify({ start: "2025-11-01", end: "2026-03-31" }) &&
    JSON.stringify(fch.limitarPeriodo({ start: "2026-01-01", end: "" }, null)) === JSON.stringify({ start: "2026-01-01", end: "" }),
  null
);
setCompanyState();
Object.assign(state, { isAdmin: false, isColaborador: false, companies: [{ ...company, fechadoAte: "2026-02" }] });
const mesesCliente = mesesComDados();
Object.assign(state, { isAdmin: true });
const mesesEquipe = mesesComDados();
check("Cliente não vê os meses depois do fechamento; a equipe vê todos", mesesCliente.join() === "2026-01,2026-02" && mesesEquipe.includes("2026-03"), { mesesCliente, mesesEquipe });
check("Equipe não tem limite", fch.limiteDoCliente({ isAdmin: true }) === null && fch.limiteDoCliente({ isColaborador: true }) === null, null);
const grupoFch = { isAdmin: false, activeGroupId: "g", groups: [{ id: "g", companyIds: ["a", "b"] }], companies: [{ id: "a", fechadoAte: "2026-09" }, { id: "b", fechadoAte: "2026-07" }] };
check("Grupo: vale o fechamento mais atrasado das empresas", fch.limiteDoCliente(grupoFch, hojeTeste) === "2026-07", null);
const numsFechados = inicio.numerosDaEmpresa({ ...company, journal, journalLoaded: true }, { ate: "2026-02" });
setCompanyState();
const antesResumo = { id: state.activeCompanyId, journal: state.journal, periodStart: state.periodStart, orcamentos: state.orcamentos };
const resumoInicio = inicio.resumoDaEmpresa({ ...company, journal, journalLoaded: true }, { ate: "2026-03" });
check(
  "Início do cliente: resumo do celular do mês fechado (análise, comparação com o mês anterior)",
  resumoInicio && resumoInicio.mes === "2026-03" && resumoInicio.analysis?.facts && resumoInicio.analysis.comparison?.lucro && resumoInicio.prevLabel !== "" && Math.abs(resumoInicio.lucroAno - expected.lucro) < 0.01,
  resumoInicio && { mes: resumoInicio.mes, prevLabel: resumoInicio.prevLabel }
);
check("Montar o resumo não mexe na empresa aberta", state.activeCompanyId === antesResumo.id && state.journal === antesResumo.journal && state.periodStart === antesResumo.periodStart && state.orcamentos === antesResumo.orcamentos, null);
check("Cartão do Início para no mês fechado (fev)", numsFechados.mes === "2026-02" && numsFechados.lucroAno < expected.lucro && numsFechados.receitaAno < expected.receitaLiquida, numsFechados);
setCompanyState();

// ── Apresentações liberadas pro cliente ──
section("Apresentações liberadas");
const pres = await src("lib/presentations.js");
setCompanyState();
Object.assign(state, { isAdmin: true, presentations: [{ id: "p1", name: "A", slides: [], liberada: true }, { id: "p2", name: "B", slides: [] }] });
check("Cliente só vê as liberadas; equipe vê todas", pres.apresentacoesVisiveis(state.presentations, { isAdmin: false }).map((d) => d.id).join() === "p1" && pres.apresentacoesVisiveis(state.presentations, { isColaborador: true }).length === 2, null);
await pres.liberarApresentacao("p2", true).catch(() => null);
const liberou = state.presentations.find((d) => d.id === "p2")?.liberada === true;
await pres.liberarApresentacao("p1", false).catch(() => null);
check("Liberar e tirar do cliente", liberou && state.presentations.find((d) => d.id === "p1")?.liberada === false, state.presentations);
const copia = pres.duplicatePresentation("p2");
check("Cópia começa só da equipe", copia && copia.liberada === false && pres.deckCopyForOtherWorkspace(state.presentations[1]).liberada === false, copia);
Object.assign(state, { presentations: [] });
setCompanyState();

// ── Explicação ao clicar num item do Início (lib/glossario.js) ──
section("Explicações do Início");
const glo = await src("lib/glossario.js");
const semExplicacao = rc.NUMEROS.map((n) => n.id).filter((id) => !glo.GLOSSARIO[id]?.oque);
check("Todo quadrinho do resumo tem explicação", semExplicacao.length === 0, semExplicacao);
const fonteAnalise = fs.readFileSync(path.join(ROOT, "src/lib/assistant/analysis.js"), "utf8");
const assuntos = [...new Set([...fonteAnalise.matchAll(/add\("[a-z_]+", "([A-Za-z]+)", /g)].map((m) => m[1]))];
const assuntosSem = assuntos.filter((topic) => topic !== "balanco" && !glo.explicacaoDoAssunto(topic));
check("Todo assunto de alerta/positivo que o cliente vê tem explicação", assuntos.length > 10 && assuntosSem.length === 0, assuntosSem);
setCompanyState();
const antesSerie = { id: state.activeCompanyId, journal: state.journal, periodStart: state.periodStart };
const empresaSerie = { ...company, journal, journalLoaded: true };
const mesesSerie = inicio.mesesComDados(empresaSerie, { ate: "2026-02" });
check("Evolução: só os meses até o fechamento", mesesSerie.join() === "2026-01,2026-02", mesesSerie);
const serieReceita = inicio.serieDoItem(empresaSerie, "receita", { inicio: "2026-01", fim: "2026-03" });
const serieDespesas = inicio.serieDoItem(empresaSerie, "despesas", { inicio: "2026-01", fim: "2026-03" });
const serieCaixa = inicio.serieDoItem(empresaSerie, "caixa", { inicio: "2026-01", fim: "2026-03" });
check("Evolução: a receita mês a mês soma a do trimestre", serieReceita.length === 3 && Math.abs(serieReceita.reduce((soma, ponto) => soma + ponto.valor, 0) - expected.receitaLiquida) < 0.01, serieReceita);
check("Evolução: despesas positivas e caixa do último mês igual ao balanço", serieDespesas.length === 3 && serieDespesas.every((ponto) => ponto.valor >= 0) && Math.abs(serieCaixa[2]?.valor - expected.caixa) < 0.01, { serieDespesas, serieCaixa });
check("Montar a evolução não mexe na empresa aberta", state.activeCompanyId === antesSerie.id && state.journal === antesSerie.journal && state.periodStart === antesSerie.periodStart, null);
const sm = await src("lib/serieMensal.js");
check(
  "Rótulos do gráfico de evolução",
  sm.valorCurto(24412) === "24,4 mil" && sm.valorCurto(197400) === "197 mil" && sm.valorCurto(1250000) === "1,3 mi" && sm.valorCurto(-850) === "-850" && sm.rotuloMes("2026-09") === "set/26" && sm.variacaoEntre(100, 110).texto === "+10,0%" && sm.variacaoEntre(20, 18.5, "percent").texto === "-1,5 p.p." && sm.variacaoEntre(0, 5) === null,
  null
);

// ── Comparativo dos Demonstrativos: variação do mais antigo pro mais recente ──
section("Comparativo");
const { variacaoDoComparativo } = await src("lib/assistant/context.js");
const bAnterior = variacaoDoComparativo(2166971.1, 2037469.39, { inicioA: "2026-07-01", inicioB: "2026-04-01" });
const bDepois = variacaoDoComparativo(2037469.39, 2166971.1, { inicioA: "2026-04-01", inicioB: "2026-07-01" });
check("Receita que cresceu fica positiva com o B antes ou depois do A", Math.abs(bAnterior.diff - 129501.71) < 0.01 && Math.abs(bDepois.diff - 129501.71) < 0.01 && Math.abs(bDepois.diffPct - bAnterior.diffPct) < 1e-9 && bDepois.diffPct > 6.3 && bDepois.diffPct < 6.4, { bAnterior, bDepois });
check("Despesa que cresceu (mais negativa) fica negativa com o B depois do A", variacaoDoComparativo(-114801.48, -121862.29, { inicioA: "2026-04-01", inicioB: "2026-07-01" }).diff < 0, null);

// ── Apresentações: período próprio de cada bloco com dados ──
section("Período por bloco nas apresentações");
const pdb = await src("lib/periodoDoBloco.js");
const json = (valor) => JSON.stringify(valor);
const tri = { start: "2026-07-01", end: "2026-09-30" };
check("Bloco sem período próprio usa o filtro da apresentação", json(pdb.periodoDoBloco(null, tri)) === json(tri) && json(pdb.periodoDoBloco({ tipo: "filtro" }, tri)) === json(tri), null);
check(
  "Último mês, no ano, últimos N meses e fixo (relativos ao fim do filtro)",
  json(pdb.periodoDoBloco({ tipo: "ultimoMes" }, tri)) === json({ start: "2026-09-01", end: "2026-09-30" }) &&
    json(pdb.periodoDoBloco({ tipo: "ano" }, tri)) === json({ start: "2026-01-01", end: "2026-09-30" }) &&
    json(pdb.periodoDoBloco({ tipo: "ultimos", meses: 6 }, tri)) === json({ start: "2026-04-01", end: "2026-09-30" }) &&
    json(pdb.periodoDoBloco({ tipo: "ultimos", meses: 12 }, tri)) === json({ start: "2025-10-01", end: "2026-09-30" }) &&
    json(pdb.periodoDoBloco({ tipo: "fixo", inicio: "2026-02", fim: "2026-01" }, tri)) === json({ start: "2026-01-01", end: "2026-02-28" }),
  null
);
const cmpTri = pdb.comparacaoDoBloco("anterior", tri);
const cmpSem = pdb.comparacaoDoBloco("anterior", { start: "2026-04-01", end: "2026-09-30" });
const cmpAno = pdb.comparacaoDoBloco("ano", tri);
const cmpMes = pdb.comparacaoDoBloco("mes", tri);
check(
  "Variação compara com o mesmo tamanho: trimestre × trimestre anterior, semestre × semestre anterior, ano anterior, último mês",
  json(cmpTri.base) === json({ start: "2026-04-01", end: "2026-06-30" }) && cmpTri.rotulo === "vs abr-jun/26" &&
    json(cmpSem.base) === json({ start: "2025-10-01", end: "2026-03-31" }) &&
    json(cmpAno.base) === json({ start: "2025-07-01", end: "2025-09-30" }) &&
    cmpMes.atual.start === "2026-09-01" && cmpMes.base.start === "2026-08-01" && cmpMes.base.end === "2026-08-31",
  { cmpTri, cmpSem, cmpAno, cmpMes }
);
const subiu = pdb.variacaoDoNumero(110, 100, "money");
const caiuPp = pdb.variacaoDoNumero(18, 20, "percent");
check("Variação em % e em p.p.; sem base, sem setinha", subiu.up && subiu.text === "10%" && !caiuPp.up && caiuPp.text === "2 p.p." && pdb.variacaoDoNumero(5, 0, "money") === null, { subiu, caiuPp });
setCompanyState();
Object.assign(state, { isAdmin: true });
const { contextForPeriod: ctxDoPeriodo } = await src("lib/assistant/context.js");
const { widgetDefinition: widgetDef } = await src("lib/presentations.js");
const envTri = { ctx: ctxDoPeriodo(PERIOD.start, PERIOD.end), info: { start: PERIOD.start, end: PERIOD.end } };
const envMarco = pdb.envDoBloco({ kind: "kpi", periodo: { tipo: "ultimoMes" } }, envTri);
const receitaDe = (env) => widgetDef("dre_receita_liquida").value(env.ctx).value;
const receitaMarco = inicio.serieDoItem({ ...company, journal, journalLoaded: true }, "receita", { inicio: "2026-01", fim: "2026-03" })[2]?.valor;
check(
  "Número com período próprio: só março, sem mexer no filtro",
  envMarco.info.start === "2026-03-01" && Math.abs(receitaDe(envMarco) - receitaMarco) < 0.01 && Math.abs(receitaDe(envTri) - expected.receitaLiquida) < 0.01 && state.periodStart === PERIOD.start && pdb.envDoBloco({ kind: "text", periodo: { tipo: "ultimoMes" } }, envTri) === envTri,
  { marco: receitaDe(envMarco), receitaMarco }
);
const ctxJan = ctxDoPeriodo("2026-01-01", "2026-01-31");
const ctxFev = ctxDoPeriodo("2026-02-01", "2026-02-28");
const defReceita = widgetDef("dre_receita_liquida");
const partesReceita = pdb.partesDaComparacao(defReceita, ctxFev, ctxJan);
const totalReceita = defReceita.value(ctxFev).value - defReceita.value(ctxJan).value;
const serieTri = pdb.serieDoNumero(defReceita, envTri.ctx);
check(
  "Comparação: o que mais mudou na receita líquida (receita bruta e deduções) fecha com a diferença; mês a mês do número",
  partesReceita.length === 2 && Math.abs(partesReceita.reduce((soma, parte) => soma + parte.diff, 0) - totalReceita) < 0.01 && serieTri.length === 3 && serieTri[0].mes === "2026-01" && pdb.serieDoNumero(defReceita, ctxJan).length === 1,
  { partesReceita, totalReceita }
);
const mesesEvo = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03"];
check(
  "Evolução: últimos N meses até o fim do período, sem passar do primeiro mês com dado; acumulado soma os meses",
  json(pdb.periodoDaEvolucao(mesesEvo, "2026-03-31", 3)) === json({ start: "2026-01-01", end: "2026-03-31" }) &&
    json(pdb.periodoDaEvolucao(mesesEvo, "2026-03-31", 12)) === json({ start: "2025-11-01", end: "2026-03-31" }) &&
    json(pdb.periodoDaEvolucao(mesesEvo, "2026-03-31", 0)) === json({ start: "2025-11-01", end: "2026-03-31" }) &&
    pdb.acumular([{ valor: 10 }, { valor: -3 }, { valor: 5 }]).map((ponto) => ponto.valor).join() === "10,7,12" &&
    pdb.numeroDeSaldo(widgetDef("dre_receita_liquida")) === false,
  null
);
check("Mesmo período em vários blocos calcula uma vez", pdb.envDoBloco({ kind: "widget", periodo: { tipo: "ultimoMes" } }, envTri).ctx === envMarco.ctx, null);
setCompanyState();

// ── Sessão vencida: o cliente do Supabase renova e repete a chamada ──
section("Sessão vencida");
const { respostaDeTokenVencido } = await src("lib/supabaseClient.js");
check(
  "Reconhece token vencido do banco e dos arquivos; não confunde com outros erros",
  respostaDeTokenVencido(401, '{"code":"PGRST303","message":"JWT expired"}') &&
    respostaDeTokenVencido(400, '{"statusCode":"403","error":"Unauthorized","message":"\\"exp\\" claim timestamp check failed"}') &&
    !respostaDeTokenVencido(401, '{"code":"42501","message":"permission denied"}') &&
    !respostaDeTokenVencido(500, "JWT expired"),
  null
);

// ── Central: uso do portal (lib/uso.js) ──
section("Central");
const uso = await src("lib/uso.js");
check(
  "Nome de cada tela (rotas do app e abas do B.I.)",
  uso.nomeDaTela("/") === "Início" &&
    uso.nomeDaTela("/empresa/demonstrativos") === "Demonstrativos" &&
    uso.nomeDaTela("/empresa/apresentacoes/pr_1") === "Apresentação aberta" &&
    uso.nomeDaTela("/empresa/painel/tab_1", [{ id: "tab_0", name: "Geral", subTabs: [{ id: "tab_1", name: "Receitas" }] }]) === "B.I. · Receitas" &&
    uso.nomeDaTela("/parametros/de-para") === "Parâmetros · De para" &&
    uso.nomeDaTela("/reforma/simulacao/9") === "Reforma Tributária",
  null
);
const eventos = [
  { email: "a@x.com", tipo: "acesso", dispositivo: "celular", criado_em: "2026-10-26T13:00:00Z" },
  { email: "a@x.com", tipo: "tela", tela: "Início", visita: "v1", empresa: "", segundos: 40, criado_em: "2026-10-26T13:01:00Z" },
  { email: "a@x.com", tipo: "tela", tela: "B.I. · Geral", visita: "v2", empresa: "QUAENT", segundos: 300, criado_em: "2026-10-26T13:06:00Z" },
  { email: "a@x.com", tipo: "tela", tela: "B.I. · Geral", visita: "v2", empresa: "QUAENT", segundos: 60, criado_em: "2026-10-26T13:08:00Z" },
  { email: "b@x.com", tipo: "acesso", dispositivo: "computador", criado_em: "2026-10-27T18:00:00Z" },
  { email: "b@x.com", tipo: "tela", tela: "Demonstrativos", visita: "v3", empresa: "CONCENT", segundos: 120, criado_em: "2026-10-27T18:05:00Z" },
  { email: "c@x.com", tipo: "acesso", dispositivo: "computador", criado_em: "2026-09-01T12:00:00Z" },
];
const rUso = uso.resumoDeUso(eventos, { inicio: new Date(2026, 9, 21), fim: new Date(2026, 9, 28) });
check(
  "Resumo da Central: acessos, pessoas, tempo, telas (visita em dois pedaços conta uma vez), pessoas e aparelhos",
  rUso.acessos === 2 && rUso.pessoas === 2 && rUso.segundos === 520 && rUso.porDia.length === 7 &&
    rUso.telas[0].tela === "B.I. · Geral" && rUso.telas[0].segundos === 360 && rUso.telas[0].visitas === 1 &&
    rUso.pessoasLista[0].email === "a@x.com" && rUso.pessoasLista[0].tela === "B.I. · Geral" && rUso.pessoasLista[0].dispositivo === "celular" &&
    rUso.empresas[0].empresa === "QUAENT" && rUso.dispositivos.celular === 1 && rUso.dispositivos.computador === 1 &&
    rUso.horarios.flat().reduce((soma, valor) => soma + valor, 0) === 2,
  rUso
);
const pistas = uso.pistasDeUso(rUso, { naoEntraram: 2 });
check("Pistas pra melhorar: tela com mais tempo, celular e quem não entrou", pistas.some((pista) => pista.tipo === "foco" && pista.texto.includes("B.I. · Geral")) && pistas.some((pista) => pista.tipo === "celular") && pistas.some((pista) => pista.texto.startsWith("2 clientes")), pistas);
check(
  "Duração e 'há quanto tempo'",
  uso.duracao(45) === "45 s" && uso.duracao(720) === "12 min" && uso.duracao(4800) === "1 h 20 min" && uso.duracao(7200) === "2 h" &&
    uso.haQuanto("2026-10-28T10:00:00Z", new Date("2026-10-28T10:30:00Z")) === "há 30 min" && uso.haQuanto("2026-10-27T09:00:00Z", new Date("2026-10-28T10:00:00Z")) === "ontem",
  null
);

// ── Ambientes: oficial × teste (lib/ambiente.js, docs/AMBIENTES.md) ──
section("Ambientes");
const { ambienteDe } = await src("lib/ambiente.js");
check(
  "Banco oficial = oficial; qualquer outro banco = teste; VITE_AMBIENTE manda",
  ambienteDe({ VITE_SUPABASE_URL: "https://ijmkvxtdlthyxpawncbs.supabase.co" }) === "oficial" &&
    ambienteDe({ VITE_SUPABASE_URL: "https://sbpmstnfdojrsfksakhy.supabase.co" }) === "teste" &&
    ambienteDe({ VITE_SUPABASE_URL: "https://ijmkvxtdlthyxpawncbs.supabase.co", VITE_AMBIENTE: "teste" }) === "teste" &&
    ambienteDe({}) === "teste",
  null
);
const { hubLigado, loginNovo } = await src("lib/hub.js");
check("Login novo: vale pra todo mundo, no teste e no oficial", loginNovo() === true, null);
check(
  "Hub novo: vale pra qualquer pessoa logada (cliente, colaborador e dono); sem login, não",
  hubLigado({ userEmail: "IzaiasContac@gmail.com " }) && hubLigado({ userEmail: "cliente@empresa.com" }) && hubLigado({ userEmail: "contac@gmail.com", isAdmin: true }) && !hubLigado({}) && !hubLigado({ userEmail: "" }),
  null
);
check("Login de visualização (tabela visualizadores) sempre tem o hub", hubLigado({ userEmail: "testebi@gmail.com", realIsVisualizador: true }) === true, null);
const modoEquipe = await src("lib/modoEquipe.js");
check(
  "Equipe: o console, os cadastros e o B.I. pedem o modo de edição; o hub e o início, o portal",
  modoEquipe.modoDaRota("/equipe") === "console" &&
    modoEquipe.modoDaRota("/equipe/clientes/grupo/g1") === "console" &&
    modoEquipe.modoDaRota("/parametros/acessos") === "console" &&
    modoEquipe.modoDaRota("/carteira") === "console" &&
    modoEquipe.modoDaRota("/") === "portal" &&
    modoEquipe.modoDaRota("/hub/reforma") === "portal" &&
    modoEquipe.modoDaRota("/empresa/painel/x", "console") === "console" &&
    modoEquipe.modoDaRota("/empresa", "portal") === "console" &&
    modoEquipe.modoDaRota("/equipes", "portal") === "portal" &&
    modoEquipe.modoDaRota("/abrir", "portal") === "console",
  null
);
const antesDosModos = { userEmail: state.userEmail, isAdmin: state.isAdmin, isColaborador: state.isColaborador, realIsAdmin: state.realIsAdmin, realIsColaborador: state.realIsColaborador, visaoCliente: state.visaoCliente, modoEquipe: state.modoEquipe, modulosCliente: state.modulosCliente };
Object.assign(state, { userEmail: "izaiascontac@gmail.com", isAdmin: true, isColaborador: false, realIsAdmin: true, realIsColaborador: false, visaoCliente: false, modoEquipe: null, modulosCliente: null });
modoEquipe.entrarNoModo("portal");
const equipeNoPortal = { isAdmin: state.isAdmin, visaoCliente: state.visaoCliente, modulos: (state.modulosCliente || []).length, modo: state.modoEquipe };
modoEquipe.entrarNoModo("console");
const equipeNoConsole = { isAdmin: state.isAdmin, visaoCliente: state.visaoCliente, modulos: state.modulosCliente, modo: state.modoEquipe };
Object.assign(state, { userEmail: "cliente@empresa.com", isAdmin: false, realIsAdmin: false, visaoCliente: false, modoEquipe: null, modulosCliente: ["orcamento"] });
modoEquipe.entrarNoModo("portal");
const clienteIntacto = !state.visaoCliente && state.modoEquipe === null && state.modulosCliente.join() === "orcamento";
Object.assign(state, antesDosModos);
check(
  "Equipe no portal vê como o cliente (sem edição, todos os módulos); no console volta a editar; cliente nunca muda",
  !equipeNoPortal.isAdmin && equipeNoPortal.visaoCliente && equipeNoPortal.modulos === MODULOS_COMPLEMENTARES.length && equipeNoPortal.modo === "portal" && equipeNoConsole.isAdmin && !equipeNoConsole.visaoCliente && equipeNoConsole.modulos === null && equipeNoConsole.modo === "console" && clienteIntacto,
  { equipeNoPortal, equipeNoConsole, clienteIntacto }
);
const unidades = await src("lib/unidades.js");
const empresasU = [
  { id: "a", name: "Beta" },
  { id: "b", name: "Alfa" },
  { id: "c", name: "Gama" },
  { id: "d", name: "Delta" },
];
const gruposU = [
  { id: "g1", name: "Grupo Z", companyIds: ["a", "b"] },
  { id: "g2", name: "Grupo A", companyIds: ["c", "x"] },
];
const daEquipeU = unidades.unidadesDaCarteira(empresasU, gruposU);
const doClienteU = unidades.unidadesDaCarteira(empresasU, gruposU, { soCompletos: true });
check(
  "Grupo primeiro: grupos com as empresas dentro, empresas sem grupo à parte; cliente só recebe o grupo inteiro",
  daEquipeU.grupos.map((u) => u.id).join() === "g2,g1" &&
    daEquipeU.grupos[1].membros.map((c) => c.id).join() === "a,b" &&
    daEquipeU.avulsas.map((u) => u.id).join() === "d" &&
    doClienteU.grupos.map((u) => u.id).join() === "g1" &&
    doClienteU.avulsas.map((u) => u.id).join() === "d,c",
  { daEquipeU, doClienteU }
);
const gruposCtx = [
  { id: "g1", name: "Um", companyIds: ["a", "b"] },
  { id: "g3", name: "Três", companyIds: ["a", "c"] },
];
const grupoCtx = (aberto, opcoes) => unidades.grupoDoContexto({ groups: gruposCtx, ...aberto }, opcoes)?.id || "";
check(
  "Trocar dentro do grupo: o grupo aberto; numa empresa, o grupo em que ela foi aberta, senão o mais recente, senão o primeiro",
  grupoCtx({ activeGroupId: "g1" }) === "g1" &&
    grupoCtx({ activeCompanyId: "a" }, { lembrado: "g3" }) === "g3" &&
    grupoCtx({ activeCompanyId: "a" }, { recentes: [{ tipo: "empresa", id: "a" }, { tipo: "grupo", id: "g3" }] }) === "g3" &&
    grupoCtx({ activeCompanyId: "a" }) === "g1" &&
    grupoCtx({ activeCompanyId: "d" }) === "" &&
    grupoCtx({ activeCompanyId: "b" }, { visiveis: [gruposCtx[1]] }) === "",
  null
);
Object.assign(state, { userEmail: "izaiascontac@gmail.com", isAdmin: true, isColaborador: false, realIsAdmin: true, realIsColaborador: false, visaoCliente: false, modoEquipe: null, modulosCliente: null, pessoaVista: null });
modoEquipe.entrarNoModo("portal", { pessoa: { email: "ana@cliente.com", nome: "Ana", modulos: ["orcamento"], empresas: [], grupos: ["g1"] } });
const comoAna = { modulos: (state.modulosCliente || []).join(), pessoa: state.pessoaVista?.email, admin: state.isAdmin };
modoEquipe.entrarNoModo("portal");
const continuaAna = state.pessoaVista?.email === "ana@cliente.com";
modoEquipe.entrarNoModo("console");
const saiuDaAna = state.pessoaVista === null && state.isAdmin;
Object.assign(state, antesDosModos, { pessoaVista: null });
const escopoAna = unidades.escopoDaPessoa({ empresas: ["d"], grupos: ["g1"] }, empresasU, gruposU);
check(
  "Ver como uma pessoa: módulos da ficha dela, só o que ela tem (grupo + empresas do grupo + as diretas); o console sai disso",
  comoAna.modulos === "orcamento" && comoAna.pessoa === "ana@cliente.com" && !comoAna.admin && continuaAna && saiuDaAna && escopoAna.companies.map((c) => c.id).join() === "a,b,d" && escopoAna.groups.map((g) => g.id).join() === "g1" && unidades.escopoDaPessoa(null, empresasU, gruposU).companies.length === 4,
  { comoAna, continuaAna, saiuDaAna, escopoAna }
);
const { ferramentasDaTela } = await src("lib/modulos.js");
const antesDasFerramentas = { modoEquipe: state.modoEquipe, pessoaVista: state.pessoaVista, isAdmin: state.isAdmin, isColaborador: state.isColaborador, modulosCliente: state.modulosCliente, groups: state.groups, activeGroupId: state.activeGroupId, activeCompanyId: state.activeCompanyId };
Object.assign(state, { modoEquipe: "portal", pessoaVista: null, isAdmin: false, isColaborador: false, modulosCliente: ["orcamento", "carga-tributaria", "analise-desempenho", "entradas-saidas"], groups: [{ id: "gx", name: "G", companyIds: [], visibilidade: { modulos: ["orcamento"] } }], activeGroupId: "gx", activeCompanyId: "" });
const daEquipeNoPortal = ferramentasDaTela(state).map((f) => `${f.id}:${f.doCliente}`).join();
Object.assign(state, { modoEquipe: null });
const doClienteDeVerdade = ferramentasDaTela(state).map((f) => f.id).join();
Object.assign(state, antesDasFerramentas);
check(
  "Ferramentas: a equipe no portal vê as 4 (marcando o que o cliente vê); o cliente, só as liberadas",
  daEquipeNoPortal === "orcamento:true,carga-tributaria:false,analise-desempenho:false,entradas-saidas:false" && doClienteDeVerdade === "orcamento",
  { daEquipeNoPortal, doClienteDeVerdade }
);
const historico = await src("lib/historico.js");
check(
  "Histórico do console: frase de quem mudou o quê",
  historico.descreverAlteracao({ key: "portalGerencial.company.emp_a", motivo: "alteracao" }, () => "ALFA").startsWith("alterou o cadastro de ALFA") &&
    historico.descreverAlteracao({ key: "portalGerencial.groups.v1", motivo: "restauracao" }, () => "") === "restaurou uma versão anterior dos grupos" &&
    historico.descreverAlteracao({ key: "portalGerencial.company.emp_a", motivo: "restauracao" }, () => "ALFA") === "restaurou uma versão anterior do cadastro de ALFA",
  null
);
const { ocultoNaConfiguracao } = await src("lib/visibilidade.js");
const { nomeCurto } = await src("equipe/useSaude.js");
check(
  "Ficha do console: aba oculta pro cliente segue a configuração (marcados/ocultos/nada); nome curto sem o LTDA",
  !ocultoNaConfiguracao(null, "bi:tab:x") &&
    ocultoNaConfiguracao({ modo: "marcados", visiveis: ["bi:tab:y"] }, "bi:tab:x") &&
    !ocultoNaConfiguracao({ modo: "marcados", visiveis: ["bi:tab:x"] }, "bi:tab:x") &&
    ocultoNaConfiguracao({ ocultos: ["bi:tab:x"] }, "bi:tab:x") &&
    nomeCurto({ name: "COMERCIAL ALFA LTDA" }) === "COMERCIAL ALFA" &&
    nomeCurto({ name: "SERVIÇOS BETA ME" }) === "SERVIÇOS BETA" &&
    nomeCurto({ name: "CONCENT SISTEMAS LTDA (2025)" }) === "CONCENT SISTEMAS (2025)" &&
    nomeCurto({ name: "QUAENT LTDA (2025)" }) === "QUAENT (2025)",
  null
);
const { baseDeTeste } = await import(pathToFileURL(path.join(ROOT, "scripts/gerar-base-de-teste.mjs")).href);
const base = baseDeTeste();
const fechaPartidas = base.companies.every((empresa) => Math.abs(empresa.journal.reduce((soma, entry) => soma + entry.debito - entry.credito, 0)) < 0.05);
check(
  "Base do site de teste: 3 empresas fictícias de jan a set, partidas dobradas fechando, e o grupo",
  base.companies.length === 3 && fechaPartidas && base.companies.every((empresa) => empresa.journalLoaded && empresa.fechadoAte === "2026-09" && empresa.journal.some((entry) => entry.data.startsWith("2026-09"))) && base.groups[0].companyIds.length === 3,
  null
);

const robo = await import(pathToFileURL(path.join(ROOT, "scripts/copiar-oficial-para-teste.mjs")).href);
const recusa = (oficial, teste) => {
  try {
    robo.conferirEnderecos(oficial, teste);
    return false;
  } catch {
    return true;
  }
};
const lotesCopia = robo.emLotes([{ a: "x".repeat(60) }, { a: "y".repeat(60) }, { a: "z".repeat(300) }, { a: "w" }], 150);
const sqlCopia = fs.readFileSync(path.join(ROOT, "supabase/teste/copia_do_oficial.sql"), "utf8");
const tabelasSql = (sqlCopia.match(/select array\[([\s\S]*?)\]::text\[\]/) || [])[1]?.match(/'([a-z_]+)'/g)?.map((nome) => nome.slice(1, -1)) || [];
check(
  "Cópia do oficial pro teste: nunca grava no oficial, lotes por tamanho, mesmas tabelas no robô e no banco",
  recusa("https://sbpmstnfdojrsfksakhy.supabase.co", "https://ijmkvxtdlthyxpawncbs.supabase.co") &&
    recusa("https://ijmkvxtdlthyxpawncbs.supabase.co", "https://ijmkvxtdlthyxpawncbs.supabase.co") &&
    !recusa("https://ijmkvxtdlthyxpawncbs.supabase.co", "https://sbpmstnfdojrsfksakhy.supabase.co") &&
    lotesCopia.map((lote) => lote.length).join() === "2,1,1" &&
    tabelasSql.join() === robo.TABELAS.map(([tabela]) => tabela).join(),
  { lotes: lotesCopia.map((lote) => lote.length), tabelasSql }
);
// Banco de mentira: página com mais de 3 linhas estoura o tempo da API.
const linhasFalsas = Array.from({ length: 10 }, (_, i) => ({ id: i }));
const paginasPedidas = [];
const bancoFalso = (resposta) => ({
  from: () => {
    const consulta = { select: () => consulta, order: () => consulta, range: async (de, ate) => resposta(de, ate) };
    return consulta;
  },
});
const lento = bancoFalso((de, ate) => {
  paginasPedidas.push(ate - de + 1);
  return ate - de + 1 > 3 ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } : { data: linhasFalsas.slice(de, ate + 1), error: null, status: 200 };
});
const lidas = [];
for await (const pagina of robo.lerEmPaginas(lento, "t", "id", 8)) lidas.push(...pagina);
let chaveRuim = "";
try {
  for await (const pagina of robo.lerEmPaginas(bancoFalso(() => ({ data: null, error: { message: "Invalid API key" }, status: 401 })), "t", "id")) lidas.push(pagina);
} catch (error) {
  chaveRuim = error.message;
}
const versaoSql = Number((sqlCopia.match(/versao_da_copia\(\)[\s\S]*?select (\d+)/) || [])[1]);
check(
  "Cópia: página pesada demais é pedida de novo pela metade; chave errada avisa o segredo; SQL do teste sem delete e na versão do robô",
  lidas.map((linha) => linha.id).join() === "0,1,2,3,4,5,6,7,8,9" &&
    paginasPedidas.join() === "8,4,2,2,2,2,2,2" &&
    /OFICIAL_SUPABASE_SERVICE_KEY/.test(chaveRuim) &&
    !/delete from/i.test(sqlCopia) &&
    /alter role service_role set statement_timeout/.test(sqlCopia) &&
    versaoSql === robo.VERSAO_DA_COPIA,
  { paginasPedidas, chaveRuim, versaoSql }
);

// ── Hub: Conteúdos (lib/conteudos.js) e Reforma informativa (lib/reformaInformativa.js) ──
section("Hub: Conteúdos e Reforma");
const conteudos = await src("lib/conteudos.js");
const { AREAS_DO_HUB } = await src("lib/hub.js");
const slugs = conteudos.CONTEUDOS.map((c) => c.slug);
const semRelacionado = conteudos.CONTEUDOS.flatMap((c) => c.relacionados.filter((s) => s === c.slug || !slugs.includes(s)).map((s) => `${c.slug}→${s}`));
const incompletos = conteudos.CONTEUDOS.filter((c) => {
  const ids = c.secoes.map((s) => s.id);
  return (
    !c.titulo.includes(c.italico) ||
    !c.intro ||
    !c.resumo ||
    !c.noBi ||
    !c.comoLer?.bons?.length ||
    !c.comoLer?.alertas?.length ||
    !c.comoLer?.depende ||
    !conteudos.CATEGORIAS_DE_CONTEUDO.includes(c.categoria) ||
    c.secoes.some((s) => !s.id || !s.titulo) ||
    new Set(ids).size !== ids.length ||
    ids.includes("como-ler")
  );
}).map((c) => c.slug);
const buracoNoTexto = /undefined|null|NaN/.test(JSON.stringify(conteudos.CONTEUDOS));
check(
  "Conteúdos: endereços únicos, título com a palavra em itálico, seções e como ler completos, relacionados que existem, glossário encaixado sem buraco",
  new Set(slugs).size === slugs.length &&
    semRelacionado.length === 0 &&
    incompletos.length === 0 &&
    !buracoNoTexto &&
    conteudos.conteudoPorSlug("como-ler-a-dre")?.titulo === "Como ler a DRE" &&
    conteudos.conteudoPorSlug("nao-existe") === null &&
    conteudos.CONTEUDOS.every((c) => conteudos.tempoDeLeitura(c) >= 2) &&
    AREAS_DO_HUB.find((area) => area.id === "conteudos")?.pronta === true,
  { semRelacionado, incompletos, buracoNoTexto }
);
const reformaHub = await src("lib/reformaInformativa.js");
const memoria = () => {
  const dados = new Map();
  return { getItem: (chave) => dados.get(chave) ?? null, setItem: (chave, valor) => dados.set(chave, String(valor)) };
};
const guardado = memoria();
reformaHub.gravarFeitos(["notas", "preco"], guardado);
const bloqueado = {
  getItem: () => {
    throw new Error("bloqueado");
  },
  setItem: () => {
    throw new Error("bloqueado");
  },
};
let gravouSemQuebrar = true;
try {
  reformaHub.gravarFeitos(["notas"], bloqueado);
} catch {
  gravouSemQuebrar = false;
}
const estragado = memoria();
estragado.setItem("athosbi.hub.reforma.feitos.v1", "{não é json");
const antigo = memoria();
antigo.setItem("athosbi.hub.reforma.feitos.v1", JSON.stringify(["notas", "item-que-saiu"]));
const anosDaReforma = reformaHub.ANOS_DA_REFORMA;
check(
  "Reforma no hub: calendário de 2026 a 2033 (ICMS/ISS de 100% a 60% e extintos em 2033); a lista do que fazer lembra no navegador e não quebra sem armazenamento",
  anosDaReforma.map((a) => a.ano).join() === "2026,2027,2028,2029,2030,2031,2032,2033" &&
    anosDaReforma.map((a) => a.icmsIss).join() === "100,100,100,90,80,70,60,0" &&
    reformaHub.lerFeitos(guardado).join() === "notas,preco" &&
    reformaHub.lerFeitos(bloqueado).length === 0 &&
    gravouSemQuebrar &&
    reformaHub.lerFeitos(estragado).length === 0 &&
    reformaHub.lerFeitos(antigo).join() === "notas" &&
    new Set(reformaHub.O_QUE_FAZER_AGORA.map((item) => item.id)).size === reformaHub.O_QUE_FAZER_AGORA.length &&
    reformaHub.FONTES_OFICIAIS.every((fonte) => /^https:\/\/www\.(planalto\.)?gov\.br\//.test(fonte.url)),
  null
);

// Downloads (lib/exportVisual.js): o texto da tela vira número de verdade no
// Excel, o "R$" sai das células do PDF e o cabeçalho não repete o relatório.
const exportVisual = await src("lib/exportVisual.js");
const lido = (texto) => exportVisual.lerValor(texto);
check(
  "Downloads: valores da tela viram números (moeda, negativo, %, milhar) e o resto fica texto",
  lido("R$\u00a01.234,56").valor === 1234.56 &&
    lido("-R$\u00a01.234.567,89").valor === -1234567.89 &&
    Math.abs(lido("12,5%").valor - 0.125) < 1e-9 &&
    lido("-3,0%").valor === -0.03 &&
    lido("1.234").valor === 1234 &&
    lido("-").tipo === "vazio" &&
    lido("OK").tipo === "texto" &&
    lido("1.1.01").tipo === "texto" &&
    lido("R$ 10,00 (5,0%)").tipo === "texto",
  null
);
check(
  "Downloads: PDF sem o \"R$\" nas células, negativo e zero reconhecidos, cabeçalho sem repetir o relatório",
  exportVisual.semMoeda("-R$\u00a01.234,56") === "-1.234,56" &&
    exportVisual.ehNegativo("-R$ 10,00") &&
    !exportVisual.ehNegativo("R$ 10,00") &&
    exportVisual.ehZero("-") &&
    exportVisual.tituloDoRelatorio("DRE") === "Demonstração do Resultado" &&
    exportVisual.partesDaMeta("CNPJ 1 | DRE | 01/01/2026 – 30/09/2026 | Analítico", "DRE").join("|") === "CNPJ 1|01/01/2026 – 30/09/2026|Analítico",
  null
);
const usadas = new Set();
check(
  "Downloads: nome de aba do Excel válido e sem repetir",
  exportVisual.nomeDaAba("A/B: C*D", usadas) === "A B  C D" && exportVisual.nomeDaAba("X".repeat(40), usadas).length === 31 && exportVisual.nomeDaAba("X".repeat(40), usadas).endsWith(" 2"),
  null
);

// Console: a Visão geral só com as empresas de quem está logado; o B.I. abre em outra aba (/abrir).
check(
  "Console: as empresas de um responsável (e-mail sem diferença de maiúsculas), nenhuma sem e-mail",
  unidades.empresasDoResponsavel([{ id: "a", responsaveis: ["Ana@Athos.com"] }, { id: "b", responsaveis: ["bia@athos.com"] }, { id: "c" }], " ana@athos.com").map((c) => c.id).join() === "a" &&
    unidades.empresasDoResponsavel([{ id: "a", responsaveis: ["ana@athos.com"] }], "").length === 0,
  null
);
const abertura = await src("lib/abrirEmOutraAba.js");
const urlGrupo = abertura.enderecoDeAbertura({ tipo: "grupo", id: "g1" }, { destino: "/empresa/personalizar" });
const urlPessoa = abertura.enderecoDeAbertura({ tipo: "empresa", id: "e1" }, { pessoa: { email: "cliente@empresa.com", empresas: ["e1"], grupos: [] } });
const pedidoGrupo = abertura.lerAbertura(urlGrupo.split("?")[1]);
const pedidoPessoa = abertura.lerAbertura(urlPessoa.split("?")[1]);
const pedidoRepetido = abertura.lerAbertura(urlPessoa.split("?")[1]);
const pedidoTorto = abertura.lerAbertura("?tipo=empresa&id=e2&destino=https://fora.com&modo=x");
check(
  "Console › outra aba: o endereço leva grupo/empresa, destino e modo; o \"ver como\" uma pessoa vai fora do endereço e vale uma vez só; destino de fora vira o painel",
  urlGrupo.startsWith("/abrir?") &&
    pedidoGrupo.tipo === "grupo" && pedidoGrupo.id === "g1" && pedidoGrupo.destino === "/empresa/personalizar" && pedidoGrupo.modo === "console" && pedidoGrupo.pessoa === null &&
    !urlPessoa.includes("cliente") && pedidoPessoa.modo === "portal" && pedidoPessoa.pessoa?.email === "cliente@empresa.com" &&
    pedidoRepetido.pessoa === null &&
    pedidoTorto.destino === "/empresa" && pedidoTorto.modo === "console" &&
    abertura.lerAbertura("?tipo=grupo") === null &&
    abertura.destinoValido("/empresa/de-para") === "/empresa/de-para" && abertura.destinoValido("/empresa/../parametros") === "/empresa",
  { urlGrupo, urlPessoa, pedidoGrupo, pedidoPessoa, pedidoTorto }
);

// Senha nova (recuperação e convite, lib/senha.js): força, regras e as mensagens do Supabase em português.
const senhaLib = await src("lib/senha.js");
check(
  "Senha nova: força, regras (mínimo de 6, pelo menos 1 número, iguais) e mensagens do Supabase traduzidas",
  senhaLib.forcaDaSenha("").nivel === 0 &&
    senhaLib.forcaDaSenha("abc").nivel === 1 &&
    senhaLib.forcaDaSenha("athos2026").nivel === 2 &&
    senhaLib.forcaDaSenha("Athos-Hub-2026!").nivel === 3 &&
    senhaLib.senhaPronta("abc123", "abc123") &&
    !senhaLib.senhaPronta("abcdefgh", "abcdefgh") &&
    !senhaLib.senhaPronta("ab12", "ab12") &&
    !senhaLib.senhaPronta("athos2026", "athos2027") &&
    senhaLib.regrasDaSenha("athos2026", "athos2026").every((regra) => regra.ok) &&
    /espere um minuto/.test(senhaLib.mensagemDoErroDeSenha({ status: 429, message: "For security purposes, you can only request this after 42 seconds." })) &&
    /diferente da anterior/.test(senhaLib.mensagemDoErroDeSenha({ message: "New password should be different from the old password." })) &&
    /não vale mais/.test(senhaLib.mensagemDoErroDeSenha({ message: "Email link is invalid or has expired" })) &&
    /e-mail/.test(senhaLib.mensagemDoErroDeSenha({ message: "Email address \"x\" is invalid" })) &&
    /não vale mais/.test(senhaLib.mensagemDoErroDeSenha({ message: "Token has expired or is invalid" })),
  null
);

section("Cadastro pelo código da Domínio");
const domEmp = await src("lib/dominioEmpresas.js");
const listaDominio = [
  { codigo: "1", nome: "TERMOPLEX TECNOLOGIA DA INFORMACAO LTDA", cnpj: "13240423000120", cidade: "", uf: "PR", situacao: "A" },
  { codigo: "2", nome: "D.MARCAL - SERVICOS AUTOMOTIVOS LTDA.", cnpj: "04294715000155", cidade: "LONDRINA", uf: "PR", situacao: "A" },
  { codigo: "3", nome: "SANTOS & PERES PECAS E SERV AUTOMOTIVOS LTDA", cnpj: "08629914000128", cidade: "LONDRINA", uf: "PR", situacao: "I" },
  { codigo: "120", nome: "ANJOS CATUAI COLCHOES E SOFAS LTDA", cnpj: "31923481000130", cidade: "LONDRINA", uf: "PR", situacao: "A" },
  { codigo: "1205", nome: "ANJOS CATUAI COLCHOES E SOFAS LTDA", cnpj: "31923481000211", cidade: "LONDRINA", uf: "PR", situacao: "I" },
  { codigo: "305", nome: "MICROMEDICAL IMPLANTES", cnpj: "", cidade: "SAO PAULO", uf: "SP", situacao: "A" },
];
check("código com zeros à esquerda acha a empresa (0002 → 2)", domEmp.acharPorCodigo(listaDominio, "0002")?.nome.startsWith("D.MARCAL"), domEmp.acharPorCodigo(listaDominio, "0002"));
check("código inexistente não acha ninguém", domEmp.acharPorCodigo(listaDominio, "999") === null && domEmp.acharPorCodigo(listaDominio, "") === null, null);
check("CNPJ acha só quem tem aquele CNPJ", domEmp.acharPorCnpj(listaDominio, "31.923.481/0001-30").length === 1 && domEmp.acharPorCnpj(listaDominio, "123").length === 0, null);
check("sugestão por código: o exato vem antes dos que só começam com ele", domEmp.sugerirEmpresas(listaDominio, "120").map((e) => e.codigo).join(",") === "120,1205", domEmp.sugerirEmpresas(listaDominio, "120"));
check("sugestão por nome ignora acento e caixa, ativas antes das inativas", domEmp.sugerirEmpresas(listaDominio, "catuaí").map((e) => e.codigo).join(",") === "120,1205", domEmp.sugerirEmpresas(listaDominio, "catuaí"));
check("sugestão por parte do CNPJ (a partir de 4 dígitos)", domEmp.sugerirEmpresas(listaDominio, "13240423")[0]?.codigo === "1", domEmp.sugerirEmpresas(listaDominio, "13240423"));
check("sem texto, sem sugestão", domEmp.sugerirEmpresas(listaDominio, "  ").length === 0, null);
check("conferência: código e CNPJ batem", domEmp.conferirComDominio(listaDominio, { codigo: "120", cnpj: "31.923.481/0001-30" }).tipo === "ok", null);
check("conferência: CNPJ ainda não digitado não é erro", domEmp.conferirComDominio(listaDominio, { codigo: "120", cnpj: "" }).tipo === "ok", null);
check("conferência: mesmo código com outro CNPJ avisa (a Central recusaria)", domEmp.conferirComDominio(listaDominio, { codigo: "001", cnpj: "22.579.911/0001-58" }).tipo === "cnpj-diferente", domEmp.conferirComDominio(listaDominio, { codigo: "001", cnpj: "22579911000158" }));
check("conferência: código que a Domínio não tem", domEmp.conferirComDominio(listaDominio, { codigo: "9999", cnpj: "" }).tipo === "codigo-inexistente", null);
check("conferência: sem lista ainda / sem código", domEmp.conferirComDominio([], { codigo: "1", cnpj: "" }).tipo === "sem-lista" && domEmp.conferirComDominio(listaDominio, { codigo: " ", cnpj: "" }).tipo === "vazio", null);
const jaNoPortal = [{ id: "a", codigo: "0120", cnpj: "31.923.481/0001-30" }, { id: "b", codigo: "305", cnpj: "" }];
check("duplicado no portal: mesmo código (com zeros) ou mesmo CNPJ, fora a empresa que está sendo editada", domEmp.jaCadastradas(jaNoPortal, { codigo: "120", cnpj: "", idAtual: "x" }).length === 1 && domEmp.jaCadastradas(jaNoPortal, { codigo: "120", cnpj: "", idAtual: "a" }).length === 0 && domEmp.jaCadastradas(jaNoPortal, { codigo: "", cnpj: "31923481000130", idAtual: "x" }).length === 1, null);

section("Acesso dos clientes: módulos que valem pra empresa/grupo");
const modAcesso = await src("lib/modulos.js");
const empresasAcesso = [{ id: "a", codigo: "0120" }, { id: "b", codigo: "351" }];
const idsDe = (alvo, grupo) => modAcesso.modulosAplicaveisAoAlvo(alvo, grupo, empresasAcesso).map((m) => m.id);
check("empresa do Gestão Click (120) vê o DRE Gerencial entre os módulos", idsDe({ id: "a" }, false).includes("dre-gerencial"), idsDe({ id: "a" }, false));
check("empresa fora do Gestão Click não tem o DRE Gerencial pra configurar", !idsDe({ id: "b" }, false).includes("dre-gerencial"), idsDe({ id: "b" }, false));
check("grupo com uma empresa do Gestão Click também tem", idsDe({ companyIds: ["a", "b"] }, true).includes("dre-gerencial") && !idsDe({ companyIds: ["b"] }, true).includes("dre-gerencial"), null);

section("Visibilidade: empresa herda a do grupo");
const visib = await src("lib/visibilidade.js");
const gruposVis = [
  { id: "g1", companyIds: ["e1", "e2"], updatedAt: "2026-11-01T10:00:00Z", visibilidade: { modo: "marcados", visiveis: ["bi:tab:a"], modulos: [] } },
  { id: "g2", companyIds: ["e1"], updatedAt: "2026-11-10T10:00:00Z", visibilidade: { modo: "marcados", visiveis: ["bi:tab:b"] } },
  { id: "g3", companyIds: ["e3"], visibilidade: null },
];
check("empresa sem configuração herda a do grupo configurado", visib.configHerdada({ id: "e2" }, gruposVis)?.grupo.id === "g1", visib.configHerdada({ id: "e2" }, gruposVis));
check("em mais de um grupo configurado vale o mais recente", visib.configHerdada({ id: "e1" }, gruposVis)?.grupo.id === "g2" && visib.configHerdada({ id: "e1" }, gruposVis)?.varios === true, null);
check("empresa com configuração própria não herda", visib.configHerdada({ id: "e2", visibilidade: { modo: "marcados", visiveis: [] } }, gruposVis) === null && visib.configHerdada({ id: "e2", visibilidade: { modulos: [] } }, gruposVis) === null, null);
check("grupo sem configuração, ou empresa sem grupo, não herda nada", visib.configHerdada({ id: "e3" }, gruposVis) === null && visib.configHerdada({ id: "x" }, gruposVis) === null, null);

section("Entradas x Saídas: acumuladores do consolidado");
const nfs = await src("lib/notasFiscais.js");
const brutosNf = {
  a: [{ ano: 2026, dados: { linhas: [{ m: "2026-01", t: "E", a: 1040, n: "AQUI. SERV. C/ TODAS RET. A PRAZO", notas: 2, vcon: 100, vprod: 100, itens: 2 }] } }],
  b: [{ ano: 2026, dados: { linhas: [{ m: "2026-01", t: "E", a: 2040, n: "Aqui. Serv. c/ todas ret. a prazo", notas: 3, vcon: 50, vprod: 50, itens: 3 }] } }],
};
const rNf = nfs.montarEntradasSaidas({ membros: [{ id: "a" }, { id: "b" }], brutos: brutosNf, ano: 2026, mesDe: 1, mesAte: 12, ehGrupo: true });
const linhaNf = rNf.linhas.E[0];
check("consolidado junta acumuladores de mesmo nome e lembra de qual empresa/código vem cada um", rNf.linhas.E.length === 1 && [...linhaNf.porEmpresa.a].join() === "1040" && [...linhaNf.porEmpresa.b].join() === "2040", linhaNf);
const rNf2 = nfs.montarEntradasSaidas({ membros: [{ id: "a", notasConfig: { flags: { E: { 1040: true } } } }, { id: "b" }], brutos: brutosNf, ano: 2026, mesDe: 1, mesAte: 12, ehGrupo: true });
check("escolha marcada só numa empresa vira 'parcial' e só ela entra na conta", rNf2.linhas.E[0].conta === "parcial" && rNf2.totais.E.v === 100, rNf2.totais.E);

section("Equipe vê tudo (inclusive no portal do hub)");
const portalEquipe = { isAdmin: false, isColaborador: false, realIsAdmin: true, realIsColaborador: false, modoEquipe: "portal", pessoaVista: null, clienteSimulado: false };
check("equipe no portal do hub vê tudo", visib.equipeVeTudo(portalEquipe) === true, null);
check("equipe simulando o cliente ou vendo como uma pessoa NÃO vê tudo", visib.equipeVeTudo({ ...portalEquipe, clienteSimulado: true }) === false && visib.equipeVeTudo({ ...portalEquipe, pessoaVista: { email: "a@b" } }) === false, null);
check("cliente de verdade nunca vê tudo; admin no console vê", visib.equipeVeTudo({ isAdmin: false, isColaborador: false, realIsAdmin: false, realIsColaborador: false, modoEquipe: null }) === false && visib.equipeVeTudo({ isAdmin: true }) === true, null);

section("Buscar lançamento");
const bl = await src("lib/buscaLancamentos.js");
const razaoBusca = [
  { data: "2026-01-10", historico: "Pagamento ALUGUEL janeiro", classificacao: "2.1.1", descricao_conta: "Aluguéis a pagar", debito: 1234.56, credito: 0 },
  { data: "2026-02-05", historico: "Recebimento cliente X", classificacao: "1.1.1", descricao_conta: "Caixa", debito: 0, credito: 1234.56 },
  { data: "2026-03-01", historico: "Compra de material", classificacao: "3.1.1", descricao_conta: "Material", debito: 15000, credito: 0 },
];
const indiceBusca = razaoBusca.map((entry) => ({ entry, h: bl.normalizarBusca(entry.historico), c: bl.normalizarBusca(`${entry.classificacao} ${entry.descricao_conta}`) }));
const acha = (f) => bl.buscarLancamentos(indiceBusca, f).resultado.lista.length;
check("valor exato com vírgula e ponto de milhar acha os dois lados (débito e crédito)", acha({ valor: "1.234,56" }) === 2 && acha({ valor: "1234.56" }) === 2, null);
check("valor exato respeita o lado escolhido", acha({ valor: "1234,56", lado: "debito" }) === 1 && acha({ valor: "1234,56", lado: "credito" }) === 1, null);
check("faixa de valor (a, hífen e ..)", acha({ valor: "1000 a 2000" }) === 2 && acha({ valor: "10000-20000" }) === 1 && acha({ valor: "14000..16000" }) === 1, null);
check("histórico: várias palavras, sem acento nem caixa", acha({ historico: "aluguel JANEIRO" }) === 1 && acha({ historico: "cliente aluguel" }) === 0, null);
check("conta (nome ou código) e período", acha({ conta: "alugueis" }) === 1 && acha({ conta: "1.1.1" }) === 1 && acha({ de: "2026-02-01", ate: "2026-02-28" }) === 1, null);
check("sem filtro não despeja o razão; valor ilegível avisa", acha({}) === 0 && bl.buscarLancamentos(indiceBusca, { valor: "abc" }).valorInvalido === true, null);

section("Perfis de acesso por pessoa");
const vPerfis = {
  modo: "marcados", visiveis: ["bi:tab:a"], modulos: ["orcamento"], areasOcultas: [],
  perfis: [{ id: "p1", nome: "Financeiro", visiveis: ["bi:tab:b"], modulos: [], areasOcultas: ["conteudos"] }],
  perfilPorPessoa: { "ana@cliente.com": "p1", "sumiu@cliente.com": "p9" },
};
check("pessoa com perfil recebe a configuração do perfil", visib.configDaPessoa(vPerfis, "Ana@Cliente.com").visiveis[0] === "bi:tab:b" && visib.configDaPessoa(vPerfis, "ana@cliente.com").areasOcultas[0] === "conteudos", visib.configDaPessoa(vPerfis, "ana@cliente.com"));
check("pessoa sem perfil, ou com perfil que não existe mais, fica no padrão", visib.configDaPessoa(vPerfis, "joao@cliente.com") === vPerfis && visib.configDaPessoa(vPerfis, "sumiu@cliente.com") === vPerfis && visib.configDaPessoa(null, "a@b") === null, null);
check("só perfis já conta como configuração (a empresa não herda do grupo por cima)", visib.temConfiguracao({ perfis: [{ id: "p1" }] }) === true && visib.temConfiguracao({ perfis: [] }) === false, null);

section("Tipos de acesso: modelos pré-preenchidos");
const tipos = await src("lib/tiposDeAcesso.js");
const abasModelo = [
  { id: "t1", name: "Resumo" }, { id: "t2", name: "Demonstrativos" }, { id: "t3", name: "Indicadores" }, { id: "t4", name: "Gráficos" }, { id: "t5", name: "Outra coisa" },
];
const chavesModelo = ["bi:tab:t1", "bi:tab:t2", "bi:sub:t2:s1", "bi:w:t2:s1:dre", "bi:tab:t3", "bi:tab:t4", "bi:tab:t5", "bi:w:t5:_:x", "es:kpis"];
const ctxModelo = { abas: abasModelo, chaves: chavesModelo, modulosAplicaveis: ["orcamento", "entradas-saidas", "analise-desempenho"], blocos: ["es:kpis"] };
const fin = tipos.conjuntosDoModelo("financeiro", ctxModelo);
check("Financeiro leva demonstrativos (com subabas e itens), indicadores e resumo, e não a aba que não combina", fin.visiveis.has("bi:tab:t2") && fin.visiveis.has("bi:sub:t2:s1") && fin.visiveis.has("bi:w:t2:s1:dre") && fin.visiveis.has("bi:tab:t3") && !fin.visiveis.has("bi:tab:t5"), [...fin.visiveis]);
check("módulos do modelo só os que a empresa tem; entradas x saídas traz os blocos", fin.modulos.has("entradas-saidas") && !fin.modulos.has("carga-tributaria") && fin.visiveis.has("es:kpis"), [...fin.modulos]);
const mkt = tipos.conjuntosDoModelo("marketing", ctxModelo);
check("Marketing: resumo e gráficos, sem demonstrativos", mkt.visiveis.has("bi:tab:t1") && mkt.visiveis.has("bi:tab:t4") && !mkt.visiveis.has("bi:tab:t2") && !mkt.modulos.has("entradas-saidas"), [...mkt.visiveis]);
check("empresa sem nenhuma aba que combine: o modelo libera todas (não nasce vazio)", tipos.conjuntosDoModelo("marketing", { ...ctxModelo, abas: [{ id: "t5", name: "Outra coisa" }] }).visiveis.has("bi:tab:t5"), null);

section("Novo acesso: tipo de acesso por empresa");
const empresaTipo = { id: "e1", codigo: "10", visibilidade: { modo: "marcados", visiveis: ["bi:tab:t1"], modulos: [] }, dashboardTabs: [{ id: "t1", name: "Resumo", widgets: [] }, { id: "t2", name: "Demonstrativos", widgets: [] }] };
const novaVis = tipos.visibilidadeComTipo({ item: empresaTipo, ehGrupo: false, email: "Ana@x.com", tipoId: "financeiro", companies: [empresaTipo], groups: [] });
check("dar um modelo à pessoa cria o tipo pré-preenchido e mantém o padrão da empresa", novaVis.perfis?.[0]?.id === "financeiro" && novaVis.perfis[0].visiveis.includes("bi:tab:t2") && novaVis.perfilPorPessoa["ana@x.com"] === "financeiro" && novaVis.visiveis[0] === "bi:tab:t1", novaVis);
check("tipoAtual lê o tipo da pessoa; voltar ao padrão tira só a pessoa do tipo", tipos.tipoAtual({ visibilidade: novaVis }, false, "ana@x.com", []) === "financeiro" && tipos.visibilidadeComTipo({ item: { ...empresaTipo, visibilidade: novaVis }, ehGrupo: false, email: "ana@x.com", tipoId: "", companies: [], groups: [] }).perfilPorPessoa["ana@x.com"] === undefined, null);
const herdeira = { id: "e2", codigo: "11", dashboardTabs: [{ id: "t1", name: "Resumo", widgets: [] }] };
const grupoHerdado = { id: "g1", companyIds: ["e2"], visibilidade: { modo: "marcados", visiveis: ["bi:tab:t1"], modulos: [] } };
const volHerdeira = tipos.visibilidadeComTipo({ item: herdeira, ehGrupo: false, email: "b@x.com", tipoId: "comercial", companies: [herdeira], groups: [grupoHerdado] });
check("empresa que herdava do grupo leva a cópia do padrão do grupo junto com o tipo (não perde a herança)", volHerdeira.modo === "marcados" && volHerdeira.visiveis[0] === "bi:tab:t1" && volHerdeira.perfilPorPessoa["b@x.com"] === "comercial", volHerdeira);

section("Revisa Nota (ferramenta só da Micromedical)");
const rn = await src("lib/revisaNota.js");
const prods = [
  { emp: 332, codigo: "A1", descricao: "CATETER BALAO", ncm: "90181990", valor: 100, notas: 2, decisao: { status: "decidido", tratamento: "redução de 60%", anexo: "IV" } },
  { emp: 332, codigo: "B2", descricao: "Eletrodo de estimulação", ncm: "90189099", valor: 300, notas: 5, decisao: { status: "duvida", tratamento: "" } },
  { emp: 333, codigo: "C3", descricao: "Fio guia", ncm: "90213930", valor: 50, notas: 1, decisao: null },
];
const resP = rn.resumoDeProdutos(prods);
check("resumo de produtos conta quantidade e valor por situação", resP.total.qtd === 3 && resP.decidido.qtd === 1 && resP.duvida.valor === 300 && resP.pendente.qtd === 1, resP);
check("filtro de produtos: busca sem acento, situação e ordem pelo maior valor", rn.filtrarProdutos(prods, { busca: "estimulacao" }).length === 1 && rn.filtrarProdutos(prods, { situacao: "decidido" })[0].codigo === "A1" && rn.filtrarProdutos(prods)[0].codigo === "B2", null);
const clis = [
  { chave: "1", nome: "HOSPITAL X LTDA", doc: "12345678000100", uf: "PR", valor: 500, perfil: { tipo: "privado" } },
  { chave: "2", nome: "Prefeitura de Londrina", doc: "***.123.456-**", uf: "PR", valor: 900, perfil: { tipo: "publico" } },
  { chave: "3", nome: "Clínica Y", doc: "99999999000199", uf: "SP", valor: 10, perfil: null },
];
check("clientes: resumo por perfil (sem perfil = não confirmado) e filtros", rn.resumoDeClientes(clis).sem.qtd === 1 && rn.resumoDeClientes(clis).publico.valor === 900 && rn.filtrarClientes(clis, { perfil: "sem" })[0].chave === "3" && rn.filtrarClientes(clis, { busca: "londrina" })[0].chave === "2" && rn.filtrarClientes(clis, { uf: "SP" }).length === 1, null);
const empRevisa = [{ id: "m", codigo: "305", cnpj: "07.326.871/0001-49" }, { id: "o", codigo: "9", cnpj: "11111111000111" }];
const idsRevisa = (alvo, grupo) => modAcesso.modulosAplicaveisAoAlvo(alvo, grupo, empRevisa).map((m) => m.id);
check("Revisa Nota só aparece para a empresa/grupo com a raiz de CNPJ da Micromedical", idsRevisa({ id: "m" }, false).includes("revisa-nota") && !idsRevisa({ id: "o" }, false).includes("revisa-nota") && idsRevisa({ companyIds: ["o", "m"] }, true).includes("revisa-nota"), null);

section("Apuração de ICMS (Ferramentas)");
const icms = await src("lib/apuracaoIcms.js");
const mesI = (mes, o) => ({ mes, temNotas: true, credAnt: 0, creditos: 0, debitos: 0, difalDebito: 0, difalCredito: 0, ajusteDebito: 0, ajusteCredito: 0, transferenciasRecebidas: 0, transferidoParaMatriz: null, saldo: 0, aRecolher: 0, credor: 0, ...o });
const matrizI = { meses: [mesI("01", { creditos: 100, debitos: 300, transferenciasRecebidas: 50, saldo: 250, aRecolher: 250 }), mesI("02", { creditos: 500, debitos: 200, saldo: -300, credor: 300 })] };
const filialI = { meses: [mesI("01", { creditos: 10, debitos: 60, saldo: 50, transferidoParaMatriz: 50 }), mesI("02", { creditos: 40, debitos: 20, saldo: -20, credor: 20 })] };
const totI = icms.totalDasFiliais([matrizI, filialI]);
check("total das filiais: débitos/créditos somam; saldo transferido à matriz não entra de novo", totI.meses[0].debitos === 360 && totI.meses[0].creditos === 110 && totI.meses[0].saldo === 250 && totI.meses[0].aRecolher === 250 && totI.meses[1].credor === 320 && totI.meses[1].saldo === -320, totI);
const resI = icms.resumoDoPeriodo(totI.meses);
check("números do topo: débitos e créditos do ano, a recolher somado e credor do último mês", resI.debitos === 580 && resI.creditos === 650 && resI.aRecolher === 250 && resI.credorFinal === 320 && resI.ultimoMes === "02", resI);
check("rótulo da filial pelo CNPJ", icms.rotuloDaFilial("07326871000149") === "Matriz" && icms.rotuloDaFilial("07326871000300") === "Filial 0003", null);
const idsIcms = (alvo, grupo) => modAcesso.modulosAplicaveisAoAlvo(alvo, grupo, empRevisa).map((m) => m.id);
check("Apuração de ICMS só aparece para empresa com a raiz de CNPJ cadastrada", idsIcms({ id: "m" }, false).includes("apuracao-icms") && !idsIcms({ id: "o" }, false).includes("apuracao-icms"), null);

const detA = { notas: { entrada: 2, saida: 3, canceladas: 1 }, cfop: [{ cfop: "5102", dir: "s", notas: 3, itens: 5, valor: 1000, base: 1000, icms: 180 }, { cfop: "1102", dir: "e", notas: 2, itens: 2, valor: 500, base: 500, icms: 90 }],
  aliq: [{ aliq: 18, dir: "s", base: 1000, icms: 180 }], contrapartes: [{ dir: "s", doc: "1", nome: "Cliente A", notas: 3, valor: 1000, icms: 180 }], ncm: [], maiores: [{ dir: "s", numero: "10", icms: 100 }],
  fora: { semCadastro: { qtd: 1, icms: 5 }, cfopExcluido: { qtd: 0, icms: 0 }, usoConsumo: { qtd: 0, icms: 0 }, st: 0 }, ajustes: [] };
const detB = { ...detA, cfop: [{ cfop: "5102", dir: "s", notas: 1, itens: 1, valor: 200, base: 200, icms: 36 }, { cfop: "6102", dir: "s", notas: 1, itens: 1, valor: 100, base: 100, icms: 12 }], maiores: [{ dir: "s", numero: "20", icms: 150 }] };
const junto = icms.juntarDetalhes([detA, null, detB]);
check("abertura do ICMS: junta meses somando por CFOP, contrapartes e fora; maiores notas da maior pra menor", junto.cfop.find((c) => c.cfop === "5102").icms === 216 && junto.cfop.find((c) => c.cfop === "5102").notas === 4 && junto.cfop.length === 3
  && junto.contrapartes[0].icms === 360 && junto.fora.semCadastro.qtd === 2 && junto.maiores[0].numero === "20" && junto.notas.canceladas === 2 && icms.juntarDetalhes([null]) === null, junto);
check("alíquota efetiva das saídas e rótulo do CFOP", Math.abs(icms.aliquotaEfetiva(detB) - 16) < 0.001 && icms.rotuloCfop("6102") === "Venda para outro estado" && icms.rotuloCfop("1202") === "Devolução no estado" && icms.rotuloCfop("2556") === "Uso e consumo de outro estado", icms.rotuloCfop("2556"));
const totDet = icms.totalDasFiliais([{ meses: [{ ...mesI("01", { debitos: 180 }), detalhe: detA }] }, { meses: [{ ...mesI("01", { debitos: 48 }), detalhe: detB }] }]);
check("total das filiais junta também a abertura de cada mês", totDet.meses[0].detalhe?.cfop.find((c) => c.cfop === "5102").icms === 216, totDet.meses[0].detalhe);

section("Empresas modelo ALFA e BETA (fictícias)");
const { gerarEmpresasModelo } = await import(pathToFileURL(path.join(ROOT, "scripts/gerar-empresas-modelo.mjs")).href);
const planoModelo = (await src("importers/csv.js")).parseCsv(fs.readFileSync(path.join(ROOT, "public/data/plano_gerencial_padrao.csv"), "utf8"));
const modelos = await gerarEmpresasModelo(planoModelo);
check("empresas modelo: razão com débito = crédito, balancete fecha, clientes abertos por conta e Revisa Nota/ICMS liberados", modelos.length === 2 && modelos.every(({ company, journal }) =>
  Math.abs(journal.reduce((s, e) => s + e.debito - e.credito, 0)) < 0.05 && company.accounts.filter((a) => a.classificacao.startsWith("1.1.2.01.")).length === 10 && company.dashboardTabs.length === 4)
  && modelos.every(({ modulos: mo }) => mo.icms.every((r) => r.dados.meses.every((m) => Math.abs(m.detalhe.cfop.filter((c) => c.dir === "s").reduce((t, c) => t + c.icms, 0) - m.debitos) < 0.02 && Math.abs(m.detalhe.cfop.filter((c) => c.dir === "e").reduce((t, c) => t + c.icms, 0) - m.creditos) < 0.02)))
  && modAcesso.modulosAplicaveisAoAlvo({ id: "a" }, false, [{ id: "a", cnpj: "99.888.777/0001-00" }]).some((m) => m.id === "apuracao-icms") && modAcesso.modulosAplicaveisAoAlvo({ id: "a" }, false, [{ id: "a", cnpj: "99.888.666/0001-95" }]).some((m) => m.id === "revisa-nota"), null);

section("Revisa Nota: classificação no jeito do app do escritório");
const leiRn = { "XII|5": { anexo: "XII", item: "5", descricao: "Artigos de prótese", rotulo: "alíquota zero", reducao: 100, codigos: [{ cClassTrib: "200004", nome: "Dispositivos médicos (Anexo XII)" }] }, "IV|62": { anexo: "IV", item: "62", descricao: "Cateteres", rotulo: "redução de 60%", reducao: 60, codigos: [{ cClassTrib: "200030", nome: "Redução 60%" }, { cClassTrib: "200005", nome: "Órgão público" }] } };
const pend = { lc: true, cand: ["IV|62", "XII|5"], sug: { k: "IV|62", c: "alta" }, decisao: null };
const feito = { lc: true, cand: ["XII|5"], decisao: { status: "decidido", anexo: "XII", item: "5", cClassTrib: "200004" } };
const integral = { lc: false, cand: [], decisao: { status: "decidido", anexo: "", cClassTrib: "000001" } };
check("pendente mostra os anexos e itens possíveis e as reduções da lei", (() => { const r = rn.resumoDaClassificacao(pend, leiRn); return r.anexos.join() === "IV,XII" && r.itens.join() === "62,5" && r.pct.join("/") === "60%/100% · alíq. zero" && r.decidido === false; })(), rn.resumoDaClassificacao(pend, leiRn));
check("decidido mostra só o anexo/item decidido e o % dele", (() => { const r = rn.resumoDaClassificacao(feito, leiRn); return r.anexos.join() === "XII" && r.itens.join() === "5" && r.pct[0] === "100% · alíq. zero" && r.decidido === true; })(), null);
check("rótulo da decisão: anexo · item, integral, em dúvida, pendente", rn.rotuloDaDecisao(feito) === "Anexo XII · 5" && rn.rotuloDaDecisao(integral) === "Integral" && rn.rotuloDaDecisao({ decisao: { status: "duvida" } }) === "Em dúvida" && rn.rotuloDaDecisao({}) === "Pendente", null);
check("códigos possíveis juntam os dos itens sem repetir, com o anexo de origem", (() => { const c = rn.codigosPossiveis(pend, leiRn); return c.length === 3 && c.find((x) => x.cClassTrib === "200005").anexos.join() === "IV"; })(), null);
check("NCM formatado e opções do produto com os dados do dicionário", rn.ncmFormatado("90213930") === "9021.39.30" && rn.opcoesDoProduto(pend, leiRn)[0].descricao === "Cateteres", null);
const manual = { lc: false, cand: [], decisao: { status: "decidido", anexo: "XII", item: "5", itemTexto: "Próteses", tratamento: "alíquota zero", cClassTrib: "200004", cst: "200" } };
check("decisão manual fora dos itens do NCM entra nas opções (a decisão aparece completa)", (() => { const o = rn.opcoesDoProduto(manual, leiRn); return o.length === 1 && o[0].k === "XII|5" && o[0].decididoManual === true; })(), null);
check("opções trazem a parecença com a descrição (confiança e palavras)", (() => { const o = rn.opcoesDoProduto({ cand: ["XII|5"], cp: { "XII|5": { c: "alta", p: ["protese"] } }, decisao: null }, leiRn)[0]; return o.confianca === "alta" && o.palavras[0] === "protese"; })(), null);

section("Consulta da LC 214 (base da lei e itens por NCM)");
const lc = await src("lib/lc214.js");
const baseLei = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/lei-base.json"), "utf8"));
const idxLei = lc.montarIndice(baseLei);
check("a base da lei vira índice com os 14 anexos e centenas de itens", idxLei.anexos.length === 14 && idxLei.itens.length > 300, idxLei.anexos.length);
const achados = lc.buscarItens(idxLei, "cateter", {});
check("busca por palavra acha itens do Anexo IV sem depender de acento", achados.length > 0 && achados.every((i) => i.descricao.toLowerCase().includes("cateter")) && achados.some((i) => i.anexo === "IV"), achados.length);
check("busca por NCM completo acha os itens que casam", lc.buscarItens(idxLei, "9018.39.29", {}).some((i) => i.anexo === "IV" && i.item === "62"), null);
const enq = lc.enquadrar(idxLei, "90183929");
check("enquadrar devolve o item da lei com o tratamento do anexo", enq.length > 0 && enq.every((e) => e.tratamento?.rotulo), enq.length);
const par = lc.parecenca(idxLei, "CATETER BALAO PARA DILATACAO", "Dilatador para implante de cateter duplo lumen");
check("parecença dá nota e palavras em comum entre produto e item", par.score > 0 && par.palavras.includes("cateter"), par);

section("Andamento do pedido e avisos de mensagem nova");
const rn2 = await src("lib/revisaNota.js");
const pedBase = { id: "p1", status: "enviado", criado_em: "2026-11-21T10:00:00Z", atualizado_em: "2026-11-21T10:00:00Z", observacoes: [] };
check("pedido novo: só a etapa Enviado está feita", rn2.etapasDoPedido(pedBase).map((e) => e.estado).join() === "feito,pendente,pendente", null);
const pedRecusado = { ...pedBase, status: "recusado", atualizado_em: "2026-11-21T12:00:00Z", observacoes: [{ autor: "escritorio", criado_em: "2026-11-21T11:00:00Z" }] };
const etRec = rn2.etapasDoPedido(pedRecusado);
check("pedido recusado: análise na hora da 1ª resposta e etapa final Recusado em vermelho", etRec[1].quando === "2026-11-21T11:00:00Z" && etRec[2].nome === "Recusado" && etRec[2].estado === "recusado" && etRec[2].quando === "2026-11-21T12:00:00Z", etRec);
check("pedido aprovado: etapa final Aprovado", rn2.etapasDoPedido({ ...pedBase, status: "cadastrado" })[2].nome === "Aprovado", null);
const vistoInicial = rn2.marcaDeLeitura(pedBase);
check("sem mensagem nova do escritório não há novidade", rn2.temNovidade(pedBase, vistoInicial) === false, null);
const comResposta = { ...pedBase, status: "em_analise", observacoes: [{ autor: "cliente", criado_em: "2026-11-21T10:05:00Z" }, { autor: "escritorio", criado_em: "2026-11-21T10:30:00Z" }] };
check("resposta do escritório vira novidade e o texto diz isso", rn2.temNovidade(comResposta, vistoInicial) === true && rn2.textoDaNovidade(comResposta, vistoInicial) === "O escritório respondeu", null);
check("mensagem do próprio cliente não é novidade", rn2.temNovidade({ ...pedBase, observacoes: [{ autor: "cliente", criado_em: "2026-11-21T10:05:00Z" }] }, vistoInicial) === false, null);
check("depois de ver, deixa de ser novidade; mudar a situação volta a ser", rn2.temNovidade(comResposta, rn2.marcaDeLeitura(comResposta)) === false && rn2.temNovidade({ ...comResposta, status: "cadastrado" }, rn2.marcaDeLeitura(comResposta)) === true, null);

section("Sininho: última novidade do escritório em cada pedido");
const rn3 = await src("lib/revisaNota.js");
const pedS = { id: "p9", status: "enviado", criado_em: "2026-11-21T10:00:00Z", atualizado_em: "2026-11-21T10:00:00Z", resposta: "", observacoes: [{ autor: "cliente", criado_em: "2026-11-21T10:05:00Z", texto: "oi" }] };
check("sem nada do escritório não há aviso", rn3.eventoDoPedido(pedS) === null, null);
const evResp = rn3.eventoDoPedido({ ...pedS, status: "em_analise", observacoes: [...pedS.observacoes, { autor: "escritorio", criado_em: "2026-11-21T11:00:00Z", texto: "Pode mandar o registro?" }] });
check("resposta do escritório vira aviso com o texto", evResp.titulo === "O escritório respondeu" && evResp.texto === "Pode mandar o registro?" && evResp.quando === "2026-11-21T11:00:00Z", evResp);
const evRec = rn3.eventoDoPedido({ ...pedS, status: "recusado", resposta: "Falta o registro", atualizado_em: "2026-11-21T12:00:00Z" });
check("pedido recusado vira aviso com o motivo", evRec.titulo === "Pedido recusado" && evRec.texto === "Falta o registro", evRec);
check("pedido aprovado vira aviso", rn3.eventoDoPedido({ ...pedS, status: "cadastrado", atualizado_em: "2026-11-21T12:00:00Z" }).titulo === "Pedido aprovado", null);

section("Início por acesso e 'Ver como' (login de visualização)");
const { areasDoAcesso } = await src("lib/acessoDoInicio.js");
const { pessoasParaVerComo, filtrarPessoas, comoPessoa, pessoasDoAlvo } = await src("lib/verComo.js");
const empSemAc = { id: "c1", name: "Sem config" };
const empSoReformaAc = { id: "c2", name: "So reforma", visibilidade: { modo: "marcados", visiveis: [], areasOcultas: ["ferramentas"], modulos: [] } };
const empSemBiAc = { id: "c3", name: "Sem BI", visibilidade: { modo: "marcados", visiveis: ["es:kpis"], areasOcultas: ["bi"], modulos: ["orcamento"] } };
const empFinAc = { id: "c4", name: "Com tipos", visibilidade: { modo: "marcados", visiveis: ["bi:tab:t1"], modulos: ["orcamento"], areasOcultas: [], perfis: [{ id: "financeiro", nome: "Financeiro", visiveis: ["bi:tab:t1"], modulos: ["orcamento"], areasOcultas: [] }, { id: "marketing", nome: "Marketing", visiveis: [], modulos: [], areasOcultas: ["bi", "ferramentas"] }], perfilPorPessoa: { "ana@x.com": "financeiro", "leo@x.com": "marketing" } } };
const tudoAcessoAc = areasDoAcesso({ companies: [], groups: [], tudo: true });
check("a equipe (tudo) vê todas as áreas", ["bi", "reforma", "servicos", "conteudos", "ferramentas"].every((area) => tudoAcessoAc[area]), tudoAcessoAc);
const nadaAc = areasDoAcesso({ companies: [], groups: [], email: "x@x.com" });
check("sem empresa nem grupo: só o Início, sem nenhuma área", nadaAc.bi === false && nadaAc.ferramentas === false && nadaAc.temAcesso === false && nadaAc.reforma === false && nadaAc.conteudos === false, nadaAc);
const semConfigAc = areasDoAcesso({ companies: [empSemAc], groups: [], email: "x@x.com", modulosFicha: ["orcamento"] });
check("empresa sem configuração: aparece tudo (Ferramentas pela ficha)", semConfigAc.bi && semConfigAc.reforma && semConfigAc.ferramentas && semConfigAc.temAcesso, semConfigAc);
check("sem módulo na ficha e sem configuração, as Ferramentas somem", areasDoAcesso({ companies: [empSemAc], email: "x@x.com", modulosFicha: [] }).ferramentas === false, null);
const soRefAc = areasDoAcesso({ companies: [empSoReformaAc], email: "x@x.com" });
check("só marcou itens fora do B.I.: o B.I. some (a Reforma fica)", soRefAc.bi === false && soRefAc.reforma === true && soRefAc.ferramentas === false, soRefAc);
const semBiAc = areasDoAcesso({ companies: [empSemBiAc], email: "x@x.com" });
check("área escondida pela empresa some do Início", semBiAc.bi === false && semBiAc.ferramentas === true, semBiAc);
check("o tipo de acesso da pessoa vale: Financeiro vê o B.I., Marketing não", areasDoAcesso({ companies: [empFinAc], email: "ana@x.com" }).bi === true && areasDoAcesso({ companies: [empFinAc], email: "leo@x.com" }).bi === false && areasDoAcesso({ companies: [empFinAc], email: "leo@x.com" }).ferramentas === false, null);
check("com duas empresas, basta uma deixar a área à mostra", areasDoAcesso({ companies: [empSemBiAc, empFinAc], email: "ana@x.com" }).bi === true, null);

const grantsVC = [
  { email: "Ana@x.com", scope_type: "company", scope_id: "c4" },
  { email: "ana@x.com", scope_type: "company", scope_id: "c1" },
  { email: "leo@x.com", scope_type: "company", scope_id: "c4" },
  { email: "zeca@x.com", scope_type: "company", scope_id: "naoexiste" },
];
const fichasVC = new Map([["ana@x.com", { nome: "Ana Souza", modulos: ["orcamento"] }]]);
const listaVC = pessoasParaVerComo({ grants: grantsVC, fichas: fichasVC, companies: [empSemAc, empFinAc], groups: [] });
check("Ver como: uma linha por e-mail, só de quem tem alguma empresa que existe", listaVC.length === 2 && listaVC.map((pessoa) => pessoa.email).join() === "ana@x.com,leo@x.com", listaVC);
check("Ver como: traz o tipo de acesso e a ficha de cada pessoa", listaVC[0].tipos.join() === "Financeiro" && listaVC[0].nome === "Ana Souza" && listaVC[0].modulos[0] === "orcamento" && listaVC[1].tipos.join() === "Marketing", listaVC);
check("Ver como: o filtro acha por nome, empresa e tipo de acesso", filtrarPessoas(listaVC, "souza").length === 1 && filtrarPessoas(listaVC, "marketing").length === 1 && filtrarPessoas(listaVC, "sem config").length === 1 && filtrarPessoas(listaVC, "").length === 2, null);
check("Ver como: entrega no formato do modo portal", Object.keys(comoPessoa(listaVC[0])).sort().join() === "email,empresas,grupos,modulos,nome", null);
const gruposVC = [{ id: "gA", companyIds: ["c4"] }];
const pessoasAlvo = [{ email: "a", empresas: ["c4"], grupos: [] }, { email: "b", empresas: [], grupos: ["gA"] }, { email: "c", empresas: ["c1"], grupos: [] }, { email: "d", empresas: [], grupos: ["gB"] }];
check("Ver como: na empresa aberta só quem está liberado nela ou no grupo dela", pessoasDoAlvo(pessoasAlvo, { companyId: "c4", groups: gruposVC }).map((pessoa) => pessoa.email).join() === "a,b", null);
check("Ver como: no grupo aberto só quem tem o grupo; empresa sem ninguém = lista vazia", pessoasDoAlvo(pessoasAlvo, { groupId: "gA" }).map((pessoa) => pessoa.email).join() === "b" && pessoasDoAlvo(pessoasAlvo, { companyId: "c9", groups: gruposVC }).length === 0, null);
const modoVC = await src("lib/modoEquipe.js");
const storeVC = await src("data/useStore.js");
Object.assign(storeVC.state, { realIsVisualizador: true, realIsAdmin: false, realIsColaborador: true, userEmail: "testebi@gmail.com", modoEquipe: null });
modoVC.entrarNoModo("console");
check("login de visualização nunca entra no modo console e já vê como o cliente (não a visão da equipe)", storeVC.state.modoEquipe === "portal" && storeVC.state.isAdmin === false && storeVC.state.isColaborador === false && storeVC.state.clienteSimulado === true, storeVC.state.modoEquipe);
modoVC.entrarNoModo("portal", { pessoa: { email: "ana@x.com", nome: "Ana", modulos: [], empresas: ["c4"], grupos: [] } });
check("Ver como liga a pessoa e 'voltar' volta à visão geral", storeVC.state.pessoaVista?.email === "ana@x.com" && (modoVC.sairDaPessoa(), storeVC.state.pessoaVista === null && storeVC.state.modoEquipe === "portal"), null);
Object.assign(storeVC.state, { realIsVisualizador: false, realIsColaborador: false, modoEquipe: null, visaoCliente: false, pessoaVista: null, clienteSimulado: false, userEmail: "" });

section("Herança do grupo por NOME de aba (o grupo configurado vale pra todas as empresas dele)");
const visH = await src("lib/visibilidade.js");
const abasG = [
  { id: "g_resumo", name: "Resumo", widgets: [{ id: "dre_receita_bruta" }, { id: "chart_balanco" }] },
  { id: "g_dem", name: "Demonstrativos", subTabs: [{ id: "g_bal", name: "Balanço", widgets: [{ id: "link_balanco" }] }, { id: "g_dre", name: "DRE", widgets: [] }], widgets: [] },
  { id: "g_ind", name: "Indicadores", widgets: [{ id: "ratio_x" }] },
];
const abasE = [
  { id: "e_resumo", name: "Resumo", widgets: [{ id: "dre_receita_bruta" }, { id: "chart_balanco" }] },
  { id: "e_dem", name: "Demonstrativos", subTabs: [{ id: "e_bal", name: "Balanço", widgets: [{ id: "link_balanco" }] }, { id: "e_dre", name: "DRE", widgets: [] }], widgets: [] },
  { id: "e_ind", name: "Indicadores", widgets: [{ id: "ratio_x" }] },
];
const grupoH = { id: "gH", companyIds: ["eH"], dashboardTabs: abasG, visibilidade: { modo: "marcados", visiveis: ["bi:tab:g_resumo", "bi:w:g_resumo:_:dre_receita_bruta", "bi:tab:g_dem", "bi:sub:g_dem:g_bal", "bi:w:g_dem:g_bal:link_balanco", "es:kpis"], modulos: ["orcamento"], areasOcultas: ["reforma"] } };
const empH = { id: "eH", dashboardTabs: abasE };
const herdada = visH.configHerdada(empH, [grupoH]);
const visHer = herdada.visibilidade;
check("a empresa vê as abas liberadas no grupo, pelos códigos dela", !visH.ocultoNaConfiguracao(visHer, "bi:tab:e_resumo") && !visH.ocultoNaConfiguracao(visHer, "bi:tab:e_dem") && !visH.ocultoNaConfiguracao(visHer, "bi:sub:e_dem:e_bal") && !visH.ocultoNaConfiguracao(visHer, "bi:w:e_dem:e_bal:link_balanco") && !visH.ocultoNaConfiguracao(visHer, "bi:w:e_resumo:_:dre_receita_bruta"), visHer.visiveis);
check("o que o grupo não liberou continua escondido na empresa", visH.ocultoNaConfiguracao(visHer, "bi:tab:e_ind") && visH.ocultoNaConfiguracao(visHer, "bi:sub:e_dem:e_dre") && visH.ocultoNaConfiguracao(visHer, "bi:w:e_resumo:_:chart_balanco"), null);
check("módulos, áreas escondidas e blocos continuam como no grupo", visHer.modulos[0] === "orcamento" && visHer.areasOcultas[0] === "reforma" && visHer.visiveis.includes("es:kpis"), visHer);
const empIgual = { id: "eH", dashboardTabs: abasG };
check("se os códigos já são iguais nada muda (sem chaves repetidas)", JSON.stringify(visH.configHerdada(empIgual, [grupoH]).visibilidade.visiveis) === JSON.stringify(grupoH.visibilidade.visiveis), null);
check("empresa sem aba de mesmo nome fica como está; empresa com configuração própria não herda", JSON.stringify(visH.configHerdada({ id: "eH", dashboardTabs: [{ id: "x", name: "Outra", widgets: [] }] }, [grupoH]).visibilidade.visiveis) === JSON.stringify(grupoH.visibilidade.visiveis) && visH.configHerdada({ ...empH, visibilidade: { modo: "marcados", visiveis: [] } }, [grupoH]) === null, null);
const perfH = { ...grupoH, visibilidade: { ...grupoH.visibilidade, perfis: [{ id: "fin", nome: "Financeiro", visiveis: ["bi:tab:g_ind"], modulos: [], areasOcultas: [] }], perfilPorPessoa: { "a@x.com": "fin" } } };
const cfgPessoa = visH.configDaPessoa(visH.configHerdada(empH, [perfH]).visibilidade, "a@x.com");
check("o tipo de acesso (perfil) do grupo também vale na empresa", !visH.ocultoNaConfiguracao(cfgPessoa, "bi:tab:e_ind") && visH.ocultoNaConfiguracao(cfgPessoa, "bi:tab:e_resumo"), cfgPessoa);

// Contas analíticas com a MESMA classificação (fornecedores da Domínio): o movimento do razão entra uma vez só no saldo do período
{
  const { balanceteDoPeriodo } = await src("data/calculations.js");
  const conta = (codigo, nome) => ({ codigo, classificacao: "2.1.10.100.010", nome_conta: nome, tipo_sintetica: "nao", saldo_anterior: 0, saldo_atual: -2770, debito: 0, credito: 0, companyId: "emp_dup" });
  Object.assign(state, {
    groups: [], activeGroupId: "", activeCompanyId: "emp_dup",
    companies: [{ id: "emp_dup", name: "Dup", lastBalanceteMeta: { inicio: "2026-01-01", fim: "2026-10-31", origem: "dominio" } }],
    accounts: [conta("1", "A"), conta("2", "B"), conta("3", "C")],
    journal: [{ data: "2026-02-10", classificacao: "2.1.10.100.010", debito: 0, credito: 2770, companyId: "emp_dup" }],
    periodStart: "2026-06-01", periodEnd: "2026-10-31",
  });
  const contas = balanceteDoPeriodo();
  const abertura = contas.reduce((soma, item) => soma + Number(item.saldo_anterior || 0), 0);
  check("Contas com a mesma classificação: o movimento anterior ao período entra uma vez", Math.abs(Math.abs(abertura) - 2770) < 0.01, abertura);
}
{
  // Vínculo DFC: a tela mostra o destino base da conta (compra de imobilizado), não o da venda
  const { resolveDfcDirectDestino } = await src("data/calculations.js");
  const { state } = await src("data/store.js");
  check("Vínculo DFC: imobilizado (01.02.03) aparece como Compras de imobilizado", resolveDfcDirectDestino("01.02.03.01") === "DFC.INV.IMOBILIZADO", resolveDfcDirectDestino("01.02.03.01"));
  check("Vínculo DFC: investimentos (01.02.02) aparecem como Aquisição de ações/cotas", resolveDfcDirectDestino("01.02.02.01") === "DFC.INV.ACOES_COTAS", resolveDfcDirectDestino("01.02.02.01"));
  // vínculo por conta: só a conta escolhida muda; as outras do mesmo código gerencial seguem o padrão
  const guardado = state.dfcOverrides;
  state.dfcOverrides = [{ classificacao_conta: "2.1.10.100.027", destino: "DFC.INV.IMOBILIZADO" }];
  check("Vínculo DFC por conta: a conta escolhida vai pro destino dela", resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.027") === "DFC.INV.IMOBILIZADO", resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.027"));
  check("Vínculo DFC por conta: outra conta do mesmo código gerencial não muda", resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.031") === "DFC.OP.FORNECEDORES", resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.031"));
  state.dfcOverrides = [{ classificacao_conta: "2.1.10.100.027", destino: "DFC.INV.IMOBILIZADO" }, { codigo_gerencial: "02.01.01", destino: "DFC.OP.OUTROS" }];
  check("Vínculo DFC: por conta vence o do código gerencial; as demais seguem o do código", resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.027") === "DFC.INV.IMOBILIZADO" && resolveDfcDirectDestino("02.01.01.01", "2.1.10.100.031") === "DFC.OP.OUTROS");
  state.dfcOverrides = guardado;
  check("Vínculo DFC: empréstimo (02.01.02) segue em Empréstimos tomados", resolveDfcDirectDestino("02.01.02.01") === "DFC.FIN.EMPRESTIMOS_TOMADOS", resolveDfcDirectDestino("02.01.02.01"));
}
console.log(`\n${total - failures} de ${total} testes passaram.`);
if (failures) {
  console.log(`${failures} FALHA(S).`);
  process.exit(1);
}
