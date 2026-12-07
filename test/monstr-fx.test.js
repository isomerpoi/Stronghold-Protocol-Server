import test from 'node:test';
import assert from 'node:assert/strict';
import { IDLE, ORBIT, monstrPrefab, MonstrRings } from '../public/js/monstrHeal.js';

test('only the paired crystal passes move from idle to a compact recipient orbit', () => {
  const nodes = [{ name: 'root' }, { name: 'smoke', particleSystem: {} }];
  for (let i = 1; i <= 8; i++) for (const mat of [0, 1]) {
    nodes.push({ name: mat ? i + ' (1)' : String(i), particleSystem: {},
      particleSystemRenderer: { materials: [mat], m_Pivot: [0, 27, 0] } });
  }
  const desc = { nodes, materials: [{ name: IDLE.replace('idle', '01_crystal') },
    { name: IDLE.replace('idle', '02_flow') }] };
  const idle = monstrPrefab(IDLE, desc);
  assert.equal(idle.nodes.filter(n => n.particleSystem).length, 1);
  assert.equal(idle.nodes[1].name, 'smoke');
  const ring = monstrPrefab(ORBIT, desc);
  assert.equal(ring.nodes.length, 17);
  for (const n of ring.nodes.slice(1)) {
    assert.deepEqual(n.particleSystemRenderer.m_Pivot, [0, 0, 0]);
    assert.ok(Math.abs(Math.hypot(...n.pos.slice(0, 2)) - 0.4) < 1e-6);
  }
  assert.deepEqual(nodes[2].particleSystemRenderer.m_Pivot, [0, 27, 0]);
  assert.equal(monstrPrefab('other', desc), desc);
});

test('renewal reuses a ring, follows its own target and expires on battle time or retreat', () => {
  const views = [{ x: 10, y: 9, z: 0 }, { x: 11, y: 9, z: 0 }];
  const spawned = [];
  const w = { view: id => views[id], pose: v => v, ofx: { time: 0, active: true,
    spawn(key, place) {
      assert.equal(key, ORBIT);
      const h = { alive: true, at: place, place(p) { this.at = p; }, kill() { this.alive = false; } };
      spawned.push(h);
      return h;
    },
  } };
  const rings = new MonstrRings();
  rings.heal(w, 0, 2);
  rings.heal(w, 1, 2);
  w.ofx.time = 1;
  rings.heal(w, 0, 2);
  views[0].x += 3;
  views[1].alive = false;
  rings.sync(w);
  assert.equal(spawned.length, 2);
  assert.deepEqual(spawned[0].at.pos, [3, 0, -0.42]);
  assert.ok(spawned[0].at.rootRot[2] > 0.99);
  assert.equal(spawned[1].alive, false);
  w.ofx.time = 2.5;
  rings.sync(w);
  assert.ok(spawned[0].alive);
  w.ofx.time = 3;
  rings.sync(w);
  assert.equal(spawned[0].alive, false);
});
