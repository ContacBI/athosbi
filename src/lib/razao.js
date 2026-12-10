// Razão das contas escolhidas (Gerar relatórios → Razão das contas): a lista de contas pra marcar e, de cada conta marcada, os lançamentos do período
// da tela com contrapartida e saldo. No grupo, a mesma conta (mesmo código e nome) das empresas é uma só, com a empresa em cada lançamento.
import { state } from "../data/useStore.js";
import { mappingByClassification } from "../data/store.js";
import { balanceteCobrePeriodo, balanceteDoPeriodo, codigoDeExibicao, comparableAccountName, counterpartsForEntry, filteredJournal, journalByCompanyAndDate } from "../data/calculations.js";

const r2 = (valor) => Math.round((Number(valor) || 0) * 100) / 100;
const digitos = (codigo) => String(codigo || "").replace(/\D/g, "");
// A classificação da Domínio é posicional (1.1.10.200.7 fica dentro de 1.1.1): a ordem é a dos dígitos como texto, não a numérica por parte.
export const emOrdem = (a, b) => digitos(a.codigo).localeCompare(digitos(b.codigo)) || String(a.nome).localeCompare(String(b.nome), "pt-BR");
const nomeDoLancamento = (entry) => entry.descricao_conta || entry.nome_conta || entry.categoria_gerencial || codigoDeExibicao(entry.classificacao);

/** Contas (analíticas) que dá pra marcar e os grupos (sintéticas) do plano de contas. */
export function contasDoRazao() {
  const balancete = balanceteDoPeriodo();
  const dePara = mappingByClassification();
  // contas diferentes com a MESMA classificação (o razão só traz a classificação): viram uma só, com os saldos somados
  const porClassificacao = new Map();
  const junta = (classificacao, dados) => {
    let parte = porClassificacao.get(classificacao);
    if (!parte) {
      parte = { classificacao, companyId: dados.companyId || "", companyName: dados.companyName || "", nomes: [], saldoAnterior: 0 };
      porClassificacao.set(classificacao, parte);
    }
    if (dados.nome && !parte.nomes.includes(dados.nome)) parte.nomes.push(dados.nome);
    parte.saldoAnterior = r2(parte.saldoAnterior + (Number(dados.saldoAnterior) || 0));
  };
  balancete
    .filter((account) => account.tipo_sintetica === "nao")
    .forEach((account) => junta(String(account.classificacao || ""), { companyId: account.companyId, companyName: account.companyName, nome: account.nome_conta || account.descricao, saldoAnterior: account.saldo_anterior }));
  filteredJournal().forEach((entry) => {
    const classificacao = String(entry.classificacao || "");
    if (!porClassificacao.has(classificacao)) junta(classificacao, { companyId: entry.companyId, companyName: entry.companyName, nome: nomeDoLancamento(entry) });
  });

  const contas = new Map();
  porClassificacao.forEach((parte) => {
    const codigo = codigoDeExibicao(parte.classificacao);
    const nome = parte.nomes.length > 2 ? `${parte.nomes.slice(0, 2).join(" / ")} e outras ${parte.nomes.length - 2}` : parte.nomes.join(" / ") || codigo;
    const chave = `${codigo}|${comparableAccountName(nome)}`;
    if (!contas.has(chave)) contas.set(chave, { chave, codigo, nome, demonstrativo: "", partes: [] });
    const conta = contas.get(chave);
    conta.demonstrativo = conta.demonstrativo || dePara.get(parte.classificacao)?.demonstrativo || "";
    conta.partes.push(parte);
  });

  const grupos = new Map();
  balancete
    .filter((account) => account.tipo_sintetica === "sim")
    .forEach((account) => {
      const codigo = codigoDeExibicao(account.classificacao);
      if (digitos(codigo) && !grupos.has(codigo)) grupos.set(codigo, { codigo, nome: account.nome_conta || account.descricao || codigo });
    });
  return { contas: [...contas.values()].sort(emOrdem), grupos: [...grupos.values()].sort(emOrdem) };
}

/** Contas que estão dentro de um grupo (pelo começo da classificação, só dígitos — como no balancete da Domínio). */
export const contasDoGrupo = (grupo, contas) => contas.filter((conta) => digitos(conta.codigo).startsWith(digitos(grupo.codigo)));

/** O razão das contas marcadas (`chaves`). `empresaId` = só uma empresa do grupo. Conta sem lançamento e sem saldo fica de fora. */
export function montarRazao(chaves, { empresaId = "" } = {}) {
  const { contas } = contasDoRazao();
  const comSaldo = balanceteCobrePeriodo();
  const porClassificacao = new Map();
  filteredJournal().forEach((entry) => {
    const classificacao = String(entry.classificacao || "");
    if (!porClassificacao.has(classificacao)) porClassificacao.set(classificacao, []);
    porClassificacao.get(classificacao).push(entry);
  });
  const porDia = journalByCompanyAndDate();

  return contas
    .filter((conta) => chaves.has(conta.chave))
    .map((conta) => {
      const partes = empresaId ? conta.partes.filter((parte) => parte.companyId === empresaId) : conta.partes;
      const entradas = partes
        .flatMap((parte) => porClassificacao.get(parte.classificacao) || [])
        .sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.companyName || "").localeCompare(String(b.companyName || ""), "pt-BR"));
      const saldoAnterior = comSaldo ? r2(partes.reduce((soma, parte) => soma + parte.saldoAnterior, 0)) : 0;
      let saldo = saldoAnterior;
      const linhas = entradas.map((entry) => {
        saldo = r2(saldo + Number(entry.debito || 0) - Number(entry.credito || 0));
        const contrapartida = counterpartsForEntry(entry, porDia.get(`${entry.companyId || ""}|${entry.data || ""}`)).map(nomeDoLancamento).join(" · ");
        return { data: entry.data, empresa: entry.companyName || "", historico: entry.historico || "", contrapartida, debito: Number(entry.debito || 0), credito: Number(entry.credito || 0), saldo };
      });
      return {
        codigo: conta.codigo,
        nome: conta.nome,
        comSaldo,
        saldoAnterior,
        saldoFinal: saldo,
        debitos: r2(linhas.reduce((soma, linha) => soma + linha.debito, 0)),
        creditos: r2(linhas.reduce((soma, linha) => soma + linha.credito, 0)),
        linhas,
      };
    })
    .filter((conta) => conta.linhas.length || Math.abs(conta.saldoAnterior) >= 0.005);
}

/** Roda `montarRazao` pra cada empresa do grupo e pro consolidado: [{ nome, grupo: bool, contas }]. Sem grupo, um item só. */
export function arquivosDoRazao(chaves, { nome, empresas = [] }) {
  const consolidado = { nome, grupo: empresas.length > 0, contas: montarRazao(chaves) };
  const porEmpresa = empresas.map((empresa) => ({ nome: empresa.name, grupo: false, contas: montarRazao(chaves, { empresaId: empresa.id }) }));
  return [consolidado, ...porEmpresa].filter((arquivo) => arquivo.contas.length);
}

export const periodoDoRazao = () => ({ inicio: state.periodStart, fim: state.periodEnd });
