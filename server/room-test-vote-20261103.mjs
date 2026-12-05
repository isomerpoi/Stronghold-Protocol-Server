import {randomUUID} from 'node:crypto';

const ballots = new WeakMap();
const tokens = new WeakMap();
const duration = 30000;

export function cancelRestart(room) {
  const vote=ballots.get(room);
  if(vote) clearTimeout(vote.timer);
  ballots.delete(room);
}

function getState(room, now) {
  const ctx=room.matchCtx;
  if(!room.crisis || !room.match || room.match.ended || room.match.phase==='RESULT' || !ctx?.live || ctx.ended || room.disposed || room.match.hosted) {
    cancelRestart(room);
    return null;
  }
  let id=tokens.get(ctx);
  if(!id){id=randomUUID();tokens.set(ctx,id)}
  const seats=room.seats.filter(s=>s&&!s.isBot);
  const humans=seats.filter(s=>!s.left);
  const problem=humans.length!==seats.length || !humans.length ? '有队员已离开，无法按原阵容重开'
    : humans.some(s=>!s.connected) ? '请等待断线队友重连' : null;
  let vote=ballots.get(room);
  if(vote && (problem || vote.ctx!==ctx || now>=vote.until || humans.length!==vote.ids.size || humans.some(s=>!vote.ids.has(s.playerId)))) {
    cancelRestart(room);
    vote=null;
  }
  return {id,problem,need:humans.length,proposal:vote?{id:vote.id,by:vote.by,yes:[...vote.yes],until:vote.until}:null};
}

export function restartView(room,now=Date.now()){return getState(room,now)}

const uuid=s=>typeof s==='string' && /^[0-9a-f-]{36}$/.test(s);
export const restartSchema={run:uuid,vote:s=>s===''||uuid(s),agree:v=>typeof v==='boolean'};

export function requestRestart(lobby,session,msg,ERR){
  const room=lobby.roomOf(session);
  if(!room)return {error:ERR.NOT_IN_ROOM};
  const seat=room.seatOf(session.playerId);
  if(!seat || seat.left || seat.isBot || !seat.connected || room.spectatorOf(session.playerId))return {error:ERR.SPECTATOR};
  const now=lobby.now();
  const view=getState(room,now);
  if(!view || view.id!==msg.run)return {error:ERR.WRONG_PHASE};
  if(view.problem)return {error:ERR.NOT_READY,detail:view.problem};
  const pid=session.playerId;
  let vote=ballots.get(room);
  if((vote?.id||'')!==msg.vote)return {error:ERR.BAD_TARGET,detail:'重开投票已变化'};
  if(!msg.agree){
    if(!vote)return {error:ERR.BAD_TARGET};
    cancelRestart(room);
    lobby.broadcastState(room);
    return {ok:true};
  }
  if(view.need>1){
    if(!vote){
      vote={id:randomUUID(),by:pid,yes:new Set(),ids:new Set(room.activeHumans().map(s=>s.playerId)),ctx:room.matchCtx,until:now+duration};
      ballots.set(room,vote);
      vote.timer=setTimeout(()=>{
        if(ballots.get(room)!==vote)return;
        cancelRestart(room);
        if(!room.disposed)lobby.broadcastState(room);
      },duration);
      vote.timer.unref?.();
    }
    vote.yes.add(pid);
    if(vote.yes.size<view.need){lobby.broadcastState(room);return {ok:true}}
  }
  cancelRestart(room);
  // The existing seats, room settings, address quota and spectators belong to
  // this room. startMatch preserves the season's seed policy and creates a new match.
  const result=lobby.startMatch(room,room.matchKey,room.matchCtx);
  if(result?.error)lobby.broadcastState(room);
  return result;
}

// 房间「开启测试」（服主 2026-11-03）：普通房间也能切到测试模式。
//   单人（房里只有 1 个真人）：自己随时开关。多人：投票，至少 3 票（不足 3 人时要全员同意）才切换。
//   测试局沿用原有的测试对局（g.test 控制台、结算无奖励），另加两样，每个人只管自己：
//     木桩：普通回合的敌人攻击为 0、血量打不掉、走到终点停住、时间到不算漏怪（sim 里的 mods.testDummy）
//     无限资金：资金固定为 99999（每次操作前后、每次推送状态前都归位；界面资金框只放得下 5 位数）
//   测试局不进任何排行榜。非房主也能用控制台改自己的资金、盟约层数等；改回合、阶段、全队血量仍只限房主。
import {Room} from './lobby.js';
import {C2S} from '../shared/protocol.js';
import {ERR} from '../shared/constants.js';
import {DEFAULT_VERSION} from '../shared/versions.js';
import {Match as MatchA} from './match/Match.js';
import {Match as MatchB} from './match-ten-20261022/Match.js';
import {Match as MatchC} from './match-twenty-20261023/Match.js';

const KEY=Symbol.for('sp.room-test-vote-20261103'),VIEW=Symbol.for('sp.room-test-vote-view-20261103'),PROTO=Symbol.for('sp.room-test-vote-proto-20261103');
export const TEST_VOTES_NEEDED=3;
export const INF_FUNDS=99999;
const SEAT_CMDS=new Set(['funds','chess','item','token','lp','shop','bond','strategy','level','bounty','choice']);
const EXTRA_CMDS=new Set(['dummy','infFunds']);
const GUICHENG='act3autochess@V3_1';
const isGuicheng=v=>v===GUICHENG||v==='act3autochess@V3_1F'||v==='act3autochess@V3_1U';
const supportsVote=room=>room.version===DEFAULT_VERSION||isGuicheng(room.version);
const isBool=v=>typeof v==='boolean';

const humanIds=room=>room.activeHumans().map(s=>s.playerId);
export function testVoteNeed(room){return Math.min(TEST_VOTES_NEEDED,Math.max(1,humanIds(room).length));}
export function testVoteView(room){
  const b=room.testBallot,ids=new Set(humanIds(room));
  const voters=b?[...b.ids].filter(id=>ids.has(id)):[];
  return{on:b?b.on:!(room.voteTest===true),votes:voters.length,need:testVoteNeed(room),voters};
}

export function testVote(session,{on}={}){
  const room=this.roomOf(session);
  if(!room)return{error:ERR.NOT_IN_ROOM};
  const seat=room.seatOf(session.playerId);
  if(!seat||seat.isBot||seat.left||room.spectatorOf(session.playerId))return{error:ERR.SPECTATOR};
  if(room.match)return{error:ERR.ROOM_STARTED};
  if(!isBool(on))return{error:ERR.BAD_MSG};
  // 建房时就是测试房、MOD 房、其他版本的房间（在独立进程里跑）不走这里
  if(room.test===true||room.modded||!supportsVote(room))return{error:ERR.TEST_FORBIDDEN};
  const ids=humanIds(room);
  if((room.voteTest===true)===on){room.testBallot=null;this.broadcastState(room);return{ok:true};}
  let flip=ids.length<=1;
  if(!flip){
    if(!room.testBallot||room.testBallot.on!==on)room.testBallot={on,ids:new Set()};
    const b=room.testBallot;
    if(b.ids.has(session.playerId))b.ids.delete(session.playerId);else b.ids.add(session.playerId);
    const live=new Set(ids);for(const id of [...b.ids])if(!live.has(id))b.ids.delete(id);
    flip=b.ids.size>=testVoteNeed(room);
    if(b.ids.size===0)room.testBallot=null;
  }
  if(flip){
    room.voteTest=on;room.testBallot=null;
    if(room.matching)this.matchmaker.cancelRoomQueue(room);
    this.dropReplay?.(room,session.playerId);
    for(const s of room.seats)if(s&&!s.isBot&&s.playerId!==room.hostId)s.ready=false;
    this.log?.info?.(`[test-vote] ${room.code} test ${on?'on':'off'} (${ids.length} humans)`);
  }
  this.broadcastState(room);return{ok:true};
}

// 网页每条 g.* 都自动带 twentyRules:1（public/js/net.js），原版测试命令逐键检查会把它当 BAD_MSG（「无效的请求」），进对局前去掉
export function cleanTestMsg(msg){
  if(!msg||typeof msg!=='object'||msg.t!=='g.test'||!Object.hasOwn(msg,'twentyRules'))return msg;
  const{twentyRules,...clean}=msg;return clean;
}

function topUp(match){
  let changed=false;
  for(const ps of match.players?.values?.()??[]){
    if(ps?._testInfFunds===true&&!ps.left&&ps.funds!==INF_FUNDS){ps.funds=INF_FUNDS;ps.dirty?.();match.markPrivate?.(ps);changed=true;}
  }
  return changed;
}

function patchMatchProto(Cls){
  const p=Cls.prototype;
  if(Object.hasOwn(p,PROTO))return;
  const orig={applyTestCommand:p.applyTestCommand,_normalOpts:p._normalOpts,handle:p.handle,flush:p.flush};
  p.applyTestCommand=function(ps,msg,...rest){
    // 投票测试局：座位类命令谁都能对自己用；共享类命令（回合、阶段、全队血量、计时器）仍只限房主
    if(this.voteTest===true&&ps&&!ps.spectator&&ps.playerId!==this.hostId&&SEAT_CMDS.has(msg?.cmd)){
      const host=this.hostId;this.hostId=ps.playerId;
      try{return orig.applyTestCommand.call(this,ps,msg,...rest);}finally{this.hostId=host;}
    }
    return orig.applyTestCommand.call(this,ps,msg,...rest);
  };
  p._normalOpts=function(ps,...rest){
    const out=orig._normalOpts.call(this,ps,...rest);
    if(this.voteTest===true&&ps?._testDummy===true&&out&&Array.isArray(out.spawns)){
      out.spawns=out.spawns.map(s=>({...s,mods:{...(s.mods||{}),atkMul:0,testDummy:true}}));
    }
    return out;
  };
  p.handle=function(...args){
    if(this.voteTest===true)topUp(this);
    const res=orig.handle.apply(this,args);
    if(this.voteTest===true&&topUp(this)){try{this.flush();}catch(e){this.reportError?.('flush',e);}}
    return res;
  };
  // 回合收入、结算等不经过 handle 的改动：推送前归位
  p.flush=function(...args){
    if(this.voteTest===true&&!this.disposed)topUp(this);
    return orig.flush.apply(this,args);
  };
  Object.defineProperty(p,PROTO,{value:orig});
}

export function testExtra(room,session,{cmd,on}={}){
  const m=room.match;
  if(!m||m.voteTest!==true)return{error:ERR.TEST_FORBIDDEN};
  if(!EXTRA_CMDS.has(cmd)||!isBool(on))return{error:ERR.BAD_MSG};
  const ps=m.players?.get(session.playerId);
  if(!ps||ps.isBot||ps.left||ps.spectator)return{error:ERR.SPECTATOR};
  const now=Date.now();
  if(ps._testExtraAt&&now-ps._testExtraAt<250)return{error:ERR.RATE};
  ps._testExtraAt=now;
  if(cmd==='dummy')ps._testDummy=on;
  else{ps._testInfFunds=on;if(on&&topUp(m)){try{m.flush();}catch(e){m.reportError?.('flush',e);}}}
  try{m._testAudit?.(ps,'extra:'+cmd,{on},null);}catch{}
  return{ok:true};
}

export function installRoomTestVote(lobby){
  if(lobby[KEY])return lobby[KEY];
  C2S['room.crisisRestart']=restartSchema;
  C2S['room.testVote']={on:isBool};
  C2S['g.testExtra']={cmd:v=>EXTRA_CMDS.has(v),on:isBool};
  if(!Object.hasOwn(Room.prototype,VIEW)){
    const original=Room.prototype.toState;
    Room.prototype.toState=function(...args){
      const out={...original.apply(this,args),testVoteSupported:supportsVote(this),voteTest:this.voteTest===true};
      out.testVote=testVoteView(this);
      const restart=restartView(this,args[0]);
      if(restart)out.crisisRestart=restart;
      if(this.crisis)out.crisisTestSupported=supportsVote(this)&&!this.modded;
      return out;
    };
    Object.defineProperty(Room.prototype,VIEW,{value:original});
  }
  for(const C of [MatchA,MatchB,MatchC])patchMatchProto(C);
  const original={handleMessage:lobby.handleMessage,MatchClass:lobby.MatchClass,routeGameNow:lobby.routeGameNow,onMatchEnd:lobby.onMatchEnd};
  lobby.handleMessage=function(session,msg,...rest){if(msg.t==='room.crisisRestart')return requestRestart(this,session,msg,ERR);return msg.t==='room.testVote'?testVote.call(this,session,msg):original.handleMessage.call(this,session,msg,...rest);};
  class TestVoteMatch{
    constructor(opts){
      const room=lobby.getRoom(opts.roomCode),on=room?.voteTest===true&&room.test!==true;
      const match=new original.MatchClass(on?{...opts,test:true,journal:false}:opts);
      if(on)match.voteTest=true;
      return match;
    }
  }
  lobby.MatchClass=TestVoteMatch;
  const versionHosts=lobby.versionHosts;
  if(versionHosts){
    const create=versionHosts.create.bind(versionHosts);
    versionHosts.create=(cs,opts)=>{
      const room=lobby.getRoom(opts.roomCode);
      const voted=isGuicheng(room?.version)&&room.voteTest===true&&!room.test&&!room.crisis&&!room.modded;
      const match=create(cs,voted?{...opts,test:true,voteTest:true,journal:false}:opts);
      if(voted)match.voteTest=true;
      return match;
    };
  }
  lobby.routeGameNow=function(session,msg,...rest){
    msg=cleanTestMsg(msg);
    const room=this.roomOf(session);
    if(room&&room.match?.voteTest===true){
      if(isGuicheng(room.version)&&(msg.t==='g.test'||msg.t==='g.testExtra')){
        const seat=room.seatOf(session.playerId);
        if(!seat||seat.left||seat.isBot||room.spectatorOf(session.playerId))return{error:ERR.SPECTATOR};
        return room.match.handle(session.playerId,msg);
      }
      if(msg.t==='g.testExtra')return testExtra(room,session,msg);
      if(msg.t==='g.test'){
        const te=this.testEnabled,rt=room.test;this.testEnabled=true;room.test=true;
        try{return original.routeGameNow.call(this,session,msg,...rest);}finally{this.testEnabled=te;room.test=rt;}
      }
    }
    if(msg.t==='g.testExtra')return{error:ERR.TEST_FORBIDDEN};
    return original.routeGameNow.call(this,session,msg,...rest);
  };
  // 测试局不进排行榜：各家上报都会跳过 room.random 的房间，结算期间临时借用这个标记
  lobby.onMatchEnd=function(room,ctx,summary,...rest){
    if(!(summary?.test===true&&room&&room.test!==true))return original.onMatchEnd.call(this,room,ctx,summary,...rest);
    const r=room.random;room.random=true;
    try{return original.onMatchEnd.call(this,room,ctx,summary,...rest);}finally{room.random=r;}
  };
  const state={installed:true,original,TestVoteMatch};Object.defineProperty(lobby,KEY,{value:state});return state;
}
