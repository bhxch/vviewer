// build.mjs — GPL 可选 CAD / 3D 渲染器包（@bhxch/vviewer-gpl-renderers）的构建 CLI。
//
// 流程（spec 2026-12-29-gpl-optional-cad-3d-renderers-design.md §5.1）：
//   1. loadPins/validatePins（hostCoreVersion 读自 apps/web/package.json 的
//      dependencies['@file-viewer/core']）。
//   2. 下载并解包 pins.packages 与 pins.assets 指定的 npm 包（cache 在 workDir）。
//   3. 下载 sourceArchives 并校验 sha256；extract-subdir 形态准备 tar 提取回调。
//   4. 清空/新建 out 目录 → bundleRenderers → copyAssetSlice。
//   5. assembleLegalTree（manifest / LICENSES / SOURCE / notices / 源码归档）。
//   6. 二次写 SOURCE-MANIFEST 覆盖最终 dist/assets；checkRelativeRefs 非空即抛。
//   7. writePackageJson（含稳定 contentHash）→ 返回/打印 { version, files, bytes, contentHash }。
//
// CLI 用法：
//   node tools/gpl-renderers-builder/build.mjs --version <ver> --out <dir> \
//     [--work-dir <dir>] [--registry <url>] [--pins <path>]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_REGISTRY,
  fetchRegistryPackage,
  fetchSourceArchive,
  loadPins,
  validatePins,
} from './pins.mjs';
import { assembleLegalTree, writePackageJson } from './tree.mjs';
import { bundleRenderers, checkRelativeRefs, copyAssetSlice } from './bundle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const BUILDER_SOURCE = Object.freeze({
  id: 'gpl-renderers-builder',
  component: 'vviewer-gpl-renderers-builder',
  license: 'Apache-2.0',
});

/** @param {string} message */
function failBuild(message) {
  throw new Error(`build: ${message}`);
}

/** @param {string|Buffer|Uint8Array} content */
function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param {string} dir */
function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 递归收集普通文件（按 POSIX 相对路径字典序）。
 * @param {string} dir
 * @returns {Array<{ rel: string; abs: string }>}
 */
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
        out.push({
          rel: path.relative(dir, abs).split(path.sep).join('/'),
          abs,
        });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/**
 * 读 host @file-viewer/core 精确版本。
 * @param {string} rootDir
 */
function readHostCoreVersion(rootDir) {
  const pkgPath = path.join(rootDir, 'apps/web/package.json');
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (error) {
    failBuild(
      `无法读取 ${pkgPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const version = pkg?.dependencies?.['@file-viewer/core'];
  if (typeof version !== 'string' || version === '') {
    failBuild(`apps/web/package.json 缺少 dependencies['@file-viewer/core']`);
  }
  return version;
}

/**
 * 把 extractPath（支持 `*` 匹配单个路径段）转成匹配成员路径的正则。
 * @param {string} extractPath
 */
function extractPathPattern(extractPath) {
  if (typeof extractPath !== 'string' || extractPath === '') {
    failBuild('sourceArchives extractPath 不能为空');
  }
  const pattern = extractPath
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => segment.split('*').map(escapeRegExp).join('[^/]+'))
    .join('/');
  return new RegExp(`^${pattern}(?:/|$)`);
}

/**
 * 从整仓 tar.gz 里只提取 extractPath 指向的子目录内容到 destDir。
 * @param {{ archivePath: string; entry: any; destDir: string }} options
 */
function extractSubdirFromArchive({ archivePath, entry, destDir }) {
  let listing;
  try {
    listing = execFileSync('tar', ['-tzf', archivePath], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    failBuild(
      `列出源码归档失败 ${archivePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const pattern = extractPathPattern(entry.extractPath);
  let prefix = '';
  for (const rawLine of listing.split('\n')) {
    const normalized = rawLine.replace(/^\.\//, '').replace(/\/+$/, '');
    if (normalized === '') continue;
    const match = pattern.exec(normalized);
    if (match) {
      prefix = normalized.slice(0, match[0].length).replace(/\/+$/, '');
      break;
    }
  }
  if (prefix === '') {
    failBuild(
      `源码归档中未找到 extractPath ${String(entry.extractPath)}: ${archivePath}`,
    );
  }
  const stripComponents = prefix.split('/').length;
  fs.mkdirSync(destDir, { recursive: true });
  try {
    execFileSync(
      'tar',
      [
        '-xzf',
        archivePath,
        '-C',
        destDir,
        `--strip-components=${stripComponents}`,
        '--wildcards',
        `${prefix}/*`,
      ],
      { stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (error) {
    failBuild(
      `提取源码子目录失败 ${entry.extractPath ?? ''}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 列出 outDir 下运行态产物（dist/** + assets/**），顺序与 tree.mjs 一致。
 * @param {string} outDir
 * @returns {Array<{ rel: string; abs: string }>}
 */
function listRuntimeFiles(outDir) {
  const out = [];
  for (const root of ['dist', 'assets']) {
    const absRoot = path.join(outDir, root);
    if (!isDirectory(absRoot)) continue;
    for (const file of walkFiles(absRoot)) {
      out.push({ rel: `${root}/${file.rel}`, abs: file.abs });
    }
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/**
 * 二次写 SOURCE-MANIFEST.json：覆盖最终 dist/** + assets/**，保留 assembleLegalTree
 * 已解析出的 `source` 描述子；新增文件回落 builder 源。
 * @param {string} outDir
 */
function writeRuntimeSourceManifest(outDir) {
  const manifestPath = path.join(outDir, 'SOURCE-MANIFEST.json');
  /** @type {Map<string, any>} */
  const previous = new Map();
  if (fs.existsSync(manifestPath)) {
    try {
      const rows = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row && typeof row.file === 'string' && row.source) {
            previous.set(row.file, row.source);
          }
        }
      }
    } catch {
      // 忽略损坏的旧清单，按无前值重写
    }
  }
  const rows = listRuntimeFiles(outDir).map(({ rel, abs }) => {
    const buffer = fs.readFileSync(abs);
    return {
      file: rel,
      sha256: sha256Hex(buffer),
      bytes: buffer.length,
      source: previous.get(rel) ?? { ...BUILDER_SOURCE },
    };
  });
  fs.writeFileSync(manifestPath, `${JSON.stringify(rows, null, 2)}\n`);
}

/**
 * 执行完整构建。
 *
 * @param {{
 *   version: string;
 *   out?: string;
 *   outDir?: string;
 *   workDir?: string;
 *   registry?: string;
 *   pins?: string;
 *   pinsPath?: string;
 *   specsPath?: string;
 *   builderDir?: string;
 *   canonicalLicensesDir?: string;
 *   rootDir?: string;
 *   fetchImpl?: typeof fetch;
 * }} options
 * @returns {Promise<{ version: string; files: number; bytes: number; contentHash: string }>}
 */
export async function runBuild(options = {}) {
  if (!options || typeof options !== 'object') failBuild('缺少 options');
  const version = options.version;
  if (typeof version !== 'string' || version === '') failBuild('缺少 version');
  const outDir = options.out ?? options.outDir;
  if (typeof outDir !== 'string' || outDir === '') failBuild('缺少 out');
  const outAbs = path.resolve(outDir);
  if (outAbs === path.parse(outAbs).root) failBuild('--out 不能是文件系统根目录');

  const rootDir = options.rootDir ?? repoRoot;
  const rootAbs = path.resolve(rootDir);
  const repoAbs = path.resolve(repoRoot);
  const cwdAbs = path.resolve(process.cwd());
  const isAncestorOf = (parent, child) => child.startsWith(`${parent}${path.sep}`);
  if (
    outAbs === repoAbs ||
    outAbs === rootAbs ||
    outAbs === cwdAbs ||
    isAncestorOf(outAbs, repoAbs) ||
    isAncestorOf(outAbs, rootAbs) ||
    isAncestorOf(outAbs, cwdAbs) ||
    fs.existsSync(path.join(outAbs, '.git'))
  ) {
    failBuild(
      `拒绝清空危险输出目录 --out=${outAbs}（不得为仓库根 / 当前工作目录 / 其祖先，也不得是含 .git 的目录）`,
    );
  }

  const builderDir = options.builderDir ?? here;
  const pinsPath = options.pinsPath ?? options.pins ?? path.join(builderDir, 'pins.json');
  const specsPath =
    options.specsPath ?? path.join(repoRoot, 'apps/web/src/lib/gplRenderersSpecs.json');
  const canonicalLicensesDir =
    options.canonicalLicensesDir ?? path.join(repoRoot, 'tools/grammar-builder/canonical-licenses');
  const workDir = path.resolve(
    options.workDir ?? path.join(rootDir, '.temp', 'gpl-renderers-work'),
  );
  if (workDir === outAbs || workDir.startsWith(`${outAbs}${path.sep}`)) {
    failBuild('workDir 不得位于 out 目录内');
  }
  const registry = options.registry ?? DEFAULT_REGISTRY;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') failBuild('fetchImpl 不可用');

  let specsJson;
  try {
    specsJson = JSON.parse(fs.readFileSync(specsPath, 'utf8'));
  } catch (error) {
    failBuild(
      `无法读取 specs ${specsPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const pins = await loadPins(pinsPath);
  const hostCoreVersion = readHostCoreVersion(rootDir);
  validatePins(pins, { hostCoreVersion, specsJson });

  const packageCacheDir = path.join(workDir, 'cache');
  /** @type {Record<string, string>} */
  const packageDirs = {};
  for (const [name, pin] of Object.entries(pins.packages)) {
    const fetched = await fetchRegistryPackage({
      name,
      version: pin.version,
      integrity: pin.integrity,
      cacheDir: packageCacheDir,
      registry,
      fetchImpl,
    });
    packageDirs[name] = fetched.dir;
  }
  /** @type {Record<string, string>} */
  const assetDirs = {};
  for (const [kind, asset] of Object.entries(pins.assets)) {
    const fetched = await fetchRegistryPackage({
      name: asset.package,
      version: asset.version,
      integrity: asset.integrity,
      cacheDir: packageCacheDir,
      registry,
      fetchImpl,
    });
    assetDirs[kind] = fetched.dir;
  }

  const sourceCacheDir = path.join(workDir, 'sources');
  /** @type {Record<string, any>} */
  const sourceFiles = {};
  for (const [id, entry] of Object.entries(pins.sourceArchives)) {
    const archivePath = await fetchSourceArchive(entry, {
      cacheDir: sourceCacheDir,
      fetchImpl,
    });
    if (entry.store === 'archive') {
      sourceFiles[id] = { archivePath };
    } else if (entry.store === 'extract-subdir') {
      sourceFiles[id] = {
        archivePath,
        extract: (destDir) => extractSubdirFromArchive({ archivePath, entry, destDir }),
      };
    } else {
      failBuild(`sourceArchives.${id}.store 非法: ${String(entry.store)}`);
    }
  }

  // bundle 前确保 outDir 为空/新建
  fs.rmSync(outAbs, { recursive: true, force: true });
  fs.mkdirSync(outAbs, { recursive: true });

  await bundleRenderers({ outDir: outAbs, specsJson, packageDirs, workDir });
  for (const [kind, spec] of Object.entries(specsJson)) {
    if (!fs.existsSync(path.join(outAbs, spec.entry))) {
      failBuild(`缺少渲染器入口 ${spec.entry} (${kind})`);
    }
  }

  /** @type {Record<string, { dir: string; slice: string[] }>} */
  const assetsPackages = {};
  for (const kind of Object.keys(specsJson)) {
    const asset = pins.assets[kind];
    if (!asset || typeof asset !== 'object') {
      failBuild(`pins.assets 缺少 ${kind}`);
    }
    if (typeof assetDirs[kind] !== 'string') {
      failBuild(`assets 包未解包: ${kind}`);
    }
    assetsPackages[kind] = { dir: assetDirs[kind], slice: asset.slice };
  }
  await copyAssetSlice({ outDir: outAbs, assetsPackages, specsJson });

  /** @type {Record<string, string>} */
  const legalPackageDirs = { ...packageDirs };
  for (const [kind, asset] of Object.entries(pins.assets)) {
    if (typeof assetDirs[kind] === 'string') {
      legalPackageDirs[asset.package] = assetDirs[kind];
    }
  }

  await assembleLegalTree({
    outDir: outAbs,
    version,
    pins,
    specsJson,
    packageDirs: legalPackageDirs,
    sourceFiles,
    builderDir,
    canonicalLicensesDir,
  });

  writeRuntimeSourceManifest(outAbs);
  const missingRefs = checkRelativeRefs(outAbs);
  if (missingRefs.length > 0) {
    failBuild(`相对引用缺失:\n${missingRefs.join('\n')}`);
  }

  await writePackageJson({
    outDir: outAbs,
    version,
    repoPkgJson: path.join(rootDir, 'package.json'),
  });
  const packageJson = JSON.parse(fs.readFileSync(path.join(outAbs, 'package.json'), 'utf8'));
  const allFiles = walkFiles(outAbs);
  let bytes = 0;
  for (const file of allFiles) bytes += fs.statSync(file.abs).size;
  return {
    version,
    files: allFiles.length,
    bytes,
    contentHash: packageJson.contentHash,
  };
}

const USAGE =
  'usage: node tools/gpl-renderers-builder/build.mjs --version <ver> --out <dir> ' +
  '[--work-dir <dir>] [--registry <url>] [--pins <path>]';

/**
 * 解析 CLI 参数。
 * @param {string[]} argv
 */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const options = {};
  const flags = {
    '--version': 'version',
    '--out': 'out',
    '--work-dir': 'workDir',
    '--registry': 'registry',
    '--pins': 'pinsPath',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const key = flags[arg];
    if (!key) failBuild(`未知参数: ${arg}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      failBuild(`${arg} 缺少参数值`);
    }
    i += 1;
    options[key] = value;
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    console.error(USAGE);
    return;
  }
  if (typeof options.version !== 'string' || typeof options.out !== 'string') {
    console.error('build: 缺少必填参数 --version 或 --out');
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  try {
    const summary = await runBuild(options);
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
