import { readStoredDensity } from "../lib/density.js";

export const state = {
  // O plano "efetivo" de quem está ativo agora (uma empresa ou grupo) —
  // igual journal/mappings/accounts, troca a cada selectCompany/selectGroup
  // (ver refreshEffectivePlano em lib/planosPadrao.js). É nele que
  // calculations.js, Depara.jsx etc. mexem — nunca editem direto: quem
  // edita de verdade é o plano gerencial global, abaixo.
  plano: [],
  // Nomes das linhas em MAIÚSCULAS (botão "M" do plano padrão de quem está
  // ativo) — ver lib/planCase.js.
  planoMaiusculo: false,
  // O Plano gerencial de verdade (compartilhado por todo mundo) — só ele é
  // lido/escrito por planoStore.js, planoOverrides.js, planoExcel.js e pela
  // tela Parâmetros > Sistema > Plano gerencial. `plano` acima é sempre
  // derivado dele (+ as contas extras do plano padrão de quem está ativo).
  planoGlobal: [],
  // Whether a pre-import snapshot exists to revert a bulk Excel upload —
  // see lib/planoStore.js.
  planoBackupAvailable: false,
  dfcStructure: [],
  dfcRules: [],
  dfcLinks: [],
  companies: [],
  groups: [],
  // Planos padrão (ver lib/planosPadrao.js) — cada empresa segue um deles
  // opcionalmente (company.planoPadraoId); o que uma empresa "enxerga" de
  // plano de contas é sempre o Plano gerencial global + as contas extras
  // do plano padrão dela.
  planosPadrao: [],
  representantes: [],
  // User-edited/created "Indicadores" catalog entries — see lib/indicators.js.
  // Each record either overrides a built-in indicator's id (its formula
  // patched in place) or introduces a brand-new custom one.
  indicatorOverrides: [],
  // Última gravação que falhou ({ message, at }) — aparece num aviso fixo (components/SaveErrorBanner.jsx) até a próxima gravação dar certo.
  saveError: null,
  activeCompanyId: "",
  activeGroupId: "",
  // true só pro(s) e-mail(s) cadastrados em portal_admins (ver lib/access.js
  // isPortalAdmin) — controla se o menu Parâmetros aparece e se as telas de
  // cadastro ficam editáveis. Todo o resto de fato é aplicado pela RLS do
  // Supabase; esta flag é só pra UI não nem oferecer o que o banco recusaria.
  isAdmin: false,
  // Valores reais de quem está logado (isAdmin/isColaborador mudam enquanto a "visão do cliente" está ligada — ver lib/modoEquipe.js).
  realIsAdmin: false,
  realIsColaborador: false,
  // Login de visualização (tabela `visualizadores`, ver supabase/visualizador.sql): enxerga a carteira toda como o cliente vê e não grava nada — o banco recusa a escrita. Também é colaborador (é assim que lê tudo).
  realIsVisualizador: false,
  visaoCliente: false,
  // Equipe no portal do hub: false = vê tudo (o que o cliente não vê aparece marcado); true = simulando o cliente (botão "Ver como cliente").
  clienteSimulado: false,
  // Equipe com o hub: "portal" (vê como o cliente) ou "console" (edita) — ver lib/modoEquipe.js. null = fora disso.
  modoEquipe: null,
  // B.I. dentro do hub: o menu do topo do hub aberto (a setinha do topo do B.I. alterna) — ver hub/HubLayout.jsx.
  topoDoHubAberto: false,
  // Equipe no portal "vendo como" uma pessoa de um cliente: { email, nome, modulos, empresas, grupos } (ver lib/modoEquipe.js).
  pessoaVista: null,
  // Colaborador Restrito (ver lib/colaboradores.js e supabase/schema.sql) —
  // enxerga a carteira inteira e entra em Parâmetros como um admin, mas só
  // edita de fato as empresas onde o próprio e-mail (userEmail abaixo) está
  // em company.responsaveis. Nunca vê Sistema/Colaborar/B.I.
  isColaborador: false,
  // E-mail de quem está logado agora — usado só pra comparar contra
  // company.responsaveis na hora de mostrar/esconder botão de editar.
  userEmail: "",
  // Reforma Tributária (ver lib/modulos.js): se a pessoa é do escritório
  // da Reforma (cadastra/configura as empresas e vê as simulações de todos
  // os clientes — tabela reforma_escritorio, à parte de admin/colaborador)
  // e as empresas da Reforma que ela enxerga ({ id, nome, cnpj, ... } —
  // cadastro próprio, não são as empresas do B.I.).
  isReformaEscritorio: false,
  reformaEmpresas: [],
  // Módulos complementares liberados pra ESTE cliente (ficha em Parâmetros
  // › Acessos, ver lib/modulos.js). null = ainda carregando. Equipe vê
  // todos, independente disto.
  modulosCliente: null,
  // Nome de quem está logado (ficha em Acessos, ou cadastro de admin/
  // colaborador) — a saudação do Início. Vazio = sem nome cadastrado.
  nomeUsuario: "",
  mappings: [],
  // Vínculo DFC por empresa — overrides de qual destino (DFC.OP.CLIENTES
  // etc.) uma conta gerencial usa nesta empresa, por cima do vínculo global
  // (vinculo_gerencial_dfc.csv). Um item por código gerencial: [{
  // codigo_gerencial, destino }]. Ver lib/calculations.js (dfcLinkTarget)
  // e pages/VinculoDfc.jsx.
  dfcOverrides: [],
  accounts: [],
  journal: [],
  // Per-company prefix rules that classify a ledger account's classificacao
  // as Ativo/Passivo/PL/Resultado, so De/Para only offers managerial lines
  // of the same nature — see lib/accountNature.js.
  natureRules: null,
  // true quando o razão da empresa ativa não carregou do Supabase (ver
  // lib/companies.js loadCompanies/selectCompany) — nunca deve ser tratado
  // como "essa empresa não tem lançamento".
  journalLoadFailed: false,
  // true enquanto o razão da empresa ativa ainda está sendo buscado em
  // segundo plano (selectCompany adia essa busca — ver ensureCompanyJournalLoaded
  // em lib/companies.js). Um razão grande em pedaços pode levar dezenas de
  // segundos pra carregar; sem esse sinal a tela mostrava "0 lançamentos"
  // idêntico a uma empresa realmente vazia enquanto ainda carregava — foi
  // exatamente isso que pareceu um diário "sumindo" depois de um F5 na
  // MICROMEDICAL quando na verdade os dados sempre estiveram salvos.
  journalLoading: false,
  // Fração 0..1 do carregamento acima, quando mensurável (razão em pedaços)
  // — null quando não há carregamento em andamento ou o progresso não é
  // conhecido (razão pequeno, lido de uma vez só).
  journalLoadProgress: null,
  view: "empresas",
  selectedLine: null,
  selectedAccount: null,
  expandedLines: new Set(),
  modalAccount: null,
  modalDfcLedger: null,
  selectedDeparaAccount: null,
  selectedDeparaAccounts: new Set(),
  selectedDeparaPlan: null,
  companyConfigId: "",
  selectedIndicator: null,
  breakEvenMode: "contabil",
  economicProfitTarget: 0,
  deparaMode: "pending",
  deparaPlanView: "BP",
  deparaSearch: "",
  planSearch: "",
  search: "",
  periodStart: "",
  periodEnd: "",
  reportCompare: true,
  // Balanço é saldo acumulado (faz sentido carregar o saldo anterior); DRE é
  // fluxo do período (o saldo anterior não significa nada ali) — por isso
  // cada demonstração tem seu próprio padrão, mas ambos continuam togglables.
  showPreviousBalanceBP: true,
  showPreviousBalanceDRE: false,
  // Each statement keeps its own default: BP is a rolling balance (no
  // redundant total), while DRE is a period flow and benefits from a total.
  showReportTotalBP: false,
  showReportTotalDRE: true,
  showReportTotalDFC: false,
  bpMonthlyMode: "accumulated",
  cardGranularity: "month", // colunas dos cartões de demonstração do painel: "month", "bimester" ou "quarter"
  hideZeroNoMovement: true,
  hideNonOperatingResults: false,
  excludedNonOperatingCodes: [],
  horizontalType: "BP",
  verticalType: "BP",
  ebitdaChartType: "evolution",
  exportMode: "synthetic",
  exportLevels: 3,
  // Per-company, fully user-defined workspace: [] means the company starts
  // completely blank. Each entry is { id, name, widgets: [{ id, size }] } —
  // the user creates/names/orders these tabs themselves; nothing is
  // pre-built. widget id matches WIDGET_CATALOG, size is "sm" | "md" | "lg".
  dashboardTabs: [],
  // Apresentações (slides) da empresa/grupo — ver lib/presentations.js e
  // pages/Apresentacoes.jsx. Mesmo caminho de dashboardTabs: entra em
  // selectCompany/selectGroup e sai em persistActiveCompany.
  presentations: [],
  // Orçamento x Realizado (ver lib/budget.js e pages/Orcamento.jsx) —
  // versões por ano, no registro da empresa/grupo como as apresentações.
  orcamentos: [],
  // Como o resumo no celular aparece pra esta empresa/grupo (ver
  // lib/resumoCelular.js) — null = o padrão.
  resumoCelular: null,
  // Biblioteca do escritório (ver lib/officeLibrary.js): pedidos salvos do
  // assistente e slides prontos — valem pra todas as empresas, não ficam
  // no registro de nenhuma.
  assistantFavorites: [],
  slideLibrary: [],
  // Ajuste pessoal de espaçamento das linhas dos demonstrativos — ver
  // lib/density.js. Fica só neste navegador (nunca entra em
  // persistActiveCompany), por isso mora aqui já inicializado do
  // localStorage, não em selectCompany/createCompany como os campos por
  // empresa.
  reportDensity: readStoredDensity(),
  // Demonstrativos de grupo com uma coluna por empresa (pessoal deste computador, como o espaçamento).
  reportByCompany: readStoredByCompany(),
};

export function setData(partial) {
  Object.assign(state, partial);
}

// Cacheados pela referência do array de origem — calculations.js chama
// isso por LANÇAMENTO (gerencialCodeForEntry, via isCashEntry na DFC), e
// remontar o Map inteiro a cada chamada era o que mais pesava num grupo
// grande (225 mil lançamentos levavam ~13s só pra montar o Resumo, com o
// navegador congelado). Toda troca de mappings/plano passa por setData com
// um array NOVO (ninguém muta esses arrays no lugar), então comparar a
// referência basta pra saber quando refazer.
let mappingCache = { source: null, map: null };
let planCache = { source: null, map: null };

function readStoredByCompany() {
  try {
    return localStorage.getItem("athos.reportByCompany") === "1";
  } catch {
    return false;
  }
}

export function mappingByClassification() {
  if (mappingCache.source !== state.mappings) {
    mappingCache = { source: state.mappings, map: new Map(state.mappings.map((row) => [row.classificacao, row])) };
  }
  return mappingCache.map;
}

export function planByCode() {
  if (planCache.source !== state.plano) {
    planCache = { source: state.plano, map: new Map(state.plano.map((row) => [row.codigo_gerencial, row])) };
  }
  return planCache.map;
}
