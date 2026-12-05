// server/sim/content/kits/ops/third-cammou.js — 卡达 (char_328_cammou) kit, tier 1, 术师 (CASTER / funnel).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_09_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「操作浮游单元造成法术伤害；单元攻击同一敌人伤害提升（最高 `max_atk_scale`(110%) 攻击力）」 is the funnel
//   profession's own drone (`init_atk_scale` / `delta_atk_scale` / `max_stack_cnt` are the record's keys) — no kit code.
// - 协调一致 (talent 0): 自身与浮游单元的攻击速度 +`attack_speed`(6) — a persistent `aspd` buff.
// - 攻击力强化·β型 (S1, 25 s): 攻击力 +`atk`(35%).
// - 同步索敌攻击 (S2, 23 s): 攻击范围扩大（3-3），攻击力 +`atk`(49%)；每次攻击
//   `attack@prob`(23%) 几率晕眩目标 `attack@stun`(0.4) s.

import { num, talentBb, skillRec, statBuff } from '../shared/tier1.js';

const S1 = 'skcom_atk_up[2]';
const S2 = 'skchr_cammou_2';
const TALENT_KEY = 'talent:cammou:sync';

export default {
  char_328_cammou: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const s2 = skillRec(chess, S2);
    const b2 = s2?.bb ?? {};
    const aspd = num(t0.attack_speed);
    const prob = num(b2['attack@prob']);
    const stun = num(b2['attack@stun'], 0.4);

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 25),
        mods: { atkPct: num(b1.atk) },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(s2?.duration, 23),
          mods: { atkPct: num(b2.atk) },
          targeting: { rangeGrid: s2?.rangeGrid },
        },
      },
      talents: [{ install(battle, unit) { if (aspd) statBuff(battle, unit, TALENT_KEY, { aspd }); } }],
      install(battle, unit) {
        if (!(prob > 0) || !(stun > 0)) return;
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
          if (c.dmg.type === 'element') return;
          const sk = unit.skill;
          if (!sk || sk.id !== S2 || !sk.active) return;
          if (!battle.rng.chance(prob)) return;
          battle.applyStatus(c.target, 'stun', { duration: stun, source: unit, force: true });
        }, { owner: unit });
      },
    };
  },
};
