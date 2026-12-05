import { applyPatch } from '/js/stateDeltaCodec.js';

const streams = new Set(['m.public', 'm.private']);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const clone = value => JSON.parse(JSON.stringify(value));

// Transport-only reconstruction: listeners always receive the original full
// messages. Baselines never share objects with the store or skin restoration.
export function createStateDeltaDecoder({ send, now = Date.now } = {}) {
  const state = new Map();
  const retryAt = new Map();
  let roomKey = null;
  function reset() { state.clear(); retryAt.clear(); roomKey = null; }
  function recover(type) {
    state.delete(type);
    const stamp = now();
    if (stamp < (retryAt.get(type) ?? -Infinity)) return;
    retryAt.set(type, stamp + 1000);
    try { send?.({ t: 'transport.resync', stream: type }); } catch { /* Next full anchor also recovers. */ }
  }
  function decode(message) {
    if (message.t === 'welcome' || message.t === 'room.closed') reset();
    if (message.t === 'room.state') {
      const room = own(message, 'room') ? message.room : message;
      const invalidRoom = !room || typeof room !== 'object' || Array.isArray(room);
      const next = invalidRoom ? null : JSON.stringify([room.code ?? null, !!room.inMatch]);
      if (invalidRoom || next !== roomKey) state.clear();
      roomKey = next;
    }
    if (!streams.has(message.t)) return message;
    const type = message.t;
    if (!own(message, '_stateDelta')) {
      // Old relays and emergency bypass send the original complete frames.
      state.delete(type);
      return message;
    }
    try {
      const meta = message._stateDelta;
      if (!meta || meta.v !== 1 || !Number.isSafeInteger(meta.seq) || meta.seq < 1 || typeof meta.full !== 'boolean') throw Error('delta envelope');
      let full;
      if (meta.full) {
        if (meta.base !== 0 || own(meta, 'patch')) throw Error('full envelope');
        if (meta.seq <= (state.get(type)?.seq ?? 0)) throw Error('stale full state');
        full = { ...message };
        delete full._stateDelta;
      } else {
        const previous = state.get(type);
        if (!previous || !Number.isSafeInteger(meta.base) || meta.base !== previous.seq || meta.seq !== meta.base + 1) throw Error('missing baseline');
        full = applyPatch(previous.message, meta.patch);
      }
      if (!full || Array.isArray(full) || full.t !== type || own(full, '_stateDelta')) throw Error('delta state type');
      state.set(type, { seq: meta.seq, message: clone(full) });
      return full;
    } catch {
      // Never publish an incomplete view or turn a transport problem into an
      // authoritative battle result. Recovery is bounded per state stream.
      recover(type);
      return null;
    }
  }
  return { decode, reset };
}
