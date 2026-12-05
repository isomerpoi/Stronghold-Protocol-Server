import { COLS, TICK } from '../../constants.js';
import { tileKeyOf } from '../../targeting.js';
import { bondLayersTotal, bondRecord, buffParams, onField } from '../support/index.js';

const BOND = 'sargonShip';
const PREFIX = 'act3autochess_bond_eff_sargon_power';
const LISTENER = `${PREFIX}[tile_listener]`;
const SLOWDOWN = 'slowdown';
const TAG = 'bond:sargon:quicksand';
const EPSILON = 1e-9;

const slowdownMods = value => ({ moveMul: 1 - value, aspdMul: 1 - value, slowDownMul: 1 - value });
const onGround = unit => onField(unit) && !unit.isFlying && !unit.hidden;
const canAffect = unit => onGround(unit) && !(unit.s.flags.invulnerable && unit.s.flags.untargetable);

function chooseTile(battle, unit, converted) {
  const available = new Set((unit.rangeKeys || []).filter(key => {
    const row = Math.floor(key / COLS), col = key % COLS;
    return !converted.has(key) && battle.grid.isLow(row, col) && battle.grid.groundPassable(row, col);
  }));
  if (!available.size) return null;

  // [ASSUMED] The record specifies one ground tile in the caster's attack range. Prefer an occupied tile,
  // then an empty tile, nearest first in either group. A tile that is already quicksand cannot be converted again.
  const occupied = new Set();
  for (const enemy of battle.enemies) if (canAffect(enemy)) occupied.add(tileKeyOf(enemy));
  let best = null;
  let closest = Infinity;
  for (const key of available) {
    const row = Math.floor(key / COLS), col = key % COLS;
    const dRow = row - unit.tileR, dCol = col - unit.tileC;
    const rank = dRow * dRow + dCol * dCol + (occupied.has(key) ? 0 : COLS * COLS * 4);
    if (rank < closest) {
      best = key;
      closest = rank;
    }
  }
  return best;
}

export function installSargonQuicksand(battle, pid, members) {
  const bb = buffParams(bondRecord(BOND), LISTENER);
  if (!bb) return;
  const value = (effect, key) => Number(bb[`${PREFIX}[tile_buff][${effect}].${key}`]);
  const interval = value('mag_damage', 'interval');
  const firstPulse = value('mag_damage', 'first_trigger_interval');
  if (!(interval > 0 && firstPulse > 0)) return;
  const slowBase = value('slow', 'slow_base'), slowPerLayer = value('slow', 'slow_per_stack');
  const slowMax = value('slow', 'slow_max'), bindDuration = value('mag_damage', 'unmovable_duration');
  const damageBase = value('mag_damage', 'magic_damage_base'), damagePerLayer = value('mag_damage', 'magic_damage_per_stack');
  const damageMax = value('mag_damage', 'magic_damage_max');
  const bonusBase = value('mag_damage_2', 'magic_damage_base'), bonusPerLayer = value('mag_damage_2', 'magic_damage_per_stack');
  const bonusMax = value('mag_damage_2', 'magic_damage_max');
  const tiles = new Map();

  battle.on('skillStart', ({ unit }) => {
    if (!members.has(unit) || !onField(unit)) return;
    const key = chooseTile(battle, unit, tiles);
    if (key === null) return;
    // [ASSUMED] No tile lifetime is supplied; converted ground lasts until the end of this battle.
    tiles.set(key, { credit: unit, nextPulse: battle.time + firstPulse, nextBonus: null, pulse: false, bonusPulse: false });
    battle.fx('zone', { x: key % COLS, y: Math.floor(key / COLS), r: 0.5,
      dur: Number.isFinite(battle.timeLimit) ? battle.timeLimit - battle.time : 3600, kind: 'sargonQuicksand' });
  });

  battle.on('tick', () => {
    if (!tiles.size) return;
    const time = battle.time;
    const layers = bondLayersTotal(battle, pid, BOND);
    const slowdown = Math.min(slowMax, slowBase + slowPerLayer * layers);
    const damage = Math.min(damageMax, damageBase + damagePerLayer * layers);
    const bonus = Math.min(bonusMax, bonusBase + bonusPerLayer * layers);
    const activeMembers = [...members].filter(unit => onField(unit) && unit.skill?.active);
    for (const [key, tile] of tiles) {
      tile.pulse = time + EPSILON >= tile.nextPulse;
      if (tile.pulse) tile.nextPulse += interval;
      const boosted = activeMembers.some(unit => unit.rangeKeySet?.has(key));
      if (!boosted) tile.nextBonus = null;
      else if (tile.nextBonus === null) tile.nextBonus = time + 1;
      tile.bonusPulse = tile.nextBonus !== null && time + EPSILON >= tile.nextBonus;
      if (tile.bonusPulse) tile.nextBonus += 1;
    }

    for (const enemy of battle.enemies) {
      if (!canAffect(enemy)) continue;
      const tile = tiles.get(tileKeyOf(enemy));
      if (!tile) continue;
      if (slowdown > 0) {
        // Shared key with 可露希尔: both effects compete for one strongest 迟钝.
        battle.applyStrongest(enemy, SLOWDOWN, { duration: 1.5 * TICK,
          value: Math.min(1, slowdown * (tile.nextBonus !== null ? 2 : 1)), mods: slowdownMods });
      }
      if (tile.pulse && damage > 0) {
        battle.dealDamage({ source: null, credit: tile.credit, target: enemy, amount: damage,
          type: 'arts', attackType: 'BUFF', ignoreSelect: true, tags: [TAG] });
        if (canAffect(enemy) && bindDuration > 0) battle.applyStatus(enemy, 'bind', { duration: bindDuration });
      }
      if (tile.bonusPulse && bonus > 0 && canAffect(enemy)) {
        battle.dealDamage({ source: null, credit: tile.credit, target: enemy, amount: bonus,
          type: 'arts', attackType: 'BUFF', ignoreSelect: true, tags: [TAG] });
      }
    }
  });
}
