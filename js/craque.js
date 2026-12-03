import { idsDaPartida, ehJogador, jogosRealizados } from "./stats.js";

// ============================================================================
// Craque da partida: votado pelos jogadores com conta no app, 1 voto por conta
// em cada jogo (pode trocar enquanto a votação está aberta). A votação abre
// quando o jogo é marcado como realizado e fecha no fim do 3º dia depois dele.
// O resultado só aparece depois que fecha (para ninguém ir na onda dos outros).
// ============================================================================

export const DIAS_VOTACAO = 3;

// Fim da votação: 0h (horário de Brasília) do 4º dia depois do jogo.
export function fimVotacao(jogo){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jogo?.data || "");
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + DIAS_VOTACAO + 1, 3, 0, 0));
}

export function votacaoAberta(jogo, agora = Date.now()){
  if (!jogo || jogo.status !== "realizado") return false;
  const fim = fimVotacao(jogo);
  return !!fim && agora < fim.getTime();
}

// Votos válidos do jogo: só em quem esteve na partida e nunca em si mesmo.
export function votosDoJogo(jogo, votos){
  const ids = idsDaPartida(jogo);
  return (votos || []).filter(v => v.jogoId === jogo.id && ids.has(v.atletaId) && v.atletaId !== v.eleitorAtletaId);
}

// [{ atletaId, n }] do mais votado para o menos votado.
export function apuracao(jogo, votos){
  const cont = {};
  votosDoJogo(jogo, votos).forEach(v => { cont[v.atletaId] = (cont[v.atletaId] || 0) + 1; });
  return Object.entries(cont).map(([atletaId, n]) => ({ atletaId, n })).sort((a, b) => b.n - a.n);
}

// Craque(s) de um jogo com votação encerrada (empate: todos os mais votados).
// null = votação ainda aberta; [] = ninguém votou.
export function craquesDoJogo(jogo, votos, agora = Date.now()){
  if (votacaoAberta(jogo, agora)) return null;
  const a = apuracao(jogo, votos);
  if (!a.length) return [];
  return a.filter(x => x.n === a[0].n).map(x => x.atletaId);
}

// Quantas vezes cada atleta foi craque da partida nos jogos informados.
export function contagemCraques(jogos, votos, agora = Date.now()){
  const map = {};
  if (!(votos || []).length) return map;
  jogosRealizados(jogos).forEach(j => {
    (craquesDoJogo(j, votos, agora) || []).forEach(id => { map[id] = (map[id] || 0) + 1; });
  });
  return map;
}

// Em quem dá para votar: jogadores que estiveram na partida, menos o próprio.
export function candidatosCraque(jogo, atletas, meuId){
  const ids = idsDaPartida(jogo);
  return (atletas || []).filter(a => ids.has(a.id) && ehJogador(a) && a.id !== meuId)
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));
}
