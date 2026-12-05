// server/sim/content/kits/ops/third-brigid.js — 水灯心 (char_4177_brigid) kit, tier 3, 狙击 (SNIPER / loopshooter).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_15_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). The trait 回环射手 「持有回旋投射物时才能够攻击（投射物需要时间回收）」 is the engine's own
// (`professions.js` loopshooter / `ai.js` throwBoomerang; the `boomerangCaught` hook) — no kit code for it.
//
// - 结绳老手 (talent 0): 造成 `trigger_damage_count` 次伤害后，获得 `prob` 的物理闪避 — a `damaged` counter on her own
//   HP damage; at each threshold the dodge buff is (re)granted (`dodgePhys`, additive like every dodge mod).
// - 所熟知的 (S1, AUTO, attack SP): the next attack deals `atk_scale × ATK` physical, and the boomerang bounces on to
//   other enemies — up to `times` more victims (`attack.chain`, the engine's chain hits; [ASSUMED] a 1.5-tile bounce
//   radius, the record names none).
// - 可驯服的 (S2, 25 s): 攻击力+`atk`；the boomerang stays on the target after the hit, 造成 `attack@sluggish` 秒停顿
//   and `attack@cut_duration / attack@interval` extra slashes `attack@interval` s apart at `attack@cut_scale` × ATK.
//   ([ASSUMED] the slash count is derived from those two keys — 1 s / 0.25 s = 4, the text's 「额外斩击目标4次」.)

import { bounceBoomerang } from '../shared/boomerang.js';
import { num, talentBb, skillRec } from '../shared/tier1.js';

const S1 = 'skchr_brigid_1';
const S2 = 'skchr_brigid_2';
const DODGE_KEY = 'talent:brigid:rope';
const CUT_TAG = 'brigid:cut';

export default {
  char_4177_brigid: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const needHits = Math.max(1, Math.floor(num(t0.trigger_damage_count, 20)));
    const dodge = num(t0.prob);
    const bounceRadius = 1.5;   // [ASSUMED] the record names no bounce radius
    const cuts = Math.max(0, Math.round(num(b2['attack@cut_duration'], 1) / Math.max(1e-6, num(b2['attack@interval'], 0.25))));
    const cutEvery = Math.max(1e-6, num(b2['attack@interval'], 0.25));
    const cutScale = num(b2['attack@cut_scale'], 1);
    const sluggish = num(b2['attack@sluggish'], 1);

    /** S2's extra slashes on one target (`n` of them, `cutEvery` s apart). */
    function installCuts(battle, unit, target) {
      if (!(cuts > 0) || !target || !target.alive) return;
      let left = cuts;
      const timer = battle.every(cutEvery, (b, sc) => {
        if (!unit.alive || !target.alive) { sc.cancel(); return; }
        b.dealDamage(unit, target, {
          amount: unit.s.atk * cutScale, type: 'phys', isSkill: true, tags: ['skill', CUT_TAG],
        });
        b.fx('slash', { x: target.x, y: target.y, id: unit.id, skill: 'brigid:cut' });
        if (--left <= 0) sc.cancel();
      }, { owner: unit });
      return timer;
    }

    return {
      skillId: S1,
      skill: {
        kind: 'instant',
        attack: {
          atkScale: num(b1.atk_scale, 1),
          boomerangOnward: ctx => bounceBoomerang(ctx, Math.max(0, Math.floor(num(b1.times))), bounceRadius, 6),
        },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(def.skills?.[S2]?.duration ?? skillRec(chess, S2)?.duration, 25),
          mods: { atkPct: num(b2.atk) },
          attack: {
            boomerangOnward(ctx) {
              // The projectile remains attached before returning; the owner cannot throw it a second time.
              const hold = num(b2['attack@projectile_delay_time'], 1);
              ctx.battle.after(hold, () => ctx.comeBack(ctx.target?.x ?? ctx.x, ctx.target?.y ?? ctx.y), { owner: ctx.unit });
            },
            onHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              if (sluggish > 0) battle.applyStatus(target, 'sluggish', { duration: sluggish, source: unit });
              installCuts(battle, unit, target);
            },
          },
        },
      },
      talents: [
        { // 结绳老手
          install(battle, unit) {
            if (!(dodge > 0)) return;
            unit.mem.brigidHits = 0;
            battle.on('damaged', (c) => {
              if (c.source !== unit || !c.target || c.target.side !== 'enemy' || !(c.amount > 0)) return;
              if (c.dmg?.type === 'element') return;
              if (!unit.alive) return;
              unit.mem.brigidHits += 1;
              if (unit.mem.brigidHits < needHits) return;
              unit.mem.brigidHits = 0;
              battle.addBuff(unit, { key: DODGE_KEY, mods: { dodgePhys: dodge }, duration: Infinity, persist: true });
              battle.fx('dodge', { x: unit.x, y: unit.y, id: unit.id, skill: 'brigid:rope' });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};
