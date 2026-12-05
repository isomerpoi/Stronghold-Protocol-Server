import { Match } from './match-twenty-20261023/Match.js';
import { Match as LegacyMatch } from './match-ten-20261022/Match.js';
import { MatchSettle } from './match-twenty-20261023/match/settle.js?fourfix=20261026';
import { MatchSettle as LegacySettle } from './match-ten-20261022/match/settle.js?fourfix=20261026';
import { Battle } from './sim/Battle.js';
import { Network } from './net.js';
import { KITS } from './sim/content/kits/index.js';
import { EXTENSIONS } from './sim/content/extensions.js';
import fixed from './sim/content/kits/ops/op-clemnt.js?fourfix=20261026';
import { attach } from './sim/content/enemies.js';
import { importedPatrolRoute, patrolLoop } from './sim/content/bossPatrol-20261026.js';
const marker=Symbol.for('sp.four-bugs.20261026.v2');
const battleMarker=Symbol.for('sp.four-bugs.20261026');
export function installFourFix(lobby) {
  if (lobby[marker]) return {alreadyInstalled:true,...lobby[marker]};
  for(const [M,S]of[[Match,MatchSettle],[LegacyMatch,LegacySettle]])for(const name of['settle','afterSettle'])Object.defineProperty(M.prototype,name,Object.getOwnPropertyDescriptor(S.prototype,name));
  let kitKeys=0;const originalKit=KITS.char_4231_clemnt;
  for(const [key,factory]of Object.entries(KITS))if(factory===originalKit&&!Object.hasOwn(EXTENSIONS,key)){EXTENSIONS[key]=fixed.char_4231_clemnt;kitKeys++;}
  if(!kitKeys&&!Object.keys(EXTENSIONS).some(k=>EXTENSIONS[k]===fixed.char_4231_clemnt))throw Error('Clemnt override was not installed');
  if(!Battle.prototype[battleMarker]){
    const original=Battle.prototype.spawnEnemy;
    Battle.prototype.spawnEnemy=function(...args){
      const e=original.apply(this,args);
      if(e&&/achunt/.test(e.defId)&&importedPatrolRoute(this,e))attach(this,e,[patrolLoop()]);
      return e;
    };
    Object.defineProperty(Battle.prototype,battleMarker,{value:true});
  }
  // Existing middleware calls handleMessage dynamically; keep its wrappers and other intents.
  const original=lobby.handleMessage;
  lobby.handleMessage=function(session,msg,...rest){
    if(msg?.t==='state.resync'){
      const room=this.roomOf(session);
      if(room)this.sendState(room,session);
      this.resync(session,true);
      return {ok:true,roomCode:room?.code??null,inMatch:!!room?.match};
    }
    return original.call(this,session,msg,...rest);
  };
  if(!Network.prototype[marker]){
    const answer=Network.prototype.answer;
    Network.prototype.answer=function(conn,msg,rid,res){
      if(msg?.t==='state.resync'&&!res?.error&&Number.isInteger(rid)&&rid>=0&&rid<=2**31
        &&Object.hasOwn(res||{},'roomCode')){
        this.reply(conn,{t:'ok',rid,roomCode:res.roomCode,inMatch:!!res.inMatch});return;
      }
      return answer.call(this,conn,msg,rid,res);
    };
    Object.defineProperty(Network.prototype,marker,{value:true});
  }
  const status={kitKeys,settleClasses:2,patrol:true,resyncMembership:true,networkMembershipReplies:true};
  Object.defineProperty(lobby,marker,{value:status});return status;
}
