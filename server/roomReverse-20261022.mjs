import { Lobby, Room } from './lobby.js';
import { C2S } from '../shared/protocol.js';
import { ERR } from '../shared/constants.js';
import { gzipSync, gunzipSync, brotliCompressSync, brotliDecompressSync } from 'node:zlib';

const INSTALLED = Symbol.for('sp.room-reverse-20261022');
export function setAllowReverse(session, { on } = {}) {
  const room = this.roomOf(session);
  if (!room) return { error: ERR.NOT_IN_ROOM };
  if (room.hostId !== session.playerId || !room.seatOf(session.playerId) || room.spectatorOf(session.playerId)) return { error: ERR.NOT_HOST };
  if (room.mode !== 'coop') return { error: ERR.BAD_TARGET };
  if (room.match) return { error: ERR.ROOM_STARTED };
  if (typeof on !== 'boolean') return { error: ERR.BAD_MSG };
  if ((room.allowReverse === true) === on) return { ok: true };
  if (room.matching) this.matchmaker.cancelRoomQueue(room);
  room.allowReverse = on;
  this.dropReplay(room, session.playerId);
  for (const seat of room.seats) if (seat && !seat.isBot && seat.playerId !== room.hostId) seat.ready = false;
  this.broadcastState(room);
  this.broadcastLobbyStats();
  return { ok: true };
}

export function installRoomReverse({ lobbyPrototype = Lobby.prototype, roomPrototypes = [Room.prototype], schemas = [C2S] } = {}) {
  const changes = [];
  if (!Object.hasOwn(lobbyPrototype, INSTALLED)) {
    const original = Object.fromEntries(['handleMessage', 'getLobbyStats'].map(k => [k, Object.getOwnPropertyDescriptor(lobbyPrototype, k)]));
    const handle = lobbyPrototype.handleMessage, stats = lobbyPrototype.getLobbyStats;
    Object.defineProperty(lobbyPrototype, 'handleMessage', { configurable: true, writable: true, value: function(session, msg, ...rest) {
      return msg.t === 'room.setAllowReverse' ? setAllowReverse.call(this, session, msg) : handle.call(this, session, msg, ...rest);
    } });
    Object.defineProperty(lobbyPrototype, 'getLobbyStats', { configurable: true, writable: true, value: function(...args) {
      const view = stats.apply(this, args);
      return { ...view, rooms: view.rooms.map(r => ({ ...r, allowReverse: this.getRoom(r.code)?.allowReverse === true })) };
    } });
    Object.defineProperty(lobbyPrototype, INSTALLED, { configurable: true, value: original });
    changes.push(['lobby', lobbyPrototype, original]);
  }
  for (const proto of new Set(roomPrototypes)) {
    if (!proto) continue;
    if (!Object.hasOwn(proto, 'allowReverse')) Object.defineProperty(proto, 'allowReverse', { value: true, writable: true, configurable: true });
    if (Object.hasOwn(proto, INSTALLED)) continue;
    const original = Object.getOwnPropertyDescriptor(proto, 'toState');
    if (!original || typeof original.value !== 'function') throw Error('Room state method unavailable');
    Object.defineProperty(proto, 'toState', { ...original, value: function(...args) {
      return { ...original.value.apply(this, args), allowReverse: this.allowReverse === true, allowReverseSupported: true };
    } });
    Object.defineProperty(proto, INSTALLED, { configurable: true, value: original });
    changes.push(['room', proto, original]);
  }
  for (const schema of new Set(schemas)) {
    const old = schema['room.setAllowReverse'];
    schema['room.setAllowReverse'] = { on: v => typeof v === 'boolean' };
    changes.push(['schema', schema, old]);
  }
  return changes;
}

// Existing HTTP route closures keep their original directoryRoom binding. Add only this public field to their
// completed JSON response; no listener/source replacement, no session ids or match recalculation.
export function installLiveDirectory(server, lobby) {
  if (server[INSTALLED]) return false;
  const listener = (req, res) => {
    if (req.method !== 'GET' || !/^\/api\/rooms\/*(?:\?|$)/i.test(req.url || '')) return;
    const end = res.end, writeHead = res.writeHead;
    let pendingHead;
    // sendJson calls writeHead with a byte length before end; defer that header until the projection is ready.
    res.writeHead = function(...args) { pendingHead = args; this.statusCode = args[0]; return this; };
    const commit = () => { res.writeHead = writeHead; if (pendingHead) { const args = pendingHead; pendingHead = null; writeHead.apply(res, args); } };
    res.end = function(chunk, encoding, callback) {
      try {
        if (this.statusCode === 200 && (typeof chunk === 'string' || Buffer.isBuffer(chunk))) {
          let bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8');
          const head = pendingHead?.[typeof pendingHead?.[1] === 'string' ? 2 : 1];
          const header = name => this.getHeader(name) || (head && !Array.isArray(head) ? Object.entries(head).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] : null);
          const compression = String(header('Content-Encoding') || '').toLowerCase();
          if (compression === 'gzip') bytes = gunzipSync(bytes);
          else if (compression === 'br') bytes = brotliDecompressSync(bytes);
          else if (compression) { commit(); return end.call(this, chunk, encoding, callback); }
          const doc = JSON.parse(bytes), decorate = r => r ? { ...r, allowReverse: lobby.getRoom(r.code)?.allowReverse === true } : r;
          if (Array.isArray(doc.rooms)) doc.rooms = doc.rooms.map(decorate);
          if (doc.room) doc.room = decorate(doc.room);
          bytes = Buffer.from(JSON.stringify(doc));
          if (compression === 'gzip') bytes = gzipSync(bytes);
          else if (compression === 'br') bytes = brotliCompressSync(bytes);
          if (head && !Array.isArray(head)) { for (const key of Object.keys(head)) if (/^(content-length|etag)$/i.test(key)) delete head[key]; head['Content-Length'] = bytes.length; }
          else if (this.hasHeader('Content-Length')) this.setHeader('Content-Length', bytes.length);
          this.removeHeader('ETag');
          commit();
          return end.call(this, bytes, typeof encoding === 'function' ? encoding : callback);
        }
      } catch { /* Preserve the original response on an unrelated response format. */ }
      commit(); return end.call(this, chunk, encoding, callback);
    };
  };
  server.prependListener('request', listener);
  Object.defineProperty(server, INSTALLED, { configurable: true, value: listener });
  return true;
}
