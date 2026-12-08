import { RAW } from './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { give, legalTileFor, makeMatch } from './harness.js';
import { boardOrder } from '../../server/match/board.js';

const highmore = 'chess_char_3_04_a';
const price = u => 'garrison:sellPriceDelta:' + u.uid;

function prep(t) {
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 2, seed: 1208, data: RAW, fake: true }).start();
  const m = h.m;
  t.after(() => m.dispose());
  h.toPrep(1);
  const ps = h.ps('p_0');
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps.bandId = 'band_prepfin';
  ps.bandSkill.instruction = null;
  const place = () => give(m, ps, highmore, 'board', legalTileFor(m, ps, highmore));
  const mark = piece => assert.equal(m.bandSkill(ps, { uid: piece.uid }).ok, true);
  return { m, ps, place, mark };
}

test('强制休整紧跟本人特质，在下一名干员结算前完成，且不在收尾再补一次', t => {
  const { m, ps, place, mark } = prep(t);
  place();
  place();
  const [first, second] = boardOrder(ps.board).map(l => l.piece);
  const writes = [];
  ps.counters = new Proxy(ps.counters, {
    set(obj, k, v) {
      if ([price(first), price(second)].includes(k)) writes.push(k);
      return Reflect.set(obj, k, v);
    },
  });
  mark(first);
  assert.deepEqual(writes, []);
  m.endPrep();
  assert.deepEqual(writes, [price(first), price(first), price(second)]);
  assert.equal(ps.counters[price(first)], 2);
  assert.deepEqual(ps.bandSkill.pending.prepFin, []);
});

test('移回整备区后不满足在场条件，不单独触发，也不传给同名干员', t => {
  const { m, ps, place, mark } = prep(t);
  const first = place();
  mark(first);
  ps.board.clear();
  ps.hand[0] = first;
  const other = place();
  m.endPrep();
  assert.equal(ps.counters[price(first)] ?? 0, 0);
  assert.equal(ps.counters[price(other)], 1);
});

test('合成后跟随精锐，保留特质上限', t => {
  const { m, ps, place, mark } = prep(t);
  const first = place();
  mark(first);
  give(m, ps, highmore);
  ps.acquireChess(highmore, { allowBanned: true });
  const elite = ps.find(first.mergedInto)?.piece;
  assert.ok(elite);
  const g = ps.gd.garrison(ps.gd.chess(elite.id).garrisonIds[0]);
  // 一次只到上限前一层，第二次才会触顶。
  ps.counters[price(elite)] = g.bb.max - g.bb.count - 1;
  m.endPrep();
  assert.equal(ps.counters[price(elite)], g.bb.max);
});
