// 医疗阿米娅: char_patch_table template, both skills and the global HP/regeneration talent.
import { num, talentBb, skillRec, skillBbOf, alliesInGridOf, enemiesInGrid, up, once } from '../shared/tier1.js';
const S1 = 'skchr_amiya3_1', S2 = 'skchr_amiya3_2';
export default {
  char_1037_amiya3: (bb, chess) => {
    const t = talentBb(chess), b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    return {
      skills: {
        [S1]: { kind: 'duration', duration: skillRec(chess, S1)?.duration, mods: { aspd: num(b1.attack_speed) } },
        [S2]: { kind: 'duration', duration: skillRec(chess, S2)?.duration, attack: { dmgType: 'true', maxTargets: 2 },
          onStart({ battle, unit }) {
            const targets = enemiesInGrid(battle, unit), atk = unit.s.atk;
            for (const target of targets) {
              battle.dealDamage({ source: unit, target, amount: atk * num(b2.atk_scale, 1), type: 'arts', isSkill: true });
              if (target.alive) battle.addBuff(target, { key: 'amiya3:debuff', source: unit, duration: num(b2['amiya3_s_2[debuff].duration']), mods: { aspd: num(b2['amiya3_s_2[debuff].attack_speed']), moveMul: 1 + num(b2['amiya3_s_2[debuff].move_speed']) } });
            }
            battle.addBuff(unit, { key: 'amiya3:atk', mods: { atkPct: Math.min(targets.length, num(b2.max_stack_cnt, 5)) * num(b2.atk) } });
          },
          onEnd({ battle, unit, skill }) { battle.removeBuff(unit, 'amiya3:atk'); skill.noSkill = true; skill.setSpTotal(0); },
        },
      },
      install(battle, unit) {
        unit.mem.amiya3Talent = t;
        battle.on('attack', c => {
          if (c.attacker !== unit || !unit.skill?.active || unit.skill.id !== S1) return;
          for (const target of alliesInGridOf(battle, unit, skillRec(chess, S1)?.rangeGrid)) battle.heal({ source: unit, target, amount: unit.s.atk * num(b1.heal_scale), isSkill: true });
        }, { owner: unit });
        once(battle, 'amiya3:aura', () => {
          const sync = () => {
            let hp = 0, regen = 0;
            for (const a of battle.allyUnits) if (up(a) && a.mem.amiya3Talent) {
              hp = Math.max(hp, num(a.mem.amiya3Talent.max_hp));
              if (a.skill?.active) regen = Math.max(regen, num(a.mem.amiya3Talent.hp_recovery_per_sec_by_max_hp_ratio));
            }
            for (const a of battle.allyUnits) {
              if (!up(a)) continue;
              const current = a.findBuff('amiya3:aura');
              if (!hp && !regen) { if (current) battle.removeBuff(a, current); continue; }
              if (current?.mods.hpPct === hp && current.mods.hpRegenRatio === regen) continue;
              battle.addBuff(a, { key: 'amiya3:aura', mods: { hpPct: hp, hpRegenRatio: regen } });
            }
          };
          for (const event of ['deploy', 'death', 'skillStart', 'skillEnd', 'tick']) battle.on(event, sync);
        });
      },
    };
  },
};
