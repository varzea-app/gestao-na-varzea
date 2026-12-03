import { TEAM } from "../tenant.js";
import { $, $$, escapeHtml, toast, formatDate, formatDateLong, todayISO } from "../utils.js";
import {
  saveDoc, setPrivateDoc, getPrivateDoc, lerDocumento, setPresenca, salvarAniversario,
  listenPresencasDoAtleta, listenFinanceiroDoAtleta, votarCraque,
} from "../db.js";
import { votacaoAberta, fimVotacao, apuracao, craquesDoJogo, candidatosCraque, votosDoJogo } from "../craque.js";
import { calcularConquistas } from "../conquistas.js";
import { anoPadraoRetrospectiva } from "./retrospectiva.js";
import { categoriasAtleta } from "../modalidade.js";
import { temRecurso } from "../planos.js";
import { extratoJogadorDados, mesLabel, fmtBRL, linhaPix } from "./financeiro.js";
import { definirAnoExtrato } from "./extrato.js";
import { jogosRealizados, idsDaPartida, golsEAssistenciasPorAtleta, resultadoJogo, desempateJogo } from "../stats.js";

// ============================================================================
// Meu espaço — a área do jogador que entrou com o link individual.
// Ele só enxerga e edita o que é dele: o próprio cadastro, a própria resposta
// de presença nos próximos jogos e o próprio extrato de mensalidades.
// ============================================================================

const RESPOSTAS = [
  { key: "vou", label: "Vou", icon: "✅" },
  { key: "talvez", label: "Talvez", icon: "🤔" },
  { key: "nao", label: "Não vou", icon: "❌" },
];

// Escutas abertas e dados que chegam do banco (a tela é redesenhada aos poucos,
// sem apagar o que a pessoa está digitando no cadastro).
let ctx = null;

function pararTudo(){
  if (!ctx) return;
  ctx.unsubs.forEach(f => { try{ f(); }catch(err){ /* ok */ } });
  ctx = null;
}

const aindaNaTela = () => location.hash.startsWith("#meu-espaco");

export function renderMeuEspaco(root, state){
  const atletaId = state.vinculo?.atletaId;
  const atleta = state.atletas.find(a => a.id === atletaId);
  if (!atleta){
    pararTudo();
    root.innerHTML = `<div class="empty-state"><h3>Cadastro não encontrado</h3><p>O atleta ligado a esta conta não existe mais. Fale com o administrador do time.</p></div>`;
    return;
  }

  if (!ctx || ctx.atletaId !== atletaId){
    pararTudo();
    ctx = { atletaId, unsubs: [], presencas: [], financeiro: [], config: null, financeiroErro: false, presencaErro: false, root, state };
    ctx.unsubs.push(listenPresencasDoAtleta(atletaId, (items, err) => {
      if (!ctx || ctx.atletaId !== atletaId) return;
      if (!aindaNaTela()) { pararTudo(); return; }
      ctx.presencas = items; ctx.presencaErro = !!err;
      atualizarPresencas();
    }));
    if (temRecurso("financeiro")){
      ctx.unsubs.push(listenFinanceiroDoAtleta(atletaId, (items, err) => {
        if (!ctx || ctx.atletaId !== atletaId) return;
        if (!aindaNaTela()) { pararTudo(); return; }
        ctx.financeiro = items; ctx.financeiroErro = !!err;
        atualizarFinanceiro();
      }));
      lerDocumento("configuracoes", "geral").then(c => { if (ctx && ctx.atletaId === atletaId){ ctx.config = c; atualizarFinanceiro(); } }).catch(() => {});
    }
  }
  ctx.root = root; ctx.state = state;

  // Esqueleto: só monta uma vez; depois só as partes dinâmicas são atualizadas.
  if (root.dataset.meuEspaco !== atletaId || !$("#me-raiz", root)){
    root.dataset.meuEspaco = atletaId;
    root.innerHTML = esqueleto(atleta);
    ligarCadastro(atleta);
    carregarPrivado(atleta);
  }
  $("#me-nome").textContent = atleta.nome;
  atualizarDesempenho();
  atualizarCraque();
  atualizarConquistas();
  atualizarPresencas();
  atualizarFinanceiro();
}

// ----------------------------------------------------------------------------

function esqueleto(atleta){
  return `
  <div id="me-raiz">
    <div class="topbar">
      <div>
        <div class="eyebrow">${TEAM.nomeHtml}</div>
        <h1>Olá, <span id="me-nome"></span></h1>
        <div style="font-size:13px; color:var(--ink-soft); margin-top:4px;">Aqui você confirma presença, atualiza seus dados e acompanha o seu extrato.</div>
      </div>
    </div>

    ${temRecurso("presenca") ? `
    <section class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">Próximos jogos</h2>
      <div class="card-sub">Sua confirmação de presença. Você pode mudar de ideia quando quiser.</div>
      <div id="me-presencas"></div>
    </section>` : ""}

    <section class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">Meu desempenho</h2>
      <div id="me-desempenho"></div>
    </section>

    <section class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">⭐ Craque da partida</h2>
      <div class="card-sub">Depois de cada jogo, quem tem conta no app vota no craque. A votação fica aberta até o fim do 3º dia depois do jogo e o resultado sai quando ela fecha.</div>
      <div id="me-craque"></div>
    </section>

    <section class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">🏅 Minhas conquistas</h2>
      <div id="me-conquistas"></div>
    </section>

    <section class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">Meu cadastro</h2>
      <div class="card-sub">Seus dados. CPF e nascimento são opcionais e ficam visíveis só para você e para a diretoria do time.</div>
      <form id="me-form">
        <div class="form-grid">
          <div class="field span-2"><label>Nome *</label><input type="text" name="nome" required maxlength="40" value="${escapeHtml(atleta.nome || "")}"></div>
          <div class="field span-2"><label>Nome completo</label><input type="text" name="nomeCompleto" maxlength="80" value="${escapeHtml(atleta.nomeCompleto || "")}"></div>
          <div class="field"><label>Posição / categoria</label>
            <select name="posicao"><option value="">Selecione</option>${categoriasAtleta().map(p => `<option value="${escapeHtml(p)}" ${atleta.posicao === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}</select></div>
          <div class="field"><label>Número da camisa</label><input type="number" name="numero" min="0" max="999" value="${atleta.numero ?? ""}"></div>
          <div class="field"><label>Telefone</label><input type="text" name="telefone" maxlength="30" placeholder="(00) 00000-0000" disabled></div>
          <div class="field"><label>CPF (opcional)</label><input type="text" name="cpf" maxlength="20" placeholder="000.000.000-00" disabled></div>
          <div class="field"><label>Data de nascimento (opcional)</label><input type="date" name="dataNascimento" disabled></div>
        </div>
        <div class="form-actions"><button type="submit" class="btn btn-primary" id="me-salvar">Salvar meus dados</button></div>
      </form>
    </section>

    ${temRecurso("financeiro") ? `
    <section class="card card-pad" id="me-fin-secao" style="margin-bottom:16px; display:none;">
      <h2 class="card-title">Meu extrato financeiro</h2>
      <div id="me-financeiro"></div>
    </section>` : ""}

    <p class="field-hint" style="text-align:center;">Para ver as estatísticas do time, use o menu: <a href="#ranking">Ranking</a> · <a href="#historico">Histórico</a></p>
  </div>`;
}

async function carregarPrivado(atleta){
  const form = $("#me-form");
  try{
    const priv = await getPrivateDoc("atletas_privado", atleta.id);
    if (!form || !ctx) return;
    ["telefone", "cpf", "dataNascimento"].forEach(k => { if (form.elements[k]) form.elements[k].value = priv[k] || ""; });
  }catch(err){
    console.error(err);
    toast("Não foi possível carregar telefone, CPF e nascimento agora.", "err");
  }
  ["telefone", "cpf", "dataNascimento"].forEach(k => { if (form?.elements[k]) form.elements[k].disabled = false; });
}

function ligarCadastro(atleta){
  $("#me-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const nome = f.nome.value.trim();
    if (!nome){ toast("Informe o seu nome.", "err"); return; }
    const btn = $("#me-salvar");
    btn.disabled = true;
    try{
      await saveDoc("atletas", atleta.id, {
        nome,
        nomeCompleto: f.nomeCompleto.value.trim(),
        posicao: f.posicao.value || "",
        numero: f.numero.value === "" ? null : Number(f.numero.value),
      });
      // Os campos privados só são gravados depois de carregados (sem apagar nada por engano).
      if (!f.telefone.disabled){
        await setPrivateDoc("atletas_privado", atleta.id, {
          telefone: f.telefone.value.trim(),
          cpf: f.cpf.value.trim(),
          dataNascimento: f.dataNascimento.value || "",
        });
        await salvarAniversario(atleta.id, f.dataNascimento.value || "");
      }
      toast("Dados salvos.", "ok");
    }catch(err){
      console.error(err);
      toast("Não foi possível salvar: " + (err.message || "erro"), "err");
    }
    btn.disabled = false;
  });
}

// ----------------------------------------------------------------------------
// Presença: só a resposta do próprio jogador, jogo a jogo.
// ----------------------------------------------------------------------------

function atualizarPresencas(){
  const box = $("#me-presencas");
  if (!box || !ctx) return;
  const { state, presencas } = ctx;
  const hoje = todayISO();
  const jogos = state.jogos
    .filter(j => j.status !== "realizado" && (j.data || "") >= hoje)
    .sort((a, b) => (a.data || "").localeCompare(b.data || ""))
    .slice(0, 6);
  const respostaDe = new Map(presencas.map(p => [p.jogoId, p.resposta]));
  if (ctx.presencaErro){ box.innerHTML = `<p class="field-hint">Não foi possível carregar suas confirmações agora.</p>`; return; }
  if (!jogos.length){ box.innerHTML = `<p class="field-hint">Nenhum jogo marcado por enquanto.</p>`; return; }
  box.innerHTML = jogos.map(j => {
    const adv = state.adversarios.find(a => a.id === j.adversarioId)?.nome || "Adversário";
    const campo = state.campos.find(c => c.id === j.campoId)?.nome || "";
    const atual = respostaDe.get(j.id);
    return `
      <div class="me-jogo">
        <div>
          <strong>${TEAM.nomeHtml} vs ${escapeHtml(adv)}</strong>
          <div class="me-jogo-sub">🗓️ ${escapeHtml(formatDateLong(j.data))}${j.horario ? ` · ⏰ ${escapeHtml(j.horario)}` : ""}${campo ? ` · 📍 ${escapeHtml(campo)}` : ""}</div>
        </div>
        <div class="me-jogo-botoes">${RESPOSTAS.map(r => `<button type="button" class="btn btn-sm ${atual === r.key ? "btn-primary" : "btn-ghost"}" data-jogo="${j.id}" data-resp="${r.key}">${r.icon} ${r.label}</button>`).join("")}</div>
      </div>`;
  }).join("");
  $$("[data-resp]", box).forEach(b => b.addEventListener("click", async () => {
    b.disabled = true;
    try{
      await setPresenca(b.dataset.jogo, ctx.atletaId, b.dataset.resp);
      toast("Presença registrada.", "ok");
    }catch(err){
      console.error(err);
      toast("Não foi possível registrar: " + (err.message || "erro"), "err");
      b.disabled = false;
    }
  }));
}

// ----------------------------------------------------------------------------
// Financeiro: o extrato de mensalidades do próprio jogador.
// ----------------------------------------------------------------------------

function atualizarFinanceiro(){
  const box = $("#me-financeiro");
  if (!box || !ctx) return;
  if (ctx.financeiroErro){ box.innerHTML = `<p class="field-hint">Não foi possível carregar o seu extrato agora.</p>`; return; }
  const atleta = ctx.state.atletas.find(a => a.id === ctx.atletaId);
  if (!atleta) return;
  const d = extratoJogadorDados({ configFinanceiro: ctx.config, financeiro: ctx.financeiro }, atleta);
  // Quem não paga mensalidade e nunca pagou não tem o que ver aqui: a seção fica escondida.
  const secao = $("#me-fin-secao");
  if (secao) secao.style.display = (atleta.pagante || d.linhas.length) ? "" : "none";
  const rows = [...d.linhas].reverse().map(l => `
    <tr>
      <td>${mesLabel(l.mes)}</td>
      <td><span class="badge ${l.status === "pago" ? "badge-ok" : l.status === "isento" ? "badge-off" : "badge-danger"}">${l.status === "pago" ? "Pago" : l.status === "isento" ? "Isento" : "Pendente"}</span></td>
      <td>${l.status === "pago" ? formatDate(l.data) : "—"}</td>
      <td style="font-family:var(--font-mono); font-weight:700;">${l.status === "isento" ? "—" : fmtBRL(l.valor)}</td>
    </tr>`).join("");
  const pix = linhaPix({ configFinanceiro: ctx.config });
  box.innerHTML = `
    <div class="kpi-grid" style="margin-bottom:12px;">
      <div class="kpi-tile"><div class="kpi-label">Pago</div><div class="kpi-value" style="font-size:22px;">${fmtBRL(d.totalPago)}</div></div>
      <div class="kpi-tile"><div class="kpi-label">Pendente</div><div class="kpi-value" style="font-size:22px; color:${d.totalPend ? "var(--danger)" : "inherit"};">${fmtBRL(d.totalPend)}</div></div>
    </div>
    ${pix && d.totalPend ? `<p class="field-hint">${escapeHtml(pix)}</p>` : ""}
    ${atleta.pagante ? "" : `<p class="field-hint">Você não está marcado como pagante — só aparecem os meses que você já pagou.</p>`}
    <div class="table-wrap"><table>
      <thead><tr><th>Mês</th><th>Situação</th><th>Pago em</th><th>Valor</th></tr></thead>
      <tbody>${rows || `<tr class="empty-row"><td colspan="4">Sem mensalidades no período.</td></tr>`}</tbody>
    </table></div>`;
}

// ----------------------------------------------------------------------------
// Desempenho: jogos, gols e assistências no total e as últimas 5 partidas em que
// o jogador esteve (relacionado, escalação inicial ou final).
// ----------------------------------------------------------------------------

const ROTULO_RESULTADO = { vitoria: ["V", "badge-ok"], empate: ["E", "badge-off"], derrota: ["D", "badge-danger"] };

function atualizarDesempenho(){
  const box = $("#me-desempenho");
  if (!box || !ctx) return;
  const { state, atletaId } = ctx;
  const realizados = jogosRealizados(state.jogos);
  const dele = realizados.filter(j => idsDaPartida(j).has(atletaId));
  const ga = golsEAssistenciasPorAtleta(realizados)[atletaId] || { gols: 0, assistencias: 0 };
  const ultimas = [...dele].sort((a, b) => (b.data || "").localeCompare(a.data || "")).slice(0, 5);

  const linhas = ultimas.map(j => {
    const adv = state.adversarios.find(a => a.id === j.adversarioId)?.nome || "Adversário";
    const r = resultadoJogo(j);
    const [letra, cls] = ROTULO_RESULTADO[r] || ["—", "badge-off"];
    const placar = r ? `${j.placarNos} x ${j.placarAdversario}` : "—";
    const desempate = desempateJogo(j);
    const meu = golsEAssistenciasPorAtleta([j])[atletaId] || { gols: 0, assistencias: 0 };
    const partes = [];
    if (meu.gols) partes.push(`⚽ ${meu.gols} ${meu.gols === 1 ? "gol" : "gols"}`);
    if (meu.assistencias) partes.push(`🅰️ ${meu.assistencias} ${meu.assistencias === 1 ? "assistência" : "assistências"}`);
    return `
      <div class="me-jogo me-jogo-linha">
        <div style="min-width:0;">
          <strong>vs ${escapeHtml(adv)}</strong>
          <div class="me-jogo-sub">${escapeHtml(formatDate(j.data))}${desempate ? ` · ${escapeHtml(desempate.texto)}` : ""}${partes.length ? ` · ${partes.join(" · ")}` : ""}</div>
        </div>
        <div class="me-jogo-res"><span class="badge ${cls}">${letra}</span> <strong style="font-family:var(--font-mono);">${placar}</strong></div>
      </div>`;
  }).join("");

  box.innerHTML = `
    <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr); margin-bottom:12px;">
      <div class="kpi-tile"><div class="kpi-label">Jogos</div><div class="kpi-value" style="font-size:24px;">${dele.length}</div></div>
      <div class="kpi-tile"><div class="kpi-label">Gols</div><div class="kpi-value" style="font-size:24px;">${ga.gols}</div></div>
      <div class="kpi-tile"><div class="kpi-label" style="letter-spacing:.03em; font-size:10px;">Assistências</div><div class="kpi-value" style="font-size:24px;">${ga.assistencias}</div></div>
    </div>
    <div class="card-sub" style="margin-bottom:4px;">Últimas ${ultimas.length || 5} partidas em que você esteve</div>
    ${linhas || `<p class="field-hint">Você ainda não tem partidas registradas.</p>`}
    <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
      <a class="btn btn-primary btn-sm" href="#retrospectiva/${escapeHtml(atletaId)}">✨ Minha retrospectiva ${anoPadraoRetrospectiva(state.jogos)}</a>
      ${temRecurso("extrato") ? `<button type="button" class="btn btn-ghost btn-sm" id="me-ver-extrato">Ver meu extrato completo de ${new Date().getFullYear()}</button>` : ""}
    </div>`;
  // Abre o extrato do próprio jogador, já com o ano atual selecionado (se houver jogos nele).
  $("#me-ver-extrato", box)?.addEventListener("click", () => {
    definirAnoExtrato(String(new Date().getFullYear()));
    location.hash = `#extrato/${atletaId}`;
  });
}

// ----------------------------------------------------------------------------
// Craque da partida: votação dos jogos com votação aberta e o último resultado.
// ----------------------------------------------------------------------------

const ddmm = (d) => d ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : "";

function atualizarCraque(){
  const box = $("#me-craque");
  if (!box || !ctx) return;
  const { state, atletaId } = ctx;
  if (state.votosCraqueErro){
    box.innerHTML = `<p class="field-hint">A votação ainda não está disponível. Avise a diretoria do time.</p>`;
    return;
  }
  const votos = state.votosCraque || [];
  const nomeAdv = (j) => state.adversarios.find(a => a.id === j.adversarioId)?.nome || "Adversário";
  const nomeAtl = (id) => state.atletas.find(a => a.id === id)?.nome || "?";
  const realizados = jogosRealizados(state.jogos).sort((a, b) => (b.data || "").localeCompare(a.data || ""));
  const abertos = realizados.filter(j => votacaoAberta(j)).slice(0, 3);
  const meuVoto = (j) => votos.find(v => v.jogoId === j.id && v.eleitorAtletaId === atletaId);

  const blocosAbertos = abertos.map(j => {
    const cand = candidatosCraque(j, state.atletas, atletaId);
    const voto = meuVoto(j);
    const qtd = votosDoJogo(j, votos).length;
    const fim = new Date(fimVotacao(j).getTime() - 60000);
    return `<div class="craque-jogo">
      <div class="craque-topo"><strong>vs ${escapeHtml(nomeAdv(j))}</strong> <span class="me-jogo-sub">${escapeHtml(formatDate(j.data))} · vota até ${ddmm(fim)} · ${qtd} voto${qtd === 1 ? "" : "s"}</span></div>
      ${cand.length ? `<div class="craque-opcoes">${cand.map(a => `<button type="button" class="btn btn-sm ${voto?.atletaId === a.id ? "btn-primary" : "btn-ghost"}" data-craque-jogo="${escapeHtml(j.id)}" data-craque-atleta="${escapeHtml(a.id)}">${voto?.atletaId === a.id ? "⭐ " : ""}${escapeHtml(a.nome)}</button>`).join("")}</div>
        <div class="field-hint" style="margin-top:6px;">${voto ? `Seu voto: <strong>${escapeHtml(nomeAtl(voto.atletaId))}</strong>. Você pode trocar até a votação fechar.` : "Toque em quem foi o craque. Não dá para votar em você mesmo."}</div>`
        : `<p class="field-hint">A escalação desse jogo ainda não foi lançada no app.</p>`}
    </div>`;
  }).join("");

  // Último jogo com votação encerrada e com votos.
  const fechado = realizados.find(j => !votacaoAberta(j) && apuracao(j, votos).length);
  let blocoResultado = "";
  if (fechado){
    const craques = craquesDoJogo(fechado, votos) || [];
    const n = apuracao(fechado, votos)[0].n;
    const eu = craques.includes(atletaId);
    blocoResultado = `<div class="craque-resultado${eu ? " craque-eu" : ""}">
      <div class="me-jogo-sub">Último craque · vs ${escapeHtml(nomeAdv(fechado))} em ${escapeHtml(formatDate(fechado.data))}</div>
      <div class="craque-nome">⭐ ${escapeHtml(craques.map(nomeAtl).join(" e "))} <span class="me-jogo-sub">(${n} voto${n === 1 ? "" : "s"})</span></div>
      ${eu ? `<div style="font-weight:600; margin-top:4px;">É você! Parabéns, craque! 🎉</div>` : ""}
    </div>`;
  }
  box.innerHTML = (blocosAbertos || `<p class="field-hint">Nenhuma votação aberta agora. A próxima abre quando a diretoria lançar o resultado do jogo.</p>`) + blocoResultado;

  $$("[data-craque-atleta]", box).forEach(b => b.addEventListener("click", async () => {
    const jogoId = b.dataset.craqueJogo, alvo = b.dataset.craqueAtleta;
    $$(`[data-craque-jogo="${jogoId}"]`, box).forEach(x => { x.disabled = true; });
    try{
      await votarCraque(jogoId, alvo, atletaId);
      toast(`Voto registrado: ${nomeAtl(alvo)}`, "ok");
    }catch(err){
      console.error(err);
      toast("Não foi possível registrar o voto. A votação pode ter fechado.", "err");
      $$(`[data-craque-jogo="${jogoId}"]`, box).forEach(x => { x.disabled = false; });
    }
  }));
}

// ----------------------------------------------------------------------------
// Conquistas: medalhas da carreira, com aviso das novas desde a última visita.
// ----------------------------------------------------------------------------

function chaveVistas(atletaId){ return `conquistas_vistas_${TEAM.id}_${atletaId}`; }

function atualizarConquistas(){
  const box = $("#me-conquistas");
  if (!box || !ctx) return;
  const { state, atletaId } = ctx;
  const { lista, total } = calcularConquistas(atletaId, state.jogos, state.votosCraque || []);
  const ok = lista.filter(c => c.ok).map(c => c.id);
  let vistas = null;
  try{ vistas = JSON.parse(localStorage.getItem(chaveVistas(atletaId)) || "null"); }catch(err){ vistas = null; }
  const novas = vistas ? lista.filter(c => c.ok && !vistas.includes(c.id)) : [];
  const primeiraVez = !vistas && total > 0;
  const fmtValor = (c) => c.campo === "melhorNota" ? (c.valor ? String(Math.round(c.valor * 10) / 10).replace(".", ",") : "0") : String(Math.min(c.valor, c.meta));

  box.innerHTML = `
    ${novas.length || primeiraVez ? `<div class="conq-aviso">
      <div><strong>${primeiraVez ? `🎉 Você já tem ${total} conquista${total === 1 ? "" : "s"}!` : `🎉 Nova${novas.length === 1 ? "" : "s"} conquista${novas.length === 1 ? "" : "s"}: ${escapeHtml(novas.map(c => `${c.emoji} ${c.nome}`).join(", "))}`}</strong></div>
      <button type="button" class="btn btn-ghost btn-sm" id="conq-ok">Legal!</button>
    </div>` : ""}
    <div class="card-sub">${total} de ${lista.length} desbloqueadas</div>
    <div class="conq-grid">${lista.map(c => `
      <div class="conq${c.ok ? " conq-ok" : ""}${novas.some(x => x.id === c.id) ? " conq-nova" : ""}" title="${escapeHtml(c.desc)}">
        <div class="conq-emoji">${c.emoji}</div>
        <div class="conq-nome">${escapeHtml(c.nome)}</div>
        <div class="conq-desc">${escapeHtml(c.desc)}</div>
        ${c.ok ? "" : `<div class="conq-prog"><span style="width:${Math.max(0, Math.min(100, Math.round(((c.valor || 0) / c.meta) * 100)))}%;"></span></div><div class="conq-desc">${fmtValor(c)} / ${c.meta}</div>`}
      </div>`).join("")}
    </div>`;
  $("#conq-ok", box)?.addEventListener("click", () => {
    try{ localStorage.setItem(chaveVistas(atletaId), JSON.stringify(ok)); }catch(err){ /* ok */ }
    atualizarConquistas();
  });
}
