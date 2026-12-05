import {Room} from './lobby.js';
import {C2S} from '../shared/protocol.js';
import {sendSession} from './net.js';
import {makeSquads} from '../shared/teamRules-20261023.js';
import {Match as LegacyMatch} from './match-ten-20261022/Match.js';
import {Match as NewMatch} from './match-twenty-20261023/Match.js';
export {LegacyMatch,NewMatch};
const KEY=Symbol.for('sp.twenty-room-20261023'),STATE=Symbol.for('sp.twenty-room-state-20261023');
export function installTwentyRoom(lobby){
 if(lobby[KEY])return lobby[KEY];
 const original={handleMessage:lobby.handleMessage,MatchClass:lobby.MatchClass,setMaxSeats:lobby.setMaxSeats,broadcastState:lobby.broadcastState};
 const capable=s=>!!s&&!!s.ws&&s.twentyRulesWs===s.ws;
 const fail=(s,text)=>{sendSession(s,{t:'m.toast',kind:'error',text});return{error:'BAD_MSG',detail:'TWENTY:'+text};};
 const readyRoom=room=>room.seats.filter(p=>p&&!p.isBot).every(p=>capable(lobby.registry.byId(p.playerId)));
 C2S['room.setMaxSeats']={n:v=>Number.isInteger(v)&&v>=4&&v<=20};
 C2S['room.removeBot']={seat:v=>Number.isInteger(v)&&v>=0&&v<20};
 if(C2S['room.kick'])C2S['room.kick']={...C2S['room.kick'],seat:v=>Number.isInteger(v)&&v>=0&&v<20};
 if(!Room.prototype[STATE]){const old=Room.prototype.toState;Room.prototype.toState=function(...args){return {...old.apply(this,args),twentyRules:this.twentyRules===true,...(this.twentyRules?{squads:makeSquads(this.seats.filter(Boolean))}:{})};};Object.defineProperty(Room.prototype,STATE,{value:old,configurable:true});}
 lobby.broadcastState=function(room,...args){if(room.match?.match?.rules20261023||room.match?.rules20261023)room.twentyRules=true;return original.broadcastState.call(this,room,...args);};
 lobby.setMaxSeats=function(session,{n}={}){
  const room=this.roomOf(session);
  if(!room||room.hostId!==session.playerId||room.crisis||room.match||room.mode==='solo')return original.setMaxSeats.call(this,session,{n});
  if(!Number.isInteger(n)||n<4||n>20)return fail(session,'人数上限需为 4～20');
  if(n<room.seats.length&&room.seats.slice(n).some(Boolean))return fail(session,`请先移出 ${n+1} 号位之后的博士或 AI`);
  if(!capable(session)||!readyRoom(room))return fail(session,'启用新版分队前，请让房间成员刷新游戏页面后重新加入');
  if(room.modded&&n>10)return fail(session,'非官方玩法需先切回原版，再创建 20 人房间');
  room.twentyRules=!room.modded;
  if(n===room.seats.length){this.broadcastState(room);return{ok:true};}
  this.dropReplay(room,session.playerId);if(n>room.seats.length)room.seats.push(...Array(n-room.seats.length).fill(null));else room.seats.length=n;
  if(n>4&&room.matching)this.matchmaker.cancelRoomQueue(room);
  for(const p of room.seats)if(p&&!p.isBot&&p.playerId!==room.hostId)p.ready=false;
  this.broadcastState(room);this.broadcastLobbyStats();return{ok:true};
 };
 lobby.handleMessage=async function(session,msg,...args){
  if(msg.twentyRules===1)session.twentyRulesWs=session.ws;
  const room=['room.join','room.spectate'].includes(msg.t)?this.getRoom(String(msg.code||'').trim().toUpperCase()):this.roomOf(session);
  if(room?.twentyRules&&['room.join','room.spectate','room.ready','room.start'].includes(msg.t)&&!capable(session))return fail(session,'该房间使用新版分队和联防接力，请刷新游戏页面后再加入');
  if(msg.t==='room.start'&&room?.twentyRules&&!readyRoom(room))return fail(session,'房间中有成员尚未更新，请刷新页面后重新准备');
  const result=await original.handleMessage.call(this,session,msg,...args);
  if(msg.t==='room.create'&&result?.ok&&capable(session)){const created=this.roomOf(session);if(created&&!created.crisis&&created.mode==='coop'&&!created.modded){created.twentyRules=true;this.broadcastState(created);}}
  return result;
 };
 class RoutedMatch{constructor(opts){const room=lobby.getRoom(opts.roomCode);return (room?.twentyRules||opts.twentyRules===true)?new NewMatch({...opts,twentyRules:true}):new LegacyMatch(opts);}}
 lobby.MatchClass=RoutedMatch;
 const state={original,RoutedMatch,NewMatch,LegacyMatch};Object.defineProperty(lobby,KEY,{value:state,configurable:true});return state;
}
