// check-notices.test.ts — NOTICES 完整性检查的纯函数单测（fixture 内联，不依赖真实 lock）。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { collectRuntimeDeps, findLicense, isRegistered, main, parseCliArgs, parseNoticesNames, readLicense } from '../check-notices.mjs';
import { collectRuntimeDepNames } from '../../license-bundle/license-bundle.mjs';

// vitest 根配置 cwd = 仓库根（与既有 readLicense/findLicense 用例一致）
const REPO_ROOT = process.cwd();

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function quietly<T>(fn: () => T): T {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return fn();
  } finally {
    log.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  }
}

const LOCK_FIXTURE = `
importers:
  .:
    devDependencies:
      typescript:
        specifier: ^5.9.0
        version: 5.9.0
  apps/web:
    dependencies:
      '@bhxch/vviewer-core':
        specifier: workspace:*
        version: link:../../packages/vviewer-core
      '@file-viewer/core':
        specifier: ^3.3.3
        version: 3.3.3
      libarchive.js:
        specifier: ^2.0.2
        version: 2.0.2
  packages/vviewer-render-media:
    dependencies:
      '@bhxch/vviewer-core':
        specifier: workspace:*
        version: link:../core
      artplayer:
        specifier: ^5.2.2
        version: 5.2.2
      hls.js:
        specifier: ^1.5.0
        version: 1.5.0
    devDependencies:
      vitest:
        specifier: ^3.2.0
        version: 3.2.0

packages: {}
`;

describe('collectRuntimeDeps', () => {
  it('汇总各 importer 的 dependencies 段，跳过 workspace 链接与 devDependencies', () => {
    // '@file-viewer/core' 锚定 scoped 名：闭引号不入捕获组（T1 评审移交）
    expect(collectRuntimeDeps(LOCK_FIXTURE)).toEqual(['@file-viewer/core', 'libarchive.js', 'artplayer', 'hls.js']);
  });

  it('与 license-bundle 共用锁解析（parity）：跳过 optionalDependencies/link/workspace', () => {
    const lock = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      runtime-a:
        specifier: ^1.0.0
        version: 1.0.0
      '@scope/rt':
        specifier: ^2.0.0
        version: 2.0.0
    optionalDependencies:
      opt-only:
        specifier: ^1.0.0
        version: 1.0.0
  packages/app:
    dependencies:
      '@bhxch/vviewer-core':
        specifier: workspace:*
        version: link:../core
      runtime-b:
        specifier: ^3.0.0
        version: 3.0.0

packages: {}
`;
    expect(collectRuntimeDeps(lock)).toEqual(['runtime-a', '@scope/rt', 'runtime-b']);
    expect(collectRuntimeDepNames(lock)).toEqual(collectRuntimeDeps(lock));
  });

  it('无 importers 段返回空数组', () => {
    expect(collectRuntimeDeps(`lockfileVersion: '9.0'\n`)).toEqual([]);
  });
});

describe('parseNoticesNames / isRegistered', () => {
  const md = [
    '# Third-Party Notices',
    '',
    '| 组件 | 许可 | 用途 |',
    '| --- | --- | --- |',
    '| dompurify | MPL-2.0 OR Apache-2.0（取 Apache-2.0） | 消毒 |',
    '| xlsx（SheetJS community） | Apache-2.0 | Excel |',
    '| helix-editor/helix | MPL-2.0 | 资产 |'
  ].join('\n');
  const names = parseNoticesNames(md);

  it('解析表格第一列，跳过表头与分隔行', () => {
    expect(names).toEqual(['dompurify', 'xlsx（SheetJS community）', 'helix-editor/helix']);
  });

  it('全等或 "<dep>（注记" 前缀都算已登记', () => {
    expect(isRegistered('dompurify', names)).toBe(true);
    expect(isRegistered('xlsx', names)).toBe(true); // 带注记的登记名
    expect(isRegistered('left-pad', names)).toBe(false);
  });
});

describe('readLicense / findLicense', () => {
  it('readLicense 读 importer 就近的 node_modules（render-archive 的 jszip）', () => {
    expect(readLicense('packages/vviewer-render-archive', 'jszip')).toContain('MIT');
  });

  it('findLicense 跨根与 workspace 找真实安装包（jszip）', () => {
    expect(findLicense(process.cwd(), 'jszip')).toContain('MIT');
  });

  it('未安装的包返回 null', () => {
    expect(findLicense(process.cwd(), 'vv-definitely-not-installed')).toBeNull();
  });
});

describe('main strict / emit-bundle', () => {
  let tmpRoot: string;
  let fixtureRoot: string;
  let fixtureLock: string;
  let noticesOnlyPresent: string;
  let noticesBoth: string;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-check-notices-'));
    fixtureRoot = path.join(tmpRoot, 'repo');
    fixtureLock = path.join(fixtureRoot, 'pnpm-lock.yaml');
    writeFile(
      fixtureLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      present-pkg:
        specifier: ^1.0.0
        version: 1.0.0
      missing-pkg:
        specifier: ^1.0.0
        version: 1.0.0

packages: {}
`
    );
    for (const name of ['present-pkg', 'missing-pkg']) {
      writeFile(path.join(fixtureRoot, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0', license: 'MIT' }));
      writeFile(path.join(fixtureRoot, 'node_modules', name, 'LICENSE'), `${name} license\n`);
    }
    const tableHead = '# Third-Party Notices\n\n| 组件 | 许可 | 用途 |\n| --- | --- | --- |\n';
    noticesOnlyPresent = path.join(tmpRoot, 'notices-present.md');
    writeFile(noticesOnlyPresent, `${tableHead}| present-pkg | MIT | test |\n`);
    noticesBoth = path.join(tmpRoot, 'notices-both.md');
    writeFile(noticesBoth, `${tableHead}| present-pkg | MIT | test |\n| missing-pkg | MIT | test |\n`);
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('strict 对缺登记返回 exitCode=1，非 strict 仍为 warning-only（exitCode=0）', () => {
    const strict = quietly(() => main({ strict: true, lock: fixtureLock, notices: noticesOnlyPresent, repoRoot: fixtureRoot }));
    expect(strict.exitCode).toBe(1);
    expect(strict.missing.map((m) => m.name)).toEqual(['missing-pkg']);

    const nonStrict = quietly(() => main({ strict: false, lock: fixtureLock, notices: noticesOnlyPresent, repoRoot: fixtureRoot }));
    expect(nonStrict.exitCode).toBe(0);
    expect(nonStrict.missing.map((m) => m.name)).toEqual(['missing-pkg']);
  });

  it('全部登记时 strict 通过（exitCode=0）', () => {
    const res = quietly(() => main({ strict: true, lock: fixtureLock, notices: noticesBoth, repoRoot: fixtureRoot }));
    expect(res.exitCode).toBe(0);
    expect(res.missing).toEqual([]);
  });

  it('strict 同步校验声明许可允许清单：禁止许可 exitCode=1，OR 含允许分支通过', () => {
    const policyRoot = path.join(tmpRoot, 'policy-repo');
    const policyLock = path.join(policyRoot, 'pnpm-lock.yaml');
    writeFile(
      policyLock,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      gpl-pkg:
        specifier: ^1.0.0
        version: 1.0.0
      dual-pkg:
        specifier: ^1.0.0
        version: 1.0.0
      zlib-pkg:
        specifier: ^1.0.0
        version: 1.0.0
      slash-pkg:
        specifier: ^1.0.0
        version: 1.0.0

packages: {}
`
    );
    for (const [name, license] of [
      ['gpl-pkg', 'GPL-3.0-only'],
      ['dual-pkg', 'MPL-2.0 OR LicenseRef-PMEL'],
      ['zlib-pkg', '(MIT AND Zlib)'],
      ['slash-pkg', 'MIT/Apache-2.0']
    ] as Array<[string, string]>) {
      writeFile(path.join(policyRoot, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0', license }));
      writeFile(path.join(policyRoot, 'node_modules', name, 'LICENSE'), `${name} license\n`);
    }
    const policyNotices = path.join(tmpRoot, 'notices-policy.md');
    writeFile(
      policyNotices,
      '# Third-Party Notices\n\n| 组件 | 许可 | 用途 |\n| --- | --- | --- |\n| gpl-pkg | GPL-3.0-only | test |\n| dual-pkg | MPL-2.0 OR LicenseRef-PMEL | test |\n| zlib-pkg | (MIT AND Zlib) | test |\n| slash-pkg | MIT/Apache-2.0 | test |\n'
    );

    const strict = quietly(() => main({ strict: true, lock: policyLock, notices: policyNotices, repoRoot: policyRoot }));
    expect(strict.exitCode).toBe(1);
    expect(strict.licenseViolations).toEqual([{ name: 'gpl-pkg', license: 'GPL-3.0-only' }]);

    const nonStrict = quietly(() => main({ strict: false, lock: policyLock, notices: policyNotices, repoRoot: policyRoot }));
    expect(nonStrict.exitCode).toBe(0);
  });

  it('emitBundle 调 license-bundle 采集 JS 许可并写盘', () => {
    const outDir = path.join(tmpRoot, 'bundle-out');
    const res = quietly(() =>
      main({ lock: fixtureLock, notices: noticesBoth, repoRoot: fixtureRoot, emitBundle: outDir })
    );
    expect(res.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(outDir, 'js/present-pkg/LICENSE'), 'utf8')).toBe('present-pkg license\n');
    expect(fs.readFileSync(path.join(outDir, 'js/missing-pkg/LICENSE'), 'utf8')).toBe('missing-pkg license\n');
  });

  it('CLI --strict 缺登记进程退出码为 1', () => {
    const script = path.join(REPO_ROOT, 'tools/check-notices/check-notices.mjs');
    const res = spawnSync(process.execPath, [script, '--strict'], {
      cwd: REPO_ROOT,
      env: { ...process.env, VV_PNPM_LOCK: fixtureLock, VV_NOTICES: noticesOnlyPresent },
      encoding: 'utf8'
    });
    expect(res.status).toBe(1);
    expect(`${res.stdout}\n${res.stderr}`).toContain('missing-pkg');
  });
});

describe('MPL-2.0 文本与许可政策', () => {
  it('packages/vviewer-highlight/assets/MPL-2.0.txt 存在且为 MPL-2.0 全文', () => {
    const text = fs.readFileSync(path.join(REPO_ROOT, 'packages/vviewer-highlight/assets/MPL-2.0.txt'), 'utf8');
    expect(text).toContain('Mozilla Public License Version 2.0');
    expect(text).toContain('Exhibit A - Source Code Form License Notice');
    expect(text).toContain('Exhibit B - "Incompatible With Secondary Licenses" Notice');
    expect(text.length).toBeGreaterThan(10000);
  });

  it('LICENSE-README.md 引用本地 MPL-2.0.txt 全文', () => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'packages/vviewer-highlight/assets/LICENSE-README.md'), 'utf8');
    expect(readme).toContain('MPL-2.0.txt');
    expect(readme).not.toContain('本仓库不随资产内嵌副本');
  });

  it('THIRD_PARTY_NOTICES.md 许可政策允许新增四项并标注 licenses/ 全文分发', () => {
    const md = fs.readFileSync(path.join(REPO_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    for (const lic of ['CC0-1.0', 'Unlicense', 'Apache-2.0 WITH LLVM-exception', 'Artistic-2.0']) {
      expect(md).toContain(lic);
    }
    expect(md).toContain('licenses/');
  });

  it('canonical 文本：MIT-0 无悬空条件句且无具体版权人，BSD 使用通用版权人模板', () => {
    const canonicalDir = path.join(REPO_ROOT, 'tools/grammar-builder/canonical-licenses');
    const mit0 = fs.readFileSync(path.join(canonicalDir, 'MIT-0.txt'), 'utf8');
    expect(mit0).toContain('MIT No Attribution');
    expect(mit0).not.toContain('subject to the following conditions');
    expect(mit0).not.toContain('Andris Reinman');
    const bsd2 = fs.readFileSync(path.join(canonicalDir, 'BSD-2-Clause.txt'), 'utf8');
    expect(bsd2).toContain('<copyright holders>');
    expect(bsd2).not.toContain('Michael Williamson');
    const bsd3 = fs.readFileSync(path.join(canonicalDir, 'BSD-3-Clause.txt'), 'utf8');
    expect(bsd3).toContain('<copyright holders>');
    expect(bsd3).not.toContain('Sagalaev');
    expect(bsd3).not.toContain('Sagelaev');
  });
});

describe('--check-bundle CLI（②b）', () => {
  const script = path.join(REPO_ROOT, 'tools/check-notices/check-notices.mjs');
  let tmpRoot: string;
  let lockPath: string;
  let passDir: string;
  let failDir: string;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-check-bundle-cli-'));
    lockPath = path.join(tmpRoot, 'pnpm-lock.yaml');
    writeFile(
      lockPath,
      `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      cli-a:
        specifier: ^1.0.0
        version: 1.0.0
      cli-b:
        specifier: ^1.0.0
        version: 1.0.0

packages: {}

snapshots:
  cli-a@1.0.0: {}
  cli-b@1.0.0: {}
`
    );
    const manifest = {
      schemaVersion: 1,
      js: [
        { name: 'cli-a', version: '1.0.0', files: ['LICENSE'] },
        { name: 'cli-b', version: '1.0.0', files: ['LICENSE'] }
      ],
      rust: []
    };
    passDir = path.join(tmpRoot, 'pass');
    writeFile(path.join(passDir, 'manifest.json'), JSON.stringify(manifest));
    writeFile(path.join(passDir, 'js/cli-a/LICENSE'), 'Copyright (c) 2024 CLI A\nMIT\n');
    writeFile(path.join(passDir, 'js/cli-b/LICENSE'), 'Copyright (c) 2024 CLI B\nMIT\n');

    failDir = path.join(tmpRoot, 'fail');
    writeFile(path.join(failDir, 'manifest.json'), JSON.stringify(manifest));
    writeFile(path.join(failDir, 'js/cli-a/LICENSE'), 'Copyright (c) 2024 CLI A\nMIT\n');
    writeFile(path.join(failDir, 'js/cli-b/LICENSE'), 'MIT without copyright\n');
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('CLI --check-bundle 通过 exit 0、失败 exit 1', () => {
    const ok = spawnSync(process.execPath, [script, '--check-bundle', passDir, '--lock', lockPath], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain(`[check-notices] 产物内许可检查通过：${passDir}（2 条目）`);

    const bad = spawnSync(process.execPath, [script, '--check-bundle', failDir, '--lock', lockPath], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('[check-notices] 缺版权行：js/cli-b');
  });

  it('parseCliArgs 解析 --check-bundle/--expect/--lock/--rust-metadata', () => {
    const opts = parseCliArgs([
      '--check-bundle',
      'out/licenses',
      '--expect',
      'js,rust',
      '--lock',
      'pnpm-lock.yaml',
      '--rust-metadata',
      'a.json',
      '--rust-metadata=b.json',
      '--canonical-licenses',
      'canon'
    ]);
    expect(opts).toMatchObject({
      checkBundle: 'out/licenses',
      expect: ['js', 'rust'],
      lock: path.resolve('pnpm-lock.yaml'),
      rustMetadata: ['a.json', 'b.json'],
      canonicalLicensesDir: 'canon'
    });
    expect(opts.strict).toBe(false);
    expect(opts.emitBundle).toBeNull();

    const defaults = parseCliArgs(['--check-bundle=dir']);
    expect(defaults.checkBundle).toBe('dir');
    expect(defaults.expect).toEqual(['js']);
    expect(defaults.rustMetadata).toEqual([]);

    const legacy = parseCliArgs(['--strict', '--emit-bundle', 'out']);
    expect(legacy).toMatchObject({ strict: true, emitBundle: 'out', checkBundle: null });

    expect(() => parseCliArgs(['--check-bundle'])).toThrow(/--check-bundle/);
    expect(() => parseCliArgs(['--expect', 'bogus'])).toThrow(/--expect/);
  });

  it('parseCliArgs 值参数拒绝以 -- 开头的下一个参数', () => {
    for (const flag of [
      '--emit-bundle',
      '--check-bundle',
      '--expect',
      '--lock',
      '--rust-metadata',
      '--canonical-licenses'
    ]) {
      expect(() => parseCliArgs([flag, '--lock', 'x']), flag).toThrow(/下一个参数以 -- 开头/);
    }
    expect(() => parseCliArgs(['--rust-metadata', '--lock', 'foo'])).toThrow(/--rust-metadata.*--lock/);
  });

  it('CLI --expect rust 缺 --rust-metadata 报预期问题并 exit 1', () => {
    const res = spawnSync(
      process.execPath,
      [script, '--check-bundle', passDir, '--expect', 'rust', '--lock', lockPath],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('[check-notices] --expect rust 需要 --rust-metadata');
  });

  it('parseCliArgs 拒绝 --check-bundle 与 --strict/--emit-bundle 组合；main 返回 exitCode=1', () => {
    const message = /--check-bundle 不能与 --strict\/--emit-bundle 同时使用/;
    expect(() => parseCliArgs(['--check-bundle', 'dir', '--strict'])).toThrow(message);
    expect(() => parseCliArgs(['--strict', '--check-bundle', 'dir'])).toThrow(message);
    expect(() => parseCliArgs(['--check-bundle', 'dir', '--emit-bundle', 'out'])).toThrow(message);
    expect(() => parseCliArgs(['--emit-bundle=out', '--check-bundle=dir'])).toThrow(message);

    const res = quietly(() =>
      main({ checkBundle: passDir, strict: true, lock: lockPath, repoRoot: tmpRoot })
    );
    expect(res.exitCode).toBe(1);
    expect(res.problems).toEqual(['--check-bundle 不能与 --strict/--emit-bundle 同时使用']);
    expect(res.checked).toBe(0);
  });

  it('CLI --check-bundle 与 --strict/--emit-bundle 同用报错 exit 1', () => {
    for (const extra of [['--strict'], ['--emit-bundle', path.join(tmpRoot, 'ignored-out')]]) {
      const res = spawnSync(
        process.execPath,
        [script, '--check-bundle', passDir, '--lock', lockPath, ...extra],
        { cwd: REPO_ROOT, encoding: 'utf8' }
      );
      expect(res.status, extra.join(' ')).toBe(1);
      expect(res.stderr).toContain(
        '[check-notices] --check-bundle 不能与 --strict/--emit-bundle 同时使用'
      );
    }
  });

  it('CLI --lock 相对路径按 cwd 解析（而非 repoRoot）', () => {
    const relLock = path.join(tmpRoot, 'relative-lock.yaml');
    fs.copyFileSync(lockPath, relLock);
    const res = spawnSync(
      process.execPath,
      [script, '--check-bundle', passDir, '--lock', 'relative-lock.yaml'],
      { cwd: tmpRoot, encoding: 'utf8' }
    );
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain(`[check-notices] 产物内许可检查通过：${passDir}（2 条目）`);
  });
});
