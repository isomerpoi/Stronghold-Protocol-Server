// Runtime adapter for processes that already cached the old guarantee module.
// Fresh processes read the corrected original module directly.
import { guaranteeWave } from './crisis-enemy-guarantee-20261026.mjs?slotfix=20261026';
import { Match } from './match-twenty-20261023/Match.js';
const KEY = Symbol.for('sp.crisis-enemy-slotfix-20261026');

function attach(match) {
  if (!match?.crisis || Object.hasOwn(match, KEY)) return false;
  const descriptor = Object.getOwnPropertyDescriptor(match, 'wave');
  if (!descriptor?.get || !descriptor?.set || !descriptor.configurable) return false;
  let wave = match.wave;
  // Preserve the in-flight wave exactly. Only the next wave assignment uses
  // the corrected allocation; no combat/settlement is restarted or re-run.
  Object.defineProperty(match, 'wave', { configurable: true, enumerable: true,
    get() { return wave; }, set(value) { wave = guaranteeWave(this, value); } });
  Object.defineProperty(match, KEY, { value: true });
  return true;
}

export function installEnemySlotFix(lobby) {
  if (!Match.prototype[KEY]) {
    const startRound = Match.prototype._startRoundAfterOffers;
    Match.prototype._startRoundAfterOffers = function (...args) {
      attach(this);
      return startRound.apply(this, args);
    };
    Object.defineProperty(Match.prototype, KEY, { value: { startRound } });
  }
  let attached = 0;
  const stalled = [];
  for (const room of lobby.rooms.values()) {
    const match = room.match;
    if (!match || match.ended || match.disposed) continue;
    if (attach(match)) attached++;
    if (match.phase === 'ROUND_START' && !match._phaseTimer && (match.errors || []).some(e => e.message?.startsWith('No replacement slot for crisis enemy:'))) {
      stalled.push({ code: room.code, round: match.round });
    }
  }
  return { attached, stalled, installed: true };
}
