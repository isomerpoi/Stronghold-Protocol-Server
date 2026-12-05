// The original match roster retains eliminated/left AI and humans; spectators are separate.
export function captureCrisisBossHeadcount(match) {
  if (!match.crisis) return null;
  if (!Number.isInteger(match.crisisBossEntryCount) || match.crisisBossEntryCount < 1) {
    match.crisisBossEntryCount = Math.max(1, match.order?.length || match.players?.size || 1);
  }
  return match.crisisBossEntryCount;
}
export function bossHpPlayerCount(match, aliveCount) {
  return match.crisis ? captureCrisisBossHeadcount(match) : aliveCount;
}
