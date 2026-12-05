import { net } from '/js/net.js';

export const hasRunningMatch = s => !!s?.session?.entered && !!s.room?.inMatch;
export const hasBundledAssets = () => false;
export function installEntryPreload({ store, engine }) {
  engine.require(true);engine.bindNetwork(net);
  store.patch('session', { preloadRequired: true, preloadReady: false });
  let admittedOnce = false;
  const sync = () => {
    const admitted = engine.entryReady;
    const preloadReady = admitted;
    if (preloadReady) admittedOnce = true;
    const preloadRetained = admittedOnce && engine.workerReady &&
      !!(engine.onlineMode || engine.cachedProfiles.full) && !engine.lastError;
    const session = store.get().session;
    if (session.preloadReady !== preloadReady || session.preloadRetained !== preloadRetained ||
        session.preloadAdmissionReady !== admitted) {
      store.patch('session', { preloadReady, preloadRetained, preloadAdmissionReady: admitted });
    }
  };
  const off = engine.subscribe(sync);
  void engine.checkEntry();
  return off;
}
