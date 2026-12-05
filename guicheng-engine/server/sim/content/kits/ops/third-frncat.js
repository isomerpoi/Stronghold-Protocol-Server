// server/sim/content/kits/ops/third-frncat.js — 慕斯 (char_185_frncat) kit, tier 1, 近卫 (WARRIOR / artsfghter).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_05_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击造成法术伤害」 is the record's own `dmgType: arts` — no kit code.
// - 连击 (talent 0): 攻击时 `prob`(13%) 几率连续攻击两次 — a `hit` roll that lands a second instance of the same attack
//   (tagged so it cannot chain).
// - 挠伤 (S1, AUTO / attack SP): 下次攻击攻击力 +`atk`(45%)，5 秒内使目标攻击力 −`frncat_s_1[debuff].atk`(20%)
//   (`frncat_s_1[debuff].duration` 5 s) — the skill's own attack bonus plus a target debuff applied on the hit.
// - 炸毛 (S2, 40 s): 攻击力 +`atk`(36%)，防御力 +`def`(36%).

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_frncat_1';
const S2 = 'skchr_frncat_2';
const DOUBLE_TAG = 'frncat:double';
const WEAKEN_KEY = 'skill:frncat:weaken';

export default {
  char_185_frncat: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const prob = num(t0.prob);
    const s1Atk = num(b1.atk);
    const weaken = -num(b1['frncat_s_1[debuff].atk'], -0.2);
    const weakenSecs = num(b1['frncat_s_1[debuff].duration'], 5);

    return {
      skill: {
        kind: 'instant',
        attack: { atkScale: 1 + s1Atk },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration ?? skillRec(chess, S2)?.duration, 40),
          mods: { atkPct: num(b2.atk), defPct: num(b2.def) },
        },
      },
      talents: [
        { // 连击 + 挠伤的减攻击 debuff
          install(battle, unit) {
            battle.on('hit', (c) => {
              if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
              if (!c.dmg.isAttack || c.dmg.type === 'element') return;
              const tags = c.dmg.tags || [];
              if (tags.includes(DOUBLE_TAG)) return;
              // 挠伤: while its attack runs, the victim loses attack for a few seconds
              if (unit.skill?.id === S1 && c.dmg.isSkill && weaken > 0 && weakenSecs > 0) {
                battle.addBuff(c.target, { key: WEAKEN_KEY, mods: { atkPct: -weaken }, duration: weakenSecs, refresh: 'replace' });
              }
              // 连击: a second instance of the same hit
              if (prob > 0 && battle.rng.chance(prob)) {
                battle.dealDamage(unit, c.target, {
                  amount: c.dmg.amount, type: c.dmg.type || 'arts',
                  isAttack: true, isSkill: c.dmg.isSkill, attackId: c.dmg.attackId,
                  tags: [...tags, DOUBLE_TAG, 'talent'],
                });
              }
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
