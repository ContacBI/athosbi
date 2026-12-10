import { useMemo, useState } from "react";
import { BookOpen, FileSpreadsheet, FileText, Search, X } from "lucide-react";
import { useAppState } from "../data/useStore.js";
import { activeWorkspaceName, groupCompanies } from "../lib/groups.js";
import { arquivosDoRazao, contasDoGrupo, contasDoRazao, emOrdem } from "../lib/razao.js";
import { blobDoRazaoExcel, blobDoRazaoPdf, downloadZip } from "../lib/exportLoaders.js";
import { slug } from "../lib/demonstrativoExport.js";
import { baixarBlob } from "../lib/exportVisual.js";
import { periodLabelPt } from "../lib/format.js";

const norm = (texto) => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Gerar relatórios → Razão das contas: marca contas ou grupos do plano e baixa os lançamentos do período em Excel ou PDF (ver lib/razao.js).
export default function RazaoModal({ onClose }) {
  const state = useAppState();
  const grupo = state.activeGroupId ? state.groups.find((item) => item.id === state.activeGroupId) || null : null;
  const [marcadas, setMarcadas] = useState(() => new Set());
  const [busca, setBusca] = useState("");
  const [separadas, setSeparadas] = useState(true);
  const [gerando, setGerando] = useState("");
  const [aviso, setAviso] = useState("");

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { contas, grupos } = useMemo(() => contasDoRazao(), [state.accounts, state.journal, state.mappings, state.periodStart, state.periodEnd]);

  // Árvore: grupos e contas na ordem do código; o recuo é o número de partes do código.
  const linhas = useMemo(() => {
    const dentro = grupos.map((item) => ({ tipo: "grupo", ...item, contas: contasDoGrupo(item, contas) })).filter((item) => item.contas.length);
    // no empate de código, o grupo fica antes da conta
    const todas = [...dentro, ...contas.map((item) => ({ tipo: "conta", ...item }))].sort((a, b) => (String(a.codigo) === String(b.codigo) ? (a.tipo === "grupo" ? -1 : 1) : emOrdem(a, b)));
    const termo = norm(busca.trim());
    return termo ? todas.filter((item) => norm(`${item.codigo} ${item.nome}`).includes(termo)) : todas;
  }, [grupos, contas, busca]);

  function marcar(chaves, ligar) {
    setAviso("");
    setMarcadas((atual) => {
      const proximo = new Set(atual);
      chaves.forEach((chave) => (ligar ? proximo.add(chave) : proximo.delete(chave)));
      return proximo;
    });
  }
  const doDemonstrativo = (tipo) => contas.filter((conta) => conta.demonstrativo === tipo).map((conta) => conta.chave);
  const atalhos = [
    ["Toda a DRE", () => marcar(doDemonstrativo("DRE"), true)],
    ["Todo o Balanço", () => marcar(doDemonstrativo("BP"), true)],
    ["Todas", () => marcar(contas.map((conta) => conta.chave), true)],
    ["Limpar", () => setMarcadas(new Set())],
  ];

  async function gerar(formato) {
    setGerando(formato);
    setAviso("");
    try {
      await new Promise((resolve) => setTimeout(resolve, 30)); // deixa o "Gerando…" aparecer
      const nome = activeWorkspaceName();
      const empresas = grupo && separadas ? groupCompanies(grupo) : [];
      const arquivos = arquivosDoRazao(marcadas, { nome, empresas }).map((arquivo) => ({ ...arquivo, grupo: arquivo.grupo || (Boolean(grupo) && arquivo.nome === nome) }));
      if (!arquivos.length) {
        setAviso("As contas marcadas não têm lançamento nem saldo neste período.");
        return;
      }
      const periodo = periodLabelPt(state.periodStart, state.periodEnd);
      const montar = formato === "excel" ? blobDoRazaoExcel : blobDoRazaoPdf;
      const extensao = formato === "excel" ? "xlsx" : "pdf";
      const prontos = [];
      for (const arquivo of arquivos) {
        const prefixo = arquivo.grupo ? "razao_consolidado" : "razao";
        prontos.push({ name: `${slug(`${prefixo}_${arquivo.nome}`)}.${extensao}`, blob: await montar({ ...arquivo, periodo }) });
      }
      if (prontos.length === 1) baixarBlob(prontos[0].blob, prontos[0].name);
      else await downloadZip(prontos, `${slug(`razao_${nome}`)}.zip`);
    } catch (error) {
      console.error("Falha ao gerar o razão:", error);
      setAviso("Não consegui gerar o arquivo. Atualize a página (F5) e tente de novo.");
    } finally {
      setGerando("");
    }
  }

  const carregando = Boolean(state.journalLoading);
  const desligado = !marcadas.size || Boolean(gerando) || carregando;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-8 backdrop-blur-[2px]" onClick={onClose}>
      <div className="flex h-full max-h-[760px] w-full max-w-2xl flex-col rounded-2xl bg-surface-card shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line p-5">
          <div className="flex items-start gap-3">
            <BookOpen size={20} strokeWidth={1.8} className="mt-0.5 text-accent-500" />
            <div>
              <h2 className="text-[16px] font-semibold text-ink-900">Razão das contas</h2>
              <p className="mt-0.5 text-[12px] text-ink-400">
                Lançamentos de {periodLabelPt(state.periodStart, state.periodEnd)}. Marque contas ou grupos.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-900">
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-2.5 border-b border-line px-5 py-3">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
            <input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar conta ou código" className="w-full rounded-md border border-line-strong bg-surface-page py-1.5 pl-7 pr-2 text-[12.5px] outline-none focus:border-accent-500" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {atalhos.map(([rotulo, acao]) => (
              <button key={rotulo} type="button" onClick={acao} className="rounded-full border border-line-strong px-3 py-1 text-[12px] text-ink-600 hover:bg-accent-50 hover:text-accent-700">
                {rotulo}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {carregando && <p className="px-3 py-6 text-center text-[13px] text-ink-400">Carregando os lançamentos…</p>}
          {!carregando &&
            linhas.map((item) => {
              const chaves = item.tipo === "grupo" ? item.contas.map((conta) => conta.chave) : [item.chave];
              const total = chaves.filter((chave) => marcadas.has(chave)).length;
              const nivel = String(item.codigo).split(".").length - 1;
              return (
                <label key={item.tipo === "grupo" ? `g:${item.codigo}` : item.chave} className="flex cursor-pointer items-center gap-2 rounded-md py-1 pr-2 text-[12.5px] hover:bg-surface-muted" style={{ paddingLeft: 8 + nivel * 14 }}>
                  <input
                    type="checkbox"
                    checked={total === chaves.length}
                    ref={(element) => {
                      if (element) element.indeterminate = total > 0 && total < chaves.length;
                    }}
                    onChange={(event) => marcar(chaves, event.target.checked)}
                  />
                  <span className="w-[104px] shrink-0 font-mono text-[10.5px] text-ink-400">{item.codigo}</span>
                  <span className={`truncate ${item.tipo === "grupo" ? "font-medium text-ink-900" : "text-ink-600"}`}>{item.nome}</span>
                </label>
              );
            })}
          {!carregando && !linhas.length && <p className="px-3 py-6 text-center text-[13px] text-ink-400">Nenhuma conta encontrada.</p>}
        </div>

        <div className="border-t border-line px-5 py-3">
          {grupo && (
            <label className="mb-2.5 flex items-center gap-2 text-[12.5px] text-ink-700">
              <input type="checkbox" checked={separadas} onChange={(event) => setSeparadas(event.target.checked)} />
              Baixar o consolidado do grupo e também um arquivo por empresa (.zip)
            </label>
          )}
          {aviso && <p className="mb-2 text-[12px] text-warning-700">{aviso}</p>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-ink-400">{marcadas.size} conta{marcadas.size === 1 ? "" : "s"} marcada{marcadas.size === 1 ? "" : "s"}</span>
            <div className="flex gap-2">
              <button type="button" disabled={desligado} onClick={() => gerar("pdf")} className="flex items-center gap-1.5 rounded-md border border-line-strong px-4 py-2 text-[13px] text-ink-700 hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40">
                <FileText size={14} /> {gerando === "pdf" ? "Gerando…" : "Baixar PDF"}
              </button>
              <button type="button" disabled={desligado} onClick={() => gerar("excel")} className="flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-[13px] font-medium text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-40">
                <FileSpreadsheet size={14} /> {gerando === "excel" ? "Gerando…" : "Baixar Excel"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
