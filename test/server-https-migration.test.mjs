import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { candidateArticleDir } from '../server/platform/core/workspace-paths.mjs';

import { createLoopbackCertificate } from './fixtures/tls/create-loopback-certificate.mjs';

const { cert, key } = createLoopbackCertificate();
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', r));
const close = server => new Promise(r => server.close(r));
async function freePort() {
  const server = net.createServer();
  await listen(server);
  const port = server.address().port;
  await close(server);
  return port;
}
function request(port, url, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname: '127.0.0.1', port, path: url, method, headers, ca: cert }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
test('HTTPS proxy login and offline workspace migration preserve articles and assets', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'jianzi-https-migration-'));
  let gatewayPort, running;
  const proxy = https.createServer({ key, cert }, (req, res) => {
    const upstream = http.request({ hostname: '127.0.0.1', port: gatewayPort, path: req.url,
      method: req.method, headers: req.headers }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await listen(proxy);
  const port = proxy.address().port;
  const origin = 'https://127.0.0.1:' + port;
  async function start(workspace) {
    gatewayPort = await freePort();
    const internal = await freePort();
    const child = spawn(process.execPath, ['scripts/runtime/server-gateway.mjs'], {
      env: { ...process.env, WORKBENCH_PUBLIC_ORIGIN: origin, WORKBENCH_GATEWAY_HOST: '127.0.0.1',
        WORKBENCH_GATEWAY_PORT: String(gatewayPort), WORKBENCH_INTERNAL_PORT: String(internal),
        WORKBENCH_PASSWORD: 'test-password-12345', WORKBENCH_PASSWORD_FILE: '',
        WORKBENCH_CONFIG_ROOT: workspace, WORKBENCH_WORKSPACE_ROOT: workspace },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    });
    running = { child, exited: new Promise(r => child.once('exit', r)) };
    for (let i = 0; i < 100; i++) {
      try { if ((await request(port, '/')).status === 200) return; } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('HTTPS gateway did not start');
  }
  async function stop() {
    if (!running) return;
    if (running.child.connected) running.child.send('shutdown');
    else running.child.kill();
    await running.exited;
    running = undefined;
  }
  async function login() {
    const response = await request(port, '/_server/login', { method: 'POST', headers: { origin,
      'content-type': 'application/x-www-form-urlencoded' }, body: 'password=test-password-12345' });
    assert.equal(response.status, 303);
    const cookie = response.headers['set-cookie'][0];
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Strict/);
    return cookie.split(';')[0];
  }
  async function waitForSession(cookie) {
    let session;
    for (let i = 0; i < 100; i++) {
      session = await request(port, '/api/security/session', { headers: { cookie } });
      if (session.status !== 502) return session;
      await new Promise(r => setTimeout(r, 100));
    }
    return session;
  }
  try {
    const source = path.join(root, 'source'), target = path.join(root, 'target');
    mkdirSync(source);
    await start(source);
    assert.equal((await request(port, '/api/security/session')).status, 401);
    const cookie = await login();
    const session = await waitForSession(cookie);
    assert.equal(session.status, 200);
    assert.ok(JSON.parse(session.body).csrfToken);
    assert.equal((await request(port, '/_server/logout', { method: 'POST',
      headers: { cookie, origin: 'https://evil.example' } })).status, 403);
    await stop();
    const article = candidateArticleDir(source, { id: 'batch-test' }, { candidate_id: 'C001' });
    mkdirSync(article, { recursive: true });
    const markdown = '# 测试文章\n\n![图片](cover.png)\n';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    writeFileSync(path.join(article, 'article.md'), markdown);
    writeFileSync(path.join(article, 'cover.png'), png);
    cpSync(source, target, { recursive: true });
    const restored = candidateArticleDir(target, { id: 'batch-test' }, { candidate_id: 'C001' });
    assert.equal(readFileSync(path.join(restored, 'article.md'), 'utf8'), markdown);
    assert.deepEqual(readFileSync(path.join(restored, 'cover.png')), png);
    const db = new DatabaseSync(path.join(target, 'data', 'workbench.db'), { readOnly: true });
    try { assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); }
    finally { db.close(); }
    await start(target);
    const restoredCookie = await login();
    assert.equal((await waitForSession(restoredCookie)).status, 200);
  } finally {
    await stop();
    await close(proxy);
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
