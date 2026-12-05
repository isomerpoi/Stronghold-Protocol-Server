// server/sim/content/kits/ops/third-greyy2.js — 承曦格雷伊 (char_1027_greyy2) kit, tier 2, 狙击 (SNIPER / bombarder).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_2_14_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// - 特性 「攻击对小范围的地面敌人造成两次物理伤害（第二次为**余震**，伤害降低至攻击力的
//   `attack@append_atk_scale`(50%)）」: the splash is the bombarder's own attack; the aftershock is a second physical
//   instance on the same victim at that share, issued from a `damaged` hook ([ASSUMED] the record gives no splash radius:
//   the profession's own `splashRadius` is left as the engine sets it).
// - 窃光链缚 (talent 0): 攻击时 `attack@prob`(25%) 几率对目标造成 `attack@sluggish`(2) s 停顿 — a `hit` roll.
// - 迅捷打击·γ型 (S1, 35 s): 攻击力 +`atk`(27%)，攻击速度 +`attack_speed`(25).
// - 晨曦信标 (S2, instant / 2 charges): 朝目标位置发射雷电球，`interval`(1.5 s) 一次对周围所有敌人造成
//   `atk_scale`(95%) × ATK 法术伤害，`prob`(40%) 使其停顿 `sluggish`(1.4) s，持续 `projectile_delay_time`(8) s
//   ([ASSUMED] the orb's radius: RING1, the 8 surrounding tiles).

import { num, talentBb, traitBb, skillRec, RING1 } from '../shared/tier1.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_greyy2_2';
const AFTER_TAG = 'greyy2:aftershock';

export default {
  char_1027_greyy2: (bb, chess, def) => {
    const tb = traitBb(chess);
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const afterScale = num(tb['attack@append_atk_scale'], 0.5);
    const holdProb = num(t0['attack@prob']);
    const holdSecs = num(t0['attack@sluggish'], 2);
    const orbScale = num(b2.atk_scale, 0.95);
    const orbInterval = Math.max(1e-6, num(b2.interval, 1.5));
    const orbSecs = Math.max(orbInterval, num(b2.projectile_delay_time, 8));
    const orbProb = num(b2.prob);
    const orbHold = num(b2.sluggish, 1.4);

    /** The lightning orb: a zone pulsing every `interval` s for `seconds`. */
    function fireOrb(battle, unit, x, y) {
      battle.fx('zone', { x, y, id: unit.id, r: RING1, duration: orbSecs, skill: 'greyy2:orb' });
      let left = Math.max(1, Math.round(orbSecs / orbInterval));
      battle.every(orbInterval, (b, sc) => {
        if (!unit.alive || --left < 0) { sc.cancel(); return; }
        for (const e of b.foesInRadius(x, y, RING1)) {
          if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: false })) continue;
          b.dealDamage(unit, e, {
            amount: unit.s.atk * orbScale, type: 'arts', isSkill: true, tags: ['skill', 'greyy2:orb'],
          });
          if (orbProb > 0 && b.rng.chance(orbProb)) b.applyStatus(e, 'sluggish', { duration: orbHold, source: unit });
        }
      }, { owner: unit, immediate: true });
    }
    const firstFoe = (battle, unit) => (battle.enemiesInKeys(unit.rangeKeys || [], unit, { canHitFly: false }) || [])[0] ?? null;

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skill?.duration ?? skillRec(chess, S1)?.duration, 35),
        mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) },
      },
      skills: {
        [S2]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            const e = firstFoe(battle, unit);
            if (e) fireOrb(battle, unit, e.x, e.y);
          },
        },
      },
      talents: [
        { // 窃光链缚 + 余震
          install(battle, unit) {
            battle.on('hit', (c) => {
              if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !c.dmg) return;
              if (c.dmg.type === 'element') return;
              // 特性 「攻击对小范围的地面敌人造成两次物理伤害」 / 窃光链缚 「攻击时…」: her ATTACKS only (the bombard and its splash,
              // `isAttack`). An item rider (伊比利亚骨刺刀's extra hit) or the orb is no attack: following those, the aftershock
              // fed the knife and the knife fed the aftershock until the engine's 32-deep hook cap (2026-11-17 report: a boss
              // gone in one second).
              if (!c.dmg.isAttack) return;
              // 余震: a second physical instance at attack@append_atk_scale × ATK
              if (afterScale > 0 && !(c.dmg.tags && c.dmg.tags.includes(AFTER_TAG))) {
                battle.dealDamage(unit, c.target, {
                  amount: unit.s.atk * afterScale, type: 'phys', isSkill: true, tags: ['talent', AFTER_TAG],
                });
              }
              if (holdProb > 0 && battle.rng.chance(holdProb)) {
                battle.applyStatus(c.target, 'sluggish', { duration: holdSecs, source: unit });
              }
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
