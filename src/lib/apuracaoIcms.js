import { supabase } from "./supabaseClient.js";

// Apuração de ICMS (Ferramentas): o quadro mês a mês da apuração de ICMS da Central (módulo Fiscal), mandado pela função apuracao-icms. Fica em
// public.apuracao_icms, uma linha por empresa do portal, CNPJ (cada filial fiscal da mesma raiz) e ano. Aqui é só leitura.
//
// dados = { cnpj, nome, ano, saldoInicial, geradoEm, meses: [Mes] }
// Mes = { mes: "MM", temNotas, credAnt, creditos, debitos, difalDebito, difalCredito, ajusteDebito, ajusteCredito, transferenciasRecebidas,
//         transferidoParaMatriz: number | null, saldo, aRecolher, credor }
// saldo = débitos + DIFAL déb. + ajustes déb. − créditos − DIFAL créd. − ajustes créd. − saldo credor anterior (positivo = a recolher, negativo = credor).

// Empresas com a apuração de ICMS na Central (raiz do CNPJ): Micromedical e Ponto Mix, e as empresas modelo fictícias ALFA e BETA. Outra que passe a ter: é só incluir a raiz aqui.
export const RAIZES_APURACAO_ICMS = ["07326871", "53700288", "99888777", "99888666"];

export async function fetchApuracaoIcms(companyIds) {
  const ids = (companyIds || []).filter(Boolean);
  if (!ids.length) return [];
  const { data, error } = await supabase.from("apuracao_icms").select("company_id, cnpj, ano, nome, dados, synced_at").in("company_id", ids);
  if (error) throw error;
  // num grupo, empresas da mesma raiz recebem a mesma linha: fica uma por CNPJ e ano
  const unicas = new Map();
  for (const linha of data || []) {
    const chave = `${linha.cnpj}|${linha.ano}`;
    const atual = unicas.get(chave);
    if (!atual || String(linha.synced_at) > String(atual.synced_at)) unicas.set(chave, linha);
  }
  return [...unicas.values()];
}

export const NOMES_MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const CAMPOS = ["credAnt", "creditos", "debitos", "difalDebito", "difalCredito", "ajusteDebito", "ajusteCredito", "transferenciasRecebidas"];
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export const cnpjFormatado = (cnpj) => String(cnpj || "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

/** Rótulo curto da filial: "Matriz" ou "Filial 0003" (pelo número depois da barra do CNPJ). */
export function rotuloDaFilial(cnpj) {
  const ordem = String(cnpj || "").slice(8, 12);
  return ordem === "0001" ? "Matriz" : `Filial ${ordem}`;
}

/** Total das filiais mês a mês: débitos, créditos, DIFAL e ajustes somam; o saldo é o das filiais que NÃO transferiram para a matriz (centralização) — o que foi
 *  transferido já está no saldo da matriz, somar os dois contaria duas vezes. As transferências também ficam fora (entre filiais da mesma empresa). */
export function totalDasFiliais(listaDeDados) {
  const porMes = new Map();
  for (const dados of listaDeDados) {
    for (const m of dados?.meses || []) {
      const t = porMes.get(m.mes) || { mes: m.mes, temNotas: false, saldo: 0, aRecolher: 0, credor: 0, transferidoParaMatriz: null, ...Object.fromEntries(CAMPOS.map((c) => [c, 0])) };
      t.temNotas = t.temNotas || Boolean(m.temNotas);
      for (const c of CAMPOS) if (c !== "transferenciasRecebidas") t[c] = r2(t[c] + (Number(m[c]) || 0));
      if (m.transferidoParaMatriz == null) {
        t.saldo = r2(t.saldo + (Number(m.saldo) || 0));
        t.aRecolher = r2(t.aRecolher + (Number(m.aRecolher) || 0));
        t.credor = r2(t.credor + (Number(m.credor) || 0));
      }
      porMes.set(m.mes, t);
    }
  }
  return { meses: [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes)) };
}

/** Números do topo para os meses mostrados: somas do período e o saldo do último mês. */
export function resumoDoPeriodo(meses) {
  const soma = (c) => r2(meses.reduce((s, m) => s + (Number(m[c]) || 0), 0));
  const ultimo = meses[meses.length - 1] || null;
  return {
    debitos: r2(soma("debitos") + soma("difalDebito") + soma("ajusteDebito")),
    creditos: r2(soma("creditos") + soma("difalCredito") + soma("ajusteCredito")),
    aRecolher: soma("aRecolher"),
    credorFinal: ultimo ? r2(ultimo.credor) : 0,
    ultimoMes: ultimo?.mes || null,
  };
}
