// vite.variantAssets.mjs — web 发布双变体（online/offline）构建期资产规划与落盘（Task 15）。
//
// 仅 Node 侧使用（vite.config.ts + 单测）；不进浏览器包。设计纪律：
// - online：不落 grammars/queries/foreign-assets/engines；licenses/ 含项目 LICENSE、
//   THIRD_PARTY_NOTICES.md、JS 运行时依赖闭包（tools/license-bundle）、helix MPL 全文/README。
// - offline：grammars/ 仅 policy class=core wasm（过滤 manifest）+ queries/ 排除 non-core
//   语言与映射别名目录；licenses/ 追加 core grammar 许可（server/grammar-licenses）、
//   offline-assets 的 foreign/engines 许可；build 根另拷 foreign-assets/ 与 engines/（7 引擎，
//   不含 EPL-2.0 bytefield-svg）。
// - 未设 VV_WEB_VARIANT（default）：保持既有 dev/e2e 行为（static 原样），仅追加生成 licenses/。
// - 缺任何源即 fail-fast 并附可执行修复命令（与 Task 13 VSCode 采集同口径；全量 grammar
//   命令不含 --lite）；许可目录超过 §8 的 10MiB 上限即抛错。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectJsLicenseEntries,
  writeLicenseBundle
} from '../../tools/license-bundle/license-bundle.mjs';
import { OFFLINE_CDN_ENGINE_IDS } from '../../packages/vviewer-render-diagram/src/markdown/offlineEngines.ts';
import { OFFLINE_NO_WASM_CORE_GAPS } from '../../tools/grammar-builder/offline-core-gaps.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const WEB_REPO_ROOT = path.resolve(HERE, '../..');

/** 全量 grammar 构建修复命令（offline/缺件修复唯一口径；不含 --lite） */
export const FULL_GRAMMAR_BUILD_COMMAND =
  'pnpm gen:sources && node tools/grammar-builder/build.mjs --fetch && node tools/grammar-builder/build.mjs --self-build --all';

export const FIX_COMMANDS = Object.freeze({
  grammars: FULL_GRAMMAR_BUILD_COMMAND,
  queries: FULL_GRAMMAR_BUILD_COMMAND,
  grammarPolicy: 'git checkout tools/grammar-builder/grammar-policy.json',
  grammarLicenses: 'node tools/grammar-builder/gen-licenses.mjs',
  offlineForeign:
    'node tools/offline-assets/fetch-foreign-assets.mjs --out tools/offline-assets/out',
  offlineEngines:
    'node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out',
  helixLicense:
    'git checkout packages/vviewer-highlight/assets/MPL-2.0.txt packages/vviewer-highlight/assets/LICENSE-README.md',
  notices: 'git checkout THIRD_PARTY_NOTICES.md',
  projectLicense: 'git checkout LICENSE'
});

/** 文档化的 core 无 wasm 缺口（单源 tools/grammar-builder/offline-core-gaps.mjs） */
export { OFFLINE_NO_WASM_CORE_GAPS };

/** 离线允许本地化的 7 个 CDN 图表引擎（单源 render-diagram OFFLINE_CDN_ENGINE_IDS；
 * bytefield-svg EPL-2.0 固定排除） */
export const OFFLINE_ENGINE_IDS = Object.freeze([...OFFLINE_CDN_ENGINE_IDS]);

/** §8 单产物许可全文目录上限：≤ 10MiB */
export const LICENSE_DIR_LIMIT_BYTES = 10 * 1024 * 1024;

/** helix MPL 许可文本（两版都随 licenses/） */
export const HELIX_LICENSE_FILES = Object.freeze([
  {
    srcRel: 'packages/vviewer-highlight/assets/MPL-2.0.txt',
    destRel: 'helix/MPL-2.0.txt'
  },
  {
    srcRel: 'packages/vviewer-highlight/assets/LICENSE-README.md',
    destRel: 'helix/LICENSE-README.md'
  }
]);

/** offline-assets 产物缺省目录（相对 repoRoot；env 可覆盖） */
export const OFFLINE_ASSET_DEFAULTS = Object.freeze({
  foreignAssets: 'tools/offline-assets/out/foreign-assets',
  engines: 'tools/offline-assets/out/engines',
  licenses: 'tools/offline-assets/out/licenses'
});

/** 变体静态目录组装时从 static/ 复制基础资产需排除的插件/变体归属项 */
export const VARIANT_STATIC_EXCLUDES = Object.freeze([
  'grammars',
  'queries',
  'foreign-assets',
  'engines',
  'licenses',
  'libarchive',
  'vv-sw-cleanup.js'
]);

const POLICY_CLASSES = new Set(['core', 'gpl', 'exclude']);

/**
 * 解析构建变体 env：空/未设 → ''（既有 dev/e2e 行为不变）；online/offline 透传；
 * 其余值 fail-fast（与 VV_BUILD_VARIANT 校验同款口径）。
 * @param {string | undefined} raw
 * @returns {'' | 'online' | 'offline'}
 */
export function parseWebVariant(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === '') return '';
  if (value === 'online' || value === 'offline') return value;
  throw new Error(`[web] VV_WEB_VARIANT 非法：${JSON.stringify(value)}（只允许 online/offline）`);
}

/**
 * 变体专用静态目录名（相对 apps/web；前缀 .svelte-kit-variant- 已被 .gitignore 覆盖）。
 * @param {'online' | 'offline'} variant
 */
export function variantStaticDirName(variant) {
  if (variant !== 'online' && variant !== 'offline') {
    throw new Error(`[web] 未知 web 变体：${String(variant)}`);
  }
  return `.svelte-kit-variant-static-${variant}`;
}

/** @param {number} bytes */
function formatBytes(bytes) {
  return `${(bytes / 1048576).toFixed(2)}MiB`;
}

/**
 * @typedef {{ grammar: string, class: string, [key: string]: unknown }} PolicyEntry
 * @typedef {{ schemaVersion: number, policies: PolicyEntry[] }} GrammarPolicy
 */

/**
 * @param {string} file
 * @param {string} what
 * @param {string} fix
 */
function assertFile(file, what, fix) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new Error(`[web] ${what}缺失：${file}\n修复命令：${fix}`);
  }
  if (!stat.isFile()) throw new Error(`[web] ${what}不是文件：${file}\n修复命令：${fix}`);
}

/**
 * @param {string} dir
 * @param {string} what
 * @param {string} fix
 */
function assertDir(dir, what, fix) {
  let stat;
  try {
    stat = fs.statSync(dir);
  } catch {
    throw new Error(`[web] ${what}缺失：${dir}\n修复命令：${fix}`);
  }
  if (!stat.isDirectory()) throw new Error(`[web] ${what}不是目录：${dir}\n修复命令：${fix}`);
}

/**
 * 递归列出目录内普通文件（跟随符号链接；相对路径 `/` 分隔，字典序）。
 * @param {string} rootDir
 * @returns {Array<{ rel: string, abs: string, bytes: number }>}
 */
export function listFilesRecursive(rootDir) {
  /** @type {Array<{ rel: string, abs: string, bytes: number }>} */
  const out = [];
  // 祖先 realpath 栈：跟随符号链接目录时拒绝环路（A→B→A 或自指），同级菱形共享不误报。
  /** @type {Set<string>} */
  const ancestors = new Set();
  const walk = (/** @type {string} */ dir, /** @type {string[]} */ relParts) => {
    const real = fs.realpathSync(dir);
    if (ancestors.has(real)) {
      throw new Error(`[web] 目录遍历检测到符号链接环路：${dir}（realpath ${real}）`);
    }
    ancestors.add(real);
    try {
      const entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        const rel = [...relParts, entry.name].join('/');
        if (entry.isDirectory()) {
          walk(abs, [...relParts, entry.name]);
          continue;
        }
        let stat;
        if (entry.isSymbolicLink()) {
          stat = fs.statSync(abs);
          if (stat.isDirectory()) {
            walk(abs, [...relParts, entry.name]);
            continue;
          }
        } else if (entry.isFile()) {
          stat = fs.statSync(abs);
        } else {
          throw new Error(`[web] 不支持的目录项类型：${abs}`);
        }
        out.push({ rel, abs, bytes: stat.size });
      }
    } finally {
      ancestors.delete(real);
    }
  };
  walk(rootDir, []);
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

/** 递归求目录内全部文件字节和（符号链接按目标计） @param {string} dir */
export function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  return listFilesRecursive(dir).reduce((sum, f) => sum + f.bytes, 0);
}

/** @param {string} src @param {string} dest */
function copyFileEnsureDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

/** @param {string} src @param {string} dest 优先硬链接（省时省盘），跨设备/不支持回退拷贝 */
function linkOrCopyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.linkSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

/** @param {string} srcDir @param {string} destDir */
function copyTree(srcDir, destDir) {
  for (const file of listFilesRecursive(srcDir)) {
    linkOrCopyFile(file.abs, path.join(destDir, ...file.rel.split('/')));
  }
}

/**
 * 读取 grammar 策略 JSON 并做形状/重复/class 校验（与 gen-licenses 同口径）。
 * @param {string} policyPath
 * @returns {GrammarPolicy}
 */
export function readGrammarPolicy(policyPath) {
  assertFile(policyPath, 'grammar-policy 许可策略文件', FIX_COMMANDS.grammarPolicy);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[web] grammar-policy 非法 JSON（${policyPath}）：${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.schemaVersion !== 1 ||
    !Array.isArray(parsed.policies)
  ) {
    throw new Error(`[web] grammar-policy 结构非法（期望 schemaVersion=1 + policies 数组）：${policyPath}`);
  }
  const seen = new Set();
  for (const [i, entry] of parsed.policies.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`[web] grammar-policy policies[${i}] 须为对象（${policyPath}）`);
    }
    if (typeof entry.grammar !== 'string' || entry.grammar.trim() === '') {
      throw new Error(`[web] grammar-policy policies[${i}] 缺少非空 grammar（${policyPath}）`);
    }
    if (seen.has(entry.grammar)) {
      throw new Error(`[web] grammar-policy 重复条目：${entry.grammar}（${policyPath}）`);
    }
    seen.add(entry.grammar);
    if (!POLICY_CLASSES.has(entry.class)) {
      throw new Error(
        `[web] grammar-policy 未知 class=${JSON.stringify(entry.class)}（${entry.grammar}；允许 core/gpl/exclude）`
      );
    }
  }
  return /** @type {GrammarPolicy} */ (parsed);
}

/**
 * offline core grammar 计划：按 grammar-policy class=core 过滤 `apps/web/static/grammars`
 * 的 manifest 与 wasm；完整性断言 policy core − 5 无 wasm 缺口 严格等于 manifest∩core。
 * @param {{ repoRoot?: string }} [options]
 */
export function planOfflineGrammars({ repoRoot = WEB_REPO_ROOT } = {}) {
  const grammarsDir = path.join(repoRoot, 'apps/web/static/grammars');
  assertDir(grammarsDir, 'grammar 目录', FIX_COMMANDS.grammars);
  const manifestPath = path.join(grammarsDir, 'manifest.json');
  assertFile(manifestPath, 'grammar manifest.json', FIX_COMMANDS.grammars);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[web] grammar manifest 非法 JSON（${manifestPath}）：${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    typeof manifest.grammars !== 'object' ||
    manifest.grammars === null ||
    Array.isArray(manifest.grammars)
  ) {
    throw new Error(
      `[web] grammar manifest 的 grammars 键集不可用（${manifestPath}）\n修复命令：${FIX_COMMANDS.grammars}`
    );
  }
  const manifestLangs = Object.keys(manifest.grammars);
  if (manifestLangs.length === 0) {
    throw new Error(
      `[web] grammar manifest 为空（${manifestPath}）\n修复命令：${FIX_COMMANDS.grammars}`
    );
  }

  const policyPath = path.join(repoRoot, 'tools/grammar-builder/grammar-policy.json');
  const policy = readGrammarPolicy(policyPath);
  const policyNames = new Set(policy.policies.map((p) => p.grammar));
  const missingPolicy = manifestLangs.filter((lang) => !policyNames.has(lang)).sort();
  if (missingPolicy.length > 0) {
    throw new Error(
      `[web] grammar-policy 缺少 manifest 语言策略条目（${missingPolicy.join(', ')}）：${policyPath}\n修复命令：${FIX_COMMANDS.grammarPolicy}`
    );
  }

  const coreSet = new Set(
    policy.policies.filter((p) => p.class === 'core').map((p) => p.grammar)
  );
  const nonCoreLanguages = policy.policies
    .filter((p) => p.class !== 'core')
    .map((p) => p.grammar);
  const gapSet = new Set(OFFLINE_NO_WASM_CORE_GAPS);
  const expectedCore = new Set([...coreSet].filter((lang) => !gapSet.has(lang)));
  const languages = manifestLangs.filter((lang) => coreSet.has(lang));
  const actualCore = new Set(languages);
  const missingFromManifest = [...expectedCore].filter((lang) => !actualCore.has(lang)).sort();
  const unexpectedInManifest = [...actualCore].filter((lang) => !expectedCore.has(lang)).sort();
  if (missingFromManifest.length > 0 || unexpectedInManifest.length > 0) {
    const details = [];
    if (missingFromManifest.length > 0) {
      details.push(
        `缺 ${missingFromManifest.length} 个 core 语言 wasm（${missingFromManifest.join(', ')}）`
      );
    }
    if (unexpectedInManifest.length > 0) {
      details.push(
        `manifest∩core 含预期外 core（${unexpectedInManifest.join(', ')}；文档化无 wasm 缺口=${OFFLINE_NO_WASM_CORE_GAPS.join('/')}，缺口已可构建时须同步更新缺口清单）`
      );
    }
    throw new Error(
      `[web] offline core grammar 完整性校验失败：${details.join('；')}；` +
        `期望 policy core(${coreSet.size}) − ${OFFLINE_NO_WASM_CORE_GAPS.length} 缺口 = ${expectedCore.size} 语，` +
        `实际 manifest∩core = ${actualCore.size} 语（lite 34 集不满足 offline 全量要求）\n` +
        `修复命令：${FIX_COMMANDS.grammars}`
    );
  }

  /** @type {Record<string, unknown>} */
  const filteredGrammars = {};
  /** @type {Array<{ grammar: string, file: string, src: string, bytes: number }>} */
  const files = [];
  let bytes = 0;
  for (const lang of languages) {
    const entry = manifest.grammars[lang];
    const file =
      typeof entry?.file === 'string' && entry.file.trim() !== '' ? entry.file : `${lang}.wasm`;
    if (file.includes('/') || file.includes('\\') || file.includes('..')) {
      throw new Error(
        `[web] grammar manifest 条目文件名非法（${lang}: ${file}）\n修复命令：${FIX_COMMANDS.grammars}`
      );
    }
    const src = path.join(grammarsDir, file);
    assertFile(src, `offline core grammar wasm（${lang}）`, FIX_COMMANDS.grammars);
    const size = fs.statSync(src).size;
    if (size === 0) {
      throw new Error(
        `[web] offline core grammar wasm 为空文件（${src}）\n修复命令：${FIX_COMMANDS.grammars}`
      );
    }
    filteredGrammars[lang] = entry;
    files.push({ grammar: lang, file, src, bytes: size });
    bytes += size;
  }
  return {
    sourceDir: grammarsDir,
    policyPath,
    languages,
    manifest: { ...manifest, grammars: filteredGrammars },
    files,
    bytes,
    nonCoreLanguages
  };
}

/**
 * offline queries 计划：排除 non-core 策略语言目录与 languages.json 映射别名目录，
 * 保留 helper/inherits 父目录；core 语言缺 queries 目录即 fail-fast。
 * @param {{ repoRoot?: string, coreLanguages?: string[], nonCoreLanguages?: string[] }} [options]
 */
export function planOfflineQueries({
  repoRoot = WEB_REPO_ROOT,
  coreLanguages = [],
  nonCoreLanguages = []
} = {}) {
  const queriesDir = path.join(repoRoot, 'packages/vviewer-highlight/assets/queries');
  assertDir(queriesDir, 'queries 目录', FIX_COMMANDS.queries);
  const available = fs
    .readdirSync(queriesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (available.length === 0) {
    throw new Error(`[web] queries 目录为空（${queriesDir}）\n修复命令：${FIX_COMMANDS.queries}`);
  }
  let languagesTable = /** @type {Record<string, { grammar?: string }> | null} */ (null);
  const languagesPath = path.join(repoRoot, 'packages/vviewer-highlight/assets/languages.json');
  if (fs.existsSync(languagesPath) && fs.statSync(languagesPath).isFile()) {
    try {
      languagesTable = JSON.parse(fs.readFileSync(languagesPath, 'utf8'));
    } catch {
      languagesTable = null;
    }
  }
  const nonCore = new Set(nonCoreLanguages);
  const selected = available.filter((dir) => {
    if (nonCore.has(dir)) return false;
    const mapped = languagesTable?.[dir]?.grammar;
    if (typeof mapped === 'string' && nonCore.has(mapped)) return false;
    return true;
  });
  if (selected.length === 0) {
    throw new Error(
      `[web] offline queries 目录集为空（${queriesDir}；全部被 non-core 策略过滤）\n修复命令：${FIX_COMMANDS.queries}`
    );
  }
  const covered = new Set();
  for (const lang of selected) {
    covered.add(lang);
    const mapped = languagesTable?.[lang]?.grammar;
    if (typeof mapped === 'string') covered.add(mapped);
  }
  const missing = coreLanguages.filter((lang) => !covered.has(lang));
  if (missing.length > 0) {
    throw new Error(
      `[web] offline core grammar 缺对应 queries 目录（${missing.join(', ')}）\n修复命令：${FIX_COMMANDS.queries}`
    );
  }
  return {
    sourceDir: queriesDir,
    languages: selected,
    dirs: selected.map((lang) => ({ lang, src: path.join(queriesDir, lang) }))
  };
}

/**
 * @param {string} repoRoot
 * @param {Record<string, string | undefined>} env
 * @param {string} key
 * @param {string} defaultRel
 */
function resolveEnvDir(repoRoot, env, key, defaultRel) {
  const raw = typeof env?.[key] === 'string' ? env[key].trim() : '';
  return raw === '' ? path.join(repoRoot, defaultRel) : path.resolve(repoRoot, raw);
}

/**
 * 离线资产目录解析（VV_OFFLINE_FOREIGN_DIR / VV_OFFLINE_ENGINES_DIR /
 * VV_OFFLINE_LICENSES_DIR；相对路径锚定 repoRoot）。
 * @param {{ repoRoot?: string, env?: Record<string, string | undefined> }} [options]
 */
export function resolveOfflineDirs({ repoRoot = WEB_REPO_ROOT, env = process.env } = {}) {
  return {
    foreignAssetsDir: resolveEnvDir(
      repoRoot,
      env,
      'VV_OFFLINE_FOREIGN_DIR',
      OFFLINE_ASSET_DEFAULTS.foreignAssets
    ),
    enginesDir: resolveEnvDir(
      repoRoot,
      env,
      'VV_OFFLINE_ENGINES_DIR',
      OFFLINE_ASSET_DEFAULTS.engines
    ),
    licensesDir: resolveEnvDir(
      repoRoot,
      env,
      'VV_OFFLINE_LICENSES_DIR',
      OFFLINE_ASSET_DEFAULTS.licenses
    )
  };
}

/**
 * offline foreign 合并树 + 许可规划。
 * @param {{ repoRoot?: string, env?: Record<string, string | undefined> }} [options]
 */
export function planOfflineForeign({ repoRoot = WEB_REPO_ROOT, env = process.env } = {}) {
  const { foreignAssetsDir, licensesDir } = resolveOfflineDirs({ repoRoot, env });
  assertDir(foreignAssetsDir, 'offline foreign 资产目录', FIX_COMMANDS.offlineForeign);
  const files = listFilesRecursive(foreignAssetsDir);
  if (files.length === 0) {
    throw new Error(
      `[web] offline foreign 资产目录为空（${foreignAssetsDir}）\n修复命令：${FIX_COMMANDS.offlineForeign}`
    );
  }
  const licenseDir = path.join(licensesDir, 'foreign');
  assertDir(licenseDir, 'offline foreign 许可目录', FIX_COMMANDS.offlineForeign);
  const licenseFiles = listFilesRecursive(licenseDir);
  if (licenseFiles.length === 0) {
    throw new Error(
      `[web] offline foreign 许可目录为空（${licenseDir}）\n修复命令：${FIX_COMMANDS.offlineForeign}`
    );
  }
  return {
    sourceDir: foreignAssetsDir,
    files,
    bytes: files.reduce((sum, f) => sum + f.bytes, 0),
    licenseDir,
    licenseFiles: licenseFiles.map((f) => ({
      src: f.abs,
      destRel: `foreign/${f.rel}`,
      bytes: f.bytes
    }))
  };
}

/**
 * offline CDN 引擎（7 个允许项）+ 引擎许可规划；bytefield 在场即 fail-fast。
 * @param {{ repoRoot?: string, env?: Record<string, string | undefined> }} [options]
 */
export function planOfflineEngines({ repoRoot = WEB_REPO_ROOT, env = process.env } = {}) {
  const { enginesDir, licensesDir } = resolveOfflineDirs({ repoRoot, env });
  assertDir(enginesDir, 'offline CDN 引擎目录', FIX_COMMANDS.offlineEngines);
  const entries = fs.readdirSync(enginesDir);
  const bytefield = entries.filter((name) => /bytefield/i.test(name));
  if (bytefield.length > 0) {
    throw new Error(
      `[web] 离线引擎目录不得包含 bytefield-svg（EPL-2.0 不在允许集）：${bytefield.join(', ')}（${enginesDir}）\n修复命令：${FIX_COMMANDS.offlineEngines}`
    );
  }
  const files = [];
  let bytes = 0;
  for (const id of OFFLINE_ENGINE_IDS) {
    const src = path.join(enginesDir, `${id}.mjs`);
    assertFile(src, `offline CDN 引擎 ${id}.mjs`, FIX_COMMANDS.offlineEngines);
    const size = fs.statSync(src).size;
    if (size === 0) {
      throw new Error(
        `[web] offline CDN 引擎为空文件（${src}）\n修复命令：${FIX_COMMANDS.offlineEngines}`
      );
    }
    files.push({ id, src, bytes: size });
    bytes += size;
  }
  const licenseRoot = path.join(licensesDir, 'engines');
  assertDir(licenseRoot, 'offline 引擎许可目录', FIX_COMMANDS.offlineEngines);
  const licenseFiles = [];
  for (const id of OFFLINE_ENGINE_IDS) {
    const dir = path.join(licenseRoot, id);
    assertDir(dir, `offline 引擎许可目录（${id}）`, FIX_COMMANDS.offlineEngines);
    const listed = listFilesRecursive(dir);
    if (listed.length === 0) {
      throw new Error(
        `[web] offline 引擎许可目录（${id}）为空（${dir}）\n修复命令：${FIX_COMMANDS.offlineEngines}`
      );
    }
    for (const f of listed) {
      licenseFiles.push({
        src: f.abs,
        destRel: `engines/${id}/${f.rel}`,
        bytes: f.bytes
      });
    }
  }
  return { sourceDir: enginesDir, files, bytes, licenseFiles };
}

/**
 * core grammar 许可全文规划（server/grammar-licenses index core 条目 + 目录）。
 * @param {{ repoRoot?: string, languages?: string[] }} [options]
 */
export function planGrammarLicenses({ repoRoot = WEB_REPO_ROOT, languages = [] } = {}) {
  const root = path.join(repoRoot, 'server/grammar-licenses');
  const indexPath = path.join(root, 'index.json');
  assertFile(indexPath, 'grammar 许可索引 index.json', FIX_COMMANDS.grammarLicenses);
  let index;
  try {
    index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[web] grammar 许可索引非法 JSON（${indexPath}）：${err instanceof Error ? err.message : String(err)}\n修复命令：${FIX_COMMANDS.grammarLicenses}`,
      { cause: err }
    );
  }
  if (!index || !Array.isArray(index.grammars)) {
    throw new Error(
      `[web] grammar 许可索引结构非法（缺 grammars 数组）：${indexPath}\n修复命令：${FIX_COMMANDS.grammarLicenses}`
    );
  }
  const coreByGrammar = new Map(
    /** @type {Array<{ grammar?: string, class?: string }>} */ (index.grammars)
      .filter((e) => e && e.class === 'core')
      .map((e) => [e.grammar, e])
  );
  const files = [];
  for (const lang of languages) {
    if (!coreByGrammar.has(lang)) {
      throw new Error(
        `[web] grammar 许可索引缺 core 条目（${lang}）：${indexPath}\n修复命令：${FIX_COMMANDS.grammarLicenses}`
      );
    }
    const dir = path.join(root, lang);
    assertDir(dir, `grammar 许可目录（${lang}）`, FIX_COMMANDS.grammarLicenses);
    const listed = listFilesRecursive(dir);
    if (listed.length === 0) {
      throw new Error(
        `[web] grammar 许可目录（${lang}）为空（${dir}）\n修复命令：${FIX_COMMANDS.grammarLicenses}`
      );
    }
    for (const f of listed) {
      files.push({
        src: f.abs,
        destRel: `grammars/core/${lang}/${f.rel}`,
        bytes: f.bytes
      });
    }
  }
  return files;
}

/**
 * 两版共有许可清单：项目 LICENSE、THIRD_PARTY_NOTICES.md、helix MPL 全文/README。
 * @param {{ repoRoot?: string }} [options]
 */
export function planCommonLicenses({ repoRoot = WEB_REPO_ROOT } = {}) {
  const projectLicense = path.join(repoRoot, 'LICENSE');
  assertFile(projectLicense, '项目 LICENSE', FIX_COMMANDS.projectLicense);
  const notices = path.join(repoRoot, 'THIRD_PARTY_NOTICES.md');
  assertFile(notices, 'THIRD_PARTY_NOTICES.md', FIX_COMMANDS.notices);
  const helix = HELIX_LICENSE_FILES.map((item) => {
    const src = path.join(repoRoot, item.srcRel);
    assertFile(src, `helix 许可文件 ${item.srcRel}`, FIX_COMMANDS.helixLicense);
    return { src, destRel: item.destRel, bytes: fs.statSync(src).size };
  });
  return [
    { src: projectLicense, destRel: 'LICENSE', bytes: fs.statSync(projectLicense).size },
    { src: notices, destRel: 'THIRD_PARTY_NOTICES.md', bytes: fs.statSync(notices).size },
    ...helix
  ];
}

/**
 * 组装 `<destDir>/licenses/`（任务：licenses/ 含 common + offline extras）。
 * @param {{
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   variant?: string,
 *   destDir: string,
 *   jsLicenseEntries?: any[],
 *   lockPath?: string,
 *   canonicalLicensesDir?: string,
 *   maxBytes?: number,
 *   offlinePlans?: {
 *     grammarPlan?: ReturnType<typeof planOfflineGrammars>,
 *     foreignPlan?: ReturnType<typeof planOfflineForeign>,
 *     enginesPlan?: ReturnType<typeof planOfflineEngines>
 *   }
 * }} options
 */
export function writeVariantLicenses({
  repoRoot = WEB_REPO_ROOT,
  env = process.env,
  variant = 'online',
  destDir,
  jsLicenseEntries,
  lockPath,
  canonicalLicensesDir,
  maxBytes = LICENSE_DIR_LIMIT_BYTES,
  offlinePlans
}) {
  const v = variant === 'offline' ? 'offline' : variant === 'online' ? 'online' : 'default';
  const common = planCommonLicenses({ repoRoot });
  /** @type {Array<{ src: string, destRel: string, bytes?: number }>} */
  let extra = [];
  if (v === 'offline') {
    const grammarPlan = offlinePlans?.grammarPlan ?? planOfflineGrammars({ repoRoot });
    const grammarLicenses = planGrammarLicenses({ repoRoot, languages: grammarPlan.languages });
    const foreign = offlinePlans?.foreignPlan ?? planOfflineForeign({ repoRoot, env });
    const engines = offlinePlans?.enginesPlan ?? planOfflineEngines({ repoRoot, env });
    extra = [...grammarLicenses, ...foreign.licenseFiles, ...engines.licenseFiles];
  }
  const entries =
    jsLicenseEntries ??
    collectJsLicenseEntries({
      lockPath: lockPath ?? path.join(repoRoot, 'pnpm-lock.yaml'),
      repoRoot,
      canonicalLicensesDir
    });

  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  writeLicenseBundle({ outDir: destDir, js: entries, canonicalLicensesDir });
  for (const item of [...common, ...extra]) {
    copyFileEnsureDir(item.src, path.join(destDir, ...item.destRel.split('/')));
  }
  const bytes = dirSize(destDir);
  if (bytes > maxBytes) {
    throw new Error(
      `[web] 许可目录超限：${formatBytes(bytes)} > ${formatBytes(maxBytes)}（${destDir}；§8 单产物许可目录 ≤10MiB）`
    );
  }
  return {
    destDir,
    bytes,
    jsCount: entries.length,
    copiedFiles: common.length + extra.length
  };
}

/**
 * 从 static/ 复制基础静态资产到变体静态目录（排除插件/变体归属目录）。
 * @param {{ staticDir: string, destDir: string, exclude?: readonly string[] }} options
 */
export function copyBaseStaticEntries({
  staticDir,
  destDir,
  exclude = VARIANT_STATIC_EXCLUDES
}) {
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(staticDir)) return;
  const excluded = new Set(exclude);
  const entries = fs
    .readdirSync(staticDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (excluded.has(entry.name)) continue;
    const src = path.join(staticDir, entry.name);
    const dest = path.join(destDir, entry.name);
    fs.cpSync(src, dest, { recursive: true, dereference: true, force: true });
  }
}

/**
 * offline 变体静态内容：过滤后的核心 grammars/（wasm + manifest）与 queries/。
 * @param {{
 *   repoRoot?: string,
 *   staticDir: string,
 *   grammarPlan?: ReturnType<typeof planOfflineGrammars>,
 *   queryPlan?: ReturnType<typeof planOfflineQueries>
 * }} options
 */
export function prepareOfflineVariantStatic({ repoRoot = WEB_REPO_ROOT, staticDir, grammarPlan, queryPlan }) {
  const gPlan = grammarPlan ?? planOfflineGrammars({ repoRoot });
  const qPlan =
    queryPlan ??
    planOfflineQueries({
      repoRoot,
      coreLanguages: gPlan.languages,
      nonCoreLanguages: gPlan.nonCoreLanguages
    });
  const grammarPlanResolved = gPlan;
  const queryPlanResolved = qPlan;
  const grammarsDest = path.join(staticDir, 'grammars');
  const queriesDest = path.join(staticDir, 'queries');
  fs.rmSync(grammarsDest, { recursive: true, force: true });
  fs.rmSync(queriesDest, { recursive: true, force: true });
  fs.mkdirSync(grammarsDest, { recursive: true });
  fs.mkdirSync(queriesDest, { recursive: true });
  for (const file of grammarPlanResolved.files) {
    linkOrCopyFile(file.src, path.join(grammarsDest, file.file));
  }
  fs.writeFileSync(
    path.join(grammarsDest, 'manifest.json'),
    `${JSON.stringify(grammarPlanResolved.manifest, null, 2)}\n`,
    'utf8'
  );
  for (const dir of queryPlanResolved.dirs) {
    copyTree(dir.src, path.join(queriesDest, dir.lang));
  }
  return {
    languages: grammarPlanResolved.languages.length,
    grammarBytes: grammarPlanResolved.bytes,
    queries: queryPlanResolved.languages.length
  };
}

/**
 * 为变体构建组装 `<staticDir>/`（Vite publicDir → client → adapter build；licenses 同步
 * 进 preview 可服务的 client 输出）。default 变体仅写 licenses（其余 static 原样）。
 * @param {{
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   variant?: string,
 *   staticDir: string,
 *   jsLicenseEntries?: any[],
 *   lockPath?: string,
 *   canonicalLicensesDir?: string,
 *   maxBytes?: number
 * }} options
 */
export function prepareVariantStaticAssets({
  repoRoot = WEB_REPO_ROOT,
  env = process.env,
  variant = 'online',
  staticDir,
  jsLicenseEntries,
  lockPath,
  canonicalLicensesDir,
  maxBytes
}) {
  const v = variant === 'offline' ? 'offline' : variant === 'online' ? 'online' : 'default';
  fs.mkdirSync(staticDir, { recursive: true });
  let staticSummary = null;
  /** @type {{ grammarPlan: ReturnType<typeof planOfflineGrammars>, queryPlan: ReturnType<typeof planOfflineQueries>, foreignPlan: ReturnType<typeof planOfflineForeign>, enginesPlan: ReturnType<typeof planOfflineEngines> } | undefined} */
  let offlinePlans;
  if (v === 'online' || v === 'offline') {
    copyBaseStaticEntries({
      staticDir: path.join(repoRoot, 'apps/web/static'),
      destDir: staticDir
    });
  }
  if (v === 'offline') {
    // 计划单次求值并在 static 组装 / licenses / post-build 运行资产拷贝间复用
    const grammarPlan = planOfflineGrammars({ repoRoot });
    const queryPlan = planOfflineQueries({
      repoRoot,
      coreLanguages: grammarPlan.languages,
      nonCoreLanguages: grammarPlan.nonCoreLanguages
    });
    const foreignPlan = planOfflineForeign({ repoRoot, env });
    const enginesPlan = planOfflineEngines({ repoRoot, env });
    offlinePlans = { grammarPlan, queryPlan, foreignPlan, enginesPlan };
    staticSummary = prepareOfflineVariantStatic({
      repoRoot,
      staticDir,
      grammarPlan,
      queryPlan
    });
  }
  const licenses = writeVariantLicenses({
    repoRoot,
    env,
    variant: v,
    destDir: path.join(staticDir, 'licenses'),
    jsLicenseEntries,
    lockPath,
    canonicalLicensesDir,
    ...(maxBytes !== undefined ? { maxBytes } : {}),
    ...(offlinePlans ? { offlinePlans } : {})
  });
  return { variant: v, static: staticSummary, licenses, ...(offlinePlans ? { offlinePlans } : {}) };
}

/**
 * post-build（adapter 写出 build 后）：offline 将 foreign-assets/ 与 engines/ 直接
 * 拷贝进 build 根；online/default 清理同名残留（防御重跑）。
 * @param {{
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   variant?: string,
 *   buildDir: string,
 *   foreignPlan?: ReturnType<typeof planOfflineForeign>,
 *   enginesPlan?: ReturnType<typeof planOfflineEngines>
 * }} options
 */
export function assembleVariantBuildAssets({
  repoRoot = WEB_REPO_ROOT,
  env = process.env,
  variant = 'online',
  buildDir,
  foreignPlan,
  enginesPlan
}) {
  const v = variant === 'offline' ? 'offline' : variant === 'online' ? 'online' : 'default';
  const foreignDest = path.join(buildDir, 'foreign-assets');
  const enginesDest = path.join(buildDir, 'engines');
  if (v !== 'offline') {
    fs.rmSync(foreignDest, { recursive: true, force: true });
    fs.rmSync(enginesDest, { recursive: true, force: true });
    return { variant: v, foreign: null, engines: null };
  }
  const runtime = copyOfflineRuntimeAssets({ repoRoot, env, buildDir, foreignPlan, enginesPlan });
  return { variant: v, ...runtime };
}

/**
 * offline 运行资产拷贝（build 根 foreign-assets/ + engines/）。
 * @param {{
 *   repoRoot?: string,
 *   env?: Record<string, string | undefined>,
 *   buildDir: string,
 *   foreignPlan?: ReturnType<typeof planOfflineForeign>,
 *   enginesPlan?: ReturnType<typeof planOfflineEngines>
 * }} options
 */
export function copyOfflineRuntimeAssets({
  repoRoot = WEB_REPO_ROOT,
  env = process.env,
  buildDir,
  foreignPlan,
  enginesPlan
}) {
  const foreign = foreignPlan ?? planOfflineForeign({ repoRoot, env });
  const engines = enginesPlan ?? planOfflineEngines({ repoRoot, env });
  const foreignDest = path.join(buildDir, 'foreign-assets');
  const enginesDest = path.join(buildDir, 'engines');
  fs.rmSync(foreignDest, { recursive: true, force: true });
  fs.rmSync(enginesDest, { recursive: true, force: true });
  for (const f of foreign.files) {
    copyFileEnsureDir(f.abs, path.join(foreignDest, ...f.rel.split('/')));
  }
  for (const e of engines.files) {
    copyFileEnsureDir(e.src, path.join(enginesDest, `${e.id}.mjs`));
  }
  return {
    foreign: { files: foreign.files.length, bytes: foreign.bytes },
    engines: { files: engines.files.length, bytes: engines.bytes }
  };
}
