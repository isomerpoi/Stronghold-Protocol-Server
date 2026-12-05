// A second crisis leader brings routes from its own wave, not the first leader's template.
import { compileRoute } from '../ai.js';
import { normalizeRoute } from '../simdata.js';
const sig = (legs) => legs.map(l => `${l.t}:${l.r ?? ''},${l.c ?? ''},${l.time ?? ''}`).join('|');
export function importedPatrolRoute(b, e) {
  if (!e.route?.legs || !(e.isBoss || e.tag === 'boss' || e.tag === 'part')) return null;
  const actual = sig(e.route.legs);
  for (const id of b.data.waveIds?.() || []) {
    const wave = b.data.getWave(id);
    if (!wave?.spawns?.some(s => (s.key ?? s.enemyKey) === e.defId)) continue;
    for (const raw of [...(wave.routes || []), ...(wave.extraRoutes || [])]) {
      if (!raw?.steps?.some(s => s?.t === 'patrol')) continue;
      try { if (sig(compileRoute((b.adaptRoute ?? ((x) => x))(normalizeRoute(raw)), b.rect)) === actual) return raw; } catch { /* unrelated route */ }
    }
  }
  return null;
}
export function patrolLoop() {
  return { tick(b, e) {
    const r = e.route;
    if (r?.legs?.length >= 2 && r.legIdx >= r.legs.length - 1) {
      r.legIdx = 0; r.pts = null; r.waitLeft = null;
    }
  } };
}
