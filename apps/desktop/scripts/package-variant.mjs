#!/usr/bin/env node
// apps/desktop/scripts/package-variant.mjs
//
// 发布双版本（online / offline）desktop 打包辅助（spec 2026-12-24
// release-variants §5.2/§5.4/§5.7）。三件事：
//   1. plan：dry-run 校验输入并输出目标资源清单、Tauri 配置覆盖与安装包命名；
//   2. stage：落位 sidecar（externalBin triple 命名）、offline grammar 动态库
//      （规范名 staging）并写出 Tauri --config 覆盖文件；
//   3. collect：Tauri 打包后归集安装包，offline 文件名插入 `_offline`。
//
// 布局依据（Tauri v2）：
//   - externalBin 源名（binaries/ 落位）为 vviewer-server-<triple>[.exe]
//     （bundledName）；Tauri 2.13.1 bundler 的 copy_binaries / NSIS
//     generate_binaries_data 会剥离 `-<target-triple>`，安装后实际文件名
//     （installedName）为 vviewer-server[.exe]——sidecar 安装目录/同目录不变式
//     一律以 installedName 为准（deb/AppImage /usr/bin；macOS Contents/MacOS；
//     Windows 安装根 = exe 目录）；
//   - server grammar 加载器只查可执行文件同目录（server/src/grammar_lib.rs
//     candidate_paths），因此 offline 库必须与 sidecar 同目录：
//       · Linux: bundle.linux.deb.files / bundle.linux.appimage.files
//         目的路径 `/usr/bin/<canonical>`；
//       · macOS: bundle.macOS.files 目的路径 `MacOS/<canonical>`；
//       · Windows: resource_dir == exe 目录，bundle.resources 映射目的根
//         `<canonical>`（同时显式映射 web dist 到 `web-dist/`）。
//   - 库规范名：Linux libvviewer-grammars.so / macOS libvviewer-grammars.dylib /
//     Windows vviewer-grammars.dll（Cargo cdylib 产物下划线名在此归一到规范名，
//     server 加载器候选表两者都认）。
//
// CLI：
//   VV_DESKTOP_VARIANT=online|offline node package-variant.mjs plan|stage|collect [options]
//   （`--plan` 等价于 plan 子命令；`--out <file>` 写 JSON 计划/结果；
//     stage 另支持 `--config-out <file>` 写 Tauri 配置覆盖。）
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');
export const DEFAULT_SRC_TAURI_DIR = path.join(REPO_ROOT, 'apps/desktop/src-tauri');

export const VARIANTS = Object.freeze(['online', 'offline']);
export const WEB_DIST_ZIPS = Object.freeze({
  online: 'vviewer-web-dist.zip',
  offline: 'vviewer-web-dist-offline.zip'
});
export const GRAMMAR_LIB_NAMES = Object.freeze({
  linux: 'libvviewer-grammars.so',
  macos: 'libvviewer-grammars.dylib',
  windows: 'vviewer-grammars.dll'
});
const GRAMMAR_LIB_SOURCE_EXTS = Object.freeze({
  linux: '.so',
  macos: '.dylib',
  windows: '.dll'
});
const WEB_DIST_REQUIRED_OFFLINE = Object.freeze([
  'grammars',
  'queries',
  'foreign-assets',
  'engines'
]);
const WEB_DIST_FORBIDDEN_ONLINE = WEB_DIST_REQUIRED_OFFLINE;
const INSTALLER_EXTS = Object.freeze(['.deb', '.AppImage', '.dmg', '.exe']);

function requireNonEmpty(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`缺少必需参数 ${label}`);
  }
  return value.trim();
}

export function parseVariant(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!VARIANTS.includes(value)) {
    throw new Error(
      `VV_DESKTOP_VARIANT 必须为 online|offline（收到 ${JSON.stringify(raw ?? null)}）`
    );
  }
  return value;
}

export function platformFromTriple(triple) {
  const value = requireNonEmpty(triple, '--target-triple');
  if (value.includes('linux')) return 'linux';
  if (value.includes('apple-darwin')) return 'macos';
  if (value.includes('windows')) return 'windows';
  throw new Error(`无法从 target triple 识别桌面平台：${value}`);
}

/// binaries/ 落位源名（externalBin 约定带 target triple；仅用于 stage 源文件）。
export function sidecarFileName(triple) {
  const platform = platformFromTriple(triple);
  return `vviewer-server-${triple}${platform === 'windows' ? '.exe' : ''}`;
}

/// Tauri bundler 安装后的实际 sidecar 文件名：copy_binaries / NSIS
/// generate_binaries_data 对 externalBin 做 `.replace("-<target>", "")`，
/// 剥离 target triple → `vviewer-server`（Windows 追加 `.exe`）。
export function sidecarInstalledName(triple) {
  const platform = platformFromTriple(triple);
  return `vviewer-server${platform === 'windows' ? '.exe' : ''}`;
}

/**
 * 安装包命名架构 token（按格式分开：Tauri Linux 产物 deb 用 Debian 架构名
 * （x86_64→amd64 / aarch64→arm64），AppImage 用 linuxdeploy/AppImage 架构 token
 * （x86_64→amd64 / aarch64→aarch64）；macOS dmg 用 Apple 命名（arm64→aarch64 /
 * x64）；Windows NSIS 用 x64/arm64）。
 */
function archTokenFromTriple(triple, platform, format = '') {
  const arch = triple.split('-')[0];
  if (platform === 'linux') {
    if (arch === 'x86_64') return 'amd64';
    if (arch === 'aarch64') return format === 'deb' ? 'arm64' : 'aarch64';
  } else if (platform === 'macos') {
    if (arch === 'x86_64') return 'x64';
    if (arch === 'aarch64') return 'aarch64';
  } else if (platform === 'windows') {
    if (arch === 'x86_64') return 'x64';
    if (arch === 'aarch64') return 'arm64';
  }
  throw new Error(`桌面安装包命名不支持 target triple 架构：${triple}（platform=${platform}）`);
}

export function offlineInstallerName(name, version) {
  const prefix = `VViewer_${version}_`;
  if (!name.startsWith(prefix)) {
    throw new Error(`安装包文件名不符合 VViewer_${version}_<arch>… 约定：${name}`);
  }
  const rest = name.slice(prefix.length);
  if (rest.startsWith('offline_')) {
    throw new Error(`安装包文件名已带 _offline 标记（拒绝二次改名）：${name}`);
  }
  return `${prefix}offline_${rest}`;
}

export function expectedInstallerNames({ variant, version, targetTriple }) {
  const v = parseVariant(variant);
  const ver = requireNonEmpty(version, '--version');
  const platform = platformFromTriple(targetTriple);
  let names;
  if (platform === 'linux') {
    const debArch = archTokenFromTriple(targetTriple, platform, 'deb');
    const appimageArch = archTokenFromTriple(targetTriple, platform, 'appimage');
    names = [`VViewer_${ver}_${debArch}.deb`, `VViewer_${ver}_${appimageArch}.AppImage`];
  } else if (platform === 'macos') {
    const arch = archTokenFromTriple(targetTriple, platform, 'dmg');
    names = [`VViewer_${ver}_${arch}.dmg`];
  } else {
    const arch = archTokenFromTriple(targetTriple, platform, 'exe');
    names = [`VViewer_${ver}_${arch}-setup.exe`];
  }
  return v === 'offline' ? names.map((n) => offlineInstallerName(n, ver)) : names;
}

function assertFile(filePath, label) {
  if (!existsSync(filePath)) {
    throw new Error(`${label} 不存在：${filePath}`);
  }
  const st = statSync(filePath);
  if (!st.isFile()) {
    throw new Error(`${label} 不是普通文件：${filePath}`);
  }
  return st;
}

function assertDirNonEmpty(dirPath, label) {
  if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
    throw new Error(`${label} 目录缺失：${dirPath}`);
  }
  if (readdirSync(dirPath).length === 0) {
    throw new Error(`${label} 目录为空：${dirPath}`);
  }
}

/** 递归列出目录内文件相对路径（/ 分隔；缺失返回 []） */
function listFilesRelative(dir, relBase = '') {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase === '' ? entry.name : `${relBase}/${entry.name}`;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRelative(full, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out.sort();
}

export function validateWebDist(variant, dir) {
  const v = parseVariant(variant);
  const webDir = path.resolve(requireNonEmpty(dir, '--web-dist'));
  if (!existsSync(webDir) || !statSync(webDir).isDirectory()) {
    throw new Error(`web dist 目录不存在：${webDir}`);
  }
  if (!existsSync(path.join(webDir, 'index.html'))) {
    throw new Error(`web dist 缺 index.html：${webDir}`);
  }
  // 许可目录随两种变体构建产出（spec §5.5）；缺失易造成发布后许可链接 404
  assertDirNonEmpty(path.join(webDir, 'licenses'), 'web dist licenses');
  if (v === 'offline') {
    for (const sub of WEB_DIST_REQUIRED_OFFLINE) {
      assertDirNonEmpty(path.join(webDir, sub), `offline web dist ${sub}`);
    }
    // 与 web-release-gate 同口径：engines/ 下任意相对路径命中 /bytefield/i 即拒
    // （不限于 bytefield-svg.mjs 精确文件名/顶层）
    const bytefieldHits = listFilesRelative(path.join(webDir, 'engines')).filter((rel) =>
      /bytefield/i.test(rel)
    );
    if (bytefieldHits.length > 0) {
      throw new Error(
        `offline web dist 不得包含 bytefield-svg（EPL-2.0 排除，/bytefield/i）：` +
          `${bytefieldHits.map((rel) => path.join(webDir, 'engines', rel)).join(', ')}`
      );
    }
  } else {
    for (const sub of WEB_DIST_FORBIDDEN_ONLINE) {
      if (existsSync(path.join(webDir, sub))) {
        throw new Error(
          `online web dist 不得包含离线资产目录 ${sub}/（变体构筑错配？）：${webDir}`
        );
      }
    }
  }
  return webDir;
}

function readTauriConfVersion(srcTauriDir) {
  const confPath = path.join(srcTauriDir, 'tauri.conf.json');
  if (!existsSync(confPath)) {
    throw new Error(`缺少 --version 且无法读取 ${confPath}`);
  }
  let conf;
  try {
    conf = JSON.parse(readFileSync(confPath, 'utf8'));
  } catch (e) {
    throw new Error(`解析 ${confPath} 失败：${e.message}`, { cause: e });
  }
  if (typeof conf.version !== 'string' || conf.version.trim() === '') {
    throw new Error(`${confPath} 缺 version 字段；请显式传 --version`);
  }
  return conf.version.trim();
}

function packageDirOf(dest) {
  const dir = path.posix.dirname(dest.replaceAll('\\', '/'));
  return dir === '.' ? '' : dir;
}

function trailingSep(dir) {
  return dir.endsWith('/') || dir.endsWith('\\') ? dir : `${dir}${path.sep}`;
}

/**
 * 纯计划：校验输入并返回目标资源清单 / Tauri 配置覆盖 / 预期安装包名。
 * 不写入任何文件（供 plan 与测试使用）。
 */
export function planVariant(options = {}) {
  const variant = parseVariant(options.variant);
  const targetTriple = requireNonEmpty(options.targetTriple, '--target-triple');
  const platform = platformFromTriple(targetTriple);
  const srcTauriDir = path.resolve(options.srcTauriDir ?? DEFAULT_SRC_TAURI_DIR);
  const version = options.version
    ? requireNonEmpty(String(options.version), '--version')
    : readTauriConfVersion(srcTauriDir);

  const sidecarSource = path.resolve(requireNonEmpty(options.sidecar, '--sidecar'));
  assertFile(sidecarSource, 'sidecar 二进制');

  const webBuildTarget = path.resolve(srcTauriDir, '../../web/build');
  const webDistDir = validateWebDist(variant, options.webDist ?? webBuildTarget);
  if (path.resolve(webDistDir) !== path.resolve(webBuildTarget)) {
    throw new Error(
      `--web-dist 必须指向 tauri.conf.json resources 源路径 ${webBuildTarget}（当前 ${webDistDir}）；` +
        'release 流程应先把对应变体 zip 解包到 apps/web/build'
    );
  }

  const bundledName = sidecarFileName(targetTriple);
  const installedName = sidecarInstalledName(targetTriple);
  const sidecarTarget = path.join(srcTauriDir, 'binaries', bundledName);
  const sidecarPackageDestination =
    platform === 'linux'
      ? `/usr/bin/${installedName}`
      : platform === 'macos'
        ? `MacOS/${installedName}`
        : installedName;

  let grammarLib;
  let configOverride = { version };
  let webResourceDestination;

  if (variant === 'online') {
    if (options.grammarLib !== undefined && options.grammarLib !== null && options.grammarLib !== '') {
      throw new Error('online 变体不得指定 --grammar-lib（online 不打包语法库，spec §5.3）');
    }
    grammarLib = {
      included: false,
      source: null,
      canonicalName: null,
      stagedPath: null,
      packageDestinations: [],
      sameDirAsSidecar: null
    };
    // 与既有 tauri.conf.json resources 列表 `../../web/build/` 归一化落盘位置一致
    webResourceDestination = '_up_/_up_/web/build';
  } else {
    const libSource = path.resolve(requireNonEmpty(options.grammarLib, '--grammar-lib'));
    const libStat = assertFile(libSource, 'grammar 动态库');
    if (libStat.size === 0) {
      throw new Error(`grammar 动态库为空文件：${libSource}`);
    }
    const expectedExt = GRAMMAR_LIB_SOURCE_EXTS[platform];
    if (path.extname(libSource).toLowerCase() !== expectedExt) {
      throw new Error(
        `grammar 动态库扩展名与目标平台 ${platform} 不符（期望 ${expectedExt}）：${libSource}`
      );
    }
    const canonicalName = GRAMMAR_LIB_NAMES[platform];
    const stagingDir = path.join(srcTauriDir, 'variant-staging', 'offline');
    const stagedPath = path.join(stagingDir, canonicalName);
    const libDestination =
      platform === 'linux'
        ? `/usr/bin/${canonicalName}`
        : platform === 'macos'
          ? `MacOS/${canonicalName}`
          : canonicalName;
    grammarLib = {
      included: true,
      source: libSource,
      canonicalName,
      stagedPath,
      packageDestinations: [libDestination],
      sameDirAsSidecar: packageDirOf(libDestination) === packageDirOf(sidecarPackageDestination)
    };
    if (!grammarLib.sameDirAsSidecar) {
      // 编程错误防线：三平台映射都必须让库与 sidecar 同目录（server 加载器只查 exe 目录）
      throw new Error(
        `grammar 动态库目的目录 ${packageDirOf(libDestination)} 与 sidecar 目录 ` +
          `${packageDirOf(sidecarPackageDestination)} 不一致`
      );
    }
    if (platform === 'linux') {
      configOverride.bundle = {
        linux: {
          deb: { files: { [libDestination]: stagedPath } },
          appimage: { files: { [libDestination]: stagedPath } }
        }
      };
      webResourceDestination = '_up_/_up_/web/build';
    } else if (platform === 'macos') {
      configOverride.bundle = {
        macOS: { files: { [libDestination]: stagedPath } }
      };
      webResourceDestination = '_up_/_up_/web/build';
    } else {
      // Windows resource_dir == exe 目录；resources map 覆盖基 config 的列表，须同时
      // 显式映射 web dist 到 `web-dist/`（main.rs resolve_web_dist 首选该相对路径）
      configOverride.bundle = {
        resources: {
          [trailingSep(webDistDir)]: 'web-dist',
          [stagedPath]: canonicalName
        }
      };
      webResourceDestination = 'web-dist';
    }
  }

  const targetResources = [
    {
      kind: 'web-dist',
      source: webDistDir,
      destination: webResourceDestination,
      bundledVia:
        variant === 'offline' && platform === 'windows'
          ? 'bundle.resources override map'
          : 'bundle.resources list (tauri.conf.json)'
    },
    {
      kind: 'sidecar',
      source: sidecarSource,
      destination: sidecarPackageDestination,
      bundledVia: 'bundle.externalBin'
    }
  ];
  if (grammarLib.included) {
    targetResources.push({
      kind: 'grammar-lib',
      source: grammarLib.stagedPath,
      originalSource: grammarLib.source,
      destination: grammarLib.packageDestinations[0],
      sameDirAsSidecar: grammarLib.sameDirAsSidecar,
      bundledVia:
        platform === 'windows'
          ? 'bundle.resources override map'
          : `bundle.${platform}.files`
    });
  }

  return {
    variant,
    version,
    targetTriple,
    platform,
    srcTauriDir,
    webDist: {
      zipAsset: WEB_DIST_ZIPS[variant],
      dir: webDistDir,
      webBuildTarget,
      resourceDestination: webResourceDestination
    },
    sidecar: {
      source: sidecarSource,
      bundledName,
      installedName,
      target: sidecarTarget,
      packageDestination: sidecarPackageDestination
    },
    grammarLib,
    targetResources,
    tauriConfigOverride: configOverride,
    installerNames: expectedInstallerNames({ variant, version, targetTriple })
  };
}

function writeJsonFile(filePath, value) {
  const resolved = path.resolve(filePath);
  mkdirSync(path.dirname(resolved), { recursive: true });
  writeFileSync(resolved, `${JSON.stringify(value, null, 2)}\n`);
}

function copyPreserveMode(source, target) {
  mkdirSync(path.dirname(target), { recursive: true });
  if (path.resolve(source) === path.resolve(target)) return;
  copyFileSync(source, target);
  chmodSync(target, statSync(source).mode & 0o777);
}

/**
 * 落位 sidecar /（offline）grammar 库 staging，并可选写出 Tauri 配置覆盖 JSON。
 */
export function stageVariant(options = {}) {
  const plan = planVariant(options);
  copyPreserveMode(plan.sidecar.source, plan.sidecar.target);

  const offlineStagingDir = path.join(plan.srcTauriDir, 'variant-staging', 'offline');
  if (plan.grammarLib.included) {
    copyPreserveMode(plan.grammarLib.source, plan.grammarLib.stagedPath);
  } else {
    // online 不留陈旧 offline staging（避免人工误引用/误打包）
    rmSync(offlineStagingDir, { recursive: true, force: true });
  }

  if (options.configOut) {
    writeJsonFile(options.configOut, plan.tauriConfigOverride);
  }
  if (options.out) {
    writeJsonFile(options.out, plan);
  }
  return plan;
}

function walkInstallerFiles(dir, acc) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Tauri AppImage bundler 把下载的 linuxdeploy 工具留在 appimage/tools/（*.AppImage）：
      // 不是安装包，不得归集（offline 改名校验会拒、online 会把工具混入 dist/Release 资产）。
      if (entry.name === 'tools') continue;
      walkInstallerFiles(full, acc);
    } else if (entry.isFile() && INSTALLER_EXTS.some((ext) => entry.name.endsWith(ext))) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * 归集 Tauri bundle 目录内的安装包到 dist；offline 文件名插入 `_offline`。
 */
export function collectInstallers(options = {}) {
  const variant = parseVariant(options.variant);
  const version = options.version
    ? requireNonEmpty(String(options.version), '--version')
    : readTauriConfVersion(path.resolve(options.srcTauriDir ?? DEFAULT_SRC_TAURI_DIR));
  const bundleDir = path.resolve(requireNonEmpty(options.bundleDir, '--bundle-dir'));
  if (!existsSync(bundleDir) || !statSync(bundleDir).isDirectory()) {
    throw new Error(`Tauri bundle 目录不存在：${bundleDir}`);
  }
  const distDir = path.resolve(options.distDir ?? path.join(REPO_ROOT, 'dist'));

  const sources = walkInstallerFiles(bundleDir, []).sort();
  if (sources.length === 0) {
    throw new Error(`bundle 目录内未找到安装包（${INSTALLER_EXTS.join('/')}）：${bundleDir}`);
  }

  mkdirSync(distDir, { recursive: true });
  const seen = new Set();
  const files = [];
  for (const source of sources) {
    const base = path.basename(source);
    let name;
    if (variant === 'offline') {
      name = offlineInstallerName(base, version);
    } else {
      if (base.includes('_offline_')) {
        throw new Error(`online 归集发现带 _offline 标记的安装包：${base}`);
      }
      name = base;
    }
    if (seen.has(name)) {
      throw new Error(`归集后文件名冲突：${name}（源 ${source}）`);
    }
    seen.add(name);
    copyFileSync(source, path.join(distDir, name));
    files.push({ source, name });
  }
  return { variant, version, bundleDir, distDir, files };
}

const FLAG_TO_OPTION = Object.freeze({
  variant: 'variant',
  'target-triple': 'targetTriple',
  sidecar: 'sidecar',
  'grammar-lib': 'grammarLib',
  'web-dist': 'webDist',
  version: 'version',
  'src-tauri': 'srcTauriDir',
  out: 'out',
  'config-out': 'configOut',
  'bundle-dir': 'bundleDir',
  'dist-dir': 'distDir'
});

function usage() {
  return [
    '用法（VV_DESKTOP_VARIANT=online|offline）：',
    '  node package-variant.mjs plan   [--target-triple T] --sidecar PATH --web-dist DIR [--grammar-lib PATH] --version V --src-tauri DIR [--out FILE] [--config-out FILE]',
    '  node package-variant.mjs stage  [--target-triple T] --sidecar PATH --web-dist DIR [--grammar-lib PATH] --version V --src-tauri DIR [--out FILE] --config-out FILE',
    '  node package-variant.mjs collect --bundle-dir DIR --dist-dir DIR --version V [--src-tauri DIR] [--out FILE]',
    '  node package-variant.mjs --plan ...   （等同 plan）'
  ].join('\n');
}

export function parseCli(argv) {
  let command = null;
  let help = false;
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--plan') {
      if (command !== null) {
        throw new Error(`子命令冲突：--plan 与 ${command}（只能指定一个）\n${usage()}`);
      }
      command = 'plan';
      continue;
    }
    if (arg.startsWith('--')) {
      let key = arg.slice(2);
      let value;
      const eq = key.indexOf('=');
      if (eq >= 0) {
        value = key.slice(eq + 1);
        key = key.slice(0, eq);
      } else {
        const next = argv[i + 1];
        // 下一项形似新参数（--foo）视为缺值，避免把 --web-dist 吃掉当 --sidecar 的值；
        // 确需以 -- 开头的值用 --flag=<value> 形态。
        if (next === undefined || next.startsWith('--')) {
          throw new Error(
            `参数 --${key} 缺少取值（下一项 ${next === undefined ? '<EOF>' : next}；如确为以 -- 开头的值请用 --${key}=<value>）`
          );
        }
        value = next;
        i += 1;
      }
      const option = FLAG_TO_OPTION[key];
      if (!option) throw new Error(`未知参数 --${key}\n${usage()}`);
      if (value === undefined) throw new Error(`参数 --${key} 缺少取值`);
      options[option] = value;
      continue;
    }
    if (!command) {
      command = arg;
      continue;
    }
    throw new Error(`子命令冲突/多余的位置参数：${arg}（已指定 ${command}）\n${usage()}`);
  }
  if (help) return { command: 'help', options };
  return { command, options };
}

function main() {
  const { command, options } = parseCli(process.argv.slice(2));
  if (command === 'help') {
    console.log(usage());
    return;
  }
  const cmd = command ?? 'plan';
  const variant = parseVariant(options.variant ?? process.env.VV_DESKTOP_VARIANT);
  const args = { ...options, variant };

  if (cmd === 'plan') {
    const plan = planVariant(args);
    if (options.out) writeJsonFile(options.out, plan);
    if (options.configOut) writeJsonFile(options.configOut, plan.tauriConfigOverride);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (cmd === 'stage') {
    const plan = stageVariant(args);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (cmd === 'collect') {
    const result = collectInstallers(args);
    if (options.out) writeJsonFile(options.out, result);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  throw new Error(`未知子命令 ${cmd}\n${usage()}`);
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    main();
  } catch (error) {
    console.error(`[desktop-variant] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
