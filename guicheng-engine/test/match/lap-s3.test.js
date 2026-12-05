import {RAW} from './init.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Battle} from '../../server/sim/Battle.js';
import {enemyRec} from '../helpers/battleHarness.js';
import {makeMatch,give,legalTileFor} from './harness.js';
import {PHASE} from '../../shared/constants.js';
const gold='chess_char_6_06_b';
const custom=RAW.config.version.id.endsWith('F');
for(const clientCombat of [false,true])test('R14 elite Lappland S3 kills '+(clientCombat?'client':'server'),()=>{
 const h=makeMatch({mode:'coop',difficulty:'HARD',humans:2,seed:991,fake:true,data:RAW,clientCombat}).start();
 const m=h.m,drive=pred=>h.drive(pred,{band:'band_sarkazb'});
 try{
  drive(()=>m.phase===PHASE.PREP&&m.round===14);
  const ps=h.ps('p_1');
  ps.board.clear();ps.hand.fill(null);ps.temp.fill(null);
  ps.layers={siracusaShip:10};ps.bondCountBonus.siracusaShip=3;ps.lp=30;ps.recompute();
  give(m,ps,gold,'board',legalTileFor(m,ps,gold));
  const fields=[];
  class Real extends Battle{
   constructor(opts){
    // Delay the wave so the leader does not KO her before the drones arrive.
    super({...opts,spawns:opts.spawns.map(s=>({...s,time:(s.time||0)+20}))});
    const rec={battle:this,casts:0,total:0,kills:0,trace:[]};fields.push(rec);
    let seeded=false;
    this.on('deploy',({unit:u})=>{
     if(seeded||u.def?.raw?.chessId!==gold)return;
     seeded=true;u.skill.sp=u.skill.spCost;
     for(let i=0;i<6;i++)this.spawnEnemy('enemy_test',{def:enemyRec({hp:10,speed:0.65}),pos:[u.tileR,u.tileC-1],routeIndex:0});
    });
    this.on('skillStart',({unit})=>{if(unit?.def?.raw?.chessId===gold)rec.casts++});
    this.on('kill',({killer})=>{if(killer?.def?.raw?.chessId===gold){rec.total++;if(killer.skill.active)rec.kills++}});
    const add=this.addLayers.bind(this);
    this.addLayers=(pid,id,...args)=>{
     const n=add(pid,id,...args);
     if(pid==='p_1'&&id==='siracusaShip'&&n)rec.trace.push(this.getPlayer(pid).bonds[id].layers);
     return n;
    };
   }
  }
  m.BattleClass=Real;if(h.clients)for(const c of h.clients.values())c.o.BattleClass=Real;
  const rejected=m.verifyStats.rejected;
  drive(()=>m.phase===PHASE.FINAL_ASSAULT);
  drive(()=>m.phase!==PHASE.FINAL_ASSAULT||h.ended!=null);
  const {casts,total,kills,trace}=fields.find(f=>f.battle.time>0);
  console.log({casts,total,kills,trace,settled:ps.layers.siracusaShip});
  assert.equal(m.verifyStats.rejected,rejected);
  assert.ok(casts>=1&&kills>=1);
  assert.equal(total,6);
  assert.deepEqual(trace,custom?[]:[14,18,22,26,30,34]);
  assert.equal(ps.layers.siracusaShip,trace.at(-1)??10);
 }finally{m.dispose()}
});
