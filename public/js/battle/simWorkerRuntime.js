// Self-contained Worker runtime supporting both modded plugin content sets and official/vanilla battles.
import { InPageSimHost } from '/js/battle/simHost.js';
import { trackCombat } from '/js/battle/metrics.js';
import { unitDamageStats } from '/js/battle/damageStats.js';

export function createSimWorker({ loadSim, prepareScripts = browserScripts } = {}) {
  const host = new InPageSimHost(loadSim ? { loadSim } : {});
  let loaded = false;
  let loadingStarted = false;
  let installScripts = null;
  let combat = null;
  const stopCombat = () => { try { combat?.stop?.(); } catch { /* the battle is gone */ } combat = null; };
  const packet = (step = null) => {
    const b = host.battle;
    const pids = (host.spec.players || []).map(p => p.playerId);
    return {
      snap: b.snapshot(), ev: b.drainEvents() || [], ticks: step?.ticks || 0, slices: step?.slices || [],
      state: { time: b.time, tickCount: b.tickCount, finished: b.finished, killed: b.killed, total: b.total,
        leakedCount: b.leakedCount, flags: b.flags,
        enemies: Array(b.enemies?.length || 0).fill(null),
        allyUnits: (b.allyUnits || []).map(u => ({
          id: u.id, uid: u.uid, kind: u.kind, defId: u.defId, ownerId: u.ownerId, name: u.name,
          stats: u.stats ? { dmg: u.stats.dmg, heal: u.stats.heal, taken: u.stats.taken } : null,
        })),
        sharedBoss: b.sharedBoss ? { cum: b.sharedBoss.cum, byPlayer: { ...b.sharedBoss.byPlayer } } : null },
      meta: b.fieldMeta(), players: Object.fromEntries(pids.map(id => [id, { bonds: b.getPlayer(id)?.bonds }])),
      ops: Object.fromEntries(pids.map(id => [id, host.ownerOps(id)])), meter: { lp: host.meter.lp },
      progress: host.progress(), left: host.spec.kind === 'unite' ? host.uniteLeft() : null,
      ...(combat ? { combat: combat() } : {}),
      result: b.finished ? host.compactResult({ bossLike: ['boss', 'hidden'].includes(host.spec.kind), battleId: host.spec.battleId }) : null,
    };
  };
  return async (method, args = []) => {
    if (method === 'load') {
      if (loadingStarted) throw new Error('one content set per simulation worker');
      loadingStarted = true;
      const content = args[0];
      if (!content?.data || (!content.cs && !content.official)) throw new Error('missing content data');
      const install = content.scripts?.length ? await prepareScripts(content) : null;
      await host.load(content.cs || null, { ...content, deferScripts: true });
      installScripts = install;
      loaded = !install;
      return { install: !!install };
    }
    if (method === 'install') {
      if (!installScripts || loaded) throw new Error('no pending script installation');
      await installScripts();
      installScripts = null;
      loaded = true;
      return true;
    }
    if (!loaded) throw new Error('simulation not loaded');
    switch (method) {
      case 'start': stopCombat(); host.start(args[0]); if (args[1]?.combatMetrics === true) combat = trackCombat(host.battle); return packet();
      case 'step': {
        if (!Number.isInteger(args[0]) || args[0] < 0 || args[0] > 600) throw new Error('invalid step count');
        return packet(host.step(args[0], args[1] || {}));
      }
      case 'unitStats': {
        const st = host.unitStats(args[0]);
        if (!st) return null;
        const u = host.battle?.unitById?.(args[0]);
        return u ? { ...st, ...unitDamageStats(u, host.battle.time) } : st;
      }
      case 'ownerOps': return host.ownerOps(args[0]);
      case 'syncPool': host.syncPool(...args); return true;
      case 'forceEnd': host.forceEnd(args[0]); return packet();
      case 'stop': stopCombat(); host.stop(); return true;
      default: throw new Error('unknown simulation command');
    }
  };
}

async function browserScripts(content) {
  return prepareScriptRuntime(content);
}

export async function prepareScriptRuntime(content, { loadSES = () => import('/vendor/ses.umd.js'),
  loadMath = () => import('/sim/detmath.js'), loadParser = () => import('/vendor/acorn.mjs'), sdkUrl, extensionsUrl } = {}) {
  const { verifyScripts, scriptExecution, loadScripts } = await import('/client-shared/plugins/scriptLoad.js');
  verifyScripts(content.scripts, content.hashInput);
  const opts = { hashInput: content.hashInput, cs: content.cs, nativeVerified: content.nativeVerified, sdkUrl, extensionsUrl };
  if (scriptExecution(content.scripts) !== 'sandbox') return () => loadScripts(content.scripts, opts);
  const sandbox = await import('/client-shared/plugins/sandbox.js');
  await sandbox.initializeSandbox({ loadSES, loadMath });
  const { parse } = await loadParser();
  return () => sandbox.installSandboxScripts(content.scripts, { ...opts, parse });
}
