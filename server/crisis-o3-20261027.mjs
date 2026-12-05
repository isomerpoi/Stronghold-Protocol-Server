// One rescue for the whole team, consumed before elimination, in stable seat order.
export function o3Loss(match, player, loss) {
  const fx = match.crisis?.fx?.O3;
  if (fx?.saves !== 1 || match.round >= match.gd.bossRound || match.crisis.o3SavesUsed
    || !(player.lp > 0) || player.lp - loss > 0) return loss;
  match.crisis.o3SavesUsed = 1;
  return Math.max(0, player.lp - 1);
}
export function o3Meta(match) {
  const fx = match.crisis?.fx?.O3;
  if (!fx) return {};
  return { o3Rules: Number.isInteger(fx.saves) ? 2 : 1,
    ...(fx.saves === 1 ? { o3SavesLeft: Math.max(0, 1 - (match.crisis.o3SavesUsed || 0)) } : {}) };
}
