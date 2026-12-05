// server/sim/content/kits/ops/third-caledo.js — 镜匠 (char_4169_caledo) 5★ 本源铁卫 (primprotector).
// Covers trait + PRP-X module “啊哈！” (+15% element dmg while blocking, +5%/+10% HP), talent 工匠的素养, S1 无公差切割, S2 “多面镜”.

import { num, talentBb, traitBb, skillRec, skillBbOf, statBuff, up } from '../shared/tier1.js';

const S1 = 'skchr_caledo_1';
const S2 = 'skchr_caledo_2';

export default {
  char_4169_caledo: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const epScale = num(tb.ep_damage_scale, 1);

    return {
      skills: {
        [S1]: {
          kind: 'instant',
          attack: {
            atkScale: num(b1.atk_scale, 2.5),
            hitAllBlocked: true,
            afterHit(battle, unit, target) {
              if (!target || !target.alive || !up(unit)) return;
              const ratio = num(b1.ep_damage_ratio, 0.5);
              if (ratio > 0) {
                battle.dealElementDamage({ source: unit, target, element: 'rampage', amount: unit.s.atk * ratio, tags: ['skill', 'caledo:s1'] });
              }
            },
          },
        },
        [S2]: {
          kind: 'duration',
          duration: skillRec(chess, S2)?.duration ?? 35,
          mods: { atkPct: num(b2.atk), hpPct: num(b2.max_hp) },
          attack: {
            hitAllBlocked: true,
            afterHit(battle, unit, target) {
              if (!target || !target.alive || !up(unit)) return;
              const ratio = num(b2['attack@ep_damage_ratio'], 0.25);
              if (ratio > 0) {
                battle.dealElementDamage({ source: unit, target, element: 'rampage', amount: unit.s.atk * ratio, tags: ['skill', 'caledo:s2'] });
              }
            },
          },
        },
      },
      talents: [
        { install(battle, unit) {
          // PRP-X stage 2/3 permanent maxHp% bonus
          const modHp = num(t0.max_hp, 0);
          if (modHp > 0) statBuff(battle, unit, 'module:caledo:hp', { hpPct: modHp });

          // PRP-X trait: 阻挡敌人时造成的元素损伤提升 15%
          if (epScale > 1) {
            battle.on('elementHit', (ctx) => {
              if (ctx.source === unit && up(unit) && unit.blocking.length > 0) ctx.dmg.mul *= epScale;
            }, { owner: unit });
          }

          // 工匠的素养: 自身处于元素损伤爆发期间每秒回复 2% 最大生命值，若为狂躁损伤爆发则改为 6%/8% (E1: 3%/5%)
          const r1 = num(t0.hp_ratio_1, 0.02);
          const r2 = num(t0.hp_ratio_2, 0.06);
          battle.every(0.5, () => {
            if (!up(unit) || !unit.s.flags.burstLock) return;
            const ratio = unit.findBuff('rampageBurst') ? r2 : r1;
            if (ratio > 0) battle.heal(unit, unit, unit.s.maxHp * ratio * 0.5, { self: true, ignoreHealFree: true, silent: true });
          }, { owner: unit });

          // S2 “多面镜”: 将受到的物理与法术伤害的 30% 转化为一半的狂躁损伤 (15%)
          battle.on('hpDamage', (c) => {
            if (c.target !== unit || !up(unit) || !unit.skill?.active || unit.skill.id !== S2) return;
            if ((c.dmg?.type !== 'phys' && c.dmg?.type !== 'arts') || !(c.amount > 0)) return;
            const dr = num(b2.damage_resistance, 0.3);
            const selfEpRatio = num(b2.ep_damage_ratio, dr * 0.5);
            if (!(dr > 0)) return;
            const orig = c.amount;
            c.amount -= orig * dr;
            const selfElem = orig * selfEpRatio;
            if (selfElem > 0) {
              battle.after(0, () => {
                if (unit.alive) battle.dealElementDamage({ source: unit, target: unit, element: 'rampage', amount: selfElem, tags: ['skill', 'caledo:self'] });
              }, { owner: unit });
            }
          }, { owner: unit });
        } },
      ],
    };
  },
};
