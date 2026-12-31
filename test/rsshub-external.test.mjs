import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ensureStarted, stopRssHub } from '../plugins/rsshub/collector.mjs';
import { legacyCollectorConfiguration } from '../server/platform/extensions/legacy-collector-configuration.mjs';

test('external RSSHub is managed by deployment', async () => {
  const server = http.createServer((req,res)=>res.end('ok'));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const baseUrl='http://127.0.0.1:'+server.address().port;
  const config=legacyCollectorConfiguration({id:'rsshub-collector'},{rsshub:{baseUrl,external:true}});
  try {
    assert.equal(config.external,true);
    assert.equal(await ensureStarted(config,()=>{}),false);
    await assert.rejects(stopRssHub(config),/外部/);
  } finally { await new Promise(r=>server.close(r)); }
  await assert.rejects(ensureStarted(config,()=>{}),/外部服务不可用/);
});
