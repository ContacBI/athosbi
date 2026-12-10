// Demonstrativos de um grupo com uma coluna por empresa (opção "Mostrar por empresa"). Cada coluna é a empresa calculada como se estivesse aberta
// sozinha — mesmo motor, mesmo período e mesmas opções da tela —, então a soma das colunas é o Total (o consolidado que a tela já mostra).
import { state } from "../data/store.js";
import { analyticRowsForLine, buildReportTree, comparableAccountName } from "../data/calculations.js";
import { mappingByClassification } from "../data/store.js";
import { remapJournal } from "./companies.js";
import { columnValue } from "./reportColumns.js";

// Refazer o razão de cada empresa a cada clique na árvore é caro: guarda enquanto o razão e o De/Para forem os mesmos.
const razaoGuardado = new WeakMap();
function razaoDaEmpresa(company) {
  const journal = company.journal || [];
  const mappings = company.mappings || [];
  const guardado = razaoGuardado.get(journal);
  if (guardado && guardado.mappings === mappings) return guardado.result;
  const result = remapJournal(journal, mappings);
  razaoGuardado.set(journal, { mappings, result });
  return result;
}

// Mutação direta do `state` (sem setData): a troca e a volta acontecem dentro desta chamada, nenhum componente renderiza no meio (igual groupExport.js).
function naEmpresa(company, builder) {
  const antes = { accounts: state.accounts, journal: state.journal, mappings: state.mappings, activeGroupId: state.activeGroupId, activeCompanyId: state.activeCompanyId };
  try {
    Object.assign(state, { accounts: company.accounts || [], mappings: company.mappings || [], journal: razaoDaEmpresa(company), activeGroupId: null, activeCompanyId: company.id });
    return builder();
  } finally {
    Object.assign(state, antes);
  }
}

// `rows` = linhas da tela do grupo (consolidado). Devolve, por empresa, a lista de valores na mesma ordem das linhas. Linha de conta (analítica) é
// casada pela linha do plano em que está + o nome da conta — a mesma regra que junta as contas das empresas no consolidado.
export function valoresPorEmpresa(tab, rows, companies) {
  const coluna = tab === "BP" ? "ending" : "saldo";
  const valorDe = (row) => (row ? Number(columnValue(row, coluna, { tab }) || 0) : 0);
  // a linha do plano de cada conta sai do De/Para do grupo (antes da troca): na busca a conta aparece sem a linha dela por cima
  const primeira = (row) => (Array.isArray(row.classificacao) ? row.classificacao[0] : row.classificacao);
  const dePara = mappingByClassification();
  const linhaDaConta = rows.map((row) => (row.kind === "synthetic" ? "" : dePara.get(primeira(row))?.codigo_gerencial || ""));
  return companies.map((company) =>
    naEmpresa(company, () => {
      const linhas = new Map(buildReportTree(tab).map((row) => [row.codigo_gerencial, row]));
      const contasDaLinha = new Map();
      const contas = (codigo) => {
        if (!contasDaLinha.has(codigo)) {
          const porNome = new Map();
          const linha = linhas.get(codigo);
          for (const conta of linha ? analyticRowsForLine(linha) : []) {
            const nome = comparableAccountName(conta.nome_conta || conta.descricao || conta.classificacao);
            porNome.set(nome, (porNome.get(nome) || 0) + valorDe(conta));
          }
          contasDaLinha.set(codigo, porNome);
        }
        return contasDaLinha.get(codigo);
      };
      return rows.map((row, i) => {
        if (row.kind === "synthetic") return valorDe(linhas.get(row.codigo_gerencial));
        return contas(linhaDaConta[i]).get(comparableAccountName(row.nome_conta || row.descricao || primeira(row))) || 0;
      });
    })
  );
}
