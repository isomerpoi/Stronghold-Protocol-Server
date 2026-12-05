import { nodePolicy } from './serverStatus.js';
import { sendSession } from './net.js';
export function compatibleGroup(entries, target, policy) {
  for(const first of entries){const picked=[first];for(const entry of entries){if(entry===first)continue;if(picked.every(p=>policy.compatible(p.session.playerId,entry.session.playerId)))picked.push(entry);if(picked.length>=target)return picked;} }
  return [];
}
export class BlacklistMatchmaker {

  async tick() {
    if(this._blacklistBusy)return;
    this._blacklistBusy=true;
    try {
      if(nodePolicy().bots===false){
        for(const e of this.queue.values())e.fillBots=false;
        for(const e of this.roomQueue.values()){e.fillBots=false;if(e.room?.matching)e.room.matching.fillBots=false;}
      }
      const now=this.lobby.now();
      for(const [pid,e]of this.queue)if(!e.session?.connected||this.lobby.registry.byId(pid)!==e.session)this.queue.delete(pid);
      for(const [code,e]of this.roomQueue){const r=e.room;if(!r||r.disposed||r.match||r.private===true||this.lobby.getRoom(code)!==r)this.roomQueue.delete(code);else if(r.freeSeat()<0)this.cancelRoomQueue(r);}
      if(!this.queue.size&&!this.roomQueue.size){this.stop();return;}
      const policy=await this.blacklist.policy([...this.queue.keys(),...[...this.roomQueue.values()].map(e=>e.room.hostId)]);
      for(const [code,re]of [...this.roomQueue]){
        const room=re.room;
        const wanted=()=>this.roomQueue.get(code)===re&&!room.disposed&&!room.match&&room.private!==true&&this.lobby.getRoom(code)===room;
        if(!wanted())continue;
        for(const [pid,e]of [...this.queue]){
          if(!wanted()||room.freeSeat()<0)break;
          if(e.version!==room.version||e.mode!==room.mode||e.difficulty!==room.difficulty||e.random!==(room.random===true)||(e.random&&e.variant!==room.variant)||!policy.allowed(room.hostId,pid))continue;
          const joined=await this.lobby.join(e.session,{code},()=>wanted()&&this.queue.get(pid)===e);
          if(!joined||joined.error)continue;
          if(this.queue.get(pid)===e)this.queue.delete(pid);
          sendSession(e.session,{t:'match.found',roomCode:code,mode:room.mode,difficulty:room.difficulty,random:room.random===true,humans:room.activeHumans().length});
        }
        if(!wanted())continue;
        if(room.freeSeat()<0){this.cancelRoomQueue(room);continue;}
        if(now>=re.deadlineAt){
          const host=this.lobby.registry.byId(room.hostId);
          if(re.fillBots&&host)while(room.freeSeat()>=0){const r=this.lobby.addBot(host);if(!r||r.error)break;}
          this.cancelRoomQueue(room);
        }
      }
      const buckets=new Map();
      for(const e of this.queue.values()){
        const key=`${e.version}:${e.mode}:${e.difficulty}:${e.random?'firepower-'+e.variant:'standard'}`;
        if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(e);
      }
      for(const entries of buckets.values()){
        if(entries[0].mode==='solo'){
          for(const e of entries)await this.formRoom([e],e.mode,e.difficulty,false,e.random,e.variant);
          continue;
        }
        let remaining=entries;
        while(remaining.length>=this.opts.targetPlayers){
          const group=compatibleGroup(remaining,this.opts.targetPlayers,policy);if(!group.length)break;
          remaining=remaining.filter(e=>!group.includes(e));
          const first=group[0];await this.formRoom(group,first.mode,first.difficulty,false,first.random,first.variant);
        }
        if(remaining.length){
          const oldest=remaining.reduce((a,b)=>a.joinedAt<b.joinedAt?a:b);
          if(now-oldest.joinedAt>=this.opts.timeoutMs&&remaining.some(e=>e.fillBots)){
            const group=[oldest];
            for(const e of remaining)if(e!==oldest&&group.length<this.opts.targetPlayers&&group.every(p=>policy.compatible(p.session.playerId,e.session.playerId)))group.push(e);
            await this.formRoom(group,oldest.mode,oldest.difficulty,true,oldest.random,oldest.variant);
          }
        }
      }
      for(const e of this.queue.values())this.sendStatus(e,1);
      if(!this.queue.size&&!this.roomQueue.size)this.stop();
    } catch(error) {
      this.lobby.log?.error?.('[matchmaker] blacklist verification deferred',error?.message);
      for(const e of this.queue.values())this.blacklist.notify(e.session,'账号黑名单校验暂时不可用，匹配将在服务恢复后继续');
    } finally {this._blacklistBusy=false;}
  }

  async formRoom(matched, mode, difficulty, fillBotsWithAi, random = false, variant = 'blitz') {
    matched=matched.filter(e=>this.queue.get(e.session.playerId)===e&&e.session.connected);
    if(!matched.length)return;
    const hostEntry=matched[0],hostSession=hostEntry.session;
    const createRes=this.lobby.create(hostSession,{mode,difficulty,random,variant,version:hostEntry.version});
    if(!createRes||createRes.error){this.lobby.log.warn?.('[blacklist] matchmaking room creation deferred');return;}
    const room=this.lobby.roomOf(hostSession);if(!room)return;
    this.queue.delete(hostSession.playerId);const joined=[hostEntry];
    for(const entry of matched.slice(1)){
      const pid=entry.session.playerId;
      const result=await this.lobby.join(entry.session,{code:room.code},()=>this.queue.get(pid)===entry);
      if(!result||result.error)continue;
      this.queue.delete(pid);joined.push(entry);
    }
    if(fillBotsWithAi&&room.mode==='coop'&&!room.disposed&&!room.match){while(room.freeSeat()>=0){const result=this.lobby.addBot(hostSession);if(!result||result.error)break;}}
    for(const entry of joined)sendSession(entry.session,{t:'match.found',roomCode:room.code,mode:room.mode,difficulty:room.difficulty,random:room.random===true,humans:joined.length});
    if(!room.disposed)this.lobby.broadcastState(room);
  }
}
