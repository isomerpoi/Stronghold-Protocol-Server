// server/sim/content/kits/ops/third-sidero.js — 铸铁 (char_333_sidero) kit, tier 2, 近卫 (WARRIOR / artsfghter).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_22_a (`skills[].bb` at Lv4) and its elite _b (Lv7).
//
// - 特性 「攻击造成法术伤害」 is the record's own `dmgType: arts` — no kit code.
// - 生命回复·γ型 (S1, the class skill `skcom_heal_self[3]`, instant): 立即恢复 `heal_scale`(40%) 最大生命 — a self heal at
//   the cast (`hpRegenRatio` would be a trickle; the text says 立即).
// - 破浪回神 (S2, 26 s): 攻击距离缩短（0-1），攻击力 +`atk`(60%)，每秒恢复最大生命
//   `hp_recovery_per_sec_by_max_hp_ratio`(6%) — `hpRegenRatio`.

import { num, skillRec, talentBb } from '../shared/tier1.js';

const S1 = 'skcom_heal_self[3]';
const S2 = 'skchr_sidero_2';

export default {
  char_333_sidero: (bb, chess, def) => {
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const s2 = skillRec(chess, S2);
    const b2 = s2?.bb ?? {};

    return {
      install(battle, unit) {
        const talent = talentBb(chess, 0);
        if (!(talent.times > 0)) return;
        let kills = 0;
        battle.on('deploy', ({ unit: deployed }) => { if (deployed === unit) kills = 0; }, { owner: unit });
        battle.on('death', ({ unit: victim, killer, reason }) => {
          if (reason !== 'killed' || killer !== unit || victim.side !== 'enemy' || !unit.alive) return;
          if (++kills !== talent.times) return;
          battle.addBuff(unit, { key: 'talent:sidero:mercenary', mods: { aspd: talent.attack_speed } });
          battle.applyStatus(unit, 'resist', { value: -talent.one_minus_status_resistance, source: unit });
        }, { owner: unit });
      },
      skill: {
        kind: 'instant',
        onStart({ battle, unit }) {
          const ratio = num(b1.heal_scale, 0.4);
          if (!(ratio > 0)) return;
          battle.heal(unit, unit, unit.s.maxHp * ratio, { self: true });
          battle.fx('heal', { x: unit.x, y: unit.y, id: unit.id, skill: 'sidero:heal' });
        },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration ?? s2?.duration, 26),
          mods: {
            atkPct: num(b2.atk),
            hpRegenRatio: num(b2.hp_recovery_per_sec_by_max_hp_ratio),
          },
          targeting: { rangeGrid: s2?.rangeGrid },
        },
      },
    };
  },
};
