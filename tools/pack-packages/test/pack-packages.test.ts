// pack-packages.test.ts — 源码包打包器许可文本分发单测（临时 fixture 仓，不依赖真实 emit/生成物）。
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PACKAGES, packOne } from '../../pack-packages.mjs';

const tmpRoots: string[] = [];

afterAll(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true });
});

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

interface FixtureOptions {
  withLicenses?: boolean;
  licensesDotOnly?: boolean;
  licensesIsFile?: boolean;
  withNotices?: boolean;
  noticesText?: string;
  licenseText?: string;
}

interface Fixture {
  root: string;
}

/** 临时 fixture 仓：8 包清单中用到的两包（普通包 + highlight）emit 产物、根许可/通知、生成 LICENSES/。 */
function makeFixture({ withLicenses = true, licensesDotOnly = false, licensesIsFile = false, withNotices = true, noticesText = '# Third-Party Notices\n\nfixture notices\n', licenseText = 'fixture third-party license\n' }: FixtureOptions = {}): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-packages-'));
  tmpRoots.push(root);
  write(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', private: true, repository: { type: 'git', url: 'git+https://example.invalid/vviewer.git' } }));
  write(path.join(root, 'LICENSE'), 'Apache License 2.0\n');
  if (withNotices) write(path.join(root, 'THIRD_PARTY_NOTICES.md'), noticesText);
  if (licensesIsFile) {
    write(path.join(root, 'LICENSES'), 'not a directory');
  } else if (withLicenses) {
    write(path.join(root, 'LICENSES/js/alpha/LICENSE'), licenseText);
    write(path.join(root, 'LICENSES/rust/beta/LICENSE'), 'fixture rust license\n');
    write(path.join(root, 'LICENSES/helix/MPL-2.0.txt'), 'fixture MPL text\n');
    write(path.join(root, 'LICENSES/helix/LICENSE-README.md'), 'fixture MPL notice\n');
    write(path.join(root, 'LICENSES/README.md'), 'fixture licenses index\n');
    write(path.join(root, 'LICENSES/.gitkeep'), '');
  } else if (licensesDotOnly) {
    write(path.join(root, 'LICENSES/.gitkeep'), '');
    write(path.join(root, 'LICENSES/nested/.keep'), '');
  }

  // 普通包（emitRoot='.'）
  write(
    path.join(root, 'packages/vviewer-detect/package.json'),
    JSON.stringify({ name: '@bhxch/vviewer-detect', version: '0.1.0', type: 'module', main: 'src/index.ts', exports: { '.': './src/index.ts' }, license: 'Apache-2.0', description: 'fixture detect' }),
  );
  write(path.join(root, 'packages/vviewer-detect/dist/index.js'), 'export const detect = 1;\n');
  write(path.join(root, 'packages/vviewer-detect/dist/index.d.ts'), 'export declare const detect: number;\n');
  write(path.join(root, 'packages/vviewer-detect/src/index.ts'), 'export const detect = 1;\n');
  write(path.join(root, 'packages/vviewer-detect/README.md'), '# vviewer-detect\n');

  // highlight 包（emitRoot='src'，assets/ 整目录复制）
  write(
    path.join(root, 'packages/vviewer-highlight/package.json'),
    JSON.stringify({
      name: '@bhxch/vviewer-highlight',
      version: '0.1.0',
      type: 'module',
      main: 'src/index.ts',
      exports: { '.': './src/index.ts', './assets/*': './assets/*' },
      license: 'Apache-2.0',
    }),
  );
  write(path.join(root, 'packages/vviewer-highlight/dist/src/index.js'), 'export const highlight = 1;\n');
  write(path.join(root, 'packages/vviewer-highlight/dist/src/index.d.ts'), 'export declare const highlight: number;\n');
  write(path.join(root, 'packages/vviewer-highlight/src/index.ts'), 'export const highlight = 1;\n');
  write(path.join(root, 'packages/vviewer-highlight/README.md'), '# vviewer-highlight\n');
  write(path.join(root, 'packages/vviewer-highlight/assets/MPL-2.0.txt'), 'Mozilla Public License Version 2.0\n\nfixture MPL full text\n');
  write(path.join(root, 'packages/vviewer-highlight/assets/LICENSE-README.md'), '# MPL-2.0 modification notice\n');
  write(path.join(root, 'packages/vviewer-highlight/assets/languages.json'), '{}\n');

  return { root };
}

function packFixture(root: string, dir: string) {
  const pkg = PACKAGES.find((p: { dir: string }) => p.dir === dir);
  if (!pkg) throw new Error(`fixture missing package config: ${dir}`);
  return packOne(pkg, { scope: '@bhxch', version: '1.2.3', root });
}

function readPkgJson(root: string, dir: string) {
  return JSON.parse(fs.readFileSync(path.join(root, 'packages', dir, 'dist/package.json'), 'utf8')) as {
    files: string[];
    contentHash: string;
    repository?: { url: string; directory: string };
  };
}

describe('packOne 许可文本随源码包分发', () => {
  it('普通源码包 dist 根复制 THIRD_PARTY_NOTICES.md 与 LICENSES/ 整树，files/哈希纳入且点文件不入包', () => {
    const { root } = makeFixture();
    const result = packFixture(root, 'vviewer-detect');
    const dist = path.join(root, 'packages/vviewer-detect/dist');

    expect(fs.readFileSync(path.join(dist, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toBe('# Third-Party Notices\n\nfixture notices\n');
    expect(fs.readFileSync(path.join(dist, 'LICENSES/js/alpha/LICENSE'), 'utf8')).toBe('fixture third-party license\n');
    expect(fs.readFileSync(path.join(dist, 'LICENSES/rust/beta/LICENSE'), 'utf8')).toBe('fixture rust license\n');
    expect(fs.readFileSync(path.join(dist, 'LICENSES/helix/MPL-2.0.txt'), 'utf8')).toBe('fixture MPL text\n');
    expect(fs.readFileSync(path.join(dist, 'LICENSES/README.md'), 'utf8')).toBe('fixture licenses index\n');
    expect(fs.existsSync(path.join(dist, 'LICENSES/.gitkeep'))).toBe(false);
    expect(fs.readFileSync(path.join(dist, 'LICENSE'), 'utf8')).toBe('Apache License 2.0\n');
    expect(fs.existsSync(path.join(dist, 'README.md'))).toBe(true);

    const pkg = readPkgJson(root, 'vviewer-detect');
    expect(pkg.files).toEqual(['LICENSE', 'LICENSES', 'README.md', 'THIRD_PARTY_NOTICES.md', 'index.d.ts', 'index.js']);
    expect(pkg.contentHash).toBe(result.contentHash);
    expect(pkg.repository).toEqual({ type: 'git', url: 'git+https://example.invalid/vviewer.git', directory: 'packages/vviewer-detect' });
  });

  it('highlight 包经 assets/ 整目录自动带 MPL-2.0.txt 与 LICENSE-README.md，并同样随附根通知与 LICENSES', () => {
    const { root } = makeFixture();
    const result = packFixture(root, 'vviewer-highlight');
    const dist = path.join(root, 'packages/vviewer-highlight/dist');

    expect(fs.readFileSync(path.join(dist, 'assets/MPL-2.0.txt'), 'utf8')).toBe('Mozilla Public License Version 2.0\n\nfixture MPL full text\n');
    expect(fs.readFileSync(path.join(dist, 'assets/LICENSE-README.md'), 'utf8')).toBe('# MPL-2.0 modification notice\n');
    expect(fs.existsSync(path.join(dist, 'assets/languages.json'))).toBe(true);
    expect(fs.existsSync(path.join(dist, 'LICENSES/js/alpha/LICENSE'))).toBe(true);
    expect(fs.readFileSync(path.join(dist, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toContain('fixture notices');

    const pkg = readPkgJson(root, 'vviewer-highlight');
    expect(pkg.files).toEqual(['LICENSE', 'LICENSES', 'README.md', 'THIRD_PARTY_NOTICES.md', 'assets', 'src']);
    expect(pkg.contentHash).toBe(result.contentHash);
  });

  it('仓库无生成 LICENSES/ 目录（干净 worktree）时仍复制通知，files 不含 LICENSES 且不报错', () => {
    const { root } = makeFixture({ withLicenses: false });
    packFixture(root, 'vviewer-detect');
    const dist = path.join(root, 'packages/vviewer-detect/dist');

    expect(fs.existsSync(path.join(dist, 'LICENSES'))).toBe(false);
    expect(fs.existsSync(path.join(dist, 'THIRD_PARTY_NOTICES.md'))).toBe(true);
    expect(readPkgJson(root, 'vviewer-detect').files).not.toContain('LICENSES');
  });

  it('仓库根 LICENSES 仅点文件时不产出空 dist/LICENSES（files 不含 LICENSES）', () => {
    const { root } = makeFixture({ withLicenses: false, licensesDotOnly: true });
    packFixture(root, 'vviewer-detect');
    const dist = path.join(root, 'packages/vviewer-detect/dist');
    expect(fs.existsSync(path.join(dist, 'LICENSES'))).toBe(false);
    expect(readPkgJson(root, 'vviewer-detect').files).not.toContain('LICENSES');
  });

  it('仓库根 LICENSES 非目录即 fail-fast', () => {
    const { root } = makeFixture({ withLicenses: false, licensesIsFile: true });
    expect(() => packFixture(root, 'vviewer-detect')).toThrow(/LICENSES 非目录/);
  });

  it('缺根 THIRD_PARTY_NOTICES.md 即 fail-fast（不产出缺通知的残包）', () => {
    const { root } = makeFixture({ withNotices: false });
    expect(() => packFixture(root, 'vviewer-detect')).toThrow(/THIRD_PARTY_NOTICES\.md/);
  });

  it('contentHash 覆盖新增许可文件：通知或 LICENSES 内容变化改变哈希，同内容跨临时目录稳定', () => {
    const a = makeFixture();
    const rA = packFixture(a.root, 'vviewer-detect');

    const b = makeFixture();
    const rB = packFixture(b.root, 'vviewer-detect');
    expect(rB.contentHash).toBe(rA.contentHash);

    const c = makeFixture({ noticesText: '# Third-Party Notices\n\nchanged notices\n' });
    const rC = packFixture(c.root, 'vviewer-detect');
    expect(rC.contentHash).not.toBe(rA.contentHash);

    const d = makeFixture({ licenseText: 'changed third-party license\n' });
    const rD = packFixture(d.root, 'vviewer-detect');
    expect(rD.contentHash).not.toBe(rA.contentHash);
  });
});
