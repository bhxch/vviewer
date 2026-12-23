#!/usr/bin/env node
// license-bundle.mjs — 运行时依赖许可全文采集与落盘（JS 闭包自 pnpm-lock；Rust 闭包自 cargo metadata）。
// 产出布局：<outDir>/js/<pkg>/<LICENSE|NOTICE|...>、<outDir>/rust/<crate>/<LICENSE|...>，
// 并把 --extra 目录（grammar/helix 等既有许可目录）合并进 outDir。
// 缺许可文件的条目在写盘前汇总抛错（列出包名/crate 名），不做静默跳过。
// 用法：node tools/license-bundle/license-bundle.mjs --out <dir> [--rust-metadata <json>] [--extra <dir>]...
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** 包根目录下视为许可/声明原文的文件名（LICENSE/LICENSE.md/LICENSE-MIT/MIT-License.txt/COPYING/NOTICE 等） */
const LICENSE_FILE_RE = /(?:licen[cs]e|copying|notice)/i;

const USAGE =
  '用法：node tools/license-bundle/license-bundle.mjs --out <dir> [--rust-metadata <json>] [--extra <dir>]...';

function unquote(value) {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 取 lockfile 顶层 section（列 0 的 key），到下一个顶层 key 行为止 */
function extractSection(lockText, key) {
  const marker = new RegExp(`^${key}:[^\\n]*$`, 'm').exec(lockText);
  if (!marker) return null;
  const rest = lockText.slice(marker.index + marker[0].length);
  const next = /^[A-Za-z][A-Za-z0-9_-]*:[^\n]*$/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/**
 * 解析 importers 段的运行时直接依赖（dependencies 段；跳过 workspace link）。
 * @returns {{ importerDirs: string[], direct: Array<{ name: string, version: string }> }}
 */
function parseImportersSection(block) {
  const importerDirs = [];
  const direct = [];
  if (!block) return { importerDirs, direct };

  let section = null;
  let current = null;
  for (const line of block.split('\n')) {
    if (/^ {2}\S.*:\s*$/.test(line)) {
      importerDirs.push(unquote(line.trim().replace(/:\s*$/, '')));
      section = null;
      current = null;
      continue;
    }
    if (/^ {4}dependencies:\s*$/.test(line)) {
      section = 'runtime';
      current = null;
      continue;
    }
    if (/^ {4}[^\s].*:\s*$/.test(line)) {
      section = null;
      current = null;
      continue;
    }
    const key = line.match(/^ {6}'?([^\s:']+)'?:\s*$/);
    if (key && section === 'runtime') {
      current = { name: key[1], version: '' };
      direct.push(current);
      continue;
    }
    if (current) {
      const v = line.match(/^ {8}version:\s*(.+?)\s*$/);
      if (v) current.version = unquote(v[1]);
    }
  }

  return {
    importerDirs,
    direct: direct.filter(
      (d) =>
        d.version &&
        !d.version.startsWith('link:') &&
        !d.version.startsWith('workspace:') &&
        !d.name.startsWith('@bhxch/vviewer-')
    )
  };
}

/**
 * 解析 snapshots 段：key `pkg@version(peer)` → dependencies 边。
 * @returns {Map<string, Array<{ name: string, version: string }>>}
 */
function parseSnapshotsSection(block) {
  const snapshots = new Map();
  if (!block) return snapshots;

  let current = null;
  let section = null;
  for (const line of block.split('\n')) {
    const keyMatch = line.match(/^ {2}(\S.*?):(?:\s*\{\})?\s*$/);
    if (keyMatch) {
      const key = unquote(keyMatch[1]);
      current = [];
      snapshots.set(key, current);
      section = null;
      continue;
    }
    if (!current) continue;
    if (/^ {4}dependencies:\s*$/.test(line)) {
      section = 'deps';
      continue;
    }
    if (/^ {4}\S/.test(line)) {
      section = null;
      continue;
    }
    if (section === 'deps') {
      const dep = line.match(/^ {6}'?([^\s:']+)'?:\s*(.+?)\s*$/);
      if (dep) current.push({ name: dep[1], version: unquote(dep[2]) });
    }
  }
  return snapshots;
}

/** 运行时依赖闭包（direct + snapshots dependencies 传递边；snapshots 缺失时保留 direct 条目） */
function collectClosure(direct, snapshots) {
  const visited = new Set();
  const queue = [];
  for (const d of direct) queue.push({ name: d.name, version: d.version });
  const closure = [];
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) break;
    const key = `${item.name}@${item.version}`;
    if (visited.has(key)) continue;
    visited.add(key);
    closure.push(item);
    const edges = snapshots.get(key);
    if (!edges) continue;
    for (const dep of edges) queue.push(dep);
  }
  closure.sort((a, b) => compareText(a.name, b.name) || compareText(a.version, b.version));
  return closure;
}

function readPackageJson(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

function packageLicenseField(pkg) {
  if (typeof pkg?.license === 'string' && pkg.license.trim()) return pkg.license;
  if (pkg?.license && typeof pkg.license === 'object' && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg?.licenses)) {
    const joined = pkg.licenses
      .map((l) => (typeof l === 'string' ? l : l?.type))
      .filter(Boolean)
      .join(',');
    if (joined) return joined;
  }
  return 'UNKNOWN';
}

/** 包根目录下的 LICENSE/LICENCE/COPYING/NOTICE 类文件（绝对路径，按文件名排序） */
function findLicenseFiles(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => (e.isFile() || e.isSymbolicLink()) && LICENSE_FILE_RE.test(e.name))
    .map((e) => path.resolve(dir, e.name))
    .sort((a, b) => compareText(path.basename(a), path.basename(b)));
}

function versionMatches(pkgVersion, baseVersion, lockVersion) {
  if (pkgVersion === baseVersion) return true;
  // 非 semver 来源（如 xlsx 的 tarball URL）：lock version 含包内版本号即视为匹配
  if (/^https?:\/\//.test(lockVersion) && typeof pkgVersion === 'string' && lockVersion.includes(pkgVersion)) {
    return true;
  }
  return false;
}

/** 在根/importer 就近 node_modules 及 .pnpm store 中定位包目录 */
function findPackageDir({ name, baseVersion, lockVersion, repoRootAbs, importerDirs }) {
  const roots = new Set([repoRootAbs]);
  for (const imp of importerDirs) roots.add(path.resolve(repoRootAbs, imp));
  for (const root of roots) {
    const dir = path.join(root, 'node_modules', name);
    const pkg = readPackageJson(dir);
    if (pkg && versionMatches(pkg.version, baseVersion, lockVersion)) return dir;
  }

  const pnpmDir = path.join(repoRootAbs, 'node_modules', '.pnpm');
  let entries;
  try {
    entries = fs.readdirSync(pnpmDir);
  } catch {
    return null;
  }
  const encodedName = name.replace(/\//g, '+');
  const encodedVersion = baseVersion.replace(/[^A-Za-z0-9._-]/g, '+');
  const prefix = `${encodedName}@${encodedVersion}`;
  for (const entry of entries) {
    // 带 peer 后缀的 pnpm store 目录以 `_` 或 `(` 分隔；边界检查防 1.2.3 误配 1.2.30
    if (entry !== prefix && !entry.startsWith(`${prefix}_`) && !entry.startsWith(`${prefix}(`)) continue;
    const dir = path.join(pnpmDir, entry, 'node_modules', name);
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return null;
}

/**
 * 采集运行时 JS 依赖闭包的许可条目。
 * @param {{ lockPath: string, repoRoot: string }} options
 * @returns {Array<{ name: string, license: string, files: string[] }>}
 */
export function collectJsLicenseEntries({ lockPath, repoRoot: root }) {
  const lockText = fs.readFileSync(lockPath, 'utf8').replace(/\r\n/g, '\n');
  const { importerDirs, direct } = parseImportersSection(extractSection(lockText, 'importers'));
  const snapshots = parseSnapshotsSection(extractSection(lockText, 'snapshots'));
  const closure = collectClosure(direct, snapshots);
  const repoRootAbs = path.resolve(root);

  // 同一包名多版本时按 name/version 排序后取首条（输出路径按包名索引）
  const byName = new Map();
  for (const item of closure) {
    const baseVersion = item.version.split('(')[0];
    if (!byName.has(item.name)) byName.set(item.name, { baseVersion, lockVersion: item.version });
  }

  const entries = [];
  for (const name of [...byName.keys()].sort(compareText)) {
    const info = byName.get(name);
    const dir = findPackageDir({
      name,
      baseVersion: info.baseVersion,
      lockVersion: info.lockVersion,
      repoRootAbs,
      importerDirs
    });
    const pkg = dir ? readPackageJson(dir) : null;
    entries.push({
      name,
      license: pkg ? packageLicenseField(pkg) : 'UNKNOWN',
      files: dir ? findLicenseFiles(dir) : []
    });
  }
  return entries;
}

/** 从 cargo metadata 的 resolve 图算运行时闭包：workspace 成员出发，仅沿 normal 依赖边 */
function selectRustRuntimePackages(metadata) {
  const packages = Array.isArray(metadata.packages) ? metadata.packages : [];
  const workspaceMembers = new Set(Array.isArray(metadata.workspace_members) ? metadata.workspace_members : []);
  const nodes = metadata.resolve?.nodes;
  if (Array.isArray(nodes) && workspaceMembers.size > 0) {
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const reachable = new Set();
    const queue = [...workspaceMembers];
    while (queue.length > 0) {
      const id = queue.shift();
      if (typeof id !== 'string' || reachable.has(id)) continue;
      reachable.add(id);
      const node = nodeById.get(id);
      if (!node) continue;
      for (const dep of node.deps ?? []) {
        const kinds = (dep.dep_kinds ?? []).map((k) => k.kind);
        const runtime = kinds.length === 0 || kinds.some((k) => k === null || k === undefined || k === 'normal');
        if (runtime && typeof dep.pkg === 'string') queue.push(dep.pkg);
      }
    }
    return packages.filter((p) => reachable.has(p.id) && !workspaceMembers.has(p.id));
  }
  return packages.filter((p) => !workspaceMembers.has(p.id));
}

/**
 * 采集 cargo metadata 中运行时 Rust crate 的许可条目。
 * @param {{ metadataPath: string }} options
 * @returns {Array<{ name: string, version: string, license: string, files: string[] }>}
 */
export function collectRustLicenseEntries({ metadataPath }) {
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const selected = selectRustRuntimePackages(metadata);
  const entries = [];
  for (const pkg of selected) {
    const manifestDir = pkg.manifest_path ? path.dirname(path.resolve(pkg.manifest_path)) : null;
    const files = manifestDir ? findLicenseFiles(manifestDir) : [];
    if (manifestDir && pkg.license_file) {
      const licenseFile = path.resolve(manifestDir, String(pkg.license_file));
      if (!files.includes(licenseFile) && fs.existsSync(licenseFile) && fs.statSync(licenseFile).isFile()) {
        files.push(licenseFile);
        files.sort((a, b) => compareText(path.basename(a), path.basename(b)));
      }
    }
    const license = typeof pkg.license === 'string' && pkg.license.trim()
      ? pkg.license
      : pkg.license_file
        ? String(pkg.license_file)
        : 'UNKNOWN';
    entries.push({
      name: String(pkg.name),
      version: String(pkg.version ?? ''),
      license,
      files
    });
  }
  entries.sort((a, b) => compareText(a.name, b.name) || compareText(a.version, b.version));
  return entries;
}

function existingLicenseFiles(entry) {
  const seen = new Set();
  const files = [];
  for (const file of Array.isArray(entry.files) ? entry.files : []) {
    if (typeof file !== 'string') continue;
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const abs = path.resolve(file);
    if (seen.has(abs)) continue;
    seen.add(abs);
    files.push(abs);
  }
  files.sort((a, b) => compareText(path.basename(a), path.basename(b)) || compareText(a, b));
  return files;
}

function copyDirContents(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  fs.cpSync(srcDir, destDir, { recursive: true, force: true });
}

/**
 * 把采集到的许可条目写盘：js/<pkg>/<license-file>、rust/<crate>/<license-file>，
 * 并把 extras 目录合并进 outDir。缺许可文件（files 为空或路径不存在）在写盘前汇总抛错。
 * @param {{
 *   outDir: string,
 *   js?: Array<{ name: string, license: string, files: string[] }>,
 *   rust?: Array<{ name: string, version: string, license: string, files: string[] }>,
 *   extras?: string[] | string
 * }} options
 * @returns {{ js: number, rust: number }}
 */
export function writeLicenseBundle({ outDir, js = [], rust = [], extras = [] }) {
  const extraDirs = Array.isArray(extras) ? extras : extras ? [extras] : [];
  for (const extra of extraDirs) {
    let stat;
    try {
      stat = fs.statSync(extra);
    } catch {
      throw new Error(`license-bundle: extras 目录不存在：${extra}`);
    }
    if (!stat.isDirectory()) throw new Error(`license-bundle: extras 不是目录：${extra}`);
  }

  const jsPrepared = [...(js ?? [])]
    .sort((a, b) => compareText(a.name, b.name))
    .map((entry) => ({ entry, files: existingLicenseFiles(entry) }));
  const rustPrepared = [...(rust ?? [])]
    .sort((a, b) => compareText(a.name, b.name) || compareText(String(a.version ?? ''), String(b.version ?? '')))
    .map((entry) => ({ entry, files: existingLicenseFiles(entry) }));

  const missing = [];
  for (const { entry, files } of jsPrepared) if (files.length === 0) missing.push(`js/${entry.name}`);
  for (const { entry, files } of rustPrepared) if (files.length === 0) missing.push(`rust/${entry.name}`);
  if (missing.length > 0) {
    throw new Error(`license-bundle: 缺少许可文件（须人工裁定）：${[...new Set(missing)].join(', ')}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  // 重跑时清掉旧 js/rust 子树，避免已移除依赖的许可残留
  fs.rmSync(path.join(outDir, 'js'), { recursive: true, force: true });
  fs.rmSync(path.join(outDir, 'rust'), { recursive: true, force: true });

  for (const { entry, files } of jsPrepared) {
    const destDir = path.join(outDir, 'js', entry.name);
    fs.mkdirSync(destDir, { recursive: true });
    for (const src of files) fs.copyFileSync(src, path.join(destDir, path.basename(src)));
  }
  for (const { entry, files } of rustPrepared) {
    const destDir = path.join(outDir, 'rust', entry.name);
    fs.mkdirSync(destDir, { recursive: true });
    for (const src of files) fs.copyFileSync(src, path.join(destDir, path.basename(src)));
  }
  for (const extra of extraDirs) copyDirContents(extra, outDir);

  return { js: jsPrepared.length, rust: rustPrepared.length };
}

function parseCliArgs(argv) {
  const opts = { out: null, rustMetadata: null, extras: [], help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--out' || arg === '--rust-metadata' || arg === '--extra') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`license-bundle: 缺少参数值：${arg}`);
      i += 1;
      if (arg === '--out') opts.out = value;
      else if (arg === '--rust-metadata') opts.rustMetadata = value;
      else opts.extras.push(value);
      continue;
    }
    if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length);
      continue;
    }
    if (arg.startsWith('--rust-metadata=')) {
      opts.rustMetadata = arg.slice('--rust-metadata='.length);
      continue;
    }
    if (arg.startsWith('--extra=')) {
      opts.extras.push(arg.slice('--extra='.length));
      continue;
    }
    throw new Error(`license-bundle: 未知参数：${arg}`);
  }
  if (!opts.help && !opts.out) throw new Error(USAGE);
  return opts;
}

/**
 * CLI 入口。
 * @param {string[]} [argv]
 * @returns {{ js: number, rust: number } | null}
 */
export function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return null;
  }
  const lockPath = process.env.VV_PNPM_LOCK ?? path.join(repoRoot, 'pnpm-lock.yaml');
  const js = collectJsLicenseEntries({ lockPath, repoRoot });
  const rust = opts.rustMetadata ? collectRustLicenseEntries({ metadataPath: path.resolve(opts.rustMetadata) }) : [];
  const extras = opts.extras.map((dir) => path.resolve(dir));
  const outDir = path.resolve(opts.out);
  const summary = writeLicenseBundle({ outDir, js, rust, extras });
  console.log(
    `[license-bundle] 已写出许可 bundle：${outDir}（js=${summary.js}，rust=${summary.rust}，extras=${extras.length}）`
  );
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`[license-bundle] ${err?.message ?? err}`);
    process.exitCode = 1;
  }
}
