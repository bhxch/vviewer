// @vitest-environment node
// web-release-gate.test.ts — web 构建产物发布门禁正反例（Task 15）。
// 全用 mkdtemp fixture 构建目录：online（≤40MiB、无 grammar wasm/queries/foreign/engines、
// 无 gpl/exclude wasm、licenses 基础项齐全）/ offline（≤500MiB、core grammar+manifest+
// queries+licenses+foreign-assets+engines、无 gpl/exclude wasm、无 bytefield、
// 许可目录 ≤10MiB）；另跑 CLI 正反例。
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  OFFLINE_ENGINE_IDS as GATE_ENGINE_IDS,
  OFFLINE_NO_WASM_CORE_GAPS as GATE_GAPS,
  WEB_RELEASE_LIMITS,
  checkWebRelease,
  estimateZipBytes,
  listFiles,
  parseWebReleaseArgs
} from '../../web-release-gate.mjs';
import {
  OFFLINE_ENGINE_IDS as VITE_ENGINE_IDS,
  OFFLINE_NO_WASM_CORE_GAPS as VITE_GAPS
} from '../../../apps/web/vite.variantAssets.mjs';
import {
  OFFLINE_ENGINE_IDS as COLLECT_ENGINE_IDS,
  OFFLINE_NO_WASM_CORE_GAPS as COLLECT_GAPS
} from '../../../apps/vscode/scripts/collect-assets.mjs';
import { OFFLINE_CDN_ENGINE_IDS } from '../../../packages/vviewer-render-diagram/src/markdown/offlineEngines';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'tools/web-release-gate.mjs');
const GATE_ENGINES = ['excalidraw', 'd2', 'vega', 'hpcc', 'wavedrom', 'dbml', 'bpmn'];
const GAPS = ['djot', 'gitcommit', 'ink', 'nim', 'wit'];

let root: string;
let policyPath: string;
let languagesPath: string;

function write(rel: string, content: string | Buffer = 'x'): string {
  const p = path.isAbsolute(rel) ? rel : path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}

function makePolicy(): string {
  const policies = [
    { grammar: 'alpha', class: 'core', license: 'MIT' },
    { grammar: 'bravo', class: 'core', license: 'Apache-2.0' },
    ...GAPS.map((g) => ({ grammar: g, class: 'core', license: 'MIT' })),
    { grammar: 'gpllang', class: 'gpl', license: 'GPL-3.0-only' },
    { grammar: 'jinja2', class: 'gpl', license: 'GPL-3.0-only' },
    { grammar: 'excllang', class: 'exclude', reason: 'none' }
  ];
  write('policy.json', JSON.stringify({ schemaVersion: 1, policies }, null, 2));
  write(
    'languages.json',
    JSON.stringify({
      jinja: { grammar: 'jinja2' },
      nunjucks: { grammar: 'jinja2' },
      alpha: { grammar: 'alpha' }
    })
  );
  languagesPath = path.join(root, 'languages.json');
  return path.join(root, 'policy.json');
}

function check(opts: Parameters<typeof checkWebRelease>[0]) {
  return checkWebRelease({ languagesPath, ...opts });
}

function seedLicenses(build: string, variant: 'online' | 'offline'): void {
  const base = `${build}/licenses`;
  write(`${base}/LICENSE`, 'Apache License\n');
  write(`${base}/THIRD_PARTY_NOTICES.md`, '# Notices\n');
  write(`${base}/helix/MPL-2.0.txt`, 'MPL\n');
  write(`${base}/helix/LICENSE-README.md`, 'readme\n');
  write(`${base}/js/fixture-pkg/LICENSE`, 'MIT\n');
  write(`${base}/manifest.json`, '{"schemaVersion":1,"js":[]}\n');
  if (variant === 'offline') {
    for (const lang of ['alpha', 'bravo']) {
      write(`${base}/grammars/core/${lang}/LICENSE`, `${lang} license\n`);
    }
    write(`${base}/foreign/assets-standard/LICENSE`, 'standard license\n');
    for (const id of GATE_ENGINES) write(`${base}/engines/${id}/LICENSE`, `${id} license\n`);
  }
}

function makeOnline(overrides: Record<string, string | Buffer> = {}): string {
  const build = path.join(root, 'online');
  write('online/index.html', '<html></html>');
  write('online/_app/immutable/app.js', 'console.log(1)');
  seedLicenses(build, 'online');
  for (const [rel, content] of Object.entries(overrides)) write(`online/${rel}`, content);
  return build;
}

function makeOffline(overrides: Record<string, string | Buffer> = {}): string {
  const build = path.join(root, 'offline');
  write('offline/index.html', '<html></html>');
  write('offline/_app/immutable/app.js', 'console.log(1)');
  seedLicenses(build, 'offline');
  write(
    'offline/grammars/manifest.json',
    JSON.stringify({
      grammars: {
        alpha: { file: 'alpha.wasm', abi: null, sha256: 'a', aliases: [] },
        bravo: { file: 'bravo.wasm', abi: null, sha256: 'b', aliases: [] }
      }
    })
  );
  write('offline/grammars/alpha.wasm', 'alpha-wasm');
  write('offline/grammars/bravo.wasm', 'bravo-wasm');
  write('offline/queries/alpha/a.scm', '(a)');
  write('offline/queries/bravo/b.scm', '(b)');
  write('offline/queries/_typescript/helper.scm', '(helper)');
  write('offline/foreign-assets/vendor/docx/a.js', 'foreign');
  for (const id of GATE_ENGINES) write(`offline/engines/${id}.mjs`, `export default 1;\n`);
  for (const [rel, content] of Object.entries(overrides)) write(`offline/${rel}`, content);
  return build;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'web-release-gate-'));
  policyPath = makePolicy();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('limits / parseWebReleaseArgs', () => {
  it('硬门限常量：online 40MiB / offline 500MiB / 许可目录 10MiB', () => {
    expect(WEB_RELEASE_LIMITS.online).toBe(40 * 1024 * 1024);
    expect(WEB_RELEASE_LIMITS.offline).toBe(500 * 1024 * 1024);
    expect(WEB_RELEASE_LIMITS.licenseDir).toBe(10 * 1024 * 1024);
  });

  it('CLI 参数解析：--variant/--dir（含 = 形态）与 --policy；缺参/非法变体抛错', () => {
    expect(
      parseWebReleaseArgs(['--variant', 'offline', '--dir', 'apps/web/build', '--policy', 'p.json'])
    ).toEqual({
      variant: 'offline',
      dir: 'apps/web/build',
      policyPath: 'p.json',
      zipPath: null,
      languagesPath: null,
      help: false
    });
    expect(parseWebReleaseArgs(['--variant=online', '--dir=out', '--zip=web.zip'])).toEqual({
      variant: 'online',
      dir: 'out',
      policyPath: null,
      zipPath: 'web.zip',
      languagesPath: null,
      help: false
    });
    expect(
      parseWebReleaseArgs(['--variant', 'online', '--dir', 'out', '--languages', 'langs.json'])
    ).toMatchObject({ languagesPath: 'langs.json' });
    expect(() => parseWebReleaseArgs(['--variant', 'lite', '--dir', 'out'])).toThrow(/variant/);
    expect(() => parseWebReleaseArgs(['--variant', 'online'])).toThrow(/--dir/);
  });
});

describe('常量单源与 zip 估算', () => {
  it('引擎 id / 5 缺口常量各消费面与单源一致（防四处漂移）', () => {
    expect([...GATE_ENGINE_IDS]).toEqual([...OFFLINE_CDN_ENGINE_IDS]);
    expect([...VITE_ENGINE_IDS]).toEqual([...OFFLINE_CDN_ENGINE_IDS]);
    expect([...COLLECT_ENGINE_IDS]).toEqual([...OFFLINE_CDN_ENGINE_IDS]);
    expect([...GATE_GAPS]).toEqual([...COLLECT_GAPS]);
    expect([...VITE_GAPS]).toEqual([...COLLECT_GAPS]);
    expect([...GATE_GAPS]).toEqual(['djot', 'gitcommit', 'ink', 'nim', 'wit']);
  });

  it('estimateZipBytes：不可压缩文件按 store 计并含 local/central 头与 EOCD 22B', () => {
    const data = randomBytes(256);
    const p = path.join(root, 'rand.bin');
    fs.writeFileSync(p, data);
    const rel = 'rand.bin';
    const nameBytes = Buffer.byteLength(rel, 'utf8');
    expect(estimateZipBytes([{ rel, abs: p, bytes: data.length }])).toBe(
      30 + nameBytes + data.length + 46 + nameBytes + 22
    );
  });

  it.skipIf(process.platform === 'win32')('listFiles 拒绝符号链接目录环路（不无界递归）', () => {
    const dir = path.join(root, 'symlink-loop');
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sub/a.txt'), 'a');
    fs.symlinkSync(path.join(dir, 'sub'), path.join(dir, 'sub/loop'), 'dir');
    expect(() => listFiles(dir)).toThrow(/符号链接环路/);
  });
});

describe('online 门禁', () => {
  it('正例：无 grammar/queries/foreign/engines，licenses 基础项齐全，测量字节', () => {
    const dir = makeOnline();
    const result = check({ variant: 'online', dir, policyPath });
    expect(result.ok, result.errors.join('\n')).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.measured.totalBytes).toBeGreaterThan(0);
    expect(result.measured.zipBytes).toBeGreaterThan(0);
    // 与 estimateZipBytes 逐字节一致（不再用固定 1024B 余量——每文件头开销随文件数增长）
    expect(result.measured.zipBytes).toBe(estimateZipBytes(listFiles(dir)));
    expect(result.measured.sizeMeasuredBy).toBe('zip-estimate');
    expect(result.measured.licenseBytes).toBeGreaterThan(0);
    expect(result.variant).toBe('online');
  });

  it('反例：出现 grammars/queries/foreign-assets/engines 任一即红', () => {
    for (const rel of [
      'grammars/alpha.wasm',
      'queries/alpha/a.scm',
      'foreign-assets/vendor/a.js',
      'engines/excalidraw.mjs'
    ]) {
      const dir = makeOnline({ [rel]: 'x' });
      const result = check({ variant: 'online', dir, policyPath });
      expect(result.ok, rel).toBe(false);
      expect(result.errors.join('\n'), rel).toMatch(/online/);
      fs.rmSync(path.join(root, 'online'), { recursive: true, force: true });
    }
  });

  it('反例：任何位置出现 gpl/exclude wasm、缺许可文件、许可目录超限、体积超限均红', () => {
    const gplDir = makeOnline({ '_app/immutable/gpllang.wasm': 'gpl' });
    let res = check({ variant: 'online', dir: gplDir, policyPath });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/gpllang\.wasm/);
    fs.rmSync(path.join(root, 'online'), { recursive: true, force: true });

    const missingLicense = makeOnline();
    fs.rmSync(path.join(missingLicense, 'licenses/THIRD_PARTY_NOTICES.md'));
    res = check({ variant: 'online', dir: missingLicense, policyPath });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/THIRD_PARTY_NOTICES/);
    fs.rmSync(path.join(root, 'online'), { recursive: true, force: true });

    const bigLicense = makeOnline();
    fs.writeFileSync(path.join(bigLicense, 'licenses/extra.txt'), Buffer.alloc(4096, 0x41));
    res = check({
      variant: 'online',
      dir: bigLicense,
      policyPath,
      limits: { ...WEB_RELEASE_LIMITS, licenseDir: 100 }
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/许可目录超限/);
    fs.rmSync(path.join(root, 'online'), { recursive: true, force: true });

    const big = makeOnline();
    // 不可压缩随机字节：deflate 估算仍 > 1024B（全 A 缓冲区会压缩到几十字节，测不到门）
    fs.writeFileSync(path.join(big, '_app/immutable/big.js'), Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 131 + 17) % 256)));
    res = check({
      variant: 'online',
      dir: big,
      policyPath,
      limits: { ...WEB_RELEASE_LIMITS, online: 1024 }
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/总体积超限|超限/);
  });

  it.skipIf(process.platform === 'win32')('反例：符号链接目录环路被收集为错误而非挂死', () => {
    const dir = makeOnline();
    fs.symlinkSync(path.join(dir, '_app'), path.join(dir, '_app/loop'), 'dir');
    const res = check({ variant: 'online', dir, policyPath });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/符号链接环路/);
  });

  it('--zip 实测：传入实际 zip 文件字节作为体积口径', () => {
    const dir = makeOnline();
    const zipPath = path.join(root, 'online.zip');
    fs.writeFileSync(zipPath, Buffer.alloc(2048, 0x7a));
    const res = check({
      variant: 'online',
      dir,
      zipPath,
      policyPath,
      limits: { ...WEB_RELEASE_LIMITS, online: 1024 }
    });
    expect(res.ok).toBe(false);
    expect(res.measured.sizeMeasuredBy).toBe('zip');
    expect(res.measured.zipBytes).toBe(2048);
    expect(res.errors.join('\n')).toMatch(/zip 实测/);
  });
});

describe('offline 门禁', () => {
  it('正例：core grammar/manifest/queries/licenses/foreign-assets/engines 齐全', () => {
    const dir = makeOffline();
    const result = check({ variant: 'offline', dir, policyPath });
    expect(result.ok, result.errors.join('\n')).toBe(true);
    expect(result.measured.languages).toBe(2);
    expect(result.measured.foreignFiles).toBe(1);
    expect(result.measured.engineFiles).toBe(GATE_ENGINES.length);
  });

  it('反例：缺 core wasm / manifest 含 gpl / 缺 queries / 缺 foreign / 缺引擎 / bytefield / 缺各类许可', () => {
    const cases: Array<[string, () => string, RegExp]> = [
      [
        '缺 core wasm',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'grammars/bravo.wasm'));
          return dir;
        },
        /bravo/
      ],
      [
        'manifest 含 gpl 语言',
        () => {
          const dir = makeOffline({
            'grammars/manifest.json': JSON.stringify({
              grammars: {
                alpha: { file: 'alpha.wasm' },
                bravo: { file: 'bravo.wasm' },
                gpllang: { file: 'gpllang.wasm' }
              }
            })
          });
          fs.writeFileSync(path.join(dir, 'grammars/gpllang.wasm'), 'gpl');
          return dir;
        },
        /gpllang/
      ],
      [
        '缺 queries',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'queries'), { recursive: true, force: true });
          return dir;
        },
        /queries/
      ],
      [
        '非 core queries 目录',
        () => {
          const dir = makeOffline({ 'queries/gpllang/g.scm': '(g)' });
          return dir;
        },
        /queries.*gpllang|gpllang.*queries/
      ],
      [
        'non-core 别名查询目录 nunjucks→jinja2',
        () => {
          const dir = makeOffline({ 'queries/nunjucks/n.scm': '(n)' });
          return dir;
        },
        /nunjucks.*jinja2|jinja2.*nunjucks/
      ],
      [
        'non-core 别名查询目录 jinja→jinja2',
        () => {
          const dir = makeOffline({ 'queries/jinja/j.scm': '(j)' });
          return dir;
        },
        /jinja.*jinja2|jinja2.*jinja/
      ],
      [
        '缺 foreign-assets',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'foreign-assets'), { recursive: true, force: true });
          return dir;
        },
        /foreign-assets/
      ],
      [
        '缺引擎文件',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'engines/vega.mjs'));
          return dir;
        },
        /engines.*vega|vega/
      ],
      [
        'bytefield 引擎不得入包',
        () => {
          const dir = makeOffline({ 'engines/bytefield.mjs': 'export default 1;' });
          return dir;
        },
        /bytefield/
      ],
      [
        '缺 grammar 许可目录',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'licenses/grammars/core/bravo'), { recursive: true, force: true });
          return dir;
        },
        /grammars\/core\/bravo|grammar 许可/
      ],
      [
        '缺 foreign 许可目录',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'licenses/foreign'), { recursive: true, force: true });
          return dir;
        },
        /licenses\/foreign|foreign 许可/
      ],
      [
        '缺 engine 许可目录',
        () => {
          const dir = makeOffline();
          fs.rmSync(path.join(dir, 'licenses/engines/hpcc'), { recursive: true, force: true });
          return dir;
        },
        /engines\/hpcc|engine 许可/
      ]
    ];
    for (const [label, build, re] of cases) {
      fs.rmSync(path.join(root, 'offline'), { recursive: true, force: true });
      const dir = build();
      const result = check({ variant: 'offline', dir, policyPath });
      expect(result.ok, label).toBe(false);
      expect(result.errors.join('\n'), label).toMatch(re);
    }
  });

  it('反例：gpl wasm、许可目录超限、总体积超限', () => {
    let dir = makeOffline({ 'grammars/gpllang.wasm': 'gpl' });
    let res = check({ variant: 'offline', dir, policyPath });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/gpllang\.wasm/);
    fs.rmSync(path.join(root, 'offline'), { recursive: true, force: true });

    dir = makeOffline();
    fs.writeFileSync(path.join(dir, 'licenses/extra.txt'), Buffer.alloc(4096, 0x41));
    res = check({
      variant: 'offline',
      dir,
      policyPath,
      limits: { ...WEB_RELEASE_LIMITS, licenseDir: 100 }
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/许可目录超限/);
    fs.rmSync(path.join(root, 'offline'), { recursive: true, force: true });

    dir = makeOffline();
    fs.writeFileSync(path.join(dir, '_app/immutable/big.js'), Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 131 + 17) % 256)));
    res = check({
      variant: 'offline',
      dir,
      policyPath,
      limits: { ...WEB_RELEASE_LIMITS, offline: 100 }
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/超限/);
  });
});

describe('GPL 可选渲染器产物隔离（online / offline 双变体）', () => {
  const FORBIDDEN_CASES: Array<[string, string]> = [
    ['_app/immutable/gpl-renderers/x.js', 'gpl-renderers'],
    ['assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm', 'assets/viewer/wasm/cad/'],
    ['assets/viewer/wasm/model/occt-import-js.wasm', 'occt-import-js.wasm'],
    ['licenses/gpl-renderers/LICENSE', 'licenses/gpl-renderers/LICENSE']
  ];

  for (const variant of ['online', 'offline'] as const) {
    it(`${variant} 反例：出现 gpl-renderers 路径 / cad wasm / occt-import-js.wasm / gpl-renderers 许可均红`, () => {
      for (const [rel] of FORBIDDEN_CASES) {
        fs.rmSync(path.join(root, variant), { recursive: true, force: true });
        const dir = variant === 'online' ? makeOnline({ [rel]: 'gpl' }) : makeOffline({ [rel]: 'gpl' });
        const res = check({ variant, dir, policyPath });
        expect(res.ok, `${variant}:${rel}`).toBe(false);
        const errs = res.errors.filter((e) => e.includes('主构建不得包含 GPL 可选渲染器产物'));
        expect(errs.join('\n'), `${variant}:${rel}`).toContain(rel);
      }
    });
  }

  it('不误伤近似路径（occt-import-js.js 非 wasm / cad 目录名不完整）', () => {
    const dir = makeOnline({
      'assets/viewer/wasm/model/occt-import-js.js': 'js',
      'assets/viewer/wasm/cad-other/x.js': 'x'
    });
    const res = check({ variant: 'online', dir, policyPath });
    expect(res.ok, res.errors.join('\n')).toBe(true);
  });
});

describe('CLI', () => {
  it('正例 exit 0 并打印测得体积；反例 exit 1 并列出错误', () => {
    const okDir = makeOffline();
    const ok = spawnSync(process.execPath, [SCRIPT, '--variant', 'offline', '--dir', okDir, '--policy', policyPath, '--languages', languagesPath], {
      encoding: 'utf8'
    });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toMatch(/web-release-gate.*offline/);
    expect(ok.stdout).toMatch(/MiB/);

    fs.rmSync(path.join(okDir, 'engines/bytefield.mjs'), { force: true });
    fs.writeFileSync(path.join(okDir, 'engines/bytefield.mjs'), 'x');
    const bad = spawnSync(process.execPath, [SCRIPT, '--variant', 'offline', '--dir', okDir, '--policy', policyPath, '--languages', languagesPath], {
      encoding: 'utf8'
    });
    expect(bad.status).toBe(1);
    expect(`${bad.stdout}\n${bad.stderr}`).toMatch(/bytefield/);
  });
});
