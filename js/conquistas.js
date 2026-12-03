import {
  jogosRealizados, idsDaPartida, ordemCronologica, jogosPorConfronto, resultadoJogo,
  notasDoAtletaNoJogo, contaParaNota, GOL_CONTRA_ID,
} from "./stats.js";
import { contagemCraques } from "./craque.js";

// ============================================================================
// Conquistas (medalhas) do jogador, calculadas com os dados que o app já tem.
// Valem para a carreira toda no time.
// ============================================================================

// Números da carreira usados nas medalhas (e na retrospectiva).
export function numerosDoAtleta(atletaId, jogos, votos = []){
  const realizados = jogosRealizados(jogos).sort(ordemCronologica);
  const dele = realizados.filter(j => idsDaPartida(j).has(atletaId));
  let gols = 0, assistencias = 0, maxGolsJogo = 0, melhorNota = null;
  dele.forEach(j => {
    let g = 0;
    (j.golsAssistencias || []).forEach(e => {
      if (e.atletaGolId === atletaId && e.atletaGolId !== GOL_CONTRA_ID) g++;
      if (e.atletaAssistId === atletaId) assistencias++;
    });
    gols += g;
    if (g > maxGolsJogo) maxGolsJogo = g;
    if (contaParaNota(j)){
      const notas = notasDoAtletaNoJogo(j, atletaId);
      if (notas.length){
        const m = notas.reduce((t, n) => t + n, 0) / notas.length;
        if (melhorNota === null || m > melhorNota) melhorNota = m;
      }
    }
  });

  // Sequências por confronto (dois quadros no mesmo dia contam como 1).
  const confrontos = jogosPorConfronto(realizados).sort(ordemCronologica);
  let seq = 0, maxSeq = 0, inv = 0, maxInv = 0;
  confrontos.forEach(c => {
    const jogou = (c.jogosOriginais || [c]).some(j => idsDaPartida(j).has(atletaId));
    if (jogou){
      seq++; maxSeq = Math.max(maxSeq, seq);
      const r = resultadoJogo(c);
      if (r && r !== "derrota"){ inv++; maxInv = Math.max(maxInv, inv); }
      else if (r === "derrota") inv = 0;
    } else seq = 0;
  });

  const craques = contagemCraques(realizados, votos)[atletaId] || 0;
  return { jogos: dele.length, gols, assistencias, maxGolsJogo, melhorNota, maxSeq, maxInv, craques };
}

const DEF = [
  { id: "estreia", emoji: "👟", nome: "Estreia", desc: "Jogou a primeira partida", campo: "jogos", meta: 1 },
  { id: "jogos10", emoji: "🎽", nome: "Da casa", desc: "10 partidas", campo: "jogos", meta: 10 },
  { id: "jogos25", emoji: "🏟️", nome: "Veterano", desc: "25 partidas", campo: "jogos", meta: 25 },
  { id: "jogos50", emoji: "🛡️", nome: "Lenda do time", desc: "50 partidas", campo: "jogos", meta: 50 },
  { id: "jogos100", emoji: "👑", nome: "Centenário", desc: "100 partidas", campo: "jogos", meta: 100 },
  { id: "gol1", emoji: "⚽", nome: "Primeiro gol", desc: "Marcou o primeiro gol", campo: "gols", meta: 1 },
  { id: "gols10", emoji: "🎯", nome: "Artilheiro", desc: "10 gols", campo: "gols", meta: 10 },
  { id: "gols25", emoji: "🔥", nome: "Matador", desc: "25 gols", campo: "gols", meta: 25 },
  { id: "gols50", emoji: "💥", nome: "Goleador histórico", desc: "50 gols", campo: "gols", meta: 50 },
  { id: "hattrick", emoji: "🎩", nome: "Hat-trick", desc: "3 gols numa partida", campo: "maxGolsJogo", meta: 3 },
  { id: "garcom", emoji: "🍽️", nome: "Garçom", desc: "10 assistências", campo: "assistencias", meta: 10 },
  { id: "garcom25", emoji: "🎁", nome: "Maestro", desc: "25 assistências", campo: "assistencias", meta: 25 },
  { id: "nota9", emoji: "🌟", nome: "Atuação de gala", desc: "Nota média 9 ou mais numa partida", campo: "melhorNota", meta: 9 },
  { id: "seq5", emoji: "📅", nome: "Sempre presente", desc: "5 jogos seguidos do time", campo: "maxSeq", meta: 5 },
  { id: "seq10", emoji: "🗓️", nome: "Ferro", desc: "10 jogos seguidos do time", campo: "maxSeq", meta: 10 },
  { id: "invicto5", emoji: "🧱", nome: "Invicto", desc: "5 jogos seguidos sem perder", campo: "maxInv", meta: 5 },
  { id: "craque1", emoji: "⭐", nome: "Craque da partida", desc: "Eleito pelos companheiros", campo: "craques", meta: 1 },
  { id: "craque3", emoji: "🏆", nome: "Craque de verdade", desc: "Craque da partida 3 vezes", campo: "craques", meta: 3 },
];

// Lista de medalhas com { ok, valor, meta } para um atleta.
export function calcularConquistas(atletaId, jogos, votos = []){
  const n = numerosDoAtleta(atletaId, jogos, votos);
  const lista = DEF.map(d => {
    const valor = n[d.campo] ?? 0;
    return { ...d, valor, ok: valor !== null && valor >= d.meta };
  });
  return { numeros: n, lista, total: lista.filter(c => c.ok).length };
}
