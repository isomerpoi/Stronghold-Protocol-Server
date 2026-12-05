// server/sim/content/kits/ops/third-fang2.js — 历阵锐枪芬 (char_1036_fang2) kit, tier 3, 冲锋手 (charger).
// A 第三期 shop operator (act3autochess@V3_1): its chess id (`chess_char_3_21_a`) names another operator on the default
// data — a charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_21_a (Lv4) and its elite _b (Lv7).
//
// - 特性 (冲锋手): 击杀敌人后获得 `cost`(1) 点部署费用，撤退时返还初始部署费用 — the ENGINE's charger default
//   (professions.js), so the kit adds nothing for it.
// - 轻装上阵 discounts her first deployment and her owner's next operator deployment after she leaves.
//   The opening board deploys for free. Paid redeploys use the adjusted cost before testing the owner's DP.
// - 迅捷出击 (S1, AUTO, 可充能 `cnt` 次): 下一次攻击变为攻击力 `atk_scale`(135%/150%) 的二连击，且击败敌人后额外 +`cost`(1)
//   费用 — an instant skill with the data's charge count (`def.skill.maxCharges`), the two hits from the text, and a
//   kill-watch on the skill's own tag that pays `cost` DP per kill.
// - 阵列猛击 (S2, PASSIVE): 攻击力 +`atk`(85%/95%)、防御力 +`def`(25%/30%)、阻挡数 +`block_cnt`(1)、同时攻击阻挡的所有敌人 —
//   a persistent buff while that skill is the selected one; the "攻击所有阻挡目标" part is the engine's
//   `profession.hitAllBlocked` behaviour, set through the skill's attack spec.

import { num, talentBb, skillBbOf } from '../shared/tier1.js';
import { FORCED_EXIT } from '../../../constants.js';

const S1 = 'skchr_fang2_1';
const S2 = 'skchr_fang2_2';

export default {
  char_1036_fang2: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const s1Scale = Math.max(0.01, num(b1.atk_scale, 1));
    const s1Cost = Math.max(0, num(b1.cost));
    const s2Atk = num(b2.atk);
    const s2Def = num(b2.def);
    const s2Block = Math.max(0, Math.floor(num(b2.block_cnt)));
    const firstDiscount = Math.max(0, -num(t.runtime_cost));
    const nextDiscount = Math.max(0, -num(t.value));

    return {
      skills: {
        [S1]: {
          kind: (def.skill?.maxCharges ?? 1) > 1 ? 'charges' : 'instant',
          attack: {
            atkScale: s1Scale, hits: 2,
            onEachHit({ battle, unit, target, dealt }) {
              if (dealt > 0 && !target.alive && target.removeReason === 'killed') battle.addDp(unit.ownerId, s1Cost);
            },
          },
        },
        [S2]: { kind: 'passive', attack: { hitAllBlocked: true }, mods: { atkPct: s2Atk, defPct: s2Def, blockCnt: s2Block } },
      },
      talents: [],
      install(battle, unit) {
        const first = Math.min(unit.base.cost, firstDiscount);
        let firstPending = true;
        unit.base.cost -= first;
        const waiting = new Map();
        let nextPending = false;
        const apply = a => {
          if (a.ownerId !== unit.ownerId || a.kind !== 'op' || a.alive || a.removed || waiting.has(a)) return;
          const amount = Math.min(a.base.cost, nextDiscount);
          waiting.set(a, amount);
          a.base.cost -= amount;
        };
        battle.on('death', ({ unit: gone, reason }) => {
          if (gone === unit && reason !== FORCED_EXIT && !nextPending) {
            nextPending = true;
            for (const a of battle.allyUnits) apply(a);
          } else if (nextPending) apply(gone);
        });
        battle.on('deploy', ({ unit: entering, move }) => {
          if (move || entering.kind !== 'op' || entering.ownerId !== unit.ownerId) return;
          if (entering === unit && firstPending) {
            unit.base.cost += first;
            firstPending = false;
          }
          if (nextPending) {
            for (const [a, n] of waiting) a.base.cost += n;
            waiting.clear();
            nextPending = false;
          }
        });
      },
    };
  },
};
