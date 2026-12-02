import { Eye, X } from "lucide-react";
import { useAppState } from "../data/useStore.js";
import { entrarNoModo, usaModos } from "../lib/modoEquipe.js";

// Aviso de só leitura no topo do B.I. A equipe sempre edita (sem "visão do cliente" — pedido do Izaias, 02/12/2026); o aviso só aparece no login de
// visualização e no "Ver como" uma pessoa de um cliente (lib/modoEquipe.js), com a saída.
export function ModoDaTela({ className = "" }) {
  const state = useAppState();
  if (!usaModos(state) || state.modoEquipe !== "portal" || (!state.realIsVisualizador && !state.pessoaVista)) return null;
  const nome = state.pessoaVista ? String(state.pessoaVista.nome || state.pessoaVista.email).split(/[ @]/)[0] : "";
  return (
    <span title={nome ? `Vendo exatamente o que ${state.pessoaVista.nome || state.pessoaVista.email} vê (só leitura)` : "Vendo o que o cliente vê (só leitura)"} className={`flex h-8 items-center gap-1 rounded-md border border-accent-500/50 bg-accent-500/15 px-2.5 text-[12px] font-semibold text-accent-700 ${className}`}>
      <Eye size={14} strokeWidth={1.8} /> {nome ? `Como ${nome}` : "Visão do cliente"} · só leitura
      {!state.realIsVisualizador && (
        <button type="button" onClick={() => entrarNoModo("console")} title="Sair e voltar a editar" className="ml-1.5 flex h-6 items-center gap-1 rounded bg-accent-500 px-2 text-[11.5px] font-semibold text-white hover:bg-accent-600">
          <X size={12} /> Sair
        </button>
      )}
    </span>
  );
}
