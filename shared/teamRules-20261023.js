// Stable squads follow seat order. Quads first when divisible; otherwise equal triples where possible.
// A remaining pair rebalances the final quad into two triples (10 -> 4+3+3); an unmatched singleton stays separate.
export function squadSizes(n){
 n=Math.max(0,Math.min(20,Math.trunc(n)||0));if(!n)return [];if(n<=4)return[n];
 if(n%4===0)return Array(n/4).fill(4);if(n%3===0)return Array(n/3).fill(3);
 const sizes=Array(Math.floor(n/4)).fill(4),left=n%4;
 if(left===2&&sizes.length){sizes.pop();sizes.push(3,3);}else if(left)sizes.push(left);return sizes;
}
export function makeSquads(players){
 const sorted=players.slice().sort((a,b)=>a.seat-b.seat),out=[];let start=0;
 for(const n of squadSizes(sorted.length)){out.push(sorted.slice(start,start+n).map(p=>p.playerId));start+=n;}return out;
}
export const squadOf=(m,id)=>m?.rules20261023===true?(m.squads||[]).find(g=>g.includes(id))||[id]:[id];
