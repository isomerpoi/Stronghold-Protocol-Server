import './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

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
    assert.ok(rings.every(e => e[4].dur > 0));
    const hits = () => h.events.filter(e => e[0] === 'dmg' && e[1] === token.id);
    assert.equal(hits().length, 0);
    h.b.dealDamage({ source: null, target: token, amount: 20, type: 'true' });
    h.step();
    assert.equal(hits().length, 1);
    assert.deepEqual(h.b.errors, []);
  });
}
