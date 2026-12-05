// server/sim/content/kits/ops/third-buildr.js — 青枳 (char_488_buildr) kit, tier 3, 尖兵 (pioneer).
// A 第三期 shop operator (act3autochess@V3_1): its chess id (`chess_char_3_27_a`) names another operator on the default
// data — a charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_27_a (Lv4) and its elite _b (Lv7).
//
// - 特性 (尖兵): 能够阻挡两个敌人 — the ENGINE's pioneer default, nothing to add.
// - 拆迁队守则 (talent 0): 在战场停留 `interval`(30) s 后，生命上限 +`max_hp`(18%/21%) — one one-shot hpPct buff once the
//   unit has been deployed for that long (`battle.time`, the deployment time is `unit.deployAt` when present, else 0).
// - 冲锋号令·β型 (S1, `skcom_charge_cost[3]`, AUTO): 立即获得 `cost`(12) 点部署费用 — `battle.addDp` (the generic
//   先锋 burst, the same shape as 德克萨斯's kit).
// - 街区保护 (S2, MANUAL): 立即获得 `cost`(10/11) 费用；技能期间 攻击力 +`atk`(10%/20%)、防御力 +`def`(40%/50%)。
//   第二次及以后使用时改为「持续无限、每 `buildr_s_2[b].interval`(4.5/4) s 额外获得 1 点费用」。

import { num, talentBb, skillBbOf } from '../shared/tier1.js';

const S1 = 'skcom_charge_cost[3]';
const S2 = 'skchr_buildr_2';
const HP_KEY = 'talent:buildr:hp';

export default {
  char_488_buildr: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const hpPct = num(t.max_hp);
    const waitSec = num(t.interval, 30);
    const s2Cost = num(b2.cost);
    const s2Atk = num(b2.atk);
    const s2Def = num(b2.def);
    const s2Interval = num(b2['buildr_s_2[b].interval'], 4.5);
    const s2Duration = num(def.skill?.duration, 15);

    return {
      skills: {
        [S1]: {
          kind: 'instant', trigger: { rule: 'SP_FULL' },
          onStart({ battle, unit }) {
            const n = Math.max(0, num(b1.cost, 12));
            if (n > 0) battle.addDp(unit.ownerId, n);
            battle.fx('dp', { x: unit.x, y: unit.y, n, id: unit.id });
          },
        },
        [S2]: {
          kind: 'duration', duration: s2Duration,
          mods: { atkPct: s2Atk, defPct: s2Def },
          onStart({ battle, unit, skill }) {
            if (s2Cost > 0) battle.addDp(unit.ownerId, s2Cost);
            const second = unit.mem.buildrCastSeq === unit.deploySeq;
            unit.mem.buildrCastSeq = unit.deploySeq;
            unit.mem.buildrDpTime = 0;
            if (second) skill.timeLeft = Infinity;
          },
          onTick({ battle, unit, skill, dt }) {
            if (skill.timeLeft !== Infinity || !(s2Interval > 0)) return;
            unit.mem.buildrDpTime += dt;
            const packets = Math.floor((unit.mem.buildrDpTime + 1e-9) / s2Interval);
            if (packets > 0) {
              unit.mem.buildrDpTime -= packets * s2Interval;
              battle.addDp(unit.ownerId, packets * num(b2['buildr_s_2[b].cost'], 1));
            }
          },
        },
      },
      talents: [
        { // 拆迁队守则
          install(battle, unit) {
            if (!(hpPct > 0)) return;
            battle.on('tick', () => {
              if (!unit.alive || !unit.deployed || unit.mem.buildrTalentSeq === unit.deploySeq) return;
              if (battle.time - unit.deployedAt + 1e-9 < waitSec) return;
              unit.mem.buildrTalentSeq = unit.deploySeq;
              battle.addBuff(unit, { key: HP_KEY, mods: { hpPct } });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
