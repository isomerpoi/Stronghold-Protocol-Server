// server/sim/content/kits/ops/third-leto.js — 烈夏 (char_194_leto) kit, tier 1, 近卫 (WARRIOR / lord).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_16_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「可以进行远程攻击，但此时攻击力降低至 `atk_scale`(80%)」: as in 霜叶's kit, [ASSUMED] "远程" = a victim beyond her
//   own + front tile; S2 lifts the penalty for its duration (「远程攻击不再降低攻击力」).
// - 快点快点！ (talent 0): 开启技能时，【乌萨斯学生自治团】干员攻击速度 +`attack_speed`(13)，持续至技能结束 — on each
//   skill start, every ready ally of that bond gets the buff for the skill's duration.
// - 迅捷打击·γ型 (S1, 35 s): 攻击力 +`atk`(27%)，攻击速度 +`attack_speed`(25).
// - 一呼百应 (S2, 25 s): 立刻使技能就绪的【乌萨斯学生自治团】干员同时开启技能；自身攻击力 +`atk`(50%)，额外攻击一个目标
//   (`attack@max_target` 2)，远程攻击不再降低攻击力.
//   [ASSUMED] the ally skills are triggered only for readied allies (`skill.ready`), and the bond is read from her own
//   record's bond list (the first bond that names 乌萨斯 = `ursusShip`).

import { isStudent } from '../shared/ursusStudents.js';
import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_leto_2';
const BUF_KEY = 'talent:leto:cheer';

export default {
  char_194_leto: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const cheer = num(t0.attack_speed);
    /** 技能开启时：同【乌萨斯】干员获得攻速加成，直到技能结束。 */
    function cheerAllies(battle, unit, seconds) {
      if (!(cheer > 0)) return;
      for (const a of battle.alliesFor(unit)) {
        if (!a.alive || !isStudent(a)) continue;
        battle.addBuff(a, { key: BUF_KEY, mods: { aspd: cheer }, duration: seconds, refresh: 'replace', tags: ['skill'] });
        battle.fx('buff', { x: a.x, y: a.y, id: a.id, skill: 'leto:cheer' });
      }
    }

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 35),
        mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) },
        onStart({ battle, unit, skill }) { cheerAllies(battle, unit, skill.duration); },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 25),
          mods: { atkPct: num(b2.atk) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 2))) },
          attack: { dmgMul: () => 1 },
          onStart({ battle, unit, skill }) {
            cheerAllies(battle, unit, skill.duration);
            // 一呼百应: ready 【乌萨斯】 allies cast at once
            for (const a of battle.alliesFor(unit)) {
              if (!a.alive || a === unit || !isStudent(a)) continue;
              if (!a.skill || !a.skill.ready) continue;
              a.skill.activate('leto:rally');
            }
          },
        },
      },
    };
  },
};
