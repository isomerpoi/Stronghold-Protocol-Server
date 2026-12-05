export const canDiscardBlockedTemp = ps => !!(
  ps.m.crisis?.fx?.H5 && ps.cx && ps.cx.actions >= ps.m.crisis.fx.H5.cap
  && !ps.tempEmpty && ps.temp.every(p => !p || ps.tempDue(p) <= ps.prepsEnded)
);

export function installPlayerSafety(PlayerState, autoCore, {PHASE,ERR}) {
  const proto=PlayerState.prototype, key=Symbol.for('sp.crisis-prep-safety-20261024');
  if(proto[key])return false;
  const original=proto.setReady;
  proto.setReady=function(on,options={}) {
    if(on && this.alive && this.m.phase===PHASE.PREP && this.m.round>=3 && this.botControlled) autoCore(this,3);
    const result=original.call(this,on);
    // Use the existing Ready checks first: missing core / pending choices must never destroy anything.
    if(!on || options.discardTemp!==true || result.error!==ERR.TEMP_NOT_EMPTY || !canDiscardBlockedTemp(this))return result;
    this.resolveTemp();
    const ready=original.call(this,on);
    if(ready.ok)this.m.toast(this,'info','已清理临时整备区并准备，不返还资金');
    return ready;
  };
  Object.defineProperty(proto,key,{value:{original}});return true;
}

export function installMatchSafety(Match) {
  const proto=Match.prototype,key=Symbol.for('sp.crisis-prep-intent-20261024');if(proto[key])return false;
  const original=proto._handle;
  proto._handle=function(ps,msg) {
    if(msg.t==='g.ready' && msg.discardTemp===true)return ps.setReady(!!msg.ready,{discardTemp:true});
    return original.call(this,ps,msg);
  };
  Object.defineProperty(proto,key,{value:{original}});return true;
}
