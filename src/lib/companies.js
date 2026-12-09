import { state, setData } from "../data/useStore.js";
import { lembrarRecente } from "./recentes.js";
import {
  COMPANIES_KEY,
  ACTIVE_COMPANY_KEY,
  GROUPS_KEY,
  ACTIVE_GROUP_KEY,
  readStoredArray,
  readPersistent,
  writePersistent,
  readPersistentByPrefix,
  deletePersistent,
  companyKey,
  readCompanyJournal,
  writeCompanyJournal,
  compactarRazao,
  esquecerFormatoAntigo,
  razaoNoFormatoAntigo,
  deleteCompanyJournal,
  COMPANY_KEY_PREFIX,
  rememberActiveWorkspace,
} from "./persistence.js";
import { DEFAULT_NATURE_RULES } from "./accountNature.js";
import { supabase, MONTHLY_REPORTS_BUCKET } from "./supabaseClient.js";
import { isPortalAdmin } from "./access.js";
import { refreshEffectivePlano } from "./planosPadrao.js";

// Remembers, per company id, the exact array/object reference last sent to
// Supabase for that company's journal and for the rest of its record — so a
// save that didn't touch a given company (the vast majority of saves: a
// De/Para edit or a dashboard tweak only ever changes the active company)
// skips re-uploading it entirely. `.map()` calls that leave a company
// untouched hand back the very same object/array reference, so a `!==`
// check reliably tells "actually edited" apart from "just along for the
// ride in the same companies array". This is also what makes it SAFE for
// two tabs/devices to be open at once: each company now lives in its own
// Supabase row (companyKey), so a tab only ever writes the rows it actually
// changed — it can never blast a stale in-memory copy of some OTHER
// company over a newer row it never even read.
const lastWrittenJournals = new Map();
const lastWrittenRecords = new Map();

// Versão (updatedAt) de cada empresa que ESTA aba leu ou gravou por último.
// Antes de gravar, confere se o banco ainda está nessa versão: se outra aba
// ou outro computador gravou depois, esta aba está com dado velho e gravar
// apagaria o trabalho dele (foi assim que o De/Para da SESCAP perdeu
// vínculos em 21/10/2026). Nesse caso recusa e pede pra recarregar.
const knownVersions = new Map();
async function assertNoConflict(company) {
  const known = knownVersions.get(company.id);
  if (!known) return;
  let server = "";
  try {
    const { data } = await supabase.from("app_storage").select("v:value->>updatedAt").eq("key", companyKey(company.id)).maybeSingle();
    server = data?.v || "";
  } catch {
    return; // sem como conferir agora: segue o caminho normal (que tem os próprios retries)
  }
  if (server && server > known) {
    throw new Error(`"${company.name}" foi alterada em outra tela ou por outra pessoa depois que você abriu. Recarregue a página (F5) antes de salvar, pra não apagar o trabalho dela.`);
  }
}

function writeStoredCompanies(companies, { allowEmptyJournal = false, onProgress } = {}) {
  const report = typeof onProgress === "function" ? onProgress : () => {};
  const writes = companies.map((company) => {
    // Compared against the COMPANY object itself, not a `{ ...company }`
    // copy — object-rest-spread always allocates a new object, so
    // comparing copies would never match and this whole skip-what-didn't-
    // change mechanism would silently do nothing. Comparing the real
    // reference works because a `.map()` that leaves a given company
    // untouched hands back that exact same object every time.
    const recordChanged = lastWrittenRecords.get(company.id) !== company;
    // journalLoadFailed (ver loadCompanies) trava a escrita do razão dessa
    // empresa por completo, mesmo que a referência pareça "mudada" — foi
    // exatamente essa combinação (leitura falhou -> vira [] -> qualquer
    // ação de salvar reescreve [] por cima do razão de verdade) que quase
    // apagou o razão de empresas inteiras. Sem o razão de verdade em mãos,
    // não tem "salvar mesmo assim" seguro aqui: melhor a edição do usuário
    // não persistir agora (ele recarrega a página e tenta de novo) do que
    // arriscar sobrescrever dado real com um array vazio.
    //
    // `!company.journalLoaded` cobre um segundo jeito de chegar no MESMO
    // problema: o razão agora carrega sob demanda (ensureCompanyJournalLoaded
    // em selectCompany) — se o usuário troca de empresa de novo ANTES
    // dessa busca terminar, persistActiveCompany roda pra empresa que ele
    // está deixando com state.journal ainda no placeholder [] (a busca
    // real nem voltou ainda). Sem essa trava, isso gravava [] de verdade
    // por cima do razão real no Supabase — foi o que aconteceu com as
    // empresas de demonstração ao navegar rápido entre elas.
    const journalSafeToWrite = company.journalLoaded && !company.journalLoadFailed;
    const journalChanged = journalSafeToWrite && lastWrittenJournals.get(company.id) !== company.journal;
    if (!journalSafeToWrite && lastWrittenRecords.get(company.id) !== company) {
      console.error(`Empresa "${company.name}" (${company.id}): razão ainda não carregou (ou falhou) — pulando a escrita do razão pra não sobrescrever com vazio.`);
    }
    // Segunda trava, independente da de cima: uma gravação que troca um
    // razão que JÁ tinha lançamentos de verdade por um vazio é sempre
    // suspeita (uma corrida entre duas telas salvando quase ao mesmo
    // tempo, um estado que zerou sem querer no meio de uma troca de
    // empresa, etc.) — só é legítima quando quem chamou persistActiveCompany
    // avisou explicitamente (allowEmptyJournal: true), que é exatamente o
    // que removeJournalMonths faz depois de o usuário confirmar a exclusão.
    // Foi uma gravação vazia SEM esse aviso que apagou de verdade o razão
    // da 0341 MICROMEDICAL (31249 lançamentos) em 27/08/2026 — o registro
    // leve ainda dizia "31249" porque essa contagem é que ficou sem
    // atualizar (ver abaixo), mas o razão em si virou [] no Supabase.
    const previousLength = (lastWrittenJournals.get(company.id) || []).length;
    const newLength = (company.journal || []).length;
    const suspiciousWipe = journalChanged && newLength === 0 && previousLength > 0 && !allowEmptyJournal;
    if (suspiciousWipe) {
      console.error(
        `Empresa "${company.name}" (${company.id}): bloqueei uma gravação que zerava o razão (tinha ${previousLength} lançamentos) sem confirmação explícita de exclusão total. Recarregue a página antes de tentar de novo.`
      );
    }
    const journalWillWrite = journalChanged && !suspiciousWipe;
    if (!journalWillWrite && !recordChanged) {
      if (suspiciousWipe) return Promise.reject(new Error(`Gravação bloqueada: o razão de "${company.name}" ficaria vazio sem confirmação de exclusão.`));
      return null;
    }
    // O banco recusaria de qualquer jeito (RLS) — mas só DEPOIS de receber o
    // corpo inteiro: quem só tem leitura subia o registro (e às vezes o
    // razão, MB por pedaço) a cada troca de empresa só pra levar um 403.
    // Mesma rejeição de antes pra quem chama, sem o upload — mas só pra
    // empresa ativa (a que está sendo salva de fato). Uma OUTRA empresa sem
    // permissão que ficou "suja" na memória (um save recusado antes) só
    // está de carona no array: recusar por ela fazia o save da empresa
    // ativa, que gravou certinho, parecer que falhou.
    if (!canWriteCompany(company)) {
      if (company.id !== state.activeCompanyId) return null;
      return Promise.reject(new Error(`Sem permissão pra salvar "${company.name}" — só admin ou responsável pela empresa.`));
    }
    const pending = [];
    const guard = assertNoConflict(company);
    if (journalWillWrite) {
      // Só marca como "já salvo" DEPOIS que a escrita realmente confirmar no
      // Supabase — marcar antes (como era) deixava esse cache mentindo "já
      // está salvo" pra uma escrita que na verdade tinha falhado, fazendo
      // uma tentativa seguinte (com os mesmos dados, mesma referência) ser
      // pulada por engano por achar que não tinha nada novo pra gravar.
      const journalToWrite = company.journal;
      // O razão em si é o que demora (é a escrita grande, em pedaços,
      // sujeita à conexão instável) — reserva 95% da barra pra ele e só os
      // 5% finais pro registro leve, que grava rápido logo em seguida.
      pending.push(
        guard.then(() => writeCompanyJournal(company.id, journalToWrite || [], { onProgress: (fraction) => report(fraction * 0.95) })).then(() => {
          lastWrittenJournals.set(company.id, journalToWrite);
        })
      );
    }
    // Grava o registro sempre que o razão mudou também (mesmo se mais nada
    // mudou) — é onde `journalCount` fica atualizado. loadCompanies() lê só
    // esse número pra mostrar "X lançamentos" na lista, sem baixar o razão
    // inteiro de cada empresa — sem isso aqui, o contador ficaria
    // desatualizado toda vez que o razão muda sozinho (ex.: importar um
    // mês novo de diário).
    if (recordChanged || journalWillWrite) {
      const { journal, journalLoadFailed, journalLoaded, ...record } = company; // nenhum dos 3 é persistido — journal tem write própria, os outros dois são só sinal local desta aba
      // Só recalcula journalCount a partir de company.journal quando ele é
      // o razão DE VERDADE (journalSafeToWrite) e a gravação do razão não
      // foi bloqueada acima — senão, ficaria "0 lançamentos" mostrado por
      // cima do valor real sem o razão em si ter sido tocado.
      const recordToWrite = { ...record, journalCount: journalWillWrite ? (company.journal || []).length : company.journalCount };
      pending.push(
        guard
          .then(() => writePersistent(companyKey(company.id), recordToWrite))
          .then(() => {
            lastWrittenRecords.set(company.id, company);
            if (recordToWrite.updatedAt) knownVersions.set(company.id, recordToWrite.updatedAt);
          })
      );
    }
    const settled = Promise.all(pending).then(() => report(1));
    return suspiciousWipe ? settled.then(() => Promise.reject(new Error(`Gravação bloqueada: o razão de "${company.name}" ficaria vazio sem confirmação de exclusão.`))) : settled;
  });
  return Promise.all(writes.filter(Boolean));
}

// Espelho, no app, das políticas de escrita de app_storage (ver
// app_storage_insert_scoped/app_storage_update_scoped em
// supabase/schema.sql): admin grava tudo; colaborador grava empresa onde é
// responsável, ou cria uma empresa nova (registro que ainda não existe no
// banco — nunca foi lido nem gravado por esta aba); cliente (só leitura)
// não grava nada. Serve só pra não mandar pro banco o que ele vai recusar
// — quem decide de verdade continua sendo a RLS.
function canWriteCompany(company) {
  if (state.isAdmin) return true;
  if (!state.isColaborador) return false;
  const email = String(state.userEmail || "").toLowerCase();
  if ((company.responsaveis || []).some((item) => String(item).toLowerCase() === email)) return true;
  return !lastWrittenRecords.has(company.id);
}

// Lista de grupos: admin ou qualquer colaborador (mesma política acima).
export function canWriteGroups() {
  return Boolean(state.isAdmin || state.isColaborador);
}

function writeStoredGroups(groups) {
  if (!canWriteGroups()) return Promise.reject(new Error("Sem permissão pra salvar grupos — só admin ou colaborador."));
  return writePersistent(GROUPS_KEY, groups);
}

export function activeCompany() {
  if (state.activeGroupId) return null;
  return state.companies.find((company) => company.id === state.activeCompanyId) || null;
}

// A journal imported with an older/partial de-para can carry stale
// codigo_gerencial values. Re-stamp every entry from the company's current
// mapping so reports always reflect the latest de/para. Exported so the
// De/Para editor can re-stamp the already-loaded journal the instant a
// mapping changes, without requiring a company reselect/reload.
export function remapJournal(journal, mappings) {
  const mapping = new Map(mappings.map((row) => [row.classificacao, row]));
  return journal.map((entry) => {
    const map = mapping.get(entry.classificacao);
    // An unmapped account must not retain a former managerial destination.
    // This is especially important after a plano account is edited/deleted:
    // its old De/Para is intentionally invalidated across every company.
    if (!map) {
      return {
        ...entry,
        codigo_gerencial: "",
        categoria_gerencial: "",
        demonstrativo: "",
        grupo_macro: "",
      };
    }
    return {
      ...entry,
      codigo_gerencial: map.codigo_gerencial || "",
      categoria_gerencial: map.categoria_gerencial || "",
      demonstrativo: map.demonstrativo || "",
      grupo_macro: map.grupo_macro || "",
    };
  });
}

// The plano gerencial is shared by all companies, but each company owns its
// own De/Para. When a target line changes, prior links to its old definition
// are deliberately discarded instead of silently pointing to a new meaning.
// Returns how many links were removed, so callers can give the user a clear
// confirmation message.
export function invalidateMappingsForPlanoCodes(codes) {
  const invalidCodes = new Set((Array.isArray(codes) ? codes : [codes]).filter(Boolean));
  if (!invalidCodes.size) return 0;
  let removed = 0;
  const companies = state.companies.map((company) => {
    const previous = company.mappings || [];
    const hasInvalidLink = previous.some((mapping) => invalidCodes.has(mapping.codigo_gerencial));
    // Companies with nothing to invalidate pass through as the exact same
    // object — building a new one for every company regardless (even when
    // nothing on it actually changed) is what writeStoredCompanies uses to
    // decide what needs re-saving, so touching all of them here would mean
    // this one plano edit rewrites every company's row, stale in-memory
    // copies included.
    if (!hasInvalidLink) return company;
    const mappings = previous.filter((mapping) => !invalidCodes.has(mapping.codigo_gerencial));
    removed += previous.length - mappings.length;
    return { ...company, mappings, journal: remapJournal(company.journal || [], mappings), updatedAt: new Date().toISOString() };
  });
  if (!removed) return 0;
  const active = companies.find((company) => company.id === state.activeCompanyId);
  setData({
    companies,
    ...(active ? { mappings: active.mappings, journal: active.journal } : {}),
  });
  writeStoredCompanies(companies);
  return removed;
}

// Contas do plano padrão que mudaram de código ("Mover para dentro de…", ver
// moveExtraAccount em planosPadrao.js): os vínculos de De/Para (e os
// acertos de DFC / linhas não operacionais) das empresas desse plano passam
// a apontar pros códigos novos — ninguém precisa refazer nada. O razão das
// outras empresas não é regravado: ele é sempre recarimbado pelo De/Para na
// hora de mostrar (ver journalForDisplay); só o da empresa aberta é
// recarimbado aqui, como numa edição normal do De/Para.
export function remapPlanoCodes(codeMap, { planoPadraoId, grupoMacroByCode = new Map() }) {
  if (!codeMap?.size) return { links: 0, companies: 0 };
  const swap = (code) => codeMap.get(code) || code;
  const remapMappings = (mappings) =>
    (mappings || []).map((mapping) => {
      if (!codeMap.has(mapping.codigo_gerencial)) return mapping;
      const code = codeMap.get(mapping.codigo_gerencial);
      return { ...mapping, codigo_gerencial: code, grupo_macro: grupoMacroByCode.get(code) ?? mapping.grupo_macro };
    });
  const remapOverrides = (rows) =>
    (rows || []).map((row) => {
      if (row.codigo_gerencial != null && codeMap.has(row.codigo_gerencial)) return { ...row, codigo_gerencial: swap(row.codigo_gerencial) };
      if (row.codigo != null && codeMap.has(row.codigo)) return { ...row, codigo: swap(row.codigo) };
      return row;
    });
  const touches = (mappings, overrides, excluded) =>
    (mappings || []).some((m) => codeMap.has(m.codigo_gerencial)) ||
    (overrides || []).some((o) => codeMap.has(o.codigo_gerencial) || codeMap.has(o.codigo)) ||
    (excluded || []).some((code) => codeMap.has(code));
  let links = 0;
  let changed = 0;
  let activeUpdate = null;
  const companies = state.companies.map((company) => {
    if (company.planoPadraoId !== planoPadraoId) return company;
    const isActive = company.id === state.activeCompanyId && !state.activeGroupId;
    const mappings = isActive ? state.mappings : company.mappings;
    const overrides = isActive ? state.dfcOverrides : company.dfcOverrides;
    const excluded = isActive ? state.excludedNonOperatingCodes : company.excludedNonOperatingCodes;
    if (!touches(mappings, overrides, excluded)) return company;
    changed += 1;
    links += (mappings || []).filter((m) => codeMap.has(m.codigo_gerencial)).length;
    const next = {
      ...company,
      mappings: remapMappings(mappings),
      dfcOverrides: remapOverrides(overrides),
      excludedNonOperatingCodes: (excluded || []).map(swap),
      updatedAt: new Date().toISOString(),
    };
    if (isActive) activeUpdate = next;
    return next;
  });
  if (!changed) return { links: 0, companies: 0 };
  setData({
    companies,
    ...(activeUpdate
      ? {
          mappings: activeUpdate.mappings,
          journal: remapJournal(state.journal, activeUpdate.mappings),
          dfcOverrides: activeUpdate.dfcOverrides,
          excludedNonOperatingCodes: activeUpdate.excludedNonOperatingCodes,
        }
      : {}),
  });
  writeStoredCompanies(companies).catch((error) => console.error("Não consegui salvar os vínculos com os códigos novos:", error));
  return { links, companies: changed };
}

function normalizeName(value) {
  return String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Empresas que compartilham o mesmo Plano padrão (ver lib/planosPadrao.js)
// tendem a ter a mesma classificação contábil pras mesmas contas reais —
// times de contabilidade que atendem grupos parecidos costumam usar o
// mesmo plano de contas no sistema deles. Vincular uma conta na primeira
// empresa do plano já aplica o mesmo destino nas outras, casando por
// classificação+nome — a mesma regra segura do "Replicar de outra empresa"
// do De/Para (Depara.jsx replicateFrom): NUNCA sobrescreve um vínculo que
// a empresa já tinha, só preenche o que estava pendente. Quem abrir a
// empresa depois pode entrar no De/Para dela e mudar/desfazer normalmente
// — isso aqui é só o ponto de partida, não uma trava.
export function applySiblingMappings(sourceCompanyId, newMappings) {
  const source = state.companies.find((company) => company.id === sourceCompanyId);
  if (!source?.planoPadraoId || !newMappings?.length) return 0;
  const bySignature = new Map(newMappings.map((row) => [`${row.classificacao}||${normalizeName(row.nome_conta)}`, row]));
  const byCode = new Map(newMappings.filter((row) => row.codigo_conta).map((row) => [`${row.codigo_conta}||${row.classificacao}`, row]));
  let totalApplied = 0;
  const companies = state.companies.map((company) => {
    if (company.id === sourceCompanyId || company.planoPadraoId !== source.planoPadraoId) return company;
    // Mudou o De/Para numa empresa do plano => muda nas irmãs (mesmo código + classificação da Domínio; o nome só como reserva): vínculo que já existia
    // com OUTRO destino é trocado, e conta ainda sem vínculo ganha o vínculo (pedido do Izaias, 23/10/2026 — o grupo segue um De/Para só).
    const acharIgual = (codigo, classificacao, nome) => byCode.get(`${codigo}||${classificacao}`) || bySignature.get(`${classificacao}||${normalizeName(nome)}`);
    let trocados = 0;
    const atuais = (company.mappings || []).map((row) => {
      const match = acharIgual(row.codigo_conta, row.classificacao, row.nome_conta);
      if (!match || match.codigo_gerencial === row.codigo_gerencial) return row;
      trocados += 1;
      return { ...row, codigo_gerencial: match.codigo_gerencial, categoria_gerencial: match.categoria_gerencial, demonstrativo: match.demonstrativo, grupo_macro: match.grupo_macro, observacao: `conforme ${source.name}` };
    });
    const already = new Set(atuais.map((row) => row.classificacao));
    const additions = (company.accounts || [])
      .filter((account) => !already.has(account.classificacao))
      .map((account) => {
        const match = acharIgual(account.codigo, account.classificacao, account.nome_conta);
        if (!match) return null;
        return {
          codigo_conta: account.codigo,
          classificacao: account.classificacao,
          nome_conta: account.nome_conta,
          tipo_conta: "",
          codigo_gerencial: match.codigo_gerencial,
          categoria_gerencial: match.categoria_gerencial,
          demonstrativo: match.demonstrativo,
          grupo_macro: match.grupo_macro,
          observacao: "",
        };
      })
      .filter(Boolean);
    if (!additions.length && !trocados) return company;
    totalApplied += additions.length + trocados;
    const mappings = [...atuais, ...additions];
    return { ...company, mappings, journal: remapJournal(company.journal || [], mappings), updatedAt: new Date().toISOString() };
  });
  if (!totalApplied) return 0;
  const active = companies.find((company) => company.id === state.activeCompanyId && company.id !== sourceCompanyId);
  setData({ companies, ...(active ? { mappings: active.mappings, journal: active.journal } : {}) });
  writeStoredCompanies(companies).catch((error) => setData({ saveError: { message: String(error?.message || error).slice(0, 240), at: Date.now() } }));
  return totalApplied;
}

// Vínculo DFC (tela "Vínculo DFC"): o destino é por código do plano gerencial, igual em todas as empresas do mesmo Plano padrão —
// então mudar numa empresa muda nas irmãs (pedido do Izaias, 26/10/2026). destino null = voltou ao padrão (tira o ajuste das irmãs).
// Vínculo da DFC direta: por código gerencial ({ codigo_gerencial, destino }: todas as contas daquele código) ou por conta
// ({ classificacao_conta, destino }: só aquela conta). Passe `classificacaoConta` pra trocar só uma conta.
export function applySiblingDfcOverride(sourceCompanyId, codigoGerencial, destino, classificacaoConta = "") {
  const mesmoVinculo = (item) => (classificacaoConta ? item.classificacao_conta === classificacaoConta : !item.classificacao_conta && item.codigo_gerencial === codigoGerencial);
  const novoVinculo = classificacaoConta ? { classificacao_conta: classificacaoConta, destino } : { codigo_gerencial: codigoGerencial, destino };
  const source = state.companies.find((company) => company.id === sourceCompanyId);
  if (!source?.planoPadraoId || !(codigoGerencial || classificacaoConta)) return 0;
  let changed = 0;
  const companies = state.companies.map((company) => {
    if (company.id === sourceCompanyId || company.planoPadraoId !== source.planoPadraoId) return company;
    const atuais = company.dfcOverrides || [];
    const jaTem = atuais.find(mesmoVinculo);
    if ((jaTem?.destino || null) === (destino || null)) return company;
    changed += 1;
    const resto = atuais.filter((item) => !mesmoVinculo(item));
    return { ...company, dfcOverrides: destino ? [...resto, novoVinculo] : resto, updatedAt: new Date().toISOString() };
  });
  if (!changed) return 0;
  const active = companies.find((company) => company.id === state.activeCompanyId && company.id !== sourceCompanyId);
  setData({ companies, ...(active ? { dfcOverrides: active.dfcOverrides } : {}) });
  writeStoredCompanies(companies).catch((error) => setData({ saveError: { message: String(error?.message || error).slice(0, 240), at: Date.now() } }));
  return changed;
}

// O caminho inverso (pedido do Izaias, 23/10/2026): quando chegam contas novas da Domínio numa empresa de um Plano padrão (balancete novo), elas já
// nascem vinculadas se outra empresa do MESMO plano tem a mesma conta (mesmo código e mesma classificação da Domínio) vinculada — vincula-se uma vez só.
// Só preenche conta que ainda está sem vínculo (nunca troca um vínculo existente) e só quando as empresas irmãs concordam no destino (se divergem,
// a conta fica pendente pra pessoa decidir). Devolve quantas contas foram vinculadas; já grava.
export async function fillMappingsFromSiblings(companyId) {
  const target = state.companies.find((company) => company.id === companyId);
  if (!target?.planoPadraoId) return 0;
  const isActive = companyId === state.activeCompanyId && !state.activeGroupId;
  const accounts = (isActive ? state.accounts : target.accounts) || [];
  const mappings = (isActive ? state.mappings : target.mappings) || [];
  const have = new Set(mappings.map((row) => row.classificacao));
  const indexar = (mapa, chave, row) => {
    const destinos = mapa.get(chave) ?? mapa.set(chave, new Map()).get(chave);
    if (!destinos.has(row.codigo_gerencial)) destinos.set(row.codigo_gerencial, row);
  };
  const byCode = new Map();
  const byName = new Map();
  for (const sibling of state.companies) {
    if (sibling.id === companyId || sibling.planoPadraoId !== target.planoPadraoId) continue;
    for (const row of sibling.mappings || []) {
      if (!row.codigo_gerencial) continue;
      if (row.codigo_conta) indexar(byCode, `${row.codigo_conta}||${row.classificacao}`, row);
      indexar(byName, `${row.classificacao}||${normalizeName(row.nome_conta)}`, row);
    }
  }
  const escolher = (mapa, chave) => {
    const destinos = mapa.get(chave);
    return destinos && destinos.size === 1 ? [...destinos.values()][0] : null; // sem irmã com a conta, ou irmãs discordando: não decide
  };
  const additions = accounts
    .filter((account) => !have.has(account.classificacao))
    .map((account) => {
      const match = escolher(byCode, `${account.codigo}||${account.classificacao}`) || escolher(byName, `${account.classificacao}||${normalizeName(account.nome_conta)}`);
      if (!match) return null;
      return {
        codigo_conta: account.codigo,
        classificacao: account.classificacao,
        nome_conta: account.nome_conta,
        tipo_conta: "",
        codigo_gerencial: match.codigo_gerencial,
        categoria_gerencial: match.categoria_gerencial,
        demonstrativo: match.demonstrativo,
        grupo_macro: match.grupo_macro,
        observacao: "",
      };
    })
    .filter(Boolean);
  if (!additions.length) return 0;
  const novos = [...mappings, ...additions];
  if (isActive) {
    setData({ mappings: novos, journal: remapJournal(state.journal || [], novos) });
    await persistActiveCompany();
  } else {
    const companies = state.companies.map((company) => (company.id === companyId ? { ...company, mappings: novos, journal: remapJournal(company.journal || [], novos), updatedAt: new Date().toISOString() } : company));
    setData({ companies });
    await writeStoredCompanies(companies);
  }
  return additions.length;
}

// Returns { groupId } when a group was the last active workspace — App.jsx
// finishes restoring it via groups.js's selectGroup (kept out of this file
// to avoid a circular import, since selectGroup itself calls back into
// persistActiveCompany above).
// Leitura pura (sem tocar em state.activeCompanyId/activeGroupId nem nos
// caches de "já salvo") do que loadCompanies também faz — extraído pra
// exportFullBackup (lib/fullBackup.js) poder buscar companies+groups
// FRESCOS do banco na hora do backup, sem os efeitos colaterais de
// loadCompanies (que reseta a empresa/grupo ativo — errado no meio de um
// export, expulsaria o usuário da tela que ele está vendo).
export async function fetchCompaniesAndGroups() {
  let records = await readPersistentByPrefix(COMPANY_KEY_PREFIX);
  // One-time migration: nothing under the new per-company keys yet means
  // this account still has its companies under the old shared-array key
  // (COMPANIES_KEY) — read that once, split every company into its own row
  // right away, and never touch the old key again. Safe to run from more
  // than one tab/device at once: it only ever re-writes rows from data it
  // just read, the same as any other save. This function is only reachable
  // from admin-only screens (Backup geral), but the isPortalAdmin() check
  // is repeated here too — see loadCompanies() above for why "0 rows" can
  // now also mean "no access granted", not just "never migrated".
  if (records.length === 0 && (await isPortalAdmin())) {
    const legacyLight = await readStoredArray(COMPANIES_KEY);
    if (legacyLight.length > 0) {
      records = legacyLight.map(({ journal, ...rest }) => rest);
      await Promise.all(records.map((record) => writePersistent(companyKey(record.id), record)));
    }
  }
  const companies = await Promise.all(
    records.map(async (record) => {
      let journal;
      let journalLoadFailed = false;
      try {
        journal = await readCompanyJournal(record.id);
      } catch (error) {
        // Não dá pra saber se essa empresa realmente não tem lançamento
        // nenhum ou se a leitura só falhou (rede, timeout — mais comum
        // quanto maior o razão). Tratar como "vazio" aqui já causou um
        // susto de perda de dado real: fica marcada como falha, mostra []
        // só pra não quebrar a tela, e writeStoredCompanies recusa
        // escrever o razão dela enquanto isso não for corrigido (recarregar
        // a página tenta de novo).
        console.error(`Empresa "${record.name}" (${record.id}): não consegui ler o razão do Supabase.`, error);
        journal = [];
        journalLoadFailed = true;
      }
      // `journal` embedded on the legacy record itself is only present for
      // companies saved before the ledger was split into its own key.
      if (journal === undefined) journal = record.journal || [];
      const { journal: _legacyJournal, ...rest } = record;
      const company = { ...rest, journal, journalLoadFailed, journalLoaded: !journalLoadFailed };
      // Pre-populate the "already saved" trackers with the exact object
      // this tab is about to hold in state.companies — otherwise every
      // company, not just the one actually edited, would look "changed"
      // (and get needlessly rewritten) the very first time anything in
      // this tab gets saved.
      lastWrittenJournals.set(record.id, journal);
      lastWrittenRecords.set(record.id, company);
      if (record.updatedAt) knownVersions.set(record.id, record.updatedAt);
      return company;
    })
  );
  const groups = await readStoredArray(GROUPS_KEY);
  return { companies, groups };
}

// Carrega o razão de UMA empresa sob demanda — chamado só quando ela é de
// fato aberta (selectCompany) ou entra num grupo (selectGroup/
// buildGroupDataset). `loadCompanies()` (abaixo) NUNCA baixa o razão de
// ninguém — só o `journalCount` já salvo no registro da empresa — porque
// a tela "Escolha uma empresa" só precisa mostrar a contagem, não o razão
// inteiro. Antes dessa mudança, logar com 10 empresas somando 200 mil+
// lançamentos baixava TUDO isso de uma vez só pra montar aquela lista.
// Idempotente: chamar de novo numa empresa já carregada é um no-op.
//
// Duas chamadas pra MESMA empresa enquanto a primeira ainda está baixando
// (ex.: o boot já está carregando a última empresa aberta em segundo plano
// e o usuário abre um grupo que tem ela) dividem o mesmo download em vez de
// baixar o razão inteiro duas vezes ao mesmo tempo — cada uma continua
// recebendo o próprio onProgress.
const inflightJournalLoads = new Map();

export function ensureCompanyJournalLoaded(company, { onProgress } = {}) {
  if (!company || company.journalLoaded) return Promise.resolve(company);
  let inflight = inflightJournalLoads.get(company.id);
  if (!inflight) {
    const listeners = new Set();
    const promise = loadCompanyJournal(company, (fraction) => listeners.forEach((listener) => listener(fraction))).finally(() => {
      inflightJournalLoads.delete(company.id);
    });
    inflight = { promise, listeners };
    inflightJournalLoads.set(company.id, inflight);
  }
  if (typeof onProgress === "function") inflight.listeners.add(onProgress);
  return inflight.promise;
}

// Razão ainda no formato antigo (JSON por lançamento, ~6x maior) é regravado
// compacto em segundo plano — um de cada vez, depois que a tela já abriu (ver
// compactarRazao em persistence.js). Só admin: é quem pode apagar as partes
// antigas depois. O conteúdo é o mesmo que acabou de ser lido.
const filaCompactacao = [];
let compactando = false;

function agendarCompactacao(companyId) {
  if (filaCompactacao.includes(companyId)) return;
  filaCompactacao.push(companyId);
  if (!compactando) setTimeout(rodarCompactacao, 20000);
}

async function rodarCompactacao() {
  if (compactando) return;
  compactando = true;
  try {
    while (filaCompactacao.length) {
      const companyId = filaCompactacao.shift();
      try {
        await compactarRazao(companyId);
      } catch (error) {
        console.warn("Não consegui compactar o razão (fica no formato antigo, tenta de novo na próxima abertura):", error?.message || error);
      }
    }
  } finally {
    compactando = false;
  }
}

async function loadCompanyJournal(company, onProgress) {
  let journal;
  let journalLoadFailed = false;
  try {
    journal = await readCompanyJournal(company.id, { onProgress, lembrarFormatoAntigo: true });
  } catch (error) {
    console.error(`Empresa "${company.name}" (${company.id}): não consegui ler o razão do Supabase.`, error);
    journalLoadFailed = true;
  }
  if (journal === undefined) journal = [];
  const updated = {
    ...company,
    journal,
    journalLoaded: !journalLoadFailed,
    journalLoadFailed,
    journalCount: journalLoadFailed ? company.journalCount : journal.length,
  };
  // Só sincroniza os caches de "já salvo" quando a leitura deu certo — numa
  // falha, updated.journal fica [] só pra não quebrar a tela (ver
  // writeStoredCompanies, que recusa escrever o razão dela enquanto
  // journalLoadFailed for true, exatamente pra não deixar esse [] de
  // exibição vazar pro banco de dados).
  if (!journalLoadFailed) lastWrittenJournals.set(company.id, journal);
  lastWrittenRecords.set(company.id, updated);
  if (razaoNoFormatoAntigo(company.id)) {
    if (state.isAdmin && !journalLoadFailed) agendarCompactacao(company.id);
    else esquecerFormatoAntigo(company.id);
  }
  setData({ companies: state.companies.map((item) => (item.id === company.id ? updated : item)) });
  return updated;
}

// `semAbrir`: só lista as empresas e grupos, sem reabrir a última aberta
// (nem baixar o razão dela) — o console da equipe não precisa disso, e num
// grupo grande eram dezenas de MB travando todas as telas dele.
export async function loadCompanies({ semAbrir = false } = {}) {
  let records = await readPersistentByPrefix(COMPANY_KEY_PREFIX);
  // Mesma migração de uma vez só que fetchCompaniesAndGroups faz — ver lá
  // em cima. Duplicada aqui (em vez de compartilhada) porque essa versão
  // não carrega razão nenhum, só monta os registros leves.
  //
  // "0 registros" agora pode significar duas coisas bem diferentes desde
  // que existe controle de acesso (ver supabase/schema.sql): ou esse
  // projeto nunca foi migrado do formato antigo (só o dono vê isso), ou é
  // simplesmente um e-mail liberado sem NENHUM acesso ainda — o RLS
  // devolve 0 de propósito. Sem essa checagem de admin, o segundo caso
  // caía na migração e tentava reescrever tudo, e o próprio banco recusava
  // a escrita (RLS de insert é admin-only) — foi exatamente isso que
  // travou o boot do portal a primeira vez que um e-mail não-admin logou.
  if (records.length === 0 && (await isPortalAdmin())) {
    const legacyLight = await readStoredArray(COMPANIES_KEY);
    if (legacyLight.length > 0) {
      records = legacyLight.map(({ journal, ...rest }) => rest);
      await Promise.all(records.map((record) => writePersistent(companyKey(record.id), record)));
    }
  }
  const companies = records.map((record) => {
    // Registro de antes da separação do razão ainda carrega ele embutido —
    // esse já está "carregado" de graça, sem precisar de busca nenhuma.
    const hasEmbeddedJournal = Array.isArray(record.journal);
    const { journal: embeddedJournal, ...rest } = record;
    // `journalCount` é um campo novo — todo registro já existente antes
    // dessa mudança não tem ele salvo ainda. `null` aqui (não 0!) marca
    // "ainda não sei", pra distinguir de uma empresa que realmente não tem
    // nenhum lançamento — backfillMissingJournalCounts (chamado logo
    // abaixo) descobre e preenche isso sozinho em segundo plano.
    const company = {
      ...rest,
      journal: hasEmbeddedJournal ? embeddedJournal : [],
      journalLoaded: hasEmbeddedJournal,
      journalLoadFailed: false,
      journalCount: record.journalCount ?? (hasEmbeddedJournal ? embeddedJournal.length : null),
    };
    if (hasEmbeddedJournal) lastWrittenJournals.set(record.id, company.journal);
    lastWrittenRecords.set(record.id, company);
    if (record.updatedAt) knownVersions.set(record.id, record.updatedAt);
    return company;
  });
  const groups = await readStoredArray(GROUPS_KEY);
  const storedGroupId = localStorage.getItem(ACTIVE_GROUP_KEY);
  const groupValid = Boolean(storedGroupId) && groups.some((group) => group.id === storedGroupId);
  setData({ companies, groups, activeCompanyId: "", activeGroupId: "" });
  // Não trava o carregamento por causa disso — cada empresa que ainda não
  // tem journalCount salvo é resolvida em paralelo, em segundo plano, e a
  // tela vai se corrigindo sozinha conforme cada uma resolve. Só acontece
  // de verdade uma vez por empresa (depois disso journalCount já fica
  // salvo e loadCompanies nunca mais precisa buscar o razão dela à toa).
  backfillMissingJournalCounts().catch((error) => console.error("Falha ao recalcular contagens de lançamentos:", error));
  if (semAbrir) return { groupId: null };
  if (groupValid) return { groupId: storedGroupId };
  const activeCompanyId = localStorage.getItem(ACTIVE_COMPANY_KEY) || companies[0]?.id || "";
  if (activeCompanyId) selectCompany(activeCompanyId, { skipPersist: true });
  return { groupId: null };
}

// Migração de uma vez só, por empresa: quem ainda não tem journalCount
// salvo (todo registro de antes dessa mudança) tem o razão buscado uma
// única vez pra descobrir o tamanho de verdade, e esse número é gravado de
// volta — sem reescrever o razão em si, só o registro leve da empresa.
// Depois disso, loadCompanies nunca mais precisa tocar no razão dela.
async function backfillMissingJournalCounts() {
  const targets = state.companies.filter((company) => company.journalCount == null && !company.journalLoaded);
  await Promise.all(
    targets.map(async (company) => {
      const loaded = await ensureCompanyJournalLoaded(company);
      if (loaded.journalLoadFailed) return;
      const current = state.companies.find((item) => item.id === company.id);
      if (!current || !canWriteCompany(current)) return;
      const { journal, journalLoadFailed, journalLoaded, ...record } = current;
      try {
        await writePersistent(companyKey(company.id), { ...record, journalCount: loaded.journal.length });
      } catch (error) {
        console.error(`Não consegui salvar a contagem de lançamentos de "${company.name}":`, error);
      }
    })
  );
}

export function createCompany({
  name,
  cnpj = "",
  codigo = "",
  atividade = "",
  municipio = "",
  uf = "",
  representanteIds = [],
  natureRules = DEFAULT_NATURE_RULES,
  planoPadraoId = null,
  responsaveis = [],
  dfcModelo = "padrao",
  metasIndicadores = {},
}) {
  const companyName = String(name || "").trim();
  if (!companyName) return null;
  persistActiveCompany();
  const company = {
    id: `emp_${Date.now()}`,
    name: companyName,
    cnpj,
    codigo,
    atividade,
    municipio,
    uf,
    representanteIds,
    natureRules,
    // Plano gerencial global + as contas extras deste plano (ver
    // lib/planosPadrao.js). null = empresa antiga ainda não migrada —
    // usa só o global, igual sempre foi, até alguém escolher um plano
    // pra ela em Parâmetros > Empresas.
    planoPadraoId,
    // E-mails de colaboradores Restrito que podem editar esta empresa (ver
    // is_responsavel em supabase/schema.sql) — admin (Total) sempre pode,
    // independente do que estiver aqui.
    responsaveis,
    // "padrao" (DFC padrão do portal) ou "instituto" (estrutura e contas da DFC
    // da Domínio, trazidas pela Central — ver lib/dfcInstituto.js).
    dfcModelo,
    // Metas dos indicadores desta empresa (ver lib/metas.js); vazio = padrão.
    metasIndicadores,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    mappings: [],
    dfcOverrides: [],
    accounts: [],
    journal: [],
    periodStart: "",
    periodEnd: "",
    hideNonOperatingResults: false,
    excludedNonOperatingCodes: [],
    dashboardTabs: [],
    presentations: [],
    orcamentos: [],
  };
  const companies = state.companies.concat(company);
  writeStoredCompanies(companies);
  rememberActiveWorkspace({ companyId: company.id });
  setData({
    companies,
    activeCompanyId: company.id,
    activeGroupId: "",
    mappings: [],
    dfcOverrides: [],
    accounts: [],
    journal: [],
    periodStart: "",
    periodEnd: "",
    natureRules,
    dashboardTabs: [],
    presentations: [],
    orcamentos: [],
    resumoCelular: null,
  });
  refreshEffectivePlano();
  return company;
}

export function updateCompany(
  id,
  { name, cnpj = "", codigo = "", atividade = "", municipio = "", uf = "", representanteIds = [], natureRules = DEFAULT_NATURE_RULES, planoPadraoId, responsaveis, dfcModelo, metasIndicadores }
) {
  const companyName = String(name || "").trim();
  if (!companyName) return null;
  const companies = state.companies.map((company) =>
    company.id === id
      ? {
          ...company,
          name: companyName,
          cnpj,
          codigo,
          atividade,
          municipio,
          uf,
          representanteIds,
          natureRules,
          // undefined (campo nem passado) preserva o valor atual — só troca
          // quando o formulário realmente enviar um planoPadraoId, inclusive
          // null explícito pra "voltar a usar só o global".
          ...(planoPadraoId !== undefined ? { planoPadraoId } : {}),
          ...(responsaveis !== undefined ? { responsaveis } : {}),
          ...(dfcModelo !== undefined ? { dfcModelo } : {}),
          ...(metasIndicadores !== undefined ? { metasIndicadores } : {}),
          updatedAt: new Date().toISOString(),
        }
      : company
  );
  writeStoredCompanies(companies);
  setData({ companies, ...(id === state.activeCompanyId ? { natureRules } : {}) });
  // Editou o plano padrão da empresa que já está aberta agora — os
  // relatórios na tela precisam refletir isso na hora, sem esperar um
  // reselect (ver refreshEffectivePlano em lib/planosPadrao.js).
  if (id === state.activeCompanyId && planoPadraoId !== undefined) refreshEffectivePlano();
  return companies.find((company) => company.id === id) || null;
}

// One-time upgrade path from the earlier single-list "dashboardWidgets"
// shape (briefly shipped before the multi-tab workspace) into a tab named
// "Resumo" — keeps anyone who already customized their dashboard from
// losing it.
export function migrateDashboardTabs(company) {
  if (Array.isArray(company.dashboardTabs)) return company.dashboardTabs;
  if (Array.isArray(company.dashboardWidgets) && company.dashboardWidgets.length) {
    return [{ id: `tab_${company.id}_resumo`, name: "Resumo", widgets: company.dashboardWidgets }];
  }
  return [];
}

// state.journal é sempre uma CÓPIA remapeada do razão da empresa (array
// novo, mesmo conteúdo). writeStoredCompanies compara referência, então
// essa cópia parecia "razão editado" e persistActiveCompany re-subia o
// razão INTEIRO pro Supabase toda vez que alguém saía da empresa (trocar de
// empresa, abrir um grupo) — dezenas de MB por troca, e foi uma aba presa
// re-subindo assim em loop que derrubou o banco em 07/10/2026. Quando o
// original é exatamente o que está salvo, a cópia conta como "já salva"
// também, MESMO que o remap tenha atualizado carimbos (De/Para editado com
// a empresa fechada): os relatórios remapeiam de novo na hora (aqui,
// buildGroupDataset em groups.js, groupExport.js), então carimbo antigo no
// banco não aparece neles — e o razão só volta a ser gravado numa edição de
// verdade (importar, excluir meses, De/Para).
function journalForDisplay(companyId, journal, mappings) {
  const remapped = remapJournal(journal, mappings);
  if (lastWrittenJournals.get(companyId) === journal) lastWrittenJournals.set(companyId, remapped);
  return remapped;
}

// O percentual do "carregando o razão" muda muitas vezes por segundo, e cada
// setData redesenha todas as telas abertas: só avisa a cada 2 pontos (ou no
// fim) e no máximo a cada 120 ms.
export function progressoEspacado() {
  let ultimo = -1;
  let quando = 0;
  return (fracao) => {
    const agora = Date.now();
    if (fracao >= 1 || (fracao - ultimo >= 0.02 && agora - quando >= 120)) {
      ultimo = fracao;
      quando = agora;
      setData({ journalLoadProgress: fracao });
    }
  };
}

export async function selectCompany(id, { skipPersist = false } = {}) {
  // Salvar o que ficou pra trás não pode travar nem quebrar a troca — quem
  // só tem leitura cai aqui toda vez (ver canWriteCompany).
  if (!skipPersist) persistActiveCompany().catch((error) => console.warn("Não salvei a empresa/grupo anterior:", error?.message || error));
  const company = state.companies.find((item) => item.id === id);
  if (!company) return;
  rememberActiveWorkspace({ companyId: id });
  lembrarRecente({ tipo: "empresa", id });
  // Tudo que já está disponível sem buscar nada no Supabase (registro leve
  // de loadCompanies — contas, mappings, configurações) entra já, síncrono:
  // trocar de empresa não pode esperar o razão pra sequer navegar pra tela
  // certa (o CompanyLayout chuta de volta pra /empresas se activeCompanyId
  // ainda não tiver sido setado). O razão em si só chega depois, na
  // continuação abaixo, e atualiza a tela sozinho quando terminar.
  setData({
    activeCompanyId: id,
    activeGroupId: "",
    mappings: company.mappings || [],
    dfcOverrides: company.dfcOverrides || [],
    accounts: company.accounts || [],
    journal: company.journalLoaded ? journalForDisplay(company.id, company.journal || [], company.mappings || []) : [],
    // Ver loadCompanies/ensureCompanyJournalLoaded — true quando a leitura
    // do razão desta empresa falhou (não confirma "vazia"). CompanyTopBar
    // mostra um aviso; nenhum save toca no razão dela enquanto isso ficar
    // true (ver writeStoredCompanies).
    journalLoadFailed: Boolean(company.journalLoadFailed),
    // Ver comentário do campo em data/store.js — sem isso a tela não tem
    // como saber se "0 lançamentos" é a empresa vazia de verdade ou o
    // razão dela ainda carregando em segundo plano.
    journalLoading: !company.journalLoaded,
    journalLoadProgress: null,
    periodStart: company.periodStart || "",
    periodEnd: company.periodEnd || "",
    hideNonOperatingResults: Boolean(company.hideNonOperatingResults),
    excludedNonOperatingCodes: company.excludedNonOperatingCodes || [],
    reportCompare: company.reportCompare ?? true,
    showPreviousBalanceBP: company.showPreviousBalanceBP ?? true,
    showPreviousBalanceDRE: company.showPreviousBalanceDRE ?? false,
    showReportTotalBP: company.showReportTotalBP ?? false,
    showReportTotalDRE: company.showReportTotalDRE ?? true,
    showReportTotalDFC: company.showReportTotalDFC ?? false,
    bpMonthlyMode: company.bpMonthlyMode === "movement" ? "movement" : "accumulated",
    cardGranularity: company.cardGranularity || "month",
    dashboardTabs: migrateDashboardTabs(company),
    presentations: company.presentations || [],
    orcamentos: company.orcamentos || [],
    resumoCelular: company.resumoCelular || null,
    natureRules: company.natureRules || DEFAULT_NATURE_RULES,
    selectedLine: null,
    selectedAccount: null,
    expandedLines: new Set(),
  });
  // state.plano vira o efetivo desta empresa (global + as contas extras do
  // plano padrão dela, se tiver um — ver lib/planosPadrao.js). Depois do
  // setData acima, não antes: refreshEffectivePlano lê state.activeCompanyId.
  refreshEffectivePlano();
  if (company.journalLoaded) return;
  const avisarProgresso = progressoEspacado();
  const loaded = await ensureCompanyJournalLoaded(company, {
    onProgress: (fraction) => {
      // Idem: não pisa numa troca de empresa que já aconteceu enquanto essa
      // busca ainda estava correndo.
      if (state.activeCompanyId === id) avisarProgresso(fraction);
    },
  });
  // O usuário pode ter trocado de empresa de novo enquanto essa busca
  // ainda estava em andamento — não pisa no que já é outra tela agora.
  if (state.activeCompanyId !== id) return;
  setData({
    journal: journalForDisplay(id, loaded.journal || [], state.mappings || []),
    journalLoadFailed: Boolean(loaded.journalLoadFailed),
    journalLoading: false,
    journalLoadProgress: null,
  });
}

// Saves whatever workspace is currently active back to storage — a single
// company, or (see below) a group's own consolidated workspace settings.
// Kept under its original name since every call site (dashboardTabs.js,
// Depara.jsx, RelatoriosMensais.jsx, journalMonths.js) already calls it
// unconditionally after an edit; dispatching internally means none of them
// need to know or care whether a company or a group is currently active.
// `allowEmptyJournal` deve ser passado como true só quando o chamador tem
// certeza de que um razão vazio agora é intencional (ex.: removeJournalMonths
// depois do usuário confirmar a exclusão) — ver a trava correspondente em
// writeStoredCompanies.
export function persistActiveCompany(options = {}) {
  const promise = persistActiveCompanyInner(options);
  promise.then(
    () => {
      if (state.saveError) setData({ saveError: null });
      propagarVisao(); // empresa/grupo sincronizado: o mesmo Personalizar em todos (ver abaixo)
    },
    (error) => {
      console.error("Falha ao gravar a última alteração:", error);
      setData({ saveError: { message: String(error?.message || error || "erro desconhecido").slice(0, 240), at: Date.now() } });
    }
  );
  return promise;
}

function persistActiveCompanyInner({ allowEmptyJournal = false, onProgress } = {}) {
  // Quem só pode VER (cliente, ou colaborador numa empresa que não é dele)
  // também muda período, abas e filtros — mas isso vale só na tela dele, não
  // é gravado. Antes o app tentava gravar mesmo assim (ex.: ao trocar de uma
  // empresa pro grupo), o banco recusava e aparecia "Sua última alteração NÃO
  // foi salva" pro cliente, sem ele ter alterado nada de verdade.
  if (state.activeGroupId) {
    if (!canWriteGroups()) return Promise.resolve();
    return persistActiveGroupWorkspace();
  }
  if (!state.activeCompanyId) return Promise.resolve();
  const ativa = state.companies.find((company) => company.id === state.activeCompanyId);
  if (ativa && !canWriteCompany(ativa)) return Promise.resolve();
  const companies = state.companies.map((company) => {
    if (company.id !== state.activeCompanyId) return company;
    const { dashboardWidgets, ...rest } = company;
    return {
      ...rest,
      updatedAt: new Date().toISOString(),
      mappings: state.mappings || [],
      dfcOverrides: state.dfcOverrides || [],
      accounts: state.accounts || [],
      journal: state.journal || [],
      periodStart: state.periodStart || "",
      periodEnd: state.periodEnd || "",
      hideNonOperatingResults: Boolean(state.hideNonOperatingResults),
      excludedNonOperatingCodes: state.excludedNonOperatingCodes || [],
      reportCompare: state.reportCompare !== false,
      showPreviousBalanceBP: state.showPreviousBalanceBP !== false,
      showPreviousBalanceDRE: Boolean(state.showPreviousBalanceDRE),
      showReportTotalBP: Boolean(state.showReportTotalBP),
      showReportTotalDRE: state.showReportTotalDRE !== false,
      showReportTotalDFC: Boolean(state.showReportTotalDFC),
      bpMonthlyMode: state.bpMonthlyMode === "movement" ? "movement" : "accumulated",
      cardGranularity: state.cardGranularity || "month",
      dashboardTabs: state.dashboardTabs || [],
      presentations: state.presentations || [],
      orcamentos: state.orcamentos || [],
      resumoCelular: state.resumoCelular || null,
    };
  });
  setData({ companies });
  return writeStoredCompanies(companies, { allowEmptyJournal, onProgress });
}

// A group has no accounts/journal/mappings of its own to save — those are
// always rebuilt live from its member companies (see groups.js) — just its
// own workspace settings: period, tab layout, non-operating filter.
function persistActiveGroupWorkspace() {
  if (!state.activeGroupId) return Promise.resolve();
  const groups = state.groups.map((group) => {
    if (group.id !== state.activeGroupId) return group;
    return {
      ...group,
      updatedAt: new Date().toISOString(),
      periodStart: state.periodStart || "",
      periodEnd: state.periodEnd || "",
      hideNonOperatingResults: Boolean(state.hideNonOperatingResults),
      excludedNonOperatingCodes: state.excludedNonOperatingCodes || [],
      cardGranularity: state.cardGranularity || "month",
      dashboardTabs: state.dashboardTabs || [],
      presentations: state.presentations || [],
      orcamentos: state.orcamentos || [],
      resumoCelular: state.resumoCelular || null,
    };
  });
  setData({ groups });
  return writeStoredGroups(groups);
}

function freshTabId() {
  return `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// Deep clone with fresh ids for every tab/subtab — each target company gets
// its own independent copy, not a shared reference to the source's arrays.
function cloneDashboardTabs(tabs) {
  return (tabs || []).map((tab) => ({
    ...tab,
    id: freshTabId(),
    widgets: (tab.widgets || []).map((widget) => ({ ...widget })),
    ...(tab.subTabs
      ? {
          subTabs: tab.subTabs.map((sub) => ({
            ...sub,
            id: freshTabId(),
            widgets: (sub.widgets || []).map((widget) => ({ ...widget })),
          })),
        }
      : {}),
  }));
}

// "Replicar relatórios": pick one company as the model and push its whole
// workspace (every aba/subaba/widget, i.e. what Personalizar builds) onto
// other companies in one go, instead of rebuilding the same dashboard by
// hand for each client. A full replace, not a merge — whatever the target
// companies had gets overwritten, same as any other bulk-replace action in
// this app (balancete, plano gerencial); the caller confirms with the user
// first. Returns how many companies actually got updated.
// Shared by "empresa modelo -> outras empresas" and "grupo modelo -> empresas
// avulsas" — the source's tabs are already resolved by the caller (a
// migrateDashboardTabs(company) or a group's own dashboardTabs), this only
// ever needs to know what to stamp and onto which company ids.
function applyDashboardTabsToCompanies(sourceTabs, targetIds, excludeId) {
  const targetSet = new Set(targetIds);
  if (excludeId) targetSet.delete(excludeId);
  if (!targetSet.size) return 0;

  let applied = 0;
  const companies = state.companies.map((company) => {
    if (!targetSet.has(company.id)) return company;
    applied += 1;
    return { ...company, dashboardTabs: cloneDashboardTabs(sourceTabs), updatedAt: new Date().toISOString() };
  });
  writeStoredCompanies(companies);
  setData({ companies });

  // If the active company was itself one of the targets, refresh the live
  // workspace too so the change is visible without a reselect.
  if (targetSet.has(state.activeCompanyId)) {
    const updated = companies.find((company) => company.id === state.activeCompanyId);
    setData({ dashboardTabs: updated?.dashboardTabs || [] });
  }
  return applied;
}

// Uma apresentação copiada pra outras empresas (Apresentações → ⋯ →
// "Copiar para outras empresas"): entra como mais uma na lista de cada
// uma, sem mexer nas que elas já têm. `makeCopy` gera uma cópia nova (ids
// próprios) por empresa.
export function addPresentationToCompanies(makeCopy, targetIds) {
  const targetSet = new Set(targetIds);
  targetSet.delete(state.activeGroupId ? "" : state.activeCompanyId);
  if (!targetSet.size) return 0;
  let applied = 0;
  const companies = state.companies.map((company) => {
    if (!targetSet.has(company.id)) return company;
    applied += 1;
    return { ...company, presentations: [...(company.presentations || []), makeCopy()], updatedAt: new Date().toISOString() };
  });
  writeStoredCompanies(companies);
  setData({ companies });
  return applied;
}

// Fechamento (ver lib/fechamento.js): até que mês o cliente vê os números
// desta empresa. `mes` "AAAA-MM", ou "" pra voltar ao padrão (mês anterior
// ao atual).
export function definirFechamento(companyId, mes) {
  const companies = state.companies.map((company) => (company.id === companyId ? { ...company, fechadoAte: mes || "", updatedAt: new Date().toISOString() } : company));
  setData({ companies });
  return writeStoredCompanies(companies);
}

// Resumo do celular copiado pra outras empresas (Personalizar › Resumo do
// celular › "Usar em outras empresas"): `paraCada(atual)` devolve a config
// de cada destino (o recado de cada uma pode ficar). A empresa ativa não
// entra — a dela já é a que está na tela.
export function applyResumoCelularToCompanies(paraCada, targetIds) {
  const targetSet = new Set(targetIds);
  targetSet.delete(state.activeGroupId ? "" : state.activeCompanyId);
  if (!targetSet.size) return Promise.resolve(0);
  let applied = 0;
  const companies = state.companies.map((company) => {
    if (!targetSet.has(company.id)) return company;
    applied += 1;
    return { ...company, resumoCelular: paraCada(company.resumoCelular || null), updatedAt: new Date().toISOString() };
  });
  setData({ companies });
  return writeStoredCompanies(companies).then(() => applied);
}

export function replicateDashboardTabs(sourceId, targetIds) {
  const source = state.companies.find((company) => company.id === sourceId);
  if (!source) return 0;
  return applyDashboardTabsToCompanies(migrateDashboardTabs(source), targetIds, sourceId);
}

// A group's consolidated workspace used as the model for individual member
// (or non-member) companies — same "replicar" mechanics as company-to-company,
// just sourced from lib/groups.js's replicateGroupDashboardTabsToCompanies
// instead of another company, since a group's tabs live in state.groups, not
// state.companies.
export function replicateTabsToCompanies(sourceTabs, targetIds) {
  return applyDashboardTabsToCompanies(sourceTabs, targetIds);
}

// Called when a representante is deleted (see lib/representantes.js) —
// drops that id from every company's representanteIds. Routed through here
// (rather than representantes.js writing to company storage directly, which
// it used to) so it goes through writeStoredCompanies and gets the same
// per-row, only-what-actually-changed treatment as every other company
// edit — companies with no reference to this representante pass through
// untouched instead of every single one being rewritten.
export function unlinkRepresentanteFromCompanies(representanteId) {
  const companies = state.companies.map((company) => {
    if (!(company.representanteIds || []).includes(representanteId)) return company;
    return { ...company, representanteIds: company.representanteIds.filter((id) => id !== representanteId) };
  });
  writeStoredCompanies(companies);
  setData({ companies });
}

export function deleteCompany(id) {
  const companies = state.companies.filter((company) => company.id !== id);
  // Each company is its own row now (see companyKey) — simply leaving it
  // out of a future write no longer removes it, its row has to be deleted
  // explicitly.
  deletePersistent(companyKey(id));
  deleteCompanyJournal(id);
  lastWrittenRecords.delete(id);
  knownVersions.delete(id);
  lastWrittenJournals.delete(id);
  const nextActive = state.activeCompanyId === id ? companies[0]?.id || "" : state.activeCompanyId;
  setData({ companies });
  if (state.activeCompanyId === id) {
    if (nextActive) selectCompany(nextActive, { skipPersist: true });
    else setData({ activeCompanyId: "", mappings: [], accounts: [], journal: [] });
  }
}

// Full replace of every company + group — shared by the plain JSON backup
// below and the comprehensive zip backup (lib/fullBackup.js). Any company
// that exists today but isn't in `companies` gets its row deleted
// explicitly: writeStoredCompanies only ever writes rows for what's handed
// to it, it has no way to know a company simply absent from this list
// should be removed rather than left alone (each company is its own row;
// see companyKey). Every incoming company is force-written regardless of
// reference tracking — a restore should always land exactly as the backup
// says, never silently skipped because some unrelated earlier write
// happened to leave a matching cached reference.
export async function restoreCompaniesAndGroups({ companies, groups, activeCompanyId: preferredActiveId }) {
  const nextCompanies = Array.isArray(companies) ? companies : [];
  const nextGroups = Array.isArray(groups) ? groups : [];
  const incomingIds = new Set(nextCompanies.map((company) => company.id));
  const staleIds = state.companies.map((company) => company.id).filter((id) => !incomingIds.has(id));
  await Promise.all(
    staleIds.map((id) => {
      lastWrittenRecords.delete(id);
      knownVersions.delete(id);
      lastWrittenJournals.delete(id);
      return Promise.all([deletePersistent(companyKey(id)), deleteCompanyJournal(id)]);
    })
  );
  nextCompanies.forEach((company) => {
    lastWrittenRecords.delete(company.id);
    knownVersions.delete(company.id);
    lastWrittenJournals.delete(company.id);
  });
  await writeStoredCompanies(nextCompanies);
  await writeStoredGroups(nextGroups);
  const activeCompanyId = preferredActiveId && nextCompanies.some((company) => company.id === preferredActiveId)
    ? preferredActiveId
    : nextCompanies[0]?.id || "";
  localStorage.setItem(ACTIVE_COMPANY_KEY, activeCompanyId);
  localStorage.removeItem(ACTIVE_GROUP_KEY);
  setData({ companies: nextCompanies, groups: nextGroups, activeCompanyId, activeGroupId: "" });
  if (activeCompanyId) selectCompany(activeCompanyId, { skipPersist: true });
  return nextCompanies.length;
}

// Restaura UMA empresa a partir do backup dela (lib/fullBackup.js,
// exportCompanyBackup): troca só o registro e o razão daquela empresa — as
// outras nem são lidas nem regravadas. Mesmo "forçar a gravação" do
// restore geral (ignora o que esta aba acha que já está salvo).
export async function restoreOneCompany({ company, journal }) {
  if (!company?.id) throw new Error("O arquivo não tem empresa.");
  const restored = {
    ...company,
    journal: Array.isArray(journal) ? journal : [],
    journalLoaded: true,
    journalLoadFailed: false,
    updatedAt: new Date().toISOString(),
  };
  lastWrittenRecords.delete(restored.id);
  knownVersions.delete(restored.id);
  lastWrittenJournals.delete(restored.id);
  const exists = state.companies.some((item) => item.id === restored.id);
  const companies = exists ? state.companies.map((item) => (item.id === restored.id ? restored : item)) : [...state.companies, restored];
  await writeStoredCompanies(companies, { allowEmptyJournal: true });
  setData({ companies });
  if (state.activeCompanyId === restored.id && !state.activeGroupId) await selectCompany(restored.id, { skipPersist: true });
  return restored;
}

export async function importBackupFile(file) {
  const text = await file.text();
  const payload = JSON.parse(text);
  return restoreCompaniesAndGroups({
    companies: payload.companies,
    groups: payload.groups,
    activeCompanyId: payload.activeCompanyId,
  });
}

export function exportBackupPayload() {
  persistActiveCompany();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    activeCompanyId: state.activeCompanyId,
    activeGroupId: state.activeGroupId,
    // Monthly report attachments live in Supabase Storage, not in this jsonb
    // (see attachMonthlyReport) — a portable backup restored into a
    // different project wouldn't have those files anyway, so their metadata
    // is left out here rather than pointing at storage paths that don't exist.
    companies: state.companies.map(({ monthlyReports, ...company }) => company),
    groups: state.groups,
  };
}

// `kind` tags what the attached file actually is — "diario"/"balancete" (the
// real, processed imports, kept here purely as a per-month audit trail of
// which raw file produced today's data) vs "outro" (just a document parked
// for safekeeping, never parsed). Defaults to "outro" for the general-purpose
// archive use this already had.
export async function attachMonthlyReport(monthKey, file, kind = "outro") {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company) return;
  const reportId = `rep_${Date.now()}`;
  // The only real binary file this app handles — everything else is JSON
  // that rides along in the app_storage blob, but a Blob can't survive
  // JSON.stringify, so this one goes to Supabase Storage instead and only
  // its storage path gets remembered here.
  const storagePath = `${company.id}/${monthKey}/${reportId}-${file.name}`;
  const { error: uploadError } = await supabase.storage.from(MONTHLY_REPORTS_BUCKET).upload(storagePath, file, {
    contentType: file.type || "application/octet-stream",
  });
  if (uploadError) throw uploadError;

  const report = {
    id: reportId,
    name: file.name,
    size: file.size,
    type: file.type,
    kind,
    uploadedAt: new Date().toISOString(),
    storagePath,
  };
  const monthlyReports = { ...(company.monthlyReports || {}) };
  monthlyReports[monthKey] = [...(monthlyReports[monthKey] || []), report];
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, monthlyReports } : item));
  writeStoredCompanies(companies);
  setData({ companies });
}

// Fetches the actual file back from Storage for the "abrir"/"baixar" action
// in Relatórios mensais — report.blob doesn't exist anymore (see above), so
// this is now async instead of a plain URL.createObjectURL(report.blob).
export async function fetchMonthlyReportBlob(report) {
  const { data, error } = await supabase.storage.from(MONTHLY_REPORTS_BUCKET).download(report.storagePath);
  if (error) throw error;
  return data;
}

// A balancete replaces the whole chart of accounts wholesale (it's a single
// point-in-time/cumulative snapshot, not something that decomposes cleanly
// into one-file-per-month the way the diário does) — this just remembers
// which file produced the current one, for a simple "enviado em..." status
// line instead of pretending it's a per-month attachment.
export function setLastBalanceteMeta(meta) {
  const companies = state.companies.map((item) => (item.id === state.activeCompanyId ? { ...item, lastBalanceteMeta: meta } : item));
  writeStoredCompanies(companies);
  setData({ companies });
}

// A wrong balancete upload is a real, easy-to-make mistake (wrong file,
// wrong month, wrong company) — and since a balancete replace is a full
// wholesale swap of the chart of accounts, there was previously no way back
// short of tracking down and re-importing the old file by hand. This keeps
// exactly ONE snapshot of whatever was just replaced — a single "undo",
// not a full version history — overwritten every time a new balancete
// comes in, so it only ever protects against the most recent mistake.
export function replaceAccounts(newAccounts, meta) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company) return;
  const previousBalancete = (company.accounts || []).length
    ? { accounts: company.accounts, meta: company.lastBalanceteMeta || null, savedAt: new Date().toISOString() }
    : company.previousBalancete || null;
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, previousBalancete } : item));
  writeStoredCompanies(companies);
  setData({ companies, accounts: newAccounts });
  persistActiveCompany();
  setLastBalanceteMeta(meta);
}

// Blocos que a tela "Carga tributária" mostra (e a ordem), escolhidos em "Personalizar" — ids em pages/CargaTributaria.jsx. Fica na empresa, então
// vale pra todo mundo que abre a tela. Espera o Supabase confirmar e desfaz se falhar (mesmo contrato de applyBalancete).
export async function saveCargaLayout(layout) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) return;
  const before = state.companies;
  setData({ companies: state.companies.map((item) => (item.id === company.id ? { ...item, cargaLayout: layout } : item)) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
}

// Carga tributária: considerar (ou não) os impostos que só têm provisão no contábil (sem apuração no fiscal). Escolha da empresa, padrão: não.
export async function saveCargaContabil(valor) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) return;
  const before = state.companies;
  setData({ companies: state.companies.map((item) => (item.id === company.id ? { ...item, cargaContabil: Boolean(valor) } : item)) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
}

// Carga tributária: faturamento e impostos informados à mão num mês que o fiscal da Domínio ainda não tem. company.cargaManual[ano][mes] = { fat, imp: { grupo: valor } }; valor null remove.
export async function saveCargaManual(ano, mes, valor) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) return;
  const before = state.companies;
  const todos = { ...(company.cargaManual || {}) };
  const doAno = { ...(todos[String(ano)] || {}) };
  if (valor) doAno[String(mes)] = valor;
  else delete doAno[String(mes)];
  if (Object.keys(doAno).length) todos[String(ano)] = doAno;
  else delete todos[String(ano)];
  setData({ companies: state.companies.map((item) => (item.id === company.id ? { ...item, cargaManual: todos } : item)) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
}

// Visibilidade pros clientes (ver lib/visibilidade.js): grava no cadastro da empresa o que fica oculto e quais módulos ela libera. Não mexe no resto do cadastro.
export function saveVisibilidadeEmpresa(id, visibilidade) {
  const companies = state.companies.map((company) => (company.id === id ? { ...company, visibilidade, updatedAt: new Date().toISOString() } : company));
  writeStoredCompanies(companies).catch((error) => setData({ saveError: { message: String(error?.message || error).slice(0, 240), at: Date.now() } }));
  setData({ companies });
  propagarVisibilidade("empresa", id, visibilidade);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Visão sincronizada do grupo (pedido do Izaias, 29/10/2026): num grupo alinhado, o grupo e TODAS as empresas dele têm a mesma visão — as mesmas abas,
// posições e itens (mesmos códigos) e a mesma visibilidade pro cliente. Mexeu no Personalizar de uma empresa (ou do grupo), vai pra todas. Marcas:
//   grupo.sincronizarVisao = true; empresa.grupoVisaoId = id do grupo que ela segue (uma empresa segue UM grupo); empresa.semSincronia = true = exceção.
// ---------------------------------------------------------------------------------------------------------------------------------------
function conjuntoDeVisao(tipo, id) {
  const grupo = tipo === "grupo" ? state.groups.find((g) => g.id === id) : state.groups.find((g) => g.id === state.companies.find((c) => c.id === id)?.grupoVisaoId);
  if (!grupo?.sincronizarVisao) return null;
  const empresa = tipo === "empresa" ? state.companies.find((c) => c.id === id) : null;
  if (empresa && (empresa.semSincronia || empresa.grupoVisaoId !== grupo.id)) return null;
  const membros = state.companies.filter((c) => (grupo.companyIds || []).includes(c.id) && c.grupoVisaoId === grupo.id && !c.semSincronia);
  return { grupo, membros };
}

// Depois de gravar o Personalizar da empresa/grupo aberto: se está num conjunto sincronizado e as abas dele diferem das dos outros, copia pra todos.
function propagarVisao() {
  const origem = state.activeGroupId ? { tipo: "grupo", id: state.activeGroupId } : state.activeCompanyId ? { tipo: "empresa", id: state.activeCompanyId } : null;
  if (!origem) return;
  const conj = conjuntoDeVisao(origem.tipo, origem.id);
  if (!conj) return;
  const sig = JSON.stringify(state.dashboardTabs || []);
  const alvosEmpresas = (origem.tipo === "grupo" ? conj.membros : conj.membros.filter((c) => c.id !== origem.id)).filter((c) => canWriteCompany(c));
  const alvoGrupo = origem.tipo === "empresa" && canWriteGroups();
  const precisa = alvosEmpresas.some((c) => JSON.stringify(c.dashboardTabs || []) !== sig) || (alvoGrupo && JSON.stringify(conj.grupo.dashboardTabs || []) !== sig);
  if (!precisa) return;
  const agora = new Date().toISOString();
  const ids = new Set(alvosEmpresas.map((c) => c.id));
  const companies = state.companies.map((c) => (ids.has(c.id) ? { ...c, dashboardTabs: JSON.parse(sig), updatedAt: agora } : c));
  const groups = alvoGrupo ? state.groups.map((g) => (g.id === conj.grupo.id ? { ...g, dashboardTabs: JSON.parse(sig), updatedAt: agora } : g)) : state.groups;
  setData({ companies, groups });
  const falhou = (error) => setData({ saveError: { message: `Não consegui sincronizar a visão do grupo: ${String(error?.message || error).slice(0, 200)}`, at: Date.now() } });
  if (ids.size) writeStoredCompanies(companies).catch(falhou);
  if (alvoGrupo) writeStoredGroups(groups).catch(falhou);
}

// A visibilidade pro cliente (lib/visibilidade.js) também acompanha: mexeu na do grupo, vai pras empresas; mexeu na de uma empresa, vai pro grupo e pras outras.
export function propagarVisibilidade(tipo, id, visibilidade) {
  const conj = conjuntoDeVisao(tipo, id);
  if (!conj) return;
  const copia = () => JSON.parse(JSON.stringify(visibilidade));
  const agora = new Date().toISOString();
  const alvosEmpresas = (tipo === "grupo" ? conj.membros : conj.membros.filter((c) => c.id !== id)).filter((c) => canWriteCompany(c));
  const ids = new Set(alvosEmpresas.map((c) => c.id));
  const alvoGrupo = tipo === "empresa" && canWriteGroups();
  const companies = state.companies.map((c) => (ids.has(c.id) ? { ...c, visibilidade: copia(), updatedAt: agora } : c));
  const groups = alvoGrupo ? state.groups.map((g) => (g.id === conj.grupo.id ? { ...g, visibilidade: copia(), updatedAt: agora } : g)) : state.groups;
  setData({ companies, groups });
  const falhou = (error) => setData({ saveError: { message: `Não consegui sincronizar a visibilidade do grupo: ${String(error?.message || error).slice(0, 200)}`, at: Date.now() } });
  if (ids.size) writeStoredCompanies(companies).catch(falhou);
  if (alvoGrupo) writeStoredGroups(groups).catch(falhou);
}

/**
 * Alinha o grupo: o que o GRUPO tem hoje (abas, posições, itens e visibilidade) é copiado, com os mesmos códigos, pra todas as empresas dele — que
 * perdem o que tinham. Devolve também um backup (o que cada empresa tinha) pra quem chamou baixar. Uma empresa segue um grupo só: as que já seguem
 * outro grupo sincronizado ficam de fora (puladas).
 */
export function alinharVisaoDoGrupo(groupId) {
  const grupo = state.groups.find((g) => g.id === groupId);
  if (!grupo) return { erro: "Grupo não encontrado." };
  if (!Array.isArray(grupo.dashboardTabs) || !grupo.dashboardTabs.length) return { erro: "O grupo ainda não tem abas montadas no B.I (Personalizar). Monte a visão do grupo primeiro e depois alinhe." };
  if (!canWriteGroups()) return { erro: "Sem permissão para salvar grupos." };
  const membros = state.companies.filter((c) => (grupo.companyIds || []).includes(c.id));
  const outras = membros.filter((c) => c.grupoVisaoId && c.grupoVisaoId !== grupo.id && state.groups.some((g) => g.id === c.grupoVisaoId && g.sincronizarVisao));
  const semPermissao = membros.filter((c) => !outras.includes(c) && !canWriteCompany(c));
  const alvos = membros.filter((c) => !outras.includes(c) && !c.semSincronia && canWriteCompany(c));
  const abasAtuais = (c) => (c.id === state.activeCompanyId ? state.dashboardTabs : c.dashboardTabs) || [];
  const backup = {
    tipo: "backup-visao-do-grupo",
    quando: new Date().toISOString(),
    grupo: { id: grupo.id, name: grupo.name, dashboardTabs: grupo.dashboardTabs, visibilidade: grupo.visibilidade || null },
    empresas: alvos.map((c) => ({ id: c.id, name: c.name, grupoVisaoId: c.grupoVisaoId || null, dashboardTabs: abasAtuais(c), visibilidade: c.visibilidade || null })),
  };
  const sig = JSON.stringify(grupo.dashboardTabs);
  const agora = new Date().toISOString();
  const ids = new Set(alvos.map((c) => c.id));
  const companies = state.companies.map((c) =>
    ids.has(c.id) ? { ...c, dashboardTabs: JSON.parse(sig), grupoVisaoId: grupo.id, ...(grupo.visibilidade ? { visibilidade: JSON.parse(JSON.stringify(grupo.visibilidade)) } : {}), updatedAt: agora } : c
  );
  const groups = state.groups.map((g) => (g.id === grupo.id ? { ...g, sincronizarVisao: true, updatedAt: agora } : g));
  setData({ companies, groups });
  if (ids.has(state.activeCompanyId)) setData({ dashboardTabs: JSON.parse(sig) });
  writeStoredCompanies(companies).catch((error) => setData({ saveError: { message: `Não consegui alinhar a visão: ${String(error?.message || error).slice(0, 200)}`, at: Date.now() } }));
  writeStoredGroups(groups).catch((error) => setData({ saveError: { message: `Não consegui salvar o grupo: ${String(error?.message || error).slice(0, 200)}`, at: Date.now() } }));
  return { alinhadas: alvos.length, puladas: outras.map((c) => c.name), semPermissao: semPermissao.map((c) => c.name), backup };
}

/** Desliga a sincronização do grupo (as empresas mantêm o que têm hoje e voltam a ser independentes). */
export function pararSincroniaDoGrupo(groupId) {
  const agora = new Date().toISOString();
  const companies = state.companies.map((c) => (c.grupoVisaoId === groupId ? { ...c, grupoVisaoId: null, updatedAt: agora } : c));
  const groups = state.groups.map((g) => (g.id === groupId ? { ...g, sincronizarVisao: false, updatedAt: agora } : g));
  setData({ companies, groups });
  writeStoredCompanies(companies).catch(() => undefined);
  writeStoredGroups(groups).catch(() => undefined);
}

// Entradas x Saídas: a escolha da empresa de quais acumuladores contam e de como medir (ticket por nota ou por item; valor da nota ou dos itens).
// company.notasConfig = { base: "nota"|"item", valor: "nota"|"itens", flags: { S|E|V: { "<acumulador>": true|false } } }; só vale a escolha explícita (o resto segue a sugestão).
export async function saveNotasConfig(config) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) return;
  const before = state.companies;
  setData({ companies: state.companies.map((item) => (item.id === company.id ? { ...item, notasConfig: config } : item)) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
}

// Escolha de acumuladores de VÁRIAS empresas de uma vez (Entradas x Saídas, no consolidado do grupo): mudancas = [{ id, config }]. Só grava nas empresas em que a
// pessoa pode escrever; devolve quantas foram puladas. Espera o Supabase confirmar e desfaz tudo se falhar.
export async function saveNotasConfigEmpresas(mudancas) {
  // No portal do hub a equipe tem isAdmin/isColaborador desligados só na tela: vale o que ela é de verdade (a RLS do banco continua decidindo).
  const admin = Boolean(state.isAdmin || state.realIsAdmin);
  const colaborador = Boolean(state.isColaborador || state.realIsColaborador);
  const email = String(state.userEmail || "").toLowerCase();
  const permitidas = mudancas.filter((m) => {
    const company = state.companies.find((item) => item.id === m.id);
    if (!company) return false;
    if (admin) return true;
    if (!colaborador) return false;
    return (company.responsaveis || []).some((item) => String(item).toLowerCase() === email);
  });
  const puladas = mudancas.length - permitidas.length;
  if (!permitidas.length) return { salvas: 0, puladas };
  const mapa = new Map(permitidas.map((m) => [m.id, m.config]));
  const before = state.companies;
  const agora = new Date().toISOString();
  const companies = state.companies.map((item) => (mapa.has(item.id) ? { ...item, notasConfig: mapa.get(item.id), updatedAt: agora } : item));
  setData({ companies });
  try {
    await writeStoredCompanies(companies);
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
  return { salvas: permitidas.length, puladas };
}

// Modelo de DFC da empresa "instituto" que veio da Domínio (lib/dfcInstituto.js): guarda na empresa a estrutura e as contas
// ligadas a cada grupo, como estão na Domínio. Espera o Supabase confirmar e desfaz se falhar (mesmo contrato de applyBalancete).
export async function applyDfcInstituto(modelo) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId || company.dfcModelo !== "instituto") return;
  const before = state.companies;
  setData({ companies: state.companies.map((item) => (item.id === company.id ? { ...item, dfcInstituto: modelo } : item)) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData({ companies: before });
    throw error;
  }
}

// Balancete que veio direto da Domínio (lib/dominioSync.js): troca as
// contas E o De/Para juntos — o De/Para pode ter acompanhado conta
// renumerada na Domínio (migrateMappings) — e, ao contrário de
// replaceAccounts, ESPERA o Supabase confirmar e desfaz tudo se falhar
// (mesmo contrato de attachJournalMonths: quem chama TEM que dar await e
// mostrar o erro). Guarda o mesmo backup de um nível pro "voltar ao
// balancete anterior", mas só quando o De/Para não mudou: voltar só as
// contas com o De/Para já renumerado deixaria os dois desencontrados.
// O razão NÃO é remapeado aqui: lançamento antigo, na numeração anterior,
// continua com o destino que já tinha; os meses que vêm da Domínio chegam
// na numeração nova, carimbados com o De/Para novo (fetchDominioEntries).
export async function applyBalancete(newAccounts, newMappings, meta) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) throw new Error("Abra a empresa (não um grupo) pra atualizar o balancete — recarregue a página e tente de novo.");
  const before = { companies: state.companies, accounts: state.accounts, mappings: state.mappings };
  const mappingsChanged = newMappings !== state.mappings;
  const previousBalancete = mappingsChanged
    ? null
    : (state.accounts || []).length
      ? { accounts: state.accounts, meta: company.lastBalanceteMeta || null, savedAt: new Date().toISOString() }
      : company.previousBalancete || null;
  // Virada de ano (o balancete de 2027 chegando no lugar do de 2026): o do
  // ano que acabou não se perde — vai pra balancetesAno, e o Balanço daquele
  // ano continua saindo dele (ver applyBalanceteAno abaixo).
  const anoAntigo = String(company.lastBalanceteMeta?.inicio || "").slice(0, 4);
  const anoNovo = String(meta?.inicio || "").slice(0, 4);
  const balancetesAno =
    anoAntigo && anoNovo > anoAntigo && (state.accounts || []).length
      ? { ...(company.balancetesAno || {}), [anoAntigo]: { accounts: state.accounts, meta: company.lastBalanceteMeta } }
      : company.balancetesAno;
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, previousBalancete, lastBalanceteMeta: meta, ...(balancetesAno ? { balancetesAno } : {}) } : item));
  setData({ companies, accounts: newAccounts, mappings: newMappings });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData(before);
    throw error;
  }
}

// Balancete de um ano ANTERIOR ao do balancete principal (ex.: o de 2025,
// pedido à Central): não troca as contas da empresa nem o De/Para dela —
// fica guardado em company.balancetesAno[ano] e só entra nos relatórios
// quando o período da tela começa naquele ano (balanceteDoPeriodo em
// data/calculations.js). `newMappings` traz os vínculos sugeridos pras
// contas que só existiam naquele ano (sugerirVinculos em lib/dominioSync.js);
// o razão é remapeado junto, como no De/Para. Mesmo contrato de
// applyBalancete: espera o Supabase e desfaz tudo se falhar.
export async function applyBalanceteAno(ano, newAccounts, newMappings, meta) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company || state.activeGroupId) throw new Error("Abra a empresa (não um grupo) pra atualizar o balancete — recarregue a página e tente de novo.");
  const before = { companies: state.companies, mappings: state.mappings, journal: state.journal };
  const balancetesAno = { ...(company.balancetesAno || {}), [ano]: { accounts: newAccounts, meta } };
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, balancetesAno } : item));
  const mappingsChanged = newMappings !== state.mappings;
  setData({ companies, ...(mappingsChanged ? { mappings: newMappings, journal: remapJournal(state.journal, newMappings) } : {}) });
  try {
    await persistActiveCompany();
  } catch (error) {
    setData(before);
    throw error;
  }
}

// Consumes the backup on restore — it's a one-shot undo, not a toggle, so
// "restaurar" twice in a row does nothing the second time (nothing further
// back to recover) rather than bouncing between two states forever.
export function restorePreviousBalancete() {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  const backup = company?.previousBalancete;
  if (!backup) return false;
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, previousBalancete: null } : item));
  writeStoredCompanies(companies);
  setData({ companies, accounts: backup.accounts });
  persistActiveCompany();
  setLastBalanceteMeta(backup.meta);
  return true;
}

export function removeMonthlyReport(monthKey, reportId) {
  const company = state.companies.find((item) => item.id === state.activeCompanyId);
  if (!company) return;
  const existing = company.monthlyReports?.[monthKey] || [];
  const target = existing.find((report) => report.id === reportId);
  const monthlyReports = { ...(company.monthlyReports || {}) };
  monthlyReports[monthKey] = existing.filter((report) => report.id !== reportId);
  const companies = state.companies.map((item) => (item.id === company.id ? { ...item, monthlyReports } : item));
  writeStoredCompanies(companies);
  setData({ companies });
  // Best-effort — the metadata is already gone from the company record
  // either way, so a failed/slow storage delete never blocks the UI.
  if (target?.storagePath) supabase.storage.from(MONTHLY_REPORTS_BUCKET).remove([target.storagePath]);
}
