// Adapted from sganggs/Stronghold-Protocol test/match/boss-layer-gains.test.js (GPL-3.0).
import {RAW} from './init.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { Battle } from '../../server/sim/Battle.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeMatch, give, legalTileFor } from './harness.js';
import { FakeBattle } from './fakeBattle.js';

function bondLayers(m, pid, bondId) {
  const row = m.publicView().players.find((p) => p.playerId === pid);
  const bond = row && row.bonds.find((b) => b.bondId === bondId);
  return bond ? bond.layers : 0;
}
test('regulation R14 keeps both players\' gains into the R15 prep; R15 keeps its own; 联防 stays off', () => {
  const settled = [];
  const h = makeMatch({
    mode: 'coop', difficulty: 'HARD', humans: 2, seed: 83, fake: true, data: RAW,
    script: (b) => {
      if (b.kind === 'normal' && b.round === 1) return { leaks: { p_0: 1 } };
      if (b.kind === 'unite') return { duration: 1 };
      if (b.kind === 'boss' || b.kind === 'hidden') {
        const hidden = b.kind === 'hidden';
        return {
          bossDps: 1e9,
          layerGains: {
            p_0: hidden ? { yanShip: 4 } : { yanShip: 5, swiftShip: 7, notARealBond: 9 },
            p_1: hidden ? { arcaneShip: 2 } : { arcaneShip: 5 },
          },
        };
      }
      return {};
    },
  }).start();
  const m = h.m;
  const orig = m.dispatch.bind(m);
  m.dispatch = (ps, ev, ctx) => {
    if (ev === 'onBattleResult' && ctx && ctx.boss) {
      settled.push({ pid: ps.playerId, round: m.round, layers: { ...ps.layers }, temp: ps.tempLayers ? { ...ps.tempLayers } : null });
    }
    return orig(ps, ev, ctx);
  };
  try {
    h.drive(() => m.phase === PHASE.UNITE, { band: 'band_sarkazb' });
    const unite = FakeBattle.instances.filter((b) => b.kind === 'unite');
    assert.equal(unite.length, 1);
    assert.equal(unite[0].opts.flags.layerGainsEnabled, false);
    h.drive(() => m.phase === PHASE.PREP && m.round === 14, { band: 'band_sarkazb' });
    for (const p of m.order) {
      for (const piece of [...p.board.values(), ...p.hand.filter(Boolean), ...p.temp.filter(Boolean)]) {
        if (piece.kind === 'chess') p.returnCopies(piece);
      }
      p.board.clear();
      p.hand.fill(null);
      p.temp.fill(null);
      p.layers = { yanShip: 700, swiftShip: 998 };
      p.bondCountBonus.yanShip = 20;
      p.bondCountBonus.swiftShip = 20;
      p.bondCountBonus.arcaneShip = 20;
      p.lp = Math.max(20, p.lp);
      p.recompute();
    }
    const prepSum = m.alivePlayers().reduce((s, p) => s + p.activatedLayers(), 0);
    assert.ok(prepSum > 1200);
    h.drive(() => m.phase === PHASE.FINAL_ASSAULT, { band: 'band_sarkazb' });
    const fields = FakeBattle.instances.filter((b) => b.kind === 'boss' && b.round === 14);
    assert.equal(fields.length, 1, 'two players share one boss field');
    assert.equal(fields[0].opts.flags.layerGainsEnabled, true);
    assert.deepEqual(fields[0].opts.players.map((p) => p.playerId).sort(), ['p_0', 'p_1']);
    assert.equal(m.hiddenLayerSum, prepSum, 'in-battle gains do not rewrite hidden-core eligibility');
    // The field is still running here. Settle snapshots land when the runner finishes.
    h.drive(() => m.phase === PHASE.PREP && m.round === 15, { band: 'band_sarkazb' });
    const r14 = (pid) => settled.find((s) => s.pid === pid && s.round === 14);
    assert.equal(r14('p_0').layers.yanShip, 705);
    assert.equal(r14('p_0').layers.swiftShip, 999);
    assert.equal(r14('p_0').layers.notARealBond, undefined);

    assert.equal(r14('p_1').layers.yanShip, 700);
    assert.equal(r14('p_1').layers.swiftShip, 998);
    assert.equal(r14('p_1').layers.arcaneShip, 5);
    assert.equal(r14('p_1').temp, null);
    assert.equal(m.hiddenLayerSum, prepSum);
    assert.ok(h.ps('p_0').layers.yanShip >= 705);
    assert.equal(h.ps('p_0').layers.swiftShip, 999);
    assert.equal(h.ps('p_1').layers.arcaneShip, 5);
    assert.equal(bondLayers(m, 'p_0', 'yanShip'), h.ps('p_0').layers.yanShip);
    assert.equal(bondLayers(m, 'p_1', 'arcaneShip'), 5);

    const atPrep = h.ps('p_0').layers.yanShip;
    h.drive(() => m.phase === PHASE.HIDDEN_CORE, { band: 'band_sarkazb' });
    const hiddenFields = FakeBattle.instances.filter((b) => b.kind === 'hidden');
    assert.equal(hiddenFields.length, 1);
    assert.equal(hiddenFields[0].opts.flags.layerGainsEnabled, true);
    // Settle runs when the hidden field ends, still on round 15, before RESULT.
    h.drive(() => settled.some((s) => s.round === 15) || h.ended != null, { band: 'band_sarkazb' });
    const r15 = (pid) => settled.find((s) => s.pid === pid && s.round === 15);
    assert.ok(r15('p_0').layers.yanShip >= atPrep + 4);
    assert.equal(r15('p_1').layers.arcaneShip, h.ps('p_1').layers.arcaneShip);
    assert.ok(r15('p_1').layers.arcaneShip >= 7);
    const end = h.ended || h.runToEnd();
    assert.equal(end.victory, true);
    assert.equal(end.hiddenReached, true);
    assert.ok(h.ps('p_0').layers.yanShip >= atPrep + 4);
    assert.ok(h.ps('p_1').layers.arcaneShip >= 7);
    assert.equal(h.ps('p_0').layers.swiftShip, 999);
  } finally {
    m.dispose();
  }
});

// GitHub #991 (reported on 0.4.0, whose boss fields always ran with layerGainsEnabled false): the reported case end to end
// on the real engine. 霍尔海雅's elite 规程 trait garrison_101_b 「每次开启技能时使自身已激活的盟约层数+8（每场战斗至多叠加
// 24层）」 on the right half of the R14 pair field, server-run and client-run (the production default) combat alike: the
// live copy rises during the fight (what the bond strip and the layer readers see) and the gain is kept after it.
const HEYAK = 'chess_char_4_18_b';

test('#991: 霍尔海雅\'s skill-start layers count on a real regulation R14 pair field, server and client combat', () => {
  // a version's match host runs on that version's data; garrison records are read from the process singleton
  setGameData(RAW);
  try {
    for (const clientCombat of [false, true]) {
      const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 2, seed: 991, fake: true, data: RAW, clientCombat }).start();
      const m = h.m;
      try {
        h.drive(() => m.phase === PHASE.PREP && m.round === 14, { band: 'band_sarkazb' });
        const ps = h.ps('p_1');
        for (const piece of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) {
          if (piece.kind === 'chess') ps.returnCopies(piece);
        }
        ps.board.clear();
        ps.hand.fill(null);
        ps.temp.fill(null);
        ps.layers = { preciShip: 170, arcaneShip: 100 };
        ps.bondCountBonus.preciShip = 20;
        ps.bondCountBonus.arcaneShip = 20;
        ps.lp = Math.max(30, ps.lp);
        ps.recompute();
        give(m, ps, HEYAK, 'board', legalTileFor(m, ps, HEYAK));
        assert.deepEqual(RAW.chess[HEYAK].bonds, ['arcaneShip', 'preciShip']);
        assert.deepEqual(RAW.chess[HEYAK].garrisonIds, ['garrison_101_b']);
        // The real engine for the boss round only. Her skill (32 SP) is ready at each deployment: the leader knocks her out
        // long before it charges, and the trait is about the skill start, not the charge.
        const fields = [];
        class RealBattle extends Battle {
          constructor(...args) {
            super(...args);
            if (this.kind !== 'boss') return;
            const live = [];
            fields.push({ battle: this, live });
            this.on('deploy', ({ unit }) => { if (unit.def?.raw?.chessId === HEYAK && unit.skill) unit.skill.sp = unit.skill.spCost; });
            assert.equal(this.addTempLayers('p_1','arcaneShip',6,'temporary test gain'),6);
            const add=this.addLayers.bind(this);
            this.addLayers=(pid,id,...args)=>{
              const n=add(pid,id,...args);
              if(n>0) live.push([pid,id,this.getPlayer(pid).bonds[id].layers]);
              return n;
            };
          }
        }
        m.BattleClass = RealBattle;
        if (h.clients) for (const c of h.clients.values()) c.o.BattleClass = RealBattle;
        const reports = [];
        const orig = m.dispatch.bind(m);
        m.dispatch = (p, ev, ctx) => {
          if (ev === 'onBattleResult' && ctx && ctx.boss) reports.push({ pid: p.playerId, gains: { ...ctx.result.layerGains } });
          return orig(p, ev, ctx);
        };
        h.drive(() => m.phase === PHASE.FINAL_ASSAULT, { band: 'band_sarkazb' });
        assert.equal(m.fields.length, 1, 'one pair field');
        assert.deepEqual(m.fields[0].players, ['p_0', 'p_1']);
        h.drive(() => m.phase !== PHASE.FINAL_ASSAULT || h.ended != null, { band: 'band_sarkazb' });
        const tag = clientCombat ? 'client' : 'server';
        // client-run: each browser builds the field from its b.start, only the authority's copy is stepped here (SimClient)
        const ran = fields.filter((f) => f.battle.time > 0);
        assert.equal(ran.length, 1, `${tag}: the boss field ran once on the real engine`);
        for (const f of ran) {
          assert.equal(f.battle.kind, 'boss');
          assert.equal(f.battle.flags.layerGainsEnabled, true, tag);
          // the first skill start: both of her active bonds +8 on the live copy, during the fight
          assert.deepEqual(f.live.slice(0, 2), [['p_1', 'arcaneShip', 108], ['p_1', 'preciShip', 178]], tag);
        }
        const r = reports.find((x) => x.pid === 'p_1');
        assert.ok(r, `${tag}: p_1's boss result was settled`);
        // Different waves allow different numbers of casts before defeat.
        const n = r.gains.arcaneShip;
        assert.ok([8,16,24].includes(n));
        assert.deepEqual(r.gains, { arcaneShip:n, preciShip:n }, tag);
        assert.equal(ps.layers.arcaneShip, 100+n, 'temporary test gain must not persist');
        assert.equal(ps.layers.preciShip, 170+n, tag);
        assert.equal(m.verifyStats.rejected,0);
      } finally {
        m.dispose();
      }
    }
  } finally {
    setGameData(null);
  }
});
