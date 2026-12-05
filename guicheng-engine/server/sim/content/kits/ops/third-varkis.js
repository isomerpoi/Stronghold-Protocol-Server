// 摆渡人: faction talent, once-per-attack healing and an actual overheal barrier.
import { num, talentBb, skillRec, skillBbOf, up, once } from '../shared/tier1.js';
const S1 = 'skchr_varkis_1', S2 = 'skchr_varkis_2', BARRIER = 'varkis:barrier';
export default {
  char_4166_varkis: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    return {
      skills: {
        [S1]: { kind: 'instant', attack: { atkScale: num(b1.atk_scale, 1), hits: 3 } },
        [S2]: { kind: 'duration', duration: skillRec(chess, S2)?.duration, attack: { atkScale: num(b2['attack@s2_atk_scale'], 1) } },
      },
      install(battle, unit) {
        unit.mem.varkisScale = num(t.talent_atk_scale, 1);
        once(battle, 'varkis:minos', () => battle.on('hit', c => {
          if (!c.dmg.isAttack || c.source?.side !== 'ally' || c.target?.side !== 'enemy' || c.source.def.raw?.nationId !== 'minos' || c.target.hpRatio > c.source.hpRatio) return;
          let scale = 1;
          for (const a of battle.allyUnits) if (up(a)) scale = Math.max(scale, a.mem.varkisScale ?? 1);
          c.dmg.amount *= scale;
        }));
        battle.on('attack', c => {
          if (c.attacker !== unit || !up(unit) || !unit.skill?.active || unit.skill.id !== S2) return;
          // Observe the final healing modifier so only actual overflow becomes a barrier (including 禁疗).
          let overflow = 0;
          const off = battle.on('modifierApplied', h => {
            if (h.kind === 'heal' && h.source === unit && h.target === unit) overflow += Math.max(0, h.amount - h.hpRestored);
          });
          try { battle.heal({ source: unit, target: unit, amount: unit.s.maxHp * num(b2['attack@hp_ratio']) }); } finally { battle.off(off); }
          if (overflow > 0) battle.addBuff(unit, { key: BARRIER, shield: Math.min(unit.s.maxHp * num(b2.max_hp_ratio, 1), (unit.findBuff(BARRIER)?.shield ?? 0) + overflow) });
        }, { owner: unit });
        battle.on('tick', () => {
          const barrier = unit.findBuff(BARRIER);
          if (!barrier || (unit.skill?.active && unit.skill.id === S2)) return;
          barrier.shield = Math.max(0, barrier.shield - num(b2.dynamic_dec_per_sec, 100) * battle.dt);
          if (!barrier.shield) battle.removeBuff(unit, barrier);
        }, { owner: unit });
      },
    };
  },
};
