// ============================================================
// Gestão de Aluguéis — núcleo do app
// Conversa com o Supabase só pelas funções alug_* (ver ../sql/).
// Telas em telas.js, PDFs em pdf.js.
// ============================================================
"use strict";

const { SUPABASE_URL, SUPABASE_KEY, VERSAO } = window.CONFIG;
const $ = (sel) => document.querySelector(sel);
const CHAVE_SESSAO = "alugueis_sessao";
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho",
               "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const INDICES = ["IGP-M", "IGP-DI", "IPCA", "INCC-DI"];

// ---------------- estado ----------------
let sessao = lerSessao();   // { token, usuario, perfil }
let dados = null;           // { usuario, perfil, hoje, lojas, pagamentos, reajustes }
let pagina = "painel";

// ============================================================
// Utilidades
// ============================================================
function lerSessao() {
  try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || sessionStorage.getItem(CHAVE_SESSAO)) || null; }
  catch { return null; }
}
function gravarSessao(s, manter = true) {
  try {
    localStorage.removeItem(CHAVE_SESSAO); sessionStorage.removeItem(CHAVE_SESSAO);
    if (s) (manter ? localStorage : sessionStorage).setItem(CHAVE_SESSAO, JSON.stringify(s));
  } catch {}
}
function idAparelho() {
  try {
    let id = localStorage.getItem("alugueis_aparelho");
    if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); localStorage.setItem("alugueis_aparelho", id); }
    return id;
  } catch { return ""; }
}
const num = (v) => { const n = Number(v); return isNaN(n) ? 0 : n; };
const arred = (v) => Math.round(num(v) * 100) / 100 || 0;   // || 0 evita o "-R$ 0,00"
const fmtMoeda = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtNum = (v) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtData = (iso) => { if (!iso) return ""; const [a, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}/${a}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const doisDig = (n) => String(n).padStart(2, "0");
function hojeISO() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); }
function isoDe(ano, mes, dia) { return `${ano}-${doisDig(mes)}-${doisDig(dia)}`; }
function ultimoDia(ano, mes) { return new Date(ano, mes, 0).getDate(); }
function somaMeses(ano, mes, n) { const i = ano * 12 + (mes - 1) + n; return [Math.floor(i / 12), (i % 12) + 1]; }
function diasEntre(isoA, isoB) { return Math.round((Date.parse(isoB) - Date.parse(isoA)) / 86400000); }
function maisMeses(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  const [a2, m2] = somaMeses(a, m, n);
  return isoDe(a2, m2, Math.min(d, ultimoDia(a2, m2)));
}
// aceita "1.171,05", "1171.05", "R$ 1.171,05"
function lerValor(txt) {
  let s = String(txt ?? "").replace(/[^\d,.-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

let toastTimer;
function toast(msg, tipo = "") {
  const t = $("#toast");
  t.className = "toast " + tipo;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), tipo === "erro" ? 4500 : 2800);
}
function carregando(on) { $("#carregando").hidden = !on; }

// ============================================================
// Supabase: chamada de função (RPC)
// ============================================================
async function rpc(fn, args = {}) {
  let resp;
  try {
    resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch {
    throw new Error("Sem conexão com a internet. Tente de novo.");
  }
  const texto = await resp.text();
  let corpo = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = texto; }
  if (!resp.ok) {
    const msg = (corpo && (corpo.message || corpo.hint)) || `Erro ${resp.status}`;
    if (String(msg).includes("SESSAO_INVALIDA")) {
      sair(true);
      throw new Error("Sua sessão expirou. Entre de novo.");
    }
    throw new Error(msg);
  }
  return corpo;
}
const comToken = (fn, args = {}) => rpc(fn, { p_token: sessao.token, ...args });

// ============================================================
// Login
// ============================================================
async function mostrarLogin() {
  $("#app").hidden = true;
  $("#tela-login").hidden = false;
  $("#versao-login").textContent = `versão ${VERSAO}`;
  const sel = $("#login-usuario");
  let ultimo = "";
  try { ultimo = localStorage.getItem("alugueis_ultimo_usuario") || ""; } catch {}
  try {
    const nomes = await rpc("alug_usuarios_login");
    sel.innerHTML = `<option value="">Escolha seu nome...</option>` +
      nomes.map((n) => `<option value="${esc(n)}"${n === ultimo ? " selected" : ""}>${esc(n)}</option>`).join("");
    mostrarErroLogin("");
  } catch {
    sel.innerHTML = `<option value="">Não carregou a lista</option>`;
    mostrarErroLogin("Não consegui carregar os usuários. Verifique a internet e recarregue a página.");
  }
  (sel.value ? $("#login-senha") : sel).focus();
}
function mostrarErroLogin(msg) { const p = $("#login-erro"); p.textContent = msg; p.hidden = !msg; }

async function entrar() {
  const nome = $("#login-usuario").value.trim();
  const senha = $("#login-senha").value;
  if (!nome) return mostrarErroLogin("Escolha o seu nome na lista.");
  if (!senha) return mostrarErroLogin("Digite a senha.");
  mostrarErroLogin("");
  $("#btn-entrar").disabled = true;
  try {
    const r = await rpc("alug_login", { p_nome: nome, p_senha: senha, p_aparelho: idAparelho() });
    if (r.erro) return mostrarErroLogin(r.erro);
    sessao = { token: r.token, usuario: r.usuario, perfil: r.perfil };
    gravarSessao(sessao, $("#login-manter").checked);
    try { localStorage.setItem("alugueis_ultimo_usuario", r.usuario); } catch {}
    $("#login-senha").value = "";
    await iniciarApp();
  } catch (e) {
    mostrarErroLogin(e.message);
  } finally {
    $("#btn-entrar").disabled = false;
  }
}

function sair(silencioso = false) {
  if (sessao && !silencioso) rpc("alug_logout", { p_token: sessao.token }).catch(() => {});
  sessao = null;
  gravarSessao(null);
  dados = null;
  fecharGaveta();
  mostrarLogin();
}

// ============================================================
// Início e dados
// ============================================================
async function carregarDados() {
  dados = await comToken("alug_dados");
  dados.lojas.forEach((l) => { l.loja = Number(l.loja); });
  dados.pagamentos.forEach((p) => { p.loja = Number(p.loja); p.valor_lcto = num(p.valor_lcto); p.valor_pago = num(p.valor_pago); });
  atualizarBadge();
}
async function recarregar(msg) {
  carregando(true);
  try { await carregarDados(); if (msg) toast(msg, "ok"); }
  catch (e) { toast(e.message, "erro"); }
  finally { carregando(false); }
  irPara(pagina, { manterRolagem: true });
}

async function iniciarApp() {
  carregando(true);
  try { await carregarDados(); }
  catch (e) { carregando(false); if (sessao) { toast(e.message, "erro"); mostrarLogin(); } return; }
  carregando(false);
  $("#tela-login").hidden = true;
  $("#app").hidden = false;
  const admin = dados.perfil === "admin";
  $("#topo-usuario").textContent = admin && dados.usuario !== "Administrador" ? `${dados.usuario} · administrador` : dados.usuario;
  $("#mais-usuario").textContent = `Conectado como ${dados.usuario}`;
  $("#versao-app").textContent = `versão ${VERSAO}`;
  document.querySelectorAll(".so-admin").forEach((el) => (el.hidden = !admin));
  irPara(pagina);
}

// ---------- cálculos ----------
const lojaPorId = (id) => dados.lojas.find((l) => l.loja === Number(id));
const nomeLoja = (l) => (l ? `${l.loja} — ${l.responsavel || "(sem inquilino)"}` : "");
const pagamentosDa = (id) => dados.pagamentos.filter((p) => p.loja === Number(id));
// Saldo = Débito Geral + Σ entradas − Σ recebido. Positivo = devendo.
// Com "antesDe", só conta lançamentos com data anterior a ela.
function saldoLoja(id, antesDe = null) {
  const l = lojaPorId(id);
  let s = num(l?.debito_geral);
  for (const p of pagamentosDa(id)) {
    if (antesDe && p.dt_lcto >= antesDe) continue;
    s += p.valor_lcto - p.valor_pago;
  }
  return arred(s);
}
function situacao(l, saldo) {
  if (!String(l.responsavel || "").trim() || /vag[ao]/i.test(l.responsavel) && !num(l.aluguel_atual)) return { cls: "vaga", txt: "Vago" };
  if (saldo > 0.005) return { cls: "aberto", txt: "Em aberto" };
  if (saldo < -0.005) return { cls: "credito", txt: "Crédito" };
  return { cls: "em-dia", txt: "Em dia" };
}
function ultimoRecebimento(id) {
  const recs = pagamentosDa(id).filter((p) => p.valor_pago > 0);
  return recs.length ? recs[recs.length - 1] : null;
}
function atualizarBadge() {
  const n = dados.lojas.filter((l) => saldoLoja(l.loja) > 0.005).length;
  const b = $("#badge-pend");
  b.textContent = n; b.hidden = n === 0;
}

// ============================================================
// Navegação
// ============================================================
const TITULOS = {
  painel: "Painel", lancar: "Demonstrativo mensal", extrato: "Extrato por imóvel", pendencias: "Pendências",
  mais: "Mais opções", reajustes: "Reajustes", imoveis: "Imóveis", usuarios: "Usuários",
};
const SUB_MAIS = ["reajustes", "imoveis", "usuarios"];
const RENDER = {};   // preenchido em telas.js

function irPara(pg, { manterRolagem = false } = {}) {
  if (pg === "usuarios" && dados.perfil !== "admin") pg = "painel";
  pagina = pg;
  for (const p of Object.keys(TITULOS)) $(`#pg-${p}`).hidden = p !== pg;
  const sub = SUB_MAIS.includes(pg);
  document.querySelectorAll(".aba[data-pg]").forEach((b) =>
    b.classList.toggle("ativa", b.dataset.pg === pg || (sub && b.dataset.pg === "mais")));
  $("#topo-titulo").textContent = TITULOS[pg];
  $("#btn-voltar").hidden = !sub;
  $("#topo-logo").hidden = sub && innerWidth < 1024;
  if (!manterRolagem) window.scrollTo({ top: 0 });
  // celular: entrar numa tela do "Mais" cria um passo no histórico, para o "voltar" do Android voltar ao menu
  if (sub && innerWidth < 1024 && !(history.state && history.state.sub)) history.pushState({ sub: true }, "");
  if (RENDER[pg]) RENDER[pg]();
}

// ============================================================
// Gaveta (bottom sheet no celular, janela no computador) —
// com suporte ao botão "voltar" do Android
// ============================================================
let gavetaAberta = false;
function abrirGaveta(html, aoAbrir) {
  $("#gaveta-conteudo").innerHTML = html;
  $("#veu").hidden = false;
  $("#gaveta").hidden = false;
  $("#gaveta").scrollTop = 0;
  if (!gavetaAberta) history.pushState({ gaveta: true }, "");
  gavetaAberta = true;
  const g = $("#gaveta");
  // no celular, o campo que está sendo preenchido sobe para o meio da tela
  g.querySelectorAll("input, textarea").forEach((el) =>
    el.addEventListener("focus", () => setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 250)));
  if (aoAbrir) aoAbrir(g);
}
function fecharGaveta(viaVoltar = false) {
  if (!gavetaAberta) return;
  gavetaAberta = false;
  $("#veu").hidden = true;
  $("#gaveta").hidden = true;
  $("#gaveta-conteudo").innerHTML = "";
  if (!viaVoltar) { ignorarPop = true; history.back(); }
}
let ignorarPop = false;   // o history.back() feito ao fechar a gaveta não é um "voltar" de tela
window.addEventListener("popstate", () => {
  if (ignorarPop) { ignorarPop = false; return; }
  if (gavetaAberta) fecharGaveta(true);
  else if (SUB_MAIS.includes(pagina) && innerWidth < 1024) irPara("mais");
});

// confirmação de 2 toques num botão (evita excluir sem querer)
function confirmarToque(btn, textoConfirma = "Toque de novo para confirmar") {
  if (btn.dataset.confirmar === "1") { btn.dataset.confirmar = ""; return true; }
  const orig = btn.textContent;
  btn.dataset.confirmar = "1"; btn.textContent = textoConfirma;
  setTimeout(() => { if (btn.isConnected) { btn.dataset.confirmar = ""; btn.textContent = orig; } }, 3500);
  return false;
}

// escolher imóvel (gaveta com o saldo de cada um)
function escolherImovel(aoEscolher, { comVagos = true } = {}) {
  const lojas = dados.lojas.filter((l) => comVagos || String(l.responsavel || "").trim());
  abrirGaveta(`
    <h3>Escolha o imóvel</h3>
    <div class="lista-escolha">
      ${lojas.map((l) => {
        const s = saldoLoja(l.loja), st = situacao(l, s);
        return `<button class="opcao" data-loja="${l.loja}">
          <span>${esc(nomeLoja(l))}<small>Aluguel ${fmtMoeda(l.aluguel_atual)} · vence dia ${l.dia_vcto}</small></span>
          <span class="etiqueta ${st.cls}">${st.cls === "aberto" ? fmtMoeda(s) : st.txt}</span>
        </button>`;
      }).join("") || `<p class="vazio-msg">Nenhum imóvel cadastrado.</p>`}
    </div>`, (g) => {
      g.querySelectorAll("[data-loja]").forEach((b) => (b.onclick = () => { fecharGaveta(); aoEscolher(Number(b.dataset.loja)); }));
    });
}

// trocar a própria senha
function abrirMinhaSenha() {
  abrirGaveta(`
    <h3>Trocar minha senha</h3>
    <label class="campo"><span>Senha atual</span><input id="ms-atual" type="text" class="senha" autocomplete="off" data-lpignore="true" data-form-type="other"></label>
    <label class="campo"><span>Senha nova (mínimo 6 caracteres)</span><input id="ms-nova" type="text" class="senha" autocomplete="off" data-lpignore="true" data-form-type="other"></label>
    <label class="campo"><span>Repita a senha nova</span><input id="ms-nova2" type="text" class="senha" autocomplete="off" data-lpignore="true" data-form-type="other"></label>
    <div class="acoes">
      <button class="btn btn-secundario" id="ms-voltar">Voltar</button>
      <button class="btn btn-primario" id="ms-salvar">Salvar</button>
    </div>`, (g) => {
      g.querySelector("#ms-voltar").onclick = () => fecharGaveta();
      g.querySelector("#ms-salvar").onclick = async () => {
        const atual = g.querySelector("#ms-atual").value, nova = g.querySelector("#ms-nova").value;
        if (nova !== g.querySelector("#ms-nova2").value) return toast("As duas senhas novas não são iguais.", "erro");
        carregando(true);
        try { await comToken("alug_trocar_senha", { p_atual: atual, p_nova: nova }); fecharGaveta(); toast("Senha trocada.", "ok"); }
        catch (e) { toast(e.message, "erro"); }
        finally { carregando(false); }
      };
    });
}

// ============================================================
// Eventos gerais
// ============================================================
$("#btn-entrar").addEventListener("click", entrar);
$("#login-senha").addEventListener("keydown", (e) => { if (e.key === "Enter") entrar(); });
$("#login-usuario").addEventListener("change", () => $("#login-senha").focus());
$("#veu").addEventListener("click", () => fecharGaveta());
$("#btn-voltar").addEventListener("click", () => { if (history.state && history.state.sub) history.back(); else irPara("mais"); });
$("#btn-recarregar").addEventListener("click", () => recarregar("Dados atualizados."));
document.querySelectorAll(".aba[data-pg]").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.pg)));
document.querySelectorAll("[data-ir]").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.ir)));
document.querySelectorAll("[data-acao]").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.acao === "senha") abrirMinhaSenha();
  if (b.dataset.acao === "sair") sair();
}));
// menu lateral recolhível (computador)
try { if (localStorage.getItem("alugueis_menu_recolhido") === "1") document.body.classList.add("menu-recolhido"); } catch {}
$("#btn-menu").addEventListener("click", () => {
  const r = document.body.classList.toggle("menu-recolhido");
  try { localStorage.setItem("alugueis_menu_recolhido", r ? "1" : "0"); } catch {}
});
// voltando para o app (estava em segundo plano): busca os dados de novo
let ultimaVolta = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && sessao && dados && !gavetaAberta && Date.now() - ultimaVolta > 60000
      && pagina !== "lancar") {
    ultimaVolta = Date.now();
    carregarDados().then(() => irPara(pagina, { manterRolagem: true })).catch(() => {});
  }
});

// ---------- campos de data sempre em dd/mm/aaaa ----------
// Todo <input type="date"> ganha uma "capa" com a data em português; o toque
// abre só o calendário (sem teclado no celular). O código continua lendo .value.
const DESCRITOR_VALOR = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
function campoDataBR(inp) {
  if (inp.dataset.br) return;
  inp.dataset.br = "1";
  const capa = document.createElement("div");
  capa.className = "data-br";
  inp.parentNode.insertBefore(capa, inp);
  const mostra = document.createElement("button");
  mostra.type = "button";
  mostra.className = "data-br-mostra";
  capa.append(inp, mostra);
  let limpar = null;
  if (inp.dataset.limpavel) {
    limpar = document.createElement("button");
    limpar.type = "button"; limpar.className = "data-br-limpar"; limpar.textContent = "✕"; limpar.title = "Limpar data";
    limpar.onclick = (e) => { e.stopPropagation(); inp.value = ""; inp.dispatchEvent(new Event("change")); };
    capa.append(limpar);
  }
  inp.tabIndex = -1;
  const desenhar = () => {
    const v = DESCRITOR_VALOR.get.call(inp);
    mostra.innerHTML = `<span class="${v ? "" : "vazio"}">${v ? fmtData(v) : "dd/mm/aaaa"}</span><span class="data-br-ic" aria-hidden="true">📅</span>`;
    mostra.disabled = inp.disabled;
    if (limpar) { limpar.hidden = !v || inp.disabled; capa.classList.toggle("tem-limpar", !limpar.hidden); }
  };
  Object.defineProperty(inp, "value", {
    get: () => DESCRITOR_VALOR.get.call(inp),
    set: (v) => { DESCRITOR_VALOR.set.call(inp, v); desenhar(); },
  });
  inp.addEventListener("change", desenhar);
  inp.addEventListener("input", desenhar);
  mostra.addEventListener("click", () => {
    if (inp.disabled) return;
    try { inp.showPicker(); } catch { inp.focus(); inp.click(); }
  });
  desenhar();
}
const varrerDatas = (raiz) => raiz.querySelectorAll?.('input[type="date"]').forEach(campoDataBR);
varrerDatas(document);
new MutationObserver((muds) => muds.forEach((m) => m.addedNodes.forEach((n) => {
  if (n.nodeType !== 1) return;
  if (n.matches('input[type="date"]')) campoDataBR(n); else varrerDatas(n);
}))).observe(document.body, { childList: true, subtree: true });

// ---------- campos de valor: mostram "1.171,05" ao sair do campo ----------
document.addEventListener("focusout", (e) => {
  const el = e.target;
  if (el.matches?.("input.valor") && String(el.value).trim() !== "") el.value = fmtNum(lerValor(el.value));
});

// ---------- service worker (permite instalar como app) ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// ---------- começa (depois que telas.js e pdf.js carregarem) ----------
window.addEventListener("DOMContentLoaded", () => { if (sessao) iniciarApp(); else mostrarLogin(); });
