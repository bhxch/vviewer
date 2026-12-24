// collect-assets.mjs — 扩展离线资产采集（spec H T1）。
//
// 采集契约（计划 T1「资产采集契约」条）：
// - grammar lite 集：源 `apps/web/static/grammars`（构建产物，不入库）→ `dist/webview/assets/grammars/`
//   （34 个 wasm + manifest.json 原样拷贝；manifest 的 `grammars` 键集即语言集）。
// - queries：源 `packages/vviewer-highlight/assets/queries/<lang>/` → `dist/webview/assets/queries/<lang>/`
//   ——**仅** manifest 语言集命中项（canonical 语言名即查询目录名，alias 不另取：
//   引擎按 canonical lang 取查询，packages/vviewer-highlight/src/core-parse.ts:484）。
// - runtime：源 `apps/web/static/web-tree-sitter.wasm` → `dist/webview/assets/web-tree-sitter.wasm`
//   （Parser.init 经 locateFile(joinPath(runtimeDir, 'web-tree-sitter.wasm')) 取用，core-parse.ts:210）。
// - pdfjs worker 双分支：源 `pdfjs-dist/build/pdf.worker.min.mjs` 与
//   `pdfjs-dist/legacy/build/pdf.worker.min.mjs` → `dist/webview/pdf/`（esbuild 不做
//   vite 的裸说明符资产化——packages/vviewer-render-doc/src/pdf.ts:124-127 注释明说该
//   能力是 vite 特有；两支都有消费面，注入按 preferModernBuild() 能力选支）。
// - libarchive worker + wasm：源 `libarchive.js/dist/{worker-bundle.js,libarchive.wasm}`
//   → `dist/webview/assets/libarchive/`（worker 内以 `new URL('libarchive.wasm',
//   import.meta.url)` 相对定位 wasm，故二者必须同目录；与 apps/web vite 拷贝清单同源）。
// - 主题表：源 `packages/vviewer-highlight/assets/themes.json` → 裁剪为 onelight +
//   serika-dark 两键 → `dist/webview/assets/themes.json`。
// - katex：源 `katex/dist/katex.min.css` + `katex/dist/fonts/*.woff2`（20 个；woff/ttf
//   不取——web 端同款取舍）→ `dist/webview/katex.min.css` + `dist/webview/fonts/`。
// - icon：源 `apps/vscode/media/icon.png` → `dist/media/icon.png`（VSIX 打包根相对路径）。
//
// 失败面纪律：**任一源缺失即 fail-fast 并打印可执行修复命令**，不做静默降级
// （缺 grammar = 扩展无高亮，属构建期必须暴露的失败）。

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根（apps/vscode/scripts → 上溯三级） */
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

/** 资产源（相对仓库根） */
export const ASSET_SOURCES = {
  grammars: 'apps/web/static/grammars',
  runtimeWasm: 'apps/web/static/web-tree-sitter.wasm',
  queries: 'packages/vviewer-highlight/assets/queries',
  themes: 'packages/vviewer-highlight/assets/themes.json',
  icon: 'apps/vscode/media/icon.png',
  // svgbob wasm 引擎（glue JS 与 wasm 同目录——glue 经 new URL('svgbob_wasm_bg.wasm',
  // import.meta.url) 相对定位 wasm；构建产物里 glue 在 webview/ 根的 chunk 内，故 wasm
  // 亦须落 webview/ 根（评审 important ⑦：此前只对 glue JS 做条件桩、wasm 从未进包
  // → 运行期 404 → glue init 抛错 → svgbob 围栏在扩展里必然降级）
  svgbobWasm: 'packages/vviewer-render-diagram/src/markdown/svgbob-wasm-gen',
  svgbobWasmFile: 'svgbob_wasm_bg.wasm',
  svgbobGlueFile: 'svgbob_wasm.js'
};

/** 缺件修复命令（构建期报错原文附此，可直接复制执行） */
export const FIX_COMMANDS = {
  grammars:
    'pnpm gen:sources && node tools/grammar-builder/build.mjs --fetch --lite && node tools/grammar-builder/build.mjs --self-build',
  queries: 'pnpm gen:sources',
  runtimeWasm: 'pnpm gen:grammars',
  themes: 'pnpm gen:sources',
  icon: '重新生成 apps/vscode/media/icon.png（PNG，≥128×128；vsce 禁 SVG）',
  packages: 'pnpm install',
  svgbobWasm: 'pnpm gen:svgbob-wasm',
  libarchive: 'pnpm install'
};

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
  fs.cpSync(src, dest, { recursive: true });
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
 * 采集全部资产到 dist/webview（+ dist/media/icon.png）。
 * 返回采集摘要（供构建日志与单测断言）。
 */
export function collectAssets(options = {}) {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const outDir = options.outDir ?? path.join(repoRoot, 'apps/vscode/dist');
  const appDir = path.join(repoRoot, 'apps/vscode');
  const webviewDir = path.join(outDir, 'webview');

  // grammar 集
  const grammarsDir = path.join(repoRoot, ASSET_SOURCES.grammars);
  const { languages } = readGrammarManifest(grammarsDir);
  copyDir(grammarsDir, path.join(webviewDir, 'assets/grammars'));

  // queries（仅 manifest 语言集命中项）
  const queriesDir = path.join(repoRoot, ASSET_SOURCES.queries);
  const { selected, missing } = selectQueryLanguages(languages, queriesDir);
  for (const lang of selected) {
    copyDir(path.join(queriesDir, lang), path.join(webviewDir, 'assets/queries', lang));
  }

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
  // 非扩展直依赖 → 自该包目录解析）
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

  return {
    outDir,
    webviewDir,
    languages: languages.length,
    queryLanguages: selected.length,
    queryMissing: missing,
    pdfWorkers: pdfWorkers.map((w) => ({ id: w.id, outRel: w.outRel, bytes: w.bytes })),
    libarchive,
    fonts: fonts.length,
    themes: Object.keys(trimmed),
    svgbob
  };
}

// CLI 直跑形态：node scripts/collect-assets.mjs [outDir]
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const outDir = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
  const summary = collectAssets(outDir ? { outDir } : {});
  console.log(`[vscode] 资产采集完成：${JSON.stringify(summary)}`);
}
