import './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { holdsTriggerEffect } from '../../server/sim/triggerEffect.js';

const tocka = { uid: 1, chessId: 'chess_char_5_25_a', skillIndex: 1, row: 12, col: 2, dir: 2 };
const nymph = { uid: 2, chessId: 'chess_char_6_10_a', skillIndex: 1, row: 9, col: 7, dir: 0 };
const gift = (u, t) => u.findBuff('trigger:tocka:aspd:' + t.id);
const spawn = h => h.spawn('enemy_test', { routeIndex: 0 });

function field(units, bonds = {}) {
  const h = makeBattle({
    modeId: 'mode_multi_abyss', round: 3, units, bonds, autoFinish: false,
    flags: { dpInit: 99, startOpCooldown: 3 },
    defs: { enemies: { enemy_test: enemyRec({ hp: 1e8, speed: 0 }) } },
  });
  h.step();
  return h;
}

test('冻河 S2 全场挂标记，无目标时保留技力。妮芙 S2 等待敌人，沉默期间不触发', () => {
  const h = field([tocka, nymph]);
  const t = h.unit(1), u = h.unit(2);
  assert.equal(t.skill.id, 'skchr_tocka_2');
  assert.equal(u.skill.id, 'skchr_nymph_2');
  h.run(17);
  assert.equal(t.skill.activations, 1);
  assert.equal(t.skill.spTotal, 8);
  assert.equal(holdsTriggerEffect(u, t), true);
  assert.equal(u.skill.activations, 0);
  assert.equal(u.skill.manual, true);
  const speed = u.s.aspd;
  h.b.addBuff(u, { key: 'silenced', duration: 1, flags: { silence: true } });
  spawn(h);
  h.run(0.5);
  assert.equal(holdsTriggerEffect(u, t), true);
  assert.equal(u.skill.activations, 0);
  h.run(2);
  assert.equal(holdsTriggerEffect(u, t), false);
  assert.equal(u.skill.activations, 1);
  assert.equal(u.skill.manual, false);
  assert.equal(u.s.aspd, speed + 25);
  assert.equal(t.skill.activations, 1);
  // Stop reapplication so expiry can be checked independently.
  h.b.addBuff(t, { key: 'silenced', duration: 30, flags: { silence: true } });
  h.run(15);
  assert.equal(u.skill.manual, true);
  assert.equal(u.s.aspd, speed);
  assert.deepEqual(h.b.errors, []);
});

test('999 灵巧、999 迅捷，冻河 0.35 秒攻击。妮芙有增益时随攻击连续施放，无增益仍有操作冷却', () => {
  for (const withTocka of [false, true]) {
    // 霜叶和云迹在三套规程中都有灵巧。
    const aura = { uid: 3, chessId: 'chess_char_1_13_a', row: 10, col: 7, dir: 0 };
    const second = { uid: 4, chessId: 'chess_char_2_11_a', row: 12, col: 4, dir: 0 };
    const bond = () => ({ active: true, tier: 1, count: 2, layers: 999 });
    const units = [second, aura, { ...tocka, row: 10, col: 8 }, nymph];
    const h = field(units, { swiftShip: bond(), skillfulShip: bond() });
    const u = h.unit(2), casts = [];
    if (!withTocka) h.b.addBuff(h.unit(1), { key: 'control', duration: 30, flags: { silence: true } });
    let hits = 0;
    h.b.on('hit', ({ source, dmg }) => {
      if (source === u && dmg.isSkill && dmg.type === 'arts' && dmg.amount > 0) hits++;
    });
    h.b.on('skillStart', ({ unit }) => { if (unit === u) casts.push(h.b.time); });
    spawn(h);
    h.run(16.5);
    assert.equal(h.unit(1).s.interval, 0.35);
    if (withTocka) {
      assert.ok(gift(u, h.unit(1)));
      assert.ok(casts.length >= 7, JSON.stringify(casts));
      assert.ok(hits >= 6, '妮芙应连续命中');
      for (let i = 1; i < casts.length; i++) {
        const delta = casts[i] - casts[i - 1];
        assert.ok(delta >= u.s.interval - h.b.dt && delta < 0.5, String(delta));
      }
    } else {
      assert.equal(casts.length, 1);
      assert.equal(hits, 1);
      assert.equal(u.skill.opCooling, true);
    }
    assert.deepEqual(h.b.errors, []);
  }
});

test('已有手动操作冷却时能触发，真正的阻回仍生效，夜的哑然只结算一次', () => {
  const h = field([tocka, nymph]);
  const t = h.unit(1), u = h.unit(2);
  h.run(8.2);
  u.skill.gainSp(99);
  u.skill.opReadyAt = h.b.time + 3;
  h.b.addBuff(u, { key: 'lock', duration: 3, flags: { noSp: true } });
  let triggers = 0;
  h.b.on('triggerEffect', ({ source }) => { if (source === t) triggers++; });
  spawn(h);
  h.run(2);
  assert.equal(triggers, 1);
  assert.equal(u.skill.activations, 1);
  assert.equal(u.skill.spTotal, 0);
  assert.ok(t.skill.spTotal > 4 && t.skill.spTotal < 5);
  assert.deepEqual(h.b.errors, []);
});

test('蓝毒一技能保留下一击机制，增益结束后仍是自动技能', () => {
  const h = field([tocka, { ...nymph, chessId: 'chess_char_2_02_a', skillIndex: 0 }]);
  const t = h.unit(1), u = h.unit(2);
  h.run(8.2);
  u.skill.gainSp(99);
  h.run(1);
  assert.equal(u.skill.activations, 0);
  assert.equal(u.skill.pending, false);
  spawn(h);
  h.run(2);
  assert.equal(u.skill.id, 'skchr_bluep_1');
  assert.equal(u.skill.activations, 1);
  assert.equal(u.skill.pending, false);
  assert.ok(gift(u, t));
  h.b.retreat(u);
  assert.equal(u.skill.manual, false);
  assert.deepEqual(h.b.errors, []);
});

test('无队友时不空放，标记持有者撤离时移除标记', () => {
  const solo = field([tocka]);
  solo.run(12);
  assert.equal(solo.unit(1).skill.activations, 0);
  assert.equal(solo.unit(1).skill.spTotal, 8);
  const h = field([tocka, nymph]);
  const t = h.unit(1), u = h.unit(2);
  h.run(9);
  assert.ok(holdsTriggerEffect(u, t));
  h.b.retreat(u);
  assert.equal(holdsTriggerEffect(u, t), false);
  assert.deepEqual(h.b.errors, []);
});
