// @vitest-environment node
// 本文件是纯 Node 构建工具单测：显式 node 环境（jsdom 的跨 realm TextEncoder 会让
// esbuild 启动不变量失败；工具本身零 DOM 依赖）。
// offline-assets.test.ts — Task 14 单测（本地 fixture tarball + mock fetch，全离线）。
// 覆盖：foreign 合并树/许可/清单/缺 LICENSE 抛错/冲突防护/CLI 参数门；CDN 引擎
// 7 个允许清单与 bytefield 排除、+esm 自包含检查与 /npm/ 依赖图 esbuild 打包、
// 许可抓取与 canonical 回退、缺 LICENSE 抛错、清单合并与 CLI 参数门。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOREIGN_PACKAGE_SPECS, fetchForeignAssets, parseForeignCliArgs } from '../fetch-foreign-assets.mjs';
import { ENGINE_SPECS, fetchCdnEngines, parseEngineCliArgs } from '../fetch-cdn-engines.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const FOREIGN_SCRIPT = path.resolve(HERE, '..', 'fetch-foreign-assets.mjs');
const ENGINES_SCRIPT = path.resolve(HERE, '..', 'fetch-cdn-engines.mjs');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function sha256Text(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

interface EngineModuleEntry {
  pkg: string;
  version: string;
  urls: string[];
  declaredLicense: string | null;
  licenseSource: string;
  licenseFallbackReason: string | null;
  licenseDir: string;
  licenseFiles: string[];
  [key: string]: unknown;
}

interface EngineResultEntry {
  id: string;
  package: string;
  version: string;
  bundled: boolean;
  selfContained: boolean;
  moduleCount: number;
  modules: EngineModuleEntry[];
  licenseSource: string;
  licenseFallbackReason: string | null;
  licenseFiles: string[];
  [key: string]: unknown;
}

function engineEntry(result: { engines: object[] }, index = 0): EngineResultEntry {
  const entry = result.engines[index];
  if (entry === undefined) throw new Error(`engine entry #${index} missing`);
  return entry as EngineResultEntry;
}

/** 构造最小 ustar tar.gz（测试 fixture，不依赖系统 tar 创建；解包侧可用系统 tar）。 */
function makeTarGz(entries: Record<string, string>): Buffer {
  const chunks: Buffer[] = [];
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512);
    const nameBytes = Buffer.from(name, 'utf8');
    if (nameBytes.length > 100) throw new Error(`fixture tar path too long: ${name}`);
    nameBytes.copy(header, 0);
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write('00000000000\0', 136, 'ascii');
    header.fill(0x20, 148, 156); // checksum 计算期填空格
    header.write('0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    chunks.push(header);
    chunks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad > 0) chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks));
}

function fixturePackageTar(options: {
  license?: string | null;
  notice?: string | null;
  vendor?: Record<string, string>;
  wasm?: Record<string, string>;
  metadata?: string;
}): Buffer {
  const entries: Record<string, string> = {
    'package/package.json': JSON.stringify({ name: 'fixture', version: '3.4.2' }),
    'package/viewer/file-viewer-asset-pack.json': options.metadata ?? '{"fixture":true}'
  };
  if (options.license !== null) entries['package/LICENSE'] = options.license ?? 'MIT fixture license\n';
  if (options.notice !== null) entries['package/NOTICE.md'] = options.notice ?? 'fixture notice\n';
  for (const [rel, content] of Object.entries(options.vendor ?? { 'a.txt': 'A' })) {
    entries[`package/viewer/vendor/${rel}`] = content;
  }
  for (const [rel, content] of Object.entries(options.wasm ?? {})) {
    entries[`package/viewer/wasm/${rel}`] = content;
  }
  return makeTarGz(entries);
}

function registryTarUrl(pkgName: string, version: string): string {
  const base = pkgName.startsWith('@') ? pkgName.split('/')[1]! : pkgName;
  return `https://registry.npmjs.org/${pkgName}/-/${base}-${version}.tgz`;
}

let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-assets-test-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('FOREIGN_PACKAGE_SPECS 与 web 清单同源', () => {
  it('10 个 @file-viewer/assets-*@3.4.2，顺序与 FOREIGN_ASSET_PACKAGES 一致', () => {
    expect(FOREIGN_PACKAGE_SPECS).toHaveLength(10);
    for (const spec of FOREIGN_PACKAGE_SPECS) {
      expect(spec).toMatch(/^@file-viewer\/assets-[a-z0-9-]+@3\.4\.2$/);
    }
    const webSrc = readRepoFile('apps/web/src/lib/foreignAssets.ts');
    const block = /export const FOREIGN_ASSET_PACKAGES\s*=\s*\[([\s\S]*?)\]/.exec(webSrc);
    expect(block).not.toBeNull();
    const blockBody = block?.[1] ?? '';
    const names = [...blockBody.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
    const specNames = FOREIGN_PACKAGE_SPECS.map((spec) =>
      spec.replace(/^@file-viewer\//, '').replace(/@[^@]+$/, '')
    );
    expect(specNames).toEqual(names);
  });
});

describe('fetchForeignAssets', () => {
  it('合并 viewer 下全部资产目录（vendor+wasm）、保留布局、复制许可、写 manifest', async () => {
    const specs = ['@file-viewer/assets-standard@3.4.2', '@file-viewer/assets-data@3.4.2'];
    const tarByUrl = new Map<string, Buffer>([
      [
        registryTarUrl('@file-viewer/assets-standard', '3.4.2'),
        fixturePackageTar({
          license: 'standard license text\n',
          notice: 'standard notice text\n',
          vendor: { 'a.txt': 'A' }
        })
      ],
      [
        registryTarUrl('@file-viewer/assets-data', '3.4.2'),
        fixturePackageTar({
          license: 'data license text\n',
          notice: null,
          vendor: { 'data/table.bin': 'table' },
          wasm: { 'data/sql-wasm.wasm': 'wasm-data' }
        })
      ]
    ]);
    const calls: string[] = [];
    const outDir = path.join(tmpRoot, 'out');
    const workDir = path.join(tmpRoot, 'work');
    const result = await fetchForeignAssets({
      outDir,
      workDir,
      specs,
      fetchTarball: async (url: string) => {
        calls.push(url);
        const tar = tarByUrl.get(url);
        if (!tar) throw new Error(`unexpected tarball url: ${url}`);
        return tar;
      }
    });

    expect(calls).toEqual([...tarByUrl.keys()]);
    // 合并树：viewer 子目录保留相对布局；viewer 根元数据不合并
    expect(fs.readFileSync(path.join(outDir, 'foreign-assets/vendor/a.txt'), 'utf8')).toBe('A');
    expect(fs.readFileSync(path.join(outDir, 'foreign-assets/vendor/data/table.bin'), 'utf8')).toBe('table');
    expect(fs.readFileSync(path.join(outDir, 'foreign-assets/wasm/data/sql-wasm.wasm'), 'utf8')).toBe(
      'wasm-data'
    );
    expect(fs.existsSync(path.join(outDir, 'foreign-assets/file-viewer-asset-pack.json'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'foreign-assets/package.json'))).toBe(false);

    // 许可复制到 per-package 目录
    expect(
      fs.readFileSync(path.join(outDir, 'licenses/foreign/assets-standard/LICENSE'), 'utf8')
    ).toBe('standard license text\n');
    expect(
      fs.readFileSync(path.join(outDir, 'licenses/foreign/assets-standard/NOTICE.md'), 'utf8')
    ).toBe('standard notice text\n');
    expect(fs.readFileSync(path.join(outDir, 'licenses/foreign/assets-data/LICENSE'), 'utf8')).toBe(
      'data license text\n'
    );

    // manifest 字段与哈希
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.foreign.packages).toHaveLength(2);
    const first = manifest.foreign.packages[0];
    expect(first.name).toBe('@file-viewer/assets-standard');
    expect(first.version).toBe('3.4.2');
    expect(first.spec).toBe('@file-viewer/assets-standard@3.4.2');
    expect(first.files).toBe(1);
    expect(first.bytes).toBe(1);
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(first.licenseDir).toBe('licenses/foreign/assets-standard');
    expect(first.licenseFiles).toEqual(['LICENSE', 'NOTICE.md']);
    expect(first.viewerDirs).toEqual(['vendor']);
    const second = manifest.foreign.packages[1];
    expect(second.files).toBe(2);
    expect(second.viewerDirs).toEqual(['vendor', 'wasm']);
    expect(manifest.foreign.totals).toEqual({ packages: 2, files: 3, bytes: 15 });
    expect(result.totals).toEqual({ packages: 2, files: 3, bytes: 15 });
    expect(result.manifestPath).toBe(path.join(outDir, 'manifest.json'));
  });

  it('workDir 缓存 tarball：重跑不重新下载且幂等清理输出', async () => {
    const outDir = path.join(tmpRoot, 'out');
    const workDir = path.join(tmpRoot, 'work');
    const specs = ['@file-viewer/assets-standard@3.4.2'];
    const tar = fixturePackageTar({ vendor: { 'a.txt': 'A' } });
    await fetchForeignAssets({
      outDir,
      workDir,
      specs,
      fetchTarball: async () => tar
    });
    fs.writeFileSync(path.join(outDir, 'foreign-assets/stale.txt'), 'stale');
    await fetchForeignAssets({
      outDir,
      workDir,
      specs,
      fetchTarball: async () => {
        throw new Error('should reuse cached tarball');
      }
    });
    expect(fs.existsSync(path.join(outDir, 'foreign-assets/stale.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(outDir, 'foreign-assets/vendor/a.txt'), 'utf8')).toBe('A');
  });

  it('缺 LICENSE/NOTICE 抛错且不留下半成品资产', async () => {
    const outDir = path.join(tmpRoot, 'out');
    const tar = fixturePackageTar({ license: null, notice: null, vendor: { 'a.txt': 'A' } });
    await expect(
      fetchForeignAssets({
        outDir,
        workDir: path.join(tmpRoot, 'work'),
        specs: ['@file-viewer/assets-standard@3.4.2'],
        fetchTarball: async () => tar
      })
    ).rejects.toThrow(/LICENSE|NOTICE/);
    expect(fs.existsSync(path.join(outDir, 'foreign-assets/vendor/a.txt'))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'manifest.json'))).toBe(false);
  });

  it('跨包文件路径冲突 fail-fast（不静默覆盖）', async () => {
    const tarA = fixturePackageTar({ license: 'la\n', vendor: { 'same.txt': 'A' } });
    const tarB = fixturePackageTar({ license: 'lb\n', vendor: { 'same.txt': 'B' } });
    await expect(
      fetchForeignAssets({
        outDir: path.join(tmpRoot, 'out'),
        workDir: path.join(tmpRoot, 'work'),
        specs: ['@file-viewer/assets-standard@3.4.2', '@file-viewer/assets-data@3.4.2'],
        fetchTarball: async (url: string) =>
          url.includes('assets-standard') ? tarA : tarB
      })
    ).rejects.toThrow(/冲突/);
  });

  it('缺 viewer 资产目录抛错', async () => {
    const tar = makeTarGz({
      'package/LICENSE': 'license\n',
      'package/viewer/file-viewer-asset-pack.json': '{}'
    });
    await expect(
      fetchForeignAssets({
        outDir: path.join(tmpRoot, 'out'),
        workDir: path.join(tmpRoot, 'work'),
        specs: ['@file-viewer/assets-standard@3.4.2'],
        fetchTarball: async () => tar
      })
    ).rejects.toThrow(/viewer/);
  });

  it('parseForeignCliArgs：--out / --work-dir / --opt=value / 缺值与未知参数报错', () => {
    expect(parseForeignCliArgs([])).toMatchObject({ ok: false });
    expect(parseForeignCliArgs(['--out'])).toMatchObject({ ok: false });
    expect(parseForeignCliArgs(['--bogus'])).toMatchObject({ ok: false });
    expect(parseForeignCliArgs(['--work-dir'])).toMatchObject({ ok: false });
    expect(parseForeignCliArgs(['--out', 'x'])).toEqual({
      ok: true,
      outDir: 'x',
      workDir: undefined
    });
    expect(parseForeignCliArgs(['--out=x', '--work-dir', 'w'])).toEqual({
      ok: true,
      outDir: 'x',
      workDir: 'w'
    });
  });

  it('CLI 缺 --out / 未知参数以非 0 退出且不触网', () => {
    const missing = spawnSync(process.execPath, [FOREIGN_SCRIPT], { encoding: 'utf8' });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('--out');
    const unknown = spawnSync(process.execPath, [FOREIGN_SCRIPT, '--bogus'], { encoding: 'utf8' });
    expect(unknown.status).not.toBe(0);
    expect(unknown.stderr).toContain('bogus');
  });
});

describe('ENGINE_SPECS 与允许引擎清单同源（7 个，无 bytefield）', () => {
  it('恰好 7 个引擎，顺序与各消费面常量集一致；无 bytefield-svg；URL 钉死版本', () => {
    expect(ENGINE_SPECS).toHaveLength(7);
    const ids = ENGINE_SPECS.map((spec: { id: string }) => spec.id);
    expect(ids).toEqual(['excalidraw', 'd2', 'vega', 'hpcc', 'wavedrom', 'dbml', 'bpmn']);
    expect(new Set(ids).size).toBe(7);
    expect(JSON.stringify(ENGINE_SPECS)).not.toMatch(/bytefield/i);

    const diagramSrc = readRepoFile('packages/vviewer-render-diagram/src/markdown/offlineEngines.ts');
    const collectSrc = readRepoFile('apps/vscode/scripts/collect-assets.mjs');
    for (const [label, src] of [
      ['packages offlineEngines.ts', diagramSrc],
      ['apps/vscode collect-assets.mjs', collectSrc]
    ] as const) {
      const block = /OFFLINE_(?:CDN_)?ENGINE_IDS\s*=\s*(?:Object\.freeze\()?\[([\s\S]*?)\]/.exec(src);
      expect(block, label).not.toBeNull();
      const listed = [...(block?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
      expect([...listed].sort(), label).toEqual([...ids].sort());
    }

    for (const spec of ENGINE_SPECS) {
      expect(spec.url).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/.+@\d+\.\d+\.\d+/);
      expect(spec.url).toContain('+esm');
      expect(spec.url).not.toContain('@latest');
      expect(typeof spec.licensePkg).toBe('string');
      expect(spec.licensePkg).toMatch(/@\d+\.\d+\.\d+$/);
      expect(typeof spec.licenseId).toBe('string');
    }
  });
});

describe('fetchCdnEngines', () => {
  function engineMocks(): { fetchText: ReturnType<typeof vi.fn> } {
    const fetchText = vi.fn(async (url: string) => {
      if (url.endsWith('+esm')) {
        return `export const engine = ${JSON.stringify(new URL(url).pathname)};\n`;
      }
      if (/\/(?:LICENSE(?:\.txt)?|THIRD_PARTY_NOTICES\.txt)$/.test(url)) {
        return `license text for ${url}\n`;
      }
      throw new Error(`404 ${url}`);
    });
    return { fetchText };
  }

  it('默认 7 引擎写入 engines/<id>.mjs、许可全文与 manifest（sha256/来源/版本/许可 id）', async () => {
    const outDir = path.join(tmpRoot, 'out');
    const { fetchText } = engineMocks();
    const result = await fetchCdnEngines({ outDir, fetchText: fetchText as unknown as (url: string) => Promise<string> });

    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.engines.engines).toHaveLength(7);
    expect(manifest.engines.totals).toMatchObject({ engines: 7 });
    const files = fs.readdirSync(path.join(outDir, 'engines')).sort();
    expect(files).toEqual(
      ['bpmn.mjs', 'd2.mjs', 'dbml.mjs', 'excalidraw.mjs', 'hpcc.mjs', 'vega.mjs', 'wavedrom.mjs']
    );
    expect(files.some((f) => /bytefield/i.test(f))).toBe(false);
    expect(fs.existsSync(path.join(outDir, 'licenses/engines/bytefield'))).toBe(false);

    const canonicalMit = readRepoFile('tools/grammar-builder/canonical-licenses/MIT.txt');
    const canonicalIsc = readRepoFile('tools/grammar-builder/canonical-licenses/ISC.txt');
    for (const spec of ENGINE_SPECS) {
      const mjsPath = path.join(outDir, 'engines', `${spec.id}.mjs`);
      const text = fs.readFileSync(mjsPath, 'utf8');
      expect(text).toContain(new URL(spec.url).pathname);
      expect(text).not.toMatch(/\bimport\s*[^;]*\bfrom\s*["']/);
      const entry = manifest.engines.engines.find((e: { id: string }) => e.id === spec.id);
      expect(entry).toBeDefined();
      expect(entry.url).toBe(spec.url);
      expect(entry.sha256).toBe(sha256Text(text));
      expect(entry.bytes).toBe(Buffer.byteLength(text));
      expect(entry.licenseId).toBe(spec.licenseId);
      expect(entry.version).toBe(spec.licensePkg.split('@').at(-1));
      expect(entry.selfContained).toBe(true);
      expect(entry.bundled).toBe(false);
      expect(entry.moduleCount).toBe(1);
      expect(entry.modules).toHaveLength(1);
      expect(entry.modules[0]).toMatchObject({
        pkg: entry.package,
        version: entry.version,
        urls: [spec.url],
        declaredLicense: spec.licenseId,
        licenseSource: entry.licenseSource,
        licenseFallbackReason: entry.licenseFallbackReason,
        licenseFiles: entry.licenseFiles
      });
      const licenseDir = path.join(outDir, 'licenses/engines', spec.id);
      expect(fs.existsSync(licenseDir)).toBe(true);
      expect(fs.existsSync(path.join(outDir, entry.modules[0].licenseDir, entry.modules[0].licenseFiles[0]))).toBe(
        true
      );
    }

    // canonical 回退（npm 包未随附 LICENSE 的两包）：全文写入 LICENSE 且记录来源
    expect(fs.readFileSync(path.join(outDir, 'licenses/engines/excalidraw/LICENSE'), 'utf8')).toBe(
      canonicalMit
    );
    expect(fs.readFileSync(path.join(outDir, 'licenses/engines/dbml/LICENSE'), 'utf8')).toBe(canonicalIsc);
    const excalidraw = manifest.engines.engines.find((e: { id: string }) => e.id === 'excalidraw');
    expect(excalidraw.licenseSource).toBe('canonical');
    expect(excalidraw.licenseFallbackReason).toBe('license-file-missing');
    const bpmn = manifest.engines.engines.find((e: { id: string }) => e.id === 'bpmn');
    expect(bpmn.licenseSource).toBe('package');
    expect(bpmn.licenseFiles).toEqual(['LICENSE']);
    expect(
      fs.readFileSync(path.join(outDir, 'licenses/engines/bpmn/LICENSE'), 'utf8')
    ).toContain('bpmn-js@18.31.0/LICENSE');
    // d2 许可 + 通知文件一并落盘
    expect(fs.existsSync(path.join(outDir, 'licenses/engines/d2/LICENSE.txt'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'licenses/engines/d2/THIRD_PARTY_NOTICES.txt'))).toBe(
      true
    );

    expect(result.manifestPath).toBe(path.join(outDir, 'manifest.json'));
    expect(result.engines).toHaveLength(7);

    // 未请求任何非 jsdelivr 许可地址（canonical 两包不请求 LICENSE 候选）
    const requested: string[] = fetchText.mock.calls.map((c) => c[0] as string);
    expect(requested.every((u) => u.startsWith('https://cdn.jsdelivr.net/npm/'))).toBe(true);
    expect(requested.some((u) => u.includes('@excalidraw/utils@0.1.5/LICENSE'))).toBe(false);
  });

  it('缺 LICENSE 且无 canonical 回退时 fail-fast', async () => {
    const spec = {
      id: 'demo',
      url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    const fetchText = async (url: string) => {
      if (url.endsWith('+esm')) return 'export const ok = 1;\n';
      throw new Error(`404 ${url}`);
    };
    await expect(
      fetchCdnEngines({
        outDir: path.join(tmpRoot, 'out'),
        specs: [spec],
        fetchText
      })
    ).rejects.toThrow(/LICENSE|demo/);
    expect(fs.existsSync(path.join(tmpRoot, 'out/engines/demo.mjs'))).toBe(false);
  });

  it('bytefield / bytefield-svg 任何形态均拒绝（含自定义 specs）', async () => {
    const fetchText = vi.fn(async () => 'export const x = 1;\n');
    for (const bad of [
      { id: 'bytefield', url: 'https://cdn.jsdelivr.net/npm/bytefield-svg@1.11.0/+esm', licensePkg: 'bytefield-svg@1.11.0', licenseId: 'EPL-2.0' },
      { id: 'bytefield-svg', url: 'https://cdn.jsdelivr.net/npm/other@1.0.0/+esm', licensePkg: 'other@1.0.0', licenseId: 'MIT' },
      { id: 'other', url: 'https://cdn.jsdelivr.net/npm/bytefield-svg@1.11.0/+esm', licensePkg: 'other@1.0.0', licenseId: 'MIT' },
      { id: 'other2', url: 'https://cdn.jsdelivr.net/npm/other@1.0.0/+esm', licensePkg: 'bytefield-svg@1.11.0', licenseId: 'MIT' }
    ]) {
      await expect(
        fetchCdnEngines({ outDir: path.join(tmpRoot, 'out'), specs: [bad], fetchText })
      ).rejects.toThrow(/bytefield/i);
    }
    expect(fetchText).not.toHaveBeenCalled();
  });

  it('+esm 残留相对/绝对外部导入或 CDN 字面量 fail-fast（不自包含）', async () => {
    const base = {
      id: 'demo',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    const licenseFetch = async (url: string) => {
      if (url.endsWith('/LICENSE')) return 'license\n';
      throw new Error(`unexpected ${url}`);
    };
    for (const [entry, pattern] of [
      ["export { x } from './dep.js';\n", /相对|自包含|external/],
      ["export * from '../up.js';\n", /相对|自包含|external/],
      ['export const u = "https://cdn.jsdelivr.net/npm/x@1.0.0/x.js";\n', /cdn\.jsdelivr\.net/],
      ['import x from "left-pad";\nexport default x;\n', /左|bare|自包含|external/]
    ] as const) {
      await expect(
        fetchCdnEngines({
          outDir: path.join(tmpRoot, `out-${sha256Text(entry).slice(0, 8)}`),
          specs: [
            {
              ...base,
              url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm'
            }
          ],
          fetchText: async (url: string) =>
            url.endsWith('+esm') ? entry : licenseFetch(url)
        })
      ).rejects.toThrow(pattern);
    }
  });

  it('jsdelivr +esm 的 /npm/ 依赖图经 esbuild 打为单文件自包含 ESM', async () => {
    const spec = {
      id: 'demo',
      url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    const sources = new Map<string, string>([
      [
        'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
        'import{d}from"/npm/dep@1.0.0/+esm";export const value=d+1;\n'
      ],
      [
        'https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm',
        '/*! dep legal banner */\nexport const d=41;\n'
      ],
      ['https://cdn.jsdelivr.net/npm/dep@1.0.0/package.json', '{"name":"dep","version":"1.0.0","license":"MIT"}'],
      ['https://cdn.jsdelivr.net/npm/dep@1.0.0/LICENSE', 'dep license\n'],
      ['https://cdn.jsdelivr.net/npm/demo@1.2.3/LICENSE', 'demo license\n']
    ]);
    const calls: string[] = [];
    const outDir = path.join(tmpRoot, 'out');
    const result = await fetchCdnEngines({
      outDir,
      specs: [spec],
      fetchText: async (url: string) => {
        calls.push(url);
        const text = sources.get(url);
        if (text === undefined) throw new Error(`404 ${url}`);
        return text;
      }
    });
    const out = fs.readFileSync(path.join(outDir, 'engines/demo.mjs'), 'utf8');
    expect(out).toContain('41');
    expect(out).toContain('/*! dep legal banner */');
    expect(out).not.toMatch(/\bimport\s*[^;]*\bfrom\s*["']/);
    expect(out).not.toContain('from"/npm/');
    expect(out).not.toContain('https://cdn.jsdelivr.net');
    expect(calls).toEqual([
      'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      'https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm',
      'https://cdn.jsdelivr.net/npm/demo@1.2.3/LICENSE',
      'https://cdn.jsdelivr.net/npm/dep@1.0.0/package.json',
      'https://cdn.jsdelivr.net/npm/dep@1.0.0/LICENSE'
    ]);
    expect(result.engines[0]).toMatchObject({
      id: 'demo',
      bundled: true,
      selfContained: true,
      moduleCount: 2
    });
    const modules = engineEntry(result).modules;
    expect(modules.map((m) => m.pkg)).toEqual(['demo', 'dep']);
    expect(modules[0]).toMatchObject({
      pkg: 'demo',
      version: '1.2.3',
      urls: ['https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm'],
      declaredLicense: 'MIT',
      licenseSource: 'package',
      licenseFallbackReason: null,
      licenseFiles: ['LICENSE']
    });
    expect(modules[1]).toMatchObject({
      pkg: 'dep',
      version: '1.0.0',
      urls: ['https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm'],
      declaredLicense: 'MIT',
      licenseSource: 'package',
      licenseFallbackReason: null,
      licenseFiles: ['LICENSE']
    });
    for (const mod of modules) {
      const dir = path.join(outDir, String(mod.licenseDir));
      expect(fs.existsSync(path.join(dir, 'LICENSE'))).toBe(true);
    }
    expect(fs.readFileSync(path.join(outDir, 'licenses/engines/demo/modules/dep@1.0.0/LICENSE'), 'utf8')).toBe(
      'dep license\n'
    );
    expect(fs.readFileSync(path.join(outDir, 'licenses/engines/demo/modules/demo@1.2.3/LICENSE'), 'utf8')).toBe(
      'demo license\n'
    );
  });

  it('版本范围 URL（如 %5E）按 package.json version 归一合并到同一包坐标，只收一份许可', async () => {
    const spec = {
      id: 'demo',
      url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    const sources = new Map<string, string>([
      [
        'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
        'import{a}from"/npm/dep@1.0.0/+esm";import{b}from"/npm/dep@%5E1.0.0/+esm";export const v=a+b;\n'
      ],
      ['https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm', 'export const a=1;\n'],
      ['https://cdn.jsdelivr.net/npm/dep@%5E1.0.0/+esm', 'export const b=2;\n'],
      ['https://cdn.jsdelivr.net/npm/dep@1.0.0/package.json', '{"name":"dep","version":"1.0.0","license":"MIT"}'],
      ['https://cdn.jsdelivr.net/npm/dep@%5E1.0.0/package.json', '{"name":"dep","version":"1.0.0","license":"MIT"}'],
      ['https://cdn.jsdelivr.net/npm/dep@1.0.0/LICENSE', 'dep license\n'],
      ['https://cdn.jsdelivr.net/npm/demo@1.2.3/LICENSE', 'demo license\n']
    ]);
    const calls: string[] = [];
    const outDir = path.join(tmpRoot, 'range');
    const result = await fetchCdnEngines({
      outDir,
      specs: [spec],
      fetchText: async (url: string) => {
        calls.push(url);
        const text = sources.get(url);
        if (text === undefined) throw new Error(`404 ${url}`);
        return text;
      }
    });
    const modules = engineEntry(result).modules;
    expect(modules.map((m) => `${m.pkg}@${m.version}`)).toEqual(['demo@1.2.3', 'dep@1.0.0']);
    expect(modules[1]?.urls).toEqual([
      'https://cdn.jsdelivr.net/npm/dep@%5E1.0.0/+esm',
      'https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm'
    ]);
    expect(modules[1]?.licenseDir).toBe('licenses/engines/demo/modules/dep@1.0.0');
    expect(fs.existsSync(path.join(outDir, 'licenses/engines/demo/modules/dep@%5E1.0.0'))).toBe(false);
    expect(calls.filter((u) => u === 'https://cdn.jsdelivr.net/npm/dep@1.0.0/LICENSE')).toHaveLength(1);
    expect(calls).not.toContain('https://cdn.jsdelivr.net/npm/dep@1.0.0/LICENSE.md');
  });

  it('传递依赖缺 LICENSE 文件时回退 package.json 声明许可 canonical 全文；缺声明/未知许可 fail-fast', async () => {
    const spec = {
      id: 'demo',
      url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    function makeFetch(depPkgJson: string, licenseHits: Record<string, string> = {}) {
      const calls: string[] = [];
      const fetchText = async (url: string) => {
        calls.push(url);
        if (url === 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm') {
          return 'import{d}from"/npm/dep@1.0.0/+esm";export const v=d;\n';
        }
        if (url === 'https://cdn.jsdelivr.net/npm/dep@1.0.0/+esm') return 'export const d=1;\n';
        if (url === 'https://cdn.jsdelivr.net/npm/demo@1.2.3/LICENSE') return 'demo license\n';
        if (url === 'https://cdn.jsdelivr.net/npm/dep@1.0.0/package.json') return depPkgJson;
        if (url in licenseHits) return licenseHits[url]!;
        throw new Error(`404 ${url}`);
      };
      return { fetchText, calls };
    }

    const canonicalMit = readRepoFile('tools/grammar-builder/canonical-licenses/MIT.txt');
    const fallback = makeFetch('{"name":"dep","version":"1.0.0","license":"MIT"}');
    const outDir = path.join(tmpRoot, 'fallback');
    const result = await fetchCdnEngines({
      outDir,
      specs: [spec],
      fetchText: fallback.fetchText
    });
    const depModule = engineEntry(result).modules.find((m) => m.pkg === 'dep');
    expect(depModule).toMatchObject({
      declaredLicense: 'MIT',
      licenseSource: 'canonical',
      licenseFallbackReason: 'license-file-missing',
      licenseFiles: ['LICENSE']
    });
    expect(
      fs.readFileSync(path.join(outDir, String(depModule?.licenseDir), 'LICENSE'), 'utf8')
    ).toBe(canonicalMit);
    // 四个候选名均探测过（404 顺序尝试）
    for (const candidate of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
      expect(fallback.calls).toContain(
        `https://cdn.jsdelivr.net/npm/dep@1.0.0/${candidate}`
      );
    }

    await expect(
      fetchCdnEngines({
        outDir: path.join(tmpRoot, 'no-declared'),
        specs: [spec],
        fetchText: makeFetch('{"name":"dep","version":"1.0.0"}').fetchText
      })
    ).rejects.toThrow(/未声明许可/);

    await expect(
      fetchCdnEngines({
        outDir: path.join(tmpRoot, 'unknown-license'),
        specs: [spec],
        fetchText: makeFetch('{"name":"dep","version":"1.0.0","license":"BUSL-1.1"}').fetchText
      })
    ).rejects.toThrow(/BUSL-1\.1/);

    // 声明 SEE LICENSE IN 指定文件存在时优先抓取该文件
    const custom = makeFetch('{"name":"dep","version":"1.0.0","license":"SEE LICENSE IN CUSTOM-LICENSE.txt"}', {
      'https://cdn.jsdelivr.net/npm/dep@1.0.0/CUSTOM-LICENSE.txt': 'custom license full text\n'
    });
    const customResult = await fetchCdnEngines({
      outDir: path.join(tmpRoot, 'custom-file'),
      specs: [spec],
      fetchText: custom.fetchText
    });
    const customModule = engineEntry(customResult).modules.find((m) => m.pkg === 'dep');
    expect(customModule).toMatchObject({
      declaredLicense: 'SEE LICENSE IN CUSTOM-LICENSE.txt',
      licenseSource: 'package',
      licenseFallbackReason: null,
      licenseFiles: ['CUSTOM-LICENSE.txt']
    });
  });

  it('与 foreign 共用 outDir/manifest.json：保留彼此分段', async () => {
    const outDir = path.join(tmpRoot, 'shared');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'manifest.json'),
      JSON.stringify({ foreign: { packages: [{ name: 'keep-me' }], totals: {} }, engines: null }, null, 2)
    );
    const spec = {
      id: 'demo',
      url: 'https://cdn.jsdelivr.net/npm/demo@1.2.3/+esm',
      licensePkg: 'demo@1.2.3',
      licenseId: 'MIT',
      licenseFiles: ['LICENSE']
    };
    await fetchCdnEngines({
      outDir,
      specs: [spec],
      fetchText: async (url: string) =>
        url.endsWith('+esm') ? 'export const x = 1;\n' : 'license\n'
    });
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
    expect(manifest.foreign).toEqual({ packages: [{ name: 'keep-me' }], totals: {} });
    expect(manifest.engines.engines).toHaveLength(1);
  });

  it('parseEngineCliArgs 与 CLI 参数错误非 0 退出', () => {
    expect(parseEngineCliArgs([])).toMatchObject({ ok: false });
    expect(parseEngineCliArgs(['--out'])).toMatchObject({ ok: false });
    expect(parseEngineCliArgs(['--out', 'x', '--bogus'])).toMatchObject({ ok: false });
    expect(parseEngineCliArgs(['--out=x'])).toEqual({ ok: true, outDir: 'x' });

    const missing = spawnSync(process.execPath, [ENGINES_SCRIPT], { encoding: 'utf8' });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('--out');
    const bogus = spawnSync(process.execPath, [ENGINES_SCRIPT, '--out', 'x', '--bogus'], {
      encoding: 'utf8'
    });
    expect(bogus.status).not.toBe(0);
    expect(bogus.stderr).toContain('bogus');
  });
});
