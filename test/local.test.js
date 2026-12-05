import {csUrlPart} from '../shared/plugins/identity.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from '../server/index.js';
import {TestClient} from './helpers/wsClient.js';

test('standalone client, restricted static routes and seven solo starts', {timeout:120000}, async t => {
  const server = await startServer({port:0, host:'127.0.0.1', quiet:true});
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.port;
  const get = path => fetch(origin + path);
  for (const path of ['/', '/vendor/preact.module.js', '/sim/spec.js',
      '/rules/server/sim/spec.js', '/rules/server/data.js', '/rules/shared/versions.js']) {
    assert.equal((await get(path)).status, 200, path);
  }
  for (const path of ['/server/index.js','/rules/server/index.js','/rules/server/sim/nodeData.js',
      '/guicheng-engine/server/index.js','/.git/config']) {
    assert.ok((await get(path)).status >= 400, path);
  }
  const versions = server.versions.welcome();
  assert.equal(versions.length, 7);
  for (const {id,cs,default:isDefault} of versions) await t.test(id, async () => {
    if (!isDefault) {
      const index = await (await get('/cs/' + csUrlPart(cs) + '/index.json')).json();
      assert.equal(index.version,id);
      assert.equal(index.cs,cs);
    }
    const client = await TestClient.connect('ws://127.0.0.1:' + server.port + '/ws');
    try {
      await client.hello('Local');
      const request = async fields => {
        const r = await client.request({...fields,twentyRules:1},15000);
        assert.equal(r.t,'ok',r.message || r.code || fields.t);
      };
      await request({t:'room.create',mode:'solo',difficulty:'NORMAL',version:id});
      if (!isDefault) await request({t:'room.contentReady',cs,ok:true});
      await request({t:'room.start'});
      await client.waitFor('room.state', r=>r.inMatch,15000);
    } finally { await client.terminate(); }
  });
});



