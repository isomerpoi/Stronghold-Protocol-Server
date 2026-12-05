// 折光: use the shared apoptosis gauge, burst state and elemental HP-damage pipeline.
import { num, talentBb, skillRec, skillBbOf, enemiesInGrid, toggleBuff } from '../shared/tier1.js';
export default {
  char_499_kaitou: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, 'skchr_kaitou_1'), b2 = skillBbOf(chess, 'skchr_kaitou_2');
    const hit = (v) => ({ battle, unit, target, dealt }) => {
      if (!target.alive) return;
      if (target.findBuff('apoptosisBurst')) battle.dealDamage({ source: unit, target, amount: unit.s.atk * num(v['attack@extra_ep_damage_scale']), type: 'elemental', element: 'apoptosis', isSkill: true });
      else if (dealt > 0 && v['attack@ep_damage_ratio']) battle.dealElementDamage({ source: unit, target, amount: dealt * num(v['attack@ep_damage_ratio']), element: 'apoptosis' });
    };
    return {
      skills: {
        skchr_kaitou_1: { kind: 'duration', duration: skillRec(chess, 'skchr_kaitou_1')?.duration, mods: { atkPct: num(b1.atk) }, attack: { onEachHit: hit(b1) } },
        skchr_kaitou_2: { kind: 'duration', duration: skillRec(chess, 'skchr_kaitou_2')?.duration, mods: { aspd: num(b2.attack_speed) }, attack: { maxTargets: 2, onEachHit: hit(b2) } },
      },
      talents: [{ install(battle, unit) {
        toggleBuff(battle, unit, 'kaitou:talent', () => enemiesInGrid(battle, unit).some(e => e.findBuff('apoptosisBurst')), { atkPct: num(t.atk) });
      } }],
    };
  },
};
