// server/sim/content/kits/ops/chess_char_3_03-swire.js — 诗怀雅 (char_308_swire) kit, tier 3.
// Supports both S1 指挥调度 (default in V3_1_1) and S2 协同作战 (default in V2_1) under any loadout.

import { num, defOf, talentBb, altSkills, gridKeys, copyGrid, NINE, aura } from '../shared/tier3.js';

export default {
  chess_char_3_03_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const tGrid = copyGrid(d.talents?.[0]?.rangeGrid) ?? NINE;
    const scale = num(bb.talent_scale, 1);
    const skillTGrid = num(bb.talent_range_flag) > 0 ? copyGrid(d.skill?.rangeGrid) : null;
    const refresh = ({ unit }) => unit.mem.swireAura?.();
    return {
      skill: {
        kind: 'duration',
        mods: num(bb.atk) ? { atkPct: num(bb.atk) } : {},
        onStart: refresh,
        onEnd: refresh,
      },
      skills: altSkills(chess, d, bb, {
        skchr_swire_1: () => ({ kind: 'duration', onStart: refresh, onEnd: refresh }),
        skchr_swire_2: (b2) => ({ kind: 'duration', mods: { atkPct: num(b2.atk) }, onStart: refresh, onEnd: refresh }),
      }),
      talents: [{ install(battle, unit) {
        unit.mem.swireAura = aura(battle, unit, {
          key: 'talent:swire_guide', side: 'ally', tiles: () => gridKeys(skillTGrid && unit.skill?.active ? skillTGrid : tGrid, unit),
          filter: (a) => String(a.def?.position ?? 'MELEE').toUpperCase() === 'MELEE',
          mods: () => ({ atkPct: num(t0.atk) * (unit.skill?.active ? scale : 1) }),
        });
      } }],
    };
  },
};
