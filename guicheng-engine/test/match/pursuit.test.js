import test from 'node:test';
import assert from 'node:assert/strict';
import {RAW} from './init.js';
import {makeBattle,chessRec} from '../helpers/battleHarness.js';
import * as enemies from '../../server/sim/content/enemies.js';
import * as bosses from '../../server/sim/content/bosses.js';
import { Match } from '../../server/match/Match.js';
import { VirtualScheduler } from '../../server/match/scheduler.js';
import { GameData } from '../../server/match/gamedata.js';
import { bossPoolHp } from '../../server/match/finalAssault.js';
import { createBattleFromSpec } from '../../server/sim/spec.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
const W=RAW.waves;

const GUN = 'enemy_9017_achunt_2';
const updated = RAW.config.version.id.endsWith('1U');
const wall = chessRec({ id: 'pursuit_wall', profession: 'TANK', stats: { maxHp: 1e9, atk: 0, def: 1000, blockCnt: 3 }, rangeGrid: [[0, 0]], skill: null });

function arena(solo = false, rightFirst = false) {
  const tpl = structuredClone(W[solo ? 'act3autochess_h08_02_s' : 'act3autochess_h08_02']);
  tpl.spawns = tpl.spawns.filter(s => s.tag === 'boss' || s.tag === 'part');
  if (rightFirst) {
    const main = tpl.spawns.find(s => s.tag === 'boss').routeIndex;
    const mirror = tpl.branches.boss_battle_multi_player[0][0].routeIndex;
    [tpl.routes[main], tpl.extraRoutes[mirror]] = [tpl.extraRoutes[mirror], tpl.routes[main]];
  }
  return makeBattle({
    kind: 'hidden', waveTemplate: tpl, content: 'generic', extraContent: [enemies, bosses], seed: 7,
    autoFinish: false, timeLimit: 300, recordEvents: false, hooks: [],
    defs: { chess: { pursuit_wall: wall } }, kits: { pursuit_wall: () => ({ trait: { noAttack: true } }) },
    sharedBoss: { hp: 1e12, maxHp: 1e12, damage(pid, n) { this.hp -= n; } },
    players: [
      { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, chessId: 'pursuit_wall', row: 3, col: 5, abs: true }] },
      ...solo ? [] : [{ playerId: 'p2', seat: 1, side: 'R', colOffset: 8, units: [{ uid: 2, chessId: 'pursuit_wall', row: 3, col: 15, abs: true }] }],
    ],
    setup(b) { b.enemyOverrides = tpl.overrides; b.opts.waveTemplate = tpl; b.opts.bossMirror = true; },
  });
}


const guns = b => b.enemies.filter(e => e.defId === GUN);
const carts = b => b.enemies.filter(e => e.defId.includes('_actrp'));
const dash = e => e.mem.ab.dash;

const modeId = 'mode_multi_abyss';
test('December regulation update uses the per-survivor Abyss pool, including room bonuses', {skip: !updated}, () => {
  const gd = new GameData(RAW, modeId);
  const hp = {
    1: 6501000, 2: 3037500, 3: 6615000, 4: 6555000,
    6: 5827500, 7: 6666000, 8: 10773000, 9: 8073000,
    10: 14079000, 11: 3990000, 12: 6225000, 13: 3465000,
    14: 8229375, 15: 10644750, 16: 8196875, 17: 2486250,
  };
  for (const [n, perPlayer] of Object.entries(hp)) {
    const id = 'boss_' + n;
    assert.equal(gd.boss(id).bloodByMode[modeId], perPlayer, id);
    for (let count = 1; count <= 4; count++) {
      assert.equal(gd.bossPoolHp(id, count), perPlayer * count, id);
      assert.equal(bossPoolHp(gd, id, count, 25), Math.round(perPlayer * count * 1.25), id);
    }
  }
});

// Use an actual room spec so the wave lookup is exercised without injecting a template.
test('both fields split pursuit identically in the server and client simulations', {skip: !updated}, () => {
  function simulate(clientCombat) {
    const seats = Array.from({ length: 4 }, (_, seat) => ({
      seat, playerId: 'p' + seat, name: 'p' + seat, isBot: false, connected: true,
    }));
    const m = new Match({
      roomCode: 'TEST', mode: 'coop', difficulty: 'ABYSS', modeId, version: RAW.config.version.id,
      clientCombat, seats, seed: 7, data: RAW, scheduler: new VirtualScheduler(),
      log: { info() {}, warn() {}, error(...args) { throw new Error(args.join(' ')); } },
      send: () => true, broadcast() {}, onEnd() {},
    });
    try {
      m.start();
      m.round = 15;
      m.hiddenBossId = 'boss_9';
      m.startFinalAssault(true);
      assert.equal(m.bossPool.maxHp, 32292000);
      assert.equal(m.fields.length, 2);
      return m.fields.map(f => {
        const b = clientCombat ? createBattleFromSpec(f.spec, getDefaultSource()) : f.battle;
        for (let tick = 0; tick < 618; tick++) b.step();
        const pair = guns(b);
        assert.deepEqual(pair.map(g => g.base.rangeRadius), [0.8, 0.8]);
        const targets = carts(b).map(e => pair.indexOf(dash(e)?.gun));
        assert.equal(targets.length, 3);
        assert.deepEqual(new Set(targets), new Set([0, 1]));
        assert.equal(b.errorCount, 0);
        return targets;
      });
    } finally {
      m.dispose();
    }
  }
  assert.deepEqual(simulate(true), simulate(false));
});

test('all changed patrols use two lower checkpoints only in the updated rules', () => {
  for (const suffix of ['h07_02','h07_10','h07_11','h08_02','h08_06']) {
    for (const solo of [true,false]) {
      const w = W['act3autochess_' + suffix + (solo ? '_s' : '')];
      const spawn = w.spawns.find(s => s.tag === 'boss');
      const left = w.routes[spawn.routeIndex];
      assert.deepEqual(left.start, updated ? [2,8] : [3,8]);
      assert.deepEqual(left.checkpoints, updated ? [[1,7],[1,1]] : [[4,7],[1,1],[2,7]]);
      if (!solo && updated) {
        const right = w.extraRoutes[w.branches.boss_battle_multi_player[0][0].routeIndex];
        assert.deepEqual(right.checkpoints, [[1,9],[1,15]]);
      }
      if (suffix.endsWith('_02')) assert.equal(w.overrides[spawn.key]?.stats?.rangeRadius, updated && !solo ? 0.8 : undefined);
    }
  }
});

test('one caster attracts all three springs, then patrol resumes', () => {
  const h = arena(true), b = h.b;
  h.run(21);
  assert.equal(carts(b).length,3);
  for (const e of carts(b)) assert.equal(dash(e)?.gun, guns(b)[0]);
  h.run(5);
  for (const e of carts(b)) assert.ok(!dash(e) && !e.findBuff('boss:dash'));
  assert.equal(b.errorCount,0);
});

test('mirror cast does not assign every spring to the last caster on updated maps', () => {
  const h = arena(), b = h.b;
  h.run(20.3);
  assert.equal(guns(b).length,2);
  assert.equal(carts(b).length,3);
  assert.equal(new Set(carts(b).map(e => dash(e).gun.id)).size,updated ? 2 : 1);
  assert.equal(b.errorCount,0);
});

test('each spring searches marked casters on its own timer, retains ties and drops lost targets', {skip:!updated}, () => {
  const h = arena(), b = h.b;
  h.run(20.3);
  const [left,right] = guns(b);
  const cars = carts(b);
  assert.ok(dash(cars[0]).nextSearch < dash(cars[1]).nextSearch);
  for (const reverse of [false,true]) {
    if (reverse) b.enemies.reverse();
    left.x=2;right.x=14;left.y=right.y=2;
    cars.forEach((e,i) => {e.x=i===0?4:12;e.y=2;dash(e).nextSearch=0;});
    h.step();
    assert.deepEqual(cars.map(e=>dash(e).gun.id),[left.id,right.id,right.id]);
  }
  left.x=2;right.x=14;left.y=right.y=2;
  cars.forEach(e=>{e.x=8;e.y=2;dash(e).nextSearch=0;});
  h.step();
  assert.deepEqual(cars.map(e=>dash(e).gun.id),[left.id,right.id,right.id]);
  left.mem.ab.traceUntil=0;
  h.step();
  assert.ok(cars.every(e=>dash(e).gun===right));
  right.mem.ab.traceUntil=0;
  h.step();
  assert.ok(cars.every(e=>!dash(e) && !e.findBuff('boss:dash')));
  assert.equal(b.errorCount,0);
});

test('swapping caster order gives the same first targets and later casts can start again', {skip:!updated}, () => {
  function targets(rightFirst) {
    const h = arena(false, rightFirst);
    h.run(20.3);
    const sides = carts(h.b).map(e => dash(e).gun.x < 8 ? 'left' : 'right');
    h.run(6);
    assert.ok(carts(h.b).every(e => !dash(e)));
    h.run(39);
    assert.ok(carts(h.b).every(e => dash(e)?.gun?.alive));
    assert.equal(h.b.errorCount, 0);
    return sides;
  }
  assert.deepEqual(targets(false), targets(true));
});
