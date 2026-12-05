export const REGION_NODES=Object.freeze(['hongkong','hongkong2','server3','server4','server5','server6','server7','server8']);
export const PRIMARY_GAME_NODES=Object.freeze(['server5','server6','server7','server8']);
export function publicRoomCode(node,code){
 const index=REGION_NODES.indexOf(node),value=String(code||'').trim().toUpperCase();
 return index>=0&&/^[A-Z0-9]{4}$/.test(value)?String(index+1)+value:value;
}
export function parsePublicRoomCode(input){
 let code=String(input||'').trim();try{if(code.includes('://'))code=new URL(code).searchParams.get('room')||'';}catch{return null;}
 code=code.toUpperCase().replace(/[\s-]/g,'');
 if(/^[1-8][A-Z0-9]{4}$/.test(code))return{node:REGION_NODES[Number(code[0])-1],code:code.slice(1),publicCode:code};
 if(/^[A-Z0-9]{4}$/.test(code))return{node:null,code,publicCode:code};
 return null;
}
export function placementScore(node,measurements={}){
 const sample=measurements[node.id],pressure=node.pressure||{},cpus=Number(node.capacity?.cpus)||2;
 if(!node.available||node.eligible===false||sample?.available===false)return Infinity;
 const ping=Number.isFinite(sample?.ping)?Math.max(0,Math.min(5000,sample.ping)):200;
 return ping+Math.min(200,Math.max(0,sample?.jitter||0))*.35
  +Math.max(0,pressure.cpuPercent||0)*.9+Math.max(0,pressure.loopLagMs||0)*2
  +Math.max(0,(pressure.memoryPercent||0)-70)*4+(node.matches||0)/cpus*1.2
  +(PRIMARY_GAME_NODES.includes(node.id)?0:60)+(node.id==='hongkong'?100:0);
}
export function selectPlacement(nodes,measurements={},mode='auto'){
 if(mode!=='auto')return nodes.find(n=>n.id===mode&&n.available)?.id||null;
 return nodes.map(n=>({id:n.id,score:placementScore(n,measurements)})).filter(n=>Number.isFinite(n.score)).sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id))[0]?.id||null;
}
