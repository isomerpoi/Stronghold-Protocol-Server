export const MAX_BOSS_HP_BONUS_PERCENT = 10000;
export const validBossHpBonus = value => Number.isInteger(value) && value >= 0 && value <= MAX_BOSS_HP_BONUS_PERCENT;
export const bossHpBonusOf = value => validBossHpBonus(value) ? value : 0;
export const increaseBossHp = (hp, percent) => Math.max(1, Math.round(hp * (1 + bossHpBonusOf(percent) / 100)));

// Expanded rooms use the ultimate table once, then multiply by the actual survivors of this boss round.
// One-to-four-player games continue using their existing base formula.
export function roomBossBaseHp(match, bossId, aliveCount, original) {
  if (match.isSolo || (match.opts?.seats?.length || match.order?.length || 0) <= 4) return original();
  const base=match.gd.boss(bossId)?.bloodPoint?.ABYSS;
  if (!Number.isFinite(base) || base <= 0) return original();
  const tune=typeof match.gd.bossHpMul==='function' ? match.gd.bossHpMul(bossId) : 1;
  return Math.max(1,Math.round(base * Math.max(1,aliveCount) * tune));
}
