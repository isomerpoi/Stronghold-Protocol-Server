import {MODULES} from './sim/content/index.js';
import {install} from './sim/content/bands/battle.js?touch-start=20261024';

export function installTouchStartSnapshot() {
  const entry=MODULES.find(([name])=>name==='bands');
  if(!entry || typeof entry[1]?.registerMeta!=='function')throw Error('Strategy module unavailable');
  const changed=entry[1].install!==install;
  if(changed)entry[1]={...entry[1],install};
  return {installed:true,changed};
}
