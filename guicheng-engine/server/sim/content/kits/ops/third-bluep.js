// server/sim/content/kits/ops/third-bluep.js — 蓝毒 (char_129_bluep) kit, tier 2, 狙击 (SNIPER / fastshot).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_02_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「优先攻击空中单位」 is the record's own targeting priority (the fastshot profession hits air) — no kit code.
// - 神经毒素 (talent 0): 攻击使目标中毒，在 `duration`(3.1 s) 内每秒受到 `poison_damage`(40) 点法术伤害 — a `hit` hook
//   that refreshes a per-target poison timer; each second deals arts damage tagged `bluep:poison`.
// - 二重射击·自动 (S1, AUTO / attack SP): 「下次攻击**额外攻击一个目标**，造成 `atk_scale`(140%) × ATK 物理伤害」 —
//   `attack: { maxTargets: 2, atkScale }` ([ASSUMED] both victims take the same 140 %: the record gives one scale and
//   no separate main-target scale).
// - 毒液散射 (S2, 23 s): 攻击力 +`atk`(20%)，每次攻击额外攻击 2 个目标 (`attack@times` 1 ⇒ one main + two extra) —
//   `targeting: { maxTargets: 3 }`.

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_bluep_1';
const S2 = 'skchr_bluep_2';
const POISON_TAG = 'bluep:poison';
const POISON_KEY = 'talent:bluep:poison';

export default {
  char_129_bluep: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const poison = num(t0.poison_damage);
    const poisonSecs = Math.max(1, Math.round(num(t0.duration, 3)));
    const extraTargets = Math.max(0, Math.floor(num(b2['attack@times'], 0)));

    return {
      skill: {
        kind: 'instant',
        attack: { atkScale: num(b1.atk_scale, 1.4), maxTargets: 2 },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration ?? skillRec(chess, S2)?.duration, 23),
          mods: { atkPct: num(b2.atk) },
          targeting: { maxTargets: 1 + 2 + extraTargets },   // the main victim + 「额外攻击 2 个目标」 + the record's times
        },
      },
      talents: [
        { // 神经毒素
          install(battle, unit) {
            if (!(poison > 0)) return;
            battle.on('hit', (c) => {
              if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
              if (c.dmg.type === 'element') return;
              const target = c.target;
              battle.addBuff(target, { key: POISON_KEY, duration: poisonSecs + 0.05, refresh: 'replace' });
              if (target.mem && target.mem.bluepPoison) return;      // one running ticker per victim
              target.mem ??= {};
              target.mem.bluepPoison = true;
              let left = poisonSecs;
              const timer = battle.every(1, (b, sc) => {
                const live = target.alive && target.findBuff(POISON_KEY);
                if (!live || --left < 0) { if (target.mem) target.mem.bluepPoison = false; sc.cancel(); return; }
                b.dealDamage(unit, target, {
                  amount: poison, type: 'arts', isSkill: true, tags: ['talent', POISON_TAG],
                });
              }, { owner: unit });
              void timer;
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
