import { isCompositeStage, playerRegionId } from '../../shared/regions.js';

export const relayEnabled = m => !m.isSolo && (m.rules20261023 || isCompositeStage(m.stage));

export function nextRelayHelpers(m, pending) {
  const first = pending.shift();
  if (!first) return [];
  if (!isCompositeStage(m.stage)) {
    const region = playerRegionId(m.stage, first.seat);
    const i = pending.findIndex(ps => playerRegionId(m.stage, ps.seat) !== region);
    return i < 0 ? [first] : [first, pending.splice(i, 1)[0]];
  }
  const second = pending.shift();
  return second ? [first, second] : [first];
}
export function beginRelay(m,plan){
 if(!relayEnabled(m)||!Array.isArray(plan.relayPending)||m._twentyRelay)return;
 m._twentyRelay={root:plan,current:plan,pending:plan.relayPending.slice(),used:plan.helpers.slice(),stats:{},step:1,total:1+Math.ceil(plan.relayPending.length/2)};
}
export function completeRelay(m,plan,res){
 const state=m._twentyRelay;if(!state||state.current!==plan)return false;
 const residual=[],spawns=m.fields.flatMap(f=>f.spec?.spawns||f.opts?.spawns||f.battle?.opts?.spawns||[]);
 if(!res||res.synthetic)residual.push(...plan.leaked);
 else{
  for(const pp of Object.values(res.perPlayer||{}))for(const l of pp.leaked||[]){
   if(!l||l.counted===false||l.uniteRuntime||!l.sourcePlayerId)continue;
   const before=plan.leaked.find(x=>x.enemyKey===l.enemyKey&&x.sourcePlayerId===l.sourcePlayerId);
   residual.push({...before,...l,mods:l.mods?{...l.mods}:null});
  }
  const seen=new Set();
  for(const u of res.unspawned||[]){
   if(!u?.sourcePlayerId)continue;
   const i=spawns.findIndex((s,i)=>!seen.has(i)&&s.enemyKey===u.enemyKey&&s.sourcePlayerId===u.sourcePlayerId&&Math.abs((s.time||0)-(u.time||0))<1e-5);if(i>=0)seen.add(i);
   const before=plan.leaked.find(x=>x.enemyKey===u.enemyKey&&x.sourcePlayerId===u.sourcePlayerId);
   residual.push({...before,...u,mods:i>=0?{...(spawns[i].mods||{})}:{...(before?.mods||{})},counted:true});
  }
 }
 for(const [id,pp]of Object.entries(res?.perPlayer||{})){
  const old=state.stats[id]||{};const next={...old,...pp,leaked:[]};
  for(const key of ['coins','killed','creditedKills','damageDealt','healingDone','deaths'])next[key]=(Number(old[key])||0)+(Number(pp[key])||0);
  state.stats[id]=next;
 }
 state.pending = state.pending.filter(p => p.alive && !p.left);
 const next = nextRelayHelpers(m, state.pending);
 if(residual.length&&next.length){
  state.step++;state.used.push(...next);
  const fieldId='u'+state.step,g={fieldId,helpers:next,leakers:state.root.leakers,leaked:residual};
  const following={...state.root,...g,groups:[g],relayPending:undefined};state.current=following;
  m.tickerText(`联防接力：第 ${state.step} 组接防，剩余 ${residual.length} 名敌人保留当前生命值`,5);
  m.startUnite(following);return true;
 }
 const result={perPlayer:state.stats,unspawned:[]};
 if(residual.length){const id=plan.helpers[0]?.playerId||state.used[0]?.playerId;if(id){result.perPlayer[id]||={};result.perPlayer[id].leaked=residual;}}
 state.root.helpers=state.used;m._twentyRelay=null;
 m.settle(state.root,result);return true;
}
