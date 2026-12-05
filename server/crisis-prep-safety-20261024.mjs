import {PHASE,ERR} from '../shared/constants.js';
import {C2S} from '../shared/protocol.js';
import {PlayerState as TenPlayer} from './match-ten-20261022/PlayerState.js';
import {Match as TenMatch} from './match-ten-20261022/Match.js';
import {crisisRoundEnd as tenCore} from './match-ten-20261022/crisis.js';
import {PlayerState as TwentyPlayer} from './match-twenty-20261023/PlayerState.js';
import {Match as TwentyMatch} from './match-twenty-20261023/Match.js';
import {crisisRoundEnd as twentyCore} from './match-twenty-20261023/crisis.js';
import {installPlayerSafety,installMatchSafety} from './crisis-prep-safety-core-20261024.mjs';
export function installCrisisPrepSafety() {
  const rows=[[TenPlayer,TenMatch,tenCore],[TwentyPlayer,TwentyMatch,twentyCore]].map(([P,M,core])=>({player:installPlayerSafety(P,core,{PHASE,ERR}),match:installMatchSafety(M)}));
  C2S['g.ready'].discardTemp=v=>typeof v==='boolean';
  C2S['g.ready'].$optional=[...new Set([...(C2S['g.ready'].$optional||[]),'discardTemp'])];
  return {engines:rows.length,rows};
}
