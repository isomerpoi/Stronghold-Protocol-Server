// 云迹: timed liftoff, two ground/three total targets and airborne damage multiplier.
import { num, talentBb, skillRec, skillBbOf, enemiesInGrid, toggleBuff } from '../shared/tier1.js';
const S1 = 'skchr_ctrail_1', S2 = 'skchr_ctrail_2';
export default {
  char_4165_ctrail: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const flight = id => ({ kind: 'duration', duration: skillRec(chess, id)?.duration, flags: { blockFly: true, liftoff: true },
      targeting: { rangeGrid: skillRec(chess, id)?.rangeGrid },
      onStart({ battle, unit }) { battle.releaseBlocked(unit); battle.fx('takeoff', { x: unit.x, y: unit.y, id: unit.id }); },
      onEnd({ battle, unit }) { battle.releaseBlocked(unit); },
    });
    return {
      trait: { blockFly: false },
      skills: {
        [S1]: { ...flight(S1), activateOnDeploy: true, mods: { atkPct: num(b1.atk), dodgePhys: num(b1.prob) } },
        [S2]: { ...flight(S2), mods: { atkPct: num(b2.atk) }, attack: { maxTargets: num(b2['attack@max_target'], 3), onEachHit({ battle, unit, target }) {
          if (target.isFlying) battle.applyStatus(target, 'sluggish', { duration: num(b2['attack@sluggish']), source: unit });
        } } },
      },
      install(battle, unit) {
        battle.removeBuff(unit, 'trait:skywalker');
        toggleBuff(battle, unit, 'ctrail:ground', () => !unit.s.flags.liftoff, { defPct: num(t.def) });
        battle.on('hit', c => { if (c.source === unit && c.dmg.isAttack && unit.s.flags.liftoff) c.dmg.amount *= num(t.atk_scale, 1); }, { owner: unit });
        battle.on('beforeAttack', c => {
          if (c.attacker !== unit || !unit.skill?.active || unit.skill.id !== S2) return;
          let ground = 0;
          c.targets = enemiesInGrid(battle, unit).filter(e => e.isFlying || ++ground <= num(b2['attack@max_walk_target'], 2)).slice(0, num(b2['attack@max_target'], 3));
        }, { owner: unit });
      },
    };
  },
};
