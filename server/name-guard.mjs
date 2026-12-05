import fs from'node:fs';
const canonical=v=>{const raw=String(v||'').normalize('NFKC').toLowerCase();return raw.replace(/[\p{Cf}\p{Z}\p{P}\p{S}]/gu,'')||raw.replace(/\p{Cf}/gu,'').trim();};
export function installNameGuard(network,{policyFile,observationsFile,node,intervalMs=10000}){
 if(network._nameGuard?.version===3)return network._nameGuard;
 network._nameGuard?.dispose();
 let banned=new Set(),raw=null,lastObservation=0,healthy=true;const original=network.onHelloMsg;
 const safe=id=>'博士'+String(id||'').slice(-4);
 const read=()=>{try{const next=fs.readFileSync(policyFile,'utf8');if(next===raw)return false;const p=JSON.parse(next);if(p.version!==1||!Array.isArray(p.bannedNames)||p.bannedNames.length>5000||p.bannedNames.some(x=>typeof x!=='string'||x.length>64))throw Error('bad policy');banned=new Set(p.bannedNames);raw=next;healthy=true;return true;}catch(e){if(e.code==='ENOENT'){healthy=true;return false;}healthy=false;network.log?.warn?.('[names] invalid policy retained');return false;}};
 network.onHelloMsg=function(conn,msg,now){if(banned.has(canonical(msg.name)))msg={...msg,name:safe(conn.session?.playerId)};return original.call(this,conn,msg,now);};
 const poll=()=>{
  if(network.closed)return;
  const changed=read();
  if(changed||banned.size)for(const session of network.registry.byPlayerId.values()){
   if(!banned.has(canonical(session.name)))continue;const fallback=safe(session.playerId);session.name=fallback;
   const room=network.handler.roomOf?.(session);const seat=room?.seatOf?.(session.playerId)||room?.spectatorOf?.(session.playerId);if(seat)seat.name=fallback;
   const player=room?.match?.players?.get?.(session.playerId);if(player){player.name=fallback;room.match.flush?.(true);}
   if(room)network.handler.broadcastState?.(room);
   const conn=network.conns.get(session.ws);if(conn&&session.connected)original.call(network,conn,{name:fallback,version:1},network.now());
  }
  if(observationsFile&&Date.now()-lastObservation>=20000){lastObservation=Date.now();const rows=[...network.registry.byPlayerId.values()].filter(s=>s.connected).slice(0,2500).map(s=>({node,playerId:s.playerId,name:s.name,seenAt:Date.now()}));try{const tmp=observationsFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify({node,seenAt:Date.now(),rows}),{mode:0o600});fs.renameSync(tmp,observationsFile);}catch{network.log?.warn?.('[names] observation save failed');}}
 };
 const safePoll=()=>{try{poll();}catch{healthy=false;network.log?.warn?.('[names] update failed; retained policy, retrying');}};
 safePoll();const timer=setInterval(safePoll,intervalMs);timer.unref?.();network._nameGuard={version:3,poll:safePoll,stats:()=>({banned:banned.size,healthy}),dispose(){clearInterval(timer);network.onHelloMsg=original;delete network._nameGuard;}};return network._nameGuard;
}
