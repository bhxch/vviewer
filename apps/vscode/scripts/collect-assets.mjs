// collect-assets.mjs — 扩展资产采集（spec H T1；Task 13 online/offline 双变体）。
//
// 采集契约（计划 T1「资产采集契约」条 + Task 13 变体规则）：
// - 公共（两版）：runtime wasm（`apps/web/static/web-tree-sitter.wasm`）、pdfjs worker 双分支、
//   libarchive worker+wasm、主题表裁剪、katex 样式与字体、icon、svgbob wasm（有则入包）。
// - online（默认）：**跳过** grammars / queries / foreign / CDN 引擎；高亮靠 host 远端通道，
//   foreign 资产靠 host 按需缓存。
// - offline：从 `apps/web/static/grammars` 按 `grammar-policy.json` class=core 过滤采集
//   core wasm（写过滤后的 manifest.json）；queries 排除 non-core 语言查询（含 languages.json
//   映射别名，如 nunjucks→jinja2），保留 helper/inherits 父目录；采集 `tools/offline-assets`
//   产出 foreign 合并树（`VV_OFFLINE_FOREIGN_DIR`，缺省 `tools/offline-assets/out/foreign-assets`）
//   与允许的 7 个 CDN 引擎本地化产物（`VV_OFFLINE_ENGINES_DIR`，缺省
//   `tools/offline-assets/out/engines`；bytefield-svg 排除）。
// - 许可 bundle（两版）：`dist/licenses/js/<pkg>/`（tools/license-bundle 的 JS 运行时闭包）+
//   `licenses/helix/{MPL-2.0.txt,LICENSE-README.md}` + 顶层 `THIRD_PARTY_NOTICES.md`；
//   offline 另含 `licenses/grammars/core/<lang>/`（server/grammar-licenses core 条目）与
//   foreign/engines 许可全文（`<offline out>/licenses/{foreign,engines}`）。
// - `dist/remote-assets.json`：`{variant, cdnBases, versionKey, queryDirAliases}`（host 运行期
//   读取；offline 的 cdnBases 恒为空数组；queryDirAliases 从 languages.json 派生，用于
//   grammar 语言 id 与 queries 目录名不一致时的别名映射）。
// - 失败面纪律：**任一源缺失即 fail-fast 并打印可执行修复命令**，不做静默降级。
//   online 构建跳过 grammars/queries（lite 34 集仅本地 dev fixture 调试用）；offline /
//   缺件修复一律使用全量命令（`--fetch` + `--self-build --all`，**不含 `--lite`**）。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadPolicy, validatePolicy } from '../../../tools/grammar-builder/gen-licenses.mjs';
import { OFFLINE_CDN_ENGINE_IDS } from '../../../packages/vviewer-render-diagram/src/markdown/offlineEngines.ts';
import { OFFLINE_NO_WASM_CORE_GAPS } from '../../../tools/grammar-builder/offline-core-gaps.mjs';
import {
  collectJsLicenseEntries,
  writeLicenseBundle
} from '../../../tools/license-bundle/license-bundle.mjs';
import { assertLicenseDirSize } from './check-size.mjs';
import { normalizeVariant, parseCdnBases, resolveVariant } from './variant.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根（apps/vscode/scripts → 上溯三级） */
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

/** 语言表（`[[language]]` 派生；`pnpm gen:sources` 产物，不入库） */
export const LANGUAGES_ASSET_REL = 'packages/vviewer-highlight/assets/languages.json';

/** 资产源（相对仓库根） */
export const ASSET_SOURCES = {
  grammars: 'apps/web/static/grammars',
  runtimeWasm: 'apps/web/static/web-tree-sitter.wasm',
  queries: 'packages/vviewer-highlight/assets/queries',
  languages: LANGUAGES_ASSET_REL,
  themes: 'packages/vviewer-highlight/assets/themes.json',
  icon: 'apps/vscode/media/icon.png',
  grammarPolicy: 'tools/grammar-builder/grammar-policy.json',
  grammarLicenses: 'server/grammar-licenses',
  notices: 'THIRD_PARTY_NOTICES.md',
  // svgbob wasm 引擎（glue JS 与 wasm 同目录——glue 经 new URL('svgbob_wasm_bg.wasm',
  // import.meta.url) 相对定位 wasm；构建产物里 glue 在 webview/ 根的 chunk 内，故 wasm
  // 亦须落 webview/ 根（评审 important ⑦：此前只对 glue JS 做条件桩、wasm 从未进包
  // → 运行期 404 → glue init 抛错 → svgbob 围栏在扩展里必然降级）
  svgbobWasm: 'packages/vviewer-render-diagram/src/markdown/svgbob-wasm-gen',
  svgbobWasmFile: 'svgbob_wasm_bg.wasm',
  svgbobGlueFile: 'svgbob_wasm.js'
};

/**
 * 全量 grammar 构建修复命令（offline/缺件修复唯一口径；**不含 `--lite`**——lite 34 集
 * 会静默缺 core 语言，仅允许本地 dev fixture 手工使用，见 README）。
 * 与 tools/grammar-builder/build.mjs 实际 CLI 对齐：`--fetch` 缺省 selection=all；
 * `--self-build` 缺省 lite，须显式 `--all` 才是全量 build-list + aliases。
 */
export const FULL_GRAMMAR_BUILD_COMMAND =
  'pnpm gen:sources && node tools/grammar-builder/build.mjs --fetch && node tools/grammar-builder/build.mjs --self-build --all';

/** 缺件修复命令（构建期报错原文附此，可直接复制执行；均不含 `--lite`） */
export const FIX_COMMANDS = {
  grammars: FULL_GRAMMAR_BUILD_COMMAND,
  queries: FULL_GRAMMAR_BUILD_COMMAND,
  runtimeWasm: FULL_GRAMMAR_BUILD_COMMAND,
  themes: 'pnpm gen:sources',
  languages: 'pnpm gen:sources',
  icon: '重新生成 apps/vscode/media/icon.png（PNG，≥128×128；vsce 禁 SVG）',
  packages: 'pnpm install',
  svgbobWasm: 'pnpm gen:svgbob-wasm',
  libarchive: 'pnpm install',
  policy: 'git checkout tools/grammar-builder/grammar-policy.json',
  grammarLicenses: 'node tools/grammar-builder/gen-licenses.mjs',
  offlineForeign:
    'node tools/offline-assets/fetch-foreign-assets.mjs --out tools/offline-assets/out',
  offlineEngines:
    'node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out',
  helixLicense:
    'git checkout packages/vviewer-highlight/assets/MPL-2.0.txt packages/vviewer-highlight/assets/LICENSE-README.md',
  notices: 'git checkout THIRD_PARTY_NOTICES.md'
};

/** 离线允许本地化的 CDN 图表引擎 id（7 个；单源派生自 render-diagram OFFLINE_CDN_ENGINE_IDS；bytefield-svg EPL-2.0 排除） */
export const OFFLINE_ENGINE_IDS = OFFLINE_CDN_ENGINE_IDS;

/** offline-assets 产物缺省目录（相对仓库根） */
export const OFFLINE_ASSET_DEFAULTS = Object.freeze({
  foreignDir: 'tools/offline-assets/out/foreign-assets',
  enginesDir: 'tools/offline-assets/out/engines'
});

/**
 * offline foreign 合并树在 dist 内的相对落盘目录（规范布局，Task 13）：
 * host `webviewPanel.ts` 的 FOREIGN_ASSETS_SUBDIR / buildAssetUris 缺省基座同源。
 */
export const OFFLINE_FOREIGN_DEST_REL = 'webview/assets/foreign';

/** helix 许可文本（两版都随包） */
export const HELIX_LICENSE_FILES = Object.freeze([
  {
    srcRel: 'packages/vviewer-highlight/assets/MPL-2.0.txt',
    destRel: 'licenses/helix/MPL-2.0.txt'
  },
  {
    srcRel: 'packages/vviewer-highlight/assets/LICENSE-README.md',
    destRel: 'licenses/helix/LICENSE-README.md'
  }
]);

/** pdfjs worker 双分支采集清单（modern / legacy 各 ~1.3MB，均有消费面） */
export const PDF_WORKERS = [
  { id: 'modern', pkgRel: 'build/pdf.worker.min.mjs', outRel: 'pdf/pdf.worker.min.mjs' },
  { id: 'legacy', pkgRel: 'legacy/build/pdf.worker.min.mjs', outRel: 'pdf/pdf.worker.legacy.min.mjs' }
];

/**
 * libarchive worker + wasm 采集清单（与 apps/web/vite.config.ts LIBARCHIVE_FILES 同源）。
 * 目标相对 `dist/webview`：worker 内 `new URL('libarchive.wasm', import.meta.url)` 要求
 * 二者同目录。
 */
export const LIBARCHIVE_FILES = ['worker-bundle.js', 'libarchive.wasm'];
export const LIBARCHIVE_DEST = 'assets/libarchive';

/** 扩展内打包的两条代码主题（裁剪自 themes.json 的 214 键） */
export const PACKAGED_THEMES = ['onelight', 'serika-dark'];

/** katex 字体清单（woff2 20 个；woff/ttf 不取——web 端同款取舍） */
export const KATEX_FONT_EXT = '.woff2';

/**
 * 自包含 katex 导出样式：woff2 字体逐个转 data URI 内联 + 移除 woff/ttf 回退段。
 *
 * 导出单文件无相对资产可引（apps/web 的 katexExportCss.ts 同款形态，扩展侧自实现——
 * 台账⑤：两侧需随 katex 版本同步核对）。移除回退段的理由：现代浏览器 woff2 全覆盖，
 * 留着即死链（相对 URL 在导出文件里必然 404）。
 *
 * @param {string} katexDistDir katex 包的 dist 目录
 * @returns {string} 自包含的 katex.min.css 文本
 */
export function buildKatexExportCss(katexDistDir) {
  const cssPath = path.join(katexDistDir, 'katex.min.css');
  assertFile(cssPath, 'katex.min.css', FIX_COMMANDS.packages);
  const css = fs.readFileSync(cssPath, 'utf8');
  return css
    .replace(/url\(fonts\/(KaTeX_[\w-]+\.woff2)\)/g, (whole, file) => {
      const fontPath = path.join(katexDistDir, 'fonts', file);
      if (!fs.existsSync(fontPath)) return whole; // 未知字体保留原样（清单漂移由构建暴露）
      const dataUri = `data:font/woff2;base64,${fs.readFileSync(fontPath).toString('base64')}`;
      return `url(${dataUri})`;
    })
    .replace(/,?url\(fonts\/KaTeX_[\w-]+\.woff\) format\("woff"\)/g, '')
    .replace(/,?url\(fonts\/KaTeX_[\w-]+\.ttf\) format\("truetype"\)/g, '');
}

/** 资产源缺失错误（message 内含可执行修复命令） */
export function missingSourceError(what, fix) {
  return new Error(`[vscode] 资产源缺失：${what}\n修复命令：${fix}`);
}

function assertFile(file, what, fix) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw missingSourceError(`${what}（${file}）`, fix);
  }
  return file;
}

function assertDir(dir, what, fix) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw missingSourceError(`${what}（${dir}）`, fix);
  }
  return dir;
}

/**
 * 读 grammar manifest：返回语言集（canonical 语言名，即查询目录名）。
 * manifest 缺失即 fail-fast（附修复命令）。
 */
export function readGrammarManifest(grammarsDir) {
  assertDir(grammarsDir, 'grammar 目录', FIX_COMMANDS.grammars);
  const manifestPath = path.join(grammarsDir, 'manifest.json');
  assertFile(manifestPath, 'grammar manifest.json', FIX_COMMANDS.grammars);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || typeof manifest.grammars !== 'object' || manifest.grammars === null) {
    throw missingSourceError(`grammar manifest 的 grammars 键集不可用（${manifestPath}）`, FIX_COMMANDS.grammars);
  }
  return { languages: Object.keys(manifest.grammars), manifest };
}

/**
 * queries 语言过滤：仅取 manifest 语言集命中项（缺目录跳过——引擎按 canonical lang
 * 取查询，缺查询目录即该语言无查询，运行时降级 hljs，不静默补空目录）。
 */
export function selectQueryLanguages(languages, queriesDir) {
  assertDir(queriesDir, 'queries 目录', FIX_COMMANDS.queries);
  const available = new Set(fs.readdirSync(queriesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name));
  const selected = [];
  const missing = [];
  for (const lang of languages) {
    if (available.has(lang)) selected.push(lang);
    else missing.push(lang);
  }
  return { selected, missing };
}

/**
 * 离线 queries 目录过滤（Task 13）：排除 non-core 策略语言对应的查询目录——
 * 同时按目录同名（如 blueprint/groovy）与 `languages.json` 的 grammar 映射别名
 * （如 nunjucks/jinja→jinja2）排除。
 *
 * 保留项（刻意不过滤）：
 * - helper/inherits 父目录（ecma/_typescript/_javascript/_jsx/helpers 等）：被 core 语言
 *   查询 `; inherits:` 引用，必须随树保留；
 * - helix 查询树中非 manifest 的附属目录（gemini/wren 被 helix use-grammars.except 排除、
 *   不入 build-list；llvm-mir-yaml 经 languages.json 映射为独立 grammar 名但无 web manifest
 *   wasm；以及其余别名/变体目录）：core 语言加载面由 manifest 语言集驱动，不会请求这些
 *   目录，仅占少量磁盘体积。server/grammar-lib/build.rs 按 inherits 闭包嵌入，这里与 web
 *   offline 同用「全树减 non-core」单一口径，避免维护第二份闭包黑名单产生漂移。
 */
export function selectOfflineQueryDirs(availableDirs, options = {}) {
  const languagesTable =
    options.languagesTable && typeof options.languagesTable === 'object'
      ? options.languagesTable
      : null;
  const nonCore = new Set(
    Array.isArray(options.nonCoreLanguages) ? options.nonCoreLanguages : []
  );
  return [...availableDirs].filter((dir) => {
    if (nonCore.has(dir)) return false;
    const mapped = languagesTable?.[dir]?.grammar;
    if (typeof mapped === 'string' && nonCore.has(mapped)) return false;
    return true;
  });
}

/** 文档化的 core 无 wasm 缺口（单源 tools/grammar-builder/offline-core-gaps.mjs）：
 * offline 打包集合 = policy core 减这 5 个缺口，防 lite 34 / 缺语言静默入包。 */
export { OFFLINE_NO_WASM_CORE_GAPS };

/**
 * 读语言表（`languages.json`：`Record<string, { grammar?: string }>`）。
 * 文件缺失/非法 JSON 显式抛错（附修复命令）。
 */
export function readLanguagesTable(repoRoot = REPO_ROOT) {
  const languagesPath = path.join(repoRoot, LANGUAGES_ASSET_REL);
  assertFile(languagesPath, 'languages.json 语言表', FIX_COMMANDS.languages);
  let table;
  try {
    table = JSON.parse(fs.readFileSync(languagesPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[vscode] languages.json 非法 JSON（${languagesPath}）：${err instanceof Error ? err.message : String(err)}\n修复命令：${FIX_COMMANDS.languages}`,
      { cause: err }
    );
  }
  if (!table || typeof table !== 'object' || Array.isArray(table)) {
    const actual = table === null ? 'null' : Array.isArray(table) ? '数组' : typeof table;
    throw new Error(
      `[vscode] languages.json 结构非法（应为语言对象，实得 ${actual}）：${languagesPath}\n修复命令：${FIX_COMMANDS.languages}`
    );
  }
  return table;
}

/**
 * 从 languages.json 派生 query 目录别名表：grammar 语言 id（小写）→ 查询目录名列表。
 * 仅收录 `grammar.toLowerCase() !== key.toLowerCase()` 的映射（如 nunjucks→jinja2），
 * 值去重并按字典序排序，过滤空数组。
 *
 * 同源规则：web 端 `packages/vviewer-highlight/src/langdetect.ts` 的
 * `queryDirAliasesForGrammar` 与本节派生自同一 `languages.json`（grammar→language
 * 映射）且规则一致。刻意差异：本函数直接排除 canonical 相同项（grammar 小写 === key
 * 小写）；web 端全量收录后在 `core-parse.ts` 查询加载时过滤掉与 canonical 同名目录。
 * 防御性契约：畸形入参（null/非对象/数组）返回 {}，不抛错。
 */
export function deriveQueryDirAliases(languagesTable) {
  if (!languagesTable || typeof languagesTable !== 'object' || Array.isArray(languagesTable)) {
    return {};
  }
  const grouped = new Map();
  for (const [key, entry] of Object.entries(languagesTable)) {
    if (typeof key !== 'string' || key === '') continue;
    const grammar =
      entry && typeof entry === 'object' && typeof entry.grammar === 'string' && entry.grammar !== ''
        ? entry.grammar
        : key;
    if (grammar.toLowerCase() === key.toLowerCase()) continue;
    const grammarKey = grammar.toLowerCase();
    let bucket = grouped.get(grammarKey);
    if (!bucket) {
      bucket = new Set();
      grouped.set(grammarKey, bucket);
    }
    bucket.add(key);
  }
  const out = {};
  for (const grammarKey of [...grouped.keys()].sort()) {
    const keys = [...grouped.get(grammarKey)].sort();
    if (keys.length > 0) out[grammarKey] = keys;
  }
  return out;
}

/**
 * offline core grammar 计划：按 grammar-policy class=core 过滤 `apps/web/static/grammars`
 * （manifest 交集）+ 过滤后的 manifest 对象；**完整性断言**：policy core − 5 个无 wasm
 * 缺口 必须严格等于 manifest∩core 且对应 wasm 全部在位，否则 fail-fast（附全量修复命令）。
 */
export function planOfflineGrammars({ repoRoot = REPO_ROOT } = {}) {
  const grammarsDir = path.join(repoRoot, ASSET_SOURCES.grammars);
  const policyPath = path.join(repoRoot, ASSET_SOURCES.grammarPolicy);
  const { manifest } = readGrammarManifest(grammarsDir);
  assertFile(policyPath, 'grammar-policy 许可策略', FIX_COMMANDS.policy);
  const policy = loadPolicy(policyPath);
  const manifestNames = Object.keys(manifest.grammars);
  // web manifest 是 server manifest 子集（缺 5 个无 wasm 缺口；dev lite 夹具更小）：
  // 先只验重复/未知 class/manifest 语言缺条目，stale 交给下方完整性断言给出专门错误，
  // 完整性通过后再把 5 个缺口并入允许集做严格 stale 收口（防未知非 core 条目漏检）。
  validatePolicy(policy, manifestNames, { ignoreStale: true });
  const coreSet = new Set(
    policy.policies.filter((p) => p.class === 'core').map((p) => p.grammar)
  );
  const nonCoreLanguages = policy.policies
    .filter((p) => p.class !== 'core')
    .map((p) => p.grammar);
  const gapSet = new Set(OFFLINE_NO_WASM_CORE_GAPS);
  const expectedCore = new Set([...coreSet].filter((lang) => !gapSet.has(lang)));
  const languages = manifestNames.filter((lang) => coreSet.has(lang));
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
    throw missingSourceError(
      `offline core grammar 完整性校验失败：${details.join('；')}；` +
        `期望 policy core(${coreSet.size}) − ${OFFLINE_NO_WASM_CORE_GAPS.length} 缺口 = ${expectedCore.size} 语，` +
        `实际 manifest∩core = ${actualCore.size} 语（lite 34 集不满足 offline 全量要求）`,
      FIX_COMMANDS.grammars
    );
  }
  validatePolicy(policy, [...manifestNames, ...OFFLINE_NO_WASM_CORE_GAPS]);
  const filteredGrammars = {};
  const files = [];
  for (const lang of languages) {
    const entry = manifest.grammars[lang];
    const file =
      typeof entry?.file === 'string' && entry.file.trim() !== ''
        ? entry.file
        : `${lang}.wasm`;
    if (file.includes('/') || file.includes('\\') || file.includes('..')) {
      throw missingSourceError(
        `grammar manifest 条目文件名非法（${lang}: ${file}）`,
        FIX_COMMANDS.grammars
      );
    }
    const src = path.join(grammarsDir, file);
    assertFile(src, `offline core grammar wasm（${lang}）`, FIX_COMMANDS.grammars);
    const bytes = fs.statSync(src).size;
    if (bytes === 0) {
      throw missingSourceError(`offline core grammar wasm 为空文件（${src}）`, FIX_COMMANDS.grammars);
    }
    filteredGrammars[lang] = entry;
    files.push({ grammar: lang, src, destRel: `webview/assets/grammars/${file}`, bytes });
  }
  return {
    sourceDir: grammarsDir,
    languages,
    manifest: { ...manifest, grammars: filteredGrammars },
    files,
    nonCoreLanguages
  };
}

/**
 * offline queries 计划：选目录（排除 non-core 映射）+ 缺查询的 core 语言列表（informational）。
 */
export function planOfflineQueries({
  repoRoot = REPO_ROOT,
  coreLanguages = [],
  nonCoreLanguages = []
} = {}) {
  const queriesDir = path.join(repoRoot, ASSET_SOURCES.queries);
  assertDir(queriesDir, 'queries 目录', FIX_COMMANDS.queries);
  const available = fs
    .readdirSync(queriesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (available.length === 0) {
    throw missingSourceError(`queries 目录为空（${queriesDir}）`, FIX_COMMANDS.queries);
  }
  let languagesTable = null;
  const languagesPath = path.join(repoRoot, ASSET_SOURCES.languages);
  if (fs.existsSync(languagesPath) && fs.statSync(languagesPath).isFile()) {
    try {
      languagesTable = JSON.parse(fs.readFileSync(languagesPath, 'utf8'));
    } catch {
      languagesTable = null;
    }
  }
  const languages = selectOfflineQueryDirs(available, {
    languagesTable,
    nonCoreLanguages
  });
  if (languages.length === 0) {
    throw missingSourceError(
      `offline queries 目录集为空（${queriesDir}；全部被 non-core 策略过滤）`,
      FIX_COMMANDS.queries
    );
  }
  const dirs = languages.map((lang) => ({
    lang,
    src: path.join(queriesDir, lang),
    destRel: `webview/assets/queries/${lang}`
  }));
  const covered = new Set();
  for (const lang of languages) {
    covered.add(lang);
    const mapped = languagesTable?.[lang]?.grammar;
    if (typeof mapped === 'string') covered.add(mapped);
  }
  const missing = coreLanguages.filter((lang) => !covered.has(lang));
  if (missing.length > 0) {
    throw missingSourceError(
      `offline core grammar 缺对应 queries 目录（${missing.join(', ')}）`,
      FIX_COMMANDS.queries
    );
  }
  return { sourceDir: queriesDir, languages, dirs, missing };
}

/**
 * 递归列出目录下全部文件（跟随符号链接目标；按相对路径排序）。
 * `visited` 以 realpath 去重——符号链接指向自身/祖先（环路）时跳过，防无限递归。
 */
function listFilesRecursive(root, relBase = '', visited = new Set()) {
  let real;
  try {
    real = fs.realpathSync(root);
  } catch {
    return [];
  }
  if (visited.has(real)) return [];
  visited.add(real);
  const out = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    const rel = relBase === '' ? entry.name : `${relBase}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, rel, visited));
      continue;
    }
    if (entry.isFile() || entry.isSymbolicLink()) {
      const stat = fs.statSync(full);
      if (stat.isDirectory()) out.push(...listFilesRecursive(full, rel, visited));
      else out.push({ rel, src: full, bytes: stat.size });
    }
  }
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

/** 规划一棵目录树到 destBase 下的文件列表（目录缺失/为空即 fail-fast）。 */
function planDirectoryFiles(srcDir, destBase, what, fix) {
  assertDir(srcDir, what, fix);
  const entries = listFilesRecursive(srcDir);
  if (entries.length === 0) {
    throw missingSourceError(`${what}为空目录（${srcDir}）`, fix);
  }
  const files = entries.map((entry) => ({
    src: entry.src,
    destRel: `${destBase}/${entry.rel}`,
    bytes: entry.bytes
  }));
  return { files, bytes: files.reduce((sum, file) => sum + file.bytes, 0) };
}

/** 环境变量目录解析：相对路径锚定 repoRoot；缺省用仓库内默认路径。 */
function resolveEnvDir(repoRoot, env, key, defaultRel) {
  const raw = typeof env?.[key] === 'string' ? env[key].trim() : '';
  return raw === '' ? path.join(repoRoot, defaultRel) : path.resolve(repoRoot, raw);
}

/** offline-assets 输出布局：`<out>/foreign-assets` + `<out>/licenses/foreign`，engines 同构。 */
function siblingLicenseDir(assetDir, kind) {
  return path.join(path.dirname(assetDir), 'licenses', kind);
}

function planOfflineForeign({ repoRoot, env }) {
  const sourceDir = resolveEnvDir(
    repoRoot,
    env,
    'VV_OFFLINE_FOREIGN_DIR',
    OFFLINE_ASSET_DEFAULTS.foreignDir
  );
  const assets = planDirectoryFiles(
    sourceDir,
    OFFLINE_FOREIGN_DEST_REL,
    'offline foreign 资产目录',
    FIX_COMMANDS.offlineForeign
  );
  const licenses = planDirectoryFiles(
    siblingLicenseDir(sourceDir, 'foreign'),
    'licenses/foreign',
    'offline foreign 许可目录',
    FIX_COMMANDS.offlineForeign
  );
  return {
    foreign: { sourceDir, files: assets.files, bytes: assets.bytes },
    foreignLicenses: licenses.files
  };
}

function planOfflineEngines({ repoRoot, env }) {
  const sourceDir = resolveEnvDir(
    repoRoot,
    env,
    'VV_OFFLINE_ENGINES_DIR',
    OFFLINE_ASSET_DEFAULTS.enginesDir
  );
  assertDir(sourceDir, 'offline CDN 引擎目录', FIX_COMMANDS.offlineEngines);
  const files = [];
  let bytes = 0;
  for (const id of OFFLINE_ENGINE_IDS) {
    const src = path.join(sourceDir, `${id}.mjs`);
    assertFile(src, `offline CDN 引擎 ${id}.mjs`, FIX_COMMANDS.offlineEngines);
    const size = fs.statSync(src).size;
    if (size === 0) {
      throw missingSourceError(`offline CDN 引擎为空文件（${src}）`, FIX_COMMANDS.offlineEngines);
    }
    files.push({ src, destRel: `webview/assets/engines/${id}.mjs`, bytes: size });
    bytes += size;
  }
  const licenseRoot = siblingLicenseDir(sourceDir, 'engines');
  const licenseFiles = [];
  for (const id of OFFLINE_ENGINE_IDS) {
    const planned = planDirectoryFiles(
      path.join(licenseRoot, id),
      `licenses/engines/${id}`,
      `offline 引擎许可目录（${id}）`,
      FIX_COMMANDS.offlineEngines
    );
    licenseFiles.push(...planned.files);
  }
  return {
    engines: { sourceDir, ids: [...OFFLINE_ENGINE_IDS], files, bytes },
    engineLicenses: licenseFiles
  };
}

function planGrammarLicenses({ repoRoot, languages }) {
  const root = path.join(repoRoot, ASSET_SOURCES.grammarLicenses);
  const indexPath = path.join(root, 'index.json');
  assertFile(indexPath, 'grammar 许可索引 index.json', FIX_COMMANDS.grammarLicenses);
  let index;
  try {
    index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `[vscode] grammar 许可索引非法 JSON（${indexPath}）：${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
  if (!index || !Array.isArray(index.grammars)) {
    throw new Error(`[vscode] grammar 许可索引结构非法（缺 grammars 数组）：${indexPath}`);
  }
  const coreByGrammar = new Map(
    index.grammars.filter((e) => e && e.class === 'core').map((e) => [e.grammar, e])
  );
  const files = [];
  for (const lang of languages) {
    if (!coreByGrammar.has(lang)) {
      throw missingSourceError(
        `grammar 许可索引缺 core 条目（${lang}）`,
        FIX_COMMANDS.grammarLicenses
      );
    }
    const planned = planDirectoryFiles(
      path.join(root, lang),
      `licenses/grammars/core/${lang}`,
      `grammar 许可目录（${lang}）`,
      FIX_COMMANDS.grammarLicenses
    );
    files.push(...planned.files);
  }
  return files;
}

/**
 * host 运行期读取的 dist 元数据（Task 12 契约）：`{variant, cdnBases, versionKey, queryDirAliases}`。
 * offline 不发起远程资产请求 → cdnBases 恒为空数组；queryDirAliases 恒存在（从
 * `<repoRoot>/packages/vviewer-highlight/assets/languages.json` 派生）。
 *
 * versionKey 语义（spec 2026-12-24 §5.3(4)）：grammar CDN **解析后版本**（publish-npm
 * outputs.version，经 VV_VSCODE_CDN_VERSION 注入，不得假定等于 tag）+ CDN 包清单摘要
 * （cdnBases 含包名/版本，sha256 前 8 hex）——内容零变化复用线上 latest 时升级扩展不会
 * 误清缓存，包清单/版本变化则自然换 key 失效旧缓存。仅 offline/未注入时回落 tag 版本。
 */
export function buildRemoteAssetsMeta({ variant, env = process.env, repoRoot = REPO_ROOT } = {}) {
  const resolved = normalizeVariant(variant ?? env?.VV_VSCODE_VARIANT);
  const cdnBases = resolved === 'offline' ? [] : parseCdnBases(env?.VV_VSCODE_CDN_BASES);
  const rawCdnVersion = env?.VV_VSCODE_CDN_VERSION;
  const rawVersion = env?.VV_VSCODE_VERSION;
  const baseKey =
    typeof rawCdnVersion === 'string' && rawCdnVersion.trim() !== ''
      ? rawCdnVersion.trim()
      : typeof rawVersion === 'string' && rawVersion.trim() !== ''
        ? rawVersion.trim()
        : 'dev';
  const versionKey =
    resolved !== 'offline' && cdnBases.length > 0 && baseKey !== 'dev'
      ? `${baseKey}-${createHash('sha256').update(cdnBases.join('\n')).digest('hex').slice(0, 8)}`
      : baseKey;
  return {
    variant: resolved,
    cdnBases,
    versionKey,
    queryDirAliases: deriveQueryDirAliases(readLanguagesTable(repoRoot))
  };
}

/**
 * 资产计划（不写盘；缺失即 fail-fast）。`{variant?, repoRoot?, env?}`：
 * - online：grammars/queries/foreign/engines 均 null；许可含 JS 闭包 + helix + notices
 * - offline：core grammars/queries + foreign 合并树 + 7 引擎 + core grammar 许可 +
 *   foreign/engines 许可
 */
export function planAssets(options = {}) {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const env = options.env ?? process.env;
  const variant = normalizeVariant(options.variant ?? env?.VV_VSCODE_VARIANT);

  const lockPath = options.lockPath ?? path.join(repoRoot, 'pnpm-lock.yaml');
  const jsEntries =
    options.jsLicenseEntries ??
    collectJsLicenseEntries({ lockPath, repoRoot });

  const helix = HELIX_LICENSE_FILES.map((item) => {
    const src = path.join(repoRoot, item.srcRel);
    assertFile(src, `helix 许可文件 ${item.srcRel}`, FIX_COMMANDS.helixLicense);
    return { src, destRel: item.destRel, bytes: fs.statSync(src).size };
  });
  const noticesSrc = path.join(repoRoot, ASSET_SOURCES.notices);
  assertFile(noticesSrc, 'THIRD_PARTY_NOTICES.md', FIX_COMMANDS.notices);
  const notices = {
    src: noticesSrc,
    destRel: 'THIRD_PARTY_NOTICES.md',
    bytes: fs.statSync(noticesSrc).size
  };

  let grammars = null;
  let queries = null;
  let foreign = null;
  let engines = null;
  let grammarCore = null;
  let foreignLicenses = null;
  let engineLicenses = null;

  if (variant === 'offline') {
    const grammarPlan = planOfflineGrammars({ repoRoot });
    grammars = {
      sourceDir: grammarPlan.sourceDir,
      languages: grammarPlan.languages,
      manifest: grammarPlan.manifest,
      files: grammarPlan.files
    };
    const queryPlan = planOfflineQueries({
      repoRoot,
      coreLanguages: grammarPlan.languages,
      nonCoreLanguages: grammarPlan.nonCoreLanguages
    });
    queries = {
      sourceDir: queryPlan.sourceDir,
      languages: queryPlan.languages,
      dirs: queryPlan.dirs,
      missing: queryPlan.missing
    };
    const foreignPlan = planOfflineForeign({ repoRoot, env });
    foreign = foreignPlan.foreign;
    foreignLicenses = foreignPlan.foreignLicenses;
    const enginePlan = planOfflineEngines({ repoRoot, env });
    engines = enginePlan.engines;
    engineLicenses = enginePlan.engineLicenses;
    grammarCore = planGrammarLicenses({ repoRoot, languages: grammarPlan.languages });
  }

  return {
    variant,
    repoRoot,
    grammars,
    queries,
    foreign,
    engines,
    licenses: {
      js: jsEntries,
      helix,
      notices,
      grammarCore,
      foreign: foreignLicenses,
      engines: engineLicenses
    },
    remoteAssets: buildRemoteAssetsMeta({ variant, env, repoRoot })
  };
}

/**
 * pdfjs worker 双分支采集清单：两文件均需存在且非空（空文件 = 采集失败，非「无内容」）。
 */
export function planPdfWorkers(pdfjsDir) {
  assertDir(pdfjsDir, 'pdfjs-dist 包目录', FIX_COMMANDS.packages);
  return PDF_WORKERS.map((w) => {
    const src = path.join(pdfjsDir, w.pkgRel);
    assertFile(src, `pdfjs worker（${w.id}）`, FIX_COMMANDS.packages);
    const bytes = fs.statSync(src).size;
    if (bytes === 0) {
      throw missingSourceError(`pdfjs worker 为空文件（${src}）`, FIX_COMMANDS.packages);
    }
    return { ...w, src, bytes };
  });
}

/**
 * libarchive worker + wasm 采集：两文件均需存在且非空，复制到 webview/assets/libarchive/。
 * 缺件/空文件即 fail-fast（附修复命令）——archive 渲染器 tar/7z/rar 路径依赖 worker，
 * 静默缺失会在运行期 404 超时。
 */
export function collectLibarchiveAssets(libarchiveDistDir, webviewDir) {
  assertDir(libarchiveDistDir, 'libarchive.js dist 目录', FIX_COMMANDS.libarchive);
  const planned = [];
  let bytes = 0;
  for (const file of LIBARCHIVE_FILES) {
    const src = path.join(libarchiveDistDir, file);
    assertFile(src, `libarchive 资产 ${file}`, FIX_COMMANDS.libarchive);
    const size = fs.statSync(src).size;
    if (size === 0) {
      throw missingSourceError(`libarchive 资产为空文件（${src}）`, FIX_COMMANDS.libarchive);
    }
    planned.push({ file, src, bytes: size });
    bytes += size;
  }
  const destDir = path.join(webviewDir, LIBARCHIVE_DEST);
  for (const item of planned) copyFile(item.src, path.join(destDir, item.file));
  return {
    dest: LIBARCHIVE_DEST,
    files: planned.map((item) => ({ file: item.file, bytes: item.bytes })),
    bytes
  };
}

/**
 * katex 字体清单：dist/fonts 下 *.woff2（空目录即采集失败——公式排印会退化为无排印 HTML）。
 */
export function listKatexFonts(katexDistDir) {
  assertDir(katexDistDir, 'katex dist 目录', FIX_COMMANDS.packages);
  const fontsDir = path.join(katexDistDir, 'fonts');
  assertDir(fontsDir, 'katex 字体目录', FIX_COMMANDS.packages);
  const fonts = fs.readdirSync(fontsDir)
    .filter((f) => f.endsWith(KATEX_FONT_EXT))
    .sort();
  if (fonts.length === 0) {
    throw missingSourceError(`katex 字体清单为空（${fontsDir}）`, FIX_COMMANDS.packages);
  }
  return fonts;
}

/**
 * 主题裁剪：输出只含 PACKAGED_THEMES 两键（themes.json 214 键全量入包属死重）。
 */
export function trimThemes(themes, keys = PACKAGED_THEMES) {
  if (!themes || typeof themes !== 'object') {
    throw missingSourceError('themes.json 结构不可用', FIX_COMMANDS.themes);
  }
  const out = {};
  for (const key of keys) {
    if (!(key in themes)) {
      throw missingSourceError(`themes.json 缺键「${key}」`, FIX_COMMANDS.themes);
    }
    out[key] = themes[key];
  }
  return out;
}

/** icon 存在性（vsce：缺 icon 字段不报错，填了而文件不在包内才报错） */
export function assertIcon(iconPath) {
  assertFile(iconPath, '扩展图标', FIX_COMMANDS.icon);
  return { path: iconPath, bytes: fs.statSync(iconPath).size };
}

/**
 * 解析 node_modules 内的包目录（katex / pdfjs-dist 由 pnpm 软链入 apps/vscode/node_modules）。
 * - `mode: 'root'`：解析 `<pkg>/package.json` 取包根（pdfjs-dist 无 exports 映射，可解析）。
 * - `mode: 'entry'`：解析包入口后取其所在目录（katex 的 exports 映射不含 './package.json'，
 *   入口 `./dist/katex.js` 所在目录即 katex 的 dist 目录——排印样式与字体都在其下）。
 */
export function resolvePkgDir(pkgName, fromDir, mode = 'root') {
  const dirs = Array.isArray(fromDir) ? fromDir : [fromDir];
  const errors = [];
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    try {
      if (mode === 'root') return path.dirname(req.resolve(`${pkgName}/package.json`));
      return path.dirname(req.resolve(pkgName));
    } catch (err) {
      errors.push(`${dir}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw missingSourceError(
    `包「${pkgName}」未安装（自 ${dirs.join(' / ')} 解析失败）`,
    FIX_COMMANDS.packages
  );
}

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, dereference: true });
}

function copyPlannedFiles(outDir, files) {
  for (const file of files) copyFile(file.src, path.join(outDir, file.destRel));
}

/**
 * svgbob wasm 引擎资产采集（评审 important ⑦）。
 *
 * glue JS（wasm-bindgen 产物，构建期生成、不入库）内以
 * `new URL('svgbob_wasm_bg.wasm', import.meta.url)` 相对定位 wasm——esbuild 不做
 * vite 的资产改写，故 wasm 须**原样落到 glue 所在目录**（webview/ 根：glue 在该目录
 * 的 chunk 内，`import.meta.url` 即 chunk 的 URL）。
 *
 * 形态纪律：
 * - glue 与 wasm 都在 → 复制 wasm 进包（扩展获得完整 svgbob 能力）；
 * - glue 在、wasm 缺 → **fail-fast**（半产物状态：init 必抛，扩展静默降级）；
 * - glue 缺（未跑 `pnpm gen:svgbob-wasm`，构建走条件桩）→ 不采集，扩展按设计降级
 *   （构建不强制 Rust 工具链——评审订正②的既定取舍）。
 *
 * @param {string} genDir svgbob-wasm-gen 目录
 * @param {string} webviewDir 采集目标目录（webview 根）
 * @returns {{packaged: boolean, bytes: number}} 是否入包与字节数
 */
export function collectSvgbobWasm(genDir, webviewDir) {
  const glue = path.join(genDir, ASSET_SOURCES.svgbobGlueFile);
  const wasm = path.join(genDir, ASSET_SOURCES.svgbobWasmFile);
  if (!fs.existsSync(glue)) {
    // 条件桩形态（无 glue）：构建不强制 Rust 工具链——按设计降级
    return { packaged: false, bytes: 0 };
  }
  assertFile(wasm, 'svgbob wasm（glue 已生成，wasm 缺失＝半产物）', FIX_COMMANDS.svgbobWasm);
  const bytes = fs.statSync(wasm).size;
  copyFile(wasm, path.join(webviewDir, ASSET_SOURCES.svgbobWasmFile));
  return { packaged: true, bytes };
}

/**
 * 采集全部资产到 dist/webview（+ dist/media/icon.png + dist/licenses + remote-assets.json）。
 * 返回采集摘要（供构建日志与单测断言）。
 */
export function collectAssets(options = {}) {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const env = options.env ?? process.env;
  const outDir = options.outDir ?? path.join(repoRoot, 'apps/vscode/dist');
  const appDir = path.join(repoRoot, 'apps/vscode');
  const webviewDir = path.join(outDir, 'webview');

  const plan = planAssets({ ...options, repoRoot, env });
  const variant = plan.variant;

  // 变体专属：grammars / queries / foreign / engines（online 全跳过）
  if (plan.grammars) {
    copyPlannedFiles(outDir, plan.grammars.files);
    const manifestDest = path.join(webviewDir, 'assets/grammars/manifest.json');
    fs.mkdirSync(path.dirname(manifestDest), { recursive: true });
    fs.writeFileSync(manifestDest, `${JSON.stringify(plan.grammars.manifest, null, 2)}\n`, 'utf8');
  }
  if (plan.queries) {
    for (const dir of plan.queries.dirs) {
      copyDir(dir.src, path.join(outDir, dir.destRel));
    }
  }
  if (plan.foreign) copyPlannedFiles(outDir, plan.foreign.files);
  if (plan.engines) copyPlannedFiles(outDir, plan.engines.files);

  // runtime wasm
  const runtimeWasm = path.join(repoRoot, ASSET_SOURCES.runtimeWasm);
  assertFile(runtimeWasm, 'tree-sitter runtime wasm', FIX_COMMANDS.runtimeWasm);
  copyFile(runtimeWasm, path.join(webviewDir, 'assets/web-tree-sitter.wasm'));

  // 主题表（裁剪两键）
  const themesPath = path.join(repoRoot, ASSET_SOURCES.themes);
  assertFile(themesPath, 'themes.json', FIX_COMMANDS.themes);
  const themes = JSON.parse(fs.readFileSync(themesPath, 'utf8'));
  const trimmed = trimThemes(themes);
  fs.mkdirSync(path.join(webviewDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(webviewDir, 'assets/themes.json'), `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');

  // pdfjs worker 双分支（pdfjs-dist 是 @bhxch/vviewer-render-doc 的依赖，非扩展直依赖
  // → 自该包目录解析）
  const pdfjsDir = resolvePkgDir('pdfjs-dist', path.join(repoRoot, 'packages/vviewer-render-doc'), 'root');
  const pdfWorkers = planPdfWorkers(pdfjsDir);
  for (const w of pdfWorkers) copyFile(w.src, path.join(webviewDir, w.outRel));

  // libarchive worker + wasm（libarchive.js 是 @bhxch/vviewer-render-archive 的依赖，
  // 非扩展直依赖 → 自该包目录解析；online/offline 同）
  const libarchiveDistDir = path.join(
    resolvePkgDir('libarchive.js', path.join(repoRoot, 'packages/vviewer-render-archive'), 'root'),
    'dist'
  );
  const libarchive = collectLibarchiveAssets(libarchiveDistDir, webviewDir);

  // katex 排印样式 + 字体（扩展直依赖 katex；兜底自 markdown 组合包解析）
  const katexDistDir = resolvePkgDir('katex', [appDir, path.join(repoRoot, 'packages/vviewer-markdown')], 'entry');
  const katexCss = path.join(katexDistDir, 'katex.min.css');
  assertFile(katexCss, 'katex.min.css', FIX_COMMANDS.packages);
  copyFile(katexCss, path.join(webviewDir, 'katex.min.css'));
  // 自包含导出样式（woff2 字体 data URI 内联）——导出单文件用
  fs.writeFileSync(
    path.join(webviewDir, 'katex.export.css'),
    buildKatexExportCss(katexDistDir),
    'utf8'
  );
  const fonts = listKatexFonts(katexDistDir);
  for (const font of fonts) {
    copyFile(path.join(katexDistDir, 'fonts', font), path.join(webviewDir, 'fonts', font));
  }

  // icon（复制进 VSIX 打包根）
  const icon = assertIcon(path.join(repoRoot, ASSET_SOURCES.icon));
  copyFile(icon.path, path.join(outDir, 'media/icon.png'));

  // svgbob wasm 引擎（glue 在 webview/ 根的 chunk 内 → wasm 同目录）
  const svgbob = collectSvgbobWasm(
    path.join(repoRoot, ASSET_SOURCES.svgbobWasm),
    webviewDir
  );

  // 许可 bundle（两版都落 dist/licenses；先清旧目录防 stale 残留）
  const licensesDir = path.join(outDir, 'licenses');
  fs.rmSync(licensesDir, { recursive: true, force: true });
  const licenseWrite = writeLicenseBundle({ outDir: licensesDir, js: plan.licenses.js });
  copyPlannedFiles(outDir, plan.licenses.helix);
  if (plan.licenses.grammarCore) copyPlannedFiles(outDir, plan.licenses.grammarCore);
  if (plan.licenses.foreign) copyPlannedFiles(outDir, plan.licenses.foreign);
  if (plan.licenses.engines) copyPlannedFiles(outDir, plan.licenses.engines);
  copyPlannedFiles(outDir, [plan.licenses.notices]);
  const licenseBytes = assertLicenseDirSize(licensesDir);

  // host 运行期元数据（Task 12 读取 dist/remote-assets.json）
  fs.writeFileSync(
    path.join(outDir, 'remote-assets.json'),
    `${JSON.stringify(plan.remoteAssets, null, 2)}\n`,
    'utf8'
  );

  return {
    variant,
    outDir,
    webviewDir,
    languages: plan.grammars ? plan.grammars.languages.length : 0,
    queryLanguages: plan.queries ? plan.queries.languages.length : 0,
    queryMissing: plan.queries ? plan.queries.missing : [],
    pdfWorkers: pdfWorkers.map((w) => ({ id: w.id, outRel: w.outRel, bytes: w.bytes })),
    libarchive,
    fonts: fonts.length,
    themes: Object.keys(trimmed),
    svgbob,
    foreign: plan.foreign
      ? { files: plan.foreign.files.length, bytes: plan.foreign.bytes }
      : null,
    engines: plan.engines
      ? { ids: plan.engines.ids, files: plan.engines.files.length, bytes: plan.engines.bytes }
      : null,
    licenses: {
      dir: licensesDir,
      bytes: licenseBytes,
      js: licenseWrite.js,
      grammarCore: plan.licenses.grammarCore ? plan.licenses.grammarCore.length : 0,
      foreign: plan.licenses.foreign ? plan.licenses.foreign.length : 0,
      engines: plan.licenses.engines ? plan.licenses.engines.length : 0
    },
    remoteAssets: plan.remoteAssets
  };
}

// CLI 直跑形态：node scripts/collect-assets.mjs [outDir] [--variant online|offline]
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const variant = resolveVariant({ env: process.env, argv });
  let outDir;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--variant') {
      i += 1;
      continue;
    }
    if (arg.startsWith('--variant=') || arg.startsWith('-')) continue;
    outDir = path.resolve(arg);
  }
  const summary = collectAssets({ variant, ...(outDir ? { outDir } : {}) });
  console.log(`[vscode] 资产采集完成（${summary.variant}）：${JSON.stringify(summary)}`);
}
