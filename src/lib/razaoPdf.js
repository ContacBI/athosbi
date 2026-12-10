// PDF do razão (lib/razao.js), mesmo desenho do Excel (razaoExcel.js).
import autoTable from "jspdf-autotable";
import { money } from "./format.js";
import { COR, rgb, semMoeda } from "./exportVisual.js";
import { BASE, MARGEM, TOPO_DEMAIS, TOPO_PRIMEIRA, acabamento, fonteDe, novoPdf } from "./pdfVisual.js";

const data = (valor) => {
  const [ano, mes, dia] = String(valor || "").split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : valor || "";
};
const valor = (numero) => (Math.abs(Number(numero || 0)) < 0.005 ? "" : semMoeda(money(numero)));
const saldo = (numero) => (Math.abs(Number(numero || 0)) < 0.005 ? "–" : `${semMoeda(money(Math.abs(numero)))} ${numero > 0 ? "D" : "C"}`);

export async function blobDoRazaoPdf({ nome, grupo, contas, periodo }) {
  const doc = await novoPdf({ paisagem: true });
  const fonte = (peso) => fonteDe(doc, peso)[0];
  const largura = doc.internal.pageSize.getWidth() - MARGEM * 2;
  const head = ["Data", ...(grupo ? ["Empresa"] : []), "Histórico", "Contrapartida", "Débito", "Crédito", "Saldo"];
  const colunas = head.length;
  const body = [];
  const tipos = [];
  const linha = (tipo, celulas) => {
    body.push(celulas);
    tipos.push(tipo);
  };
  const vazias = (n) => Array(n).fill("");
  contas.forEach((conta) => {
    linha("conta", [{ content: `${conta.codigo} · ${conta.nome}`, colSpan: colunas }]);
    if (conta.comSaldo) linha("anterior", [{ content: "Saldo anterior", colSpan: colunas - 1 }, saldo(conta.saldoAnterior)]);
    conta.linhas.forEach((item) =>
      linha("lancamento", [data(item.data), ...(grupo ? [item.empresa] : []), item.historico, item.contrapartida || "—", valor(item.debito), valor(item.credito), conta.comSaldo ? saldo(item.saldo) : ""])
    );
    linha("total", [{ content: "Total da conta", colSpan: colunas - 3 }, valor(conta.debitos), valor(conta.creditos), conta.comSaldo ? saldo(conta.saldoFinal) : ""]);
  });

  const empresa = grupo ? 92 : 0;
  const numeros = 74;
  const resto = largura - 52 - empresa - numeros * 3;
  const larguras = [52, ...(grupo ? [empresa] : []), resto * 0.6, resto * 0.4, numeros, numeros, numeros];
  autoTable(doc, {
    theme: "plain",
    startY: TOPO_PRIMEIRA,
    margin: { top: TOPO_DEMAIS, bottom: BASE, left: MARGEM, right: MARGEM },
    head: [head],
    body: body.length ? body : [vazias(colunas)],
    styles: { font: fonte("regular"), fontStyle: "normal", fontSize: 7.2, textColor: rgb(COR.tinta2), cellPadding: { top: 3.5, bottom: 3.5, left: 5, right: 5 }, lineWidth: 0, overflow: "linebreak", valign: "middle" },
    headStyles: { font: fonte("semi"), fillColor: rgb(COR.cabecalho), textColor: [255, 255, 255] },
    columnStyles: Object.fromEntries(larguras.map((w, i) => [i, { cellWidth: w, halign: i >= colunas - 3 ? "right" : "left" }])),
    didParseCell({ cell, column, row, section }) {
      if (section === "head") {
        if (column.index >= colunas - 3) cell.styles.halign = "right";
        return;
      }
      const tipo = tipos[row.index];
      cell.styles.lineWidth = { top: 0, right: 0, bottom: 0.5, left: 0 };
      cell.styles.lineColor = rgb(COR.linha);
      if (tipo === "conta" || tipo === "total") {
        cell.styles.fillColor = rgb(tipo === "conta" ? COR.faixa : COR.acentoSuave);
        cell.styles.font = fonte("bold");
        cell.styles.textColor = rgb(COR.tinta);
      }
      // total ocupa as primeiras colunas juntas: os valores continuam à direita
      if (tipo !== "lancamento" && tipo !== "conta" && cell.colSpan === 1) cell.styles.halign = "right";
    },
  });
  acabamento(doc, { titulo: "Razão", empresa: nome, detalhes: [periodo, `${contas.length} conta${contas.length === 1 ? "" : "s"}`], nota: "Valores em R$" });
  return doc.output("blob");
}
