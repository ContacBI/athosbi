import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeftRight, BarChart3, GitCompareArrows, Gauge, LayoutGrid, PackageCheck, Percent, Receipt, Target, X } from "lucide-react";

// Módulos da empresa aberta (menu lateral): o B.I Contábil (resumo, demonstrativos, indicadores, gráficos) e os módulos complementares.
// Pra acrescentar um módulo novo é só uma linha aqui + a rota em App.jsx.
const MODULOS = [
  {
    id: "bi",
    nome: "B.I Contábil",
    descricao: "Resumo, demonstrativos, indicadores e gráficos",
    icone: LayoutGrid,
    to: "/empresa",
    // tudo que não é um dos módulos complementares abaixo é o B.I
    ativo: (path) => !path.startsWith("/empresa/orcamento") && !path.startsWith("/empresa/carga-tributaria") && !path.startsWith("/empresa/analise-desempenho") && !path.startsWith("/empresa/entradas-saidas") && !path.startsWith("/empresa/dre-gerencial") && !path.startsWith("/empresa/revisa-nota") && !path.startsWith("/empresa/interno-contabil") && !path.startsWith("/empresa/apuracao-icms"),
  },
  {
    id: "orcamento",
    nome: "Orçamento",
    descricao: "Orçado x realizado, mês a mês",
    icone: Target,
    to: "/empresa/orcamento",
    ativo: (path) => path.startsWith("/empresa/orcamento"),
    precisaDeDados: true,
  },
  {
    id: "carga-tributaria",
    nome: "Carga tributária",
    descricao: "Impostos do fiscal ÷ faturamento",
    icone: Percent,
    to: "/empresa/carga-tributaria",
    ativo: (path) => path.startsWith("/empresa/carga-tributaria"),
  },
  {
    id: "analise-desempenho",
    nome: "Análise de desempenho",
    descricao: "O que mais pesa no faturamento",
    icone: Gauge,
    to: "/empresa/analise-desempenho",
    ativo: (path) => path.startsWith("/empresa/analise-desempenho"),
    precisaDeDados: true,
  },
  {
    id: "entradas-saidas",
    nome: "Entradas x Saídas",
    descricao: "Notas fiscais por acumulador",
    icone: ArrowLeftRight,
    to: "/empresa/entradas-saidas",
    ativo: (path) => path.startsWith("/empresa/entradas-saidas"),
  },
  {
    id: "dre-gerencial",
    nome: "DRE Gerencial",
    descricao: "Vendas e despesas do Gestão Click",
    icone: BarChart3,
    to: "/empresa/dre-gerencial",
    ativo: (path) => path.startsWith("/empresa/dre-gerencial"),
  },
  {
    id: "interno-contabil",
    nome: "Interno x Contábil",
    descricao: "Demonstrativo interno e DFC",
    icone: GitCompareArrows,
    to: "/empresa/interno-contabil",
    ativo: (path) => path.startsWith("/empresa/interno-contabil"),
  },
  {
    id: "revisa-nota",
    nome: "Revisa Nota",
    descricao: "Produtos e clientes: classificação IBS/CBS",
    icone: PackageCheck,
    to: "/empresa/revisa-nota",
    ativo: (path) => path.startsWith("/empresa/revisa-nota"),
  },
  {
    id: "apuracao-icms",
    nome: "Apuração de ICMS",
    descricao: "Débitos, créditos e saldo mês a mês",
    icone: Receipt,
    to: "/empresa/apuracao-icms",
    ativo: (path) => path.startsWith("/empresa/apuracao-icms"),
  },
];

// `liberados`: os módulos complementares que esta pessoa pode ver (ver
// modulosLiberados em lib/modulos.js) — o B.I Contábil está sempre.
export default function ModulesSidebar({ onClose, isGroup, hasData, overlay, liberados = [] }) {
  const navigate = useNavigate();
  const location = useLocation();
  const itens = MODULOS.filter((item) => (item.id === "bi" || liberados.includes(item.id)) && !(item.soEmpresa && isGroup) && !(item.precisaDeDados && !hasData));

  const painel = (
    <nav aria-label="Módulos" className={`bi-lateral flex w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface-card p-3 ${overlay ? "h-full shadow-xl" : "min-h-[calc(100vh-64px)]"}`}>
      <div className="mb-1 flex items-center justify-between px-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-400">Módulos</p>
        <button type="button" onClick={onClose} aria-label="Fechar menu" title="Fechar menu" className="flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-surface-muted hover:text-ink-700">
          <X size={14} />
        </button>
      </div>
      {itens.map((item) => {
        const Icon = item.icone;
        const ativo = item.ativo(location.pathname);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              navigate(item.to);
              if (overlay) onClose();
            }}
            aria-current={ativo ? "page" : undefined}
            className={`flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${ativo ? "bg-accent-500/12 text-accent-700" : "text-ink-700 hover:bg-surface-muted"}`}
          >
            <Icon size={16} strokeWidth={1.9} className={`mt-0.5 shrink-0 ${ativo ? "text-accent-600" : "text-ink-400"}`} />
            <span className="min-w-0">
              <span className={`block text-[13px] ${ativo ? "font-semibold" : "font-medium"}`}>{item.nome}</span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">{item.descricao}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );

  if (!overlay) return painel;
  return (
    <div className="fixed inset-0 z-40 flex">
      {painel}
      <button type="button" aria-label="Fechar menu" onClick={onClose} className="flex-1 bg-black/40" />
    </div>
  );
}
