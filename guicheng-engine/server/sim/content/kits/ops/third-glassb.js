// server/sim/content/kits/ops/third-glassb.js — 真理 (char_195_glassb) kit, tier 2, 辅助 (SUPPORT / slower).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_21_a (`trait.bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击造成法术伤害，并对敌人造成短暂的停顿」: the arts part is the record's `dmgType: arts`; the hold is a `hit`
//   hook applying `sluggish` for `sluggish`(0.8) s.
// - 专心致志 (S1, 23 s): 攻击间隔较大幅度缩短 (`base_attack_time` −0.9 read through `batMod`, whose 缩短 rule turns it into a
//   −90 % multiplier on her 1.9 s interval).
// - 文学风暴 (S2, 22 s): 攻击力 +`atk`(25%)，攻击范围扩大（x-2），额外攻击两个目标
//   (`attack@max_target` 3 ⇒ the main victim + two more).

import { num, skillRec, batMod, talentBb } from '../shared/tier1.js';

const S1 = 'skchr_glassb_1';
const S2 = 'skchr_glassb_2';

export default {
  char_195_glassb: (bb, chess, def) => {
    const tb = (chess && chess.trait && chess.trait.bb) || {};
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const s2 = skillRec(chess, S2);
    const b2 = s2?.bb ?? {};
    const hold = num(tb.sluggish, 0.8);

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 23),
        mods: { batPct: batMod(b1.base_attack_time, chess, '攻击间隔较大幅度缩短') },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(s2?.duration, 22),
          mods: { atkPct: num(b2.atk) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 1))), rangeGrid: s2?.rangeGrid },
        },
      },
      install(battle, unit) {
        const talent = talentBb(chess, 0);
        if (talent.attack_speed || talent.def) battle.addBuff(unit, {
          key: 'talent:glassb:seeker', persist: true, allowDead: true,
          mods: { defPct: num(talent.def), aspd: num(talent.attack_speed) },
        });
        if (!(hold > 0)) return;
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
          if (c.dmg.type === 'element') return;
          battle.applyStatus(c.target, 'sluggish', { duration: hold, source: unit });
        }, { owner: unit });
      },
    };
  },
};
