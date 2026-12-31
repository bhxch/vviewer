import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRAMMAR_LIB_NAMES,
  WEB_DIST_ZIPS,
  collectInstallers,
  expectedInstallerNames,
  offlineInstallerName,
  parseCli,
  parseVariant,
  planVariant,
  platformFromTriple,
  sidecarFileName,
  sidecarInstalledName,
  stageVariant,
  validateWebDist
} from '../package-variant.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const scriptPath = path.join(repoRoot, 'apps/desktop/scripts/package-variant.mjs');

type Fixture = {
  root: string;
  srcTauri: string;
  webBuild: string;
  sidecar: string;
  lib: string;
  cleanup: () => void;
};

const fixtures: Fixture[] = [];

function makeFixture(
  variant: 'online' | 'offline',
  triple = 'x86_64-unknown-linux-gnu'
): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), 'vv-desktop-variant-'));
  const srcTauri = path.join(root, 'apps/desktop/src-tauri');
  const webBuild = path.join(root, 'apps/web/build');
  mkdirSync(path.join(srcTauri, 'binaries'), { recursive: true });
  mkdirSync(webBuild, { recursive: true });
  writeFileSync(path.join(webBuild, 'index.html'), '<!doctype html>');
  mkdirSync(path.join(webBuild, 'licenses'), { recursive: true });
  writeFileSync(path.join(webBuild, 'licenses', 'LICENSES.txt'), 'MIT');
  if (variant === 'offline') {
    for (const dir of ['grammars', 'queries', 'foreign-assets', 'engines']) {
      mkdirSync(path.join(webBuild, dir), { recursive: true });
      writeFileSync(path.join(webBuild, dir, 'marker.txt'), 'fixture');
    }
  }
  const platform = platformFromTriple(triple);
  const sidecar = path.join(root, platform === 'windows' ? 'vviewer.exe' : 'vviewer');
  writeFileSync(sidecar, 'sidecar-fixture');
  chmodSync(sidecar, 0o755);
  const libName =
    platform === 'linux'
      ? 'libvviewer_grammars.so'
      : platform === 'macos'
        ? 'libvviewer_grammars.dylib'
        : 'vviewer_grammars.dll';
  const lib = path.join(root, libName);
  writeFileSync(lib, 'grammar-lib-fixture');
  const fx: Fixture = {
    root,
    srcTauri,
    webBuild,
    sidecar,
    lib,
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
  fixtures.push(fx);
  return fx;
}

afterEach(() => {
  while (fixtures.length) fixtures.pop()?.cleanup();
});

function runCli(args: string[], env: Record<string, string | undefined> = {}) {
  return execFileSync(process.execPath, [scriptPath, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8'
  });
}

describe('variant / platform primitives', () => {
  it('parses online/offline variants and rejects missing or unknown values', () => {
    expect(parseVariant('online')).toBe('online');
    expect(parseVariant('offline')).toBe('offline');
    expect(() => parseVariant(undefined)).toThrow(/VV_DESKTOP_VARIANT|online\|offline/);
    expect(() => parseVariant('lite')).toThrow(/VV_DESKTOP_VARIANT|online\|offline/);
  });

  it('maps target triples to platforms and sidecar names', () => {
    expect(platformFromTriple('x86_64-unknown-linux-gnu')).toBe('linux');
    expect(platformFromTriple('aarch64-apple-darwin')).toBe('macos');
    expect(platformFromTriple('x86_64-pc-windows-msvc')).toBe('windows');
    expect(() => platformFromTriple('wasm32-unknown-unknown')).toThrow(/triple|平台/);
    // bundledName：binaries/ 落位与 externalBin 源名（带 target triple）
    expect(sidecarFileName('x86_64-unknown-linux-gnu')).toBe(
      'vviewer-server-x86_64-unknown-linux-gnu'
    );
    expect(sidecarFileName('x86_64-pc-windows-msvc')).toBe(
      'vviewer-server-x86_64-pc-windows-msvc.exe'
    );
    // installedName：Tauri bundler 剥离 -<triple> 后的安装名
    expect(sidecarInstalledName('x86_64-unknown-linux-gnu')).toBe('vviewer-server');
    expect(sidecarInstalledName('aarch64-apple-darwin')).toBe('vviewer-server');
    expect(sidecarInstalledName('x86_64-pc-windows-msvc')).toBe('vviewer-server.exe');
  });

  it('computes online names without marker and offline names with _offline after version', () => {
    expect(WEB_DIST_ZIPS).toEqual({
      online: 'vviewer-web-dist.zip',
      offline: 'vviewer-web-dist-offline.zip'
    });
    expect(
      expectedInstallerNames({
        variant: 'online',
        version: '1.2.3',
        targetTriple: 'x86_64-unknown-linux-gnu'
      })
    ).toEqual(['VViewer_1.2.3_amd64.deb', 'VViewer_1.2.3_amd64.AppImage']);
    expect(
      expectedInstallerNames({
        variant: 'offline',
        version: '1.2.3',
        targetTriple: 'x86_64-unknown-linux-gnu'
      })
    ).toEqual(['VViewer_1.2.3_offline_amd64.deb', 'VViewer_1.2.3_offline_amd64.AppImage']);
    expect(
      expectedInstallerNames({
        variant: 'offline',
        version: '1.2.3',
        targetTriple: 'aarch64-apple-darwin'
      })
    ).toEqual(['VViewer_1.2.3_offline_aarch64.dmg']);
    // Linux arm64：deb 用 Debian 架构 token arm64；AppImage 用 aarch64 token
    expect(
      expectedInstallerNames({
        variant: 'online',
        version: '1.2.3',
        targetTriple: 'aarch64-unknown-linux-gnu'
      })
    ).toEqual(['VViewer_1.2.3_arm64.deb', 'VViewer_1.2.3_aarch64.AppImage']);
    expect(
      expectedInstallerNames({
        variant: 'offline',
        version: '1.2.3',
        targetTriple: 'aarch64-unknown-linux-gnu'
      })
    ).toEqual([
      'VViewer_1.2.3_offline_arm64.deb',
      'VViewer_1.2.3_offline_aarch64.AppImage'
    ]);
    expect(
      expectedInstallerNames({
        variant: 'offline',
        version: '1.2.3',
        targetTriple: 'x86_64-pc-windows-msvc'
      })
    ).toEqual(['VViewer_1.2.3_offline_x64-setup.exe']);
    expect(offlineInstallerName('VViewer_1.2.3_x64-setup.exe', '1.2.3')).toBe(
      'VViewer_1.2.3_offline_x64-setup.exe'
    );
    expect(() => offlineInstallerName('VViewer_1.2.3_offline_x64-setup.exe', '1.2.3')).toThrow(
      /_offline_/
    );
    expect(() => offlineInstallerName('Unexpected_1.2.3_x64-setup.exe', '1.2.3')).toThrow(
      /VViewer_1.2.3_/
    );
  });
});

describe('planVariant (dry-run target resource manifest)', () => {
  it('online: web dist + sidecar only, no grammar lib, existing installer names', () => {
    const fx = makeFixture('online');
    const plan = planVariant({
      variant: 'online',
      targetTriple: 'x86_64-unknown-linux-gnu',
      sidecar: fx.sidecar,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri
    });
    expect(plan.variant).toBe('online');
    expect(plan.webDist.zipAsset).toBe('vviewer-web-dist.zip');
    expect(plan.grammarLib.included).toBe(false);
    expect(plan.sidecar.bundledName).toBe('vviewer-server-x86_64-unknown-linux-gnu');
    expect(plan.sidecar.installedName).toBe('vviewer-server');
    expect(plan.sidecar.packageDestination).toBe('/usr/bin/vviewer-server');
    expect(plan.targetResources.map((r: { kind: string }) => r.kind)).toEqual([
      'web-dist',
      'sidecar'
    ]);
    expect(plan.targetResources.some((r: { kind: string }) => r.kind === 'grammar-lib')).toBe(
      false
    );
    expect(JSON.stringify(plan.tauriConfigOverride)).not.toMatch(/grammar|libvviewer/i);
    expect(plan.installerNames).toEqual([
      'VViewer_1.2.3_amd64.deb',
      'VViewer_1.2.3_amd64.AppImage'
    ]);
    expect(plan.installerNames.every((n: string) => !n.includes('_offline_'))).toBe(true);
  });

  it('online rejects an explicit grammar lib (must not slip into online bundles)', () => {
    const fx = makeFixture('online');
    expect(() =>
      planVariant({
        variant: 'online',
        targetTriple: 'x86_64-unknown-linux-gnu',
        sidecar: fx.sidecar,
        grammarLib: fx.lib,
        webDist: fx.webBuild,
        version: '1.2.3',
        srcTauriDir: fx.srcTauri
      })
    ).toThrow(/online.*grammar-lib|online.*语法库/);
  });

  it('offline linux: lib canonicalised and placed beside sidecar in /usr/bin for deb+AppImage', () => {
    const fx = makeFixture('offline');
    const plan = planVariant({
      variant: 'offline',
      targetTriple: 'x86_64-unknown-linux-gnu',
      sidecar: fx.sidecar,
      grammarLib: fx.lib,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri
    });
    expect(plan.webDist.zipAsset).toBe('vviewer-web-dist-offline.zip');
    expect(plan.grammarLib.included).toBe(true);
    expect(plan.grammarLib.canonicalName).toBe(GRAMMAR_LIB_NAMES.linux);
    expect(plan.grammarLib.stagedPath).toBe(
      path.join(fx.srcTauri, 'variant-staging', 'offline', 'libvviewer-grammars.so')
    );
    const libResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'grammar-lib'
    );
    const sidecarResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'sidecar'
    );
    expect(libResource).toBeTruthy();
    expect(libResource.destination).toBe('/usr/bin/libvviewer-grammars.so');
    expect(plan.sidecar.bundledName).toBe('vviewer-server-x86_64-unknown-linux-gnu');
    expect(plan.sidecar.installedName).toBe('vviewer-server');
    expect(sidecarResource.destination).toBe('/usr/bin/vviewer-server');
    expect(libResource.sameDirAsSidecar).toBe(true);
    expect(path.posix.dirname(libResource.destination)).toBe(
      path.posix.dirname(sidecarResource.destination)
    );
    expect(plan.tauriConfigOverride.bundle.linux.deb.files).toEqual({
      '/usr/bin/libvviewer-grammars.so': plan.grammarLib.stagedPath
    });
    expect(plan.tauriConfigOverride.bundle.linux.appimage.files).toEqual({
      '/usr/bin/libvviewer-grammars.so': plan.grammarLib.stagedPath
    });
    expect(plan.installerNames).toEqual([
      'VViewer_1.2.3_offline_amd64.deb',
      'VViewer_1.2.3_offline_amd64.AppImage'
    ]);
  });

  it('offline macOS: lib placed in Contents/MacOS beside sidecar', () => {
    const fx = makeFixture('offline', 'aarch64-apple-darwin');
    const plan = planVariant({
      variant: 'offline',
      targetTriple: 'aarch64-apple-darwin',
      sidecar: fx.sidecar,
      grammarLib: fx.lib,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri
    });
    expect(plan.platform).toBe('macos');
    expect(plan.grammarLib.canonicalName).toBe('libvviewer-grammars.dylib');
    const libResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'grammar-lib'
    );
    const sidecarResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'sidecar'
    );
    expect(libResource.destination).toBe('MacOS/libvviewer-grammars.dylib');
    expect(plan.sidecar.bundledName).toBe('vviewer-server-aarch64-apple-darwin');
    expect(plan.sidecar.installedName).toBe('vviewer-server');
    expect(sidecarResource.destination).toBe('MacOS/vviewer-server');
    expect(libResource.sameDirAsSidecar).toBe(true);
    expect(plan.tauriConfigOverride.bundle.macOS.files).toEqual({
      'MacOS/libvviewer-grammars.dylib': plan.grammarLib.stagedPath
    });
    expect(plan.installerNames).toEqual(['VViewer_1.2.3_offline_aarch64.dmg']);
  });

  it('offline windows: lib at resource root (== exe dir) and web-dist remapped explicitly', () => {
    const fx = makeFixture('offline', 'x86_64-pc-windows-msvc');
    const plan = planVariant({
      variant: 'offline',
      targetTriple: 'x86_64-pc-windows-msvc',
      sidecar: fx.sidecar,
      grammarLib: fx.lib,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri
    });
    expect(plan.platform).toBe('windows');
    expect(plan.grammarLib.canonicalName).toBe('vviewer-grammars.dll');
    expect(plan.sidecar.bundledName).toBe('vviewer-server-x86_64-pc-windows-msvc.exe');
    expect(plan.sidecar.installedName).toBe('vviewer-server.exe');
    const libResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'grammar-lib'
    );
    const sidecarResource = plan.targetResources.find(
      (r: { kind: string }) => r.kind === 'sidecar'
    );
    expect(libResource.destination).toBe('vviewer-grammars.dll');
    expect(sidecarResource.destination).toBe('vviewer-server.exe');
    expect(libResource.sameDirAsSidecar).toBe(true);
    const resources = plan.tauriConfigOverride.bundle.resources;
    const keys = Object.keys(resources);
    expect(keys).toHaveLength(2);
    expect(resources[keys[0]]).toBe('web-dist');
    expect(resources[keys[1]]).toBe('vviewer-grammars.dll');
    expect(keys[1]).toBe(plan.grammarLib.stagedPath);
    expect(plan.installerNames).toEqual(['VViewer_1.2.3_offline_x64-setup.exe']);
  });

  it('fail-fast when offline grammar lib is missing or nonexistent/empty/wrong platform', () => {
    const fx = makeFixture('offline');
    const base = {
      variant: 'offline',
      targetTriple: 'x86_64-unknown-linux-gnu',
      sidecar: fx.sidecar,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri
    };
    expect(() => planVariant(base)).toThrow(/grammar-lib|语法库/);
    expect(() =>
      planVariant({ ...base, grammarLib: path.join(fx.root, 'does-not-exist.so') })
    ).toThrow(/不存在/);
    const empty = path.join(fx.root, 'empty.so');
    writeFileSync(empty, '');
    expect(() => planVariant({ ...base, grammarLib: empty })).toThrow(/空|empty/i);
    expect(() => planVariant({ ...base, grammarLib: fx.sidecar })).toThrow(/扩展名|\.so/);
  });

  it('validates web dist variant markers (fail-fast on topology mismatch)', () => {
    const online = makeFixture('online');
    expect(() => validateWebDist('offline', online.webBuild)).toThrow(/grammars|离线/);
    mkdirSync(path.join(online.webBuild, 'grammars'));
    expect(() => validateWebDist('online', online.webBuild)).toThrow(/grammars|离线/);

    const offline = makeFixture('offline');
    rmSync(path.join(offline.webBuild, 'engines'), { recursive: true, force: true });
    expect(() => validateWebDist('offline', offline.webBuild)).toThrow(/engines/);

    const bytefield = makeFixture('offline');
    writeFileSync(path.join(bytefield.webBuild, 'engines', 'bytefield-svg.mjs'), 'x');
    expect(() => validateWebDist('offline', bytefield.webBuild)).toThrow(/bytefield/);

    // 与 gate 同口径 /bytefield/i：大小写变体与子目录也拒绝
    const bytefieldCase = makeFixture('offline');
    mkdirSync(path.join(bytefieldCase.webBuild, 'engines', 'nested'), { recursive: true });
    writeFileSync(path.join(bytefieldCase.webBuild, 'engines', 'nested', 'ByteField-lib.mjs'), 'x');
    expect(() => validateWebDist('offline', bytefieldCase.webBuild)).toThrow(/bytefield/i);

    // 缺 licenses / 空 licenses 目录 fail-fast
    const missingLicenses = makeFixture('online');
    rmSync(path.join(missingLicenses.webBuild, 'licenses'), { recursive: true, force: true });
    expect(() => validateWebDist('online', missingLicenses.webBuild)).toThrow(/licenses/);
    const emptyLicenses = makeFixture('online');
    rmSync(path.join(emptyLicenses.webBuild, 'licenses', 'LICENSES.txt'));
    expect(() => validateWebDist('online', emptyLicenses.webBuild)).toThrow(/为空|licenses/);
  });

  it('keeps canonical grammar lib names aligned with the server loader candidate table', () => {
    const serverSource = readFileSync(path.join(repoRoot, 'server/src/grammar_lib.rs'), 'utf8');
    for (const name of Object.values(GRAMMAR_LIB_NAMES)) {
      expect(serverSource).toContain(`"${name}"`);
    }
    const mainSource = readFileSync(
      path.join(repoRoot, 'apps/desktop/src-tauri/src/main.rs'),
      'utf8'
    );
    expect(mainSource).toContain('"web-dist"');
  });
});

describe('stageVariant / collectInstallers (CLI + fixture files)', () => {
  it('offline stage copies sidecar (executable) + staged lib and writes Tauri config override', () => {
    const fx = makeFixture('offline');
    const configPath = path.join(fx.root, 'desktop-config.json');
    const planPath = path.join(fx.root, 'plan.json');
    const stdout = runCli(
      [
        'stage',
        '--target-triple',
        'x86_64-unknown-linux-gnu',
        '--sidecar',
        fx.sidecar,
        '--grammar-lib',
        fx.lib,
        '--web-dist',
        fx.webBuild,
        '--version',
        '1.2.3',
        '--src-tauri',
        fx.srcTauri,
        '--config-out',
        configPath,
        '--out',
        planPath
      ],
      { VV_DESKTOP_VARIANT: 'offline' }
    );
    expect(JSON.parse(stdout).variant).toBe('offline');
    expect(JSON.parse(readFileSync(planPath, 'utf8')).grammarLib.included).toBe(true);

    const sidecarTarget = path.join(
      fx.srcTauri,
      'binaries',
      'vviewer-server-x86_64-unknown-linux-gnu'
    );
    expect(existsSync(sidecarTarget)).toBe(true);
    expect(statSync(sidecarTarget).mode & 0o111).not.toBe(0);
    const stagedLib = path.join(
      fx.srcTauri,
      'variant-staging',
      'offline',
      'libvviewer-grammars.so'
    );
    expect(existsSync(stagedLib)).toBe(true);
    expect(path.basename(stagedLib)).toBe(GRAMMAR_LIB_NAMES.linux);
    expect(readFileSync(stagedLib, 'utf8')).toBe('grammar-lib-fixture');
    const publishedPlan = JSON.parse(readFileSync(planPath, 'utf8'));
    expect(publishedPlan.grammarLib.stagedPath).toBe(stagedLib);
    expect(publishedPlan.sidecar.target).toBe(sidecarTarget);
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(config.version).toBe('1.2.3');
    expect(config.bundle.linux.deb.files['/usr/bin/libvviewer-grammars.so']).toBe(stagedLib);
    expect(config.bundle.linux.appimage.files['/usr/bin/libvviewer-grammars.so']).toBe(
      stagedLib
    );
  });

  it('--plan alias writes dry-run plan without staging files', () => {
    const fx = makeFixture('online');
    const planPath = path.join(fx.root, 'plan.json');
    const stdout = runCli(
      [
        '--plan',
        '--target-triple',
        'x86_64-unknown-linux-gnu',
        '--sidecar',
        fx.sidecar,
        '--web-dist',
        fx.webBuild,
        '--version',
        '1.2.3',
        '--src-tauri',
        fx.srcTauri,
        '--out',
        planPath
      ],
      { VV_DESKTOP_VARIANT: 'online' }
    );
    expect(JSON.parse(stdout).grammarLib.included).toBe(false);
    expect(JSON.parse(readFileSync(planPath, 'utf8')).targetResources).toHaveLength(2);
    expect(
      existsSync(path.join(fx.srcTauri, 'binaries', 'vviewer-server-x86_64-unknown-linux-gnu'))
    ).toBe(false);
  });

  it('online stage clears stale offline staging and never includes a grammar lib', () => {
    const fx = makeFixture('online');
    const stale = path.join(fx.srcTauri, 'variant-staging', 'offline', 'libvviewer-grammars.so');
    mkdirSync(path.dirname(stale), { recursive: true });
    writeFileSync(stale, 'stale');
    const configPath = path.join(fx.root, 'desktop-config.json');
    const plan = stageVariant({
      variant: 'online',
      targetTriple: 'x86_64-unknown-linux-gnu',
      sidecar: fx.sidecar,
      webDist: fx.webBuild,
      version: '1.2.3',
      srcTauriDir: fx.srcTauri,
      configOut: configPath
    });
    expect(plan.grammarLib.included).toBe(false);
    expect(existsSync(stale)).toBe(false);
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(config).toEqual({ version: '1.2.3' });
    expect(
      existsSync(path.join(fx.srcTauri, 'binaries', 'vviewer-server-x86_64-unknown-linux-gnu'))
    ).toBe(true);
  });

  it('offline missing lib fails fast through CLI with non-zero exit', () => {
    const fx = makeFixture('offline');
    expect(() =>
      runCli(
        [
          'stage',
          '--target-triple',
          'x86_64-unknown-linux-gnu',
          '--sidecar',
          fx.sidecar,
          '--web-dist',
          fx.webBuild,
          '--version',
          '1.2.3',
          '--src-tauri',
          fx.srcTauri
        ],
        { VV_DESKTOP_VARIANT: 'offline' }
      )
    ).toThrow();
  });

  it('collect offline renames all installers with _offline and online keeps original names', () => {
    const fx = makeFixture('online');
    const bundleDir = path.join(fx.root, 'bundle');
    const files = [
      'deb/VViewer_1.2.3_amd64.deb',
      'appimage/VViewer_1.2.3_amd64.AppImage',
      'dmg/VViewer_1.2.3_aarch64.dmg',
      'nsis/x64/VViewer_1.2.3_x64-setup.exe'
    ];
    for (const rel of files) {
      const dst = path.join(bundleDir, rel);
      mkdirSync(path.dirname(dst), { recursive: true });
      writeFileSync(dst, `installer:${rel}`);
    }
    const offlineDist = path.join(fx.root, 'dist-offline');
    const offlineResult = collectInstallers({
      variant: 'offline',
      version: '1.2.3',
      bundleDir,
      distDir: offlineDist
    });
    const offlineNames = offlineResult.files.map((f: { name: string }) => f.name).sort();
    expect(offlineNames).toEqual(
      [
        'VViewer_1.2.3_offline_amd64.AppImage',
        'VViewer_1.2.3_offline_amd64.deb',
        'VViewer_1.2.3_offline_aarch64.dmg',
        'VViewer_1.2.3_offline_x64-setup.exe'
      ].sort()
    );
    for (const name of offlineNames) {
      expect(existsSync(path.join(offlineDist, name))).toBe(true);
    }

    const onlineDist = path.join(fx.root, 'dist-online');
    const onlineResult = collectInstallers({
      variant: 'online',
      version: '1.2.3',
      bundleDir,
      distDir: onlineDist
    });
    const onlineNames = onlineResult.files.map((f: { name: string }) => f.name).sort();
    expect(onlineNames).toEqual(
      [
        'VViewer_1.2.3_x64-setup.exe',
        'VViewer_1.2.3_aarch64.dmg',
        'VViewer_1.2.3_amd64.AppImage',
        'VViewer_1.2.3_amd64.deb'
      ].sort()
    );
    expect(onlineNames.every((name: string) => !name.includes('_offline_'))).toBe(true);
  });

  it('collect 跳过 appimage/tools 下的 Tauri 工具（linuxdeploy*.AppImage 不进安装包归集）', () => {
    const fx = makeFixture('online');
    const bundleDir = path.join(fx.root, 'bundle-tools');
    const files = [
      'deb/VViewer_1.2.3_amd64.deb',
      'appimage/VViewer_1.2.3_amd64.AppImage',
      'appimage/tools/linuxdeploy-07333c6-x86_64.AppImage',
      'appimage/tools/linuxdeploy-plugin-appimage.AppImage'
    ];
    for (const rel of files) {
      const dst = path.join(bundleDir, rel);
      mkdirSync(path.dirname(dst), { recursive: true });
      writeFileSync(dst, `installer:${rel}`);
    }
    const offlineResult = collectInstallers({
      variant: 'offline',
      version: '1.2.3',
      bundleDir,
      distDir: path.join(fx.root, 'dist-tools-offline')
    });
    expect(offlineResult.files.map((f: { name: string }) => f.name).sort()).toEqual([
      'VViewer_1.2.3_offline_amd64.AppImage',
      'VViewer_1.2.3_offline_amd64.deb'
    ]);
    const onlineResult = collectInstallers({
      variant: 'online',
      version: '1.2.3',
      bundleDir,
      distDir: path.join(fx.root, 'dist-tools-online')
    });
    expect(onlineResult.files.map((f: { name: string }) => f.name).sort()).toEqual([
      'VViewer_1.2.3_amd64.AppImage',
      'VViewer_1.2.3_amd64.deb'
    ]);
  });

  it('collect 错误分支：前缀不符 / 重名冲突 / online 混入 offline 标记 / 空 bundle 均 fail-fast', () => {
    const fx = makeFixture('online');
    const makeBundle = (name: string, rels: string[]) => {
      const dir = path.join(fx.root, name);
      mkdirSync(dir, { recursive: true });
      for (const rel of rels) {
        const dst = path.join(dir, rel);
        mkdirSync(path.dirname(dst), { recursive: true });
        writeFileSync(dst, `x:${rel}`);
      }
      return dir;
    };
    const prefixBudget = makeBundle('bundle-prefix', ['deb/Wrong_1.2.3_amd64.deb']);
    expect(() =>
      collectInstallers({ variant: 'offline', version: '1.2.3', bundleDir: prefixBudget, distDir: path.join(fx.root, 'd1') })
    ).toThrow(/VViewer_1\.2\.3_/);

    const dupBudget = makeBundle('bundle-dup', [
      'a/VViewer_1.2.3_amd64.deb',
      'b/VViewer_1.2.3_amd64.deb'
    ]);
    expect(() =>
      collectInstallers({ variant: 'online', version: '1.2.3', bundleDir: dupBudget, distDir: path.join(fx.root, 'd2') })
    ).toThrow(/文件名冲突/);

    const onlineWithOfflineMarker = makeBundle('bundle-marker', [
      'deb/VViewer_1.2.3_offline_amd64.deb'
    ]);
    expect(() =>
      collectInstallers({ variant: 'online', version: '1.2.3', bundleDir: onlineWithOfflineMarker, distDir: path.join(fx.root, 'd3') })
    ).toThrow(/_offline_/);

    const emptyBundle = makeBundle('bundle-empty', []);
    expect(() =>
      collectInstallers({ variant: 'offline', version: '1.2.3', bundleDir: emptyBundle, distDir: path.join(fx.root, 'd4') })
    ).toThrow(/未找到安装包/);
  });

  it('CLI 解析：--flag 缺值不可吞下一项 flag；--plan 与子命令冲突即报错', () => {
    expect(() => parseCli(['plan', '--sidecar', '--web-dist', 'apps/web/build'])).toThrow(/缺少取值/);
    expect(() => parseCli(['--plan', 'stage'])).toThrow(/子命令冲突/);
    expect(() => parseCli(['stage', '--plan'])).toThrow(/子命令冲突/);
    expect(() => parseCli(['plan', 'stage'])).toThrow(/子命令冲突/);
    expect(parseCli(['plan', '--sidecar=--odd']).options.sidecar).toBe('--odd');
    expect(parseCli(['--plan', '--version', '1.2.3']).command).toBe('plan');
  });

  it('resolve-path fixture: sidecar + canonical lib sit in the same exe dir for all platforms', () => {
    for (const [triple, expectedDir] of [
      ['x86_64-unknown-linux-gnu', '/usr/bin'],
      ['aarch64-apple-darwin', 'MacOS'],
      ['x86_64-pc-windows-msvc', '']
    ] as const) {
      const fx = makeFixture('offline', triple);
      const plan = planVariant({
        variant: 'offline',
        targetTriple: triple,
        sidecar: fx.sidecar,
        grammarLib: fx.lib,
        webDist: fx.webBuild,
        version: '1.2.3',
        srcTauriDir: fx.srcTauri
      });
      const libRes = plan.targetResources.find(
        (r: { kind: string }) => r.kind === 'grammar-lib'
      );
      const sidecarRes = plan.targetResources.find(
        (r: { kind: string }) => r.kind === 'sidecar'
      );
      const dirOf = (p: string) => {
        const d = path.posix.dirname(p);
        return d === '.' ? '' : d;
      };
      expect(dirOf(libRes.destination)).toBe(expectedDir);
      expect(dirOf(sidecarRes.destination)).toBe(expectedDir);
      expect(libRes.sameDirAsSidecar).toBe(true);
      expect(libRes.destination.endsWith(GRAMMAR_LIB_NAMES[plan.platform])).toBe(true);
    }
  });
});
