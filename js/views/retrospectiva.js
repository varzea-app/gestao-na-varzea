import { TEAM, hashtags } from "../tenant.js";
import { $, escapeHtml, formatDate } from "../utils.js";
import {
  jogosRealizados, idsDaPartida, ehJogador, resultadoJogo, notasDoAtletaNoJogo, contaParaNota,
  statsPorAtleta, GOL_CONTRA_ID,
} from "../stats.js";
import { MESES } from "../filters.js";
import { temRecurso } from "../planos.js";
import { contagemCraques } from "../craque.js";
import { calcularConquistas } from "../conquistas.js";
import { openImagemModal } from "./flyer.js";

// ============================================================================
// Retrospectiva do jogador: o ano de cada um em números, com as conquistas e
// uma imagem para postar. Abre para a equipe e para os jogadores com conta.
// ============================================================================

let anoEscolhido = "";

function anosComJogos(jogos){
  return [...new Set(jogosRealizados(jogos).map(j => (j.data || "").slice(0, 4)).filter(a => /^\d{4}$/.test(a)))].sort().reverse();
}

// Em janeiro e fevereiro (pré-temporada) o padrão é o ano que passou.
export function anoPadraoRetrospectiva(jogos){
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date());
  const [ano, mes] = hoje.split("-").map(Number);
  const alvo = String(mes <= 2 ? ano - 1 : ano);
  const anos = anosComJogos(jogos);
  return anos.includes(alvo) ? alvo : (anos[0] || alvo);
}

const fmtNota = (n) => n == null ? "—" : String(Math.round(n * 10) / 10).replace(".", ",");
const pct = (n) => `${Math.round(n)}%`;
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

function maisFrequente(map){
  const e = Object.entries(map).sort((a, b) => b[1] - a[1])[0];
  return e ? { id: e[0], n: e[1] } : null;
}

// Números do jogador no ano.
export function retrospectivaDoAno(state, atletaId, ano){
  const doAno = jogosRealizados(state.jogos).filter(j => (j.data || "").startsWith(ano));
  const dele = doAno.filter(j => idsDaPartida(j).has(atletaId));
  const cont = { vitoria: 0, empate: 0, derrota: 0 };
  let gols = 0, assist = 0;
  const notas = [];
  let melhorJogo = null, jogoMaisGols = null;
  const assistiramEle = {}, eleAssistiu = {}, golsPorAdv = {}, jogosPorMes = {};
  dele.forEach(j => {
    const r = resultadoJogo(j); if (r) cont[r]++;
    let g = 0;
    (j.golsAssistencias || []).forEach(e => {
      if (e.atletaGolId === atletaId){
        g++;
        if (e.atletaAssistId) assistiramEle[e.atletaAssistId] = (assistiramEle[e.atletaAssistId] || 0) + 1;
      }
      if (e.atletaAssistId === atletaId){
        assist++;
        if (e.atletaGolId && e.atletaGolId !== GOL_CONTRA_ID) eleAssistiu[e.atletaGolId] = (eleAssistiu[e.atletaGolId] || 0) + 1;
      }
    });
    gols += g;
    if (g > 0){
      golsPorAdv[j.adversarioId] = (golsPorAdv[j.adversarioId] || 0) + g;
      if (!jogoMaisGols || g > jogoMaisGols.g) jogoMaisGols = { jogo: j, g };
    }
    if (contaParaNota(j)){
      const ns = notasDoAtletaNoJogo(j, atletaId);
      if (ns.length){
        const m = ns.reduce((t, n) => t + n, 0) / ns.length;
        notas.push(...ns);
        if (!melhorJogo || m > melhorJogo.nota) melhorJogo = { jogo: j, nota: m };
      }
    }
    const mes = Number((j.data || "").slice(5, 7));
    if (mes) jogosPorMes[mes] = (jogosPorMes[mes] || 0) + 1;
  });
  const comResultado = cont.vitoria + cont.empate + cont.derrota;
  const jogadores = (state.atletas || []).filter(ehJogador);
  const artilharia = statsPorAtleta(jogadores, doAno).filter(s => s.gols > 0).sort((a, b) => b.gols - a.gols);
  const posArt = gols > 0 ? artilharia.findIndex(s => s.gols === gols) + 1 : null;
  const craques = contagemCraques(doAno, state.votosCraque || [])[atletaId] || 0;
  const mesTop = maisFrequente(jogosPorMes);
  return {
    ano, jogosTime: doAno.length, jogos: dele.length, cont,
    aproveitamento: comResultado ? ((cont.vitoria * 3 + cont.empate) / (comResultado * 3)) * 100 : null,
    presenca: doAno.length ? (dele.length / doAno.length) * 100 : null,
    gols, assist, posArt,
    nota: notas.length ? notas.reduce((t, n) => t + n, 0) / notas.length : null,
    melhorJogo, jogoMaisGols,
    parceiroAssist: maisFrequente(assistiramEle),
    parceiroGol: maisFrequente(eleAssistiu),
    advFavorito: maisFrequente(golsPorAdv),
    mesTop: mesTop ? { mes: Number(mesTop.id), n: mesTop.n } : null,
    craques,
  };
}

export function renderRetrospectiva(root, state, atletaIdUrl){
  const anos = anosComJogos(state.jogos);
  if (!anoEscolhido || !anos.includes(anoEscolhido)) anoEscolhido = anoPadraoRetrospectiva(state.jogos);
  const jogadores = (state.atletas || []).filter(a => ehJogador(a) && !a.anonimizado)
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));
  const meuId = state.vinculo?.atletaId;
  const atletaId = (atletaIdUrl && jogadores.some(a => a.id === atletaIdUrl)) ? atletaIdUrl
    : (meuId && jogadores.some(a => a.id === meuId)) ? meuId : jogadores[0]?.id;
  const atleta = jogadores.find(a => a.id === atletaId);
  if (!atleta){
    root.innerHTML = `<div class="empty-state"><h3>Nenhum jogador cadastrado</h3></div>`;
    return;
  }
  const r = retrospectivaDoAno(state, atletaId, anoEscolhido);
  const conq = calcularConquistas(atletaId, state.jogos, state.votosCraque || []);
  const nomeAdv = (id) => state.adversarios.find(a => a.id === id)?.nome || "?";
  const nomeAtl = (id) => state.atletas.find(a => a.id === id)?.nome || "?";
  const ehEu = atletaId === meuId;

  const tile = (rotulo, valor, sub = "") => `<div class="retro-tile"><div class="retro-valor">${valor}</div><div class="retro-rotulo">${rotulo}</div>${sub ? `<div class="retro-sub">${sub}</div>` : ""}</div>`;
  const destaques = [];
  if (r.melhorJogo) destaques.push(["🌟 Melhor atuação", `Nota ${fmtNota(r.melhorJogo.nota)} contra ${escapeHtml(nomeAdv(r.melhorJogo.jogo.adversarioId))} em ${escapeHtml(formatDate(r.melhorJogo.jogo.data))}`]);
  if (r.jogoMaisGols) destaques.push(["⚽ Jogo mais goleador", `${plural(r.jogoMaisGols.g, "gol", "gols")} contra ${escapeHtml(nomeAdv(r.jogoMaisGols.jogo.adversarioId))} em ${escapeHtml(formatDate(r.jogoMaisGols.jogo.data))}`]);
  const seu = ehEu ? "seu" : "dele", seus = ehEu ? "seus" : "dele", sua = ehEu ? "sua" : "dele";
  if (r.parceiroAssist) destaques.push(["🤝 Garçom preferido", `${escapeHtml(nomeAtl(r.parceiroAssist.id))}, com ${plural(r.parceiroAssist.n, "assistência", "assistências")} para gol ${seu}`]);
  if (r.parceiroGol) destaques.push(["🎁 Parceiro de gol", `${escapeHtml(nomeAtl(r.parceiroGol.id))}, ${plural(r.parceiroGol.n, "gol", "gols")} com assistência ${sua}`]);
  if (r.advFavorito) destaques.push(["🎯 Freguês", `${escapeHtml(nomeAdv(r.advFavorito.id))}: ${plural(r.advFavorito.n, "gol", "gols")} ${seus}`]);
  if (r.mesTop) destaques.push(["📅 Mês mais ativo", `${MESES[r.mesTop.mes - 1]}, com ${plural(r.mesTop.n, "jogo", "jogos")}`]);
  if (r.craques) destaques.push(["⭐ Craque da partida", `${plural(r.craques, "vez", "vezes")}, eleito pelos companheiros`]);
  if (r.posArt) destaques.push(["🏅 Artilharia do elenco", `${r.posArt}º lugar no ano`]);
  if (!destaques.length && r.jogos) destaques.push(["👟 Em campo", `${ehEu ? "Você esteve" : "Esteve"} em ${plural(r.jogos, "jogo", "jogos")} do time`]);

  root.innerHTML = `
    <div class="topbar">
      <div>
        <div class="eyebrow">Relatórios</div>
        <h1>Retrospectiva</h1>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <a href="#relatorios" class="btn btn-ghost btn-sm">&larr; Relatórios</a>
      </div>
    </div>
    <div class="rank-filtros" style="max-width:520px;">
      <div class="field"><label>Jogador</label>
        <select id="retro-atleta">${jogadores.map(a => `<option value="${escapeHtml(a.id)}" ${a.id === atletaId ? "selected" : ""}>${escapeHtml(a.nome)}${a.id === meuId ? " (você)" : ""}</option>`).join("")}</select></div>
      <div class="field"><label>Ano</label>
        <select id="retro-ano">${(anos.length ? anos : [anoEscolhido]).map(a => `<option value="${a}" ${a === anoEscolhido ? "selected" : ""}>${a}</option>`).join("")}</select></div>
    </div>

    <div class="retro-hero">
      <div class="retro-hero-eyebrow">${ehEu ? "Sua temporada" : "Temporada"} ${escapeHtml(anoEscolhido)}</div>
      <div class="retro-hero-nome">${escapeHtml(atleta.nome)}</div>
      <div class="retro-hero-sub">${r.jogos ? `${plural(r.jogos, "jogo", "jogos")} de ${r.jogosTime} do time${r.presenca != null ? ` · ${pct(r.presenca)} de presença` : ""}` : `Nenhum jogo registrado em ${escapeHtml(anoEscolhido)}.`}</div>
    </div>

    ${r.jogos ? `
    <div class="retro-grid">
      ${tile("Jogos", r.jogos)}
      ${tile("Gols", r.gols)}
      ${tile("Assistências", r.assist)}
      ${tile("Nota média", fmtNota(r.nota))}
      ${tile("Vitórias", r.cont.vitoria, `${r.cont.empate}E · ${r.cont.derrota}D`)}
      ${tile("Aproveitamento", r.aproveitamento != null ? pct(r.aproveitamento) : "—", ehEu ? "com você em campo" : "com ele em campo")}
    </div>
    <div class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">Destaques do ano</h2>
      ${destaques.map(([t, d]) => `<div class="retro-destaque"><strong>${t}</strong><span>${d}</span></div>`).join("")}
    </div>` : ""}

    <div class="card card-pad" style="margin-bottom:16px;">
      <h2 class="card-title">🏅 Conquistas</h2>
      <div class="card-sub">${conq.total} de ${conq.lista.length} na carreira no time</div>
      <div class="conq-linha">${conq.lista.filter(c => c.ok).map(c => `<span class="conq-chip" title="${escapeHtml(c.desc)}">${c.emoji} ${escapeHtml(c.nome)}</span>`).join("") || `<span class="field-hint">Nenhuma ainda.</span>`}</div>
    </div>

    ${r.jogos && temRecurso("flyer") ? `<button type="button" class="btn btn-primary" id="retro-imagem">Gerar imagem da retrospectiva</button>` : ""}
  `;

  $("#retro-atleta", root)?.addEventListener("change", (e) => { location.hash = `#retrospectiva/${e.target.value}`; });
  $("#retro-ano", root)?.addEventListener("change", (e) => { anoEscolhido = e.target.value; renderRetrospectiva(root, state, atletaId); });
  $("#retro-imagem", root)?.addEventListener("click", () => abrirImagem(atleta, r, conq, nomeAdv, nomeAtl));
}

function abrirImagem(atleta, r, conq, nomeAdv, nomeAtl){
  const legenda = [
    `✨ Retrospectiva ${r.ano} — ${atleta.nome} | ${TEAM.nome}`, "",
    `👟 ${plural(r.jogos, "jogo", "jogos")}`,
    `⚽ ${plural(r.gols, "gol", "gols")} · 🅰️ ${plural(r.assist, "assistência", "assistências")}`,
    r.nota != null ? `⭐ Nota média ${fmtNota(r.nota)}` : "",
    r.aproveitamento != null ? `📈 ${pct(r.aproveitamento)} de aproveitamento em campo` : "",
    r.craques ? `🏆 Craque da partida ${plural(r.craques, "vez", "vezes")}` : "",
    conq.total ? `🏅 ${plural(conq.total, "conquista", "conquistas")}` : "",
    "", hashtags(),
  ].filter((l, i, arr) => l !== "" || (arr[i - 1] !== "")).join("\n");
  openImagemModal({
    titulo: "Imagem da retrospectiva",
    arquivo: `retrospectiva-${r.ano}-${(atleta.nome || "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    comFoto: true,
    legenda,
    extras: { moldura: true, legendaEditavel: true },
    render: (e) => {
      const story = e.formato === "story";
      const ph = story ? 360 : 230;
      const quadro = e.foto
        ? `<img src="${e.foto}" style="width:${ph}px; height:${ph}px; object-fit:cover; border-radius:50%; border:10px solid ${e.A};">`
        : "";
      const t = (rot, val) => `<div style="background:${e.A}1f; border:2px solid ${e.A}55; border-radius:28px; padding:${story ? 30 : 20}px 10px; text-align:center;">
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${story ? 120 : 92}px; line-height:1; color:${e.A};">${val}</div>
          <div style="font-size:${story ? 28 : 24}px; letter-spacing:.14em; margin-top:6px; color:${e.T.muted2};">${rot}</div>
        </div>`;
      const extras = [
        r.craques ? `⭐ CRAQUE DA PARTIDA ${r.craques}x` : "",
        r.melhorJogo ? `🌟 MELHOR NOTA ${fmtNota(r.melhorJogo.nota)} VS ${escapeHtml(nomeAdv(r.melhorJogo.jogo.adversarioId).toUpperCase())}` : "",
        conq.total ? `🏅 ${conq.total} CONQUISTA${conq.total === 1 ? "" : "S"}` : "",
      ].filter(Boolean);
      return `<div style="${e.base}">${e.cantos}${e.topo}
        <div style="text-align:center;">
          <div style="font-size:${story ? 34 : 28}px; letter-spacing:.3em; color:${e.T.muted2};">RETROSPECTIVA ${escapeHtml(r.ano)}</div>
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${(atleta.nome || "").length > 14 ? (story ? 110 : 96) : (story ? 150 : 124)}px; line-height:1; margin-top:10px;">${escapeHtml((atleta.nome || "").toUpperCase())}</div>
        </div>
        ${quadro}
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:${story ? 26 : 18}px; width:100%;">
          ${t("JOGOS", r.jogos)}${t("GOLS", r.gols)}${t("ASSISTÊNCIAS", r.assist)}${t("NOTA MÉDIA", fmtNota(r.nota))}
        </div>
        ${extras.length ? `<div style="text-align:center; font-family:'Bebas Neue',sans-serif; font-size:${story ? 46 : 38}px; letter-spacing:.06em; line-height:1.35; color:${e.A};">${extras.join("<br>")}</div>` : ""}
        ${e.rodape}
      </div>`;
    },
  });
}
