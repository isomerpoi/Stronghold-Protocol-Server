// Maintenance checkpoints are made at a PREP boundary, never from a running battle.
// Runtime closures, socket handles and timers are reconstructed, not serialized.
import fs from 'node:fs';
import path from 'node:path';
import {serialize, deserialize} from 'node:v8';
import {createHash, randomBytes} from 'node:crypto';
import {Match} from './match/Match.js';
import {PHASE} from '../shared/constants.js';
import {RANDOM_MODE} from '../shared/randomMode.js';
import {createRng} from './sim/rng.js';

export const CHECKPOINT_FORMAT = 1;
const sha = b => createHash('sha256').update(b).digest('hex');
const heldSince = new WeakMap();
export function restoreCheckpointRng(state) {
 if (!Number.isInteger(state) || state<0 || state>0xffffffff) throw Error('Invalid RNG checkpoint');
 if (state!==0) return createRng(state);
 // createRng(0) means a new default seed. Reach the real zero position from its predecessor instead.
 const rng=createRng((-0x6d2b79f5)>>>0);rng();return rng;
}
const RNG_KEYS = ['rngSetup','rngShop','rngWaves','rngDraft','rngBots','rngMeta','rngRandom','rngLeader'];
const MATCH_RUNTIME = new Set(['bot','externalAI','simPool','_testTrace','_testCommands','opts','log','data','gd','ds','registry','dispatcher','BattleClass','sched','ownsScheduler',
 'sendFn','broadcastFn','onEndFn','players','order','pool','itemPool','_rmBudgetMgr','_timers','_privDirty',
 'fields','runner','pacer','_rmEffect','_phaseTimer','_infoAdvanceTimer','_turnTimer','_pubTimer','_bossPubTimer',
 '_progressTimer','_bossClock','_poolTimer','_rehearsalTasks',...RNG_KEYS]);
const PLAYER_RUNTIME = new Set(['m','gd','diyStock','_deployMap','_lastPriv']);
const OPTS = ['roomCode','mode','difficulty','random','variant','modeId','aiPicksLast','allowDuplicateStrategies','independentShopPool','crisis','hostId','seed','matchNo',
 'twentyRules','cs','vs','requireCs','battleContent','timerScale','combatSpeed','botRehearsal','botSliceMs','clientCombat',
 'verify','headlessSliceMs','botRehearsalDelegate','botRehearsalDelegateMs'];

function plainState(object, excluded = new Set()) {
 const out = {};
 for (const [key,value] of Object.entries(object)) {
  if (!excluded.has(key)) out[key] = value;
 }
 return out;
}
function assertPortable(value, seen = new Set(), at = 'root') {
 if (typeof value === 'function' || typeof value === 'symbol') throw Error('Checkpoint contains a runtime function at '+at);
 if (!value || typeof value !== 'object' || seen.has(value)) return;
 seen.add(value);
 if (value instanceof Map) {for (const [k,v] of value) {assertPortable(k,seen,at+'.mapKey');assertPortable(v,seen,at+'.mapValue');}return;}
 if (value instanceof Set) {for (const v of value) assertPortable(v,seen,at+'.setValue');return;}
 if (!Array.isArray(value) && Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) {
  throw Error('Unsupported checkpoint object at '+at+': '+value.constructor?.name);
 }
 for (const [k,v] of Object.entries(value)) assertPortable(v,seen,at+'.'+k);
}
const copy = value => {assertPortable(value);return deserialize(serialize(value));};

/** Never call during BATTLE: safe update waits until the current wave has settled. */
export function checkpointMatch(m, {now = m.sched.now()} = {}) {
 if (m.phase!==PHASE.PREP || m.ended || m.disposed || m.hosted || m.requireCs) throw Error('Match is not at a supported PREP checkpoint');
 if (m.order.some(p=>p.isBot) || m._rehearsalTasks.size) throw Error('AI/delegated jobs cannot be checkpointed');
 const options = {};
 for (const key of OPTS) if (m.opts[key]!==undefined) options[key]=m.opts[key];
 const record = {
  format:CHECKPOINT_FORMAT, savedAt:now, remainingMs:Math.max(0,m.deadline-now), untimed:!m.deadline,
  options, state:plainState(m,MATCH_RUNTIME),randomEffectId:m._rmEffect?.id??null,
  players:m.order.map(p=>({state:plainState(p,PLAYER_RUNTIME),diyStock:plainState(p.diyStock)})),
  pool:plainState(m.pool,new Set(['gd'])),itemPool:plainState(m.itemPool,new Set(['gd','players'])),
  budget:m._rmBudgetMgr?plainState(m._rmBudgetMgr,new Set(['m'])):null,
  rng:Object.fromEntries(RNG_KEYS.map(key=>[key,m[key].state()])),
 };
 return copy(record);
}

/** Call with new socket send/broadcast/end callbacks. Returns held PREP state, with no running timers. */
export function restoreMatch(record, runtime) {
 if (record?.format!==CHECKPOINT_FORMAT || record.state?.phase!==PHASE.PREP) throw Error('Unsupported match checkpoint format/phase');
 const saved=copy(record);
 const seats=saved.players.map(({state:p})=>({seat:p.seat,playerId:p.playerId,name:p.name,isBot:p.isBot,
  connected:false,loadout:p.loadout,ops:p.ops,notOwned:p.standIns,diy:p.diy,skins:p.skins}));
 const m=new Match({...saved.options,...runtime,seats});
 try {
  Object.assign(m,saved.state);
  m.rules20261022 = saved.state.rules20261022 === true;
  m.rules20261023 = saved.state.rules20261023 === true;
  if(saved.randomEffectId){m._rmEffect=RANDOM_MODE.roundEffects.find(e=>e.id===saved.randomEffectId);if(!m._rmEffect)throw Error('Missing random-mode effect in this release');}
  m.disposed=false;m.ended=false;m._prepEndQueued=false;m.fields=[];m.runner=null;m.pacer=null;
  for (const {state,diyStock} of saved.players) {
   const p=m.players.get(state.playerId);Object.assign(p,state);
   // setDiy rebuilds the per-player GameData view's closures against the new instance.
   p.setDiy(state.diy);Object.assign(p.diyStock,diyStock);p.connected=false;p._lastPriv=null;p._deployMap=null;
  }
  Object.assign(m.pool,saved.pool);Object.assign(m.itemPool,saved.itemPool);
  if (saved.budget) {if (!m._rmBudgetMgr) throw Error('Missing random-mode budget manager');Object.assign(m._rmBudgetMgr,saved.budget);}
  for (const key of RNG_KEYS) m[key]=restoreCheckpointRng(saved.rng[key]);
  m.startedAt+=m.sched.now()-saved.savedAt;m.deadline=0;
  m._lastPubJson='';m._lastPubAt=-Infinity;m._pubDirty=false;m._privDirty.clear();
  heldSince.set(m,m.sched.now());
  return m;
 } catch (e) {m.dispose();throw e;}
}

/** Freeze only after a successfully serializable snapshot has been obtained. */
export function freezePrep(m) {
 const record=checkpointMatch(m);
 for (const timer of [...m._timers]) m.cancel(timer);
 for (const key of ['_phaseTimer','_infoAdvanceTimer','_turnTimer','_pubTimer','_bossPubTimer','_progressTimer','_poolTimer']) m[key]=null;
 m._prepEndQueued=false;m.deadline=0;
 heldSince.set(m,m.sched.now());
 return record;
}
export function resumePrep(m, record) {
 if (m.phase!==PHASE.PREP || m.disposed || m.ended) throw Error('Invalid maintenance resume state');
 m.startedAt+=Math.max(0,m.sched.now()-(heldSince.get(m)??m.sched.now()));heldSince.delete(m);
 // Keep the exact remaining prep budget; maintenance downtime does not consume it.
 if (!record.untimed) m.setDeadline(Math.max(0.001,record.remainingMs/1000/Math.max(m.timerScale,0.001)),()=>m.prepDeadline());
 m.markPublic();for (const p of m.order) m.markPrivate(p);m.flush(true);m.maybeEndPrep();
}

/** Restricted on-disk save. Tokens are private: callers must never expose payloads via HTTP/logs. */
export function writeCheckpoint(filename, value) {
 const payload=serialize(value);
 const envelope=serialize({format:CHECKPOINT_FORMAT,sha256:sha(payload),payload});
 fs.mkdirSync(path.dirname(filename),{recursive:true,mode:0o700});
 const temp=filename+'.'+randomBytes(6).toString('hex')+'.tmp';
 try {
  const fd=fs.openSync(temp,'wx',0o600);
  try {fs.writeFileSync(fd,envelope);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  readCheckpoint(temp); // Verify the actual persisted bytes before replacing a known-good checkpoint.
  if (fs.existsSync(filename)) {fs.copyFileSync(filename,filename+'.previous');fs.chmodSync(filename+'.previous',0o600);}
  fs.renameSync(temp,filename);
  if (process.platform!=='win32') {const fd=fs.openSync(path.dirname(filename),'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 } finally {try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
 return {bytes:envelope.byteLength,sha256:sha(payload)};
}
export function readCheckpoint(filename) {
 const envelope=deserialize(fs.readFileSync(filename));
 if (envelope.format!==CHECKPOINT_FORMAT || !Buffer.isBuffer(envelope.payload) || sha(envelope.payload)!==envelope.sha256) throw Error('Checkpoint checksum/format mismatch');
 return deserialize(envelope.payload);
}
