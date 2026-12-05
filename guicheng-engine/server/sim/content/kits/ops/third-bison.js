// server/sim/content/kits/ops/third-bison.js — 拜松 (char_325_bison) kit, tier 1, 重装 (TANK / protector).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_14_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「能够阻挡三个敌人」 is the record's own `blockCnt: 3` — no kit code.
// - 交叉掩护 (talent 0): 在场时自身防御力 +`def`(45)，自己**身后**的【先锋】/【近卫】干员也享受同样加成 — an aura on the
//   ally standing on the tile behind her (相反的朝向) whose profession is PIONEER / WARRIOR.
// - 防御力强化·γ型 (S1, 40 s): 防御力 +`def`(45%).
// - 深化阵线 (S2, 40 s): 停止攻击 (`attack.noAttack`)，防御力 +`bison_s_2[self].def`(65%)，周围 4 格友军防御力
//   +`bison_s_2[ally].def`(20%)，自身更容易受到敌人攻击 (`bison_s_2[self].taunt_level` 1).

import { TICK } from '../../../constants.js';
import { installAura, num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skcom_def_up[3]';
const S2 = 'skchr_bison_2';
const TALENT_KEY = 'talent:bison:cover';
const ALLY_KEY = 'skill:bison:line';
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export default {
  char_325_bison: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const talentDef = num(t0.def);
    const allyDef = num(b2['bison_s_2[ally].def']);

    function refreshLine({ battle, unit }) {
      if (!(allyDef > 0)) return;
      for (const [dr, dc] of NEIGHBOURS) {
        const ally = battle.unitAt(unit.tileR + dr, unit.tileC + dc);
        if (ally?.side === unit.side && battle.allySelectable(ally, unit)) {
          battle.applyStrongest(ally, ALLY_KEY, { duration: 1.5 * TICK, value: allyDef, mods: value => ({ defPct: value }), source: unit });
        }
      }
    }

    return {
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 40),
        mods: { defPct: num(b1.def) },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 40),
          mods: { defPct: num(b2['bison_s_2[self].def']), taunt: num(b2['bison_s_2[self].taunt_level'], 1) },
          attack: { noAttack: true },
          onStart: refreshLine,
          onTick: refreshLine,
        },
      },
      talents: [
        { // 交叉掩护
          install(battle, unit) {
            if (!(talentDef > 0)) return;
            installAura(battle, unit, {
              key: TALENT_KEY, value: talentDef, mods: { defFlat: talentDef }, interval: 0.1,
              select(ally) {
                if (ally === unit) return true;
                const profession = ally.def?.profession;
                return (profession === 'PIONEER' || profession === 'WARRIOR')
                  && ally.tileR === unit.tileR - unit.fwd[0] && ally.tileC === unit.tileC - unit.fwd[1];
              },
            });
          },
        },
      ],
    };
  },
};
