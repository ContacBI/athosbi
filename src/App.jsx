import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import CompanyLayout from "./components/CompanyLayout.jsx";
import SaveErrorBanner from "./components/SaveErrorBanner.jsx";
import ParametrosLayout from "./components/ParametrosLayout.jsx";
import Landing from "./pages/Landing.jsx";
import Login from "./pages/Login.jsx";
import SetPassword from "./pages/SetPassword.jsx";
import ConfirmAccess from "./pages/ConfirmAccess.jsx";
import { supabase } from "./lib/supabaseClient.js";
import { ligarRegistroDeUso, mudouDeTela } from "./lib/uso.js";
import { EH_TESTE } from "./lib/ambiente.js";
import { aplicarTemaDoHub, biDentroDoHub, hubLigado, querPortalAtual, loginNovo } from "./lib/hub.js";
import { entrarNoModo, modoDaRota, modoGuardado, usaModos } from "./lib/modoEquipe.js";
import Empresas from "./pages/Empresas.jsx";
import CompanyHome from "./pages/CompanyHome.jsx";
import { loadPlan } from "./lib/plan.js";
import { loadCompanies } from "./lib/companies.js";
import { selectGroup } from "./lib/groups.js";
import { loadRepresentantes } from "./lib/representantes.js";
import { loadIndicatorOverrides } from "./lib/indicators.js";
import { isPortalAdmin, currentUserEmail, minhaFicha } from "./lib/access.js";
import { isColaborador, isVisualizador, listAdmins, listColaboradores } from "./lib/colaboradores.js";
import { loadPlanosPadrao, refreshEffectivePlano } from "./lib/planosPadrao.js";
import { isReformaEscritorio } from "./lib/modulos.js";
import { listarEmpresas as listarEmpresasReforma } from "./lib/reforma/api.js";
import { setData, useAppState } from "./data/useStore.js";
import { limparCopiaLocal } from "./lib/journalCache.js";
import Carregando from "./components/Carregando.jsx";

// Carregadas sob demanda (React.lazy) em vez de no pacote inicial — são as
// telas que só entram depois que a pessoa já navegou pra dentro de uma
// empresa/parâmetros, e várias delas puxam bibliotecas pesadas (jsPDF,
// html2canvas, xlsx, exceljs) só usadas nesse momento. Landing/Login/
// Empresas/CompanyHome continuam no pacote inicial — são a primeira tela
// que qualquer sessão vê.
const PainelTab = lazy(() => import("./pages/PainelTab.jsx"));
const SharedPresentation = lazy(() => import("./pages/SharedPresentation.jsx"));
const NovaSenhaHub = lazy(() => import("./hub/NovaSenhaHub.jsx"));
const Celular = lazy(() => import("./pages/Celular.jsx"));
const PersonalizarHub = lazy(() => import("./pages/PersonalizarHub.jsx"));
const Demonstrativos = lazy(() => import("./pages/Demonstrativos.jsx"));
const Dfc = lazy(() => import("./pages/Dfc.jsx"));
const Depara = lazy(() => import("./pages/Depara.jsx"));
const Conferencia = lazy(() => import("./pages/Conferencia.jsx"));
const VinculoDfc = lazy(() => import("./pages/VinculoDfc.jsx"));
const RelatoriosMensais = lazy(() => import("./pages/RelatoriosMensais.jsx"));
const Apresentacoes = lazy(() => import("./pages/Apresentacoes.jsx"));
const Carteira = lazy(() => import("./pages/Carteira.jsx"));
const Orcamento = lazy(() => import("./pages/Orcamento.jsx"));
const CargaTributaria = lazy(() => import("./pages/CargaTributaria.jsx"));
const AnaliseDesempenho = lazy(() => import("./pages/AnaliseDesempenho.jsx"));
const EntradasSaidas = lazy(() => import("./pages/EntradasSaidas.jsx"));
const DreGerencial = lazy(() => import("./pages/DreGerencial.jsx"));
const InternoContabil = lazy(() => import("./pages/InternoContabil.jsx"));
const ApuracaoIcms = lazy(() => import("./pages/ApuracaoIcms.jsx"));
const RevisaNota = lazy(() => import("./pages/RevisaNota.jsx"));
const CompaniesAdmin = lazy(() => import("./pages/parametros/CompaniesAdmin.jsx"));
const GruposAdmin = lazy(() => import("./pages/parametros/GruposAdmin.jsx"));
const DeParaAdmin = lazy(() => import("./pages/parametros/DeParaAdmin.jsx"));
const Representantes = lazy(() => import("./pages/parametros/Representantes.jsx"));
const ResponsaveisAdmin = lazy(() => import("./pages/parametros/ResponsaveisAdmin.jsx"));
const DiagnosticoDfc = lazy(() => import("./pages/parametros/DiagnosticoDfc.jsx"));
const BiAdmin = lazy(() => import("./pages/parametros/BiAdmin.jsx"));
const AcessosAdmin = lazy(() => import("./pages/parametros/AcessosAdmin.jsx"));
const Sistema = lazy(() => import("./pages/parametros/Sistema.jsx"));
const PlanoGerencial = lazy(() => import("./pages/parametros/PlanoGerencial.jsx"));
const HistoricoVersoes = lazy(() => import("./pages/parametros/HistoricoVersoes.jsx"));
const PlanoPadraoAdmin = lazy(() => import("./pages/parametros/PlanoPadraoAdmin.jsx"));
const ColaborarAdmin = lazy(() => import("./pages/parametros/ColaborarAdmin.jsx"));
const ReformaParametros = lazy(() => import("./pages/parametros/ReformaParametros.jsx"));
const Central = lazy(() => import("./pages/parametros/Central.jsx"));
const ReformaHome = lazy(() => import("./pages/reforma/ReformaHome.jsx"));
// Hub novo (src/hub, ver lib/hub.js): só no site de teste e só pro dono.
const HubLayout = lazy(() => import("./hub/HubLayout.jsx"));
const HubInicio = lazy(() => import("./hub/HubInicio.jsx"));
const HubReforma = lazy(() => import("./hub/HubReforma.jsx"));
const HubEmBreve = lazy(() => import("./hub/HubEmBreve.jsx"));
const HubFerramentas = lazy(() => import("./hub/HubFerramentas.jsx"));
const HubConteudos = lazy(() => import("./hub/HubConteudos.jsx"));
const HubConteudo = lazy(() => import("./hub/HubConteudo.jsx"));
// Console da equipe (src/equipe, ver lib/modoEquipe.js): também só no teste e
// só pra quem tem o hub.
const ConsoleLayout = lazy(() => import("./equipe/ConsoleLayout.jsx"));
const ConsoleVisaoGeral = lazy(() => import("./equipe/ConsoleVisaoGeral.jsx"));
const ConsoleClientes = lazy(() => import("./equipe/ConsoleClientes.jsx"));
const ConsoleCliente = lazy(() => import("./equipe/ConsoleCliente.jsx"));
const AbrirNaAba = lazy(() => import("./equipe/AbrirNaAba.jsx"));
const ReformaSimulacao = lazy(() => import("./pages/reforma/ReformaSimulacao.jsx"));
const ReformaPainel = lazy(() => import("./pages/reforma/ReformaPainel.jsx"));
const ReformaEmpresa = lazy(() => import("./pages/reforma/ReformaEmpresa.jsx"));

// Uso do portal pra Central (lib/uso.js): liga a coleta uma vez e avisa
// cada troca de tela.
function RegistroDeUso() {
  const { pathname } = useLocation();
  useEffect(() => {
    ligarRegistroDeUso();
  }, []);
  useEffect(() => {
    mudouDeTela(pathname);
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return <Carregando />;
}

// Visual novo (src/hub/bi.css) pra quem tem o hub ligado — liga/desliga a
// cada login, e baixa as fontes dele só nesse caso.
function TemaDoHub() {
  const state = useAppState();
  const ligado = hubLigado(state);
  useEffect(() => {
    aplicarTemaDoHub(ligado);
    if (ligado) import("./hub/fontes.js");
  }, [ligado]);
  return null;
}

// Início: pra quem tem o hub ligado (lib/hub.js), o hub é a página inicial —
// a não ser que tenha pedido o portal atual (menu da conta no hub).
function InicioOuHub() {
  const state = useAppState();
  if (hubLigado(state) && !querPortalAtual()) return <Navigate to="/hub" replace />;
  return <Landing />;
}

// Casca do hub (hub/HubLayout.jsx) em volta das páginas do hub e do B.I.:
// pra quem tem o hub, o B.I. abre dentro dele. Pros outros (e pra quem pediu
// o portal atual) o B.I. é o de sempre, e /hub volta pro início.
function CascaDoHub() {
  const state = useAppState();
  const { pathname } = useLocation();
  if (biDentroDoHub(state)) return <HubLayout />;
  if (pathname.startsWith("/hub") && !hubLigado(state)) return <Navigate to="/" replace />;
  if (pathname.startsWith("/hub")) return <HubLayout />;
  return <Outlet />;
}

// Equipe com o hub: as telas de cadastro moram no console agora — o
// endereço antigo (/parametros/x, /carteira) leva pro mesmo lugar lá dentro.
function ParametrosOuConsole() {
  const state = useAppState();
  const { pathname } = useLocation();
  if (usaModos(state)) return <Navigate to={pathname.replace(/^\/parametros\/?/, "/equipe/").replace(/\/$/, "")} replace />;
  return <ParametrosLayout />;
}

// O login de visualização (supabase/visualizador.sql) não tem console nem aba de edição: qualquer endereço delas volta pro hub.
function SoQuemEdita({ children }) {
  const state = useAppState();
  if (state.realIsVisualizador) return <Navigate to="/hub" replace />;
  return children;
}

function CarteiraOuConsole() {
  const state = useAppState();
  if (usaModos(state)) return <Navigate to="/equipe/carteira" replace />;
  return <Carteira />;
}

// A lista de empresas também: no console é "Grupos e empresas"; no portal,
// o hub (o B.I. troca de empresa pela janela do topo).
function EmpresasOuConsole() {
  const state = useAppState();
  if (usaModos(state)) return <Navigate to={state.modoEquipe === "console" ? "/equipe/clientes" : "/hub"} replace />;
  return <Empresas />;
}

// As telas de cadastro (Parâmetros), nos mesmos sub-endereços em
// /parametros e em /equipe.
function rotasDeCadastro() {
  return (
    <>
      <Route path="central" element={<Central />} />
      <Route path="empresas" element={<CompaniesAdmin />} />
      <Route path="grupo" element={<GruposAdmin />} />
      <Route path="de-para" element={<DeParaAdmin />} />
      <Route path="representantes" element={<Representantes />} />
      <Route path="responsaveis" element={<ResponsaveisAdmin />} />
      <Route path="bi" element={<BiAdmin />} />
      <Route path="acessos" element={<AcessosAdmin />} />
      <Route path="sistema" element={<Sistema />} />
      <Route path="sistema/plano-gerencial" element={<PlanoGerencial />} />
      <Route path="sistema/historico" element={<HistoricoVersoes />} />
      <Route path="sistema/diagnostico-dfc" element={<DiagnosticoDfc />} />
      <Route path="planos-padrao" element={<PlanoPadraoAdmin />} />
      <Route path="colaborar" element={<ColaborarAdmin />} />
      <Route path="reforma" element={<ReformaParametros />} />
    </>
  );
}

function AuthedApp() {
  const [session, setSession] = useState(undefined); // undefined = ainda não checou, null = deslogado
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState("");
  // Supabase dispara onAuthStateChange pra bem mais coisa que login/logout —
  // renovação silenciosa de token, revalidação ao voltar o foco na aba —
  // cada uma entregando um objeto de sessão NOVO (referência diferente)
  // mesmo sendo o mesmo usuário logado continuando. Sem essa trava, o efeito
  // de baixo re-rodava loadCompanies() a cada uma dessas, que zera
  // activeCompanyId por uma fração de segundo antes de restaurar — tempo
  // suficiente pro CompanyLayout achar que não tem empresa ativa e chutar
  // de volta pra /empresas no meio de qualquer edição. Só recarrega quando
  // o usuário logado de fato muda (login novo, troca de conta, logout).
  const bootedForUserRef = useRef(null);

  // Auth primeiro: só faz sentido ir buscar dados no Supabase (empresas,
  // plano gerencial etc.) depois de saber que existe uma sessão — as
  // políticas de RLS do banco exigem usuário autenticado pra tudo (ver
  // supabase/schema.sql), então sem isso as leituras só voltariam vazias.
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null));
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        // Sessão encerrada (logout, token expirado) — volta pra tela de
        // carregar de novo da próxima vez que logar, em vez de continuar
        // mostrando dados de uma sessão que não existe mais.
        bootedForUserRef.current = null;
        setReady(false);
        setBootError("");
        // A cópia local do razão (ver lib/journalCache.js) não fica no
        // navegador depois que a pessoa sai.
        limparCopiaLocal();
      }
    });
    return () => subscription.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    if (bootedForUserRef.current === session.user.id) return; // já carregado pra esse usuário — token só renovou
    bootedForUserRef.current = session.user.id;
    Promise.all([
      loadPlan(),
      // No console da equipe (e na aba que ele abre, /abrir) não reabre a última empresa/grupo (nem baixa o razão dela) — ver loadCompanies.
      loadCompanies({ semAbrir: /^\/(equipe|abrir)(\/|$)/.test(window.location.pathname) }),
      loadRepresentantes(),
      loadIndicatorOverrides(),
      isPortalAdmin(),
      loadPlanosPadrao(),
      isColaborador(),
      currentUserEmail(),
      isReformaEscritorio(),
      // Empresas da Reforma Tributária que a pessoa enxerga (RLS) — sem
      // elas o portal abre normalmente, só sem o botão da Reforma.
      listarEmpresasReforma().catch((error) => {
        console.error("Falha ao listar as empresas da Reforma Tributária:", error);
        return [];
      }),
      isVisualizador(),
    ])
      .then(async ([, companiesResult, , , adminFlag, , colaboradorFlag, email, reformaFlag, reformaEmpresas, visualizadorFlag]) => {
        setData({ isAdmin: adminFlag, isColaborador: colaboradorFlag, realIsAdmin: adminFlag, realIsColaborador: colaboradorFlag, realIsVisualizador: visualizadorFlag, visaoCliente: false, modoEquipe: null, userEmail: email, isReformaEscritorio: reformaFlag, reformaEmpresas });
        // Equipe com o hub: já entra no modo do endereço (portal = vê como o
        // cliente, console = edita) — um F5 no B.I. continua no mesmo modo.
        entrarNoModo(modoDaRota(window.location.pathname, modoGuardado()));
        // Cliente: quais módulos complementares (Orçamento, Carga…) foram
        // liberados na ficha dele — sem ficha (ou sem a tabela), só o B.I.
        if (!adminFlag && !colaboradorFlag) {
          minhaFicha()
            .then((ficha) => setData({ modulosCliente: Array.isArray(ficha?.modulos) ? ficha.modulos : [], nomeUsuario: ficha?.nome || "" }))
            .catch(() => setData({ modulosCliente: [] }));
        } else {
          // Equipe: o nome vem do cadastro de admin/colaborador (Parâmetros ›
          // Colaborar) — só pra saudação do Início.
          Promise.all([listAdmins().catch(() => []), listColaboradores().catch(() => [])]).then(([admins, colaboradores]) => {
            const eu = [...admins, ...colaboradores].find((pessoa) => pessoa.email === email && pessoa.nome);
            if (eu) setData({ nomeUsuario: eu.nome });
          });
        }
        // selectGroup marca state.activeGroupId de forma SÍNCRONA (antes de
        // qualquer await) — isso basta pro CompanyLayout não chutar de volta
        // pra /empresas num F5 dentro de um grupo. O razão dos membros chega
        // depois, em segundo plano, com o percentual na barra do topo; NÃO
        // espera por ele aqui, senão um grupo grande deixava o portal
        // inteiro preso em "Carregando portal…" até baixar tudo.
        if (companiesResult?.groupId) {
          selectGroup(companiesResult.groupId, { skipPersist: true }).catch((error) => console.error("Falha ao reabrir o grupo:", error));
        }
        // loadCompanies() já chama selectCompany() internamente, que por
        // sua vez chama refreshEffectivePlano() — mas isso roda em
        // paralelo com loadPlanosPadrao() aqui em cima (mesmo Promise.all),
        // sem garantia de ordem. Se planosPadrao ainda não tinha chegado
        // naquele momento, as contas extras ficariam de fora até a próxima
        // troca de empresa. Chamar de novo aqui, já com tudo resolvido,
        // garante que a primeira tela já sai certa.
        refreshEffectivePlano();
      })
      .catch((error) => {
        console.error("Falha ao iniciar o portal:", error);
        setBootError(String(error?.message || error));
        bootedForUserRef.current = null; // permite tentar de novo
      })
      .finally(() => setReady(true));
  }, [session]);

  if (session === undefined) {
    return <Carregando tela texto="Carregando portal…" />;
  }

  if (session === null) {
    return <Login />;
  }

  if (!ready) {
    return <Carregando tela texto="Carregando portal…" />;
  }

  if (bootError) {
    const sessaoVencida = /JWT expired|PGRST303|sess[aã]o/i.test(bootError);
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-surface-page px-6 text-center">
        <p className="max-w-md text-[14px] font-medium text-ink-900">{sessaoVencida ? "Sua sessão venceu enquanto o portal estava fechado." : "Não consegui carregar o portal agora."}</p>
        <p className="max-w-lg text-[12.5px] text-ink-500">{sessaoVencida ? "Tente de novo — se continuar, entre de novo com seu e-mail e senha." : `Detalhe: ${bootError}`}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-accent-500 px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-600">
            Tentar de novo
          </button>
          <button type="button" onClick={() => supabase.auth.signOut()} className="rounded-full border border-line-strong px-4 py-2 text-[13px] font-medium text-ink-700 hover:bg-surface-muted">
            Entrar de novo
          </button>
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <RegistroDeUso />
      <TemaDoHub />
      <SaveErrorBanner />
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route index element={<InicioOuHub />} />
        <Route path="definir-senha" element={<SetPassword />} />
        <Route path="empresas" element={<EmpresasOuConsole />} />
        <Route path="carteira" element={<CarteiraOuConsole />} />
        <Route path="parametros" element={<ParametrosOuConsole />}>
          <Route index element={<Navigate to="empresas" replace />} />
          {rotasDeCadastro()}
        </Route>
        <Route path="equipe" element={<SoQuemEdita><ConsoleLayout /></SoQuemEdita>}>
          <Route index element={<ConsoleVisaoGeral />} />
          <Route path="clientes" element={<ConsoleClientes />} />
          <Route path="clientes/:tipo/:id" element={<ConsoleCliente />} />
          <Route path="carteira" element={<Carteira dentroDoConsole />} />
          {rotasDeCadastro()}
        </Route>
        {/* A aba nova que o console abre pro B.I. (lib/abrirEmOutraAba.js). */}
        <Route path="abrir" element={<SoQuemEdita><AbrirNaAba /></SoQuemEdita>} />
        <Route path="reforma" element={<ReformaHome />} />
        <Route path="reforma/painel" element={<ReformaPainel />} />
        <Route path="reforma/empresa/:id" element={<ReformaEmpresa />} />
        <Route path="reforma/simulacao/:id" element={<ReformaSimulacao />} />
        {/* O hub e o B.I. na mesma casca pra quem tem o hub (o B.I. abre dentro do hub); pros outros, só o B.I. de sempre. */}
        <Route element={<CascaDoHub />}>
          <Route path="hub">
            <Route index element={<HubInicio />} />
            <Route path="reforma" element={<HubReforma />} />
            <Route path="tributario" element={<Navigate to="/hub/reforma" replace />} />
            <Route path="servicos" element={<HubEmBreve area="servicos" />} />
            <Route path="conteudos" element={<HubConteudos />} />
            <Route path="conteudos/:slug" element={<HubConteudo />} />
            <Route path="ferramentas" element={<HubFerramentas />} />
          </Route>
          <Route path="empresa" element={<CompanyLayout />}>
            <Route index element={<CompanyHome />} />
            <Route path="painel/:tabId" element={<PainelTab />} />
            <Route path="celular" element={<Celular />} />
            <Route path="personalizar" element={<PersonalizarHub />} />
            <Route path="demonstrativos" element={<Demonstrativos />} />
            <Route path="dfc" element={<Dfc />} />
            <Route path="de-para" element={<Depara />} />
            <Route path="conferencia" element={<Conferencia />} />
            <Route path="vinculo-dfc" element={<VinculoDfc />} />
            <Route path="relatorios" element={<RelatoriosMensais />} />
            <Route path="apresentacoes" element={<Apresentacoes />} />
            <Route path="orcamento" element={<Orcamento />} />
            <Route path="carga-tributaria" element={<CargaTributaria />} />
            <Route path="analise-desempenho" element={<AnaliseDesempenho />} />
            <Route path="entradas-saidas" element={<EntradasSaidas />} />
            <Route path="dre-gerencial" element={<DreGerencial />} />
            <Route path="revisa-nota" element={<RevisaNota />} />
            <Route path="interno-contabil" element={<InternoContabil />} />
            <Route path="apuracao-icms" element={<ApuracaoIcms />} />
            <Route path="apresentacoes/:deckId" element={<Apresentacoes />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

// Site de teste (homologação): selo fixo em todas as telas e "[TESTE]" no
// título da aba — pra ninguém confundir com o oficial (ver lib/ambiente.js).
// Mostra de quando é a cópia do oficial (copia_do_oficial, só no banco de
// teste — ver supabase/teste/copia_do_oficial.sql); antes do login, ou sem
// cópia ainda, só "Ambiente de teste".
function SeloDeTeste() {
  const [copia, setCopia] = useState("");
  useEffect(() => {
    if (!document.title.startsWith("[TESTE]")) document.title = `[TESTE] ${document.title}`;
    const buscar = () =>
      supabase
        .from("copia_do_oficial")
        .select("feita_em")
        .order("feita_em", { ascending: false })
        .limit(1)
        .then(({ data }) => setCopia(data?.[0]?.feita_em ? new Date(data[0].feita_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""));
    buscar();
    const { data } = supabase.auth.onAuthStateChange((evento) => evento === "SIGNED_IN" && buscar());
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <div className="selo-teste pointer-events-none fixed left-1/2 top-1.5 z-[1000] -translate-x-1/2 whitespace-nowrap rounded-full bg-warning-500/95 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.08em] text-white shadow-lg ring-2 ring-white/70">
      Ambiente de teste{copia ? ` · cópia do oficial de ${copia}` : ""}
    </div>
  );
}

export default function App() {
  return (
    <>
      {EH_TESTE && <SeloDeTeste />}
      <AppConteudo />
    </>
  );
}

function AppConteudo() {
  // Antes de qualquer checagem de sessão — quem chega aqui (link de convite
  // ou de "esqueci minha senha", ver ConfirmAccess.jsx) ainda não está
  // logado de propósito; a troca de verdade só acontece dentro do clique
  // no botão daquela página. Fica FORA de AuthedApp (que já usa useState
  // logo na primeira linha) pra não ter hook nenhum condicionado a essa
  // checagem de pathname. Comparação crua de window.location porque isso
  // roda antes do <BrowserRouter> existir.
  if (window.location.pathname === "/confirmar-acesso") {
    // No teste, a senha nova no visual do hub (uma tela só, ver NovaSenhaHub.jsx).
    if (loginNovo())
      return (
        <Suspense fallback={<Carregando escuro texto="Abrindo…" />}>
          <NovaSenhaHub />
        </Suspense>
      );
    return <ConfirmAccess />;
  }
  // Apresentação compartilhada por link (/p/<código>): aberta por quem não
  // tem login — nem passa pela checagem de sessão nem carrega o portal.
  const shared = window.location.pathname.match(/^\/p\/([A-Za-z0-9]{20,64})\/?$/);
  if (shared) {
    return (
      <Suspense fallback={<Carregando escuro texto="Abrindo a apresentação…" />}>
        <SharedPresentation token={shared[1]} />
      </Suspense>
    );
  }
  return <AuthedApp />;
}
