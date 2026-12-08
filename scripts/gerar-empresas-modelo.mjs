// Empresas modelo ALFA e BETA (08/12/2026, pedido do Izaias): as mesmas empresas fictícias de apresentação do Revisa Nota
// (ALFA SAUDE TESTE LTDA = tudo certo; BETA SAUDE TESTE LTDA = com problemas), agora completas no B.I.: plano de contas no
// padrão da Domínio (com as sintéticas), razão de jan/2025 a nov/2026, balancete de 2026 (saldo anterior em 31/12/2025),
// De/Para para o plano gerencial padrão, orçamento de 2026 e os resumos que a Central manda (carga tributária, notas por
// acumulador, apuração de ICMS). Tudo inventado aqui — nenhum dado de cliente.
//
//   node scripts/gerar-empresas-modelo.mjs <pasta de saída>
// Sai: backup_<empresa>.zip (Parâmetros › Empresas › Restaurar backup — troca só aquela empresa) e modulos_<empresa>.json
// (linhas de dominio_carga, dominio_notas e apuracao_icms, gravadas à parte no banco).

import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";

const r2 = (n) => Math.round(n * 100) / 100;
const pad = (n) => String(n).padStart(2, "0");

// ---------------------------------------------------------------------------------------------------------------
// Plano de contas (classificação da Domínio → conta gerencial). As sintéticas saem das classificações.
const SINTETICAS = {
  "1": "ATIVO", "1.1": "ATIVO CIRCULANTE", "1.1.1": "DISPONIVEL", "1.1.2": "CLIENTES", "1.1.2.01": "CLIENTES NACIONAIS", "1.1.3": "ESTOQUES", "1.1.4": "TRIBUTOS A RECUPERAR", "1.1.5": "OUTROS CREDITOS",
  "1.2": "ATIVO NAO CIRCULANTE", "1.2.3": "IMOBILIZADO",
  "2": "PASSIVO", "2.1": "PASSIVO CIRCULANTE", "2.1.1": "FORNECEDORES", "2.1.1.01": "FORNECEDORES NACIONAIS", "2.1.2": "OBRIGACOES TRABALHISTAS", "2.1.3": "OBRIGACOES TRIBUTARIAS", "2.1.4": "EMPRESTIMOS E FINANCIAMENTOS", "2.1.5": "OUTRAS OBRIGACOES",
  "2.2": "PASSIVO NAO CIRCULANTE", "2.2.1": "EMPRESTIMOS DE LONGO PRAZO", "2.3": "PATRIMONIO LIQUIDO", "2.3.1": "CAPITAL SOCIAL", "2.3.2": "LUCROS OU PREJUIZOS",
  "9": "CONTAS DE RESULTADO", "9.1": "RECEITAS", "9.1.1": "RECEITA BRUTA", "9.1.2": "DEDUCOES DA RECEITA", "9.2": "CUSTOS", "9.2.1": "CUSTO DAS MERCADORIAS VENDIDAS",
  "9.3": "DESPESAS OPERACIONAIS", "9.3.1": "DESPESAS COM PESSOAL", "9.3.2": "DESPESAS COMERCIAIS", "9.3.3": "DESPESAS ADMINISTRATIVAS", "9.3.4": "DESPESAS TRIBUTARIAS",
  "9.4": "RESULTADO FINANCEIRO", "9.4.1": "RECEITAS FINANCEIRAS", "9.4.2": "DESPESAS FINANCEIRAS", "9.5": "PROVISAO PARA IR E CSLL",
};
// Abas do B.I. (as mesmas do painel padrão da equipe: Resumo, Demonstrativos, Indicadores e Gráficos); os ids ganham o sufixo da empresa.
const ABAS = [{"id":"t1","name":"Resumo","spacing":"normal","widgets":[{"id":"dre_receita_bruta","size":"sm","layout":{"h":3,"w":2,"x":0,"y":0}},{"id":"dre_resultado_liquido","size":"sm","layout":{"h":3,"w":2,"x":2,"y":0}},{"id":"bp_ativo_circulante","size":"sm","layout":{"h":3,"w":2,"x":0,"y":3}},{"id":"bp_passivo_circulante","size":"sm","layout":{"h":3,"w":2,"x":2,"y":3}},{"id":"chart_margens_comparativo","size":"md","layout":{"h":7,"w":2,"x":0,"y":6}},{"id":"table_dre_resumo","size":"lg","layout":{"h":13,"w":4,"x":4,"y":0}},{"id":"chart_balanco","size":"md","layout":{"h":7,"w":2,"x":2,"y":6}}]},{"id":"t2","name":"Demonstrativos","subTabs":[{"id":"t2a","name":"Balanço","widgets":[{"id":"link_balanco_completo","size":"lg"}]},{"id":"t2b","name":"DRE","widgets":[{"id":"link_dre_completo","size":"lg"}]},{"id":"t2c","name":"Ebitda","widgets":[{"id":"table_dre_executiva","size":"lg","layout":{"h":14,"w":8,"x":0,"y":0}}]}],"widgets":[]},{"id":"t3","name":"Indicadores","spacing":"amplo","widgets":[{"id":"ratio_margem_bruta","size":"sm","layout":{"h":3,"w":2,"x":0,"y":0}},{"id":"ratio_margem_liquida","size":"sm","layout":{"h":3,"w":2,"x":4,"y":3}},{"id":"ratio_margem_ebitda","size":"sm","layout":{"h":3,"w":2,"x":4,"y":0}},{"id":"ratio_liquidez_corrente","size":"sm","layout":{"h":3,"w":2,"x":6,"y":0}},{"id":"ratio_endividamento","size":"sm","layout":{"h":3,"w":2,"x":6,"y":3}},{"id":"ratio_margem_operacional","size":"sm","layout":{"h":3,"w":2,"x":2,"y":0}},{"id":"ratio_liquidez_geral","size":"sm","layout":{"h":3,"w":2,"x":0,"y":3}},{"id":"ratio_giro_ativo","size":"sm","layout":{"h":3,"w":2,"x":2,"y":3}}]},{"id":"t4","name":"Graficos","spacing":"compacto","widgets":[{"id":"chart_resultado","size":"lg","layout":{"h":8,"w":2,"x":0,"y":0}},{"id":"chart_ebitda_evolucao","size":"lg","layout":{"h":8,"w":2,"x":4,"y":0}},{"id":"chart_lucro_evolucao","size":"lg","layout":{"h":8,"w":2,"x":2,"y":0}},{"id":"chart_margem_ebitda","size":"lg","layout":{"h":8,"w":2,"x":6,"y":0}},{"id":"chart_estrutura_capital","size":"md","layout":{"h":8,"w":2,"x":4,"y":8}},{"id":"chart_balanco","size":"md","layout":{"h":8,"w":2,"x":6,"y":8}},{"id":"chart_dre_percentual_tempo","size":"lg","layout":{"h":8,"w":2,"x":0,"y":8}},{"id":"chart_ativo_passivo_pl","size":"lg","layout":{"h":8,"w":2,"x":2,"y":8}}]}];
const abasDa = (chave) => JSON.parse(JSON.stringify(ABAS).replace(/"id":"(t\d[a-z]?)"/g, (_, id) => `"id":"tab_modelo_${chave}_${id}"`));

// Clientes e fornecedores abertos por conta (como na Domínio): os clientes são os mesmos das notas fictícias do Revisa Nota.
// [classificação, nome, peso nas vendas, fator de pagamento na BETA (< 1 = paga atrasado), conta gerencial]
const CLIENTES = [
  ["1.1.2.01.001", "HOSPITAL SANTA LUZIA DEMONSTRACAO SA", 0.27, 1, "01.01.02.01.02"],
  ["1.1.2.01.002", "HOSPITAL DIA SAO TESTE LTDA", 0.19, 1, "01.01.02.01.02"],
  ["1.1.2.01.003", "COOPERATIVA MEDICA MODELO", 0.1, 0.9, "01.01.02.01.05"],
  ["1.1.2.01.004", "CLINICA CORACAO FICTICIO LTDA", 0.08, 1, "01.01.02.01.02"],
  ["1.1.2.01.005", "INSTITUTO ORTOPEDICO EXEMPLO LTDA", 0.07, 1, "01.01.02.01.02"],
  ["1.1.2.01.006", "DISTRIBUIDORA PARCEIRA FICTICIA LTDA", 0.06, 1, "01.01.02.01.02"],
  ["1.1.2.01.007", "HOSPITAL MUNICIPAL DE TESTE", 0.08, 0.35, "01.01.02.01.02"],
  ["1.1.2.01.008", "SANTA CASA DE MISERICORDIA EXEMPLO", 0.06, 0.8, "01.01.02.01.02"],
  ["1.1.2.01.009", "CONSUMIDOR FINAL TESTE", 0.04, 1, "01.01.02.01.02"],
  ["1.1.2.01.010", "GLOBAL MEDICAL DEVICES INC (FICTICIO)", 0.05, 1, "01.01.02.01.03"],
];
const FORNECEDORES = [
  ["2.1.1.01.001", "ORTOMED IMPLANTES FICTICIOS LTDA", 0.32],
  ["2.1.1.01.002", "CARDIOTECH MATERIAIS MEDICOS EXEMPLO LTDA", 0.22],
  ["2.1.1.01.003", "MEDSUPPLY DISTRIBUIDORA TESTE LTDA", 0.17],
  ["2.1.1.01.004", "BIOINSTRUMENTAL DEMONSTRACAO LTDA", 0.13],
  ["2.1.1.01.005", "CIRURGICA MODELO COMERCIO LTDA", 0.1],
  ["2.1.1.01.006", "LOGMED ARMAZENAGEM E SERVICOS FICTICIOS", 0.06],
];
const CONTAS = [
  ["1.1.1.01", "CAIXA GERAL", "01.01.01.01.01"],
  ["1.1.1.02", "BANCO ITAU S/A C/C", "01.01.01.02.01"],
  ["1.1.1.03", "BANCO DO BRASIL S/A C/C", "01.01.01.02.01"],
  ["1.1.1.04", "APLICACAO FINANCEIRA CDB", "01.01.01.03.01"],
  ...CLIENTES.map(([c, nome, , , ger]) => [c, nome, ger]),
  ["1.1.3.01", "MERCADORIAS PARA REVENDA", "01.01.03.01.01"],
  ["1.1.4.01", "ICMS A RECUPERAR", "01.01.02.04.01"],
  ["1.1.4.02", "PIS A RECUPERAR", "01.01.02.04.03"],
  ["1.1.4.03", "COFINS A RECUPERAR", "01.01.02.04.04"],
  ["1.1.5.01", "ADIANTAMENTO A FORNECEDORES", "01.01.02.03.01"],
  ["1.1.5.02", "SEGUROS A APROPRIAR", "01.01.04.01.01"],
  ["1.2.3.01", "MAQUINAS E EQUIPAMENTOS", "01.02.03.01.01"],
  ["1.2.3.02", "MOVEIS E UTENSILIOS", "01.02.03.01.02"],
  ["1.2.3.03", "VEICULOS", "01.02.03.01.04"],
  ["1.2.3.04", "COMPUTADORES E PERIFERICOS", "01.02.03.01.05"],
  ["1.2.3.90", "(-) DEPRECIACAO ACUMULADA", "01.02.03.02.02"],
  ...FORNECEDORES.map(([c, nome]) => [c, nome, "02.01.01.01.03"]),
  ["2.1.2.01", "SALARIOS A PAGAR", "02.01.04.01.01"],
  ["2.1.2.02", "PRO LABORE A PAGAR", "02.01.04.01.06"],
  ["2.1.2.03", "INSS A RECOLHER", "02.01.04.02.01"],
  ["2.1.2.04", "FGTS A RECOLHER", "02.01.04.02.02"],
  ["2.1.2.05", "PROVISAO DE FERIAS", "02.01.08.01.01"],
  ["2.1.2.06", "PROVISAO DE 13 SALARIO", "02.01.08.01.02"],
  ["2.1.3.01", "ICMS A RECOLHER", "02.01.03.02.01"],
  ["2.1.3.02", "PIS A RECOLHER", "02.01.03.01.01"],
  ["2.1.3.03", "COFINS A RECOLHER", "02.01.03.01.02"],
  ["2.1.3.04", "ISS A RECOLHER", "02.01.03.03.01"],
  ["2.1.3.05", "IRPJ A RECOLHER", "02.01.03.01.03"],
  ["2.1.3.06", "CSLL A RECOLHER", "02.01.03.01.04"],
  ["2.1.4.01", "EMPRESTIMO CAPITAL DE GIRO", "02.01.02.01.01"],
  ["2.1.5.01", "LUCROS A DISTRIBUIR", "02.01.07.01.02"],
  ["2.2.1.01", "FINANCIAMENTO BNDES", "02.02.01.01.02"],
  ["2.3.1.01", "CAPITAL SOCIAL", "03.01.01"],
  ["2.3.2.01", "LUCROS OU PREJUIZOS ACUMULADOS", "03.02.01.01"],
  ["9.1.1.01", "VENDA DE MERCADORIAS", "DRE.01.01.01.02"],
  ["9.1.1.02", "PRESTACAO DE SERVICOS DE ASSISTENCIA TECNICA", "DRE.01.03.04.02"],
  ["9.1.2.01", "(-) ICMS SOBRE VENDAS", "DRE.02.01.02.01"],
  ["9.1.2.02", "(-) PIS SOBRE FATURAMENTO", "DRE.02.01.01.01"],
  ["9.1.2.03", "(-) COFINS SOBRE FATURAMENTO", "DRE.02.01.01.02"],
  ["9.1.2.04", "(-) ISS SOBRE SERVICOS", "DRE.02.01.03.01"],
  ["9.1.2.05", "(-) DEVOLUCOES DE VENDAS", "DRE.02.02.01.01"],
  ["9.2.1.01", "CUSTO DAS MERCADORIAS VENDIDAS", "DRE.04.01.02.01"],
  ["9.3.1.01", "SALARIOS E ORDENADOS", "DRE.07.01.01.01"],
  ["9.3.1.02", "PRO LABORE", "DRE.07.01.01.05"],
  ["9.3.1.03", "INSS EMPRESA", "DRE.07.01.02.02"],
  ["9.3.1.04", "FGTS", "DRE.07.01.02.03"],
  ["9.3.1.05", "FERIAS", "DRE.07.01.01.02"],
  ["9.3.1.06", "13 SALARIO", "DRE.07.01.01.03"],
  ["9.3.1.07", "VALE REFEICAO E ALIMENTACAO", "DRE.07.01.03.03"],
  ["9.3.1.08", "ASSISTENCIA MEDICA", "DRE.07.01.03.04"],
  ["9.3.2.01", "COMISSOES SOBRE VENDAS", "DRE.06.01.03.01"],
  ["9.3.2.02", "FRETES SOBRE VENDAS", "DRE.06.03.01.01"],
  ["9.3.2.03", "PROPAGANDA E PUBLICIDADE", "DRE.06.02.01.01"],
  ["9.3.2.04", "FEIRAS E CONGRESSOS MEDICOS", "DRE.06.02.02.01"],
  ["9.3.3.01", "ALUGUEL", "DRE.07.02.01.01"],
  ["9.3.3.02", "ENERGIA ELETRICA", "DRE.07.02.02.01"],
  ["9.3.3.03", "TELEFONE E INTERNET", "DRE.07.02.02.03"],
  ["9.3.3.04", "HONORARIOS CONTABEIS", "DRE.07.04.01.01"],
  ["9.3.3.05", "SISTEMAS E LICENCAS", "DRE.07.03.01.01"],
  ["9.3.3.06", "MATERIAL DE ESCRITORIO", "DRE.07.05.01.01"],
  ["9.3.3.07", "COMBUSTIVEIS", "DRE.07.06.02.01"],
  ["9.3.3.08", "SEGUROS", "DRE.07.07.04.06"],
  ["9.3.3.09", "DEPRECIACAO", "DRE.07.07.03.01"],
  ["9.3.3.10", "HONORARIOS ADVOCATICIOS", "DRE.07.04.01.02"],
  ["9.3.4.01", "TAXAS E EMOLUMENTOS", "DRE.08.01.02.01"],
  ["9.3.4.02", "MULTAS FISCAIS", "DRE.09.01.01.02"],
  ["9.4.1.01", "RENDIMENTOS DE APLICACOES FINANCEIRAS", "DRE.14.01.01.01"],
  ["9.4.1.02", "DESCONTOS OBTIDOS", "DRE.14.01.02.02"],
  ["9.4.2.01", "DESPESAS BANCARIAS", "DRE.14.02.01.01"],
  ["9.4.2.02", "JUROS SOBRE EMPRESTIMOS", "DRE.14.02.02.01"],
  ["9.4.2.03", "JUROS E MULTAS POR ATRASO", "DRE.14.02.02.01"],
  ["9.4.2.04", "IOF", "DRE.14.02.01.03"],
  ["9.5.1.01", "IRPJ", "DRE.17.01.01.01"],
  ["9.5.1.02", "CSLL", "DRE.17.02.01.01"],
];
const NOME = new Map(CONTAS.map(([c, n]) => [c, n]));

// ---------------------------------------------------------------------------------------------------------------
// Perfis: ALFA saudável (cresce, paga em dia, sobra caixa); BETA apertada (margem menor, despesa alta, atrasa imposto,
// empréstimo grande, prejuízo em vários meses).
const EMPRESAS = [
  {
    chave: "alfa", id: "emp_modelo_alfa", name: "ALFA SAUDE TESTE LTDA", cnpj: "99.888.777/0001-00", codigo: "9901",
    receita: 1050000, crescimento: 0.14, margemBruta: 0.6, servicos: 0.07, devolucao: 0.008, prazoClientes: 0.92,
    folha: 95000, socios: 2, prolabore: 15000, aluguel: 22000, marketing: 12000, comissao: 0.025, frete: 0.012,
    saldoBanco: 980000, emprestimo: 300000, bndes: 0, aplicacao: 600000, capital: 500000, lucrosAcum: 1450000, distribui: 0.55, atrasaImposto: false,
  },
  {
    chave: "beta", id: "emp_modelo_beta", name: "BETA SAUDE TESTE LTDA", cnpj: "99.888.666/0001-95", codigo: "9911",
    receita: 950000, crescimento: -0.04, margemBruta: 0.585, servicos: 0.04, devolucao: 0.031, prazoClientes: 0.84,
    folha: 78000, socios: 3, prolabore: 11000, aluguel: 24000, marketing: 15000, comissao: 0.04, frete: 0.021,
    saldoBanco: 210000, emprestimo: 900000, bndes: 650000, aplicacao: 0, capital: 300000, lucrosAcum: 380000, distribui: 0, atrasaImposto: true,
  },
];

// sazonalidade (saúde: forte no 2º semestre, fraca em jan/fev e dezembro) e um ruído fixo por mês e empresa
const SAZONAL = [0.84, 0.88, 1.02, 0.97, 1.04, 1.01, 1.0, 1.08, 1.06, 1.11, 1.09, 0.9];
const ruido = (chave, ano, mes, k = 0) => {
  let h = 0;
  for (const ch of `${chave}${ano}${mes}${k}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 0.94 + ((h % 1000) / 1000) * 0.12; // 0,94 a 1,06
};

const MESES = [];
for (const ano of [2025, 2026]) for (let m = 1; m <= 12; m += 1) if (!(ano === 2026 && m > 11)) MESES.push({ ano, m });

function gerar(emp) {
  const ops = [];
  const add = (data, historico, debito, credito, valor) => {
    const v = r2(valor);
    if (v > 0) ops.push({ data, historico, debito, credito, valor: v });
  };
  // saldos de abertura em 31/12/2024 (balanço inicial): ativo = passivo + PL
  const abertura = new Map();
  const imob = { "1.2.3.01": 420000, "1.2.3.02": 95000, "1.2.3.03": 240000, "1.2.3.04": 88000 };
  const estoque0 = r2(emp.receita * (1 - emp.margemBruta) * 1.6);
  const clientes0 = r2(emp.receita * 1.05);
  const fornec0 = r2(emp.receita * 0.5);
  abertura.set("1.1.1.01", 4500);
  abertura.set("1.1.1.02", emp.saldoBanco);
  abertura.set("1.1.1.03", r2(emp.saldoBanco * 0.18));
  abertura.set("1.1.1.04", emp.aplicacao);
  abertura.set("1.1.2.01", clientes0);
  abertura.set("1.1.3.01", estoque0);
  for (const [c, v] of Object.entries(imob)) abertura.set(c, v);
  abertura.set("1.2.3.90", -260000);
  abertura.set("2.1.1.01", -fornec0);
  abertura.set("2.1.4.01", -emp.emprestimo);
  if (emp.bndes) abertura.set("2.2.1.01", -emp.bndes);
  abertura.set("2.3.1.01", -emp.capital);
  const somaAtivoPassivo = [...abertura.values()].reduce((s, v) => s + v, 0);
  abertura.set("2.3.2.01", -r2(somaAtivoPassivo)); // fecha o balanço (lucros/prejuízos acumulados)

  let receberAnterior = clientes0;
  let pagarAnterior = fornec0;
  let pend = { icms: 0, pis: 0, cofins: 0, iss: 0, inss: 0, fgts: 0, salarios: 0, prolabore: 0, irpj: 0, csll: 0 };
  let atrasado = { icms: 0, pis: 0, cofins: 0 }; // BETA: parte do imposto vai pro mês seguinte com multa
  let resultadoTrimestre = 0;
  let emprestimo = emp.emprestimo;
  let bndes = emp.bndes;
  let aplicacao = emp.aplicacao;
  let creditoIcms = 0, creditoPis = 0, creditoCofins = 0;
  let resultadoAno = 0;
  let resultadoAcumAnoAnterior = 0;
  const fiscal = []; // por mês: faturamento, impostos, notas (pra carga/notas/ICMS)

  MESES.forEach(({ ano, m }, idx) => {
    const mm = `${ano}-${pad(m)}`;
    const d = (dia) => `${mm}-${pad(Math.min(dia, new Date(ano, m, 0).getDate()))}`;
    const fimMes = d(31);
    const anos = ano - 2025 + (m - 1) / 12;
    const fator = SAZONAL[m - 1] * ruido(emp.chave, ano, m) * (1 + emp.crescimento * anos);
    const vendas = r2(emp.receita * fator);
    const servicos = r2(vendas * emp.servicos);
    const devolucao = r2(vendas * emp.devolucao * ruido(emp.chave, ano, m, 2));
    // receita
    add(d(28), `VENDA DE MERCADORIAS CONF. NOTAS FISCAIS DO MES ${pad(m)}/${ano}`, "1.1.2.01", "9.1.1.01", vendas);
    add(d(28), `SERVICOS DE ASSISTENCIA TECNICA CONF. NFS-E DO MES ${pad(m)}/${ano}`, "1.1.2.01", "9.1.1.02", servicos);
    add(d(20), `DEVOLUCAO DE VENDAS CONF. NOTAS DE ENTRADA ${pad(m)}/${ano}`, "9.1.2.05", "1.1.2.01", devolucao);
    const baseIcms = vendas - devolucao;
    const icmsDeb = r2(baseIcms * 0.12);
    const pisDeb = r2((vendas + servicos - devolucao) * 0.0165);
    const cofinsDeb = r2((vendas + servicos - devolucao) * 0.076);
    const iss = r2(servicos * 0.05);
    add(d(28), "ICMS SOBRE VENDAS NO MES", "9.1.2.01", "2.1.3.01", icmsDeb);
    add(d(28), "PIS SOBRE FATURAMENTO NO MES", "9.1.2.02", "2.1.3.02", pisDeb);
    add(d(28), "COFINS SOBRE FATURAMENTO NO MES", "9.1.2.03", "2.1.3.03", cofinsDeb);
    add(d(28), "ISS SOBRE SERVICOS PRESTADOS NO MES", "9.1.2.04", "2.1.3.04", iss);
    // compras e CMV (estoque gira ~1,6 mês)
    const cmv = r2((vendas - devolucao) * (1 - emp.margemBruta) * ruido(emp.chave, ano, m, 3));
    const compras = r2((cmv / (1 - 0.12 - 0.0165 - 0.076)) * (1.0 + (ruido(emp.chave, ano, m, 4) - 1) * 2)); // valor da nota (com os impostos recuperáveis)
    const icmsCred = r2(compras * 0.12);
    const pisCred = r2(compras * 0.0165);
    const cofinsCred = r2(compras * 0.076);
    add(d(10), `COMPRA DE MERCADORIAS CONF. NOTAS FISCAIS DE ENTRADA ${pad(m)}/${ano}`, "1.1.3.01", "2.1.1.01", compras - icmsCred - pisCred - cofinsCred);
    add(d(10), "ICMS S/ COMPRAS DE MERCADORIAS", "1.1.4.01", "2.1.1.01", icmsCred);
    add(d(10), "PIS S/ COMPRAS DE MERCADORIAS", "1.1.4.02", "2.1.1.01", pisCred);
    add(d(10), "COFINS S/ COMPRAS DE MERCADORIAS", "1.1.4.03", "2.1.1.01", cofinsCred);
    add(fimMes, "BAIXA DO ESTOQUE - CUSTO DAS MERCADORIAS VENDIDAS", "9.2.1.01", "1.1.3.01", cmv);
    // apuração ICMS / PIS / COFINS (não cumulativo): compensa o crédito e o saldo vai pro mês seguinte
    creditoIcms += icmsCred; creditoPis += pisCred; creditoCofins += cofinsCred;
    const compIcms = Math.min(creditoIcms, icmsDeb), compPis = Math.min(creditoPis, pisDeb), compCofins = Math.min(creditoCofins, cofinsDeb);
    add(fimMes, `TRANSFERENCIA ICMS A RECUPERAR - APURACAO ${pad(m)}/${ano}`, "2.1.3.01", "1.1.4.01", compIcms);
    add(fimMes, `TRANSFERENCIA PIS A RECUPERAR - APURACAO ${pad(m)}/${ano}`, "2.1.3.02", "1.1.4.02", compPis);
    add(fimMes, `TRANSFERENCIA COFINS A RECUPERAR - APURACAO ${pad(m)}/${ano}`, "2.1.3.03", "1.1.4.03", compCofins);
    const credAntIcms = r2(creditoIcms - icmsCred);
    creditoIcms = r2(creditoIcms - compIcms); creditoPis = r2(creditoPis - compPis); creditoCofins = r2(creditoCofins - compCofins);
    // recebimentos e pagamentos
    const recebido = r2(receberAnterior * emp.prazoClientes * ruido(emp.chave, ano, m, 5));
    add(d(15), "RECEBIMENTO DE CLIENTES - DUPLICATAS", "1.1.1.02", "1.1.2.01", r2(recebido * 0.7));
    add(d(15), "RECEBIMENTO DE CLIENTES - DUPLICATAS", "1.1.1.03", "1.1.2.01", r2(recebido * 0.3));
    add(d(16), "TRANSFERENCIA ENTRE CONTAS - BANCO DO BRASIL PARA ITAU", "1.1.1.02", "1.1.1.03", r2(recebido * 0.3));
    receberAnterior = r2(vendas + servicos - devolucao + Math.max(0, receberAnterior - recebido));
    const pago = r2(pagarAnterior * 0.97);
    add(d(12), "PAGAMENTO A FORNECEDORES", "2.1.1.01", "1.1.1.02", pago);
    pagarAnterior = r2(compras + (pagarAnterior - pago) * 0.5);
    // impostos do mês anterior
    const pagar = (conta, valor, hist) => add(d(20), hist, conta, "1.1.1.02", valor);
    if (emp.atrasaImposto && m % 3 === 0) {
      atrasado = { icms: pend.icms, pis: pend.pis, cofins: pend.cofins };
      pend.icms = 0; pend.pis = 0; pend.cofins = 0;
    } else if (atrasado.icms + atrasado.pis + atrasado.cofins > 0) {
      const multa = r2((atrasado.icms + atrasado.pis + atrasado.cofins) * 0.1);
      add(d(20), "MULTA E JUROS S/ IMPOSTOS PAGOS EM ATRASO", "9.4.2.03", "1.1.1.02", multa);
      pagar("2.1.3.01", atrasado.icms, "PAGAMENTO ICMS EM ATRASO");
      pagar("2.1.3.02", atrasado.pis, "PAGAMENTO PIS EM ATRASO");
      pagar("2.1.3.03", atrasado.cofins, "PAGAMENTO COFINS EM ATRASO");
      atrasado = { icms: 0, pis: 0, cofins: 0 };
    }
    pagar("2.1.3.01", pend.icms, "PAGAMENTO ICMS CONF. GUIA GARE");
    pagar("2.1.3.02", pend.pis, "PAGAMENTO PIS CONF. DARF");
    pagar("2.1.3.03", pend.cofins, "PAGAMENTO COFINS CONF. DARF");
    pagar("2.1.3.04", pend.iss, "PAGAMENTO ISS CONF. GUIA MUNICIPAL");
    pagar("2.1.2.03", pend.inss, "PAGAMENTO INSS CONF. GPS/DCTFWEB");
    pagar("2.1.2.04", pend.fgts, "PAGAMENTO FGTS CONF. GUIA");
    pagar("2.1.3.05", pend.irpj, "PAGAMENTO IRPJ TRIMESTRAL CONF. DARF");
    pagar("2.1.3.06", pend.csll, "PAGAMENTO CSLL TRIMESTRAL CONF. DARF");
    add(d(5), "PAGAMENTO DE SALARIOS", "2.1.2.01", "1.1.1.02", pend.salarios);
    add(d(5), "PAGAMENTO DE PRO LABORE", "2.1.2.02", "1.1.1.02", pend.prolabore);
    pend = {
      icms: r2(icmsDeb - compIcms), pis: r2(pisDeb - compPis), cofins: r2(cofinsDeb - compCofins), iss,
      inss: 0, fgts: 0, salarios: 0, prolabore: 0, irpj: 0, csll: 0,
    };
    // folha
    const folha = r2(emp.folha * (ano === 2026 ? 1.055 : 1) * ruido(emp.chave, ano, m, 6));
    const prolabore = emp.prolabore * emp.socios;
    const inss = r2(folha * 0.268 + prolabore * 0.2);
    const fgts = r2(folha * 0.08);
    add(fimMes, `FOLHA DE PAGAMENTO ${pad(m)}/${ano}`, "9.3.1.01", "2.1.2.01", folha);
    add(fimMes, `PRO LABORE ${pad(m)}/${ano}`, "9.3.1.02", "2.1.2.02", prolabore);
    add(fimMes, `INSS S/ FOLHA ${pad(m)}/${ano}`, "9.3.1.03", "2.1.2.03", inss);
    add(fimMes, `FGTS S/ FOLHA ${pad(m)}/${ano}`, "9.3.1.04", "2.1.2.04", fgts);
    add(fimMes, `PROVISAO DE FERIAS ${pad(m)}/${ano}`, "9.3.1.05", "2.1.2.05", r2(folha / 12 * 1.333));
    add(fimMes, `PROVISAO DE 13 SALARIO ${pad(m)}/${ano}`, "9.3.1.06", "2.1.2.06", r2(folha / 12));
    if (m === 12) add(d(18), "PAGAMENTO 13 SALARIO", "2.1.2.06", "1.1.1.02", r2(folha * 0.97));
    if ([1, 7].includes(m)) add(d(10), "PAGAMENTO DE FERIAS", "2.1.2.05", "1.1.1.02", r2(folha * 0.66));
    add(d(5), "VALE REFEICAO E ALIMENTACAO", "9.3.1.07", "1.1.1.02", r2(folha * 0.11));
    add(d(10), "ASSISTENCIA MEDICA - PLANO DE SAUDE", "9.3.1.08", "1.1.1.02", r2(folha * 0.09));
    pend.inss = inss; pend.fgts = fgts; pend.salarios = r2(folha * 0.89); pend.prolabore = r2(prolabore * 0.89);
    // comerciais e administrativas
    add(d(10), "COMISSOES DE REPRESENTANTES", "9.3.2.01", "1.1.1.02", vendas * emp.comissao);
    add(d(25), "FRETES S/ VENDAS - TRANSPORTADORA", "9.3.2.02", "1.1.1.02", vendas * emp.frete);
    add(d(18), "PROPAGANDA E MARKETING DIGITAL", "9.3.2.03", "1.1.1.02", emp.marketing * ruido(emp.chave, ano, m, 7));
    if ([3, 5, 9].includes(m)) add(d(22), "INSCRICAO E ESTANDE EM CONGRESSO MEDICO", "9.3.2.04", "1.1.1.02", emp.marketing * 2.4);
    add(d(5), "ALUGUEL DO MES", "9.3.3.01", "1.1.1.02", emp.aluguel * (ano === 2026 ? 1.045 : 1));
    add(d(12), "ENERGIA ELETRICA", "9.3.3.02", "1.1.1.02", 4200 * ruido(emp.chave, ano, m, 8));
    add(d(14), "TELEFONE E INTERNET", "9.3.3.03", "1.1.1.02", 2350);
    add(d(10), "HONORARIOS CONTABEIS", "9.3.3.04", "1.1.1.02", ano === 2026 ? 7800 : 7300);
    add(d(10), "SISTEMA ERP E LICENCAS", "9.3.3.05", "1.1.1.02", 5400);
    add(d(16), "MATERIAL DE ESCRITORIO", "9.3.3.06", "1.1.1.01", 900 * ruido(emp.chave, ano, m, 9));
    add(d(16), "COMBUSTIVEIS - VEICULOS DA EMPRESA", "9.3.3.07", "1.1.1.02", 6100 * ruido(emp.chave, ano, m, 10));
    add(d(3), "SUPRIMENTO DE CAIXA", "1.1.1.01", "1.1.1.02", 1000);
    if (m === 1) add(d(15), "SEGURO EMPRESARIAL ANUAL", "1.1.5.02", "1.1.1.02", 21600);
    add(fimMes, "APROPRIACAO DE SEGURO", "9.3.3.08", "1.1.5.02", 1800);
    add(fimMes, "DEPRECIACAO DO MES", "9.3.3.09", "1.2.3.90", 8450);
    add(d(8), "TAXAS E EMOLUMENTOS - ANVISA E VIGILANCIA SANITARIA", "9.3.4.01", "1.1.1.02", m === 3 ? 9800 : 620);
    if (emp.chave === "beta") {
      add(d(19), "HONORARIOS ADVOCATICIOS - PROCESSOS TRABALHISTAS", "9.3.3.10", "1.1.1.02", 9500);
      if ([4, 10].includes(m)) add(d(21), "MULTA POR ATRASO NA ENTREGA DE OBRIGACAO ACESSORIA", "9.3.4.02", "1.1.1.02", 4800);
    }
    // financeiro
    add(fimMes, "TARIFAS BANCARIAS", "9.4.2.01", "1.1.1.02", emp.chave === "beta" ? 1450 : 680);
    if (aplicacao > 0) {
      const rend = r2(aplicacao * 0.0085);
      add(fimMes, "RENDIMENTO DE APLICACAO FINANCEIRA CDB", "1.1.1.04", "9.4.1.01", rend);
      aplicacao = r2(aplicacao + rend);
    }
    add(d(26), "DESCONTOS OBTIDOS DE FORNECEDORES", "2.1.1.01", "9.4.1.02", pago * 0.004);
    if (emprestimo > 0) {
      const juros = r2(emprestimo * (emp.chave === "beta" ? 0.021 : 0.014));
      const amort = r2(Math.min(emprestimo, emp.emprestimo / 24));
      add(d(20), "JUROS S/ EMPRESTIMO CAPITAL DE GIRO", "9.4.2.02", "1.1.1.02", juros);
      add(d(20), "AMORTIZACAO EMPRESTIMO CAPITAL DE GIRO", "2.1.4.01", "1.1.1.02", amort);
      add(d(20), "IOF S/ OPERACAO DE CREDITO", "9.4.2.04", "1.1.1.02", juros * 0.04);
      emprestimo = r2(emprestimo - amort);
    }
    if (bndes > 0 && emp.chave === "beta") {
      const juros = r2(bndes * 0.009);
      add(d(15), "JUROS FINANCIAMENTO BNDES", "9.4.2.02", "1.1.1.02", juros);
    }
    // caixa do banco principal no fim do mês: BETA toma capital de giro quando fica abaixo de 80 mil; ALFA resgata a aplicação
    // se faltar e aplica a sobra acima de 600 mil
    const banco = r2((abertura.get("1.1.1.02") || 0) + ops.filter((o) => o.data <= fimMes).reduce((t, o) => t + (o.debito === "1.1.1.02" ? o.valor : 0) - (o.credito === "1.1.1.02" ? o.valor : 0), 0));
    if (emp.chave === "beta" && banco < 80000) {
      const valor = Math.ceil((150000 - banco) / 50000) * 50000;
      add(d(6), "CONTRATACAO DE EMPRESTIMO CAPITAL DE GIRO", "1.1.1.02", "2.1.4.01", valor);
      emprestimo = r2(emprestimo + valor);
    }
    if (emp.chave === "alfa" && banco < 150000 && aplicacao > 0) {
      const valor = Math.min(aplicacao, 300000 - banco);
      add(fimMes, "RESGATE DE APLICACAO FINANCEIRA CDB", "1.1.1.02", "1.1.1.04", valor);
      aplicacao = r2(aplicacao - valor);
    } else if (emp.chave === "alfa" && banco > 600000) {
      const valor = Math.floor((banco - 400000) / 10000) * 10000;
      add(fimMes, "APLICACAO FINANCEIRA CDB", "1.1.1.04", "1.1.1.02", valor);
      aplicacao = r2(aplicacao + valor);
    }
    // resultado do mês (antes de IR/CS)
    const sum = (prefixo) => ops.filter((o) => o.data.startsWith(mm)).reduce((s, o) => s + (o.credito.startsWith(prefixo) ? o.valor : 0) - (o.debito.startsWith(prefixo) ? o.valor : 0), 0);
    const lair = r2(sum("9."));
    resultadoTrimestre += lair;
    // Lucro Real trimestral: IRPJ 15% + 10% do que passa de 60 mil; CSLL 9%. Prejuízo no trimestre = sem imposto.
    if (m % 3 === 0) {
      if (resultadoTrimestre > 0) {
        const irpj = r2(resultadoTrimestre * 0.15 + Math.max(0, resultadoTrimestre - 60000) * 0.1);
        const csll = r2(resultadoTrimestre * 0.09);
        add(fimMes, `IRPJ S/ LUCRO REAL ${Math.ceil(m / 3)}o TRIMESTRE/${ano}`, "9.5.1.01", "2.1.3.05", irpj);
        add(fimMes, `CSLL S/ LUCRO REAL ${Math.ceil(m / 3)}o TRIMESTRE/${ano}`, "9.5.1.02", "2.1.3.06", csll);
        pend.irpj = irpj; pend.csll = csll;
      }
      resultadoTrimestre = 0;
    }
    resultadoAno += r2(sum("9."));
    // distribuição de lucros (ALFA, semestral, do lucro do ano anterior já encerrado)
    if (emp.distribui && [4, 10].includes(m) && resultadoAcumAnoAnterior > 0 && ano === 2026) {
      add(d(25), "DISTRIBUICAO DE LUCROS AOS SOCIOS", "2.3.2.01", "1.1.1.02", r2(resultadoAcumAnoAnterior * emp.distribui / 2));
    }
    if (emp.distribui && [4, 10].includes(m) && ano === 2025) {
      add(d(25), "DISTRIBUICAO DE LUCROS AOS SOCIOS", "2.3.2.01", "1.1.1.02", 180000);
    }
    // encerramento do exercício: zera o resultado contra lucros/prejuízos acumulados (fica fora da DRE pelo histórico)
    if (m === 12) {
      const saldos = new Map();
      for (const o of ops.filter((x) => x.data.startsWith(String(ano)))) {
        if (o.debito.startsWith("9.")) saldos.set(o.debito, r2((saldos.get(o.debito) || 0) + o.valor));
        if (o.credito.startsWith("9.")) saldos.set(o.credito, r2((saldos.get(o.credito) || 0) - o.valor));
      }
      for (const [conta, saldo] of saldos) {
        if (saldo > 0) add(`${ano}-12-31`, `APURACAO DO RESULTADO DO EXERCICIO EM 31/12/${ano}`, "2.3.2.01", conta, saldo);
        else if (saldo < 0) add(`${ano}-12-31`, `APURACAO DO RESULTADO DO EXERCICIO EM 31/12/${ano}`, conta, "2.3.2.01", -saldo);
      }
      resultadoAcumAnoAnterior = resultadoAno;
      resultadoAno = 0;
    }
    // números do fiscal do mês (pros resumos da Central)
    fiscal.push({
      mes: mm, vendas, servicos, devolucao, compras, icmsDeb, icmsCred, credAntIcms, compIcms, pisDeb, cofinsDeb, iss,
      irpj: m % 3 === 0 ? pend.irpj : 0, csll: m % 3 === 0 ? pend.csll : 0, inss, fgts, folha,
      notasVenda: Math.round(vendas / (emp.chave === "alfa" ? 9800 : 7600)), notasServico: Math.round(servicos / 2100) + 3, notasCompra: Math.round(compras / 14500) + 4,
    });
  });
  return { ops, abertura, fiscal };
}

// Reparte a conta-mãe ("1.1.2.01" / "2.1.1.01") pelas contas abertas: o que aumenta o saldo (venda, compra) vai pelo peso de cada
// um; o que baixa (recebimento, pagamento, devolução, desconto) vai pelo saldo em aberto de cada um (vezes o fator de pagamento).
function abrir(ops, abertura, mae, partes, lado) {
  const saldo = new Map(partes.map((p) => [p.conta, r2((abertura.get(mae) || 0) * p.peso)]));
  const ab = abertura.get(mae) || 0;
  abertura.delete(mae);
  let resto = ab;
  partes.forEach((p, i) => { const v = i === partes.length - 1 ? r2(resto) : r2(ab * p.peso); abertura.set(p.conta, v); saldo.set(p.conta, v); resto -= v; });
  const repartir = (valor, pesos) => {
    const total = pesos.reduce((t, x) => t + x.w, 0) || 1;
    let falta = valor;
    return pesos.map((x, i) => { const v = i === pesos.length - 1 ? r2(falta) : r2((valor * x.w) / total); falta = r2(falta - v); return { conta: x.conta, v }; }).filter((x) => x.v > 0);
  };
  const saida = [];
  for (const op of ops) {
    const toca = op.debito === mae ? "D" : op.credito === mae ? "C" : null;
    if (!toca) { saida.push(op); continue; }
    const aumenta = toca === lado; // cliente aumenta no débito; fornecedor no crédito
    const pesos = aumenta ? partes.map((p) => ({ conta: p.conta, w: p.peso })) : partes.map((p) => ({ conta: p.conta, w: Math.max(0, lado === "D" ? saldo.get(p.conta) : -saldo.get(p.conta)) * p.fator }));
    for (const { conta, v } of repartir(op.valor, pesos)) {
      saida.push({ ...op, debito: toca === "D" ? conta : op.debito, credito: toca === "C" ? conta : op.credito, valor: v, historico: `${op.historico} - ${NOME.get(conta)}` });
      saldo.set(conta, r2(saldo.get(conta) + (toca === "D" ? v : -v)));
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------------------------
function montar(emp, plano) {
  const planoPorCodigo = new Map(plano.map((row) => [row.codigo_gerencial, row]));
  const gerado = gerar(emp);
  const { abertura, fiscal } = gerado;
  let ops = gerado.ops.sort((a, b) => a.data.localeCompare(b.data));
  ops = abrir(ops, abertura, "1.1.2.01", CLIENTES.map(([conta, , peso, fator]) => ({ conta, peso, fator: emp.chave === "beta" ? fator : 1 })), "D");
  ops = abrir(ops, abertura, "2.1.1.01", FORNECEDORES.map(([conta, , peso]) => ({ conta, peso, fator: 1 })), "C");
  const mappings = CONTAS.map(([classificacao, nome, codigo]) => {
    const row = planoPorCodigo.get(codigo);
    if (!row) throw new Error(`conta gerencial ${codigo} não existe no plano`);
    return { classificacao, nome_conta: nome, codigo_conta: classificacao.replace(/\./g, ""), codigo_gerencial: codigo, categoria_gerencial: row.nome, demonstrativo: row.demonstrativo, grupo_macro: row.grupo_macro, tipo_conta: "", observacao: "" };
  });
  const porClass = new Map(mappings.map((row) => [row.classificacao, row]));
  const journal = [];
  ops
    .sort((a, b) => a.data.localeCompare(b.data))
    .forEach((op, i) => {
      const linha = String(10000 + i);
      for (const [classificacao, debito, credito] of [[op.debito, op.valor, 0], [op.credito, 0, op.valor]]) {
        const map = porClass.get(classificacao);
        journal.push({
          data: op.data, debito, credito, historico: op.historico, linha_origem: linha, classificacao,
          descricao_conta: NOME.get(classificacao), codigo_gerencial: map.codigo_gerencial, categoria_gerencial: map.categoria_gerencial, demonstrativo: map.demonstrativo, grupo_macro: map.grupo_macro,
        });
      }
    });
  // balancete de 2026 (01/01 a 30/11): saldo anterior = abertura + todo o 2025 (com o encerramento)
  const saldoAte = (classificacao, ate) => r2((abertura.get(classificacao) || 0) + journal.filter((e) => e.classificacao === classificacao && e.data <= ate).reduce((s, e) => s + e.debito - e.credito, 0));
  const mov = (classificacao) => {
    const linhas = journal.filter((e) => e.classificacao === classificacao && e.data >= "2026-01-01");
    return [r2(linhas.reduce((s, e) => s + e.debito, 0)), r2(linhas.reduce((s, e) => s + e.credito, 0))];
  };
  let codigo = 1;
  const analiticas = CONTAS.map(([classificacao, nome]) => {
    const [debito, credito] = mov(classificacao);
    const saldo_anterior = saldoAte(classificacao, "2025-12-31");
    return { grau: "5", codigo: "", nome_conta: nome, classificacao, tipo_sintetica: "nao", saldo_anterior, debito, credito, saldo_atual: r2(saldo_anterior + debito - credito) };
  });
  const sinteticas = Object.entries(SINTETICAS).map(([classificacao, nome]) => {
    const filhas = analiticas.filter((a) => a.classificacao.startsWith(classificacao + "."));
    const soma = (k) => r2(filhas.reduce((s, a) => s + a[k], 0));
    return { grau: String(classificacao.split(".").length), codigo: "", nome_conta: nome, classificacao, tipo_sintetica: "sim", saldo_anterior: soma("saldo_anterior"), debito: soma("debito"), credito: soma("credito"), saldo_atual: soma("saldo_atual") };
  });
  const ordem = (c) => c.split(".").map((p) => p.padStart(3, "0")).join(".");
  const accounts = [...sinteticas, ...analiticas].sort((a, b) => ordem(a.classificacao).localeCompare(ordem(b.classificacao))).map((a) => ({ ...a, codigo: String(codigo++) }));
  // confere: balancete fecha (ativo + passivo + PL + resultado = 0) e razão D = C
  const total = r2(analiticas.reduce((s, a) => s + a.saldo_atual, 0));
  const dc = r2(journal.reduce((s, e) => s + e.debito - e.credito, 0));
  if (Math.abs(total) > 0.05 || Math.abs(dc) > 0.05) throw new Error(`${emp.name}: não fechou (balancete ${total}, razão ${dc})`);

  // orçamento 2026: em cima do realizado de 2025 (ALFA: +12%; BETA: meta de virar o jogo, +8% receita e −6% despesa)
  const valores = {};
  const dre2025 = (codigoDre, mes) => journal.filter((e) => e.data.startsWith(`2025-${mes}`) && String(e.codigo_gerencial).startsWith(codigoDre) && !/^APURACAO DO RESULTADO/.test(e.historico)).reduce((s, e) => s + e.credito - e.debito, 0);
  for (const linha of ["DRE.01", "DRE.02", "DRE.04", "DRE.06", "DRE.07", "DRE.08", "DRE.09", "DRE.14", "DRE.17"]) {
    valores[linha] = {};
    for (let m = 1; m <= 12; m += 1) {
      const real = dre2025(linha, pad(m));
      const ajuste = emp.chave === "alfa" ? 1.12 : linha === "DRE.01" ? 1.08 : real < 0 ? 0.94 : 1.05;
      if (real) valores[linha][`2026-${pad(m)}`] = r2(real * ajuste);
    }
  }
  const agora = new Date().toISOString();
  const orcamentos = [{ id: `orc_modelo_${emp.chave}_2026`, ano: 2026, versao: "Original", principal: true, criadoEm: agora, atualizadoEm: agora, atualizadoPor: "", valores, abertas: [] }];

  const company = {
    id: emp.id, name: emp.name, cnpj: emp.cnpj, codigo: emp.codigo, atividade: "Comércio atacadista de instrumentos e materiais médico-hospitalares (empresa fictícia de demonstração)",
    municipio: "São Paulo", uf: "SP", representanteIds: [], natureRules: { ativo: ["1"], passivo: ["2.1", "2.2"], pl: ["2.3"], resultado: ["9"] }, planoPadraoId: null, responsaveis: [],
    dfcModelo: "padrao", metasIndicadores: {}, createdAt: agora, updatedAt: agora, mappings, dfcOverrides: [], accounts, journalCount: journal.length,
    periodStart: "2026-01-01", periodEnd: "2026-11-30", hideNonOperatingResults: false, excludedNonOperatingCodes: [], dashboardTabs: abasDa(emp.chave), presentations: [], orcamentos,
    lastBalanceteMeta: { inicio: "2026-01-01", fim: "2026-11-30", origem: "dominio", name: "Domínio · 01/01/2026 a 30/11/2026 (fictícia)", accountsCount: accounts.length },
    fechadoAte: "2026-11", ficticia: true,
  };
  return { company, journal, fiscal };
}

// ---------------------------------------------------------------------------------------------------------------
// Resumos que a Central manda (mesmo formato das funções dominio-carga, dominio-notas e apuracao-icms)
function modulos(emp, fiscal) {
  const cnpj = emp.cnpj.replace(/\D/g, "");
  const porAno = (ano) => fiscal.filter((f) => f.mes.startsWith(String(ano)));
  const zeroImp = { ipi: 0, iss: 0, pis: 0, csll: 0, icms: 0, irpj: 0, cofins: 0, outros: 0, simples: 0 };
  const linhaCarga = (rotulo, lista) => {
    const s = (k) => r2(lista.reduce((t, f) => t + f[k], 0));
    const fat = { total: r2(s("vendas") + s("servicos")), vendas: s("vendas"), servicos: s("servicos"), notasVendas: lista.reduce((t, f) => t + f.notasVenda, 0), outrasSaidas: r2(s("vendas") * 0.03), notasServicos: lista.reduce((t, f) => t + f.notasServico, 0) };
    const icmsAPagar = r2(lista.reduce((t, f) => t + Math.max(0, f.icmsDeb - f.compIcms), 0));
    const pisCof = (k, aliq) => r2(lista.reduce((t, f) => t + f[k] - (f.compras * aliq), 0));
    const imp = { ...zeroImp, icms: icmsAPagar, iss: s("iss"), pis: Math.max(0, pisCof("pisDeb", 0.0165)), cofins: Math.max(0, pisCof("cofinsDeb", 0.076)), irpj: s("irpj"), csll: s("csll") };
    const impTotal = r2(Object.values(imp).reduce((t, v) => t + v, 0));
    const ret = { pcc: r2(s("servicos") * 0.0465 * 0.3), irrf: r2(s("servicos") * 0.015 * 0.3), iss_ret: 0, icms_ret: 0, inss_ret: 0 };
    const folha = { fgts: s("fgts"), inss_folha: s("inss"), irrf_folha: r2(s("folha") * 0.045), outras_folha: r2(s("folha") * 0.01) };
    return {
      mes: rotulo, fat, imp, ret, folha, reforma: { cbs: 0, ibs: 0 }, contabil: { ...zeroImp }, impTotal, retTotal: r2(Object.values(ret).reduce((t, v) => t + v, 0)),
      folhaTotal: r2(Object.values(folha).reduce((t, v) => t + v, 0)), contabilTotal: 0, naoClassificados: {}, carga: fat.total ? impTotal / fat.total : 0,
    };
  };
  const carga = [2025, 2026].map((ano) => {
    const lista = porAno(ano);
    return {
      ano, cnpj, company_codigo: emp.codigo,
      dados: {
        // sempre 12 meses e 4 trimestres (mês que ainda não veio = zerado, igual à Central)
        meses: Array.from({ length: 12 }, (_, i) => `${ano}-${pad(i + 1)}`).map((mes) => linhaCarga(mes, lista.filter((f) => f.mes === mes))),
        trimestres: [1, 2, 3, 4].map((t) => linhaCarga(`${ano}-T${t}`, lista.filter((f) => Math.ceil(Number(f.mes.slice(5)) / 3) === t))),
        ano_total: linhaCarga(String(ano), lista),
        grupos: [{ id: "iss", nome: "ISS" }, { id: "icms", nome: "ICMS (com DIFAL, ST, antecipação e fundos)" }, { id: "ipi", nome: "IPI" }, { id: "pis", nome: "PIS" }, { id: "cofins", nome: "COFINS" }, { id: "csll", nome: "CSLL" }, { id: "irpj", nome: "IRPJ" }, { id: "simples", nome: "Simples Nacional" }, { id: "outros", nome: "Outros (FUNRURAL, CPRB, CIDE)" }],
        gruposRet: [{ id: "irrf", nome: "IRRF retido" }, { id: "pcc", nome: "PIS/COFINS/CSLL retidos" }, { id: "inss_ret", nome: "INSS retido" }, { id: "iss_ret", nome: "ISS retido" }, { id: "icms_ret", nome: "ICMS retido" }],
        gruposFolha: [{ id: "inss_folha", nome: "INSS (folha)" }, { id: "fgts", nome: "FGTS" }, { id: "irrf_folha", nome: "IRRF (folha)" }, { id: "outras_folha", nome: "PIS folha e contribuições" }],
        contabilContas: [],
      },
    };
  });
  const notas = [2025, 2026].map((ano) => ({
    ano, cnpj, company_codigo: emp.codigo,
    dados: {
      linhas: porAno(ano).flatMap((f) => [
        { m: f.mes, t: "S", a: 1, n: "VENDA DE MERCADORIA DENTRO DO ESTADO", notas: Math.round(f.notasVenda * 0.62), vcon: r2(f.vendas * 0.6), vprod: r2(f.vendas * 0.6), itens: f.notasVenda * 3, qtd: f.notasVenda * 11 },
        { m: f.mes, t: "S", a: 2, n: "VENDA DE MERCADORIA FORA DO ESTADO", notas: Math.round(f.notasVenda * 0.38), vcon: r2(f.vendas * 0.4), vprod: r2(f.vendas * 0.4), itens: f.notasVenda * 2, qtd: f.notasVenda * 7 },
        { m: f.mes, t: "S", a: 5, n: "REMESSA EM CONSIGNACAO", notas: 6, vcon: r2(f.vendas * 0.03), vprod: r2(f.vendas * 0.03), itens: 14, qtd: 40 },
        { m: f.mes, t: "V", a: 20, n: "PRESTACAO DE SERVICOS DE ASSISTENCIA TECNICA", notas: f.notasServico, vcon: f.servicos, vprod: f.servicos, itens: f.notasServico, qtd: null },
        { m: f.mes, t: "E", a: 101, n: "COMPRA DE MERCADORIA PARA REVENDA", notas: f.notasCompra, vcon: f.compras, vprod: r2(f.compras * 0.97), itens: f.notasCompra * 5, qtd: f.notasCompra * 30 },
        { m: f.mes, t: "E", a: 107, n: "COMPRA DE USO E CONSUMO", notas: 9, vcon: r2(f.compras * 0.012), vprod: r2(f.compras * 0.012), itens: 21, qtd: 140 },
        { m: f.mes, t: "E", a: 130, n: "DEVOLUCAO DE VENDA", notas: Math.max(1, Math.round(f.devolucao / 6000)), vcon: f.devolucao, vprod: f.devolucao, itens: 4, qtd: 9 },
      ]),
    },
  }));
  const icms = [2025, 2026].map((ano) => ({
    ano, cnpj, nome: emp.name,
    dados: {
      cnpj, nome: emp.name, ano: String(ano), saldoInicial: null, geradoEm: new Date().toISOString(),
      meses: porAno(ano).map((f) => {
        const saldo = r2(f.icmsDeb - f.icmsCred - f.credAntIcms);
        return {
          mes: f.mes.slice(5), temNotas: true, credAnt: f.credAntIcms, creditos: f.icmsCred, debitos: f.icmsDeb, difalDebito: 0, difalCredito: 0, ajusteDebito: 0, ajusteCredito: 0,
          transferenciasRecebidas: 0, transferidoParaMatriz: null, saldo, aRecolher: saldo > 0 ? saldo : 0, credor: saldo < 0 ? -saldo : 0,
          detalhe: detalheIcmsFicticio(f, emp),
        };
      }),
    },
  }));
  return { company_id: emp.id, carga, notas, icms };
}

// Abertura do mês da apuração de ICMS (mesmo formato do detalhe que a Central manda): reparte débitos e créditos do mês por CFOP, alíquota,
// cliente/fornecedor, produto e maiores notas. Fictício e determinístico (varia com o mês). A soma por CFOP bate com débitos e créditos.
const PRODUTOS_ICMS = [
  ["90181980", "MONITOR MULTIPARAMETROS 12 POL", 0.3], ["90219081", "VALVULA CARDIACA BIOLOGICA 25MM", 0.22], ["90219012", "STENT VASCULAR CORONARIO 3.0X18MM", 0.14],
  ["90213930", "PROTESE VASCULAR DACRON 8MM", 0.12], ["90183119", "SERINGA DESCARTAVEL 10ML (CX 100)", 0.07], ["90183929", "CATETER BALAO PTCA 2.5X20MM", 0.06],
  ["94032090", "MESA AUXILIAR INOX 60X40", 0.05], ["40151900", "LUVA DE PROCEDIMENTO NITRILICA (CX 100)", 0.04],
];
function detalheIcmsFicticio(f, emp) {
  const i = Number(f.mes.slice(5)) + Number(f.mes.slice(0, 4)) * 12;
  const varia = (k) => 1 + 0.18 * Math.sin(i * 1.7 + k * 2.3);
  // reparte o total pelos pesos (com variação), fechando o último no centavo
  const repartir = (total, pesos) => {
    const w = pesos.map((p, k) => p * varia(k)), soma = w.reduce((a, b) => a + b, 0);
    const out = w.map((x) => r2((total * x) / soma));
    out[out.length - 1] = r2(total - out.slice(0, -1).reduce((a, b) => a + b, 0));
    return out;
  };
  const beta = String(emp.id).includes("beta");
  // [CFOP, alíquota, peso, notas (fator)]
  const saidas = [["5102", 18, 0.55, 3.1], ["6102", 12, 0.3, 2.2], ["6108", 7, 0.07, 0.5], ["5917", 18, 0.05, 0.6], ["6102", 4, 0.03, 0.3]];
  const entradas = [["1102", 18, 0.46, 0.8], ["2102", 12, 0.34, 0.6], ["3102", 4, 0.12, 0.08], ["1202", 18, 0.05, 0.3], ["2102", 7, 0.03, 0.1]];
  const cfop = [], aliqMap = new Map();
  const montar = (lista, total, dir, nNotas) => {
    const vals = repartir(total, lista.map((x) => x[2]));
    lista.forEach(([c, al, , nf], k) => {
      const icms = vals[k], base = r2(icms / (al / 100)), notas = Math.max(1, Math.round((nNotas * nf) / 4));
      const existente = cfop.find((x) => x.cfop === c && x.dir === dir);
      if (existente) Object.assign(existente, { icms: r2(existente.icms + icms), base: r2(existente.base + base), valor: r2(existente.valor + base), notas: existente.notas + notas, itens: existente.itens + notas * 3 });
      else cfop.push({ cfop: c, dir, notas, itens: notas * 3, valor: base, base, icms });
      const ka = dir + "|" + al, a = aliqMap.get(ka) || { aliq: al, dir, base: 0, icms: 0 };
      a.base = r2(a.base + base); a.icms = r2(a.icms + icms); aliqMap.set(ka, a);
    });
  };
  montar(saidas, f.icmsDeb, "s", f.notasVenda);
  montar(entradas, f.icmsCred, "e", f.notasCompra);
  const docCli = (k) => `981000${String(k + 1).padStart(2, "0")}000100`, docFor = (k) => `982000${String(k + 1).padStart(2, "0")}000100`;
  const cli = CLIENTES.filter((c) => !c[1].includes("(FICTICIO)")), icmsCli = repartir(f.icmsDeb, cli.map((c) => c[2]));
  const icmsFor = repartir(f.icmsCred, FORNECEDORES.map((x) => x[2]));
  const contrapartes = [
    ...FORNECEDORES.map((x, k) => ({ dir: "e", doc: docFor(k), nome: x[1], notas: Math.max(1, Math.round(f.notasCompra * x[2])), valor: r2(icmsFor[k] / 0.15), icms: icmsFor[k] })),
    ...cli.map((c, k) => ({ dir: "s", doc: docCli(k), nome: c[1], notas: Math.max(1, Math.round(f.notasVenda * c[2])), valor: r2(icmsCli[k] / 0.14), icms: icmsCli[k] })),
  ];
  const ps = repartir(f.icmsDeb, PRODUTOS_ICMS.map((p) => p[2])), pe = repartir(f.icmsCred, PRODUTOS_ICMS.map((p, k) => p[2] * (k < 4 ? 1.1 : 0.8)));
  const ncm = [
    ...PRODUTOS_ICMS.map(([n, d], k) => ({ dir: "e", ncm: n, descricao: d, valor: r2(pe[k] / 0.15), icms: pe[k] })),
    ...PRODUTOS_ICMS.map(([n, d], k) => ({ dir: "s", ncm: n, descricao: d, valor: r2(ps[k] / 0.14), icms: ps[k] })),
  ];
  const dia = (k) => `${f.mes}-${String(3 + ((k * 7 + i) % 25)).padStart(2, "0")}`;
  const maiores = [
    ...[0, 1, 2, 3, 4, 5].map((k) => ({ dir: "e", numero: String(41000 + i * 13 + k), data: dia(k), doc: docFor(k % FORNECEDORES.length), nome: FORNECEDORES[k % FORNECEDORES.length][1], valor: r2((f.icmsCred * (0.09 - k * 0.01)) / 0.15), icms: r2(f.icmsCred * (0.09 - k * 0.01)) })),
    ...[0, 1, 2, 3, 4, 5].map((k) => ({ dir: "s", numero: String(8000 + i * 29 + k), data: dia(k + 3), doc: docCli(k % cli.length), nome: cli[k % cli.length][1], valor: r2((f.icmsDeb * (0.06 - k * 0.007)) / 0.14), icms: r2(f.icmsDeb * (0.06 - k * 0.007)) })),
  ];
  return {
    notas: { entrada: f.notasCompra, saida: f.notasVenda, canceladas: beta ? 3 + (i % 3) : i % 2 },
    cfop: cfop.sort((a, b) => b.icms - a.icms), aliq: [...aliqMap.values()].sort((a, b) => b.icms - a.icms), contrapartes, ncm, maiores,
    fora: beta
      ? { semCadastro: { qtd: 4 + (i % 5), icms: r2(f.icmsCred * 0.012) }, cfopExcluido: { qtd: 2, icms: r2(f.icmsCred * 0.004) }, usoConsumo: { qtd: 6 + (i % 4), icms: r2(f.icmsCred * 0.009) }, st: r2(f.icmsDeb * 0.02) }
      : { semCadastro: { qtd: 0, icms: 0 }, cfopExcluido: { qtd: 0, icms: 0 }, usoConsumo: { qtd: 3, icms: r2(f.icmsCred * 0.004) }, st: 0 },
    ajustes: [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
export async function gerarEmpresasModelo(plano) {
  return EMPRESAS.map((emp) => {
    const { company, journal, fiscal } = montar(emp, plano);
    return { emp, company, journal, modulos: modulos(emp, fiscal) };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith("gerar-empresas-modelo.mjs")) {
  const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
  const { parseCsv } = await import(new URL("../src/importers/csv.js", import.meta.url).href);
  const plano = parseCsv(fs.readFileSync(path.join(ROOT, "public/data/plano_gerencial_padrao.csv"), "utf8"));
  const saida = process.argv[2] || ".";
  fs.mkdirSync(saida, { recursive: true });
  for (const { emp, company, journal, modulos: mod } of await gerarEmpresasModelo(plano)) {
    const zip = new JSZip();
    zip.file("empresa.json", JSON.stringify({ version: 1, tipo: "backup-empresa", exportedAt: new Date().toISOString(), company, journal }));
    fs.writeFileSync(path.join(saida, `backup_${emp.chave}.zip`), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    fs.writeFileSync(path.join(saida, `modulos_${emp.chave}.json`), JSON.stringify(mod));
    const res = (ano) => journal.filter((e) => e.data.startsWith(ano) && e.classificacao.startsWith("9.") && !/^APURACAO DO RESULTADO/.test(e.historico)).reduce((s, e) => s + e.credito - e.debito, 0);
    const rec = (ano) => journal.filter((e) => e.data.startsWith(ano) && e.classificacao.startsWith("9.1.1")).reduce((s, e) => s + e.credito - e.debito, 0);
    const banco = company.accounts.filter((a) => a.classificacao.startsWith("1.1.1.") && a.tipo_sintetica === "nao").reduce((s, a) => s + a.saldo_atual, 0);
    console.log(`${emp.name}: ${journal.length} linhas de razão, ${company.accounts.length} contas · receita 2025 ${r2(rec("2025"))} / 2026 ${r2(rec("2026"))} · resultado 2025 ${r2(res("2025"))} / 2026 ${r2(res("2026"))} · disponível 30/11/2026 ${r2(banco)}`);
  }
}
