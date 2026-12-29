import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundleRenderers, checkRelativeRefs, copyAssetSlice } from '../bundle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

interface RendererSpec {
  kind: string;
  id: string;
  entry: string;
  export: string;
  extensions: string[];
}

const specsJson = JSON.parse(
  readFileSync(path.join(repoRoot, 'apps/web/src/lib/gplRenderersSpecs.json'), 'utf8'),
) as Record<string, RendererSpec>;

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `vviewer-gpl-bundle-${prefix}-`));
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

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs));
    else if (entry.isFile()) out.push(abs);
  }
  return out.sort();
}

interface FixturePackages {
  packageDirs: Record<string, string>;
}

/**
 * 写本地 fixture 包：renderer-cad / renderer-3d 两个入口包 + fake `three`（含
 * `./addons/*` → `./examples/jsm/*` 子路径 exports，与真实 three 同构）。
 */
function writeFixturePackages(rootDir: string): FixturePackages {
  const cadDir = path.join(rootDir, 'renderer-cad');
  writeFile(
    path.join(cadDir, 'package.json'),
    JSON.stringify({
      name: '@file-viewer/renderer-cad',
      version: '3.4.2',
      type: 'module',
      main: './dist/index.js',
      exports: { '.': { import: './dist/index.js', default: './dist/index.js' } },
    }),
  );
  writeFile(
    path.join(cadDir, 'dist/index.js'),
    [
      "import { coreValue, sharedName } from '@file-viewer/core';",
      "import { assetValue } from '@file-viewer/core/assets';",
      "import { threeValue } from 'three';",
      "import { loadValue } from 'three/addons/loaders/TestLoader.js';",
      'export const cadRenderer = {',
      '  coreValue,',
      '  sharedName,',
      '  assetValue,',
      '  threeValue,',
      '  loadValue,',
      "  lazy: () => import('./lazy.js'),",
      '};',
      'export default cadRenderer;',
    ].join('\n'),
  );
  writeFile(
    path.join(cadDir, 'dist/lazy.js'),
    [
      "import { coreValue } from '@file-viewer/core';",
      'export const lazyValue = `${coreValue}-lazy`;',
      'export default lazyValue;',
    ].join('\n'),
  );

  const modelDir = path.join(rootDir, 'renderer-3d');
  writeFile(
    path.join(modelDir, 'package.json'),
    JSON.stringify({
      name: '@file-viewer/renderer-3d',
      version: '3.4.2',
      type: 'module',
      main: './dist/index.js',
      exports: { '.': { import: './dist/index.js', default: './dist/index.js' } },
    }),
  );
  writeFile(
    path.join(modelDir, 'dist/index.js'),
    [
      "import { coreValue } from '@file-viewer/core';",
      "import { modelValue } from 'three';",
      'export const modelRenderer = { coreValue, modelValue };',
      'export default modelRenderer;',
    ].join('\n'),
  );

  const threeDir = path.join(rootDir, 'three');
  writeFile(
    path.join(threeDir, 'package.json'),
    JSON.stringify({
      name: 'three',
      version: '0.0.0-fixture',
      type: 'module',
      exports: {
        '.': './build/three.module.js',
        './addons/*': './examples/jsm/*',
      },
    }),
  );
  writeFile(
    path.join(threeDir, 'build/three.module.js'),
    "export const threeValue = 'three-fixture';\nexport const modelValue = 'model-fixture';\n",
  );
  writeFile(
    path.join(threeDir, 'examples/jsm/loaders/TestLoader.js'),
    "export const loadValue = 'loader-fixture';\n",
  );

  return {
    packageDirs: {
      '@file-viewer/renderer-cad': cadDir,
      '@file-viewer/renderer-3d': modelDir,
      three: threeDir,
    },
  };
}

function readChunkFiles(outDir: string): Array<{ rel: string; code: string }> {
  const distDir = path.join(outDir, 'dist');
  return walkFiles(distDir)
    .filter((file) => file.endsWith('.js'))
    .map((file) => ({
      rel: path.relative(outDir, file).split(path.sep).join('/'),
      code: readFileSync(file, 'utf8'),
    }));
}

function exportedConstNames(shimCode: string): string[] {
  const names: string[] = [];
  for (const match of shimCode.matchAll(/export const ([A-Za-z_$][A-Za-z0-9_$]*) = __host\./g)) {
    if (match[1]) names.push(match[1]);
  }
  return names.sort();
}

function runNodeModule(script: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('bundleRenderers', () => {
  it('builds both entries with shims, chunks and preserved relative imports', async () => {
    const rootDir = makeTemp('fixture');
    const outDir = path.join(rootDir, 'out');
    const workDir = path.join(rootDir, 'work');
    const { packageDirs } = writeFixturePackages(path.join(rootDir, 'packages'));

    const result = await bundleRenderers({ outDir, specsJson, packageDirs, workDir });

    for (const rel of [
      'dist/cad/index.js',
      'dist/model/index.js',
      'dist/host-core.js',
      'dist/host-core-assets.js',
    ]) {
      expect(existsSync(path.join(outDir, rel)), rel).toBe(true);
    }
    expect(result.chunks).toContain('dist/cad/index.js');
    expect(result.chunks).toContain('dist/model/index.js');
    expect(result.chunks.every((chunk) => chunk.startsWith('dist/'))).toBe(true);

    const shimCore = readFileSync(path.join(outDir, 'dist/host-core.js'), 'utf8');
    const shimAssets = readFileSync(path.join(outDir, 'dist/host-core-assets.js'), 'utf8');
    expect(shimCore).toContain("Symbol.for('vviewer.file-viewer-host-core.v1')");
    expect(shimAssets).toContain("Symbol.for('vviewer.file-viewer-host-core-assets.v1')");
    expect(exportedConstNames(shimCore)).toEqual(['coreValue', 'sharedName']);
    expect(exportedConstNames(shimAssets)).toEqual(['assetValue']);

    const chunks = readChunkFiles(outDir);
    const entryCad = chunks.find((chunk) => chunk.rel === 'dist/cad/index.js');
    expect(entryCad).toBeDefined();
    expect(entryCad?.code).toMatch(/from\s*["']\.\.\/host-core\.js["']/);
    expect(entryCad?.code).toMatch(/from\s*["']\.\.\/host-core-assets\.js["']/);
    for (const chunk of chunks) {
      expect(chunk.code, chunk.rel).not.toContain('"@file-viewer/core"');
      expect(chunk.code, chunk.rel).not.toContain("'@file-viewer/core'");
      expect(chunk.code, chunk.rel).not.toContain('"@file-viewer/core/assets"');
    }

    // 动态 import 的 chunk 存在，且 chunk 内相对 import 指向 shim 保持相对路径。
    const dynamicImportMatch = entryCad?.code.match(
      /import\(\s*[`"'](\.\.\/chunks\/[^`"']+)[`"']\s*\)/,
    );
    expect(dynamicImportMatch, 'entry 应保留相对动态 import').toBeTruthy();
    const lazyRel = path.posix.normalize(
      path.posix.join('dist/cad', dynamicImportMatch?.[1] ?? ''),
    );
    expect(existsSync(path.join(outDir, lazyRel))).toBe(true);
    const lazyCode = readFileSync(path.join(outDir, lazyRel), 'utf8');
    expect(lazyCode).toContain('lazyValue');
    expect(lazyCode).toMatch(/from\s*["']\.\.\/host-core\.js["']/);

    expect(checkRelativeRefs(outDir)).toEqual([]);
  });

  it('shim exports runtime values from the host slots and throws when slot missing', async () => {
    const rootDir = makeTemp('runtime');
    const outDir = path.join(rootDir, 'out');
    const workDir = path.join(rootDir, 'work');
    const { packageDirs } = writeFixturePackages(path.join(rootDir, 'packages'));

    await bundleRenderers({ outDir, specsJson, packageDirs, workDir });

    const cadEntryUrl = pathToFileURL(path.join(outDir, 'dist/cad/index.js')).href;
    const modelEntryUrl = pathToFileURL(path.join(outDir, 'dist/model/index.js')).href;
    const script = [
      "const coreSlot = Symbol.for('vviewer.file-viewer-host-core.v1');",
      "const assetsSlot = Symbol.for('vviewer.file-viewer-host-core-assets.v1');",
      "globalThis[coreSlot] = { coreValue: 'core', sharedName: 'shared' };",
      "globalThis[assetsSlot] = { assetValue: 'asset' };",
      `const entry = await import(${JSON.stringify(cadEntryUrl)});`,
      `const modelEntry = await import(${JSON.stringify(modelEntryUrl)});`,
      'const lazy = await entry.cadRenderer.lazy();',
      'console.log(JSON.stringify({',
      '  schemaVersion: entry.schemaVersion,',
      '  rendererId: entry.rendererId,',
      '  coreValue: entry.cadRenderer.coreValue,',
      '  sharedName: entry.cadRenderer.sharedName,',
      '  assetValue: entry.cadRenderer.assetValue,',
      '  threeValue: entry.cadRenderer.threeValue,',
      '  loadValue: entry.cadRenderer.loadValue,',
      '  lazyValue: lazy.lazyValue,',
      '  modelSchemaVersion: modelEntry.schemaVersion,',
      '  modelRendererId: modelEntry.rendererId,',
      '  modelCoreValue: modelEntry.modelRenderer.coreValue,',
      '  modelValue: modelEntry.modelRenderer.modelValue,',
      '}));',
    ].join('\n');
    const ok = runNodeModule(script);
    expect(ok.status, ok.stderr).toBe(0);
    expect(JSON.parse(ok.stdout.trim())).toEqual({
      schemaVersion: 1,
      rendererId: 'foreign-cad',
      coreValue: 'core',
      sharedName: 'shared',
      assetValue: 'asset',
      threeValue: 'three-fixture',
      loadValue: 'loader-fixture',
      lazyValue: 'core-lazy',
      modelSchemaVersion: 1,
      modelRendererId: 'foreign-model',
      modelCoreValue: 'core',
      modelValue: 'model-fixture',
    });

    const missingSlot = runNodeModule(
      `await import(${JSON.stringify(cadEntryUrl)});`,
    );
    expect(missingSlot.status).not.toBe(0);
    expect(missingSlot.stderr).toContain('vviewer.file-viewer-host-core.v1');
  });

  it('checkRelativeRefs reports missing chunk and missing new URL targets', () => {
    const rootDir = makeTemp('refs');
    const outDir = path.join(rootDir, 'out');
    const workDir = path.join(rootDir, 'work');
    const { packageDirs } = writeFixturePackages(path.join(rootDir, 'packages'));

    return bundleRenderers({ outDir, specsJson, packageDirs, workDir }).then((_result) => {
      expect(checkRelativeRefs(outDir)).toEqual([]);
      const copyDir = path.join(rootDir, 'copy');
      cpSync(outDir, copyDir, { recursive: true });
      const lazyChunk = readdirSync(path.join(copyDir, 'dist/chunks'))
        .filter((file) => file.endsWith('.js'))
        .find((file) =>
          readFileSync(path.join(copyDir, 'dist/chunks', file), 'utf8').includes('lazyValue'),
        );
      expect(lazyChunk).toBeDefined();
      rmSync(path.join(copyDir, 'dist/chunks', lazyChunk as string));
      const missing = checkRelativeRefs(copyDir);
      expect(missing.length).toBeGreaterThan(0);
      expect(missing.join('\n')).toContain(lazyChunk as string);

      const urlDir = makeTemp('url');
      writeFile(
        path.join(urlDir, 'entry.js'),
        "export const url = new URL('./missing.wasm', import.meta.url);\n",
      );
      const urlMissing = checkRelativeRefs(urlDir);
      expect(urlMissing.length).toBe(1);
      expect(urlMissing[0]).toContain('./missing.wasm');

      writeFile(path.join(urlDir, 'missing.wasm'), 'x');
      expect(checkRelativeRefs(urlDir)).toEqual([]);
    });
  });
});

describe('copyAssetSlice', () => {
  it('copies only the pinned slice directories', async () => {
    const rootDir = makeTemp('assets');
    const outDir = path.join(rootDir, 'out');
    const cadAssets = path.join(rootDir, 'assets-cad');
    const modelAssets = path.join(rootDir, 'assets-model');

    writeFile(path.join(cadAssets, 'viewer/wasm/cad/0.8.5/libredwg-web.wasm'), 'wasm-085');
    writeFile(path.join(cadAssets, 'viewer/wasm/cad/0.8.5/dwg-worker.js'), 'worker-085');
    writeFile(path.join(cadAssets, 'viewer/wasm/cad/0.8.0/libredwg-web.wasm'), 'wasm-080');
    writeFile(path.join(cadAssets, 'viewer/wasm/cad/0.8.0/GPL-3.0.txt'), 'old');
    writeFile(path.join(cadAssets, 'other-file.txt'), 'ignore-me');
    writeFile(path.join(modelAssets, 'viewer/wasm/model/occt-import-js.wasm'), 'occt-wasm');
    writeFile(path.join(modelAssets, 'viewer/wasm/model/occt-worker.js'), 'occt-worker');

    await copyAssetSlice({
      outDir,
      assetsPackages: {
        cad: { dir: cadAssets, slice: ['viewer/wasm/cad/0.8.5/'] },
        model: { dir: modelAssets, slice: ['viewer/wasm/model/'] },
      },
      specsJson,
    });

    expect(
      readFileSync(path.join(outDir, 'assets/viewer/wasm/cad/0.8.5/libredwg-web.wasm'), 'utf8'),
    ).toBe('wasm-085');
    expect(
      existsSync(path.join(outDir, 'assets/viewer/wasm/cad/0.8.5/dwg-worker.js')),
    ).toBe(true);
    expect(
      existsSync(path.join(outDir, 'assets/viewer/wasm/model/occt-import-js.wasm')),
    ).toBe(true);
    expect(existsSync(path.join(outDir, 'assets/viewer/wasm/cad/0.8.0'))).toBe(false);
    expect(existsSync(path.join(outDir, 'assets/other-file.txt'))).toBe(false);
    expect(statSync(path.join(outDir, 'assets/viewer/wasm/model/occt-import-js.wasm')).size).toBe(
      'occt-wasm'.length,
    );
  });

  it('fails when a slice directory is missing', async () => {
    const rootDir = makeTemp('assets-missing');
    const outDir = path.join(rootDir, 'out');
    const cadAssets = path.join(rootDir, 'assets-cad');
    const modelAssets = path.join(rootDir, 'assets-model');
    writeFile(path.join(cadAssets, 'viewer/wasm/cad/0.8.5/ok.txt'), 'ok');
    writeFile(path.join(modelAssets, 'viewer/wasm/model/ok.txt'), 'ok');

    await expect(
      copyAssetSlice({
        outDir,
        assetsPackages: {
          cad: { dir: cadAssets, slice: ['viewer/wasm/cad/0.8.5/', 'viewer/wasm/cad/0.9.9/'] },
          model: { dir: modelAssets, slice: ['viewer/wasm/model/'] },
        },
        specsJson,
      }),
    ).rejects.toThrow(/0\.9\.9/);
  });
});
