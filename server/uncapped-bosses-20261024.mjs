import {Battle} from './sim/Battle.js';
import {BattleCombat} from './sim/battle/combat.js?uncapped=20261024';
import {Match as TenMatch} from './match-ten-20261022/Match.js';
import {MatchBoss as TenBoss} from './match-ten-20261022/match/bossRounds.js?boss-hp=20261024';
import {Match as TwentyMatch} from './match-twenty-20261023/Match.js';
import {MatchBoss as TwentyBoss} from './match-twenty-20261023/match/bossRounds.js?boss-hp=20261024';
const KEY=Symbol.for('sp.uncapped-boss-20261024');
export function installUncappedBosses() {
  if(Battle.prototype[KEY])return{installed:true,changed:false};
  for(const name of ['dealDamage','dealHPLose','loseHp','_rmHitCap'])Object.defineProperty(Battle.prototype,name,Object.getOwnPropertyDescriptor(BattleCombat.prototype,name));
  for(const [Match,Boss]of [[TenMatch,TenBoss],[TwentyMatch,TwentyBoss]])for(const name of ['startFinalAssault','_bossDmgBudget','_creditBoss'])Object.defineProperty(Match.prototype,name,Object.getOwnPropertyDescriptor(Boss.prototype,name));
  Object.defineProperty(Battle.prototype,KEY,{value:true});return{installed:true,changed:true};
}
