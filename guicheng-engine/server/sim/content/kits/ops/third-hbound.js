// server/sim/content/kits/ops/third-hbound.js — 旅骨 (char_4232_hbound) kit, tier 3, 特种 (SPECIAL / alchemist).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_05_a (`talents[].bb`, `skills[].bb` at Lv4) and its
// elite _b (Lv7). Every number is a blackboard key. The trait 「可以投掷炼金单元协助作战」 is the profession's own
// (`professions.js` alchemist, `projectile: 'lob'`); the units it throws live in the two skills.
//
// - 潜水作业 (talent 0): 「自身炼金单元影响范围内地面敌人的物理/法术**命中率** −`hitrate`(10%)，重量 ≥ `value`(3) 的改为
//   −`heavy_hitrate`(15%)」. The engine has no hit-rate modifier, so the same effect is applied where it shows: an enemy's
//   attack on an ally inside one of her zones misses with that probability (`hit` hook → `dmg.cancel`, [ASSUMED] — a hit
//   that misses prints like a dodge; the official debuffs the attacker's accuracy instead).
// - 触礁 (S1, instant, 1 charge): throws one unit at an enemy in range — for `projectile_delay_time`(8 s) the ground
//   enemies within `projectile_range`(1.5) of the landing tile lose `move_speed`(30 %) movement and take
//   `atk_scale`(40 %) × ATK arts damage every `interval`(1 s).
// - 座浅 (S2, instant): the same for `projectile_delay_time`(31 s) at `projectile_range`(2) for `atk_scale`(14 %) × ATK;
//   enemies of weight ≥ `value`(3) lose `move_speed`(60 %) movement and take an extra `heavy_atk_scale`(120 %) × ATK per
//   pulse.

import { num, talentBb, skillRec } from '../shared/tier1.js';
import { bodyInRadius } from '../../../body.js';
import { cancelDamage } from '../../../attack.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_hbound_1';
const S2 = 'skchr_hbound_2';
const SLOW_KEY = 'skill:hbound:slow';

export default {
  char_4232_hbound: (bb, chess) => {
    const s1 = skillRec(chess, S1);
    const s2 = skillRec(chess, S2);
    const t0 = talentBb(chess, 0);
    const b1 = s1?.bb ?? {};
    const b2 = s2?.bb ?? {};
    const hitrate = -num(t0.hitrate);
    const heavyHitrate = -num(t0.heavy_hitrate, hitrate);
    const heavyMass = num(t0.value, 3);

    /**
     * One alchemy unit: a zone at (x, y) that pulses `interval` s apart for `seconds`, damaging and slowing the ground
     * enemies inside it. Zones live in `unit.mem.hboundZones` so the talent can see them.
     */
    function throwUnit(battle, unit, x, y, p) {
      const radius = Math.max(0.5, num(p.projectile_range, 1.5));
      const tick = Math.max(1e-6, num(p.interval, 1));
      const seconds = Math.max(tick, num(p.projectile_delay_time, 8));
      const scale = num(p.atk_scale);
      const heavyScale = num(p.heavy_atk_scale, 0);
      const slowMul = 1 + num(p.move_speed, 0);
      const zone = { x, y, radius, end: battle.time + seconds };
      (unit.mem.hboundZones ??= []).push(zone);
      battle.fx('zone', { x, y, id: unit.id, r: radius, duration: seconds, skill: 'hbound:zone' });
      let pulses = Math.max(1, Math.round(seconds / tick));
      battle.every(tick, (b, sc) => {
        if (!unit.alive || --pulses < 0) { sc.cancel(); return; }
        for (const e of b.foesInRadius(x, y, radius)) {
          if (!e.alive || e.isFlying || !canTargetEnemy(unit, e, { canHitFly: false })) continue;
          const heavy = e.weight >= num(p.value, heavyMass);
          if (scale > 0) {
            b.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'hbound:pulse'] });
          }
          if (heavy && heavyScale > 0) {
            b.dealDamage(unit, e, { amount: unit.s.atk * heavyScale, type: 'arts', isSkill: true, tags: ['skill', 'hbound:heavy'] });
          }
          if (p.value == null || heavy) b.addBuff(e, { key: SLOW_KEY, mods: { moveMul: slowMul }, duration: tick + 0.2, refresh: 'extend' });
        }
        if (pulses <= 0) { sc.cancel(); const i = unit.mem.hboundZones.indexOf(zone); if (i >= 0) unit.mem.hboundZones.splice(i, 1); }
      }, { owner: unit, immediate: true });
    }

    /** The first enemy she may throw at (her range). */
    const firstFoe = (battle, unit) => (battle.enemiesInKeys ? battle.enemiesInKeys(unit.rangeKeys || [], unit, { canHitFly: false }) : [])[0] ?? null;
    const trigger = { rule: 'ACTIVE_RANGE', groundOnly: true, offensive: true };

    return {
      skillId: S1,
      skill: {
        kind: 'instant',
        trigger,
        onStart({ battle, unit }) {
          const e = firstFoe(battle, unit);
          if (e) throwUnit(battle, unit, e.x, e.y, b1);
        },
      },
      skills: {
        [S2]: {
          kind: 'instant',
          trigger,
          onStart({ battle, unit }) {
            const e = firstFoe(battle, unit);
            if (e) throwUnit(battle, unit, e.x, e.y, b2);
          },
        },
      },
      talents: [
        { // 潜水作业
          install(battle, unit) {
            if (!(hitrate > 0)) return;
            const inside = (u) => (unit.mem.hboundZones || []).some((z) => z.end > battle.time
              && bodyInRadius(u, z.x, z.y, z.radius));
            const rolls = new WeakMap();
            battle.on('hit', (c) => {
              if (!c.source || c.source.side !== 'enemy' || !c.target || c.target.side !== 'ally') return;
              const d = c.dmg;
              if (!d?.isAttack || d.cancel || !['phys', 'arts'].includes(d.type) || c.source.isFlying || !inside(c.source)) return;
              const rate = c.source.weight >= heavyMass ? heavyHitrate : hitrate;
              const previous = rolls.get(c.source);
              const miss = d.attackId && previous?.id === d.attackId ? previous.miss : battle.rng.chance(rate);
              if (d.attackId) rolls.set(c.source, { id: d.attackId, miss });
              if (!miss) return;
              cancelDamage(d, 'miss');
              battle.fx('dodge', { x: c.target.x, y: c.target.y, id: c.target.id });
            }, { owner: unit });
          },
        },
      ],
    };
  },
};

