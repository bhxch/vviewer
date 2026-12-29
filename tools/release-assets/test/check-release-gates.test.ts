// check-release-gates.test.ts — 发布产物硬门（spec §8 / Task 17 评审修复）单测。
//
// 覆盖：硬门常量为 spec §8 全量口径；资产清单/体积/许可目录/gpl 目录/gpl 单包/桌面安装包
// 分变体门限；缺失资产与旧资产名；--allow-missing-online-vsix 分支（NPM_SCOPE 未配置时
// Release 仍创建）；CLI 参数解析。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  RELEASE_HARD_LIMITS_MIB,
  RELEASE_HARD_LIMITS_BYTES,
  checkReleaseGates,
  parseCheckReleaseGatesArgs
} from '../check-release-gates.mjs';
import { planReleaseAssets } from '../plan-release-assets.mjs';

const VERSION = '1.2.3';
let tmpRoot: string;

function writeFileSize(file: string, bytes: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes, 0x41));
}

function makeReleaseFixture(opts: { omit?: string; omitOnlineVsix?: boolean } = {}): string {
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'release-'));
  const plan = planReleaseAssets({ version: VERSION });
  for (const asset of plan.assets) {
    if (opts.omit && asset.name === opts.omit) continue;
    if (opts.omitOnlineVsix && asset.name === `vviewer-vscode-${VERSION}.vsix`) continue;
    writeFileSize(path.join(dir, asset.name), 16);
  }
  return dir;
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-release-gates-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('RELEASE_HARD_LIMITS_MIB', () => {
  it('覆盖 spec §8 全量硬门（含 server/grammar-lib/offline-server/desktop/GPL/license）', () => {
    expect(RELEASE_HARD_LIMITS_MIB).toEqual({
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
    expect(RELEASE_HARD_LIMITS_BYTES.serverBinary).toBe(80 * 1024 * 1024);
  });
});

describe('checkReleaseGates', () => {
  it('合规 fixture 无问题；缺 online vsix 仅在 allowMissingOnlineVsix 时放行', () => {
    const releaseDir = makeReleaseFixture({ omitOnlineVsix: true });
    const problems = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      allowMissingOnlineVsix: true
    }).problems;
    expect(problems).toEqual([]);

    const strict = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      allowMissingOnlineVsix: false
    }).problems;
    expect(strict.join('\n')).toContain(`vviewer-vscode-${VERSION}.vsix`);
  });

  it('每个常驻资产缺失 / 旧 grammar-wasm.tar.zst 在场均报问题', () => {
    const missing = makeReleaseFixture({ omit: 'vviewer-offline-linux-x86_64.tar.zst' });
    expect(
      checkReleaseGates({ version: VERSION, releaseDir: missing, desktopDir: missing }).problems.join('\n')
    ).toContain('vviewer-offline-linux-x86_64.tar.zst');

    const legacy = makeReleaseFixture();
    writeFileSize(path.join(legacy, 'grammar-wasm.tar.zst'), 4);
    expect(
      checkReleaseGates({ version: VERSION, releaseDir: legacy, desktopDir: legacy }).problems.join('\n')
    ).toContain('grammar-wasm.tar.zst');
  });

  it('server ≤80MiB / grammar-lib ≤300MiB / offline-server ≤600MiB 硬门', () => {
    const releaseDir = makeReleaseFixture();
    const tiny = { serverBinary: 8, grammarLib: 8, offlineServerTar: 8 };
    const { problems } = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, ...tiny }
    });
    const text = problems.join('\n');
    expect(text).toContain('vviewer-linux-x86_64');
    expect(text).toContain('libvviewer-grammars-linux-x86_64.so');
    expect(text).toContain('vviewer-offline-linux-x86_64.tar.zst');
    expect(text).toContain('80MiB');
  });

  it('desktop online ≤150MiB/个、offline ≤600MiB/个（按文件名 `_offline_` 区分）', () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'desktop-'));
    writeFileSize(path.join(dir, `VViewer_${VERSION}_amd64.deb`), 16);
    writeFileSize(path.join(dir, `VViewer_${VERSION}_offline_amd64.deb`), 16);
    const tiny = { desktopOnline: 8, desktopOffline: 12 };
    const { problems } = checkReleaseGates({
      desktopDir: dir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, ...tiny }
    });
    const text = problems.join('\n');
    expect(text).toContain(`VViewer_${VERSION}_amd64.deb`);
    expect(text).toContain(`VViewer_${VERSION}_offline_amd64.deb`);
    expect(text).toContain('150MiB');
    expect(text).toContain('600MiB');
  });

  it('GPL ≤50MiB 只匹配 GPL 可选包本体，不误伤 gpl-source 源码 tar', () => {
    const releaseDir = makeReleaseFixture();
    writeFileSize(path.join(releaseDir, 'vviewer-grammars-gpl-source-1.2.3.tar.zst'), 100);
    const ok = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 50 }
    });
    expect(ok.problems.join('\n')).not.toContain('gpl-source');
    writeFileSize(path.join(releaseDir, 'vviewer-grammars-gpl-1.2.3.tar.zst'), 100);
    const bad = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 50 }
    });
    expect(bad.problems.join('\n')).toContain('vviewer-grammars-gpl-1.2.3.tar.zst');
  });

  it('GPL 渲染器运行态 tar ≤60MiB，源码 tar 不投包门', () => {
    const releaseDir = makeReleaseFixture();
    writeFileSize(path.join(releaseDir, 'vviewer-gpl-renderers-source-1.2.3.tar.zst'), 100);
    const ok = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersPackage: 50 }
    });
    expect(ok.problems.join('\n')).not.toContain('vviewer-gpl-renderers-source-1.2.3.tar.zst');
    writeFileSize(path.join(releaseDir, 'vviewer-gpl-renderers-1.2.3.tar.zst'), 100);
    const bad = checkReleaseGates({
      version: VERSION,
      releaseDir,
      desktopDir: releaseDir,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersPackage: 50 }
    });
    expect(bad.problems.join('\n')).toContain('vviewer-gpl-renderers-1.2.3.tar.zst');
    expect(bad.problems.join('\n')).toContain('60MiB');
  });

  it('gplRenderersDir：必备文件非空、npm ≤200MiB、LICENSES ≤10MiB（缺失/空/超限 fail）', () => {
    const makePkg = (): string => {
      const dir = fs.mkdtempSync(path.join(tmpRoot, 'gpl-renderers-'));
      writeFileSize(path.join(dir, 'manifest.json'), 8);
      writeFileSize(path.join(dir, 'SOURCE-MANIFEST.json'), 8);
      writeFileSize(path.join(dir, 'THIRD_PARTY_NOTICES.md'), 8);
      writeFileSize(path.join(dir, 'LICENSES/MIT.txt'), 8);
      writeFileSize(path.join(dir, 'dist/index.js'), 8);
      writeFileSize(path.join(dir, 'assets/viewer/wasm/model/occt-import-js.wasm'), 8);
      writeFileSize(path.join(dir, 'SOURCE/README.md'), 8);
      return dir;
    };
    const good = makePkg();
    expect(checkReleaseGates({ gplRenderersDir: good }).problems).toEqual([]);

    expect(
      checkReleaseGates({ gplRenderersDir: path.join(tmpRoot, 'no-such-gpl-renderers') }).problems.join('\n')
    ).toContain('目录缺失');

    for (const rel of ['manifest.json', 'SOURCE-MANIFEST.json', 'THIRD_PARTY_NOTICES.md']) {
      const dir = makePkg();
      fs.rmSync(path.join(dir, rel));
      expect(checkReleaseGates({ gplRenderersDir: dir }).problems.join('\n'), rel).toContain(rel);
      const empty = makePkg();
      fs.writeFileSync(path.join(empty, rel), '');
      expect(checkReleaseGates({ gplRenderersDir: empty }).problems.join('\n'), `${rel} empty`).toContain(rel);
    }

    for (const rel of ['dist', 'assets/viewer', 'SOURCE']) {
      const missing = makePkg();
      fs.rmSync(path.join(missing, rel), { recursive: true, force: true });
      expect(
        checkReleaseGates({ gplRenderersDir: missing }).problems.join('\n'),
        `${rel} missing`
      ).toContain(rel);
      const empty = makePkg();
      fs.rmSync(path.join(empty, rel), { recursive: true, force: true });
      fs.mkdirSync(path.join(empty, rel), { recursive: true });
      expect(
        checkReleaseGates({ gplRenderersDir: empty }).problems.join('\n'),
        `${rel} empty`
      ).toContain(rel);
    }

    const noLic = makePkg();
    fs.rmSync(path.join(noLic, 'LICENSES'), { recursive: true, force: true });
    expect(checkReleaseGates({ gplRenderersDir: noLic }).problems.join('\n')).toMatch(/LICENSES/);
    const emptyLic = makePkg();
    fs.rmSync(path.join(emptyLic, 'LICENSES'), { recursive: true, force: true });
    fs.mkdirSync(path.join(emptyLic, 'LICENSES'), { recursive: true });
    expect(checkReleaseGates({ gplRenderersDir: emptyLic }).problems.join('\n')).toMatch(/LICENSES.*空|空.*LICENSES/);

    const overNpm = checkReleaseGates({
      gplRenderersDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersNpm: 8 }
    }).problems.join('\n');
    expect(overNpm).toContain('200MiB');
    const overLic = checkReleaseGates({
      gplRenderersDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 1 }
    }).problems.join('\n');
    expect(overLic).toContain('LICENSES');
    expect(overLic).toContain('10MiB');
  });

  it('gplRenderersSourceDir：SOURCE/ + LICENSES/ + SOURCE-MANIFEST.json 非空、≤150MiB、LICENSES ≤10MiB', () => {
    const makeSrc = (): string => {
      const dir = fs.mkdtempSync(path.join(tmpRoot, 'gpl-renderers-src-'));
      writeFileSize(path.join(dir, 'SOURCE/README.md'), 8);
      writeFileSize(path.join(dir, 'LICENSES/MIT.txt'), 8);
      writeFileSize(path.join(dir, 'SOURCE-MANIFEST.json'), 8);
      return dir;
    };
    const good = makeSrc();
    expect(checkReleaseGates({ gplRenderersSourceDir: good }).problems).toEqual([]);

    expect(
      checkReleaseGates({ gplRenderersSourceDir: path.join(tmpRoot, 'no-such-gpl-renderers-src') }).problems.join('\n')
    ).toContain('目录缺失');

    const noSource = makeSrc();
    fs.rmSync(path.join(noSource, 'SOURCE'), { recursive: true, force: true });
    expect(checkReleaseGates({ gplRenderersSourceDir: noSource }).problems.join('\n')).toContain('SOURCE');
    const emptySource = makeSrc();
    fs.rmSync(path.join(emptySource, 'SOURCE'), { recursive: true, force: true });
    fs.mkdirSync(path.join(emptySource, 'SOURCE'), { recursive: true });
    expect(checkReleaseGates({ gplRenderersSourceDir: emptySource }).problems.join('\n')).toContain('SOURCE');

    const noManifest = makeSrc();
    fs.rmSync(path.join(noManifest, 'SOURCE-MANIFEST.json'));
    expect(checkReleaseGates({ gplRenderersSourceDir: noManifest }).problems.join('\n')).toContain(
      'SOURCE-MANIFEST.json'
    );

    const noLic = makeSrc();
    fs.rmSync(path.join(noLic, 'LICENSES'), { recursive: true, force: true });
    expect(checkReleaseGates({ gplRenderersSourceDir: noLic }).problems.join('\n')).toMatch(/LICENSES/);

    const overSrc = checkReleaseGates({
      gplRenderersSourceDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, gplRenderersSource: 8 }
    }).problems.join('\n');
    expect(overSrc).toContain('150MiB');
    const overLic = checkReleaseGates({
      gplRenderersSourceDir: good,
      limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 1 }
    }).problems.join('\n');
    expect(overLic).toContain('LICENSES');
    expect(overLic).toContain('10MiB');
  });

  it('显式体积门文件缺失 fail-closed（--server-binary/--grammar-lib / releaseDir 固定文件）', () => {
    const missingServer = checkReleaseGates({
      serverBinaryFile: path.join(tmpRoot, 'missing-server'),
      grammarLibFile: path.join(tmpRoot, 'missing-lib')
    }).problems.join('\n');
    expect(missingServer).toContain('体积硬门文件缺失');
    expect(missingServer).toContain('missing-server');
    expect(missingServer).toContain('missing-lib');

    const emptyDir = fs.mkdtempSync(path.join(tmpRoot, 'empty-release-'));
    const releaseProblems = checkReleaseGates({ releaseDir: emptyDir }).problems.join('\n');
    expect(releaseProblems).toContain('vviewer-linux-x86_64');
    expect(releaseProblems).toContain('体积硬门文件缺失');
  });

  it('licenses 目录 ≤10MiB（含缺失/空目录 fail-fast）与 gpl 目录 ≤50MiB + LICENSES ≤10MiB', () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'lic-'));
    const lic = path.join(dir, 'licenses');
    writeFileSize(path.join(lic, 'js/a/LICENSE'), 16);
    expect(
      checkReleaseGates({ licenseDirs: [lic], limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 8 } })
        .problems.join('\n')
    ).toContain('10MiB');
    expect(
      checkReleaseGates({ licenseDirs: [path.join(dir, 'missing')] }).problems.join('\n')
    ).toContain('licenses');
    fs.mkdirSync(path.join(dir, 'empty'), { recursive: true });
    expect(
      checkReleaseGates({ licenseDirs: [path.join(dir, 'empty')] }).problems.join('\n')
    ).toContain('空');

    const gpl = path.join(dir, 'gpl');
    writeFileSize(path.join(gpl, 'grammars/jq.wasm'), 16);
    writeFileSize(path.join(gpl, 'LICENSES/jq/LICENSE'), 16);
    expect(checkReleaseGates({ gplDir: gpl }).problems).toEqual([]);
    expect(
      checkReleaseGates({ gplDir: gpl, limits: { ...RELEASE_HARD_LIMITS_BYTES, gplPackage: 8 } }).problems.join('\n')
    ).toContain('50MiB');
    expect(
      checkReleaseGates({ gplDir: gpl, limits: { ...RELEASE_HARD_LIMITS_BYTES, licenseDir: 8 } }).problems.join('\n')
    ).toContain('10MiB');
  });

  it('offline-stage 断言 vviewer / 规范名 grammar 库 / web-dist / LICENSES/rust / README', () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, 'stage-'));
    fs.mkdirSync(path.join(dir, 'web-dist'), { recursive: true });
    writeFileSize(path.join(dir, 'vviewer'), 4);
    writeFileSize(path.join(dir, 'libvviewer-grammars.so'), 4);
    writeFileSize(path.join(dir, 'LICENSES/rust/serde/LICENSE'), 4);
    writeFileSize(path.join(dir, 'README.md'), 4);
    expect(checkReleaseGates({ offlineStageDir: dir }).problems).toEqual([]);
    fs.rmSync(path.join(dir, 'LICENSES/rust'), { recursive: true, force: true });
    expect(checkReleaseGates({ offlineStageDir: dir }).problems.join('\n')).toContain('rust');
  });
});

describe('parseCheckReleaseGatesArgs', () => {
  it('解析 release/desktop/license/gpl/offline/version/allow-missing 参数', () => {
    const opts = parseCheckReleaseGatesArgs([
      '--version',
      VERSION,
      '--release-dir',
      'rel',
      '--desktop-dir',
      'desk',
      '--license-dir',
      'a',
      '--license-dir=b',
      '--gpl-dir',
      'gpl',
      '--gpl-renderers-dir',
      'gpl-renderers',
      '--gpl-renderers-source-dir',
      'gpl-renderers-source',
      '--offline-stage',
      'stage',
      '--allow-missing-online-vsix'
    ]);
    expect(opts).toMatchObject({
      version: VERSION,
      releaseDir: 'rel',
      desktopDir: 'desk',
      licenseDirs: ['a', 'b'],
      gplDir: 'gpl',
      gplRenderersDir: 'gpl-renderers',
      gplRenderersSourceDir: 'gpl-renderers-source',
      offlineStageDir: 'stage',
      allowMissingOnlineVsix: true
    });
    expect(() => parseCheckReleaseGatesArgs(['--unknown'])).toThrow(/未知参数/);
  });
});
