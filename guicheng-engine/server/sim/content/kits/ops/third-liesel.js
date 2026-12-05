// 复奏. PRTS: splash 1.7 tiles; S2 impacts at 1.2/1.6/2.0 s and a shared 1.5 s primary-target lock.
import { num, talentBb, skillRec, skillBbOf, enemiesInGrid } from '../shared/tier1.js';
const S1 = 'skchr_liesel_1', S2 = 'skchr_liesel_2';
export default {
  char_4031_liesel: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const talentScale = list => list.length >= num(t.min_target_cnt, 3) ? num(t.damage_scale, 1) : 1;
    return {
      skills: {
        [S1]: { kind: num(skillRec(chess, S1)?.maxChargeTime, 1) > 1 ? 'charges' : 'instant', attack: { atkScale: num(b1.atk_scale, 1), splashRadius: 1.7 } },
        [S2]: { kind: 'instant', onStart({ battle, unit }) {
          const targets = enemiesInGrid(battle, unit).filter(e => !(e.mem.lieselLockUntil > battle.time)).slice(0, num(b2.max_target_cnt, 3));
          targets.forEach((target, index) => {
            target.mem.lieselLockUntil = battle.time + 1.5;
            battle.fx('lob', { x: target.x, y: target.y, id: unit.id, skill: 'liesel:s2' });
            battle.after(1.2 + index * 0.4, () => {
              const victims = battle.foesInRadius(target.x, target.y, 1.7, true), scale = talentScale(victims);
              battle.fx('aoe', { x: target.x, y: target.y, radius: 1.7, id: unit.id, skill: 'liesel:s2' });
              for (const e of victims) {
                battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * num(b2.atk_scale, 1), mul: scale, type: 'arts', isSkill: true });
                if (e.alive) battle.addBuff(e, { key: `liesel:dot:${unit.id}`, source: unit, duration: num(b2['liesel_s_2[dot].duration'], 6), interval: 1,
                  onTick({ battle: b, unit: victim }) { b.dealDamage({ source: unit, target: victim, amount: unit.s.atk * num(b2['liesel_s_2[dot].atk_scale']), type: 'arts', isSkill: true, tags: ['liesel:dot'] }); },
                });
              }
            });
          });
        } },
      },
      install(battle, unit) {
        let lastAttack = null, scale = 1;
        battle.on('hit', c => {
          if (c.source !== unit || !c.dmg.isAttack) return;
          if (lastAttack !== c.dmg.attackId) {
            lastAttack = c.dmg.attackId;
            scale = talentScale(battle.foesInRadius(c.target.x, c.target.y, c.dmg.isSkill ? 1.7 : num(unit.profile.splashRadius, 1.1), true));
          }
          c.dmg.mul *= scale;
        }, { owner: unit });
      },
    };
  },
};
