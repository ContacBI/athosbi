import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { fetchDominioPedido, isPedidoAberto, pedirDominio } from "../lib/dominioSync.js";

const digitos = (valor) => String(valor || "").replace(/\D/g, "");

// "Atualizar da Domínio" da carga tributária: grava um pedido (o mesmo da tela Dados, em dominio_pedidos); a Central atende em até 2 minutos,
// relê a apuração e as notas do ano e manda a carga de novo. Enquanto o pedido está aberto o botão fica girando e a tela se atualiza no fim.
export default function BotaoAtualizarCarga({ company, ano, mes, aoTerminar }) {
  const codigo = digitos(company.codigo).replace(/^0+(?=\d)/, "");
  const cnpj = digitos(company.cnpj);
  const [esperando, setEsperando] = useState(false);
  const [aviso, setAviso] = useState("");
  const terminar = useRef(aoTerminar);
  terminar.current = aoTerminar;

  // pedido que já estava aberto quando a tela abriu: continua acompanhando
  useEffect(() => {
    let ativo = true;
    fetchDominioPedido(codigo, cnpj)
      .then((pedido) => {
        if (ativo && isPedidoAberto(pedido)) setEsperando(true);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [codigo, cnpj]);

  useEffect(() => {
    if (!esperando) return undefined;
    let ativo = true;
    const timer = setInterval(async () => {
      try {
        const pedido = await fetchDominioPedido(codigo, cnpj);
        if (!ativo || isPedidoAberto(pedido)) return;
        setEsperando(false);
        setAviso(pedido?.status === "erro" ? pedido.mensagem || "A Central não conseguiu atualizar." : "Atualizado");
        terminar.current();
      } catch {
        // rede instável: tenta de novo na próxima volta
      }
    }, 10000);
    return () => {
      ativo = false;
      clearInterval(timer);
    };
  }, [esperando, codigo, cnpj]);

  async function pedir() {
    setAviso("");
    // o pedido traz os lançamentos de um mês; a carga é refeita pro ano inteiro
    const hoje = new Date();
    const anoUso = ano || hoje.getFullYear();
    const mesUso = mes ?? (anoUso < hoje.getFullYear() ? 11 : Math.max(hoje.getMonth() - 1, 0));
    const competencia = `${anoUso}-${String(mesUso + 1).padStart(2, "0")}`;
    setEsperando(true);
    try {
      await pedirDominio(codigo, cnpj, competencia, competencia);
    } catch (error) {
      setEsperando(false);
      setAviso(error?.message || "Não consegui pedir agora. Tente de novo.");
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {(esperando || aviso) && <span className="max-w-xs text-[11.5px] text-ink-400">{esperando ? "A Central está lendo a Domínio (até uns 2 minutos)…" : aviso}</span>}
      <button type="button" onClick={pedir} disabled={esperando} title="Relê a apuração fiscal e as notas na Domínio" className="flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-3 text-[12px] font-medium text-ink-600 hover:bg-surface-muted disabled:cursor-wait disabled:opacity-60">
        <RefreshCw size={13} strokeWidth={1.8} className={esperando ? "animate-spin" : ""} /> {esperando ? "Atualizando…" : "Atualizar da Domínio"}
      </button>
    </div>
  );
}
