// Optional local browser check. Chromium itself is not bundled.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import puppeteer from 'puppeteer-core';
import {startServer} from '../server/index.js';

const browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-proxy-server']});
let server;
try {
  server = await startServer({host:'127.0.0.1',port:0,quiet:true});
  const origin = 'http://127.0.0.1:' + server.port;
  const hasArt = existsSync(new URL('../local-art-files.json', import.meta.url));
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const theme = await (await fetch(origin+'/js/ui-themes/20261112-r1/manifest.json')).json();
  for (const id of [...Object.keys(theme.profiles).filter(i=>i!=='web'),'web']) {
    const hook = await page.evaluateOnNewDocument(value => localStorage.setItem('sp.ui-theme.v1',value), id);
    await page.goto(origin, {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.__SP__?.store && document.querySelector('input[placeholder*="代号"]'));
    assert.equal(await page.evaluate(()=>window.__spUI.id),id);
    await page.removeScriptToEvaluateOnNewDocument(hook.identifier);
    console.log('Title', id);
  }
  for (const version of server.versions.welcome()) {
    await page.evaluate(async ({id,cs,default:isDefault}, hasArt)=>{
      const {loadVersionSet} = await import('/js/content.js');
      const {loadBrowserSim} = await import('/js/battle/simLoader.js');
      const base = id.startsWith('act3') ? '/rules/server/sim/' : '/sim/';
      let options = {base,cs};
      if (!isDefault) {
        const set = await loadVersionSet(cs,id,{retryDelays:[]});
        if (hasArt && id.startsWith('act3')) {
          for (const key of ['assets','local','skins']) {
            if (!set.values.get(key)) throw Error('Missing regulation art catalogue ' + key);
          }
        }
        options = {...options,data:Object.fromEntries(set.values),bounds:set.bounds};
      }
      const sim = await loadBrowserSim(options);
      if (typeof sim.spec.createBattleFromSpec !== 'function') throw Error('Missing battle factory');
      const worker = new Worker('/js/battle/simWorker-audit-f515774ca293a200.js',{type:'module'});
      try {
        await new Promise((resolve,reject)=>{
          const timeout = setTimeout(()=>reject(Error('Worker load timed out')),60000);
          worker.onerror = e=>reject(Error(e.message));
          worker.onmessage = ({data})=>{
            clearTimeout(timeout);
            if (data.error) reject(Error(data.error.message));
            else resolve(data.value);
          };
          worker.postMessage({id:1,method:'load',args:[{...options,data:options.data||sim.raw,official:true}]});
        });
      } finally {worker.terminate();}
    },version,hasArt);
    console.log('Content + Worker',version.id);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server?.close();
}

