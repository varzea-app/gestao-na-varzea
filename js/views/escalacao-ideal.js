import { TEAM, hashtags } from "../tenant.js";
import { $, $$, escapeHtml, fmt1, toast, reRenderKeepingFocus, formatDate } from "../utils.js";
import { listenPresencas } from "../db.js";
import { openImagemModal } from "./flyer.js";
import { mediaNotaAtleta, notasPorPosicao, jogosRealizados, ehJogador } from "../stats.js";
import { filtrarPorPeriodo, anosDisponiveis, MESES, filtrarPorQuadro, quadroChipsHtml, wireQuadroChips } from "../filters.js";
import { SIGLAS, idModalidade, jogadoresEmCampo, posicoesProximas, posicaoNaModalidade } from "../modalidade.js";

// Cada formação lista as linhas do campo (do ataque para o goleiro) e, para
// cada linha, as vagas da esquerda para a direita. Cada vaga diz quais posições
// jogadas podem ocupá-la: laterais nas pontas da defesa, zagueiros no centro,
// etc. Linhas com `ordenar` misturam volantes e meias; depois de escolhidos,
// os meias vão para as pontas e os volantes para o centro.
const ATA = ["Atacante"], MEIO = ["Volante", "Meia"], ZAG = ["Zagueiro"], LAT = ["Lateral"], GOL = ["Goleiro"], SEG = ["Meia", "Atacante"], MEI = ["Meia"], VOL = ["Volante"];
const FORMATIONS_CAMPO = {
  "4-3-3": [
    { label: "Ataque", slots: [ATA, ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [LAT, ZAG, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "4-4-2": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [LAT, ZAG, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  // Variantes do 4-4-2: o meio-campo deixa de ser uma linha única e passa a
  // ter funções definidas (volante só na vaga de volante, meia só na de meia).
  // `espalhada` abre a linha para as pontas do campo.
  "4-4-2 Losango": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meia ofensivo", slots: [MEI] },
    { label: "Meias", slots: [MEI, MEI], espalhada: true },
    { label: "Volante", slots: [VOL] },
    { label: "Defesa", slots: [LAT, ZAG, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "4-4-2 Volantes": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meias", slots: [MEI, MEI], espalhada: true },
    { label: "Volantes", slots: [VOL, VOL] },
    { label: "Defesa", slots: [LAT, ZAG, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "3-5-2": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [ZAG, ZAG, ZAG] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "4-3-2-1": [
    { label: "Ataque", slots: [ATA] },
    { label: "Segunda linha", slots: [SEG, SEG] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [LAT, ZAG, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "3-4-3": [
    { label: "Ataque", slots: [ATA, ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [ZAG, ZAG, ZAG] },
    { label: "Goleiro", slots: [GOL] },
  ],
};

// Society (7 jogadores: goleiro + 6 na linha), com as mesmas posições do campo.
const FORMATIONS_SOCIETY = {
  "2-3-1": [
    { label: "Ataque", slots: [ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [ZAG, ZAG] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "3-2-1": [
    { label: "Ataque", slots: [ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [LAT, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "2-2-2": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO, MEIO], ordenar: true },
    { label: "Defesa", slots: [ZAG, ZAG] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "3-1-2": [
    { label: "Ataque", slots: [ATA, ATA] },
    { label: "Meio-campo", slots: [MEIO], ordenar: true },
    { label: "Defesa", slots: [LAT, ZAG, LAT] },
    { label: "Goleiro", slots: [GOL] },
  ],
};

// Futsal (5 jogadores: goleiro, fixo, duas alas e pivô).
const FIXO = ["Fixo"], ALA = ["Ala"], PIVO = ["Pivô"];
const FORMATIONS_FUTSAL = {
  "1-2-1": [
    { label: "Pivô", slots: [PIVO] },
    { label: "Alas", slots: [ALA, ALA] },
    { label: "Fixo", slots: [FIXO] },
    { label: "Goleiro", slots: [GOL] },
  ],
  "2-2": [
    { label: "Ataque", slots: [ALA, PIVO] },
    { label: "Defesa", slots: [ALA, FIXO] },
    { label: "Goleiro", slots: [GOL] },
  ],
};

function formacoesDaModalidade(){
  const m = idModalidade();
  return m === "futsal" ? FORMATIONS_FUTSAL : m === "society" ? FORMATIONS_SOCIETY : FORMATIONS_CAMPO;
}

// Abreviações usadas no campo (mais legíveis no espaço apertado dos "dots" de jogador).
export const abrevPosicao = (pos) => SIGLAS[pos] || pos;

let formacaoAtual = "4-3-3"; // ajustada à modalidade ao desenhar a tela
// Critério da escalação: "jogada" = nota na posição em que o atleta foi escalado
// nas partidas (com a posição cadastrada como 2º critério); "cadastro" = só a
// posição cadastrada no elenco, com a nota média geral do atleta.
let criterio = "jogada";

// Simulação com os confirmados da próxima partida agendada: quando ligada, só
// entram no cálculo os jogadores que responderam "Vou" no link de presença.
let soConfirmados = false;
let presUnsub = null;
let presJogoId = null;
let presProx = null; // null = ainda carregando
let presAssin = "";

// Posições "vizinhas", usadas só no último recurso (jogador fora de posição).
let filtroAno = "";
let filtroMes = "";
const excluidos = new Set();

// Arranjo manual dos jogadores em campo: um array com 1 posição por vaga do
// campo (mesma ordem/linhas da formação), guardando o id do atleta (ou null
// pra vaga em aberto). Começa como null — nesse caso é preenchido com a
// sugestão automática. Depois que o usuário troca dois jogadores de lugar,
// esse arranjo passa a mandar na exibição, até a formação/filtro/seleção
// mudar (aí é reiniciado) ou o usuário pedir pra restaurar a sugestão.
let ordem = null;
let consideradosAberto = false;
let selecionadoIdx = null;
let selecionadoBanco = null; // id do atleta do banco escolhido para entrar

function resetArranjoManual(){
  ordem = null;
  selecionadoIdx = null;
  selecionadoBanco = null;
}

// Acha a melhor posição/nota de um atleta dentro do "pool" de posições de
// uma linha específica — usado tanto na sugestão automática quanto pra
// recalcular o rótulo de um jogador que foi movido manualmente pra outra linha.
function melhorParaLinha(atletaId, linha, notasPos, atletasConsiderados, jogosFiltrados){
  const porPosicao = notasPos[atletaId];
  let best = null;
  if (porPosicao){
    linha.positions.forEach(pos => {
      const stat = porPosicao[pos];
      if (stat && (!best || stat.media > best.media)){
        best = { posicaoJogada: pos, media: stat.media, qtd: stat.qtd };
      }
    });
  }
  if (best) return best;
  // Sem estatística nessa linha (ex: jogador movido manualmente pra uma linha
  // em que nunca atuou) — cai pra média geral do atleta, com a posição de cadastro.
  const atleta = atletasConsiderados.find(a => a.id === atletaId);
  const overall = mediaNotaAtleta(atletaId, jogosFiltrados);
  return { posicaoJogada: atleta?.posicao || "—", media: overall.media, qtd: overall.qtd };
}

// Posição em que o jogador está ATUANDO na escalação montada (a vaga do campo),
// e não a do cadastro. Vaga de uma posição só (GOL, ZAG, LAT, ATA...) = essa posição.
// No meio-campo (Volante/Meia), as pontas são MEI e o centro é VOL (3+ jogadores
// na linha); nos demais casos usa a posição do jogador, se couber na vaga.
function posicaoNaVaga(linha, i, info, atleta){
  const pos = linha.slots[i];
  if (pos.length === 1) return pos[0];
  const n = linha.slots.length;
  if (pos.includes("Volante") && pos.includes("Meia") && n >= 3) return (i === 0 || i === n - 1) ? "Meia" : "Volante";
  if (pos.includes(info.posicaoJogada)) return info.posicaoJogada;
  if (pos.includes(atleta?.posicao)) return atleta.posicao;
  return pos[pos.length - 1];
}

// Gera uma imagem (PNG) do campo com a escalação ideal e compartilha (Web
// Share API, quando disponível) ou baixa o arquivo. Renderiza numa cópia
// fora da tela, forçando o layout "desktop" (windowWidth maior) pra imagem
// sair sempre nítida e legível, mesmo se o usuário estiver no celular.
async function compartilharImagemEscalacao(linhasHtml, formacao){
  if (typeof html2canvas !== "function"){
    toast("Não foi possível gerar a imagem (recurso indisponível).", "err");
    return;
  }
  const card = document.createElement("div");
  card.style.cssText = "position:fixed; left:-9999px; top:0; width:520px; background:#fff; padding:22px; font-family:'Inter',system-ui,sans-serif;";
  card.innerHTML = `
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:16px;">
      <img src="${TEAM.escudo}" crossorigin="anonymous" style="width:38px; height:38px; border-radius:50%; object-fit:cover;">
      <div>
        <div style="font-family:'Bebas Neue',sans-serif; font-size:22px; letter-spacing:.03em; color:#141414; line-height:1;">${TEAM.nomeUpperHtml}</div>
        <div style="font-size:11px; color:#5B6470; margin-top:2px;">Escalação ideal — formação ${escapeHtml(formacao)}</div>
      </div>
    </div>
    <div class="pitch-board" style="min-height:auto;">${linhasHtml}</div>
  `;
  document.body.appendChild(card);

  try{
    const canvas = await html2canvas(card, { backgroundColor: "#ffffff", scale: 2, windowWidth: 1000, useCORS: true });
    card.remove();

    canvas.toBlob(async (blob) => {
      if (!blob){
        toast("Não foi possível gerar a imagem.", "err");
        return;
      }
      const file = new File([blob], `escalacao-ideal-${formacao}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })){
        try{
          await navigator.share({ files: [file], title: "Escalação ideal", text: `Escalação ideal — ${TEAM.nome} (${formacao})` });
          return;
        }catch(err){
          if (err?.name === "AbortError") return; // usuário cancelou o compartilhamento
          console.error(err);
        }
      }
      // Sem suporte a compartilhar arquivos (ou falhou) — baixa a imagem direto.
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `escalacao-ideal-${formacao}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("Imagem salva!", "ok");
    }, "image/png");
  }catch(err){
    card.remove();
    console.error(err);
    toast("Erro ao gerar a imagem: " + err.message, "err");
  }
}


// ---------------------------------------------------------------------------
// Imagem para compartilhar: 3 modelos (Campo, Lista e Cartões), todos com
// os suplentes (quem ficou fora do time titular).
// ---------------------------------------------------------------------------
function abrirImagemEscalacao({ formacao, titulo, periodo, linhas, suplentes }){
  const chipSup = (x, e, tam) => `<span style="display:inline-block; font-size:${tam}px; padding:6px 16px; border:2px solid ${e.A}88; border-radius:999px; margin:5px;">${x.numero != null ? `<strong style="color:${e.A};">${escapeHtml(String(x.numero))}</strong> ` : ""}${escapeHtml(x.nome)}${x.pos ? ` <span style="color:${e.T.muted2};">${escapeHtml(x.pos)}</span>` : ""}</span>`;
  const blocoSuplentes = (e, tam = 26) => suplentes.length ? `
    <div style="width:100%; text-align:center;">
      <div style="font-family:'Bebas Neue',sans-serif; font-size:40px; letter-spacing:.2em; color:${e.A}; margin-bottom:4px;">SUPLENTES</div>
      <div>${suplentes.map(x => chipSup(x, e, tam)).join("")}</div>
    </div>` : "";
  const cabecalho = (e) => `
    <div style="text-align:center;">
      <div style="font-family:'Bebas Neue',sans-serif; font-size:${titulo.length > 22 ? 58 : 84}px; letter-spacing:.14em; color:${e.A}; line-height:1;">${escapeHtml(titulo)}</div>
      <div style="font-size:34px; margin-top:6px; color:${e.T.muted2};">${escapeHtml(formacao)} · ${escapeHtml(periodo)}</div>
    </div>`;
  const nota = (v) => v == null ? "" : fmt1(v);

  const modeloCampo = (e) => {
    const alto = e.H > 1500 ? 1050 : 660;
    const linhasHtml = linhas.map(l => `
      <div style="display:flex; justify-content:space-around; position:relative; z-index:1;">
        ${l.jogadores.map(j => `
          <div style="width:${Math.floor(940 / Math.max(l.jogadores.length, 3))}px; text-align:center;">
            <div style="width:62px; height:62px; border-radius:50%; background:#fff; color:#111; font-weight:700; font-size:28px; display:flex; align-items:center; justify-content:center; margin:0 auto 4px;">${escapeHtml(j.numero != null ? String(j.numero) : "•")}</div>
            <div style="font-size:28px; font-weight:700; color:#fff; line-height:1.1; text-shadow:0 2px 4px rgba(0,0,0,.5);">${escapeHtml(j.nome)}</div>
            <div style="font-size:21px; color:#ffe27a;">${escapeHtml(j.pos)}${j.nota != null ? ` · ${nota(j.nota)}` : ""}</div>
          </div>`).join("")}
      </div>`).join("");
    return `<div style="${e.base}">${e.cantos}${e.topo}${cabecalho(e)}
      <div style="width:100%; height:${alto}px; border-radius:28px; background:linear-gradient(180deg,#217f41,#14602e); border:4px solid rgba(255,255,255,.6); position:relative; display:flex; flex-direction:column; justify-content:space-around; padding:18px 8px; box-sizing:border-box;">
        <div style="position:absolute; left:0; right:0; top:50%; height:3px; background:rgba(255,255,255,.4);"></div>
        <div style="position:absolute; left:50%; top:50%; width:170px; height:170px; border:3px solid rgba(255,255,255,.4); border-radius:50%; transform:translate(-50%,-50%);"></div>
        ${linhasHtml}
      </div>
      ${blocoSuplentes(e)}
      ${e.rodape}</div>`;
  };

  const modeloLista = (e) => {
    const lin = linhas.map(l => `
      <div style="width:100%; display:flex; align-items:center; gap:24px; padding:16px 0; border-bottom:2px solid ${e.A}44;">
        <div style="font-family:'Bebas Neue',sans-serif; font-size:38px; letter-spacing:.12em; color:${e.A}; width:210px; flex-shrink:0;">${escapeHtml(l.label.toUpperCase())}</div>
        <div style="flex:1; display:flex; flex-wrap:wrap; gap:6px 30px;">
          ${l.jogadores.map(j => `<div><span style="font-family:'Bebas Neue',sans-serif; font-size:56px; line-height:1;">${escapeHtml(j.nome.toUpperCase())}</span> <span style="font-size:22px; color:${e.T.muted2};">${escapeHtml(j.pos)}${j.nota != null ? ` · ${nota(j.nota)}` : ""}</span></div>`).join("")}
        </div>
      </div>`).join("");
    return `<div style="${e.base}">${e.cantos}${e.topo}${cabecalho(e)}
      <div style="width:100%;">${lin}</div>
      ${blocoSuplentes(e)}
      ${e.rodape}</div>`;
  };

  const modeloCartoes = (e) => {
    const lin = linhas.map(l => `
      <div style="display:flex; justify-content:center; gap:16px; width:100%;">
        ${l.jogadores.map(j => `
          <div style="width:${Math.min(220, Math.floor(980 / l.jogadores.length) - 16)}px; border:3px solid ${e.A}; border-radius:18px; padding:12px 8px; text-align:center; box-sizing:border-box; background:rgba(255,255,255,.05);">
            <div style="font-family:'Bebas Neue',sans-serif; font-size:54px; color:${e.A}; line-height:1;">${escapeHtml(j.numero != null ? String(j.numero) : "•")}</div>
            <div style="font-size:30px; font-weight:700; line-height:1.1;">${escapeHtml(j.nome)}</div>
            <div style="font-size:21px; color:${e.T.muted2};">${escapeHtml(j.pos)}${j.nota != null ? ` · ${nota(j.nota)}` : ""}</div>
          </div>`).join("")}
      </div>`).join("");
    return `<div style="${e.base}">${e.cantos}${e.topo}${cabecalho(e)}
      <div style="width:100%; display:flex; flex-direction:column; gap:${e.H > 1500 ? 34 : 16}px;">${lin}</div>
      ${blocoSuplentes(e)}
      ${e.rodape}</div>`;
  };

  // Lista "XI inicial": goleiro primeiro, depois defesa, meio e ataque, com o
  // escudo do time grande ao lado, centralizado na altura da lista.
  const modeloXI = (e) => {
    const story = e.H > 1500;
    const fs = story ? 74 : 52;
    const ordemXI = [...linhas].reverse().flatMap(l => l.jogadores);
    const itens = ordemXI.map(j => `
      <div style="display:flex; align-items:baseline; gap:22px; padding:${story ? 10 : 4}px 0;">
        <span style="font-family:'Bebas Neue',sans-serif; font-size:${Math.round(fs * 0.8)}px; color:${e.A}; width:${Math.round(fs * 1.9)}px; flex-shrink:0; letter-spacing:.06em;">${escapeHtml(j.pos || "")}</span>
        <span style="font-family:'Bebas Neue',sans-serif; font-size:${fs}px; line-height:1.05; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(j.nome.toUpperCase())}</span>
      </div>`).join("");
    return `<div style="${e.base}">${e.cantos}${e.topo}${cabecalho(e)}
      <div style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:20px;">
        <div style="flex:1; min-width:0;">${itens}</div>
        <div style="flex:0 0 ${story ? 380 : 340}px; display:flex; align-items:center; justify-content:center;">
          <img src="${TEAM.escudo}" style="width:${story ? 360 : 320}px; height:${story ? 360 : 320}px; border-radius:50%; object-fit:cover; box-shadow:0 0 0 6px ${e.A};">
        </div>
      </div>
      ${blocoSuplentes(e, story ? 26 : 22)}
      ${e.rodape}</div>`;
  };

  const legenda = [`⚽ ${titulo} — ${formacao} (${periodo})`, "",
    ...linhas.map(l => `${l.label}: ${l.jogadores.map(j => j.nome).join(", ")}`),
    ...(suplentes.length ? ["", `Suplentes: ${suplentes.map(x => x.nome).join(", ")}`] : []),
    "", hashtags()].join("\n");

  openImagemModal({
    titulo: "Imagem da escalação",
    arquivo: `escalacao-${formacao}`,
    legenda,
    selecao: { label: "Modelo", padrao: "campo", opcoes: [{ value: "campo", label: "Campo" }, { value: "lista", label: "Lista por setor" }, { value: "cartoes", label: "Cartões" }, { value: "xi", label: "Lista XI inicial" }] },
    render: (e) => e.selecaoId === "xi" ? modeloXI(e) : e.selecaoId === "lista" ? modeloLista(e) : e.selecaoId === "cartoes" ? modeloCartoes(e) : modeloCampo(e),
  });
}


export function renderEscalacaoIdeal(root, state){
  wireQuadroChips(root, () => renderEscalacaoIdeal(root, state));
  const realizados = jogosRealizados(filtrarPorQuadro(state.jogos));
  const anos = anosDisponiveis(realizados);
  const jogosFiltrados = filtrarPorPeriodo(realizados, { ano: filtroAno, mes: filtroMes });

  const atletasElenco = state.atletas.filter(a => a.ativo !== false && ehJogador(a));
  // Próxima partida agendada (de hoje em diante) e quem confirmou presença nela.
  const hoje = new Date().toLocaleDateString("sv-SE");
  const proximo = state.jogos.filter(j => j.status === "agendado" && (j.data || "") >= hoje)
    .sort((a, b) => (a.data || "").localeCompare(b.data || ""))[0] || null;
  if (!proximo){
    if (presUnsub){ presUnsub(); presUnsub = null; }
    presJogoId = null; presProx = null;
    soConfirmados = false;
  } else if (presJogoId !== proximo.id){
    if (presUnsub) presUnsub();
    presJogoId = proximo.id; presProx = null; presAssin = "";
    presUnsub = listenPresencas(proximo.id, (items) => {
      const assin = items.map(p => `${p.atletaId}:${p.resposta}`).sort().join("|");
      const primeira = presProx === null;
      presProx = items;
      if (!primeira && assin === presAssin) return;
      presAssin = assin;
      if (location.hash === "#escalacao-ideal") renderEscalacaoIdeal(root, state);
    });
  }
  const confirmados = new Set((presProx || []).filter(p => p.resposta === "vou").map(p => p.atletaId));
  const foraDaSimulacao = (a) => soConfirmados && !confirmados.has(a.id);
  const atletasConsiderados = atletasElenco.filter(a => !excluidos.has(a.id) && !foraDaSimulacao(a));

  const notasPos = notasPorPosicao(atletasConsiderados, jogosFiltrados, posicaoNaModalidade);
  const formacoes = formacoesDaModalidade();
  if (!(formacaoAtual in formacoes)) formacaoAtual = Object.keys(formacoes)[0];
  const linhas = formacoes[formacaoAtual];
  const nJogadores = jogadoresEmCampo();

  // Lista plana de vagas, na ordem do campo (linha a linha, esquerda p/ direita).
  const vagas = [];
  linhas.forEach((linha, li) => linha.slots.forEach(pos => vagas.push({ linhaIdx: li, pos })));
  const geral = {};
  atletasConsiderados.forEach(a => { geral[a.id] = mediaNotaAtleta(a.id, jogosFiltrados).media; });
  const porGeral = (a, b) => {
    const ma = geral[a.id], mb = geral[b.id];
    if (ma !== null && mb !== null) return mb - ma;
    if (ma !== null) return -1;
    if (mb !== null) return 1;
    return (a.numero ?? 999) - (b.numero ?? 999) || a.nome.localeCompare(b.nome);
  };

  const atribuido = new Array(vagas.length).fill(null); // id do atleta por vaga
  const usados = new Set();

  // 1ª regra: nota na posição em que o jogador foi escalado nos jogos. Todos
  // os pares (vaga, jogador) com nota nessa posição, do melhor para o pior.
  const pares = [];
  if (criterio === "jogada") vagas.forEach((v, vi) => atletasConsiderados.forEach(a => {
    const porPosicao = notasPos[a.id];
    if (!porPosicao) return;
    let melhor = null;
    v.pos.forEach(p => { const st = porPosicao[p]; if (st && (!melhor || st.media > melhor)) melhor = st.media; });
    if (melhor !== null) pares.push({ vi, id: a.id, media: melhor });
  }));
  pares.sort((x, y) => y.media - x.media);
  pares.forEach(p => {
    if (atribuido[p.vi] || usados.has(p.id)) return;
    atribuido[p.vi] = p.id; usados.add(p.id);
  });

  // 2ª regra: vagas que sobraram vão para quem tem aquela posição no cadastro.
  vagas.forEach((v, vi) => {
    if (atribuido[vi]) return;
    const cand = atletasConsiderados.filter(a => !usados.has(a.id) && v.pos.includes(a.posicao)).sort(porGeral)[0];
    if (cand){ atribuido[vi] = cand.id; usados.add(cand.id); }
  });

  // Último recurso (vagas ainda abertas), em 3 passos:
  // a) quem já jogou naquela posição em alguma partida, mesmo com outra posição
  //    no cadastro (ex: um zagueiro cadastrado que já foi goleiro);
  const paresA = [];
  vagas.forEach((v, vi) => {
    if (atribuido[vi]) return;
    atletasConsiderados.forEach(a => {
      if (usados.has(a.id)) return;
      const porPosicao = notasPos[a.id];
      if (!porPosicao) return;
      let melhor = null;
      v.pos.forEach(p => { const st = porPosicao[p]; if (st && (melhor === null || st.media > melhor)) melhor = st.media; });
      if (melhor !== null) paresA.push({ vi, id: a.id, media: melhor });
    });
  });
  paresA.sort((x, y) => y.media - x.media);
  paresA.forEach(p => {
    if (atribuido[p.vi] || usados.has(p.id)) return;
    atribuido[p.vi] = p.id; usados.add(p.id);
  });
  // b) quem tem no cadastro uma posição vizinha (ex: lateral na vaga de zagueiro);
  vagas.forEach((v, vi) => {
    if (atribuido[vi]) return;
    const proximas = posicoesProximas();
    const viz = new Set(v.pos.flatMap(p => proximas[p] || []));
    const cand = atletasConsiderados.filter(a => !usados.has(a.id) && viz.has(a.posicao)).sort(porGeral)[0];
    if (cand){ atribuido[vi] = cand.id; usados.add(cand.id); }
  });
  // c) quem restar, pelo melhor desempenho geral. Só fica "Vaga em aberto" se
  //    houver menos jogadores que vagas.
  const sobrando = atletasConsiderados.filter(a => !usados.has(a.id)).sort(porGeral);
  vagas.forEach((v, vi) => {
    if (atribuido[vi] || sobrando.length === 0) return;
    const a = sobrando.shift();
    atribuido[vi] = a.id; usados.add(a.id);
  });

  // Linhas de meio-campo: meias nas pontas, volantes no centro.
  let inicio = 0;
  linhas.forEach(linha => {
    const n = linha.slots.length;
    if (linha.ordenar){
      const ids = atribuido.slice(inicio, inicio + n);
      const rotulo = (id) => id ? criterio === "cadastro"
        ? (atletasConsiderados.find(a => a.id === id)?.posicao || "")
        : melhorParaLinha(id, { positions: linha.slots[0] }, notasPos, atletasConsiderados, jogosFiltrados).posicaoJogada : "";
      const meias = ids.filter(id => rotulo(id) === "Meia");
      const outros = ids.filter(id => id && rotulo(id) !== "Meia");
      const vazios = ids.filter(id => !id);
      let novo;
      if (meias.length >= 2) novo = [meias[0], ...outros, ...meias.slice(2), ...vazios, meias[1]];
      else novo = [...meias, ...outros, ...vazios];
      novo.forEach((id, i) => { atribuido[inicio + i] = id; });
    }
    inicio += n;
  });

  const temDados = Object.keys(notasPos).length > 0;

  // O arranjo manual (ordem) guarda 1 entrada por vaga do campo — se ainda
  // não existe (primeira vez, ou formação/filtro/seleção acabou de mudar),
  // começa igual à sugestão automática calculada acima.
  if (!ordem || ordem.length !== atribuido.length) ordem = [...atribuido];
  else {
    // O arranjo manual sobrevive a mudanças de filtro. Só quem deixou de ser
    // considerado (excluído, não confirmou...) sai da vaga: ela volta à sugestão
    // automática, se esse jogador sugerido ainda não estiver em campo.
    const validos = new Set(atletasConsiderados.map(a => a.id));
    ordem = ordem.map(id => (id && !validos.has(id)) ? undefined : id);
    const emUso = new Set(ordem.filter(Boolean));
    ordem = ordem.map((id, i) => {
      if (id !== undefined) return id;
      const sug = atribuido[i];
      if (sug && !emUso.has(sug)){ emUso.add(sug); return sug; }
      return null;
    });
  }
  const linhasHtml = (() => {
    let cursor = 0;
    return linhas.map(linha => {
      const cards = [];
      for (let i = 0; i < linha.slots.length; i++){
        const slotIdx = cursor + i;
        const atletaId = ordem[slotIdx];
        const selecionada = selecionadoIdx === slotIdx;
        if (atletaId){
          const atleta = atletasConsiderados.find(a => a.id === atletaId) || atletasElenco.find(a => a.id === atletaId);
          const info = criterio === "cadastro"
            ? { posicaoJogada: atleta?.posicao || "—", media: geral[atletaId] ?? null }
            : melhorParaLinha(atletaId, { positions: linha.slots[i] }, notasPos, atletasConsiderados, jogosFiltrados);
          cards.push(`
            <div class="pitch-player${selecionada ? " selecionado" : ""}" data-slot-idx="${slotIdx}" title="Toque pra trocar de posição">
              <div class="dot">${atleta?.numero ?? "•"}</div>
              <div class="nm">${escapeHtml(atleta?.nome || "?")} <span style="opacity:.65; font-weight:400;">(${escapeHtml(abrevPosicao(posicaoNaVaga(linha, i, info, atleta)))})</span></div>
              <div class="nota">${fmt1(info.media)}</div>
            </div>`);
        } else {
          cards.push(`
            <div class="pitch-player${selecionada ? " selecionado" : ""}" data-slot-idx="${slotIdx}" title="Toque pra trocar de posição">
              <div class="dot" style="background:transparent; border-style:dashed; color:rgba(255,255,255,.6);">?</div>
              <div class="nm" style="color:rgba(255,255,255,.5);">Vaga em aberto</div>
            </div>`);
        }
      }
      cursor += linha.slots.length;
      return `<div class="pitch-line-players${linha.espalhada ? " espalhada" : ""}">${cards.join("")}</div>`;
    }).join("");
  })();

  // Tabela geral: nota média por atleta (independente de posição) + a posição
  // em que ele mais atuou, considerando só os jogadores/período selecionados.
  const rankingCompleto = atletasConsiderados
    .map(a => {
      const overall = mediaNotaAtleta(a.id, jogosFiltrados);
      const porPosicao = notasPos[a.id];
      let posicaoMaisJogada = null;
      if (porPosicao){
        posicaoMaisJogada = Object.entries(porPosicao)
          .sort((x, y) => y[1].qtd - x[1].qtd || y[1].media - x[1].media)[0]?.[0] || null;
      }
      return { atleta: a, media: overall.media, qtd: overall.qtd, posicao: posicaoMaisJogada || a.posicao };
    })
    .filter(x => x.media !== null)
    .sort((a, b) => b.media - a.media);

  // Reservas: considerados que não estão entre os titulares (inclui trocas manuais).
  const emCampo = new Set((ordem || []).filter(Boolean));
  const banco = atletasConsiderados.filter(a => !emCampo.has(a.id)).sort(porGeral);

  // ---- Manchete: resumo do time montado ----
  const idsTime = (ordem || []).filter(Boolean);
  const mediasTime = idsTime.map(id => geral[id]).filter(m => m !== null && m !== undefined);
  const mediaTime = mediasTime.length ? mediasTime.reduce((t, m) => t + m, 0) / mediasTime.length : null;
  const destaqueTime = [...idsTime].filter(id => geral[id] != null).sort((a, b) => geral[b] - geral[a])[0];
  const nomeDe = (id) => atletasElenco.find(a => a.id === id)?.nome || "?";
  const advProx = proximo ? (state.adversarios.find(x => x.id === proximo.adversarioId)?.nome || "?") : "";
  const periodoTxt = [filtroMes ? MESES[Number(filtroMes) - 1] : "", filtroAno].filter(Boolean).join(" de ") || "toda a história";
  const manchete = temDados ? `
    <div class="manchete">
      <div class="manchete-eyebrow">${soConfirmados && proximo ? `Simulação para o jogo contra ${escapeHtml(advProx)} · ${formatDate(proximo.data)}` : "Melhor time possível"}</div>
      <div class="manchete-titulo">Formação ${escapeHtml(formacaoAtual)}${mediaTime !== null ? ` · nota média ${fmt1(mediaTime)}` : ""}</div>
      <div class="manchete-sub">${destaqueTime ? `Destaque do time: ${escapeHtml(nomeDe(destaqueTime))} (${fmt1(geral[destaqueTime])}) · ` : ""}${atletasConsiderados.length} jogador${atletasConsiderados.length === 1 ? "" : "es"} considerado${atletasConsiderados.length === 1 ? "" : "s"} · ${jogosFiltrados.length} jogo${jogosFiltrados.length === 1 ? "" : "s"} analisado${jogosFiltrados.length === 1 ? "" : "s"} (${escapeHtml(periodoTxt)})</div>
    </div>` : "";

  root.innerHTML = `
    <div class="topbar">
      <div><div class="eyebrow">Relatórios</div><h1>Escalação ideal</h1></div>
      <div style="display:flex; align-items:center; gap:8px;">
      <a href="#relatorios" class="btn btn-ghost btn-sm">&larr; Relatórios</a>
      ${state.isAuthorized ? `<button class="btn-icon-share" id="btn-print-escalacao" type="button" title="Compartilhar imagem da escalação" aria-label="Compartilhar imagem da escalação" ${!temDados ? "disabled" : ""}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
      </button>` : ""}
      </div>
    </div>
    ${quadroChipsHtml(state.jogos)}
    ${manchete}
    <details class="como-funciona" style="margin:0 0 18px; font-size:13px; color:var(--ink-soft); max-width:680px;">
      <summary style="cursor:pointer; font-weight:600;">Como a escalação é montada</summary>
      <p style="margin:8px 0 0;">
      ${criterio === "jogada"
        ? `Calculada pela nota média de cada atleta na posição em que ele foi escalado nas partidas (não a posição
      cadastrada). Cada vaga usa primeiro quem tem nota jogando naquela posição; se sobrar vaga, usa a posição
      cadastrada no elenco; e, por último, preenche com quem restar.`
        : `Calculada só pela posição cadastrada no elenco: cada vaga usa os atletas daquela posição com a maior nota
      média geral; se sobrar vaga, preenche com quem restar.`}
      Só fica vaga em aberto se você selecionar menos de ${nJogadores} jogadores.${idModalidade() === "futsal" ? "" : " Laterais ficam nas pontas da defesa e zagueiros no centro."}
    </p>
    </details>

    <div class="rank-filtros" style="max-width:900px;">
      <div class="field">
        <label>Formação</label>
        <select id="sel-formacao">
          ${Object.keys(formacoes).map(f => `<option value="${f}" ${f === formacaoAtual ? "selected" : ""}>${f}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Jogadores</label>
        <select id="sel-modo" ${proximo ? "" : "disabled"}>
          <option value="todos" ${soConfirmados ? "" : "selected"}>Todo o elenco</option>
          <option value="conf" ${soConfirmados ? "selected" : ""}>${proximo ? `Confirmados — ${formatDate(proximo.data)} vs ${escapeHtml(state.adversarios.find(x => x.id === proximo.adversarioId)?.nome || "?")}` : "Confirmados (sem partida agendada)"}</option>
        </select>
      </div>
      <div class="field">
        <label>Critério</label>
        <select id="sel-criterio">
          <option value="jogada" ${criterio === "jogada" ? "selected" : ""}>Posição jogada nas partidas</option>
          <option value="cadastro" ${criterio === "cadastro" ? "selected" : ""}>Posição cadastrada</option>
        </select>
      </div>
      <div class="field">
        <label>Ano</label>
        <select id="filtro-ano">
          <option value="">Todos</option>
          ${anos.map(a => `<option value="${a}" ${a === filtroAno ? "selected" : ""}>${a}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Mês</label>
        <select id="filtro-mes">
          <option value="">Todos</option>
          ${MESES.map((m, idx) => {
            const val = String(idx + 1).padStart(2, "0");
            return `<option value="${val}" ${val === filtroMes ? "selected" : ""}>${m}</option>`;
          }).join("")}
        </select>
      </div>
    </div>

    <details class="card card-pad" id="det-considerados" style="margin-bottom:20px;" ${consideradosAberto ? "open" : ""}>
      <summary style="cursor:pointer; list-style:none;"><span class="card-title">Jogadores considerados</span> <span class="card-sub" style="margin:0 0 0 8px;">${atletasConsiderados.length} de ${atletasElenco.length} no cálculo — toque para ${consideradosAberto ? "recolher" : "ajustar"}</span></summary>
      <div style="height:10px;"></div>
      <div class="card-sub">${soConfirmados
        ? `Simulação com quem confirmou presença na próxima partida (${confirmados.size} confirmados${confirmados.size < nJogadores ? ` — faltam ${nJogadores - confirmados.size} para fechar ${nJogadores}` : ""}). Desmarque quem não quiser considerar.`
        : "Desmarque quem você não quer considerar no cálculo da escalação ideal. Por padrão, todos entram."}</div>
      <div class="player-grid">
        ${atletasElenco.map(a => {
          const fora = foraDaSimulacao(a);
          const marcado = !fora && !excluidos.has(a.id);
          return `
          <label class="player-chip ${marcado ? "selected" : ""}" ${fora ? `style="opacity:.55;"` : ""}>
            <input type="checkbox" data-excluir="${a.id}" ${marcado ? "checked" : ""} ${fora ? "disabled" : ""}>
            <span class="player-num">${a.numero ?? "•"}</span>
            <span style="flex:1;">${escapeHtml(a.nome)}${fora ? ` <small style="color:var(--ink-faint);">não confirmou</small>` : ""}</span>
          </label>`;
        }).join("")}
      </div>
    </details>

    ${!temDados ? `
      <div class="empty-state">
        <h3>Sem dados para essa seleção</h3>
        <p>Ajuste o período ou os jogadores considerados, ou registre a escalação (com posição) e as avaliações pós-jogo.</p>
      </div>
    ` : `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:8px;">
        <p style="font-size:12px; color:var(--ink-soft); margin:0;">
          ${selecionadoBanco !== null ? "Agora toque no jogador do campo que será substituído." : selecionadoIdx !== null ? "Agora toque em outro jogador do campo, ou num reserva do banco, pra trocar." : "Toque em dois jogadores pra trocar as posições, ou num reserva do banco pra colocá-lo em campo."}
        </p>
        <button class="btn btn-ghost btn-sm" id="btn-reset-arranjo" type="button">↺ Restaurar sugestão automática</button>
      </div>
      <div class="escal-layout">
        <div class="pitch-board">${linhasHtml}</div>
        <aside class="banco-painel">
          <div class="card-title" style="margin-bottom:2px;">Banco <span style="font-weight:400; color:var(--ink-faint);">(${banco.length})</span></div>
          <div class="card-sub" style="margin-bottom:10px;">Toque num reserva e depois no titular que ele vai substituir.</div>
          ${banco.length ? banco.map(a => `
            <button type="button" class="banco-chip ${selecionadoBanco === a.id ? "selecionado" : ""}" data-banco="${a.id}">
              <span class="player-num">${a.numero ?? "•"}</span>
              <span class="banco-nome">${escapeHtml(a.nome)}</span>
              <small>${escapeHtml(abrevPosicao(a.posicao || ""))}${geral[a.id] != null ? ` · ${fmt1(geral[a.id])}` : ""}</small>
            </button>`).join("") : `<p style="font-size:12px; color:var(--ink-faint); margin:0;">Todos os jogadores considerados estão em campo.</p>`}
        </aside>
      </div>

      <div class="card card-pad" style="margin-top:22px;">
        <div class="card-title">Notas médias — jogadores considerados</div>
        <div class="card-sub">"Posição" = a posição em que o atleta mais jogou nas partidas avaliadas, no período selecionado.</div>
        <div class="table-wrap" style="border:none; margin-top:10px;">
          <table>
            <thead><tr><th>Atleta</th><th>Posição</th><th>Nota média</th><th>Avaliações</th></tr></thead>
            <tbody>
              ${rankingCompleto.map(x => `
                <tr>
                  <td><strong>${escapeHtml(x.atleta.nome)}</strong></td>
                  <td>${escapeHtml(x.posicao || "—")}</td>
                  <td class="pill-num">${fmt1(x.media)}</td>
                  <td>${x.qtd}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;

  // Trocar formação, período ou a seleção de jogadores invalida qualquer
  // arranjo manual feito até então — a sugestão automática é recalculada do zero.
  $("#sel-formacao", root)?.addEventListener("change", (e) => { formacaoAtual = e.target.value; resetArranjoManual(); reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state)); });
  $("#sel-modo", root)?.addEventListener("change", (e) => { soConfirmados = e.target.value === "conf"; reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state)); });
  $("#sel-criterio", root)?.addEventListener("change", (e) => { criterio = e.target.value; reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state)); });
  $("#filtro-ano", root)?.addEventListener("change", (e) => { filtroAno = e.target.value; reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state)); });
  $("#filtro-mes", root)?.addEventListener("change", (e) => { filtroMes = e.target.value; reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state)); });
  $$("[data-excluir]", root).forEach(chk => {
    chk.addEventListener("change", (e) => {
      const id = e.target.dataset.excluir;
      if (e.target.checked) excluidos.delete(id); else excluidos.add(id);
      reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state));
    });
  });

  $("#det-considerados", root)?.addEventListener("toggle", (e) => { consideradosAberto = e.currentTarget.open; });

  $("#btn-reset-arranjo", root)?.addEventListener("click", () => {
    resetArranjoManual();
    reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state));
    toast("Escalação restaurada para a sugestão automática.", "ok");
  });

  // Trocar jogadores de posição: toca num jogador (ou vaga) pra selecionar,
  // toca num segundo pra trocar os dois de lugar. Tocar de novo no mesmo cancela.
  // Também dá pra escolher um reserva do banco e depois o titular que ele substitui
  // (ou o contrário): o titular substituído vai para o banco.
  $$(".pitch-player[data-slot-idx]", root).forEach(el => {
    el.addEventListener("click", () => {
      const idx = Number(el.dataset.slotIdx);
      if (selecionadoBanco !== null){
        ordem[idx] = selecionadoBanco;
        selecionadoBanco = null; selecionadoIdx = null;
      } else if (selecionadoIdx === null){
        selecionadoIdx = idx;
      } else if (selecionadoIdx === idx){
        selecionadoIdx = null;
      } else {
        [ordem[selecionadoIdx], ordem[idx]] = [ordem[idx], ordem[selecionadoIdx]];
        selecionadoIdx = null;
      }
      reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state));
    });
  });
  $$(".banco-chip[data-banco]", root).forEach(el => {
    el.addEventListener("click", () => {
      const id = el.dataset.banco;
      if (selecionadoIdx !== null){
        ordem[selecionadoIdx] = id;
        selecionadoIdx = null; selecionadoBanco = null;
      } else {
        selecionadoBanco = selecionadoBanco === id ? null : id;
      }
      reRenderKeepingFocus(root, () => renderEscalacaoIdeal(root, state));
    });
  });

  $("#btn-print-escalacao", root)?.addEventListener("click", () => {
    let cursor = 0;
    const linhasImg = linhas.map(linha => {
      const jogadores = [];
      for (let i = 0; i < linha.slots.length; i++){
        const id = ordem[cursor + i];
        if (!id) continue;
        const atleta = atletasConsiderados.find(a => a.id === id) || atletasElenco.find(a => a.id === id);
        const info = criterio === "cadastro"
          ? { posicaoJogada: atleta?.posicao || "", media: geral[id] ?? null }
          : melhorParaLinha(id, { positions: linha.slots[i] }, notasPos, atletasConsiderados, jogosFiltrados);
        jogadores.push({ nome: atleta?.nome || "?", numero: atleta?.numero ?? null, pos: abrevPosicao(posicaoNaVaga(linha, i, info, atleta)), nota: info.media ?? null });
      }
      cursor += linha.slots.length;
      return { label: linha.label, jogadores };
    });
    const titulares = new Set(ordem.filter(Boolean));
    const suplentes = atletasConsiderados.filter(a => !titulares.has(a.id)).sort(porGeral).slice(0, 10)
      .map(a => ({ nome: a.nome, numero: a.numero ?? null, pos: abrevPosicao(a.posicao || "") }));
    abrirImagemEscalacao({
      formacao: formacaoAtual,
      titulo: soConfirmados && proximo ? `ESCALAÇÃO · VS ${advProx.toUpperCase()}` : "ESCALAÇÃO IDEAL",
      periodo: periodoTxt,
      linhas: linhasImg.filter(l => l.jogadores.length),
      suplentes,
    });
  });
}
