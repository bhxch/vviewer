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
import { parse as parseToml } from 'smol-toml';
import { CANONICAL_FILE, COMPOSITE_SEPARATOR, EXPRESSION_ALIASES } from './canonical-license-map.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

/** 允许的 policy class（spec §5.1：core=主分发 / gpl=copyleft 可选包 / exclude=不分发） */
export const POLICY_CLASSES = Object.freeze(['core', 'gpl', 'exclude']);

/** canonical 标准许可文本目录（上游 LICENSE 缺失或源树未取时的回退；文件随本脚本入库） */
const CANONICAL_DIR = path.join(here, 'canonical-licenses');

/** canonical 映射与表达式别名见 canonical-license-map.mjs（与 license-bundle/offline-assets 单源共用） */

/** @typedef {{ grammar: string, class: 'core' | 'gpl' | 'exclude', license?: string, reason?: string, notes?: string }} PolicyEntry */
/** @typedef {{ schemaVersion: number, policies: PolicyEntry[] }} GrammarPolicy */
/** @typedef {{ name: string, dir: string, subpath: string, cSymbol: string, queries?: boolean, [key: string]: unknown }} ManifestGrammar */
/** @typedef {{ note?: string, generatedAt?: string, grammars: ManifestGrammar[], [key: string]: unknown }} GrammarManifest */
/** @typedef {'upstream' | 'canonical' | 'none'} LicenseSource */
/** 上游 pin 源信息（来自 gen-sources 生成的 languages.toml；缺失时 null） */
/** @typedef {{ url: string, commit: string, subpath: string }} UpstreamSource */
/** @typedef {{ grammar: string, class: 'core' | 'gpl' | 'exclude', license: string | null, declaredLicense: string, notes: string | null, reason: string | null, licenseFile: string | null, canonicalCompanionFile: string | null, licenseSource: LicenseSource, licenseMismatch: boolean, canonicalTemplateFile: string | null, canonicalLicenseNote: string | null, canonicalCopyrightPlaceholder: boolean, upstreamCopyright: string | null, declaredAuthor: string | null, upstreamSource: UpstreamSource | null, copyrightFile: string | null, upstreamFile: string | null, fallbackReason: 'license-file-missing' | 'source-missing' | 'upstream-spdx-stub' | null }} LicenseIndexEntry */
/** @typedef {{ schemaVersion: number, grammars: LicenseIndexEntry[] }} LicenseIndex */
/** @typedef {{ sourcesDir?: string, manifestPath?: string, policyPath?: string, outRoot?: string, languagesTomlPath?: string }} BuildOptions */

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
 * 校验策略：策略条目重复 / 未知 class / manifest 语言缺条目 / stale 多余条目均抛错（fail-fast）。
 *
 * `options.ignoreStale`（默认 false）：跳过 stale 检查——仅供「manifest 是子集、调用方
 * 另有完整性断言」的构建规划场景（如 VSCode offline 的 web manifest：5 个文档化无 wasm
 * 缺口与 dev lite 缺语言应由规划器给出专门错误）；调用方须在完整性断言后再做一次严格
 * `validatePolicy`（传入允许的额外条目清单）收口非缺口 stale，避免漏检。
 * @param {GrammarPolicy} policy
 * @param {string[]} manifestNames
 * @param {{ ignoreStale?: boolean }} [options]
 * @returns {GrammarPolicy}
 */
export function validatePolicy(policy, manifestNames, options = {}) {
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
  const manifestSet = new Set(manifestNames);
  const missing = [...manifestSet].filter((name) => !seen.has(name)).sort();
  if (missing.length > 0) {
    throw new Error(`grammar-policy: missing policy entry for manifest grammar(s): ${missing.join(', ')}`);
  }
  if (options.ignoreStale === true) return policy;
  const stale = [...seen].filter((name) => !manifestSet.has(name)).sort();
  if (stale.length > 0) {
    throw new Error(`grammar-policy: stale policy entry not in manifest: ${stale.join(', ')}`);
  }
  return policy;
}

/**
 * canonical 许可解析结果：files = canonical-licenses 下组成该许可的文件名（单许可 1 个，
 * 复合表达式多个）；text = 拼接后的全文。
 * @typedef {{ files: string[], text: string }} CanonicalLicenseSpec
 */

/** @type {Map<string, string>} */
const canonicalCache = new Map();
/** @type {Map<string, CanonicalLicenseSpec | null>} */
const canonicalSpecCache = new Map();

/**
 * 解析 policy 许可对应的 canonical 许可全文（按 SPDX 标识；支持 AND/OR 复合表达式）。
 * @param {string | null} license
 * @returns {CanonicalLicenseSpec | null}
 */
function canonicalLicenseSpec(license) {
  if (typeof license !== 'string' || license.trim() === '') return null;
  const raw = license.trim();
  if (canonicalSpecCache.has(raw)) return canonicalSpecCache.get(raw) ?? null;
  const key = EXPRESSION_ALIASES[raw] ?? raw;
  const file = CANONICAL_FILE[key];
  /** @type {CanonicalLicenseSpec | null} */
  let spec = null;
  if (file) {
    let text = canonicalCache.get(file);
    if (text === undefined) {
      text = fs.readFileSync(path.join(CANONICAL_DIR, file), 'utf8');
      canonicalCache.set(file, text);
    }
    spec = { files: [file], text };
  } else {
    const parts = key
      .split(/\s+(?:OR|AND)\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      /** @type {string[]} */
      const files = [];
      /** @type {string[]} */
      const texts = [];
      let ok = true;
      for (const part of parts) {
        const sub = canonicalLicenseSpec(part);
        if (!sub) {
          ok = false;
          break;
        }
        files.push(...sub.files);
        texts.push(sub.text);
      }
      if (ok) spec = { files, text: texts.join(COMPOSITE_SEPARATOR) };
    }
  }
  canonicalSpecCache.set(raw, spec);
  return spec;
}

/** SPDX 族归一（上游正文检测结果与 policy 许可族比对用；忽略 -only/-or-later 差异） */
const LICENSE_FAMILY = {
  MIT: 'MIT',
  ISC: 'ISC',
  'Apache-2.0': 'Apache-2.0',
  'Apache-2.0 WITH LLVM-exception': 'Apache-2.0',
  '0BSD': '0BSD',
  WTFPL: 'WTFPL',
  'MPL-2.0': 'MPL-2.0',
  'CC0-1.0': 'CC0-1.0',
  'CDLA-Permissive-2.0': 'CDLA-Permissive-2.0',
  Unlicense: 'Unlicense',
  'Artistic-2.0': 'Artistic-2.0',
  'EUPL-1.2': 'EUPL-1.2',
  'BSD-2-Clause': 'BSD-2-Clause',
  'BSD-3-Clause': 'BSD-3-Clause',
  Zlib: 'Zlib',
  'MIT-0': 'MIT-0',
  'PSF-2.0': 'PSF-2.0',
  'Unicode-3.0': 'Unicode-3.0',
  'Unicode-DFS-2016': 'Unicode-DFS-2016',
  'BSL-1.0': 'BSL-1.0',
  'LGPL-2.1-only': 'LGPL-2.1',
  'GPL-3.0-only': 'GPL-3.0',
  'GPL-3.0-or-later': 'GPL-3.0',
  'GPL-3.0': 'GPL-3.0',
  GPLv3: 'GPL-3.0',
  'GNU GPL': 'GPL-3.0',
  'AGPL-3.0-only': 'AGPL-3.0',
  'AGPL-3.0-or-later': 'AGPL-3.0',
  AGPLv3: 'AGPL-3.0',
};

/**
 * policy 许可 → 允许的许可族列表（复合 OR/AND 展开）。
 * @param {string | null} license
 * @returns {string[]}
 */
function policyLicenseFamilies(license) {
  if (typeof license !== 'string' || license.trim() === '') return [];
  const raw = EXPRESSION_ALIASES[license.trim()] ?? license.trim();
  const direct = LICENSE_FAMILY[raw];
  if (direct) return [direct];
  const parts = raw
    .split(/\s+(?:OR|AND)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 1) return parts.flatMap((part) => policyLicenseFamilies(part));
  return [];
}

/**
 * 从上游许可文本识别许可族（无法识别返回 null）。标题类以整行标题匹配，避免正文中的
 * 交叉引用（GPL 正文提及 AGPL/LGPL、MPL 提及 GPL 等）误判。
 * @param {string} text
 * @returns {string | null}
 */
function detectLicenseFamily(text) {
  const norm = text.replace(/\s+/g, ' ');
  if (/Mozilla Public License,? Version 2\.0/i.test(text)) return 'MPL-2.0';
  if (/^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s*$/im.test(text)) return 'AGPL-3.0';
  if (/^\s*GNU LESSER GENERAL PUBLIC LICENSE\s*$/im.test(text)) return 'LGPL-2.1';
  if (/^\s*GNU GENERAL PUBLIC LICENSE\s*$/im.test(text)) return 'GPL-3.0';
  if (/Apache License/i.test(text) && /Version 2\.0/i.test(text)) return 'Apache-2.0';
  if (/EUROPEAN UNION PUBLIC LICENCE/i.test(text)) return 'EUPL-1.2';
  if (/The Artistic License 2\.0/i.test(text)) return 'Artistic-2.0';
  if (/CC0 1\.0 Universal/i.test(text)) return 'CC0-1.0';
  if (/Community Data License Agreement - Permissive/i.test(text)) return 'CDLA-Permissive-2.0';
  if (/This is free and unencumbered software released into the public domain/i.test(text)) return 'Unlicense';
  if (/DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE/i.test(text)) return 'WTFPL';
  if (
    /BSD 3-Clause License/i.test(norm) ||
    (/Redistribution and use in source and binary forms/i.test(norm) && /Neither the name of/i.test(norm))
  ) {
    return 'BSD-3-Clause';
  }
  if (/Redistribution and use in source and binary forms/i.test(norm)) return 'BSD-2-Clause';
  if (/Permission to use, copy, modify, and\/or distribute this software/i.test(norm)) {
    return /provided that the above copyright notice and this permission notice appear in all copies/i.test(norm)
      ? 'ISC'
      : '0BSD';
  }
  if (/Permission is hereby granted, free of charge/i.test(norm)) return 'MIT';
  // GPLv3 短声明（如 nginx LICENSE.md：仅声明头、无完整正文）——按族识别后由长度阈值判非全文
  if (/GNU General Public License/i.test(norm) && /version 3 of the License/i.test(norm)) return 'GPL-3.0';
  return null;
}

/**
 * 判断上游许可文件与 policy 许可是否 mismatch：
 *  ① 可识别正文且许可族不在 policy 允许族内（如 jq BSD-3 vs policy GPL-3.0-or-later）；
 *  ② 族一致但正文显著短于 canonical 全文（<50%，短声明非全文，如 nginx GPLv3 notice）；
 *  ③ 正文不可识别但为短文本且出现 policy 许可标识 token（如 ptx README「## License / MIT」）。
 * @param {string} upstreamText
 * @param {string | null} policyLicense
 * @returns {boolean}
 */
function detectLicenseMismatch(upstreamText, policyLicense) {
  const families = policyLicenseFamilies(policyLicense);
  const detected = detectLicenseFamily(upstreamText);
  if (detected !== null) {
    if (families.length > 0 && !families.includes(detected)) return true;
    const canonical = canonicalLicenseSpec(policyLicense);
    if (canonical && canonical.files.length === 1 && upstreamText.length < canonical.text.length * 0.5) {
      return true;
    }
    return false;
  }
  if (typeof policyLicense === 'string' && upstreamText.length < 2000) {
    const raw = policyLicense.trim();
    const tokens = [raw, ...raw.split(/\s+(?:OR|AND|WITH)\s+/).map((part) => part.trim())].filter((t) => t.length >= 2);
    return tokens.some((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^A-Za-z0-9.-])${escaped}(?:$|[^A-Za-z0-9.-])`).test(upstreamText);
    });
  }
  return false;
}

/** 许可文件名候选正则（与原 gen-licenses 相同，含英式 LICENCE 与带后缀形态） */
const LICENSE_FILE_RE = /^(LICENSE|LICENCE|COPYING|LICENSE\..*|LICENCE\..*|COPYING\..*|LICENSE-.*)$/i;

/**
 * 目录内全部许可候选文件（按优先级：LICENSE/COPYING* 顶层 → LICENSES/*.txt → 含
 * license 小节的 README.md；目录项排序保证跨平台确定性）。
 * @param {string} dir
 * @returns {string[]}
 */
function licenseCandidatesIn(dir) {
  /** @type {string[]} */
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    if (LICENSE_FILE_RE.test(f)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isFile()) out.push(p);
    }
  }
  // SPDX 风格 LICENSES/<SPDX-ID>.txt 兜底（实测仅 slint 命中——nim 的顶层 LICENSE.txt
  // 已被上一条正则先吃掉；目录内可能存多份 SPDX 文本，此处收全部候选供择优）
  const licensesDir = path.join(dir, 'LICENSES');
  if (fs.existsSync(licensesDir) && fs.statSync(licensesDir).isDirectory()) {
    for (const f of fs.readdirSync(licensesDir).sort()) {
      if (/\.txt$/i.test(f)) out.push(path.join(licensesDir, f));
    }
  }
  // 最后兜底：license 声明写在 README 的仓库（如 ptx——「## License / MIT」在
  // README.md:19，Cargo.toml 无 license 字段）。仅当 README 确有 license 小节才
  // 认领，避免把无声明的 README 误标为许可证出处（groovy 即无小节，保持未找到）
  const readme = path.join(dir, 'README.md');
  if (fs.existsSync(readme) && /^#{1,6}\s*licen[cs]e/im.test(fs.readFileSync(readme, 'utf8'))) {
    out.push(readme);
  }
  return out;
}

/**
 * 定位某 grammar 的上游许可文件：候选来自仓库根目录与 subpath 目录（如 ebnf：许可
 * 文件只在 crates/tree-sitter-ebnf/ 下）。多候选时优先正文许可族与 policy 一致的
 * 文件（ron/wesl LICENSE-APACHE + LICENSE-MIT 且 policy=MIT → 选 LICENSE-MIT），
 * 否则取优先级首个（保持原行为）。
 * @param {string} sourcesDir
 * @param {ManifestGrammar} g
 * @param {string | null} license
 * @returns {string | null}
 */
function locateLicenseFile(sourcesDir, g, license) {
  const roots = [path.join(sourcesDir, g.dir)];
  if (typeof g.subpath === 'string' && g.subpath !== '') roots.push(path.join(sourcesDir, g.dir, g.subpath));
  /** @type {string[]} */
  const candidates = [];
  for (const dir of roots) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    candidates.push(...licenseCandidatesIn(dir));
  }
  if (candidates.length === 0) return null;
  if (candidates.length > 1) {
    const families = policyLicenseFamilies(license);
    if (families.length > 0) {
      for (const cand of candidates) {
        const detected = detectLicenseFamily(fs.readFileSync(cand, 'utf8'));
        if (detected !== null && families.includes(detected)) return cand;
      }
    }
  }
  return candidates[0] ?? null;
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

/** 读出 package.json 的 author/contributors（canonical 版权占位符回退时的可得作者信息） */
function readDeclaredAuthor(sourcesDir, g) {
  const pkgPath = path.join(sourcesDir, g.dir, g.subpath ?? '', 'package.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    /** @param {unknown} value */
    const toText = (value) => {
      if (typeof value === 'string') return value.trim();
      if (value && typeof value === 'object') {
        const v = /** @type {{ name?: unknown, email?: unknown, url?: unknown }} */ (value);
        const name = typeof v.name === 'string' ? v.name.trim() : '';
        const email = typeof v.email === 'string' && v.email.trim() !== '' ? `<${v.email.trim()}>` : '';
        const url = typeof v.url === 'string' && v.url.trim() !== '' ? `(${v.url.trim()})` : '';
        return [name, email, url].filter(Boolean).join(' ');
      }
      return '';
    };
    const names = [];
    const author = toText(parsed?.author);
    if (author !== '') names.push(author);
    if (Array.isArray(parsed?.contributors)) {
      for (const contributor of parsed.contributors) {
        const text = toText(contributor);
        if (text !== '') names.push(text);
      }
    }
    return names.length > 0 ? [...new Set(names)].slice(0, 10).join(', ') : null;
  } catch {
    return null;
  }
}

/** 上游许可正文中的版权行（过滤标准许可模板/附录占位行） */
function extractCopyrightLines(text) {
  const lines = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (line.length === 0 || line.length > 240) continue;
    if (!/^(?:copyright\b|\(c\)\s|©)/i.test(line)) continue;
    // 必须含 4 位年份：过滤许可正文里的条款散文行（如 `(c) You must retain...`、
    // `copyright notice that is included in or attached to the work`）
    if (!/(?:19|20)\d{2}/.test(line)) continue;
    if (/Free Software Foundation|Mozilla Foundation|Apache Software Foundation|Unicode, Inc\.|Sam Hocevar/i.test(line)) continue;
    if (/\[(?:yyyy|year|name of copyright owner|name)\]|<year>|<name of author>|<copyright holders>/i.test(line)) continue;
    lines.push(line);
  }
  return lines.length > 0 ? [...new Set(lines)].slice(0, 5).join('\n') : null;
}

/** canonical 标准模板是否仍含版权占位行（MIT/ISC/MIT-0/BSD 的 `<copyright holders>` 模板） */
function hasCopyrightPlaceholder(text) {
  return String(text ?? '')
    .split('\n')
    .some((line) => /^\s*copyright\b/i.test(line) && /<copyright holders>/i.test(line));
}

/** 读 gen-sources 生成的 languages.toml 的上游 pin 信息（可选；缺失/无条目返回空表） */
function loadUpstreamSources(languagesTomlPath) {
  /** @type {Map<string, UpstreamSource>} */
  const map = new Map();
  if (!languagesTomlPath || !fs.existsSync(languagesTomlPath)) return map;
  let doc;
  try {
    doc = parseToml(fs.readFileSync(languagesTomlPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[gen-licenses] languages.toml 解析失败: ${languagesTomlPath}（${err instanceof Error ? err.message : String(err)}）`,
      { cause: err },
    );
  }
  for (const g of doc.grammar ?? []) {
    if (!g || typeof g.name !== 'string') continue;
    const src = g.source ?? {};
    if (typeof src.git !== 'string' || typeof src.rev !== 'string') continue;
    map.set(g.name, {
      url: src.git,
      commit: src.rev,
      subpath: typeof src.subpath === 'string' ? src.subpath : '',
    });
  }
  return map;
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
    languagesTomlPath = path.join(here, 'languages.toml'),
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
  const upstreamSources = loadUpstreamSources(languagesTomlPath);
  const serverDir = path.join(outRoot, 'server');
  const licensesRoot = path.join(serverDir, 'grammar-licenses');

  /** @type {LicenseIndexEntry[]} */
  const entries = [];
  /** @type {Array<{ grammar: string, text: string, canonicalCompanionText: string | null, copyrightText: string | null }>} */
  const licenseOutputs = [];

  for (const g of manifest.grammars) {
    const policyEntry = /** @type {PolicyEntry} */ (policyByGrammar.get(g.name));
    const declaredLicense = readDeclaredLicense(sourcesDir, g);
    const sourceDir = path.join(sourcesDir, g.dir);
    const sourcePresent = fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory();
    const resolvedLicense =
      typeof policyEntry.license === 'string' && policyEntry.license.trim() !== ''
        ? policyEntry.license.trim()
        : declaredLicense || null;
    const upstream = sourcePresent ? locateLicenseFile(sourcesDir, g, resolvedLicense) : null;
    const upstreamRel = upstream ? relPosix(sourcesDir, upstream) : null;
    const reason = typeof policyEntry.reason === 'string' ? policyEntry.reason : null;
    const notes = typeof policyEntry.notes === 'string' ? policyEntry.notes : null;

    if (policyEntry.class === 'exclude') {
      // 不分发面：不写 LICENSE（即便源树偶然有许可文件）
      entries.push({
        grammar: g.name,
        class: policyEntry.class,
        license: null,
        declaredLicense,
        notes,
        reason,
        licenseFile: null,
        canonicalCompanionFile: null,
        licenseSource: 'none',
        licenseMismatch: false,
        canonicalTemplateFile: null,
        canonicalLicenseNote: 'excluded from distribution: no license full text emitted',
        canonicalCopyrightPlaceholder: false,
        upstreamCopyright: null,
        declaredAuthor: null,
        upstreamSource: upstreamSources.get(g.name) ?? null,
        copyrightFile: null,
        upstreamFile: upstreamRel,
        fallbackReason: null,
      });
      continue;
    }

    /** @type {CanonicalLicenseSpec | null} */
    const canonical = canonicalLicenseSpec(resolvedLicense);
    const canonicalTemplateFile =
      canonical && canonical.files.length === 1
        ? relPosix(repoRoot, path.join(CANONICAL_DIR, /** @type {string} */ (canonical.files[0])))
        : null;
    const declaredAuthor = readDeclaredAuthor(sourcesDir, g);
    const upstreamSource = upstreamSources.get(g.name) ?? null;
    /** @type {string | null} */
    let canonicalLicenseNote = null;
    if (!canonical) {
      canonicalLicenseNote = `no canonical license text bundled for license ${JSON.stringify(resolvedLicense)}`;
    } else if (canonical.files.length > 1) {
      canonicalLicenseNote = `composite SPDX expression ${JSON.stringify(resolvedLicense)}: canonical files ${canonical.files
        .map((file) => relPosix(repoRoot, path.join(CANONICAL_DIR, file)))
        .join(' + ')}`;
    }

    /** @type {string} */
    let licenseText;
    /** @type {LicenseSource} */
    let licenseSource;
    /** @type {'license-file-missing' | 'source-missing' | 'upstream-spdx-stub' | null} */
    let fallbackReason = null;
    let licenseMismatch = false;
    /** @type {string | null} */
    let canonicalCompanionText = null;
    /** @type {string | null} */
    let upstreamCopyright = null;
    if (upstream !== null) {
      const upstreamText = fs.readFileSync(upstream, 'utf8');
      upstreamCopyright = extractCopyrightLines(upstreamText);
      // 上游文件只有一行 SPDX-License-Identifier（实测 wast/wat，56 字节）不构成全文：
      // 优先回退 canonical 全文（许可履约要求逐包含全文），原文件仍在 upstreamFile 留痕。
      const spdxStub = /^\s*SPDX-License-Identifier:[^\n]*\s*$/.test(upstreamText);
      if (spdxStub && canonical !== null) {
        licenseText = canonical.text;
        licenseSource = 'canonical';
        fallbackReason = 'upstream-spdx-stub';
      } else {
        // 保留上游原文件为 LICENSE（溯源）；若与 policy 许可不一致/非全文，另写 canonical
        // 全文伴生文件 LICENSE-canonical.txt 并在 index 标 licenseMismatch。
        licenseText = upstreamText;
        licenseSource = 'upstream';
        licenseMismatch = detectLicenseMismatch(upstreamText, resolvedLicense);
        if (licenseMismatch && canonical !== null) canonicalCompanionText = canonical.text;
      }
    } else {
      if (canonical === null) {
        throw new Error(
          `[gen-licenses] ${g.name}: 上游许可文件缺失且无法回退 canonical 文本（license=${JSON.stringify(resolvedLicense)}）`,
        );
      }
      licenseText = canonical.text;
      licenseSource = 'canonical';
      fallbackReason = sourcePresent ? 'license-file-missing' : 'source-missing';
    }

    const canonicalCopyrightPlaceholder =
      (licenseSource === 'canonical' && hasCopyrightPlaceholder(licenseText)) ||
      (canonicalCompanionText !== null && hasCopyrightPlaceholder(canonicalCompanionText));
    const copyrightLines = [];
    if (upstreamCopyright !== null) copyrightLines.push(upstreamCopyright);
    if (declaredAuthor !== null) copyrightLines.push(`Author: ${declaredAuthor}`);
    if (upstreamSource !== null) {
      const subpathSuffix = upstreamSource.subpath !== '' ? ` (${upstreamSource.subpath})` : '';
      copyrightLines.push(`Upstream: ${upstreamSource.url} @ ${upstreamSource.commit}${subpathSuffix}`);
    }
    const copyrightText = copyrightLines.length > 0 ? `${copyrightLines.join('\n')}\n` : null;
    const licenseDirRel = relPosix(outRoot, path.join(licensesRoot, g.name));
    licenseOutputs.push({ grammar: g.name, text: licenseText, canonicalCompanionText, copyrightText });
    entries.push({
      grammar: g.name,
      class: policyEntry.class,
      license: resolvedLicense,
      declaredLicense,
      notes,
      reason,
      licenseFile: `${licenseDirRel}/LICENSE`,
      canonicalCompanionFile:
        canonicalCompanionText !== null ? `${licenseDirRel}/LICENSE-canonical.txt` : null,
      licenseSource,
      licenseMismatch,
      canonicalTemplateFile,
      canonicalLicenseNote,
      canonicalCopyrightPlaceholder,
      upstreamCopyright,
      declaredAuthor,
      upstreamSource,
      copyrightFile: copyrightText !== null ? `${licenseDirRel}/COPYRIGHT` : null,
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
    if (out.canonicalCompanionText !== null) {
      fs.writeFileSync(path.join(dir, 'LICENSE-canonical.txt'), out.canonicalCompanionText);
    }
    if (out.copyrightText !== null) {
      fs.writeFileSync(path.join(dir, 'COPYRIGHT'), out.copyrightText);
    }
  }
  for (const g of manifest.grammars) {
    const e = /** @type {LicenseIndexEntry} */ (entryByGrammar.get(g.name));
    let fileCell = '—';
    if (e.licenseSource === 'upstream' && e.upstreamFile) {
      const abs = path.join(sourcesDir, e.upstreamFile);
      fileCell = relPosix(outRoot, abs);
    } else if (e.licenseSource === 'canonical') {
      fileCell = '(canonical)';
    }
    const sourceCell = e.licenseMismatch
      ? e.canonicalCompanionFile
        ? 'upstream (mismatch; see LICENSE-canonical.txt)'
        : 'upstream (mismatch)'
      : e.licenseSource;
    mdRows.push(
      `| ${e.grammar} | ${e.class} | ${e.license ?? '—'} | ${fileCell} | ${sourceCell} |`,
    );
  }

  const counts = { core: 0, gpl: 0, exclude: 0 };
  let mismatchCount = 0;
  for (const e of entries) {
    counts[e.class] += 1;
    if (e.licenseMismatch) mismatchCount += 1;
  }
  const body = [
    '# Grammar Licenses',
    '',
    'vviewer 分发的 tree-sitter grammar 许可证汇总（策略单源：`tools/grammar-builder/grammar-policy.json`；',
    '`class`：`core` = 主分发，`gpl` = copyleft 独立可选包，`exclude` = 不分发）。各 grammar 的许可全文见',
    '`server/grammar-licenses/<grammar>/LICENSE`（上游 LICENSE/COPYING 原文；源树或上游文件缺失时回退',
    'canonical 标准文本，并在下表 license source 列与 `server/grammar-licenses/index.json` 中记录）。',
    '`licenseMismatch=true` 的 grammar 另附 `LICENSE-canonical.txt`（policy 对应 SPDX canonical 全文）；',
    'canonical 标准模板（MIT/ISC/MIT-0/BSD）保留版权占位行 `<year> <copyright holders>`，不臆造版权人：',
    'index.json 以 canonicalCopyrightPlaceholder / upstreamCopyright / declaredAuthor / upstreamSource 留痕，',
    '`COPYRIGHT` 文件汇总可得版权行与上游 URL/commit（上游源树/package.json 可得时）。',
    '机器可读字段（notes / licenseMismatch / canonicalTemplateFile / canonicalCompanionFile / copyrightFile）见 index.json。',
    `覆盖 ${entries.length} 个 grammar（core ${counts.core} / gpl ${counts.gpl} / exclude ${counts.exclude}；licenseMismatch ${mismatchCount}）。`,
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
  let mismatch = 0;
  for (const e of result.index.grammars) {
    if (e.class === 'core' || e.class === 'gpl' || e.class === 'exclude') counts[e.class] += 1;
    if (e.licenseSource === 'canonical') canonical += 1;
    if (e.licenseMismatch) mismatch += 1;
  }
  console.log(
    `[gen-licenses] ${result.index.grammars.length} entries（core=${counts.core}, gpl=${counts.gpl}, exclude=${counts.exclude}；canonical 回退 ${canonical}；licenseMismatch ${mismatch}）` +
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
