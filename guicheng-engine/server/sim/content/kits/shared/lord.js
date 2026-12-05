import { hasHp } from '../../../attack.js';

/** LOR arts rider: the caller owns per-operator eligibility/scaling; zero omits the child. */
export function installLordArtsAddition(battle, unit, scale, tags = ['module', 'addition']) {
  if (typeof scale !== 'function' && !(scale > 0)) return;
  battle.on('damageCalculate', c => {
    if (c.source !== unit || !c.target?.alive || c.target.side !== 'enemy' || !hasHp(c.target)) return;
    // an equipment rider's own hit (items/battle.js procTags: 伊比利亚骨刺刀 …) carries no 附带: riding it, the rider and the
    // knife re-triggered each other to the 32-deep hook cap (2026-11-17 scan: elite 拉普兰德 + 精锐骨刺刀)
    if (Array.isArray(c.dmg?.tags) && c.dmg.tags.some(tag => tag === 'item' || (typeof tag === 'string' && (tag.startsWith('bond:') || tag.startsWith('item:'))))) return;
    const ratio = typeof scale === 'function' ? scale(c) : scale;
    if (!(ratio > 0)) return;
    battle.dealDamage({
      source: unit, target: c.target, amount: unit.s.atk * ratio, type: 'arts',
      attackType: 'ADDITION', applyWay: 'NONE', calculation: 'precomputed',
      origin: c.dmg, tags,
    });
  }, { owner: unit });
}
