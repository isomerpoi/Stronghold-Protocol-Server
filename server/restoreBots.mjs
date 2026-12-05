import { Lobby } from './lobby.js';

export const names = Object.freeze(['籽岷', '魔法zc目录', '萧然Q', '血狼破军', '逗比寒millerrhan', '海猫络合物', 'rua牛', '绝命笋干', '自在道爷']);
const mark = Symbol.for('sp.restoreBots.20261018');
export function installRestoreBots() {
  if (Lobby.prototype[mark]) return {alreadyInstalled:true};
  const add = Lobby.prototype.addBot;
  Lobby.prototype.addBot = function(session) {
    const room = this.roomOf(session);
    const before = new Set(room?.seats.filter(Boolean).map(s => s.playerId));
    const result = add.call(this, session);
    if (result?.ok && room) {
      const bot = room.seats.find(s => s?.isBot && !before.has(s.playerId));
      if (bot) {
        const used = new Set(room.seats.filter(s => s?.isBot && s !== bot).map(s => s.name));
        const name = names.find(n => !used.has(n)) || bot.name;
        if (bot.name !== name) { bot.name = name; this.broadcastState(room); }
      }
    }
    return result;
  };
  Lobby.prototype[mark] = true;
  return {installed:true};
}
