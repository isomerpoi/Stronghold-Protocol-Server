// server/sim/content/kits/ops/third-robrta.js — 罗比菈塔 (char_484_robrta) kit, tier 3, 工匠 (craftsman).
// A 第三期 shop operator (act3autochess@V3_1): its chess id (`chess_char_3_19_a`) names another operator on the default
// data — a charId kit in THIRD_KIT_FILES (README "Registering a kit", DESIGN §35.22.9).
// Conventions: ../shared/tier1.js; kit contract and rules: ../README.md.
//
// Numbers: data/versions/act3autochess-v3_1/chess.json — chess_char_3_19_a (Lv4) and its elite _b (Lv7); the 造型仪 is
// tokens.json `token_10018_robrta_mach` (placeable, deployLimit 3, deckStack 3, `count` 3, cost 5, 不会受到攻击), whose
// own talent 造型仪调试 carries `bb { def: 0.33, duration: 25 }`.
//
// - 特性 (工匠): 能够阻挡两个敌人、使用支援装置协助作战 — the ENGINE's craftsman default plus the token deck below.
// - 造型仪调试 (talent 0 = the TOKEN's talent, applied by this kit): 携带 `cnt`(3) 个造型仪（最多部署 `deployLimit`(3) 个）；
//   每个造型仪使**一名近战位上的单位** 防御力 +`def`(33%/36%) 并获得 **2 层护盾**（持续 `duration`(25) s，防御加成不叠加）.
//   [ASSUMED] 目标选择: the official text says only 「使一名近战位上的单位」 — the kit takes the melee-position ally nearest
//   the 造型仪's tile (the one closest to the enemy's entry point among adjacent melee allies), since no source states how
//   a target is chosen. The shield is the engine's own 「挡 N 次命中」 semantic — `addShieldLayer(…, cap: 2)` (the item
//   shields of 桑葚 / 护盾无人机 use it) — not a barrier: 「2 层护盾」 is two blocked HITS.
//   The deck itself is the match's (a `placeable: true` summon enters the battle as a `kind: 'token'` unit with
//   `ownerUnit`), so this kit only watches the pieces it owns.
// - 锐意出击 (S1, MANUAL, 30 s): 攻击力 +`atk`(22%/35%)、防御力 +`def`(22%/35%).
// - 定点加固 (S2, MANUAL, 25 s): 停止攻击、阻挡数 +`block_cnt`(1)、防御力 +`def`(35%/50%)；技能结束时获得一个造型仪
//   (`robrta_s_2[recharge].cnt` 1) — 手牌式召唤物由 match 层持有，battle 里只把「结束+1」交给 owner 的 deck（`onEnd`）。

import { num, talentBb, skillBbOf, up } from '../shared/tier1.js';
import { summonDeck, tokenStat } from '../shared/summoner.js';

const TOKEN_ID = 'token_10018_robrta_mach';
const S1 = 'skchr_robrta_1';
const S2 = 'skchr_robrta_2';
const SHIELD_KEY = 'talent:robrta:shield';
const DEF_KEY = 'talent:robrta:def';

export default {
  char_484_robrta: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const s1Atk = num(b1.atk);
    const s1Def = num(b1.def);
    const s2Def = num(b2.def);
    const s2Block = Math.max(0, Math.floor(num(b2.block_cnt)));
    const tokenLimit = Math.max(1, Math.floor(num(t.cnt, 3)));

    return {
      skills: {
        [S1]: { kind: 'duration', duration: num(def.skill?.duration, 30), mods: { atkPct: s1Atk, defPct: s1Def } },
        [S2]: {
          kind: 'duration',
          duration: num(def.skill?.duration, 25),
          mods: { defPct: s2Def, blockCnt: s2Block },
          attack: { noAttack: true },
          onEnd({ unit, reason }) {
            if (reason !== 'death') unit.mem.summonDeck.gain(num(b2['robrta_s_2[recharge].cnt'], 1));
          },
        },
      },
      install(battle, unit) {
        const deck = summonDeck(battle, unit, {
          tokenIds: [TOKEN_ID], charge: tokenLimit,
          cap: tokenStat(battle, unit, TOKEN_ID, 'deckStack') ?? tokenLimit,
          maxDeployed: tokenStat(battle, unit, TOKEN_ID, 'deployLimit') ?? tokenLimit,
          kit: () => ({ trait: { noAttack: true } }),
        });
        const serviced = new WeakMap();
        battle.on('tick', () => {
          if (!up(unit)) return;
          for (const piece of deck.standing()) {
            if (serviced.get(piece) === piece.deploySeq) continue;
            const target = battle.alliesInGrid(piece).find(a => a !== piece && a.ground);
            if (!target) continue;
            serviced.set(piece, piece.deploySeq);
            const tb = piece.def.talents[0]?.bb ?? {};
            const duration = num(tb.duration, 25);
            battle.applyStrongest(target, DEF_KEY, { duration, value: num(tb.def, 0), mods: value => ({ defPct: value }), source: piece });
            battle.addBuff(target, { key: SHIELD_KEY, shieldHits: 2, duration, source: piece, visible: true });
            battle.fx('shield', { x: target.x, y: target.y, id: piece.id });
          }
        }, { owner: unit });
      },
    };
  },
};
