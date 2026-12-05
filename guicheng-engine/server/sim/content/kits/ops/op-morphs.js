// server/sim/content/kits/ops/op-morphs.js — 莫菲丝 (char_4152_morphs) 6★ 塑灵术师 + 卡尔顿 (token_10073_morphs_ghost).
// Covers trait, SOC-X module 低语时光 (stages 1-3), both talents (卡尔顿一箩筐 / 碰碰撞圆舞曲), and skills S1 / S2 / S3.

import { num, talentBb, traitBb, skillRec, moduleOn, up } from '../shared/tier1.js';
import { absoluteRangeKeys, aggroCmp } from '../../../targeting.js';
import { bodyInRange } from '../../../body.js';
import { COLS } from '../../../constants.js';

const S1 = 'skchr_morphs_1';
const S2 = 'skchr_morphs_2';
const S3 = 'skchr_morphs_3';
export const GHOST = 'token_10073_morphs_ghost';

const QUEUE_EVERY = 0.1;
const STACK_KEY = 'morphs:stack';
const PEN_KEY = 'morphs:t2Pen';
const DOT_KEY = 'morphs:t2Dot';
const WAKE_RADIUS = 1.25;
const S3_SPLASH_RADIUS = 1.1;

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};
const tileKey = (r, c) => r * COLS + c;

function activeModule(chess) {
  if (!moduleOn(chess)) return null;
  return (chess.modules ?? []).find((m) => m && m.uniEquipId === chess.module.id) ?? null;
}

const stateOf = (unit) => unit.mem.morphs ?? (unit.mem.morphs = {
  queue: [],
  ghosts: [],
  timer: null,
  s1Stacks: 0,
});
const ghostsUp = (unit) => stateOf(unit).ghosts.filter((g) => up(g));
const ownRange = (unit) => new Set(absoluteRangeKeys(unit.liveRangeGrid ?? unit.rangeGrid ?? [[0, 0]], unit.tileR, unit.tileC, unit.dir, 0));

export default {
  char_4152_morphs: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const mod = activeModule(chess);
    const modT1 = (mod?.talentChanges ?? []).filter((t) => t && t.talentIndex === 1).reduce((o, t) => Object.assign(o, t.bb ?? {}), {});

    const baseMaxCnt = num(t0.max_token_cnt, 4);
    const stackBlock = num(t0.block_cnt, 1);
    const respawnProb = num(t0.spawn_prob, 0.6);
    const respawnProbMorphs = num(t0.spawn_prob_morphs, 1.0);

    const dashScale = num(modT1.damage_scale, num(t1.damage_scale, 0.1));
    const dashDur = num(modT1.damage_duration, num(t1.damage_duration, 0.5));
    const dashInterval = Math.max(0.05, num(modT1.interval, num(t1.interval, 0.1)));
    const dashRadius = num(modT1.range_radius, num(t1.range_radius, 1.5));
    const penPerStack = num(modT1.pen_per_stack, num(t1.pen_per_stack, 0.8));
    const penMaxStacks = Math.max(1, Math.floor(num(
      modT1['morphs_t_2[penetrate].max_stack_cnt'],
      num(t1['morphs_t_2[penetrate].max_stack_cnt'], 15),
    )));

    const traitScale = num(traitBb(chess).atk_scale, 1);
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const s1Rec = skillRec(chess, S1), s3Rec = skillRec(chess, S3);

    const liveCap = (unit) => {
      let extra = 0;
      if (unit.skill?.active) {
        if (unit.skill.id === S2) extra = num(b2['talent@skill_token_cnt_add'], 3);
        else if (unit.skill.id === S3) extra = num(b3['talent@skill_token_cnt_add'], 2);
      }
      return baseMaxCnt + extra;
    };

    const spawnTiles = (battle, unit) => {
      const keys = ownRange(unit);
      const free = [], withEnemy = [];
      for (const k of keys) {
        const r = Math.floor(k / COLS), c = k % COLS;
        if (!battle.grid.inRect(r, c) || battle.isReservedTile(r, c) || !battle.grid.canStand(r, c, { ranged: false })) continue;
        free.push([r, c]);
        if (battle.enemies.some((e) => e.alive && !e.hidden && Math.round(e.y) === r && Math.round(e.x) === c)) withEnemy.push([r, c]);
      }
      return withEnemy.length ? withEnemy : free;
    };

    const tileOk = (battle, unit, r, c) => Number.isInteger(r) && Number.isInteger(c) && battle.grid.inRect(r, c)
      && ownRange(unit).has(tileKey(r, c)) && !battle.isReservedTile(r, c) && battle.grid.canStand(r, c, { ranged: false });

    const stackGhost = (battle, unit) => {
      const list = ghostsUp(unit);
      if (!list.length) return false;
      list.sort((a, b) => (a.findBuff(STACK_KEY)?.stacks ?? 0) - (b.findBuff(STACK_KEY)?.stacks ?? 0) || a.hp - b.hp || aggroCmp(a, b));
      const g = list[0];
      battle.addBuff(g, {
        key: STACK_KEY, refresh: 'stack', stacks: 1, maxStacks: 99,
        mods: { blockCnt: stackBlock }, persist: true, allowDead: true, tags: ['talent'],
      });
      battle.heal(g, g, g.s.maxHp, { self: true, ignoreHealFree: true });
      battle.fx('grow', { x: g.x, y: g.y, id: g.id });
      return true;
    };

    const ghostKit = (owner) => ({
      skill: null,
      trait: {},
      talents: [],
      install(battle, me) {
        battle.addBuff(me, { key: 'morphs:healFree', flags: { noHeal: true }, persist: true, allowDead: true });
        battle.addBuff(me, { key: 'morphs:normal', flags: { noSp: true, silence: true }, persist: true, allowDead: true });

        // T2: 卡尔顿对敌人造成伤害时，使莫菲丝无视其法术抗性（叠层）; S2: 伤害有概率使目标沉睡（变为噩梦）
        battle.on('damaged', (ctx) => {
          if (ctx.source !== me || !ctx.target || ctx.target.side !== 'enemy' || !ctx.target.alive || !(ctx.amount > 0)) return;
          if (penPerStack > 0 && up(owner)) {
            battle.addBuff(ctx.target, {
              key: PEN_KEY, source: owner, refresh: 'stack', stacks: 1, maxStacks: penMaxStacks,
              persist: true, tags: ['talent'],
            });
          }
          if (up(owner) && owner.skill?.active && owner.skill.id === S2) {
            tryInflictNightmare(battle, owner, ctx.target);
          }
        }, { owner: me });
      },
    });

    const makeGhost = (battle, unit, r, c) => {
      const g = battle.spawnToken(unit, GHOST, r, c, {
        kit: ghostKit(unit), dir: unit.dir, anySource: true,
      });
      if (!g) return null;
      g.mem.morphsOwner = unit;
      stateOf(unit).ghosts.push(g);
      battle.fx('summon', { x: g.x, y: g.y, id: g.id, src: unit.id });
      return g;
    };

    const stepQueue = (battle, unit) => {
      const st = stateOf(unit);
      if (!up(unit)) { st.queue.length = 0; return; }
      if (!st.queue.length) return;
      const hint = st.queue.shift();
      if (ghostsUp(unit).length < liveCap(unit)) {
        let tile = hint && tileOk(battle, unit, hint[0], hint[1]) ? hint : null;
        if (!tile) {
          const opts = spawnTiles(battle, unit);
          tile = opts.length ? battle.rng.pick(opts) : null;
        }
        if (tile && makeGhost(battle, unit, tile[0], tile[1])) return;
      }
      stackGhost(battle, unit);
    };

    const queueGhost = (battle, unit, n, hint = null) => {
      const st = stateOf(unit);
      for (let i = 0; i < n; i++) st.queue.push(hint);
      if (st.timer) return;
      st.timer = battle.every(QUEUE_EVERY, (b, sc) => {
        if (!st.queue.length) { sc.cancel(); st.timer = null; return; }
        stepQueue(b, unit);
      }, { owner: unit });
    };

    const triggerWakeBurst = (battle, unit, enemy) => {
      if (!enemy || enemy.mem.morphsNightmare !== unit) return;
      enemy.mem.morphsNightmare = null;
      if (!up(unit)) return;
      const wakeScale = num(b2['attack@wake_atk_scale'], 3.0);
      if (!(wakeScale > 0)) return;
      for (const foe of battle.foesInRadius(enemy.x, enemy.y, WAKE_RADIUS, true)) {
        if (foe.alive) {
          battle.dealDamage(unit, foe, {
            amount: unit.s.atk * wakeScale, type: 'arts', isSkill: true, ignoreSleep: true,
            tags: ['skill', 'morphs:wake'],
          });
        }
      }
      battle.fx('aoe', { x: enemy.x, y: enemy.y, radius: WAKE_RADIUS, id: unit.id, skill: 'morphs:s2wake' });
    };

    const enterNightmare = (battle, unit, enemy) => {
      if (!enemy || !enemy.alive || enemy.mem.morphsNightmare === unit) return;
      enemy.mem.morphsNightmare = unit;
      // 当敌人进入噩梦时，优先于其所在位置额外召唤一只卡尔顿
      queueGhost(battle, unit, 1, [Math.round(enemy.y), Math.round(enemy.x)]);
    };

    const tryInflictNightmare = (battle, unit, enemy) => {
      if (!enemy || !enemy.alive || enemy.s.flags.sleep) return;
      const prob = num(b2['attack@sleep_prob'], 0.2);
      const dur = num(b2['attack@sleep'], 3.5);
      if (prob > 0 && dur > 0 && battle.rng() < prob) {
        if (battle.applyStatus(enemy, 'sleep', { duration: dur, source: unit })) {
          battle.fx('sleep', { x: enemy.x, y: enemy.y, id: enemy.id });
          if (unit.skill?.active && unit.skill.id === S2) enterNightmare(battle, unit, enemy);
        }
      }
    };

    return {
      skills: {
        [S1]: {
          kind: num(s1Rec?.maxChargeTime, 2) > 1 ? 'charges' : 'instant',
          onStart({ battle, unit }) {
            const st = stateOf(unit);
            const maxSt = Math.max(0, Math.floor(num(b1.max_stack_cnt, 5)));
            const stacks = Math.min(maxSt, st.s1Stacks || 0);
            st.s1Stacks = 0;
            const scale = num(b1.base_atk_scale, 5.0) + num(b1.extra_atk_scale, 0.15) * stacks;
            const dmg = unit.s.atk * scale;
            const rSet = new Set(unit.rangeKeys ?? []);
            // 对攻击范围内的敌方单位（含沉睡）和卡尔顿造成法术伤害
            const foes = battle.enemies.filter((e) => e.alive && !e.hidden && e.deployed && bodyInRange(e, rSet));
            for (const e of foes) {
              battle.dealDamage(unit, e, { amount: dmg, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
            }
            for (const g of ghostsUp(unit).slice()) {
              if (rSet.has(tileKey(g.tileR, g.tileC))) {
                battle.dealDamage(unit, g, { amount: dmg, type: 'arts', isSkill: true, tags: ['skill', 'morphs:s1'] });
              }
            }
            battle.fx('aoe', { x: unit.x, y: unit.y, radius: 2, id: unit.id, skill: 'morphs:s1' });
          },
        },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk), aspd: num(b2.attack_speed) },
          targeting: { priority: 'sleep' },
          attack: { maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 4))), hitSleep: true },
          onStart({ battle, unit }) {
            unit.profile.hitSleep = true;
            // Convert any already-sleeping enemies into nightmare
            for (const e of battle.enemies) {
              if (e.alive && e.s.flags.sleep) enterNightmare(battle, unit, e);
            }
            const seq = unit.skill.activations;
            battle.every(0.05, (b, sc) => {
              if (!unit.skill.active || unit.skill.activations !== seq || unit.skill.id !== S2 || !up(unit)) {
                sc.cancel();
                return;
              }
              for (const e of b.enemies) {
                if (!e.alive) { e.mem.morphsNightmare = null; continue; }
                if (e.s.flags.sleep && e.mem.morphsNightmare !== unit) {
                  enterNightmare(b, unit, e);
                } else if (!e.s.flags.sleep && e.mem.morphsNightmare === unit) {
                  triggerWakeBurst(b, unit, e);
                }
              }
            }, { owner: unit });
          },
          onEnd({ battle, unit }) {
            unit.profile.hitSleep = false;
            for (const e of battle.enemies) {
              if (e.mem.morphsNightmare === unit) e.mem.morphsNightmare = null;
            }
          },
        },
        [S3]: {
          kind: 'duration',
          targeting: { rangeGrid: s3Rec?.rangeGrid ?? null },
          ...(s3Rec?.rangeGrid ? { trigger: { rule: 'ACTIVE_RANGE', grid: s3Rec.rangeGrid } } : {}),
          mods: { atkPct: num(b3.atk) },
          attack: {
            maxTargets: Math.max(1, Math.floor(num(b3['attack@max_target'], 2))),
            atkScale: num(b3['attack@atk_scale'], 2.0),
            hitSleep: true,
            afterHit(battle, unit, target) {
              if (!target || !up(unit)) return;
              const spScale = num(b3['attack@splash_atk_scale'], 1.05);
              if (!(spScale > 0)) return;
              const amt = unit.s.atk * spScale;
              for (const foe of battle.foesInRadius(target.x, target.y, S3_SPLASH_RADIUS, true)) {
                if (foe !== target && foe.alive) {
                  battle.dealDamage(unit, foe, { amount: amt, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s3splash'] });
                }
              }
              for (const g of ghostsUp(unit).slice()) {
                if (Math.hypot(g.x - target.x, g.y - target.y) <= S3_SPLASH_RADIUS + 1e-6) {
                  battle.dealDamage(unit, g, { amount: amt, type: 'arts', isSkill: true, tags: ['skill', 'morphs:s3splash'] });
                }
              }
            },
          },
          onStart({ battle, unit }) {
            unit.profile.hitSleep = true;
            queueGhost(battle, unit, Math.max(1, Math.floor(num(b3.spawn_cnt_start, 4))), null);
          },
          onEnd({ unit }) {
            unit.profile.hitSleep = false;
          },
        },
      },
      talents: [
        { install(battle, unit) {
          // T1: 攻击范围内敌人被击倒时召唤卡尔顿; 莫菲丝退场时回收所有卡尔顿; 卡尔顿被击倒处理
          battle.on('death', (ctx) => {
            const u = ctx.unit;
            if (!u) return;
            if (u === unit) {
              stateOf(unit).queue.length = 0;
              for (const g of ghostsUp(unit)) battle.retreat(g, { reason: 'expired', permanent: true });
              return;
            }
            if (u.side === 'enemy' && ctx.reason === 'killed' && up(unit)) {
              if (bodyInRange(u, ownRange(unit))) {
                queueGhost(battle, unit, 1, [Math.round(u.y), Math.round(u.x)]);
              }
              return;
            }
            if (u.mem?.morphsOwner === unit && ctx.reason === 'killed') {
              const st = stateOf(unit);
              const maxS1 = Math.max(0, Math.floor(num(b1.max_stack_cnt, 5)));
              st.s1Stacks = Math.min(maxS1, (st.s1Stacks || 0) + 1);

              // T2: 卡尔顿被击倒时撞向周围随机敌人，每0.1秒法术伤害持续0.5秒（不可叠加）
              if (up(unit) && dashScale > 0) {
                const foes = battle.foesInRadius(u.x, u.y, dashRadius, true).filter((e) => e.alive);
                if (foes.length) {
                  const pick = battle.rng.pick(foes);
                  battle.addBuff(pick, {
                    key: DOT_KEY, source: unit, duration: dashDur + 1e-6, interval: dashInterval, refresh: 'replace',
                    onTick: ({ battle: b2, unit: foe }) => {
                      if (foe.alive && up(unit)) {
                        b2.dealDamage(unit, foe, { amount: unit.s.atk * dashScale, type: 'arts', isSkill: true, tags: ['talent', 'morphs:t2'] });
                      }
                    },
                  });
                }
              }

              // T1 重生判定（被莫菲丝击倒则必定重生）+ S3 额外生成判定
              if (up(unit)) {
                const byMorphs = ctx.killer === unit || !!u.mem.morphsKilledBySelf;
                const prob = byMorphs ? respawnProbMorphs : respawnProb;
                if (prob > 0 && battle.rng() < prob) {
                  queueGhost(battle, unit, 1, [u.tileR, u.tileC]);
                }
                if (unit.skill?.active && unit.skill.id === S3) {
                  const extraProb = num(b3['talent@skill_spawn_prob'], 0.25);
                  if (extraProb > 0 && battle.rng() < extraProb) queueGhost(battle, unit, 1, null);
                }
              }
            }
          }, { owner: unit });

          // Track when Morpheus herself deals lethal damage to her 卡尔顿
          battle.on('damaged', (ctx) => {
            if (ctx.source === unit && ctx.target?.mem?.morphsOwner === unit && ctx.target.hp <= 0) {
              ctx.target.mem.morphsKilledBySelf = true;
            }
          }, { owner: unit });
        } },
        { install(battle, unit) {
          // SOC-X (1.15x on enemy blocked by own 卡尔顿) + T2 法抗无视
          battle.on('hit', (ctx) => {
            if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy') return;
            if (traitScale !== 1 && ctx.target.blockedBy && ctx.target.blockedBy.mem?.morphsOwner === unit) {
              ctx.dmg.amount *= traitScale;
            }
            const penBuff = ctx.target.findBuff(PEN_KEY);
            if (penBuff && penPerStack > 0) {
              ctx.dmg.resIgnoreFlat = (ctx.dmg.resIgnoreFlat || 0) + penBuff.stacks * penPerStack;
            }
          }, { owner: unit });

          // S2: 莫菲丝伤害附加沉睡（噩梦）& 噩梦受击惊醒爆裂
          battle.on('damaged', (ctx) => {
            const t = ctx.target;
            if (!t || t.side !== 'enemy' || !(ctx.amount > 0) || !up(unit)) return;
            const wakeHit = ctx.dmg?.tags?.includes('morphs:wake');
            if (unit.skill?.active && unit.skill.id === S2 && !wakeHit) {
              if (t.mem.morphsNightmare === unit && t.s.flags.sleep) {
                battle.removeStatus(t, 'sleep');
                triggerWakeBurst(battle, unit, t);
                return;
              }
              if (ctx.source === unit && t.alive) {
                tryInflictNightmare(battle, unit, t);
              }
            }
          }, { owner: unit });

          // S3: 受到物理/法术伤害的 90% 转移给生命值最低的卡尔顿; 友方部署在卡尔顿位置将其击倒
          battle.on('hpDamage', (ctx) => {
            if (ctx.target !== unit || !up(unit) || !unit.skill?.active || unit.skill.id !== S3) return;
            if ((ctx.dmg?.type !== 'phys' && ctx.dmg?.type !== 'arts') || !(ctx.amount > 0)) return;
            const list = ghostsUp(unit);
            if (!list.length) return;
            list.sort((a, b) => a.hp - b.hp || a.deploySeq - b.deploySeq);
            const victim = list[0];
            const ratio = Math.min(1, Math.max(0, num(b3.damage_morphs_resistance, 0.9)));
            const ghostScale = num(b3.damage_ghost_scale, ratio);
            const orig = ctx.amount;
            const cut = orig * ratio;
            ctx.amount -= cut;
            const share = orig * ghostScale;
            if (share > 0) {
              battle.after(0, () => {
                if (victim.alive) battle.loseHp(victim, share, { source: unit, silent: false });
              }, { owner: unit });
            }
          }, { owner: unit });

          battle.on('deploy', (ctx) => {
            const u = ctx.unit;
            if (!u || u === unit || u.side !== 'ally' || u.mem?.morphsOwner === unit || !up(unit)) return;
            if (unit.skill?.active && unit.skill.id === S3) {
              for (const g of ghostsUp(unit)) {
                if (g.tileR === u.tileR && g.tileC === u.tileC) {
                  g.mem.morphsKilledBySelf = true;
                  battle.kill(g, unit);
                }
              }
            }
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        const blockedKeys = () => {
          if (!up(unit)) return [];
          const keys = [];
          for (const g of ghostsUp(unit)) {
            for (const e of g.blocking) {
              if (e.alive && e.blockedBy === g) keys.push(tileKey(Math.round(e.y), Math.round(e.x)));
            }
          }
          return [...new Set(keys)].sort((a, b) => a - b);
        };
        if (unit.skill?.id === S1 || unit.skill?.id === S2) {
          unit.skill.addTriggerRange(() => [{ keys: blockedKeys(), profile: unit.profile }], { attackOnly: true });
        }
        battle.on('tick', () => {
          if (!up(unit)) return;
          const uniq = blockedKeys();
          const cur = unit.extraRangeKeys ?? [];
          if (uniq.length === cur.length && uniq.every((k, i) => k === cur[i])) return;
          battle.setExtraRange(unit, uniq.length ? uniq : null);
        }, { owner: unit });
      },
    };
  },
};
