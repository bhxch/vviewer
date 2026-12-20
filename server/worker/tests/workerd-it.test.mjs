// worker wasm 绑定面 workerd 集成测试（2026-12-20，plan 2026-12-11 §3.2 行 315 残余收口）。
//
// 覆盖的绑定面（host 单测够不到的 wasm 专属面，逐项对应 plan 登记）：
//   1. 响应构造：401 JSON 体 + `www-authenticate: Bearer`、416 `content-range`
//      头（已知 size 的 `bytes */N` 与语法非法的 `bytes */*`——后者证明
//      locate 前先拒）、404/400 JSON 包装、405 + allow 头 + 空体（对齐 native
//      axum，2026-12-20 裁决）；
//   2. `Authorization` / `Range` / `If-Range` 头读取面（workerd 真实请求头）；
//   3. `assets.fetch` 与 index.html 响应重建（content-type 重写 + no-cache，
//      无 ASSETS binding 形态 404）；
//   4. file 流式 `ReadableStream` 直通（200KB 载体整读）；
//   5. `mounts_register` / `kroki_proxy` 的 Content-Length 先拒与流式累计闸
//      （413）、serde 400 映射、上游错误映射；
//   6. `query_tree` 查询解析（path/root/未知参数/root 非数字 400）；
//   7. 两端行为对齐（未匹配 /api/* 404 不经鉴权；已挂路径错误方法 405）。
//
// 未覆盖（无法经 HTTP 触发的内部错误面）：头读取 `?` 错误传播（workerd 正常
// 请求头永不失败）——由类型系统与 `?` 传播保证，非黑盒可观测面。
//
// 前置：`worker-build --release` 已产出 server/worker/build/{index.js,index_bg.wasm}。
// 运行：`node --test server/worker/tests/workerd-it.test.mjs`
// workerd 取用序：env `VV_WORKERD_BIN` → PATH 上的 `workerd` → `npx --yes
// workerd@<钉定版本>`（CI 无需改 lockfile）。

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer, request as createHttpRequest } from 'node:http';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// workerd 对空闲 keep-alive 连接的关闭与 undici 复用连接的竞态会让偶发请求以
// EPIPE / socket closed 失败（2026-12-20 CI 实证：kroki_proxy 段 write EPIPE）；
// 网络层瞬态错误重试一次（测试内请求皆幂等/无副作用）。
const nativeFetch = globalThis.fetch.bind(globalThis);
async function fetch(input, init) {
  try {
    return await nativeFetch(input, init);
  } catch (err) {
    const text = `${err?.cause?.code ?? ''} ${err?.cause?.message ?? ''} ${err?.message ?? ''}`;
    if (/EPIPE|ECONNRESET|ECONNREFUSED|socket|other side closed/i.test(text)) {
      return await nativeFetch(input, init);
    }
    throw err;
  }
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');
const BUILD_DIR = join(REPO_ROOT, 'server/worker/build');
const WORKERD_VERSION = '1.20261216.1';
const TOKEN = 'it-token-5f3a';
const AUTH = { authorization: `Bearer ${TOKEN}` };
const BASIC_AUTH = 'Basic ' + Buffer.from('user:pass').toString('base64');

// ---------- 临时目录 / 端口 / workerd 解析 ----------

let tmp;
let mockServer;
let workerd;
let mainBase;
let noAssetsBase;
let mockBase;
let workerdLog = '';

const FILES = {
  'hello.txt': Buffer.from('hello world'),
  'big.txt': Buffer.from('0123456789abcdef'.repeat(12500)), // 200_000 B
  'sub/nested.txt': Buffer.from('nested\n')
};

function findWorkerdCmd() {
  const envBin = process.env.VV_WORKERD_BIN;
  if (envBin) return { cmd: envBin, args: [] };
  const which = spawnSync('which', ['workerd'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim()) return { cmd: which.stdout.trim(), args: [] };
  return { cmd: 'npx', args: ['--yes', `workerd@${WORKERD_VERSION}`] };
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createNetServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolvePort(port));
    });
  });
}

// ---------- mock 上游（WebDAV + kroki） ----------

const mockLog = [];

function xmlEscape(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function davEntry(href, { collection = false, size } = {}) {
  const rt = collection ? '<D:resourcetype><D:collection/></D:resourcetype>' : '<D:resourcetype/>';
  const cl = collection ? '' : `<D:getcontentlength>${size}</D:getcontentlength>`;
  return (
    `<D:response><D:href>${xmlEscape(href)}</D:href><D:propstat><D:prop>${rt}${cl}` +
    '<D:getlastmodified>Sun, 20 Dec 2026 00:00:00 GMT</D:getlastmodified>' +
    '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>'
  );
}

function davChildren(rel) {
  if (rel === '') {
    return [
      davEntry('/dav/hello.txt', { size: FILES['hello.txt'].length }),
      davEntry('/dav/big.txt', { size: FILES['big.txt'].length }),
      davEntry('/dav/sub/', { collection: true })
    ];
  }
  if (rel === 'sub') {
    return [davEntry('/dav/sub/nested.txt', { size: FILES['sub/nested.txt'].length })];
  }
  return [];
}

function handleDav(req, res, url) {
  if (req.headers.authorization !== BASIC_AUTH) {
    res.writeHead(401, { 'content-type': 'text/plain' });
    res.end('unauthorized');
    return;
  }
  const rel = decodeURIComponent(url.pathname.slice('/dav/'.length)).replace(/\/+$/, '');
  const isDir = rel === '' || rel === 'sub';
  if (req.method === 'PROPFIND') {
    if (!isDir && !(rel in FILES)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const depth = req.headers.depth === '0' ? 0 : 1;
    const self = davEntry(isDir ? `/dav/${rel}${rel ? '/' : ''}` : `/dav/${rel}`, {
      collection: isDir,
      size: isDir ? undefined : FILES[rel].length
    });
    const parts = [self];
    if (isDir && depth === 1) parts.push(...davChildren(rel));
    const xml = `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${parts.join('')}</D:multistatus>`;
    res.writeHead(207, { 'content-type': 'application/xml' });
    res.end(xml);
    return;
  }
  if (req.method === 'GET') {
    const data = FILES[rel];
    if (!data) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const total = data.length;
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m && (m[1] !== '' || m[2] !== '')) {
        let start;
        let end;
        if (m[1] === '') {
          const n = Number(m[2]);
          start = Math.max(0, total - n);
          end = total - 1;
        } else {
          start = Number(m[1]);
          end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
        }
        if (start >= total || start > end) {
          res.writeHead(416, { 'content-range': `bytes */${total}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          'content-type': 'application/octet-stream',
          'content-range': `bytes ${start}-${end}/${total}`,
          'content-length': String(end - start + 1)
        });
        res.end(data.subarray(start, end + 1));
        return;
      }
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(total) });
    res.end(data);
    return;
  }
  res.writeHead(405);
  res.end();
}

function handleKroki(res, url, body) {
  const m = /^\/kroki\/([^/]+)\/svg$/.exec(url.pathname);
  if (!m) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('bad path');
    return;
  }
  const lang = m[1];
  if (lang === 'fail404') {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('kroki-not-found');
    return;
  }
  if (lang === 'fail500') {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('boom');
    return;
  }
  const text = body.toString('utf8');
  res.writeHead(200, { 'content-type': 'image/svg+xml' });
  res.end(`<svg data-lang="${lang}">${text}</svg>`);
}

function startMock() {
  return new Promise((resolveStart) => {
    mockServer = createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const url = new URL(req.url, `http://${req.headers.host}`);
        mockLog.push({
          method: req.method,
          path: url.pathname,
          headers: req.headers,
          body: body.toString('utf8')
        });
        if (url.pathname === '/dav' || url.pathname.startsWith('/dav/')) {
          handleDav(req, res, url);
        } else if (url.pathname.startsWith('/kroki/')) {
          handleKroki(res, url, body);
        } else {
          res.writeHead(404);
          res.end('unknown mock endpoint');
        }
      });
    });
    mockServer.listen(0, '127.0.0.1', () => {
      mockBase = `http://127.0.0.1:${mockServer.address().port}`;
      resolveStart();
    });
  });
}

// ---------- workerd 配置装配 ----------

function capnpString(s) {
  return JSON.stringify(s);
}

function workerService(name, { withAssets }) {
  const bindings = [
    `(name = "VV_TOKEN", text = ${capnpString(TOKEN)})`,
    `(name = "VV_KROKI_HOST", text = ${capnpString(`${mockBase}/kroki`)})`
  ];
  if (withAssets) {
    bindings.push(
      `(name = "VV_MOUNTS", text = ${capnpString(
        JSON.stringify([
          {
            kind: 'webdav',
            label: 'it-dav',
            endpoint: `${mockBase}/dav`,
            username: 'user',
            password: 'pass'
          }
        ])
      )})`,
      '(name = "ASSETS", service = "assets")'
    );
  }
  return `    (name = ${capnpString(name)}, worker = (
      modules = [
        (name = "index.js", esModule = embed "index.js"),
        (name = "index_bg.wasm", wasm = embed "index_bg.wasm")
      ],
      compatibilityDate = "2026-09-25",
      globalOutbound = "localnet",
      bindings = [
        ${bindings.join(',\n        ')}
      ]
    ))`;
}

function buildConfig() {
  return `using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "localnet", network = (allow = ["local"])),
    (name = "assets", worker = (
      modules = [ (name = "assets.js", esModule = embed "assets.js") ],
      compatibilityDate = "2026-09-25"
    )),
${workerService('main', { withAssets: true })},
${workerService('main_noassets', { withAssets: false })}
  ],
  sockets = [
    (name = "http", address = "127.0.0.1", service = "main", http = ()),
    (name = "noassets", address = "127.0.0.1", service = "main_noassets", http = ())
  ]
);
`;
}

// 最小 ASSETS binding 替身：只响应 /index.html（其余 404），测 index.html 重建。
const ASSETS_JS = `export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/index.html') {
      return new Response('<!doctype html><html><body>it-assets-index</body></html>', {
        headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=3600' }
      });
    }
    return new Response('missing', { status: 404 });
  }
};
`;

async function waitForHealth(base, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (workerd.exitCode !== null) {
      throw new Error(`workerd 提前退出（code=${workerd.exitCode}）：\n${workerdLog}`);
    }
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      // 未就绪
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`workerd 未在 ${timeoutMs}ms 内就绪：\n${workerdLog}`);
}

before(async () => {
  for (const f of ['index.js', 'index_bg.wasm']) {
    if (!existsSync(join(BUILD_DIR, f))) {
      throw new Error(`缺 worker 构建产物 ${join(BUILD_DIR, f)}；先执行 (cd server/worker && worker-build --release)`);
    }
  }
  await startMock();
  tmp = mkdtempSync(join(tmpdir(), 'vviewer-workerd-it-'));
  copyFileSync(join(BUILD_DIR, 'index.js'), join(tmp, 'index.js'));
  copyFileSync(join(BUILD_DIR, 'index_bg.wasm'), join(tmp, 'index_bg.wasm'));
  writeFileSync(join(tmp, 'assets.js'), ASSETS_JS);
  writeFileSync(join(tmp, 'config.capnp'), buildConfig());

  const port = await freePort();
  const noAssetsPort = await freePort();
  mainBase = `http://127.0.0.1:${port}`;
  noAssetsBase = `http://127.0.0.1:${noAssetsPort}`;

  const w = findWorkerdCmd();
  const args = [
    ...w.args,
    'serve',
    '-s', `http=127.0.0.1:${port}`,
    '-s', `noassets=127.0.0.1:${noAssetsPort}`,
    join(tmp, 'config.capnp')
  ];
  workerd = spawn(w.cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  workerd.stdout.on('data', (d) => (workerdLog += d.toString()));
  workerd.stderr.on('data', (d) => (workerdLog += d.toString()));
  workerd.on('error', (e) => (workerdLog += `\nspawn error: ${e}\n`));
  await waitForHealth(mainBase);
});

after(async () => {
  if (workerd && workerd.exitCode === null) {
    try {
      if (process.platform !== 'win32' && workerd.pid) process.kill(-workerd.pid, 'SIGTERM');
      else workerd.kill('SIGTERM');
    } catch {
      // 已退出
    }
    await new Promise((r) => {
      const t = setTimeout(() => {
        try {
          if (process.platform !== 'win32' && workerd.pid) process.kill(-workerd.pid, 'SIGKILL');
          else workerd.kill('SIGKILL');
        } catch {
          // ignore
        }
        r();
      }, 3000);
      workerd.once('exit', () => {
        clearTimeout(t);
        r();
      });
    });
  }
  if (mockServer) await new Promise((r) => mockServer.close(r));
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

// ---------- helpers ----------

function rawRequest(port, { method = 'POST', path = '/', headers = {}, chunks = [] }) {
  return new Promise((resolveReq, reject) => {
    const req = createHttpRequest({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const data = [];
      res.on('data', (c) => data.push(c));
      res.on('end', () =>
        resolveReq({ status: res.statusCode, headers: res.headers, body: Buffer.concat(data).toString() })
      );
    });
    req.on('error', reject);
    for (const c of chunks) req.write(c);
    req.end();
  });
}

async function json(res) {
  return JSON.parse(await res.text());
}

// ---------- 1. 健康检查与 401 响应构造 ----------

test('health 免鉴权 200 + JSON；HEAD 无体', async () => {
  const res = await fetch(`${mainBase}/api/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const body = await json(res);
  assert.equal(body.name, 'vviewer');
  assert.ok(body.capabilities.includes('file-server'));
  assert.ok(body.capabilities.includes('kroki-proxy'));
  assert.ok(!body.capabilities.includes('compute'));

  const head = await fetch(`${mainBase}/api/health`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('401 响应构造：JSON 体 + www-authenticate: Bearer', async () => {
  for (const headers of [{}, { authorization: 'Bearer wrong' }, { authorization: 'Basic x' }]) {
    const res = await fetch(`${mainBase}/api/tree`, { headers });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await json(res), { error: 'unauthorized' });
  }
});

// ---------- 2. 两端对齐：404 不经鉴权 / 405 + allow ----------

test('未匹配 /api/* 路径 404 且不经鉴权（对齐 native fallback）', async () => {
  const cases = [
    ['/api/typo', 'GET'],
    ['/api/typo', 'POST'],
    ['/api/search', 'POST'],
    ['/api/events', 'GET'],
    ['/api/compute/highlight', 'POST'],
    ['/api/health/', 'GET'],
    ['/api/mounts/', 'DELETE'],
    ['/api/mounts/0/', 'DELETE'],
    ['/api/mounts/a/b', 'DELETE'],
    ['/api/typo', 'OPTIONS']
  ];
  for (const [path, method] of cases) {
    for (const headers of [{}, { authorization: 'Bearer wrong' }, AUTH]) {
      const res = await fetch(`${mainBase}${path}`, { method, headers });
      assert.equal(res.status, 404, `${method} ${path} ${JSON.stringify(headers)}`);
      assert.deepEqual(await json(res), { error: 'not found' }, `${method} ${path}`);
    }
  }
});

test('已挂路径错误方法 405 + axum 同款 allow 头 + 空体（对齐 native MethodRouter）', async () => {
  const cases = [
    ['PUT', '/api/tree', 'GET,HEAD'],
    ['POST', '/api/file', 'GET,HEAD'],
    ['DELETE', '/api/mounts', 'POST,GET,HEAD'],
    ['PUT', '/api/mounts', 'POST,GET,HEAD'],
    ['GET', '/api/mounts/0', 'DELETE'],
    ['POST', '/api/mounts/abc', 'DELETE'],
    ['GET', '/api/kroki', 'POST']
  ];
  for (const [method, path, allow] of cases) {
    const res = await fetch(`${mainBase}${path}`, { method, headers: AUTH });
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.equal(res.headers.get('allow'), allow, `${method} ${path}`);
    assert.equal(await res.text(), '', `${method} ${path} 空体`);
  }
  // 401 先于 405（native auth_mw 在方法分发之前）
  for (const [method, path] of [['PUT', '/api/tree'], ['GET', '/api/kroki'], ['GET', '/api/mounts/0']]) {
    const res = await fetch(`${mainBase}${path}`, { method });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.deepEqual(await json(res), { error: 'unauthorized' });
  }
  // health 公开：错误方法直接 405
  const healthPost = await fetch(`${mainBase}/api/health`, { method: 'POST' });
  assert.equal(healthPost.status, 405);
  assert.equal(healthPost.headers.get('allow'), 'GET,HEAD');
  assert.equal(await healthPost.text(), '');
  // OPTIONS 预检：错误方法 405（不要求鉴权）
  const opt = await fetch(`${mainBase}/api/tree`, { method: 'OPTIONS' });
  assert.equal(opt.status, 405);
  assert.equal(opt.headers.get('allow'), 'GET,HEAD');
});

test('DELETE /api/mounts/{index}：非法 index 400（鉴权后判）', async () => {
  const noAuth = await fetch(`${mainBase}/api/mounts/abc`, { method: 'DELETE' });
  assert.equal(noAuth.status, 401);
  const bad = await fetch(`${mainBase}/api/mounts/abc`, { method: 'DELETE', headers: AUTH });
  assert.equal(bad.status, 400);
  assert.deepEqual(await json(bad), { error: 'invalid mount index' });
});

// ---------- 3. query_tree ----------

test('query_tree：path/root/未知参数解析与 root 非法 400', async () => {
  const res = await fetch(`${mainBase}/api/tree`, { headers: AUTH });
  assert.equal(res.status, 200);
  const body = await json(res);
  const names = body.entries.map((e) => e.name);
  assert.deepEqual(names, ['sub', 'big.txt', 'hello.txt']);
  const sub = body.entries.find((e) => e.name === 'sub');
  assert.equal(sub.kind, 'dir');
  const hello = body.entries.find((e) => e.name === 'hello.txt');
  assert.equal(hello.kind, 'file');
  assert.equal(hello.size, 11);
  assert.equal(typeof hello.mtime, 'number');

  // path 指向子目录；未知参数忽略；root=0 显式
  const subRes = await fetch(`${mainBase}/api/tree?path=sub&root=0&unknown=1`, { headers: AUTH });
  assert.equal(subRes.status, 200);
  const subBody = await json(subRes);
  assert.deepEqual(subBody.entries.map((e) => e.name), ['nested.txt']);
  assert.equal(subBody.entries[0].size, 7);

  // path 缺失 → 404 JSON（core 错误经 respond 映射；错误文案随后端，仅锁形态）
  const missing = await fetch(`${mainBase}/api/tree?path=no-such`, { headers: AUTH });
  assert.equal(missing.status, 404);
  const missingErr = await json(missing);
  assert.equal(typeof missingErr.error, 'string');
  assert.ok(missingErr.error.length > 0);

  // root 非数字 → 400（native axum Query 拒绝同 status）
  const badRoot = await fetch(`${mainBase}/api/tree?root=abc`, { headers: AUTH });
  assert.equal(badRoot.status, 400);
  assert.deepEqual(await json(badRoot), { error: 'invalid root query parameter' });

  // root 越界 → 400 JSON（core guard）
  const oob = await fetch(`${mainBase}/api/tree?root=5`, { headers: AUTH });
  assert.equal(oob.status, 400);
  assert.deepEqual(await json(oob), { error: 'root index out of range: 5' });
});

// ---------- 4. file：Range / 416 响应构造 / 流式直通 / 404 ----------

test('file 全量读取走 ReadableStream 直通（200KB 载体完整字节一致）', async () => {
  const res = await fetch(`${mainBase}/api/file?path=big.txt`, { headers: AUTH });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/plain');
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  assert.equal(res.headers.get('x-vv-encoding'), 'utf-8');
  // 注：流式 ReadableStream 响应由 workerd 以 chunked 下发——运行时剥掉
  // core 设置的 content-length 头（平台行为，native 固定长体仍带）；此处以
  // 实际字节数锁全量语义。
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.length, FILES['big.txt'].length);
  assert.ok(buf.equals(FILES['big.txt']), '200KB 流式响应字节一致');

  const hello = await fetch(`${mainBase}/api/file?path=hello.txt`, { headers: AUTH });
  assert.equal(hello.status, 200);
  assert.equal(await hello.text(), 'hello world');
});

test('file Range：206 窗口 + content-range + 多区间/If-Range 忽略', async () => {
  const one = await fetch(`${mainBase}/api/file?path=hello.txt`, { headers: { ...AUTH, range: 'bytes=0-3' } });
  assert.equal(one.status, 206);
  assert.equal(one.headers.get('content-range'), 'bytes 0-3/11');
  const oneBody = await one.text();
  assert.equal(oneBody.length, 4);
  assert.equal(oneBody, 'hell');

  const tail = await fetch(`${mainBase}/api/file?path=hello.txt`, { headers: { ...AUTH, range: 'bytes=6-' } });
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get('content-range'), 'bytes 6-10/11');
  assert.equal(await tail.text(), 'world');

  const suffix = await fetch(`${mainBase}/api/file?path=hello.txt`, { headers: { ...AUTH, range: 'bytes=-4' } });
  assert.equal(suffix.status, 206);
  assert.equal(suffix.headers.get('content-range'), 'bytes 7-10/11');
  assert.equal(await suffix.text(), 'orld');

  // 多区间忽略 → 200 全量
  const multi = await fetch(`${mainBase}/api/file?path=hello.txt`, {
    headers: { ...AUTH, range: 'bytes=0-1,3-4' }
  });
  assert.equal(multi.status, 200);
  assert.equal(await multi.text(), 'hello world');

  // If-Range 在场 → 忽略 Range 回 200（RFC 9110 §13.1.5）
  const ifRange = await fetch(`${mainBase}/api/file?path=hello.txt`, {
    headers: { ...AUTH, range: 'bytes=0-3', 'if-range': 'Sat, 01 Jan 2000 00:00:00 GMT' }
  });
  assert.equal(ifRange.status, 200);
  assert.equal(await ifRange.text(), 'hello world');
});

test('file 416 响应构造：content-range 双形态（已知 size / 语法非法先拒）', async () => {
  const unsat = await fetch(`${mainBase}/api/file?path=hello.txt`, {
    headers: { ...AUTH, range: 'bytes=50-60' }
  });
  assert.equal(unsat.status, 416);
  assert.equal(unsat.headers.get('content-range'), 'bytes */11');
  assert.match(unsat.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await json(unsat), { error: 'range not satisfiable' });

  // 语法非法：locate 前先拒 → bytes *\/*，即使文件不存在也是 416
  for (const path of ['hello.txt', 'does-not-exist.txt']) {
    const invalid = await fetch(`${mainBase}/api/file?path=${path}`, {
      headers: { ...AUTH, range: 'bytes=x-y' }
    });
    assert.equal(invalid.status, 416, path);
    assert.equal(invalid.headers.get('content-range'), 'bytes */*', path);
    assert.deepEqual(await json(invalid), { error: 'range not satisfiable' });
  }
});

test('file：404 JSON 包装与 root 非法 400', async () => {
  const missing = await fetch(`${mainBase}/api/file?path=missing.txt`, { headers: AUTH });
  assert.equal(missing.status, 404);
  const missingErr = await json(missing);
  assert.equal(typeof missingErr.error, 'string');
  assert.ok(missingErr.error.length > 0);

  const badRoot = await fetch(`${mainBase}/api/file?path=hello.txt&root=abc`, { headers: AUTH });
  assert.equal(badRoot.status, 400);
  assert.deepEqual(await json(badRoot), { error: 'invalid root query parameter' });
});

// ---------- 5. assets.fetch 与 index.html 重建 ----------

test('assets.fetch：SPA 路由经 binding 取 index.html 并重建响应头', async () => {
  for (const path of ['/', '/some/spa/route', '/grammars/manifest.json']) {
    const res = await fetch(`${mainBase}${path}`);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8', path);
    assert.equal(res.headers.get('cache-control'), 'no-cache', path);
    assert.equal(await res.text(), '<!doctype html><html><body>it-assets-index</body></html>', path);
  }
  // 资产扩展名路径缺失 → 404 不回 HTML（C1 纪律，大小写不敏感）
  for (const path of ['/missing.wasm', '/x.SCM', '/a/b.mjs', '/styles.CSS']) {
    const res = await fetch(`${mainBase}${path}`);
    assert.equal(res.status, 404, path);
    assert.deepEqual(await json(res), { error: 'asset not found' }, path);
  }
});

test('无 ASSETS binding：SPA 路由 404 {"error":"not found"}，资产仍 asset not found', async () => {
  const spa = await fetch(`${noAssetsBase}/some/spa/route`);
  assert.equal(spa.status, 404);
  assert.deepEqual(await json(spa), { error: 'not found' });

  const asset = await fetch(`${noAssetsBase}/missing.wasm`);
  assert.equal(asset.status, 404);
  assert.deepEqual(await json(asset), { error: 'asset not found' });

  const health = await fetch(`${noAssetsBase}/api/health`);
  assert.equal(health.status, 200);
});

// ---------- 6. mounts_register：Content-Length 先拒 / 流式累计闸 / serde 400 / CRUD ----------

test('mounts_register：注册/幂等/清单/删除与 serde 400', async () => {
  const cfg = {
    kind: 'webdav',
    label: 'rt-mount',
    endpoint: `${mockBase}/dav`,
    username: 'user',
    password: 'pass'
  };
  // 无头 → 401
  const noAuth = await fetch(`${mainBase}/api/mounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cfg)
  });
  assert.equal(noAuth.status, 401);

  // 首次注册 201 {rootIndex:1}；同配置幂等 200
  const first = await fetch(`${mainBase}/api/mounts`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify(cfg)
  });
  assert.equal(first.status, 201);
  assert.deepEqual(await json(first), { rootIndex: 1 });
  const again = await fetch(`${mainBase}/api/mounts`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify(cfg)
  });
  assert.equal(again.status, 200);
  assert.deepEqual(await json(again), { rootIndex: 1 });

  // 清单含静态 + 运行时
  const manifest = await fetch(`${mainBase}/api/mounts`, { headers: AUTH });
  assert.equal(manifest.status, 200);
  const m = await json(manifest);
  assert.equal(m.staticMounts.length, 1);
  assert.equal(m.staticMounts[0].label, 'it-dav');
  assert.equal(m.runtimeMounts.length, 1);
  assert.equal(m.runtimeMounts[0].label, 'rt-mount');
  assert.equal(m.runtimeMounts[0].rootIndex, 1);

  // 运行时挂载可读（tree 走运行时根 1）
  const tree = await fetch(`${mainBase}/api/tree?root=1&path=sub`, { headers: AUTH });
  assert.equal(tree.status, 200);
  assert.deepEqual((await json(tree)).entries.map((e) => e.name), ['nested.txt']);

  // 删除运行时项 204 → 再删 404；静态项 0 删除 405（core 语义）
  const del = await fetch(`${mainBase}/api/mounts/1`, { method: 'DELETE', headers: AUTH });
  assert.equal(del.status, 204);
  const delAgain = await fetch(`${mainBase}/api/mounts/1`, { method: 'DELETE', headers: AUTH });
  assert.equal(delAgain.status, 404);
  const delStatic = await fetch(`${mainBase}/api/mounts/0`, { method: 'DELETE', headers: AUTH });
  assert.equal(delStatic.status, 405);

  // serde 400 映射：非法 JSON / 缺字段 / 未知字段
  for (const [label, body] of [
    ['notjson', 'notjson'],
    ['missing-kind', JSON.stringify({ endpoint: 'http://x' })],
    ['unknown-field', JSON.stringify({ kind: 'webdav', bucketn: 'b' })]
  ]) {
    const res = await fetch(`${mainBase}/api/mounts`, {
      method: 'POST',
      headers: { ...AUTH, 'content-type': 'application/json' },
      body
    });
    assert.equal(res.status, 400, label);
    const err = await json(res);
    assert.match(err.error, /^invalid mount config:/, label);
  }
});

test('mounts_register：Content-Length 先拒与流式累计闸均 413', async () => {
  const port = Number(new URL(mainBase).port);
  // Content-Length 超限（70000 > 64KB）：显式头先拒
  const big = Buffer.alloc(70_000, 0x61);
  const clRes = await rawRequest(port, {
    method: 'POST',
    path: '/api/mounts',
    headers: { ...AUTH, 'content-length': String(big.length), 'content-type': 'application/json' },
    chunks: [big]
  });
  assert.equal(clRes.status, 413);
  assert.deepEqual(JSON.parse(clRes.body), { error: 'payload too large' });

  // 无 Content-Length（chunked）：流式累计闸在超限即拒
  const chunkedRes = await rawRequest(port, {
    method: 'POST',
    path: '/api/mounts',
    headers: { ...AUTH, 'transfer-encoding': 'chunked', 'content-type': 'application/json' },
    chunks: [Buffer.alloc(40_000, 0x61), Buffer.alloc(40_000, 0x61)]
  });
  assert.equal(chunkedRes.status, 413);
  assert.deepEqual(JSON.parse(chunkedRes.body), { error: 'payload too large' });

  // 无 body POST（Content-Length: 0）→ 400 serde（非 5xx，C5 实证同型）
  const emptyRes = await rawRequest(port, {
    method: 'POST',
    path: '/api/mounts',
    headers: { ...AUTH, 'content-length': '0' }
  });
  assert.equal(emptyRes.status, 400);
  assert.match(JSON.parse(emptyRes.body).error, /^invalid mount config:/);
});

// ---------- 7. kroki_proxy ----------

test('kroki_proxy：转发成功（raw body + text/plain）与 serde 400 / lang 白名单', async () => {
  mockLog.length = 0;
  const source = 'graph TD;A-->B;';
  const res = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify({ lang: 'mermaid', source })
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await json(res), { svg: `<svg data-lang="mermaid">${source}</svg>` });
  const received = mockLog.find((e) => e.method === 'POST' && e.path === '/kroki/mermaid/svg');
  assert.ok(received, '上游收到 POST /kroki/mermaid/svg');
  assert.equal(received.body, source, 'raw 源码透传（不包装）');
  assert.match(received.headers['content-type'], /^text\/plain/);

  // serde 400
  const bad = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: 'notjson'
  });
  assert.equal(bad.status, 400);
  assert.match((await json(bad)).error, /^invalid kroki request:/);

  // lang 白名单拒绝（不触达上游）
  const badLang = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify({ lang: 'Bad/Lang', source: 'x' })
  });
  assert.equal(badLang.status, 400);
  assert.deepEqual(await json(badLang), { error: 'invalid diagram language' });
});

test('kroki_proxy：上游错误映射（4xx→400 / 5xx→500）与 Content-Length 先拒 413', async () => {
  const up404 = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify({ lang: 'fail404', source: 'x' })
  });
  assert.equal(up404.status, 400);
  assert.deepEqual(await json(up404), { error: 'kroki 404: kroki-not-found' });

  const up500 = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: JSON.stringify({ lang: 'fail500', source: 'x' })
  });
  assert.equal(up500.status, 500);
  assert.deepEqual(await json(up500), { error: 'kroki 500: boom' });

  // Content-Length 先拒（>1MB）
  const big = JSON.stringify({ lang: 'mermaid', source: 'a'.repeat(1_100_000) });
  const tooBig = await fetch(`${mainBase}/api/kroki`, {
    method: 'POST',
    headers: { ...AUTH, 'content-type': 'application/json' },
    body: big
  });
  assert.equal(tooBig.status, 413);
  assert.deepEqual(await json(tooBig), { error: 'payload too large' });
});
