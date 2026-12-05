// server/sim/content/kits/ops/third-taraxa.js — 风絮 (char_4222_taraxa) kit, tier 3, 医疗 (MEDIC / watchman).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_06_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key.
//
// 起飞 (take-off) is the engine's own concept: a running buff with `flags: { liftoff: true, blockFly: true }` (the same
// form 特米米's kit uses, kits/ops/chess_char_2_13-tippi.js): the operator blocks no ground enemy, no ground enemy selects
// her, and she may block flyers. Both skills set it for their duration and drop it (with `releaseBlocked`) on end.
//
// - 定风絮 (talent 0): 「攻击范围内**飞行的友方单位**获得 `damage_resistance` 的庇护，阻挡数+`block_cnt`」 — every 0.5 s
//   a short buff on the flying allies inside her range (`physTakenMul`/`artsTakenMul` 1 − damage_resistance, `blockCnt`).
// - 何处着 (S1, 43 s): 立刻起飞；攻击间隔大幅度缩短 (`attack@base_attack_time` 0.2 read through `batMod`, the text says
//   「缩短」 so it is a −80 % multiplier on her 2.85 s interval); every attack heals one injured ally in range for
//   `attack@heal_scale`(45 %) × ATK.
// - 扶风起 (S2, 22 s): 立刻起飞；攻击力 +`attack@atk`(80 %)；the heal also reaches `attack@splash_num`(2) more allies
//   around the healed target for `attack@heal_scale_2`(40 %) × ATK.
// The two flight keys the record also carries (`attack@fly_height` / `attack@fly_duration` / `attack@fly_end_duration`)
// only drive the client's take-off animation — the sim has no height, so they are not read here.

import { num, talentBb, skillRec, batMod, up } from '../shared/tier1.js';
import { COLS } from '../../../constants.js';

const S1 = 'skchr_taraxa_1';
const S2 = 'skchr_taraxa_2';
const FLY_KEY = 'skill:taraxa:fly';
const FLY_FLAGS = Object.freeze({ liftoff: true, blockFly: true });
const AURA_KEY = 'talent:taraxa:wind';

export default {
  char_4222_taraxa: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const resist = Math.min(1, Math.max(0, num(t0.damage_resistance)));
    const blockAdd = Math.max(0, Math.floor(num(t0.block_cnt)));
    const splashNum = Math.max(0, Math.floor(num(b2['attack@splash_num'])));

    /** 起飞: airborne for the skill's duration — the liftoff flags plus `motion = 'FLY'` (an operator's `isFlying`). */
    function takeOff(battle, unit) {
      battle.releaseBlocked(unit);
      if (unit.mem.taraxaMotion == null) unit.mem.taraxaMotion = unit.motion ?? 'GROUND';
      unit.motion = 'FLY';
      battle.addBuff(unit, { key: FLY_KEY, flags: { ...FLY_FLAGS }, duration: Infinity, persist: true, allowDead: true });
      battle.fx('takeoff', { x: unit.x, y: unit.y, id: unit.id });
    }
    function land(battle, unit) {
      battle.removeBuff(unit, FLY_KEY);
      unit.motion = unit.mem.taraxaMotion ?? 'GROUND';
      unit.mem.taraxaMotion = null;
      battle.releaseBlocked(unit);
    }
    /** Each direct S2 recipient heals nearby eligible allies once. Splash heals never create another splash. */
    function splashHeal(battle, unit, target) {
      if (!(splashNum > 0) || !target) return;
      const tiles = new Set(battle.alliesInRadius(target.x, target.y, 1.5).map(a => a.tileR * COLS + a.tileC));
      const around = battle.injuredAlliesInKeys(tiles, unit).filter(a => a !== target && !a.s.flags.healFree).slice(0, splashNum);
      for (const a of around) {
        battle.heal(unit, a, unit.s.atk * num(b2['attack@heal_scale_2'], 0.4), { tags: ['skill', 'taraxa:splash'] });
        battle.fx('heal', { x: a.x, y: a.y, id: unit.id, skill: 'taraxa:splash' });
      }
    }

    return {
      skillId: S1,
      skill: {
        kind: 'duration',
        duration: num(def.skills?.[S1]?.duration ?? skillRec(chess, S1)?.duration, 43),
        heal: true,
        mods: { batPct: batMod(b1['attack@base_attack_time'], chess, def.skill?.desc) },
        attack: { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(b1['attack@heal_scale'], 0.45), projectile: 'orb' },
        onStart({ battle, unit }) { takeOff(battle, unit); },
        onEnd({ battle, unit }) { land(battle, unit); },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration: num(skillRec(chess, S2)?.duration, 22),
          heal: true,
          mods: { atkPct: num(b2['attack@atk']) },
          attack: {
            dmgType: 'heal', heal: { mode: 'single' }, healScale: num(b2['attack@heal_scale'], 1), projectile: 'orb',
          },
          onHit({ battle, unit, target }) { splashHeal(battle, unit, target); },
          onStart({ battle, unit }) { takeOff(battle, unit); },
          onEnd({ battle, unit }) { land(battle, unit); },
        },
      },
      talents: [
        { // 定风絮
          install(battle, unit) {
            // Select extra targets at attack commitment. Range previews never advance the battle RNG.
            battle.on('beforeAttack', c => {
              if (c.attacker !== unit || !unit.skill?.active || c.profile.dmgType !== 'heal') return;
              const eligible = battle.injuredAlliesInKeys(unit.rangeKeys, unit).filter(a => !a.s.flags.healFree);
              if (unit.skill.id === S1 && eligible.length) {
                c.targets = [battle.rng.pick(eligible)];
              } else if (unit.skill.id === S2) {
                const secondary = eligible.find(a => a.kind === 'op' && a.s.flags.blockFly && !c.targets.includes(a));
                if (secondary) c.targets = [...c.targets, secondary];
              }
            }, { owner: unit });
            if (!(resist > 0) && !blockAdd) return;
            const aura = () => {
              if (!up(unit)) return;
              for (const a of battle.alliesInRadius(unit.x, unit.y, 3.5)) {
                if (!a.alive || !a.s.flags.blockFly) continue;
                if (!unit.rangeKeySet.has(a.tileR * COLS + a.tileC)) continue;
                battle.addBuff(a, {
                  key: AURA_KEY,
                  mods: { physTakenMul: 1 - resist, artsTakenMul: 1 - resist, blockCnt: blockAdd },
                  duration: 0.6, refresh: 'extend',
                });
              }
            };
            battle.every(0.5, aura, { owner: unit, immediate: true });
          },
        },
      ],
    };
  },
};
