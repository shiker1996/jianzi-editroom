import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

async function freePort() {
  const s = net.createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise(r => s.close(r));
  return port;
}
test('server gateway protects workspace and validates origin', async () => {
  const port = await freePort(), internal = await freePort();
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jianzi-server-'));
  const origin = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['scripts/runtime/server-gateway.mjs'], {
    env: { ...process.env, WORKBENCH_PUBLIC_ORIGIN: origin, WORKBENCH_GATEWAY_PORT: String(port),
      WORKBENCH_INTERNAL_PORT: String(internal), WORKBENCH_GATEWAY_HOST: '127.0.0.1',
      WORKBENCH_PASSWORD: 'test-password-12345', WORKBENCH_PASSWORD_FILE: '',
      WORKBENCH_CONFIG_ROOT: dir, WORKBENCH_WORKSPACE_ROOT: dir },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  const exited = new Promise(r => child.once('exit', r));
  try {
    let ready = false;
    for (let i=0;i<100;i++) {
      try { ready = (await fetch(origin)).ok; if (ready) break; } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(ready);
    assert.equal((await fetch(origin + '/api/security/session')).status, 401);
    const login = await fetch(origin + '/_server/login', { method:'POST', redirect:'manual',
      headers:{origin}, body:new URLSearchParams({password:'test-password-12345'}) });
    assert.equal(login.status, 303);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    let response;
    for (let i=0;i<100;i++) {
      response = await fetch(origin + '/api/security/session', {headers:{cookie}});
      if (response.status !== 502) break;
      await new Promise(r => setTimeout(r, 100));
    }
    assert.equal(response.status, 200);
    assert.ok((await response.json()).csrfToken);
    assert.equal((await fetch(origin + '/_server/logout', {method:'POST',headers:{cookie,origin:'https://evil.example'}})).status,403);
    assert.equal((await fetch(origin + '/_server/logout', {method:'POST',headers:{cookie,origin},redirect:'manual'})).status,303);
    assert.equal((await fetch(origin + '/api/security/session',{headers:{cookie}})).status,401);
  } finally {
    if (child.connected) child.send('shutdown'); else child.kill('SIGTERM');
    await exited;
    rmSync(dir,{recursive:true,force:true});
  }
});
