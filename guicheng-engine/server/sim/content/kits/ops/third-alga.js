// server/sim/content/kits/ops/third-alga.js — 奥尔佳 (char_4245_alga) kit, tier 3, 近卫 (WARRIOR / instructor).
// A 第三期 shop operator (act3autochess@V3_1): her chess id names another operator on the default data, so this is a
// charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_26_a (`trait.bb`, `talents[].bb`, `skills[].bb` at
// Lv4) and its elite _b (Lv7). Every number is a blackboard key.
//
// The instructor profile owns the unblocked ATK multiplier. The talent prioritizes own
// blockees, then ELITE/BOSS enemies by ATK. S2 uses its official rangeGrid and applies
// target taunt + sluggish; it does not move the enemy or duplicate the trait multiplier.

import { num, talentBb, skillRec, RING1, enemiesInGrid } from '../shared/tier1.js';

const S1 = 'skchr_alga_1';
const S2 = 'skchr_alga_2';
const INSPIRE_KEY = 'talent:alga:inspire';
/** ELITE / BOSS ranks, the 「精英及领袖」 of the talent. */
const isLeaderish = (e) => !!e && (e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS' || e.isBoss === true);

export default {
  char_4245_alga: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const b1 = skillRec(chess, S1)?.bb ?? {};
    const b2 = skillRec(chess, S2)?.bb ?? {};
    const baseUp = num(t0['alga[atk_up].atk'], 0.05);
    const extraUp = num(t0['alga[check_enemy].atk'], 0.07);
    const s2Scale = num(b2.talent_scale, 1);
    const duration = num(def.skill?.duration ?? skillRec(chess, S2)?.duration, 15);

    /** The talent's aura: every ally on the 8 surrounding tiles. */
    function installAura(battle, unit) {
      if (!(baseUp > 0)) return;
      battle.every(0.5, () => {
        if (!unit.alive || !unit.deployed) return;
        const scale = unit.skill && unit.skill.id === S2 && unit.skill.active ? s2Scale : 1;
        const leaders = (battle.enemiesInKeys ? battle.enemiesInKeys(unit.rangeKeys || [], unit, { canHitFly: true }) : [])
          .some(isLeaderish);
        const up = baseUp * scale + (leaders ? extraUp * scale : 0);
        for (const a of battle.alliesInRadius(unit.x, unit.y, RING1)) {
          if (!a.alive) continue;
          battle.addBuff(a, { key: INSPIRE_KEY, mods: { atkPct: up }, duration: 0.7, refresh: 'extend' });
        }
      }, { owner: unit, immediate: true });
    }

    return {
      skillId: S1,
      skill: {
        kind: 'instant',
        attack: { atkScale: num(b1.atk_scale, 1.25), hits: 2 },
      },
      skills: {
        [S2]: {
          kind: 'duration',
          duration,
          mods: { atkPct: num(b2.atk) },
          targeting: { rangeGrid: skillRec(chess, S2)?.rangeGrid },
          attack: {
            onEachHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              const d = num(b2['attack@debuff_duration'], 2);
              battle.applyStrongest(target, 'alga:taunt', { duration: d, value: num(b2['attack@taunt_level'], 1), mods: v => ({ taunt: v }), source: unit });
              battle.applyStatus(target, 'sluggish', { duration: d, source: unit });
            },
          },
        },
      },
      talents: [{ install: installAura }],
      install(battle, unit) {
        // The instructor profile already applies the unblocked damage multiplier.
        battle.on('beforeAttack', c => {
          if (c.attacker !== unit) return;
          const candidates = [...new Set([...c.targets, ...enemiesInGrid(battle, unit, null, { canHitFly: !!c.profile.canHitFly })])];
          candidates.sort((a, b) => Number(b.blockedBy === unit) - Number(a.blockedBy === unit)
            || Number(isLeaderish(b)) - Number(isLeaderish(a))
            || (isLeaderish(a) && isLeaderish(b) ? b.s.atk - a.s.atk : 0));
          c.targets = candidates.slice(0, c.targets.length);
        }, { owner: unit });
      },
    };
  },
};

