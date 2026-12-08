import test from 'node:test';
import assert from 'node:assert/strict';
import { PROSTS, isBoc, prostsEntry, drawProsts, MonstrRings, crystalFrame, legacyCaster, legacyProsts } from '../public/js/monstrView.js';

test('spin cycles skip the transparent tail of both sheets', () => {
  for (const [blue, period, count] of [[false, 1, 39], [true, 2, 60]]) {
    const frames = Array.from({ length: 240 }, (_, i) => crystalFrame(blue, i * period / 240));
    assert.deepEqual([...new Set(frames)], Array.from({ length: count }, (_, i) => i));
    assert.equal(crystalFrame(blue, period), 0);
  }
});

const skin = 'char_4179_monstr@boc#11';
class Container {
  constructor() {
    this.children = [];
    this.position = { set: (x, y) => Object.assign(this, { x, y }) };
    this.scale = { set: s => { this.s = s; } };
    this.anchor = { set() {} };
  }
  getChildIndex(c) { return this.children.indexOf(c); }
  addChildAt(c, i) {
    if (c.parent) c.parent.children.splice(c.parent.getChildIndex(c), 1);
    c.parent = this;
    this.children.splice(i, 0, c);
  }
  addChild(c) { this.addChildAt(c, this.children.length); }
  destroy() {
    this.destroyed = true;
    this.parent.children.splice(this.parent.getChildIndex(this), 1);
  }
}
const P = { Container, Sprite: Container, Texture: { from: c => c } };
function view(info) {
  const v = { P, info, root: new Container(), body: new Container(), hud: {}, shadow: {}, screen: { s: 100 } };
  v.root.addChild(v.body);
  return v;
}
function canvas(t) {
  const ctx = new Proxy({}, { get: () => () => ctx });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
}

test('chain follows the caster skin, passes behind the torso, refreshes once and clears on expiry or replacement', t => {
  canvas(t);
  const views = [view({ skin }), view({}), view({})];
  const w = { ofx: { time: 0, active: true }, view: id => views[id] };
  const rings = new MonstrRings();
  rings.heal(w, 1, 2, 0);
  const v = views[1], first = rings.targets.get(1);
  assert.equal(first.blue, true);
  w.ofx.time = 1;
  rings.heal(w, 1, 2, 0);
  assert.equal(rings.targets.get(1), first);
  v.screen.s = 57;
  for (let i = 0; i < 100; i++) {
    w.ofx.time = 1 + i / 60;
    rings.sync(w);
    const [back, body, front] = v.root.children;
    assert.equal(body, v.body);
    assert.equal(front.s, 57);
    assert.ok(back.children.length && front.children.length);
    const shards = [...back.children, ...front.children];
    assert.equal(shards.length, 6);
    assert.ok(shards.every(p => Math.abs(p.x) <= .47 && p.y < -.4 && p.y > -.84));
  }
  rings.heal(w, 1, 1, 2);
  assert.equal(rings.targets.get(1).blue, false);
  assert.equal(v.root.children.length, 3);
  w.ofx.time = 4;
  rings.sync(w);
  assert.deepEqual(v.root.children, [v.body]);
  rings.heal(w, 1, 2, 0);
  views[1] = view({});
  rings.sync(w);
  assert.equal(v.root.children.length, 1);
  assert.equal(rings.targets.size, 0);
});

test('normal reconstruction uses Spine, return point hides body and HUD for both appearances', t => {
  canvas(t);
  assert.equal(isBoc(skin), true);
  const base = {};
  assert.equal(prostsEntry({}, base), base);
  assert.match(prostsEntry({ skin }, base).skel, /skin\.skel$/);
  for (const look of [null, skin]) {
    const v = view({ defId: PROSTS, skin: look, form: 'monstrLandmark' });
    assert.equal(prostsEntry(v.info, base), null);
    drawProsts(v, 0);
    const y = v.prostsArt.top.y;
    drawProsts(v, .4);
    assert.notEqual(y, v.prostsArt.top.y);
    assert.equal(v.body.visible, false);
    assert.equal(v.hud.visible, false);
    assert.equal(v.prostsArt.idle, null);
    v.alive = false;
    drawProsts(v, .5);
    assert.equal(v.prostsArt.fg.visible, false);
  }
});

test('older snapshots distinguish a placed token from the S3 landmark, including allied seats', () => {
  const infos = new Map([[1, { id: 1, spine: 'char_4179_monstr', ownerId: 'a' }],
    [2, { id: 2, spine: 'char_4179_monstr', ownerId: 'b', skin }], [3, { ownerId: 'b' }]]);
  assert.equal(legacyCaster(infos, 3), 2);
  for (const [uid, prep, marker] of [[41, false, false], [null, true, false], [null, false, true]]) {
    const info = { defId: PROSTS, ownerId: 'b', skillIndex: 2, uid };
    legacyProsts(info, infos, prep);
    assert.equal(info.skin, skin);
    assert.equal(info.form === 'monstrLandmark', marker);
  }
});

test('teleport-only battles draw one visual, clear on return and defer to a real marker', t => {
  canvas(t);
  const rings = new MonstrRings();
  const v = view({ spine: 'char_4179_monstr', skillIndex: 2, ownerId: 'a' });
  Object.assign(v, { id: 7, alive: true, statuses: new Set(['skill']), ctx: {
    layers: { units: new Container() }, heightAt: () => 1,
    cam: () => ({ project: (x,y,z,p) => Object.assign(p, { x, y: y-z, s: 80 }), depthOf: () => 0 }),
  } });
  const w = { view: () => v, ofx: { time: 1 } };
  const move = { fromX: 4, fromY: 10 };
  rings.teleport(v, move, new Map());
  rings.sync(w);
  assert.equal(v.ctx.layers.units.children.length, 1);
  assert.equal(rings.returns.get(7).root.y, 9);
  v.statuses.clear();
  rings.sync(w);
  assert.equal(v.ctx.layers.units.children.length, 0);
  v.statuses.add('skill');
  rings.teleport(v, move, new Map([[8, { form: 'monstrLandmark', ownerId: 'a', x: 4, y: 10 }]]));
  assert.equal(rings.returns.size, 0);
});
