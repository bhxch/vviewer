import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchRegistryPackage,
  fetchSourceArchive,
  loadPins,
  validatePins,
} from '../pins.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const builderDir = path.resolve(here, '..');
const repoRoot = path.resolve(builderDir, '../..');
const realPinsPath = path.join(builderDir, 'pins.json');
const specsJson = JSON.parse(
  readFileSync(path.join(repoRoot, 'apps/web/src/lib/gplRenderersSpecs.json'), 'utf8'),
) as Record<string, unknown>;

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `vviewer-gpl-pins-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

interface PackagePin {
  version: string;
  integrity: string;
  license: string;
}

interface AssetPin {
  package: string;
  version: string;
  integrity: string;
  slice: string[];
}

interface SourceArchivePin {
  component: string;
  url: string;
  sha256: string;
  store: string;
  extractPath?: string;
  extractDest?: string;
}

interface PinsFixture {
  schemaVersion: number;
  coreVersion: string;
  packages: Record<string, PackagePin>;
  assets: Record<string, AssetPin>;
  sourceArchives: Record<string, SourceArchivePin>;
}

function validPins(): PinsFixture {
  return {
    schemaVersion: 1,
    coreVersion: '3.4.2',
    packages: {
      'pkg-perm': { version: '1.0.0', integrity: 'sha512-AAAA', license: 'MIT' },
      'pkg-copy': { version: '1.0.0', integrity: 'sha512-BBBB', license: 'AGPL-3.0-only' },
    },
    assets: {
      cad: {
        package: '@file-viewer/assets-cad',
        version: '3.4.2',
        integrity: 'sha512-CCCC',
        slice: ['viewer/wasm/cad/0.8.5/'],
      },
      model: {
        package: '@file-viewer/assets-model',
        version: '3.4.2',
        integrity: 'sha512-DDDD',
        slice: ['viewer/wasm/model/'],
      },
    },
    sourceArchives: {
      'pkg-copy': {
        component: 'pkg-copy',
        url: 'https://codeload.example/pkg-copy/tar.gz/abc',
        sha256: 'a'.repeat(64),
        store: 'archive',
      },
    },
  };
}

interface FakeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function fakeResponse(
  body: { json?: unknown; bytes?: Uint8Array },
  status = 200,
): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body.json;
    },
    async arrayBuffer() {
      const bytes = body.bytes ?? new Uint8Array();
      return bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
    },
  };
}

function makeFakePackageTarball(
  root: string,
  name: string,
  version: string,
  extraFiles: Record<string, string>,
): { tgz: string; integrity: string } {
  const sourceRoot = path.join(root, 'src');
  const packageDir = path.join(sourceRoot, 'package');
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(
    path.join(packageDir, 'package.json'),
    JSON.stringify({ name, version, license: 'MIT' }),
  );
  for (const [rel, content] of Object.entries(extraFiles)) {
    const file = path.join(packageDir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const safe = `${name.replace(/^@/, '').replace(/[^a-zA-Z0-9-]+/g, '-')}-${version}`;
  const tgz = path.join(root, `${safe}.tgz`);
  execFileSync('tar', ['-czf', tgz, '-C', sourceRoot, 'package']);
  const integrity = `sha512-${createHash('sha512').update(readFileSync(tgz)).digest('base64')}`;
  return { tgz, integrity };
}

describe('pins.json / loadPins / validatePins', () => {
  it('真实 pins.json 通过 loadPins + validatePins（不联网）且包含全部必需包与源码归档', async () => {
    const pins = await loadPins(realPinsPath);
    expect(pins.schemaVersion).toBe(1);
    expect(pins.coreVersion).toBe('3.4.2');
    for (const name of [
      '@file-viewer/renderer-cad',
      '@file-viewer/renderer-3d',
      '@file-viewer/geometry-engine',
      '@flyfish-dev/cad-viewer',
      'dwf-viewer',
      '@mlightcad/libredwg-web',
      'occt-import-js',
      'three',
      'dxf-parser',
      '@mlightcad/shx-parser',
      'loglevel',
    ]) {
      expect(pins.packages[name], `缺少包 ${name}`).toBeTruthy();
    }
    expect(pins.assets.cad).toMatchObject({
      package: '@file-viewer/assets-cad',
      version: '3.4.2',
      slice: ['viewer/wasm/cad/0.8.5/'],
    });
    expect(pins.assets.model).toMatchObject({
      package: '@file-viewer/assets-model',
      version: '3.4.2',
      slice: ['viewer/wasm/model/'],
    });
    expect(Object.keys(pins.sourceArchives).sort()).toEqual(
      [
        'cad-viewer',
        'dwf-viewer',
        'file-viewer-cad',
        'libredwg-web',
        'occt',
        'occt-import-js',
      ].sort(),
    );
    expect(pins.sourceArchives['file-viewer-cad']).toMatchObject({
      store: 'extract-subdir',
      extractPath: '*/packages/build-support/cad-source-snapshots/3.4.2',
      extractDest: 'cad-source-snapshots/3.4.2',
      sha256:
        'f4673fa00c42ad51ab5531906368707f5b925cae116cc214cb373a18435ab421',
    });
    expect(pins.sourceArchives.occt?.sha256).toBe(
      '2715d89a1bc44dfd34dab88f729c445ea93f6b57d6539b0c89614a80ae144a6c',
    );
    expect(() =>
      validatePins(pins, { hostCoreVersion: '3.4.2', specsJson }),
    ).not.toThrow();
  });

  it('loadPins 对缺失文件、坏 JSON、schema 损坏抛 pins: 前缀错误', async () => {
    const dir = makeTemp('load');
    await expect(
      loadPins(path.join(dir, 'missing.json')),
    ).rejects.toThrow(/^pins: /);

    const badJson = path.join(dir, 'bad.json');
    writeFileSync(badJson, '{ not json');
    await expect(loadPins(badJson)).rejects.toThrow(/^pins: /);

    const badSchema = path.join(dir, 'bad-schema.json');
    const pins = validPins();
    pins.schemaVersion = 2;
    writeFileSync(badSchema, JSON.stringify(pins));
    await expect(loadPins(badSchema)).rejects.toThrow(/^pins: /);

    const missingPackages = path.join(dir, 'missing-packages.json');
    const pins2 = validPins() as Partial<PinsFixture>;
    delete pins2.packages;
    writeFileSync(missingPackages, JSON.stringify(pins2));
    await expect(loadPins(missingPackages)).rejects.toThrow(/^pins: /);

    const badIntegrity = path.join(dir, 'bad-integrity.json');
    const pins3 = validPins();
    pins3.packages['pkg-perm']!.integrity = 'md5-not-supported';
    writeFileSync(badIntegrity, JSON.stringify(pins3));
    await expect(loadPins(badIntegrity)).rejects.toThrow(/^pins: /);
  });

  it('validatePins：schemaVersion / coreVersion 不符抛错', () => {
    const pins = validPins();
    pins.schemaVersion = 2;
    expect(() =>
      validatePins(pins, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);

    const pins2 = validPins();
    pins2.coreVersion = '9.9.9';
    expect(() =>
      validatePins(pins2, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: .*coreVersion/);
  });

  it('validatePins：未知许可、copyleft 缺源码归档、资产切片缺失均抛错', () => {
    const unknown = validPins();
    unknown.packages['pkg-perm']!.license = 'WTFPL';
    expect(() =>
      validatePins(unknown, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: .*WTFPL/);

    const noSource = validPins();
    noSource.sourceArchives = {};
    expect(() =>
      validatePins(noSource, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: .*pkg-copy/);

    const wrongComponent = validPins();
    wrongComponent.sourceArchives['pkg-copy']!.component = 'other';
    expect(() =>
      validatePins(wrongComponent, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: .*pkg-copy/);

    const noSlice = validPins();
    delete noSlice.assets.model;
    expect(() =>
      validatePins(noSlice, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: .*model/);
  });

  it('validatePins：sourceArchives 字段完整性（url/sha256/store/extract）校验', () => {
    const badUrl = validPins();
    badUrl.sourceArchives['pkg-copy']!.url = 'http://insecure.example/a.tgz';
    expect(() =>
      validatePins(badUrl, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);

    const badShaShort = validPins();
    badShaShort.sourceArchives['pkg-copy']!.sha256 = 'abc123';
    expect(() =>
      validatePins(badShaShort, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);

    const badShaHex = validPins();
    badShaHex.sourceArchives['pkg-copy']!.sha256 = 'z'.repeat(64);
    expect(() =>
      validatePins(badShaHex, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);

    const badStore = validPins();
    badStore.sourceArchives['pkg-copy']!.store = 'git-clone';
    expect(() =>
      validatePins(badStore, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);

    const missingExtract = validPins();
    missingExtract.sourceArchives['pkg-copy'] = {
      component: 'pkg-copy',
      url: 'https://codeload.example/pkg-copy/tar.gz/abc',
      sha256: 'a'.repeat(64),
      store: 'extract-subdir',
    };
    expect(() =>
      validatePins(missingExtract, { hostCoreVersion: '3.4.2', specsJson }),
    ).toThrow(/^pins: /);
  });

  it('validatePins：许可允许清单接受全部约定值并拒绝其它值', () => {
    const allowed = [
      'AGPL-3.0-only',
      'GPL-3.0',
      'LGPL-2.1',
      'Apache-2.0',
      'MIT',
      'ISC',
      'BSD-2-Clause',
      'BSD-3-Clause',
    ];
    for (const license of allowed) {
      const pins = validPins();
      pins.packages['pkg-perm']!.license = license;
      if (/^(AGPL|GPL|LGPL)/.test(license)) {
        pins.sourceArchives['pkg-perm'] = {
          component: 'pkg-perm',
          url: 'https://codeload.example/pkg-perm/tar.gz/abc',
          sha256: 'b'.repeat(64),
          store: 'archive',
        };
      }
      expect(
        () => validatePins(pins, { hostCoreVersion: '3.4.2', specsJson }),
        `license ${license} 应被接受`,
      ).not.toThrow();
    }
  });
});

describe('fetchRegistryPackage', () => {
  it('按 pins integrity 校验元数据与 tarball、解包到 cacheDir，缓存命中不再联网', async () => {
    const dir = makeTemp('registry');
    const cacheDir = path.join(dir, 'cache');
    const { tgz, integrity } = makeFakePackageTarball(dir, '@scope/demo', '1.2.3', {
      'LICENSE': 'MIT license\n',
      'NOTICE': 'notice\n',
    });
    const tarballUrl = 'https://registry.example/@scope/demo/-/demo-1.2.3.tgz';
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<FakeResponse> => {
      calls.push(url);
      if (url === 'https://registry.example/@scope/demo/1.2.3') {
        return fakeResponse({
          json: {
            name: '@scope/demo',
            version: '1.2.3',
            dist: { tarball: tarballUrl, integrity },
          },
        });
      }
      if (url === tarballUrl) {
        return fakeResponse({ bytes: new Uint8Array(readFileSync(tgz)) });
      }
      return fakeResponse({}, 404);
    };
    const opts = {
      name: '@scope/demo',
      version: '1.2.3',
      integrity,
      cacheDir,
      registry: 'https://registry.example',
      fetchImpl,
    };
    const first = await fetchRegistryPackage(opts);
    expect(first.dir).toBe(
      path.join(cacheDir, 'scope-demo-1.2.3', 'package'),
    );
    expect(existsSync(path.join(first.dir, 'package.json'))).toBe(true);
    expect(existsSync(path.join(first.dir, 'LICENSE'))).toBe(true);
    expect(existsSync(first.tarball)).toBe(true);
    expect(calls).toEqual([
      'https://registry.example/@scope/demo/1.2.3',
      tarballUrl,
    ]);

    const second = await fetchRegistryPackage(opts);
    expect(second).toEqual(first);
    expect(calls).toHaveLength(2);
  });

  it('元数据 integrity 与 pins 不一致抛错；tarball 字节被篡改抛错', async () => {
    const dir = makeTemp('registry-bad');
    const cacheDir = path.join(dir, 'cache');
    const { tgz, integrity } = makeFakePackageTarball(dir, 'demo', '1.0.0', {});
    const tarballUrl = 'https://registry.example/demo/-/demo-1.0.0.tgz';
    const metaUrl = 'https://registry.example/demo/1.0.0';

    const metaMismatch = async (url: string): Promise<FakeResponse> => {
      if (url === metaUrl) {
        return fakeResponse({
          json: {
            dist: { tarball: tarballUrl, integrity: 'sha512-ZZZZ' },
          },
        });
      }
      return fakeResponse({ bytes: new Uint8Array(readFileSync(tgz)) });
    };
    await expect(
      fetchRegistryPackage({
        name: 'demo',
        version: '1.0.0',
        integrity,
        cacheDir,
        registry: 'https://registry.example',
        fetchImpl: metaMismatch,
      }),
    ).rejects.toThrow(/integrity/i);

    const badBytes = async (url: string): Promise<FakeResponse> => {
      if (url === metaUrl) {
        return fakeResponse({
          json: { dist: { tarball: tarballUrl, integrity } },
        });
      }
      return fakeResponse({ bytes: new Uint8Array(Buffer.from('tampered')) });
    };
    await expect(
      fetchRegistryPackage({
        name: 'demo',
        version: '1.0.0',
        integrity,
        cacheDir,
        registry: 'https://registry.example',
        fetchImpl: badBytes,
      }),
    ).rejects.toThrow(/sha512/i);
  });
});

describe('fetchSourceArchive', () => {
  it('下载并按 sha256 校验、复用缓存；缓存被改仍校验并抛错', async () => {
    const dir = makeTemp('source');
    const cacheDir = path.join(dir, 'cache');
    const bytes = Buffer.from('fake source archive bytes\n');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const entry = {
      id: 'demo-src',
      component: '@scope/demo',
      url: 'https://codeload.example/demo/tar.gz/abc',
      sha256,
      store: 'archive',
    };
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<FakeResponse> => {
      calls.push(url);
      return fakeResponse({ bytes: new Uint8Array(bytes) });
    };
    const first = await fetchSourceArchive(entry, { cacheDir, fetchImpl });
    expect(first).toBe(path.join(cacheDir, 'demo-src.tar.gz'));
    expect(readFileSync(first)).toEqual(bytes);
    expect(calls).toEqual([entry.url]);

    const second = await fetchSourceArchive(entry, { cacheDir, fetchImpl });
    expect(second).toBe(first);
    expect(calls).toHaveLength(1);

    writeFileSync(first, 'corrupted');
    await expect(
      fetchSourceArchive(entry, { cacheDir, fetchImpl }),
    ).rejects.toThrow(/sha256/i);

    await expect(
      fetchSourceArchive(
        { ...entry, id: 'wrong-hash', sha256: '0'.repeat(64) },
        { cacheDir, fetchImpl },
      ),
    ).rejects.toThrow(/sha256/i);
  });
});
