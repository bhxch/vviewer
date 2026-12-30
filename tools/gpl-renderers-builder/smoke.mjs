#!/usr/bin/env node
// smoke.mjs — GPL 可选 CAD / 3D 渲染器包的手动冒烟脚本（不进 CI 门禁；纯 Node，
// 不依赖浏览器/playwright）。
//
// 用法（手动）：
//   1. 先用构建器产出真实包目录（Task 7）：
//        node tools/gpl-renderers-builder/build.mjs --version 0.0.0-dev --out .temp/gpl-renderers-build
//   2. 纯结构与完整性校验（失败 exit 1）：
//        node tools/gpl-renderers-builder/smoke.mjs --dir .temp/gpl-renderers-build
//   3. 校验通过后顺带起本地静态服务供人工检查（Ctrl+C 结束）：
//        node tools/gpl-renderers-builder/smoke.mjs --dir .temp/gpl-renderers-build --port 4174
//
// 在真实 web 应用里启用的手动冒烟（设置 gplRenderers.base 只接受 https 或以 / 结尾的
// 同源绝对路径，http 独立端口会被 baseOk 拒绝）：
//   - 同源路径方式：把包目录复制或软链到 apps/web/build/gpl-renderers/，用
//     `pnpm --filter web preview --host 127.0.0.1 --port 4173`（e2e 产物服务）或任意
//     同源静态服务提供页面；设置中心「网络资源 → GPL 可选渲染器包地址」填
//     `/gpl-renderers/`，保存后刷新，打开样例 .dxf/.glb/.stl 确认画布非空且控制台
//     无错误；
//   - 或把 --port 起的服务经 HTTPS 反向代理暴露为 `https://<host>/.../`（以 / 结尾）。
//   浏览器人工核对为可选项；自动化 e2e 夹具见 apps/web/e2e/b-gpl-renderers.spec.ts。
//   真实包 + demo 样例的真实渲染用自动化为 apps/web/e2e/b-gpl-renderers-real.spec.ts
//   （先按上面命令构成本目录后本地运行，缺包/离线 skip，不进 CI）。
//
// 结构校验内容：
//   - 顶层布局（manifest.json / package.json / dist / assets/viewer / LICENSES /
//     THIRD_PARTY_NOTICES.md / SOURCE / SOURCE-MANIFEST.json / README.md）；
//   - manifest.json 与宿主绑定表（apps/web/src/lib/gplRenderersSpecs.json）及
//     apps/web/package.json 的 @file-viewer/core 版本逐字段一致；
//   - 两个入口与 host-core shim 存在且非空；关键 wasm/js 资产存在且达到体积下限；
//   - SOURCE-MANIFEST.json 每行文件存在、bytes 与 sha256 一致；
//   - package.json 的 contentHash 与除 package.json 外全文件重算结果一致；
//   - LICENSES/ 与 SOURCE/BUILDING.md 存在且非空。
// 失败即打印问题清单并 exit 1。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');
const DEFAULT_DIR = '.temp/gpl-renderers-build';
const MANIFEST_ASSETS_BASE = 'assets/viewer/';
const PACKAGE_NAME = '@bhxch/vviewer-gpl-renderers';
const PACKAGE_LICENSE = 'SEE LICENSE IN LICENSES/README.md';

/** 关键运行态资产体积下限（byte）：防截断/占位/漏拷；真实构建实测值见 README */
const KEY_ASSET_MIN_BYTES = Object.freeze({
  'assets/viewer/wasm/cad/0.8.5/dwg-worker.js': 1024,
  'assets/viewer/wasm/cad/0.8.5/libredwg-web.js': 1024,
  'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm': 1_000_000,
  'assets/viewer/wasm/cad/0.8.5/dwfv-render.wasm': 1024,
  'assets/viewer/wasm/model/occt-worker.js': 256,
  'assets/viewer/wasm/model/occt-import-js.js': 1024,
  'assets/viewer/wasm/model/occt-import-js.wasm': 1_000_000
});

/** 关键许可/通知文件（非空校验） */
const KEY_LICENSE_FILES = Object.freeze([
  'assets/viewer/wasm/cad/0.8.5/LICENSE',
  'assets/viewer/wasm/cad/0.8.5/GPL-3.0.txt',
  'assets/viewer/wasm/model/LICENSE.occt.txt',
  'assets/viewer/wasm/model/LICENSE.occt-import-js.txt'
]);

const REQUIRED_TOP_LEVEL = Object.freeze([
  'README.md',
  'manifest.json',
  'package.json',
  'THIRD_PARTY_NOTICES.md',
  'SOURCE-MANIFEST.json',
  'dist',
  'assets/viewer',
  'LICENSES',
  'SOURCE/BUILDING.md'
]);

const CONTENT_TYPES = Object.freeze({
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
});

function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

function parseArgs(argv) {
  const opts = { dir: DEFAULT_DIR, port: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--dir' || arg === '--port') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`smoke: 缺少参数值：${arg}`);
      i += 1;
      if (arg === '--dir') opts.dir = value;
      else opts.port = Number(value);
      continue;
    }
    if (arg.startsWith('--dir=')) {
      opts.dir = arg.slice('--dir='.length);
      continue;
    }
    if (arg.startsWith('--port=')) {
      opts.port = Number(arg.slice('--port='.length));
      continue;
    }
    throw new Error(`smoke: 未知参数：${arg}（--help 查看用法）`);
  }
  if (opts.dir === '') throw new Error('smoke: --dir 不能为空');
  if (opts.port !== null && (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)) {
    throw new Error(`smoke: --port 非法：${String(opts.port)}`);
  }
  return opts;
}

function usage() {
  return [
    '用法：node tools/gpl-renderers-builder/smoke.mjs [--dir <dir>] [--port <port>]',
    `  --dir   构建出的可选包目录（缺省 ${DEFAULT_DIR}）`,
    '  --port  校验通过后起本地静态 HTTP 服务（/gpl-renderers/ 前缀），人工检查用'
  ].join('\n');
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function walkFiles(dir) {
  const out = [];
  const walk = (current) => {
    const entries = fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        out.push({ rel: path.relative(dir, abs).split(path.sep).join('/'), abs });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function resolveDir(dirArg) {
  if (path.isAbsolute(dirArg)) return dirArg;
  const fromCwd = path.resolve(process.cwd(), dirArg);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(REPO_ROOT, dirArg);
}

function readJson(file, problems, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(`${label} 不可读或非合法 JSON：${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function sameArray(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * 校验包目录结构、manifest 契约与完整性（纯 Node）。
 * @param {string} dir
 * @returns {string[]} 问题清单（空 = 通过）
 */
export function checkPackage(dir) {
  const problems = [];
  if (!isDirectory(dir)) {
    return [`包目录不存在或不是目录：${dir}`];
  }

  for (const rel of REQUIRED_TOP_LEVEL) {
    if (!fs.existsSync(path.join(dir, rel))) problems.push(`缺少顶层条目：${rel}`);
  }

  const specsPath = path.join(REPO_ROOT, 'apps/web/src/lib/gplRenderersSpecs.json');
  const specs = readJson(specsPath, problems, '宿主绑定表 gplRenderersSpecs.json');
  const webPkg = readJson(path.join(REPO_ROOT, 'apps/web/package.json'), problems, 'apps/web/package.json');
  const expectedCoreVersion = webPkg?.dependencies?.['@file-viewer/core'];
  if (typeof expectedCoreVersion !== 'string' || expectedCoreVersion === '') {
    problems.push('apps/web/package.json 缺少 dependencies["@file-viewer/core"]');
  }

  // ---- manifest.json ----
  const manifest = readJson(path.join(dir, 'manifest.json'), problems, 'manifest.json');
  if (manifest !== null) {
    if (manifest.schemaVersion !== 1) {
      problems.push(`manifest.schemaVersion 应为 1（实得 ${String(manifest.schemaVersion)}）`);
    }
    if (expectedCoreVersion && manifest.coreVersion !== expectedCoreVersion) {
      problems.push(
        `manifest.coreVersion 应为 ${expectedCoreVersion}（实得 ${String(manifest.coreVersion)}）`
      );
    }
    if (manifest.assetsBase !== MANIFEST_ASSETS_BASE) {
      problems.push(
        `manifest.assetsBase 应为 ${MANIFEST_ASSETS_BASE}（实得 ${String(manifest.assetsBase)}）`
      );
    }
    const renderers = manifest.renderers;
    const keys = renderers && typeof renderers === 'object' ? Object.keys(renderers).sort() : [];
    if (keys.length !== 2 || keys[0] !== 'cad' || keys[1] !== 'model') {
      problems.push(`manifest.renderers 键集必须恰为 cad/model（实得 ${keys.join(',') || '无'}）`);
    }
    for (const kind of ['cad', 'model']) {
      const entry = renderers?.[kind];
      const spec = specs?.[kind];
      if (!entry || typeof entry !== 'object') {
        problems.push(`manifest.renderers.${kind} 缺失或非对象`);
        continue;
      }
      if (!spec) continue;
      if (entry.id !== spec.id) {
        problems.push(`manifest.renderers.${kind}.id 应为 ${spec.id}（实得 ${String(entry.id)}）`);
      }
      if (entry.export !== spec.export) {
        problems.push(
          `manifest.renderers.${kind}.export 应为 ${spec.export}（实得 ${String(entry.export)}）`
        );
      }
      if (!sameArray(entry.extensions, spec.extensions)) {
        problems.push(`manifest.renderers.${kind}.extensions 与宿主绑定表不一致`);
      }
      if (typeof entry.entry !== 'string' || entry.entry === '') {
        problems.push(`manifest.renderers.${kind}.entry 缺失`);
      } else {
        const entryAbs = path.join(dir, entry.entry);
        if (!isFile(entryAbs)) {
          problems.push(`manifest.renderers.${kind}.entry 文件不存在：${entry.entry}`);
        } else if (fs.statSync(entryAbs).size < 100) {
          problems.push(`manifest.renderers.${kind}.entry 体积过小（疑似占位）：${entry.entry}`);
        }
      }
    }
  }

  // ---- host-core shim ----
  for (const shim of ['dist/host-core.js', 'dist/host-core-assets.js']) {
    const abs = path.join(dir, shim);
    if (!isFile(abs)) {
      problems.push(`缺少 host-core shim：${shim}`);
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    if (!text.includes('Symbol.for(')) {
      problems.push(`${shim} 未从宿主全局 Symbol 槽取命名空间`);
    }
  }

  // ---- 关键资产与许可文件 ----
  for (const [rel, minBytes] of Object.entries(KEY_ASSET_MIN_BYTES)) {
    const abs = path.join(dir, rel);
    if (!isFile(abs)) {
      problems.push(`缺少关键资产：${rel}`);
      continue;
    }
    const size = fs.statSync(abs).size;
    if (size < minBytes) {
      problems.push(`关键资产体积低于下限（${size} < ${minBytes}）：${rel}`);
    }
  }
  for (const rel of KEY_LICENSE_FILES) {
    const abs = path.join(dir, rel);
    if (!isFile(abs) || fs.statSync(abs).size === 0) {
      problems.push(`缺少关键许可/通知文件或为空：${rel}`);
    }
  }
  const licensesDir = path.join(dir, 'LICENSES');
  if (isDirectory(licensesDir) && walkFiles(licensesDir).length === 0) {
    problems.push('LICENSES/ 目录为空');
  }

  // ---- SOURCE-MANIFEST.json（每行存在 + bytes/sha256 一致） ----
  const sourceManifest = readJson(path.join(dir, 'SOURCE-MANIFEST.json'), problems, 'SOURCE-MANIFEST.json');
  let runtimeCount = 0;
  if (sourceManifest !== null) {
    if (!Array.isArray(sourceManifest) || sourceManifest.length === 0) {
      problems.push('SOURCE-MANIFEST.json 应为非空数组');
    } else {
      for (const [i, row] of sourceManifest.entries()) {
        const label = `SOURCE-MANIFEST[${i}]`;
        if (!row || typeof row !== 'object' || typeof row.file !== 'string' || row.file === '') {
          problems.push(`${label} 缺少 file`);
          continue;
        }
        if (row.file.startsWith('/') || row.file.split('/').includes('..')) {
          problems.push(`${label} 路径非法：${row.file}`);
          continue;
        }
        const abs = path.join(dir, row.file);
        if (!isFile(abs)) {
          problems.push(`${label} 指向的文件不存在：${row.file}`);
          continue;
        }
        const buf = fs.readFileSync(abs);
        if (buf.length !== row.bytes) {
          problems.push(`${label} bytes 不一致（记录 ${String(row.bytes)}，实际 ${buf.length}）：${row.file}`);
        }
        if (sha256Hex(buf) !== row.sha256) {
          problems.push(`${label} sha256 不一致：${row.file}`);
        }
        runtimeCount += 1;
      }
    }
  }

  // ---- package.json + contentHash（覆盖除 package.json 外全部文件） ----
  const pkg = readJson(path.join(dir, 'package.json'), problems, 'package.json');
  if (pkg !== null) {
    if (pkg.name !== PACKAGE_NAME) {
      problems.push(`package.json name 应为 ${PACKAGE_NAME}（实得 ${String(pkg.name)}）`);
    }
    if (pkg.license !== PACKAGE_LICENSE) {
      problems.push(`package.json license 应为 ${PACKAGE_LICENSE}（实得 ${String(pkg.license)}）`);
    }
    if (!Array.isArray(pkg.files) || pkg.files.length === 0) {
      problems.push('package.json files 白名单缺失');
    }
    if (typeof pkg.contentHash !== 'string' || pkg.contentHash === '') {
      problems.push('package.json 缺少 contentHash');
    } else if (isDirectory(dir)) {
      const files = walkFiles(dir).filter((file) => file.rel !== 'package.json');
      const hash = createHash('sha256');
      for (const file of files) {
        const buf = fs.readFileSync(file.abs);
        hash.update(`${file.rel}\0${sha256Hex(buf)}\n`);
      }
      const actual = hash.digest('hex');
      if (actual !== pkg.contentHash) {
        problems.push(`contentHash 不一致（记录 ${pkg.contentHash}，重算 ${actual}）`);
      }
    }
  }

  if (problems.length === 0) {
    console.log(`smoke: OK ${dir}`);
    console.log(`  package: ${pkg?.name}@${pkg?.version}`);
    console.log(`  manifest: coreVersion=${manifest?.coreVersion}, renderers=cad,model`);
    console.log(`  SOURCE-MANIFEST: ${runtimeCount} runtime files verified (bytes + sha256)`);
    console.log(`  contentHash: ${pkg?.contentHash}`);
  }
  return problems;
}

function contentTypeFor(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

function startStaticServer(dir, port) {
  const prefix = '/gpl-renderers/';
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('method not allowed');
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('bad request');
      return;
    }
    if (!pathname.startsWith(prefix)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`not found（静态目录前缀：${prefix}）`);
      return;
    }
    const rel = pathname.slice(prefix.length);
    const abs = path.resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    if (!isFile(abs)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const body = fs.readFileSync(abs);
    res.writeHead(200, {
      'content-type': contentTypeFor(abs),
      'content-length': String(body.length),
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  server.on('error', (error) => {
    console.error(`smoke: 静态服务启动失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('');
    console.log(`静态服务已启动：http://127.0.0.1:${port}${prefix}`);
    console.log('  例：curl http://127.0.0.1:' + port + prefix + 'manifest.json');
    console.log('');
    console.log('在真实 web 应用中启用（设置只接受 https 或同源绝对路径 /.../）：');
    console.log('  1) 把本包目录复制或软链到 apps/web/build/gpl-renderers/');
    console.log('  2) 起同源页面服务（如 pnpm --filter web preview --host 127.0.0.1 --port 4173）');
    console.log('  3) 设置中心 → 网络资源 → GPL 可选渲染器包地址填 /gpl-renderers/，保存后刷新');
    console.log('  4) 打开样例 .dxf/.glb/.stl，确认画布非空且控制台无错误');
    console.log('  或把本服务经 HTTPS 反向代理暴露为 https://<host>/.../ 并填其 URL（以 / 结尾）。');
    console.log('按 Ctrl+C 结束静态服务。');
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usage());
    return;
  }
  const dir = resolveDir(opts.dir);
  const problems = checkPackage(dir);
  if (problems.length > 0) {
    console.error(`smoke: FAILED（${problems.length} 个问题）${dir}`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  if (opts.port !== null) startStaticServer(dir, opts.port);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`smoke: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exit(1);
  }
}
