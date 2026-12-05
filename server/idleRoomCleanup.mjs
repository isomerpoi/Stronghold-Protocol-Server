// Waiting-room AFK policy. Never touches a room with a running Match.
// No new timer: piggybacks on the existing four-second lobby heartbeat.
export const IDLE_POLICY = Object.freeze({ idleMs: 600_000, warningMs: 60_000, sweepMs: 10_000 });
const INSTALL = Symbol.for('stronghold.waiting-room-idle.v1');
const ACTIVE_TYPES = new Set([
  'room.create', 'room.join', 'room.ready', 'room.chat', 'room.start',
  'room.setDifficulty', 'room.setRandom', 'room.setAiPicksLast', 'room.setPrivate',
  'room.setMaxSeats', 'room.addBot', 'room.removeBot', 'room.kick',
  'room.rerollSetup', 'room.cancelReroll', 'room.setPlugins', 'room.setMode',
  'room.consent', 'match.queue', 'match.cancel',
]);
const humans = room => (room.seats || []).filter(s => s && !s.isBot && !s.left);

export function installIdleRoomCleanup(Lobby, { sendSession, policy = IDLE_POLICY } = {}) {
  const p = Lobby.prototype;
  if (Object.hasOwn(p, INSTALL)) return p[INSTALL];
  if (typeof sendSession !== 'function') throw Error('sendSession required');
  for (const key of ['handleMessage', 'broadcastLobbyStats', 'shutdown']) {
    if (typeof p[key] !== 'function') throw Error('Missing Lobby.' + key);
  }
  const config = { ...IDLE_POLICY, ...policy };
  if (!(config.idleMs > config.warningMs && config.warningMs > 0 && config.sweepMs > 0)) throw Error('Invalid AFK intervals');
  const states = new WeakMap(), instances = new Set();
  const original = { handleMessage: p.handleMessage, broadcastLobbyStats: p.broadcastLobbyStats, shutdown: p.shutdown };
  function state(lobby) {
    let s = states.get(lobby);
    if (!s) { s = { rooms: new WeakMap(), lastSweep: -Infinity, sweeping: false, inIntent: 0, warned: 0, removed: 0, closed: 0 }; states.set(lobby, s); instances.add(lobby); }
    return s;
  }
  function records(lobby, room, at) {
    const s = state(lobby);
    let map = s.rooms.get(room);
    if (!map) { map = new Map(); s.rooms.set(room, map); }
    const seats = humans(room), ids = new Set(seats.map(seat => seat.playerId));
    for (const id of map.keys()) if (!ids.has(id)) map.delete(id);
    // Existing rooms get a full grace period on first observation after install/restart.
    for (const seat of seats) if (!map.has(seat.playerId)) map.set(seat.playerId, { at, warnedAt: null });
    return map;
  }
  function touch(lobby, session, msg, result) {
    if (result?.ok !== true || !ACTIVE_TYPES.has(msg?.t)) return;
    const room = lobby.rooms.get(session?.roomCode);
    if (!room || room.disposed || room.match || !humans(room).some(s => s.playerId === session.playerId)) return;
    records(lobby, room, lobby.now()).set(session.playerId, { at: lobby.now(), warnedAt: null });
  }
  function roomNotice(lobby, room, text, at) {
    room.chatSequence = (room.chatSequence || 0) + 1;
    const message = { t: 'room.chat', code: room.code, id: room.chatSequence,
      playerId: 'system-idle-cleanup', name: '系统', seat: -1, isSpectator: false, text, time: at };
    (room.chatMessages ||= []).push(message);
    if (room.chatMessages.length > 80) room.chatMessages.splice(0, room.chatMessages.length - 80);
    lobby.broadcastRoom(room, message);
  }
  function sweep(lobby) {
    const s = state(lobby), at = lobby.now();
    if (s.sweeping || s.inIntent > 0 || at - s.lastSweep < config.sweepMs) return;
    s.lastSweep = at; s.sweeping = true;
    try {
      for (const room of [...lobby.rooms.values()]) {
        if (room.disposed) continue;
        // Draft, prep, combat, spectator simulation, hosted/plugin operations are all protected.
        if (room.match || room.matchCtx?.live || room.queue?.pending > 0) { s.rooms.delete(room); continue; }
        const map = records(lobby, room, at);
        for (const seat of humans(room)) {
          if (room.disposed || room.match || room.matchCtx?.live || room.queue?.pending > 0 || lobby.rooms.get(room.code) !== room) break;
          const r = map.get(seat.playerId), elapsed = at - r.at;
          if (elapsed < config.idleMs - config.warningMs) continue;
          const session = lobby.registry.byId(seat.playerId);
          if (r.warnedAt == null) {
            // Always leave a full warning minute, even after an event-loop stall.
            r.warnedAt = at; s.warned++;
            const text = `未开局房间中，${seat.name || '玩家'}已长时间无操作，1 分钟后将自动离开；点击准备、修改房间设置或发送聊天即可继续保留席位。`;
            roomNotice(lobby, room, text, at);
            if (session?.roomCode === room.code) sendSession(session, { t: 'room.idleWarning', seconds: Math.ceil(config.warningMs / 1000), text });
            continue;
          }
          if (elapsed < config.idleMs || at - r.warnedAt < config.warningMs) continue;
          const oldHost = room.hostId;
          // Use the existing leave path: voice, queue, host migration, room list and session are detached together.
          lobby.removeMember(room, seat.playerId);
          map.delete(seat.playerId); s.removed++;
          const reason = '未开局房间长时间无操作，已自动离开';
          if (session && !session.roomCode) {
            if (session.connected) sendSession(session, { t: 'room.closed', reason });
            else session.notice = reason;
          }
          lobby.log?.info?.(`[idle-room] ${room.code} removed idle seat; host=${oldHost === seat.playerId}`);
          if (room.disposed) { s.closed++; break; }
          if (oldHost === seat.playerId) roomNotice(lobby, room, '原房主因长时间无操作已自动离开，房主已移交给房间中的其他玩家。', at);
        }
      }
    } catch (err) { lobby.log?.error?.('[idle-room] sweep failed', err); }
    finally { s.sweeping = false; }
  }
  function handleMessage(session, msg, ...args) {
    // Some room actions publish stats synchronously before returning OK. Do not expire
    // the acting player inside that nested broadcast, before their action is recorded.
    const s = state(this);
    let result;
    s.inIntent++;
    try { result = original.handleMessage.call(this, session, msg, ...args); }
    finally { s.inIntent--; }
    if (result && typeof result.then === 'function') return result.then(value => { touch(this, session, msg, value); return value; });
    touch(this, session, msg, result);
    return result;
  }
  function broadcastLobbyStats(...args) { sweep(this); return original.broadcastLobbyStats.apply(this, args); }
  function shutdown(...args) { instances.delete(this); states.delete(this); return original.shutdown.apply(this, args); }
  const wrappers = { handleMessage, broadcastLobbyStats, shutdown };
  const api = {
    policy: Object.freeze(config),
    snapshot() {
      return [...instances].map(lobby => {
        const s = state(lobby); let waitingRooms = 0, protectedMatches = 0, trackedSeats = 0;
        for (const r of lobby.rooms.values()) {
          if (r.match || r.matchCtx?.live) protectedMatches++;
          else if (!r.disposed) { waitingRooms++; trackedSeats += s.rooms.get(r)?.size || 0; }
        }
        return { waitingRooms, protectedMatches, trackedSeats, warned: s.warned, removed: s.removed, closed: s.closed };
      });
    },
    uninstall() {
      for (const key of Object.keys(original)) if (p[key] === wrappers[key]) p[key] = original[key];
      instances.clear(); delete p[INSTALL];
    },
  };
  Object.assign(p, wrappers);
  Object.defineProperty(p, INSTALL, { value: api, configurable: true });
  return api;
}
