#!/usr/bin/env node
// check-release-gates.mjs — 发布产物硬门（spec 2026-12-24 §8 / Task 17 评审修复）。
//
// 把 §8 体积/许可/资产硬门落到发布链强制点（release job 上传前 + desktop/publish/grammar
// 各产物 job 早失败）：
//   - 体积（≤ MiB）：server 主二进制 80 / grammar 库 300 / offline server tar 600 /
//     desktop online 安装包 150 每文件 / desktop offline 600 每文件 / GPL 包 50 /
//     vsix online 50 / offline 500 / web-dist online 40 / offline 500
//   - 单产物 licenses/LICENSES 目录 ≤ 10 MiB（含 offline server / desktop 资源 /
//     source packages / grammar packages / rust-licenses）
//   - 资产矩阵（plan-release-assets 同源）：Release 目录必备资产齐全、无旧
//     grammar-wasm.tar.zst；--allow-missing-online-vsix 用于 NPM_SCOPE 未配置
//     （publish-npm 跳过 / online vsix fail-fast）时仍创建 Release
//   - offline server 包目录结构：vviewer + 规范名 grammar 库 + web-dist/ + LICENSES/rust + README
//   - 归档内容断言（spec 2026-12-30 §5.4）：releaseDir 内存在对应归档时解 tar.zst / zip
//     成员，断言必需/禁止成员与 manifest 归类（核心/ GPL / rust 许可），解析失败记 problem
//
// 纯函数 `checkReleaseGates(options)`（异步：归档流式解析）+ CLI；测试用 fixture 临时目录
// + limits 覆写。
//
// 用法：
//   node tools/release-assets/check-release-gates.mjs --version <ver> --release-dir <dir> \
//     [--desktop-dir <dir>] [--offline-stage <dir>] [--license-dir <dir>]... [--gpl-dir <dir>] \
//     [--server-binary <file>] [--grammar-lib <file>] [--allow-missing-online-vsix]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectTarZst, inspectZip } from './archive-members.mjs';
import { planReleaseAssets, RELEASE_SIZE_GATES_MIB } from './plan-release-assets.mjs';

export const RELEASE_HARD_LIMITS_MIB = RELEASE_SIZE_GATES_MIB;

export const RELEASE_HARD_LIMITS_BYTES = Object.freeze(
  Object.fromEntries(
    Object.entries(RELEASE_HARD_LIMITS_MIB).map(([k, mib]) => [k, mib * 1024 * 1024])
  )
);

const INSTALLER_RE = /^VViewer_.*\.(deb|AppImage|dmg|exe)$/;
const LEGACY_ASSET = 'grammar-wasm.tar.zst';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_GRAMMAR_POLICY_PATH = path.resolve(
  HERE,
  '..',
  'grammar-builder',
  'grammar-policy.json'
);

/** 递归列普通文件（符号链接按目标文件计） */
export function listFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      const p = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) out.push({ file: p, bytes: fs.statSync(p).size });
      else if (e.isSymbolicLink()) {
        try {
          const st = fs.statSync(p);
          if (st.isDirectory()) stack.push(p);
          else if (st.isFile()) out.push({ file: p, bytes: st.size });
        } catch {
          /* 断链不计 */
        }
      }
    }
  }
  return out;
}

/** 目录总字节（缺失返回 null） */
export function dirSize(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  return listFiles(dir).reduce((s, f) => s + f.bytes, 0);
}

function mibLabel(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)}MiB`;
}

function checkFileLimit(file, limitBytes, label, specMib, problems, measured) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    // fail-closed：待检文件缺失即报问题（显式 --server-binary/--grammar-lib 路径错误或
    // Release 资产缺失不得静默跳过体积门）
    problems.push(`体积硬门文件缺失：${label}（${file}；spec §8 ≤${specMib}MiB）`);
    return;
  }
  const bytes = fs.statSync(file).size;
  measured[label] = bytes;
  if (bytes > limitBytes) {
    problems.push(
      `体积硬门超限（spec §8 ≤${specMib}MiB）：${label} ${mibLabel(bytes)} > ${mibLabel(limitBytes)}`
    );
  }
}

function checkLicenseDir(dir, limits, problems, measured, { optional = false } = {}) {
  const suffix = `spec §8 ≤${RELEASE_HARD_LIMITS_MIB.licenseDir}MiB`;
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    if (!optional) problems.push(`licenses 目录缺失：${dir}（${suffix}）`);
    return;
  }
  const files = listFiles(dir);
  if (files.length === 0) {
    problems.push(`licenses 目录为空：${dir}（${suffix}）`);
    return;
  }
  const bytes = files.reduce((s, f) => s + f.bytes, 0);
  measured[`licenses:${dir}`] = bytes;
  if (bytes > limits.licenseDir) {
    problems.push(
      `许可目录硬门超限（${suffix}）：${dir} ${mibLabel(bytes)} > ${mibLabel(limits.licenseDir)}`
    );
  }
}

/** 必备文件/目录存在且非空（缺失 / 类型不符 / 空均 fail-closed） */
function checkNonEmptyEntry(baseDir, rel, label, expectDir, problems) {
  const p = path.join(baseDir, rel);
  if (!fs.existsSync(p)) {
    problems.push(`${label}缺 ${rel}：${p}`);
    return;
  }
  const st = fs.statSync(p);
  if (expectDir) {
    if (!st.isDirectory()) {
      problems.push(`${label}的 ${rel} 非目录：${p}`);
      return;
    }
    if (listFiles(p).length === 0) problems.push(`${label}的 ${rel} 为空：${p}`);
  } else {
    if (!st.isFile()) {
      problems.push(`${label}的 ${rel} 非文件：${p}`);
      return;
    }
    if (st.size === 0) problems.push(`${label}的 ${rel} 为空：${p}`);
  }
}

// ---------------------------------------------------------------------------
// 归档内容断言（spec 2026-12-30 §5.4）
// ---------------------------------------------------------------------------

/** 把通配符 `*`（可跨 `/`）编译为整串匹配正则（如 grammars 下 wasm / queries 下 scm 规则）。 */
function globMatcher(pattern) {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
    .join('.+');
  const re = new RegExp(`^${source}$`);
  return (member) => re.test(member);
}

function loadGrammarPolicy(policyPath, problems) {
  let raw;
  try {
    raw = fs.readFileSync(policyPath, 'utf8');
  } catch (err) {
    problems.push(
      `归档断言 grammar-policy 读取失败：${policyPath}（${err instanceof Error ? err.message : String(err)}）`
    );
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    problems.push(
      `归档断言 grammar-policy JSON 非法：${policyPath}（${err instanceof Error ? err.message : String(err)}）`
    );
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.policies)) {
    problems.push(`归档断言 grammar-policy 结构非法（缺 policies 数组）：${policyPath}`);
    return null;
  }
  const core = new Set();
  const gpl = new Set();
  for (const entry of parsed.policies) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.grammar !== 'string' ||
      typeof entry.class !== 'string'
    ) {
      problems.push(`归档断言 grammar-policy 条目非法：${policyPath}`);
      return null;
    }
    if (entry.class === 'core') core.add(entry.grammar);
    else if (entry.class === 'gpl') gpl.add(entry.grammar);
  }
  return { core, gpl };
}

function readJsonMember({ rule, members, contents, manifestPath, problems }) {
  if (!members.has(manifestPath)) return undefined; // 缺必需成员已单独报
  if (!Object.prototype.hasOwnProperty.call(contents, manifestPath)) {
    problems.push(`归档 ${rule.name} 的 ${manifestPath} 内容不可读`);
    return undefined;
  }
  try {
    return JSON.parse(contents[manifestPath]);
  } catch (err) {
    problems.push(
      `归档 ${rule.name} 的 ${manifestPath} JSON 非法：${err instanceof Error ? err.message : String(err)}`
    );
    return undefined;
  }
}

function checkGrammarManifest({ rule, members, contents, policy, problems }) {
  if (!policy) return;
  const manifestPath = rule.manifest.path;
  const parsed = readJsonMember({ rule, members, contents, manifestPath, problems });
  if (parsed === undefined) return;
  const grammars = parsed?.grammars;
  if (!grammars || typeof grammars !== 'object' || Array.isArray(grammars)) {
    problems.push(`归档 ${rule.name} 的 ${manifestPath} 缺少 grammars 对象`);
    return;
  }
  const keys = Object.keys(grammars);
  if (keys.length === 0) {
    problems.push(`归档 ${rule.name} 的 ${manifestPath} 无语言条目`);
    return;
  }
  if (rule.manifest.check === 'core-subset') {
    const bad = keys.filter((k) => !policy.core.has(k)).sort();
    if (bad.length > 0) {
      problems.push(
        `归档 ${rule.name} 的 ${manifestPath} 含非 core 语言（${bad.length}）：${bad.join(', ')}`
      );
    }
    return;
  }
  if (rule.manifest.check === 'gpl-exact') {
    const keySet = new Set(keys);
    const missing = [...policy.gpl].filter((k) => !keySet.has(k)).sort();
    const extra = keys.filter((k) => !policy.gpl.has(k)).sort();
    if (missing.length > 0 || extra.length > 0) {
      problems.push(
        `归档 ${rule.name} 的 ${manifestPath} 语言集合与 policy class=gpl 不一致（缺：${
          missing.join(', ') || '无'
        }；多：${extra.join(', ') || '无'}）`
      );
    }
  }
}

function checkRustLicenseManifest({ rule, members, contents, problems }) {
  const manifestPath = 'manifest.json';
  const parsed = readJsonMember({ rule, members, contents, manifestPath, problems });
  if (parsed === undefined) return;
  const entries = parsed?.rust;
  if (!Array.isArray(entries) || entries.length === 0) {
    problems.push(`归档 ${rule.name} 的 ${manifestPath} rust 段为空或缺失`);
    return;
  }
  const missing = [];
  for (const entry of entries) {
    const name = typeof entry?.name === 'string' ? entry.name : '';
    const files = Array.isArray(entry?.files) ? entry.files : [];
    if (name.length === 0 || files.length === 0) {
      problems.push(`归档 ${rule.name} 的 ${manifestPath} 含非法 rust 条目（缺 name 或 files）`);
      continue;
    }
    for (const f of files) {
      if (typeof f !== 'string' || f.length === 0) {
        problems.push(`归档 ${rule.name} 的 ${manifestPath} 条目 ${name} 含非法文件名`);
        continue;
      }
      const member = `rust/${name}/${f}`;
      if (!members.has(member)) missing.push(member);
    }
  }
  if (missing.length > 0) {
    problems.push(`归档 ${rule.name} 的 manifest.json 指向缺失成员：${missing.join(', ')}`);
  }
}

function releaseArchiveRules(version) {
  return [
    {
      name: 'grammar-wasm-core.tar.zst',
      kind: 'tar',
      required: [
        'grammars/manifest.json',
        'LICENSES/README.md',
        'GRAMMAR_LICENSES.md',
        'THIRD_PARTY_NOTICES.md',
        'MPL-2.0.txt',
        'LICENSE-README.md'
      ],
      patterns: ['grammars/*.wasm', 'queries/*/*.scm', 'LICENSES/*/LICENSE'],
      manifest: { path: 'grammars/manifest.json', check: 'core-subset' }
    },
    {
      name: `vviewer-grammars-gpl-${version}.tar.zst`,
      kind: 'tar',
      required: [
        'grammars/manifest.json',
        'LICENSES/README.md',
        'SOURCE-MANIFEST.json',
        'THIRD_PARTY_NOTICES.md',
        'MPL-2.0.txt',
        'LICENSE-README.md'
      ],
      patterns: ['grammars/*.wasm', 'queries/*/*.scm', 'LICENSES/*/LICENSE'],
      manifest: { path: 'grammars/manifest.json', check: 'gpl-exact' }
    },
    {
      name: `vviewer-grammars-gpl-source-${version}.tar.zst`,
      kind: 'tar',
      required: [
        'SOURCE-MANIFEST.json',
        'LICENSES/README.md',
        'SOURCE/package.json',
        'SOURCE/MPL-2.0.txt',
        'SOURCE/LICENSE-README.md',
        'SOURCE/tools/grammar-builder/build.mjs',
        'SOURCE/tools/grammar-builder/gen-sources.mjs',
        'SOURCE/tools/grammar-builder/gen-licenses.mjs',
        'SOURCE/tools/grammar-builder/grammar-policy.json',
        'SOURCE/tools/grammar-builder/canonical-license-map.mjs'
      ],
      patterns: ['LICENSES/*/LICENSE', 'SOURCE/queries/*']
    },
    {
      name: `vviewer-gpl-renderers-${version}.tar.zst`,
      kind: 'tar',
      required: ['manifest.json', 'THIRD_PARTY_NOTICES.md', 'SOURCE-MANIFEST.json'],
      patterns: ['dist/*', 'assets/viewer/*', 'LICENSES/*']
    },
    {
      name: `vviewer-gpl-renderers-source-${version}.tar.zst`,
      kind: 'tar',
      required: ['SOURCE-MANIFEST.json'],
      patterns: ['SOURCE/*', 'LICENSES/*']
    },
    {
      name: `vviewer-rust-licenses-${version}.tar.zst`,
      kind: 'tar',
      required: ['manifest.json', 'README.md'],
      patterns: ['rust/*'],
      rustManifest: true
    },
    {
      name: 'vviewer-offline-linux-x86_64.tar.zst',
      kind: 'tar',
      required: [
        'vviewer',
        'libvviewer-grammars.so',
        'README.md',
        'web-dist/index.html',
        'web-dist/grammars/manifest.json',
        'web-dist/licenses/manifest.json',
        'LICENSES/manifest.json'
      ],
      patterns: ['LICENSES/rust/*', 'web-dist/engines/*', 'web-dist/foreign-assets/*']
    },
    {
      name: 'vviewer-web-dist.zip',
      kind: 'zip',
      required: [
        'index.html',
        'licenses/manifest.json',
        'licenses/THIRD_PARTY_NOTICES.md',
        'licenses/helix/MPL-2.0.txt'
      ],
      patterns: ['licenses/js/*'],
      forbiddenPrefixes: ['grammars/', 'queries/', 'foreign-assets/', 'engines/']
    },
    {
      name: 'vviewer-web-dist-offline.zip',
      kind: 'zip',
      required: ['index.html', 'grammars/manifest.json', 'licenses/manifest.json'],
      patterns: ['queries/*/*.scm', 'foreign-assets/*', 'engines/*', 'licenses/grammars/*']
    },
    {
      name: `vviewer-vscode-${version}.vsix`,
      kind: 'zip',
      stripPrefix: 'extension/',
      required: ['package.json', 'extension.js', 'licenses/manifest.json'],
      patterns: ['webview/*'],
      forbiddenPrefixes: [
        'webview/assets/grammars/',
        'webview/assets/queries/',
        'webview/assets/foreign/',
        'webview/assets/engines/'
      ]
    },
    {
      name: `vviewer-vscode-offline-${version}.vsix`,
      kind: 'zip',
      stripPrefix: 'extension/',
      required: [
        'package.json',
        'extension.js',
        'licenses/manifest.json',
        'webview/assets/grammars/manifest.json'
      ],
      patterns: [
        'webview/*',
        'webview/assets/queries/*',
        'webview/assets/foreign/*',
        'webview/assets/engines/*'
      ]
    }
  ];
}

/** 逻辑成员名 → 原始归档成员名（stripPrefix 规则剥前缀后匹配，读取内容需带前缀）。 */
function rawArchiveMemberName(rule, memberName) {
  if (!rule.stripPrefix || memberName.startsWith(rule.stripPrefix)) return memberName;
  return `${rule.stripPrefix}${memberName}`;
}

export async function checkArchiveRule({ rule, file, policy, problems, measured }) {
  const readMembers = [];
  if (rule.manifest) readMembers.push(rawArchiveMemberName(rule, rule.manifest.path));
  if (rule.rustManifest) readMembers.push(rawArchiveMemberName(rule, 'manifest.json'));
  let inspected;
  try {
    inspected =
      rule.kind === 'zip'
        ? await inspectZip(file, { readMembers })
        : await inspectTarZst(file, { readMembers });
  } catch (err) {
    problems.push(
      `归档解析失败（${rule.name}）：${err instanceof Error ? err.message : String(err)}`
    );
    return;
  }
  const rawMembers = inspected.members;
  // vsix 真实 vsce 产物根部除 extension/... 外还有 OPC 元数据成员（[Content_Types].xml、
  // extension.vsixmanifest 等）——按成员逐条剥一层 extension/ 前缀，非前缀成员原样保留。
  // contents 键（inspect 返回原始成员名）按同一规则归一，保证后续 manifest 查找一致。
  const stripMember = (name) =>
    rule.stripPrefix && name.startsWith(rule.stripPrefix)
      ? name.slice(rule.stripPrefix.length)
      : name;
  const members = rule.stripPrefix ? rawMembers.map(stripMember) : rawMembers;
  const contents = rule.stripPrefix
    ? Object.fromEntries(
        Object.entries(inspected.contents).map(([name, value]) => [stripMember(name), value])
      )
    : inspected.contents;
  measured[`archive:${rule.name}`] = rawMembers.length;
  const memberSet = new Set(members);
  for (const req of rule.required ?? []) {
    if (!memberSet.has(req)) {
      problems.push(`归档 ${rule.name} 缺必需成员：${req}`);
    }
  }
  for (const pattern of rule.patterns ?? []) {
    if (!members.some(globMatcher(pattern))) {
      problems.push(`归档 ${rule.name} 缺必需成员（无匹配 ${pattern}）`);
    }
  }
  for (const prefix of rule.forbiddenPrefixes ?? []) {
    const hits = members.filter((m) => m.startsWith(prefix));
    if (hits.length > 0) {
      const listed = hits.slice(0, 5).join(', ');
      const suffix = hits.length > 5 ? ` 等 ${hits.length} 个` : '';
      problems.push(`归档 ${rule.name} 含禁止成员（${prefix}）：${listed}${suffix}`);
    }
  }
  if (rule.manifest) {
    checkGrammarManifest({
      rule,
      members: memberSet,
      contents,
      policy,
      problems
    });
  }
  if (rule.rustManifest) {
    checkRustLicenseManifest({
      rule,
      members: memberSet,
      contents,
      problems
    });
  }
}

/**
 * 发布硬门总检（纯函数；文件系统读取 + 可注入 limits / policyPath；归档断言为异步）。
 * @param {{
 *   version?: string,
 *   releaseDir?: string,
 *   desktopDir?: string,
 *   offlineStageDir?: string,
 *   licenseDirs?: string[],
 *   gplDir?: string,
 *   gplRenderersDir?: string,
 *   gplRenderersSourceDir?: string,
 *   serverBinaryFile?: string,
 *   grammarLibFile?: string,
 *   allowMissingOnlineVsix?: boolean,
 *   policyPath?: string,
 *   limits?: Record<string, number>
 * }} [options]
 * @returns {Promise<{ problems: string[], warnings: string[], measured: Record<string, number | string> }>}
 */
export async function checkReleaseGates(options = {}) {
  const limits = { ...RELEASE_HARD_LIMITS_BYTES, ...(options.limits ?? {}) };
  const problems = [];
  const warnings = [];
  /** @type {Record<string, number | string>} */
  const measured = {};
  const {
    version,
    releaseDir,
    desktopDir,
    offlineStageDir,
    licenseDirs = [],
    gplDir,
    gplRenderersDir,
    gplRenderersSourceDir,
    serverBinaryFile,
    grammarLibFile,
    allowMissingOnlineVsix = false,
    policyPath
  } = options;

  if (serverBinaryFile !== undefined) {
    checkFileLimit(
      serverBinaryFile,
      limits.serverBinary,
      serverBinaryFile,
      RELEASE_HARD_LIMITS_MIB.serverBinary,
      problems,
      measured
    );
  }
  if (grammarLibFile !== undefined) {
    checkFileLimit(
      grammarLibFile,
      limits.grammarLib,
      grammarLibFile,
      RELEASE_HARD_LIMITS_MIB.grammarLib,
      problems,
      measured
    );
  }

  if (releaseDir !== undefined) {
    if (!fs.existsSync(releaseDir) || !fs.statSync(releaseDir).isDirectory()) {
      problems.push(`release 资产目录缺失：${releaseDir}`);
    } else {
      if (version) {
        const plan = planReleaseAssets({ version });
        for (const asset of plan.assets) {
          const optionalOnlineVsix =
            allowMissingOnlineVsix && asset.name === `vviewer-vscode-${version}.vsix`;
          if (!fs.existsSync(path.join(releaseDir, asset.name))) {
            if (optionalOnlineVsix) {
              warnings.push(`缺 online vsix（NPM_SCOPE 未配置分支放行）：${asset.name}`);
            } else {
              problems.push(`Release 资产清单缺：${asset.name}`);
            }
          }
        }
        if (fs.existsSync(path.join(releaseDir, LEGACY_ASSET))) {
          problems.push(`旧资产不得再产出：${LEGACY_ASSET}（§5.2 已替代为 grammar-wasm-core.tar.zst）`);
        }
        // 归档内容断言：仅对在场归档执行（缺件已由上方资产矩阵报；optional online vsix 缺失跳过）
        const existingArchives = [];
        for (const rule of releaseArchiveRules(version)) {
          const file = path.join(releaseDir, rule.name);
          try {
            if (fs.existsSync(file) && fs.statSync(file).isFile()) {
              existingArchives.push({ rule, file });
            }
          } catch (err) {
            problems.push(
              `归档状态检查失败（${rule.name}）：${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        if (existingArchives.length > 0) {
          const needsPolicy = existingArchives.some(({ rule }) => rule.manifest);
          const policy = needsPolicy
            ? loadGrammarPolicy(policyPath ?? DEFAULT_GRAMMAR_POLICY_PATH, problems)
            : null;
          for (const { rule, file } of existingArchives) {
            await checkArchiveRule({ rule, file, policy, problems, measured });
          }
        }
      }
      checkFileLimit(
        path.join(releaseDir, 'vviewer-linux-x86_64'),
        limits.serverBinary,
        'vviewer-linux-x86_64',
        RELEASE_HARD_LIMITS_MIB.serverBinary,
        problems,
        measured
      );
      checkFileLimit(
        path.join(releaseDir, 'libvviewer-grammars-linux-x86_64.so'),
        limits.grammarLib,
        'libvviewer-grammars-linux-x86_64.so',
        RELEASE_HARD_LIMITS_MIB.grammarLib,
        problems,
        measured
      );
      checkFileLimit(
        path.join(releaseDir, 'vviewer-offline-linux-x86_64.tar.zst'),
        limits.offlineServerTar,
        'vviewer-offline-linux-x86_64.tar.zst',
        RELEASE_HARD_LIMITS_MIB.offlineServerTar,
        problems,
        measured
      );
      // web-dist / vsix 体积门上传前复核（§8：online web 40 / offline 500 /
      // online vsix 50 / offline vsix 500；缺失由上方资产矩阵报，不重复报）
      const webVscodeLimits = [
        ['vviewer-web-dist.zip', limits.webOnline, RELEASE_HARD_LIMITS_MIB.webOnline],
        ['vviewer-web-dist-offline.zip', limits.webOffline, RELEASE_HARD_LIMITS_MIB.webOffline],
        ...(version
          ? [
              [`vviewer-vscode-${version}.vsix`, limits.vscodeOnline, RELEASE_HARD_LIMITS_MIB.vscodeOnline],
              [`vviewer-vscode-offline-${version}.vsix`, limits.vscodeOffline, RELEASE_HARD_LIMITS_MIB.vscodeOffline]
            ]
          : [])
      ];
      for (const [name, limit, specMib] of webVscodeLimits) {
        const file = path.join(releaseDir, name);
        if (fs.existsSync(file)) checkFileLimit(file, limit, name, specMib, problems, measured);
      }
      for (const f of fs.readdirSync(releaseDir)) {
        // 只匹配 GPL 可选包本体（vviewer-grammars-gpl-<ver>.tar.zst）；
        // gpl-source 源码 tar 不套用 ≤50MiB 包门
        if (/^vviewer-grammars-gpl-(?!source-).*\.tar\.zst$/.test(f)) {
          checkFileLimit(
            path.join(releaseDir, f),
            limits.gplPackage,
            f,
            RELEASE_HARD_LIMITS_MIB.gplPackage,
            problems,
            measured
          );
        }
        // GPL 可选 CAD/3D 渲染器运行态 tar ≤60MiB；source tar 同样不套包门
        if (/^vviewer-gpl-renderers-(?!source-).*\.tar\.zst$/.test(f)) {
          checkFileLimit(
            path.join(releaseDir, f),
            limits.gplRenderersPackage,
            f,
            RELEASE_HARD_LIMITS_MIB.gplRenderersPackage,
            problems,
            measured
          );
        }
      }
    }
  }

  if (desktopDir !== undefined) {
    if (!fs.existsSync(desktopDir) || !fs.statSync(desktopDir).isDirectory()) {
      problems.push(`desktop 资产目录缺失：${desktopDir}`);
    } else {
      let count = 0;
      for (const f of fs.readdirSync(desktopDir)) {
        if (!INSTALLER_RE.test(f)) continue;
        count += 1;
        const offline = f.includes('_offline_');
        const limit = offline ? limits.desktopOffline : limits.desktopOnline;
        const specMib = offline
          ? RELEASE_HARD_LIMITS_MIB.desktopOffline
          : RELEASE_HARD_LIMITS_MIB.desktopOnline;
        checkFileLimit(path.join(desktopDir, f), limit, `desktop:${f}`, specMib, problems, measured);
      }
      if (count === 0) problems.push(`desktop 资产目录未发现安装包：${desktopDir}`);
    }
  }

  if (offlineStageDir !== undefined) {
    if (!fs.existsSync(offlineStageDir) || !fs.statSync(offlineStageDir).isDirectory()) {
      problems.push(`offline server staging 目录缺失：${offlineStageDir}`);
    } else {
      for (const [rel, label] of [
        ['vviewer', 'vviewer 主二进制'],
        ['libvviewer-grammars.so', '规范名 grammar 动态库 libvviewer-grammars.so'],
        ['web-dist', 'web-dist/ 目录'],
        ['LICENSES/rust', 'LICENSES/rust（Rust crate 许可全文）'],
        ['README.md', 'README.md']
      ]) {
        const p = path.join(offlineStageDir, rel);
        if (!fs.existsSync(p)) {
          problems.push(`offline server 包缺 ${label}：${p}`);
        } else if (label.endsWith('目录')) {
          if (!fs.statSync(p).isDirectory()) problems.push(`offline server 包 ${rel} 非目录：${p}`);
        }
      }
    }
  }

  for (const dir of licenseDirs ?? []) {
    checkLicenseDir(dir, limits, problems, measured);
  }

  if (gplDir !== undefined) {
    if (!fs.existsSync(gplDir) || !fs.statSync(gplDir).isDirectory()) {
      problems.push(`GPL 包目录缺失：${gplDir}`);
    } else {
      const bytes = dirSize(gplDir);
      measured['gplDir'] = bytes;
      if (bytes > limits.gplPackage) {
        problems.push(
          `GPL 单包体积硬门超限（spec §8 ≤${RELEASE_HARD_LIMITS_MIB.gplPackage}MiB，含源码）：${gplDir} ${mibLabel(bytes)} > ${mibLabel(limits.gplPackage)}`
        );
      }
      checkLicenseDir(path.join(gplDir, 'LICENSES'), limits, problems, measured);
    }
  }

  if (gplRenderersDir !== undefined) {
    if (!fs.existsSync(gplRenderersDir) || !fs.statSync(gplRenderersDir).isDirectory()) {
      problems.push(`GPL 渲染器包目录缺失：${gplRenderersDir}`);
    } else {
      const bytes = dirSize(gplRenderersDir);
      measured['gplRenderersDir'] = bytes;
      if (bytes > limits.gplRenderersNpm) {
        problems.push(
          `GPL 渲染器 npm 包体积硬门超限（spec §8 ≤${RELEASE_HARD_LIMITS_MIB.gplRenderersNpm}MiB，含源码）：${gplRenderersDir} ${mibLabel(bytes)} > ${mibLabel(limits.gplRenderersNpm)}`
        );
      }
      for (const rel of ['manifest.json', 'SOURCE-MANIFEST.json', 'THIRD_PARTY_NOTICES.md']) {
        checkNonEmptyEntry(gplRenderersDir, rel, 'GPL 渲染器包', false, problems);
      }
      // GPLv3 §6(d) 同包履行：npm 包内必须同时带运行态 dist/ 与 assets/viewer/、以及对应源码 SOURCE/
      for (const rel of ['dist', 'assets/viewer', 'SOURCE']) {
        checkNonEmptyEntry(gplRenderersDir, rel, 'GPL 渲染器包', true, problems);
      }
      checkLicenseDir(path.join(gplRenderersDir, 'LICENSES'), limits, problems, measured);
    }
  }

  if (gplRenderersSourceDir !== undefined) {
    if (!fs.existsSync(gplRenderersSourceDir) || !fs.statSync(gplRenderersSourceDir).isDirectory()) {
      problems.push(`GPL 渲染器源码包目录缺失：${gplRenderersSourceDir}`);
    } else {
      const bytes = dirSize(gplRenderersSourceDir);
      measured['gplRenderersSourceDir'] = bytes;
      if (bytes > limits.gplRenderersSource) {
        problems.push(
          `GPL 渲染器源码包体积硬门超限（spec §8 ≤${RELEASE_HARD_LIMITS_MIB.gplRenderersSource}MiB）：${gplRenderersSourceDir} ${mibLabel(bytes)} > ${mibLabel(limits.gplRenderersSource)}`
        );
      }
      checkNonEmptyEntry(gplRenderersSourceDir, 'SOURCE', 'GPL 渲染器源码包', true, problems);
      checkNonEmptyEntry(gplRenderersSourceDir, 'SOURCE-MANIFEST.json', 'GPL 渲染器源码包', false, problems);
      checkLicenseDir(path.join(gplRenderersSourceDir, 'LICENSES'), limits, problems, measured);
    }
  }

  return { problems, warnings, measured };
}

/** 解析 CLI 参数 */
export function parseCheckReleaseGatesArgs(argv = []) {
  const opts = {
    version: null,
    releaseDir: null,
    desktopDir: null,
    offlineStageDir: null,
    licenseDirs: [],
    gplDir: null,
    gplRenderersDir: null,
    gplRenderersSourceDir: null,
    serverBinaryFile: null,
    grammarLibFile: null,
    allowMissingOnlineVsix: false,
    help: false
  };
  const valueFlags = {
    '--version': 'version',
    '--release-dir': 'releaseDir',
    '--desktop-dir': 'desktopDir',
    '--offline-stage': 'offlineStageDir',
    '--gpl-dir': 'gplDir',
    '--gpl-renderers-dir': 'gplRenderersDir',
    '--gpl-renderers-source-dir': 'gplRenderersSourceDir',
    '--server-binary': 'serverBinaryFile',
    '--grammar-lib': 'grammarLibFile'
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--allow-missing-online-vsix') {
      opts.allowMissingOnlineVsix = true;
      continue;
    }
    if (arg === '--license-dir' || arg in valueFlags) {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`check-release-gates: 缺少参数值：${arg}`);
      i += 1;
      if (arg === '--license-dir') opts.licenseDirs.push(value);
      else opts[valueFlags[arg]] = value;
      continue;
    }
    if (arg.startsWith('--license-dir=')) {
      opts.licenseDirs.push(arg.slice('--license-dir='.length));
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx > 0 && arg.slice(0, eqIdx) in valueFlags) {
      opts[valueFlags[arg.slice(0, eqIdx)]] = arg.slice(eqIdx + 1);
      continue;
    }
    throw new Error(`check-release-gates: 未知参数：${arg}`);
  }
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseCheckReleaseGatesArgs(argv);
  if (opts.help) {
    console.log(
      '用法：node tools/release-assets/check-release-gates.mjs [--version <ver>] [--release-dir <dir>] ' +
        '[--desktop-dir <dir>] [--offline-stage <dir>] [--license-dir <dir>]... [--gpl-dir <dir>] ' +
        '[--gpl-renderers-dir <dir>] [--gpl-renderers-source-dir <dir>] ' +
        '[--server-binary <file>] [--grammar-lib <file>] [--allow-missing-online-vsix]'
    );
    return null;
  }
  const result = await checkReleaseGates({
    ...(opts.version ? { version: opts.version } : {}),
    ...(opts.releaseDir ? { releaseDir: opts.releaseDir } : {}),
    ...(opts.desktopDir ? { desktopDir: opts.desktopDir } : {}),
    ...(opts.offlineStageDir ? { offlineStageDir: opts.offlineStageDir } : {}),
    ...(opts.gplDir ? { gplDir: opts.gplDir } : {}),
    ...(opts.gplRenderersDir ? { gplRenderersDir: opts.gplRenderersDir } : {}),
    ...(opts.gplRenderersSourceDir ? { gplRenderersSourceDir: opts.gplRenderersSourceDir } : {}),
    ...(opts.serverBinaryFile ? { serverBinaryFile: opts.serverBinaryFile } : {}),
    ...(opts.grammarLibFile ? { grammarLibFile: opts.grammarLibFile } : {}),
    licenseDirs: opts.licenseDirs,
    allowMissingOnlineVsix: opts.allowMissingOnlineVsix
  });
  for (const w of result.warnings) console.log(`[release-gates] 警告：${w}`);
  if (result.problems.length > 0) {
    console.error('[release-gates] 发布硬门不通过：');
    for (const p of result.problems) console.error(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`[release-gates] 发布硬门通过（${Object.keys(result.measured).length} 项实测）`);
    for (const [k, v] of Object.entries(result.measured)) {
      if (k.startsWith('archive:')) console.log(`  ${k}: ${v} 个成员`);
      else if (typeof v === 'number') console.log(`  ${k}: ${v} bytes`);
      else console.log(`  ${k}: ${v}`);
    }
  }
  return result;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
