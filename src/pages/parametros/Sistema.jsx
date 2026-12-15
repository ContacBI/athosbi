import { Navigate } from "react-router-dom";
import { ListTree, GitBranch, History, SearchCheck, SlidersHorizontal } from "lucide-react";
import { useAppState } from "../../data/useStore.js";
import PageHeader from "../../components/PageHeader.jsx";
import FeaturePreviewCard from "../../components/FeaturePreviewCard.jsx";

const ITEMS = [
  {
    icon: ListTree,
    title: "Plano gerencial",
    description: "Estrutura de códigos, contas e demonstrativos usada por todas as empresas.",
    to: "/parametros/sistema/plano-gerencial",
  },
  {
    icon: History,
    title: "Histórico de versões (backup automático)",
    description: "Cada alteração no cadastro das empresas, grupos, plano e biblioteca guarda a versão anterior por 60 dias. Veja, baixe ou restaure.",
    to: "/parametros/sistema/historico",
  },
  {
    icon: SearchCheck,
    title: "Diagnóstico da DFC: sem contrapartida",
    description: "Percorre todas as empresas e lista os lançamentos de caixa que a DFC não conseguiu ligar a uma contrapartida.",
    to: "/parametros/sistema/diagnostico-dfc",
  },
  {
    icon: GitBranch,
    title: "Estrutura e regras da DFC",
    description: "Linhas da DFC direta e as regras que classificam cada movimento de caixa.",
  },
];

export default function Sistema() {
  const state = useAppState();
  // Admin-only mesmo pra colaborador Restrito, que entra no resto de
  // Parâmetros — ver ParametrosLayout.jsx.
  if (!state.isAdmin) return <Navigate to="/parametros/empresas" replace />;
  return (
    <div>
      <PageHeader
        eyebrow="Parâmetros gerais"
        title="Configurações do sistema"
        description="Regras e estruturas compartilhadas por todas as empresas do portal."
        icon={SlidersHorizontal}
      />

      <div className="flex flex-col gap-3">
        {ITEMS.map((item) => (
          <FeaturePreviewCard key={item.title} {...item} />
        ))}
      </div>
    </div>
  );
}
