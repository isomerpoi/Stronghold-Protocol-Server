import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { validateMap, position, buildWorkshopStage, EFFECTS } from '../shared/workshop-map.js';

export function supportsWorkshop(room) {
  return room.mode==='coop' && !room.crisis && ['act2autochess','act3autochess@V3_1'].includes(room.version);
}
export function makePlugin(input, data, version) {
  const map=validateMap(input);
  const id='field-'+createHash('sha256').update(JSON.stringify(['site-033-v2',version,map])).digest('hex').slice(0,18);
  const stageId='stage_x_'+id.replaceAll('-','_')+'_board';
  const modes=Object.entries(data.config.modes).filter(([key,m])=>!key.includes('training') && m.stages?.length);
  if (!modes.length) throw Error('这个版本没有一般战场');
  const base=data.stages[modes[0][1].stages[0]];
  const stage=buildWorkshopStage(map,base,stageId);
  stage.modes=modes.map(([key])=>key);
  for (const s of Object.values(data.stages)) for (const [key,sp] of Object.entries(s.special||{})) {
    if (Object.hasOwn(EFFECTS,key)) stage.special[key]=sp;
  }
  const ops=[{op:'add',file:'stages',id:stageId,value:stage}];
  for (const [key] of modes) ops.push({op:'set',file:'config',path:['modes',key,'stages'],value:[stageId]});
  let waveNumber=0;
  for (const wave of Object.values(data.waves)) {
    if (wave.kind!=='normal') continue;
    for (const key of ['routes','extraRoutes']) {
      if (!wave[key]?.length) continue;
      const value=wave[key].map((original,j)=>{
        const route=map.routes[(j+waveNumber)%map.routes.length].map(i=>{
          const [r,c]=position(i);return base.regions?.length ? [r-9,c-2] : [r,c];
        });
        return {motion:original.motion,start:route[0],end:route.at(-1),checkpoints:route.slice(1,-1)};
      });
      ops.push({op:'set',file:'waves',id:wave.id,path:[key],value});
    }
    waveNumber++;
  }
  const manifest={manifest:2,id,name:{zh:map.name},version:'1.0.0',app:'>=0.3.3 <0.4.0',api:1,class:'content',scope:['room'],sourceLang:'zh',permissions:['data.patch','data.add'],data:['field.json']};
  return {id,stageId,manifest,ops};
}

export function installWorkshop(lobby,{versions,packs,pluginsDir}) {
  lobby.setWorkshopMap=function(session,{map}) {
    const room=this.roomOf(session);
    if (!room) return {error:'NOT_IN_ROOM'};
    if (!supportsWorkshop(room)) return {error:'BAD_TARGET',detail:'请在经典或规程的联合模拟好友房应用地图'};
    if (room.hostId!==session.playerId) return {error:'NOT_HOST'};
    if(room.crisis)return {error:'BAD_TARGET',detail:'危机合约房间使用固定地图'};
    if (room.match) return {error:'ROOM_STARTED'};
    if (room.versionVote) return {error:'VERSION_VOTE'};
    try {
      const plugins=(room.content?.plugins||[]).filter(p=>!p.auto && !/^field-[0-9a-f]{18}$/.test(p.id)).map(p=>({id:p.id,...(p.settings && {settings:p.settings})}));
      if (map!==null) {
        const p=makePlugin(map,versions.data(room.version),room.version);
        const dir=path.join(pluginsDir,p.id);
        if (!fs.existsSync(dir)) {
          const temp=fs.mkdtempSync(path.join(pluginsDir,'_draft-'));
          try {
            fs.writeFileSync(path.join(temp,'workshop-version.json'), JSON.stringify(room.version));
            fs.writeFileSync(path.join(temp,'plugin.json'), JSON.stringify(p.manifest));
            fs.writeFileSync(path.join(temp,'field.json'), JSON.stringify({patch:1,ops:p.ops}));
            fs.renameSync(temp,dir);
          } finally { if (fs.existsSync(temp)) fs.rmSync(temp,{recursive:true}); }
          packs.rescan();
        }
        plugins.push({id:p.id});
      }
      return this.setPlugins(session,{plugins});
    } catch (err) { return {error:'BAD_TARGET',detail:err.message}; }
  };
}


export function workshopVersionFor(dir,id){
  if(!dir||!/^field-[0-9a-f]{18}$/.test(id))return null;
  try{return JSON.parse(fs.readFileSync(path.join(dir,id,'workshop-version.json'),'utf8'));}catch{return null;}
}
