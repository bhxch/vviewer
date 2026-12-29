// plan-release-assets.test.ts — Release 资产矩阵（spec §5.2 / Task 17）单测。
//
// 覆盖：资产清单含 online/offline/gpl/gpl-source 全类别；core 资产不得含 copyleft/offline
// 资产；桌面在线/离线安装包命名与 Task 16 package-variant.mjs 的 expectedInstallerNames
// 逐项一致（防两处命名漂移）；体积门常量与 spec §8 对齐；校验函数捕获缺项/重名/旧名/
// copyleft 泄漏/版本漂移。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  RELEASE_SIZE_GATES_MIB,
  RELEASE_ASSET_CATEGORIES,
  COPRESENT_GROUPS,
  REQUIRED_CORE_ASSETS,
  planReleaseAssets,
  validateReleasePlan,
  validateReleaseDir,
  isCopyleftReleaseAsset,
  parseReleaseAssetsArgs
} from '../plan-release-assets.mjs';
import { expectedInstallerNames } from '../../../apps/desktop/scripts/package-variant.mjs';

const DESKTOP_PLATFORMS = [
  { triple: 'x86_64-unknown-linux-gnu', artifact: 'linux-x86_64' },
  { triple: 'aarch64-apple-darwin', artifact: 'macos-aarch64' },
  { triple: 'x86_64-apple-darwin', artifact: 'macos-x86_64' },
  { triple: 'x86_64-pc-windows-msvc', artifact: 'windows-x64' }
];

describe('RELEASE_SIZE_GATES_MIB', () => {
  it('与 spec §8 硬门限一致（vscode online 50 / offline 500；web online 40 / offline 500；licenses 10）', () => {
    expect(RELEASE_SIZE_GATES_MIB).toEqual({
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
  });
});

describe('planReleaseAssets', () => {
  const plan = planReleaseAssets({ version: '1.2.3' });

  it('覆盖 online/offline/gpl/gpl-source 全类别且无校验问题', () => {
    expect(plan.categories).toEqual(expect.arrayContaining([...RELEASE_ASSET_CATEGORIES]));
    expect(validateReleasePlan(plan, { version: '1.2.3' })).toEqual([]);
  });

  it('包含 §5.2 全量资产名（core / offline / gpl / gpl-source）', () => {
    const names = new Set(plan.assets.map((a) => a.name));
    for (const n of [
      'vviewer-linux-x86_64',
      'libvviewer-grammars-linux-x86_64.so',
      'vviewer-web-dist.zip',
      'vviewer-vscode-1.2.3.vsix',
      'grammar-wasm-core.tar.zst',
      ...REQUIRED_CORE_ASSETS
    ]) {
      expect(names.has(n), `缺 core 资产 ${n}`).toBe(true);
    }
    for (const n of [
      'vviewer-offline-linux-x86_64.tar.zst',
      'vviewer-web-dist-offline.zip',
      'vviewer-vscode-offline-1.2.3.vsix'
    ]) {
      expect(names.has(n), `缺 offline 资产 ${n}`).toBe(true);
    }
    for (const n of [
      'vviewer-rust-licenses-1.2.3.tar.zst',
      'vviewer-grammars-gpl-1.2.3.tar.zst',
      'vviewer-grammars-gpl-source-1.2.3.tar.zst',
      'vviewer-gpl-renderers-1.2.3.tar.zst',
      'vviewer-gpl-renderers-source-1.2.3.tar.zst'
    ]) {
      expect(names.has(n), `缺 GPL 资产 ${n}`).toBe(true);
    }
    expect(names.has('grammar-wasm.tar.zst')).toBe(false);
  });

  it('GPL 可选 CAD/3D 渲染器包与源码资产条目（分类/source/note）与 23 件矩阵计数', () => {
    expect(plan.assets).toHaveLength(23);
    expect(plan.byCategory.core).toHaveLength(11);
    expect(plan.byCategory.offline).toHaveLength(8);
    expect(plan.byCategory.gpl).toHaveLength(2);
    expect(plan.byCategory['gpl-source']).toHaveLength(2);
    expect(plan.byCategory.gpl).toEqual(
      expect.arrayContaining(['vviewer-grammars-gpl-1.2.3.tar.zst', 'vviewer-gpl-renderers-1.2.3.tar.zst'])
    );
    expect(plan.byCategory['gpl-source']).toEqual(
      expect.arrayContaining([
        'vviewer-grammars-gpl-source-1.2.3.tar.zst',
        'vviewer-gpl-renderers-source-1.2.3.tar.zst'
      ])
    );

    const pkg = plan.assets.find((a) => a.name === 'vviewer-gpl-renderers-1.2.3.tar.zst');
    expect(pkg).toEqual({
      name: 'vviewer-gpl-renderers-1.2.3.tar.zst',
      category: 'gpl',
      copyleft: true,
      source: 'artifacts/gpl-renderers-assets/vviewer-gpl-renderers-1.2.3.tar.zst',
      note: 'GPL 可选 CAD/3D 渲染器包（dist/assets/LICENSES/manifest）'
    });
    const src = plan.assets.find((a) => a.name === 'vviewer-gpl-renderers-source-1.2.3.tar.zst');
    expect(src).toEqual({
      name: 'vviewer-gpl-renderers-source-1.2.3.tar.zst',
      category: 'gpl-source',
      copyleft: true,
      source: 'artifacts/gpl-renderers-assets/vviewer-gpl-renderers-source-1.2.3.tar.zst',
      note: 'GPL 可选 CAD/3D 渲染器对应源码（GPLv3 §6(d) 同渠道履约）'
    });
    expect(COPRESENT_GROUPS).toEqual(
      expect.arrayContaining([{ name: 'gpl-renderers', categories: ['gpl', 'gpl-source'] }])
    );
  });

  it('桌面安装包命名与 Task 16 expectedInstallerNames 逐项一致（online + offline）', () => {
    const planned = new Set(plan.assets.map((a) => a.name));
    for (const platform of DESKTOP_PLATFORMS) {
      for (const variant of ['online', 'offline'] as const) {
        for (const name of expectedInstallerNames({
          variant,
          version: '1.2.3',
          targetTriple: platform.triple
        })) {
          expect(planned.has(name), `资产清单缺 ${variant} 桌面包 ${name}`).toBe(true);
        }
      }
    }
  });

  it('core 资产不含 copyleft / offline 资产；GPL 资产显式带 copyleft 分类', () => {
    const core = plan.assets.filter((a) => a.category === 'core');
    for (const asset of core) {
      expect(isCopyleftReleaseAsset(asset)).toBe(false);
      expect(asset.name).not.toMatch(/gpl/i);
      expect(asset.name).not.toMatch(/offline/i);
    }
    const gpl = plan.assets.filter((a) => a.category.startsWith('gpl'));
    expect(gpl.length).toBeGreaterThanOrEqual(2);
    expect(gpl.every((a) => isCopyleftReleaseAsset(a))).toBe(true);
  });

  it('每个成对组（online/offline 配对）两侧资产齐备', () => {
    for (const group of COPRESENT_GROUPS) {
      for (const category of group.categories) {
        expect(plan.assets.some((a) => a.category === category)).toBe(true);
      }
    }
  });
});

describe('validateReleasePlan', () => {
  const basePlan = planReleaseAssets({ version: '1.2.3' });

  it('捕获缺失资产 / 旧 grammar-wasm.tar.zst / 重名 / 版本漂移', () => {
    const missing = {
      ...basePlan,
      assets: basePlan.assets.filter((a) => a.name !== 'vviewer-offline-linux-x86_64.tar.zst')
    };
    expect(validateReleasePlan(missing, { version: '1.2.3' }).join('\n')).toContain(
      'vviewer-offline-linux-x86_64.tar.zst'
    );

    const legacy = {
      ...basePlan,
      assets: [...basePlan.assets, { name: 'grammar-wasm.tar.zst', category: 'core', copyleft: false }]
    };
    expect(validateReleasePlan(legacy, { version: '1.2.3' }).join('\n')).toContain(
      'grammar-wasm.tar.zst'
    );

    const dup = {
      ...basePlan,
      assets: [...basePlan.assets, { name: 'vviewer-linux-x86_64', category: 'core', copyleft: false }]
    };
    expect(validateReleasePlan(dup, { version: '1.2.3' }).join('\n')).toContain('重复');

    const wrongVersion = planReleaseAssets({ version: '9.9.9' });
    expect(validateReleasePlan(wrongVersion, { version: '1.2.3' }).join('\n')).toContain('版本');
  });

  it('捕获 copyleft 资产进入 core 分类', () => {
    const leaked = {
      ...basePlan,
      assets: [
        ...basePlan.assets,
        { name: 'vviewer-grammars-gpl-1.2.3.tar.zst', category: 'core', copyleft: true }
      ]
    };
    const problems = validateReleasePlan(leaked, { version: '1.2.3' }).join('\n');
    expect(problems).toContain('core');
    expect(problems).toMatch(/copyleft|gpl/i);
  });
});

describe('CLI 参数解析', () => {
  it('--version 支持两种写法；缺省或非法抛错', () => {
    expect(parseReleaseAssetsArgs(['--version', '1.2.3']).version).toBe('1.2.3');
    expect(parseReleaseAssetsArgs(['--version=1.2.3']).version).toBe('1.2.3');
    expect(() => parseReleaseAssetsArgs([])).toThrow(/version/);
    expect(() => parseReleaseAssetsArgs(['--version', 'v1.2.3'])).toThrow(/semver|version/);
  });
});


describe('validateReleaseDir（校验实际组装目录）与 CLI 参数', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-plan-dir-'));
  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function makeDir(files: string[]): string {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'rel-'));
    for (const name of files) fs.writeFileSync(path.join(dir, name), 'x');
    return dir;
  }

  it('计划资产齐全才通过；缺项/未登记资产/allowMissingOnlineVsix 分支', () => {
    const plan = planReleaseAssets({ version: '1.2.3' });
    const all = plan.assets.map((a) => a.name);
    const full = makeDir(all);
    expect(validateReleaseDir(full, { version: '1.2.3' })).toEqual([]);

    const withoutOnlineVsix = makeDir(all.filter((n) => n !== 'vviewer-vscode-1.2.3.vsix'));
    expect(validateReleaseDir(withoutOnlineVsix, { version: '1.2.3' }).join('\n')).toContain(
      'vviewer-vscode-1.2.3.vsix'
    );
    expect(
      validateReleaseDir(withoutOnlineVsix, { version: '1.2.3', allowMissingOnlineVsix: true })
    ).toEqual([]);

    const missing = makeDir(all.filter((n) => n !== 'vviewer-linux-x86_64'));
    expect(validateReleaseDir(missing, { version: '1.2.3' }).join('\n')).toContain('vviewer-linux-x86_64');

    const extra = makeDir([...all, 'unexpected.bin']);
    expect(validateReleaseDir(extra, { version: '1.2.3' }).join('\n')).toContain('unexpected.bin');
    expect(validateReleaseDir(path.join(tmpRoot, 'no-such-dir'), { version: '1.2.3' }).join('\n')).toContain('目录缺失');
  });

  it('parseReleaseAssetsArgs 支持 --release-dir 与 --allow-missing-online-vsix', () => {
    expect(
      parseReleaseAssetsArgs(['--version', '1.2.3', '--release-dir', 'release-assets', '--allow-missing-online-vsix'])
    ).toMatchObject({
      version: '1.2.3',
      releaseDir: 'release-assets',
      allowMissingOnlineVsix: true
    });
    expect(parseReleaseAssetsArgs(['--version=1.2.3', '--release-dir=dist'])).toMatchObject({
      version: '1.2.3',
      releaseDir: 'dist',
      allowMissingOnlineVsix: false
    });
    expect(() => parseReleaseAssetsArgs(['--version', '1.2.3', '--release-dir'])).toThrow(/--release-dir/);
    expect(() => parseReleaseAssetsArgs(['--version', '1.2.3', '--unknown'])).toThrow(/未知参数/);
  });
});
