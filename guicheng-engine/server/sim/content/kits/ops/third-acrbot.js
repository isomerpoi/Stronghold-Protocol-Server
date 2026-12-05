// server/sim/content/kits/ops/third-acrbot.js — “暴躁铁皮” (char_618_acrbot) kit, tier 5, 不屈者 (unyield).
// A 第三期 shop operator (act3autochess@V3_1): her chess id (`chess_char_5_22_a`) names 妮芙 on the default data, so this
// is a charId kit in THIRD_KIT_FILES, not a tier file (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier5.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_5_22_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7), built by tools/build-data.mjs from the third season's character_table / skill_table (v79 client).
//
// - 特性 「无法被友方角色治疗」: `trait.noHeal` — no ally heal reaches her (the engine's heal targets skip `noHeal`
//   units, kits/ops/chess_char_2_06-papyrs.js; her own regen — an hpRegen buff — still works, §7.2).
// - 荒蛮之心 (talent 0): 被击倒时，以自身为中心造成 `atk_scale × ATK` 的法术溅射伤害并晕眩目标 `stun` s —
//   a `death` hook (reason `killed`) that blasts `projectile_range` around her, arts damage to every enemy in it and
//   `stun` to each. The corpse is the origin: `battle.dealDamage` from the fallen unit keeps the kill credited to her.
// - 酋长之威 (talent 1): 阻挡数+`block_cnt`、攻击距离+`ability_range_forward_extend`（精锐状态攻击距离额外+1 —— 该 +1
//   已经在精锐记录自己的 `ability_range_forward_extend` 里（1 → 2），所以这里不再加）。 The two numbers are persistent buffs
//   (`blockCnt` / `rangeExtend`, the module/talent form of §3); `allowDead` because `install` runs while the unit is
//   still being set up (an `addBuff` without it is refused for a not-yet-alive unit).
// - 大丑的愤怒 (S1, MANUAL, 20 s — the only skill this season's record carries): 攻击间隔缩短 (`base_attack_time` as a
//   flat −s, `batMod`), 攻击力+`atk`, 生命上限+`max_hp`, 技能期间免疫异常状态 (`beforeStatus` refusal) **并同时攻击敌方与
//   我方**: attacks can select a friendly unit without an enemy present; an enemy attack also strikes one ally in range.
//   Both use the ordinary physical attack pipeline and the same cooldown; friendly selection ends with the skill.
//   [ASSUMED] the abnormality list (眩晕/冻结/沉默/睡眠/浮空/束缚/麻痹 — the engine has no single 异常状态 set) and
//   「我方」 excluding herself (the official text does not say whether she hits herself; hitting herself would let a
//   single cast kill her, which no recording of the tactic shows).

import { num, talentBb, skillRec, batMod, statBuff, alliesInGridOf } from '../shared/tier1.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_acrbot_1';
const BLOCK_KEY = 'talent:acrbot:chief';
const RANGE_KEY = 'talent:acrbot:range';
/** 异常状态 the skill refuses — [ASSUMED] the list (the engine names statuses one by one; PRTS 异常状态 = 眩晕/冻结/
 *  沉默/睡眠/浮空/束缚, plus 麻痹 which the third season's elements apply). */
const ABNORMAL = Object.freeze(['stun', 'freeze', 'silence', 'sleep', 'levitate', 'bind', 'groundbind', 'palsy']);

/** Eligible friendly targets use the current facing/range and exclude the attacker herself. */
function friendlyTargets(battle, unit) {
  return alliesInGridOf(battle, unit).filter((a) => a !== unit && !a.removed && !a.s.flags.untargetable && !a.s.flags.sleep);
}

/** The active skill can attack even when only a friendly unit is in range. */
function skillCanAttack(battle, unit) {
  const prof = battle.effectiveProfile(unit);
  if (battle.enemiesInKeys(unit.rangeKeys, unit, prof).length || battle.blockedTargets(unit, prof).length
    || battle.allyTargetsInKeys(unit.rangeKeys, unit).length) return true;
  // canAttack is also queried by noteAttackCommit before the cooldown is decremented. Do not attack early there.
  if (unit.atkCd > 0) return false;
  const targets = friendlyTargets(battle, unit);
  if (targets.length && battle.forceAttack(unit, [battle.rng.pick(targets)])) {
    unit.atkCd = Math.max(unit.atkCd, unit.s.interval);
  }
  return false;
}

export default {
  char_618_acrbot: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const b1 = skillRec(chess, S1)?.bb ?? bb;
    const blockAdd = Math.max(0, Math.floor(num(t1.block_cnt)));
    // the elite's extra tile is already in its own record (`ability_range_forward_extend` 1 → 2), no extra term here
    const rangeAdd = Math.max(0, Math.floor(num(t1.ability_range_forward_extend)));
    const blastScale = num(t0.atk_scale);
    const blastRadius = Math.max(0.5, num(t0.projectile_range, 1.7));
    const stun = num(t0.stun);

    return {
      // 无法被友方治疗。每次攻击按当前阻挡数选敌，优先命中自己阻挡的敌人。
      trait: { noHeal: true, hitAllBlocked: true },
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration, 20),
        mods: {
          atkPct: num(b1.atk),
          hpPct: num(b1.max_hp),
          batPct: batMod(b1.base_attack_time, chess, def.skill?.desc),
        },
        attack: { canAttack: skillCanAttack },
      },
      talents: [
        { // 荒蛮之心
          install(battle, unit) {
            if (!(blastScale > 0) && !(stun > 0)) return;
            battle.on('death', (c) => {
              if (c.unit !== unit || c.reason !== 'killed') return;
              battle.fx('aoe', { x: unit.x, y: unit.y, radius: blastRadius, id: unit.id, dmgType: 'arts', skill: 'acrbot:death' });
              for (const e of battle.foesInRadius(unit.x, unit.y, blastRadius)) {
                if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: true })) continue;
                if (blastScale > 0) {
                  battle.dealDamage(unit, e, {
                    amount: unit.s.atk * blastScale, type: 'arts', isSkill: true, tags: ['talent', 'acrbot:death'],
                  });
                }
                if (stun > 0) battle.applyStatus(e, 'stun', { duration: stun, source: unit });
              }
            }, { owner: unit });
          },
        },
        { // 酋长之威
          install(battle, unit) {
            if (blockAdd > 0) statBuff(battle, unit, BLOCK_KEY, { blockCnt: blockAdd });
            // allowDead: `install` runs while the unit is still being set up (not yet on the field)
            if (rangeAdd > 0) battle.addBuff(unit, { key: RANGE_KEY, mods: { rangeExtend: rangeAdd }, persist: true, allowDead: true });
          },
        },
      ],
      install(battle, unit) {
        // 技能期间免疫异常状态
        battle.on('beforeStatus', (c) => {
          if (c.target !== unit || !ABNORMAL.includes(c.status)) return;
          const sk = unit.skill;
          if (sk && sk.active) c.cancel = true;
        }, { owner: unit });
        // [ASSUMED] Keep the existing one-ally selection limit; the text specifies both camps, not their ordering.
        // Add the ally to the actual attack so hit effects, attack animation and mitigation use the same pipeline.
        battle.on('beforeAttack', (c) => {
          if (c.attacker !== unit || !unit.skill?.active || unit.skill.id !== S1) return;
          if (c.targets.some((target) => target.side === 'ally' && !battle.isAllyTarget(target))) return;
          const targets = friendlyTargets(battle, unit).filter((target) => !c.targets.includes(target));
          if (targets.length) c.targets = [...c.targets, battle.rng.pick(targets)];
        }, { owner: unit });
      },
    };
  },
};
