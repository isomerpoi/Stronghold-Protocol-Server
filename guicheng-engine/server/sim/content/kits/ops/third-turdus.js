// 乌啾 — chain geometry, target ordering and decay use the profession's standard chain.
import { acquireTargets, performAttack } from '../../../ai.js';
import { num, skillRec, talentBb, traitBb } from '../shared/tier1.js';

const S1 = 'skchr_turdus_1';
const S2 = 'skchr_turdus_2';

export default {
  char_4224_turdus: (bb, chess) => {
    const trait = traitBb(chess);
    const talent = talentBb(chess, 0);
    const first = skillRec(chess, S1);
    const second = skillRec(chess, S2)?.bb ?? {};
    const total = Math.max(1, Math.floor(num(trait['chain.max_target'], 3)));
    const extraJumps = Math.max(0, Math.floor(num(first?.bb['attack@chain.extra_value'])));
    const selfScale = num(talent['chain.atk_scale_2'], 1.25);
    const chain = {
      mode: 'chain', count: total, falloff: 1 - num(trait['chain.atk_scale'], 0.75),
      extraJumpScale: (target) => target.def?.charId === 'char_4224_turdus' ? selfScale : 0,
    };
    const duration = num(second.bonus_duration, 10);
    const healScale = num(second['turdus_s2[continues_heal].heal_scale'], 0.2);
    function bless(battle, source, target) {
      battle.applyStatus(target, 'camou', { duration, source });
      battle.addBuff(target, {
        key: 'skill:turdus:blessing', duration, interval: 1, source, refresh: 'replace',
        onTick() { battle.heal(source, target, source.s.atk * healScale); },
      });
    }
    return {
      skillId: S1,
      skill: {
        kind: 'duration', duration: num(first?.duration, 25), heal: true,
        mods: { aspd: num(first?.bb.attack_speed) },
        attack: { heal: { ...chain, count: total + extraJumps } },
      },
      skills: {
        [S2]: {
          kind: 'instant', heal: true,
          onStart({ battle, unit }) {
            const loss = num(second['turdus_s2[self_damage].hp_ratio'], 0.15);
            battle.dealHPLose({ source: unit, target: unit, amount: unit.hp * loss });
            const profile = { ...unit.profile, isSkill: true, heal: { ...chain, onRecipient: bless } };
            const targets = acquireTargets(battle, unit, profile);
            if (targets.length) performAttack(battle, unit, profile, targets);
          },
        },
      },
      talents: [{
        install(battle, unit) { unit.profile = { ...unit.profile, heal: chain }; },
      }],
    };
  },
};
