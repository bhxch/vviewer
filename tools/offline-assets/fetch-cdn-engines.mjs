#!/usr/bin/env node
// fetch-cdn-engines.mjs — 离线构建期本地化允许的 7 个 CDN 图表引擎（排除 EPL-2.0 的
// bytefield-svg）：抓取 jsdelivr `+esm` 产物 → 校验/打包为**单文件自包含 ESM**
// `<out>/engines/<id>.mjs`；抓取对应包 LICENSE/NOTICE 全文 → `<out>/licenses/engines/<id>/`；
// 写/合并 `<out>/manifest.json`（`engines` 分段：sha256/来源 URL/版本/许可证 id）。
//
// 自包含处理（评审要求）：jsdelivr `+esm` 仅把 CJS 转 ESM，ESM 依赖仍保留
// `/npm/<pkg>@<ver>/.../+esm` 绝对路径导入（浏览器会回源 cdn.jsdelivr.net，离线必挂）。
// 故对含 `/npm/` 导入的入口递归拉取依赖图，用 esbuild（workspace 依赖，apps/vscode）
// 打包成单文件；相对/裸/非 jsdelivr 导入与残留 `https://cdn.jsdelivr.net` 字面量直接
// fail-fast。excalidraw/d2/hpcc 的 +esm 自身单文件自包含，不走打包。
//
// 许可：优先抓 npm 包内声明的 LICENSE/NOTICE 候选文件；@excalidraw/utils 与
// @softwaretechnik/dbml-renderer 的 npm tarball 未随附许可文件（spdx 字段 MIT/ISC）→
// 按仓库既有先例回退 `tools/grammar-builder/canonical-licenses/<SPDX>.txt` 全文，并在
// manifest 记录 licenseSource='canonical'/licenseFallbackReason='license-file-missing'。
// 未配置 canonicalLicense 且候选文件抓取失败即抛错。
//
// 构建期联网（jsdelivr）；单测全部 mock fetchText，不走网。输出目录不入库。
// 用法：node tools/offline-assets/fetch-cdn-engines.mjs --out <dir>
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const DEFAULT_CANONICAL_DIR = path.resolve(REPO_ROOT, 'tools', 'grammar-builder', 'canonical-licenses');
const JSDELIVR_NPM_PREFIX = 'https://cdn.jsdelivr.net/npm/';
const USAGE = '用法：node tools/offline-assets/fetch-cdn-engines.mjs --out <dir>';

/** 7 个允许本地化的 CDN 图表引擎（版本钉死；bytefield/bytefield-svg 为 EPL-2.0 排除）。 */
export const ENGINE_SPECS = Object.freeze([
  {
    id: 'excalidraw',
    url: 'https://cdn.jsdelivr.net/npm/@excalidraw/utils@0.1.5/+esm',
    licensePkg: '@excalidraw/utils@0.1.5',
    licenseId: 'MIT',
    licenseFiles: [],
    canonicalLicense: 'MIT.txt'
  },
  {
    id: 'd2',
    url: 'https://cdn.jsdelivr.net/npm/@d2lang/d2@0.1.34/+esm',
    licensePkg: '@d2lang/d2@0.1.34',
    licenseId: 'MPL-2.0',
    licenseFiles: ['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt']
  },
  {
    id: 'vega',
    url: 'https://cdn.jsdelivr.net/npm/vega-embed@7.3.0/+esm',
    licensePkg: 'vega-embed@7.3.0',
    licenseId: 'BSD-3-Clause',
    licenseFiles: ['LICENSE']
  },
  {
    id: 'hpcc',
    url: 'https://cdn.jsdelivr.net/npm/@hpcc-js/wasm-graphviz@1.30.0/+esm',
    licensePkg: '@hpcc-js/wasm-graphviz@1.30.0',
    licenseId: 'Apache-2.0',
    licenseFiles: ['LICENSE']
  },
  {
    id: 'wavedrom',
    url: 'https://cdn.jsdelivr.net/npm/wavedrom@3.7.0/+esm',
    licensePkg: 'wavedrom@3.7.0',
    licenseId: 'MIT',
    licenseFiles: ['LICENSE']
  },
  {
    id: 'dbml',
    url: 'https://cdn.jsdelivr.net/npm/@softwaretechnik/dbml-renderer@1.0.31/+esm',
    licensePkg: '@softwaretechnik/dbml-renderer@1.0.31',
    licenseId: 'ISC',
    licenseFiles: [],
    canonicalLicense: 'ISC.txt'
  },
  {
    id: 'bpmn',
    url: 'https://cdn.jsdelivr.net/npm/bpmn-js@18.31.0/lib/NavigatedViewer.js/+esm',
    licensePkg: 'bpmn-js@18.31.0',
    licenseId: 'SEE LICENSE IN LICENSE',
    licenseFiles: ['LICENSE']
  }
]);

const BYTEFIELD_RE = /bytefield/i;

/** 模块加载期硬不变量：默认清单恰好 7 个允许引擎且不含 bytefield-svg。 */
if (ENGINE_SPECS.length !== 7) {
  throw new Error(`ENGINE_SPECS 必须恰好 7 个允许引擎（当前 ${ENGINE_SPECS.length}）`);
}
for (const spec of ENGINE_SPECS) {
  if (BYTEFIELD_RE.test(spec.id) || BYTEFIELD_RE.test(spec.url) || BYTEFIELD_RE.test(spec.licensePkg)) {
    throw new Error(`ENGINE_SPECS 不得包含 bytefield-svg（EPL-2.0 排除）：${spec.id}`);
  }
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function defaultFetchText(url) {
  return fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`下载失败：GET ${url} -> HTTP ${res.status}`);
    return res.text();
  });
}

function parsePinnedPackage(pkgSpec) {
  const m = /^((?:@[^/]+\/)?[^@/]+)@(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/.exec(String(pkgSpec ?? ''));
  if (!m) throw new Error(`无效钉死包规格（期望 name@x.y.z）：${pkgSpec}`);
  return { name: m[1], version: m[2] };
}

/** 校验 specs（默认/自定义）：唯一 id、钉死 jsdelivr URL、许可字段齐备、无 bytefield。 */
function validateSpecs(specs) {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error('fetchCdnEngines 需要非空 specs 列表');
  }
  const ids = new Set();
  for (const spec of specs) {
    const id = String(spec?.id ?? '');
    const url = String(spec?.url ?? '');
    const licensePkg = String(spec?.licensePkg ?? '');
    const licenseId = String(spec?.licenseId ?? '');
    if (BYTEFIELD_RE.test(id) || BYTEFIELD_RE.test(url) || BYTEFIELD_RE.test(licensePkg)) {
      throw new Error(`[cdn-engines] 拒绝 bytefield-svg（EPL-2.0 排除，不在离线允许集）：${id || url}`);
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`[cdn-engines] 非法引擎 id：${id}`);
    if (ids.has(id)) throw new Error(`[cdn-engines] specs 含重复引擎 id：${id}`);
    ids.add(id);
    if (!url.startsWith(JSDELIVR_NPM_PREFIX) || !url.endsWith('+esm') || /@latest\b/.test(url)) {
      throw new Error(`[cdn-engines] 引擎 ${id} URL 必须是钉死版本的 jsdelivr +esm：${url}`);
    }
    if (!/@\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?(?:\/|$)/.test(url.slice(JSDELIVR_NPM_PREFIX.length))) {
      throw new Error(`[cdn-engines] 引擎 ${id} URL 未钉死精确版本：${url}`);
    }
    parsePinnedPackage(licensePkg);
    if (licenseId.trim() === '') throw new Error(`[cdn-engines] 引擎 ${id} 缺少 licenseId`);
    const licenseFiles = spec.licenseFiles ?? [];
    if (!Array.isArray(licenseFiles)) {
      throw new Error(`[cdn-engines] 引擎 ${id} 的 licenseFiles 必须是数组`);
    }
    for (const file of licenseFiles) {
      if (typeof file !== 'string' || file.trim() === '' || /[\\/]/.test(file)) {
        throw new Error(`[cdn-engines] 引擎 ${id} 的 licenseFiles 含非法文件名：${file}`);
      }
    }
    if (licenseFiles.length === 0 && (typeof spec.canonicalLicense !== 'string' || spec.canonicalLicense.trim() === '')) {
      throw new Error(`[cdn-engines] 引擎 ${id} 无可用许可来源（licenseFiles 与 canonicalLicense 均为空）`);
    }
  }
}

/**
 * 提取源码中的 ESM 外部导入说明符（静态 import/export-from 与动态 import("...")）。
 * 约束：语句边界锚定 + 子句字符集不含引号/分号/括号，避免把压缩代码里的字符串字面量
 * （如 "imported Memory" / { name: "import" }）误判为导入。
 */
export function findImportSpecifiers(text) {
  const specs = new Set();
  const patterns = [
    /(?:^|[;}\n])\s*import\s*(?:[\w$*{},\s]*?\bfrom\s*)?["']([^"']+)["']/g,
    /(?:^|[;}\n])\s*export\s*[\w$*{},\s]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g
  ];
  for (const re of patterns) {
    for (const match of text.matchAll(re)) specs.add(match[1]);
  }
  return [...specs];
}

/** 自包含断言：不得有残留 import 说明符，也不得残留 jsdelivr CDN 直链字面量。 */
function assertSelfContained(text, id) {
  const external = findImportSpecifiers(text);
  if (external.length > 0) {
    throw new Error(
      `[cdn-engines] 引擎 ${id} 的产物非自包含：残留外部 import 说明符 ` +
        `${external.slice(0, 5).join(', ')}${external.length > 5 ? ` 等 ${external.length} 个` : ''}`
    );
  }
  if (text.includes('https://cdn.jsdelivr.net')) {
    throw new Error(
      `[cdn-engines] 引擎 ${id} 的产物非自包含：残留 https://cdn.jsdelivr.net 直链`
    );
  }
}

function normalizeCdnPath(specifier) {
  if (specifier.startsWith('/npm/')) return specifier;
  if (specifier.startsWith(JSDELIVR_NPM_PREFIX)) {
    return new URL(specifier).pathname;
  }
  return null;
}

let esbuildApi;
function loadEsbuild() {
  if (!esbuildApi) {
    const bases = [
      REPO_ROOT,
      process.cwd(),
      path.join(REPO_ROOT, 'apps', 'vscode'),
      path.join(process.cwd(), 'apps', 'vscode')
    ];
    for (const base of bases) {
      try {
        const req = createRequire(path.join(base, 'package.json'));
        esbuildApi = req('esbuild');
        break;
      } catch {
        /* 尝试下一候选 */
      }
    }
    if (!esbuildApi) {
      throw new Error(
        '缺少 esbuild（workspace 依赖，pnpm install 后位于 apps/vscode/node_modules/esbuild）；' +
          '无法把 jsdelivr +esm 的 /npm/ 依赖图打包为单文件自包含 ESM'
      );
    }
  }
  return esbuildApi;
}

/** 把 +esm 入口及其 `/npm/` 依赖图打成单文件自包含 ESM（esbuild plugin 经 fetchText 取模块）。 */
async function bundleJsdelivrGraph({ spec, entryText, fetchText }) {
  const esbuild = loadEsbuild();
  const entryPath = normalizeCdnPath(spec.url);
  if (entryPath === null) throw new Error(`[cdn-engines] 引擎 ${spec.id} URL 不是 jsdelivr /npm/：${spec.url}`);
  const moduleTexts = new Map([
    [entryPath, entryText],
    [spec.url, entryText]
  ]);
  const loadedUrls = new Set([spec.url]);

  const plugin = {
    name: 'jsdelivr-npm-graph',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const cdnPath = normalizeCdnPath(args.path);
        if (cdnPath !== null) return { path: cdnPath, namespace: 'cdn' };
        if (args.path.startsWith('.')) {
          return {
            errors: [
              {
                text: `无法本地化的相对依赖：${args.path}（来自 ${args.importer}）`
              }
            ]
          };
        }
        // 非 jsdelivr 裸说明符（典型：依赖内被分支守卫的 CJS require("crypto") 等）：
        // 标 external 交 esbuild 转为 __require 守卫调用（浏览器分支不走）；若最终仍以
        // ESM import 残留，由 assertSelfContained 在落盘前 fail-fast。
        return { external: true };
      });
      build.onLoad({ filter: /.*/, namespace: 'cdn' }, async (args) => {
        let text = moduleTexts.get(args.path);
        if (text === undefined) {
          const url = `https://cdn.jsdelivr.net${args.path}`;
          text = await fetchText(url);
          if (typeof text !== 'string' || text.trim() === '') {
            throw new Error(`空模块：GET ${url}`);
          }
          moduleTexts.set(args.path, text);
          moduleTexts.set(url, text);
          loadedUrls.add(url);
        }
        return { contents: text, loader: 'js' };
      });
    }
  };

  let result;
  try {
    result = await esbuild.build({
      entryPoints: [spec.url],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      write: false,
      logLevel: 'silent',
      legalComments: 'none',
      plugins: [plugin]
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 打包 jsdelivr 依赖图失败：${message}`, {
      cause: err
    });
  }
  const output = result.outputFiles?.[0]?.text;
  if (typeof output !== 'string' || output.trim() === '') {
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 打包产物为空`);
  }
  return { text: output, modules: loadedUrls.size };
}

async function loadEngineModuleText(spec, fetchText) {
  const raw = await fetchText(spec.url);
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 +esm 内容为空：${spec.url}`);
  }
  const imports = findImportSpecifiers(raw);
  if (imports.length === 0) {
    assertSelfContained(raw, spec.id);
    return { text: raw, bundled: false, modules: 1 };
  }
  const nonJsdelivr = imports.filter((s) => !s.startsWith('/npm/'));
  if (nonJsdelivr.length > 0) {
    throw new Error(
      `[cdn-engines] 引擎 ${spec.id} 的 +esm 产物非自包含：含不可本地化的外部依赖 ` +
        `${nonJsdelivr.slice(0, 5).join(', ')}`
    );
  }
  const bundled = await bundleJsdelivrGraph({ spec, entryText: raw, fetchText });
  assertSelfContained(bundled.text, spec.id);
  return { text: bundled.text, bundled: true, modules: bundled.modules };
}

async function fetchEngineLicense(spec, fetchText, canonicalLicensesDir) {
  if (spec.licenseFiles.length === 0) {
    const canonicalPath = path.join(canonicalLicensesDir, spec.canonicalLicense);
    if (!fs.existsSync(canonicalPath)) {
      throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 canonical 许可文本缺失：${canonicalPath}`);
    }
    const text = fs.readFileSync(canonicalPath, 'utf8');
    if (text.trim() === '') {
      throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 canonical 许可文本为空：${canonicalPath}`);
    }
    return {
      licenseSource: 'canonical',
      licenseFallbackReason: 'license-file-missing',
      files: [
        {
          file: 'LICENSE',
          sourceUrl: `canonical:${spec.canonicalLicense}`,
          text
        }
      ]
    };
  }
  const files = [];
  for (const file of spec.licenseFiles) {
    const url = `${JSDELIVR_NPM_PREFIX}${spec.licensePkg}/${file}`;
    let text;
    try {
      text = await fetchText(url);
    } catch (err) {
      throw new Error(
        `[cdn-engines] 引擎 ${spec.id} 的 LICENSE/NOTICE 抓取失败（${url}）：` +
          `${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    }
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 LICENSE/NOTICE 为空：${url}`);
    }
    files.push({ file, sourceUrl: url, text });
  }
  return { licenseSource: 'package', licenseFallbackReason: null, files };
}

function readManifestObject(manifestPath) {
  if (!fs.existsSync(manifestPath)) return {};
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`manifest.json 结构非法（期望对象）：${manifestPath}`);
  }
  return parsed;
}

function writeManifestSection(manifestPath, key, section) {
  const manifest = readManifestObject(manifestPath);
  manifest[key] = section;
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * 下载 7 个（或给定 specs 的）CDN 引擎为本地自包含模块 + 许可全文 + manifest。
 * @param {{
 *   outDir: string,
 *   specs?: readonly object[],
 *   fetchText?: (url: string) => Promise<string>,
 *   canonicalLicensesDir?: string
 * }} options
 * @returns {Promise<{ engines: object[], totals: { engines: number, bytes: number }, manifestPath: string }>}
 */
export async function fetchCdnEngines({
  outDir,
  specs = ENGINE_SPECS,
  fetchText = defaultFetchText,
  canonicalLicensesDir = DEFAULT_CANONICAL_DIR
} = {}) {
  if (typeof outDir !== 'string' || outDir.trim() === '') {
    throw new Error(`fetchCdnEngines 需要 outDir\n${USAGE}`);
  }
  validateSpecs(specs);

  const outRoot = path.resolve(outDir);
  const enginesDir = path.join(outRoot, 'engines');
  const licensesDir = path.join(outRoot, 'licenses', 'engines');
  const manifestPath = path.join(outRoot, 'manifest.json');

  fs.rmSync(enginesDir, { recursive: true, force: true });
  fs.rmSync(licensesDir, { recursive: true, force: true });
  fs.mkdirSync(enginesDir, { recursive: true });
  fs.mkdirSync(licensesDir, { recursive: true });

  const entries = [];
  let totalBytes = 0;
  try {
    for (const spec of specs) {
      const parsedPkg = parsePinnedPackage(spec.licensePkg);
      const mod = await loadEngineModuleText(spec, fetchText);
      const moduleText = mod.text.endsWith('\n') ? mod.text : `${mod.text}\n`;
      fs.writeFileSync(path.join(enginesDir, `${spec.id}.mjs`), moduleText);

      const license = await fetchEngineLicense(spec, fetchText, canonicalLicensesDir);
      const licenseDir = path.join(licensesDir, spec.id);
      fs.mkdirSync(licenseDir, { recursive: true });
      const licenseEntries = [];
      for (const item of license.files) {
        fs.writeFileSync(path.join(licenseDir, item.file), item.text);
        licenseEntries.push({
          file: item.file,
          sourceUrl: item.sourceUrl,
          bytes: Buffer.byteLength(item.text),
          sha256: sha256Hex(item.text)
        });
      }
      const bytes = Buffer.byteLength(moduleText);
      totalBytes += bytes;
      entries.push({
        id: spec.id,
        url: spec.url,
        package: parsedPkg.name,
        version: parsedPkg.version,
        licensePkg: spec.licensePkg,
        licenseId: spec.licenseId,
        file: `engines/${spec.id}.mjs`,
        sha256: sha256Hex(moduleText),
        bytes,
        selfContained: true,
        bundled: mod.bundled,
        modules: mod.modules,
        licenseDir: `licenses/engines/${spec.id}`,
        licenseSource: license.licenseSource,
        licenseFallbackReason: license.licenseFallbackReason,
        licenseFiles: licenseEntries.map((item) => item.file),
        licenseDetails: licenseEntries
      });
    }
    const section = {
      engines: entries,
      totals: { engines: entries.length, bytes: totalBytes }
    };
    writeManifestSection(manifestPath, 'engines', section);
    return { ...section, manifestPath };
  } catch (err) {
    fs.rmSync(enginesDir, { recursive: true, force: true });
    fs.rmSync(licensesDir, { recursive: true, force: true });
    throw err;
  }
}

/**
 * 解析 CLI 参数（纯函数）。
 * @param {string[]} argv
 * @returns {{ ok: true, outDir: string } | { ok: false, error: string }}
 */
export function parseEngineCliArgs(argv) {
  let outDir;
  const fail = (message) => ({ ok: false, error: `${message}\n${USAGE}` });
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    try {
      if (arg === '--out' || arg.startsWith('--out=')) {
        if (arg.includes('=')) outDir = arg.slice(arg.indexOf('=') + 1);
        else {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith('--')) throw new Error('--out 缺少参数值');
          outDir = next;
          i += 1;
        }
      } else if (arg === '--help' || arg === '-h') {
        return fail('帮助');
      } else {
        return fail(`未知参数：${arg}`);
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }
  if (typeof outDir !== 'string' || outDir.trim() === '') return fail('缺少 --out <dir>');
  return { ok: true, outDir };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

async function main() {
  const parsed = parseEngineCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[offline-assets] ${parsed.error}`);
    process.exit(1);
  }
  try {
    const result = await fetchCdnEngines({ outDir: parsed.outDir });
    console.log(
      `[offline-assets] engines 完成：${result.totals.engines} 个 / ${result.totals.bytes} 字节 → ` +
        `${result.manifestPath}`
    );
  } catch (err) {
    console.error(`[offline-assets] engines 失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

if (isMain) {
  void main();
}
