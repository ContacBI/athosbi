import { useAppState } from "../data/useStore.js";
import { salvarAjuste } from "../lib/ajustesDoRelatorio.js";

const OPCOES = [
  { id: "month", label: "Mensal" },
  { id: "bimester", label: "Bimestral" },
  { id: "quarter", label: "Trimestral" },
];

// No cartão de demonstração do painel: as colunas por mês, bimestre ou trimestre do calendário. Fica fora do PDF.
export default function SeletorDeAgrupamento() {
  const atual = useAppState().cardGranularity || "month";
  return (
    <div className="inline-flex items-center gap-0.5 rounded-full bg-surface-muted p-0.5" data-nao-imprimir="">
      {OPCOES.map((opcao) => (
        <button
          key={opcao.id}
          type="button"
          aria-pressed={atual === opcao.id}
          onClick={() => salvarAjuste({ cardGranularity: opcao.id })}
          className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${atual === opcao.id ? "bg-surface-card text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800"}`}
        >
          {opcao.label}
        </button>
      ))}
    </div>
  );
}
