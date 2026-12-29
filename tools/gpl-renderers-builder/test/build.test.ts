import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBuild } from '../build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const builderDir = path.resolve(here, '..');
const repoRoot = path.resolve(builderDir, '../..');

const hostCoreVersion = (
  JSON.parse(readFileSync(path.join(repoRoot, 'apps/web/package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
  }
).dependencies['@file-viewer/core'];

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `vviewer-gpl-build-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function writeFile(file: string, content: string | Buffer): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function walkFiles(dir: string, base = dir): Array<{ rel: string; abs: string }> {
  const out: Array<{ rel: string; abs: string }> = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs, base));
    else if (entry.isFile()) {
      out.push({ rel: path.relative(base, abs).split(path.sep).join('/'), abs });
    }
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function sha256Hex(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function sha512Integrity(content: Buffer): string {
  return `sha512-${createHash('sha512').update(content).digest('base64')}`;
}

function runTar(args: string[]): void {
  const result = spawnSync('tar', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`tar ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/** 把 stage 目录里的 `package/` 打成 npm tarball，返回字节。 */
function packNpmFixture(rootDir: string, safeName: string, files: Record<string, string>): Buffer {
  const stage = path.join(rootDir, 'stages', safeName);
  for (const [rel, content] of Object.entries(files)) {
    writeFile(path.join(stage, 'package', rel), content);
  }
  const tarball = path.join(rootDir, 'tarballs', `${safeName}.tgz`);
  mkdirSync(path.dirname(tarball), { recursive: true });
  runTar(['-czf', tarball, '-C', stage, 'package']);
  return readFileSync(tarball);
}

interface FakeFetchMap {
  metadata: Map<string, unknown>;
  files: Map<string, Buffer>;
}

function makeFetch(fetchMap: FakeFetchMap): typeof fetch {
  return (async (input: string | URL) => {
    const url = String(input);
    if (fetchMap.files.has(url)) {
      const buffer = fetchMap.files.get(url) as Buffer;
      return {
        ok: true,
        status: 200,
        async arrayBuffer() {
          return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
        },
        async json() {
          throw new Error(`not json: ${url}`);
        },
      };
    }
    if (fetchMap.metadata.has(url)) {
      const json = fetchMap.metadata.get(url);
      return {
        ok: true,
        status: 200,
        async json() {
          return json;
        },
        async arrayBuffer() {
          throw new Error(`not bytes: ${url}`);
        },
      };
    }
    throw new Error(`unexpected fetch url: ${url}`);
  }) as unknown as typeof fetch;
}

interface FixtureRegistry {
  pinsPath: string;
  pins: Record<string, unknown>;
  registry: string;
  fetchImpl: typeof fetch;
}

function writeFixtureRegistry(rootDir: string): FixtureRegistry {
  const registry = 'https://registry.fixture.invalid';
  const fetchMap: FakeFetchMap = { metadata: new Map(), files: new Map() };

  const registerPackage = (
    name: string,
    version: string,
    license: string,
    files: Record<string, string>,
    extraPackageJson: Record<string, unknown> = {},
  ): { integrity: string } => {
    const safeName = name.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
    const tarball = packNpmFixture(rootDir, `${safeName}-${version}`, {
      'package.json': JSON.stringify({
        name,
        version,
        type: 'module',
        license,
        ...extraPackageJson,
      }),
      ...files,
    });
    const integrity = sha512Integrity(tarball);
    const tarballUrl = `https://files.fixture.invalid/${safeName}-${version}.tgz`;
    fetchMap.metadata.set(`${registry}/${name}/${version}`, {
      name,
      version,
      dist: { tarball: tarballUrl, integrity },
    });
    fetchMap.files.set(tarballUrl, tarball);
    return { integrity };
  };

  const cadPackage = registerPackage('@file-viewer/renderer-cad', '3.4.2', 'Apache-2.0', {
    LICENSE: 'fixture CAD renderer license\n',
    'dist/index.js': [
      "import { coreValue } from '@file-viewer/core';",
      "import { assetValue } from '@file-viewer/core/assets';",
      'export const cadRenderer = {',
      '  coreValue,',
      '  assetValue,',
      "  lazy: () => import('./lazy.js'),",
      '};',
      'export default cadRenderer;',
    ].join('\n'),
    'dist/lazy.js': [
      "import { coreValue } from '@file-viewer/core';",
      'export const lazyValue = `${coreValue}-lazy`;',
      'export default lazyValue;',
    ].join('\n'),
  }, { main: './dist/index.js', exports: { '.': { import: './dist/index.js', default: './dist/index.js' } } });
  const modelPackage = registerPackage('@file-viewer/renderer-3d', '3.4.2', 'Apache-2.0', {
    LICENSE: 'fixture 3D renderer license\n',
    'dist/index.js': [
      "import { coreValue } from '@file-viewer/core';",
      "import { threeValue } from 'three';",
      "import { loadValue } from 'three/addons/loaders/TestLoader.js';",
      'export const modelRenderer = { coreValue, threeValue, loadValue };',
      'export default modelRenderer;',
    ].join('\n'),
  }, { main: './dist/index.js', exports: { '.': { import: './dist/index.js', default: './dist/index.js' } } });
  const threePackage = registerPackage(
    'three',
    '0.0.0-fixture',
    'MIT',
    {
      LICENSE: 'MIT fixture license\n',
      'build/three.module.js': "export const threeValue = 'three-fixture';\n",
      'examples/jsm/loaders/TestLoader.js': "export const loadValue = 'loader-fixture';\n",
    },
    {
      exports: {
        '.': './build/three.module.js',
        './addons/*': './examples/jsm/*',
      },
    },
  );
  const assetsCad = registerPackage('@file-viewer/assets-cad', '3.4.2', 'Apache-2.0', {
    LICENSE: 'fixture assets cad license\n',
    'viewer/wasm/cad/0.8.5/libredwg-web.wasm': 'cad-wasm',
    'viewer/wasm/cad/0.8.5/dwg-worker.js': 'cad-worker',
    'viewer/wasm/cad/0.8.0/libredwg-web.wasm': 'old-cad',
  });
  const assetsModel = registerPackage('@file-viewer/assets-model', '3.4.2', 'Apache-2.0', {
    LICENSE: 'fixture assets model license\n',
    'viewer/wasm/model/occt-import-js.wasm': 'model-wasm',
    'viewer/wasm/model/occt-worker.js': 'model-worker',
  });

  const archiveStage = path.join(rootDir, 'source-stages', 'archive');
  writeFile(path.join(archiveStage, 'fixture-src/README.txt'), 'fixture source archive\n');
  const archivePath = path.join(rootDir, 'source-stages', 'fixture-src.tar.gz');
  runTar(['-czf', archivePath, '-C', archiveStage, 'fixture-src']);
  const archiveBuffer = readFileSync(archivePath);

  const subStage = path.join(rootDir, 'source-stages', 'sub');
  writeFile(path.join(subStage, 'repo-abc/snapshots/3.4.2/hello.txt'), 'snapshot hello\n');
  writeFile(path.join(subStage, 'repo-abc/other/ignored.txt'), 'ignored\n');
  const subArchivePath = path.join(rootDir, 'source-stages', 'fixture-sub.tar.gz');
  runTar(['-czf', subArchivePath, '-C', subStage, 'repo-abc']);
  const subArchiveBuffer = readFileSync(subArchivePath);

  const archiveUrl = 'https://archive.fixture.invalid/fixture-src.tar.gz';
  const subArchiveUrl = 'https://archive.fixture.invalid/fixture-sub.tar.gz';
  fetchMap.files.set(archiveUrl, archiveBuffer);
  fetchMap.files.set(subArchiveUrl, subArchiveBuffer);

  const pins = {
    schemaVersion: 1,
    coreVersion: hostCoreVersion,
    packages: {
      '@file-viewer/renderer-cad': {
        version: '3.4.2',
        integrity: cadPackage.integrity,
        license: 'Apache-2.0',
      },
      '@file-viewer/renderer-3d': {
        version: '3.4.2',
        integrity: modelPackage.integrity,
        license: 'Apache-2.0',
      },
      three: { version: '0.0.0-fixture', integrity: threePackage.integrity, license: 'MIT' },
    },
    assets: {
      cad: {
        package: '@file-viewer/assets-cad',
        version: '3.4.2',
        integrity: assetsCad.integrity,
        slice: ['viewer/wasm/cad/0.8.5/'],
      },
      model: {
        package: '@file-viewer/assets-model',
        version: '3.4.2',
        integrity: assetsModel.integrity,
        slice: ['viewer/wasm/model/'],
      },
    },
    sourceArchives: {
      'fixture-src': {
        component: '@file-viewer/renderer-cad',
        url: archiveUrl,
        sha256: sha256Hex(archiveBuffer),
        store: 'archive',
      },
      'fixture-sub': {
        component: '@flyfish-dev/cad-viewer',
        url: subArchiveUrl,
        sha256: sha256Hex(subArchiveBuffer),
        store: 'extract-subdir',
        extractPath: '*/snapshots/3.4.2',
        extractDest: 'fixture-snap/3.4.2',
      },
    },
  };
  const pinsPath = path.join(rootDir, 'pins.json');
  writeFile(pinsPath, `${JSON.stringify(pins, null, 2)}\n`);

  return { pinsPath, pins, registry, fetchImpl: makeFetch(fetchMap) };
}

describe('runBuild', () => {
  it('builds a complete package with stable contentHash', async () => {
    const rootDir = makeTemp('package');
    const fixture = writeFixtureRegistry(rootDir);
    const workDir = path.join(rootDir, 'work');
    const outA = path.join(rootDir, 'out-a');

    const summaryA = await runBuild({
      version: '0.0.0-dev',
      out: outA,
      workDir,
      pinsPath: fixture.pinsPath,
      registry: fixture.registry,
      fetchImpl: fixture.fetchImpl,
    });

    expect(summaryA.version).toBe('0.0.0-dev');
    expect(typeof summaryA.files).toBe('number');
    expect(summaryA.files).toBeGreaterThan(10);
    expect(summaryA.bytes).toBeGreaterThan(0);
    expect(summaryA.contentHash).toMatch(/^[0-9a-f]{64}$/);

    const manifest = JSON.parse(readFileSync(path.join(outA, 'manifest.json'), 'utf8')) as {
      schemaVersion: number;
      coreVersion: string;
      assetsBase: string;
      renderers: Record<string, { id: string; entry: string; export: string }>;
    };
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.coreVersion).toBe(hostCoreVersion);
    expect(manifest.assetsBase).toBe('assets/viewer/');
    expect(Object.keys(manifest.renderers).sort()).toEqual(['cad', 'model']);
    expect(manifest.renderers.cad?.id).toBe('foreign-cad');
    expect(manifest.renderers.cad?.entry).toBe('dist/cad/index.js');
    expect(manifest.renderers.cad?.export).toBe('cadRenderer');
    expect(manifest.renderers.model?.id).toBe('foreign-model');
    expect(manifest.renderers.model?.entry).toBe('dist/model/index.js');
    expect(manifest.renderers.model?.export).toBe('modelRenderer');

    const packageJson = JSON.parse(readFileSync(path.join(outA, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      repository: string;
      license: string;
      files: string[];
      contentHash: string;
    };
    expect(packageJson.name).toBe('@bhxch/vviewer-gpl-renderers');
    expect(packageJson.version).toBe('0.0.0-dev');
    expect(packageJson.repository).toBe('git+https://github.com/bhxch/vviewer.git');
    expect(packageJson.contentHash).toBe(summaryA.contentHash);
    expect(packageJson.files).toEqual(
      expect.arrayContaining([
        'dist',
        'assets',
        'manifest.json',
        'LICENSES',
        'THIRD_PARTY_NOTICES.md',
        'SOURCE',
        'SOURCE-MANIFEST.json',
        'README.md',
      ]),
    );

    for (const rel of [
      'dist/cad/index.js',
      'dist/model/index.js',
      'dist/host-core.js',
      'dist/host-core-assets.js',
      'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm',
      'assets/viewer/wasm/model/occt-import-js.wasm',
      'LICENSES/README.md',
      'THIRD_PARTY_NOTICES.md',
      'SOURCE/BUILDING.md',
      'SOURCE/build/gpl-renderers-builder/build.mjs',
      'SOURCE/build/gpl-renderers-builder/bundle.mjs',
      'SOURCE/archives/fixture-src.tar.gz',
      'SOURCE/fixture-snap/3.4.2/hello.txt',
    ]) {
      expect(existsSync(path.join(outA, rel)), rel).toBe(true);
    }
    expect(existsSync(path.join(outA, 'assets/viewer/wasm/cad/0.8.0'))).toBe(false);
    expect(existsSync(path.join(outA, 'SOURCE/fixture-snap/3.4.2/ignored.txt'))).toBe(false);
    expect(readFileSync(path.join(outA, 'SOURCE/fixture-snap/3.4.2/hello.txt'), 'utf8')).toBe(
      'snapshot hello\n',
    );
    expect(
      readFileSync(path.join(outA, 'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'), 'utf8'),
    ).toBe('cad-wasm');
    expect(
      readFileSync(path.join(outA, 'dist/host-core.js'), 'utf8'),
    ).toContain("Symbol.for('vviewer.file-viewer-host-core.v1')");
    expect(existsSync(path.join(outA, 'LICENSES/@file-viewer/renderer-cad/LICENSE'))).toBe(true);
    expect(readFileSync(path.join(outA, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toContain(
      '@file-viewer/renderer-cad',
    );

    const sourceManifest = JSON.parse(
      readFileSync(path.join(outA, 'SOURCE-MANIFEST.json'), 'utf8'),
    ) as Array<{ file: string; sha256: string; bytes: number }>;
    const runtimeFiles = walkFiles(outA).filter(
      (file) => file.rel.startsWith('dist/') || file.rel.startsWith('assets/'),
    );
    expect(sourceManifest.map((row) => row.file)).toEqual(runtimeFiles.map((file) => file.rel));
    for (const file of runtimeFiles) {
      const row = sourceManifest.find((entry) => entry.file === file.rel);
      expect(row, file.rel).toBeDefined();
      const buffer = readFileSync(file.abs);
      expect(row?.sha256).toBe(sha256Hex(buffer));
      expect(row?.bytes).toBe(buffer.length);
    }

    const allFiles = walkFiles(outA);
    expect(summaryA.files).toBe(allFiles.length);
    expect(summaryA.bytes).toBe(
      allFiles.reduce((sum, file) => sum + statSync(file.abs).size, 0),
    );

    const outB = path.join(rootDir, 'out-b');
    const summaryB = await runBuild({
      version: '0.0.0-dev',
      out: outB,
      workDir,
      pinsPath: fixture.pinsPath,
      registry: fixture.registry,
      fetchImpl: fixture.fetchImpl,
    });
    expect(summaryB.contentHash).toBe(summaryA.contentHash);
    expect(summaryB.files).toBe(summaryA.files);
    expect(summaryB.bytes).toBe(summaryA.bytes);
    expect(readFileSync(path.join(outB, 'package.json'), 'utf8')).toBe(
      readFileSync(path.join(outA, 'package.json'), 'utf8'),
    );
  });

  it('fails closed on pins validation mismatch', async () => {
    const rootDir = makeTemp('bad-pins');
    const fixture = writeFixtureRegistry(rootDir);
    const badPins = {
      ...fixture.pins,
      coreVersion: '9.9.9-mismatch',
    };
    const badPinsPath = path.join(rootDir, 'bad-pins.json');
    writeFile(badPinsPath, `${JSON.stringify(badPins, null, 2)}\n`);

    await expect(
      runBuild({
        version: '0.0.0-dev',
        out: path.join(rootDir, 'out'),
        workDir: path.join(rootDir, 'work'),
        pinsPath: badPinsPath,
        registry: fixture.registry,
        fetchImpl: fixture.fetchImpl,
      }),
    ).rejects.toThrow(/coreVersion/);
  });

  it('rejects dangerous --out dirs (repo root / cwd / ancestor / contains .git)', async () => {
    const expectRejected = async (out: string): Promise<void> => {
      await expect(
        runBuild({
          version: '0.0.0-dev',
          out,
          workDir: path.join(tmpdir(), 'vviewer-gpl-build-work-unused'),
        }),
      ).rejects.toThrow(/build: .*危险输出目录/);
    };

    await expectRejected(repoRoot);
    await expectRejected(process.cwd());
    await expectRejected(path.resolve(repoRoot, '..'));

    const gitDir = makeTemp('git-out');
    mkdirSync(path.join(gitDir, '.git'), { recursive: true });
    await expectRejected(gitDir);
    expect(existsSync(path.join(gitDir, '.git'))).toBe(true);
    expect(existsSync(path.join(repoRoot, 'package.json'))).toBe(true);
  });

  it('CLI exits non-zero when required flags are missing', () => {
    const cli = path.join(builderDir, 'build.mjs');
    const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/--version|--out/);
  });
});
