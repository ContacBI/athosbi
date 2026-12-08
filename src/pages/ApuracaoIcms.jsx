import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Building2, FileText, Layers, Package, Percent, Receipt, Search, ShieldAlert, Users, X } from "lucide-react";
import { Area, AreaChart, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAppState } from "../data/useStore.js";
import { groupCompanies } from "../lib/groups.js";
import { CARTAO, moneyFull } from "../lib/fmtNotas.js";
import {
  NOMES_MESES, aliquotaEfetiva, cnpjFormatado, fetchApuracaoIcms, juntarDetalhes, resumoDoPeriodo, rotuloCfop, rotuloDaFilial, totalDasFiliais,
} from "../lib/apuracaoIcms.js";

// Apuração de ICMS (Ferramentas, 08/12/2026; refeita no mesmo dia com abertura e interação): o resultado da apuração de ICMS feita na Central, mês a mês.
// - Período: o ano todo ou um mês (clicando no gráfico, no quadro, no mapa das filiais ou nos botões de mês).
// - Números do topo com a tendência do ano (e a variação contra o mês anterior, com um mês escolhido); gráfico débitos × créditos com o saldo (3 jeitos de ver);
//   "ponte" de como se chegou ao saldo do período.
// - Mapa das filiais (empresa com mais de um CNPJ): saldo de cada filial em cada mês, clicável.
// - Abertura do período (quando a Central já manda o detalhe): por CFOP, alíquota, fornecedores e clientes, produtos (NCM), maiores notas e o que ficou fora.
// Só leitura.

const TOTAL = "total";
const AZUL = "#5b8def";
const VERDE = "#10b981";
const LARANJA = "#e8691f";
const ROSA = "#e11d48";
const CINZA = "#94a3b8";
const PALETA = ["#5b8def", "#10b981", "#e8691f", "#a855f7", "#f59e0b", "#06b6d4", "#ef4444", "#84cc16"];

const mesNome = (mm) => NOMES_MESES[Number(mm) - 1] || mm;
const compacto = (v) => {
  const n = Number(v) || 0, a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
};
const valor = (v) => (Math.abs(Number(v) || 0) < 0.005 ? "—" : moneyFull(v));
const pctTxt = (v, casas = 1) => (v == null || !isFinite(v) ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);
const debitosDo = (m) => (m.debitos || 0) + (m.difalDebito || 0) + (m.ajusteDebito || 0);
const creditosDo = (m) => (m.creditos || 0) + (m.difalCredito || 0) + (m.ajusteCredito || 0);
const dataBr = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR") : "");

function Esqueleto() {
  return (
    <div className="flex w-full animate-pulse flex-col gap-4 p-4 md:p-6">
      <div className="h-24 rounded-2xl bg-surface-muted" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-28 rounded-2xl bg-surface-muted" />)}</div>
      <div className="h-80 rounded-2xl bg-surface-muted" />
    </div>
  );
}

function Pilula({ ativo, onClick, children, title }) {
  return (
    <button type="button" onClick={onClick} title={title}
      className={`shrink-0 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-all ${ativo ? "border-accent-500 bg-accent-500 text-white shadow-sm" : "border-line bg-surface-card text-ink-600 hover:border-accent-500/50 hover:text-ink-900"}`}>
      {children}
    </button>
  );
}

function Cartao({ titulo, sub, direita, children, className = "" }) {
  return (
    <div className={`${CARTAO} p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-ink-900">{titulo}</h2>
          {sub && <p className="text-[12px] text-ink-400">{sub}</p>}
        </div>
        {direita}
      </div>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ números do topo (com a tendência do ano ao fundo)
function Numero({ id, rotulo, valor: v, texto, detalhe, cor, serie, delta, inverso }) {
  const subiu = delta != null && delta > 0.005, desceu = delta != null && delta < -0.005;
  const bom = inverso ? desceu : subiu;
  return (
    <div className={`${CARTAO} relative flex min-w-0 flex-col gap-1 overflow-hidden px-5 pb-6 pt-4`}>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{rotulo}</span>
      <span className="relative text-[21px] font-semibold tabular-nums tracking-tight" style={{ color: cor }}>{texto ?? moneyFull(v)}</span>
      <div className="relative flex items-center gap-2 text-[12px] text-ink-500">
        {(subiu || desceu) && (
          <span className={`inline-flex items-center gap-0.5 font-semibold ${bom ? "text-emerald-600" : "text-rose-600"}`}>
            {subiu ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {pctTxt(Math.abs(delta) * 100, 0)}
          </span>
        )}
        {detalhe && <span className="truncate">{detalhe}</span>}
      </div>
      {serie?.length > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={serie.map((y, i) => ({ i, y }))} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={cor} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={cor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area dataKey="y" type="monotone" stroke={cor} strokeOpacity={0.6} strokeWidth={1.5} fill={`url(#spark-${id})`} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function DicaMes({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-surface-card px-3 py-2 text-[12px] shadow-lg">
      <p className="mb-1 font-semibold text-ink-900">{label}</p>
      {payload.filter((p) => Math.abs(p.value || 0) >= 0.005 || p.dataKey === "saldo").map((p) => (
        <p key={p.dataKey} className="flex justify-between gap-4 text-ink-600">
          <span style={{ color: p.color }}>{p.name}</span>
          <span className="tabular-nums">{moneyFull(p.dataKey === "saldo" ? p.value : Math.abs(p.value))}</span>
        </p>
      ))}
      <p className="mt-1 text-[11px] text-ink-400">Clique para abrir o mês</p>
    </div>
  );
}

// ------------------------------------------------------------------ gráfico principal (clicável)
function Grafico({ meses, mesSel, onMes, modo }) {
  const dados = meses.map((m) => ({
    mes: m.mes, rotulo: mesNome(m.mes),
    debitos: debitosDo(m), creditos: modo === "espelho" ? -creditosDo(m) : creditosDo(m), saldo: m.saldo || 0,
    aRecolher: m.aRecolher || 0, credor: -(m.credor || 0),
  }));
  const clicar = (e) => { const mm = e?.activePayload?.[0]?.payload?.mes; if (mm) onMes(mm === mesSel ? null : mm); };
  const opac = (mm) => (!mesSel || mesSel === mm ? 1 : 0.25);
  const eixos = (
    <>
      <CartesianGrid vertical={false} stroke="var(--color-line)" />
      <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: "var(--color-ink-400)" }} axisLine={{ stroke: "var(--color-line)" }} tickLine={false} />
      <YAxis tick={{ fontSize: 11, fill: "var(--color-ink-400)" }} tickFormatter={(v) => compacto(Math.abs(v))} axisLine={false} tickLine={false} width={56} />
      <Tooltip content={<DicaMes />} cursor={{ fill: "var(--color-surface-muted)", opacity: 0.6 }} />
    </>
  );
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        {modo === "saldo" ? (
          <ComposedChart data={dados} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} onClick={clicar} style={{ cursor: "pointer" }} stackOffset="sign">
            {eixos}
            <ReferenceLine y={0} stroke="var(--color-ink-300)" />
            <Bar dataKey="aRecolher" name="A recolher" stackId="s" fill={ROSA} radius={[4, 4, 0, 0]} maxBarSize={36}>
              {dados.map((d) => <Cell key={d.mes} fillOpacity={opac(d.mes)} />)}
            </Bar>
            <Bar dataKey="credor" name="Saldo credor" stackId="s" fill={VERDE} radius={[4, 4, 0, 0]} maxBarSize={36}>
              {dados.map((d) => <Cell key={d.mes} fillOpacity={opac(d.mes)} />)}
            </Bar>
          </ComposedChart>
        ) : (
          <ComposedChart data={dados} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} onClick={clicar} style={{ cursor: "pointer" }} stackOffset="sign">
            {eixos}
            {modo === "espelho" && <ReferenceLine y={0} stroke="var(--color-ink-300)" />}
            <Bar dataKey="debitos" name="Débitos" fill={AZUL} radius={[4, 4, 0, 0]} maxBarSize={34} stackId={modo === "espelho" ? "e" : undefined}>
              {dados.map((d) => <Cell key={d.mes} fillOpacity={opac(d.mes)} />)}
            </Bar>
            <Bar dataKey="creditos" name="Créditos" fill={VERDE} radius={[4, 4, 0, 0]} maxBarSize={34} stackId={modo === "espelho" ? "e" : undefined}>
              {dados.map((d) => <Cell key={d.mes} fillOpacity={opac(d.mes)} />)}
            </Bar>
            <Line dataKey="saldo" name="Saldo (+ a recolher / − credor)" type="monotone" stroke={LARANJA} strokeWidth={2.5} dot={{ r: 3.5, fill: LARANJA }} activeDot={{ r: 6 }} />
          </ComposedChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ ponte do saldo (cascata)
function Ponte({ meses }) {
  if (!meses.length) return null;
  const primeiro = meses[0], ultimo = meses[meses.length - 1];
  const soma = (c) => meses.reduce((s, m) => s + (Number(m[c]) || 0), 0);
  const passos = [
    { nome: "Credor anterior", v: -(primeiro.credAnt || 0), sempre: true },
    { nome: "Débitos", v: soma("debitos"), sempre: true },
    { nome: "DIFAL débito", v: soma("difalDebito") },
    { nome: "Ajustes débito", v: soma("ajusteDebito") },
    { nome: "Créditos", v: -soma("creditos"), sempre: true },
    { nome: "DIFAL crédito", v: -soma("difalCredito") },
    { nome: "Ajustes crédito", v: -soma("ajusteCredito") },
  ].filter((p) => p.sempre || Math.abs(p.v) >= 0.005);
  let acc = 0;
  const barras = passos.map((p) => {
    const ini = acc; acc += p.v;
    return { nome: p.nome, faixa: [ini, acc], v: p.v, cor: p.v >= 0 ? AZUL : VERDE };
  });
  // num mês, o saldo é a conta acima; no ano, entre um mês e outro o que ficou a recolher foi pago (ou transferido) e sai da conta
  const final = meses.length === 1 ? acc : (ultimo.aRecolher || 0) - (ultimo.credor || 0);
  if (meses.length > 1 && Math.abs(final - acc) >= 0.005) barras.push({ nome: "Recolhido nos meses", faixa: [acc, final], v: final - acc, cor: CINZA });
  barras.push({ nome: final >= 0 ? "A recolher" : "Saldo credor", faixa: [0, final], v: final, cor: final >= 0 ? ROSA : VERDE });
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={barras} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--color-line)" />
          <XAxis type="number" tick={{ fontSize: 10.5, fill: "var(--color-ink-400)" }} tickFormatter={compacto} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="nome" width={128} tick={{ fontSize: 11.5, fill: "var(--color-ink-600)" }} axisLine={false} tickLine={false} />
          <ReferenceLine x={0} stroke="var(--color-ink-300)" />
          <Tooltip cursor={{ fill: "var(--color-surface-muted)", opacity: 0.6 }} content={({ active, payload }) => (active && payload?.length ? (
            <div className="rounded-lg border border-line bg-surface-card px-3 py-2 text-[12px] shadow-lg">
              <p className="font-semibold text-ink-900">{payload[0].payload.nome}</p>
              <p className="tabular-nums text-ink-600">{payload[0].payload.v >= 0 ? "+ " : "− "}{moneyFull(Math.abs(payload[0].payload.v))}</p>
            </div>
          ) : null)} />
          <Bar dataKey="faixa" radius={4} maxBarSize={22} isAnimationActive={false}>
            {barras.map((b) => <Cell key={b.nome} fill={b.cor} />)}
          </Bar>
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ mapa das filiais (saldo por filial × mês)
function MapaFiliais({ doAno, mesSel, foco, onEscolher }) {
  const mesesTodos = [...new Set(doAno.flatMap((l) => (l.dados?.meses || []).map((m) => m.mes)))].sort();
  const maior = Math.max(1, ...doAno.flatMap((l) => (l.dados?.meses || []).map((m) => Math.abs(m.saldo || 0))));
  const cor = (m) => {
    if (!m) return "transparent";
    if (m.transferidoParaMatriz != null) return "rgba(148,163,184,0.25)";
    const s = m.saldo || 0, a = 0.12 + 0.75 * Math.min(1, Math.abs(s) / maior);
    return s > 0 ? `rgba(225,29,72,${a})` : `rgba(16,185,129,${a})`;
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-separate border-spacing-1 text-[11.5px]">
        <thead>
          <tr>
            <th className="w-[220px]" />
            {mesesTodos.map((mm) => <th key={mm} className={`pb-1 text-center font-semibold ${mesSel === mm ? "text-accent-600" : "text-ink-400"}`}>{mesNome(mm)}</th>)}
          </tr>
        </thead>
        <tbody>
          {doAno.map((l) => (
            <tr key={l.cnpj}>
              <td className={`max-w-[220px] truncate pr-2 text-[12px] ${foco === l.cnpj ? "font-semibold text-accent-600" : "text-ink-700"}`} title={`${l.nome} · ${cnpjFormatado(l.cnpj)}`}>
                {rotuloDaFilial(l.cnpj)}{l.nome ? <span className="font-normal text-ink-400"> · {l.nome}</span> : null}
              </td>
              {mesesTodos.map((mm) => {
                const m = (l.dados?.meses || []).find((x) => x.mes === mm);
                const sel = mesSel === mm && foco === l.cnpj;
                const dica = !m ? "" : m.transferidoParaMatriz != null ? `transferiu ${moneyFull(m.transferidoParaMatriz)} para a matriz` : m.saldo > 0 ? `a recolher ${moneyFull(m.saldo)}` : `credor ${moneyFull(-m.saldo)}`;
                return (
                  <td key={mm} onClick={() => m && onEscolher(l.cnpj, mm)} title={m ? `${mesNome(mm)} · ${dica}` : ""}
                    className={`h-9 rounded-md text-center tabular-nums transition-transform ${m ? "cursor-pointer hover:scale-105" : ""} ${sel ? "ring-2 ring-accent-500" : ""}`} style={{ background: cor(m) }}>
                    <span className="text-[10.5px] font-medium text-ink-800">{m ? (m.transferidoParaMatriz != null ? "→M" : compacto(Math.abs(m.saldo || 0))) : ""}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11.5px] text-ink-500">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded" style={{ background: "rgba(225,29,72,0.7)" }} /> a recolher</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded" style={{ background: "rgba(16,185,129,0.7)" }} /> saldo credor</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded" style={{ background: "rgba(148,163,184,0.35)" }} /> →M transferiu para a matriz</span>
        <span>Cor mais forte = valor maior · clique numa célula para abrir a filial naquele mês</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ abertura do período
const ABAS = [
  { id: "cfop", rotulo: "CFOP", Icone: Layers },
  { id: "aliq", rotulo: "Alíquotas", Icone: Percent },
  { id: "contrapartes", rotulo: "Fornecedores e clientes", Icone: Users },
  { id: "ncm", rotulo: "Produtos (NCM)", Icone: Package },
  { id: "maiores", rotulo: "Maiores notas", Icone: FileText },
  { id: "fora", rotulo: "Fora da apuração", Icone: ShieldAlert },
];

function Ranking({ itens, total, cor, rotulo, sub }) {
  const max = Math.max(...itens.map((x) => x.icms), 1);
  if (!itens.length) return <p className="py-6 text-center text-[12.5px] text-ink-400">Nada neste período.</p>;
  return (
    <div className="flex flex-col gap-1">
      {itens.map((x, i) => (
        <div key={i} className="group relative overflow-hidden rounded-lg px-3 py-2 hover:bg-surface-muted/60">
          <div className="absolute inset-y-1 left-0 rounded-md opacity-[0.14] transition-all group-hover:opacity-25" style={{ width: `${Math.max(2, (x.icms / max) * 100)}%`, background: cor }} />
          <div className="relative flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-ink-900">{rotulo(x)}</p>
              {sub && <p className="truncate text-[11.5px] text-ink-500">{sub(x)}</p>}
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[12.5px] font-semibold tabular-nums text-ink-900">{moneyFull(x.icms)}</p>
              {total > 0 && <p className="text-[11px] tabular-nums text-ink-400">{pctTxt((x.icms / total) * 100)}</p>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Lado({ titulo, cor, children, total }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-2 flex items-baseline justify-between border-b border-line pb-1.5">
        <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider" style={{ color: cor }}>
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: cor }} />{titulo}
        </span>
        {total != null && <span className="text-[12px] font-semibold tabular-nums text-ink-700">{moneyFull(total)}</span>}
      </div>
      {children}
    </div>
  );
}

function Rosca({ itens, titulo, cor }) {
  const total = itens.reduce((s, x) => s + x.icms, 0);
  const dados = itens.map((x, i) => ({ nome: `${String(x.aliq).replace(".", ",")}%`, valor: x.icms, base: x.base, cor: PALETA[i % PALETA.length] }));
  return (
    <Lado titulo={titulo} cor={cor} total={total}>
      {!dados.length ? <p className="py-6 text-center text-[12.5px] text-ink-400">Nada neste período.</p> : (
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="h-[170px] w-[170px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={dados} dataKey="valor" nameKey="nome" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {dados.map((d) => <Cell key={d.nome} fill={d.cor} />)}
                </Pie>
                <Tooltip formatter={(v, n) => [moneyFull(v), `Alíquota ${n}`]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex w-full flex-col gap-2">
            {dados.map((d) => (
              <div key={d.nome} className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.cor }} /><b className="text-ink-900">{d.nome}</b><span className="text-ink-400">base {compacto(d.base)}</span></span>
                <span className="tabular-nums text-ink-700">{moneyFull(d.valor)} <span className="text-ink-400">· {pctTxt(total ? (d.valor / total) * 100 : 0, 0)}</span></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Lado>
  );
}

function Abertura({ detalhe, periodo, multiMes }) {
  const [aba, setAba] = useState("cfop");
  const [busca, setBusca] = useState("");
  if (!detalhe) {
    return (
      <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[12.5px] text-ink-500">
        A abertura (CFOP, alíquotas, fornecedores e clientes, produtos e notas) chega na próxima atualização da Central para este período.
      </div>
    );
  }
  const termo = busca.trim().toLowerCase();
  const filtro = (lista) => (termo ? lista.filter((x) => `${x.nome || ""} ${x.doc || ""} ${x.ncm || ""} ${x.descricao || ""} ${x.cfop || ""} ${x.cfop ? rotuloCfop(x.cfop) : ""} ${x.numero || ""}`.toLowerCase().includes(termo)) : lista);
  const de = (lista, dir) => filtro((lista || []).filter((x) => x.dir === dir));
  const totDir = (dir) => (detalhe.cfop || []).filter((x) => x.dir === dir).reduce((s, x) => s + (Number(x.icms) || 0), 0);
  const totS = totDir("s"), totE = totDir("e");
  const lim = (l) => l.slice(0, termo ? 60 : 12);
  const fora = detalhe.fora || {};
  const doisLados = (campo, [titS, titE], rotulo, sub) => (
    <div className="flex flex-col gap-6 lg:flex-row">
      <Lado titulo={titS} cor={AZUL} total={campo === "cfop" ? totS : null}>
        <Ranking itens={lim(de(detalhe[campo], "s"))} total={totS} cor={AZUL} rotulo={rotulo} sub={sub} />
      </Lado>
      <Lado titulo={titE} cor={VERDE} total={campo === "cfop" ? totE : null}>
        <Ranking itens={lim(de(detalhe[campo], "e"))} total={totE} cor={VERDE} rotulo={rotulo} sub={sub} />
      </Lado>
    </div>
  );
  const docTxt = (x) => (x.doc ? `${x.doc.length === 14 ? cnpjFormatado(x.doc) : x.doc} · ` : "");
  const conteudo = {
    cfop: doisLados("cfop", ["Débitos · saídas", "Créditos · entradas"], (x) => `${x.cfop} · ${rotuloCfop(x.cfop)}`, (x) => `${x.notas} nota(s) · ${x.itens} item(ns) · base ${moneyFull(x.base)}`),
    aliq: (
      <div className="flex flex-col gap-8 lg:flex-row">
        <Rosca itens={(detalhe.aliq || []).filter((x) => x.dir === "s")} titulo="Débitos · saídas" cor={AZUL} />
        <Rosca itens={(detalhe.aliq || []).filter((x) => x.dir === "e")} titulo="Créditos · entradas" cor={VERDE} />
      </div>
    ),
    contrapartes: doisLados("contrapartes", ["Clientes · débito", "Fornecedores · crédito"], (x) => x.nome || "(sem nome)", (x) => `${docTxt(x)}${x.notas} nota(s) · ${moneyFull(x.valor)} em mercadoria`),
    ncm: doisLados("ncm", ["Vendidos · débito", "Comprados · crédito"], (x) => x.descricao || x.ncm, (x) => `NCM ${x.ncm} · ${moneyFull(x.valor)} em mercadoria`),
    maiores: doisLados("maiores", ["Saídas · débito", "Entradas · crédito"], (x) => `NF ${x.numero} · ${x.nome || "(sem nome)"}`, (x) => `${dataBr(x.data)}${x.doc ? " · " + docTxt(x).replace(/ · $/, "") : ""} · ${moneyFull(x.valor)}`),
    fora: (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Sem cadastro de NCM", fora.semCadastro, "ICMS de itens cujo NCM não está no cadastro da apuração — não entrou.", true],
          ["CFOP excluído", fora.cfopExcluido, "Itens de CFOP marcado para não entrar na apuração.", true],
          ["Uso e consumo / ativo", fora.usoConsumo, "Compras lançadas como uso e consumo ou ativo — sem crédito direto.", true],
          ["ICMS-ST destacado", { qtd: null, icms: fora.st }, "Substituição tributária destacada nas notas (fora do ICMS próprio).", false],
        ].map(([tit, v, txt, alerta]) => (
          <div key={tit} className={`rounded-xl border p-4 ${alerta && (v?.icms || 0) > 0 ? "border-amber-400/60 bg-amber-500/5" : "border-line"}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{tit}</p>
            <p className="mt-1 text-[18px] font-semibold tabular-nums text-ink-900">{moneyFull(v?.icms || 0)}</p>
            {v?.qtd != null && <p className="text-[12px] text-ink-500">{v.qtd} item(ns)</p>}
            <p className="mt-2 text-[11.5px] leading-snug text-ink-500">{txt}</p>
          </div>
        ))}
        {detalhe.ajustes?.length > 0 && (
          <div className="rounded-xl border border-line p-4 sm:col-span-2 lg:col-span-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Ajustes da apuração (Domínio)</p>
            {detalhe.ajustes.map((a, i) => (
              <div key={i} className="flex justify-between gap-3 border-b border-line/50 py-1.5 text-[12.5px] last:border-0">
                <span className="text-ink-700">{a.data ? `${dataBr(a.data)} · ` : ""}{a.rotulo}</span>
                <span className={`font-medium tabular-nums ${a.tipo === "credito" ? "text-emerald-600" : "text-rose-600"}`}>{a.tipo === "credito" ? "− " : "+ "}{moneyFull(a.valor)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    ),
  };
  const comBusca = aba !== "aliq" && aba !== "fora";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {ABAS.map(({ id, rotulo, Icone }) => (
            <button key={id} type="button" onClick={() => setAba(id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${aba === id ? "bg-accent-500/15 text-accent-700 ring-1 ring-accent-500/40" : "text-ink-600 hover:bg-surface-muted"}`}>
              <Icone size={14} /> {rotulo}
            </button>
          ))}
        </div>
        {comBusca && (
          <label className="flex items-center gap-2 rounded-lg border border-line bg-surface-card px-2.5 py-1.5 text-[12.5px]">
            <Search size={14} className="text-ink-400" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, CNPJ, NCM, CFOP, nota" className="w-60 bg-transparent text-ink-900 outline-none placeholder:text-ink-400" />
            {busca && <button type="button" onClick={() => setBusca("")} aria-label="Limpar busca"><X size={13} className="text-ink-400" /></button>}
          </label>
        )}
      </div>
      {conteudo[aba]}
      <p className="text-[11.5px] text-ink-400">
        {periodo} · {detalhe.notas?.saida ?? 0} nota(s) de saída e {detalhe.notas?.entrada ?? 0} de entrada com ICMS{detalhe.notas?.canceladas ? ` · ${detalhe.notas.canceladas} cancelada(s), fora da apuração` : ""}.
        {multiMes && ["contrapartes", "ncm", "maiores"].includes(aba) ? " No ano, a lista junta os maiores de cada mês." : ""}
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ quadro mês a mês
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

function Quadro({ meses, ehTotal, mesSel, onMes }) {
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
            <tr key={m.mes} onClick={() => onMes(m.mes === mesSel ? null : m.mes)}
              className={`cursor-pointer border-b border-line/60 transition-colors ${mesSel === m.mes ? "bg-accent-500/10" : "hover:bg-surface-muted/60"}`}>
              <td className="px-3 py-2 font-medium text-ink-800">
                <span className={mesSel === m.mes ? "text-accent-600" : ""}>{mesNome(m.mes)}</span>
                {!m.temNotas && <span className="ml-1.5 text-[10.5px] font-normal text-ink-400">sem notas</span>}
              </td>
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

// ------------------------------------------------------------------ página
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
  const [mesSel, setMesSel] = useState(null);
  const [modo, setModo] = useState("barras");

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
  useEffect(() => { setMesSel(null); }, [ano]);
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
  const meses = useMemo(() => atual?.meses || [], [atual]);
  const doPeriodo = useMemo(() => (mesSel ? meses.filter((m) => m.mes === mesSel) : meses), [meses, mesSel]);
  const resumo = resumoDoPeriodo(doPeriodo);
  const detalhe = useMemo(() => juntarDetalhes(doPeriodo.map((m) => m.detalhe)), [doPeriodo]);
  const efetiva = aliquotaEfetiva(detalhe);
  const atualizado = doAno.map((l) => l.synced_at).filter(Boolean).sort().pop();

  // com um mês escolhido: variação contra o mês anterior
  const idx = mesSel ? meses.findIndex((m) => m.mes === mesSel) : -1;
  const anterior = idx > 0 ? meses[idx - 1] : null;
  const variacao = (atualV, antV) => (anterior && antV ? (atualV - antV) / Math.abs(antV) : null);
  const periodoTxt = mesSel ? `${mesNome(mesSel)}/${ano}` : `Ano de ${ano}`;
  const serie = (fn) => meses.map(fn);
  const serieEfetiva = serie((m) => aliquotaEfetiva(m.detalhe) || 0);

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
          <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
            <Building2 size={15} className="mr-1 shrink-0 text-ink-400" />
            {[{ cnpj: TOTAL }, ...doAno].map((l) => (
              <Pilula key={l.cnpj} ativo={foco === l.cnpj} onClick={() => setFoco(l.cnpj)} title={l.cnpj === TOTAL ? "Todas as filiais" : `${l.nome} · ${cnpjFormatado(l.cnpj)}`}>
                {l.cnpj === TOTAL ? "Total" : `${rotuloDaFilial(l.cnpj)}${l.nome ? ` · ${l.nome}` : ""}`}
              </Pilula>
            ))}
          </div>
        )}
        {meses.length > 0 && (
          <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
            <Pilula ativo={!mesSel} onClick={() => setMesSel(null)}>Ano todo</Pilula>
            {meses.map((m) => (
              <Pilula key={m.mes} ativo={mesSel === m.mes} onClick={() => setMesSel(m.mes === mesSel ? null : m.mes)}
                title={m.aRecolher ? `A recolher ${moneyFull(m.aRecolher)}` : `Credor ${moneyFull(m.credor)}`}>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: mesSel === m.mes ? "#fff" : m.aRecolher ? ROSA : VERDE }} />{mesNome(m.mes)}
                </span>
              </Pilula>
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
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Numero id="deb" rotulo="Débitos" valor={resumo.debitos} detalhe={mesSel ? "vs mês anterior" : "saídas + DIFAL + ajustes"} cor={AZUL}
              serie={serie(debitosDo)} delta={mesSel ? variacao(resumo.debitos, anterior && debitosDo(anterior)) : null} />
            <Numero id="cred" rotulo="Créditos" valor={resumo.creditos} detalhe={mesSel ? "vs mês anterior" : "entradas + DIFAL + ajustes"} cor={VERDE}
              serie={serie(creditosDo)} delta={mesSel ? variacao(resumo.creditos, anterior && creditosDo(anterior)) : null} />
            <Numero id="rec" rotulo="ICMS a recolher" valor={resumo.aRecolher} detalhe={mesSel ? "vs mês anterior" : "soma dos meses"} cor={ROSA}
              serie={serie((m) => m.aRecolher || 0)} delta={mesSel ? variacao(resumo.aRecolher, anterior?.aRecolher) : null} inverso />
            <Numero id="credor" rotulo="Saldo credor" valor={resumo.credorFinal} detalhe={resumo.ultimoMes ? `ao fim de ${mesNome(resumo.ultimoMes)}` : ""} cor={VERDE} serie={serie((m) => m.credor || 0)} />
            <Numero id="efet" rotulo="Alíquota efetiva" texto={pctTxt(efetiva, 2)} detalhe={efetiva == null ? "chega com a abertura" : "ICMS ÷ base das saídas"} cor={LARANJA}
              serie={serieEfetiva.some(Boolean) ? serieEfetiva : null} />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Cartao className="xl:col-span-2" titulo={modo === "saldo" ? "Saldo de cada mês" : "Débitos × créditos"} sub="Clique num mês para abrir o detalhe dele"
              direita={
                <div className="flex rounded-lg border border-line p-0.5 text-[12px]">
                  {[["barras", "Lado a lado"], ["espelho", "Espelhado"], ["saldo", "Saldo"]].map(([id, r]) => (
                    <button key={id} type="button" onClick={() => setModo(id)} className={`rounded-md px-2.5 py-1 font-medium ${modo === id ? "bg-accent-500 text-white" : "text-ink-600 hover:text-ink-900"}`}>{r}</button>
                  ))}
                </div>
              }>
              <Grafico meses={meses} mesSel={mesSel} onMes={setMesSel} modo={modo} />
              <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-ink-500">
                {modo === "saldo" ? (
                  <>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ROSA }} />A recolher</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: VERDE }} />Saldo credor</span>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: AZUL }} />Débitos</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: VERDE }} />Créditos</span>
                    <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: LARANJA }} />Saldo (+ a recolher / − credor)</span>
                  </>
                )}
              </div>
            </Cartao>
            <Cartao titulo="Como se chegou ao saldo" sub={periodoTxt}>
              <Ponte meses={doPeriodo} />
            </Cartao>
          </div>

          {filiais && (
            <Cartao titulo="Mapa das filiais" sub={`Saldo de cada filial em cada mês de ${ano}`}>
              <MapaFiliais doAno={doAno} mesSel={mesSel} foco={foco} onEscolher={(cnpj, mm) => { setFoco(cnpj); setMesSel(mm); }} />
            </Cartao>
          )}

          <Cartao titulo="De onde vem o ICMS" sub={`${periodoTxt}${filiais ? ` · ${foco === TOTAL ? "todas as filiais" : rotuloDaFilial(foco)}` : ""}`}>
            <Abertura key={`${foco}-${ano}`} detalhe={detalhe} periodo={periodoTxt} multiMes={!mesSel && doPeriodo.length > 1} />
          </Cartao>

          <Cartao titulo="Quadro mês a mês" sub="Clique numa linha para ver o mês">
            <Quadro meses={meses} ehTotal={filiais && foco === TOTAL} mesSel={mesSel} onMes={setMesSel} />
            {filiais && foco === TOTAL && doAno.some((l) => (l.dados?.meses || []).some((m) => m.transferidoParaMatriz != null)) && (
              <p className="mt-3 text-[12px] text-ink-500">No total, o saldo das filiais que transferem para a matriz já está no saldo da matriz (centralização) e não entra de novo.</p>
            )}
          </Cartao>
        </>
      )}
    </div>
  );
}
