// ============================================================
// Gestão de Aluguéis — PDFs (gerados no próprio aparelho, jsPDF em vendor/)
// Demonstrativo mensal · Extrato do período · Pendências
// ============================================================
"use strict";

const AZUL_PDF = [11, 37, 69];        // #0B2545 — cabeçalho das tabelas
const AZUL_CLARO_PDF = [234, 240, 248];
const MAGENTA_PDF = [229, 0, 125];

function carregarScript(src) {
  return new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => erro(new Error("Não consegui carregar o gerador de PDF. Verifique a internet."));
    document.head.appendChild(s);
  });
}
async function jsPDFPronto() {
  if (!window.jspdf) await carregarScript("vendor/jspdf.umd.min.js");
  if (!window.jspdf.jsPDF.API.autoTable) await carregarScript("vendor/jspdf.plugin.autotable.min.js");
  return window.jspdf.jsPDF;
}
// a fonte padrão do PDF só desenha Latin-1: troca travessão, aspas curvas e o espaço "duro" da moeda
const t = (s) => String(s ?? "").replace(/[—–]/g, "-").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/…/g, "...")
  .replace(/[  ]/g, " ").replace(/[^\x00-\xFF]/g, "");
const m = (v) => t(fmtMoeda(v));

function cabecalhoPDF(doc, titulo, subtitulo) {
  const L = doc.internal.pageSize.getWidth();
  doc.setFillColor(...AZUL_PDF); doc.rect(0, 0, L, 22, "F");
  doc.setFillColor(...MAGENTA_PDF); doc.rect(0, 22, L, 1.2, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(16);
  doc.text(t(titulo), 14, 14);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(t("Gestão de Aluguéis"), L - 14, 14, { align: "right" });
  doc.setTextColor(20, 33, 61); doc.setFont("helvetica", "bold"); doc.setFontSize(12);
  doc.text(t(subtitulo), 14, 32);
  return 38;
}
function rodapePDF(doc) {
  const n = doc.getNumberOfPages(), L = doc.internal.pageSize.getWidth(), A = doc.internal.pageSize.getHeight();
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(t(`Gerado em ${agora}${sessao ? ` por ${sessao.usuario}` : ""}`), 14, A - 8);
    doc.text(`${i}/${n}`, L - 14, A - 8, { align: "right" });
  }
}
const estiloTabela = {
  theme: "grid",
  styles: { font: "helvetica", fontSize: 10, cellPadding: 2.4, textColor: [20, 33, 61], lineColor: [213, 222, 235], lineWidth: 0.2 },
  headStyles: { fillColor: AZUL_PDF, textColor: 255, fontStyle: "bold" },
  footStyles: { fillColor: AZUL_CLARO_PDF, textColor: [11, 37, 69], fontStyle: "bold" },
  alternateRowStyles: { fillColor: [247, 249, 253] },
  margin: { left: 14, right: 14 },
};
function caixaDestaque(doc, y, texto, cor) {
  const L = doc.internal.pageSize.getWidth();
  doc.setFillColor(...cor); doc.roundedRect(14, y, L - 28, 12, 2, 2, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(12);
  doc.text(t(texto), L / 2, y + 7.8, { align: "center" });
  doc.setTextColor(20, 33, 61);
  return y + 17;
}
function obsPDF(doc, y, rotulo, texto) {
  if (!String(texto || "").trim()) return y;
  doc.setFont("helvetica", "italic"); doc.setFontSize(9.5); doc.setTextColor(79, 91, 112);
  const linhas = doc.splitTextToSize(t(`${rotulo}: ${texto.trim()}`), doc.internal.pageSize.getWidth() - 28);
  doc.text(linhas, 14, y + 4);
  doc.setTextColor(20, 33, 61);
  return y + 4 + linhas.length * 4.5;
}

// entrega: no celular abre o "compartilhar" (WhatsApp, e-mail...), senão baixa o arquivo
async function entregarPDF(doc, nome) {
  const blob = doc.output("blob");
  const arquivo = new File([blob], nome, { type: "application/pdf" });
  const celular = matchMedia("(max-width: 1023px)").matches;
  if (celular && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    abrirGaveta(`
      <h3>PDF pronto</h3>
      <p class="dica" style="margin-top:-8px">${esc(nome)}</p>
      <div class="acoes" style="flex-direction:column">
        <button class="btn btn-primario btn-bloco" id="pdf-enviar">📤 Enviar (WhatsApp, e-mail...)</button>
        <button class="btn btn-secundario btn-bloco" id="pdf-baixar">⬇️ Baixar no aparelho</button>
      </div>`, (g) => {
        g.querySelector("#pdf-enviar").onclick = async () => {
          try { await navigator.share({ files: [arquivo], title: nome }); fecharGaveta(); } catch (e) { if (e.name !== "AbortError") toast("Não deu para compartilhar. Use Baixar.", "erro"); }
        };
        g.querySelector("#pdf-baixar").onclick = () => { doc.save(nome); fecharGaveta(); };
      });
  } else {
    doc.save(nome);
    toast("PDF gerado.", "ok");
  }
}
async function gerar(fn) {
  carregando(true);
  try { await fn(await jsPDFPronto()); }
  catch (e) { toast(e.message || "Erro ao gerar o PDF.", "erro"); }
  finally { carregando(false); }
}

// ---------- Demonstrativo mensal (o que está na tela, salvo ou não) ----------
function pdfDemonstrativo(d) {
  return gerar(async (jsPDF) => {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    let y = cabecalhoPDF(doc, "Demonstrativo Mensal", `${nomeLoja(d.loja)} - ${d.mesRotulo}`);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(79, 91, 112);
    doc.text(t(`Início do contrato: ${fmtData(d.loja.assinatura_contrato) || "-"}    ·    Próximo reajuste: ${fmtData(d.loja.proximo_reajuste) || "-"}    ·    Vcto do contrato: ${fmtData(d.loja.vencimento_contrato) || "-"}`), 14, y);
    doc.setTextColor(20, 33, 61);
    y += 6;
    doc.autoTable({ ...estiloTabela, startY: y, body: [[t("Saldo do mês anterior"), m(d.saldoAnt)]],
      columnStyles: { 0: { fontStyle: "bold", fillColor: AZUL_CLARO_PDF }, 1: { halign: "right", fontStyle: "bold", cellWidth: 50, fillColor: AZUL_CLARO_PDF } } });
    y = doc.lastAutoTable.finalY + 6;

    const bloco = (titulo, linhas, obs, rotTotal) => {
      const total = arred(linhas.reduce((s, x) => s + x.valor, 0));
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(t(titulo), 14, y); y += 2;
      doc.autoTable({ ...estiloTabela, startY: y,
        head: [[t("Descrição"), "R$ Valor"]],
        body: linhas.length ? linhas.map((x) => [t(x.desc), m(x.valor)]) : [[t("(nenhum)"), m(0)]],
        foot: [[t(rotTotal), m(total)]],
        columnStyles: { 1: { halign: "right", cellWidth: 50 } },
        didParseCell: (c) => { if (c.column.index === 1 && c.section !== "body") c.cell.styles.halign = "right"; } });
      y = doc.lastAutoTable.finalY;
      y = obsPDF(doc, y, "OBS", obs) + 6;
    };
    bloco("Entradas", d.entradas, d.obsEnt, "Total das entradas");
    bloco("Recebido no mês", d.recebido, d.obsRec, "Total recebido");

    const p = d.pendente;
    y = caixaDestaque(doc, y, p > 0.005 ? `Pendente transferido para o mês seguinte: ${fmtMoeda(p)}`
      : p < -0.005 ? `Crédito transferido para o mês seguinte: ${fmtMoeda(-p)}` : "Mês fechado em dia",
      p > 0.005 ? [179, 38, 30] : p < -0.005 ? [19, 49, 92] : [18, 128, 92]);
    obsPDF(doc, y - 4, "OBS", d.obsFin);
    rodapePDF(doc);
    await entregarPDF(doc, d.nomeArq);
  });
}

// ---------- Extrato do período (paisagem) ----------
function pdfExtrato(c) {
  return gerar(async (jsPDF) => {
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
    const per = `${fmtData(ext.de)} a ${fmtData(ext.ate)}`;
    let y = cabecalhoPDF(doc, "Extrato de Lançamentos", `${nomeLoja(c.l)} - ${per}`);
    doc.autoTable({ ...estiloTabela, startY: y,
      head: [[t("Descrição"), "Dt Vcto", "Valor Entrada", "Valor Recebido", "Saldo Acum.", t("Observação")]],
      body: [
        [{ content: t(c.temAntes ? "Saldo anterior ao período" : "Débito geral (início)"), styles: { fontStyle: "italic" } }, "", "", "", m(c.saldoAntes), ""],
        ...c.linhas.map((x) => [t(x.referente || "-"), fmtData(x.dt_vcto) || "-", x.valor_lcto ? m(x.valor_lcto) : "-",
                                x.valor_pago ? m(x.valor_pago) : "-", m(x.acum), t(x.observacao || "")]),
      ],
      foot: [[t("Total do período"), "", m(c.tE), m(c.tR), m(c.linhas.length ? c.linhas[c.linhas.length - 1].acum : c.saldoAntes), ""]],
      styles: { ...estiloTabela.styles, fontSize: 9 },
      columnStyles: { 0: { cellWidth: 78 }, 1: { halign: "center", cellWidth: 24 }, 2: { halign: "right", cellWidth: 32 },
                      3: { halign: "right", cellWidth: 32 }, 4: { halign: "right", cellWidth: 32 } },
      didParseCell: (cl) => {
        if (cl.section !== "body" && cl.column.index >= 2 && cl.column.index <= 4) cl.cell.styles.halign = "right";
        if (cl.section === "body" && cl.column.index === 3 && cl.cell.raw !== "-") cl.cell.styles.textColor = [18, 128, 92];
      } });
    y = doc.lastAutoTable.finalY + 6;
    const s = c.saldoAtual;
    caixaDestaque(doc, y, s > 0.005 ? `Saldo devedor atual: ${fmtMoeda(s)}` : s < -0.005 ? `Crédito a favor: ${fmtMoeda(-s)}` : "Conta em dia",
      s > 0.005 ? [179, 38, 30] : s < -0.005 ? [19, 49, 92] : [18, 128, 92]);
    rodapePDF(doc);
    await entregarPDF(doc, `extrato_loja${c.l.loja}_${ext.de.replace(/-/g, "")}_${ext.ate.replace(/-/g, "")}.pdf`);
  });
}

// ---------- Pendências (todos os imóveis) ----------
function pdfPendencias(pd) {
  return gerar(async (jsPDF) => {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    let y = cabecalhoPDF(doc, "Pendências", `Posição em ${fmtData(hojeISO())}`);
    const total = arred(pd.devendo.reduce((s, x) => s + x.saldo, 0));
    const linha = (x) => [t(nomeLoja(x.l)), m(x.l.aluguel_atual),
      x.ult ? t(`${fmtMoeda(x.ult.valor_pago)} em ${fmtData(x.ult.dt_lcto)}`) : "-", m(Math.abs(x.saldo))];
    doc.autoTable({ ...estiloTabela, startY: y,
      head: [[t("Imóvel / inquilino"), "Aluguel", t("Último recebimento"), "Em aberto"]],
      body: pd.devendo.length ? pd.devendo.map(linha) : [[t("Nenhum imóvel com pendência"), "", "", ""]],
      foot: [["Total em aberto", "", "", m(total)]],
      columnStyles: { 1: { halign: "right", cellWidth: 28 }, 2: { cellWidth: 48 }, 3: { halign: "right", cellWidth: 32, fontStyle: "bold", textColor: [179, 38, 30] } },
      didParseCell: (cl) => { if (cl.section !== "body" && (cl.column.index === 1 || cl.column.index === 3)) cl.cell.styles.halign = "right"; } });
    y = doc.lastAutoTable.finalY + 8;
    if (pd.credito.length) {
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text(t("Créditos a favor"), 14, y); y += 2;
      doc.autoTable({ ...estiloTabela, startY: y,
        head: [[t("Imóvel / inquilino"), "Aluguel", t("Último recebimento"), t("Crédito")]],
        body: pd.credito.map(linha),
        columnStyles: { 1: { halign: "right", cellWidth: 28 }, 2: { cellWidth: 48 }, 3: { halign: "right", cellWidth: 32 } } });
    }
    rodapePDF(doc);
    await entregarPDF(doc, `pendencias_${hojeISO()}.pdf`);
  });
}
