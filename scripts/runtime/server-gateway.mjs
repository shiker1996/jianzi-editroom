import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const origin = new URL(process.env.WORKBENCH_PUBLIC_ORIGIN || 'http://localhost:8080');
if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password ||
    (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname)))) {
  throw new Error('Public origin must use HTTPS or loopback HTTP');
}
const password = process.env.WORKBENCH_PASSWORD_FILE
  ? readFileSync(process.env.WORKBENCH_PASSWORD_FILE, 'utf8').trimEnd()
  : process.env.WORKBENCH_PASSWORD || '';
if (password.length < 12) throw new Error('Server password must contain at least 12 characters');
const salt = crypto.randomBytes(32);
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const expected = crypto.scryptSync(password, salt, 32, scryptOptions);
const derivePassword = value => new Promise((resolve, reject) => {
  crypto.scrypt(value, salt, 32, scryptOptions, (error, key) => error ? reject(error) : resolve(key));
});
let verifying = false;
const sessions = new Map();
const ttl = 12 * 60 * 60 * 1000;
const secure = origin.protocol === 'https:' ? '; Secure' : '';
const cookie = token => 'jianzi_session=' + token + '; HttpOnly; SameSite=Strict; Path=/' + secure;
let failures = 0, windowStart = Date.now();
const loginPage = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>见字登录</title><h1>见字工作台</h1><form method="post" action="/_server/login"><label>访问密码 <input name="password" type="password" autocomplete="current-password" required></label><button>登录</button></form></html>`;
const backendPort = Number(process.env.WORKBENCH_INTERNAL_PORT || 4317);
const child = spawn(process.execPath, [fileURLToPath(new URL('./server-child.mjs', import.meta.url))], {
  env: { ...process.env, WORKBENCH_PORT: String(backendPort), WORKBENCH_PASSWORD: '', WORKBENCH_PASSWORD_FILE: '' },
  stdio: ['inherit', 'inherit', 'inherit', 'ipc']
});
let shuttingDown = false;
const gateway = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const end = (status, body) => { res.writeHead(status); res.end(body); };
  if (req.headers.host !== origin.host) return end(403, 'Invalid host');
  if (req.headers.origin && req.headers.origin !== origin.origin) return end(403, 'Invalid origin');
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin !== origin.origin) return end(403, 'Origin required');
  const token = /(?:^|;\s*)jianzi_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const authenticated = token && (sessions.get(token) || 0) > Date.now();
  if (req.url === '/_server/login' && req.method === 'POST') {
    if (Date.now() - windowStart > 60000) { failures = 0; windowStart = Date.now(); }
    if (failures >= 10) return end(429, '请稍后重试');
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return end(413, 'Too large');
      }
      if (verifying) return end(429, '请稍后重试');
      verifying = true;
      let actual;
      try { actual = await derivePassword(new URLSearchParams(body).get('password') || ''); }
      finally { verifying = false; }
      if (!crypto.timingSafeEqual(actual, expected)) {
        failures++; return end(401, '密码错误，请返回重试');
      }
      for (const [key, expiry] of sessions) if (expiry <= Date.now()) sessions.delete(key);
      if (token) sessions.delete(token);
      const next = crypto.randomBytes(32).toString('hex');
      sessions.set(next, Date.now() + ttl);
      res.writeHead(303, { Location: '/', 'Set-Cookie': cookie(next) }); return res.end();
    } catch { return end(400, 'Bad request'); }
  }
  if (!authenticated) {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/_server/login')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8'); return end(200, loginPage);
    }
    return end(401, '请登录');
  }
  if (req.url === '/_server/logout' && req.method === 'POST') {
    sessions.delete(token);
    res.writeHead(303, { Location: '/', 'Set-Cookie': cookie('') + '; Max-Age=0' }); return res.end();
  }
  const headers = { ...req.headers, host: '127.0.0.1:' + backendPort };
  delete headers.cookie;
  if (headers.origin) headers.origin = 'http://127.0.0.1:' + backendPort;
  delete headers['x-forwarded-host'];
  const upstream = http.request({ hostname: '127.0.0.1', port: backendPort, path: req.url, method: req.method, headers }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => { if (!res.headersSent) end(502, '服务尚未就绪'); else res.destroy(); });
  req.pipe(upstream);
});
gateway.listen(Number(process.env.WORKBENCH_GATEWAY_PORT || 8080), process.env.WORKBENCH_GATEWAY_HOST || '127.0.0.1');
child.on('exit', code => { gateway.close(); process.exitCode = process.exitCode || (shuttingDown ? 0 : code || 1); if (process.connected) process.disconnect(); });
gateway.on('error', () => { shuttingDown = true; child.kill(); process.exitCode = 1; });
function shutdown(signal = 'SIGTERM') { shuttingDown = true; gateway.close(); child.kill(signal); }
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => shutdown(signal));
if (process.send) process.on('message', message => { if (message === 'shutdown') shutdown(); });
