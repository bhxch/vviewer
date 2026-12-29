import { afterEach, describe, expect, it } from 'vitest';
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
import { assembleLegalTree, buildManifest, writePackageJson } from '../tree.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const specsJson = JSON.parse(
  readFileSync(path.join(repoRoot, 'apps/web/src/lib/gplRenderersSpecs.json'), 'utf8'),
) as {
  cad: { id: string; entry: string; export: string; extensions: string[] };
  model: { id: string; entry: string; export: string; extensions: string[] };
};
const canonicalLicensesDir = path.join(
  repoRoot,
  'tools/grammar-builder/canonical-licenses',
);

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `vviewer-gpl-tree-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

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

interface PackagePin {
  version: string;
  integrity: string;
  license: string;
}

interface TreePins {
  schemaVersion: number;
  coreVersion: string;
  packages: Record<string, PackagePin>;
  assets: Record<
    string,
    { package: string; version: string; integrity: string; slice: string[] }
  >;
  sourceArchives: Record<
    string,
    {
      component: string;
      url: string;
      sha256: string;
      store: 'archive' | 'extract-subdir';
      extractPath?: string;
      extractDest?: string;
    }
  >;
}

interface TreeFixture {
  root: string;
  outDir: string;
  builderDir: string;
  pins: TreePins;
  packageDirs: Record<string, string>;
  sourceFiles: Record<string, string>;
  expectedOutputFiles: string[];
}

function makeTreeFixture(): TreeFixture {
  const root = makeTemp('fixture');
  const outDir = path.join(root, 'out');
  mkdirSync(outDir, { recursive: true });

  const builderDir = path.join(root, 'builder');
  mkdirSync(path.join(builderDir, 'test'), { recursive: true });
  writeFileSync(path.join(builderDir, 'pins.json'), '{"fixture":"pins"}\n');
  writeFileSync(path.join(builderDir, 'pins.mjs'), '// fixture pins.mjs\n');
  writeFileSync(path.join(builderDir, 'tree.mjs'), '// fixture tree.mjs\n');
  writeFileSync(path.join(builderDir, 'bundle.mjs'), '// fixture bundle.mjs\n');
  writeFileSync(path.join(builderDir, 'build.mjs'), '// fixture build.mjs\n');
  writeFileSync(
    path.join(builderDir, 'test', 'sample.test.ts'),
    '// fixture test\n',
  );

  const packageSpecs: Record<
    string,
    { version: string; license: string; files: Record<string, string> }
  > = {
    '@file-viewer/renderer-cad': {
      version: '3.4.2',
      license: 'Apache-2.0',
      files: {
        LICENSE: 'renderer-cad apache license\n',
        'CORRESPONDING_SOURCE_NOTICE.txt': 'renderer-cad source notice\n',
      },
    },
    '@flyfish-dev/cad-viewer': {
      version: '0.8.5',
      license: 'AGPL-3.0-only',
      files: {
        LICENSE: 'cad-viewer agpl license\n',
        NOTICE: 'cad-viewer notice\n',
      },
    },
    'dwf-viewer': {
      version: '0.6.8',
      license: 'AGPL-3.0-only',
      files: {
        LICENSE: 'dwf-viewer agpl license\n',
        NOTICE: 'dwf-viewer notice\n',
      },
    },
    '@mlightcad/libredwg-web': {
      version: '0.7.9',
      license: 'GPL-3.0',
      files: {},
    },
    'occt-import-js': {
      version: '0.0.23',
      license: 'LGPL-2.1',
      files: { 'LICENSE.md': 'occt-import-js lgpl license\n' },
    },
    'three': {
      version: '0.187.0',
      license: 'MIT',
      files: { LICENSE: 'three mit license\n' },
    },
    'loglevel': {
      version: '1.9.2',
      license: 'MIT',
      files: { 'LICENSE-MIT': 'loglevel mit license\n' },
    },
    '@file-viewer/assets-cad': {
      version: '3.4.2',
      license: 'Apache-2.0',
      files: { LICENSE: 'assets-cad apache license\n' },
    },
  };

  const packageDirs: Record<string, string> = {};
  const packages: Record<string, PackagePin> = {};
  let integrityCounter = 0;
  for (const [name, spec] of Object.entries(packageSpecs)) {
    const dir = path.join(
      root,
      'packages',
      name.replace(/^@/, '').replace(/[^a-zA-Z0-9-]+/g, '-'),
    );
    writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name,
        version: spec.version,
        license: spec.license,
      }),
    );
    for (const [file, content] of Object.entries(spec.files)) {
      writeFile(path.join(dir, file), content);
    }
    packageDirs[name] = dir;
    if (name !== '@file-viewer/assets-cad') {
      integrityCounter += 1;
      packages[name] = {
        version: spec.version,
        integrity: `sha512-${String.fromCharCode(64 + integrityCounter).repeat(8)}`,
        license: spec.license,
      };
    }
  }

  const sourcesRoot = path.join(root, 'sources');
  const archiveInfo: Record<
    string,
    { content: Buffer; sha256: string; url: string }
  > = {};
  for (const id of [
    'cad-viewer',
    'dwf-viewer',
    'libredwg-web',
    'occt-import-js',
    'occt',
  ]) {
    const content = Buffer.from(`fake archive for ${id}\n`);
    writeFile(path.join(sourcesRoot, `${id}.tar.gz`), content);
    archiveInfo[id] = {
      content,
      sha256: sha256Hex(content),
      url: `https://codeload.example/${id}/tar.gz/${id}-commit`,
    };
  }
  const extractedSnapshot = path.join(
    root,
    'extracted',
    'file-viewer-cad',
    'packages',
    'build-support',
    'cad-source-snapshots',
    '3.4.2',
  );
  writeFile(
    path.join(extractedSnapshot, 'snapshot.txt'),
    'cad snapshot source\n',
  );

  const pins: TreePins = {
    schemaVersion: 1,
    coreVersion: '3.4.2',
    packages,
    assets: {
      cad: {
        package: '@file-viewer/assets-cad',
        version: '3.4.2',
        integrity: 'sha512-HHHHHHHH',
        slice: ['viewer/wasm/cad/0.8.5/'],
      },
      model: {
        package: '@file-viewer/assets-model',
        version: '3.4.2',
        integrity: 'sha512-IIIIIIII',
        slice: ['viewer/wasm/model/'],
      },
    },
    sourceArchives: {
      'file-viewer-cad': {
        component: '@file-viewer/renderer-cad',
        url: 'https://codeload.example/file-viewer/tar.gz/file-viewer-commit',
        sha256: '1'.repeat(64),
        store: 'extract-subdir',
        extractPath: '*/packages/build-support/cad-source-snapshots/3.4.2',
        extractDest: 'cad-source-snapshots/3.4.2',
      },
      'cad-viewer': {
        component: '@flyfish-dev/cad-viewer',
        url: archiveInfo['cad-viewer']!.url,
        sha256: archiveInfo['cad-viewer']!.sha256,
        store: 'archive',
      },
      'dwf-viewer': {
        component: 'dwf-viewer',
        url: archiveInfo['dwf-viewer']!.url,
        sha256: archiveInfo['dwf-viewer']!.sha256,
        store: 'archive',
      },
      'libredwg-web': {
        component: '@mlightcad/libredwg-web',
        url: archiveInfo['libredwg-web']!.url,
        sha256: archiveInfo['libredwg-web']!.sha256,
        store: 'archive',
      },
      'occt-import-js': {
        component: 'occt-import-js',
        url: archiveInfo['occt-import-js']!.url,
        sha256: archiveInfo['occt-import-js']!.sha256,
        store: 'archive',
      },
      'occt': {
        component: 'occt-import-js',
        url: archiveInfo['occt']!.url,
        sha256: archiveInfo['occt']!.sha256,
        store: 'archive',
      },
    },
  };

  const sourceFiles: Record<string, string> = {
    'file-viewer-cad': extractedSnapshot,
    'cad-viewer': path.join(sourcesRoot, 'cad-viewer.tar.gz'),
    'dwf-viewer': path.join(sourcesRoot, 'dwf-viewer.tar.gz'),
    'libredwg-web': path.join(sourcesRoot, 'libredwg-web.tar.gz'),
    'occt-import-js': path.join(sourcesRoot, 'occt-import-js.tar.gz'),
    'occt': path.join(sourcesRoot, 'occt.tar.gz'),
  };

  const outputFiles: Record<string, string | Buffer> = {
    'dist/cad/index.js': 'export const cad = 1;\n',
    'dist/model/index.js': 'export const model = 1;\n',
    'dist/host-core.js': 'export const hostCore = 1;\n',
    'dist/chunks/shared-abc.js': 'export const shared = 1;\n',
    'assets/viewer/wasm/cad/0.8.5/dwfv-render.wasm': Buffer.from([
      1, 2, 3, 4,
    ]),
    'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm': Buffer.from([5, 6, 7]),
    'assets/viewer/wasm/cad/0.8.5/dwg-worker.js': '// dwg worker\n',
    'assets/viewer/wasm/model/occt-import-js.wasm': Buffer.from([8, 9]),
  };
  for (const [rel, content] of Object.entries(outputFiles)) {
    writeFile(path.join(outDir, rel), content);
  }

  return {
    root,
    outDir,
    builderDir,
    pins,
    packageDirs,
    sourceFiles,
    expectedOutputFiles: Object.keys(outputFiles).sort(),
  };
}

describe('buildManifest', () => {
  it('由 gplRenderersSpecs.json 与 coreVersion 生成宿主加载契约', () => {
    const manifest = buildManifest(specsJson, '3.4.2');
    expect(manifest).toEqual({
      schemaVersion: 1,
      coreVersion: '3.4.2',
      assetsBase: 'assets/viewer/',
      renderers: {
        cad: {
          id: 'foreign-cad',
          entry: 'dist/cad/index.js',
          export: 'cadRenderer',
          extensions: specsJson.cad.extensions,
        },
        model: {
          id: 'foreign-model',
          entry: 'dist/model/index.js',
          export: 'modelRenderer',
          extensions: specsJson.model.extensions,
        },
      },
    });
    expect(manifest.renderers['cad']?.extensions).toHaveLength(5);
    expect(manifest.renderers['model']?.extensions).toHaveLength(28);
  });
});

describe('assembleLegalTree', () => {
  it('写出 manifest/README/LICENSES/THIRD_PARTY_NOTICES/SOURCE/SOURCE-MANIFEST', async () => {
    const fixture = makeTreeFixture();
    await assembleLegalTree({
      outDir: fixture.outDir,
      version: '1.2.3',
      pins: fixture.pins,
      specsJson,
      packageDirs: fixture.packageDirs,
      sourceFiles: fixture.sourceFiles,
      builderDir: fixture.builderDir,
      canonicalLicensesDir,
    });

    const read = (rel: string): string =>
      readFileSync(path.join(fixture.outDir, rel), 'utf8');

    // manifest.json
    expect(JSON.parse(read('manifest.json'))).toEqual(
      buildManifest(specsJson, '3.4.2'),
    );

    // README.md
    const readme = read('README.md');
    for (const token of [
      '1.2.3',
      '网络资源 → GPL 可选渲染器',
      '保存后刷新',
      'manifest.json',
      'assets/viewer/',
      'LICENSES/',
      'THIRD_PARTY_NOTICES.md',
      'SOURCE/',
      'SOURCE-MANIFEST.json',
      'AGPL-3.0-only',
      'GPL-3.0',
      'LGPL-2.1',
    ]) {
      expect(readme, `README.md 缺 ${token}`).toContain(token);
    }

    // LICENSES/
    expect(read('LICENSES/@file-viewer/renderer-cad/LICENSE')).toBe(
      'renderer-cad apache license\n',
    );
    expect(
      read('LICENSES/@file-viewer/renderer-cad/CORRESPONDING_SOURCE_NOTICE.txt'),
    ).toBe('renderer-cad source notice\n');
    expect(read('LICENSES/@flyfish-dev/cad-viewer/LICENSE')).toBe(
      'cad-viewer agpl license\n',
    );
    expect(read('LICENSES/@flyfish-dev/cad-viewer/NOTICE')).toBe(
      'cad-viewer notice\n',
    );
    expect(read('LICENSES/@flyfish-dev/cad-viewer/AGPL-3.0-only.txt')).toBe(
      readFileSync(path.join(canonicalLicensesDir, 'AGPL-3.0-only.txt'), 'utf8'),
    );
    expect(read('LICENSES/dwf-viewer/AGPL-3.0-only.txt')).toBe(
      readFileSync(path.join(canonicalLicensesDir, 'AGPL-3.0-only.txt'), 'utf8'),
    );
    expect(read('LICENSES/@mlightcad/libredwg-web/GPL-3.0-only.txt')).toBe(
      readFileSync(path.join(canonicalLicensesDir, 'GPL-3.0-only.txt'), 'utf8'),
    );
    expect(read('LICENSES/occt-import-js/LGPL-2.1-only.txt')).toBe(
      readFileSync(path.join(canonicalLicensesDir, 'LGPL-2.1-only.txt'), 'utf8'),
    );
    expect(read('LICENSES/occt-import-js/LICENSE.md')).toBe(
      'occt-import-js lgpl license\n',
    );
    expect(read('LICENSES/three/LICENSE')).toBe('three mit license\n');
    expect(read('LICENSES/loglevel/LICENSE-MIT')).toBe(
      'loglevel mit license\n',
    );
    expect(read('LICENSES/@file-viewer/assets-cad/LICENSE')).toBe(
      'assets-cad apache license\n',
    );
    const licensesReadme = read('LICENSES/README.md');
    for (const token of [
      '@file-viewer/renderer-cad',
      '@flyfish-dev/cad-viewer',
      '@mlightcad/libredwg-web',
      'occt-import-js',
      'loglevel',
      'AGPL-3.0-only.txt',
      'GPL-3.0-only.txt',
      'LGPL-2.1-only.txt',
      'SOURCE/',
    ]) {
      expect(licensesReadme, `LICENSES/README.md 缺 ${token}`).toContain(token);
    }

    // THIRD_PARTY_NOTICES.md
    const notices = read('THIRD_PARTY_NOTICES.md');
    expect(notices).toContain('| 组件 | 版本 | 许可 | 用途 | 源码引用 |');
    for (const [name, info] of Object.entries(fixture.pins.packages)) {
      expect(notices, `notices 缺组件 ${name}`).toContain(name);
      expect(notices).toContain(info.version);
      expect(notices).toContain(info.license);
    }
    for (const [id, info] of Object.entries(fixture.pins.sourceArchives)) {
      expect(notices, `notices 缺源码归档 ${id}`).toContain(id);
      expect(notices).toContain(info.url);
      expect(notices).toContain(info.sha256);
    }
    expect(notices).toContain('SOURCE/archives/cad-viewer.tar.gz');
    expect(notices).toContain('SOURCE/cad-source-snapshots/3.4.2');

    // SOURCE/
    for (const id of [
      'cad-viewer',
      'dwf-viewer',
      'libredwg-web',
      'occt-import-js',
      'occt',
    ]) {
      const archived = readFileSync(
        path.join(fixture.outDir, 'SOURCE', 'archives', `${id}.tar.gz`),
      );
      expect(archived.toString()).toBe(`fake archive for ${id}\n`);
    }
    expect(
      read('SOURCE/cad-source-snapshots/3.4.2/snapshot.txt'),
    ).toBe('cad snapshot source\n');
    for (const rel of [
      'SOURCE/build/gpl-renderers-builder/pins.json',
      'SOURCE/build/gpl-renderers-builder/pins.mjs',
      'SOURCE/build/gpl-renderers-builder/tree.mjs',
      'SOURCE/build/gpl-renderers-builder/bundle.mjs',
      'SOURCE/build/gpl-renderers-builder/build.mjs',
      'SOURCE/build/gpl-renderers-builder/gplRenderersSpecs.json',
      'SOURCE/build/gpl-renderers-builder/test/sample.test.ts',
    ]) {
      expect(existsSync(path.join(fixture.outDir, rel)), `缺 ${rel}`).toBe(
        true,
      );
    }
    expect(
      JSON.parse(read('SOURCE/build/gpl-renderers-builder/gplRenderersSpecs.json')),
    ).toEqual(specsJson);
    const building = read('SOURCE/BUILDING.md');
    for (const token of [
      '1.2.3',
      'Vite',
      'build.mjs',
      'pins.json',
      '--version',
      '--out',
      'node tools/gpl-renderers-builder/build.mjs',
      'tar -xzf',
      'https://codeload.example/cad-viewer/tar.gz/cad-viewer-commit',
      '0.8.5',
      '3.4.2',
    ]) {
      expect(building, `BUILDING.md 缺 ${token}`).toContain(token);
    }

    // SOURCE-MANIFEST.json
    const sourceManifest = JSON.parse(
      read('SOURCE-MANIFEST.json'),
    ) as Array<{
      file: string;
      sha256: string;
      bytes: number;
      source: { id: string; url?: string; component: string; license: string };
    }>;
    expect(sourceManifest.map((row) => row.file)).toEqual(
      fixture.expectedOutputFiles,
    );
    for (const row of sourceManifest) {
      const abs = path.join(fixture.outDir, row.file);
      const content = readFileSync(abs);
      expect(row.sha256).toBe(sha256Hex(content));
      expect(row.bytes).toBe(statSync(abs).size);
      expect(typeof row.source.id).toBe('string');
      expect(typeof row.source.component).toBe('string');
      expect(typeof row.source.license).toBe('string');
    }
    const byFile = new Map(sourceManifest.map((row) => [row.file, row]));
    expect(
      byFile.get('assets/viewer/wasm/cad/0.8.5/dwfv-render.wasm')?.source,
    ).toMatchObject({ id: 'dwf-viewer', component: 'dwf-viewer', license: 'AGPL-3.0-only' });
    expect(
      byFile.get('assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm')?.source,
    ).toMatchObject({
      id: 'libredwg-web',
      component: '@mlightcad/libredwg-web',
      license: 'GPL-3.0',
    });
    expect(
      byFile.get('assets/viewer/wasm/cad/0.8.5/dwg-worker.js')?.source,
    ).toMatchObject({ id: 'cad-viewer', component: '@flyfish-dev/cad-viewer' });
    expect(
      byFile.get('assets/viewer/wasm/model/occt-import-js.wasm')?.source,
    ).toMatchObject({
      id: 'occt-import-js',
      component: 'occt-import-js',
      license: 'LGPL-2.1',
    });
    expect(byFile.get('dist/cad/index.js')?.source).toMatchObject({
      id: 'cad-viewer',
      component: '@flyfish-dev/cad-viewer',
      license: 'AGPL-3.0-only',
      url: fixture.pins.sourceArchives['cad-viewer']!.url,
    });
    expect(byFile.get('dist/model/index.js')?.source).toMatchObject({
      id: 'occt-import-js',
      component: 'occt-import-js',
      license: 'LGPL-2.1',
    });
    expect(byFile.get('dist/host-core.js')?.source).toMatchObject({
      id: 'gpl-renderers-builder',
      component: 'vviewer-gpl-renderers-builder',
      license: 'Apache-2.0',
    });
  });

  it('缺失 dist/assets 时 SOURCE-MANIFEST 只记录已存在文件（空数组）', async () => {
    const fixture = makeTreeFixture();
    const emptyOut = path.join(fixture.root, 'empty-out');
    mkdirSync(emptyOut, { recursive: true });
    await assembleLegalTree({
      outDir: emptyOut,
      version: '1.2.3',
      pins: fixture.pins,
      specsJson,
      packageDirs: fixture.packageDirs,
      sourceFiles: fixture.sourceFiles,
      builderDir: fixture.builderDir,
      canonicalLicensesDir,
    });
    expect(
      JSON.parse(readFileSync(path.join(emptyOut, 'SOURCE-MANIFEST.json'), 'utf8')),
    ).toEqual([]);
  });

  it('缺失源码归档、缺失 package 目录、缺失规范许可全文时抛错', async () => {
    const base = () => makeTreeFixture();

    {
      const fixture = base();
      const sourceFiles = { ...fixture.sourceFiles };
      delete sourceFiles['cad-viewer'];
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs: fixture.packageDirs,
          sourceFiles,
          builderDir: fixture.builderDir,
          canonicalLicensesDir,
        }),
      ).rejects.toThrow(/tree: .*cad-viewer|缺少源码/);
    }

    {
      const fixture = base();
      const packageDirs = { ...fixture.packageDirs };
      delete packageDirs['occt-import-js'];
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs,
          sourceFiles: fixture.sourceFiles,
          builderDir: fixture.builderDir,
          canonicalLicensesDir,
        }),
      ).rejects.toThrow(/tree: .*occt-import-js/);
    }

    {
      const fixture = base();
      const missingFile = path.join(fixture.root, 'does-not-exist.tar.gz');
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs: fixture.packageDirs,
          sourceFiles: { ...fixture.sourceFiles, 'occt': missingFile },
          builderDir: fixture.builderDir,
          canonicalLicensesDir,
        }),
      ).rejects.toThrow(/tree: /);
    }

    {
      const fixture = base();
      const emptyCanonical = path.join(fixture.root, 'canonical-empty');
      mkdirSync(emptyCanonical, { recursive: true });
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs: fixture.packageDirs,
          sourceFiles: fixture.sourceFiles,
          builderDir: fixture.builderDir,
          canonicalLicensesDir: emptyCanonical,
        }),
      ).rejects.toThrow(/tree: .*AGPL-3.0-only\.txt|规范许可/);
    }

    {
      const fixture = base();
      rmSync(path.join(fixture.packageDirs['three']!, 'LICENSE'));
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs: fixture.packageDirs,
          sourceFiles: fixture.sourceFiles,
          builderDir: fixture.builderDir,
          canonicalLicensesDir,
        }),
      ).rejects.toThrow(/tree: .*three/);
    }

    for (const name of ['pins.json', 'pins.mjs', 'tree.mjs', 'bundle.mjs', 'build.mjs']) {
      const fixture = base();
      rmSync(path.join(fixture.builderDir, name));
      await expect(
        assembleLegalTree({
          outDir: fixture.outDir,
          version: '1.2.3',
          pins: fixture.pins,
          specsJson,
          packageDirs: fixture.packageDirs,
          sourceFiles: fixture.sourceFiles,
          builderDir: fixture.builderDir,
          canonicalLicensesDir,
        }),
        `missing ${name}`,
      ).rejects.toThrow(new RegExp(`tree: .*${name.replace('.', '\\.')}`));
    }
  });
});

describe('writePackageJson', () => {
  it('写 package.json 白名单与稳定 contentHash（两次调用与重跑 assemble 相同）', async () => {
    const fixture = makeTreeFixture();
    const args = {
      outDir: fixture.outDir,
      version: '1.2.3',
      pins: fixture.pins,
      specsJson,
      packageDirs: fixture.packageDirs,
      sourceFiles: fixture.sourceFiles,
      builderDir: fixture.builderDir,
      canonicalLicensesDir,
    };
    await assembleLegalTree(args);
    await writePackageJson({ outDir: fixture.outDir, version: '1.2.3' });

    const pkgPath = path.join(fixture.outDir, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      name: string;
      version: string;
      type: string;
      repository: string;
      license: string;
      files: string[];
      contentHash: string;
    };
    expect(pkg.name).toBe('@bhxch/vviewer-gpl-renderers');
    expect(pkg.version).toBe('1.2.3');
    expect(pkg.type).toBe('module');
    expect(pkg.repository).toBe('git+https://github.com/bhxch/vviewer.git');
    expect(pkg.license).toBe('SEE LICENSE IN LICENSES/README.md');
    expect(pkg.files).toEqual([
      'dist',
      'assets',
      'manifest.json',
      'LICENSES',
      'THIRD_PARTY_NOTICES.md',
      'SOURCE',
      'SOURCE-MANIFEST.json',
      'README.md',
    ]);
    expect(pkg.contentHash).toMatch(/^[0-9a-f]{64}$/);

    // contentHash 公式：按相对路径排序拼接「相对路径\0sha256(file)\n」，排除 package.json
    const files = walkFiles(fixture.outDir).filter(
      (f) => f.rel !== 'package.json',
    );
    const expectedHash = createHash('sha256');
    for (const f of files) {
      expectedHash.update(`${f.rel}\0${sha256Hex(readFileSync(f.abs))}\n`);
    }
    expect(pkg.contentHash).toBe(expectedHash.digest('hex'));

    // 两次 writePackageJson 稳定
    await writePackageJson({ outDir: fixture.outDir, version: '1.2.3' });
    expect(
      (JSON.parse(readFileSync(pkgPath, 'utf8')) as { contentHash: string })
        .contentHash,
    ).toBe(pkg.contentHash);

    // 重新 assemble（相同输入）后 contentHash 仍稳定
    await assembleLegalTree(args);
    await writePackageJson({ outDir: fixture.outDir, version: '1.2.3' });
    expect(
      (JSON.parse(readFileSync(pkgPath, 'utf8')) as { contentHash: string })
        .contentHash,
    ).toBe(pkg.contentHash);

    // 任一文件内容变化 → contentHash 变化
    writeFile(
      path.join(fixture.outDir, 'dist/cad/index.js'),
      'export const cad = 2;\n',
    );
    await writePackageJson({ outDir: fixture.outDir, version: '1.2.3' });
    expect(
      (JSON.parse(readFileSync(pkgPath, 'utf8')) as { contentHash: string })
        .contentHash,
    ).not.toBe(pkg.contentHash);
  });

  it('repository 从仓库 package.json 归一为 string（string 或 {url} 两形态）', async () => {
    const fixture = makeTreeFixture();
    const stringPkg = path.join(fixture.root, 'repo-string.json');
    writeFile(stringPkg, JSON.stringify({ repository: 'https://example.com/repo.git' }));
    await writePackageJson({
      outDir: fixture.outDir,
      version: '1.2.3',
      repoPkgJson: stringPkg,
    });
    const pkgPath = path.join(fixture.outDir, 'package.json');
    expect(
      (JSON.parse(readFileSync(pkgPath, 'utf8')) as { repository: string }).repository,
    ).toBe('https://example.com/repo.git');

    const objPkg = path.join(fixture.root, 'repo-obj.json');
    writeFile(
      objPkg,
      JSON.stringify({ repository: { type: 'git', url: 'git+https://example.com/obj.git' } }),
    );
    await writePackageJson({
      outDir: fixture.outDir,
      version: '1.2.3',
      repoPkgJson: objPkg,
    });
    expect(
      (JSON.parse(readFileSync(pkgPath, 'utf8')) as { repository: string }).repository,
    ).toBe('git+https://example.com/obj.git');
  });
});
