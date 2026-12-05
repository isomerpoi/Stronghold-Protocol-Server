// Planned maintenance, not periodic crash rollback. One checkpoint is consumed exactly once.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {Match} from './match/Match.js';
import {Room} from './lobby.js';
import {Session} from './net.js';
import {APP_VERSION,PHASE,ERR} from '../shared/constants.js';
import {freezePrep,resumePrep,restoreMatch,writeCheckpoint,readCheckpoint,CHECKPOINT_FORMAT} from './maintenanceCheckpoint.js';

const owners=new WeakMap();let installed=false;
const deny=()=>({error:ERR.NOT_READY,detail:'正在保存维护存档，请等待更新完成后重连原对局'});
const clone=v=>structuredClone(v);
function installMatchHooks(){
 if(installed)return;installed=true;
 for(const name of ['enterPrep','maybeEndPrep','prepDeadline','handle','onDisconnect','onReconnect']){
  const original=Match.prototype[name];
  Match.prototype[name]=function(...args){
   const c=owners.get(this),held=c?.held.has(this);
   if(c?.phase==='saving'&&this.phase===PHASE.PREP&&['maybeEndPrep','prepDeadline'].includes(name))return;
   if(held&&['maybeEndPrep','prepDeadline'].includes(name))return;
   if(held&&name==='handle'&&args[1]?.t!=='g.watch')return deny();
   if(held&&name==='onDisconnect'){
    const p=this.players.get(args[0]);if(p)p.connected=false;return;
   }
   const result=original.apply(this,args);
   if(name==='enterPrep'&&c?.phase==='saving')queueMicrotask(()=>{
    // Capture after the surrounding phase transition and guard/flush have completed.
    if(this.phase===PHASE.PREP&&c.phase==='saving'){c.freeze(this);c.tick();}
   });
   if(name==='onReconnect'&&c?.phase==='restored')c.tryResume(this);
   return result;
  };
 }
}
const allowedWhileHeld=t=>t==='room.list'||t==='room.chat'||t==='room.chat.history'||t==='g.watch'||t?.startsWith('room.voice.');

export class MaintenanceRecovery {
 constructor({lobby,registry,directory,compatibility,log=lobby.log,version=APP_VERSION,approvedCompatibilities=[]}){
  this.lobby=lobby;this.registry=registry;this.directory=directory||null;this.compatibility=compatibility;
  this.log=log;this.version=version;this.approvedCompatibilities=new Set(approvedCompatibilities);
  this.phase='idle';this.held=new Map();this.errors=[];this.timer=null;this.rejoinTimers=new Set();
  this.rejoinExpired=new WeakSet();
  this.filename=directory?path.join(directory,'pending.checkpoint'):null;this.closed=false;
  if(!directory)return;
  installMatchHooks();
  const original=lobby.onMessage;
  lobby.onMessage=(session,msg)=>{
   const room=lobby.roomOf(session);
   if(['saving','ready','failed'].includes(this.phase)||this.phase==='restored'){
    const held=room?.match&&this.held.has(room.match);
    const frozenLobby=!room?.match&&this.phase!=='restored';
    if((held||frozenLobby)&&!allowedWhileHeld(msg.t))return deny();
    if(['room.create','room.start','match.queue'].includes(msg.t)&&this.phase!=='restored')return deny();
   }
   return original.call(lobby,session,msg);
  };
  const startMatch=lobby.startMatch;
  lobby.startMatch=(...args)=>['saving','ready','failed'].includes(this.phase)?deny():startMatch.apply(lobby,args);
  const startGrace=lobby.startGrace;
  lobby.startGrace=(...args)=>{if(!['saving','ready','failed'].includes(this.phase))return startGrace.apply(lobby,args);};
  const disconnect=lobby.onDisconnect;
  lobby.onDisconnect=(session)=>{
   const result=disconnect.call(lobby,session);
   if(['saving','ready','failed'].includes(this.phase))session.resumeWindowMs=Math.max(session.resumeWindowMs||0,24*60*60*1000);
   return result;
  };
 }
 status(){
  return {enabled:!!this.directory,phase:this.phase,ready:this.phase==='ready',
   rooms:this.lobby.rooms.size,savedMatches:this.held.size,
   waiting:[...this.lobby.rooms.values()].filter(r=>r.match&&!this.held.has(r.match)).map(r=>({code:r.code,phase:r.match.phase,round:r.match.round})),
   errors:this.errors.slice(0,20)};
 }
 request(){
  if(!this.directory)throw Error('Maintenance recovery is not configured');
  if(this.phase!=='idle')return this.status();
  if(this.lobby.maintenance)throw Error('Cancel the old shutdown countdown before starting recoverable maintenance');
  // Refuse unsupported rooms before freezing anyone. Never pretend an unsupported match was saved.
  for(const room of this.lobby.rooms.values()){
   if(room.modded||room.content?.vs||room.match?.hosted||room.match?.order?.some(p=>p.isBot))throw Error('Checkpoint does not support plugin/AI room '+room.code);
   if(room.match&&!(room.match instanceof Match))throw Error('Unsupported match class in '+room.code);
   if(room.queue?.pending)throw Error('Room operation still in flight: '+room.code);
  }
  this.wasDraining=!!this.lobby.isDraining;this.lobby.isDraining=true;this.phase='saving';
  for(const timer of this.lobby.graceTimers.values())clearTimeout(timer);this.lobby.graceTimers.clear();
  for(const session of this.registry.all())if(session.roomCode)session.resumeWindowMs=Math.max(session.resumeWindowMs||0,24*60*60*1000);
  for(const room of this.lobby.rooms.values()){
   if(!room.match)continue;owners.set(room.match,this);
   if(room.match.phase===PHASE.PREP)this.freeze(room.match);
  }
  this.tick();if(this.phase==='saving'){this.timer=setInterval(()=>this.tick(),500);this.timer.unref?.();}
  return this.status();
 }
 freeze(m){
  if(this.phase!=='saving'||this.held.has(m))return;
  try{
   const record=freezePrep(m);this.held.set(m,record);
   m.markPublic();m.flush(true);
   m.broadcast({t:'m.toast',kind:'info',text:'服务器即将维护，本局已停在休整阶段保存，请保留网页，更新完成后会重连。'});
  }catch(e){this.errors.push(m.roomCode+': '+e.message);this.phase='failed';}
 }
 tick(){
  if(this.phase!=='saving')return;
  for(const room of this.lobby.rooms.values())if(room.match&&!this.held.has(room.match)){
   owners.set(room.match,this);if(room.match.phase===PHASE.PREP)this.freeze(room.match);
  }
  if(this.phase!=='saving'||[...this.lobby.rooms.values()].some(r=>r.match&&!this.held.has(r.match)))return;
  try{
   const rooms=[...this.lobby.rooms.values()].map(room=>{
    const state={};for(const [k,v]of Object.entries(room))if(!['match','matchCtx','matching','queue'].includes(k))state[k]=v;
    return {state:clone(state),match:room.match?this.held.get(room.match):null};
   });
   const memberIds=new Set(rooms.flatMap(r=>[...r.state.seats.filter(Boolean),...r.state.spectators].filter(s=>!s.isBot&&!s.left).map(s=>s.playerId)));
   const sessions=[...memberIds].map(id=>{
    const s=this.registry.byId(id);if(!s)throw Error('Missing reconnect identity for '+id);
    const state={};for(const [k,v]of Object.entries(s))if(!['ws'].includes(k))state[k]=v;
    return clone(state);
   });
   const bundle={format:CHECKPOINT_FORMAT,id:randomBytes(16).toString('hex'),version:this.version,
    compatibility:this.compatibility,savedAt:Date.now(),rooms,sessions};
   this.receipt=writeCheckpoint(this.filename,bundle);this.phase='ready';
   if(this.timer)clearInterval(this.timer);this.timer=null;
   this.log.info('[maintenance] checkpoint verified; rooms='+rooms.length+', matches='+this.held.size);
  }catch(e){this.errors.push(e.message);this.phase='failed';}
 }
 cancel(){
  if(!['saving','ready','failed'].includes(this.phase))return this.status();
  if(this.timer)clearInterval(this.timer);this.timer=null;
  // A cancelled deployment must never be restored later by an unrelated restart.
  if(fs.existsSync(this.filename))fs.renameSync(this.filename,this.filename+'.cancelled-'+Date.now());
  this.phase='idle';this.lobby.isDraining=this.wasDraining;
  for(const [m,record]of this.held){owners.delete(m);resumePrep(m,record);}
  for(const room of this.lobby.rooms.values())if(!room.match)for(const seat of [...room.seats.filter(Boolean),...room.spectators])if(!seat.connected&&!seat.left)this.lobby.startGrace(room,seat);
  this.held.clear();this.errors=[];return this.status();
 }
 restorePending(){
  if(!this.filename||!fs.existsSync(this.filename))return this.status();
  if(this.lobby.rooms.size||this.registry.size)throw Error('Restore requires an empty server');
  const bundle=readCheckpoint(this.filename);
  const same=bundle.compatibility===this.compatibility&&bundle.version===this.version;
  if(bundle.format!==CHECKPOINT_FORMAT||(!same&&!this.approvedCompatibilities.has(bundle.version+':'+bundle.compatibility)))throw Error('Checkpoint incompatible; keep it and run the previous release or a tested migration');
  if(!Array.isArray(bundle.rooms)||!Array.isArray(bundle.sessions))throw Error('Invalid checkpoint room/session tables');
  const stagedRooms=[];const stagedSessions=[];const seenIds=new Set(),seenTokens=new Set(),seenRooms=new Set();
  try{
   for(const state of bundle.sessions){
    if(typeof state.playerId!=='string'||typeof state.token!=='string'||seenIds.has(state.playerId)||seenTokens.has(state.token))throw Error('Duplicate/invalid checkpoint identity');
    seenIds.add(state.playerId);seenTokens.add(state.token);
    const s=new Session(state);Object.assign(s,state);s.ws=null;s.connected=false;s.disconnectedAt=this.lobby.now();
    s.resumeWindowMs=Math.max(state.resumeWindowMs||0,24*60*60*1000);s.resyncAt=-Infinity;stagedSessions.push(s);
   }
   for(const saved of bundle.rooms){
    const state=saved.state;
    if(typeof state.code!=='string'||seenRooms.has(state.code)||state.content?.vanilla===false||state.content?.vs)throw Error('Invalid/unsupported checkpoint room');
    seenRooms.add(state.code);
    const room=new Room(state.code,state.mode,state.difficulty,state.createdAt,state.random,state.variant);
    Object.assign(room,clone(state));room.disposed=false;room.match=null;room.matchCtx=null;room.matching=null;
    for(const seat of [...room.seats.filter(Boolean),...room.spectators]){
     if(!seat.isBot&&!seat.left&&!seenIds.has(seat.playerId))throw Error('Checkpoint seat has no session');seat.connected=false;
    }
    // The vanilla identity may change only through an explicitly tested/approved migration.
    if(this.lobby.vanilla)room.content=this.lobby.vanilla;
    stagedRooms.push(room);
    if(saved.match){
     const ctx={live:true,ended:false,disposed:false,match:null,lastPublic:null,sharedResult:null,results:new Map()};
     const m=restoreMatch(saved.match,{data:this.lobby.dataFor(room),log:this.log,now:this.lobby.now,
      send:(id,msg)=>ctx.live?this.lobby.matchSend(room,ctx,id,msg):false,
      broadcast:msg=>{if(ctx.live)this.lobby.matchBroadcast(room,ctx,msg);},
      onEnd:summary=>this.lobby.onMatchEnd(room,ctx,summary)});
     if(this.lobby.vanilla)m.cs=this.lobby.vanilla.cs;
     room.match=m;room.matchCtx=ctx;ctx.match=m;owners.set(m,this);this.held.set(m,saved.match);
    }
   }
   for(const s of stagedSessions){
    if(!seenRooms.has(s.roomCode))throw Error('Checkpoint session refers to an unknown room');
    const room=stagedRooms.find(r=>r.code===s.roomCode);
    if(![...room.seats.filter(Boolean),...room.spectators].some(p=>p.playerId===s.playerId&&!p.left))throw Error('Checkpoint session is not a room member');
   }
   // Do not consume the save until the HTTP listener has successfully bound. A failed boot must be retryable.
   this.restoredBundleId=bundle.id;
   for(const s of stagedSessions){this.registry.byPlayerId.set(s.playerId,s);this.registry.byTokenMap.set(s.token,s);}
   for(const room of stagedRooms)this.lobby.rooms.set(room.code,room);
   this.phase='restored';
   // Each match gets a bounded rejoin grace; maintenance is never charged to the prep countdown.
   for(const m of this.held.keys()){
    const timer=setTimeout(()=>{this.rejoinTimers.delete(timer);this.rejoinExpired.add(m);this.tryResume(m,true);},120000);timer.unref?.();this.rejoinTimers.add(timer);
   }
   for(const room of stagedRooms)if(!room.match)for(const seat of [...room.seats.filter(Boolean),...room.spectators])if(!seat.left)this.lobby.startGrace(room,seat);
   this.log.info('[maintenance] restored rooms='+stagedRooms.length+', matches='+this.held.size);
   return this.status();
  }catch(e){for(const room of stagedRooms){owners.delete(room.match);room.match?.dispose();}this.held.clear();throw e;}
 }
 commitRestore(){
  if(this.restoredBundleId){
   fs.renameSync(this.filename,this.filename+'.consumed-'+this.restoredBundleId);this.restoredBundleId=null;
  }
 }
 tryResume(m,timeout=false){
  const record=this.held.get(m);if(!record||this.phase!=='restored')return;
  const expected=record.players.filter(p=>p.state.connected&&!p.state.left&&!p.state.isBot);
  const all=expected.every(p=>m.players.get(p.state.playerId)?.connected);
  const anyone=m.humans().some(p=>p.connected);
  if(!all&&!((timeout||this.rejoinExpired.has(m))&&anyone))return;
  // If nobody returned during grace, keep the match held until its first real reconnect.
  if(!anyone)return;
  this.held.delete(m);owners.delete(m);resumePrep(m,record);
 }
 close(){
  this.closed=true;if(this.timer)clearInterval(this.timer);
  for(const timer of this.rejoinTimers)clearTimeout(timer);this.rejoinTimers.clear();
 }
}
