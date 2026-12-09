import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Download, FolderInput, Layers, Pencil, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import { useAppState } from "../../data/useStore.js";
import { RESET_SECTION_EVENT } from "../../components/ParametrosSidebar.jsx";
import {
  createPlanoPadrao,
  deletePlanoPadrao,
  companiesUsingPlano,
  effectivePlano,
  previewNewExtraAccount,
  addExtraAccount,
  removeExtraAccount,
  updateExtraAccount,
  mappingsPointingTo,
  planMovePreview,
  moveExtraAccount,
  hasExtraChildren,
  setPlanoMaiusculo,
  renamePlanoPadrao,
} from "../../lib/planosPadrao.js";
import { planNameCase } from "../../lib/planCase.js";
import { remapPlanoCodes } from "../../lib/companies.js";
import { hasAnyResponsibility } from "../../lib/colaboradores.js";
import { exportPlanoPadraoExcel } from "../../lib/planoExcel.js";
import PageHeader from "../../components/PageHeader.jsx";

function buildTree(rows) {
  const byCode = new Map(rows.map((row) => [row.codigo_gerencial, { ...row, children: [] }]));
  const roots = [];
  byCode.forEach((node) => {
    const parts = node.codigo_gerencial.split(".");
    const parentCode = parts.slice(0, -1).join(".");
    const parent = parts.length > 1 ? byCode.get(parentCode) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  return roots;
}

// Nome novo pra tela nova: "adicionada" (badge do Plano gerencial) fica
// "extra deste plano" aqui — deixa claro que essa conta só existe pra quem
// usa ESTE plano padrão, não é uma conta nova no plano gerencial global.
function TreeNode({ node, depth, expanded, toggle, onAddChild, onEditExtra, onMoveExtra, onDeleteExtra, canEdit }) {
  const isOpen = expanded.has(node.codigo_gerencial);
  const hasChildren = node.children.length > 0;
  return (
    <div>
      <div className="group flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-[13px] transition-colors hover:bg-surface-muted">
        <button
          type="button"
          onClick={() => hasChildren && toggle(node.codigo_gerencial)}
          style={{ paddingLeft: 12 + depth * 18 }}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className={`flex h-4 w-4 shrink-0 items-center justify-center text-ink-400 transition-transform ${isOpen ? "rotate-90" : ""}`}>
            {hasChildren && <ChevronRight size={13} />}
          </span>
          <span className="w-[110px] shrink-0 font-mono text-[11px] text-ink-400">{node.codigo_gerencial}</span>
          <span className={`flex-1 truncate ${node.natureza === "Sintetica" ? "font-medium text-ink-900" : "text-ink-600"}`}>{node.nome}</span>
          {node.extra && (
            <span
              className="flex shrink-0 items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-[10px] text-accent-600"
              title={node.movedFromGlobalAt ? `Movida do plano gerencial global em ${new Date(node.movedFromGlobalAt).toLocaleDateString("pt-BR")}` : undefined}
            >
              <Sparkles size={10} strokeWidth={2} />
              {node.movedFromGlobalAt ? "exclusivo dessa empresa" : "extra deste plano"}
            </span>
          )}
        </button>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={() => onAddChild(node)}
              title="Adicionar conta extra aqui dentro"
              className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-accent-50 hover:text-accent-600"
            >
              <Plus size={13} strokeWidth={2} />
            </button>
            {node.extra && (
              <button
                type="button"
                onClick={() => onEditExtra(node)}
                title="Editar o nome desta conta extra"
                className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-accent-50 hover:text-accent-600"
              >
                <Pencil size={12.5} strokeWidth={2} />
              </button>
            )}
            {node.extra && (
              <button
                type="button"
                onClick={() => onMoveExtra(node)}
                title="Mover para dentro de outra conta (com tudo que estiver dentro dela)"
                className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-accent-50 hover:text-accent-600"
              >
                <FolderInput size={13} strokeWidth={2} />
              </button>
            )}
            {node.extra && (
              <button
                type="button"
                onClick={() => onDeleteExtra(node)}
                title="Excluir esta conta extra"
                className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-danger-50 hover:text-danger-600"
              >
                <Trash2 size={13} strokeWidth={2} />
              </button>
            )}
          </div>
        )}
      </div>
      {hasChildren && isOpen && (
        <div>
          {node.children.map((child) => (
            <TreeNode key={child.codigo_gerencial} node={child} depth={depth + 1} expanded={expanded} toggle={toggle} onAddChild={onAddChild} onEditExtra={onEditExtra} onMoveExtra={onMoveExtra} onDeleteExtra={onDeleteExtra} canEdit={canEdit} />
          ))}
        </div>
      )}
    </div>
  );
}

// Lápis da lista: muda só o NOME do plano (o id, as contas extras e as empresas que usam seguem iguais).
function RenamePlanoModal({ plano, onClose }) {
  const [nome, setNome] = useState(plano.nome);
  const [error, setError] = useState("");
  function handleSubmit(event) {
    event.preventDefault();
    if (!nome.trim()) {
      setError("Dê um nome pro plano.");
      return;
    }
    renamePlanoPadrao(plano.id, nome);
    onClose();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 px-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-2xl bg-surface-card p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-accent-600">Plano padrão</p>
            <h2 className="mt-0.5 text-[16px] font-medium text-ink-900">Mudar o nome</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
            <X size={16} />
          </button>
        </div>
        <input
          autoFocus
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          className="mt-4 w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent-500"
        />
        <p className="mt-2 text-[11.5px] text-ink-400">Só o nome muda — as contas extras e as empresas que usam o plano continuam iguais.</p>
        {error && <p className="mt-3 text-[12px] text-danger-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line-strong px-3.5 py-2 text-[13px] text-ink-600 hover:bg-surface-muted">
            Cancelar
          </button>
          <button type="submit" className="rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-accent-600">
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}

function NewPlanoModal({ onClose, onCreated }) {
  const [nome, setNome] = useState("");
  const [error, setError] = useState("");
  function handleSubmit(event) {
    event.preventDefault();
    const created = createPlanoPadrao(nome);
    if (!created) {
      setError("Dê um nome pro plano.");
      return;
    }
    onCreated(created);
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 px-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-2xl bg-surface-card p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-accent-600">Novo plano padrão</p>
            <h2 className="mt-0.5 text-[16px] font-medium text-ink-900">Como chamar?</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
            <X size={16} />
          </button>
        </div>
        <input
          autoFocus
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          placeholder="Ex.: Plano padrão - Grupo Concent"
          className="mt-4 w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent-500"
        />
        {error && <p className="mt-3 text-[12px] text-danger-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line-strong px-3.5 py-2 text-[13px] text-ink-600 hover:bg-surface-muted">
            Cancelar
          </button>
          <button type="submit" className="rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-accent-600">
            Criar
          </button>
        </div>
      </form>
    </div>
  );
}

// "Mover para dentro de…": escolher a conta sintética de destino, ver como
// fica (códigos novos, nível, quantos vínculos de De/Para vão junto) e
// confirmar. Ver planMovePreview/moveExtraAccount (planosPadrao.js) e
// remapPlanoCodes (companies.js).
function MoveExtraAccountModal({ plano, node, rows, onClose, onMoved }) {
  const state = useAppState();
  const [query, setQuery] = useState("");
  const [targetCode, setTargetCode] = useState("");
  const [error, setError] = useState("");
  const sourceCode = node.codigo_gerencial;
  const currentParent = sourceCode.split(".").slice(0, -1).join(".");
  const companies = companiesUsingPlano(plano.id);
  // Mexe no De/Para de todas as empresas do plano — só quem pode gravar em
  // todas elas (admin, ou responsável por cada uma).
  const email = String(state.userEmail || "").toLowerCase();
  const canMove = state.isAdmin || companies.every((company) => (company.responsaveis || []).some((item) => String(item).toLowerCase() === email));
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((row) => row.natureza === "Sintetica")
      .filter((row) => row.codigo_gerencial !== sourceCode && !row.codigo_gerencial.startsWith(`${sourceCode}.`) && row.codigo_gerencial !== currentParent)
      .filter((row) => !q || row.nome.toLowerCase().includes(q) || row.codigo_gerencial.toLowerCase().includes(q))
      .sort((a, b) => a.codigo_gerencial.localeCompare(b.codigo_gerencial, "pt-BR", { numeric: true }));
  }, [rows, query, sourceCode, currentParent]);
  const preview = useMemo(() => (targetCode ? planMovePreview(plano.id, sourceCode, targetCode) : null), [plano, sourceCode, targetCode]);
  const upper = Boolean(plano.nomesMaiusculos);

  function handleMove() {
    if (!preview || preview.error) return;
    const result = moveExtraAccount(plano.id, sourceCode, targetCode);
    if (result.error) {
      setError(result.error);
      return;
    }
    const grupoMacroByCode = new Map(result.moved.map((row) => [row.codigo_gerencial, row.grupo_macro]));
    const remapped = remapPlanoCodes(result.codeMap, { planoPadraoId: plano.id, grupoMacroByCode });
    onMoved({ ...result, remapped });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 px-4 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-surface-card shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-accent-600">Mover para dentro de…</p>
            <h2 className="mt-0.5 truncate text-[16px] font-medium text-ink-900">
              <span className="mr-2 font-mono text-[13px] text-ink-400">{sourceCode}</span>
              {node.nome}
            </h2>
            {node.children?.length > 0 && <p className="mt-0.5 text-[12px] text-ink-500">Vai junto com tudo que está dentro dela.</p>}
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
            <X size={16} />
          </button>
        </div>

        <div className="border-b border-line px-6 py-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar a conta de destino (nome ou código)…"
              className="h-9 w-full rounded-md border border-line-strong pl-8 pr-3 text-[13px] outline-none focus:border-accent-500"
            />
          </div>
          <p className="mt-1.5 text-[11.5px] text-ink-400">Só aparecem contas sintéticas. Pra criar uma nova conta-mãe (ex.: "Despesas sociais"), use o "+" na árvore antes.</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {candidates.map((row) => (
            <button
              key={row.codigo_gerencial}
              type="button"
              onClick={() => {
                setTargetCode(row.codigo_gerencial);
                setError("");
              }}
              className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-[13px] transition-colors ${
                targetCode === row.codigo_gerencial ? "bg-accent-50 ring-1 ring-accent-400" : "hover:bg-surface-muted"
              }`}
              style={{ paddingLeft: 10 + Math.max(0, Number(row.nivel || 1) - 1) * 14 }}
            >
              <span className="w-[120px] shrink-0 font-mono text-[11px] text-ink-400">{row.codigo_gerencial}</span>
              <span className="flex-1 truncate font-medium text-ink-800">{row.nome}</span>
              {row.extra && <span className="shrink-0 rounded-full bg-accent-50 px-2 py-0.5 text-[10px] text-accent-600">extra</span>}
            </button>
          ))}
          {candidates.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-400">Nenhuma conta sintética encontrada.</p>}
        </div>

        <div className="border-t border-line bg-surface-muted/60 px-6 py-4">
          {!preview && <p className="text-[12.5px] text-ink-500">Escolha a conta de destino na lista.</p>}
          {preview?.error && <p className="text-[12.5px] text-danger-600">{preview.error}</p>}
          {preview && !preview.error && (
            <div className="flex flex-col gap-2 text-[12.5px] text-ink-600">
              <p>
                Vai ficar dentro de <span className="font-medium text-ink-900">{planNameCase(preview.target.nome, upper)}</span> como{" "}
                <span className="font-mono font-medium text-ink-900">{preview.newBase}</span> (nível {preview.newLevel}).
              </p>
              <div className="flex flex-col gap-0.5 rounded-lg bg-surface-card p-2.5 font-mono text-[11.5px] text-ink-500">
                {preview.moved.slice(0, 5).map((row) => {
                  const old = [...preview.codeMap.entries()].find(([, code]) => code === row.codigo_gerencial)?.[0];
                  return (
                    <span key={row.codigo_gerencial} className="flex items-center gap-2">
                      {old} <ArrowRight size={11} /> <span className="text-ink-800">{row.codigo_gerencial}</span>
                      <span className="truncate font-sans text-ink-400">{planNameCase(row.nome, upper)}</span>
                    </span>
                  );
                })}
                {preview.moved.length > 5 && <span className="font-sans">+{preview.moved.length - 5} contas de dentro</span>}
              </div>
              <p>
                {preview.moved.length} conta{preview.moved.length === 1 ? "" : "s"} muda{preview.moved.length === 1 ? "" : "m"} de código.{" "}
                {preview.links
                  ? `${preview.links} vínculo${preview.links === 1 ? "" : "s"} do De/Para em ${preview.companies} empresa${preview.companies === 1 ? "" : "s"} ${preview.links === 1 ? "vai" : "vão"} junto, sozinho${preview.links === 1 ? "" : "s"} — os valores dos relatórios continuam os mesmos.`
                  : "Nenhum vínculo do De/Para aponta pra elas ainda."}
              </p>
            </div>
          )}
          {!canMove && <p className="mt-2 text-[12px] text-warning-700">Só o admin (ou quem é responsável por todas as empresas deste plano) pode mover — mexe no De/Para delas.</p>}
          {error && <p className="mt-2 text-[12px] text-danger-600">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-line-strong px-3.5 py-2 text-[13px] text-ink-600 hover:bg-surface-card">
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleMove}
              disabled={!canMove || !preview || Boolean(preview.error)}
              className="flex items-center gap-1.5 rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FolderInput size={14} /> Mover
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditExtraAccountModal({ planoPadraoId, node, upper, onClose }) {
  const [nome, setNome] = useState(node.nomeOriginal || node.nome);
  const original = node.natureza === "Sintetica" ? "Sintetica" : "Analitica";
  const [natureza, setNatureza] = useState(original);
  const [error, setError] = useState("");
  const hasChildren = node.children?.length > 0;
  const linked = useMemo(() => mappingsPointingTo(planoPadraoId, node.codigo_gerencial), [planoPadraoId, node.codigo_gerencial]);
  function handleSubmit(event) {
    event.preventDefault();
    const problem = updateExtraAccount(planoPadraoId, node.codigo_gerencial, { nome, natureza });
    if (problem) {
      setError(problem);
      return;
    }
    onClose();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 px-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-surface-card p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-accent-600">Editar conta extra</p>
            <h2 className="mt-0.5 font-mono text-[14px] text-ink-700">{node.codigo_gerencial}</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
            <X size={16} />
          </button>
        </div>
        <label className="mt-4 block text-[13px] text-ink-600">
          Nome da conta
          <input
            autoFocus
            value={nome}
            onChange={(event) => setNome(event.target.value)}
            className="mt-1 w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent-500"
          />
        </label>
        <div className="mt-4 text-[13px] text-ink-600">
          Tipo
          <div className="mt-1 flex rounded-md border border-line-strong p-0.5">
            {[
              { value: "Analitica", label: "Analítica", hint: hasChildren ? "Tem contas dentro — uma analítica não pode ter" : "Uma conta-folha — essa que aceita De/Para" },
              { value: "Sintetica", label: "Sintética", hint: "Uma subcategoria — pode ter contas dentro dela" },
            ].map((option) => {
              const blocked = option.value === "Analitica" && hasChildren;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={blocked}
                  onClick={() => setNatureza(option.value)}
                  title={option.hint}
                  className={`flex-1 rounded px-3 py-1.5 text-[12.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    natureza === option.value ? "bg-accent-500 text-white" : "text-ink-600 hover:bg-surface-muted"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {hasChildren && <p className="mt-1.5 text-[11.5px] text-ink-400">Tem contas dentro dela, então fica sintética.</p>}
        </div>
        {natureza === "Sintetica" && original === "Analitica" && (
          <div className="mt-3 rounded-lg bg-warning-50 p-3 text-[12px] leading-snug text-warning-700">
            Vira uma subcategoria: dá pra criar contas dentro dela (no "+") e ela sai da lista de destinos do De/Para.
            {linked > 0 && ` ${linked} vínculo${linked === 1 ? "" : "s"} do De/Para ${linked === 1 ? "aponta" : "apontam"} direto pra ela — ${linked === 1 ? "continua" : "continuam"} somando aqui; depois dá pra mover pras contas de dentro.`}
          </div>
        )}
        {natureza === "Analitica" && original === "Sintetica" && (
          <div className="mt-3 rounded-lg bg-accent-50 p-3 text-[12px] leading-snug text-accent-700">Vira uma conta-folha: passa a aparecer como destino no De/Para.</div>
        )}
        <div className="mt-3 rounded-lg bg-surface-muted p-3 text-[12px] text-ink-500">
          <p>
            Vai aparecer assim: <span className="font-medium text-ink-800">{planNameCase(nome || "—", upper)}</span>
          </p>
          <p className="mt-1">Maiúsculas seguem o botão "M" do plano. O código e os vínculos de De/Para continuam iguais.</p>
        </div>
        {error && <p className="mt-3 text-[12px] text-danger-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line-strong px-3.5 py-2 text-[13px] text-ink-600 hover:bg-surface-muted">
            Cancelar
          </button>
          <button type="submit" className="rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-accent-600">
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}

function AddExtraAccountModal({ planoPadraoId, parent, onClose, onCreated }) {
  const [nome, setNome] = useState("");
  const [natureza, setNatureza] = useState("Analitica");
  const [error, setError] = useState("");
  const preview = useMemo(() => previewNewExtraAccount(planoPadraoId, parent.codigo_gerencial, natureza), [planoPadraoId, parent.codigo_gerencial, natureza]);

  function handleSubmit(event) {
    event.preventDefault();
    if (!nome.trim()) {
      setError("Dê um nome pra conta.");
      return;
    }
    const row = addExtraAccount(planoPadraoId, { parentCode: parent.codigo_gerencial, nome, natureza });
    if (!row) {
      setError("Não consegui criar essa conta.");
      return;
    }
    onCreated(row);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 px-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-surface-card p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-accent-600">Conta extra</p>
            <h2 className="mt-0.5 text-[16px] font-medium text-ink-900">Dentro de "{parent.nome}"</h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
            <X size={16} />
          </button>
        </div>

        <label className="mt-4 block text-[13px] text-ink-600">
          Nome da conta
          <input
            autoFocus
            value={nome}
            onChange={(event) => setNome(event.target.value)}
            placeholder="Ex.: Adiantamento a fornecedores diversos"
            className="mt-1 w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent-500"
          />
        </label>

        <div className="mt-4 text-[13px] text-ink-600">
          Tipo
          <div className="mt-1 flex rounded-md border border-line-strong p-0.5">
            {[
              { value: "Analitica", label: "Analítica", hint: "Uma conta-folha — essa que aceita De/Para" },
              { value: "Sintetica", label: "Sintética", hint: "Uma subcategoria nova, pode ter contas dentro dela" },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setNatureza(option.value)}
                title={option.hint}
                className={`flex-1 rounded px-3 py-1.5 text-[12.5px] transition-colors ${
                  natureza === option.value ? "bg-accent-500 text-white" : "text-ink-600 hover:bg-surface-muted"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {preview && (
          <div className="mt-4 rounded-lg bg-surface-muted p-3 text-[12px] text-ink-500">
            <p>
              Código: <span className="font-mono text-ink-800">{preview.codigo_gerencial}</span> · Nível {preview.nivel} · {preview.demonstrativo} · {preview.grupo_macro}
            </p>
            <p className="mt-1">Fica disponível só pra quem usa este plano padrão — não entra no Plano gerencial global.</p>
          </div>
        )}

        {error && <p className="mt-3 text-[12px] text-danger-600">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line-strong px-3.5 py-2 text-[13px] text-ink-600 hover:bg-surface-muted">
            Cancelar
          </button>
          <button type="submit" className="rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-accent-600">
            Criar conta extra
          </button>
        </div>
      </form>
    </div>
  );
}

function PlanoEditor({ plano, onBack }) {
  const state = useAppState();
  const [tab, setTab] = useState("DRE");
  const [expanded, setExpanded] = useState(() => new Set());
  const [activeLevel, setActiveLevel] = useState(null);
  const [addingUnder, setAddingUnder] = useState(null);
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null);
  const [notice, setNotice] = useState("");
  const companies = companiesUsingPlano(plano.id);
  const canEdit = state.isAdmin || (state.isColaborador && hasAnyResponsibility(state));

  const effective = useMemo(() => {
    const base = effectivePlano(plano.id);
    const extraCodes = new Set(plano.extraAccounts.map((row) => row.codigo_gerencial));
    // Nomes no formato escolhido no botão "M" (só exibição — ver planCase.js).
    const upper = Boolean(plano.nomesMaiusculos);
    return base.map((row) => ({ ...row, nomeOriginal: row.nome, nome: planNameCase(row.nome, upper), ...(extraCodes.has(row.codigo_gerencial) ? { extra: true } : {}) }));
  }, [plano]);
  const demonstrativos = useMemo(() => [...new Set(effective.map((row) => row.demonstrativo))].sort(), [effective]);
  const rows = useMemo(() => effective.filter((row) => row.demonstrativo === tab), [effective, tab]);
  const tree = useMemo(() => buildTree(rows), [rows]);

  // Abre sempre com tudo mostrado — todos os níveis, até a conta
  // analítica — em vez de começar recolhido esperando alguém clicar nos
  // botões de nível. Refaz sozinho ao trocar de aba (BP/DRE), já que
  // `rows` muda junto.
  // Botões de nível até o nível mais fundo que existir — contas extras podem
  // descer além do 5 (nível 6, 7…).
  const maxLevel = useMemo(() => Math.max(5, ...rows.map((row) => Number(row.nivel) || 0)), [rows]);
  useEffect(() => {
    setActiveLevel(maxLevel);
    setExpanded(new Set(rows.filter((row) => Number(row.nivel) < maxLevel).map((row) => row.codigo_gerencial)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  function toggle(code) {
    setActiveLevel(null);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  function expandToLevel(level) {
    setActiveLevel(level);
    setExpanded(new Set(rows.filter((row) => Number(row.nivel) < level).map((row) => row.codigo_gerencial)));
  }

  function handleCreated(row) {
    setExpanded((current) => new Set(current).add(row.codigo_gerencial.split(".").slice(0, -1).join(".")));
    setAddingUnder(null);
  }

  function handleDeleteExtra(node) {
    if (hasExtraChildren(plano.id, node.codigo_gerencial)) {
      alert("Essa conta tem contas dentro dela — remova as de dentro primeiro.");
      return;
    }
    if (!confirm(`Excluir "${node.nome}"? Vínculos de De/Para pra ela nas empresas deste plano param de valer.`)) return;
    removeExtraAccount(plano.id, node.codigo_gerencial);
  }

  return (
    <div>
      <button type="button" onClick={onBack} className="mb-4 flex items-center gap-1.5 text-[13px] text-ink-600 hover:text-ink-900">
        <ArrowLeft size={15} />
        Planos padrão
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader eyebrow="Plano padrão" title={plano.nome} icon={Layers} />
        <div className="flex shrink-0 items-center gap-2">
          {/* "M": nomes das linhas em MAIÚSCULAS nos relatórios das empresas
              deste plano. Desligado (o padrão): só a primeira letra
              maiúscula. */}
          <div className="flex items-center gap-2 rounded-md border border-line-strong bg-surface-card py-1 pl-1 pr-2.5">
            <button
              type="button"
              aria-pressed={Boolean(plano.nomesMaiusculos)}
              disabled={!canEdit}
              onClick={() => setPlanoMaiusculo(plano.id, !plano.nomesMaiusculos)}
              title={plano.nomesMaiusculos ? "Ligado: nomes em MAIÚSCULAS. Clique pra deixar só a primeira letra maiúscula." : "Desligado: só a primeira letra maiúscula. Clique pra deixar tudo em MAIÚSCULAS."}
              className={`flex h-7 w-7 items-center justify-center rounded text-[14px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                plano.nomesMaiusculos ? "bg-accent-500 text-white shadow-sm" : "bg-surface-muted text-ink-500 hover:bg-line hover:text-ink-800"
              }`}
            >
              M
            </button>
            <span className="text-[12px] text-ink-600">{plano.nomesMaiusculos ? "TUDO MAIÚSCULO" : "Só a primeira maiúscula"}</span>
          </div>
        <button
          type="button"
          onClick={() => exportPlanoPadraoExcel(plano)}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-line-strong px-3 py-1.5 text-[12px] font-medium text-ink-700 transition-colors hover:bg-surface-muted"
        >
          <Download size={14} strokeWidth={1.8} />
          Baixar Excel
        </button>
        </div>
      </div>
      <p className="-mt-2 mb-4 text-[13px] text-ink-500">
        {plano.extraAccounts.length} conta{plano.extraAccounts.length === 1 ? "" : "s"} extra · usado por {companies.length} empresa{companies.length === 1 ? "" : "s"}
      </p>

      {companies.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5 rounded-xl bg-surface-card p-3 shadow-sm">
          {companies.map((company) => (
            <span key={company.id} className="rounded-full bg-surface-muted px-2.5 py-1 text-[12px] text-ink-700">
              {company.name}
            </span>
          ))}
        </div>
      )}

      {notice && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-xl bg-success-50 px-4 py-3 text-[13px] text-success-600">
          <span className="flex items-start gap-2">
            <Check size={16} className="mt-0.5 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice("")} className="shrink-0 text-success-600/70 hover:text-success-600">
            <X size={15} />
          </button>
        </div>
      )}

      <div className="rounded-2xl bg-surface-card p-4 shadow-sm">
        <div className="flex gap-1.5">
          {demonstrativos.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setTab(item);
                setActiveLevel(null);
              }}
              className={`rounded-full px-3.5 py-1.5 text-[13px] transition-colors ${tab === item ? "bg-accent-500 font-medium text-white" : "text-ink-600 hover:bg-surface-muted"}`}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-2.5">
          <span className="text-[12px] text-ink-400">Nível:</span>
          <div className="flex gap-1.5">
            {Array.from({ length: maxLevel }, (_, i) => i + 1).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => expandToLevel(level)}
                title={level === 5 ? "Abrir tudo até o nível analítico" : `Abrir até o nível ${level}`}
                className={`flex h-7 w-7 items-center justify-center rounded-md text-[12px] font-medium transition-colors ${
                  activeLevel === level ? "bg-accent-500 text-white" : "bg-surface-muted text-ink-600 hover:bg-accent-50 hover:text-accent-600"
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-3 text-[12px] text-ink-400">
          {rows.length} códigos no demonstrativo {tab} (global + extras deste plano)
          <span className="ml-2 text-ink-300">— passe o mouse numa linha pra adicionar uma conta extra ali dentro</span>
        </p>

        <div className="mt-2 max-h-[560px] overflow-y-auto scrollbar-thin">
          {tree.map((node) => (
            <TreeNode key={node.codigo_gerencial} node={node} depth={0} expanded={expanded} toggle={toggle} onAddChild={setAddingUnder} onEditExtra={setEditing} onMoveExtra={setMoving} onDeleteExtra={handleDeleteExtra} canEdit={canEdit} />
          ))}
          {tree.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-400">Nenhum código carregado.</p>}
        </div>
      </div>

      {addingUnder && <AddExtraAccountModal planoPadraoId={plano.id} parent={addingUnder} onClose={() => setAddingUnder(null)} onCreated={handleCreated} />}
      {moving && (
        <MoveExtraAccountModal
          plano={plano}
          node={moving}
          rows={rows}
          onClose={() => setMoving(null)}
          onMoved={(result) => {
            setMoving(null);
            const newCode = result.newBase;
            setExpanded((current) => {
              const next = new Set(current);
              const parts = newCode.split(".");
              for (let i = 1; i < parts.length; i += 1) next.add(parts.slice(0, i).join("."));
              next.add(newCode);
              return next;
            });
            setNotice(
              `"${planNameCase(result.source.nome, Boolean(plano.nomesMaiusculos))}" agora é ${newCode}, dentro de "${planNameCase(result.target.nome, Boolean(plano.nomesMaiusculos))}"` +
                (result.remapped.links ? ` — ${result.remapped.links} vínculo${result.remapped.links === 1 ? "" : "s"} do De/Para atualizado${result.remapped.links === 1 ? "" : "s"} em ${result.remapped.companies} empresa${result.remapped.companies === 1 ? "" : "s"}.` : ".")
            );
          }}
        />
      )}
      {editing && <EditExtraAccountModal planoPadraoId={plano.id} node={editing} upper={Boolean(plano.nomesMaiusculos)} onClose={() => setEditing(null)} />}
    </div>
  );
}

export default function PlanoPadraoAdmin() {
  const state = useAppState();
  const [openId, setOpenId] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const canEdit = state.isAdmin || (state.isColaborador && hasAnyResponsibility(state));

  // Clicar de novo em "Planos padrão" na barra lateral enquanto já se está
  // aqui dentro de um plano volta pra lista, sem precisar do "< Voltar".
  useEffect(() => {
    function handleReset(event) {
      if (event.detail?.path === "/parametros/planos-padrao") setOpenId(null);
    }
    window.addEventListener(RESET_SECTION_EVENT, handleReset);
    return () => window.removeEventListener(RESET_SECTION_EVENT, handleReset);
  }, []);

  const openPlano = openId ? state.planosPadrao.find((plano) => plano.id === openId) : null;
  if (openPlano) return <PlanoEditor plano={openPlano} onBack={() => setOpenId(null)} />;

  return (
    <div>
      <PageHeader
        eyebrow="Parâmetros gerais"
        title="Planos padrão"
        description="Cada empresa (ou grupo de empresas parecidas) pode ter contas extras próprias, por cima do Plano gerencial global — sem afetar as demais."
        icon={Layers}
      />

      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-900">
          {state.planosPadrao.length} plano{state.planosPadrao.length === 1 ? "" : "s"} criado{state.planosPadrao.length === 1 ? "" : "s"}
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="rounded-md bg-accent-500 px-3.5 py-2 text-[13px] font-medium text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-accent-600 hover:shadow-md"
          >
            + Novo plano padrão
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-1.5">
        {state.planosPadrao.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-surface-card px-6 py-12 text-center shadow-sm">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-50 text-accent-500">
              <Layers size={22} strokeWidth={1.6} />
            </span>
            <p className="text-[13px] font-medium text-ink-900">Nenhum plano padrão criado ainda</p>
            <p className="text-[12px] text-ink-400">Enquanto isso, toda empresa usa só o Plano gerencial global.</p>
          </div>
        )}
        {state.planosPadrao.map((plano) => {
          const companies = companiesUsingPlano(plano.id);
          return (
            <div key={plano.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-card px-3 py-2 shadow-sm transition-shadow hover:shadow-md">
              <button type="button" onClick={() => setOpenId(plano.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-600">
                  <Layers size={14} strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-[12.5px] font-medium text-ink-900">
                    {plano.nome}
                    {plano.nomesMaiusculos && (
                      <span title="Nomes em MAIÚSCULAS" className="rounded bg-accent-500 px-1 text-[10px] font-bold leading-4 text-white">
                        M
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-ink-400">
                    {plano.extraAccounts.length} conta{plano.extraAccounts.length === 1 ? "" : "s"} extra · {companies.length} empresa{companies.length === 1 ? "" : "s"}
                  </p>
                </div>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setRenaming(plano)}
                  aria-label={`Mudar o nome de ${plano.nome}`}
                  title="Mudar o nome"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line-strong text-ink-500 hover:bg-accent-50 hover:text-accent-600"
                >
                  <Pencil size={13} />
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    if (companies.length > 0) {
                      alert(`Esse plano está em uso por ${companies.length} empresa${companies.length === 1 ? "" : "s"} — troque o plano delas primeiro.`);
                      return;
                    }
                    if (confirm(`Apagar "${plano.nome}"?`)) deletePlanoPadrao(plano.id);
                  }}
                  aria-label={`Apagar ${plano.nome}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line-strong text-danger-600 hover:bg-danger-50"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {renaming && <RenamePlanoModal plano={renaming} onClose={() => setRenaming(null)} />}
      {modalOpen && <NewPlanoModal onClose={() => setModalOpen(false)} onCreated={(plano) => { setModalOpen(false); setOpenId(plano.id); }} />}
    </div>
  );
}
