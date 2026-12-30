#!/usr/bin/env node
// plan-release-assets.mjs — Release 资产矩阵单一事实源（spec 2026-12-24 §5.2 / Task 17）。
//
// 纯函数面：
// - `planReleaseAssets({ version })` 生成 §5.2 全量资产清单（core / offline / gpl /
//   gpl-source 四类）；桌面在线/离线安装包命名与 Task 16
//   apps/desktop/scripts/package-variant.mjs 的 expectedInstallerNames 一致（单测交叉校验）。
// - `validateReleasePlan(plan, { version })` 校验：必备资产齐备、无重名、无旧
//   `grammar-wasm.tar.zst`、copyleft 资产不得进入 core 分类、版本不漂移。
// - `isCopyleftReleaseAsset(asset)`：gpl / gpl-source 类别为 copyleft 资产。
//
// CLI（release job 上传前校验）：
//   node tools/release-assets/plan-release-assets.mjs --version <semver> [--release-dir <dir>]
//     [--allow-missing-online-vsix]
// 输出 JSON 计划；校验失败退出码 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RELEASE_ASSET_CATEGORIES = Object.freeze(['core', 'offline', 'gpl', 'gpl-source']);

/** spec §8 体积/许可硬门限（MiB；与 check-size.mjs / web-release-gate / check-release-gates 同源） */
export const RELEASE_SIZE_GATES_MIB = Object.freeze({
  vscodeOnline: 50,
  vscodeOffline: 500,
  webOnline: 40,
  webOffline: 500,
  serverBinary: 80,
  grammarLib: 300,
  offlineServerTar: 600,
  desktopOnline: 150,
  desktopOffline: 600,
  gplPackage: 50,
  gplRenderersPackage: 60,
  gplRenderersSource: 150,
  gplRenderersNpm: 200,
  licenseDir: 10
});

/** §5.2 静态资产名（与版本无关的固定名） */
export const REQUIRED_CORE_ASSETS = Object.freeze([
  'vviewer-linux-x86_64',
  'libvviewer-grammars-linux-x86_64.so',
  'vviewer-web-dist.zip',
  'grammar-wasm-core.tar.zst'
]);

/** online / offline 必须成对出现（任一缺失即矩阵不完整） */
export const COPRESENT_GROUPS = Object.freeze([
  { name: 'server 主体', categories: ['core', 'offline'] },
  { name: 'web dist', categories: ['core', 'offline'] },
  { name: 'vsix', categories: ['core', 'offline'] },
  { name: 'grammar-wasm', categories: ['core', 'gpl', 'gpl-source'] },
  { name: 'gpl-renderers', categories: ['gpl', 'gpl-source'] }
]);

/** 桌面平台矩阵（与 release.yml desktop job 的 triple / artifact 对齐） */
const DESKTOP_PLATFORMS = Object.freeze([
  { triple: 'x86_64-unknown-linux-gnu', artifact: 'linux-x86_64', arch: 'amd64', platform: 'linux' },
  { triple: 'aarch64-apple-darwin', artifact: 'macos-aarch64', arch: 'aarch64', platform: 'macos' },
  { triple: 'x86_64-apple-darwin', artifact: 'macos-x86_64', arch: 'x64', platform: 'macos' },
  { triple: 'x86_64-pc-windows-msvc', artifact: 'windows-x64', arch: 'x64', platform: 'windows' }
]);

export const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

function assertVersion(version) {
  if (typeof version !== 'string' || !SEMVER_RE.test(version)) {
    throw new Error(
      `plan-release-assets: --version 须为合法 semver（无 v 前缀，如 0.1.5）：${JSON.stringify(version ?? null)}`
    );
  }
  return version;
}

/** 桌面安装包名（与 Task 16 expectedInstallerNames 同规则：offline 在版本号后插入 `_offline_`） */
export function desktopInstallerNames(version, variant, platform) {
  assertVersion(version);
  if (variant !== 'online' && variant !== 'offline') {
    throw new Error(`plan-release-assets: 未知桌面变体：${variant}`);
  }
  const prefix = `VViewer_${version}_`;
  let base;
  if (platform === 'linux') {
    base = [`${prefix}amd64.deb`, `${prefix}amd64.AppImage`];
  } else if (platform === 'macos') {
    base = [`${prefix}aarch64.dmg`, `${prefix}x64.dmg`];
  } else if (platform === 'windows') {
    base = [`${prefix}x64-setup.exe`];
  } else {
    throw new Error(`plan-release-assets: 未知桌面平台：${platform}`);
  }
  if (variant === 'online') return base;
  return base.map((n) => `${prefix}offline_${n.slice(prefix.length)}`);
}

function desktopAssetNamesFor(version, variant, platform) {
  // 命名单源 = desktopInstallerNames（不再重复拼 mac prefix/offline 名）；mac 每平台矩阵项
  // 只产自己架构那一份 dmg，按 arch 过滤
  const names = desktopInstallerNames(version, variant, platform.platform);
  if (platform.platform === 'macos') {
    return names.filter((name) => name.includes(`_${platform.arch}.dmg`));
  }
  return names;
}

/**
 * 生成 §5.2 资产清单。
 * @param {{ version: string }} options
 */
export function planReleaseAssets({ version }) {
  const v = assertVersion(version);
  /** @type {Array<{ name: string, category: string, copyleft: boolean, source: string, note?: string }>} */
  const assets = [];
  const add = (name, category, source, note) => {
    assets.push({ name, category, copyleft: category.startsWith('gpl'), source, ...(note ? { note } : {}) });
  };

  // core（online 默认资产）
  add('vviewer-linux-x86_64', 'core', 'artifacts/vviewer-linux-x86_64/vviewer-linux-x86_64');
  add(
    'libvviewer-grammars-linux-x86_64.so',
    'core',
    'artifacts/grammar-lib-linux-x86_64/libvviewer-grammars.so'
  );
  add('vviewer-web-dist.zip', 'core', 'artifacts/web-dist-online/vviewer-web-dist.zip');
  add(`vviewer-vscode-${v}.vsix`, 'core', 'artifacts/vsix-online/vviewer-vscode.vsix');
  add('grammar-wasm-core.tar.zst', 'core', 'artifacts/grammar-assets/grammar-wasm-core.tar.zst');
  add(
    `vviewer-rust-licenses-${v}.tar.zst`,
    'core',
    'artifacts/rust-licenses/rust + manifest.json',
    'Rust crate 许可全文（cargo metadata 运行时闭包；覆盖 server/grammar-lib/desktop 壳）'
  );
  for (const p of DESKTOP_PLATFORMS) {
    for (const name of desktopAssetNamesFor(v, 'online', p)) {
      add(name, 'core', `artifacts/desktop-${p.artifact}-online/${name}`);
    }
  }

  // offline 专用资产
  add(
    'vviewer-offline-linux-x86_64.tar.zst',
    'offline',
    'release:artifacts/vviewer-linux-x86_64/vviewer-linux-x86_64+artifacts/grammar-lib-linux-x86_64/libvviewer-grammars.so+artifacts/web-dist-offline/vviewer-web-dist-offline.zip'
  );
  add(
    'vviewer-web-dist-offline.zip',
    'offline',
    'artifacts/web-dist-offline/vviewer-web-dist-offline.zip'
  );
  add(
    `vviewer-vscode-offline-${v}.vsix`,
    'offline',
    'artifacts/vsix-offline/vviewer-vscode-offline.vsix'
  );
  for (const p of DESKTOP_PLATFORMS) {
    for (const name of desktopAssetNamesFor(v, 'offline', p)) {
      add(name, 'offline', `artifacts/desktop-${p.artifact}-offline/${name}`);
    }
  }

  // GPL 可选包与对应源码（同一 tag 同 Release）
  add(
    `vviewer-grammars-gpl-${v}.tar.zst`,
    'gpl',
    `artifacts/grammar-assets/vviewer-grammars-gpl-${v}.tar.zst`,
    'GPL 可选 grammar 包（grammars/queries/LICENSES/SOURCE-MANIFEST）'
  );
  add(
    `vviewer-grammars-gpl-source-${v}.tar.zst`,
    'gpl-source',
    `artifacts/grammar-assets/vviewer-grammars-gpl-source-${v}.tar.zst`,
    'GPL 对应源码与构建输入（GPLv3 §6(d) 同渠道履约）'
  );
  add(
    `vviewer-gpl-renderers-${v}.tar.zst`,
    'gpl',
    `artifacts/gpl-renderers-assets/vviewer-gpl-renderers-${v}.tar.zst`,
    'GPL 可选 CAD/3D 渲染器包（dist/assets/LICENSES/manifest）'
  );
  add(
    `vviewer-gpl-renderers-source-${v}.tar.zst`,
    'gpl-source',
    `artifacts/gpl-renderers-assets/vviewer-gpl-renderers-source-${v}.tar.zst`,
    'GPL 可选 CAD/3D 渲染器对应源码（GPLv3 §6(d) 同渠道履约）'
  );

  return {
    version: v,
    categories: [...RELEASE_ASSET_CATEGORIES],
    assets,
    byCategory: Object.fromEntries(
      RELEASE_ASSET_CATEGORIES.map((c) => [c, assets.filter((a) => a.category === c).map((a) => a.name)])
    )
  };
}

/** 是否 copyleft 资产（GPL 可选包及其源码；core/offline 宽松+MPL 集不属 copyleft 资产） */
export function isCopyleftReleaseAsset(asset) {
  if (!asset || typeof asset !== 'object') return false;
  if (asset.copyleft === true) return true;
  return asset.category === 'gpl' || asset.category === 'gpl-source';
}

/**
 * 校验计划（纯函数）。
 * @param {{ version?: string, assets: Array<{ name: string, category: string, copyleft?: boolean }> }} plan
 * @param {{ version: string }} options
 * @returns {string[]} 问题清单（空 = 通过）
 */
export function validateReleasePlan(plan, { version }) {
  const problems = [];
  const expectedVersion = assertVersion(version);
  if (!plan || !Array.isArray(plan.assets)) return ['资产计划缺少 assets 数组'];
  if (plan.version !== expectedVersion) {
    problems.push(`资产版本漂移：plan.version=${plan.version} ≠ 期望 ${expectedVersion}`);
  }

  const names = [];
  for (const asset of plan.assets) {
    if (!asset || typeof asset.name !== 'string' || typeof asset.category !== 'string') {
      problems.push(`非法资产条目：${JSON.stringify(asset)}`);
      continue;
    }
    names.push(asset.name);
    if (!RELEASE_ASSET_CATEGORIES.includes(asset.category)) {
      problems.push(`资产 ${asset.name} 分类非法：${asset.category}`);
    }
    if (asset.category === 'core' && isCopyleftReleaseAsset(asset)) {
      problems.push(`copyleft 资产不得进入 core 分类：${asset.name}`);
    }
    if (asset.category === 'core' && /gpl/i.test(asset.name)) {
      problems.push(`core 分类资产名含 gpl：${asset.name}`);
    }
    if (asset.category === 'core' && /offline/i.test(asset.name)) {
      problems.push(`core 分类混入 offline 资产：${asset.name}`);
    }
    if (asset.name === 'grammar-wasm.tar.zst') {
      problems.push('旧资产 grammar-wasm.tar.zst 不得再产出（替代为 grammar-wasm-core.tar.zst）');
    }
  }

  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  for (const d of [...new Set(dupes)]) problems.push(`重复资产名：${d}`);

  const expected = planReleaseAssets({ version: expectedVersion });
  const expectedNames = new Set(expected.assets.map((a) => a.name));
  for (const n of expectedNames) {
    if (!names.includes(n)) problems.push(`缺资产：${n}`);
  }
  const actualNames = new Set(names);
  for (const n of actualNames) {
    if (!expectedNames.has(n) && n !== 'grammar-wasm.tar.zst') {
      problems.push(`未在 §5.2 矩阵登记的资产：${n}`);
    }
  }

  for (const group of COPRESENT_GROUPS) {
    for (const category of group.categories) {
      if (!plan.assets.some((a) => a.category === category)) {
        problems.push(`${group.name} 缺 ${category} 类资产`);
      }
    }
  }
  return problems;
}

/**
 * 校验实际组装出的 Release 资产目录与本版本计划完全一致：计划内资产逐项在场（可放行
 * NPM_SCOPE 未配置时的 online vsix），目录内不得有未登记资产。
 * @param {string} releaseDir
 * @param {{ version: string, allowMissingOnlineVsix?: boolean }} options
 * @returns {string[]} 问题清单（空 = 通过）
 */
export function validateReleaseDir(releaseDir, { version, allowMissingOnlineVsix = false }) {
  const problems = [];
  const v = assertVersion(version);
  if (!releaseDir || !fs.existsSync(releaseDir) || !fs.statSync(releaseDir).isDirectory()) {
    return [`Release 资产目录缺失：${releaseDir}`];
  }
  const expected = planReleaseAssets({ version: v });
  const expectedNames = new Set(expected.assets.map((a) => a.name));
  const actualNames = new Set(
    fs
      .readdirSync(releaseDir, { withFileTypes: true })
      .filter((e) => e.isFile() || e.isSymbolicLink())
      .map((e) => e.name)
  );
  const onlineVsix = `vviewer-vscode-${v}.vsix`;
  for (const name of expectedNames) {
    if (actualNames.has(name)) continue;
    if (allowMissingOnlineVsix && name === onlineVsix) continue;
    problems.push(`Release 资产目录缺计划资产：${name}`);
  }
  for (const name of actualNames) {
    if (!expectedNames.has(name)) problems.push(`Release 资产目录含未登记资产：${name}`);
  }
  return problems;
}

/** 解析 CLI 参数（--version / --version= / --release-dir / --allow-missing-online-vsix） */
export function parseReleaseAssetsArgs(argv = []) {
  let version = '';
  let releaseDir = null;
  let allowMissingOnlineVsix = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('plan-release-assets: --version 缺少参数值');
      version = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--version=')) {
      version = arg.slice('--version='.length);
      continue;
    }
    if (arg === '--release-dir' || arg.startsWith('--release-dir=')) {
      if (arg.includes('=')) releaseDir = arg.slice(arg.indexOf('=') + 1);
      else {
        const value = argv[i + 1];
        if (value === undefined || value.startsWith('--')) {
          throw new Error('plan-release-assets: --release-dir 缺少参数值');
        }
        releaseDir = value;
        i += 1;
      }
      continue;
    }
    if (arg === '--allow-missing-online-vsix') {
      allowMissingOnlineVsix = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      return { version: '0.0.0', help: true, releaseDir: null, allowMissingOnlineVsix: false };
    }
    throw new Error(`plan-release-assets: 未知参数：${arg}`);
  }
  if (version.trim() === '') {
    throw new Error('plan-release-assets: 缺少 --version <semver>');
  }
  assertVersion(version);
  return { version, releaseDir, allowMissingOnlineVsix };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const { version, help, releaseDir, allowMissingOnlineVsix } = parseReleaseAssetsArgs(
      process.argv.slice(2)
    );
    if (help) {
      console.log(
        '用法：node tools/release-assets/plan-release-assets.mjs --version <semver> [--release-dir <dir>] [--allow-missing-online-vsix]'
      );
    } else {
      const plan = planReleaseAssets({ version });
      const problems = [
        ...validateReleasePlan(plan, { version }),
        ...(releaseDir
          ? validateReleaseDir(releaseDir, { version, allowMissingOnlineVsix })
          : [])
      ];
      if (problems.length > 0) {
        console.error('[plan-release-assets] 资产矩阵校验不通过：');
        for (const p of problems) console.error(`  - ${p}`);
        process.exitCode = 1;
      } else {
        console.log(
          `[plan-release-assets] ${version}：${plan.assets.length} 个资产（` +
            RELEASE_ASSET_CATEGORIES.map((c) => `${c}=${plan.byCategory[c].length}`).join(' ') +
            `）` +
            (releaseDir ? `；Release 目录 ${releaseDir} 与计划逐一吻合` : '（未提供 --release-dir：仅生成计划）')
        );
        console.log(JSON.stringify(plan, null, 2));
      }
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
