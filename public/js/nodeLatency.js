import {selectPlacement} from '/client-shared/unifiedRegion-20261024.js';
import { GAME_NODES, PRIORITY_NODE_IDS } from '/client-shared/serverSelection.js';
import { createStore } from '/js/store.js';
import { DIRECT_ENDPOINTS, proxyWsUrl, rememberDirectFailure } from '/js/directTransport.js';
import { admittedNodes, creationLoad } from '/js/nodeLoad.js';

const PREF = 'sp.pref.node-selection';
const known = id => GAME_NODES.some(n => n.id === id);
function savedMode() { try { const s=localStorage.getItem(PREF);return s==='auto'||known(s)?s:'auto'; } catch { return 'auto'; } }
export const latencyStore = createStore({ mode:savedMode(), results:{}, testing:false, checkedAt:0 });
export function selectNodeMode(mode) {
  if (mode !== 'auto' && !known(mode)) return;
  try { localStorage.setItem(PREF,mode); } catch {}
  latencyStore.set({mode});
}
export const selectedNodeMode = () => latencyStore.get().mode;
export const median = a => { const b=[...a].sort((x,y)=>x-y);return b.length?b[Math.floor(b.length/2)]:Infinity; };

// Unauthenticated, bounded pings only: no hello, identity token or resource proof is sent.
export function probeSocket(url,{WebSocketImpl=globalThis.WebSocket,now=()=>performance.now(),timeout=2400,connectTimeout=6000}={}) {
  return new Promise(resolve=>{
    let ws,finished=false,pending=null,follow,timer;const samples=[];
    const done=ok=>{if(finished)return;finished=true;clearTimeout(timer);clearTimeout(follow);if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close()}catch{}}
      resolve(ok?{available:true,ping:Math.round(median(samples)),jitter:Math.round(Math.max(...samples)-Math.min(...samples))}:{available:false});};
    const send=()=>{clearTimeout(timer);timer=setTimeout(()=>done(false),timeout);pending=now();try{ws.send(JSON.stringify({t:'ping',c:pending}));}catch{done(false)}};
    timer=setTimeout(()=>done(false),connectTimeout);
    try { ws=new WebSocketImpl(url,['sp-skin-delta-v1']); } catch { done(false);return; }
    ws.onopen=send;
    ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}if(m.t!=='pong'||m.c!==pending)return;
      const rtt=now()-pending;if(!Number.isFinite(rtt)||rtt<0)return;samples.push(rtt);pending=null;
      if(samples.length>=3)done(true);else follow=setTimeout(send,70);};
    ws.onerror=()=>done(false);ws.onclose=()=>done(false);
  });
}
let running;
export async function measureNodes(force=false) {
  const state=latencyStore.get();if(!force&&Date.now()-state.checkedAt<120000)return state.results;
  if(running)return running;
  latencyStore.set({testing:true});
  running=(async()=>{
    const results={};
    await Promise.all(GAME_NODES.map(async n=>{
      const direct=DIRECT_ENDPOINTS[n.id];let r=direct?await probeSocket(direct+'?build=fp100-upstream024-20261011'):null;
      if(r?.available)r={...r,transport:'direct'};
      else {if(direct)rememberDirectFailure(direct);r={...await probeSocket(proxyWsUrl(location,n.id)),transport:'proxy'};}
      results[n.id]=r;latencyStore.set({results:{...latencyStore.get().results,[n.id]:r}});
    }));
    latencyStore.set({results,checkedAt:Date.now()});return results;
  })().finally(()=>{running=null;latencyStore.set({testing:false})});
  return running;
}
// The four featured nodes are preferred. Compare measured RTT directly; load only breaks exact ties.
export function chooseMeasuredNode(nodes,results,mode='auto') {return selectPlacement(nodes.filter(n=>mode!=='auto'||(results[n.id]?.available&&Number.isFinite(results[n.id].ping))),results,mode);}
