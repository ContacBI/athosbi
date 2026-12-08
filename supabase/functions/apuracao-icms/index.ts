// Edge Function: apuracao-icms
//
// Apuração de ICMS da Central (quadro mês a mês: saldo credor anterior, créditos, débitos, DIFAL, ajustes, saldo a recolher/credor) pra ferramenta "Apuração de ICMS" do portal,
// que só LÊ. Fica em public.apuracao_icms, uma linha por empresa do portal com aquela raiz de CNPJ, por CNPJ (cada filial fiscal) e por ano.
//
// Autenticação: cabeçalho `x-sync-token` = segredo DOMINIO_SYNC_TOKEN (o mesmo da dominio-sync). verify_jwt = false.
//
// GET  → { raizes: [{ cnpj_raiz, empresas: n, assinaturas: { "<cnpj14>|<ano>": assinatura } }] } as raízes do portal; a assinatura só aparece quando TODAS as empresas da raiz
//        já têm a linha igual (empresa nova no portal = a Central manda de novo).
// POST → { cnpj (14 dígitos), nome, ano, assinatura, dados: { meses: [...], ... } } grava pra cada empresa do portal da mesma raiz (dados até 1 MB).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SYNC_TOKEN = Deno.env.get("DOMINIO_SYNC_TOKEN") || "";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "x-sync-token, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

function sameToken(given: string, expected: string) {
  if (!expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

type Empresa = { id: string; cnpj: string };

async function empresasDoPortal(admin: ReturnType<typeof createClient>): Promise<Empresa[]> {
  const { data, error } = await admin.from("app_storage").select("key, value->>cnpj").like("key", "portalGerencial.company.%");
  if (error) throw error;
  return (data || [])
    .filter((row: Record<string, string>) => row.key.startsWith("portalGerencial.company.") && digits(row.cnpj).length === 14)
    .map((row: Record<string, string>) => ({ id: row.key.slice("portalGerencial.company.".length), cnpj: digits(row.cnpj) }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (!SYNC_TOKEN) return json({ error: "DOMINIO_SYNC_TOKEN não configurado no Supabase." }, 500);
  if (!sameToken(req.headers.get("x-sync-token") || "", SYNC_TOKEN)) return json({ error: "Token inválido." }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  if (req.method === "GET") {
    try {
      const empresas = await empresasDoPortal(admin);
      const { data, error } = await admin.from("apuracao_icms").select("company_id, cnpj, cnpj_raiz, ano, assinatura");
      if (error) throw error;
      const porRaiz = new Map<string, Set<string>>();
      for (const e of empresas) {
        const raiz = e.cnpj.slice(0, 8);
        porRaiz.set(raiz, (porRaiz.get(raiz) || new Set()).add(e.id));
      }
      // chave cnpj|ano → assinatura por empresa
      const linhas = new Map<string, Map<string, string>>();
      for (const row of (data || []) as Array<{ company_id: string; cnpj: string; cnpj_raiz: string; ano: number; assinatura: string | null }>) {
        const k = `${row.cnpj_raiz}#${row.cnpj}|${row.ano}`;
        linhas.set(k, (linhas.get(k) || new Map()).set(row.company_id, row.assinatura || ""));
      }
      const raizes = [...porRaiz].map(([cnpj_raiz, ids]) => {
        const assinaturas: Record<string, string> = {};
        for (const [k, porEmpresa] of linhas) {
          if (!k.startsWith(cnpj_raiz + "#")) continue;
          const valores = [...ids].map((id) => porEmpresa.get(id));
          if (valores.every((v) => v && v === valores[0])) assinaturas[k.slice(9)] = valores[0]!;
        }
        return { cnpj_raiz, empresas: ids.size, assinaturas };
      });
      return json({ raizes });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo não é um JSON válido." }, 400);
  }

  const cnpj = digits(body.cnpj);
  const ano = Number(body.ano);
  const dados = body.dados as Record<string, unknown> | undefined;
  if (cnpj.length !== 14 || /^0+$/.test(cnpj)) return json({ error: "cnpj: 14 dígitos." }, 400);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) return json({ error: "ano inválido." }, 400);
  if (!dados || typeof dados !== "object" || Array.isArray(dados) || !Array.isArray(dados.meses)) return json({ error: "dados.meses: lista." }, 400);
  if (JSON.stringify(dados).length > 1_000_000) return json({ error: "dados: grande demais." }, 400);
  const raiz = cnpj.slice(0, 8);

  try {
    const alvo = (await empresasDoPortal(admin)).filter((e) => e.cnpj.startsWith(raiz));
    if (!alvo.length) return json({ ok: true, empresas: 0, aviso: "Raiz de CNPJ fora do portal." });
    const agora = new Date().toISOString();
    const linhas = alvo.map((e) => ({
      company_id: e.id, cnpj, cnpj_raiz: raiz, ano, nome: String(body.nome ?? "").slice(0, 200), dados,
      assinatura: body.assinatura == null ? null : String(body.assinatura).slice(0, 100), synced_at: agora,
    }));
    const { error } = await admin.from("apuracao_icms").upsert(linhas, { onConflict: "company_id,cnpj,ano" });
    if (error) throw error;
    return json({ ok: true, empresas: alvo.length });
  } catch (error) {
    return json({ error: (error as Error).message || "Falha." }, 500);
  }
});
