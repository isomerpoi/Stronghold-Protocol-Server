// Handles effects outside the ordinary attack rows: the two kinds of shells
// and the flight to the tactical anchor. No simulation state is written here.
const op='char_1052_kalts2', token='token_10068_kalts2_mtship';
const id=v=>v?.info?.diy?.charId || v?.info?.spine || v?.info?.defId;
const slot=v=>v.info.diy?.skillIndex ?? v.info.skillIndex;
const k2='kalts2_skill_02_', k3='kalts2_skill_03_';
export class TransportEffects {
  constructor(w){this.w=w;this.anchors=[];this.trips=new Map();this.shells=new Map()}
  keys(v,keys){
    if(id(v)!==op)return;
    for(const k of ['range_01','indicator_ground_01','indicator_ground_end_01','teleport_01','teleport_trail_01','teleport_end_01'])keys.add(k3+k);
    for(const side of ['damage','heal'])for(const part of ['start','trail','indicator','range','range_delay'])
      keys.add(k2+(part==='range_delay'?'range_'+side+'_01_delay':part+'_'+side+'_01'));
  }
  shell(v,on){
    return id(v)===op && slot(v)===1 && this.w.skills.state(v,on).on;
  }
  attack(src,tgt,time){
    if(!tgt || !this.shell(src))return false;
    const heal=tgt.info?.side===src.info.side;
    const proj=this.w.idx.projectiles?.['projectile_chr_kalts2_s2_'+(heal?'heal':'dmg')];
    if(!proj || !this.w.ofx.lib.has(proj.main))return false;
    this.shells.set(src.id,{heal,burst:false});
    this.w.lastTargets.set(src.id,tgt);
    this.w.playOn(k2+'start_'+(heal?'heal':'damage')+'_01',src,{toward:tgt,strike:true,important:true});
    // The authoritative explosion supplies both ranges, including the delayed opposite effect.
    this.w._fly({...proj,onReached:[],projectiles:[]},src,tgt,'orb',time,{dur:this.w._flightTime(src,tgt,'orb')});
    return true;
  }
  sync(views){
    this.anchors=views.filter(v=>id(v)===token && v.alive!==false && !v.down);
    for(const [key,t] of this.trips)if(t.v.destroyed || this.w.ofx.time>t.until)this.release(key);
  }
  release(key){
    const trip=this.trips.get(key);
    if(trip){trip.trail?.stop();trip.mark?.stop();this.trips.delete(key)}
    this.shells.delete(key);
  }
  clear(){
    for(const key of this.trips.keys())this.release(key);
    this.anchors=[];this.shells.clear();
  }
  event(kind,x,y,ex){
    if(!this.w.ofx.active || ex?.id==null)return false;
    const key=ex.id,v=this.w.view(key);
    if(id(v)!==op)return false;
    const ground=this.w.ofx.ctx?.heightAt;
    const z=Number(ground?.(Math.round(y),Math.round(x)))||0;
    const at={x,y,z};
    const play=(name,p=at,opt={})=>this.w.playOn(name,p,{important:true,fxOwner:v,...opt});
    if(kind==='aoe' && ex.skill==='kalts2:s2'){
      const shell=this.shells.get(key);
      if(!shell)return false;
      const heal=shell.heal, side=heal?'heal':'damage', other=heal?'damage':'heal';
      const main=play(k2+'range_'+side+'_01');
      play(k2+'indicator_'+side+'_01');
      play(k2+'range_'+other+'_01_delay');
      shell.burst=!!main;
      return !!main;
    }
    if(kind==='healAoe' && this.shells.get(key)?.burst){
      this.shells.delete(key);
      return true;
    }
    if(kind==='teleport'){
      this.release(key);
      play(k3+'indicator_ground_end_01');
      play(k3+'range_01');
      return !!play(k3+'teleport_end_01');
    }
    if(kind!=='disappear')return false;
    this.release(key);
    const start=play(k3+'teleport_01');
    const candidates=this.anchors.filter(a=>a.info.ownerId===v.info.ownerId && !a.destroyed);
    if(candidates.length!==1)return !!start;
    const a=candidates[0],to={x:a.x,y:a.y,z:a.z||0},dx=to.x-x,dy=to.y-y;
    const t0=this.w.ofx.time, duration=Math.max(.01,Math.hypot(dx,dy)/3.5);
    const mark=play(k3+'indicator_ground_01',to,{loop:true});
    const trail=play(k3+'teleport_trail_01',at,{loop:true,track:fx=>{
      const f=Math.min(1,Math.max(0,(this.w.ofx.time-t0)/duration));
      fx.anchor[0]=x-10+dx*f;fx.anchor[1]=y-9+dy*f;fx.anchor[2]=-z-(to.z-z)*f;
      fx.yaw=Math.atan2(dy,dx);
    }});
    this.trips.set(key,{v,trail,mark,until:t0+duration+.4});
    return !!(start||trail);
  }
}
