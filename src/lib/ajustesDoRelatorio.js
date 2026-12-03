import { setData, state } from "../data/useStore.js";
import { persistActiveCompany } from "./companies.js";

// Muda um ajuste de exibição dos relatórios e grava com a empresa/grupo. Quem só tem leitura pode mexer à vontade pra ler do jeito que quiser — só não
// grava no banco (o Supabase recusaria, ver RLS em supabase/schema.sql), então volta ao recarregar a página.
export function salvarAjuste(next) {
  setData(next);
  if (state.isAdmin) persistActiveCompany();
}
