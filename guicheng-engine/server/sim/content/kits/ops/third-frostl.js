// server/sim/content/kits/ops/third-frostl.js — 霜叶 (char_193_frostl) kit, tier 1, 近卫 (WARRIOR / lord).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_13_a (`trait.bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「可以进行远程攻击，但此时攻击力降低至 `atk_scale`(80%)」: [ASSUMED] "远程" = a victim beyond her own + front tile
//   (her grid is 领主's 3-tile spread); those hits are multiplied by atk_scale in the `hit` hook.
// - 寒霜枪刃 (S1, AUTO / attack SP): 下次攻击 `atk_scale`(120%) × ATK，并令目标 `move_speed`(−28%) 减速 `duration`(2) s.
// - 凝冰枪刃 (S2, 25 s): 攻击速度 +`attack_speed`(20)；每次攻击令目标 `move_speed`(−36%) 减速，`prob`(20%) 几率束缚
//   `debuff`(1.5) s (`bind`).

import { batMod, num, skillRec, talentBb, talentGrid } from '../shared/tier1.js';

const S1 = 'skchr_frostl_1';
const S2 = 'skchr_frostl_2';
const SLOW_KEY = 'skill:frostl:slow';

export default {
  char_193_frostl: (bb, chess, def) => {
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const s1Scale = num(b1.atk_scale, 1.2);
    const s1Move = num(b1.move_speed);
    const s1Secs = num(b1.duration, 2);
    const s2Move = num(b2.move_speed);
    const s2Prob = num(b2.prob);
    const s2Bind = num(b2.debuff, 1.5);

    return {
      install(battle, unit) {
        const grid = talentGrid(chess, 0);
        if (!grid) return;
        unit.rangeGrid = grid;
        battle.refreshRange(unit);
        battle.addBuff(unit, { key: 'talent:frostl:cover', persist: true, allowDead: true,
          mods: { batPct: batMod(talentBb(chess, 0).base_attack_time, chess) } });
      },
      skillId: S1,
      skill: {
        kind: 'instant',
        attack: {
          atkScale: s1Scale,
          onEachHit({ battle, unit, target }) {
            battle.addBuff(target, { key: SLOW_KEY, mods: { moveMul: 1 + s1Move }, duration: s1Secs, source: unit });
          },
        },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration ?? skillRec(chess, S2)?.duration, 25),
          mods: { aspd: num(b2.attack_speed) },
          attack: {
            onEachHit({ battle, unit, target }) {
              battle.addBuff(target, { key: SLOW_KEY, mods: { moveMul: 1 + s2Move }, duration: 1.2, source: unit });
              if (s2Prob > 0 && battle.rng.chance(s2Prob)) battle.applyStatus(target, 'bind', { duration: s2Bind, source: unit });
            },
          },
        },
      },
    };
  },
};
