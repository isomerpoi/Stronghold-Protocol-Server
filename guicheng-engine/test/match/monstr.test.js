import './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { unitInfo } from '../../server/sim/snapshot.js';

for (const grade of ['a', 'b']) {
  test(`Mon3tr ${grade}: chain effects follow recipients, only passive reconstruction loss is silent`, () => {
    const h = makeBattle({
      autoFinish: false, recordEvents: true, flags: { dpInit: 99, dpPerSec: 0, dpMax: 999 },
      units: [
        { uid: 1, chessId: 'chess_char_5_20_' + grade, row: 10, col: 4 },
        { uid: 2, kind: 'token', tokenId: 'token_10050_monstr_prosts', ownerUid: 1, row: 10, col: 5 },
        { uid: 3, chessId: 'chess_char_1_18_a', row: 9, col: 5 },
      ],
    });
    h.step();
    const token = h.unit(2), ally = h.unit(3);
    let drained = 0;
    h.b.on('damaged', c => {
      if (c.target === token && c.dmg?.tags?.includes('monstr:prostsBleed')) drained += c.amount;
    });
    const healed = [];
    h.b.on('heal', c => {
      if (c.source === h.unit(1) && c.amount > 0 && !c.opts?.regen) healed.push(c.target.id);
    });
    h.run(6);
    assert.ok(drained > 0);
    assert.ok(healed.includes(token.id) && healed.includes(ally.id));
    const rings = h.events.filter(e => e[0] === 'fx' && e[1] === 'monstrHeal');
    assert.deepEqual(rings.map(e => e[4].target), healed);
    assert.ok(rings.every(e => e[4].source === h.unit(1).id));
    assert.ok(rings.every(e => e[4].dur > 0));
    const hits = () => h.events.filter(e => e[0] === 'dmg' && e[1] === token.id);
    assert.equal(hits().length, 0);
    h.b.dealDamage({ source: null, target: token, amount: 20, type: 'true' });
    h.step();
    assert.equal(hits().length, 1);
    assert.deepEqual(h.b.errors, []);
  });
}

for (const skin of [undefined, 'char_4179_monstr@boc#11']) {
  test('Mon3tr S3 carries appearance and origin through spawn, reconnect and return ' + (skin || 'base'), () => {
    const h = makeBattle({
      autoFinish: false, recordEvents: true, flags: { dpInit: 99, dpMax: 999 },
      units: [
        { uid: 1, chessId: 'chess_char_5_20_b', row: 10, col: 4, skin },
        { uid: 2, kind: 'token', tokenId: 'token_10050_monstr_prosts', ownerUid: 1, row: 10, col: 5 },
      ],
    });
    h.step();
    const u = h.unit(1), token = h.unit(2);
    assert.equal(unitInfo(token).skin, skin);
    assert.equal(unitInfo(token).form, undefined);
    u.skill.activate('test', { free: true });
    h.step();
    const marker = u.mem.mHome.marker;
    const spawn = h.events.find(e => e[0] === 'spawn' && e[1].id === marker.id)[1];
    for (const info of [spawn, unitInfo(marker)]) {
      assert.equal(info.form, 'monstrLandmark');
      assert.equal(info.skin, skin);
      assert.deepEqual([info.x, info.y], [4, 10]);
    }
    assert.equal(u.x, 5);
    u.skill.end('test');
    h.step();
    assert.equal(u.x, 4);
    assert.equal(marker.alive, false);
    assert.deepEqual(h.b.errors, []);
  });
}
