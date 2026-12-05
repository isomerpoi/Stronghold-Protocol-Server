// 褐果: scale elemental recovery before the engine heals; retain normal medic target selection.
import { num, talentBb, skillRec, skillBbOf } from '../shared/tier1.js';
const S1 = 'skchr_chnut_1', S2 = 'skchr_chnut_2';
export default {
  char_4041_chnut: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    return {
      skills: {
        [S1]: { kind: num(skillRec(chess, S1)?.maxChargeTime, 1) > 1 ? 'charges' : 'instant', heal: true, attack: {}, onStart({ battle, unit }) { battle.forceAttack(unit); } },
        [S2]: { kind: 'duration', duration: skillRec(chess, S2)?.duration, mods: { aspd: num(b2.attack_speed) }, targeting: { rangeGrid: skillRec(chess, S2)?.rangeGrid },
          onStart({ unit }) { unit.mem.chnutLast = null; }, onEnd({ unit }) { unit.mem.chnutLast = null; },
        },
      },
      install(battle, unit) {
        battle.on('deploy', c => { if (c.unit === unit) unit.mem.chnutLast = null; }, { owner: unit });
        battle.on('beforeAttack', c => {
          if (c.attacker !== unit || !c.targets[0]) return;
          const target = c.targets[0], active = unit.skill?.active, s2 = active && unit.skill.id === S2;
          const repeat = s2 && unit.mem.chnutLast === target.id ? num(b2['attack@heal_continuously_scale'], 1) : 1;
          const instant = active && unit.skill.id === S1 ? num(b1.trait_scale, 1) : 1;
          c.profile.heal = { ...c.profile.heal, elementHealRatio: num(chess.trait?.bb?.ep_heal_ratio, 0.5) * repeat * instant * (target.ground ? num(t.ep_heal_scale, 1) : 1) };
          c.profile.healScale = repeat;
          unit.mem.chnutLast = s2 ? target.id : null;
        }, { owner: unit });
      },
    };
  },
};
