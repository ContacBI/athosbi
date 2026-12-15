import { useState } from "react";
import { Navigate } from "react-router-dom";
import { ArrowLeft, Download, Loader2, Play, SearchCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { state as estado, setData } from "../../data/useStore.js";
import { useAppState } from "../../data/useStore.js";
import { selectCompany } from "../../lib/companies.js";
import { diagnosticarSemContrapartida } from "../../data/calculations.js";
import { baixarBlob } from "../../lib/exportVisual.js";
import PageHeader from "../../components/PageHeader.jsx";

const dinheiro = (valor) => Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Admin: percorre TODAS as empresas com o mesmo cálculo da DFC direta e lista
// cada lançamento de caixa que foi parar em "Sem contrapartida identificada".
// Só lê (nada é gravado); a empresa que estava aberta volta no fim.
export default function DiagnosticoDfc() {
  const state = useAppState();
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [resultado, setResultado] = useState(null); // [{ id, nome, casos, erro }]

  if (!state.isAdmin) return <Navigate to="/parametros/empresas" replace />;

  async function rodar() {
    setRodando(true);
    setResultado([]);
    const voltarPara = estado.activeCompanyId || "";
    const empresas = [...(estado.companies || [])].sort((a, b) => String(a.name).localeCompare(String(b.name), "pt-BR"));
    const saida = [];
    try {
      for (let i = 0; i < empresas.length; i += 1) {
        const empresa = empresas[i];
        setProgresso(`${i + 1} de ${empresas.length} — ${empresa.name}`);
        try {
          await selectCompany(empresa.id, { skipPersist: true });
          setData({ periodStart: `${ano}-01-01`, periodEnd: `${ano}-12-31` });
          if (estado.journalLoadFailed) throw new Error("não consegui ler o razão");
          saida.push({ id: empresa.id, nome: empresa.name, casos: diagnosticarSemContrapartida(), erro: "" });
        } catch (error) {
          saida.push({ id: empresa.id, nome: empresa.name, casos: [], erro: error?.message || String(error) });
        }
        setResultado([...saida]);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      if (voltarPara) await selectCompany(voltarPara, { skipPersist: true });
      setProgresso("");
      setRodando(false);
    }
  }

  const comCaso = (resultado || []).filter((item) => item.casos.length);
  const total = comCaso.reduce((soma, item) => soma + item.casos.length, 0);

  function baixarCsv() {
    const linhas = [["Empresa", "Data", "Conta de caixa", "Histórico", "Valor no caixa", "Sem contrapartida", "Motivo provável"]];
    comCaso.forEach((item) =>
      item.casos.forEach((caso) => linhas.push([item.nome, caso.data, caso.conta, caso.historico, caso.valorCaixa, caso.sobra, caso.motivo])),
    );
    const csv = linhas.map((linha) => linha.map((c) => `"${String(typeof c === "number" ? String(c).replace(".", ",") : c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    baixarBlob(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }), `sem-contrapartida-dfc-${ano}.csv`);
  }

  return (
    <div>
      <Link to="/parametros/sistema" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft size={14} /> Configurações do sistema
      </Link>
      <PageHeader
        eyebrow="Parâmetros gerais"
        title="Diagnóstico da DFC: sem contrapartida"
        description="Percorre todas as empresas e lista os lançamentos de caixa que a DFC não conseguiu ligar a uma contrapartida. Só leitura."
        icon={SearchCheck}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-sm text-slate-600">
          Ano{" "}
          <select value={ano} onChange={(event) => setAno(Number(event.target.value))} disabled={rodando} className="ml-1 rounded border border-slate-300 px-2 py-1">
            {[anoAtual, anoAtual - 1, anoAtual - 2].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={rodar} disabled={rodando} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {rodando ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} {rodando ? "Rodando…" : "Rodar em todas as empresas"}
        </button>
        {resultado && !rodando && total > 0 && (
          <button type="button" onClick={baixarCsv} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
            <Download size={15} /> Baixar lista (CSV)
          </button>
        )}
        {progresso && <span className="text-sm text-slate-500">{progresso}</span>}
      </div>

      {resultado && (
        <p className="mb-3 text-sm text-slate-700">
          {comCaso.length} empresa(s) com ocorrência, {total} lançamento(s) no total{rodando ? " (até agora)" : ""}.
          {resultado.some((item) => item.erro) && ` ${resultado.filter((item) => item.erro).length} empresa(s) não puderam ser lidas.`}
        </p>
      )}

      {comCaso.map((item) => (
        <details key={item.id} className="mb-2 rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer px-4 py-2 text-sm font-semibold">
            {item.nome} <span className="font-normal text-slate-500">— {item.casos.length} lançamento(s), {dinheiro(item.casos.reduce((s, c) => s + c.sobra, 0))}</span>
          </summary>
          <div className="overflow-x-auto px-4 pb-3">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr><th className="py-1 pr-3">Data</th><th className="pr-3">Histórico</th><th className="pr-3">Conta de caixa</th><th className="pr-3 text-right">Valor no caixa</th><th className="pr-3 text-right">Sem contrapartida</th><th>Motivo provável</th></tr>
              </thead>
              <tbody>
                {item.casos.map((caso, indice) => (
                  <tr key={indice} className="border-t border-slate-100">
                    <td className="py-1 pr-3 whitespace-nowrap">{caso.data.split("-").reverse().join("/")}</td>
                    <td className="pr-3">{caso.historico}</td>
                    <td className="pr-3">{caso.conta}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{dinheiro(caso.valorCaixa)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{dinheiro(caso.sobra)}</td>
                    <td>{caso.motivo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
      {resultado && !rodando && !total && <p className="text-sm text-emerald-700">Nenhum lançamento sem contrapartida em {ano}.</p>}
      {(resultado || []).filter((item) => item.erro).map((item) => (
        <p key={item.id} className="text-xs text-amber-700">{item.nome}: {item.erro}</p>
      ))}
    </div>
  );
}
