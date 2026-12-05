// Optional once-per-match rescue cue. Reads shared match state; never changes game results.
export class LeakCueTracker {
  constructor(saved={}) {this.round=0;this.leaked=[];this.previous=[];this.previousRound=0;this.triggered=false;this.laughed=false;Object.assign(this,saved);}
  update(pub) {
    const round=Number(pub?.round)||0;
    if(round<this.round)return false;
    if(round!==this.round){this.previous=this.leaked;this.previousRound=this.round;this.leaked=[];this.round=round;}
    const ids=new Set(this.leaked);
    for(const p of pub?.players||[])if(Number(p.pendingLp)>0&&pub.phase==='COMBAT')ids.add(p.playerId);
    for(const id of pub?.unite?.leakers||pub?.uniteResult?.leakers||[])ids.add(id);
    this.leaked=[...ids];
    if(this.triggered||pub?.phase!=='UNITE'||this.previousRound!==round-1)return false;
    const players=(pub.players||[]).filter(p=>p.alive!==false&&!p.isBot);
    if(players.length<2)return false;
    const low=[...players].sort((a,b)=>(Number(a.damageDealt)||0)-(Number(b.damageDealt)||0)||(Number(a.seat)||0)-(Number(b.seat)||0)||String(a.playerId).localeCompare(String(b.playerId)))[0];
    if(!low||!this.previous.includes(low.playerId)||!pub.unite?.leakers?.includes(low.playerId))return false;
    this.triggered=true;return true;
  }
  laugh() {if(!this.triggered||this.laughed)return false;this.laughed=true;return true;}
}

export function installLeakMusic(audio,{storage,root,phases,getState,selectRoute,trackKey}) {
  let key=null,tracker=null,source=null,gain=null,laughSource=null,laughGain=null,generation=0,laughGeneration=0,state=null;
  const enabled=()=>audio.leakCueEnabled!==false;
  const persist=()=>{try{storage?.setItem('sp-leak-cue-v1',JSON.stringify({key,tracker}));}catch{}};
  const restore=()=>{try{return JSON.parse(storage?.getItem('sp-leak-cue-v1')||'null');}catch{return null;}};
  const stop=()=>{generation++;laughGeneration++;audio.uniteLeakIntro=false;try{source?.stop();gain?.disconnect();laughSource?.stop();laughGain?.disconnect();}catch{}source=null;gain=null;laughSource=null;laughGain=null;};
  const laugh=async()=>{
    if(!tracker?.laugh())return;persist();
    if(!enabled()||!audio.ctx||audio.volumes.muted||audio.volumes.sfx<=0)return;
    const mine=++laughGeneration,index=Math.floor(audio.random()*7)+1,buffer=await audio._buffer(root+'/laugh-'+index+'.mp3');
    if(!buffer||!enabled()||mine!==laughGeneration)return;
    laughSource=audio.ctx.createBufferSource();laughSource.buffer=buffer;laughGain=audio.ctx.createGain();laughGain.gain.value=0.75;laughSource.connect(laughGain);laughGain.connect(audio.sfxGain);
    laughSource.onended=()=>{if(mine!==laughGeneration)return;laughGain?.disconnect();laughSource=null;laughGain=null;};laughSource.start();
  };
  const intro=async()=>{
    if(!enabled()||!audio.ctx||audio.volumes.muted||audio.volumes.bgm<=0)return;
    const mine=++generation,ctx=audio.ctx,buffer=await audio._buffer(root+'/intro.mp3');
    if(!buffer||!enabled()||mine!==generation||selectRoute(getState())!=='game')return;
    audio.uniteLeakIntro=true;++audio.bgmToken;audio._fadeOutBgm();
    source=ctx.createBufferSource();source.buffer=buffer;gain=ctx.createGain();gain.gain.setValueAtTime(0,ctx.currentTime);gain.gain.linearRampToValueAtTime(1,ctx.currentTime+0.3);source.connect(gain);gain.connect(audio.bgmGain);
    source.onended=()=>{if(mine!==generation)return;audio.uniteLeakIntro=false;gain?.disconnect();source=null;gain=null;const s=getState();audio.playBgm(trackKey(selectRoute(s),s.match?.public));};
    source.start();
  };
  return {
    setEnabled(on) {
      audio.leakCueEnabled=on!==false;
      if(!enabled()){const playing=audio.uniteLeakIntro;stop();if(playing){const s=getState();audio.playBgm(trackKey(selectRoute(s),s.match?.public));}}
    },
    sync(s) {
      state=s;const pub=s.match?.public;
      if(selectRoute(s)!=='game'||!pub){if(source)stop();return;}
      if(source&&pub.phase!==phases.UNITE){stop();audio.playBgm(trackKey(selectRoute(s),pub));}
      const id=s.match?.battle?.battleId||s.match?.field?.battleId;
      const prefix=typeof id==='string'?id.split('.')[0]:null;
      if(!prefix)return; // Without a match identity, never infer a trigger from unrelated rooms.
      const next=String(s.room?.code||'')+':'+prefix;
      if(key!==next){stop();key=next;const saved=restore();tracker=new LeakCueTracker(saved?.key===key?saved.tracker:{});}
      const before=JSON.stringify(tracker);const fire=tracker.update(pub);
      if(before!==JSON.stringify(tracker))persist();
      if(fire)void intro();
      if(pub.phase===phases.SETTLE&&Number(pub.uniteResult?.through)>0)laugh();
    },
    leak() {if(state?.match?.public?.phase===phases.UNITE)laugh();},
    dispose:stop,
  };
}
