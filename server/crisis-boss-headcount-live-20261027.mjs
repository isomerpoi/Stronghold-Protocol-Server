import { Match } from './match-twenty-20261023/Match.js';
import { Match as LegacyMatch } from './match-ten-20261022/Match.js';
import { MatchBoss } from './match-twenty-20261023/match/bossRounds.js?headcount=20261027';
import { MatchBoss as LegacyBoss } from './match-ten-20261022/match/bossRounds.js?headcount=20261027';
import { captureCrisisBossHeadcount } from './crisis-boss-headcount-20261027.mjs';
const KEY=Symbol.for('sp.crisis-boss-headcount-20261027');
export function installFixedCrisisHeadcount(lobby) {
  if(lobby[KEY])return {alreadyInstalled:true,...lobby[KEY]};
  for(const [M,B]of[[Match,MatchBoss],[LegacyMatch,LegacyBoss]])Object.defineProperty(M.prototype,'startFinalAssault',Object.getOwnPropertyDescriptor(B.prototype,'startFinalAssault'));
  let captured=0;
  for(const room of lobby.rooms.values())if(room.match?.crisis){captureCrisisBossHeadcount(room.match);captured++;}
  const Base=lobby.MatchClass;
  class FixedCrisisBossMatch {
    constructor(opts){const match=new Base(opts);captureCrisisBossHeadcount(match);return match;}
  }
  lobby.MatchClass=FixedCrisisBossMatch;
  const state={captured,classes:2,initialRoster:true};Object.defineProperty(lobby,KEY,{value:state});return state;
}
