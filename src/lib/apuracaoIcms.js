import { supabase } from "./supabaseClient.js";

// Apuração de ICMS (Ferramentas): o quadro mês a mês da apuração de ICMS da Central (módulo Fiscal), mandado pela função apuracao-icms. Fica em
// public.apuracao_icms, uma linha por empresa do portal, CNPJ (cada filial fiscal da mesma raiz) e ano. Aqui é só leitura.
//
// dados = { cnpj, nome, ano, saldoInicial, geradoEm, meses: [Mes] }
// Mes = { mes: "MM", temNotas, credAnt, creditos, debitos, difalDebito, difalCredito, ajusteDebito, ajusteCredito, transferenciasRecebidas,
//         transferidoParaMatriz: number | null, saldo, aRecolher, credor }
// detalhe (08/12/2026, opcional — dados antigos não têm) = { notas: { entrada, saida, canceladas }, cfop: [{ cfop, dir, notas, itens, valor, base, icms }],
//   aliq: [{ aliq, dir, base, icms }], contrapartes: [{ dir, doc, nome, notas, valor, icms }], ncm: [{ dir, ncm, descricao, valor, icms }],
//   maiores: [{ dir, numero, data, doc, nome, valor, icms }], fora: { semCadastro, cfopExcluido, usoConsumo: { qtd, icms }, st }, ajustes: [{ data, rotulo, tipo, valor }] }
//   dir = "e" (entrada, crédito) | "s" (saída, débito). Listas de fornecedores/clientes, NCM e maiores notas vêm só com os maiores de cada mês.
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
      if (m.detalhe) t.detalhes = [...(t.detalhes || []), m.detalhe];
      porMes.set(m.mes, t);
    }
  }
  return {
    meses: [...porMes.values()]
      .sort((a, b) => a.mes.localeCompare(b.mes))
      .map(({ detalhes, ...m }) => ({ ...m, detalhe: detalhes?.length ? juntarDetalhes(detalhes) : null })),
  };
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

/** Junta o detalhe de vários meses (ou de várias filiais no mesmo mês): soma por CFOP, alíquota, fornecedor/cliente e NCM; maiores notas = as maiores de todas.
 *  null quando nenhum tem detalhe (apuração enviada antes de 08/12/2026). */
export function juntarDetalhes(lista) {
  const dets = (lista || []).filter(Boolean);
  if (!dets.length) return null;
  const somar = (campo, chave, numeros) => {
    const mapa = new Map();
    for (const d of dets) for (const x of d[campo] || []) {
      const k = chave(x);
      const atual = mapa.get(k);
      if (!atual) mapa.set(k, { ...x });
      else for (const n of numeros) atual[n] = r2((atual[n] || 0) + (Number(x[n]) || 0));
    }
    return [...mapa.values()].sort((a, b) => b.icms - a.icms);
  };
  const qi = (c) => ({ qtd: dets.reduce((s, d) => s + (Number(d.fora?.[c]?.qtd) || 0), 0), icms: r2(dets.reduce((s, d) => s + (Number(d.fora?.[c]?.icms) || 0), 0)) });
  return {
    meses: dets.length,
    notas: ["entrada", "saida", "canceladas"].reduce((o, c) => ({ ...o, [c]: dets.reduce((s, d) => s + (Number(d.notas?.[c]) || 0), 0) }), {}),
    cfop: somar("cfop", (x) => `${x.dir}|${x.cfop}`, ["notas", "itens", "valor", "base", "icms"]),
    aliq: somar("aliq", (x) => `${x.dir}|${x.aliq}`, ["base", "icms"]),
    contrapartes: somar("contrapartes", (x) => `${x.dir}|${x.doc || x.nome}`, ["notas", "valor", "icms"]),
    ncm: somar("ncm", (x) => `${x.dir}|${x.ncm}`, ["valor", "icms"]),
    maiores: dets.flatMap((d) => d.maiores || []).sort((a, b) => b.icms - a.icms),
    fora: { semCadastro: qi("semCadastro"), cfopExcluido: qi("cfopExcluido"), usoConsumo: qi("usoConsumo"), st: r2(dets.reduce((s, d) => s + (Number(d.fora?.st) || 0), 0)) },
    ajustes: dets.flatMap((d) => d.ajustes || []),
  };
}

/** Rótulo do CFOP: o que a operação é, pelo número (1/2/3 = entrada no estado/fora/exterior; 5/6/7 = saída). */
export function rotuloCfop(cfop) {
  const c = String(cfop || "");
  const origem = { 1: "no estado", 2: "de outro estado", 3: "do exterior", 5: "no estado", 6: "para outro estado", 7: "para o exterior" }[c[0]] || "";
  const resto = c.slice(1);
  const tipo = /^10[12]$/.test(resto) ? (c[0] < "5" ? "Compra" : "Venda")
    : /^1(0[89]|1[0-9])$/.test(resto) ? "Venda (consumidor / entrega futura)"
    : /^20[12]$/.test(resto) ? "Devolução"
    : /^4/.test(resto) ? "Substituição tributária"
    : /^55[6-9]$|^40[7-9]$/.test(resto) ? "Uso e consumo"
    : /^55[0-5]$|^40[6]$/.test(resto) ? "Ativo imobilizado"
    : /^15[0-9]$/.test(resto) ? "Transferência"
    : /^9(1[0-9]|0[0-9])$/.test(resto) ? "Remessa / retorno"
    : /^60[0-9]$/.test(resto) ? "Transferência de saldo"
    : /^35[0-9]$/.test(resto) ? "Frete"
    : "Outras operações";
  return `${tipo} ${origem}`.trim();
}

/** Alíquota efetiva das saídas: ICMS de débito ÷ base das saídas que contaram (do detalhe). */
export function aliquotaEfetiva(detalhe) {
  const s = (detalhe?.cfop || []).filter((c) => c.dir === "s");
  const base = s.reduce((t, c) => t + (Number(c.base) || 0), 0);
  return base > 0 ? (s.reduce((t, c) => t + (Number(c.icms) || 0), 0) / base) * 100 : null;
}
