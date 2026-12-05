// 渡桥: real Cherry-3, owner-loadout token blackboards, four remnants and timed replacement.
import { num, skillRec, skillBbOf, up } from '../shared/tier1.js';
import { absoluteRangeKeys } from '../../../targeting.js';
const TOKEN = 'token_10037_mitm_trshrb', S1 = 'skchr_mitm_1', S2 = 'skchr_mitm_2';
const CROSS = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];
const KEY = 'mitm:s2';
export default {
  char_4147_mitm: (bb, chess) => {
    const b1 = skillBbOf(chess, S1), b2 = skillBbOf(chess, S2);
    const destroy = (battle, unit) => { const token = unit.trait.reinforcement; if (token?.alive) battle.retreat(token, { permanent: true, reason: 'mitm:destroy' }); };
    const sync = (battle, unit) => {
      const token = unit.trait.reinforcement;
      if (!token?.alive) return;
      if (unit.skill?.active && unit.skill.id === S2) battle.addBuff(token, { key: KEY, mods: { blockCnt: num(b2['mitm_s_2[to_token].block_cnt'], 2) - token.base.blockCnt, defPct: num(b2['mitm_s_2[to_token].def']) }, flags: { noAttack: true } });
      else battle.removeBuff(token, KEY);
    };
    return {
      // Suppress the generic approximation; use the actual variant from tokens.json.
      trait: { install() {}, reinforceScale: num(chess.trait?.bb?.atk_scale, 1.5) },
      skills: {
        [S1]: { kind: 'instant', onStart({ battle, unit }) {
          battle.addDp(unit.ownerId, num(b1.cost));
          const token = unit.trait.reinforcement;
          if (!token?.alive) return;
          const keys = absoluteRangeKeys(CROSS, token.tileR, token.tileC, unit.dir, 0);
          for (const target of battle.enemiesInKeys(keys, unit, { canHitFly: true })) battle.dealDamage({ source: unit, target, amount: unit.s.atk * num(b1.aoe_damage_scale), type: 'phys', isSkill: true });
          battle.fx('aoe', { x: token.x, y: token.y, radius: 1, id: unit.id, skill: 'mitm:s1' });
          destroy(battle, unit);
        } },
        [S2]: { kind: 'duration', duration: skillRec(chess, S2)?.duration, mods: { atkPct: num(b2.atk) },
          onStart({ battle, unit }) { unit.mem.mitmDp = { time: 0, amount: 0 }; sync(battle, unit); },
          onTick({ battle, unit, dt }) {
            const state = unit.mem.mitmDp;
            if (!state) return;
            state.time += dt;
            const total = Math.min(num(b2['mitm_s_2[cost].display'], 12), Math.floor((state.time + 1e-7) / num(b2['mitm_s_2[cost].interval'], 1.25)) * num(b2['mitm_s_2[cost].cost'], 1));
            if (total > state.amount) { battle.addDp(unit.ownerId, total - state.amount); state.amount = total; }
          },
          onEnd({ battle, unit, reason }) {
            if (reason === 'duration' && unit.mem.mitmDp) battle.addDp(unit.ownerId, Math.max(0, num(b2['mitm_s_2[cost].display'], 12) - unit.mem.mitmDp.amount));
            unit.mem.mitmDp = null;
            if (up(unit)) destroy(battle, unit);
          },
        },
      },
      install(battle, unit) {
        const configure = token => {
          const tb = token.def.talents?.find(t => t.bb?.block_cnt != null)?.bb ?? {};
          token.base.blockCnt = num(tb.block_cnt, 1);
          token.markDirty();
          token.mem.mitmMain = true;
          unit.trait.reinforcement = token;
          sync(battle, unit);
        };
        const spawn = () => {
          if (!up(unit) || unit.trait.reinforcement?.alive) return;
          const tile = unit.mem.mitmPoint ?? battle.findTacticalPoint(unit);
          if (!tile) return;
          const token = battle.spawnToken(unit, TOKEN, tile[0], tile[1], { kit: { skill: null } });
          if (token) { unit.mem.mitmPoint = tile; configure(token); }
        };
        battle.on('deploy', c => {
          if (c.unit === unit) {
            const piece = battle.allyUnits.find(a => a.ownerUnit === unit && a.defId === TOKEN && a.uid != null && !a.mem.mitmWreck);
            if (piece) unit.mem.mitmPoint = [piece.homeR, piece.homeC];
            // The placed token is deployed after its owner at battle start.
            if (!piece || piece.deploySeq > 0) spawn();
          } else if (c.unit.ownerUnit === unit && c.unit.defId === TOKEN && !c.unit.mem.mitmWreck) configure(c.unit);
        }, { owner: unit });
        battle.on('death', c => {
          if (c.unit === unit) {
            for (const a of battle.allyUnits) if (a.ownerUnit === unit && a.alive) battle.retreat(a, { permanent: true, reason: 'owner' });
            return;
          }
          const token = c.unit;
          if (token.ownerUnit !== unit || !token.mem.mitmMain || token.mem.mitmWreck || !up(unit)) return;
          const tb = token.def.talents?.find(t => t.bb?.block_cnt != null)?.bb ?? {};
          const seq = unit.deploySeq;
          battle.after(0, () => {
            if (!up(unit) || unit.deploySeq !== seq) return;
            for (const [dr, dc] of CROSS.slice(1)) {
              const r = token.tileR + dr, c = token.tileC + dc;
              if (!battle.grid.canStand(r, c, { ranged: false }) || battle.isReservedTile(r, c)) continue;
              const wreck = battle.spawnToken(unit, TOKEN, r, c, { kit: { skill: null, trait: { noAttack: true }, install(b, a) { a.mem.mitmWreck = true; a.form = 'waste'; } }, stats: {
                maxHp: token.base.maxHp * (1 + num(tb['trshrb_t_1[trash_born].max_hp'], -0.5)),
                atk: 0, def: 0, blockCnt: num(tb['trshrb_t_1[trash_born].block_cnt'], 1),
              } });
              if (wreck) battle.fx('summon', { x: wreck.x, y: wreck.y, id: unit.id, token: wreck.id });
            }
          }, { owner: unit });
          battle.after(num(tb.interval, 17), () => { if (unit.deploySeq === seq) spawn(); }, { owner: unit });
        }, { owner: unit });
        battle.on('tick', () => {
          const token = unit.trait.reinforcement;
          if (!up(unit) || !token?.alive) return;
          const taunt = token.def.talents?.find(t => t.bb?.taunt_level != null)?.bb?.taunt_level;
          if (taunt) for (const e of token.blocking) battle.applyStrongest(e, 'mitm:taunt', { duration: battle.dt * 1.5, value: taunt, mods: v => ({ taunt: v }), source: unit });
        }, { owner: unit });
      },
    };
  },
};
