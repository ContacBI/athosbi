// Excel do razão (lib/razao.js): uma faixa por conta, o saldo anterior, os lançamentos e o total. No consolidado do grupo, coluna Empresa.
import { COR, argb } from "./exportVisual.js";
import { cabecalhoDaPlanilha, fio, fonte, gerarXlsx, impressao, linhaDeTitulos, novaPasta, preenchido, rodapeDaPlanilha } from "./excelVisual.js";

const MOEDA = '#,##0.00;-#,##0.00;"–"';
// saldo devedor (débito − crédito) positivo = D, negativo = C
const SALDO = '#,##0.00" D";#,##0.00" C";"–"';

export async function blobDoRazaoExcel({ nome, grupo, contas, periodo }) {
  const workbook = novaPasta();
  const sheet = workbook.addWorksheet("Razão", {
    properties: { tabColor: { argb: argb(COR.acento) } },
    views: [{ state: "frozen", ySplit: 6, showGridLines: false, activeCell: "A7" }],
  });
  const titulos = ["Data", ...(grupo ? ["Empresa"] : []), "Histórico", "Contrapartida", "Débito", "Crédito", "Saldo"];
  const larguras = [12, ...(grupo ? [28] : []), 56, 40, 16, 16, 18];
  larguras.forEach((largura, i) => {
    sheet.getColumn(i + 1).width = largura;
  });
  const total = titulos.length;
  const colDebito = total - 2;
  const colCredito = total - 1;
  const letra = (numero) => sheet.getColumn(numero).letter;
  await cabecalhoDaPlanilha(workbook, sheet, { titulo: "Razão", empresa: nome, detalhes: [periodo, `${contas.length} conta${contas.length === 1 ? "" : "s"}`, "Valores em R$"], ultima: total });
  linhaDeTitulos(sheet, 6, titulos, { alinhar: (i) => (i >= total - 3 ? "right" : "left") });

  let numero = 7;
  const faixa = (valores, cor, negrito = true) => {
    const linha = sheet.getRow(numero);
    for (let c = 1; c <= total; c += 1) {
      const cell = linha.getCell(c);
      if (valores[c] !== undefined) cell.value = valores[c];
      cell.fill = preenchido(cor);
      cell.font = fonte({ bold: negrito });
      cell.border = fio;
      if (c >= colDebito) Object.assign(cell, { numFmt: c === total ? SALDO : MOEDA, alignment: { horizontal: "right", vertical: "middle" } });
    }
    linha.height = 19;
    numero += 1;
  };

  contas.forEach((conta) => {
    faixa({ 1: `${conta.codigo} · ${conta.nome}` }, COR.faixa);
    if (conta.comSaldo) faixa({ 2: "Saldo anterior", [total]: conta.saldoAnterior }, "#FFFFFF", false);
    const primeira = numero;
    conta.linhas.forEach((item) => {
      const [ano, mes, dia] = String(item.data || "").split("-").map(Number);
      const linha = sheet.getRow(numero);
      // Data em UTC: o Excel guarda o dia sem fuso.
      linha.values = [
        ano && mes && dia ? new Date(Date.UTC(ano, mes - 1, dia)) : item.data || "",
        ...(grupo ? [item.empresa] : []),
        item.historico,
        item.contrapartida || "—",
        item.debito || null,
        item.credito || null,
        conta.comSaldo ? item.saldo : null,
      ];
      linha.eachCell({ includeEmpty: true }, (cell, c) => {
        cell.border = fio;
        cell.font = fonte({ color: { argb: argb(c >= colDebito ? COR.tinta : COR.tinta2) } });
        cell.alignment = { vertical: "middle", horizontal: c >= colDebito ? "right" : "left", wrapText: c > 1 && c < colDebito };
        if (c === 1) cell.numFmt = "dd/mm/yyyy";
        if (c >= colDebito) cell.numFmt = c === total ? SALDO : MOEDA;
      });
      numero += 1;
    });
    const soma = (col, valor) => (conta.linhas.length ? { formula: `SUM(${letra(col)}${primeira}:${letra(col)}${numero - 1})`, result: valor } : 0);
    faixa({ 2: "Total da conta", [colDebito]: soma(colDebito, conta.debitos), [colCredito]: soma(colCredito, conta.creditos), ...(conta.comSaldo ? { [total]: conta.saldoFinal } : {}) }, COR.acentoSuave);
    numero += 1;
  });
  rodapeDaPlanilha(sheet, numero + 1);
  impressao(sheet, { empresa: nome, paisagem: true });
  const buffer = await gerarXlsx(workbook);
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
