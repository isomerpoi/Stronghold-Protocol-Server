// server/sim/content/kits/ops/third-swllow.js — 灰喉 (char_367_swllow) kit, tier 1, 速射手 (fastshot).
// 第三期 charId kit (THIRD_KIT_FILES, README "Registering a kit", §35.22.9).
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_1_07_a (Lv4) / _b (Lv7).
//
// - 特性 (速射手): 优先攻击空中单位 — the ENGINE's fastshot default.
// - 顺风 (talent 0): 攻击速度 +`attack_speed`(6) — a persistent aspd buff (`prob` 0 / `atk_scale` 1.5 belong to the
//   generic talent record and apply to nothing here).
// - 迅捷射击 (S1, AUTO, 下次攻击, 可充能 `cnt` 次): 连续射击 2 次，每次 `atk_scale`(110%/125%) — charges kind with
//   `attack: { atkScale, hits: 2 }` (the hit count is the text's 连续射击2次).
// - 强弩 (S2, MANUAL, 16 s): 攻击力 +`atk`(15%/20%)、攻击变为 3 连射 — `mods.atkPct` + `attack: { hits: 3 }`.

import { num, talentBb, skillBbOf, statBuff } from '../shared/tier1.js';

const S1 = 'skchr_swllow_1';
const S2 = 'skchr_swllow_2';
const ASPD_KEY = 'talent:swllow:aspd';

export default {
  char_367_swllow: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const aspd = num(t.attack_speed);
    const s1Scale = Math.max(0.01, num(b1.atk_scale, 1));
    const s2Atk = num(b2.atk);
    return {
      skills: {
        [S1]: {
          kind: (def.skill?.maxCharges ?? num(b1.cnt, 1)) > 1 ? 'charges' : 'instant',
          attack: { atkScale: s1Scale, hits: 2 },
        },
        [S2]: { kind: 'duration', duration: num(def.skill?.duration, 16), mods: { atkPct: s2Atk }, attack: { hits: 3 } },
      },
      talents: [{ install(battle, unit) { if (aspd > 0) statBuff(battle, unit, ASPD_KEY, { aspd }); } }],
    };
  },
};
