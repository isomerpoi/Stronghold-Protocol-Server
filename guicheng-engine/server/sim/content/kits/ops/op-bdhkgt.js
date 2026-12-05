// server/sim/content/kits/ops/op-bdhkgt.js — 截云 (char_4078_bdhkgt) 5★ 炮手 (aoesniper).
// Covers trait + ART-Y module 小石头 (+100 DEF ignore), talent 初出荒野 (first deploy +ATK%), S1 探前路, and S2 掷旧尘.

import { num, talentBb, traitBb, skillRec, skillBbOf, statBuff, enemiesInGrid, up } from '../shared/tier1.js';

const S1 = 'skchr_bdhkgt_1';
const S2 = 'skchr_bdhkgt_2';
const CHAKRAM_SPEED = 11;

export default {
  char_4078_bdhkgt: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);

    return {
      skills: {
        [S1]: {
          kind: 'duration',
          duration: skillRec(chess, S1)?.duration ?? 30,
          mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) },
        },
        [S2]: {
          kind: 'duration',
          duration: skillRec(chess, S2)?.duration ?? 15,
          attack: { noAttack: true },
          onStart({ battle, unit }) {
            const seq = unit.skill.activations;
            const foes = enemiesInGrid(battle, unit);
            let gx, gy;
            if (foes.length) {
              // Aim at furthest enemy in range, else primary target
              const best = foes.reduce((a, b) => (Math.hypot(b.x - unit.x, b.y - unit.y) > Math.hypot(a.x - unit.x, a.y - unit.y) ? b : a), foes[0]);
              gx = best.x;
              gy = best.y;
            } else {
              gx = Math.max(battle.rect.c0, Math.min(battle.rect.c1, unit.tileC + 3 * unit.fwd[1]));
              gy = Math.max(battle.rect.r0, Math.min(battle.rect.r1, unit.tileR + 3 * unit.fwd[0]));
            }
            const dist = Math.hypot(gx - unit.x, gy - unit.y);
            const flyTime = Math.min(0.6, dist / CHAKRAM_SPEED);
            const rad = num(b2.projectile_range, 1.3);
            const interval = Math.max(0.2, num(b2.interval, 1.0));
            const atkScale = num(b2.atk_scale, 1.2);
            const slowVal = Math.min(0.95, Math.abs(num(b2.move_speed, -0.5)));
            const slowDur = num(b2.slow_down_duration, 1.0);

            const pulse = () => {
              if (!up(unit) || !unit.skill?.active || unit.skill.activations !== seq || unit.skill.id !== S2) return false;
              for (const e of battle.foesInRadius(gx, gy, rad, true)) {
                if (!e.alive) continue;
                battle.dealDamage(unit, e, { amount: unit.s.atk * atkScale, type: 'phys', isSkill: true, tags: ['skill', 'bdhkgt:s2'] });
                if (e.alive && slowVal > 0 && slowDur > 0) {
                  battle.applyStatus(e, 'slow', { value: slowVal, duration: slowDur, source: unit });
                }
              }
              battle.fx('aoe', { x: gx, y: gy, radius: rad, id: unit.id, skill: 'bdhkgt:s2' });
              return true;
            };

            battle.after(flyTime, () => {
              if (!pulse()) return;
              battle.fx('zone', { x: gx, y: gy, radius: rad, dur: Math.max(0.5, unit.skill.timeLeft), id: unit.id, skill: 'bdhkgt:s2' });
              battle.every(interval, (_b, sc) => {
                if (!pulse()) sc.cancel();
              }, { owner: unit });
            }, { owner: unit });
          },
        },
      },
      talents: [
        { install(battle, unit) {
          // ART-Y module: 攻击时无视敌人 100 点防御力
          const pen = num(tb.def_penetrate_fixed, 0);
          if (pen > 0) statBuff(battle, unit, 'module:bdhkgt:pen', { defIgnoreFlat: pen });

          // 初出荒野: 首次部署时攻击力 +atk%
          const firstAtk = num(t0.atk, 0);
          if (firstAtk > 0) {
            battle.on('deploy', (ctx) => {
              if (ctx.unit !== unit || unit.mem.bdhkgtFirstUsed) return;
              unit.mem.bdhkgtFirstUsed = true;
              battle.addBuff(unit, { key: 'talent:bdhkgt:first', mods: { atkPct: firstAtk }, tags: ['talent'] });
            }, { owner: unit });
          }
        } },
      ],
    };
  },
};
