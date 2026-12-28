// build.mjs — 扩展构建编排（spec H T1）。
//
// 产物（apps/vscode/dist/ 同时是 .vsix 的打包根）：
// - extension.js        host bundle（CJS，vscode 为 external）
// - webview/main.js     webview bundle（ESM + code splitting，chunk-*.js 同目录）
// - webview/highlight-worker.js  tree-sitter 高亮 worker（IIFE 自包含，blob worker 前提）
// - webview/binary-worker.js     hex 解析 worker（IIFE 自包含）
// - webview/pdf/*.mjs   pdfjs worker 双分支（modern/legacy，按能力选支消费）
// - webview/katex.min.css + fonts/  katex 排印样式与字体
// - webview/assets/     online：runtime/themes（无 grammar/queries）；offline：另含 core
//                       grammar / queries / foreign 合并树 / 7 个本地 CDN 引擎
// - webview/assets/libarchive/  libarchive.js worker-bundle.js + libarchive.wasm（两版同）
// - licenses/           第三方许可全文（JS 闭包 + helix MPL；offline 另含 grammar/foreign/engines）
// - THIRD_PARTY_NOTICES.md / remote-assets.json  顶层许可索引与 host 远端资产元数据
// - package.json        VSIX manifest（name 去 scope、main 重写、selector 实跑生成；
//                       offline 独立 ID bhxch.vviewer-vscode-offline / VViewer Offline）
// - .vscodeignore       构建脚本写出（vsce 从**包根**读——放源侧即死资产）
// - README.md / LICENSE / CHANGELOG.md / media/icon.png  vsce 要求项与图标
//
// 变体（Task 13）：`VV_VSCODE_VARIANT=online|offline`（默认 online；CLI 同名 `--variant`
// 参数优先）。`VV_VSCODE_CDN_BASES`/`VV_VSCODE_VERSION` 写入 dist/remote-assets.json，
// 经 esbuild define `__VV_VSCODE_VARIANT__` 注入 host/webview bundle。
//
// 门禁（构建内 fail-fast；统一 ≤ 语义——等号通过，超过即红）：
// - 无未解析 import（metafile 扫描，唯一豁免 = host bundle 的 vscode）
// - dist/ 递归字节预检（online ≤ 100MiB / offline ≤ 1GiB；可 env/arg 覆写）
// - 单产物 licenses/ 目录 ≤ 10MiB
// - vsce package 实包 .vsix 字节 ≤ 50MiB（online）/ ≤ 500MiB（offline）（vsce 三条硬校验随之实跑）

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectAssets } from './scripts/collect-assets.mjs';
import {
  assertGeneratedExtensions,
  buildVsixManifest,
  readSourceManifest,
  runRegistryCollection
} from './scripts/gen-manifest.mjs';
import {
  assertLicenseDirSize,
  assertUnderLimit,
  dirSize,
  resolveDistLimit,
  sizeLimitForVariant
} from './scripts/check-size.mjs';
import { resolveVariant, vsixFileName } from './scripts/variant.mjs';
import {
  katexCssStubPlugin,
  nodeBuiltinStubPlugin,
  svgbobStubPlugin
} from './scripts/build-plugins.mjs';
import { findUnresolvedImports } from './scripts/check-unresolved-imports.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根（apps/vscode → 上溯两级） */
const REPO_ROOT = path.resolve(HERE, '..', '..');
const APP_DIR = HERE;
const DIST_DIR = path.join(APP_DIR, 'dist');
const WEBVIEW_DIR = path.join(DIST_DIR, 'webview');
const OUT_DIR = path.join(APP_DIR, 'out');
const CACHE_DIR = path.join(OUT_DIR, 'build-cache');

/** 合并多份 metafile（供未解析 import 门扫描） */
function mergeMetafiles(parts) {
  const outputs = {};
  const inputs = {};
  for (const part of parts) {
    Object.assign(outputs, part.outputs);
    Object.assign(inputs, part.inputs);
  }
  return { inputs, outputs };
}

/** 生成物数组字面量（生成形态 = 内联 JSON 数组；占位形态 = 空数组） */
const GENERATED_EXT_PLACEHOLDER_RE =
  /GENERATED_EXTENSIONS\s*(?::\s*readonly string\[\]\s*)?=\s*\[([^\]]*)\]/;

/** 占位空集判定：数组字面量为空 → 占位；解析不出数组字面量（形态漂移）→ 同样按不在位 */
function isPlaceholderGeneratedExtensions(src) {
  const m = GENERATED_EXT_PLACEHOLDER_RE.exec(src);
  return m === null || (m[1] ?? '').trim() === '';
}

/**
 * 扩展名清单生成物在位检查（构建源头化 spec F + 评审 important ⑫；口径与 web 侧
 * 一致——spec M16：两侧都对「占位空集」fail-fast，否则同一缺陷在 vscode 侧继续潜伏）。
 *
 * 清单**不入库**：占位（空集）由 `pnpm install` 的 postinstall 钩子写（模块图可解析用），
 * 真实清单由 `pnpm gen:sources` 就地
 * 覆写生成。未跑该步时 selector 只含专有渲染器扩展名（认领面静默缩水）→ 此前只
 * 打告警、构建照过；现升为 fail-fast，错误文案给出双指针修复命令
 * （照 server/grammar-lib/build.rs 缺失提示形态）。文件缺失沿用 gen-manifest 的既有 fail-fast。
 */
function assertGeneratedExtensionsInPlace(repoRoot) {
  const file = assertGeneratedExtensions(repoRoot);
  if (isPlaceholderGeneratedExtensions(fs.readFileSync(file, 'utf8'))) {
    throw new Error(
      '[vscode] 扩展名清单生成物为占位空集——selector 只含专有渲染器扩展名（认领面缩水）。\n' +
        '修复命令：pnpm gen:sources（或 node tools/grammar-builder/gen-sources.mjs --refresh）' +
        '（构建源头化：清单不入库；需联网）'
    );
  }
}

/** 构建四个 bundle（define 注入构建变体，与 src/buildVariant.ts 同契约） */
async function buildBundles(variant) {
  const metafiles = [];
  const define = { __VV_VSCODE_VARIANT__: JSON.stringify(variant) };

  // host bundle（CJS；vscode 为唯一 external）
  const host = await esbuild.build({
    entryPoints: [path.join(APP_DIR, 'src/extension.ts')],
    outfile: path.join(DIST_DIR, 'extension.js'),
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    external: ['vscode'],
    define,
    metafile: true,
    logLevel: 'warning',
    plugins: [svgbobStubPlugin]
  });
  metafiles.push(host.metafile);

  // webview bundle（ESM + code splitting：mermaid/katex/pdfjs 动态 chunk 按需取）
  const webview = await esbuild.build({
    entryPoints: [path.join(APP_DIR, 'src/webview/main.ts')],
    outdir: WEBVIEW_DIR,
    entryNames: '[name]',
    chunkNames: 'chunk-[hash]',
    assetNames: 'asset-[hash]',
    bundle: true,
    format: 'esm',
    splitting: true,
    platform: 'browser',
    target: 'es2022',
    define,
    metafile: true,
    logLevel: 'warning',
    plugins: [svgbobStubPlugin, katexCssStubPlugin, nodeBuiltinStubPlugin]
  });
  metafiles.push(webview.metafile);

  // tree-sitter 高亮 worker（IIFE 自包含——blob worker 无 import 解析能力）
  const highlightWorker = await esbuild.build({
    entryPoints: [path.join(APP_DIR, 'src/webview/highlightWorker.ts')],
    outfile: path.join(WEBVIEW_DIR, 'highlight-worker.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    define,
    metafile: true,
    logLevel: 'warning',
    plugins: [svgbobStubPlugin, nodeBuiltinStubPlugin]
  });
  metafiles.push(highlightWorker.metafile);

  // hex 解析 worker（IIFE 自包含）
  const binaryWorker = await esbuild.build({
    entryPoints: [
      path.join(REPO_ROOT, 'packages/vviewer-render-binary/src/binary.worker.ts')
    ],
    outfile: path.join(WEBVIEW_DIR, 'binary-worker.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    define,
    metafile: true,
    logLevel: 'warning',
    plugins: [nodeBuiltinStubPlugin]
  });
  metafiles.push(binaryWorker.metafile);

  return mergeMetafiles(metafiles);
}

/** 复制 vsce 要求项与图标进打包根 */
function copyPackagingFiles() {
  // nls 文件随包走：打包根的 package.json 保留 %key% 占位（VSCode 客户端按 locale
  // 替换）→ package.nls.json（源语言/缺省）+ package.nls.zh-cn.json（中文）须在包内。
  for (const name of ['README.md', 'LICENSE', 'CHANGELOG.md', 'package.nls.json', 'package.nls.zh-cn.json']) {
    fs.copyFileSync(path.join(APP_DIR, name), path.join(DIST_DIR, name));
  }
}

/** 写 dist/.vscodeignore（vsce 从包根读——源侧建即死资产） */
function writeVscodeIgnore() {
  fs.writeFileSync(
    path.join(DIST_DIR, '.vscodeignore'),
    [
      '# 构建脚本写出（vsce 从包根 dist/ 读取；源侧不建该文件——放源侧即死资产）',
      '**/*.map',
      '**/*.tsbuildinfo',
      ''
    ].join('\n'),
    'utf8'
  );
}

/** vsce package（cwd = 包根 dist/），产出变体 .vsix 并返回其路径 */
function packageVsix(variant) {
  const vsceBin = path.join(APP_DIR, 'node_modules/@vscode/vsce/vsce');
  const vsix = path.join(OUT_DIR, vsixFileName(variant));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  execFileSync(
    process.execPath,
    [vsceBin, 'package', '--no-dependencies', '--out', vsix],
    { cwd: DIST_DIR, stdio: 'inherit' }
  );
  if (!fs.existsSync(vsix)) {
    throw new Error(`[vscode] vsce package 未产出 .vsix（${vsix}）`);
  }
  return vsix;
}

async function main() {
  // 构建变体（env/CLI；默认 online）与变体体积门
  const argv = process.argv.slice(2);
  const variant = resolveVariant({ env: process.env, argv });
  const vsixLimit = sizeLimitForVariant(variant);
  const distLimit = resolveDistLimit({ variant, env: process.env, argv });

  // 生成物前置（扩展名清单与 core 包共用）——缺失即 fail-fast 并提示修复命令
  assertGeneratedExtensions(REPO_ROOT);

  // 干净重建（dist/ 是打包根，残留文件会进 .vsix；构建缓存同理，避免陈旧产物混淆）
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.rmSync(CACHE_DIR, { recursive: true, force: true });
  fs.mkdirSync(WEBVIEW_DIR, { recursive: true });

  const metafile = await buildBundles(variant);

  // 门禁 ①：无未解析 import（唯一豁免 = host bundle 的 vscode）
  const unresolved = findUnresolvedImports(metafile, ['vscode']);
  if (unresolved.length > 0) {
    throw new Error(
      `[vscode] 产物存在未解析 import：${JSON.stringify(unresolved, null, 2)}`
    );
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(path.join(CACHE_DIR, 'metafile.json'), JSON.stringify(metafile), 'utf8');

  // 资产采集（按变体：online 跳过 grammars/queries/foreign/engines；两版都落 licenses）
  const assets = collectAssets({
    repoRoot: REPO_ROOT,
    outDir: DIST_DIR,
    variant,
    env: process.env
  });

  // VSIX manifest（name 去 scope / main 重写 / selector 实跑注册表生成）
  const sourceManifest = readSourceManifest(REPO_ROOT);
  // 版本派生（发布链的**唯一真相源是 tag**）：VV_VSCODE_VERSION 由发布流水线注入
  // （tag 去前缀，见 .github/workflows/vscode-build.yml 的「归一版本与变体」步）；
  // 未注入（本地构建 / 手工 dispatch）→ 用 manifest 自带 version。
  // 源 apps/vscode/package.json 的 version 因此**不必**随 tag 手动同步——过去靠
  // 「一致性门」人工对齐，而该字段自 0.1.0 起从未跟过 tag → 每个 tag 发布都在该门
  // 红（tag=0.1.4 vs manifest=0.1.0）。派生只改内存对象，源文件不动（本地构建
  // 不污染工作区）。
  const derivedVersion = process.env.VV_VSCODE_VERSION?.trim();
  if (derivedVersion) {
    if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(derivedVersion)) {
      throw new Error(
        `[vscode] VV_VSCODE_VERSION 非法（须 semver，如 0.1.5）：${derivedVersion}`
      );
    }
    sourceManifest.version = derivedVersion;
  }
  // 生成物在位检查（构建源头化 spec F + 评审 important ⑫；spec M16 两侧同口径）：
  // 扩展名清单**不入库**：占位（空集）由 `pnpm install` 的 postinstall 钩子写（模块图可解析用），
  // 真实清单由 `pnpm gen:sources`
  // 就地覆写生成——未跑该步时 selector 只含专有渲染器扩展名（认领面静默缩水）→
  // 构建期 fail-fast（此前只告警，构建照过）+ 双指针修复命令
  assertGeneratedExtensionsInPlace(REPO_ROOT);
  const claimed = await runRegistryCollection(REPO_ROOT);
  const vsixManifest = buildVsixManifest(sourceManifest, claimed, { variant });
  fs.writeFileSync(
    path.join(DIST_DIR, 'package.json'),
    `${JSON.stringify(vsixManifest, null, 2)}\n`,
    'utf8'
  );

  copyPackagingFiles();
  writeVscodeIgnore();

  // 门禁 ②：dist/ 递归字节（online ≤ 100MiB / offline ≤ 1GiB；可 env/arg 覆写）
  const distBytes = dirSize(DIST_DIR);
  assertUnderLimit(distBytes, distLimit, `dist/ 递归字节（${variant}）`);

  // 门禁 ③：licenses/ 单产物许可目录 ≤ 10MiB（collectAssets 已断言一次；产物级复检）
  const licenseBytes = assertLicenseDirSize(path.join(DIST_DIR, 'licenses'));

  // 门禁 ④：vsce package 实包字节（online ≤ 50MiB / offline ≤ 500MiB；vsce 硬校验随之实跑）
  const vsix = packageVsix(variant);
  const vsixBytes = fs.statSync(vsix).size;
  assertUnderLimit(vsixBytes, vsixLimit, `.vsix 实包字节（${variant}）`);

  console.log(
    `[vscode] 构建完成（${variant}）：版本 ${vsixManifest.version}${derivedVersion ? '（tag 派生）' : '（manifest 自带）'}｜` +
      `扩展名 ${claimed.extensions.length} 个｜grammar ${assets.languages} 语言｜` +
      `queries ${assets.queryLanguages} 语言｜` +
      (assets.foreign
        ? `foreign ${assets.foreign.files} 文件 ${(assets.foreign.bytes / 1048576).toFixed(1)}MiB｜`
        : '') +
      (assets.engines
        ? `engines ${assets.engines.ids.length} 个 ${(assets.engines.bytes / 1024).toFixed(0)}KiB｜`
        : '') +
      `licenses ${(licenseBytes / 1048576).toFixed(2)}MiB｜` +
      `libarchive ${(assets.libarchive.bytes / 1024).toFixed(0)}KiB｜katex 字体 ${assets.fonts} 个｜` +
      `svgbob ${assets.svgbob.packaged ? `已入包 ${(assets.svgbob.bytes / 1024).toFixed(0)}KiB` : '未生成（围栏降级：需 pnpm gen:svgbob-wasm）'}｜` +
      `dist ${(distBytes / 1048576).toFixed(1)}MiB/${(distLimit / 1048576).toFixed(0)}MiB｜` +
      `vsix ${(vsixBytes / 1048576).toFixed(1)}MiB/${(vsixLimit / 1048576).toFixed(0)}MiB`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
