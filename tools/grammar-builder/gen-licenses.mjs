#!/usr/bin/env node
// grammar 许可证聚合与分发策略执行（spec §5.1 / §5.5）：
// 以入库策略 tools/grammar-builder/grammar-policy.json（class: core | gpl | exclude）为单一
// 事实源，从源树收集 LICENSE/COPYING 与 package.json.license，产出：
//   server/GRAMMAR_LICENSES.md                汇总表（含 class 列；随二进制/包分发）
//   server/grammar-licenses/<lang>/LICENSE    上游许可全文（缺失回退 canonical 标准文本并记录）
//   server/grammar-licenses/index.json        机器可读索引（class / license / licenseSource）
//   server/grammars-core-manifest.json        仅 core 的 manifest（结构同原 manifest；
//                                             server grammar-lib build.rs 的编译输入）
// 用法：node tools/grammar-builder/gen-licenses.mjs（需先 fetch 全量源树；manifest 由 gen-sources 生成）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** 允许的 policy class（spec §5.1：core=主分发 / gpl=copyleft 可选包 / exclude=不分发） */
export const POLICY_CLASSES = Object.freeze(['core', 'gpl', 'exclude']);

/** canonical 标准许可文本目录（上游 LICENSE 缺失或源树未取时的回退；文件随本脚本入库） */
const CANONICAL_DIR = path.join(here, 'canonical-licenses');

/** SPDX 许可标识 → canonical 文本文件名（别名归一：SPDX 弃用写法 / 上游声明写法） */
const CANONICAL_FILE = {
  MIT: 'MIT.txt',
  ISC: 'ISC.txt',
  'Apache-2.0': 'Apache-2.0.txt',
  '0BSD': '0BSD.txt',
  WTFPL: 'WTFPL.txt',
  'MPL-2.0': 'MPL-2.0.txt',
  'CC0-1.0': 'CC0-1.0.txt',
  Unlicense: 'Unlicense.txt',
  'Artistic-2.0': 'Artistic-2.0.txt',
  'EUPL-1.2': 'EUPL-1.2.txt',
  'LGPL-2.1-only': 'LGPL-2.1-only.txt',
  'GPL-3.0-only': 'GPL-3.0-only.txt',
  'GPL-3.0-or-later': 'GPL-3.0-only.txt',
  'GPL-3.0': 'GPL-3.0-only.txt',
  GPLv3: 'GPL-3.0-only.txt',
  'GNU GPL': 'GPL-3.0-only.txt',
  'AGPL-3.0-only': 'AGPL-3.0-only.txt',
  'AGPL-3.0-or-later': 'AGPL-3.0-only.txt',
  AGPLv3: 'AGPL-3.0-only.txt',
  'Apache-2.0 WITH LLVM-exception': 'Apache-2.0-WITH-LLVM-exception.txt',
};

/** 非 SPDX 连接符写法归一（上游 package.json 出现过的写法） */
const EXPRESSION_ALIASES = {
  'MIT & Apache-2.0': 'MIT AND Apache-2.0',
};

/** @typedef {{ grammar: string, class: 'core' | 'gpl' | 'exclude', license?: string, reason?: string, notes?: string }} PolicyEntry */
/** @typedef {{ schemaVersion: number, policies: PolicyEntry[] }} GrammarPolicy */
/** @typedef {{ name: string, dir: string, subpath: string, cSymbol: string, queries?: boolean, [key: string]: unknown }} ManifestGrammar */
/** @typedef {{ note?: string, generatedAt?: string, grammars: ManifestGrammar[], [key: string]: unknown }} GrammarManifest */
/** @typedef {'upstream' | 'canonical' | 'none'} LicenseSource */
/** @typedef {{ grammar: string, class: 'core' | 'gpl' | 'exclude', license: string | null, declaredLicense: string, reason: string | null, licenseFile: string | null, licenseSource: LicenseSource, upstreamFile: string | null, fallbackReason: 'license-file-missing' | 'source-missing' | 'upstream-spdx-stub' | null }} LicenseIndexEntry */
/** @typedef {{ schemaVersion: number, grammars: LicenseIndexEntry[] }} LicenseIndex */
/** @typedef {{ sourcesDir?: string, manifestPath?: string, policyPath?: string, outRoot?: string }} BuildOptions */

/**
 * 策略 JSON 形状校验（schemaVersion=1 / policies 数组 / 条目含非空 grammar）。
 * @param {unknown} policy
 * @param {string} [label]
 * @returns {asserts policy is GrammarPolicy}
 */
function assertPolicyShape(policy, label = 'grammar-policy') {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new Error(`${label}: 策略须为 JSON 对象`);
  }
  const p = /** @type {{ schemaVersion?: unknown, policies?: unknown }} */ (policy);
  if (p.schemaVersion !== 1) {
    throw new Error(`${label}: 不支持的 schemaVersion=${JSON.stringify(p.schemaVersion)}（期望 1）`);
  }
  if (!Array.isArray(p.policies)) {
    throw new Error(`${label}: policies 须为数组`);
  }
  for (const [i, entry] of p.policies.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${label}: policies[${i}] 须为对象`);
    }
    const grammar = /** @type {{ grammar?: unknown }} */ (entry).grammar;
    if (typeof grammar !== 'string' || grammar.trim() === '') {
      throw new Error(`${label}: policies[${i}] 缺少非空 grammar`);
    }
  }
}

/**
 * 读取策略 JSON（形状错误即抛）。
 * @param {string} policyPath
 * @returns {GrammarPolicy}
 */
export function loadPolicy(policyPath) {
  let text;
  try {
    text = fs.readFileSync(policyPath, 'utf8');
  } catch (err) {
    throw new Error(`[gen-licenses] 策略文件缺失: ${policyPath}`, { cause: err });
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`[gen-licenses] 策略文件非法 JSON: ${policyPath}`, { cause: err });
  }
  assertPolicyShape(parsed, policyPath);
  return parsed;
}

/**
 * 校验策略：策略条目重复 / 未知 class / manifest 语言缺条目均抛错（fail-fast）。
 * @param {GrammarPolicy} policy
 * @param {string[]} manifestNames
 * @returns {GrammarPolicy}
 */
export function validatePolicy(policy, manifestNames) {
  assertPolicyShape(policy, 'grammar-policy');
  const seen = new Set();
  for (const entry of policy.policies) {
    if (seen.has(entry.grammar)) {
      throw new Error(`grammar-policy: duplicate 条目：${entry.grammar}`);
    }
    seen.add(entry.grammar);
    if (!POLICY_CLASSES.includes(entry.class)) {
      throw new Error(
        `grammar-policy: unknown class ${JSON.stringify(entry.class)}（grammar ${entry.grammar}；允许 ${POLICY_CLASSES.join(' | ')}）`,
      );
    }
  }
  const missing = [...new Set(manifestNames)].filter((name) => !seen.has(name)).sort();
  if (missing.length > 0) {
    throw new Error(`grammar-policy: missing policy entry for manifest grammar(s): ${missing.join(', ')}`);
  }
  return policy;
}

/** @type {Map<string, string>} */
const canonicalCache = new Map();

/**
 * 读取 canonical 许可文本（按 SPDX 标识；支持 AND/OR 复合表达式）。
 * @param {string | null} license
 * @returns {string | null}
 */
function canonicalLicenseText(license) {
  if (typeof license !== 'string' || license.trim() === '') return null;
  const raw = license.trim();
  const key = EXPRESSION_ALIASES[raw] ?? raw;
  const file = CANONICAL_FILE[key];
  if (file) {
    const hit = canonicalCache.get(file);
    if (hit !== undefined) return hit;
    const text = fs.readFileSync(path.join(CANONICAL_DIR, file), 'utf8');
    canonicalCache.set(file, text);
    return text;
  }
  const parts = key
    .split(/\s+(?:OR|AND)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const texts = parts.map((part) => canonicalLicenseText(part));
    if (texts.some((text) => text === null)) return null;
    return texts.join(`\n\n${'='.repeat(72)}\n\n`);
  }
  return null;
}

/** 许可文件名候选正则（与原 gen-licenses 相同，含英式 LICENCE 与带后缀形态） */
const LICENSE_FILE_RE = /^(LICENSE|LICENCE|COPYING|LICENSE\..*|LICENCE\..*|COPYING\..*|LICENSE-.*)$/i;

/**
 * 在目录内按既定优先级找许可文件：LICENSE/COPYING* → LICENSES/<SPDX>.txt → 含
 * license 小节的 README.md。目录项排序保证跨平台确定性。
 * @param {string} dir
 * @returns {string | null}
 */
function firstLicenseFile(dir) {
  for (const f of fs.readdirSync(dir).sort()) {
    if (LICENSE_FILE_RE.test(f)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isFile()) return p;
    }
  }
  // SPDX 风格 LICENSES/<SPDX-ID>.txt 兜底（实测仅 slint 命中——nim 的顶层 LICENSE.txt
  // 已被上一条正则先吃掉；目录内可能存多份 SPDX 文本，取排序首个 .txt）
  const licensesDir = path.join(dir, 'LICENSES');
  if (fs.existsSync(licensesDir) && fs.statSync(licensesDir).isDirectory()) {
    for (const f of fs.readdirSync(licensesDir).sort()) {
      if (/\.txt$/i.test(f)) return path.join(licensesDir, f);
    }
  }
  // 最后兜底：license 声明写在 README 的仓库（如 ptx——「## License / MIT」在
  // README.md:19，Cargo.toml 无 license 字段）。仅当 README 确有 license 小节才
  // 认领，避免把无声明的 README 误标为许可证出处（groovy 即无小节，保持未找到）
  const readme = path.join(dir, 'README.md');
  if (fs.existsSync(readme) && /^#{1,6}\s*licen[cs]e/im.test(fs.readFileSync(readme, 'utf8'))) {
    return readme;
  }
  return null;
}

/**
 * 定位某 grammar 的上游许可文件：先查仓库根目录（与原行为一致），subpath 语言再查
 * subpath 目录（如 ebnf：许可文件只在 crates/tree-sitter-ebnf/ 下）。
 * @param {string} sourcesDir
 * @param {ManifestGrammar} g
 * @returns {string | null}
 */
function locateLicenseFile(sourcesDir, g) {
  const roots = [path.join(sourcesDir, g.dir)];
  if (typeof g.subpath === 'string' && g.subpath !== '') roots.push(path.join(sourcesDir, g.dir, g.subpath));
  for (const dir of roots) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    const found = firstLicenseFile(dir);
    if (found) return found;
  }
  return null;
}

/**
 * 读取上游 package.json 的 license 声明（用于索引留痕与 canonical 回退选型兜底）。
 * @param {string} sourcesDir
 * @param {ManifestGrammar} g
 * @returns {string}
 */
function readDeclaredLicense(sourcesDir, g) {
  const pkg = path.join(sourcesDir, g.dir, g.subpath ?? '', 'package.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(pkg, 'utf8'));
    return typeof parsed?.license === 'string' ? parsed.license : '';
  } catch {
    return ''; /* 无 package.json 或非法 JSON */
  }
}

/** posix 分隔相对路径（索引/表格跨平台稳定） */
function relPosix(from, to) {
  return path.relative(from, to).split(path.sep).join('/');
}

/**
 * 生成全部许可产物并落盘。
 * @param {BuildOptions} [options]
 * @returns {{ index: LicenseIndex, coreManifest: GrammarManifest }}
 */
export function buildLicenseArtifacts(options = {}) {
  const {
    sourcesDir = process.env.VV_GRAMMAR_SOURCES ?? path.join(here, 'out/grammars'),
    manifestPath = path.join(repoRoot, 'server/grammars-manifest.json'),
    policyPath = path.join(here, 'grammar-policy.json'),
    outRoot = repoRoot,
  } = options;

  let manifestText;
  try {
    manifestText = fs.readFileSync(manifestPath, 'utf8');
  } catch (err) {
    throw new Error(
      `[gen-licenses] manifest 缺失: ${manifestPath}（先跑 pnpm gen:sources 生成 server/grammars-manifest.json）`,
      { cause: err },
    );
  }
  const manifest = /** @type {GrammarManifest} */ (JSON.parse(manifestText));
  if (!Array.isArray(manifest?.grammars)) {
    throw new Error(`[gen-licenses] manifest 结构非法（缺 grammars 数组）: ${manifestPath}`);
  }

  const policy = loadPolicy(policyPath);
  validatePolicy(policy, manifest.grammars.map((g) => g.name));
  const policyByGrammar = new Map(policy.policies.map((p) => [p.grammar, p]));

  /** @type {LicenseIndexEntry[]} */
  const entries = [];
  /** @type {Array<{ grammar: string, text: string }>} */
  const licenseOutputs = [];

  for (const g of manifest.grammars) {
    const policyEntry = /** @type {PolicyEntry} */ (policyByGrammar.get(g.name));
    const declaredLicense = readDeclaredLicense(sourcesDir, g);
    const sourceDir = path.join(sourcesDir, g.dir);
    const sourcePresent = fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory();
    const upstream = sourcePresent ? locateLicenseFile(sourcesDir, g) : null;
    const upstreamRel = upstream ? relPosix(sourcesDir, upstream) : null;
    const resolvedLicense =
      typeof policyEntry.license === 'string' && policyEntry.license.trim() !== ''
        ? policyEntry.license.trim()
        : declaredLicense || null;
    const reason = typeof policyEntry.reason === 'string' ? policyEntry.reason : null;

    if (policyEntry.class === 'exclude') {
      // 不分发面：不写 LICENSE（即便源树偶然有许可文件）
      entries.push({
        grammar: g.name,
        class: policyEntry.class,
        license: null,
        declaredLicense,
        reason,
        licenseFile: null,
        licenseSource: 'none',
        upstreamFile: upstreamRel,
        fallbackReason: null,
      });
      continue;
    }

    /** @type {string} */
    let licenseText;
    /** @type {LicenseSource} */
    let licenseSource;
    /** @type {'license-file-missing' | 'source-missing' | 'upstream-spdx-stub' | null} */
    let fallbackReason = null;
    if (upstream !== null) {
      const upstreamText = fs.readFileSync(upstream, 'utf8');
      // 上游文件只有一行 SPDX-License-Identifier（实测 wast/wat，56 字节）不构成全文：
      // 优先回退 canonical 全文（许可履约要求逐包含全文），原文件仍在 upstreamFile 留痕。
      const spdxStub = /^\s*SPDX-License-Identifier:[^\n]*\s*$/.test(upstreamText);
      const canonical = spdxStub ? canonicalLicenseText(resolvedLicense) : null;
      if (spdxStub && canonical !== null) {
        licenseText = canonical;
        licenseSource = 'canonical';
        fallbackReason = 'upstream-spdx-stub';
      } else {
        licenseText = upstreamText;
        licenseSource = 'upstream';
      }
    } else {
      const canonical = canonicalLicenseText(resolvedLicense);
      if (canonical === null) {
        throw new Error(
          `[gen-licenses] ${g.name}: 上游许可文件缺失且无法回退 canonical 文本（license=${JSON.stringify(resolvedLicense)}）`,
        );
      }
      licenseText = canonical;
      licenseSource = 'canonical';
      fallbackReason = sourcePresent ? 'license-file-missing' : 'source-missing';
    }

    licenseOutputs.push({ grammar: g.name, text: licenseText });
    entries.push({
      grammar: g.name,
      class: policyEntry.class,
      license: resolvedLicense,
      declaredLicense,
      reason,
      licenseFile: `server/grammar-licenses/${g.name}/LICENSE`,
      licenseSource,
      upstreamFile: upstreamRel,
      fallbackReason,
    });
  }

  const coreManifest = /** @type {GrammarManifest} */ ({
    ...manifest,
    grammars: manifest.grammars.filter((g) => policyByGrammar.get(g.name)?.class === 'core'),
  });
  const index = /** @type {LicenseIndex} */ ({ schemaVersion: 1, grammars: entries });

  // ---- 全部字节已在内存算定，落盘（先清旧 licenses 目录避免残留已删除语言）----
  const serverDir = path.join(outRoot, 'server');
  const licensesRoot = path.join(serverDir, 'grammar-licenses');
  fs.mkdirSync(serverDir, { recursive: true });
  fs.rmSync(licensesRoot, { recursive: true, force: true });
  fs.mkdirSync(licensesRoot, { recursive: true });

  const entryByGrammar = new Map(entries.map((e) => [e.grammar, e]));
  /** @type {string[]} */
  const mdRows = [];
  for (const out of licenseOutputs) {
    const dir = path.join(licensesRoot, out.grammar);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'LICENSE'), out.text);
  }
  const upstreamLookup = new Map();
  for (const g of manifest.grammars) {
    const e = /** @type {LicenseIndexEntry} */ (entryByGrammar.get(g.name));
    let fileCell = '—';
    if (e.licenseSource === 'upstream' && e.upstreamFile) {
      const abs = path.join(sourcesDir, e.upstreamFile);
      fileCell = relPosix(outRoot, abs);
    } else if (e.licenseSource === 'canonical') {
      fileCell = '(canonical)';
    }
    upstreamLookup.set(g.name, fileCell);
    mdRows.push(
      `| ${e.grammar} | ${e.class} | ${e.license ?? '—'} | ${fileCell} | ${e.licenseSource} |`,
    );
  }

  const counts = { core: 0, gpl: 0, exclude: 0 };
  for (const e of entries) counts[e.class] += 1;
  const body = [
    '# Grammar Licenses',
    '',
    'vviewer 分发的 tree-sitter grammar 许可证汇总（策略单源：`tools/grammar-builder/grammar-policy.json`；',
    '`class`：`core` = 主分发，`gpl` = copyleft 独立可选包，`exclude` = 不分发）。各 grammar 的许可全文见',
    '`server/grammar-licenses/<grammar>/LICENSE`（上游 LICENSE/COPYING 原文；源树或上游文件缺失时回退',
    'canonical 标准文本，并在下表 license source 列与 `server/grammar-licenses/index.json` 中记录）。',
    `覆盖 ${entries.length} 个 grammar（core ${counts.core} / gpl ${counts.gpl} / exclude ${counts.exclude}）。`,
    '本文件由 `node tools/grammar-builder/gen-licenses.mjs` 生成（不入库）。',
    '',
    '| grammar | class | license | license file | license source |',
    '| --- | --- | --- | --- | --- |',
    ...mdRows,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(serverDir, 'GRAMMAR_LICENSES.md'), body);
  fs.writeFileSync(path.join(licensesRoot, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  fs.writeFileSync(path.join(serverDir, 'grammars-core-manifest.json'), `${JSON.stringify(coreManifest, null, 2)}\n`);

  return { index, coreManifest };
}

/**
 * CLI 入口（默认路径：仓库根 server/ + tools/grammar-builder/grammar-policy.json；
 * VV_GRAMMAR_SOURCES 可覆写源树根）。
 * @param {BuildOptions} [options]
 * @returns {{ index: LicenseIndex, coreManifest: GrammarManifest }}
 */
export function main(options = {}) {
  const result = buildLicenseArtifacts(options);
  const counts = { core: 0, gpl: 0, exclude: 0 };
  let canonical = 0;
  for (const e of result.index.grammars) {
    if (e.class === 'core' || e.class === 'gpl' || e.class === 'exclude') counts[e.class] += 1;
    if (e.licenseSource === 'canonical') canonical += 1;
  }
  console.log(
    `[gen-licenses] ${result.index.grammars.length} entries（core=${counts.core}, gpl=${counts.gpl}, exclude=${counts.exclude}；canonical 回退 ${canonical}）` +
      ` -> server/GRAMMAR_LICENSES.md + server/grammar-licenses/ + server/grammars-core-manifest.json（core=${result.coreManifest.grammars.length}）`,
  );
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}
