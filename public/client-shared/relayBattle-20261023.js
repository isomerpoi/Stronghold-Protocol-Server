// Instance-local extension: existing battles keep their original class and flags.
const classes=new WeakMap();
export function withRelayBattle(Base){
 if(classes.has(Base))return classes.get(Base);
 class RelayBattle extends Base{
  spawnEnemy(key,opts={}){
   const e=super.spawnEnemy(key,opts),hp=opts.mods?.relayHpPct,absolute=opts.mods?.relayHp;
   if(this.flags?.twentyRules===true&&e){
    if(Number.isFinite(absolute)&&absolute>0)e.hp=Math.max(Number.EPSILON,Math.min(e.s.maxHp,absolute));
    else if(Number.isFinite(hp)&&hp>0&&hp<=1)e.hp=Math.max(Number.EPSILON,e.s.maxHp*hp);
   }
   return e;
  }
  _recordLeak(e,timeout){
   if(this.flags?.twentyRules===true&&e&&e.s?.maxHp>0){const mods={...(e.mods||{})};delete mods.relayHp;delete mods.relayHpPct;e.mods={relayHp:Math.max(Number.EPSILON,e.hp),relayHpPct:Math.max(Number.EPSILON,Math.min(1,e.hp/e.s.maxHp)),...mods};}
   return super._recordLeak(e,timeout);
  }
 }
 classes.set(Base,RelayBattle);return RelayBattle;
}
