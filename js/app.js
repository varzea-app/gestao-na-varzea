import { watchAuth, loginWithGoogle, logout, ehSuperAdmin } from "./auth.js";
import { listenCollection, listenDoc, lerDocumento, migrarObservacoesPrivadas, sincronizarContasVinculadas, sincronizarAniversarios, listenVotosCraque } from "./db.js";
import { renderAniversarios } from "./views/aniversarios.js";
import { renderRetrospectiva } from "./views/retrospectiva.js";
import { $, $$, toast, getTheme, toggleTheme, escapeHtml, formatDate, dataISOLocal, todayISO } from "./utils.js";
import { TEAM, resolverTeamId, carregarTime, aplicarMarca, observarTime, usuarioEhDaEquipe } from "./tenant.js";
import { PLANOS, RECURSO_DA_ROTA, NOMES_RECURSOS, temRecurso, planoMinimo, planoVigente, diasRestantes } from "./planos.js";
import { CONTATO_WHATSAPP } from "./firebase-config.js";

import { renderDashboard } from "./views/dashboard.js";
import { renderRanking } from "./views/ranking.js";
import { renderEscalacaoIdeal } from "./views/escalacao-ideal.js";
import { renderHistorico } from "./views/historico.js";
import { renderJogosList, renderJogoDetail } from "./views/jogos.js";
import { renderImportar } from "./views/importar.js";
import { renderModoJogo, renderSemJogoAgendado, jogoParaModoJogo } from "./views/modo-jogo.js";
import { renderAtletas, renderAdversarios, renderCampos, renderCadastrosHub } from "./views/cadastros.js";
import { renderAvaliacao } from "./views/avaliacao.js";
import { renderFinanceiro } from "./views/financeiro.js";
import { renderRelatoriosHub } from "./views/relatorios.js";
import { renderExtrato } from "./views/extrato.js";
import { renderPresenca } from "./views/presenca.js";
import { renderRetrospecto } from "./views/retrospecto.js";
import { renderEvolucao } from "./views/evolucao.js";
import { renderPremiacoes } from "./views/premiacoes.js";
import { renderConfiguracoes } from "./views/configuracoes.js";
import { renderAdmin } from "./views/admin.js";
import { renderLanding } from "./views/landing.js";
import { renderConvite, lembrarConvite, conviteLembrado, esquecerConvite } from "./views/convite.js";
import { renderMeuEspaco } from "./views/meu-espaco.js";
import { filtrarPorQuadro } from "./filters.js";
import { renderPrivacidade, renderTermos, garantirAceite } from "./views/legal.js";

// ============================================================================
// Estado
// ============================================================================

const state = {
  adversarios: [], campos: [], atletas: [], jogos: [], financeiro: [], configFinanceiro: null,
  loaded: { adversarios: false, campos: false, atletas: false, jogos: false, financeiro: false, configFinanceiro: false },
  isAuthorized: false,   // logado E da equipe do time aberto (ou dono da plataforma)
  isJogador: false,      // logado com a conta ligada a um atleta (link individual)
  vinculo: null,         // { id: uid, atletaId, email } do jogador logado
  votosCraque: [], votosCraqueErro: false, // craque da partida (equipe e jogadores com conta)
  vinculos: [], convites: [], acessosIndisponivel: false, // só a equipe lê (acesso dos jogadores)
  usuario: null,
  ehSuper: false,
  falhaLeitura: false,   // alguma leitura do banco falhou (cota esgotada, sem internet...)
};

// "time"    = há um time aberto e ele existe
// "inicio"  = nenhum time (tela inicial / painel do dono)
let modo = "inicio";
let avisoInicio = "";
let authPronto = false;   // já sabemos quem é o usuário (evita piscar "acesso restrito")

const allLoaded = () => Object.values(state.loaded).every(Boolean);

// ============================================================================
// Rotas
// ============================================================================

const ROUTES = {
  dashboard: renderDashboard,
  ranking: renderRanking,
  "escalacao-ideal": renderEscalacaoIdeal,
  historico: renderHistorico,
  atletas: renderAtletas,
  adversarios: renderAdversarios,
  campos: renderCampos,
  avaliacao: renderAvaliacao,
  cadastros: renderCadastrosHub,
  financeiro: renderFinanceiro,
  relatorios: renderRelatoriosHub,
  retrospecto: renderRetrospecto,
  evolucao: renderEvolucao,
  premiacoes: renderPremiacoes,
  configuracoes: renderConfiguracoes,
};

const PROTECTED_ROUTES = new Set(["jogos", "modojogo", "importar", "atletas", "adversarios", "campos", "avaliacao", "cadastros", "financeiro", "configuracoes"]);

// ----------------------------------------------------------------------------
// Cache local (localStorage), uma chave por time — mostra a última versão
// conhecida dos dados na hora e atualiza em segundo plano.
// ----------------------------------------------------------------------------
const cacheKey = () => `app_cache_v1_${TEAM.id}`;

function loadCache(){
  try{
    const raw = localStorage.getItem(cacheKey());
    if (!raw) return null;
    const cached = JSON.parse(raw);
    return cached && typeof cached === "object" ? cached : null;
  }catch(err){ return null; }
}

function saveCache(){
  try{
    localStorage.setItem(cacheKey(), JSON.stringify({
      adversarios: state.adversarios, campos: state.campos, atletas: state.atletas, jogos: state.jogos,
      financeiro: state.financeiro, configFinanceiro: state.configFinanceiro,
    }));
  }catch(err){ /* cheio/indisponível — só perde a otimização */ }
}

// "Completo" = o app leu todas as coleções do time. Quem abre direto o link de
// confirmação de presença entra no modo leve (só o que essa tela usa) e vira
// completo quando navega para qualquer outra tela. Poupa leituras do Firestore.
let completo = false;
let paraEscutaLeve = [];

// Leituras que falharam (ex.: cota diária do Firestore esgotada ou sem internet).
// Quando falha, o app mantém os dados que já tinha (não troca por lista vazia),
// não grava essa versão incompleta no cache local e mostra um aviso.
const falhasLeitura = new Set();

function onDataChange(){
  state.falhaLeitura = falhasLeitura.size > 0;
  if (completo && allLoaded() && !state.falhaLeitura) saveCache();
  render();
}

// Aplica o resultado de uma leitura ao estado; se deu erro, só registra a falha.
function receber(nome, chaveLoaded, err, aplicar){
  if (err) falhasLeitura.add(nome); else { falhasLeitura.delete(nome); aplicar(); }
  state.loaded[chaveLoaded] = true;
  onDataChange();
}

function faixaFalhaLeitura(){
  if (!falhasLeitura.size) return "";
  return `<div class="plano-faixa plano-faixa-erro">Não foi possível atualizar os dados agora (o servidor pode estar no limite de uso do dia ou a internet caiu).${completo ? " Você está vendo a última versão salva." : ""} Tente de novo mais tarde, recarregando a página.</div>`;
}

// Observações antigas do atleta, que ficavam no cadastro público: quem é da
// equipe move para a área privada (uma vez, ao abrir o app).
// Marca "conta vinculada" no cadastro dos atletas, quando a equipe já leu
// atletas e vínculos.
let vinculosLidos = false;
function talvezSincronizarContas(){
  if (!state.isAuthorized || !vinculosLidos || !state.loaded?.atletas) return;
  sincronizarContasVinculadas(state.atletas, state.vinculos);
}

function talvezMigrarObservacoes(){
  if (state.isAuthorized) sincronizarAniversarios();
  if (!state.isAuthorized || !(state.atletas || []).some(a => "observacoes" in a)) return;
  migrarObservacoesPrivadas(state.atletas);
}

function startListeners(){
  listenCollection("adversarios", "nome", (items, err) => receber("adversarios", "adversarios", err, () => { state.adversarios = items; }));
  listenCollection("campos", "nome", (items, err) => receber("campos", "campos", err, () => { state.campos = items; }));
  listenCollection("atletas", "nome", (items, err) => receber("atletas", "atletas", err, () => { state.atletas = items; talvezMigrarObservacoes(); talvezSincronizarContas(); }));
  listenCollection("jogos", "data", (items, err) => receber("jogos", "jogos", err, () => { state.jogos = items; }));
  // Financeiro e configurações só a equipe pode ler (regras do Firestore).
  // Visitante nem tenta: senão levaria "permissão negada" e veria o aviso de falha.
  if (state.isAuthorized) iniciarFinanceiro();
  else { state.loaded.financeiro = true; state.loaded.configFinanceiro = true; }
}

let paraEscutaFinanceiro = [];
function pararFinanceiro(){
  paraEscutaFinanceiro.forEach(f => { try{ f(); }catch(err){ /* ok */ } });
  paraEscutaFinanceiro = [];
  falhasLeitura.delete("financeiro"); falhasLeitura.delete("configuracoes");
  state.vinculos = []; state.convites = []; state.acessosIndisponivel = false;
}
function iniciarFinanceiro(){
  pararFinanceiro();
  paraEscutaFinanceiro.push(
    listenCollection("financeiro", "data", (items, err) => receber("financeiro", "financeiro", err, () => { state.financeiro = items; })),
    listenDoc("configuracoes", "geral", (item, err) => receber("configuracoes", "configFinanceiro", err, () => { state.configFinanceiro = item; })),
  );
  iniciarAcessos();
}

// Acesso dos jogadores (vínculos e convites): só a equipe lê. Se as regras novas
// ainda não foram publicadas, não mostra o aviso vermelho de falha — só deixa a
// seção "Acesso do jogador" indisponível.
function iniciarAcessos(){
  const falha = (err) => { state.acessosIndisponivel = !!err; };
  paraEscutaFinanceiro.push(
    listenCollection("vinculos", "email", (items, err) => {
      falha(err);
      if (!err){ state.vinculos = items; vinculosLidos = true; talvezSincronizarContas(); }
      render();
    }),
    listenCollection("convites", "atletaId", (items, err) => { falha(err); if (!err) state.convites = items; render(); }),
  );
}

// Modo leve da tela de presença: lê os atletas (a lista de nomes), o jogo do
// link e, uma vez só, o adversário e o campo desse jogo. Não lê financeiro,
// configurações nem os outros jogos.
function startListenersPresenca(jogoId){
  completo = false;
  state.loaded = { adversarios: false, campos: false, atletas: false, jogos: false, financeiro: true, configFinanceiro: true };
  let jogoLido = null;
  paraEscutaLeve.push(listenCollection("atletas", "nome", (items, err) => receber("atletas", "atletas", err, () => { state.atletas = items; })));
  paraEscutaLeve.push(listenDoc("jogos", jogoId, async (jogo, err) => {
    if (err){
      falhasLeitura.add("jogo");
      state.loaded.jogos = true; state.loaded.adversarios = true; state.loaded.campos = true;
      onDataChange();
      return;
    }
    falhasLeitura.delete("jogo");
    const ligacao = jogo ? `${jogo.adversarioId || ""}|${jogo.campoId || ""}` : "";
    state.jogos = jogo ? [jogo] : [];
    state.loaded.jogos = true;
    if (ligacao !== jogoLido){
      jogoLido = ligacao;
      const [adv, campo] = await Promise.all([
        jogo?.adversarioId ? lerDocumento("adversarios", jogo.adversarioId).catch(() => null) : null,
        jogo?.campoId ? lerDocumento("campos", jogo.campoId).catch(() => null) : null,
      ]);
      state.adversarios = adv ? [adv] : [];
      state.campos = campo ? [campo] : [];
      state.loaded.adversarios = true; state.loaded.campos = true;
    }
    onDataChange();
  }));
}

// Saiu da tela de presença: passa a ler tudo, como no app normal.
function promoverParaCompleto(){
  if (completo) return;
  paraEscutaLeve.forEach(f => { try{ f(); }catch(err){ /* ok */ } });
  paraEscutaLeve = [];
  pararFinanceiro();
  falhasLeitura.clear();
  completo = true;
  state.adversarios = []; state.campos = []; state.atletas = []; state.jogos = []; state.financeiro = []; state.configFinanceiro = null;
  state.loaded = { adversarios: false, campos: false, atletas: false, jogos: false, financeiro: false, configFinanceiro: false };
  aplicarCache();
  startListeners();
}

function aplicarCache(){
  const cached = loadCache();
  if (!cached) return;
  state.adversarios = cached.adversarios || [];
  state.campos = cached.campos || [];
  state.atletas = cached.atletas || [];
  state.jogos = cached.jogos || [];
  state.financeiro = cached.financeiro || [];
  state.configFinanceiro = cached.configFinanceiro || null;
  state.loaded = { adversarios: true, campos: true, atletas: true, jogos: true, financeiro: true, configFinanceiro: true };
}

// ============================================================================
// Telas auxiliares
// ============================================================================

const GOOGLE_SVG = `<svg width="18" height="18" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.85.87-3.04.87-2.34 0-4.32-1.58-5.03-3.7H.95v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.73A5.4 5.4 0 0 1 3.69 9c0-.6.1-1.19.28-1.73V4.94H.95A9 9 0 0 0 0 9c0 1.45.35 2.83.95 4.06l3.02-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.59-2.59C13.46.89 11.43 0 9 0A9 9 0 0 0 .95 4.94l3.02 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>`;

function renderRestricted(root){
  root.innerHTML = `
    <div class="card restricted-card">
      <img src="${TEAM.escudo}" alt="${TEAM.nomeHtml}">
      <h2>Acesso restrito</h2>
      <p>Essa área é só para quem cuida do time. Entre com uma conta Google autorizada para continuar.</p>
      <button id="btn-login-restricted" class="btn-google">${GOOGLE_SVG} Entrar com Google</button>
    </div>`;
  $("#btn-login-restricted", root)?.addEventListener("click", doLogin);
}

function renderRecursoNaoIncluso(root, recurso){
  const nome = NOMES_RECURSOS[recurso] || "Este recurso";
  const contato = CONTATO_WHATSAPP
    ? `<a class="btn btn-gold" href="https://wa.me/${CONTATO_WHATSAPP}?text=${encodeURIComponent(`Olá! Quero liberar "${nome}" no time ${TEAM.nome}.`)}" target="_blank" rel="noopener">Falar no WhatsApp</a>`
    : "";
  root.innerHTML = `
    <div class="card restricted-card">
      <img src="${TEAM.escudo}" alt="${TEAM.nomeHtml}">
      <h2>${escapeHtml(nome)}</h2>
      <p>Este recurso não está incluso no plano atual do time (<strong>${escapeHtml((PLANOS[TEAM.plano] || PLANOS.start).nome)}</strong>). Ele faz parte do plano <strong>${escapeHtml(planoMinimo(recurso))}</strong>.</p>
      ${contato}
      <div style="margin-top:12px;"><a class="btn btn-ghost btn-sm" href="#dashboard">Voltar ao início</a></div>
    </div>`;
}

const WHATS_RENOVAR = (assunto) => CONTATO_WHATSAPP
  ? ` <a href="https://wa.me/${CONTATO_WHATSAPP}?text=${encodeURIComponent(assunto)}" target="_blank" rel="noopener">Falar no WhatsApp</a>`
  : "";

// Time com plano vencido (e quem está vendo não é o dono): só consulta.
const somenteLeitura = () => modo === "time" && state.isAuthorized && !state.ehSuper && !planoVigente();

// Faixa no topo para a equipe: teste acabando, plano perto de vencer ou vencido.
function faixaDoPlano(){
  if (!state.isAuthorized) return "";
  const dataFim = TEAM.validoAte ? formatDate(dataISOLocal(TEAM.validoAte)) : "";
  if (!planoVigente()){
    if (state.ehSuper){
      return `<div class="plano-faixa plano-faixa-erro">Plano vencido${dataFim ? " em " + dataFim : ""}. Para a equipe do time, o cadastro está bloqueado. Você, como dono da plataforma, continua podendo editar.</div>`;
    }
    return `<div class="plano-faixa plano-faixa-erro">Plano vencido${dataFim ? " em " + dataFim : ""}. O time está só em consulta: renove para voltar a cadastrar.${WHATS_RENOVAR(`Olá! Quero renovar o plano do time ${TEAM.nome}.`)}</div>`;
  }
  const d = diasRestantes();
  if (d === null || d > 3000) return "";
  if (TEAM.plano === "teste"){
    return `<div class="plano-faixa">Teste grátis: ${d <= 0 ? "termina hoje" : `faltam ${d} dia${d === 1 ? "" : "s"}`}. Todas as funções estão liberadas.</div>`;
  }
  if (d <= 7){
    return `<div class="plano-faixa">Seu plano vence ${d <= 0 ? "hoje" : d === 1 ? "amanhã" : `em ${d} dias`} (${dataFim}). Renove para não perder o acesso para cadastrar.${WHATS_RENOVAR(`Olá! Quero renovar o plano do time ${TEAM.nome}.`)}</div>`;
  }
  return "";
}

// ============================================================================
// Render
// ============================================================================

function parseHash(){
  const raw = (location.hash || "#dashboard").slice(1);
  const [route, subId] = raw.split("/");
  return { route: route || "dashboard", subId };
}

function atualizarMenu(route){
  // Hubs: o botão do menu fica ativo em qualquer subtela do hub.
  const CADASTROS_SUBROTAS = new Set(["atletas", "adversarios", "campos", "jogos", "importar"]);
  const RELATORIOS_SUBROTAS = new Set(["ranking", "escalacao-ideal", "historico", "extrato", "retrospecto", "evolucao", "premiacoes", "retrospectiva"]);
  const ativa = CADASTROS_SUBROTAS.has(route) ? "cadastros" : RELATORIOS_SUBROTAS.has(route) ? "relatorios" : route;
  $$(".nav-link[data-route]").forEach(a => a.classList.toggle("active", a.dataset.route === ativa));

  // Itens do plano que o time não tem somem do menu.
  $$(".nav-link[data-recurso]").forEach(a => { a.dataset.semPlano = temRecurso(a.dataset.recurso) ? "" : "1"; });
  $$(".nav-super-only").forEach(el => { el.style.display = state.ehSuper ? "" : "none"; });
  atualizarVisibilidadeMenu();
}

function atualizarVisibilidadeMenu(){
  const autorizado = state.isAuthorized;
  $$(".nav-jogador-only").forEach(el => { el.style.display = state.isJogador ? "" : "none"; });
  $$(".nav-conta-only").forEach(el => { el.style.display = (state.isJogador || autorizado) ? "" : "none"; });
  $$(".nav-protected-only").forEach(el => {
    const semPlano = el.dataset.semPlano === "1";
    el.style.display = autorizado && !semPlano ? "" : "none";
  });
  atualizarMenuMobile();
}

// Barra de baixo do celular: no máximo 5 botões. Quando há mais itens visíveis,
// os 4 mais usados ficam na barra e o resto vai para o botão "Mais". No
// computador (menu lateral) isso não tem efeito.
const PRIORIDADE_MOBILE = ["meu-espaco", "dashboard", "relatorios", "cadastros", "financeiro", "avaliacao", "aniversarios", "configuracoes", "admin"];
// "Modo jogo" fica sempre dentro do "Mais" no celular (não ocupa lugar na barra).
const SEMPRE_NO_MAIS = "modojogo";
const MAX_BARRA_MOBILE = 5;

function fecharMenuMais(){
  $("#menu-mais")?.classList.remove("aberto");
  $("#btn-mais")?.setAttribute("aria-expanded", "false");
}

function atualizarMenuMobile(){
  const links = $$(".nav-link[data-route]");
  const rank = (a) => { const i = PRIORIDADE_MOBILE.indexOf(a.dataset.route); return i < 0 ? 99 : i; };
  const todos = links.filter(a => a.style.display !== "none").sort((a, b) => rank(a) - rank(b));
  const fixo = todos.filter(a => a.dataset.route === SEMPRE_NO_MAIS);
  const visiveis = todos.filter(a => a.dataset.route !== SEMPRE_NO_MAIS);
  // Com o "Mais" aparecendo por causa do Modo jogo, a barra tem 4 itens + "Mais".
  const limite = fixo.length ? MAX_BARRA_MOBILE - 1 : MAX_BARRA_MOBILE;
  const extras = visiveis.length > limite ? [...visiveis.slice(MAX_BARRA_MOBILE - 1), ...fixo] : fixo;
  links.forEach(a => a.classList.toggle("em-mais", extras.includes(a)));

  const btn = $("#btn-mais"), painel = $("#menu-mais");
  if (!btn || !painel) return;
  btn.classList.toggle("visivel", extras.length > 0);
  btn.classList.toggle("active", extras.some(a => a.classList.contains("active")));
  painel.innerHTML = "";
  extras.forEach(a => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "menuitem");
    b.className = "nav-link" + (a.classList.contains("active") ? " active" : "");
    b.innerHTML = a.innerHTML;
    b.addEventListener("click", () => { fecharMenuMais(); location.hash = `#${a.dataset.route}`; });
    painel.appendChild(b);
  });
  if (!extras.length) fecharMenuMais();
}

function render(){
  document.body.classList.toggle("sem-time", modo !== "time");
  const root = $("#view-root");
  const { route, subId } = parseHash();

  // ----- Páginas legais: abertas a todos, com ou sem time
  if (route === "privacidade" || route === "termos"){
    document.body.classList.toggle("sem-time", modo !== "time");
    if (modo === "time") atualizarMenu(route);
    (route === "termos" ? renderTermos : renderPrivacidade)(root);
    return;
  }

  // ----- Sem time aberto: tela inicial ou painel do dono
  if (modo !== "time"){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    if (route === "admin" && state.ehSuper){ renderAdmin(root, state); return; }
    renderLanding(root, { user: state.usuario, ehSuper: state.ehSuper, aviso: avisoInicio });
    return;
  }

  // ----- Time aberto
  state.isAuthorized = state.isAuthorized && !!state.usuario;
  atualizarMenu(route);

  if (!allLoaded()){
    root.innerHTML = `<div class="loader">Carregando dados…</div>`;
    return;
  }

  if (route === "admin"){
    if (!authPronto) { root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    if (state.ehSuper) renderAdmin(root, state); else renderRestricted(root);
    return;
  }

  // Link individual de convite e área do jogador: abertos a quem entra com Google
  // (mesmo em time com telas restritas à equipe).
  if (route === "convite"){
    renderConvite(root, state, subId, { entrar: doLogin, aposVincular: carregarVinculo, authPronto });
    return;
  }
  // Retrospectiva do jogador: equipe e jogadores com conta vinculada.
  if (route === "retrospectiva"){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    if (!state.isJogador && !state.isAuthorized){
      root.innerHTML = `<div class="card restricted-card">
        <img src="${TEAM.escudo}" alt="${TEAM.nomeHtml}">
        <h2>Retrospectiva</h2>
        <p>Esta área é de quem tem acesso ao app do time. Se você é jogador, abra o link individual que o administrador te enviou.</p>
        ${state.usuario ? "" : `<button id="btn-login-retro" class="btn-google">${GOOGLE_SVG} Entrar com Google</button>`}
      </div>`;
      $("#btn-login-retro", root)?.addEventListener("click", doLogin);
      return;
    }
    renderRetrospectiva(root, state, subId);
    return;
  }
  // Aniversários: equipe e jogadores com conta vinculada.
  if (route === "aniversarios"){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    if (!state.isJogador && !state.isAuthorized){
      root.innerHTML = `<div class="card restricted-card">
        <img src="${TEAM.escudo}" alt="${TEAM.nomeHtml}">
        <h2>Aniversários</h2>
        <p>Esta área é de quem tem acesso ao app do time. Se você é jogador, abra o link individual que o administrador te enviou.</p>
        ${state.usuario ? "" : `<button id="btn-login-aniv" class="btn-google">${GOOGLE_SVG} Entrar com Google</button>`}
      </div>`;
      $("#btn-login-aniv", root)?.addEventListener("click", doLogin);
      return;
    }
    renderAniversarios(root, state);
    return;
  }
  if (route === "meu-espaco"){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    if (!state.isJogador){
      root.innerHTML = `<div class="card restricted-card">
        <img src="${TEAM.escudo}" alt="${TEAM.nomeHtml}">
        <h2>Meu espaço</h2>
        <p>Esta área é de quem tem acesso de jogador. Peça ao administrador do time o seu link individual e abra-o para entrar.</p>
        ${state.usuario ? "" : `<button id="btn-login-meu" class="btn-google">${GOOGLE_SVG} Entrar com Google</button>`}
      </div>`;
      $("#btn-login-meu", root)?.addEventListener("click", doLogin);
      return;
    }
    renderMeuEspaco(root, state);
    return;
  }

  if (PROTECTED_ROUTES.has(route) && !state.isAuthorized){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    renderRestricted(root);
    return;
  }

  // Time com telas restritas à equipe: visitante só entra na confirmação de presença.
  if (TEAM.visibilidade === "equipe" && !state.isAuthorized && route !== "presenca"){
    if (!authPronto){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
    renderRestricted(root);
    return;
  }

  const recurso = RECURSO_DA_ROTA[route];
  if (recurso && !temRecurso(recurso)){ renderRecursoNaoIncluso(root, recurso); return; }

  if (route === "jogos"){
    if (subId) renderJogoDetail(root, state, subId);
    else renderJogosList(root, state);
  } else if (route === "importar"){ renderImportar(root, state);
  } else if (route === "modojogo"){
    if (subId) renderModoJogo(root, state, subId);
    else {
      // Atalho do menu: abre o jogo de hoje (ou o próximo agendado). Sem jogo
      // agendado, avisa em vez de abrir um jogo já realizado.
      const alvo = jogoParaModoJogo(filtrarPorQuadro(state.jogos));
      if (alvo){ location.replace(`#modojogo/${alvo.id}`); return; }
      renderSemJogoAgendado(root);
      return;
    }
  } else if (route === "extrato"){ renderExtrato(root, state, subId); }
  else if (route === "presenca"){ renderPresenca(root, state, subId); }
  else {
    const fn = ROUTES[route];
    if (fn) fn(root, state, subId);
    else renderDashboard(root, state);
  }

  const faixa = faixaFalhaLeitura() + faixaDoPlano();
  if (faixa) root.insertAdjacentHTML("afterbegin", faixa);
  root.classList.toggle("somente-leitura", somenteLeitura());
  root.insertAdjacentHTML("beforeend", `<p style="margin:28px 0 8px; font-size:12px; opacity:.7; text-align:center;"><a href="#privacidade">Política de Privacidade</a> · <a href="#termos">Termos de Uso</a><br>© 2026 Lucas Nascimento. Todos os direitos reservados.</p>`);
}

window.addEventListener("hashchange", () => {
  fecharMenuMais();
  if (modo === "time" && !completo && parseHash().route !== "presenca") promoverParaCompleto();
  render();
});

// ============================================================================
// Tema claro/escuro e navegação
// ============================================================================

const ICONE_SOL = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
const ICONE_LUA = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
function atualizarBotoesTema(){
  const escuro = getTheme() === "dark";
  const titulo = escuro ? "Ativar tema claro" : "Ativar tema escuro";
  const side = $("#btn-theme-side");
  if (side){ side.innerHTML = `${escuro ? ICONE_SOL : ICONE_LUA}<span>${escuro ? "Tema claro" : "Tema escuro"}</span>`; side.title = titulo; }
  const mob = $("#btn-theme-mobile");
  if (mob){ mob.innerHTML = escuro ? ICONE_SOL : ICONE_LUA; mob.title = titulo; }
}
["#btn-theme-side", "#btn-theme-mobile"].forEach(sel => $(sel)?.addEventListener("click", () => { toggleTheme(); atualizarBotoesTema(); }));
atualizarBotoesTema();

$$(".brand, .mobile-topbar-brand").forEach(el => {
  el.style.cursor = "pointer";
  el.title = "Ir para o início";
  el.addEventListener("click", () => { location.hash = "#dashboard"; });
});

$$(".nav-link[data-route]").forEach(btn => {
  btn.addEventListener("click", () => { location.hash = `#${btn.dataset.route}`; });
});

$("#btn-mais")?.addEventListener("click", (e) => {
  e.stopPropagation();
  const painel = $("#menu-mais");
  const abrir = !painel.classList.contains("aberto");
  painel.classList.toggle("aberto", abrir);
  $("#btn-mais").setAttribute("aria-expanded", String(abrir));
});
document.addEventListener("click", (e) => { if (!e.target.closest("#menu-mais") && !e.target.closest("#btn-mais")) fecharMenuMais(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharMenuMais(); });

// ============================================================================
// Autenticação
// ============================================================================

async function doLogin(){
  try{
    await loginWithGoogle();
  }catch(err){
    console.error(err);
    toast("Não foi possível entrar. Tente novamente.", "err");
  }
}

$("#btn-login-desktop")?.addEventListener("click", doLogin);
$("#btn-login-mobile")?.addEventListener("click", doLogin);
$("#btn-signout")?.addEventListener("click", () => logout());
$("#btn-signout-mobile")?.addEventListener("click", () => logout());

function updateAuthUI(user){
  const logado = !!user;
  atualizarVisibilidadeMenu();

  const mostrar = (sel, on, disp = "") => { const el = $(sel); if (el) el.style.display = on ? disp : "none"; };
  mostrar("#btn-login-desktop", !logado);
  mostrar("#user-chip-desktop", logado, "flex");
  mostrar("#btn-signout", logado);
  mostrar("#btn-login-mobile", !logado);
  mostrar("#user-chip-mobile", logado, "flex");

  if (logado){
    $("#user-name").textContent = user.displayName || "";
    $("#user-email").textContent = user.email || "";
    $("#user-avatar").src = user.photoURL || "";
    $("#user-avatar-mobile").src = user.photoURL || "";
  }
}

// ============================================================================
// Inicialização
// ============================================================================

// Link de convite: aceita ?convite=CÓDIGO (sobrevive a mais navegadores e apps) e
// #convite/CÓDIGO. Em qualquer caso, guarda o código e deixa o endereço no formato #convite/.
function lerConviteDoEndereco(){
  try{
    const m = location.hash.match(/^#convite\/([^/?]+)/);
    const token = new URLSearchParams(location.search).get("convite") || (m ? m[1] : null);
    if (!token) return;
    lembrarConvite(token);
    if (!m) history.replaceState(null, "", `${location.pathname}${location.search}#convite/${token}`);
  }catch(err){ /* ok */ }
}

async function iniciar(){
  lerConviteDoEndereco();
  document.body.classList.add("sem-time");
  render(); // "Carregando…"

  const resolvido = resolverTeamId();
  if (resolvido){
    if (resolvido.startsWith("invalido:")){
      avisoInicio = `O código "${resolvido.slice(9)}" não é válido. Confira o link do time.`;
    } else {
      const ok = await carregarTime(resolvido);
      if (ok){
        modo = "time";
        aplicarMarca();
        observarTime(render);
        const { route: rotaInicial, subId: jogoDoLink } = parseHash();
        if (rotaInicial === "presenca" && jogoDoLink){
          startListenersPresenca(jogoDoLink);
        } else {
          completo = true;
          aplicarCache();
          startListeners();
        }
      } else {
        try{ localStorage.removeItem("app_ultimo_time"); }catch(err){ /* ok */ }
        avisoInicio = `Não encontramos o time "${resolvido}". Confira o link ou entre com o código correto.`;
      }
    }
  }
  if (modo !== "time") aplicarMarca();

  render();

  watchAuth(async (user) => {
    let membro = false;
    state.vinculo = null; state.isJogador = false;
    if (user && modo === "time"){
      membro = await usuarioEhDaEquipe(user);
      // Conta ligada a um atleta (link individual) também pode ficar logada.
      state.vinculo = await lerVinculo(user);
      state.isJogador = !!state.vinculo;
      // Quem ainda vai usar um link de convite também fica logado. Se o navegador
      // perdeu o final do link ao voltar do login, retoma o convite lembrado.
      const pendente = conviteLembrado();
      if (!membro && !state.isJogador && pendente && parseHash().route !== "convite") location.hash = `#convite/${pendente}`;
      const noConvite = parseHash().route === "convite";
      if (!membro && !state.isJogador && !noConvite){
        toast(`A conta ${user.email} não tem acesso a este time. Se você é jogador, abra o link individual que o administrador te enviou.`, "err");
        user = null;
        logout();
      }
    }
    state.usuario = user || null;
    state.ehSuper = !!user && ehSuperAdmin(user.email);
    state.isAuthorized = modo === "time" ? membro : false;
    talvezMigrarObservacoes();
    atualizarEscutaVotos();
    if (completo){
      if (state.isAuthorized) iniciarFinanceiro();
      else { pararFinanceiro(); state.financeiro = []; state.configFinanceiro = null; state.loaded.financeiro = true; state.loaded.configFinanceiro = true; }
    }
    authPronto = true;
    updateAuthUI(user);
    render();
    // Dirigente (não o dono da plataforma): pede o aceite da política e dos termos.
    if (state.isAuthorized && !state.ehSuper) garantirAceite(user);
  });
}

// Votos do craque da partida: quem tem conta (equipe ou jogador vinculado) lê.
let pararVotos = null;
function atualizarEscutaVotos(){
  const pode = modo === "time" && (state.isAuthorized || state.isJogador);
  if (pode && !pararVotos){
    pararVotos = listenVotosCraque((items, err) => {
      state.votosCraque = err ? [] : items; state.votosCraqueErro = !!err;
      render();
    });
  } else if (!pode && pararVotos){
    pararVotos(); pararVotos = null; state.votosCraque = []; state.votosCraqueErro = false;
  }
}

// Lê o vínculo da conta (jogador ligado a um atleta). Sem vínculo, devolve null.
async function lerVinculo(user){
  if (!user?.uid || modo !== "time") return null;
  try{ return await lerDocumento("vinculos", user.uid); }
  catch(err){ return null; }
}

// Depois de usar o link: relê o vínculo e abre o "Meu espaço".
async function carregarVinculo(){
  const u = state.usuario;
  state.vinculo = await lerVinculo(u);
  state.isJogador = !!state.vinculo;
  atualizarEscutaVotos();
  updateAuthUI(u);
  location.hash = state.isJogador ? "#meu-espaco" : "#dashboard";
  render();
}

iniciar();
