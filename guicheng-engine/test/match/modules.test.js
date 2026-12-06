import test from 'node:test';
import assert from 'node:assert/strict';
import { RAW } from './init.js';
import { setSimData } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

setSimData(RAW);
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} != ${y}`);
function field(id, opts = {}, flat = {}) {
  const chessId = Object.keys(RAW.chess).find(k => RAW.chess[k].modules?.some(m => m.uniEquipId === id));
  assert.ok(chessId, id);
  const h = makeBattle({
    flat, units: [{ chessId, moduleId: id, row: 10, col: 5, skillIndex: 0, ...opts }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1000000, speed: 0 }) } },
  });
  h.run(0.3);
  const u = h.allies()[0];
  return { h, u, e: h.spawn('dummy', { pos: [10, 6] }) };
}

test('DEA-X scales by distance and reserves the extra bounty for Lemuen', () => {
  const { h, u, e } = field('uniequip_003_lemuen');
  const hit = (x, source = u) => {
    e.x = u.x + x; e.y = u.y;
    const dmg = { mul: 1, isSkill: true, tags: [] };
    h.b.emit('hit', { source, target: e, dmg });
    return dmg.mul;
  };
  near(hit(1), 1);
  near(hit(2.75), 1.075);
  near(hit(6), 1.15);
  h.b.addBuff(e, { key: 'lemuen:wanted', duration: 1 });
  near(hit(6), 1.15 * 1.35);
  // Another Laterano source with the same faction data.
  near(hit(6, Object.create(u)), 1.25);
  assert.equal(u.mem.wantedInterval, 4);
});

test('switching back removes DEA-X and respects potential', () => {
  const { u } = field('uniequip_003_lemuen', { moduleId: 'uniequip_002_lemuen' });
  assert.equal(u.mem.wantedSelf, 0);
  assert.ok(u.def.traitBb.sp > 0);
  const low = field('uniequip_003_lemuen', { potential: 1 }).u;
  near(low.mem.wantedScale, 1.22);
  near(low.mem.wantedSelf, 0.1);
});

test('ALC-Y uses the forward tile, doubles only once and snapshots S1 on throw', () => {
  const { h, u } = field('uniequip_003_thorn2');
  assert.deepEqual(u.mem.visionTile, { d: 2, x: 7, y: 10 });
  near(u.s.aspd, 120);
  u.skill.gainSp(200, 'test');
  h.run(0.6);
  const z = u.mem.zones[0];
  near(z.castAtk, u.s.atk * 1.15);
  h.b.addBuff(u, { key: 'test:atk', mods: { atkFlat: 300 }, duration: 3 });
  h.run(1);
  assert.ok(z.castAtk < u.s.atk);
  near(u.findBuff(z.key).mods.hpRegen, z.castAtk * u.def.skill.bb.hp_recovery_per_sec_ratio);
});

test('ALC-X retains its original throw and has no special tile', () => {
  const { h, u } = field('uniequip_003_thorn2', { moduleId: 'uniequip_002_thorn2' });
  assert.equal(u.mem.visionTile, undefined);
  u.skill.gainSp(200, 'test');
  h.run(0.6);
  assert.equal(u.mem.zones[0].castAtk, undefined);
});

test('TAC-D applies erosion once and deals elemental damage on burst in range', () => {
  const { h, u, e } = field('uniequip_004_mlyss');
  e.x = u.x + 1; e.y = u.y;
  h.b.dealDamage(u, e, { amount: 100, type: 'phys', isAttack: true });
  near(e.elem.erosion, 12);
  const before = e.hp;
  h.b.emit('elementBurst', { target: e, element: 'erosion' });
  near(before - e.hp, u.s.atk * 4);
});

test('DEC-X level one restores SP in range without the upgraded arts bonus', () => {
  const { h, u, e } = field('uniequip_003_halo2');
  h.run(0.4);
  near(u.findBuff('halo2:sp').mods.spRecoveryFlat, 0.2);
  const dmg = { type: 'arts', isAttack: true, mul: 1, tags: [] };
  h.b.emit('hit', { source: u, target: e, dmg });
  near(dmg.mul, 1);
});

test('ALC-Y redeployment moves the special tile, including a new facing', () => {
  const { h, u } = field('uniequip_003_thorn2');
  h.b.retreat(u);
  u.dir = 'LEFT';
  assert.ok(h.b.redeploy(u, { tile: [10, 8] }));
  assert.deepEqual(u.mem.visionTile, { d: 2, x: 6, y: 10 });
});

for (const skillIndex of [1, 2]) test('ALC-Y snapshots skill ' + (skillIndex + 1), () => {
  const { h, u } = field('uniequip_003_thorn2', { skillIndex });
  u.skill.activate('test', { free: true });
  h.run(0.3);
  assert.ok(u.mem.zones?.length);
  for (const z of u.mem.zones) near(z.castAtk, u.s.atk * 1.15);
});

test('ALC-Y doubles on a short road inside the special area only', () => {
  const row = '##hrr#rr#rfrfffffff##';
  const { h, u, e } = field('uniequip_003_thorn2', {}, { rows: { 10: row } });
  h.run(0.4);
  assert.equal(u.mem.visionTile.x, 7);
  near(u.s.aspd, 110);
  near(e.s.aspd, 80);
  h.b.retreat(u);
  h.run(0.8);
  near(e.s.aspd, 100);
});

test('CSR-X consumes the discount only on first deployment, even with no waiting ally', () => {
  const { h, u } = field('uniequip_002_svash2');
  assert.equal(u.mem.firstDiscountUsed, true);
  h.b.retreat(u);
  assert.ok(h.b.redeploy(u));
  assert.equal(u.mem.firstDiscountUsed, true);
});
