import {TokenBucket} from './net.js';

const KEY=Symbol.for('sp.spectate-budget-20261027');

// Viewing shares the same resend rate as before, but does not compete with
// loadout/skin syncing or the automatic reconnect state resend.
export function installWatchBudget(network){
 if(network[KEY])return network[KEY];
 const buckets=new WeakMap(),original=network.onFrame;
 network.onFrame=function(conn,data,isBinary){
  let watch=false;
  if(!isBinary){
   try{const msg=JSON.parse(data.toString('utf8'));watch=msg?.t==='g.watch'||msg?.t==='room.spectate';}catch{}
  }
  if(!watch)return original.call(this,conn,data,isBinary);
  let budget=buckets.get(conn);
  if(!budget){budget=new TokenBucket(this.opts.heavyPerSec,this.opts.heavyBurst,this.now());buckets.set(conn,budget);}
  const heavy=conn.heavy;conn.heavy=budget;
  try{return original.call(this,conn,data,isBinary);}
  finally{conn.heavy=heavy;}
 };
 const state={installed:true,rate:network.opts.heavyPerSec,burst:network.opts.heavyBurst};
 Object.defineProperty(network,KEY,{value:state});return state;
}
