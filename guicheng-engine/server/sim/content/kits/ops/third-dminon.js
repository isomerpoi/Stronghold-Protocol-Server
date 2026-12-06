// server/sim/content/kits/ops/third-dminon.js — 国度 (char_4246_dminon) kit, tier 6, 特种 (SPECIAL / stalker).
// A 第三期 自选 operator with no shop row: her kit is a charId kit in `THIRD_KIT_FILES`, and `THIRD_DIY_CHARS` puts her
// charId in KITTED_CHARS — which is what makes the 自选 gate offer her (README "How to add an operator (自选)").
//
// Numbers: data/versions/act3autochess-v3_1/backups.json `units.char_4246_dminon.forms` (each form's three skills with
// their blackboards, level 4 / 7) and the third season's character_table talents (实质坍缩 / 此身为界). Everything below
// is a blackboard key — the only constants are the ones the mode has no data for ([ASSUMED] marked).
//
// 「国度」 is this operator's own battlefield state: the tiles her ATTACK RANGE covers (plus the tiles spread by S3).
// - 实质坍缩 (talent 0): 处于「国度」内的地面敌人攻击速度-`attack_speed`，每秒受到攻击力`atk_scale`的法术伤害.
//   Re-applied every 0.5 s as a short debuff (`aspd`), the damage once per second — both through ONE tick handler.
// - 此身为界 (talent 1): 她离场时对「国度」内的所有地面敌人造成 `atk_scale × ATK` 法术伤害并眩晕 `stun` 秒，随后清空国度.
//   [ASSUMED] fired for both a retreat and a knock-down: this mode's operators leave the field by the latter far more
//   often, and the two are one `death` event here (the official text says 撤退).
// - S1 停步: 攻击速度+`attack_speed`；每个敌人**首次**踏入「国度」时 `sluggish` 秒停顿 (once per enemy, per battle).
// - S2 受戮: 攻击范围扩大 (the record's own `rangeGrid`, y-3), 攻击力+`atk`；「国度」上的敌人无法闪避物理/法术
//   (`dodgePhys`/`dodgeArts` −100 %, additive mods). 第二次及以后使用额外 攻击速度+`attack_speed` 且持续时间无限
//   (`skill.extend`, [ASSUMED] the engine has no per-cast infinite duration switch).
// - S3 无人的国度: 攻击范围扩大 (record grid, y-10), 攻击力+`atk`, 攻击速度+`attack_speed`, 同时攻击「国度」上的所有敌人
//   (`allInRange`); 「国度」上的单位被地面敌人攻击时，在伤害来源周围四格扩散「国度」并造成 `aoe_atk_scale × ATK` 物理伤害
//   (`cd` 秒最多一次); 技能结束后清空扩散的国度.

import { num, talentBb, skillRec, up } from '../shared/tier1.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_dminon_1';
const S2 = 'skchr_dminon_2';
const S3 = 'skchr_dminon_3';
const AURA_KEY = 'talent:dminon:kingdom';
/** Rows/cols of a tile key (the engine's `tileR * COLS + tileC`, COLS = 21). */
const COLS = 21;
const keyOf = (r, c) => r * COLS + c;
/** 「周围四格」: the 4 orthogonal neighbours. */
const N4 = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);

export default {
  char_4246_dminon: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const b3 = skillRec(chess, S3)?.bb ?? bb;
    const aurAspd = num(t0.attack_speed);
    const aurScale = num(t0.atk_scale);
    const endScale = num(t1.atk_scale);
    const endStun = num(t1.stun);
    const spreadCd = Math.max(1e-6, num(b3['attack@cd'], 0.5));
    const spreadScale = num(b3['attack@aoe_atk_scale']);

    /** Her 「国度」: extra (spread) tiles beside the ones her attack range covers. Cleared on retreat / S3 end. */
    const spread = (unit) => (unit.mem.dminonSpread ??= new Set());
    const kingdom = (unit) => new Set([...(unit.rangeKeys || []), ...spread(unit)]);
    /** Ground enemies standing in the kingdom — an explicit walk over the enemies (the tile index skips hidden ones). */
    const inKingdom = (battle, unit) => {
      const keys = kingdom(unit);
      const out = [];
      for (const e of battle.enemies || []) {
        if (!e || !e.alive || e.side !== 'enemy' || e.isFlying) continue;   // 地面敌人
        if (keys.has(keyOf(e.tileR, e.tileC))) out.push(e);
      }
      return out;
    };

    return {
      skills: {
        [S1]: {
          kind: 'duration',
          duration: num(def.skills?.[S1]?.duration ?? 0, 20),
          mods: { aspd: num(b1.attack_speed) },
        },
        [S2]: {
          kind: 'duration',
          duration: 20,
          mods: { atkPct: num(b2.atk) },
          targeting: { rangeGrid: skillRec(chess, S2)?.rangeGrid ?? null },   // 「攻击范围扩大」 is the record's own grid (y-3)
          onStart({ battle, unit, skill }) {
            // 第二次及以后: 攻击速度+attack_speed，且持续时间无限 [ASSUMED: `extend` stands in for 无限]
            if (skill.activations >= 2) {
              battle.addBuff(unit, { key: 'skill:dminon:s2as', mods: { aspd: num(b2.attack_speed) }, duration: Infinity, persist: true });
              skill.extend(1e9);
            }
          },
          onEnd({ battle, unit }) { battle.removeBuff(unit, 'skill:dminon:s2as'); },
        },
        [S3]: {
          kind: 'duration',
          duration: num(b3.duration, 36),
          mods: { atkPct: num(b3.atk), aspd: num(b3.attack_speed) },
          targeting: { rangeGrid: skillRec(chess, S3)?.rangeGrid ?? null, allInRange: true },   // 同时攻击「国度」上的所有敌人
          onStart({ unit }) { unit.mem.dminonS3 = true; },
          onEnd({ unit }) {
            unit.mem.dminonS3 = false;
            spread(unit).clear();                            // 技能结束后，重置场上的「国度」状态
          },
        },
      },
      talents: [
        { install(battle, unit) {
          const slow = num(chess.talents?.find(t => t.index === -1 && t.bb?.move_speed)?.bb.move_speed);
          if (!slow) return;
          battle.every(0.25, () => {
            if (!unit.alive || !unit.deployed) return;
            for (const e of battle.enemies) {
              if (e.alive && unit.rangeKeys?.includes(keyOf(e.tileR, e.tileC))) {
                battle.addBuff(e, { key: 'dminon:moduleSlow', duration: 0.4, mods: { moveMul: 1 + slow } });
              }
            }
          }, { owner: unit });
        } },
        { // 实质坍缩
          install(battle, unit) {
            unit.mem.dminon = { firstStep: new WeakSet(), lastSpread: -Infinity };
            if (!(aurAspd || aurScale > 0)) return;
            // 处于「国度」内的地面敌人攻击速度-`attack_speed`（每 0.5 s 续一次短 debuff）
            if (aurAspd) {
              battle.every(0.5, () => {
                if (!up(unit)) return;
                for (const e of inKingdom(battle, unit)) {
                  battle.addBuff(e, { key: AURA_KEY, mods: { aspd: aurAspd }, duration: 0.6, refresh: 'extend' });
                }
              }, { owner: unit, immediate: true });
            }
            // 每秒受到攻击力`atk_scale`的法术伤害
            if (aurScale > 0) {
              battle.every(1, () => {
                if (!up(unit)) return;
                for (const e of inKingdom(battle, unit)) {
                  if (!e.alive) continue;
                  battle.dealDamage(unit, e, {
                    amount: unit.s.atk * aurScale, type: 'arts', isSkill: true, tags: ['talent', 'dminon:kingdom'],
                  });
                }
              }, { owner: unit });
            }
            // S1's 停顿: the first time an enemy stands in the kingdom
            battle.on('tick', () => {
              const m = unit.mem.dminon;
              if (!m || !up(unit) || unit.skill?.id !== S1 || !unit.skill.active) return;
              const s = num(b1.sluggish);
              if (!(s > 0)) return;
              for (const e of inKingdom(battle, unit)) {
                if (m.firstStep.has(e)) continue;
                m.firstStep.add(e);
                battle.applyStatus(e, 'sluggish', { duration: s, source: unit });
              }
            }, { owner: unit });
            // S2: 「国度」上的敌人无法闪避物理和法术攻击
            battle.on('tick', () => {
              if (!up(unit) || unit.skill?.id !== S2 || !unit.skill.active) return;
              for (const e of inKingdom(battle, unit)) {
                battle.addBuff(e, { key: 'skill:dminon:nododge', mods: { dodgePhys: -1, dodgeArts: -1 }, duration: 0.6, refresh: 'extend' });
              }
            }, { owner: unit });
            // S3: 「国度」上的单位被地面敌人攻击时，在伤害来源周围四格扩散国度并造成 aoe_atk_scale × ATK 物理伤害
            battle.on('damaged', (c) => {
              const m = unit.mem.dminon;
              if (!m || !unit.mem.dminonS3 || !up(unit) || !c.target || c.target.side !== 'ally') return;
              if (!c.source || c.source.side !== 'enemy' || !(c.amount > 0)) return;
              const t = c.target;
              if (!kingdom(unit).has(keyOf(t.tileR, t.tileC))) return;
              if (battle.time - m.lastSpread < spreadCd - 1e-9) return;
              m.lastSpread = battle.time;
              const er = Math.round(c.source.y), ec = Math.round(c.source.x);
              for (const [dr, dc] of N4) spread(unit).add(keyOf(er + dr, ec + dc));
              for (const e of battle.foesInRadius(ec, er, 1.5)) {
                if (!e.alive || !canTargetEnemy(unit, e, { canHitFly: false })) continue;
                battle.dealDamage(unit, e, {
                  amount: unit.s.atk * spreadScale, type: 'phys', isSkill: true, tags: ['skill', 'dminon:spread'],
                });
              }
              battle.fx('aoe', { x: ec, y: er, radius: 1.5, id: unit.id, dmgType: 'phys', skill: 'dminon:spread' });
            }, { owner: unit });
            if (endScale > 0 || endStun > 0) {
              battle.on('death', (c) => {
                if (c.unit !== unit) return;
                const foes = inKingdom(battle, unit);
                battle.fx('aoe', { x: unit.x, y: unit.y, radius: 3, id: unit.id, dmgType: 'arts', skill: 'dminon:end' });
                for (const e of foes) {
                  if (!e.alive) continue;
                  if (endScale > 0) {
                    battle.dealDamage(unit, e, {
                      amount: unit.s.atk * endScale, type: 'arts', isSkill: true, tags: ['talent', 'dminon:end'],
                    });
                  }
                  if (endStun > 0) battle.applyStatus(e, 'stun', { duration: endStun, source: unit });
                }
                spread(unit).clear();
              }, { owner: unit });
            }
          },
        },
      ],
    };
  },
};
