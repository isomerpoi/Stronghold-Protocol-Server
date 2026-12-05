// server/sim/content/kits/ops/third-highmo.js — 海沫 (char_4066_highmo) kit, tier 3, 收割者 (reaper).
// A 第三期 shop operator (act3autochess@V3_1): its chess id (`chess_char_3_04_a`) names 琳琅诗怀雅 on the default data, so
// this is a charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_04_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7), built from the third season's character_table / skill_table (v79 client).
//
// - 特性 (收割者): 无法被友方角色治疗、攻击造成群体伤害、每攻击到一个敌人回复自身 50 生命（`trait.bb.value`），最大生效数等于
//   阻挡数 — the ENGINE's reaper default (server/sim/professions.js `reaper`: noHeal + allInRange + installReaperHeal), so
//   the kit adds nothing for it (a kit adding it too would heal twice).
// - 收割，给养 (talent 0): 每攻击到一个敌人回复自身 `value`(35) 元素损伤，最大生效数等于阻挡数 — an element-GAUGE recovery per
//   enemy hit, capped at the unit's block count per attack (PRTS 元素损伤: the gauge, not HP). `battle.healElement`.
// - 罹患，浸染 (talent 1): 「在【水月与深蓝之树】中」攻击速度 +25、阻挡数 +1 — 水月与深蓝之树 is a ROGUELIKE theme, not a
//   卫戍协议 rule, so it does not apply to this season [ASSUMED: no 卫戍协议 source mentions it; the talent is inert here].
// - 洄游 (S1, AUTO — 下次攻击): 攻击力提升至 `atk_scale`(120% Lv4 / 135% Lv7) 并连续攻击两次 — an instant attack override,
//   `attack: { atkScale, hits: 2 }` (the data's `atk_scale`; the two hits are the text's 连续攻击两次).
// - 浅海免疫 (S2, MANUAL, 20 s): 攻击力 +`atk`(40%/50%)、获得 `prob`(45%/50%) 物理闪避、攻击范围内有敌人倒下时恢复自身最大生命值的
//   `hp_ratio`(6%/7%) — a duration skill whose death watch is gated on the skill being active.

import { num, talentBb, skillRec, up, onHitBy } from '../shared/tier1.js';

const S1 = 'skchr_highmo_1';
const S2 = 'skchr_highmo_2';
/** Per-attack counter for 收割，给养 (reset on every attack, capped at the block count). */
const TALENT_KEY = 'talent:highmo:element';

export default {
  char_4066_highmo: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? bb;
    const b2 = skillRec(chess, S2)?.bb ?? bb;
    const elementPerEnemy = Math.max(0, num(t0.value));
    const s1Scale = Math.max(0.01, num(b1.atk_scale, 1));
    const s2Atk = num(b2.atk);
    const s2Dodge = num(b2.prob);
    const s2HpRatio = num(b2.hp_ratio);
    const s2Duration = num(def.skill?.duration, 20);

    return {
      skills: {
        [S1]: { kind: 'instant', attack: { atkScale: s1Scale, hits: 2 } },
        [S2]: {
          kind: 'duration',
          duration: s2Duration,
          mods: { atkPct: s2Atk, dodgePhys: s2Dodge },
        },
      },
      talents: [
        { // 收割，给养: element gauge +value per enemy hit, at most one hit per blocked enemy per attack
          install(battle, unit) {
            if (!(elementPerEnemy > 0)) return;
            unit.mem[TALENT_KEY] = 0;
            battle.on('attack', (ctx) => {
              if (ctx.attacker === unit) unit.mem[TALENT_KEY] = 0;
            }, { owner: unit });
            onHitBy(battle, unit, () => {
              if (!up(unit)) return;
              const cap = Math.max(1, Math.floor(unit.s.blockCnt || 1));
              const n = unit.mem[TALENT_KEY] || 0;
              if (n >= cap) return;
              unit.mem[TALENT_KEY] = n + 1;
              battle.healElement({ target: unit, amount: elementPerEnemy });
            });
          },
        },
      ],
      install(battle, unit) {
        // 浅海免疫: 攻击范围内有敌人倒下时恢复自身最大生命值 hp_ratio (only while the skill runs)
        if (!(s2HpRatio > 0)) return;
        battle.on('death', (c) => {
          if (!up(unit)) return;
          const sk = unit.skill;
          if (!sk || !sk.active || sk.id !== S2) return;
          const dead = c.unit;
          if (!dead || dead.side !== 'enemy') return;
          if (Math.max(Math.abs(dead.x - unit.x), Math.abs(dead.y - unit.y)) > (unit.rangeRadius ?? 1.5)) return;
          battle.heal({ source: unit, target: unit, amount: unit.s.maxHp * s2HpRatio, tags: ['talent', 'highmo:s2'] });
        }, { owner: unit });
      },
    };
  },
};
