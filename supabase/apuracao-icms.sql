-- Apuração de ICMS (08/12/2026): o quadro mês a mês da apuração de ICMS da Central (saldo credor anterior, créditos, débitos, DIFAL/ajustes e saldo), que a
-- função apuracao-icms grava e a ferramenta "Apuração de ICMS" lê. Uma linha por empresa do portal, CNPJ (cada filial da mesma raiz) e ano.
-- Leitura: equipe sempre; cliente só com a empresa liberada E o módulo liberado (mesma regra do Interno x Contábil). Pode rodar de novo sem erro.
create table if not exists public.apuracao_icms (
  company_id text not null,
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  cnpj_raiz text not null check (cnpj_raiz ~ '^[0-9]{8}$'),
  ano int not null check (ano between 2000 and 2100),
  nome text not null default '',
  dados jsonb not null,
  assinatura text,
  synced_at timestamptz not null default now(),
  primary key (company_id, cnpj, ano)
);
alter table public.apuracao_icms enable row level security;
drop policy if exists "apuracao_icms_read_scoped" on public.apuracao_icms;
create policy "apuracao_icms_read_scoped" on public.apuracao_icms for select to authenticated
  using (is_portal_admin() or is_colaborador() or (company_id = any (allowed_company_ids()) and public.modulo_liberado(company_id, 'apuracao-icms')));

-- a ficha da pessoa aceita o módulo novo
alter table public.acesso_pessoas drop constraint if exists acesso_pessoas_modulos_validos;
alter table public.acesso_pessoas add constraint acesso_pessoas_modulos_validos
  check (modulos <@ array['orcamento', 'carga-tributaria', 'analise-desempenho', 'entradas-saidas', 'dre-gerencial', 'revisa-nota', 'interno-contabil', 'apuracao-icms']::text[]);

-- visualizador (login de demonstração) não grava
drop policy if exists "visualizador_sem_insert" on public.apuracao_icms;
create policy "visualizador_sem_insert" on public.apuracao_icms as restrictive for insert to authenticated with check (not public.is_visualizador());
drop policy if exists "visualizador_sem_update" on public.apuracao_icms;
create policy "visualizador_sem_update" on public.apuracao_icms as restrictive for update to authenticated using (not public.is_visualizador());
drop policy if exists "visualizador_sem_delete" on public.apuracao_icms;
create policy "visualizador_sem_delete" on public.apuracao_icms as restrictive for delete to authenticated using (not public.is_visualizador());
