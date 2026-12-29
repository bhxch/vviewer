// check-gpl-isolation.test.ts — 主安装面 GPL 渲染器依赖隔离门单测（Task 8）。
// fixture 临时 lock/package.json：禁词命中（包名/引号/路径/版本后缀形态）→ 非空；
// 干净/近似边界名 → []；CLI 正反例 exit 0/1；当前仓真实 lock/package.json 干净。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FORBIDDEN_GPL_RENDERER_DEPS,
  checkGplIsolation
} from '../check-gpl-isolation.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', 'check-gpl-isolation.mjs');
const REPO_ROOT = process.cwd();

let tmpRoot: string;

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vv-gpl-isolation-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function makeFixture(
  name: string,
  files: { lock?: string; pkg?: string; webPkg?: string } = {}
): { lockPath: string; packageJsonPaths: [string, string] } {
  const dir = fs.mkdtempSync(path.join(tmpRoot, `${name}-`));
  const lockPath = path.join(dir, 'pnpm-lock.yaml');
  const pkgPath = path.join(dir, 'package.json');
  const webPkgPath = path.join(dir, 'apps/web/package.json');
  fs.mkdirSync(path.join(dir, 'apps/web'), { recursive: true });
  fs.writeFileSync(lockPath, files.lock ?? 'lockfileVersion: 9.0\nimporters:\n  .: {}\n');
  fs.writeFileSync(pkgPath, files.pkg ?? '{"name":"fixture"}\n');
  fs.writeFileSync(webPkgPath, files.webPkg ?? '{"name":"web"}\n');
  return { lockPath, packageJsonPaths: [webPkgPath, pkgPath] };
}

describe('FORBIDDEN_GPL_RENDERER_DEPS', () => {
  it('覆盖六项禁词包名', () => {
    expect([...FORBIDDEN_GPL_RENDERER_DEPS]).toEqual([
      '@file-viewer/renderer-cad',
      '@file-viewer/renderer-3d',
      '@flyfish-dev/cad-viewer',
      'dwf-viewer',
      '@mlightcad/libredwg-web',
      'occt-import-js'
    ]);
  });
});

describe('checkGplIsolation', () => {
  it('干净 fixture 返回 []（含近似名边界不误报）', () => {
    const fixture = makeFixture('clean', {
      lock: [
        'lockfileVersion: 9.0',
        'importers:',
        '  apps/web:',
        '    dependencies:',
        "      '@file-viewer/core':",
        '        specifier: 3.4.2',
        '        version: 3.4.2',
        '      "@file-viewer/renderer-cads": 1.0.0',
        '      "@file-viewer/renderer-3d-utils": 1.0.0',
        '      dwf-viewer-wrapper: 1.0.0',
        '      my-occt-import-js: 1.0.0',
        'packages:',
        "  '@file-viewer/core@3.4.2': {}"
      ].join('\n'),
      webPkg: JSON.stringify({
        dependencies: {
          '@file-viewer/core': '3.4.2',
          '@file-viewer/renderer-cads': '1.0.0',
          'occt-import-js-lite': '1.0.0'
        }
      })
    });
    expect(checkGplIsolation(fixture)).toEqual([]);
  });

  it('各禁词以包名 / 引号 / 路径 / 版本后缀形态出现在任一文件均报违规', () => {
    const forms: Array<[string, string]> = [
      ['@file-viewer/renderer-cad', "packages:\n  '@file-viewer/renderer-cad@3.4.2': {}\n"],
      ['@file-viewer/renderer-3d', '    "@file-viewer/renderer-3d": 3.4.2\n'],
      ['@flyfish-dev/cad-viewer', '  node_modules/@flyfish-dev/cad-viewer/dist/index.js\n'],
      ['dwf-viewer', '  "dwf-viewer": "^0.6.8"\n'],
      ['@mlightcad/libredwg-web', '  /@mlightcad/libredwg-web/package.json\n'],
      ['occt-import-js', '  occt-import-js@0.0.23:\n']
    ];
    for (const [dep, content] of forms) {
      expect(FORBIDDEN_GPL_RENDERER_DEPS).toContain(dep);
      const inLock = makeFixture('lock-hit', { lock: content });
      const lockViolations = checkGplIsolation(inLock);
      expect(lockViolations.length, `lock:${dep}`).toBeGreaterThan(0);
      expect(lockViolations.join('\n'), `lock:${dep}`).toContain(dep);
      expect(lockViolations.join('\n'), `lock:${dep}`).toContain(inLock.lockPath);

      const inWebPkg = makeFixture('webpkg-hit', {
        webPkg: JSON.stringify({ dependencies: { [dep]: '1.0.0' } })
      });
      const webViolations = checkGplIsolation(inWebPkg);
      expect(webViolations.length, `webPkg:${dep}`).toBeGreaterThan(0);
      expect(webViolations.join('\n'), `webPkg:${dep}`).toContain(dep);
      expect(webViolations.join('\n'), `webPkg:${dep}`).toContain(
        path.join(path.dirname(inWebPkg.lockPath), 'apps/web/package.json')
      );
    }
  });

  it('根 package.json 命中亦报违规', () => {
    const fixture = makeFixture('root-pkg-hit', {
      pkg: JSON.stringify({ devDependencies: { 'dwf-viewer': '0.6.8' } })
    });
    const violations = checkGplIsolation(fixture);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.join('\n')).toContain(path.join(path.dirname(fixture.lockPath), 'package.json'));
    expect(violations.join('\n')).toContain('dwf-viewer');
  });

  it('待检文件缺失 fail-closed 报违规', () => {
    const fixture = makeFixture('missing');
    const violations = checkGplIsolation({
      lockPath: path.join(tmpRoot, 'does-not-exist-lock.yaml'),
      packageJsonPaths: fixture.packageJsonPaths
    });
    expect(violations.join('\n')).toContain('does-not-exist-lock.yaml');
  });

  it('当前仓真实 lock/package.json 干净（默认路径）', () => {
    expect(checkGplIsolation({})).toEqual([]);
  });
});

describe('CLI', () => {
  it('干净 exit 0；违规 exit 1 并列出违规文件与包名', () => {
    const clean = makeFixture('cli-clean');
    const ok = spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--lock',
        clean.lockPath,
        '--package-json',
        clean.packageJsonPaths[0],
        '--package-json',
        clean.packageJsonPaths[1]
      ],
      { encoding: 'utf8', cwd: REPO_ROOT }
    );
    expect(ok.status, `${ok.stdout}\n${ok.stderr}`).toBe(0);
    expect(ok.stdout).toContain('[gpl-isolation] OK');

    const bad = makeFixture('cli-bad', {
      lock: "packages:\n  '@file-viewer/renderer-cad@3.4.2': {}\n"
    });
    const fail = spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--lock',
        bad.lockPath,
        '--package-json',
        bad.packageJsonPaths[0],
        '--package-json',
        bad.packageJsonPaths[1]
      ],
      { encoding: 'utf8', cwd: REPO_ROOT }
    );
    expect(fail.status).toBe(1);
    expect(fail.stderr).toContain('@file-viewer/renderer-cad');
    expect(fail.stderr).toContain(bad.lockPath);
  });

  it('默认路径跑当前仓 exit 0', () => {
    const res = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: REPO_ROOT });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
    expect(res.stdout).toContain('[gpl-isolation] OK');
  });
});
