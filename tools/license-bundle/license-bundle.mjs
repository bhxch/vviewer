#!/usr/bin/env node
// license-bundle.mjs — 运行时依赖许可全文采集与落盘（JS 闭包自 pnpm-lock；Rust 闭包自 cargo metadata）。
// 产出布局：<outDir>/js/<pkg>/<LICENSE|NOTICE|LICENSE-canonical.txt>、
// <outDir>/rust/<crate>/<LICENSE|LICENSE-canonical.txt>（js/rust 同名多版本同为：许可正文一致时合并
// 写 <outDir>/<kind>/<name>/ 并记 versions；内容不同时为 <outDir>/<kind>/<name>/<version>/<...>，
// manifest 逐版本记录），并把 --extra 目录（grammar/helix 等既有
// 许可目录）合并进 outDir；另写 <outDir>/manifest.json 记录每个条目的 licenseSource/declaredLicense/
// fallbackReason。
// 缺许可文件的依赖按声明许可回退 canonical 标准全文（LICENSE-canonical.txt，licenseSource='canonical'）；
// 仅当声明许可缺失或无法解析为 canonical 时才汇总抛错列名（人工裁定门，不静默跳过）。
// 许可文本含真实版权行（hasRealCopyrightLine）时直接通过；无真实版权行时另写 COPYRIGHT 归属元数据
// （Author/Upstream repository 有值才写，Version/License 恒写）。导出 checkLicenseBundle 供
// check-notices --check-bundle 复用（产物内 manifest 完整性/文本/版权行/JS·Rust 闭包覆盖）。
// 用法：node tools/license-bundle/license-bundle.mjs --out <dir> [--rust-metadata <json>]...
//        [--rust-only] [--extra <dir>]... [--canonical-licenses <dir>]
// --rust-only：仅采集 cargo metadata 的 Rust 运行时依赖许可全文（Combined 缺省仍同时采集 JS）；
// --rust-metadata 可重复传入（server workspace + desktop 壳等），同名 crate 去重保留真实许可文件优先。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANONICAL_FILE, COMPOSITE_SEPARATOR, EXPRESSION_ALIASES } from '../grammar-builder/canonical-license-map.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** canonical 标准许可文本目录（缺省为仓库入库目录；CLI/函数可用 canonicalLicensesDir 覆写） */
const DEFAULT_CANONICAL_DIR = path.resolve(here, '../grammar-builder/canonical-licenses');

/** canonical 映射与表达式别名见 ../grammar-builder/canonical-license-map.mjs（单源共用） */

/** 包根目录下视为许可/声明原文的文件名（LICENSE/LICENSE.md/LICENSE-MIT/MIT-License.txt/COPYING/NOTICE 等） */
const LICENSE_FILE_RE = /(?:licen[cs]e|copying|notice)/i;

/**
 * 运行时依赖许可政策允许清单（spec §5.5 C，与 THIRD_PARTY_NOTICES.md 政策同源；
 * check-notices --strict 通过 isAllowedRuntimeLicense 共用同一判断）。
 */
export const ALLOWED_RUNTIME_LICENSES = Object.freeze([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'MPL-2.0',
  'CC0-1.0',
  'Unlicense',
  'Artistic-2.0',
  'Apache-2.0 WITH LLVM-exception',
  'Zlib',
  'MIT-0',
  'PSF-2.0',
  'Unicode-3.0',
  'Unicode-DFS-2016',
  'BSL-1.0',
  // Rust 运行时闭包（webpki-root-certs / rustls 信任根）声明 CDLA-Permissive-2.0：
  // 宽松数据许可，2026-12-26 人工裁定纳入允许清单（canonical 全文随 canonical-licenses）
  'CDLA-Permissive-2.0'
]);

const ALLOWED_LICENSE_SET = new Set(ALLOWED_RUNTIME_LICENSES);

/**
 * npm 包 / Rust crate 缺 author/repository 的归属人工补齐（仅在字段缺失时兜底，不覆盖已有
 * 声明，不影响许可政策允许清单）。键按 name@version 精确匹配：仅对该已知版本补归属，其它
 * 版本（可能已换仓库）不静默沿用；JS（package.json）与 Rust（cargo metadata）采集共用。
 * - @paged-media/introspect-wasm@0.73.4 的发布包 package.json 只有 name/version/license；
 *   同仓 npm 包 @paged-media/paged 的 repository 字段为 git+https://github.com/paged-media/paged.git
 *   （其 README 注明 introspect-wasm 由该仓库发布、已被 paged 取代），据此补 Upstream
 *   repository 供 COPYRIGHT 归属，避免 check-bundle 缺版权行。
 * - libappindicator-sys@0.10.0（desktop 壳 libappindicator → tray-icon 的 normal 传递依赖）的
 *   cargo metadata authors 为空、repository 为 null 且无 LICENSE 文件（Apache-2.0 OR MIT
 *   canonical 回退）；crate 包内 .cargo_vcs_info.json 记录 path_in_vcs "sys"，对应上游仓库
 *   tauri-apps/libappindicator-rs，据此补 Upstream repository 供 COPYRIGHT 归属。
 */
const PACKAGE_METADATA_OVERRIDES = Object.freeze({
  '@paged-media/introspect-wasm@0.73.4': Object.freeze({
    repository: 'https://github.com/paged-media/paged'
  }),
  'libappindicator-sys@0.10.0': Object.freeze({
    repository: 'https://github.com/tauri-apps/libappindicator-rs'
  })
});

/** 行首 Markdown 标题/列表/引用前缀（如 `# Copyright ...`）；判定版权行前先剥去 */
const MARKDOWN_PREFIX_RE = /^\s*(?:#{1,6}\s+|[*+-]\s+|>\s+)*/;
/** 版权行线索：行首（剥 Markdown 前缀后）为 copyright / (c) / © */
const COPYRIGHT_LINE_RE = /^\s*(?:copyright\b|\(c\)\s|©)/i;
/** 模板占位 token（非真实版权行） */
const COPYRIGHT_PLACEHOLDERS = [
  '<copyright holders>',
  '<year>',
  '<name of author>',
  '[yyyy]',
  '[name of copyright owner]',
  '[name]'
];
/** 许可条款散文片段（小写包含即不算版权行） */
const COPYRIGHT_PROSE = [
  'notice that is included',
  'license to reproduce',
  'you must retain',
  'permission notice appear',
  'retain the above copyright',
  'copyright notice and this permission notice appear',
  '(c) under patent claims',
  // Artistic-2.0 canonical 正文：条款 "(c)  allow anyone who receives a copy ..."（(c)+双空格）
  // 与定义/条款中的 "Copyright Holder ..." 是散文；正文首部
  // "Copyright (c) 2000-2006, The Perl Foundation." 是许可文档自身版权（非随包组件归属），
  // 均不计为真实版权行——canonical Artistic-2.0 回退条目据此生成 COPYRIGHT 归属元数据
  'allow anyone who receives a copy',
  'copyright holder',
  '2000-2006, the perl foundation',
  // canonical Unicode-3.0 / Unicode-DFS-2016 正文标题 "COPYRIGHT AND PERMISSION NOTICE"
  //（行首 copyright 命中版权行线索）与首部版权行是许可模板自身版权（非随包组件归属），
  // 不计为真实版权行——canonical 回退条目据此生成 COPYRIGHT 归属元数据
  'copyright and permission notice',
  '1991-2023 unicode, inc.',
  '1991-2022 unicode, inc.',
  // canonical Zlib 正文首部四行版权模板（RAD Game Tools / Rich Geldreich / Frommi /
  // oyvindln）同属许可文档自身版权，不计为真实版权行
  '2013-2014 rad game tools and valve software',
  '2010-2014 rich geldreich and tenacious software',
  '2020 frommi',
  '2017-2024 oyvindln'
];

/**
 * 文本是否含真实版权行：逐行剥去 Markdown 前缀后行首为 copyright/(c)/©，
 * 排除模板占位（`<year>`/`<copyright holders>`/`[yyyy]` 等）与许可条款散文。
 * @param {string} text
 * @returns {boolean}
 */
export function hasRealCopyrightLine(text) {
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(MARKDOWN_PREFIX_RE, '');
    if (!COPYRIGHT_LINE_RE.test(line)) continue;
    const lower = line.toLowerCase();
    if (COPYRIGHT_PLACEHOLDERS.some((token) => lower.includes(token))) continue;
    if (COPYRIGHT_PROSE.some((phrase) => lower.includes(phrase))) continue;
    return true;
  }
  return false;
}

const USAGE =
  '用法：node tools/license-bundle/license-bundle.mjs --out <dir> [--rust-metadata <json>]... [--rust-only] [--extra <dir>]... [--canonical-licenses <dir>]';

/**
 * @typedef {{
 *   name: string,
 *   version: string,
 *   license: string,
 *   declaredLicense: string,
 *   licenseSource: 'file' | 'canonical' | 'missing',
 *   fallbackReason: 'license-file-missing' | null,
 *   files: string[],
 *   canonicalFiles: string[],
 *   author?: string,
 *   repository?: string,
 *   gitHead?: string
 * }} LicenseEntry
 */

/**
 * @typedef {{
 *   name: string,
 *   version: string,
 *   license: string,
 *   declaredLicense: string,
 *   licenseSource: 'file' | 'canonical' | 'missing',
 *   fallbackReason: 'license-file-missing' | null,
 *   files: string[],
 *   canonicalFiles: string[],
 *   authors?: string,
 *   repository?: string,
 *   checksum?: string
 * }} RustLicenseEntry
 */

function unquote(value) {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isExistingFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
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
 * 解析 importers 段的运行时直接依赖。
 * 只认 `dependencies:` 段（4 空格）：`optionalDependencies:` 与 `devDependencies:` 均跳过——
 * 可选依赖（平台专用二进制等）可能在目标环境未安装，跨平台运行时闭包不强制纳入；
 * 跳过 workspace link（`link:`/`workspace:`）与 @bhxch/vviewer-* 自身包。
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

/**
 * pnpm-lock 文本 → 运行时直接依赖名去重清单（供 check-notices 与 license-bundle 共用，
 * 消除两份锁解析漂移；跳过 workspace link、devDependencies 与 optionalDependencies）。
 * @param {string} lockText
 * @returns {string[]}
 */
export function collectRuntimeDepNames(lockText) {
  const normalized = String(lockText ?? '').replace(/\r\n/g, '\n');
  const { direct } = parseImportersSection(extractSection(normalized, 'importers'));
  const names = [];
  for (const d of direct) {
    if (!names.includes(d.name)) names.push(d.name);
  }
  return names;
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

/** 解析 canonical 目录：显式覆写 > repoRoot 内默认路径（存在时）> 仓库模块默认路径 */
function resolveCanonicalDir(explicit, repoRootForLayout) {
  if (explicit) return path.resolve(explicit);
  if (repoRootForLayout) {
    // 给了 repoRoot 就只在仓库布局内找：缺失返回 null（不回落到模块默认的真实仓库目录，
    // 防 fixture/其它仓库误读本仓 canonical 文本）
    const candidate = path.join(path.resolve(repoRootForLayout), 'tools/grammar-builder/canonical-licenses');
    return fs.existsSync(candidate) ? candidate : null;
  }
  return DEFAULT_CANONICAL_DIR;
}

/** 去掉包裹整条表达式的平衡括号 */
function stripOuterParens(expr) {
  let out = expr.trim();
  while (out.startsWith('(') && out.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < out.length; i += 1) {
      const ch = out[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0 && i < out.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll || depth !== 0) break;
    out = out.slice(1, -1).trim();
  }
  return out;
}

/** 许可表达式归一：括号剥离、斜杠双许可简写转 OR、连接符别名、OR/AND 大写化 */
function normalizeLicenseExpr(license) {
  let s = String(license ?? '').trim();
  if (!s) return '';
  for (;;) {
    const before = s;
    s = stripOuterParens(s);
    // cargo metadata 常见斜杠双许可简写（MIT/Apache-2.0、Apache-2.0/MIT、Unlicense/MIT）按 OR 语义；
    // 仅当整串不含 WITH/OR/AND 等表达式连接时转换，避免误伤 `Apache-2.0 WITH LLVM-exception` 等含空格写法
    if (s.includes('/') && !/\s(?:OR|AND|WITH)\s/i.test(s)) s = s.replace(/\s*\/\s*/g, ' OR ');
    if (Object.prototype.hasOwnProperty.call(EXPRESSION_ALIASES, s)) s = EXPRESSION_ALIASES[s];
    s = s.replace(/\s+(OR|AND)\s+/gi, (m) => m.toUpperCase());
    if (s === before) return s;
  }
}

/** 按顶层（括号深度 0）的 ` OR `/` AND ` 切分表达式 */
function splitTopLevel(expr, op) {
  const needle = ` ${op} `;
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= expr.length - needle.length; i += 1) {
    const ch = expr[i];
    if (ch === '(') {
      depth += 1;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && expr.startsWith(needle, i)) {
      parts.push(expr.slice(start, i).trim());
      i += needle.length - 1;
      start = i + 1;
    }
  }
  if (parts.length === 0) return [expr];
  parts.push(expr.slice(start).trim());
  return parts.filter(Boolean);
}

/**
 * SPDX 表达式是否满足运行时许可政策允许清单：
 * - 精确命中 ALLOWED_RUNTIME_LICENSES（含 `Apache-2.0 WITH LLVM-exception` 等）；
 * - OR：任一分支可接受即可（LicenseRef-* / 未列出许可由 OR 的其他允许分支覆盖）；
 * - AND：全部分支都必须允许；
 * - 其余（LicenseRef-*、未列出许可、非 SPDX 写法、缺失/空串）不允许。
 * @param {string | null | undefined} license
 * @returns {boolean}
 */
export function isAllowedRuntimeLicense(license) {
  if (typeof license !== 'string') return false;
  const normalized = normalizeLicenseExpr(license);
  if (!normalized) return false;
  if (ALLOWED_LICENSE_SET.has(normalized)) return true;
  const orParts = splitTopLevel(normalized, 'OR');
  if (orParts.length > 1) return orParts.some((part) => isAllowedRuntimeLicense(part));
  const andParts = splitTopLevel(normalized, 'AND');
  if (andParts.length > 1) return andParts.every((part) => isAllowedRuntimeLicense(part));
  return false;
}

/**
 * 解析声明许可为 canonical 全文：
 * - 精确匹配 SPDX/别名映射 → 对应 canonical 文件；
 * - OR：优先选择允许清单内首个可解析分支（如 `GPL-3.0-only OR MIT` 选 MIT；
 *   `MPL-2.0 OR LicenseRef-PMEL`→MPL-2.0、`MIT OR Apache-2.0`→MIT），无允许分支时回落首个可解析分支；
 * - AND：所有分支都必须可解析并拼接全文（沿用 gen-licenses 复合解析能力）；
 * - 其余（含未知 LicenseRef、缺失/无 canonical 文件）返回 null。
 * licenses 记录实际选中的许可标识（供政策门校验 canonical 生效分支）。
 * @param {string} declaredLicense
 * @param {string | null} canonicalDir
 * @returns {{ files: string[], licenses: string[] } | null}
 */
function resolveCanonicalLicense(declaredLicense, canonicalDir) {
  if (typeof declaredLicense !== 'string' || declaredLicense.trim() === '') return null;
  if (!canonicalDir) return null;
  const normalized = normalizeLicenseExpr(declaredLicense);
  if (!normalized) return null;

  const directFile = CANONICAL_FILE[normalized];
  if (directFile) {
    const abs = path.resolve(canonicalDir, directFile);
    if (!isExistingFile(abs)) return null;
    return { files: [abs], licenses: [normalized] };
  }

  const orParts = splitTopLevel(normalized, 'OR');
  if (orParts.length > 1) {
    /** @type {{ files: string[], licenses: string[] } | undefined} */
    let firstResolvable;
    for (const part of orParts) {
      const sub = resolveCanonicalLicense(part, canonicalDir);
      if (!sub) continue;
      // OR 语义：优先允许清单内分支；允许分支优先于首个（可能被禁止的）可解析分支
      if (sub.licenses.every((lic) => isAllowedRuntimeLicense(lic))) return sub;
      if (!firstResolvable) firstResolvable = sub;
    }
    return firstResolvable ?? null;
  }

  const andParts = splitTopLevel(normalized, 'AND');
  if (andParts.length > 1) {
    /** @type {string[]} */
    const files = [];
    /** @type {string[]} */
    const licenses = [];
    for (const part of andParts) {
      const sub = resolveCanonicalLicense(part, canonicalDir);
      if (!sub) return null; // AND 复合需全部可解析
      files.push(...sub.files);
      licenses.push(...sub.licenses);
    }
    return { files, licenses };
  }

  return null;
}

/** canonical 复合许可输出文本（单文件原样，多文件按既有分隔拼接） */
function canonicalTextFor(files) {
  const texts = files.map((file) => fs.readFileSync(file, 'utf8'));
  return texts.length === 1 ? texts[0] : texts.join(COMPOSITE_SEPARATOR);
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

function repositoryUrlOf(pkg) {
  const r = pkg?.repository;
  if (typeof r === 'string' && r.trim() !== '') return r.trim();
  if (r && typeof r.url === 'string' && r.url.trim() !== '') return r.url.trim();
  return null;
}

/** author/contributors 值 → 文本（沿用 gen-licenses.readDeclaredAuthor 的 toText 语义） */
function personText(value) {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object') {
    const v = /** @type {{ name?: unknown, email?: unknown, url?: unknown }} */ (value);
    const name = typeof v.name === 'string' ? v.name.trim() : '';
    const email = typeof v.email === 'string' && v.email.trim() !== '' ? `<${v.email.trim()}>` : '';
    const url = typeof v.url === 'string' && v.url.trim() !== '' ? `(${v.url.trim()})` : '';
    return [name, email, url].filter(Boolean).join(' ');
  }
  return '';
}

/**
 * 包声明的归属人：author 与 contributors 拼接（author 优先在前；去重，最多前 10 项）。
 * 与 gen-licenses.readDeclaredAuthor 同形——有 author 时仍并入 contributors 属既定口径。
 */
function declaredAuthorOf(pkg) {
  const names = [];
  const author = personText(pkg?.author);
  if (author !== '') names.push(author);
  if (Array.isArray(pkg?.contributors)) {
    for (const contributor of pkg.contributors) {
      const text = personText(contributor);
      if (text !== '') names.push(text);
    }
  }
  return names.length > 0 ? [...new Set(names)].slice(0, 10).join(', ') : null;
}

/**
 * 闭包项归一：按 name@baseVersion 去重（保留首次出现的 lockVersion），baseVersion 去 peer 后缀，
 * 按 name/baseVersion 排序。
 * @param {Array<{ name: string, version: string }>} closure
 * @returns {Array<{ name: string, baseVersion: string, lockVersion: string }>}
 */
function uniqueClosureItems(closure) {
  /** @type {Map<string, { name: string, baseVersion: string, lockVersion: string }>} */
  const byKey = new Map();
  for (const item of closure) {
    const baseVersion = item.version.split('(')[0];
    const key = `${item.name}@${baseVersion}`;
    if (!byKey.has(key)) byKey.set(key, { name: item.name, baseVersion, lockVersion: item.version });
  }
  return [...byKey.values()].sort(
    (a, b) => compareText(a.name, b.name) || compareText(a.baseVersion, b.baseVersion)
  );
}

/**
 * pnpm-lock 文本 → 运行时 JS 闭包唯一项 { name, baseVersion, lockVersion }（排序去重）。
 * @param {string} lockText
 * @returns {Array<{ name: string, baseVersion: string, lockVersion: string }>}
 */
function jsRuntimeClosureFromLock(lockText) {
  const normalized = String(lockText ?? '').replace(/\r\n/g, '\n');
  const { direct } = parseImportersSection(extractSection(normalized, 'importers'));
  const snapshots = parseSnapshotsSection(extractSection(normalized, 'snapshots'));
  return uniqueClosureItems(collectClosure(direct, snapshots));
}

/**
 * 运行时 JS 依赖闭包（供 check-notices --check-bundle 覆盖比对）：
 * 返回闭包内全部唯一 { name, baseVersion, lockVersion }（排序去重）。
 * lockPath 缺省为 <repoRoot>/pnpm-lock.yaml；相对 lockPath 按 repoRoot 解析
 * （repoRoot 缺省为仓库根）。
 * @param {{ lockPath?: string, repoRoot?: string }} [options]
 * @returns {Array<{ name: string, baseVersion: string, lockVersion: string }>}
 */
export function collectJsRuntimeClosure({ lockPath, repoRoot: root } = {}) {
  const rootAbs = path.resolve(root ?? repoRoot);
  const lockFile = lockPath ? path.resolve(rootAbs, lockPath) : path.join(rootAbs, 'pnpm-lock.yaml');
  return jsRuntimeClosureFromLock(fs.readFileSync(lockFile, 'utf8'));
}

/**
 * 采集运行时 JS 依赖闭包的许可条目（缺文件但声明许可可解析时回退 canonical）。
 * @param {{ lockPath: string, repoRoot: string, canonicalLicensesDir?: string }} options
 * @returns {LicenseEntry[]}
 */
export function collectJsLicenseEntries({ lockPath, repoRoot: root, canonicalLicensesDir }) {
  const lockText = fs.readFileSync(lockPath, 'utf8').replace(/\r\n/g, '\n');
  const { importerDirs, direct } = parseImportersSection(extractSection(lockText, 'importers'));
  const snapshots = parseSnapshotsSection(extractSection(lockText, 'snapshots'));
  const repoRootAbs = path.resolve(root);
  const canonicalDir = resolveCanonicalDir(canonicalLicensesDir, repoRootAbs);

  // 闭包按 (name, baseVersion) 逐版本产出：同名同版本闭包重复只产一条（保留首次出现的 lockVersion），
  // 同 name 不同版本全部保留，由 writeLicenseBundle 做同名多版本合并/分目录
  const closure = uniqueClosureItems(collectClosure(direct, snapshots));

  const entries = [];
  for (const info of closure) {
    const name = info.name;
    const dir = findPackageDir({
      name,
      baseVersion: info.baseVersion,
      lockVersion: info.lockVersion,
      repoRootAbs,
      importerDirs
    });
    const pkg = dir ? readPackageJson(dir) : null;
    const declaredLicense = pkg ? packageLicenseField(pkg) : 'UNKNOWN';
    const files = dir ? findLicenseFiles(dir) : [];
    const version = typeof pkg?.version === 'string' && pkg.version ? pkg.version : info.baseVersion;
    const override = PACKAGE_METADATA_OVERRIDES[`${name}@${version}`] ?? null;
    const repository = repositoryUrlOf(pkg) ?? override?.repository ?? null;
    const author = declaredAuthorOf(pkg) ?? override?.author ?? null;
    const sourceMeta = {
      version,
      ...(author ? { author } : {}),
      ...(repository ? { repository } : {}),
      ...(typeof pkg?.gitHead === 'string' && pkg.gitHead ? { gitHead: pkg.gitHead } : {})
    };

    if (files.length > 0) {
      entries.push({
        name,
        license: declaredLicense,
        declaredLicense,
        licenseSource: 'file',
        fallbackReason: null,
        files,
        canonicalFiles: [],
        ...sourceMeta
      });
      continue;
    }

    // canonical 回退只对允许许可生效：声明许可须在允许清单内，且实际选中的 canonical 分支也须允许
    const spec = isAllowedRuntimeLicense(declaredLicense) ? resolveCanonicalLicense(declaredLicense, canonicalDir) : null;
    const canonicalAllowed = spec !== null && spec.licenses.every((lic) => isAllowedRuntimeLicense(lic));
    entries.push({
      name,
      license: declaredLicense,
      declaredLicense,
      licenseSource: canonicalAllowed ? 'canonical' : 'missing',
      fallbackReason: 'license-file-missing',
      files: [],
      canonicalFiles: canonicalAllowed ? spec.files : [],
      ...sourceMeta
    });
  }
  entries.sort(
    (a, b) => compareText(a.name, b.name) || compareText(String(a.version ?? ''), String(b.version ?? ''))
  );
  return entries;
}

/**
 * 从 cargo metadata 的 resolve 图算运行时闭包：workspace 成员出发，仅沿 normal 依赖边。
 * 说明：不按目标平台过滤——`cargo metadata` 未传 `--filter-platform` 时返回全部 target 的
 * 依赖并集（含 `dep_kinds[].target` 差异），各平台产物共享同一份 RUNNING 许可清单属预期
 * （发行覆盖多平台；仅跳过 dev/build 依赖，normal 含 target-specific normal 依赖）。
 */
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
 * 采集 cargo metadata 中运行时 Rust crate 的许可条目（缺文件但声明许可可解析时回退 canonical）。
 * @param {{ metadataPath: string, canonicalLicensesDir?: string }} options
 * @returns {RustLicenseEntry[]}
 */
export function collectRustLicenseEntries({ metadataPath, canonicalLicensesDir }) {
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const selected = selectRustRuntimePackages(metadata);
  const canonicalDir = resolveCanonicalDir(canonicalLicensesDir);
  const entries = [];
  for (const pkg of selected) {
    const manifestDir = pkg.manifest_path ? path.dirname(path.resolve(pkg.manifest_path)) : null;
    const files = manifestDir ? findLicenseFiles(manifestDir) : [];
    if (manifestDir && pkg.license_file) {
      const licenseFile = path.resolve(manifestDir, String(pkg.license_file));
      if (!files.includes(licenseFile) && isExistingFile(licenseFile)) {
        files.push(licenseFile);
        files.sort((a, b) => compareText(path.basename(a), path.basename(b)));
      }
    }
    // license_file 只是许可文件相对路径，不是 SPDX 声明；无 license 字段时声明按 UNKNOWN
    // （由写盘政策门 fail-fast 人工裁定，不把文件路径冒充声明许可）
    const declaredLicense =
      typeof pkg.license === 'string' && pkg.license.trim() ? pkg.license : 'UNKNOWN';

    const authored = Array.isArray(pkg.authors)
      ? pkg.authors.filter((a) => typeof a === 'string' && a.trim() !== '').map((a) => a.trim())
      : [];
    const name = String(pkg.name);
    const version = String(pkg.version ?? '');
    const override = PACKAGE_METADATA_OVERRIDES[`${name}@${version}`] ?? null;
    // authors 去重后 join（与 gen-licenses 归属口径一致，稳于 brief 字面）；
    // 归属覆盖仅在 cargo metadata 缺字段时兜底（与 JS 采集同语义：不覆盖已有声明）
    const authors = authored.length > 0 ? [...new Set(authored)].join(', ') : (override?.author ?? null);
    const repository =
      typeof pkg.repository === 'string' && pkg.repository
        ? pkg.repository
        : (override?.repository ?? null);
    const sourceMeta = {
      ...(authors ? { authors } : {}),
      ...(repository ? { repository } : {}),
      ...(typeof pkg.checksum === 'string' && pkg.checksum ? { checksum: pkg.checksum } : {})
    };
    if (files.length > 0) {
      entries.push({
        name,
        version,
        license: declaredLicense,
        declaredLicense,
        licenseSource: 'file',
        fallbackReason: null,
        files,
        canonicalFiles: [],
        ...sourceMeta
      });
      continue;
    }

    // canonical 回退只对允许许可生效：声明许可须在允许清单内，且实际选中的 canonical 分支也须允许
    const spec = isAllowedRuntimeLicense(declaredLicense) ? resolveCanonicalLicense(declaredLicense, canonicalDir) : null;
    const canonicalAllowed = spec !== null && spec.licenses.every((lic) => isAllowedRuntimeLicense(lic));
    entries.push({
      name,
      version,
      license: declaredLicense,
      declaredLicense,
      licenseSource: canonicalAllowed ? 'canonical' : 'missing',
      fallbackReason: 'license-file-missing',
      files: [],
      canonicalFiles: canonicalAllowed ? spec.files : [],
      ...sourceMeta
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
    if (!isExistingFile(file)) continue;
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
 * 准备单个条目：先过运行时许可政策门；真实文件优先；无真实文件时仅对允许许可解析 canonical
 * （且实际选中的 canonical 分支也须在允许清单内）；均不可得则标记为失败（由 write 汇总抛错）。
 * @param {any} entry
 * @param {'js' | 'rust'} kind
 * @param {string} canonicalDir
 */
function prepareEntry(entry, kind, canonicalDir) {
  const declaredLicense =
    typeof entry.declaredLicense === 'string' && entry.declaredLicense.trim()
      ? entry.declaredLicense
      : typeof entry.license === 'string' && entry.license.trim()
        ? entry.license
        : 'UNKNOWN';

  /** @param {'license-not-allowed' | 'canonical-license-not-allowed' | 'license-file-missing'} reason */
  const failed = (reason) => ({
    kind,
    entry,
    declaredLicense,
    licenseSource: /** @type {const} */ ('missing'),
    fallbackReason: 'license-file-missing',
    files: [],
    canonicalFiles: [],
    outputFiles: [],
    failureReason: reason
  });

  if (!isAllowedRuntimeLicense(declaredLicense)) return failed('license-not-allowed');

  const realFiles = existingLicenseFiles(entry);
  if (realFiles.length > 0) {
    return {
      kind,
      entry,
      declaredLicense,
      licenseSource: 'file',
      fallbackReason: null,
      files: realFiles,
      canonicalFiles: [],
      outputFiles: realFiles.map((f) => path.basename(f)),
      failureReason: null
    };
  }

  // 采集阶段已判定 missing（无许可文件且 canonical 不可用，如 repoRoot 无 canonical 目录时）
  // 不再回落到模块默认真实仓库目录重试，保证隔离
  if (entry.licenseSource === 'missing') return failed('license-file-missing');
  const spec = resolveCanonicalLicense(declaredLicense, canonicalDir);
  if (!spec) return failed('license-file-missing');
  // canonical 实际生效分支必须都在允许清单内（OR 已在解析时优先允许分支；无允许分支时拒绝）
  if (!spec.licenses.every((lic) => isAllowedRuntimeLicense(lic))) return failed('canonical-license-not-allowed');

  const providedCanonical =
    Array.isArray(entry.canonicalFiles) &&
    entry.canonicalFiles.length > 0 &&
    entry.canonicalFiles.every((f) => typeof f === 'string' && isExistingFile(f));
  const canonicalFiles = providedCanonical ? entry.canonicalFiles.map((f) => path.resolve(f)) : spec.files;

  return {
    kind,
    entry,
    declaredLicense,
    licenseSource: 'canonical',
    fallbackReason: 'license-file-missing',
    files: [],
    canonicalFiles,
    outputFiles: ['LICENSE-canonical.txt'],
    failureReason: null
  };
}

/** 声明许可是否含 MPL-2.0（含 OR/AND 复合；MPL §3.2 需附源码获取说明） */
function isMplDeclaration(license) {
  return typeof license === 'string' && /(?:^|[^A-Za-z0-9])MPL-2\.0(?:$|[^A-Za-z0-9])/i.test(license);
}

/** MPL-2.0 组件的 SOURCE-NOTICE 正文（许可全文 + 版本 + 不可变源码归档 + 上游仓库/commit）。 */
function sourceNoticeContent(prepared) {
  const entry = prepared.entry;
  const versions = (Array.isArray(prepared.versions) && prepared.versions.length > 0
    ? prepared.versions
    : [entry.version]
  ).filter((v) => typeof v === 'string' && v !== '');
  const versionLabel = versions.length > 0 ? versions.join(', ') : 'unknown';
  const lines = [
    'MPL-2.0 Source Notice',
    '',
    `Component (${prepared.kind === 'rust' ? 'Rust crate' : 'npm package'}): ${entry.name}@${versionLabel}`,
    `Declared license: ${prepared.declaredLicense}`,
    'License text: see the LICENSE*/COPYING files in this directory (Mozilla Public License 2.0).'
  ];
  if (typeof entry.repository === 'string' && entry.repository) {
    lines.push(`Upstream repository: ${entry.repository}`);
  }
  if (typeof entry.gitHead === 'string' && entry.gitHead) {
    lines.push(`Pinned commit (gitHead): ${entry.gitHead}`);
  }
  if (prepared.kind === 'rust') {
    for (const v of versions) {
      lines.push(`Immutable source archive (crates.io): https://crates.io/api/v1/crates/${entry.name}/${v}/download`);
    }
    if (typeof entry.checksum === 'string' && entry.checksum) {
      lines.push(`crate checksum (sha256): ${entry.checksum}`);
    }
  } else {
    const base = entry.name.includes('/') ? entry.name.split('/').pop() : entry.name;
    for (const v of versions) {
      lines.push(`Immutable source archive (npm): https://registry.npmjs.org/${entry.name}/-/${base}-${v}.tgz`);
    }
  }
  lines.push(
    '',
    'Source availability (MPL-2.0 §3.2): the pinned archive(s) above correspond to the exact version(s) whose license texts are bundled here; any modifications by the distributor are documented alongside this notice.'
  );
  return lines.join('\n') + '\n';
}

/**
 * 缺真实版权行条目的 COPYRIGHT 元数据兜底：只写有值行（Author/Upstream repository 有才写），
 * Version/License 恒写；合并多版本共享条目 Version 用 versions 逗号分隔。
 * @param {any} prepared
 * @returns {string}
 */
function copyrightContent(prepared) {
  const entry = prepared.entry;
  const authors = Array.isArray(entry.authors)
    ? entry.authors
        .filter((a) => typeof a === 'string' && a.trim() !== '')
        .map((a) => a.trim())
        .join(', ')
    : typeof entry.authors === 'string'
      ? entry.authors.trim()
      : '';
  const author =
    typeof entry.author === 'string' && entry.author.trim() !== '' ? entry.author.trim() : authors;
  const repository = typeof entry.repository === 'string' ? entry.repository.trim() : '';
  const versions = (Array.isArray(prepared.versions) && prepared.versions.length > 0
    ? prepared.versions
    : [prepared.entry.version]
  ).filter((v) => typeof v === 'string' && v !== '');
  const versionLabel = versions.length > 0 ? versions.join(', ') : 'unknown';
  const lines = [];
  if (author) lines.push(`Author: ${author}`);
  if (repository) lines.push(`Upstream repository: ${repository}`);
  lines.push(`Version: ${versionLabel}`);
  lines.push(`License: ${prepared.declaredLicense} (${prepared.licenseSource})`);
  return lines.join('\n') + '\n';
}

/**
 * @param {any} prepared
 * @returns {Record<string, unknown>}
 */
function manifestEntryFor(prepared) {
  const out = {
    name: prepared.entry.name,
    ...(Array.isArray(prepared.versions) && prepared.versions.length > 1
      ? { versions: prepared.versions }
      : { version: prepared.entry.version ?? '' }),
    ...(prepared.sourceNotice ? { sourceNotice: prepared.sourceNotice } : {}),
    license: typeof prepared.entry.license === 'string' ? prepared.entry.license : prepared.declaredLicense,
    declaredLicense: prepared.declaredLicense,
    licenseSource: prepared.licenseSource,
    fallbackReason: prepared.fallbackReason,
    files: prepared.outputFiles
  };
  if (prepared.canonicalFiles.length > 0) {
    out.canonicalFiles = prepared.canonicalFiles.map((f) => path.basename(f));
  }
  return out;
}

/**
 * 把采集到的许可条目写盘：js/<pkg>/<license-file>、rust/<crate>/<license-file>（canonical 回退写
 * LICENSE-canonical.txt），把 extras 目录合并进 outDir，并写 manifest.json 清单。
 * 声明许可不在允许清单/缺失/无法解析为 canonical（含 canonical 生效分支不允许）的条目在写盘前
 * 汇总抛错（列包名/crate 名 + license），不产半成品。
 * @param {{
 *   outDir: string,
 *   js?: any[],
 *   rust?: any[],
 *   extras?: string[] | string,
 *   canonicalLicensesDir?: string
 * }} options
 * @returns {{ js: number, rust: number, fallbacks: Array<{ kind: 'js' | 'rust', name: string, declaredLicense: string }> }}
 */
export function writeLicenseBundle({ outDir, js = [], rust = [], extras = [], canonicalLicensesDir }) {
  const extraDirs = Array.isArray(extras) ? extras : extras ? [extras] : [];
  for (const extra of extraDirs) {
    let stat;
    try {
      stat = fs.statSync(extra);
    } catch {
      throw new Error(`license-bundle: extras 目录不存在：${extra}`);
    }
    if (!stat.isDirectory()) throw new Error(`license-bundle: extras 不是目录：${extra}`);
    // extras 只承载静态许可/通知目录；保留路径与生成面冲突即 fail-fast（静默覆盖会造成
    // manifest.json 或 js/rust 子树被混淆）
    for (const entry of fs.readdirSync(extra, { withFileTypes: true })) {
      if (entry.name === 'manifest.json' || entry.name === 'js' || entry.name === 'rust') {
        throw new Error(`license-bundle: extras 目录含保留路径 ${entry.name}: ${extra}`);
      }
    }
  }

  const canonicalDir = resolveCanonicalDir(canonicalLicensesDir);
  const jsPrepared = [...(js ?? [])]
    .sort((a, b) => compareText(a.name, b.name) || compareText(String(a.version ?? ''), String(b.version ?? '')))
    .map((entry) => prepareEntry(entry, 'js', canonicalDir));
  const rustPrepared = [...(rust ?? [])]
    .sort((a, b) => compareText(a.name, b.name) || compareText(String(a.version ?? ''), String(b.version ?? '')))
    .map((entry) => prepareEntry(entry, 'rust', canonicalDir));

  const failures = [];
  for (const prepared of [...jsPrepared, ...rustPrepared]) {
    if (prepared.failureReason) {
      failures.push(`${prepared.kind}/${prepared.entry.name}（license: ${prepared.declaredLicense}；${prepared.failureReason}）`);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `license-bundle: 许可政策/完整性门禁失败（许可不在允许清单、缺失或无法解析为 canonical，须人工裁定）：${[...new Set(failures)].join(', ')}`
    );
  }

  const allPrepared = [...jsPrepared, ...rustPrepared];
  const fileContentHash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const outputSignature = (prepared) => {
    if (prepared.licenseSource === 'file') {
      return prepared.files
        .map((file) => `${path.basename(file)}:${fileContentHash(file)}`)
        .sort()
        .join('\n');
    }
    if (prepared.licenseSource === 'canonical') {
      const text = canonicalTextFor(prepared.canonicalFiles);
      return `canonical:${createHash('sha256').update(text).digest('hex')}`;
    }
    return '';
  };

  // 同名多版本分组（js/rust 同语义）：组内各版本许可正文签名一致时合并写 <kind>/<name>/ 并在
  // manifest 记 versions；内容不一致时按版本分目录 <kind>/<name>/<version>/ 保留各版本全文
  // （manifest 逐版本记录，防静默覆盖丢失任一版本许可文本）；同名同版本内容冲突 fail-fast。
  // kind 取自待写条目本身的 prepared.kind（js/rust 调用方已按类分数组）。
  const groupByName = (prepareds) => {
    const groups = new Map();
    for (const prepared of prepareds) {
      const name = String(prepared.entry.name);
      const list = groups.get(name) ?? [];
      list.push(prepared);
      groups.set(name, list);
    }
    const manifestInput = [];
    const outputTasks = [];
    let outputCount = 0;
    for (const name of [...groups.keys()].sort(compareText)) {
      const group = groups.get(name);
      if (!group || group.length === 0) continue;
      const kind = group[0].kind;
      const byVersion = new Map();
      for (const prepared of group) {
        const version = String(prepared.entry.version ?? '');
        const prev = byVersion.get(version);
        if (!prev) {
          byVersion.set(version, prepared);
          continue;
        }
        if (outputSignature(prev) !== outputSignature(prepared)) {
          const label = kind === 'rust' ? 'crate' : 'npm 包';
          throw new Error(
            `license-bundle: 同名同版本 ${label} 许可内容不一致（${kind}/${name}@${version}）——metadata 重复且文件不同，须人工确认`
          );
        }
      }
      const versions = [...byVersion.keys()].sort(compareText);
      const signatures = new Set([...byVersion.values()].map(outputSignature));
      if (signatures.size === 1) {
        const first = /** @type {any} */ (byVersion.values().next().value);
        const shared = versions.length > 1 ? { ...first, versions } : first;
        outputTasks.push({ prepared: shared, destDir: path.join(outDir, kind, name) });
        manifestInput.push(shared);
        outputCount += 1;
        continue;
      }
      for (const version of versions) {
        const prepared = /** @type {any} */ (byVersion.get(version));
        const prefixed = {
          ...prepared,
          outputFiles: prepared.outputFiles.map((f) => `${version}/${f}`),
          noticeRel: `${version}/SOURCE-NOTICE`
        };
        outputTasks.push({ prepared: prefixed, destDir: path.join(outDir, kind, name, version) });
        manifestInput.push(prefixed);
        outputCount += 1;
      }
    }
    return { manifestInput, outputTasks, outputCount };
  };

  // 先在内存中完成分组签名校验/同名同版本冲突 fail-fast，再清理旧输出：
  // 冲突时不破坏 outDir 内既有的完整 bundle（无半成品、无旧产物丢失）
  const jsGrouped = groupByName(jsPrepared);
  const rustGrouped = groupByName(rustPrepared);
  const outputTasks = [...jsGrouped.outputTasks, ...rustGrouped.outputTasks];

  fs.mkdirSync(outDir, { recursive: true });
  // 重跑时清掉旧 js/rust 子树，避免已移除依赖的许可残留
  fs.rmSync(path.join(outDir, 'js'), { recursive: true, force: true });
  fs.rmSync(path.join(outDir, 'rust'), { recursive: true, force: true });

  for (const { prepared, destDir } of outputTasks) {
    fs.mkdirSync(destDir, { recursive: true });
    const licenseTexts = [];
    if (prepared.licenseSource === 'file') {
      for (const src of prepared.files) {
        fs.copyFileSync(src, path.join(destDir, path.basename(src)));
        licenseTexts.push(fs.readFileSync(src, 'utf8'));
      }
    } else if (prepared.licenseSource === 'canonical') {
      const text = canonicalTextFor(prepared.canonicalFiles);
      fs.writeFileSync(path.join(destDir, 'LICENSE-canonical.txt'), text);
      licenseTexts.push(text);
    }
    if (isMplDeclaration(prepared.declaredLicense)) {
      fs.writeFileSync(path.join(destDir, 'SOURCE-NOTICE'), sourceNoticeContent(prepared));
      prepared.outputFiles.push(prepared.noticeRel ?? 'SOURCE-NOTICE');
      prepared.sourceNotice = 'SOURCE-NOTICE';
    }
    if (!licenseTexts.some((text) => hasRealCopyrightLine(text))) {
      fs.writeFileSync(path.join(destDir, 'COPYRIGHT'), copyrightContent(prepared));
      // 条目根为 <kind>/<name>（含 scoped 名）；分版本目录时相对路径自动带 <version>/ 前缀
      const entryRoot = path.join(outDir, prepared.kind, String(prepared.entry.name));
      const copyRel = path.relative(entryRoot, path.join(destDir, 'COPYRIGHT')).split(path.sep).join('/');
      prepared.outputFiles.push(copyRel);
    }
  }
  for (const extra of extraDirs) copyDirContents(extra, outDir);

  const manifest = {
    schemaVersion: 1,
    js: jsGrouped.manifestInput.map(manifestEntryFor),
    rust: rustGrouped.manifestInput.map(manifestEntryFor)
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const fallbacks = [];
  for (const prepared of allPrepared) {
    if (prepared.licenseSource !== 'canonical') continue;
    if (fallbacks.some((f) => f.kind === prepared.kind && f.name === prepared.entry.name)) continue;
    fallbacks.push({
      kind: prepared.kind,
      name: prepared.entry.name,
      declaredLicense: prepared.declaredLicense
    });
  }
  return {
    js: jsGrouped.outputCount,
    rust: rustGrouped.outputCount,
    fallbacks
  };
}

export function parseCliArgs(argv) {
  const opts = { out: null, rustMetadata: [], rustOnly: false, extras: [], canonicalLicensesDir: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--rust-only') {
      opts.rustOnly = true;
      continue;
    }
    if (
      arg === '--out' ||
      arg === '--rust-metadata' ||
      arg === '--extra' ||
      arg === '--canonical-licenses'
    ) {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`license-bundle: 缺少参数值：${arg}`);
      if (value.startsWith('--')) {
        throw new Error(`license-bundle: 缺少参数值：${arg}（下一个参数以 -- 开头：${value}）`);
      }
      i += 1;
      if (arg === '--out') opts.out = value;
      else if (arg === '--rust-metadata') opts.rustMetadata.push(value);
      else if (arg === '--extra') opts.extras.push(value);
      else opts.canonicalLicensesDir = value;
      continue;
    }
    if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length);
      continue;
    }
    if (arg.startsWith('--rust-metadata=')) {
      opts.rustMetadata.push(arg.slice('--rust-metadata='.length));
      continue;
    }
    if (arg.startsWith('--extra=')) {
      opts.extras.push(arg.slice('--extra='.length));
      continue;
    }
    if (arg.startsWith('--canonical-licenses=')) {
      opts.canonicalLicensesDir = arg.slice('--canonical-licenses='.length);
      continue;
    }
    throw new Error(`license-bundle: 未知参数：${arg}`);
  }
  if (!opts.help && !opts.out) throw new Error(USAGE);
  return opts;
}

/** 合并多个 cargo metadata 的 rust 条目：同名 crate 去重（真实许可文件优先），确定性排序 */
function mergeRustEntries(entries) {
  // 按 name@version 去重（同版本多 metadata 出现时保留真实文件优先者）；不同版本全部保留，
  // 后续 writeLicenseBundle 合并同名多版本（内容一致写入 manifest versions，不一致 fail-fast）
  const byKey = new Map();
  const score = (e) => (e.licenseSource === 'file' ? 1000 : 0) + (Array.isArray(e.files) ? e.files.length : 0);
  for (const e of entries) {
    const key = `${e.name}@${String(e.version ?? '')}`;
    const prev = byKey.get(key);
    if (!prev || score(e) > score(prev)) byKey.set(key, e);
  }
  return [...byKey.values()].sort(
    (a, b) => compareText(a.name, b.name) || compareText(String(a.version ?? ''), String(b.version ?? ''))
  );
}

function isExistingDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** 相对路径是否越出基准目录（`..`/绝对路径/跨盘符） */
function isOutsideRoot(rel) {
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

/** COPYRIGHT 元数据归属行：非空 `Author:` 或 `Upstream repository:` 行 */
function hasCopyrightMetaLine(text) {
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:Author|Upstream repository):(.*)$/);
    if (m && m[1].trim() !== '') return true;
  }
  return false;
}

/** manifest 条目版本展开：有非空 versions 数组用 versions，否则 [version]；无有效版本返回 []（由调用方报缺版本问题） */
function expandManifestVersions(entry) {
  if (Array.isArray(entry?.versions) && entry.versions.length > 0) {
    return entry.versions.map((v) => String(v)).filter((v) => v !== '');
  }
  if (entry?.version !== undefined && entry?.version !== null) {
    const version = String(entry.version);
    if (version !== '') return [version];
  }
  return [];
}

/**
 * 产物内许可硬检查（check-notices --check-bundle）：
 * 1. manifest.json 存在/可解析、schemaVersion === 1、js/rust 为数组；
 * 2. 条目完整性（js+rust 全部条目）：条目根存在、files 非空、逐文件存在且非空文本、路径不得越界；
 * 3. 版权行：条目文本文件命中真实版权行，或 COPYRIGHT（仅查条目自身文件所在目录——分版本条目即其
 *    版本目录，不看条目根游离文件）含非空 Author:/Upstream repository: 行或真实版权行；
 * 4. JS 覆盖（expect 含 js）：collectJsRuntimeClosure vs manifest.js 展开（versions 展开），
 *    按 name + versionMatches 语义双向匹配（兼容 xlsx 非 semver URL 锁版本）；
 * 5. Rust 覆盖（expect 含 rust）：各 metadata 合并后的 name@version vs manifest.rust 展开双向精确匹配。
 * checked：manifest 可读且 schema 合法时，为 js+rust 全部被检查条目数（含缺少 name/files 等
 * 格式非法条目）；manifest 缺失/非法 JSON/schemaVersion !== 1/js·rust 非数组时为 0。
 * @param {{
 *   bundleDir?: string,
 *   expect?: Array<'js' | 'rust'>,
 *   lockPath?: string,
 *   repoRoot?: string,
 *   rustMetadataPaths?: string[],
 *   canonicalLicensesDir?: string
 * }} [options]
 * @returns {{ problems: string[], checked: number }}
 */
export function checkLicenseBundle({
  bundleDir,
  expect = ['js'],
  lockPath,
  repoRoot: root,
  rustMetadataPaths = [],
  canonicalLicensesDir
} = {}) {
  const bundleRoot = path.resolve(bundleDir ?? '');
  const rootAbs = path.resolve(root ?? repoRoot);
  const manifestPath = path.join(bundleRoot, 'manifest.json');
  const expectKinds = new Set((Array.isArray(expect) ? expect : [expect]).filter(Boolean));

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return { problems: [`manifest 缺失或非法：${manifestPath}`], checked: 0 };
  }
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    manifest.schemaVersion !== 1 ||
    !Array.isArray(manifest.js) ||
    !Array.isArray(manifest.rust)
  ) {
    return { problems: [`manifest 缺失或非法：${manifestPath}`], checked: 0 };
  }

  const problems = [];
  let checked = 0;

  // 条目完整性 + 版权行（js+rust 全部条目，无论 expect）
  for (const kind of ['js', 'rust']) {
    const kindRoot = path.join(bundleRoot, kind);
    for (const entry of manifest[kind]) {
      checked += 1;
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.name !== 'string' ||
        entry.name === '' ||
        !Array.isArray(entry.files)
      ) {
        problems.push(`manifest 缺失或非法：${manifestPath}（${kind} 条目缺少 name/files）`);
        continue;
      }
      const name = entry.name;
      const label = `${kind}/${name}`;
      const entryRoot = path.resolve(kindRoot, name);
      const relEntry = path.relative(kindRoot, entryRoot);
      if (path.isAbsolute(name) || relEntry === '' || isOutsideRoot(relEntry)) {
        problems.push(`许可文件路径越界：${label}`);
        continue;
      }
      if (!isExistingDirectory(entryRoot)) problems.push(`缺条目目录：${label}`);
      if (entry.files.length === 0) {
        problems.push(`缺许可文本文件：${label}（manifest files 为空）`);
      }

      /** @type {Array<{ rel: string, text: string }>} */
      const texts = [];
      // 版权文件只查该条目自身文件所在目录（dirname；根级文件即 entryRoot）：分版本条目
      // 只查自身版本目录，根目录游离 COPYRIGHT 不会掩盖单版本缺 COPYRIGHT
      const copyrightDirs = new Set();
      for (const file of entry.files) {
        if (typeof file !== 'string' || file === '') {
          problems.push(`缺许可文本文件：${label}/${String(file)}`);
          continue;
        }
        const rel = file.split('\\').join('/');
        const abs = path.resolve(entryRoot, file);
        const relToRoot = path.relative(entryRoot, abs);
        if (path.isAbsolute(file) || relToRoot === '' || isOutsideRoot(relToRoot)) {
          problems.push(`许可文件路径越界：${label}/${rel}`);
          continue;
        }
        let text;
        try {
          if (!fs.statSync(abs).isFile()) throw new Error('not a file');
          text = fs.readFileSync(abs, 'utf8');
        } catch {
          problems.push(`缺许可文本文件：${label}/${rel}`);
          continue;
        }
        if (text.trim() === '') {
          problems.push(`许可文本为空：${label}/${rel}`);
          continue;
        }
        texts.push({ rel, text });
        copyrightDirs.add(path.dirname(abs));
      }

      let hasCopyright = texts.some((item) => hasRealCopyrightLine(item.text));
      if (!hasCopyright) {
        const copyrightTexts = texts
          .filter((item) => path.posix.basename(item.rel) === 'COPYRIGHT')
          .map((item) => item.text);
        const seenCopyrightPaths = new Set();
        for (const dir of copyrightDirs) {
          const copyrightPath = path.join(dir, 'COPYRIGHT');
          if (seenCopyrightPaths.has(copyrightPath)) continue;
          seenCopyrightPaths.add(copyrightPath);
          if (!isExistingFile(copyrightPath)) continue;
          try {
            copyrightTexts.push(fs.readFileSync(copyrightPath, 'utf8'));
          } catch {
            // 不可读视为无版权行
          }
        }
        hasCopyright = copyrightTexts.some((text) => hasRealCopyrightLine(text) || hasCopyrightMetaLine(text));
      }
      if (!hasCopyright) problems.push(`缺版权行：${label}`);
    }
  }

  // JS 覆盖
  if (expectKinds.has('js')) {
    const lockFile = lockPath ? path.resolve(rootAbs, lockPath) : path.join(rootAbs, 'pnpm-lock.yaml');
    let expected = [];
    try {
      expected = collectJsRuntimeClosure({ lockPath: lockFile, repoRoot: rootAbs });
    } catch (err) {
      problems.push(`JS 闭包读取失败：${lockFile}（${err?.message ?? err}）`);
    }
    const expectedByName = new Map();
    for (const item of expected) {
      const list = expectedByName.get(item.name) ?? [];
      list.push(item);
      expectedByName.set(item.name, list);
    }
    const manifestPairs = [];
    const seenManifest = new Set();
    for (const entry of manifest.js) {
      if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string') continue;
      const versions = expandManifestVersions(entry);
      if (versions.length === 0) {
        problems.push(`manifest 条目缺版本：js/${entry.name}`);
        continue;
      }
      for (const version of versions) {
        const key = `${entry.name}@${version}`;
        if (seenManifest.has(key)) continue;
        seenManifest.add(key);
        manifestPairs.push({ name: entry.name, version });
      }
    }
    const manifestByName = new Map();
    for (const item of manifestPairs) {
      const list = manifestByName.get(item.name) ?? [];
      list.push(item);
      manifestByName.set(item.name, list);
    }
    for (const item of expected) {
      const candidates = manifestByName.get(item.name) ?? [];
      if (!candidates.some((m) => versionMatches(m.version, item.baseVersion, item.lockVersion))) {
        problems.push(`JS 闭包缺失许可条目：${item.name}@${item.baseVersion}`);
      }
    }
    for (const item of manifestPairs) {
      const candidates = expectedByName.get(item.name) ?? [];
      if (!candidates.some((e) => versionMatches(item.version, e.baseVersion, e.lockVersion))) {
        problems.push(`JS 许可条目多余：${item.name}@${item.version}`);
      }
    }
  }

  // Rust 覆盖
  if (expectKinds.has('rust')) {
    const metadataPaths = (Array.isArray(rustMetadataPaths) ? rustMetadataPaths : []).filter(
      (p) => typeof p === 'string' && p !== ''
    );
    if (metadataPaths.length === 0) {
      problems.push('--expect rust 需要 --rust-metadata');
    } else {
      const rustEntries = [];
      for (const metadataPath of metadataPaths) {
        try {
          rustEntries.push(
            ...collectRustLicenseEntries({
              metadataPath: path.resolve(metadataPath),
              canonicalLicensesDir
            })
          );
        } catch (err) {
          problems.push(`Rust 闭包读取失败：${metadataPath}（${err?.message ?? err}）`);
        }
      }
      const expectedSet = new Set(
        mergeRustEntries(rustEntries).map((e) => `${e.name}@${String(e.version ?? '')}`)
      );
      const manifestSet = new Set();
      for (const entry of manifest.rust) {
        if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string') continue;
        const versions = expandManifestVersions(entry);
        if (versions.length === 0) {
          problems.push(`manifest 条目缺版本：rust/${entry.name}`);
          continue;
        }
        for (const version of versions) manifestSet.add(`${entry.name}@${version}`);
      }
      for (const key of [...expectedSet].sort(compareText)) {
        if (!manifestSet.has(key)) problems.push(`Rust 闭包缺失许可条目：${key}`);
      }
      for (const key of [...manifestSet].sort(compareText)) {
        if (!expectedSet.has(key)) problems.push(`Rust 许可条目多余：${key}`);
      }
    }
  }

  return { problems, checked };
}

/**
 * CLI 入口。
 * @param {string[]} [argv]
 * @returns {{ js: number, rust: number, fallbacks: Array<{ kind: 'js' | 'rust', name: string, declaredLicense: string }> } | null}
 */
export function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return null;
  }
  const canonicalLicensesDir = opts.canonicalLicensesDir ? path.resolve(opts.canonicalLicensesDir) : undefined;
  if (canonicalLicensesDir) {
    let stat;
    try {
      stat = fs.statSync(canonicalLicensesDir);
    } catch {
      throw new Error(`license-bundle: canonical-licenses 目录不存在：${canonicalLicensesDir}`);
    }
    if (!stat.isDirectory()) throw new Error(`license-bundle: canonical-licenses 不是目录：${canonicalLicensesDir}`);
  }
  const lockPath = process.env.VV_PNPM_LOCK ?? path.join(repoRoot, 'pnpm-lock.yaml');
  const js = opts.rustOnly ? [] : collectJsLicenseEntries({ lockPath, repoRoot, canonicalLicensesDir });
  const rustEntries = [];
  for (const metadataPath of opts.rustMetadata) {
    rustEntries.push(
      ...collectRustLicenseEntries({ metadataPath: path.resolve(metadataPath), canonicalLicensesDir })
    );
  }
  const rust = mergeRustEntries(rustEntries);
  const extras = opts.extras.map((dir) => path.resolve(dir));
  const outDir = path.resolve(opts.out);
  const summary = writeLicenseBundle({ outDir, js, rust, extras, canonicalLicensesDir });
  console.log(
    `[license-bundle] 已写出许可 bundle：${outDir}（js=${summary.js}，rust=${summary.rust}，extras=${extras.length}，canonical 回退=${summary.fallbacks.length}）`
  );
  if (summary.fallbacks.length > 0) {
    console.log(
      `[license-bundle] canonical 回退：${summary.fallbacks
        .map((f) => `${f.kind}/${f.name}（${f.declaredLicense}）`)
        .join(', ')}`
    );
  }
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
