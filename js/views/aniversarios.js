import { TEAM, hashtags } from "../tenant.js";
import { $, $$, escapeHtml } from "../utils.js";
import { listenAniversarios } from "../db.js";
import { MESES } from "../filters.js";
import { temRecurso } from "../planos.js";
import { openImagemModal } from "./flyer.js";

// ============================================================================
// Aniversários do elenco — visível para a equipe e para os jogadores com conta
// vinculada. Só dia e mês (o ano e a idade continuam privados).
// ============================================================================

let unsub = null;
let lista = [];
let carregado = false;
let erro = false;

function parar(){
  if (unsub){ unsub(); unsub = null; }
  carregado = false; lista = []; erro = false;
}

const dd = (n) => String(n).padStart(2, "0");
const iniciais = (nome) => (nome || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join("").toUpperCase();

function hojeSP(){
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [, m, d] = p.split("-").map(Number);
  return { mes: m, dia: d };
}

// Aniversariantes (só atletas ativos), com o nome do cadastro público.
function aniversariantes(state){
  const porId = Object.fromEntries((state.atletas || []).filter(a => a.ativo !== false && !a.anonimizado).map(a => [a.id, a]));
  return lista.filter(x => porId[x.id] && x.mes >= 1 && x.mes <= 12)
    .map(x => ({ id: x.id, dia: x.dia, mes: x.mes, nome: porId[x.id].nome || "?", numero: porId[x.id].numero }))
    .sort((a, b) => a.mes - b.mes || a.dia - b.dia || a.nome.localeCompare(b.nome, "pt-BR"));
}

export function renderAniversarios(root, state){
  if (!unsub){
    unsub = listenAniversarios((items, err) => {
      lista = items; erro = !!err; carregado = true;
      if (location.hash.startsWith("#aniversarios")) desenhar(root, state);
      else parar();
    });
  }
  desenhar(root, state);
}

function desenhar(root, state){
  if (!carregado){ root.innerHTML = `<div class="loader">Carregando…</div>`; return; }
  const hoje = hojeSP();
  const todos = aniversariantes(state);
  const doMes = todos.filter(x => x.mes === hoje.mes);
  const deHoje = doMes.filter(x => x.dia === hoje.dia);
  const ativos = (state.atletas || []).filter(a => a.ativo !== false && !a.anonimizado);
  const semData = ativos.length - todos.length;
  const podeImagem = temRecurso("flyer");

  const meses = MESES.map((nome, i) => {
    const mes = i + 1;
    const itens = todos.filter(x => x.mes === mes);
    const atual = mes === hoje.mes;
    return `
      <div class="aniv-mes${atual ? " aniv-mes-atual" : ""}">
        <div class="aniv-mes-topo"><strong>${escapeHtml(nome)}</strong>${atual ? `<span class="aniv-selo">Mês atual</span>` : ""}<span class="aniv-qtd">${itens.length || "—"}</span></div>
        ${itens.length ? itens.map(x => {
          const ehHoje = atual && x.dia === hoje.dia;
          const passou = atual && x.dia < hoje.dia;
          return `<div class="aniv-linha${ehHoje ? " aniv-hoje" : ""}${passou ? " aniv-passou" : ""}">
            <span class="aniv-dia">${dd(x.dia)}/${dd(x.mes)}</span>
            <span class="aniv-nome">${escapeHtml(x.nome)}${x.numero != null ? ` <span class="aniv-num">#${escapeHtml(String(x.numero))}</span>` : ""}</span>
            ${ehHoje ? `<span class="aniv-hoje-tag">🎂 Hoje!</span>` : ""}
            ${ehHoje && podeImagem ? `<button type="button" class="btn btn-ghost btn-sm" data-parabens="${escapeHtml(x.id)}">Card</button>` : ""}
          </div>`;
        }).join("") : `<div class="aniv-vazio">Nenhum aniversariante</div>`}
      </div>`;
  }).join("");

  root.innerHTML = `
    <div class="topbar">
      <div>
        <div class="eyebrow">Elenco</div>
        <h1>Aniversários</h1>
      </div>
    </div>
    <div class="manchete">
      <div class="manchete-eyebrow">${escapeHtml(MESES[hoje.mes - 1])}</div>
      <div class="manchete-titulo">${deHoje.length ? `Hoje é aniversário de ${escapeHtml(deHoje.map(x => x.nome).join(", "))} 🎂` : doMes.length ? `${doMes.length} aniversariante${doMes.length === 1 ? "" : "s"} no mês` : "Nenhum aniversariante neste mês"}</div>
      <div class="manchete-sub">${todos.length} jogador${todos.length === 1 ? "" : "es"} com aniversário informado. Só o dia e o mês aparecem aqui; o ano fica privado.</div>
    </div>
    ${erro ? `<div class="card card-pad" style="margin-bottom:12px;">Não foi possível carregar os aniversários agora.</div>` : ""}
    ${state.isAuthorized && semData > 0 ? `<p class="field-hint" style="margin:0 0 12px;">${semData} atleta${semData === 1 ? "" : "s"} ativo${semData === 1 ? "" : "s"} sem data de nascimento. Preencha em <a href="#atletas">Cadastros &gt; Atletas</a> ou peça para cada um preencher no Meu espaço.</p>` : ""}
    ${state.isJogador && !todos.some(x => x.id === state.vinculo?.atletaId) ? `<p class="field-hint" style="margin:0 0 12px;">Seu aniversário ainda não aparece. Preencha a data de nascimento no <a href="#meu-espaco">Meu espaço</a>.</p>` : ""}
    ${podeImagem && todos.length ? `<div style="display:flex; gap:8px; flex-wrap:wrap; margin:0 0 16px;">
      <button type="button" class="btn btn-primary btn-sm" id="aniv-img-mes">Imagem dos aniversariantes do mês</button>
      <button type="button" class="btn btn-ghost btn-sm" id="aniv-img-parabens">Card de parabéns</button>
    </div>` : ""}
    <div class="aniv-grid">${meses}</div>
  `;

  $("#aniv-img-mes", root)?.addEventListener("click", () => abrirImagemMes(todos, hoje.mes));
  $("#aniv-img-parabens", root)?.addEventListener("click", () => abrirParabens(todos, deHoje[0]?.id || doMes[0]?.id || proximo(todos, hoje)?.id));
  $$("[data-parabens]", root).forEach(b => b.addEventListener("click", () => abrirParabens(todos, b.dataset.parabens)));
}

// Próximo aniversário a partir de hoje (para o padrão do card de parabéns).
function proximo(todos, hoje){
  return todos.find(x => x.mes > hoje.mes || (x.mes === hoje.mes && x.dia >= hoje.dia)) || todos[0];
}

function abrirImagemMes(todos, mesPadrao){
  const legenda = (sel) => {
    const mes = Number(sel) || mesPadrao;
    const itens = todos.filter(x => x.mes === mes);
    return [`🎉 Aniversariantes de ${MESES[mes - 1]} — ${TEAM.nome} 🎂`, "",
      ...(itens.length ? itens.map(x => `🎈 ${dd(x.dia)}/${dd(x.mes)} — ${x.nome}`) : ["Nenhum aniversariante neste mês."]),
      "", "Parabéns, guerreiros! Muita saúde e muitos gols! ⚽", "", hashtags()].join("\n");
  };
  openImagemModal({
    titulo: "Aniversariantes do mês",
    arquivo: `aniversariantes-${TEAM.id}`,
    selecao: { label: "Mês", padrao: String(mesPadrao), opcoes: MESES.map((m, i) => ({ value: String(i + 1), label: `${m} (${todos.filter(x => x.mes === i + 1).length})` })) },
    legenda,
    extras: { moldura: true, legendaEditavel: true },
    render: (e) => {
      const mes = Number(e.selecaoId) || mesPadrao;
      const itens = todos.filter(x => x.mes === mes);
      const story = e.formato === "story";
      const n = itens.length;
      const fs = n <= 4 ? (story ? 92 : 80) : n <= 7 ? (story ? 76 : 62) : n <= 10 ? (story ? 62 : 48) : (story ? 50 : 38);
      const pad = Math.round(fs * (story ? 0.32 : 0.2));
      const linhas = n ? itens.map(x => `
        <div style="display:flex; align-items:center; gap:${Math.round(fs * 0.45)}px; width:100%; padding:${pad}px 0; border-bottom:2px solid ${e.A}33;">
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${fs}px; color:${e.A}; line-height:1; width:${Math.round(fs * 2.6)}px; flex-shrink:0;">${dd(x.dia)}/${dd(x.mes)}</div>
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${fs}px; line-height:1; letter-spacing:.02em; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(x.nome.toUpperCase())}</div>
          <div style="font-size:${Math.round(fs * 0.6)}px;">🎂</div>
        </div>`).join("")
        : `<div style="font-size:44px; color:${e.T.muted2}; text-align:center;">Nenhum aniversariante neste mês</div>`;
      return `<div style="${e.base}">${e.cantos}${e.topo}
        <div style="text-align:center;">
          <div style="font-size:${story ? 110 : 90}px; line-height:1;">🎉</div>
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${story ? 104 : 88}px; letter-spacing:.12em; color:${e.A}; line-height:1; margin-top:10px;">ANIVERSARIANTES</div>
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${story ? 74 : 60}px; letter-spacing:.2em; line-height:1; margin-top:8px;">DE ${escapeHtml(MESES[mes - 1].toUpperCase())}</div>
        </div>
        <div style="width:100%;">${linhas}</div>
        ${e.rodape}
      </div>`;
    },
  });
}

function abrirParabens(todos, idPadrao){
  const porId = Object.fromEntries(todos.map(x => [x.id, x]));
  const padrao = porId[idPadrao] ? idPadrao : todos[0]?.id;
  openImagemModal({
    titulo: "Card de parabéns",
    arquivo: `parabens-${TEAM.id}`,
    comFoto: true,
    selecao: { label: "Aniversariante", padrao, opcoes: todos.map(x => ({ value: x.id, label: `${dd(x.dia)}/${dd(x.mes)} — ${x.nome}` })) },
    legenda: (sel, { frase } = {}) => {
      const x = porId[sel] || porId[padrao];
      return [`🎂 Hoje é dia de festa no ${TEAM.nome}!`, "", `Feliz aniversário, ${x.nome}! 🎉`, frase || "Muita saúde, alegria e muitos gols! ⚽", "", hashtags()].join("\n");
    },
    extras: { moldura: true, frase: "Muita saúde, alegria e muitos gols!", legendaEditavel: true },
    render: (e) => {
      const x = porId[e.selecaoId] || porId[padrao];
      const story = e.formato === "story";
      const ph = story ? 640 : 440;
      const quadro = e.foto
        ? `<img src="${e.foto}" style="width:${ph}px; height:${ph}px; object-fit:cover; border-radius:50%; border:12px solid ${e.A};">`
        : `<div style="width:${ph}px; height:${ph}px; border-radius:50%; border:12px solid ${e.A}; display:flex; align-items:center; justify-content:center; font-family:'Bebas Neue',sans-serif; font-size:${Math.round(ph * 0.42)}px; color:${e.A};">${escapeHtml(iniciais(x.nome))}</div>`;
      const nomeFs = x.nome.length > 14 ? (story ? 104 : 92) : (story ? 140 : 120);
      return `<div style="${e.base}">${e.cantos}${e.topo}
        <div style="text-align:center;">
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${story ? 108 : 92}px; letter-spacing:.12em; color:${e.A}; line-height:1;">FELIZ ANIVERSÁRIO</div>
          <div style="font-size:${story ? 60 : 48}px; margin-top:8px;">🎂 🎉 🎈</div>
        </div>
        ${quadro}
        <div style="text-align:center; max-width:100%;">
          <div style="font-family:'Bebas Neue',sans-serif; font-size:${nomeFs}px; line-height:1; letter-spacing:.02em;">${escapeHtml(x.nome.toUpperCase())}</div>
          <div style="font-size:${story ? 40 : 34}px; color:${e.A}; letter-spacing:.14em; margin-top:12px;">${dd(x.dia)} DE ${escapeHtml(MESES[x.mes - 1].toUpperCase())}</div>
          <div style="font-size:${story ? 40 : 34}px; color:${e.T.muted2}; margin-top:18px;">${escapeHtml(e.frase || "Muita saúde, alegria e muitos gols!")}</div>
        </div>
        ${e.rodape}
      </div>`;
    },
  });
}
