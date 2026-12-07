// Reuse the two crystal mesh passes from the reconstruction's native prefab.
// Its authored Y pivot of 27 would put a 0.096-tile shard 2.592 tiles away.
export const IDLE = 'token_monstr_prosts_idle';
export const ORBIT = 'monstr_heal_crystals';
const TAU = 2 * Math.PI;
const crystal = (d, n) => {
  const mat = d.materials?.[n.particleSystemRenderer?.materials?.[0]];
  return n.particleSystem && /^token_monstr_prosts_0[12]_(crystal|flow)$/.test(mat?.name);
};

export function monstrPrefab(key, desc) {
  if (!desc || (key !== IDLE && key !== ORBIT)) return desc;
  if (key === IDLE) {
    // Keep the reconstruction's body, floor and smoke. Do not mutate the cached source.
    return { ...desc, nodes: desc.nodes.map(n => crystal(desc, n) ? { ...n, particleSystem: null, particleSystemRenderer: null } : n) };
  }
  const root = { id: 0, name: ORBIT, parent: null, children: [] };
  const nodes = [root];
  for (const n of desc.nodes) {
    if (!crystal(desc, n)) continue;
    // The source pairs a numbered crystal and its glow at each of eight angles.
    const angle = (parseInt(n.name, 10) - 1) * TAU / 8;
    if (!Number.isFinite(angle)) continue;
    const id = nodes.length;
    root.children.push(id);
    nodes.push({
      id, name: n.name, parent: 0, children: [],
      pos: [0.40 * Math.cos(angle), 0.40 * Math.sin(angle), 0.05 * Math.sin(2 * angle)],
      rot: n.rot,
      particleSystem: {
        // Keep a single mesh alive across refreshes. The recipient timer below owns its end.
        // Re-emitting on a short loop can miss a burst when the previous particle is still alive.
        ...n.particleSystem, moveWithTransform: 0, prewarm: false, looping: false, lengthInSec: 1,
        InitialModule: { ...n.particleSystem.InitialModule, startLifetime: 3600, maxNumParticles: 1 },
        EmissionModule: { rateOverTime: 0, m_BurstCount: 1,
          m_Bursts: [{ time: 0, countCurve: 1, cycleCount: 1, repeatInterval: 0.01, probability: 1 }] },
        ColorModule: null,
      },
      particleSystemRenderer: { ...n.particleSystemRenderer, m_Pivot: [0, 0, 0] },
    });
  }
  return nodes.length > 1 ? { ...desc, key, root: 0, nodes, clips: [], refs: [], stats: { looping: true } } : null;
}

// One ring per recipient. Renew on a chain bounce without stacking or restarting the orbit.
export class MonstrRings {
  constructor() { this.targets = new Map(); }

  heal(w, id, duration) {
    const v = w.view(id);
    if (!w.ofx.active || !v || v.destroyed || v.alive === false) return;
    const until = w.ofx.time + duration;
    const prev = this.targets.get(id);
    if (prev?.v === v && prev.handle.alive) {
      prev.until = Math.max(prev.until, until);
      return;
    }
    this.release(id);
    const place = { pos: [0, 0, 0], rootRot: [0, 0, 0, 1] };
    position(place, w.pose(v), w.ofx.time);
    const handle = w.ofx.spawn(ORBIT, place, { owner: v, loop: true });
    if (handle) this.targets.set(id, { v, handle, until, place });
  }

  sync(w) {
    const now = w.ofx.time;
    for (const [id, r] of this.targets) {
      if (!w.ofx.active || !r.handle.alive || now >= r.until || r.v.destroyed ||
          r.v.alive === false || w.view(id) !== r.v) {
        this.release(id);
        continue;
      }
      position(r.place, w.pose(r.v), now);
      r.handle.place(r.place);
    }
  }

  release(id) {
    this.targets.get(id)?.handle.kill();
    this.targets.delete(id);
  }

  clear() {
    for (const id of this.targets.keys()) this.release(id);
  }
}

function position(place, pose, time) {
  // Same Unity board coordinates as mounts.unitPoint. Negative Z is height above the tile.
  place.pos[0] = pose.x - 10;
  place.pos[1] = pose.y - 9;
  place.pos[2] = -(pose.z || 0) - 0.42;
  const half = time * Math.PI / 2;
  place.rootRot[2] = Math.sin(half);
  place.rootRot[3] = Math.cos(half);
}
