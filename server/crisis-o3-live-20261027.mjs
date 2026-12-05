import { Match } from './match-twenty-20261023/Match.js';
import { Match as LegacyMatch } from './match-ten-20261022/Match.js';
import { PlayerState } from './match-twenty-20261023/PlayerState.js';
import { PlayerState as LegacyPlayer } from './match-ten-20261022/PlayerState.js';
import { MatchSettle } from './match-twenty-20261023/match/settle.js?o3tiers=20261027';
import { MatchSettle as LegacySettle } from './match-ten-20261022/match/settle.js?o3tiers=20261027';
import { checkCrisis as cachedCheck } from '../shared/crisis.js';
import { checkCrisis, crisisRules, crisisTag } from '../shared/crisis.js?o3tiers=20261027';
import { o3Meta } from './crisis-o3-20261027.mjs';
const KEY=Symbol.for('sp.crisis-o3-tiers-20261027');
const compatible=c=>cachedCheck(c)?c:{...c,tags:c.tags.map(id=>id==='O3-2'?'O3-1':id)};
export function installO3Tiers(lobby,options={}) {
  if(lobby[KEY])return {alreadyInstalled:true};
  for(const [M,S]of[[Match,MatchSettle],[LegacyMatch,LegacySettle]]){
    Object.defineProperty(M.prototype,'settle',Object.getOwnPropertyDescriptor(S.prototype,'settle'));
    if(!M.prototype[KEY]){
      const finish=M.prototype.finish;
      M.prototype.finish=function(...args){
        if(!this.crisis?.fx?.O3)return finish.apply(this,args);
        const send=this.sendTo,end=this.onEndFn,own=Object.hasOwn(this,'sendTo'),m=this;
        const stamp=msg=>{if(msg?.crisis)msg.crisis={...msg.crisis,...o3Meta(m)};return msg;};
        this.sendTo=function(id,msg,...rest){if(msg?.t==='m.result')stamp(msg);return send.call(this,id,msg,...rest);};
        this.onEndFn=function(summary,...rest){return end.call(this,stamp(summary),...rest);};
        try{return finish.apply(this,args);}finally{stamp(this.lastResultMsg);this.onEndFn=end;if(own)this.sendTo=send;else delete this.sendTo;}
      };
      Object.defineProperty(M.prototype,KEY,{value:true});
    }
  }
  for(const P of[PlayerState,LegacyPlayer])if(!P.prototype[KEY]){
    const view=P.prototype.privateView;
    P.prototype.privateView=function(...args){const v=view.apply(this,args);if(v.crisis){const meta=o3Meta(this.m);v.crisis={...v.crisis,...meta};for(const e of v.effects||[])if(e.iconKind==='crisis'&&e.data)e.data={...e.data,...meta};}return v;};
    Object.defineProperty(P.prototype,KEY,{value:true});
  }
  const create=lobby.create;
  lobby.create=function(session,msg){
    if(!msg?.crisis?.tags?.some(id=>/^O3-/.test(id)))return create.call(this,session,msg);
    const c=checkCrisis(msg.crisis);if(!c)return{error:'BAD_MSG',detail:'危机合约词条无效或档位冲突'};
    const res=create.call(this,session,{...msg,crisis:{...msg.crisis,...compatible(c)}});
    if(!res?.error){const room=this.roomOf(session);if(room?.crisis&&!room.match){room.crisis=c;this.broadcastState(room);}}
    return res;
  };
  const Base=lobby.MatchClass;
  class O3Match {
    constructor(opts){
      if(!opts.crisis?.tags?.some(id=>/^O3-/.test(id)))return new Base(opts);
      const c=crisisRules(opts.crisis);if(!c)throw Error('Invalid crisis O3 selection');
      const m=new Base({...opts,crisis:compatible(c)});
      if(!m.crisis)throw Error('Crisis was not initialized');
      m.crisis={...m.crisis,...c,o3SavesUsed:0};m.opts={...m.opts,crisis:checkCrisis(c)};
      for(const ps of m.order)for(const e of ps.effects||[])if(e.iconKind==='crisis'){
        e.name=`危机合约 · 风险 ${c.total}`;e.desc=c.tags.map(id=>{const t=crisisTag(c.mode,id);return t.route.name+(t.route.risk[c.mode].length>1?['Ⅰ','Ⅱ','Ⅲ'][t.tier-1]:'');}).join('、');
        e.data={mode:c.mode,tags:c.tags,total:c.total,...o3Meta(m)};
      }
      return m;
    }
  }
  lobby.MatchClass=O3Match;
  for(const room of lobby.rooms.values())if(room.match?.crisis?.fx?.O3)for(const ps of room.match.order)room.match.markPrivate(ps);
  const status={installed:true,tiers:[1,3],sharedRescue:true};Object.defineProperty(lobby,KEY,{value:status});return status;
}
