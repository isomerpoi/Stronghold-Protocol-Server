import {RAW} from './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Battle} from '../../server/sim/Battle.js';
import {makeBattle,enemyRec} from '../helpers/battleHarness.js';
import {makeMatch,give,legalTileFor} from './harness.js';
import {PHASE} from '../../shared/constants.js';
const custom=RAW.config.version.id.endsWith('F');
const gold='chess_char_6_06_b', ally='chess_char_1_18_a';
for(const [name,memberKills,active,grade,expected] of [
 ['elite kills',false,true,'b',40],['other member kills',true,true,'b',40],
 ['inactive',false,false,'b',0],['normal self',false,true,'a',20],['normal teammate',true,true,'a',0]
])test(name,()=>{
 const units=[{chessId:'chess_char_6_06_'+grade,row:memberKills?12:10,col:memberKills?3:7,dir:0},
              {chessId:ally,row:9,col:memberKills?8:5,dir:0}];
 const h=makeBattle({units,bonds:{siracusaShip:{active,count:active?3:1,tier:active?1:0,layers:10}},
   defs:{enemies:{enemy_test:enemyRec({hp:20,speed:0.65})}},enemies:[{key:'enemy_test',count:15,interval:1}]});
 const kills=[];h.b.on('kill',({killer})=>kills.push(killer?.uid));
 const r=h.runToEnd(65);
 assert.equal(r.errors,0);
 assert.ok(kills.filter(uid=>uid===(memberKills?2:1)).length>=10,JSON.stringify(kills));
 const gain=custom?0:expected;
 assert.equal(r.perPlayer.p1.layerGains.siracusaShip??0,gain);
 assert.equal(h.b.getPlayer('p1').bonds.siracusaShip.layers,10+gain);
});
for(const clientCombat of [false,true])test('R14 two-player '+(clientCombat?'client':'server'),()=>{
 const h=makeMatch({mode:'coop',difficulty:'HARD',humans:2,seed:991,fake:true,data:RAW,clientCombat}).start();
 const m=h.m,drive=pred=>h.drive(pred,{band:'band_sarkazb'});
 try{
  drive(()=>m.phase===PHASE.PREP&&m.round===14);
  const ps=h.ps('p_1');
  ps.board.clear();ps.hand.fill(null);ps.temp.fill(null);
  ps.layers={siracusaShip:10};ps.bondCountBonus.siracusaShip=6;ps.lp=30;ps.recompute();
  for(const id of [gold,ally])give(m,ps,id,'board',legalTileFor(m,ps,id));
  const replicas=[];
  class Real extends Battle{
   constructor(...args){
    super(...args);
    // Give each operator a guaranteed last hit. Use the engine's damage and kill hooks.
    const seen=new Set(),live=[];
    replicas.push(live);
    this.on('deploy',({unit:u})=>{
     if(u.ownerId!=='p_1'||seen.has(u.uid)||![gold,ally].includes(u.def?.raw?.chessId))return;
     seen.add(u.uid);
     const target=this.spawnEnemy('enemy_test',{def:enemyRec({hp:10}),routeIndex:0});
     this.dealDamage({source:u,target,amount:500,type:'true'});
     live.push([u.def.raw.chessId,this.getPlayer('p_1').bonds.siracusaShip.layers]);
    });
   }
  }
  m.BattleClass=Real;if(h.clients)for(const c of h.clients.values())c.o.BattleClass=Real;
  const rejected=m.verifyStats.rejected;
  drive(()=>m.phase===PHASE.FINAL_ASSAULT);
  drive(()=>m.phase!==PHASE.FINAL_ASSAULT||h.ended!=null);
  assert.equal(m.verifyStats.rejected,rejected);
  assert.equal(replicas.length,clientCombat?2:1);
  for(const live of replicas)assert.deepEqual(live.map(x=>x[1]),custom?[10,10]:[14,18]);
  assert.ok(ps.layers.siracusaShip>=(custom?10:18));
  assert.equal(ps.layers.siracusaShip-10,m.lastResults.get('p_1').layerGains.siracusaShip??0);
  assert.equal(m.lastResults.get('p_0').layerGains.siracusaShip??0,0);
 }finally{m.dispose()}
});
