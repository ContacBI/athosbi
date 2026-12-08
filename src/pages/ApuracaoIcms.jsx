import { useEffect, useMemo, useState } from "react";
import { Receipt } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAppState } from "../data/useStore.js";
import { groupCompanies } from "../lib/groups.js";
import { CARTAO, moneyFull } from "../lib/fmtNotas.js";
import { NOMES_MESES, cnpjFormatado, fetchApuracaoIcms, resumoDoPeriodo, rotuloDaFilial, totalDasFiliais } from "../lib/apuracaoIcms.js";

// Apuração de ICMS (Ferramentas, 08/12/2026): o resultado da apuração de ICMS feita na Central, mês a mês — números do topo, gráfico débitos × créditos com a linha
// do saldo e o quadro (saldo credor anterior, créditos, débitos, DIFAL, ajustes, saldo a recolher/credor). Cada filial fiscal da mesma raiz e o total. Só leitura.

const TOTAL = "total";
const mesNome = (mm) => NOMES_MESES[Number(mm) - 1] || mm;
const compacto = (v) => {
  const n = Number(v) || 0, a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
};
const valor = (v) => (Math.abs(Number(v) || 0) < 0.005 ? "—" : moneyFull(v));

function Esqueleto() {
  return (
    <div className="flex w-full animate-pulse flex-col gap-4 p-4 md:p-6">
      <div className="h-24 rounded-2xl bg-surface-muted" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-2xl bg-surface-muted" />)}</div>
      <div className="h-72 rounded-2xl bg-surface-muted" />
    </div>
  );
}

function Numero({ rotulo, valor: v, detalhe, tom }) {
  const cor = tom === "rosa" ? "text-rose-600" : tom === "verde" ? "text-emerald-600" : "text-ink-900";
  return (
    <div className={`${CARTAO} flex min-w-0 flex-col gap-1 px-5 py-4`}>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{rotulo}</span>
      <span className={`text-[22px] font-semibold tabular-nums tracking-tight ${cor}`}>{moneyFull(v)}</span>
      {detalhe && <span className="text-[12px] text-ink-500">{detalhe}</span>}
    </div>
  );
}

function Dica({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-surface-card px-3 py-2 text-[12px] shadow-lg">
      <p className="mb-1 font-semibold text-ink-900">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex justify-between gap-4 text-ink-600">
          <span style={{ color: p.color }}>{p.name}</span>
          <span className="tabular-nums">{moneyFull(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

function Grafico({ meses }) {
  const dados = meses.map((m) => ({
    rotulo: mesNome(m.mes),
    debitos: (m.debitos || 0) + (m.difalDebito || 0) + (m.ajusteDebito || 0),
    creditos: (m.creditos || 0) + (m.difalCredito || 0) + (m.ajusteCredito || 0),
    saldo: m.saldo || 0,
  }));
  return (
    <div className="h-[300px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={dados} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: "var(--color-ink-400)" }} axisLine={{ stroke: "var(--color-line)" }} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "var(--color-ink-400)" }} tickFormatter={compacto} axisLine={false} tickLine={false} width={56} />
          <Tooltip content={<Dica />} cursor={{ fill: "var(--color-surface-muted)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="debitos" name="Débitos" fill="#5b8def" radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Bar dataKey="creditos" name="Créditos" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Line dataKey="saldo" name="Saldo (+ a recolher / − credor)" type="monotone" stroke="#e8691f" strokeWidth={2.5} dot={{ r: 3 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const COLUNAS = [
  ["credAnt", "Saldo credor anterior"],
  ["creditos", "Créditos"],
  ["debitos", "Débitos"],
  ["difalDebito", "DIFAL débito"],
  ["difalCredito", "DIFAL crédito"],
  ["ajusteDebito", "Ajustes débito"],
  ["ajusteCredito", "Ajustes crédito"],
  ["transferencias", "Transferências"],
  ["aRecolher", "ICMS a recolher"],
  ["credor", "Saldo credor"],
];

function Quadro({ meses, ehTotal }) {
  const cols = COLUNAS.filter(([c]) => {
    if (c === "transferencias") return !ehTotal && meses.some((m) => m.transferenciasRecebidas || m.transferidoParaMatriz);
    if (["difalDebito", "difalCredito", "ajusteDebito", "ajusteCredito"].includes(c)) return meses.some((m) => Math.abs(m[c] || 0) >= 0.005);
    return true;
  });
  const celula = (m, c) => {
    if (c === "transferencias") {
      if (m.transferidoParaMatriz != null) return <span className="text-ink-500">→ matriz {moneyFull(m.transferidoParaMatriz)}</span>;
      return valor(m.transferenciasRecebidas);
    }
    return valor(m[c]);
  };
  const soma = (c) => meses.reduce((s, m) => s + (Number(m[c]) || 0), 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-wider text-ink-400">
            <th className="px-3 py-2">Mês</th>
            {cols.map(([c, nome]) => <th key={c} className="px-3 py-2 text-right">{nome}</th>)}
          </tr>
        </thead>
        <tbody>
          {meses.map((m) => (
            <tr key={m.mes} className="border-b border-line/60 hover:bg-surface-muted/50">
              <td className="px-3 py-2 font-medium text-ink-800">{mesNome(m.mes)}{!m.temNotas && <span className="ml-1.5 text-[10.5px] font-normal text-ink-400">sem notas</span>}</td>
              {cols.map(([c]) => (
                <td key={c} className={`px-3 py-2 text-right tabular-nums ${c === "aRecolher" && m.aRecolher ? "font-semibold text-rose-600" : c === "credor" && m.credor ? "font-semibold text-emerald-600" : "text-ink-700"}`}>{celula(m, c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-ink-900">
            <td className="px-3 py-2">Total</td>
            {cols.map(([c]) => (
              <td key={c} className="px-3 py-2 text-right tabular-nums">
                {["credAnt", "transferencias"].includes(c) ? "" : c === "credor" ? valor(meses[meses.length - 1]?.credor) : valor(soma(c))}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default function ApuracaoIcms() {
  const state = useAppState();
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  const grupo = state.activeGroupId ? state.groups.find((item) => item.id === state.activeGroupId) : null;
  const membros = useMemo(() => (grupo ? groupCompanies(grupo) : company ? [company] : []), [grupo, company, state.companies]);
  const idsMembros = membros.map((m) => m.id).join(",");
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState("");
  const [ano, setAno] = useState(null);
  const [foco, setFoco] = useState(TOTAL);

  useEffect(() => {
    if (!membros.length) return undefined;
    let ativo = true;
    setLinhas(null);
    setErro("");
    fetchApuracaoIcms(membros.map((m) => m.id))
      .then((l) => ativo && setLinhas(l))
      .catch((err) => {
        console.error("Falha ao ler a apuração de ICMS:", err);
        if (ativo) setErro("Não consegui carregar a apuração de ICMS agora. Tente de novo.");
      });
    return () => { ativo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsMembros]);

  const anos = useMemo(() => [...new Set((linhas || []).map((l) => l.ano))].sort((a, b) => b - a), [linhas]);
  useEffect(() => {
    if (anos.length && !anos.includes(ano)) setAno(anos[0]);
  }, [anos, ano]);
  const doAno = useMemo(() => (linhas || []).filter((l) => l.ano === ano).sort((a, b) => a.cnpj.localeCompare(b.cnpj)), [linhas, ano]);
  const filiais = doAno.length > 1;
  useEffect(() => {
    if (!filiais && foco !== TOTAL) setFoco(TOTAL);
    if (filiais && foco !== TOTAL && !doAno.some((l) => l.cnpj === foco)) setFoco(TOTAL);
  }, [doAno, filiais, foco]);

  const atual = useMemo(() => {
    if (!doAno.length) return null;
    if (!filiais) return doAno[0].dados;
    if (foco === TOTAL) return totalDasFiliais(doAno.map((l) => l.dados));
    return doAno.find((l) => l.cnpj === foco)?.dados || null;
  }, [doAno, filiais, foco]);
  const meses = atual?.meses || [];
  const resumo = resumoDoPeriodo(meses);
  const atualizado = doAno.map((l) => l.synced_at).filter(Boolean).sort().pop();

  if (erro) return <div className="p-6 text-[13px] text-rose-600">{erro}</div>;
  if (!linhas) return <Esqueleto />;

  return (
    <div className="flex w-full flex-col gap-5 p-4 md:p-6">
      <div className={`${CARTAO} flex flex-col gap-4 p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-accent-600">Fiscal</span>
            <h1 className="mt-1 flex items-center gap-2 text-[22px] font-semibold tracking-tight text-ink-900"><Receipt size={20} className="text-accent-600" /> Apuração de ICMS</h1>
            {atualizado && <p className="mt-1 text-[12px] text-ink-400">Atualizado em {new Date(atualizado).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>}
          </div>
          {anos.length > 0 && (
            <div className="flex items-center gap-1.5">
              {anos.map((a) => (
                <button key={a} type="button" onClick={() => setAno(a)} className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold ${ano === a ? "border-accent-500 bg-accent-500 text-white" : "border-line bg-surface-card text-ink-600 hover:border-accent-500/40"}`}>{a}</button>
              ))}
            </div>
          )}
        </div>
        {filiais && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
            {[{ cnpj: TOTAL }, ...doAno].map((l) => (
              <button key={l.cnpj} type="button" onClick={() => setFoco(l.cnpj)} title={l.cnpj === TOTAL ? "Todas as filiais" : `${l.nome} · ${cnpjFormatado(l.cnpj)}`}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${foco === l.cnpj ? "border-accent-500 bg-accent-500 text-white shadow-sm" : "border-line bg-surface-card text-ink-600 hover:border-accent-500/40"}`}>
                {l.cnpj === TOTAL ? "Total" : `${rotuloDaFilial(l.cnpj)}${l.nome ? ` · ${l.nome}` : ""}`}
              </button>
            ))}
          </div>
        )}
      </div>

      {!meses.length ? (
        <div className={`${CARTAO} p-6 text-[13px] text-ink-500`}>
          Ainda não chegou a apuração de ICMS {grupo ? "deste grupo" : "desta empresa"}. Ela vem da Central (módulo Fiscal) e atualiza sozinha.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Numero rotulo="Débitos no ano" valor={resumo.debitos} detalhe="saídas + DIFAL + ajustes" />
            <Numero rotulo="Créditos no ano" valor={resumo.creditos} detalhe="entradas + DIFAL + ajustes" tom="verde" />
            <Numero rotulo="ICMS a recolher" valor={resumo.aRecolher} detalhe="soma dos meses" tom="rosa" />
            <Numero rotulo="Saldo credor" valor={resumo.credorFinal} detalhe={resumo.ultimoMes ? `ao fim de ${mesNome(resumo.ultimoMes)}` : ""} tom="verde" />
          </div>
          <div className={`${CARTAO} p-5`}>
            <h2 className="mb-3 text-[14px] font-semibold text-ink-900">Débitos × créditos</h2>
            <Grafico meses={meses} />
          </div>
          <div className={`${CARTAO} p-5`}>
            <h2 className="mb-3 text-[14px] font-semibold text-ink-900">Quadro mês a mês</h2>
            <Quadro meses={meses} ehTotal={filiais && foco === TOTAL} />
            {filiais && foco === TOTAL && doAno.some((l) => (l.dados?.meses || []).some((m) => m.transferidoParaMatriz != null)) && (
              <p className="mt-3 text-[12px] text-ink-500">No total, o saldo das filiais que transferem para a matriz já está no saldo da matriz (centralização) e não entra de novo.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
