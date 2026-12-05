import {Room} from './lobby.js';
import {C2S} from '../shared/protocol.js';
import {ERR} from '../shared/constants.js';
import {validBossHpBonus,bossHpBonusOf} from '../shared/bossHpSettings-20261024.js';
const KEY=Symbol.for('sp.boss-room-options-20261024'),VIEW=Symbol.for('sp.boss-room-view-20261024');

export function setBossHpBonus(session,{percent}={}) {
  const room=this.roomOf(session);
  if(!room)return{error:ERR.NOT_IN_ROOM};
  if(room.hostId!==session.playerId || !room.seatOf(session.playerId) || room.spectatorOf(session.playerId))return{error:ERR.NOT_HOST};
  if(room.match)return{error:ERR.ROOM_STARTED};
  if(!validBossHpBonus(percent))return{error:ERR.BAD_MSG};
  if(bossHpBonusOf(room.bossHpBonusPercent)===percent)return{ok:true};
  if(room.matching)this.matchmaker.cancelRoomQueue(room);
  room.bossHpBonusPercent=percent;this.dropReplay(room,session.playerId);
  for(const seat of room.seats)if(seat&&!seat.isBot&&seat.playerId!==room.hostId)seat.ready=false;
  this.broadcastState(room);this.broadcastLobbyStats();return{ok:true};
}

export function installBossRoomOptions(lobby) {
  if(lobby[KEY])return lobby[KEY];
  C2S['room.setBossHpBonus']={percent:validBossHpBonus};
  if(!Object.hasOwn(Room.prototype,VIEW)){
    const original=Room.prototype.toState;
    Room.prototype.toState=function(...args){return{...original.apply(this,args),bossHpBonusPercent:bossHpBonusOf(this.bossHpBonusPercent),bossHpBonusSupported:true};};
    Object.defineProperty(Room.prototype,VIEW,{value:original});
  }
  const original={handleMessage:lobby.handleMessage,MatchClass:lobby.MatchClass};
  lobby.handleMessage=function(session,msg,...rest){return msg.t==='room.setBossHpBonus'?setBossHpBonus.call(this,session,msg):original.handleMessage.call(this,session,msg,...rest);};
  const withBossHpBonus = (opts) => {
    const room = lobby.getRoom(opts.roomCode);
    const percent = bossHpBonusOf(room?.bossHpBonusPercent ?? opts.bossHpBonusPercent);
    return { ...opts, bossHpBonusPercent: percent };
  };
  // Versioned matches are created by their own host, bypassing lobby.MatchClass.
  if (lobby.versionHosts) {
    const host = lobby.versionHosts;
    const create = host.create.bind(host);
    host.create = (cs, opts) => create(cs, withBossHpBonus(opts));
  }
  class BossOptionsMatch {
    constructor(opts){
      const matchOpts = withBossHpBonus(opts);
      const match = new original.MatchClass(matchOpts);
      // Match state already participates in PREP checkpoints; preserve the setting across maintenance recovery.
      match.bossHpBonusPercent = matchOpts.bossHpBonusPercent;
      return match;
    }
  }
  lobby.MatchClass=BossOptionsMatch;
  const state={installed:true,original,BossOptionsMatch};Object.defineProperty(lobby,KEY,{value:state});return state;
}
