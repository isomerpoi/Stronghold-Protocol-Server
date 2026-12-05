import {readFileSync,readdirSync} from 'node:fs';
import {setData} from '../../server/data.js';
import {setGameData} from '../../server/sim/content/support/index.js';
const dir=new URL('../../../data/versions/'+(process.env.V||'act3autochess-v3_1')+'/',import.meta.url);
export const RAW=Object.fromEntries(readdirSync(dir).filter(x=>x.endsWith('.json')).map(x=>[x.slice(0,-5),JSON.parse(readFileSync(new URL(x,dir)))]));
setData(RAW);
setGameData(RAW);
