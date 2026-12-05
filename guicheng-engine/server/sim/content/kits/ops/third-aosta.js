// server/sim/content/kits/ops/third-aosta.js — 奥斯塔 (char_346_aosta) kit, tier 2, 狙击 (SNIPER / reaperrange).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_08_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// Her sub-profession is the same one 吉星 has (a 3-row box that hits everything in it and ×1.5 on the row in front), so
// the trait is written the same way (kits/ops/third-kichi.js):
// - 特性 「攻击范围内的**所有**敌人，对自己**前方一横排**的敌人攻击力提升至 `atk_scale`(150%)」: [ASSUMED] no target cap
//   (`maxTargets` high) and 「前方一横排」 = the tiles of her own row ahead of her — those victims take ×atk_scale.
// - 尖钉 (talent 0): 「攻击使**未被阻挡**的敌人流血，每秒受到 `atk_scale`(14%) × ATK 的法术伤害（**不受特性影响**），持续
//   `duration`(3) 秒」— a `hit` hook on unblocked victims: a 1 s DoT tagged `aosta:bleed` whose amount skips the trait's
//   front-row multiplier (it reads `unit.s.atk`, not the boosted hit).
// - 迅捷打击·γ型 (S1, the class skill, 35 s): 攻击力 +`atk`(27%)，攻击速度 +`attack_speed`(25).
// - 影钉 (S2, 21 s): 攻击间隔增大 (`base_attack_time` +0.5 s, `batMod`)，攻击力 +`atk`(35%)，每次攻击令目标束缚
//   `attack@frozen_duration`(1) s (`bind`)，天赋伤害倍率 ×`talent_scale`(2).

import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_aosta_2';
const BLEED_KEY = 'talent:aosta:bleed';
const BLEED_TAG = 'aosta:bleed';

export default {
  char_346_aosta: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const bleedScale = num(t0.atk_scale);
    const bleedSecs = Math.max(1, Math.round(num(t0.duration, 3)));
    const s2Scale = num(b2.talent_scale, 1);

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 35),
        mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 21),
          mods: { atkPct: num(b2.atk), batPct: num(b2.base_attack_time) / Math.max(1e-6, num(chess?.stats?.bat, 1)) },
          attack: {
            onEachHit({ battle, unit, target }) {
              const d = num(b2['attack@frozen_duration'], 1);
              if (target && target.alive && d > 0) battle.applyStatus(target, 'bind', { duration: d, source: unit });
            },
          },
        },
      },
      talents: [
        { // 尖钉
          install(battle, unit) {
            if (!(bleedScale > 0)) return;
            battle.on('hit', ({ source, target, dmg }) => {
              if (source !== unit || !dmg.isAttack || target.side !== 'enemy' || target.blockedBy) return;
              const mult = unit.skill?.id === S2 && unit.skill.active ? s2Scale : 1;
              const amount = unit.s.atk * bleedScale * mult;
              // Refresh duration without resetting the one-second tick. The bleed's own damage cannot reapply it.
              const key = BLEED_KEY + ':' + unit.id;
              const active = target.findBuff(key);
              if (active) {
                active.timeLeft = bleedSecs + 1e-6;
                active.data.amount = amount;
                return;
              }
              battle.addBuff(target, { key, duration: bleedSecs + 1e-6, interval: 1, source: unit, data: { amount },
                onTick({ battle: b, unit: victim, buff }) {
                  b.dealDamage(unit, victim, { amount: buff.data.amount, type: 'arts', tags: ['talent', BLEED_TAG] });
                },
              });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
