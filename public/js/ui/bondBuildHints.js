// Explicit player selections only; viewing another field never changes the tracked bonds.
export function trackedShopBonds(ids, getBond, {offBonds=null,states=null}={}) {
  const disabled=new Set((Array.isArray(states)?states:[]).filter(b=>b?.off).map(b=>b.bondId));
  const result=new Map();
  for(const id of new Set(Array.isArray(ids)?ids:[])){
    const rec=typeof id==='string'?getBond(id):null;
    if(!rec||offBonds?.has(id)||disabled.has(id))continue;
    result.set(id,{id,name:rec.name||id});
  }
  return result;
}
export function shopBondMatches(chess, targets) {
  return [...new Set(Array.isArray(chess?.bonds)?chess.bonds:[])].filter(id=>targets.has(id)).map(id=>targets.get(id));
}

// Compatibility for a shop module already fetched during a static rollout. New shops use explicit targets above.
// Infer from the shop owner's private state only; viewing a teammate must not change these hints.
export function pursuedShopBonds(priv, getChess, getBond, {offBonds=null,pieceBonds=(rec)=>rec?.bonds}={}) {
  const states=new Map((Array.isArray(priv?.bonds)?priv.bonds:[]).filter(b=>b&&typeof b.bondId==='string').map(b=>[b.bondId,b]));
  const owned=new Map();
  for(const list of [priv?.board,priv?.hand])for(const piece of Array.isArray(list)?list:[]){
    if(piece?.kind!=='chess'||typeof piece.id!=='string')continue;
    const record=getChess(piece.id);if(!record)continue;
    const base=record.baseId||record.diyFor||piece.id.replace(/_b$/,'_a');
    const ids=pieceBonds(record,piece);
    for(const id of Array.isArray(ids)?ids:[]){if(typeof id!=='string')continue;if(!owned.has(id))owned.set(id,new Set());owned.get(id).add(base);}
  }
  const result=new Map();
  for(const id of new Set([...states.keys(),...owned.keys()])){
    const state=states.get(id),record=getBond(id);if(!record||state?.off||offBonds?.has(id))continue;
    const held=owned.get(id)?.size||0,count=Number(state?.count)||0,layers=Number(state?.layers)||0;
    if(held>=2||count>=2||(state?.active&&(count>0||held>0))||(layers>0&&(count>0||held>0)))result.set(id,{id,name:record.name||id});
  }
  return result;
}
