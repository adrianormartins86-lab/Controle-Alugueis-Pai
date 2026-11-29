// ============================================================
// Gestão de Aluguéis — telas
// ============================================================
"use strict";

// ============================================================
// PAINEL
// ============================================================
RENDER.painel = function () {
  const hoje = dados.hoje;
  const mesAtual = hoje.slice(0, 7);
  const [ano, mes] = hoje.split("-").map(Number);
  const recebidoMes = arred(dados.pagamentos.filter((p) => p.dt_lcto.slice(0, 7) === mesAtual).reduce((s, p) => s + p.valor_pago, 0));
  const saldos = Object.fromEntries(dados.lojas.map((l) => [l.loja, saldoLoja(l.loja)]));
  const totalPend = arred(Object.values(saldos).filter((v) => v > 0.005).reduce((a, b) => a + b, 0));
  const totalCred = arred(-Object.values(saldos).filter((v) => v < -0.005).reduce((a, b) => a + b, 0));
  const esperado = arred(dados.lojas.filter((l) => String(l.responsavel || "").trim()).reduce((s, l) => s + num(l.aluguel_atual), 0));

  // avisos: contratos vencendo e reajustes chegando (60 dias)
  const avisos = [];
  for (const l of dados.lojas) {
    if (l.vencimento_contrato) {
      const d = diasEntre(hoje, l.vencimento_contrato);
      if (d <= 60) avisos.push({ d, cls: d < 0 ? "perigo" : "alerta",
        txt: `📄 Contrato de <b>${esc(l.responsavel)}</b> ${d < 0 ? "venceu" : "vence"} em ${fmtData(l.vencimento_contrato)}`,
        sub: d < 0 ? `há ${-d} dia(s)` : `em ${d} dia(s)` });
    }
    if (l.proximo_reajuste) {
      const d = diasEntre(hoje, l.proximo_reajuste);
      if (d <= 60) avisos.push({ d, cls: d < 0 ? "perigo" : "info",
        txt: `📈 Reajuste de <b>${esc(l.responsavel)}</b> ${d < 0 ? "estava previsto para" : "previsto para"} ${fmtData(l.proximo_reajuste)}`,
        sub: (d < 0 ? `atrasado ${-d} dia(s)` : `em ${d} dia(s)`) + (l.indice_reajuste ? ` · ${esc(l.indice_reajuste)}` : "") });
    }
  }
  avisos.sort((a, b) => a.d - b.d);

  $("#painel-conteudo").innerHTML = `
    <div class="kpis">
      <div class="kpi destaque"><small>Recebido em ${MESES[mes - 1]}</small><strong>${fmtMoeda(recebidoMes)}</strong></div>
      <div class="kpi"><small>Aluguel esperado/mês</small><strong>${fmtMoeda(esperado)}</strong></div>
      <div class="kpi pend"><small>Total pendente</small><strong>${fmtMoeda(totalPend)}</strong></div>
      <div class="kpi cred"><small>Créditos a favor</small><strong>${fmtMoeda(totalCred)}</strong></div>
    </div>
    <div class="painel-col">
      <div>
        <h2 class="titulo-secao" style="margin-top:4px">Imóveis</h2>
        <div class="lista">
          ${dados.lojas.map((l) => {
            const s = saldos[l.loja], st = situacao(l, s);
            return `<button class="linha-lista" data-extrato="${l.loja}">
              <div class="ll-esq"><div class="ll-titulo">${esc(nomeLoja(l))}</div>
                <div class="ll-meta">Aluguel ${fmtMoeda(l.aluguel_atual)} · vence dia ${l.dia_vcto}</div></div>
              <div class="ll-dir"><span class="etiqueta ${st.cls}">${st.txt}</span>
                ${Math.abs(s) > 0.005 ? `<span class="${s > 0 ? "v-dev" : "v-cred"}">${fmtMoeda(Math.abs(s))}</span>` : ""}</div>
            </button>`;
          }).join("") || `<p class="vazio-msg">Cadastre os imóveis em Imóveis.</p>`}
        </div>
      </div>
      <div>
        <h2 class="titulo-secao" style="margin-top:4px">Avisos</h2>
        ${avisos.length ? avisos.map((a) => `<div class="aviso ${a.cls}">${a.txt}<small>${a.sub}</small></div>`).join("")
                        : `<div class="aviso info">Nenhum contrato ou reajuste nos próximos 60 dias.</div>`}
        <button class="btn btn-primario btn-bloco" id="painel-lancar" style="margin-top:8px">🧾 Lançar demonstrativo do mês</button>
      </div>
    </div>`;
  $("#painel-conteudo").querySelectorAll("[data-extrato]").forEach((b) => (b.onclick = () => abrirExtratoDe(Number(b.dataset.extrato))));
  $("#painel-lancar").onclick = () => irPara("lancar");
};

// ============================================================
// LANÇAR — Demonstrativo mensal
// ============================================================
const lc = { loja: null, ano: 0, mes: 0, rascunhos: {} };
(() => { const [a, m] = hojeISO().split("-").map(Number); lc.ano = a; lc.mes = m; })();
const chaveRasc = () => `${lc.loja}_${lc.ano}_${lc.mes}`;
const ATALHOS = {
  entradas: ["Aluguel", "IPTU", "Água", "Luz", "Condomínio", "Multa", "Juros", "Acordo", "Outro"],
  recebido: ["Aluguel", "Parcial", "Acordo", "Outro"],
};

function lancamentosDoMes(loja, ano, mes) {
  const pref = `${ano}-${doisDig(mes)}`;
  return pagamentosDa(loja).filter((p) => p.dt_lcto.startsWith(pref));
}
function vctoAluguel(l) { return isoDe(lc.ano, lc.mes, Math.min(Number(l.dia_vcto) || 1, ultimoDia(lc.ano, lc.mes))); }
function dataLctoPadrao() {
  const h = hojeISO();
  return h.slice(0, 7) === `${lc.ano}-${doisDig(lc.mes)}` ? h : isoDe(lc.ano, lc.mes, 1);
}
function rascunho() {
  const k = chaveRasc();
  if (!lc.rascunhos[k]) {
    const l = lojaPorId(lc.loja);
    const jaTemEntrada = lancamentosDoMes(lc.loja, lc.ano, lc.mes).some((p) => p.valor_lcto > 0);
    lc.rascunhos[k] = {
      // se o mês já tem entradas lançadas, não sugere o aluguel de novo (evita lançar 2 vezes)
      entradas: jaTemEntrada ? [{ desc: "", valor: "" }] : [{ desc: "Aluguel", valor: fmtNum(l.aluguel_atual) }, { desc: "", valor: "" }],
      recebido: [{ desc: "Aluguel", valor: "" }],
      obsEnt: "", obsRec: "", obsFin: "", data: dataLctoPadrao(), jaTemEntrada,
    };
  }
  return lc.rascunhos[k];
}
const linhasValidas = (arr) => arr.map((r) => ({ desc: String(r.desc || "").trim(), valor: arred(lerValor(r.valor)) }))
                                 .filter((r) => r.desc && r.valor !== 0);
const somaGrade = (arr) => arred(arr.reduce((s, r) => s + lerValor(r.valor), 0));

RENDER.lancar = function () {
  const l = lc.loja ? lojaPorId(lc.loja) : null;
  if (lc.loja && !l) lc.loja = null;
  $("#lanc-imovel-valor").textContent = l ? nomeLoja(l) : "Escolha o imóvel...";
  $("#lanc-imovel-valor").classList.toggle("vazio", !l);
  $("#mes-valor").textContent = `${MESES[lc.mes - 1]}/${lc.ano}`;
  $("#lanc-corpo").hidden = !l;
  $("#lanc-contrato").innerHTML = l ? `
    <span>📄 Início: <b>${fmtData(l.assinatura_contrato) || "—"}</b></span>
    <span>📈 Próx. reajuste: <b>${fmtData(l.proximo_reajuste) || "—"}</b></span>
    <span>⏳ Vcto contrato: <b>${fmtData(l.vencimento_contrato) || "—"}</b></span>` :
    `<p class="dica" style="margin:0">Escolha o imóvel para lançar o mês.</p>`;
  if (!l) return;

  const r = rascunho();
  const iniMes = isoDe(lc.ano, lc.mes, 1);
  r.saldoAnt = saldoLoja(lc.loja, iniMes);
  $("#lanc-saldo-ant").innerHTML = `<div><small>Saldo do mês anterior</small><em>${r.saldoAnt > 0.005 ? "devendo" : r.saldoAnt < -0.005 ? "crédito a favor" : "em dia"}</em></div>
    <strong>${fmtMoeda(r.saldoAnt)}</strong>`;
  $("#lanc-vcto").textContent = `aluguel vence em ${fmtData(vctoAluguel(l))}`;
  desenharGrade("entradas");
  desenharGrade("recebido");
  for (const g of ["entradas", "recebido"]) {
    $(`.chips-rapidos[data-grade="${g}"]`).innerHTML = ATALHOS[g].map((a) => `<button data-atalho="${a}">${a}</button>`).join("");
  }
  $("#obs-entradas").value = r.obsEnt;
  $("#obs-recebido").value = r.obsRec;
  $("#obs-finais").value = r.obsFin;
  $("#lanc-data").value = r.data;
  atualizarTotais();
  renderJaLancado();
};

function desenharGrade(qual) {
  const r = rascunho();
  const arr = qual === "entradas" ? r.entradas : r.recebido;
  $(`#grade-${qual}`).innerHTML = arr.map((ln, i) => `
    <div class="linha-grade">
      <input type="text" class="desc" data-i="${i}" value="${esc(ln.desc)}" placeholder="Descrição" autocomplete="off" enterkeyhint="next">
      <input type="text" class="valor" data-i="${i}" value="${esc(ln.valor)}" placeholder="0,00" inputmode="decimal" autocomplete="off" enterkeyhint="next">
      <button class="lixo-btn" data-del="${i}" aria-label="Apagar linha">🗑</button>
    </div>`).join("") || `<p class="dica">Nenhuma linha. Use os botões abaixo para adicionar.</p>`;
}
function atualizarTotais() {
  const r = rascunho();
  const tE = somaGrade(r.entradas), tR = somaGrade(r.recebido);
  $("#tot-entradas").textContent = fmtMoeda(tE);
  $("#tot-recebido").textContent = fmtMoeda(tR);
  const pend = arred(r.saldoAnt + tE - tR);
  r.pendente = pend;
  const box = $("#lanc-resultado");
  box.className = "resultado " + (pend > 0.005 ? "devendo" : pend < -0.005 ? "credito" : "em-dia");
  box.innerHTML = pend > 0.005 ? `<small>Pendente transferido para o mês seguinte</small><strong>${fmtMoeda(pend)}</strong>`
    : pend < -0.005 ? `<small>Crédito transferido para o mês seguinte</small><strong>${fmtMoeda(-pend)}</strong>`
    : `<small>Resultado do mês</small><strong>Mês fechado em dia ✅</strong>`;
}

function renderJaLancado() {
  const lista = lancamentosDoMes(lc.loja, lc.ano, lc.mes);
  $("#titulo-ja-lancado").textContent = `Já lançado em ${MESES[lc.mes - 1]}/${lc.ano}`;
  $("#ja-lancado").innerHTML = lista.length ? `<div class="lista">${lista.map(linhaLancamento).join("")}</div>`
    + (rascunho().jaTemEntrada ? `<p class="dica">Este mês já tem entradas lançadas — por isso o aluguel não veio preenchido nas Entradas.</p>` : "")
    : `<p class="vazio-msg">Nada lançado neste mês ainda.</p>`;
  $("#ja-lancado").querySelectorAll("[data-pag]").forEach((b) => (b.onclick = () => abrirLancamento(Number(b.dataset.pag))));
}
function linhaLancamento(p) {
  const v = p.valor_lcto ? `<span class="v-ent">${fmtMoeda(p.valor_lcto)}</span><small>entrada</small>`
          : p.valor_pago ? `<span class="v-rec">${fmtMoeda(p.valor_pago)}</span><small>recebido</small>` : `<small>anotação</small>`;
  return `<button class="linha-lista" data-pag="${p.id}">
    <div class="ll-esq"><div class="ll-titulo">${esc(p.referente || "—")}</div>
      <div class="ll-meta">${fmtData(p.dt_lcto)}${p.dt_vcto ? ` · vcto ${fmtData(p.dt_vcto)}` : ""}${p.lancado_por ? ` · ${esc(p.lancado_por)}` : ""}</div>
      ${p.observacao && p.observacao.trim() ? `<div class="ll-obs">${esc(p.observacao)}</div>` : ""}</div>
    <div class="ll-dir">${v}</div>
  </button>`;
}

function trocarMes(n) { [lc.ano, lc.mes] = somaMeses(lc.ano, lc.mes, n); RENDER.lancar(); }
$("#mes-ant").addEventListener("click", () => trocarMes(-1));
$("#mes-prox").addEventListener("click", () => trocarMes(1));
$("#lanc-imovel").addEventListener("click", () => escolherImovel((id) => { lc.loja = id; RENDER.lancar(); }));
for (const qual of ["entradas", "recebido"]) {
  const grade = $(`#grade-${qual}`);
  const arr = () => (qual === "entradas" ? rascunho().entradas : rascunho().recebido);
  grade.addEventListener("input", (e) => {
    const i = e.target.dataset.i; if (i === undefined) return;
    arr()[i][e.target.classList.contains("valor") ? "valor" : "desc"] = e.target.value;
    atualizarTotais();
  });
  grade.addEventListener("focusout", (e) => {   // valor formatado (1.171,05) também no rascunho
    if (e.target.classList.contains("valor")) { const i = e.target.dataset.i; setTimeout(() => { if (arr()[i]) arr()[i].valor = e.target.value; }, 0); }
  });
  grade.addEventListener("focusin", (e) => {
    if (innerWidth < 1024) setTimeout(() => e.target.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
  });
  // Enter: da descrição vai para o valor; do valor vai para a próxima linha (ou cria uma)
  grade.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const i = Number(e.target.dataset.i);
    if (e.target.classList.contains("desc")) return grade.querySelector(`.valor[data-i="${i}"]`)?.focus();
    const prox = grade.querySelector(`.desc[data-i="${i + 1}"]`);
    if (prox) return prox.focus();
    e.target.blur(); arr().push({ desc: "", valor: "" }); desenharGrade(qual);
    grade.querySelector(`.desc[data-i="${i + 1}"]`)?.focus();
  });
  grade.addEventListener("click", (e) => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    arr().splice(Number(b.dataset.del), 1); desenharGrade(qual); atualizarTotais();
  });
  $(`.chips-rapidos[data-grade="${qual}"]`).addEventListener("click", (e) => {
    const b = e.target.closest("[data-atalho]"); if (!b) return;
    const nome = b.dataset.atalho, a = arr();
    const valor = qual === "entradas" && nome === "Aluguel" ? fmtNum(lojaPorId(lc.loja).aluguel_atual) : "";
    const desc = nome === "Outro" ? "" : nome === "Parcial" ? "Aluguel (parcial)" : nome;
    // reaproveita uma linha vazia em vez de criar outra
    let i = a.findIndex((r) => !String(r.desc).trim() && !String(r.valor).trim());
    if (i < 0) { a.push({ desc, valor }); i = a.length - 1; } else a[i] = { desc, valor };
    desenharGrade(qual); atualizarTotais();
    grade.querySelector(`.${desc && !valor ? "valor" : "desc"}[data-i="${i}"]`)?.focus();
  });
}
$("#obs-entradas").addEventListener("input", (e) => (rascunho().obsEnt = e.target.value));
$("#obs-recebido").addEventListener("input", (e) => (rascunho().obsRec = e.target.value));
$("#obs-finais").addEventListener("input", (e) => (rascunho().obsFin = e.target.value));
$("#lanc-data").addEventListener("change", (e) => (rascunho().data = e.target.value));

function montarRegistros() {
  const r = rascunho(), l = lojaPorId(lc.loja);
  const ent = linhasValidas(r.entradas), rec = linhasValidas(r.recebido);
  const regs = [];
  ent.forEach((x, i) => regs.push({ referente: x.desc, valor_lcto: x.valor, valor_pago: 0,
    dt_vcto: /^aluguel/i.test(x.desc) ? vctoAluguel(l) : "", observacao: i === 0 ? r.obsEnt.trim() : "" }));
  rec.forEach((x, i) => regs.push({ referente: x.desc, valor_lcto: 0, valor_pago: x.valor, dt_vcto: "",
    observacao: i === 0 ? r.obsRec.trim() : "" }));
  if (r.obsFin.trim()) regs.push({ referente: `OBS ${MESES[lc.mes - 1]}/${lc.ano}`, valor_lcto: 0, valor_pago: 0, dt_vcto: "", observacao: r.obsFin.trim() });
  return { regs, ent, rec };
}

$("#btn-salvar-demo").addEventListener("click", () => {
  const r = rascunho(), l = lojaPorId(lc.loja);
  const { regs, ent, rec } = montarRegistros();
  if (!regs.length) return toast("Nada para salvar — preencha ao menos uma linha com descrição e valor.", "erro");
  if (!r.data) return toast("Escolha a data do lançamento.", "erro");
  const tE = arred(ent.reduce((s, x) => s + x.valor, 0)), tR = arred(rec.reduce((s, x) => s + x.valor, 0));
  abrirGaveta(`
    <h3>Salvar demonstrativo?</h3>
    <ul class="info-lista">
      <li><span>Imóvel</span><strong>${esc(nomeLoja(l))}</strong></li>
      <li><span>Mês</span><strong>${MESES[lc.mes - 1]}/${lc.ano}</strong></li>
      <li><span>Data do lançamento</span><strong>${fmtData(r.data)}</strong></li>
      <li><span>Entradas</span><strong>${fmtMoeda(tE)}</strong></li>
      <li><span>Recebido</span><strong>${fmtMoeda(tR)}</strong></li>
      <li><span>${r.pendente >= 0 ? "Pendente p/ mês seguinte" : "Crédito p/ mês seguinte"}</span><strong>${fmtMoeda(Math.abs(r.pendente))}</strong></li>
    </ul>
    <p class="dica">${regs.length} lançamento(s) serão gravados.</p>
    <div class="acoes">
      <button class="btn btn-secundario" id="cf-voltar">Voltar</button>
      <button class="btn btn-primario" id="cf-ok">✅ Confirmar</button>
    </div>`, (g) => {
      g.querySelector("#cf-voltar").onclick = () => fecharGaveta();
      g.querySelector("#cf-ok").onclick = async () => {
        carregando(true);
        try {
          const n = await comToken("alug_salvar_demonstrativo", { p_loja: lc.loja, p_dt_lcto: r.data, p_registros: regs });
          delete lc.rascunhos[chaveRasc()];
          await carregarDados();
          fecharGaveta();
          RENDER.lancar();
          window.scrollTo({ top: 0, behavior: "smooth" });
          toast(`Demonstrativo de ${MESES[lc.mes - 1]} salvo — ${n} lançamento(s).`, "ok");
        } catch (e) { toast(e.message, "erro"); }
        finally { carregando(false); }
      };
    });
});
$("#btn-pdf-demo").addEventListener("click", () => {
  const r = rascunho(), l = lojaPorId(lc.loja);
  const { ent, rec } = montarRegistros();
  pdfDemonstrativo({
    loja: l, mesRotulo: `${MESES[lc.mes - 1]}/${lc.ano}`, nomeArq: `demonstrativo_loja${l.loja}_${doisDig(lc.mes)}-${lc.ano}.pdf`,
    saldoAnt: r.saldoAnt, entradas: ent, recebido: rec, obsEnt: r.obsEnt, obsRec: r.obsRec, obsFin: r.obsFin, pendente: r.pendente,
    vcto: vctoAluguel(l),
  });
});

// ---------- ver / editar / excluir um lançamento ----------
function abrirLancamento(id) {
  const p = dados.pagamentos.find((x) => x.id === id);
  if (!p) return;
  const l = lojaPorId(p.loja);
  abrirGaveta(`
    <h3>Lançamento</h3>
    <p class="dica" style="margin-top:-8px">${esc(nomeLoja(l))}${p.lancado_por ? ` · lançado por ${esc(p.lancado_por)}` : ""}</p>
    <label class="campo"><span>Descrição</span><input id="ed-desc" type="text" value="${esc(p.referente)}" autocomplete="off"></label>
    <div class="linha-2">
      <label class="campo"><span>Data do lançamento</span><input id="ed-dt" type="date" value="${p.dt_lcto}"></label>
      <label class="campo"><span>Vencimento</span><input id="ed-vcto" type="date" data-limpavel="1" value="${p.dt_vcto || ""}"></label>
    </div>
    <div class="linha-2">
      <label class="campo"><span>Valor entrada (R$)</span><input id="ed-ent" type="text" class="valor" inputmode="decimal" value="${p.valor_lcto ? fmtNum(p.valor_lcto) : ""}" placeholder="0,00"></label>
      <label class="campo"><span>Valor recebido (R$)</span><input id="ed-rec" type="text" class="valor" inputmode="decimal" value="${p.valor_pago ? fmtNum(p.valor_pago) : ""}" placeholder="0,00"></label>
    </div>
    <label class="campo"><span>Observação</span><textarea id="ed-obs" rows="2">${esc(p.observacao)}</textarea></label>
    <div class="acoes">
      <button class="btn btn-perigo" id="ed-excluir">🗑 Excluir</button>
      <button class="btn btn-primario" id="ed-salvar">💾 Salvar</button>
    </div>
    <button class="btn btn-texto btn-bloco" id="ed-voltar">Voltar</button>`, (g) => {
      g.querySelector("#ed-voltar").onclick = () => fecharGaveta();
      g.querySelector("#ed-excluir").onclick = async (e) => {
        if (!confirmarToque(e.currentTarget, "Toque de novo p/ excluir")) return;
        carregando(true);
        try { await comToken("alug_excluir_pagamento", { p_id: id }); await carregarDados(); fecharGaveta(); irPara(pagina, { manterRolagem: true }); toast("Lançamento excluído.", "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
      g.querySelector("#ed-salvar").onclick = async () => {
        const dadosEd = {
          referente: g.querySelector("#ed-desc").value, dt_lcto: g.querySelector("#ed-dt").value, dt_vcto: g.querySelector("#ed-vcto").value,
          valor_lcto: arred(lerValor(g.querySelector("#ed-ent").value)), valor_pago: arred(lerValor(g.querySelector("#ed-rec").value)),
          observacao: g.querySelector("#ed-obs").value,
        };
        if (!dadosEd.dt_lcto) return toast("Informe a data do lançamento.", "erro");
        carregando(true);
        try { await comToken("alug_editar_pagamento", { p_id: id, p_dados: dadosEd }); await carregarDados(); fecharGaveta(); irPara(pagina, { manterRolagem: true }); toast("Lançamento alterado.", "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
    });
}

// ============================================================
// EXTRATO
// ============================================================
const ext = { loja: null, de: "", ate: "", per: "tudo" };
function abrirExtratoDe(id) { ext.loja = id; ext.per = "tudo"; ext.de = ext.ate = ""; irPara("extrato"); }

function linhasExtrato(id) {
  let acum = num(lojaPorId(id).debito_geral);
  return pagamentosDa(id).slice().sort((a, b) => (a.dt_lcto < b.dt_lcto ? -1 : a.dt_lcto > b.dt_lcto ? 1 : a.id - b.id))
    .map((p) => { acum = arred(acum + p.valor_lcto - p.valor_pago); return { ...p, acum }; });
}
function aplicarAtalhoPeriodo(linhas) {
  const h = hojeISO();
  const datas = linhas.map((x) => x.dt_lcto);
  if (ext.per === "tudo") { ext.de = datas[0] || h; ext.ate = datas[datas.length - 1] > h ? datas[datas.length - 1] : h; }
  if (ext.per === "3m") { const [a, m] = h.split("-").map(Number); const [a2, m2] = somaMeses(a, m, -2); ext.de = isoDe(a2, m2, 1); ext.ate = h; }
  if (ext.per === "ano") { ext.de = `${h.slice(0, 4)}-01-01`; ext.ate = `${h.slice(0, 4)}-12-31`; }
}

RENDER.extrato = function () {
  if (!ext.loja || !lojaPorId(ext.loja)) ext.loja = dados.lojas.find((l) => String(l.responsavel || "").trim())?.loja || null;
  const l = ext.loja ? lojaPorId(ext.loja) : null;
  $("#ext-imovel-valor").textContent = l ? nomeLoja(l) : "Escolha...";
  $("#ext-imovel-valor").classList.toggle("vazio", !l);
  if (!l) { $("#extrato-conteudo").innerHTML = `<p class="vazio-msg">Cadastre um imóvel primeiro.</p>`; return; }
  const todas = linhasExtrato(l.loja);
  if (ext.per) aplicarAtalhoPeriodo(todas);
  $("#ext-de").value = ext.de; $("#ext-ate").value = ext.ate;
  document.querySelectorAll("#ext-atalhos button").forEach((b) => b.classList.toggle("sel", b.dataset.per === ext.per));

  const linhas = todas.filter((x) => (!ext.de || x.dt_lcto >= ext.de) && (!ext.ate || x.dt_lcto <= ext.ate));
  const antes = todas.filter((x) => ext.de && x.dt_lcto < ext.de);
  const saldoAntes = antes.length ? antes[antes.length - 1].acum : num(l.debito_geral);
  const saldoAtual = todas.length ? todas[todas.length - 1].acum : num(l.debito_geral);
  const tE = arred(linhas.reduce((s, x) => s + x.valor_lcto, 0)), tR = arred(linhas.reduce((s, x) => s + x.valor_pago, 0));
  ext.calc = { l, linhas, saldoAntes, saldoAtual, tE, tR, temAntes: antes.length > 0 };

  const corSaldo = (v) => (v > 0.005 ? "v-dev" : v < -0.005 ? "v-cred" : "v-rec");
  $("#extrato-conteudo").innerHTML = `
    <div class="kpis">
      <div class="kpi"><small>${ext.de && antes.length ? "Saldo antes do período" : "Débito geral (início)"}</small><strong>${fmtMoeda(saldoAntes)}</strong></div>
      <div class="kpi"><small>Entradas no período</small><strong>${fmtMoeda(tE)}</strong></div>
      <div class="kpi"><small>Recebido no período</small><strong style="color:var(--verde)">${fmtMoeda(tR)}</strong></div>
      <div class="kpi ${saldoAtual > 0.005 ? "pend" : "cred"}"><small>${saldoAtual > 0.005 ? "Saldo devedor atual" : saldoAtual < -0.005 ? "Crédito a favor" : "Saldo atual"}</small><strong>${fmtMoeda(Math.abs(saldoAtual))}</strong></div>
    </div>
    <button class="btn btn-secundario btn-bloco" id="ext-pdf" style="margin-bottom:14px" ${linhas.length ? "" : "disabled"}>📄 Exportar PDF do período</button>
    ${!todas.length ? `<p class="vazio-msg">Nenhum lançamento para este imóvel.</p>` : !linhas.length ? `<p class="vazio-msg">Nenhum lançamento no período escolhido.</p>` : `
    <div class="lista so-celular-lista">${linhas.slice().reverse().map((x) => `
      <button class="linha-lista" data-pag="${x.id}">
        <div class="ll-esq"><div class="ll-titulo">${esc(x.referente || "—")}</div>
          <div class="ll-meta">${fmtData(x.dt_lcto)}${x.dt_vcto ? ` · vcto ${fmtData(x.dt_vcto)}` : ""}</div>
          ${x.observacao && x.observacao.trim() ? `<div class="ll-obs">${esc(x.observacao)}</div>` : ""}</div>
        <div class="ll-dir">${x.valor_lcto ? `<span class="v-ent">+ ${fmtMoeda(x.valor_lcto)}</span>` : ""}${x.valor_pago ? `<span class="v-rec">− ${fmtMoeda(x.valor_pago)}</span>` : ""}
          <small>saldo <b class="${corSaldo(x.acum)}">${fmtMoeda(x.acum)}</b></small></div>
      </button>`).join("")}</div>
    <p class="dica so-celular-lista">Mais recentes primeiro. Toque num lançamento para corrigir ou excluir.</p>
    <div class="tabela-wrap"><table class="tabela">
      <thead><tr><th>Descrição</th><th class="centro">Dt Vcto</th><th class="num">Valor Entrada</th><th class="num">Valor Recebido</th><th class="num">Saldo Acum.</th><th>Observação</th></tr></thead>
      <tbody>${linhas.map((x) => `<tr data-pag="${x.id}" title="Lançado em ${fmtData(x.dt_lcto)} — clique para corrigir ou excluir">
        <td>${esc(x.referente || "—")}</td><td class="centro">${fmtData(x.dt_vcto) || "—"}</td>
        <td class="num">${x.valor_lcto ? fmtMoeda(x.valor_lcto) : "—"}</td><td class="num v-rec">${x.valor_pago ? fmtMoeda(x.valor_pago) : "—"}</td>
        <td class="num ${corSaldo(x.acum)}">${fmtMoeda(x.acum)}</td><td>${esc(x.observacao || "")}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="2">Total do período</td><td class="num">${fmtMoeda(tE)}</td><td class="num">${fmtMoeda(tR)}</td><td class="num">${fmtMoeda(linhas[linhas.length - 1].acum)}</td><td></td></tr></tfoot>
    </table></div>
    <p class="dica tabela-dica">Clique numa linha para corrigir ou excluir o lançamento.</p>`}`;
  $("#extrato-conteudo").querySelectorAll("[data-pag]").forEach((b) => (b.onclick = () => abrirLancamento(Number(b.dataset.pag))));
  $("#ext-pdf").onclick = () => pdfExtrato(ext.calc);
};
$("#ext-imovel").addEventListener("click", () => escolherImovel((id) => { ext.loja = id; RENDER.extrato(); }));
$("#ext-atalhos").addEventListener("click", (e) => { const b = e.target.closest("[data-per]"); if (b) { ext.per = b.dataset.per; RENDER.extrato(); } });
$("#ext-de").addEventListener("change", (e) => { ext.de = e.target.value; ext.per = ""; RENDER.extrato(); });
$("#ext-ate").addEventListener("change", (e) => { ext.ate = e.target.value; ext.per = ""; RENDER.extrato(); });

// ============================================================
// PENDÊNCIAS
// ============================================================
function dadosPendencias() {
  const lista = dados.lojas.map((l) => {
    const saldo = saldoLoja(l.loja), ult = ultimoRecebimento(l.loja);
    return { l, saldo, ult, meses: num(l.aluguel_atual) > 0 ? saldo / num(l.aluguel_atual) : 0 };
  });
  return {
    devendo: lista.filter((x) => x.saldo > 0.005).sort((a, b) => b.saldo - a.saldo),
    credito: lista.filter((x) => x.saldo < -0.005).sort((a, b) => a.saldo - b.saldo),
    emDia: lista.filter((x) => Math.abs(x.saldo) <= 0.005),
  };
}
RENDER.pendencias = function () {
  const pd = dadosPendencias();
  const total = arred(pd.devendo.reduce((s, x) => s + x.saldo, 0));
  const cartao = (x, cred) => `
    <div class="pend-cartao ${cred ? "credito" : ""}">
      <div class="pend-topo"><span class="pend-nome">${esc(nomeLoja(x.l))}</span><span class="pend-valor">${fmtMoeda(Math.abs(x.saldo))}</span></div>
      <div class="pend-meta">${cred ? "Crédito a favor do inquilino" :
        `Aluguel ${fmtMoeda(x.l.aluguel_atual)}${x.meses >= 0.95 ? ` · ≈ ${x.meses.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} aluguel(is) em aberto` : ""}`}<br>
        Último recebimento: ${x.ult ? `<b>${fmtMoeda(x.ult.valor_pago)}</b> em ${fmtData(x.ult.dt_lcto)}` : "nenhum registrado"}</div>
      <div class="pend-acoes">
        <button class="btn btn-secundario" data-ver="${x.l.loja}">📄 Ver extrato</button>
        <button class="btn btn-primario" data-lancar="${x.l.loja}">🧾 Lançar</button>
      </div>
    </div>`;
  $("#pendencias-conteudo").innerHTML = `
    <div class="kpis">
      <div class="kpi destaque" style="background:linear-gradient(135deg,#B3261E 0%,#7F1A15 100%)"><small>Total em aberto</small><strong>${fmtMoeda(total)}</strong></div>
      <div class="kpi"><small>Imóveis devendo</small><strong>${pd.devendo.length}</strong></div>
      <div class="kpi"><small>Em dia</small><strong>${pd.emDia.length}</strong></div>
      <div class="kpi cred"><small>Com crédito</small><strong>${pd.credito.length}</strong></div>
    </div>
    <button class="btn btn-secundario btn-bloco" id="pend-pdf" style="margin-bottom:14px">📄 Exportar PDF das pendências</button>
    ${pd.devendo.length ? `<div class="pend-grade">${pd.devendo.map((x) => cartao(x, false)).join("")}</div>`
                        : `<div class="aviso info" style="border-left-color:var(--verde);background:#E5F4EE">✅ Nenhum imóvel com pendência. Tudo em dia!</div>`}
    ${pd.credito.length ? `<h2 class="titulo-secao">Créditos a favor</h2><div class="pend-grade">${pd.credito.map((x) => cartao(x, true)).join("")}</div>` : ""}`;
  const c = $("#pendencias-conteudo");
  c.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => abrirExtratoDe(Number(b.dataset.ver))));
  c.querySelectorAll("[data-lancar]").forEach((b) => (b.onclick = () => { lc.loja = Number(b.dataset.lancar); irPara("lancar"); }));
  $("#pend-pdf").onclick = () => pdfPendencias(pd);
};

// ============================================================
// REAJUSTES
// ============================================================
const rj = { loja: null, indice: "" };
RENDER.reajustes = function () {
  if (!rj.loja || !lojaPorId(rj.loja)) rj.loja = null;
  const l = rj.loja ? lojaPorId(rj.loja) : null;
  const indicesLoja = l ? String(l.indice_reajuste || "").split(/[,;]/).map((s) => s.trim()).filter((s) => INDICES.includes(s)) : [];
  const opcoes = indicesLoja.length ? indicesLoja : INDICES;
  if (!opcoes.includes(rj.indice)) rj.indice = opcoes[0];
  const hist = dados.reajustes;
  $("#reajustes-conteudo").innerHTML = `
    <div class="cartao">
      <button class="seletor" id="rj-imovel"><span class="seletor-rotulo">Imóvel</span>
        <span class="seletor-valor ${l ? "" : "vazio"}">${l ? esc(nomeLoja(l)) : "Escolha..."}</span><span class="seta">›</span></button>
      ${l ? `
      <div class="linha-2">
        <label class="campo"><span>Data do reajuste</span><input id="rj-data" type="date" value="${l.proximo_reajuste && l.proximo_reajuste <= hojeISO() ? l.proximo_reajuste : hojeISO()}"></label>
        <label class="campo"><span>Reajuste (%)</span><input id="rj-perc" type="text" class="valor" inputmode="decimal" placeholder="0,00" autocomplete="off"></label>
      </div>
      <div class="campo"><span>Índice ${indicesLoja.length ? "(do contrato)" : ""}</span>
        <div class="chips" id="rj-indices" style="margin-bottom:0">${opcoes.map((i) => `<button data-ind="${i}" class="${i === rj.indice ? "sel" : ""}">${i}</button>`).join("")}</div></div>
      <div class="total-linha"><span>Atual ${fmtMoeda(l.aluguel_atual)} →</span><strong id="rj-novo">${fmtMoeda(l.aluguel_atual)}</strong></div>
      <label class="check-linha"><input type="checkbox" id="rj-prox" checked> <span>Passar o próximo reajuste para <b id="rj-prox-data"></b></span></label>
      <button class="btn btn-primario btn-bloco" id="rj-aplicar">Aplicar reajuste</button>` : `<p class="dica" style="margin:0">Escolha o imóvel para aplicar o reajuste.</p>`}
    </div>
    <h2 class="titulo-secao">Histórico</h2>
    ${hist.length ? `<div class="lista">${hist.map((r) => `
      <button class="linha-lista" data-rj="${r.id}">
        <div class="ll-esq"><div class="ll-titulo">${esc(nomeLoja(lojaPorId(r.loja)) || `Loja ${r.loja}`)}</div>
          <div class="ll-meta">${fmtData(r.data)} · ${esc(r.indice)} ${num(r.percentual).toLocaleString("pt-BR")}%${r.lancado_por ? ` · ${esc(r.lancado_por)}` : ""}</div></div>
        <div class="ll-dir"><small>${fmtMoeda(r.valor_anterior)} →</small><span class="v-ent">${fmtMoeda(r.valor_novo)}</span></div>
      </button>`).join("")}</div>` : `<p class="vazio-msg">Nenhum reajuste registrado.</p>`}`;
  const c = $("#reajustes-conteudo");
  c.querySelector("#rj-imovel").onclick = () => escolherImovel((id) => { rj.loja = id; RENDER.reajustes(); }, { comVagos: false });
  c.querySelectorAll("[data-rj]").forEach((b) => (b.onclick = () => abrirReajuste(Number(b.dataset.rj))));
  if (!l) return;
  const atualizar = () => {
    const perc = lerValor(c.querySelector("#rj-perc").value);
    c.querySelector("#rj-novo").textContent = fmtMoeda(arred(num(l.aluguel_atual) * (1 + perc / 100)));
    c.querySelector("#rj-prox-data").textContent = fmtData(maisMeses(c.querySelector("#rj-data").value || hojeISO(), 12));
  };
  c.querySelector("#rj-perc").addEventListener("input", atualizar);
  c.querySelector("#rj-data").addEventListener("change", atualizar);
  c.querySelector("#rj-indices").onclick = (e) => { const b = e.target.closest("[data-ind]"); if (!b) return; rj.indice = b.dataset.ind;
    c.querySelectorAll("#rj-indices button").forEach((x) => x.classList.toggle("sel", x === b)); };
  atualizar();
  c.querySelector("#rj-aplicar").onclick = async (e) => {
    const perc = lerValor(c.querySelector("#rj-perc").value);
    if (!perc) return toast("Informe o percentual do reajuste.", "erro");
    if (!confirmarToque(e.currentTarget, `Confirmar: ${fmtMoeda(l.aluguel_atual)} → ${c.querySelector("#rj-novo").textContent}`)) return;
    const data = c.querySelector("#rj-data").value || hojeISO();
    carregando(true);
    try {
      const r = await comToken("alug_reajuste", { p_loja: l.loja, p_data: data, p_indice: rj.indice, p_percentual: perc,
        p_proximo_reajuste: c.querySelector("#rj-prox").checked ? maisMeses(data, 12) : null });
      await carregarDados(); RENDER.reajustes();
      toast(`Reajuste aplicado: ${fmtMoeda(r.anterior)} → ${fmtMoeda(r.novo)}.`, "ok");
    } catch (er) { toast(er.message, "erro"); }
    finally { carregando(false); }
  };
};
function abrirReajuste(id) {
  const r = dados.reajustes.find((x) => x.id === id); if (!r) return;
  abrirGaveta(`
    <h3>Reajuste</h3>
    <ul class="info-lista">
      <li><span>Imóvel</span><strong>${esc(nomeLoja(lojaPorId(r.loja)) || r.loja)}</strong></li>
      <li><span>Data</span><strong>${fmtData(r.data)}</strong></li>
      <li><span>Índice</span><strong>${esc(r.indice)} ${num(r.percentual).toLocaleString("pt-BR")}%</strong></li>
      <li><span>Valor</span><strong>${fmtMoeda(r.valor_anterior)} → ${fmtMoeda(r.valor_novo)}</strong></li>
    </ul>
    <div class="aviso-perigo">Excluir tira só o registro do histórico. O aluguel atual do imóvel <b>não</b> volta ao valor anterior — se precisar, ajuste em Imóveis.</div>
    <div class="acoes">
      <button class="btn btn-secundario" id="rx-voltar">Voltar</button>
      <button class="btn btn-perigo" id="rx-excluir">🗑 Excluir do histórico</button>
    </div>`, (g) => {
      g.querySelector("#rx-voltar").onclick = () => fecharGaveta();
      g.querySelector("#rx-excluir").onclick = async (e) => {
        if (!confirmarToque(e.currentTarget)) return;
        carregando(true);
        try { await comToken("alug_excluir_reajuste", { p_id: id }); await carregarDados(); fecharGaveta(); RENDER.reajustes(); toast("Reajuste excluído do histórico.", "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
    });
}

// ============================================================
// IMÓVEIS
// ============================================================
RENDER.imoveis = function () {
  const admin = dados.perfil === "admin";
  $("#imoveis-conteudo").innerHTML = `
    <button class="btn btn-primario btn-bloco" id="im-novo" style="margin-bottom:14px">➕ Cadastrar novo imóvel</button>
    <div class="lista">${dados.lojas.map((l) => `
      <button class="linha-lista" data-im="${l.loja}">
        <div class="ll-esq"><div class="ll-titulo">${esc(nomeLoja(l))}</div>
          <div class="ll-meta">Vence dia ${l.dia_vcto}${l.dia_pgto ? ` · paga dia ${l.dia_pgto}` : ""}${l.vencimento_contrato ? ` · contrato até ${fmtData(l.vencimento_contrato)}` : ""}${l.indice_reajuste ? ` · ${esc(l.indice_reajuste)}` : ""}</div>
          ${l.observacao && l.observacao.trim() ? `<div class="ll-obs">${esc(l.observacao)}</div>` : ""}</div>
        <div class="ll-dir"><span class="v-ent">${fmtMoeda(l.aluguel_atual)}</span><small>editar ›</small></div>
      </button>`).join("") || `<p class="vazio-msg">Nenhum imóvel cadastrado.</p>`}</div>
    ${admin ? `
    <h2 class="titulo-secao">Administração</h2>
    <div class="cartao">
      <strong>🧹 Limpeza geral</strong>
      <p class="dica">Apaga <b>todos</b> os lançamentos (entradas, recebidos e o histórico do Extrato) de <b>todos</b> os imóveis. Os imóveis cadastrados continuam. Não pode ser desfeito.</p>
      <button class="btn btn-perigo btn-bloco" id="im-limpar">Apagar todos os lançamentos...</button>
    </div>` : ""}`;
  const c = $("#imoveis-conteudo");
  c.querySelector("#im-novo").onclick = () => abrirImovel(null);
  c.querySelectorAll("[data-im]").forEach((b) => (b.onclick = () => abrirImovel(Number(b.dataset.im))));
  c.querySelector("#im-limpar")?.addEventListener("click", abrirLimpeza);
};

function abrirImovel(id) {
  const novo = id === null;
  const l = novo ? { responsavel: "", aluguel_atual: 0, dia_vcto: 1, dia_pgto: null, assinatura_contrato: "", vencimento_contrato: "",
                     proximo_reajuste: "", indice_reajuste: "", debito_geral: 0, caucao: 0, observacao: "" } : lojaPorId(id);
  const idx = String(l.indice_reajuste || "").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const proximo = novo ? Math.max(0, ...dados.lojas.map((x) => x.loja)) + 1 : l.loja;
  abrirGaveta(`
    <h3>${novo ? `Novo imóvel (Loja ${proximo})` : `Loja ${l.loja}`}</h3>
    <label class="campo"><span>Inquilino / responsável</span><input id="im-resp" type="text" value="${esc(l.responsavel)}" autocomplete="off"></label>
    <div class="linha-2">
      <label class="campo"><span>Aluguel atual (R$)</span><input id="im-aluguel" type="text" class="valor" inputmode="decimal" value="${fmtNum(l.aluguel_atual)}"></label>
      <label class="campo"><span>Caução (R$)</span><input id="im-caucao" type="text" class="valor" inputmode="decimal" value="${fmtNum(l.caucao)}"></label>
    </div>
    <div class="linha-2">
      <label class="campo"><span>Dia do vencimento</span><input id="im-diav" type="number" inputmode="numeric" min="1" max="31" value="${l.dia_vcto || 1}"></label>
      <label class="campo"><span>Dia que costuma pagar</span><input id="im-diap" type="number" inputmode="numeric" min="0" max="31" value="${l.dia_pgto || ""}" placeholder="—"></label>
    </div>
    <div class="linha-2">
      <label class="campo"><span>Início do contrato</span><input id="im-ini" type="date" data-limpavel="1" value="${l.assinatura_contrato || ""}"></label>
      <label class="campo"><span>Vencimento do contrato</span><input id="im-venc" type="date" data-limpavel="1" value="${l.vencimento_contrato || ""}"></label>
    </div>
    <label class="campo"><span>Próximo reajuste</span><input id="im-prox" type="date" data-limpavel="1" value="${l.proximo_reajuste || ""}"></label>
    <div class="campo"><span>Índice de reajuste (até 2)</span>
      <div class="chips" id="im-indices" style="margin-bottom:0">${INDICES.map((i) => `<button data-ind="${i}" class="${idx.includes(i) ? "sel" : ""}">${i}</button>`).join("")}</div></div>
    <label class="campo"><span>Débito geral (R$) — ponto de partida do extrato</span><input id="im-debito" type="text" class="valor" inputmode="decimal" value="${fmtNum(l.debito_geral)}"></label>
    <p class="dica" style="margin-top:-6px">Positivo = devendo · negativo (ex.: -100,00) = crédito.</p>
    <label class="campo"><span>Observação</span><textarea id="im-obs" rows="2">${esc(l.observacao)}</textarea></label>
    <div class="acoes">
      <button class="btn btn-secundario" id="im-voltar">Voltar</button>
      <button class="btn btn-primario" id="im-salvar">💾 ${novo ? "Cadastrar" : "Salvar"}</button>
    </div>
    ${!novo && dados.perfil === "admin" ? `<button class="btn btn-texto btn-bloco" id="im-excluir" style="color:var(--vermelho)">Excluir imóvel</button>` : ""}`, (g) => {
      const sel = new Set(idx);
      g.querySelector("#im-indices").onclick = (e) => {
        const b = e.target.closest("[data-ind]"); if (!b) return;
        const i = b.dataset.ind;
        if (sel.has(i)) sel.delete(i); else { if (sel.size >= 2) return toast("No máximo 2 índices.", "erro"); sel.add(i); }
        b.classList.toggle("sel", sel.has(i));
      };
      g.querySelector("#im-voltar").onclick = () => fecharGaveta();
      g.querySelector("#im-salvar").onclick = async () => {
        const v = (s) => g.querySelector(s).value;
        if (!v("#im-resp").trim()) return toast("Informe o inquilino / responsável.", "erro");
        const p = {
          loja: novo ? "" : l.loja, responsavel: v("#im-resp"), aluguel_atual: arred(lerValor(v("#im-aluguel"))),
          caucao: arred(lerValor(v("#im-caucao"))), dia_vcto: v("#im-diav"), dia_pgto: v("#im-diap"),
          assinatura_contrato: v("#im-ini"), vencimento_contrato: v("#im-venc"), proximo_reajuste: v("#im-prox"),
          indice_reajuste: INDICES.filter((i) => sel.has(i)).join(", "), debito_geral: arred(lerValor(v("#im-debito"))), observacao: v("#im-obs"),
        };
        carregando(true);
        try { const n = await comToken("alug_salvar_loja", { p_dados: p }); await carregarDados(); fecharGaveta(); RENDER.imoveis(); toast(novo ? `Loja ${n} cadastrada.` : "Imóvel atualizado.", "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
      g.querySelector("#im-excluir")?.addEventListener("click", async (e) => {
        if (!confirmarToque(e.currentTarget, "Toque de novo: o imóvel some do cadastro")) return;
        carregando(true);
        try { await comToken("alug_excluir_loja", { p_loja: l.loja }); await carregarDados(); fecharGaveta(); RENDER.imoveis(); toast("Imóvel excluído.", "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      });
    });
}

function abrirLimpeza() {
  abrirGaveta(`
    <h3>🧹 Limpeza geral</h3>
    <div class="aviso-perigo">Isso apaga <b>todos os ${dados.pagamentos.length} lançamentos</b> de todos os imóveis. Os imóveis cadastrados continuam. <b>Não pode ser desfeito.</b></div>
    <label class="campo"><span>Para confirmar, digite LIMPAR</span><input id="lp-txt" type="text" autocomplete="off" autocapitalize="characters"></label>
    <div class="acoes">
      <button class="btn btn-secundario" id="lp-voltar">Voltar</button>
      <button class="btn btn-perigo" id="lp-ok" disabled>Apagar tudo</button>
    </div>`, (g) => {
      const txt = g.querySelector("#lp-txt"), ok = g.querySelector("#lp-ok");
      txt.oninput = () => (ok.disabled = txt.value !== "LIMPAR");
      g.querySelector("#lp-voltar").onclick = () => fecharGaveta();
      ok.onclick = async () => {
        carregando(true);
        try { const n = await comToken("alug_limpar_pagamentos", { p_confirma: txt.value }); await carregarDados(); fecharGaveta(); RENDER.imoveis(); toast(`${n} lançamento(s) apagado(s). Imóveis mantidos.`, "ok"); }
        catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
    });
}

// ============================================================
// USUÁRIOS (só administrador)
// ============================================================
RENDER.usuarios = async function () {
  const c = $("#usuarios-conteudo");
  c.innerHTML = `<p class="vazio-msg">Carregando...</p>`;
  let lista = [];
  try { lista = await comToken("alug_usuarios_lista"); } catch (e) { c.innerHTML = `<p class="vazio-msg">${esc(e.message)}</p>`; return; }
  c.innerHTML = `
    <button class="btn btn-primario btn-bloco" id="us-novo" style="margin-bottom:14px">➕ Novo usuário</button>
    <div class="lista">${lista.map((u, i) => `
      <button class="linha-lista" data-us="${i}">
        <div class="ll-esq"><div class="ll-titulo">${esc(u.nome)}</div><div class="ll-meta">${u.perfil === "admin" ? "Administrador" : "Usuário"}</div></div>
        <div class="ll-dir"><span class="etiqueta ${u.ativo ? "em-dia" : "vaga"}">${u.ativo ? "Ativo" : "Inativo"}</span></div>
      </button>`).join("")}</div>
    <p class="dica">Usuário: lança, corrige, vê extrato/pendências, reajusta e edita imóveis. Administrador: tudo isso + usuários, excluir imóvel e limpeza geral.</p>`;
  c.querySelector("#us-novo").onclick = () => abrirUsuario(null);
  c.querySelectorAll("[data-us]").forEach((b) => (b.onclick = () => abrirUsuario(lista[Number(b.dataset.us)])));
};
function abrirUsuario(u) {
  const novo = !u;
  u = u || { id: null, nome: "", perfil: "usuario", ativo: true };
  abrirGaveta(`
    <h3>${novo ? "Novo usuário" : esc(u.nome)}</h3>
    <label class="campo"><span>Nome (aparece na tela de login)</span><input id="us-nome" type="text" value="${esc(u.nome)}" autocomplete="off"></label>
    <div class="segmentos" id="us-perfil">
      <button data-p="usuario" class="${u.perfil === "usuario" ? "sel" : ""}">Usuário</button>
      <button data-p="admin" class="${u.perfil === "admin" ? "sel" : ""}">Administrador</button>
    </div>
    <label class="campo"><span>${novo ? "Senha (mínimo 6 caracteres)" : "Nova senha (deixe em branco para manter)"}</span>
      <input id="us-senha" type="text" class="senha" autocomplete="off" data-lpignore="true" data-form-type="other"></label>
    ${novo ? "" : `<label class="chave">Ativo <input type="checkbox" id="us-ativo" ${u.ativo ? "checked" : ""}></label>`}
    <div class="acoes">
      <button class="btn btn-secundario" id="us-voltar">Voltar</button>
      <button class="btn btn-primario" id="us-salvar">💾 Salvar</button>
    </div>`, (g) => {
      let perfil = u.perfil;
      g.querySelector("#us-perfil").onclick = (e) => { const b = e.target.closest("[data-p]"); if (!b) return; perfil = b.dataset.p;
        g.querySelectorAll("#us-perfil button").forEach((x) => x.classList.toggle("sel", x === b)); };
      g.querySelector("#us-voltar").onclick = () => fecharGaveta();
      g.querySelector("#us-salvar").onclick = async () => {
        carregando(true);
        try {
          await comToken("alug_salvar_usuario", { p_id: u.id, p_nome: g.querySelector("#us-nome").value, p_perfil: perfil,
            p_ativo: novo ? true : g.querySelector("#us-ativo").checked, p_senha: g.querySelector("#us-senha").value || null });
          fecharGaveta(); RENDER.usuarios(); toast("Usuário salvo.", "ok");
        } catch (er) { toast(er.message, "erro"); }
        finally { carregando(false); }
      };
    });
}
