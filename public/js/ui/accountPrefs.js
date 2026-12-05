import { loadPref, savePref, onPrefChange } from '/js/store.js';
import { setEntries, setOpsMap, setNotOwned, setDiyPicks } from '/js/ui/loadoutSync.js';
import { parseStored, parseStoredOps } from '/js/ui/loadoutModel.js';
import { parseStoredOwnership } from '/js/ui/ownershipModel.js';
import { parseStoredDiy } from '/js/ui/diyModel.js';
import { setSkins } from '/js/ui/skins.js';
import { updateSettings } from '/js/ui/settings.js';
import { sanitizeSettings } from '/js/ui/gameLogic/settings.js';
import { switchLang } from '/js/ui/lang.js';
const KEYS=['loadout','ownership','diy','skins','settings','lang'];
const defaults=()=>({loadout:{v:1,entries:{},ops:{}},ownership:{v:1,notOwned:[]},diy:{v:1,picks:{}},skins:{},settings:sanitizeSettings(null),lang:'zh'});
const snapshot=()=>Object.fromEntries(KEYS.map(k=>[k,loadPref(k,defaults()[k])]));
export function startAccountPrefs({api,currentAccount,onAccountChange}) {
 let id=null,epoch=0,ready=false,applying=false,busy=false,loading=false,timer,guest=snapshot(),dirty=new Map();
 const pendingKey=a=>'accountPending.'+a;
 const apply=values=>{
  applying=true;
  try{
   if(values.loadout){setEntries(parseStored(values.loadout));setOpsMap(parseStoredOps(values.loadout));}
   if(values.ownership)setNotOwned(parseStoredOwnership(values.ownership));
   if(values.diy)setDiyPicks(parseStoredDiy(values.diy));
   if(values.skins)setSkins(values.skins);
   if(values.settings)updateSettings(sanitizeSettings(values.settings));
   if(values.lang && loadPref('lang',null)!==values.lang)switchLang(values.lang).catch(()=>{});
  }finally{applying=false;}
 };
 const persist=()=>{if(id){savePref('accountProfile.'+id,snapshot());savePref(pendingKey(id),Object.fromEntries(dirty));}};
 const schedule=(ms=1200)=>{clearTimeout(timer);timer=setTimeout(()=>flush(),ms);};
 async function load(){
  if(!id||loading)return;loading=true;const account=id,seq=epoch;
  try{
   const d=await api('preferences');if(seq!==epoch||d.accountId!==account)return;
   const cloud=d.profile?.values;
   if(cloud){
    // Preserve edits made while loading and unsent changes retained from a prior visit.
    const selected=Object.fromEntries(Object.entries(cloud).filter(([k])=>!dirty.has(k)));apply(selected);
   }else{for(const [k,v] of Object.entries(snapshot()))if(!dirty.has(k))dirty.set(k,v);}
   ready=true;persist();schedule();
  }catch{if(seq===epoch)schedule(10000);}
  finally{loading=false;if(seq!==epoch&&id)schedule(0);}
 }
 async function flush(){
  if(!id)return;if(!ready){await load();return;}if(busy||!dirty.size){if(busy)schedule();return;}
  const account=id,seq=epoch,patch=Object.fromEntries(dirty);busy=true;
  try{
   const r=await api('preferences',{body:{accountId:account,patch}});
   if(seq!==epoch||r.accountId!==account)return;
   for(const [k,v] of Object.entries(patch))if(JSON.stringify(dirty.get(k))===JSON.stringify(v))dirty.delete(k);
   persist();
  }catch{if(seq===epoch)schedule(10000);}
  finally{busy=false;if(seq===epoch&&dirty.size)schedule(10000);}
 }
 onPrefChange((key,value)=>{
  if(applying||!id||!KEYS.includes(key))return;
  dirty.set(key,value);persist();schedule();
 });
 const change=account=>{
  const next=account?.id||null;if(next===id)return;
  persist();epoch++;clearTimeout(timer);ready=false;id=next;dirty=new Map();
  if(!id){apply(guest);return;}
  if(!loadPref('accountPrefsBackup',null))savePref('accountPrefsBackup',snapshot());
  const prior=loadPref('accountPrefsOwner',null),saved=loadPref('accountProfile.'+id,null);
  if(saved)apply(saved);else if(prior&&prior!==id)apply(defaults());else guest=snapshot();
  savePref('accountPrefsOwner',id);
  for(const [k,v] of Object.entries(loadPref(pendingKey(id),{})||{}))if(KEYS.includes(k))dirty.set(k,v);
  apply(Object.fromEntries(dirty));
  load();
 };
 onAccountChange(change);change(currentAccount());
 globalThis.addEventListener?.('online',()=>{if(id)schedule(0);});
}
