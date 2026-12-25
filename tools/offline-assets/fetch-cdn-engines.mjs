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

/** 传递依赖的 LICENSE 候选文件名（顺序探测；均 404 且声明许可可映射时回退 canonical 全文）。 */
const DEPENDENCY_LICENSE_CANDIDATES = Object.freeze(['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']);

/** 声明许可（SPDX/常见简写）→ canonical 标准全文文件名（与 tools/license-bundle 同源先例）。 */
const CANONICAL_LICENSE_FILE = Object.freeze({
  '0BSD': '0BSD.txt',
  'AGPL-3.0-only': 'AGPL-3.0-only.txt',
  'Apache-2.0': 'Apache-2.0.txt',
  'Apache-2.0 WITH LLVM-exception': 'Apache-2.0-WITH-LLVM-exception.txt',
  'Artistic-2.0': 'Artistic-2.0.txt',
  BSD: 'BSD-2-Clause.txt',
  'BSD-2-Clause': 'BSD-2-Clause.txt',
  'BSD-3-Clause': 'BSD-3-Clause.txt',
  'BSL-1.0': 'BSL-1.0.txt',
  'CC0-1.0': 'CC0-1.0.txt',
  'EUPL-1.2': 'EUPL-1.2.txt',
  'GPL-3.0-only': 'GPL-3.0-only.txt',
  ISC: 'ISC.txt',
  'LGPL-2.1-only': 'LGPL-2.1-only.txt',
  MIT: 'MIT.txt',
  'MIT-0': 'MIT-0.txt',
  'MPL-2.0': 'MPL-2.0.txt',
  'PSF-2.0': 'PSF-2.0.txt',
  Unlicense: 'Unlicense.txt',
  'Unicode-3.0': 'Unicode-3.0.txt',
  'Unicode-DFS-2016': 'Unicode-DFS-2016.txt',
  WTFPL: 'WTFPL.txt',
  Zlib: 'Zlib.txt'
});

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

/**
 * 从 jsdelivr `/npm/...` 路径解析 npm 包坐标（支持 scoped 与子路径入口）。
 * `/npm/@scope/name@1.2.3/lib/x/+esm` → `{pkg:'@scope/name', version:'1.2.3'}`；
 * `/npm/name@1.2.3/+esm` → `{pkg:'name', version:'1.2.3'}`。
 */
export function parseNpmCoordinate(pathname) {
  const m = /^\/npm\/((?:@[^/]+\/)?[^/@]+)@([^/]+)(?:\/|$)/.exec(String(pathname ?? ''));
  if (!m) return null;
  return { pkg: m[1], version: m[2] };
}

/** 包坐标 → `outDir/licenses/engines/<id>/modules/<dir>/` 的目录名（scope 斜杠归一）。 */
function moduleDirName(pkg, version) {
  return `${pkg.replace(/^@/, '').replace(/\//g, '-')}@${version}`;
}

function isNotFoundError(err) {
  const message = err instanceof Error ? err.message : String(err);
  return /\b404\b|not found/i.test(message);
}

function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}

/** 从 package.json 提取声明许可（license 字符串/对象或 legacy licenses 数组）。 */
function declaredLicenseOf(pkgJson) {
  if (pkgJson === null || typeof pkgJson !== 'object') return '';
  const license = pkgJson.license;
  if (typeof license === 'string' && license.trim() !== '') return license.trim();
  if (license && typeof license === 'object' && typeof license.type === 'string' && license.type.trim() !== '') {
    return license.type.trim();
  }
  if (Array.isArray(pkgJson.licenses)) {
    const types = pkgJson.licenses
      .map((item) => (typeof item === 'string' ? item : item && typeof item.type === 'string' ? item.type : ''))
      .map((item) => item.trim())
      .filter((item) => item !== '');
    if (types.length > 0) return types.join(' OR ');
  }
  return '';
}

/** 传递依赖 LICENSE 候选列表：`SEE LICENSE IN <file>` 指定文件优先，再试通用候选名。 */
function dependencyLicenseCandidates(declaredLicense) {
  const out = [];
  const see = /^SEE LICEN[CS]E IN (.+)$/i.exec(declaredLicense);
  if (see) {
    const file = see[1].trim().replace(/^\.?\//, '');
    if (file !== '' && !/[\\/]/.test(file)) out.push(file);
  }
  for (const candidate of DEPENDENCY_LICENSE_CANDIDATES) {
    if (!out.includes(candidate)) out.push(candidate);
  }
  return out;
}

function readCanonicalLicense(canonicalLicensesDir, declaredLicense, context) {
  const canonicalFile = CANONICAL_LICENSE_FILE[declaredLicense];
  if (!canonicalFile) {
    throw new Error(
      `[cdn-engines] ${context} 无 LICENSE 文件且声明许可无法映射 canonical：` +
        `${declaredLicense}（可用：${Object.keys(CANONICAL_LICENSE_FILE).sort().join(', ')}）`
    );
  }
  const canonicalPath = path.join(canonicalLicensesDir, canonicalFile);
  if (!fs.existsSync(canonicalPath)) {
    throw new Error(`[cdn-engines] ${context} 的 canonical 许可文本缺失：${canonicalPath}`);
  }
  const text = fs.readFileSync(canonicalPath, 'utf8');
  if (text.trim() === '') {
    throw new Error(`[cdn-engines] ${context} 的 canonical 许可文本为空：${canonicalPath}`);
  }
  return { file: 'LICENSE', sourceUrl: `canonical:${canonicalFile}`, text };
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
  const urlsByPkg = new Map();

  const recordModule = (pathname, url) => {
    const coord = parseNpmCoordinate(pathname);
    if (coord === null) return;
    const key = `${coord.pkg}@${coord.version}`;
    let entry = urlsByPkg.get(key);
    if (entry === undefined) {
      entry = { pkg: coord.pkg, version: coord.version, urls: new Set() };
      urlsByPkg.set(key, entry);
    }
    entry.urls.add(url);
  };
  recordModule(entryPath, spec.url);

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
        const url = args.path === entryPath ? spec.url : `https://cdn.jsdelivr.net${args.path}`;
        let text = moduleTexts.get(args.path);
        if (text === undefined) {
          text = await fetchText(url);
          if (typeof text !== 'string' || text.trim() === '') {
            throw new Error(`空模块：GET ${url}`);
          }
          moduleTexts.set(args.path, text);
          moduleTexts.set(url, text);
        }
        recordModule(args.path, url);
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
      // legalComments 保持 esbuild 缺省（bundle 默认 'eof'）：保留依赖内 /*! / @license
      // 等版权声明到产物尾部，不再用 'none' 丢弃。
      plugins: [plugin]
    });
  } catch (err) {
    const message = errorMessage(err);
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 打包 jsdelivr 依赖图失败：${message}`, {
      cause: err
    });
  }
  const output = result.outputFiles?.[0]?.text;
  if (typeof output !== 'string' || output.trim() === '') {
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 打包产物为空`);
  }
  const modules = [...urlsByPkg.values()]
    .map((entry) => ({
      pkg: entry.pkg,
      version: entry.version,
      urls: [...entry.urls].sort()
    }))
    .sort((a, b) =>
      a.pkg === b.pkg ? a.version.localeCompare(b.version) : a.pkg.localeCompare(b.pkg)
    );
  return { text: output, modules };
}

async function loadEngineModuleText(spec, fetchText) {
  const entryCoord = parseNpmCoordinate(new URL(spec.url).pathname);
  if (entryCoord === null) {
    throw new Error(`[cdn-engines] 引擎 ${spec.id} URL 无法解析 npm 包坐标：${spec.url}`);
  }
  const raw = await fetchText(spec.url);
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 +esm 内容为空：${spec.url}`);
  }
  const imports = findImportSpecifiers(raw);
  if (imports.length === 0) {
    assertSelfContained(raw, spec.id);
    return {
      text: raw,
      bundled: false,
      modules: [{ pkg: entryCoord.pkg, version: entryCoord.version, urls: [spec.url] }]
    };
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
      declaredLicense: spec.licenseId,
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
        `[cdn-engines] 引擎 ${spec.id} 的 LICENSE/NOTICE 抓取失败（${url}）：${errorMessage(err)}`,
        { cause: err }
      );
    }
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error(`[cdn-engines] 引擎 ${spec.id} 的 LICENSE/NOTICE 为空：${url}`);
    }
    files.push({ file, sourceUrl: url, text });
  }
  return {
    declaredLicense: spec.licenseId,
    licenseSource: 'package',
    licenseFallbackReason: null,
    files
  };
}

/**
 * 抓取传递依赖包的许可全文：
 * ① 拉 package.json 取声明许可；
 * ② 依次探测 LICENSE/LICENSE.md/LICENSE.txt/COPYING（`SEE LICENSE IN <file>` 指定文件优先），
 *    命中即保存包内原文（licenseSource='package'）；
 * ③ 均无文件时按声明许可映射 canonical 全文（licenseSource='canonical' +
 *    licenseFallbackReason='license-file-missing'）；
 * ④ 缺 package.json / 无声明许可 / 声明许可无法映射 canonical 均 fail-fast 并点名包坐标。
 */
async function fetchPackageJson({ id, pkg, version, fetchText }) {
  const context = `引擎 ${id} 传递依赖 ${pkg}@${version}`;
  const pkgJsonUrl = `${JSDELIVR_NPM_PREFIX}${pkg}@${version}/package.json`;
  let pkgJsonText;
  try {
    pkgJsonText = await fetchText(pkgJsonUrl);
  } catch (err) {
    throw new Error(
      `[cdn-engines] ${context} 的 package.json 抓取失败（${pkgJsonUrl}）：${errorMessage(err)}`,
      { cause: err }
    );
  }
  try {
    const parsed = JSON.parse(String(pkgJsonText));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('期望 JSON 对象');
    }
    return parsed;
  } catch (err) {
    throw new Error(`[cdn-engines] ${context} 的 package.json 解析失败：${errorMessage(err)}`, {
      cause: err
    });
  }
}

async function fetchTransitiveLicense({ id, pkg, version, pkgJson, fetchText, canonicalLicensesDir }) {
  const context = `引擎 ${id} 传递依赖 ${pkg}@${version}`;
  const declaredLicense = declaredLicenseOf(pkgJson);
  for (const file of dependencyLicenseCandidates(declaredLicense)) {
    const url = `${JSDELIVR_NPM_PREFIX}${pkg}@${version}/${file}`;
    let text;
    try {
      text = await fetchText(url);
    } catch (err) {
      if (isNotFoundError(err)) continue;
      throw new Error(
        `[cdn-engines] ${context} 的许可候选抓取失败（${url}）：${errorMessage(err)}`,
        { cause: err }
      );
    }
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error(`[cdn-engines] ${context} 的许可文件内容为空：${url}`);
    }
    return {
      declaredLicense: declaredLicense || null,
      licenseSource: 'package',
      licenseFallbackReason: null,
      files: [{ file, sourceUrl: url, text }]
    };
  }
  if (declaredLicense === '') {
    throw new Error(
      `[cdn-engines] ${context} 无 LICENSE 文件且 package.json 未声明许可（无法 canonical 回退）`
    );
  }
  const fallback = readCanonicalLicense(canonicalLicensesDir, declaredLicense, context);
  return {
    declaredLicense,
    licenseSource: 'canonical',
    licenseFallbackReason: 'license-file-missing',
    files: [fallback]
  };
}

function writeLicenseDetails(licenseDir, files) {
  fs.mkdirSync(licenseDir, { recursive: true });
  return files.map((item) => {
    fs.writeFileSync(path.join(licenseDir, item.file), item.text);
    return {
      file: item.file,
      sourceUrl: item.sourceUrl,
      bytes: Buffer.byteLength(item.text),
      sha256: sha256Hex(item.text)
    };
  });
}

/**
 * 收集并落盘引擎加载的全部 npm 包坐标许可：入口包复用引擎顶层许可结果（不再重复抓取），
 * 传递依赖逐包抓取；每包落 `licenses/engines/<id>/modules/<safePkg>@<ver>/`。
 * jsdelivr 依赖重写可能保留版本范围（如 `%5E4.1.4`，实际解析到 4.1.4）：按传递包
 * package.json 的 `version` 归一实际包坐标并合并 URL（同一包坐标只收一份许可）。
 */
async function collectModuleLicenses({
  id,
  licenseRootDir,
  modules,
  entryPkg,
  entryVersion,
  entryLicense,
  fetchText,
  canonicalLicensesDir
}) {
  const groups = new Map();
  for (const mod of modules) {
    const isEntryRaw = mod.pkg === entryPkg && mod.version === entryVersion;
    let pkgJson = null;
    let resolvedVersion = mod.version;
    if (!isEntryRaw) {
      pkgJson = await fetchPackageJson({ id, pkg: mod.pkg, version: mod.version, fetchText });
      const pjVersion = typeof pkgJson.version === 'string' ? pkgJson.version.trim() : '';
      if (pjVersion !== '') resolvedVersion = pjVersion;
    }
    const isEntry = mod.pkg === entryPkg && resolvedVersion === entryVersion;
    const key = `${mod.pkg}@${resolvedVersion}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        pkg: mod.pkg,
        version: resolvedVersion,
        urls: new Set(),
        pkgJson,
        isEntry
      };
      groups.set(key, group);
    }
    for (const url of mod.urls) group.urls.add(url);
    if (isEntry) group.isEntry = true;
  }

  const sortedGroups = [...groups.values()].sort((a, b) =>
    a.pkg === b.pkg ? a.version.localeCompare(b.version) : a.pkg.localeCompare(b.pkg)
  );
  const entries = [];
  for (const group of sortedGroups) {
    const dirName = moduleDirName(group.pkg, group.version);
    const licenseDirRel = `licenses/engines/${id}/modules/${dirName}`;
    const licenseDirAbs = path.join(licenseRootDir, 'modules', dirName);
    const license = group.isEntry
      ? entryLicense
      : await fetchTransitiveLicense({
          id,
          pkg: group.pkg,
          version: group.version,
          pkgJson: group.pkgJson,
          fetchText,
          canonicalLicensesDir
        });
    const licenseDetails = writeLicenseDetails(licenseDirAbs, license.files);
    entries.push({
      pkg: group.pkg,
      version: group.version,
      urls: [...group.urls].sort(),
      declaredLicense: license.declaredLicense ?? null,
      licenseSource: license.licenseSource,
      licenseFallbackReason: license.licenseFallbackReason,
      licenseDir: licenseDirRel,
      licenseFiles: licenseDetails.map((item) => item.file),
      licenseDetails
    });
  }
  return entries;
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
      const licenseEntries = writeLicenseDetails(licenseDir, license.files);
      const modules = await collectModuleLicenses({
        id: spec.id,
        licenseRootDir: licenseDir,
        modules: mod.modules,
        entryPkg: parsedPkg.name,
        entryVersion: parsedPkg.version,
        entryLicense: license,
        fetchText,
        canonicalLicensesDir
      });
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
        moduleCount: modules.length,
        modules,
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
