// server/sim/content/kits/ops/op-ju.js — 矩 (char_4221_ju) 5★ 攻城手 (siegesniper).
// Covers trait, SIE-X module 田间吓兽人 (stages 1-3: >=3 weight 1.15x ATK & <50% HP 1.08x/1.12x dmg), talent 墨守, S1 良弓难张, S2 良翼难乘.

import { num, talentBb, moduleBb, skillRec, skillBbOf, enemiesInGrid, giveSp, up } from '../shared/tier1.js';
import { DYING, isDying } from './op-saga.js';

function applyDying(battle, source, e, { sp, life, ms }) {
  if (!e || !e.alive || isDying(e)) return;
  battle.addBuff(e, {
    key: DYING, source, visible: true,
    mods: { moveMul: Math.max(0, 1 + ms), hpRegen: -1e9 },
    flags: { unblockable: true, healFree: true, noHeal: true },
    data: { sp, until: battle.time + life, hidden: !!e.hidden },
    onTick: ({ battle: b, unit: x, buff }) => {
      const d = buff.data;
      if ((d.hidden && !x.hidden) || (!x.hidden && b.time + 1e-9 >= d.until)) { b.kill(x, null); return; }
      d.hidden = !!x.hidden;
    },
  });
  battle.fx('dying', { x: e.x, y: e.y, id: e.id, from: source.id });
}
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_ju_1';
const S2 = 'skchr_ju_2';

export default {
  char_4221_ju: (bb, chess) => {
    const t = talentBb(chess);
    const mBb = moduleBb(chess);
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const heavyWeight = num(mBb.value, num(t.value, Infinity));
    const heavyScale = num(mBb.atk_scale, num(t.atk_scale, 1));
    const lowHpRatio = num(t.hp_ratio, num(mBb.hp_ratio, 0));
    const lowDmgScale = num(t.damage_scale, num(mBb.damage_scale, 1));

    return {
      trait: { skipEnemy: isDying },
      skills: {
        [S1]: {
          kind: 'charges',
          attack: { atkScale: num(b1.atk_scale_s1, 1), skipEnemy: (e) => isDying(e) || e.hpRatio > 0.5 },
        },
        [S2]: {
          kind: 'duration',
          duration: skillRec(chess, S2)?.duration,
          mods: { atkPct: num(b2.atk) },
          attack: { maxTargets: num(b2['attack@max_target_s2'], 2) },
          onStart({ battle, unit }) {
            const cast = { seen: new Set(), next: battle.time + 0.9 };
            unit.mem.juCast = cast;
            battle.every(0.2, (b, job) => {
              if (!up(unit) || !unit.skill?.active || unit.mem.juCast !== cast) { job.cancel(); return; }
              for (const e of enemiesInGrid(b, unit)) {
                if (e.hpRatio >= num(b2.hp_ratio, 0.5) || cast.seen.has(e.id)) continue;
                cast.seen.add(e.id);
                const at = Math.max(b.time + 0.9, cast.next);
                cast.next = at + 0.3;
                b.after(at - b.time, () => {
                  if (up(unit) && unit.mem.juCast === cast && canTargetEnemy(unit, e, unit.profile)) {
                    b.dealDamage({
                      source: unit, target: e, amount: unit.s.atk * num(b2.atk_scale_s2_extra, 1),
                      type: 'phys', isSkill: true, tags: ['ju:extra'],
                    });
                  }
                }, { owner: unit });
              }
            }, { owner: unit, immediate: true });
          },
        },
      },
      install(battle, unit) {
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.target || c.target.side !== 'enemy') return;
          if (c.dmg.isAttack && heavyScale > 1 && c.target.weight >= heavyWeight) c.dmg.amount *= heavyScale;
          if (lowHpRatio > 0 && lowDmgScale > 1 && c.target.hpRatio < lowHpRatio) c.dmg.mul = (c.dmg.mul ?? 1) * lowDmgScale;
        }, { owner: unit });
        battle.on('deploy', (c) => { if (c.unit === unit) unit.mem.juCast = null; }, { owner: unit });
        battle.on('fatal', (c) => { if (c.source === unit && c.unit?.side === 'enemy' && !c.prevented) c.prevented = true; }, { owner: unit, priority: 100 });
        battle.on('damaged', (c) => {
          const e = c.target;
          if (c.source === unit && e?.side === 'enemy' && e.alive && !e.bossPool && e.hp <= 1) {
            applyDying(battle, unit, e, { sp: num(t.sp, 2), life: num(t.interval, 10), ms: num(t.move_speed, -0.8) });
          }
        }, { owner: unit });
        battle.on('kill', (c) => {
          const dying = c.victim?.findBuff(DYING);
          if (dying?.source === unit && c.killer?.side === 'ally') giveSp(c.killer, num(dying.data.sp));
        }, { owner: unit });
      },
    };
  },
};
