import { Lobby, Room } from './lobby.js';
import { C2S } from '../shared/protocol.js';
import { modeIdFor, ERR } from '../shared/constants.js';

export function availableStages(data, room) {
  const mode = data?.config?.modes?.[room.content?.modeId || modeIdFor(room.mode, room.difficulty)];
  return [...new Set(mode?.stages || [])].filter(id => {
    const s = data?.stages?.[id]; return s && s.active !== false && Number(s.weight) > 0;
  }).map(id => ({ id, name: data.stages[id].name || data.stages[id].stageName || id }));
}
export function filterStageData(data, room) {
  const ids = availableStages(data, room).map(s => s.id);
  const bans = new Set((Array.isArray(room.stageBans) ? room.stageBans : []).filter(id => ids.includes(id)));
  // Changing difficulty/plugins can shrink the pool. Always retain at least one eligible map.
  const allowed = ids.filter(id => !bans.has(id));
  if (!ids.length || !bans.size) return data;
  if (!allowed.length) allowed.push(ids[0]);
  const id = room.content?.modeId || modeIdFor(room.mode, room.difficulty);
  return { ...data, config: { ...data.config, modes: { ...data.config.modes,
    [id]: { ...data.config.modes[id], stages: allowed } } } };
}

export function installRoomStageBans() {
  if (Lobby.prototype.__stageBansInstalled) return { alreadyInstalled: true };
  const original = Object.fromEntries(['handleMessage','dataFor','broadcastState','sendState'].map(k => [k, Lobby.prototype[k]]));
  const oldState = Room.prototype.toState, oldSpec = C2S['room.setStageBans'];
  function prepare(lobby, room) {
    room.stageOptions = availableStages(original.dataFor.call(lobby, room), room);
    const allowed = new Set(room.stageOptions.map(s => s.id));
    room.stageBans = [...new Set((Array.isArray(room.stageBans) ? room.stageBans : []).filter(id => allowed.has(id)))];
    if (room.stageOptions.length && room.stageBans.length >= room.stageOptions.length) room.stageBans.shift();
  }
  C2S['room.setStageBans'] = { stages: v => Array.isArray(v) && v.length <= 100 && v.every(id => typeof id === 'string' && id.length <= 100) };
  Room.prototype.toState = function() { return { ...oldState.call(this), stageBansSupported: true,
    stageBans: this.stageBans || [], stageOptions: this.stageOptions || [] }; };
  for (const method of ['broadcastState','sendState']) Lobby.prototype[method] = function(room, ...args) {
    prepare(this, room); return original[method].call(this, room, ...args);
  };
  Lobby.prototype.dataFor = function(room) { const d = original.dataFor.call(this, room); return room ? filterStageData(d, room) : d; };
  Lobby.prototype.handleMessage = function(session, msg, ...rest) {
    if (msg.t !== 'room.setStageBans') return original.handleMessage.call(this, session, msg, ...rest);
    const room = this.roomOf(session), fail = (error,detail) => ({error,detail});
    if (!room) return fail(ERR.NOT_IN_ROOM);
    if (room.hostId !== session.playerId) return fail(ERR.NOT_HOST);
    if (room.match) return fail(ERR.ROOM_STARTED);
    prepare(this, room);
    if (!Array.isArray(msg.stages) || msg.stages.some(id => !room.stageOptions.some(s => s.id === id))) return fail(ERR.BAD_TARGET,'地图不在当前难度的可用列表中');
    const bans = [...new Set(msg.stages)];
    if (bans.length >= room.stageOptions.length) return fail(ERR.BAD_TARGET,'至少保留一张可用地图');
    room.stageBans = bans;
    this.dropReplay(room, session.playerId);
    for (const seat of room.seats) if (seat && !seat.isBot && seat.playerId !== room.hostId) seat.ready = false;
    this.broadcastState(room); return { ok: true };
  };
  Object.defineProperty(Lobby.prototype,'__stageBansInstalled',{value:{original,oldState,oldSpec},configurable:true});
  return { installed: true };
}

export function uninstallRoomStageBans() {
  const saved = Lobby.prototype.__stageBansInstalled;
  if (!saved) return { installed: false };
  Object.assign(Lobby.prototype, saved.original); Room.prototype.toState = saved.oldState;
  if (saved.oldSpec) C2S['room.setStageBans'] = saved.oldSpec; else delete C2S['room.setStageBans'];
  delete Lobby.prototype.__stageBansInstalled; return { rolledBack: true };
}
